// Hand translation of the FFDec export of test.swf in the shape of contract point 2. The global form
// `duplicateMovieClip("src", "clip1", 16384)` keeps the depth FFDec prints (the compiler's 16384 added). Written by
// hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { clipEventUnit, frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.mc = s.src?.duplicateMovieClip?.('clip', 0, { init: 'init' });
    rt.set(s.mc, '_y', 100);
    s.trace(s.mc);
    s.trace(rt.eq(s.mc, s.clip));
    s.trace(s.mc?._x);
    s.trace(s.mc?._y);
    s.trace(s.mc?.init);
    s.src?.gotoAndStop?.(2);
    rt.set(s.src, 'foo', 'FOO');
    rt.set(s.src, '_x', 50);
    s.duplicateMovieClip('src', 'clip1', 16384);
    rt.set(s.clip, '_y', 100);
    s.trace(s.clip1);
    s.trace(s.clip1?.foo);
    s.trace(s.clip1?._x);
    s.trace(s.clip1?._currentframe);
    s.trace(s.clip);
    s.duplicateMovieClip('src', 'clip2', 2130706428);
    s.trace(s.clip2);
    rt.set(s.clip2, '_x', 200);
    s.duplicateMovieClip('src', 'clip3', 2130706429);
    rt.set(s.clip3, '_x', 300);
    s.trace(s.clip3);
    s.target = {
      toString: rt.fn(self, s, function (this: any) {
        const self = this;
        s.trace('target.toString() called');
        return 'clip4';
      }),
    };
    s.depth = {
      valueOf: rt.fn(self, s, function (this: any) {
        const self = this;
        s.trace('depth.valueOf() called');
        return 1;
      }),
    };
    s.src?.duplicateMovieClip?.(s.target, s.depth);
    s.duplicateMovieClip('src', s.target, rt.add(16384, s.depth));
  }),
  clipEventUnit('frame_1/PlaceObject2_3_1/load', 'root', 1, 1, ['load'], (self, s, rt) => {
    s.trace(rt.add('load: ', s._name));
  }),
  frameUnit('DefineSprite_3/frame_1', 3, 1, (self, s, rt) => {
    s.stop();
  }),
];
