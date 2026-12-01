// "It lives" needs a measured result, and a stage the run passed over on purpose says "not run", not "not reached".
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { JobOutcome, ScoreSummary, StageState } from '../../web/shared/api';
import { NOT_RUN_TEXT, STATUS_TEXT, notRunDetail } from '../../web/client/src/labels';
import { resultHeadline, stageNotRun, wasMeasured } from '../../web/client/src/outcomeText';

const KEYS = ['unpack', 'convert', 'translate', 'emit', 'typecheck', 'verify', 'build'] as const;
const stages = (status: StageState['status'][]): StageState[] => KEYS.map((key, i) => ({ key, status: status[i] ?? 'skipped', detail: null, facts: {} }));
const score = (value: number | null, reasons: string[] = []): ScoreSummary => ({ value, reasons, basis: null });
const outcome = (o: JobOutcome['outcome']): JobOutcome => ({
  outcome: o, reasonCode: null, reason: '', numbers: null, gaps: [], facts: null, obfuscation: null, referenceId: null, runLimitS: 300, embeddedSwfs: null,
});

describe('stageNotRun', () => {
  it('is a skipped stage followed by a stage that ran, with the last warning for it', () => {
    const job = { stages: stages(['ok', 'ok', 'ok', 'ok', 'ok', 'skipped', 'ok']), warnings: [{ stage: 'verify', message: 'first' }, { stage: 'emit', message: 'x' }, { stage: 'verify', message: 'why' }] };
    expect(stageNotRun(job, 'verify')).toEqual({ reason: 'why' });
    expect(stageNotRun({ ...job, warnings: [] }, 'verify')).toEqual({ reason: null });
    // While the preview build runs after the pipeline ended, it is already "not run".
    expect(stageNotRun({ stages: stages(['ok', 'ok', 'ok', 'ok', 'ok', 'skipped', 'running']), warnings: [] }, 'verify')).toEqual({ reason: null });
  });

  it('is undefined for a stage that ran, and for one a failure or a refusal cut short', () => {
    expect(stageNotRun({ stages: stages(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']), warnings: [] }, 'verify')).toBeUndefined();
    expect(stageNotRun({ stages: stages(['ok', 'ok', 'failed']), warnings: [] }, 'verify')).toBeUndefined();
    expect(stageNotRun({ stages: stages(['refused']), warnings: [{ stage: 'verify', message: 'x' }] }, 'verify')).toBeUndefined();
  });

  it('never calls a stage "not run" unless a later stage ran (any stage states)', () => {
    const status = fc.constantFrom<StageState['status']>('pending', 'running', 'ok', 'warn', 'failed', 'refused', 'skipped');
    fc.assert(
      fc.property(fc.array(status, { minLength: 7, maxLength: 7 }), fc.constantFrom(...KEYS), (st, key) => {
        const s = stages(st);
        const r = stageNotRun({ stages: s, warnings: [] }, key);
        const i = KEYS.indexOf(key);
        const expected = s[i].status === 'skipped' && s.slice(i + 1).some((x) => x.status !== 'pending' && x.status !== 'skipped');
        expect(r !== undefined).toBe(expected);
      }),
    );
  });

  it('has its own words, apart from "not reached"', () => {
    expect(NOT_RUN_TEXT).toBe('not run');
    expect(STATUS_TEXT.skipped).toBe('not reached');
    expect(notRunDetail('verify', null)).toBe('This run was not compared with the original, so there is no match score.');
    expect(notRunDetail('verify', 'a reason')).toBe('This run was not compared with the original, so there is no match score. The pipeline said: a reason');
  });
});

describe('wasMeasured and the headline', () => {
  it('needs a verify stage that ran and a value from it', () => {
    const ok = { status: 'ok' as const };
    expect(wasMeasured(ok, { overallMatch: score(100), traceScore: score(null, ['no-reference-trace']) })).toBe(true);
    expect(wasMeasured(ok, { overallMatch: score(null, ['render-failed']), traceScore: score(87) })).toBe(true);
    expect(wasMeasured(ok, { overallMatch: score(null, ['render-failed']), traceScore: score(null, ['no-reference-trace']) })).toBe(false);
    expect(wasMeasured(ok, { overallMatch: null, traceScore: null })).toBe(false);
    expect(wasMeasured({ status: 'skipped' }, { overallMatch: null, traceScore: null })).toBe(false);
    expect(wasMeasured({ status: 'skipped' }, null)).toBe(false);
    // Results not read: not judged (an older job); the verify stage decides.
    expect(wasMeasured(ok, null)).toBe(true);
  });

  it('never says "It lives" for a result that was not measured', () => {
    for (const o of ['converted', 'converted-with-gaps'] as const) {
      const head = resultHeadline('a.swf', outcome(o), false);
      expect(head.title).toBe('Raised, not measured.');
      expect(head.tone).toBe('partial');
      expect(head.sub).toContain('It was not compared with the original');
    }
    expect(resultHeadline('a.swf', outcome('converted-with-gaps'), false).sub).toContain('with parts missing');
    expect(resultHeadline('a.swf', outcome('converted'), true).title).toBe('It lives.');
    expect(resultHeadline('a.swf', outcome('converted')).title).toBe('It lives.');
  });
});
