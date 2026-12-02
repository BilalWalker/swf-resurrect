// `x is int` and the other primitive types test the value's type. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

describe('is with a primitive type', () => {
  it('writes is int and is uint as type tests, and is String, Number, Boolean, Object through isInstanceOf', () => {
    const src = 'package {\n public class K {\n  public function f(o:Object):int {\n   if (o.frame is int) return 1;\n   if (o.frame is uint) return 2;\n   if (o.frame is String) return 3;\n   if (!(o is Number)) return 4;\n   if (o is Boolean || o is Object) return 5;\n   return 0;\n  }\n }\n}\n';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(c.text).toContain('if (((v: any): boolean => typeof v === "number" && (v | 0) === v)(o.frame)) {');
    expect(c.text).toContain('if (((v: any): boolean => typeof v === "number" && v >>> 0 === v)(o.frame)) {');
    expect(c.text).toContain('if (isInstanceOf(o.frame, String)) {');
    expect(c.text).toContain('if (!(isInstanceOf(o, Number))) {');
    expect(c.text).toContain('if (isInstanceOf(o, Boolean) || isInstanceOf(o, Object)) {');
    expect(c.text).toMatch(/import \{[^}]*isInstanceOf[^}]*\} from '\.\.\/shim';|import \{[^}]*isInstanceOf[^}]*\} from '\.\/shim';/);
  });
  it('the int and uint tests agree with AVM2', () => {
    const isInt = (v: any): boolean => typeof v === 'number' && (v | 0) === v;
    const isUint = (v: any): boolean => typeof v === 'number' && v >>> 0 === v;
    expect([3, -3, 0, 2.5, 2 ** 31, '3', null].map(isInt)).toEqual([true, true, true, false, false, false, false]);
    expect([3, -3, 0, 2.5, 2 ** 31, '3', null].map(isUint)).toEqual([true, false, true, false, true, false, false]);
  });
});
