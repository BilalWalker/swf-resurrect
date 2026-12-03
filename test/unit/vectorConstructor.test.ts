// `new Vector.<T>(length, fixed)`: a Vector of `length` default elements (mario_crossover_3 `GraphicsManager`:
// `new Vector.<Array>(Character.NUM_CHARACTERS, true)` was `new Array(n, true)`, the two elements [n, true]).
// `fixed` is not enforced. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const VEC = `package {
 public class Vec {
  public static var N:int = 4;
  public static var calls:int = 0;
  public static function fixed():Boolean { calls++; return true; }
  public static function infos():Array { var v:Vector.<Array> = new Vector.<Array>(N, true); var out:Array = []; for (var i:int = 0; i < v.length; i++) out.push(v[i]); return out; }
  public static function ints():Vector.<int> { var v:Vector.<int> = new Vector.<int>(N + 1); v[2] += 5; return v; }
  public static function nums():Vector.<Number> { return new Vector.<Number>(2, false); }
  public static function flags():Vector.<Boolean> { return new Vector.<Boolean>(N); }
  public static function strs(s:String):Vector.<String> { return new Vector.<String>(s); }
  public static function viaCall():Vector.<uint> { return new Vector.<uint>(3, fixed()); }
  public static function empty():Vector.<int> { return new Vector.<int>(); }
  public static function nested():Vector.<Vector.<int>> { return new Vector.<Vector.<int>>(2); }
 }
}
`;

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Vec' } } } as unknown as SceneJson;

describe('new Vector.<T>(length, fixed)', () => {
  const c = planTranslate([{ className: 'Vec', source: VEC }], scene, tsSyntaxCheck).classes.find((x) => x.className === 'Vec')!;

  it('translates to an array of default elements, with no gap', () => {
    expect(c.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(c.text).not.toContain('// AS3:');
    expect(tsSyntaxCheck(c.text)).toEqual([]);
    expect(c.text).toContain('new Array<any[]>((Vec.N) >>> 0).fill(null as any)');
    expect(c.text).toContain('new Array<number>(2).fill(0)');
    expect(c.text).toContain('new Array<number>()');
  });

  it('runs: the length is right and each element is the default of its type', () => {
    const { Vec } = evalTranslated(c.text, { '../shim': {} });
    expect(Vec.infos()).toEqual([null, null, null, null]);
    expect(Vec.ints()).toEqual([0, 0, 5, 0, 0]);
    expect(Vec.nums()).toEqual([0, 0]);
    expect(Vec.flags()).toEqual([false, false, false, false]);
    expect(Vec.strs('2')).toEqual([null, null]);
    expect(Vec.strs('x')).toEqual([]);
    expect(Vec.viaCall()).toEqual([0, 0, 0]);
    expect(Vec.calls).toBe(1);
    expect(Vec.empty()).toEqual([]);
    expect(Vec.nested()).toEqual([null, null]);
  });
});
