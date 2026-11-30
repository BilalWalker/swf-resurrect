// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('// frame 1');
    s.gotoAndStop('/:3');
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.trace('// frame 2');
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace('// frame 3');
    s.test?.gotoAndStop?.('/:5');
  }),
  frameUnit('frame_4', 'root', 4, (self, s, rt) => {
    s.trace('// frame 4');
  }),
  frameUnit('frame_5', 'root', 5, (self, s, rt) => {
    s.trace('// frame 5');
  }),
];
