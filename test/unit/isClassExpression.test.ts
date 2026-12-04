// `x is Class(c)` (and `instanceof`) takes an expression on the right that gives the class: the cast `Class(c)` is c
// itself. mario_crossover_3 `CustomMovieClip.removeObjsFromFrames`:
// `_loc12_ == param1 || param1 is Class && _loc12_ is Class(param1) || ...`. The rewrite read `Class` as the type and
// left `(param1)` as a call on the boolean: "((typeof _loc12_) === "function") is not a function" from `new Bass`.
// Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';
import { isInstanceOf } from '../../template/shim/utils';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const finder =
  'package a\n{\n   public class Finder\n   {\n' +
  '      public static function match(o:Object, p:Object) : Boolean\n      {\n' +
  '         return o == p || p is Class && o is Class(p) || p is String && o.name == String(p);\n      }\n' +
  '      public static function old(o:Object, p:Object) : Boolean\n      {\n         return o instanceof Class(p);\n      }\n' +
  '      public static function plain(o:Object) : Boolean\n      {\n         return o is Class;\n      }\n   }\n}\n';
const main = 'package\n{\n   import a.Finder;\n   public class Main\n   {\n      public var f:Finder = new Finder();\n   }\n}\n';

function text(): string {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Finder', source: finder },
    ],
    sc,
    tsSyntaxCheck,
  );
  return out.classes.find((c) => c.className === 'a.Finder')?.text ?? '';
}

describe('is with a class expression on the right', () => {
  it('tests the instance against the class the expression gives', () => {
    const t = text();
    expect(t).toContain('isInstanceOf(o, p)');
    expect(t).not.toMatch(/=== "function"\)\s*\(/);
    expect(tsSyntaxCheck(t)).toEqual([]);
  });

  it('keeps `is Class` alone as the function test', () => {
    expect(text()).toContain('(typeof o === "function")');
  });

  it('runs: a class, a name and another value', () => {
    const shim = { isInstanceOf, trace: () => undefined };
    const { Finder } = evalTranslated(text(), { '../shim': shim, '../../shim': shim });
    class K {}
    const k = new K();
    expect(Finder.match(k, K)).toBe(true);
    expect(Finder.match({ name: 'n' }, 'n')).toBe(true);
    expect(Finder.match(k, Array)).toBe(false);
    expect(Finder.match(k, 3)).toBe(false);
    expect(Finder.old(k, K)).toBe(true);
    expect(Finder.plain(K)).toBe(true);
  });
});
