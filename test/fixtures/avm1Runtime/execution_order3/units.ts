// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('root frame 1');
    s.trace('gotoAndPlay(3)');
    s.gotoAndStop(3);
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace('root frame 3');
    s.stop();
  }),
  frameUnit('DefineSprite_2/frame_1', 2, 1, (self, s, rt) => {
    s.trace('childA frame 1');
  }),
];
