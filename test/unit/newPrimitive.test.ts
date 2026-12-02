// `new Number()` and the other primitive classes give the primitive in AS3, not a JS wrapper object. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

describe('new with a primitive class', () => {
  it('writes the conversion call without new, and 0 for new int() and new uint()', () => {
    const src = 'package {\n public class K {\n  public var a:Number = new Number();\n  public var b:Boolean = new Boolean();\n  public var c:int = new int();\n  public var d:uint = new uint(7.5);\n  public var e:String = new String(3);\n  public function f(x:Object):Number {\n   var n:Number = new Number(x);\n   var ok:Boolean = new Boolean(x);\n   return n;\n  }\n }\n}\n';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(c.text).toContain('public a: number = Number();');
    expect(c.text).toContain('public b: boolean = Boolean();');
    expect(c.text).toContain('public c: number = 0;');
    expect(c.text).toContain('public d: number = (7.5 >>> 0);');
    expect(c.text).toContain('public e: string | null = String(3);');
    expect(c.text).toContain('var n: number = Number(x);');
    expect(c.text).toContain('var ok: boolean = Boolean(x);');
    expect(c.text).not.toContain('new Number');
    expect(c.text).not.toContain('new Boolean');
  });
  it('the calls give what AS3 new gives', () => {
    expect([Number(), Boolean(), String(), Number('2'), Boolean(0)]).toEqual([0, false, '', 2, false]);
  });
});
