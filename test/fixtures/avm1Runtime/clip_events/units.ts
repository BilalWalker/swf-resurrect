// Hand translation of the FFDec export of test.swf in the shape of contract point 2 (one `(self, s, rt) => void` per
// unit). Clip events are owned by their placement: root frame 2 depth 1 (`clip`, sprite 4) and sprite 4 frame 1
// depth 2 (the child, sprite 3). Written by hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { clipEventUnit, frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('frame 1');
  }),
  frameUnit('frame_2', 'root', 2, (self, s, rt) => {
    s.trace('frame 2');
    rt.set(s.clip, 'onEnterFrame', rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('clip onEnterFrame');
    }));
    rt.set(s.clip, 'onUnload', rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('clip onUnload');
    }));
  }),
  frameUnit('frame_3', 'root', 3, (self, s, rt) => {
    s.trace('frame 3');
  }),
  frameUnit('frame_4', 'root', 4, (self, s, rt) => {
    s.trace('frame 4');
    s.stop();
  }),
  clipEventUnit('frame_2/PlaceObject2_4_1/construct', 'root', 2, 1, ['construct'], (self, s, rt) => {
    s.trace('clip construct');
  }),
  clipEventUnit('frame_2/PlaceObject2_4_1/initialize', 'root', 2, 1, ['initialize'], (self, s, rt) => {
    s.trace('clip initialize1');
  }),
  clipEventUnit('frame_2/PlaceObject2_4_1/initialize_2', 'root', 2, 1, ['initialize'], (self, s, rt) => {
    s.trace('clip initialize2');
  }),
  clipEventUnit('frame_2/PlaceObject2_4_1/enterFrame', 'root', 2, 1, ['enterFrame'], (self, s, rt) => {
    s.trace('clip enterFrame');
  }),
  clipEventUnit('frame_2/PlaceObject2_4_1/load', 'root', 2, 1, ['load'], (self, s, rt) => {
    s.trace('clip load');
  }),
  clipEventUnit('frame_2/PlaceObject2_4_1/unload', 'root', 2, 1, ['unload'], (self, s, rt) => {
    s.trace('clip unload');
  }),
  frameUnit('DefineSprite_3/frame_1', 3, 1, (self, s, rt) => {
    s.trace('child frame 1');
  }),
  frameUnit('DefineSprite_4/frame_1', 4, 1, (self, s, rt) => {
    s.trace('clip frame 1');
  }),
  clipEventUnit('DefineSprite_4/frame_1/PlaceObject2_3_2/construct', 4, 1, 2, ['construct'], (self, s, rt) => {
    s.trace('child construct');
  }),
  clipEventUnit('DefineSprite_4/frame_1/PlaceObject2_3_2/initialize', 4, 1, 2, ['initialize'], (self, s, rt) => {
    s.trace('child initialize');
  }),
  clipEventUnit('DefineSprite_4/frame_1/PlaceObject2_3_2/enterFrame', 4, 1, 2, ['enterFrame'], (self, s, rt) => {
    s.trace('child enterframe');
  }),
  clipEventUnit('DefineSprite_4/frame_1/PlaceObject2_3_2/load', 4, 1, 2, ['load'], (self, s, rt) => {
    s.trace('child load');
  }),
  clipEventUnit('DefineSprite_4/frame_1/PlaceObject2_3_2/unload', 4, 1, 2, ['unload'], (self, s, rt) => {
    s.trace('child unload');
  }),
];
