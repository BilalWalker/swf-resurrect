// A Vector type used as a value, and E4X forms left untranslated per statement. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
const translateK = (body: string) => planTranslate([{ className: 'K', source: `package {\n public class K {\n${body}\n }\n}\n` }], sc, tsSyntaxCheck).classes[0];

describe('Vector.<T> as a value', () => {
  it('is Array, the class of a Vector in the project', () => {
    const c = translateK('  public function f(v:*):Array {\n   return [[v, "a", Vector.<String>], v == Vector.<int>];\n  }');
    expect(c.parseFailed).toBeUndefined();
    expect(c.text).toContain('return [[v, "a", Array], v == Array];');
  });
});

describe('E4X', () => {
  // E4X forms (D11): `.*`, `.@`, `..` and `.(` are translated.
  it('translates .*, .@, .. and .( and keeps the class', () => {
    const c = translateK('  public function f(x:XML):int {\n   var n:int = 1;\n   var a:* = x.*;\n   var b:* = x.@ID;\n   var d:* = x..item;\n   var e:* = x.(@id == 1);\n   return n;\n  }');
    expect(c.parseFailed).toBeUndefined();
    expect(c.diagnostics.filter((d) => d.kind === 'unsupported-construct').map((d) => d.line)).toEqual([]);
    expect(c.text).toContain('var a: any = x.$children();');
    expect(c.text).toContain('var b: any = x.$attr("ID");');
    expect(c.text).toContain('var d: any = x.$descendants("item");');
    expect(c.text).toContain('var e: any = x.$filter((__e: any) => __e.$attr("id") == 1);');
    expect(c.text).toContain('var n: number = 1;');
    expect(c.text).toContain('return n;');
  });
});
