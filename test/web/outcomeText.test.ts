import { describe, expect, it } from 'vitest';
import type { OutcomeNumbers } from '../../web/shared/api';
import { fitStage, graveTileText, stageSize, zipSourceText, classLine, consideredLine, fewTranslated, isAvm1Run, wrapperLine, gapLines, originalPlayable, refusalHint, resultHeadline, stageAspect } from '../../web/client/src/outcomeText';

const numbers = (translated: number, candidates: number): OutcomeNumbers => ({
  candidateClasses: candidates,
  translatedClasses: translated,
  cleanClasses: translated,
  looseClasses: 0,
  untranslatedCodeClasses: 0,
  unparsedClasses: 0,
  unsupportedClasses: 0,
  omittedClasses: candidates - translated,
  typeErrors: 0,
  droppedPlacements: 0,
  namedLimits: 0,
  stubDependentClasses: 0,
  consideredClasses: candidates,
  totalClasses: candidates,
  notConsideredClasses: 0,
});

describe('outcome words', () => {
  it('has one line of what to try for every refusal code', () => {
    for (const code of ['not-swf', 'damaged', 'actionscript-1-2', 'encrypted', 'too-large', 'time-limit', 'nothing-translated'] as const) {
      expect(refusalHint(code, 20)).not.toBe('');
      expect(refusalHint(code, 20)).not.toMatch(/\n/);
    }
    // Only a mixed file is still refused with this code: ActionScript 1/2 files are converted.
    expect(refusalHint('actionscript-1-2', null)).toBe(
      'The file holds ActionScript 3 code, but its header does not mark it as an ActionScript 3 movie. A file mixed like this is not converted; plain ActionScript 1 and 2 files are.',
    );
    expect(refusalHint('nothing-translated', null)).toContain('ActionScript 3 classes');
    expect(refusalHint('nothing-translated', null, true)).toBe('None of its ActionScript 1/2 scripts could be translated yet, so there is nothing to run.');
    expect(refusalHint('too-large', 20)).toContain('20 MiB');
    expect(refusalHint(null, null)).toBe('');
  });

  it('names gap kinds in plain words with their counts', () => {
    expect(
      gapLines([
        { kind: 'type-error', count: 2, examples: [] },
        { kind: 'untranslated-class', count: 1, examples: [] },
        { kind: 'dropped-placement', count: 0, examples: [] },
      ]),
    ).toEqual([
      { kind: 'type-error', text: '2 type errors in the TypeScript' },
      { kind: 'untranslated-class', text: '1 class was not translated' },
    ]);
  });

  it('counts classes and says when few were translated', () => {
    expect(classLine(numbers(5, 6))).toBe('5 of 6 classes translated');
    expect(classLine(numbers(0, 0))).toBeNull();
    expect(classLine(null)).toBeNull();
    expect(fewTranslated(numbers(5, 6))).toBe(false);
    expect(fewTranslated(numbers(3, 6))).toBe(false);
    expect(fewTranslated(numbers(2, 6))).toBe(true);
    expect(fewTranslated(null)).toBe(false);
  });

  it('counts the scripts of an ActionScript 1/2 run where an AS3 run counts classes', () => {
    const facts = (scriptVersion: 'as3' | 'as1-2' | 'unknown') => ({ facts: { scriptVersion } as never });
    expect(isAvm1Run(facts('as1-2'))).toBe(true);
    expect(isAvm1Run(facts('as3'))).toBe(false);
    expect(isAvm1Run(null)).toBe(false);
    // A file whose only scripts sit in a button has no script facts; its translated files show the path.
    expect(isAvm1Run(facts('unknown'), [{ path: 'src/avm1/button_b3_1.ts' }])).toBe(true);
    expect(isAvm1Run(facts('unknown'), [{ path: 'src/Main.ts' }, { path: null }])).toBe(false);
    expect(classLine(numbers(2, 3), true)).toBe('2 of 3 scripts translated');
    expect(classLine(numbers(1, 1), true)).toBe('1 of 1 script translated');
    expect(classLine(numbers(2, 3))).toBe('2 of 3 classes translated');
    expect(consideredLine({ consideredClasses: 3, totalClasses: 4 }, true)).toBe('3 of 4 script files of the file were considered');
    const gaps = [{ kind: 'untranslated-code' as const, count: 2, examples: [] }, { kind: 'type-error' as const, count: 1, examples: [] }];
    expect(gapLines(gaps, true).map((l) => l.text)).toEqual(['2 scripts were not translated', '1 type error in the TypeScript']);
    expect(gapLines(gaps).map((l) => l.text)).toEqual(['2 classes keep code that was not translated', '1 type error in the TypeScript']);
  });

  it('plays the original unless the engine found it not a SWF or damaged', () => {
    const o = (reasonCode: 'not-swf' | 'damaged' | 'time-limit' | null) => ({
      outcome: 'refused' as const, reasonCode, reason: '', numbers: null, gaps: [], facts: null, obfuscation: null, referenceId: null, runLimitS: null, embeddedSwfs: null,
    });
    expect(originalPlayable(null)).toBe(true);
    expect(originalPlayable(o('time-limit'))).toBe(true);
    expect(originalPlayable(o('not-swf'))).toBe(false);
    expect(originalPlayable(o('damaged'))).toBe(false);
    expect(stageAspect(null, o(null))).toBe('550 / 400');
    expect(stageAspect({ width: 640, height: 480 }, null)).toBe('640 / 480');
  });

  it('says "It lives" only when at least half the classes were translated', () => {
    const o = (outcome: 'converted' | 'converted-with-gaps', n: OutcomeNumbers | null) => ({
      outcome, reasonCode: null, reason: '', numbers: n, gaps: [], facts: null, obfuscation: null, referenceId: null, runLimitS: null, embeddedSwfs: null,
    });
    expect(resultHeadline('a.swf', o('converted', numbers(4, 4))).title).toBe('It lives.');
    expect(resultHeadline('a.swf', o('converted-with-gaps', numbers(3, 6))).title).toBe('It lives, with gaps.');
    expect(resultHeadline('a.swf', o('converted-with-gaps', null)).title).toBe('It lives, with gaps.');
    const few = resultHeadline('a.swf', o('converted-with-gaps', numbers(2, 6)));
    expect(few).toMatchObject({ title: 'Partly raised.', tone: 'partial' });
    expect(few.title + few.sub).not.toMatch(/lives/i);
  });

  it('says how many classes of the file were considered, only when fewer than all', () => {
    expect(consideredLine({ consideredClasses: 169, totalClasses: 172 })).toBe('169 of 172 classes of the file were considered');
    expect(consideredLine({ consideredClasses: 4, totalClasses: 4 })).toBeNull();
    expect(consideredLine({ consideredClasses: 4, totalClasses: null })).toBeNull();
    expect(consideredLine({ consideredClasses: 0, totalClasses: 0 })).toBeNull();
    expect(consideredLine(numbers(4, 4))).toBeNull();
    // An Outcome_File written before the fields existed has none of them.
    expect(consideredLine({})).toBeNull();
    expect(consideredLine(null)).toBeNull();
  });

  it('labels the two new gap kinds and says plainly when the file is a wrapper', () => {
    expect(
      gapLines([
        { kind: 'classes-not-considered', count: 3, examples: [] },
        { kind: 'embedded-swf', count: 1, examples: ['id 46: CWS v10, 7349081 bytes'] },
      ]).map((l) => l.text),
    ).toEqual(['3 classes of the file were not considered', '1 embedded SWF inside the file was not converted']);
    expect(wrapperLine({ embeddedSwfs: { count: 1, totalBytes: 7349081, largestBytes: 7349081 }, gaps: [] })).toBe(
      'This file is a wrapper around another SWF (1 embedded, 7.0 MiB), and that SWF was not converted. The project holds only the wrapper, not the game inside it.',
    );
    // The gap alone (no embeddedSwfs field) still says it, without a size.
    expect(wrapperLine({ embeddedSwfs: null, gaps: [{ kind: 'embedded-swf', count: 2, examples: [] }] })).toContain('wrapper around 2 other SWFs (2 embedded)');
    expect(wrapperLine({ embeddedSwfs: null, gaps: [] })).toBeNull();
  });

  it('gives a wrapper run a sober headline, never "It lives"', () => {
    const base = { outcome: 'converted-with-gaps' as const, reasonCode: null, reason: '', numbers: numbers(3, 3), facts: null, obfuscation: null, referenceId: null, runLimitS: null };
    const wrapped = resultHeadline('w.swf', { ...base, gaps: [{ kind: 'embedded-swf', count: 1, examples: [] }], embeddedSwfs: { count: 1, totalBytes: 7349081, largestBytes: 7349081 } });
    expect(wrapped).toMatchObject({ title: 'Only the wrapper rose.', tone: 'partial' });
    expect(wrapped.title + wrapped.sub).not.toMatch(/lives/i);
    // The gap alone (no embeddedSwfs field) is enough.
    expect(resultHeadline('w.swf', { ...base, gaps: [{ kind: 'embedded-swf', count: 1, examples: [] }], embeddedSwfs: null }).title).toBe('Only the wrapper rose.');
    expect(resultHeadline('w.swf', { ...base, gaps: [], embeddedSwfs: null }).title).toBe('It lives, with gaps.');
  });
});

describe('zipSourceText', () => {
  it('is null for a job that is no zip, so the page keeps "uploaded file"', () => {
    expect(zipSourceText(null)).toBeNull();
  });
  it('names the main file, then what the pipeline copied and left out once it has said so', () => {
    expect(zipSourceText({ main: 'game/main.swf', copied: null, childSwfs: null })).toBe('uploaded zip, main file game/main.swf');
    expect(zipSourceText({ main: 'main.swf', copied: 0, childSwfs: 0 })).toBe('uploaded zip, main file main.swf, no other file copied');
    expect(zipSourceText({ main: 'main.swf', copied: 1, childSwfs: 1 })).toBe('uploaded zip, main file main.swf, 1 other file copied into the project, 1 other SWF left out');
    expect(zipSourceText({ main: 'main.swf', copied: 4, childSwfs: 2 })).toBe('uploaded zip, main file main.swf, 4 other files copied into the project, 2 other SWFs left out');
  });
});

describe('graveTileText', () => {
  it('counts entries, not features, and says plainly when there is no list or an empty one', () => {
    expect(graveTileText(null)).toBe('No list of what was left out was written.');
    expect(graveTileText(0)).toBe('Nothing was listed as left out.');
    expect(graveTileText(1)).toBe('entry in the list of what was left out. ');
    expect(graveTileText(5)).toBe('entries in the list of what was left out. ');
    expect(graveTileText(5, 5)).toBe('entries in the list of what was left out. ');
  });

  it('gives the count of entries as well when the list merged entries that say the same thing', () => {
    expect(graveTileText(9, 132)).toBe('different limits in the list of what was left out, found in 132 places. ');
    expect(graveTileText(1, 64)).toBe('different limit in the list of what was left out, found in 64 places. ');
  });
});

describe('stageSize', () => {
  it('takes the size of the run first, then the header facts, and is null without a usable one', () => {
    expect(stageSize({ width: 360, height: 420 }, null)).toEqual({ width: 360, height: 420 });
    expect(stageSize(null, { facts: { stage: { width: 550, height: 400 } } } as never)).toEqual({ width: 550, height: 400 });
    expect(stageSize(null, null)).toBeNull();
    expect(stageSize({ width: 0, height: 400 }, null)).toBeNull();
  });
});

describe('fitStage', () => {
  it('scales a small stage up to fill a pane of the same aspect', () => {
    expect(fitStage({ width: 720, height: 840 }, { width: 360, height: 420 })).toEqual({ scale: 2, left: 0, top: 0 });
  });

  it('scales a large stage down', () => {
    expect(fitStage({ width: 400, height: 300 }, { width: 800, height: 600 })).toEqual({ scale: 0.5, left: 0, top: 0 });
  });

  it('keeps the aspect and centres the stage when the pane has another shape: nothing is cut', () => {
    // A wide pane: the height decides, and the spare width is split left and right.
    expect(fitStage({ width: 1000, height: 400 }, { width: 400, height: 400 })).toEqual({ scale: 1, left: 300, top: 0 });
    // A tall pane: the width decides.
    const tall = fitStage({ width: 300, height: 900 }, { width: 600, height: 400 });
    expect(tall).toEqual({ scale: 0.5, left: 0, top: 350 });
    expect(600 * tall.scale).toBeLessThanOrEqual(300);
    expect(400 * tall.scale).toBeLessThanOrEqual(900);
  });

  it('gives scale 0 for a pane or stage without area', () => {
    expect(fitStage({ width: 0, height: 300 }, { width: 100, height: 100 }).scale).toBe(0);
    expect(fitStage({ width: 300, height: 300 }, { width: 0, height: 100 }).scale).toBe(0);
  });
});
