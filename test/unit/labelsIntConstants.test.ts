// Labelled statements with break/continue to a label, and the constants of int and uint. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

function one(source: string): { text: string; kinds: string[] } {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
  const c = planTranslate([{ className: 'K', source }], sc, tsSyntaxCheck).classes[0];
  return { text: c.text, kinds: c.diagnostics.map((d) => d.kind).filter((k) => k !== 'loose-type') };
}

describe('labels', () => {
  it('keeps a labelled loop or block and break/continue to its label', () => {
    const { text, kinds } = one(`package {
 public class K {
  public function f(a:Array):int {
   var n:int = 0;
   outer: for each(var r:Array in a) {
     inner: while(true) {
       if (n > 3) break outer;
       n++;
       continue outer;
     }
   }
   blk: {
     break blk;
   }
   return n;
  }
 }
}
`);
    expect(kinds).toEqual([]);
    expect(text).toContain('outer: for (const r of (a ?? [])) {');
    expect(text).toContain('inner: while (true) {');
    expect(text).toContain('break outer;');
    expect(text).toContain('continue outer;');
    expect(text).toContain('blk: {');
    expect(text).toContain('break blk;');
    expect(tsSyntaxCheck(text)).toEqual([]);
  });

  it('leaves a break to a label that is nowhere around it untranslated, so the file still parses (papasfreezeria)', () => {
    const { text, kinds } = one(`package {
 public class K {
  public var n:int;
  public function f(a:Boolean):void {
   if (a) {
     loop0: while (true) {
       if (n > 3) break loop0;
       n++;
     }
     n = 9;
     break loop1;
   }
   var g:Function = function():void { while (true) { break loop0; } };
  }
 }
}
`);
    expect(kinds).toEqual(['unsupported-construct', 'unsupported-construct']);
    expect(text).toContain('break loop0;');
    expect(text).toContain('// AS3: break loop1;');
    expect(text).toContain('this.n = 9;');
    expect(text).toContain('// AS3: break loop0;');
    expect(tsSyntaxCheck(text)).toEqual([]);
  });

  it('still refuses a label in front of another statement', () => {
    const { kinds } = one('package {\n public class K {\n  public function f():void {\n   lbl: trace(1);\n  }\n }\n}\n');
    expect(kinds).toEqual(['unsupported-construct']);
  });
});

describe('int and uint constants', () => {
  it('writes MAX_VALUE and MIN_VALUE as numbers', () => {
    const { text, kinds } = one('package {\n public class K {\n  public function f():Number { return int.MAX_VALUE + uint.MAX_VALUE + int.MIN_VALUE + uint.MIN_VALUE + int(3.5); }\n }\n}\n');
    expect(kinds).toEqual([]);
    expect(text).toContain('return 2147483647 + 4294967295 + (-2147483648) + 0 + (3.5 | 0);');
  });
});
