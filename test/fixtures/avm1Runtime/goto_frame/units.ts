// Hand translation of the FFDec export of test.swf (scripts/frame_N/DoAction.as, scripts/DefineSprite_2/...), in the
// shape of contract point 2: one `(self, s, rt) => void` function per unit. Written by hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('// frame 1');
    s.gotoAndPlay(2);
    s.trace(s._currentframe);
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.trace('// frame 2');
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace('// frame 3');
    s.trace('// gotoAndStop(4)');
    s.gotoAndStop(4);
    s.trace(s._currentframe);
  }),
  frameUnit('frame_4', 'root', 4, (self, s, rt) => {
    s.trace('// frame 4');
    s.stop();
    s.trace('// clip.run()');
    rt.set(s.clip, 'run', rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('   // gotoAndStop(5)');
      s.gotoAndStop(5);
      s.trace(s._currentframe);
    }));
    s.clip?.play?.();
  }),
  frameUnit('frame_5', 'root', 5, (self, s, rt) => {
    s.trace('// frame 5');
    s.play();
    s.trace('// gotoAndStop(999)');
    s.gotoAndStop(999);
  }),
  frameUnit('frame_6', 'root', 6, (self, s, rt) => {
    s.trace('// frame 6');
  }),
  frameUnit('DefineSprite_2/frame_1', 2, 1, (self, s, rt) => {
    s.stop();
  }),
  frameUnit('DefineSprite_2/frame_2', 2, 2, (self, s, rt) => {
    s.run?.();
  }),
];
