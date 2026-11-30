// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 1'));
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 2'));
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 3'));
    s.stop();
  }),
  frameUnit('DefineSprite_2/frame_1', 2, 1, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 1'));
  }),
  frameUnit('DefineSprite_2/frame_2', 2, 2, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 2'));
  }),
  frameUnit('DefineSprite_2/frame_3', 2, 3, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 3'));
    s.stop();
  }),
  frameUnit('DefineSprite_3/frame_1', 3, 1, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 1'));
  }),
  frameUnit('DefineSprite_3/frame_2', 3, 2, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 2'));
  }),
  frameUnit('DefineSprite_3/frame_3', 3, 3, (self, s, rt) => {
    s.trace(rt.add(self, ': frame 3'));
    s.stop();
  }),
];
