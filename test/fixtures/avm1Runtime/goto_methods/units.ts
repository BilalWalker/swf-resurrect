// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('// clip.gotoAndStop(999)');
    s.clip?.gotoAndStop?.(999);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndStop(0)');
    s.clip?.gotoAndStop?.(0);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(1)');
    s.clip?.gotoAndPlay?.(1);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(2147483648)');
    s.clip?.gotoAndPlay?.(2147483648);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(1)');
    s.clip?.gotoAndPlay?.(1);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(4294967298)');
    s.clip?.gotoAndPlay?.(4294967298);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(1)');
    s.clip?.gotoAndPlay?.(1);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(-2147483648)');
    s.clip?.gotoAndPlay?.(-2147483648);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(1)');
    s.clip?.gotoAndPlay?.(1);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(-2147483647)');
    s.clip?.gotoAndPlay?.(-2147483647);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndPlay(-99)');
    s.clip?.gotoAndPlay?.(-99);
    s.trace(s.clip?._currentframe);
    s.trace('// clip.prevFrame()');
    s.clip?.prevFrame?.();
    s.trace(s.clip?._currentframe);
    s.trace('// clip.prevFrame()');
    s.clip?.prevFrame?.();
    s.trace(s.clip?._currentframe);
    s.trace('// clip.prevFrame()');
    s.clip?.prevFrame?.();
    s.trace(s.clip?._currentframe);
    s.trace('// clip.gotoAndStop(NaN)');
    s.clip?.gotoAndStop?.(s.NaN);
    s.trace(s.clip?._currentframe);
    s.trace("// clip.gotoAndStop('BAD')");
    s.clip?.gotoAndStop?.('BAD');
    s.trace(s.clip?._currentframe);
    s.trace("// clip.gotoAndStop('TheFrame')");
    s.clip?.gotoAndStop?.('FrameLabel');
    s.trace(s.clip?._currentframe);
    s.trace('// clip.nextFrame()');
    s.clip?.nextFrame?.();
    s.trace(s.clip?._currentframe);
    s.trace('// clip.nextFrame()');
    s.clip?.nextFrame?.();
    s.trace(s.clip?._currentframe);
    s.o = {
      toString: rt.fn(self, s, function (this: any) {
        const self = this;
        return 'TheFrame';
      }),
    };
    s.trace("// clip.gotoAndStop({toString: function() { return 'TheFrame' }})");
    s.clip?.gotoAndStop?.(s.o);
    s.trace(s.clip?._currentframe);
  }),
  frameUnit('DefineSprite_3/frame_1', 3, 1, (self, s, rt) => {
    s.stop();
  }),
];
