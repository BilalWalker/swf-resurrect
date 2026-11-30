// Result-page words for a wrapper whose inner SWF was converted (docs/outcome.md "Wrapper files").
import { describe, expect, it } from 'vitest';
import { resultHeadline, unwrapLine, wrapperLine } from '../../web/client/src/outcomeText';
import { parseOutcomeText } from '../../web/server/outcome';
import { serialiseOutcome } from '../../src/outcome/outcomeFile';
import { EXAMPLES } from '../support/outcomeExamples';

const step = (characterId: number, sizeBytes: number) => ({ characterId, signature: 'CWS' as const, version: 10, sizeBytes });
const unwrapped = { wrapper: { signature: 'FWS' as const, version: 10, sizeBytes: 7350000 }, steps: [step(46, 7349081)] };

describe('unwrap on the result page', () => {
  it('says which SWF inside the wrapper was converted, and that the original plays the upload', () => {
    expect(unwrapLine({ unwrapped })).toBe(
      'This file is a wrapper: the SWF inside it (id 46, 7.0 MiB) was taken out and converted instead of the wrapper, whose own timeline and code are left out. The original player plays the file as uploaded.',
    );
    expect(unwrapLine({ unwrapped: { ...unwrapped, steps: [step(46, 5), step(3, 2 * 1024 * 1024)] } })).toContain(
      'the SWF 2 wrappers deep (ids 46 > 3, 2.0 MiB) was taken out and converted',
    );
    expect(unwrapLine({ unwrapped: null })).toBeNull();
    expect(unwrapLine({})).toBeNull();
    expect(unwrapLine(null)).toBeNull();
  });

  it('the server passes the field through; an Outcome_File without it reads as none', () => {
    const withIt = parseOutcomeText(serialiseOutcome({ ...EXAMPLES.converted, unwrapped }));
    expect(withIt.ok && withIt.outcome.unwrapped).toEqual(unwrapped);
    const without = parseOutcomeText(serialiseOutcome(EXAMPLES.converted));
    expect(without.ok && without.outcome.unwrapped).toBeNull();
  });

  it('an unwrapped run with no embedded SWF left is not "only the wrapper"', () => {
    const r = parseOutcomeText(serialiseOutcome({ ...EXAMPLES.converted, unwrapped }));
    if (!r.ok) throw new Error(r.message);
    expect(wrapperLine(r.outcome)).toBeNull();
    expect(resultHeadline('w.swf', r.outcome).title).toBe('It lives.');
  });
});
