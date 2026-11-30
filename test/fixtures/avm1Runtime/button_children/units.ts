// Hand translation of the FFDec export of test.swf in the shape of contract point 2. Written by hand, not by the
// translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace(' // button._width:');
    s.trace(s.button?._width);
  }),
  frameUnit('DefineSprite_2/frame_1', 2, 1, (self, s, rt) => {
    s.trace('// clip _name:');
    s.trace(s._name);
    s.trace('// clip -> parent:');
    s.trace(s._parent);
    s.n = s._name;
    s.trace('// clip -> parent -> clip:');
    s.trace(s._parent?.[s.n]?._name);
  }),
];
