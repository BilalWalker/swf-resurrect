// Hand translation of the FFDec export of test.swf in the shape of contract point 2: the button actions of
// DefineButton2 2 (`this` is the timeline that holds the button). Written by hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { buttonUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  buttonUnit('DefineButton2_2/press', 2, ['press'], (self, s, rt) => {
    s.trace(rt.add(rt.add(rt.add(rt.add('pressed (', self?._xmouse), ', '), self?._ymouse), ')'));
  }),
  buttonUnit('DefineButton2_2/release', 2, ['release'], (self, s, rt) => {
    s.trace(rt.add(rt.add(rt.add(rt.add('released (', self?._xmouse), ', '), self?._ymouse), ')'));
  }),
  buttonUnit('DefineButton2_2/releaseOutside', 2, ['releaseOutside'], (self, s, rt) => {
    s.trace(rt.add(rt.add(rt.add(rt.add('released outside (', self?._xmouse), ', '), self?._ymouse), ')'));
  }),
];
