// Requirement 18.6 as amended (owner decision 15, real-games design D42): a field a constructor writes before
// super() is read with that value by the base constructors while super() runs. mario_crossover_3 `Bass`:
// `inheritedForceShortClassName = "MegaMan"; super();`, read by the `CustomMovieClip` constructor to pick its
// graphics; with the write held until after the call, `new Bass` threw. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const cls = (name: string, ext: string | null, body: string): string =>
  `package a\n{\n   public class ${name}${ext === null ? '' : ` extends ${ext}`}\n   {\n${body}   }\n}\n`;

const base = cls(
  'Base',
  null,
  '      public var name:String;\n      public var wrote:String;\n      public var seen:String;\n      public var picked:String;\n' +
    '      public var child:Object;\n      private var _label:String;\n' +
    '      public function Base()\n      {\n         seen = name;\n         wrote = "base";\n         picked = pick();\n         child = make();\n      }\n' +
    '      protected function pick() : String\n      {\n         return "none";\n      }\n' +
    '      protected function make() : Object\n      {\n         return null;\n      }\n' +
    '      public function get label() : String\n      {\n         return _label;\n      }\n' +
    '      public function set label(v:String) : void\n      {\n         _label = v;\n      }\n',
);
const other = cls('Other', 'Base', '      public function Other()\n      {\n         super();\n      }\n');
// Kid writes an inherited field the base reads, an inherited field the base writes, its own field (with a constant
// default, so D42 puts it on the prototype) and an accessor.
const kid = cls(
  'Kid',
  'Base',
  '      public var own:String = "d";\n' +
    '      public function Kid()\n      {\n         name = "MegaMan";\n         wrote = "kid";\n         own = "o";\n         label = "L";\n         super();\n      }\n' +
    '      override protected function pick() : String\n      {\n         return name + "!" + own;\n      }\n' +
    '      override protected function make() : Object\n      {\n         return new Other();\n      }\n',
);
const mid = cls(
  'Mid',
  'Base',
  '      public var tag:String = "dflt";\n      public var list:Array = [];\n' +
    '      public function Mid()\n      {\n         name = "mid";\n         super();\n      }\n',
);
const leaf = cls(
  'Leaf',
  'Mid',
  '      public function Leaf()\n      {\n         name = "leaf";\n         tag = "t";\n         list = [1];\n         super();\n      }\n',
);
const main =
  'package\n{\n   import a.Kid;\n   import a.Leaf;\n   public class Main\n   {\n' +
  '      public var k:Kid = new Kid();\n      public var l:Leaf = new Leaf();\n   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Base', source: base },
      { className: 'a.Other', source: other },
      { className: 'a.Kid', source: kid },
      { className: 'a.Mid', source: mid },
      { className: 'a.Leaf', source: leaf },
    ],
    sc,
    tsSyntaxCheck,
  );
  return (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
}

function load() {
  const t = run();
  const shim = { '../shim': { trace: () => undefined }, '../../shim': { trace: () => undefined } };
  const { Base } = evalTranslated(t('a.Base'), shim);
  const { Other } = evalTranslated(t('a.Other'), { ...shim, './Base': { Base } });
  const { Kid } = evalTranslated(t('a.Kid'), { ...shim, './Base': { Base }, './Other': { Other } });
  const { Mid } = evalTranslated(t('a.Mid'), { ...shim, './Base': { Base } });
  const { Leaf } = evalTranslated(t('a.Leaf'), { ...shim, './Mid': { Mid } });
  return { t, Base, Other, Kid, Mid, Leaf };
}

describe('a field written before super() is seen by the base constructors (18.6 as amended)', () => {
  it('lets the base constructor read the written value (the Bass form)', () => {
    const { Kid } = load();
    const k = new Kid();
    expect(k.seen).toBe('MegaMan');
    expect(k.name).toBe('MegaMan');
  });

  it('lets a method the base constructor calls read it, own fields included', () => {
    const { Kid } = load();
    expect(new Kid().picked).toBe('MegaMan!o');
  });

  it('keeps the value a base constructor wrote during the call', () => {
    const { Kid } = load();
    expect(new Kid().wrote).toBe('base');
  });

  it('gives an own-class field the written value after the call, over its D42 default', () => {
    const { Kid } = load();
    const k = new Kid();
    expect(k.own).toBe('o');
    expect(Object.hasOwn(k, 'own')).toBe(true);
  });

  it('reads the inner write when two classes of one chain write the field', () => {
    const { Leaf } = load();
    const l = new Leaf();
    expect(l.seen).toBe('mid');
    expect(l.name).toBe('mid');
    expect(l.tag).toBe('t');
    expect(l.list).toEqual([1]);
  });

  it('does not show the value to an object of another class built during the call', () => {
    const { Kid, Other } = load();
    const k = new Kid();
    expect(k.child).toBeInstanceOf(Other);
    expect(k.child.seen ?? null).toBe(null);
  });

  it('falls back to the D42 constant default and fresh collection when nothing is pending', () => {
    const { Leaf, Mid } = load();
    const bare = Object.create(Leaf.prototype);
    expect(bare.tag).toBe('dflt');
    expect(bare.list).toEqual([]);
    expect(Object.hasOwn(bare, 'list')).toBe(true);
    const m = new Mid();
    expect(m.tag).toBe('dflt');
    expect(m.seen).toBe('mid');
  });

  it('keeps an accessor written before super() assigned after the call, with no stack', () => {
    const { t, Kid } = load();
    const text = t('a.Kid');
    expect(text).toContain('this.label = __pre_label;');
    expect(text).not.toContain('__pre$label');
    expect(text).toContain('__preStack_name.push({ p: new.target.prototype, v: __pre_name });');
    expect(text).toContain('if (!Object.hasOwn(this, "wrote")) this.wrote = __pre_wrote;');
    expect(text).toContain('this.own = __pre_own;');
    expect(tsSyntaxCheck(text)).toEqual([]);
    expect(new Kid().label).toBe('L');
  });

  it('leaves the stacks empty after construction', () => {
    const { Kid, Leaf } = load();
    new Kid();
    new Leaf();
    expect(Kid.prototype.__pre$name).toEqual([]);
    expect(Leaf.prototype.__pre$name).toEqual([]);
  });
});
