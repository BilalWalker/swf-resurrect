// Contract point 6 for Stream 4: hand-written translations of Ruffle AVM1 reference tests, run on the AVM1 runtime with
// the Scene_JSON our Convert made from each test.swf, give the test's output.txt line for line.
import { describe, expect, it } from 'vitest';
import { runFixture, type HandUnit } from '../support/avm1RuntimeHarness';
import { units as gotoFrame } from '../fixtures/avm1Runtime/goto_frame/units';
import { units as timelineFunctionDef } from '../fixtures/avm1Runtime/timeline_function_def/units';
import { units as clipEvents } from '../fixtures/avm1Runtime/clip_events/units';
import { units as setInterval } from '../fixtures/avm1Runtime/set_interval/units';

const CASES: Array<{ name: string; units: HandUnit[]; swfVersion: number; exports?: Record<string, number> }> = [
  { name: 'goto_frame', units: gotoFrame, swfVersion: 15 },
  { name: 'timeline_function_def', units: timelineFunctionDef, swfVersion: 7 },
  { name: 'clip_events', units: clipEvents, swfVersion: 15 },
  { name: 'set_interval', units: setInterval, swfVersion: 15 },
];

describe('AVM1 runtime on Ruffle reference tests (hand-written units)', () => {
  for (const c of CASES) {
    it(`${c.name}: the trace equals output.txt`, () => {
      const run = runFixture(c.name, c.units, { swfVersion: c.swfVersion, exports: c.exports });
      expect(run.errors).toEqual([]);
      expect(run.lines).toEqual(run.expected);
    });
  }
});
