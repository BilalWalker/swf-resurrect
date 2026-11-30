// Hand translation of the FFDec export of test.swf (scripts/__Packages) in the shape of contract point 2. The AS2
// classes are class units on _global; `super()` is a call of the superclass with `self` as `this`. The export table
// (ExportAssets) is passed to startAvm1 by the test. Written by hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { classUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  classUnit('__Packages/Child', 'Child', (self, s, rt) => {
    const Child = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.MovieClip.call(self);
    });
    rt.extends(Child, s._global.MovieClip);
    Child.prototype.onLoad = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace(rt.add(self?.childName, ' onLoad'));
    });
    Child.prototype.onMouseDown = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace(rt.add(self?.childName, ' onMouseDown'));
    });
    Child.prototype.onMouseUp = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace(rt.add(self?.childName, ' onMouseUp'));
    });
    Child.prototype.onMouseMove = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace(rt.add(self?.childName, ' onMouseMove'));
    });
    s._global.Child = Child;
  }),
  classUnit('__Packages/Main', 'Main', (self, s, rt) => {
    const Main = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.MovieClip.call(self);
    });
    rt.extends(Main, s._global.MovieClip);
    Main.prototype.onLoad = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('Main onLoad');
      self?.attachMovie?.('child', 'child_depth10', 10, { childName: 'child_depth10' });
      self?.attachMovie?.('child', 'child_depth20', 20, { childName: 'child_depth20' });
      self?.attachMovie?.('child', 'child_depth30', 30, { childName: 'child_depth30' });
      s.trace('Children created');
    });
    Main.prototype.onMouseDown = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('Main onMouseDown');
    });
    Main.prototype.onMouseUp = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('Main onMouseUp');
    });
    Main.prototype.onMouseMove = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('Main onMouseMove');
    });
    s._global.Main = Main;
  }),
  classUnit('__Packages/swfmill/registerClass/child', 'swfmill.registerClass.child', (self, s, rt) => {
    s.Object?.registerClass?.('child', s.Child);
  }),
  classUnit('__Packages/swfmill/registerClass/main', 'swfmill.registerClass.main', (self, s, rt) => {
    s.Object?.registerClass?.('main', s.Main);
  }),
];
