// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { clipEventUnit, frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    rt.set(s.clip, 'onUnload', rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('unload handler');
      s._root?.stop?.();
      s.trace('unload handler end');
    }));
  }),
  clipEventUnit('frame_1/PlaceObject2_2_1/unload', 'root', 1, 1, ['unload'], (self, s, rt) => {
    s.trace('unload clipEvent');
    s._root?.stop?.();
    s.trace('unload clipEvent end');
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.stop();
  }),
];
