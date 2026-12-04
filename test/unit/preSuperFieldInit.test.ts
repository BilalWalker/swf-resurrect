// Requirement 18.6 as amended (owner decision 19, real-games design D42): a field of the constructor's own class
// that a statement before super() reads starts with its initialiser's value, as in AS3, where the field
// initialisers of a class run before its constructor body. A converted game: `public var childState:Machine =
// new Machine();` and `this.childState.changeState(...); super(m);`. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const cls = (name: string, ext: string | null, body: string, imports = ''): string =>
  `package a\n{\n${imports}   public class ${name}${ext === null ? '' : ` extends ${ext}`}\n   {\n${body}   }\n}\n`;

const machine = cls(
  'Machine',
  null,
  '      public static var made:int = 0;\n      public var state:String = "none";\n      public var owner:Object;\n' +
    '      public function Machine(o:Object = null)\n      {\n         made++;\n         owner = o;\n      }\n' +
    '      public function changeState(s:String) : void\n      {\n         state = s;\n      }\n',
);
const base = cls(
  'Base',
  null,
  '      public var seen:String;\n      public var level:int = 3;\n      public var helper:Machine = new Machine();\n      public var plain:String;\n' +
    '      public function Base()\n      {\n         seen = peek();\n      }\n' +
    '      protected function peek() : String\n      {\n         return "base";\n      }\n',
);
// The game's form: a method call on a field with a computed initialiser, before super().
const neutral = cls(
  'Neutral',
  'Base',
  '      public var childState:Machine = new Machine();\n      public var count:int = 5;\n      public var total:int;\n      public var label:String;\n' +
    '      public var after:Machine = new Machine();\n      public var wasCount:int;\n      public var wasTotal:int;\n      public var wasLabel:String;\n' +
    '      public function Neutral()\n      {\n         this.childState.changeState("ready");\n         this.wasCount = this.count;\n' +
    '         this.wasTotal = this.total;\n         this.wasLabel = this.label;\n         this.count += 2;\n         super();\n      }\n' +
    '      override protected function peek() : String\n      {\n         return childState.state + ":" + count;\n      }\n',
);
// The constructor comes before the field in the source.
const early = cls(
  'Early',
  'Base',
  '      public function Early()\n      {\n         this.box.changeState("early");\n         super();\n      }\n' +
    '      public var box:Machine = new Machine();\n',
);
// The initialiser needs `this`: the statement that reads the field runs after the call.
const needs = cls(
  'Needs',
  'Base',
  '      public var mine:Machine = new Machine(this);\n      public var first:int;\n' +
    '      public function Needs()\n      {\n         this.first = 1;\n         this.mine.changeState("late");\n         super();\n      }\n' +
    '      override protected function peek() : String\n      {\n         return "first=" + first + ",mine=" + (mine == null);\n      }\n',
);
// Inherited fields read before super(): the constant default, and the type default where the base computes it.
const kid = cls(
  'Kid',
  'Base',
  '      public var gotLevel:int;\n      public var gotHelper:Object = "unset";\n      public var gotPlain:Object = "unset";\n' +
    '      public function Kid()\n      {\n         this.gotLevel = this.level;\n         this.gotHelper = this.helper;\n         this.gotPlain = this.plain;\n         super();\n      }\n',
);
const main =
  'package\n{\n   import a.Early;\n   import a.Kid;\n   import a.Needs;\n   import a.Neutral;\n   public class Main\n   {\n' +
  '      public var n:Neutral = new Neutral();\n      public var e:Early = new Early();\n      public var d:Needs = new Needs();\n      public var k:Kid = new Kid();\n   }\n}\n';

function load() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Machine', source: machine },
      { className: 'a.Base', source: base },
      { className: 'a.Neutral', source: neutral },
      { className: 'a.Early', source: early },
      { className: 'a.Needs', source: needs },
      { className: 'a.Kid', source: kid },
    ],
    sc,
    tsSyntaxCheck,
  );
  const t = (name: string): string => out.classes.find((c) => c.className === name)?.text ?? '';
  const shim = { '../shim': { trace: () => undefined }, '../../shim': { trace: () => undefined } };
  const { Machine } = evalTranslated(t('a.Machine'), shim);
  const { Base } = evalTranslated(t('a.Base'), { ...shim, './Machine': { Machine } });
  const mods = { ...shim, './Machine': { Machine }, './Base': { Base } };
  const { Neutral } = evalTranslated(t('a.Neutral'), mods);
  const { Early } = evalTranslated(t('a.Early'), mods);
  const { Needs } = evalTranslated(t('a.Needs'), mods);
  const { Kid } = evalTranslated(t('a.Kid'), mods);
  return { t, Machine, Base, Neutral, Early, Needs, Kid };
}

describe('a field read before super() starts with its initialiser value (18.6, owner decision 19)', () => {
  it('runs a method call on a field with a computed initialiser (the game form)', () => {
    const { Neutral } = load();
    const n = new Neutral();
    expect(n.childState.state).toBe('ready');
  });

  it('evaluates the initialiser once and keeps that object in the field', () => {
    const { Neutral, Machine } = load();
    Machine.made = 0;
    const n = new Neutral();
    // childState, after, and the base class's helper: three machines, not four.
    expect(Machine.made).toBe(3);
    expect(n.after).not.toBe(n.childState);
    expect(Object.keys(n)).toContain('childState');
  });

  it('shows the value to the base constructor during super()', () => {
    const { Neutral } = load();
    expect(new Neutral().seen).toBe('ready:7');
  });

  it('reads a constant initialiser and a type default, and changes the constant in place', () => {
    const { Neutral } = load();
    const n = new Neutral();
    expect([n.wasCount, n.wasTotal, n.wasLabel]).toEqual([5, 0, null]);
    expect(n.count).toBe(7);
  });

  it('emits the field as declare and gives the local the initialiser', () => {
    const { t } = load();
    const text = t('a.Neutral');
    expect(text).toContain('public declare childState: Machine | null;');
    expect(text).toContain('let __pre_childState: any = new Machine();');
    expect(text).toContain('let __pre_count: any = 5;');
    expect(text).toContain('public after: Machine | null = new Machine();');
    expect(tsSyntaxCheck(text)).toEqual([]);
  });

  it('works when the constructor comes before the field', () => {
    const { Early, Machine, t } = load();
    Machine.made = 0;
    const e = new Early();
    expect(e.box.state).toBe('early');
    expect(Machine.made).toBe(2);
    expect(t('a.Early')).toContain('public declare box: Machine | null;');
  });

  it('runs the statement after the call when the initialiser needs this, and the ones before it first', () => {
    const { Needs, t } = load();
    const d = new Needs();
    expect(d.seen).toBe('first=1,mine=true');
    expect(d.mine.state).toBe('late');
    expect(d.mine.owner).toBe(d);
    expect(t('a.Needs')).toContain('public mine: Machine | null = new Machine(this);');
    expect(t('a.Needs')).not.toContain('__pre_mine');
  });

  it('gives an inherited field its constant default, and null where the base computes it or has no default', () => {
    const { Kid } = load();
    const k = new Kid();
    expect(k.gotLevel).toBe(3);
    expect(k.gotHelper).toBe(null);
    expect(k.gotPlain).toBe(null);
    expect(k.helper).not.toBe(null);
  });
});
