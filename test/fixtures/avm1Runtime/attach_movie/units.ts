// Hand translation of the FFDec export of test.swf in the shape of contract point 2. The export table (ExportAssets:
// character 2 is "Clip") is passed to startAvm1 by the test. Written by hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('// mc = _root.attachMovie("Clip", "clip", 0)');
    s.mc = s._root?.attachMovie?.('Clip', 'clip', 0);
    s.trace('// clip');
    s.trace(s.clip);
    s.trace('');
    s.trace('// clip == mc');
    s.trace(rt.eq(s.clip, s.mc));
    s.trace('');
    s.trace('// mc._x');
    s.trace(s.mc?._x);
    s.trace('');
    s.trace('// mc._y');
    s.trace(s.mc?._y);
    s.trace('');
    s.trace('// mc = _root.attachMovie("BOGUS", "clip", 0)');
    s.mc = s._root?.attachMovie?.('BOGUS', 'clip', 0);
    s.trace('// mc');
    s.trace(s.mc);
    s.trace('');
    s.trace('// clip == mc');
    s.trace(rt.eq(s.clip, s.mc));
    s.trace('');
    s.trace('// mc = _root.attachMovie("Clip", "clip", 0, {_x: 100, _y: 50, foo: "foo"})');
    s.mc = s._root?.attachMovie?.('Clip', 'clip', 0, { _x: 100, _y: 50, foo: 'foo' });
    s.trace('// clip == mc');
    s.trace(rt.eq(s.clip, s.mc));
    s.trace('');
    s.trace('// mc._x');
    s.trace(s.mc?._x);
    s.trace('');
    s.trace('// mc._y');
    s.trace(s.mc?._y);
    s.trace('');
    s.trace('// mc.foo');
    s.trace(s.mc?.foo);
    s.trace('');
    s.trace('// mc = _root.attachMovie("Clip", "clip", -1)');
    s.mc = s._root?.attachMovie?.('Clip', 'clip', -1);
    s.trace('// clip == mc');
    s.trace(rt.eq(s.clip, s.mc));
    s.trace('');
    s.trace('// mc._x');
    s.trace(s.mc?._x);
    s.trace('');
    s.trace('// mc._y');
    s.trace(s.mc?._y);
    s.trace('');
    s.trace('// mc2 = _root.attachMovie("Clip", "clip2", 2130690044)');
    s.mc2 = s._root?.attachMovie?.('Clip', 'clip2', 2130690044);
    s.trace('// mc2');
    s.trace(s.mc2);
    s.trace('');
    s.trace('// mc3 = _root.attachMovie("Clip", "clip2", 2130690045)');
    s.mc3 = s._root?.attachMovie?.('Clip', 'clip2', 2130690045);
    s.trace('// mc3');
    s.trace(s.mc3);
    s.trace('');
    s.trace('// mc4 = _root.attachMovie("cLiP", "clip2", 33)');
    s.mc4 = s._root?.attachMovie?.('cLiP', 'clip4', 33);
    s.trace('// mc4');
    s.trace(s.mc4);
    s.trace('');
  }),
  frameUnit('DefineSprite_2_Clip/frame_1', 2, 1, (self, s, rt) => {
    s.trace(rt.add('/// Frame 1 of ', self?._name));
  }),
];
