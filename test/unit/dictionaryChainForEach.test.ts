// `for each` and `for in` over a Dictionary subclass reached through another object's field walk the Map's values and
// keys. mario_crossover_3 MarioBase: `for each(_loc1_ in this.level.ALL_ANIM_TMRS_DCT)`, with `level:Level` declared
// in LevObj and ALL_ANIM_TMRS_DCT a CustomDictionary. MarioBase does not import Level, so the field's type was looked
// up in the wrong file and the loop became `for of` over the Map itself: "object is not iterable". A field or getter
// type now resolves against the file that declares it. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const cd =
  'package u\n{\n   import flash.utils.Dictionary;\n   public class CD extends Dictionary\n   {\n' +
  '      public function CD()\n      {\n         super();\n      }\n   }\n}\n';
const level =
  'package lv\n{\n   import u.CD;\n   public class Level\n   {\n      public const ALL:CD = new CD();\n   }\n}\n';
const obj =
  'package m\n{\n   import lv.Level;\n   import u.CD;\n   public class Obj\n   {\n      public var level:Level;\n' +
  '      protected var _lev:Level;\n      protected var _d:CD = null;\n      public var raw:* = null;\n' +
  '      public function get lev() : Level\n      {\n         return this._lev;\n      }\n' +
  '      public function get dg() : CD\n      {\n         return this._d;\n      }\n   }\n}\n';
// Child imports neither Level nor CD, as MarioBase does not.
const child =
  'package c\n{\n   import m.Obj;\n   public class Child extends Obj\n   {\n' +
  '      public function vals() : int\n      {\n         var n:int = 0;\n         var v:Object = null;\n' +
  '         for each(v in this.level.ALL)\n         {\n            n += int(v);\n         }\n         return n;\n      }\n' +
  '      public function keys() : String\n      {\n         var s:String = "";\n         var k:Object = null;\n' +
  '         for(k in this.level.ALL)\n         {\n            s += k;\n         }\n         return s;\n      }\n' +
  '      public function bare() : int\n      {\n         var n:int = 0;\n         var v:Object = null;\n' +
  '         for each(v in level.ALL)\n         {\n            n++;\n         }\n         return n;\n      }\n' +
  '      public function viaGetter(o:Object) : Object\n      {\n         var k:Object = null;\n' +
  '         for each(k in this.lev.ALL)\n         {\n            return k;\n         }\n         return dg[o];\n      }\n' +
  '      public function untyped() : int\n      {\n         var n:int = 0;\n         var v:Object = null;\n' +
  '         for each(v in this.raw.ALL)\n         {\n            n++;\n         }\n         return n;\n      }\n' +
  '   }\n}\n';
const main = 'package\n{\n   import c.Child;\n   public class Main\n   {\n      public var c:Child = new Child();\n   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'u.CD', source: cd },
      { className: 'lv.Level', source: level },
      { className: 'm.Obj', source: obj },
      { className: 'c.Child', source: child },
    ],
    sc,
    tsSyntaxCheck,
  );
  return (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
}

describe('for each and for in over a Dictionary subclass reached through a field of another class', () => {
  it('walks the values through an inherited field whose type the subclass does not import', () => {
    expect(run()('c.Child')).toContain('for (v of (this.level.ALL?.values() ?? []))');
  });

  it('walks the keys with for in', () => {
    expect(run()('c.Child')).toContain('for (k of (this.level.ALL?.keys() ?? []))');
  });

  it('follows a bare inherited field the same way', () => {
    const text = run()('c.Child');
    expect(text.match(/this\.level\.ALL\?\.values\(\)/g)?.length).toBe(2);
  });

  it('follows a getter by its declared return type', () => {
    const text = run()('c.Child');
    expect(text).toContain('for (k of (this.lev.ALL?.values() ?? []))');
    expect(text).toContain('this.dg.get(o)');
  });

  it('leaves a chain through an untyped field as it was', () => {
    expect(run()('c.Child')).toContain('for (v of (this.raw.ALL ?? []))');
  });

  it('iterates the Map at run time', () => {
    const t = run();
    const shim = (): Record<string, unknown> => {
      class Dictionary extends Map<unknown, unknown> {}
      return { Dictionary };
    };
    const s = shim();
    const { CD } = evalTranslated(t('u.CD'), { '../shim': s, '../../shim': s });
    const { Level } = evalTranslated(t('lv.Level'), { '../shim': s, '../../shim': s, '../u/CD': { CD } });
    const { Obj } = evalTranslated(t('m.Obj'), { '../shim': s, '../../shim': s, '../lv/Level': { Level }, '../u/CD': { CD } });
    const { Child } = evalTranslated(t('c.Child'), { '../shim': s, '../../shim': s, '../m/Obj': { Obj } });
    const c = new Child();
    c.level = new Level();
    c.level.ALL.set('a', 2);
    c.level.ALL.set('b', 3);
    expect(c.vals()).toBe(5);
    expect(c.keys()).toBe('ab');
    expect(c.bare()).toBe(2);
  });
});
