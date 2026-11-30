// Hand translation of the FFDec export of test.swf in the shape of contract point 2 (one `(self, s, rt) => void` per
// unit). Written by hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.global_function = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('Global function call');
    });
    s.trace('timeline frame 1');
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.global_trace = rt.fn(self, s, function (this: any, str?: any) {
      const self = this;
      s.trace(rt.add('Global trace called: ', str));
    });
    s.trace('timeline frame 2');
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace('timeline frame 3');
    s.global_function?.();
    s.trace('just called global function');
    s.global_trace?.('traced from frame 3!');
    s.trace('just called local function');
    s.stop();
  }),
  frameUnit('DefineSprite_3_child/frame_1', 3, 1, (self, s, rt) => {
    s.trace('child frame 1');
  }),
  frameUnit('DefineSprite_3_child/frame_2', 3, 2, (self, s, rt) => {
    s.trace('child frame 2');
  }),
  frameUnit('DefineSprite_3_child/frame_3', 3, 3, (self, s, rt) => {
    s.trace('child frame 3');
    s.stop();
  }),
];
