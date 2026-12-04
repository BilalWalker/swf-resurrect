// Requirement 18.6 as amended again (owner decision 18): the statements before super() that need no `this` still
// run first when a later one needs it; that one and every one after it run after the call, in their order.
// mario_crossover_3 `SubMc`: `this.parChar = param1; this.charNum = param1.charNum; param1.addSubMc(this); super();`.
// The third statement passes `this`, so all three ran after the call, and the `CustomMovieClip` constructor read
// `parChar` through the `gotoAndStop` override while it was unset. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const cls = (name: string, ext: string | null, body: string): string =>
  `package a\n{\n   public class ${name}${ext === null ? '' : ` extends ${ext}`}\n   {\n${body}   }\n}\n`;

const owner = cls(
  'Owner',
  null,
  '      public var tag:String = "T";\n      public var n:int = 7;\n      public var subs:Array = [];\n' +
    '      public function Owner()\n      {\n      }\n' +
    '      public function addSub(s:Object) : void\n      {\n         subs.push(s);\n      }\n',
);
const clip = cls(
  'Clip',
  null,
  '      public var drawn:String;\n' +
    '      public function Clip()\n      {\n         draw();\n      }\n' +
    '      public function draw() : void\n      {\n         drawn = "base";\n      }\n',
);
// The SubMc form: two this-free statements, then one that passes `this`, then one more this-free statement.
const sub = cls(
  'Sub',
  'Clip',
  '      public var par:Owner;\n      public var num:int;\n      public var after:int;\n' +
    '      public function Sub(p:Owner = null)\n      {\n         this.par = p;\n         this.num = p.n;\n         p.addSub(this);\n         this.after = num + 1;\n         super();\n      }\n' +
    '      override public function draw() : void\n      {\n         drawn = par.tag + num;\n      }\n',
);
// Only statement needs `this`: all of it stays after the call, as before.
const late = cls(
  'Late',
  'Clip',
  '      public function Late(p:Owner = null)\n      {\n         p.addSub(this);\n         super();\n      }\n',
);
const main =
  'package\n{\n   import a.Late;\n   import a.Owner;\n   import a.Sub;\n   public class Main\n   {\n' +
  '      public var s:Sub = new Sub(new Owner());\n      public var l:Late = new Late(new Owner());\n   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Owner', source: owner },
      { className: 'a.Clip', source: clip },
      { className: 'a.Sub', source: sub },
      { className: 'a.Late', source: late },
    ],
    sc,
    tsSyntaxCheck,
  );
  return (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
}

function load() {
  const t = run();
  const shim = { '../shim': { trace: () => undefined }, '../../shim': { trace: () => undefined } };
  const { Owner } = evalTranslated(t('a.Owner'), shim);
  const { Clip } = evalTranslated(t('a.Clip'), shim);
  const { Sub } = evalTranslated(t('a.Sub'), { ...shim, './Clip': { Clip }, './Owner': { Owner } });
  const { Late } = evalTranslated(t('a.Late'), { ...shim, './Clip': { Clip }, './Owner': { Owner } });
  return { t, Owner, Sub, Late };
}

describe('statements before super() split at the first that needs this (18.6, owner decision 18)', () => {
  it('runs the this-free statements before the call and the rest after it, in order', () => {
    const text = run()('a.Sub');
    const at = (s: string) => text.indexOf(s);
    expect(at('__pre_par = p;')).toBeGreaterThan(0);
    expect(at('__pre_num = p.n')).toBeGreaterThan(at('__pre_par = p;'));
    expect(at('super();')).toBeGreaterThan(at('__pre_num = p.n'));
    expect(at('p.addSub(this);')).toBeGreaterThan(at('super();'));
    expect(at('this.after =')).toBeGreaterThan(at('p.addSub(this);'));
    expect(tsSyntaxCheck(text)).toEqual([]);
  });

  it('lets the base constructor read the fields the first statements wrote (the SubMc form)', () => {
    const { Owner, Sub } = load();
    const o = new Owner();
    const s = new Sub(o);
    expect(s.drawn).toBe('T7');
    expect(s.par).toBe(o);
    expect(s.num).toBe(7);
    expect(o.subs).toEqual([s]);
    expect(s.after).toBe(8);
  });

  it('keeps every statement after the call when the first one needs this', () => {
    const { t, Owner, Late } = load();
    const text = t('a.Late');
    expect(text.indexOf('super();')).toBeLessThan(text.indexOf('p.addSub(this);'));
    expect(text).not.toContain('__pre_');
    const o = new Owner();
    const l = new Late(o);
    expect(o.subs).toEqual([l]);
  });
});
