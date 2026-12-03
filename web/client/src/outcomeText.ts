// Plain words for the engine's Outcome (docs/outcome.md). Pure: no DOM, so tests run in Node.
// The engine's own `reason` sentence is shown as it is; these lines only add what to try and
// what the counts mean.
import type { GapKind, JobOutcome, OutcomeNumbers, ReasonCode, ResultSummary, StageState } from '../../shared/api';

/**
 * True when the run took the ActionScript 1/2 path: the facts say so, or the translated files are AVM1 scripts
 * (`src/avm1/`; a file whose only scripts sit in a button has no script facts). Its "classes" are then scripts.
 */
export function isAvm1Run(o: Pick<JobOutcome, 'facts'> | null, classes: ReadonlyArray<{ path: string | null }> = []): boolean {
  return o?.facts?.scriptVersion === 'as1-2' || classes.some((c) => c.path?.startsWith('src/avm1/') === true);
}

/** One line of what to try after a refusal. Empty when there is nothing useful to say. */
export function refusalHint(code: ReasonCode | null, maxUploadMiB: number | null, avm1 = false): string {
  switch (code) {
    case 'not-swf':
      return 'Pick a .swf file exported from Flash or Animate.';
    case 'damaged':
      return 'The file may be cut short or corrupted. Download or export it again and retry.';
    case 'actionscript-1-2':
      // Since the ActionScript 1/2 path, only a mixed file ends here: ActionScript 3 code in a movie whose header
      // does not mark it as ActionScript 3 (docs/outcome.md, Reason_Codes).
      return 'The file holds ActionScript 3 code, but its header does not mark it as an ActionScript 3 movie. A file mixed like this is not converted; plain ActionScript 1 and 2 files are.';
    case 'encrypted':
      return 'Try the original, unprotected file.';
    case 'too-large':
      return maxUploadMiB === null ? 'Try a smaller file.' : `This server takes files up to ${maxUploadMiB} MiB.`;
    case 'time-limit':
      return 'Large games can take longer than this server allows. Run SWF Resurrect on your own machine with a higher --run-limit.';
    case 'nothing-translated':
      return avm1
        ? 'None of its ActionScript 1/2 scripts could be translated yet, so there is nothing to run.'
        : 'None of its ActionScript 3 classes could be translated yet, so there is nothing to run.';
    default:
      return '';
  }
}

const GAP_WORDS: Record<GapKind, [string, string]> = {
  'untranslated-class': ['class was not translated', 'classes were not translated'],
  'class-omitted': ['class was left out of the project', 'classes were left out of the project'],
  'untranslated-code': ['class keeps code that was not translated', 'classes keep code that was not translated'],
  'unbound-instance': ['placed object has no class to run it', 'placed objects have no class to run them'],
  'unrecoverable-class': ['class could not be read after deobfuscation', 'classes could not be read after deobfuscation'],
  'type-error': ['type error in the TypeScript', 'type errors in the TypeScript'],
  'dropped-placement': ['timeline placement was dropped', 'timeline placements were dropped'],
  'flash-api-gap': ['Flash API call has no equivalent yet', 'Flash API calls have no equivalent yet'],
  'classes-not-considered': ['class of the file was not considered', 'classes of the file were not considered'],
  'embedded-swf': ['embedded SWF inside the file was not converted', 'embedded SWFs inside the file were not converted'],
  'child-swf': ['SWF next to the main file was not converted', 'SWFs next to the main file were not converted'],
};

/** An ActionScript 1/2 run counts script units where an AS3 run counts classes (docs/outcome.md). */
const AVM1_GAP_WORDS: Partial<Record<GapKind, [string, string]>> = {
  'untranslated-code': ['script was not translated', 'scripts were not translated'],
  'classes-not-considered': ['script file of the file was not considered', 'script files of the file were not considered'],
};

/** "3 classes were not translated": one line per gap kind with a count above 0. */
export function gapLines(gaps: JobOutcome['gaps'], avm1 = false): Array<{ kind: string; text: string }> {
  return gaps
    .filter((g) => g.count > 0)
    .map((g) => {
      const words = ((avm1 ? AVM1_GAP_WORDS[g.kind as GapKind] : undefined) ?? GAP_WORDS[g.kind as GapKind]) as [string, string] | undefined;
      const text = words === undefined ? `${g.count} × ${g.kind}` : `${g.count} ${g.count === 1 ? words[0] : words[1]}`;
      return { kind: g.kind, text };
    });
}

/**
 * The file is a loader around another SWF (an `embedded-swf` gap, docs/outcome.md "Wrapper files"):
 * the real movie is inside and was not converted, only the wrapper was. Null when there is none.
 */
export function wrapperLine(o: Pick<JobOutcome, 'embeddedSwfs' | 'gaps'>): string | null {
  const e = o.embeddedSwfs;
  const count = e?.count ?? o.gaps.find((g) => g.kind === 'embedded-swf')?.count ?? 0;
  if (count <= 0) return null;
  const size = e === null || e === undefined ? '' : `, ${(e.totalBytes / (1024 * 1024)).toFixed(1)} MiB`;
  const what = count === 1 ? 'another SWF' : `${count} other SWFs`;
  return `This file is a wrapper around ${what} (${count} embedded${size}), and ${count === 1 ? 'that SWF was' : 'those were'} not converted. The project holds only the wrapper, not the game inside it.`;
}

/**
 * The file was a wrapper and the SWF inside it was converted instead (docs/outcome.md "Wrapper files").
 * The original player still plays the uploaded file. Null when nothing was unwrapped.
 */
export function unwrapLine(o: Pick<JobOutcome, 'unwrapped'> | null): string | null {
  const steps = o?.unwrapped?.steps ?? [];
  if (steps.length === 0) return null;
  const last = steps[steps.length - 1];
  const ids = steps.length === 1 ? `id ${last.characterId}` : `ids ${steps.map((s) => s.characterId).join(' > ')}`;
  const where = steps.length === 1 ? 'the SWF inside it' : `the SWF ${steps.length} wrappers deep`;
  return `This file is a wrapper: ${where} (${ids}, ${(last.sizeBytes / (1024 * 1024)).toFixed(1)} MiB) was taken out and converted instead of the wrapper, whose own timeline and code are left out. The original player plays the file as uploaded.`;
}

/** "N of M classes translated" ("scripts" for an ActionScript 1/2 run), or null when the engine has no numbers or no candidates. */
export function classLine(n: OutcomeNumbers | null, avm1 = false): string | null {
  if (n === null || n.candidateClasses === 0) return null;
  const noun = avm1 ? `script${n.candidateClasses === 1 ? '' : 's'}` : `class${n.candidateClasses === 1 ? '' : 'es'}`;
  return `${n.translatedClasses} of ${n.candidateClasses} ${noun} translated`;
}

/**
 * "169 of 172 classes of the file were considered": the candidates (the classes that symbols and
 * imports reach) against every class of the file (docs/outcome.md, Classes considered). Null when all
 * were considered, when the file holds no total, or for an Outcome_File written before the fields
 * existed (they are then absent).
 */
export function consideredLine(n: Partial<Pick<OutcomeNumbers, 'consideredClasses' | 'totalClasses'>> | null, avm1 = false): string | null {
  const total = n?.totalClasses;
  const considered = n?.consideredClasses;
  if (typeof total !== 'number' || typeof considered !== 'number' || total <= 0 || considered >= total) return null;
  return `${considered} of ${total} ${avm1 ? 'script files' : 'classes'} of the file were considered`;
}

/** True when fewer than half of the candidate classes were translated: say the project will probably not run. */
export function fewTranslated(n: OutcomeNumbers | null): boolean {
  return n !== null && n.candidateClasses > 0 && n.translatedClasses * 2 < n.candidateClasses;
}

/** The engine found the file a readable SWF, so the original can be played in Ruffle. */
export function originalPlayable(o: JobOutcome | null): boolean {
  return o?.reasonCode !== 'not-swf' && o?.reasonCode !== 'damaged';
}

/** Stage size for the players, from the result or the Outcome facts; 550 × 400 when neither says. */
export function stageAspect(fromResult: { width: number; height: number } | null, o: JobOutcome | null): string {
  const s = fromResult ?? o?.facts?.stage ?? null;
  return s === null || s.width <= 0 || s.height <= 0 ? '550 / 400' : `${s.width} / ${s.height}`;
}

/**
 * A stage the run passed over and went on: it is `skipped` while a later stage ran (or runs). That is a stage not
 * run on purpose, not one a failure cut short ("not reached"). Gives the pipeline's own warning for that stage as
 * the reason (the last one), or null when it gave none; undefined when the stage ran or the run stopped before it.
 */
export function stageNotRun(
  job: { stages: ReadonlyArray<Pick<StageState, 'key' | 'status'>>; warnings: ReadonlyArray<{ stage: string; message: string }> },
  key: StageState['key'],
): { reason: string | null } | undefined {
  const i = job.stages.findIndex((s) => s.key === key);
  if (i < 0 || job.stages[i].status !== 'skipped') return undefined;
  const later = job.stages.slice(i + 1).some((s) => s.status !== 'pending' && s.status !== 'skipped');
  if (!later) return undefined;
  const said = job.warnings.filter((w) => w.stage === key);
  return { reason: said.length === 0 ? null : said[said.length - 1].message };
}

/**
 * True unless the result was not measured: the verify stage did not run, or it ran and compared nothing (no
 * Overall_Match and no Trace_Score). A job whose results were not read (null) is not judged here.
 */
export function wasMeasured(
  verify: Pick<StageState, 'status'> | undefined,
  results: Pick<ResultSummary, 'overallMatch' | 'traceScore'> | null,
): boolean {
  if (verify !== undefined && verify.status !== 'ok') return false;
  if (results === null) return true;
  return (results.overallMatch?.value ?? null) !== null || (results.traceScore?.value ?? null) !== null;
}

/**
 * The headline of a run that wrote a project. "It lives" needs evidence: at least half the classes
 * translated (below that the project will probably not run, and the headline says so soberly), and a
 * measured result (`measured`, see wasMeasured): a project nobody compared with the original gets a plain
 * headline that says so.
 */
export function resultHeadline(name: string, o: JobOutcome | null, measured = true): { title: string; sub: string; tone: 'alive' | 'partial' } {
  // A wrapper's real game is inside it and was not converted: never "It lives".
  if (o !== null && wrapperLine(o) !== null) {
    return { title: 'Only the wrapper rose.', sub: `${name} wraps another SWF that was not converted; the project holds only the wrapper.`, tone: 'partial' };
  }
  if (o?.outcome === 'converted-with-gaps' && fewTranslated(o.numbers)) {
    return { title: 'Partly raised.', sub: `${name} was only partly converted; the project will probably not run.`, tone: 'partial' };
  }
  if (!measured) {
    const what = o?.outcome === 'converted-with-gaps' ? 'a TypeScript + Vite + PixiJS project, with parts missing' : 'a TypeScript + Vite + PixiJS project';
    return { title: 'Raised, not measured.', sub: `${name} is now ${what}. It was not compared with the original, so nothing here says how close it is.`, tone: 'partial' };
  }
  if (o?.outcome === 'converted-with-gaps') {
    return { title: 'It lives, with gaps.', sub: `${name} is now a TypeScript + Vite + PixiJS project, with parts missing.`, tone: 'alive' };
  }
  return { title: 'It lives.', sub: `${name} is now a TypeScript + Vite + PixiJS project.`, tone: 'alive' };
}

/**
 * The source line of a zip upload: which file of the zip was converted and what came along with it. A zip job is
 * named after its main SWF, so without this line two different zips look the same. Null when the job is no zip.
 */
export function zipSourceText(zip: { main: string; copied: number | null; childSwfs: number | null } | null): string | null {
  if (zip === null) return null;
  const head = `uploaded zip, main file ${zip.main}`;
  if (zip.copied === null) return head;
  const files = zip.copied === 0 ? 'no other file copied' : `${zip.copied} other file${zip.copied === 1 ? '' : 's'} copied into the project`;
  const swfs = zip.childSwfs === null || zip.childSwfs === 0 ? '' : `, ${zip.childSwfs} other SWF${zip.childSwfs === 1 ? '' : 's'} left out`;
  return `${head}, ${files}${swfs}`;
}

/**
 * The line under the number of the "stayed in the grave" tile. The number is the count of rows in the list: entries
 * that say the same thing are one row there. When rows were merged the line also gives the count of entries, so the
 * tile never shows fewer things than the pipeline listed without saying so. The list holds more than features (a SWF
 * next to the main file is one entry). With nothing listed there is nothing to open and no link is offered.
 */
export function graveTileText(groups: number | null, entries: number = groups ?? 0): string {
  if (groups === null) return 'No list of what was left out was written.';
  if (groups === 0) return 'Nothing was listed as left out.';
  if (entries === groups) return `${groups === 1 ? 'entry' : 'entries'} in the list of what was left out. `;
  return `${groups === 1 ? 'different limit' : 'different limits'} in the list of what was left out, found in ${entries} places. `;
}

/** The stage size in pixels when the run or the file header gave one; null when neither did. */
export function stageSize(fromResult: { width: number; height: number } | null, o: JobOutcome | null): { width: number; height: number } | null {
  const s = fromResult ?? o?.facts?.stage ?? null;
  return s === null || !(s.width > 0) || !(s.height > 0) ? null : { width: s.width, height: s.height };
}

/**
 * Where a frame of the stage's own size goes so that it fills a box: the largest scale that keeps the whole stage
 * inside (aspect kept, nothing cut), and the offsets that centre it. A box without area gives scale 0.
 */
export function fitStage(box: { width: number; height: number }, stage: { width: number; height: number }): { scale: number; left: number; top: number } {
  if (!(box.width > 0) || !(box.height > 0) || !(stage.width > 0) || !(stage.height > 0)) return { scale: 0, left: 0, top: 0 };
  const scale = Math.min(box.width / stage.width, box.height / stage.height);
  return { scale, left: (box.width - stage.width * scale) / 2, top: (box.height - stage.height * scale) / 2 };
}
