// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('root frame 1');
    s.trace('gotoAndPlay(2)');
    s.gotoAndStop(2);
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.trace('root 2');
    s.stop();
  }),
  frameUnit('DefineSprite_2/frame_1', 2, 1, (self, s, rt) => {
    s.trace('childA frame 1');
  }),
  frameUnit('DefineSprite_2/frame_2', 2, 2, (self, s, rt) => {
    s.trace('childA frame 2');
    s.stop();
  }),
  frameUnit('DefineSprite_3/frame_1', 3, 1, (self, s, rt) => {
    s.trace('childB frame 1');
  }),
  frameUnit('DefineSprite_3/frame_2', 3, 2, (self, s, rt) => {
    s.trace('childB frame 2');
    s.stop();
  }),
];
