// The AS3 Vector literal, ++/-- on a Dictionary index, and one registry import with a cut. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

function translate(sources: Array<{ className: string; source: string }>, seed: string): Map<string, string> {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: seed } } } as unknown as SceneJson;
  return new Map(planTranslate(sources, sc, tsSyntaxCheck).classes.map((c) => [c.className, c.text]));
}

const D = `package {
   import flash.utils.Dictionary;
   public class D {
      public static var counts:Dictionary = new Dictionary();
      public var timers:Dictionary = new Dictionary();
      public function f(k:Object) : int {
         --this.timers[k];
         ++counts[k];
         var n:int = timers[k]++;
         var a:Vector.<int> = new <int>[1, 2];
         var b:Vector.<Vector.<int>> = new <Vector.<int>>[a, new <int>[]];
         return n + a.length + b.length;
      }
   }
}
`;

describe('Vector literal and Dictionary increments', () => {
  it('writes new <T>[...] as an array literal, nested types included', () => {
    const ts = translate([{ className: 'D', source: D }], 'D').get('D') ?? '';
    expect(ts).toContain('= [1, 2];');
    expect(ts).toContain('= [a, []];');
    expect(tsSyntaxCheck(ts)).toEqual([]);
  });

  it('stores the new value of ++/-- on a Dictionary index; the prefix gives the new value, the postfix the old one', () => {
    const ts = translate([{ className: 'D', source: D }], 'D').get('D') ?? '';
    expect(ts).toContain('(this.timers.set(k, this.timers.get(k) - 1), this.timers.get(k));');
    expect(ts).toContain('(D.counts.set(k, D.counts.get(k) + 1), D.counts.get(k));');
    expect(ts).toContain('var n: number = ((this.timers.set(k, this.timers.get(k) + 1), this.timers.get(k) - 1)) | 0;');
  });
});

describe('a cut in a file that calls getDefinitionByName itself', () => {
  it('imports getDefinitionByName once', () => {
    const cls = (name: string, body: string, base?: string): string =>
      `package {\n  import flash.utils.getDefinitionByName;\n  public class ${name}${base ? ` extends ${base}` : ''} {\n${body}\n  }\n}\n`;
    const out = translate(
      [
        { className: 'Base', source: cls('Base', '    private var levelScene:* = Scene;\n    public function Base() {\n      getDefinitionByName("Fly");\n    }') },
        { className: 'Fly', source: cls('Fly', '    public function Fly() {\n    }', 'Base') },
        { className: 'Scene', source: cls('Scene', '    public function make():Fly {\n      return new Fly();\n    }') },
      ],
      'Fly',
    );
    const base = out.get('Base') ?? '';
    expect(base).toContain("getDefinitionByName('Scene')");
    expect(base.match(/\bgetDefinitionByName\b(?=[,} ])/g)?.length ?? 0).toBeGreaterThan(0);
    const importLine = base.split('\n').find((l) => l.includes("from '") && l.includes('getDefinitionByName')) ?? '';
    expect(importLine.match(/getDefinitionByName/g)).toHaveLength(1);
  });
});

describe('loops over a Dictionary', () => {
  it('walk its keys (for in) and values (for each); other loops are unchanged', () => {
    const src = `package {
 import flash.utils.Dictionary;
 public class K {
  public var d:Dictionary = new Dictionary();
  public function f(o:Object):int {
   var n:int = 0; var k:*;
   var loc:Dictionary = d;
   for (k in loc) n++;
   for each (var v:* in this.d) n += v;
   for (var key:String in o) n++;
   return n;
  }
 }
}
`;
    const ts = translate([{ className: 'K', source: src }], 'K').get('K') ?? '';
    expect(ts).toContain('for (k of (loc?.keys() ?? [])) {');
    expect(ts).toContain('for (const v of (this.d?.values() ?? [])) {');
    expect(ts).toContain('for (var key in o) {');
  });
});
