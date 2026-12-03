// Design D42, amended (real-games owner decision 14): an instance field of a class that extends another, whose
// initialiser is a fresh collection, is created on the first read or write, so a base constructor that calls an
// override already sees it. mario_crossover_3 `LevObj.statusEffectsDct = new Dictionary()`, read through
// `gotoAndStop` from the `CustomMovieClip` constructor. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';
import { Dictionary } from '../../template/shim/Dictionary';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const base =
  'package a\n{\n   public class Base\n   {\n      public var seen:* = null;\n' +
  '      public function Base()\n      {\n         super();\n         this.seen = this.peek();\n      }\n' +
  '      public function peek() : *\n      {\n         return null;\n      }\n   }\n}\n';
// CD constructs plainly (only super(weak)); Busy runs code in its constructor.
const cd = 'package a\n{\n   import flash.utils.Dictionary;\n   public dynamic class CD extends Dictionary\n   {\n      public function CD(weak:Boolean = false)\n      {\n         super(weak);\n      }\n   }\n}\n';
const busy = 'package a\n{\n   import flash.utils.Dictionary;\n   public dynamic class Busy extends Dictionary\n   {\n      public function Busy()\n      {\n         super();\n         trace("made");\n      }\n   }\n}\n';
const child =
  'package a\n{\n   import flash.utils.Dictionary;\n   public class Child extends Base\n   {\n' +
  '      private var dct:Dictionary = new Dictionary();\n' +
  '      public var list:Array = [];\n' +
  '      public var arr:Array = new Array();\n' +
  '      public var obj:Object = {"k":1, n:[2,3]};\n' +
  '      public var vec:Vector.<int> = new Vector.<int>();\n' +
  '      public var cd:CD = new CD(true);\n' +
  '      public var busy:Busy = new Busy();\n' +
  '      public var when:Date = new Date();\n' +
  '      override public function peek() : *\n      {\n         this.dct["x"] = 5;\n         return this.dct["x"];\n      }\n' +
  '   }\n}\n';
const main = 'package\n{\n   import a.Child;\n   public class Main\n   {\n      public var c:Child = new Child();\n   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Base', source: base },
      { className: 'a.CD', source: cd },
      { className: 'a.Busy', source: busy },
      { className: 'a.Child', source: child },
    ],
    sc,
    tsSyntaxCheck,
  );
  const text = (n: string) => out.classes.find((c) => c.className === n)?.text ?? '';
  return { base: text('a.Base'), cd: text('a.CD'), busy: text('a.Busy'), child: text('a.Child') };
}

function load() {
  const t = run();
  const shim = { Dictionary, trace: () => undefined };
  const m = { '../shim': shim, '../../shim': shim };
  const { Base } = evalTranslated(t.base, m);
  const { CD } = evalTranslated(t.cd, m);
  const { Busy } = evalTranslated(t.busy, m);
  const { Child } = evalTranslated(t.child, { ...m, './Base': { Base }, './CD': { CD }, './Busy': { Busy } });
  return { t, Child };
}

describe('collection fields are created on first use (D42, amended)', () => {
  it('declares the covered fields and makes them on the prototype', () => {
    const { child } = run();
    for (const n of ['dct', 'list', 'arr', 'obj', 'vec', 'cd']) expect(child).toMatch(new RegExp(`declare ${n}\\b`));
    expect(child).toContain('Object.defineProperty(this.prototype, "dct", {');
    expect(child).toContain('get() { const v = new Dictionary();');
  });

  it('leaves other computed initialisers as TypeScript field initialisers', () => {
    const { child } = run();
    expect(child).toMatch(/public busy: Busy \| null = new Busy\(\);/);
    expect(child).toMatch(/public when: Date \| null = new Date\(\);/);
  });

  it('gives a base constructor that calls an override the field before super() returns', () => {
    const { Child } = load();
    const c = new Child();
    expect(c.seen).toBe(5);
    expect(c.dct.get('x')).toBe(5);
  });

  it('gives each instance its own value', () => {
    const { Child } = load();
    const a = new Child();
    const b = new Child();
    expect(a.list).not.toBe(b.list);
    a.list.push(1);
    expect(b.list).toEqual([]);
    expect(a.obj).toEqual({ k: 1, n: [2, 3] });
    expect(a.obj).not.toBe(b.obj);
    expect(a.cd).not.toBe(b.cd);
  });

  it('takes a first write, and keeps it', () => {
    const { Child } = load();
    const c = new Child();
    const mine = [9];
    c.list = mine;
    expect(c.list).toBe(mine);
    c.vec = null;
    expect(c.vec).toBeNull();
  });

  it('does not list an untouched field in JSON or for in (the named limit), and lists it once used', () => {
    const { Child } = load();
    const c = new Child();
    const keys = (): string[] => {
      const out: string[] = [];
      for (const k in c) out.push(k);
      return out;
    };
    expect(keys()).not.toContain('list');
    expect(JSON.parse(JSON.stringify(c))).not.toHaveProperty('list');
    void c.list;
    expect(keys()).toContain('list');
    expect(JSON.parse(JSON.stringify(c))).toHaveProperty('list');
  });
});
