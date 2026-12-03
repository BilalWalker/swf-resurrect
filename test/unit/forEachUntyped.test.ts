// `for each` over a value typed `*` or Object walks its values. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { FOR_EACH_VALUES } from '../../src/translate/emitTs';
import { flash_utils_Proxy, isFlashProxy, proxyValues } from '../../template/shim/FlashProxy';

describe('for each over an untyped value', () => {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
  it('wraps a field typed Object and a local typed *, and leaves an Array as it is', () => {
    const src = 'package {\n public class K {\n  private var _labels:Object;\n  private var _list:Array;\n  public function f(o:*):int {\n   var n:int = 0;\n   var v:* = undefined;\n   for each(v in this._labels) n++;\n   for each(var w:* in o) n++;\n   for each(var x:* in _list) n++;\n   return n;\n  }\n }\n}\n';
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.text).toContain(`for (v of ${FOR_EACH_VALUES}(this._labels)) {`);
    expect(c.text).toContain(`for (const w of ${FOR_EACH_VALUES}(o)) {`);
    expect(c.text).toContain('for (const x of (this._list ?? [])) {');
    expect(c.text).toMatch(/import \{[^}]*\bisFlashProxy\b[^}]*\bproxyValues\b[^}]*\} from '\.\.\/shim';/);
  });
  it('walks the values of an object, an array, a Map and nothing for null', () => {
    const values = new Function('isFlashProxy', 'proxyValues', `return ${FOR_EACH_VALUES.replace(/\(o: any\): any\[\]/, '(o)')};`)(
      isFlashProxy,
      proxyValues,
    ) as (o: unknown) => unknown[];
    expect(values({ a: 1, b: 'x' })).toEqual([1, 'x']);
    expect(values([3, 4])).toEqual([3, 4]);
    expect(values(new Map([['k', 5]]))).toEqual([5]);
    expect(values(null)).toEqual([]);
    expect(values(undefined)).toEqual([]);
  });
  it('walks a flash.utils.Proxy through nextNameIndex and nextValue (as3-coverage D21)', () => {
    const values = new Function('isFlashProxy', 'proxyValues', `return ${FOR_EACH_VALUES.replace(/\(o: any\): any\[\]/, '(o)')};`)(
      isFlashProxy,
      proxyValues,
    ) as (o: unknown) => unknown[];
    class Three extends flash_utils_Proxy {
      override nextNameIndex(i: number): number {
        return i < 3 ? i + 1 : 0;
      }
      override nextValue(i: number): any {
        return i * 10;
      }
    }
    expect(values(new Three())).toEqual([10, 20, 30]);
  });
});
