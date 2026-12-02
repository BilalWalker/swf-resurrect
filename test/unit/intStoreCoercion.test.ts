// Values stored into int and uint slots are coerced as AVM2 does; expressions are not. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { coerceToDeclared } from '../../src/translate/intCoerce';

const SRC = `package {
 public class K {
  public var count:int = 3;
  private var _u:uint = 0xFFFFFFFF;
  public var ratio:Number = 0.5;
  public static var S:int = 7;
  public function K(n:int, f:Number = 1.5, u:uint = 2) {
   var a:int = f * 2;
   var b:int = int(f);
   var c:Number = f / 2;
   var d:int = n;
   a = f / 3;
   a /= 2;
   a += c;
   a |= 1;
   count = a * c;
   this.count = c;
   _u = -1;
   S = c;
   c = a / 4;
   a = c > 1 ? c : 2;
   foo(a = c, 1);
  }
  private function foo(x:int, y:*):void { y.z = 1.5; }
 }
}
`;

describe('int and uint stores', () => {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
  const text = planTranslate([{ className: 'K', source: SRC }], sc, tsSyntaxCheck).classes[0].text;
  it('coerces initialisers of fields and locals, and int and uint parameters on entry', () => {
    expect(text).toContain('public count: number = 3;');
    expect(text).toContain('private _u: number = 0xFFFFFFFF;');
    expect(text).toContain('n = n | 0;\n    u = u >>> 0;\n    var a: number = (f * 2) | 0;');
    expect(text).toContain('var b: number = (f | 0);');
    expect(text).toContain('var c: number = f / 2;');
    expect(text).toContain('var d: number = n;');
    expect(text).toContain('x = x | 0;\n    y.z = 1.5;');
    expect(text).not.toMatch(/f = f/);
  });
  it('coerces plain and compound assignments to int and uint slots, and nothing else', () => {
    expect(text).toContain('a = (f / 3) | 0;');
    expect(text).toContain('a = (a / (2)) | 0;');
    expect(text).toContain('a = (a + (c)) | 0;');
    expect(text).toContain('a |= 1;');
    expect(text).toContain('this.count = (a * c) | 0;');
    expect(text).toContain('this.count = c | 0;');
    expect(text).toContain('this._u = (-1) >>> 0;');
    expect(text).toContain('K.S = c | 0;');
    expect(text).toContain('c = a / 4;');
    expect(text).toContain('a = (c > 1 ? c : 2) | 0;');
    expect(text).toContain('this.foo(a = c | 0, 1);');
    expect(tsSyntaxCheck(text)).toEqual([]);
  });
  it('keeps values that are already coerced', () => {
    expect(coerceToDeclared('int', '-5')).toBe('-5');
    expect(coerceToDeclared('int', '2147483648')).toBe('(2147483648) | 0');
    expect(coerceToDeclared('uint', '-1')).toBe('(-1) >>> 0');
    expect(coerceToDeclared('int', '(x | 0)')).toBe('(x | 0)');
    expect(coerceToDeclared('int', '(a | 0) + (b | 0)')).toBe('((a | 0) + (b | 0)) | 0');
    expect(coerceToDeclared('Number', 'x / 2')).toBe('x / 2');
    expect(coerceToDeclared('int', 'k', 'int')).toBe('k');
  });
});
