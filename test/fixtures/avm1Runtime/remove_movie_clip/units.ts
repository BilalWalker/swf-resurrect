// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator. Note: Convert does not place the two dynamic text fields (txt1, txt2), so their lines pass because
// the names are undefined from the start, not because removeMovieClip removed them.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('// RemoveSprite');
    s.clip?.duplicateMovieClip?.('clip1', 1);
    s.trace(s.clip1);
    s.removeMovieClip(s.clip1);
    s.trace(s.clip1);
    s.trace('// MovieClip.removeMovieClip');
    s.clip?.duplicateMovieClip?.('clip2', 2);
    s.trace(s.clip2?.getDepth?.());
    s.trace(s.clip2);
    s.clip2?.removeMovieClip?.();
    s.trace(s.clip2);
    s.trace('// Trying to remove static clip');
    s.trace(s.clip);
    s.clip?.removeMovieClip?.();
    s.removeMovieClip(s.clip);
    s.trace(s.clip);
    s.trace('// Remove wacky depths');
    s.clip?.duplicateMovieClip?.('clip3', -1);
    s.trace(s.clip3);
    s.clip3?.removeMovieClip?.();
    s.removeMovieClip(s.clip3);
    s.trace(s.clip3);
    s.createEmptyMovieClip('clip4', 2130690031);
    s.trace(s.clip4);
    s.clip4?.removeMovieClip?.();
    s.trace(s.clip4);
    s.createEmptyMovieClip('clip5', 2130690032);
    s.trace(s.clip5);
    s.clip5?.removeMovieClip?.();
    s.removeMovieClip(s.clip5);
    s.trace(s.clip5);
    s.trace('');
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.stop();
    s.trace('// removeMovieClip(txt1)');
    s.clip?.swapDepths?.(0);
    s.clip?.swapDepths?.(s.txt1);
    s.removeMovieClip(s.txt1);
    s.trace(s.txt1);
    s.trace('');
    s.trace('// removeMovieClip(button1)');
    s.clip?.swapDepths?.(0);
    s.clip?.swapDepths?.(s.button1);
    s.removeMovieClip(s.button1);
    s.trace(s.button1);
    s.trace('');
    s.remove = s.MovieClip?.prototype?.removeMovieClip;
    s.trace('// removeMovieClip.apply(txt2);');
    s.clip?.swapDepths?.(0);
    s.clip?.swapDepths?.(s.txt2);
    s.remove?.apply?.(s.txt2);
    s.trace(s.txt2);
    s.trace('');
    s.remove = s.MovieClip?.prototype?.removeMovieClip;
    s.trace('// removeMovieClip.apply(button2);');
    s.clip?.swapDepths?.(0);
    s.clip?.swapDepths?.(s.button2);
    s.remove?.apply?.(s.button2);
    s.trace(s.button2);
    s.trace('');
  }),
];
