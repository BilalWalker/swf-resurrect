// Hand translation of the FFDec export of test.swf (scripts/frame_1/DoAction.as) in the shape of contract point 2.
// `var` at the top level of the frame is `s.x`; `var` inside a function is a TypeScript local. Written by hand, not by
// the translator.
import type { HandUnit } from '../../../support/avm1RuntimeHarness';
import { frameUnit } from '../../../support/avm1RuntimeHarness';

export const units: HandUnit[] = [
  frameUnit('frame_1', 'root', 1, (self, s, rt) => {
    s.tick = rt.fn(self, s, function (this: any, param1?: any, param2?: any) {
      const self = this;
      let _loc1_: any = '';
      if (!rt.eq(param1, undefined)) {
        _loc1_ = rt.add(_loc1_, rt.add(': ', param1));
      }
      if (!rt.eq(param2, undefined)) {
        _loc1_ = rt.add(_loc1_, rt.add(' ', param2));
      }
      s.trace(rt.add('TICK', _loc1_));
    });
    s.end = rt.fn(self, s, function (this: any) {
      const self = this;
      s.trace('// END: Clearing intervals');
      let _loc1_: any = 0;
      while (rt.lt(_loc1_, s.ids?.length)) {
        s.clearInterval(s.ids?.[_loc1_]);
        _loc1_ = rt.add(_loc1_, 1);
      }
    });
    s.ids = [];
    s.obj = {
      tick: rt.fn(self, s, function (this: any, param1?: any) {
        const self = this;
        let _loc1_: any = '';
        if (!rt.eq(param1, undefined)) {
          _loc1_ = rt.add(_loc1_, rt.add(': ', param1));
        }
        if (!rt.eq(s.param2, undefined)) {
          _loc1_ = rt.add(_loc1_, rt.add(' ', s.param2));
        }
        s.trace(rt.add('OBJECT TICK', _loc1_));
      }),
    };
    s.ids = [];
    s.id = undefined;
    s.id = s.setInterval(s.tick, 800);
    s.trace(rt.add('// setInterval(tick, 200): ', s.id));
    s.ids?.push?.(s.id);
    s.id = s.setInterval(s.tick, 700, 'A', 'test');
    s.trace(rt.add("// setInterval(tick, 150, 'A' 'test'): ", s.id));
    s.ids?.push?.(s.id);
    s.id = s.setTimeout(s.tick, 200);
    s.trace(rt.add('// setTimeout(tick, 200): ', s.id));
    s.ids?.push?.(s.id);
    s.valueOfObject = {
      valueOf: rt.fn(self, s, function (this: any) {
        const self = this;
        return 950;
      }),
    };
    s.id = s.setInterval(s.tick, s.valueOfObject, 'B');
    s.trace(rt.add("// setInterval(tick, valueOfObject, 'B'): ", s.id));
    s.ids?.push?.(s.id);
    s.id = s.setTimeout(s.tick, 400, 'C', 'test');
    s.trace(rt.add("// setTimeout(tick, 200, 'C'): ", s.id));
    s.ids?.push?.(s.id);
    s.id = s.setTimeout(s.tick, 600, 'D', 'test');
    s.trace(rt.add("// setTimeout(tick, 200, 'D'): ", s.id));
    s.ids?.push?.(s.id);
    s.id = s.setTimeout(s.tick, null);
    s.trace(rt.add('// setTimeout(tick, null): ', s.id));
    s.clearInterval(s.id);
    s.id = s.setInterval(s.obj, 'tick', 1100, 'E (method)');
    s.trace(rt.add("// setInterval(obj, 'tick', 300): ", s.id));
    s.ids?.push?.(s.id);
    s.id = s.setInterval(s.obj, 'tickFAKE', 1150);
    s.trace(rt.add("// setInterval(obj, 'tickFAKE', 350): ", s.id));
    s.ids?.push?.(s.id);
    s.name = {
      toString: rt.fn(self, s, function (this: any) {
        const self = this;
        return 'tick';
      }),
    };
    s.id = s.setTimeout(s.obj, s.name, 800, 'G (method)');
    s.trace(rt.add('// setTimeout(obj, name, 200): ', s.id));
    s.ids?.push?.(s.id);
    s.id = s.setInterval(s.obj, null, 1300);
    s.trace(rt.add('// setInterval(obj, null, 2000): ', s.id));
    s.ids?.push?.(s.id);
    s.id = s.setInterval(s.obj, 'tick', null);
    s.clearInterval(s.id);
    s.id = s.setInterval(s.tick, undefined);
    s.trace(rt.add('// setInterval(tick, undefined): ', s.id));
    s.id = s.setInterval(undefined, 10);
    s.trace(rt.add('// setInterval(undefined, 10): ', s.id));
    s.id = s.setInterval();
    s.trace(rt.add('// setInterval(): ', s.id));
    s.id = s.setInterval('', 100);
    s.trace(rt.add("// setInterval('', 100): ", s.id));
    s.id = s.setInterval(s.obj, 'tick', undefined);
    s.trace(rt.add("// setInterval(obj, 'tick', undefined): ", s.id));
    s.idEnd = s.setTimeout(s.end, 1500);
    s.trace(rt.add('// setTimeout: ', s.idEnd));
  }),
];
