// Hand translation of the FFDec export of test.swf in the shape of contract point 2. FFDec prints the scene form of
// `gotoAndPlay("Scene 2", n)` as `gotoAndPlay(13, n)` (the scene's frame offset); it is kept as printed. Written by
// hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.gotoPlay = rt.fn(self, s, function (this: any, n?: any) {
      const self = this;
      s.trace(rt.add(rt.add('// gotoAndPlay(', n), ')'));
      s.gotoAndPlay(n);
      s.trace(s._currentframe);
    });
    s.gotoStop = rt.fn(self, s, function (this: any, n?: any) {
      const self = this;
      s.trace(rt.add(rt.add('// gotoAndStop(', n), ')'));
      s.gotoAndStop(n);
      s.trace(s._currentframe);
    });
    s.gotoPlayScene = rt.fn(self, s, function (this: any, n?: any) {
      const self = this;
      s.trace(rt.add(rt.add("// gotoAndPlay('Scene 2', ", n), ')'));
      s.gotoAndPlay(13, n);
      s.trace(s._currentframe);
    });
    s.gotoStopScene = rt.fn(self, s, function (this: any, n?: any) {
      const self = this;
      s.trace(rt.add(rt.add("// gotoAndStop('Scene 2', ", n), ')'));
      s.gotoAndStop(13, n);
      s.trace(s._currentframe);
    });
    s.trace('// frame 1');
    s.gotoPlay?.(2);
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.trace('// frame 2');
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace('// frame 3');
    s.gotoStop?.(0);
    s.gotoStop?.(-100);
    s.gotoStop?.('invalid');
    s.gotoStop?.(s.NaN);
    s.gotoStop?.(4.123);
  }),
  frameUnit('frame_4', 'root', 4, (self, s, rt) => {
    s.trace('// frame 4');
    s.stop();
    s.trace('// clip.run()');
    rt.set(s.clip, 'run', rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('   // gotoAndStop(4294967301)');
      const _loc1_: any = 4294967301;
      s.gotoAndStop(_loc1_);
      s.trace(s._currentframe);
    }));
    s.clip?.play?.();
  }),
  frameUnit('frame_5', 'root', 5, (self, s, rt) => {
    s.trace('// frame 5');
    s.stop();
    s.gotoPlay?.('SomeFrame');
  }),
  frameUnit('frame_10', 'root', 10, (self, s, rt) => {
    s.trace('// frame 10');
    s.gotoStop?.('someframe2');
  }),
  frameUnit('frame_11', 'root', 11, (self, s, rt) => {
    s.trace('// frame 11');
    s.gotoStop?.(undefined);
    s.gotoStop?.(false);
  }),
  frameUnit('frame_12', 'root', 12, (self, s, rt) => {
    s.trace('// frame 12');
  }),
  frameUnit('frame_13', 'root', 13, (self, s, rt) => {
    s.trace('// frame 13');
    s.gotoPlayScene?.(1);
  }),
  frameUnit('frame_14', 'root', 14, (self, s, rt) => {
    s.trace('// Scene 2 frame 1');
    s.gotoPlayScene?.(3);
  }),
  frameUnit('frame_16', 'root', 16, (self, s, rt) => {
    s.trace('// Scene 2 frame 3');
  }),
  frameUnit('frame_17', 'root', 17, (self, s, rt) => {
    s.trace('// Scene 2 frame 4');
    s.stop();
    s.gotoStopScene?.('SomeFrame2');
  }),
  frameUnit('frame_19', 'root', 19, (self, s, rt) => {
    s.trace('// Scene 2 frame 6');
  }),
  frameUnit('frame_24', 'root', 24, (self, s, rt) => {
    s.trace('// Scene 2 frame 11');
    s.gotoStopScene?.(9999);
  }),
  frameUnit('frame_28', 'root', 28, (self, s, rt) => {
    s.trace('// Scene 2 frame 15');
  }),
  frameUnit('DefineSprite_2/frame_1', 2, 1, (self, s, rt) => {
    s.stop();
  }),
  frameUnit('DefineSprite_2/frame_2', 2, 2, (self, s, rt) => {
    s.run?.();
  }),
];
