// Contract point 6 for Stream 4: hand-written translations of Ruffle AVM1 reference tests, run on the AVM1 runtime with
// the Scene_JSON our Convert made from each test.swf, give the test's output.txt line for line.
import { describe, expect, it } from 'vitest';
import { runFixture, type HandUnit } from '../support/avm1RuntimeHarness';
import { units as gotoFrame } from '../fixtures/avm1Runtime/goto_frame/units';
import { units as gotoFrame2 } from '../fixtures/avm1Runtime/goto_frame2/units';
import { units as gotoFrameNumber } from '../fixtures/avm1Runtime/goto_frame_number/units';
import { units as gotoLabel } from '../fixtures/avm1Runtime/goto_label/units';
import { units as gotoMethods } from '../fixtures/avm1Runtime/goto_methods/units';
import { units as timelineFunctionDef } from '../fixtures/avm1Runtime/timeline_function_def/units';
import { units as clipEvents } from '../fixtures/avm1Runtime/clip_events/units';
import { units as setInterval } from '../fixtures/avm1Runtime/set_interval/units';
import { units as executionOrder1 } from '../fixtures/avm1Runtime/execution_order1/units';
import { units as executionOrder2 } from '../fixtures/avm1Runtime/execution_order2/units';
import { units as executionOrder3 } from '../fixtures/avm1Runtime/execution_order3/units';
import { units as executionOrder4 } from '../fixtures/avm1Runtime/execution_order4/units';
import { units as attachMovie } from '../fixtures/avm1Runtime/attach_movie/units';
import { units as duplicateMovieClip } from '../fixtures/avm1Runtime/duplicate_movie_clip/units';
import { units as removeMovieClip } from '../fixtures/avm1Runtime/remove_movie_clip/units';
import { units as buttonChildren } from '../fixtures/avm1Runtime/button_children/units';
import { units as mouseEvents } from '../fixtures/avm1Runtime/mouse_events/units';
import { units as unloadClipEvent } from '../fixtures/avm1Runtime/unload_clip_event/units';
import { units as extendsChain } from '../fixtures/avm1Runtime/extends_chain/units';
import { units as clipEventPropagationOrder } from '../fixtures/avm1Runtime/clip_event_propagation_order/units';
import { units as mouseListeners } from '../fixtures/avm1Runtime/mouse_listeners/units';

interface Case {
  name: string;
  units: HandUnit[];
  swfVersion: number;
  /** ExportAssets of the SWF (read from FFDec's dump), for attachMovie and registerClass. */
  exports?: Record<string, number>;
}

const CASES: Case[] = [
  { name: 'goto_frame', units: gotoFrame, swfVersion: 15 },
  { name: 'goto_frame2', units: gotoFrame2, swfVersion: 15 },
  { name: 'goto_frame_number', units: gotoFrameNumber, swfVersion: 15 },
  { name: 'goto_label', units: gotoLabel, swfVersion: 15 },
  { name: 'goto_methods', units: gotoMethods, swfVersion: 15 },
  { name: 'timeline_function_def', units: timelineFunctionDef, swfVersion: 7 },
  { name: 'clip_events', units: clipEvents, swfVersion: 15 },
  { name: 'set_interval', units: setInterval, swfVersion: 15 },
  { name: 'execution_order1', units: executionOrder1, swfVersion: 15 },
  { name: 'execution_order2', units: executionOrder2, swfVersion: 15 },
  { name: 'execution_order3', units: executionOrder3, swfVersion: 15 },
  { name: 'execution_order4', units: executionOrder4, swfVersion: 15 },
  { name: 'attach_movie', units: attachMovie, swfVersion: 15, exports: { Clip: 2 } },
  { name: 'duplicate_movie_clip', units: duplicateMovieClip, swfVersion: 15 },
  { name: 'remove_movie_clip', units: removeMovieClip, swfVersion: 15 },
  { name: 'button_children', units: buttonChildren, swfVersion: 15 },
  { name: 'mouse_events', units: mouseEvents, swfVersion: 8 },
  { name: 'unload_clip_event', units: unloadClipEvent, swfVersion: 15 },
  { name: 'extends_chain', units: extendsChain, swfVersion: 7 },
  {
    name: 'clip_event_propagation_order',
    units: clipEventPropagationOrder,
    swfVersion: 8,
    exports: { '__Packages.Main': 2, '__Packages.Child': 3, main: 4, '__Packages.swfmill.registerClass.main': 5, child: 6, '__Packages.swfmill.registerClass.child': 7 },
  },
  { name: 'mouse_listeners', units: mouseListeners, swfVersion: 6 },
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
