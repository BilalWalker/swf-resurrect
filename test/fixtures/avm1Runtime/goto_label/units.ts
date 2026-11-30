// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('// frame 1');
    s.trace("// gotoAndStop('INVALID')");
    s.gotoAndStop('INVALID');
    s.trace(s._currentframe);
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.trace('// frame 2');
    s.trace("// gotoAndPlay('SomeFrame')");
    s.gotoAndStop('SomeFrame');
    s.play();
    s.trace(s._currentframe);
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace('// frame 3');
  }),
  frameUnit('frame_4', 'root', 4, (self, s, rt) => {
    s.trace('// frame 4');
    s.stop();
    s.trace('// clip.run()');
    rt.set(s.clip, 'run', rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace("   // gotoAndStop('END')");
      s.gotoAndStop('END');
      s.trace(s._currentframe);
    }));
    s.clip?.play?.();
  }),
  frameUnit('frame_5', 'root', 5, (self, s, rt) => {
    s.trace('// frame 5');
    s.play();
    s.trace("// gotoAndStop('BADÀ')");
    s.gotoAndStop('BADÀ');
    s.trace(s._currentframe);
    s.trace("// gotoAndStop('SomeFrame')");
    s.gotoAndStop('SomeFrame');
    s.trace(s._currentframe);
  }),
  frameUnit('frame_6', 'root', 6, (self, s, rt) => {
    s.trace('// frame 6');
  }),
  frameUnit('frame_7', 'root', 7, (self, s, rt) => {
    s.trace('// frame 7');
  }),
  frameUnit('DefineSprite_2/frame_1', 2, 1, (self, s, rt) => {
    s.stop();
  }),
  frameUnit('DefineSprite_2/frame_2', 2, 2, (self, s, rt) => {
    s.run?.();
  }),
];
