// Hand translation of the FFDec export of test.swf in the shape of contract point 2. The AS2 classes of
// scripts/__Packages are class units that define themselves on _global; `super()` and `super.work()` are written as
// calls on the superclass with `self` as `this`. The units are registered in file-name order, so a subclass runs
// before its superclass and startAvm1 has to retry it. Written by hand, not by the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { classUnit, frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  classUnit('__Packages/Blue', 'Blue', (self, s, rt) => {
    s._global.Blue = rt.fn(self, s, function (this: any) {
      const self = this;
    });
  }),
  classUnit('__Packages/ChildA', 'ChildA', (self, s, rt) => {
    const ChildA = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.Super.call(self);
      s.trace('ChildA constructor');
    });
    rt.extends(ChildA, s._global.Super);
    ChildA.prototype.work = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.Super.prototype.work.call(self);
      s.trace('ChildA work');
    });
    s._global.ChildA = ChildA;
  }),
  classUnit('__Packages/ChildB', 'ChildB', (self, s, rt) => {
    const ChildB = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.Super.call(self);
      s.trace('ChildA constructor');
    });
    rt.extends(ChildB, s._global.Super);
    rt.implements(ChildB, [s._global.Blue]);
    ChildB.prototype.work = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.Super.prototype.work.call(self);
      s.trace('ChildA work');
    });
    s._global.ChildB = ChildB;
  }),
  classUnit('__Packages/GrandchildBA', 'GrandchildBA', (self, s, rt) => {
    const GrandchildBA = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.ChildB.call(self);
      s.trace('GrandchildBA constructor');
    });
    rt.extends(GrandchildBA, s._global.ChildB);
    GrandchildBA.prototype.work = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.ChildB.prototype.work.call(self);
      s.trace('GrandchildBA work');
    });
    s._global.GrandchildBA = GrandchildBA;
  }),
  classUnit('__Packages/GrandchildBB', 'GrandchildBB', (self, s, rt) => {
    const GrandchildBB = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.ChildB.call(self);
      s.trace('GrandchildBB constructor');
    });
    rt.extends(GrandchildBB, s._global.ChildB);
    rt.implements(GrandchildBB, [s._global.Pink]);
    GrandchildBB.prototype.work = rt.fn(self, s, function (this: any) {
      const self = this;
      s._global.ChildB.prototype.work.call(self);
      s.trace('GrandchildBB work');
    });
    s._global.GrandchildBB = GrandchildBB;
  }),
  classUnit('__Packages/Pink', 'Pink', (self, s, rt) => {
    const Pink = rt.fn(self, s, function (this: any) {
      const self = this;
    });
    rt.extends(Pink, s._global.Red);
    s._global.Pink = Pink;
  }),
  classUnit('__Packages/Red', 'Red', (self, s, rt) => {
    s._global.Red = rt.fn(self, s, function (this: any) {
      const self = this;
    });
  }),
  classUnit('__Packages/Super', 'Super', (self, s, rt) => {
    const Super = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('Super constructor');
    });
    Super.prototype.work = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('Super work');
    });
    s._global.Super = Super;
  }),
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.trace('// ChildA constructor');
    s.obj = rt.construct(s.ChildA, []);
    s.trace('');
    s.trace('// ChildA work');
    s.obj?.work?.();
    s.trace('');
    s.trace('// ChildA instanceof Super');
    s.trace(rt.instanceOf(s.obj, s.Super));
    s.trace('');
    s.trace('// ChildA instanceof ChildA');
    s.trace(rt.instanceOf(s.obj, s.ChildA));
    s.trace('');
    s.trace('// ChildA instanceof ChildB');
    s.trace(rt.instanceOf(s.obj, s.ChildB));
    s.trace('');
    s.trace('// ChildA instanceof GrandchildBA');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBA));
    s.trace('');
    s.trace('// ChildA instanceof GrandchildBB');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBB));
    s.trace('');
    s.trace('// ChildA instanceof Red');
    s.trace(rt.instanceOf(s.obj, s.Red));
    s.trace('');
    s.trace('// ChildA instanceof Blue');
    s.trace(rt.instanceOf(s.obj, s.Blue));
    s.trace('');
    s.trace('// ChildA instanceof Pink');
    s.trace(rt.instanceOf(s.obj, s.Pink));
    s.trace('');
    s.trace('');
    s.trace('// ChildB constructor');
    s.obj = rt.construct(s.ChildB, []);
    s.trace('');
    s.trace('// ChildB work');
    s.obj?.work?.();
    s.trace('');
    s.trace('// ChildB instanceof Super');
    s.trace(rt.instanceOf(s.obj, s.Super));
    s.trace('');
    s.trace('// ChildB instanceof ChildA');
    s.trace(rt.instanceOf(s.obj, s.ChildA));
    s.trace('');
    s.trace('// ChildB instanceof ChildB');
    s.trace(rt.instanceOf(s.obj, s.ChildB));
    s.trace('');
    s.trace('// ChildB instanceof GrandchildBA');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBA));
    s.trace('');
    s.trace('// ChildB instanceof GrandchildBB');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBB));
    s.trace('');
    s.trace('// ChildB instanceof Red');
    s.trace(rt.instanceOf(s.obj, s.Red));
    s.trace('');
    s.trace('// ChildB instanceof Blue');
    s.trace(rt.instanceOf(s.obj, s.Blue));
    s.trace('');
    s.trace('// ChildB instanceof Pink');
    s.trace(rt.instanceOf(s.obj, s.Pink));
    s.trace('');
    s.trace('');
    s.trace('// GrandchildBA constructor');
    s.obj = rt.construct(s.GrandchildBA, []);
    s.trace('');
    s.trace('// GrandchildBA work');
    s.obj?.work?.();
    s.trace('');
    s.trace('// GrandchildBA instanceof Super');
    s.trace(rt.instanceOf(s.obj, s.Super));
    s.trace('');
    s.trace('// GrandchildBA instanceof ChildA');
    s.trace(rt.instanceOf(s.obj, s.ChildA));
    s.trace('');
    s.trace('// GrandchildBA instanceof ChildB');
    s.trace(rt.instanceOf(s.obj, s.ChildB));
    s.trace('');
    s.trace('// GrandchildBA instanceof GrandchildBA');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBA));
    s.trace('');
    s.trace('// GrandchildBA instanceof GrandchildBB');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBB));
    s.trace('');
    s.trace('// GrandchildBA instanceof Red');
    s.trace(rt.instanceOf(s.obj, s.Red));
    s.trace('');
    s.trace('// GrandchildBA instanceof Blue');
    s.trace(rt.instanceOf(s.obj, s.Blue));
    s.trace('');
    s.trace('// GrandchildBA instanceof Pink');
    s.trace(rt.instanceOf(s.obj, s.Pink));
    s.trace('');
    s.trace('');
    s.trace('// GrandchildBB constructor');
    s.obj = rt.construct(s.GrandchildBB, []);
    s.trace('');
    s.trace('// GrandchildBB work');
    s.obj?.work?.();
    s.trace('');
    s.trace('// GrandchildBB instanceof Super');
    s.trace(rt.instanceOf(s.obj, s.Super));
    s.trace('');
    s.trace('// GrandchildBB instanceof ChildA');
    s.trace(rt.instanceOf(s.obj, s.ChildA));
    s.trace('');
    s.trace('// GrandchildBB instanceof ChildB');
    s.trace(rt.instanceOf(s.obj, s.ChildB));
    s.trace('');
    s.trace('// GrandchildBB instanceof GrandchildBA');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBA));
    s.trace('');
    s.trace('// GrandchildBB instanceof GrandchildBB');
    s.trace(rt.instanceOf(s.obj, s.GrandchildBB));
    s.trace('');
    s.trace('// GrandchildBB instanceof Red');
    s.trace(rt.instanceOf(s.obj, s.Red));
    s.trace('');
    s.trace('// GrandchildBB instanceof Blue');
    s.trace(rt.instanceOf(s.obj, s.Blue));
    s.trace('');
    s.trace('// GrandchildBB instanceof Pink');
    s.trace(rt.instanceOf(s.obj, s.Pink));
  }),
];
