// Statements in a class body run with the static initialisers, in source order, on first use of the class
// (mario_crossover_3 `BmdInfo`: `BMC_VEC.push(...)` between static fields, then `BMC_VEC[BMC_VEC.length - 1].clone()`).
// Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const INFO = `package {
 public class Info {
  public static const VEC:Array = new Array();
  private static const N:int = 3;
  VEC.push(N + 1);
  public static var first:int = VEC[VEC.length - 1] * 2;
  VEC.push(7);
  if (N > 2) { VEC.push(8); }
  for (var i:int = 0; i < 2; i++) VEC.push(i);
  public static function size():int { return VEC.length; }
 }
}
`;

const COUNTER = `package {
 public class Counter {
  public static var count:int = 0;
  count++;
  count += 10;
 }
}
`;

const NO_FIELDS = `package {
 public class Reg {
  Registry.names.push("Reg");
  public function Reg() { }
 }
}
`;

const scene = (root: string): SceneJson =>
  ({ formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: root } } }) as unknown as SceneJson;

const translate = (name: string, source: string) => {
  const c = planTranslate([{ className: name, source }], scene(name), tsSyntaxCheck).classes.find((x) => x.className === name)!;
  return c;
};

describe('statements in a class body', () => {
  it('run in __clinit in source order, between the static initialisers', () => {
    const c = translate('Info', INFO);
    expect(c.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(c.text).not.toContain('// AS3:');
    expect(tsSyntaxCheck(c.text)).toEqual([]);
    const clinit = c.text.slice(c.text.indexOf('private static __clinit()'));
    const order = ['Info.__s_VEC = ', 'Info.__s_N = 3', 'Info.VEC.push(Info.N + 1)', 'Info.__s_first = ', 'Info.VEC.push(7)', 'Info.VEC.push(8)'];
    const at = order.map((s) => clinit.indexOf(s));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    const { Info } = evalTranslated(c.text, { '../shim': {} });
    expect(Info.first).toBe(8);
    expect(Info.VEC).toEqual([4, 7, 8, 0, 1]);
    expect(Info.size()).toBe(5);
  });

  it('make every static of the class run its initialiser on first use, literal ones included', () => {
    const c = translate('Counter', COUNTER);
    expect(tsSyntaxCheck(c.text)).toEqual([]);
    const { Counter } = evalTranslated(c.text, { '../shim': {} });
    expect(Counter.count).toBe(11);
    expect(Counter.count).toBe(11);
  });

  it('run when the module is evaluated when the class has no static field', () => {
    const c = translate('Reg', NO_FIELDS);
    expect(c.text).toContain('static { Reg.__clinit(); }');
  });

  it('leave a class without body statements as it was', () => {
    const c = translate('Plain', 'package {\n public class Plain {\n  public static const A:int = 1;\n }\n}\n');
    expect(c.text).toContain('public static readonly A: number = 1;');
    expect(c.text).not.toContain('__clinit');
  });
});
