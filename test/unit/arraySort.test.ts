import { describe, expect, it } from 'vitest';
import '../../template/shim';

describe('Array.sort with the AS3 options', () => {
  it('sorts numbers by value with NUMERIC, where the plain sort compares them as strings', () => {
    const a = [10, 9, 100, 2];
    expect(a.sort(Array.NUMERIC)).toBe(a);
    expect(a).toEqual([2, 9, 10, 100]);
    expect([10, 9, 100, 2].sort()).toEqual([10, 100, 2, 9]);
  });

  it('takes the options added together: NUMERIC | DESCENDING', () => {
    expect([10, 9, 100, 2].sort(Array.NUMERIC | Array.DESCENDING)).toEqual([100, 10, 9, 2]);
  });

  it('compares as strings without NUMERIC, and CASEINSENSITIVE folds the case', () => {
    expect(['pear', 'Apple', 'fig', 'apple'].sort(Array.DESCENDING)).toEqual(['pear', 'fig', 'apple', 'Apple']);
    expect(['pear', 'Banana', 'apple'].sort(Array.CASEINSENSITIVE)).toEqual(['apple', 'Banana', 'pear']);
  });

  it('gives the indices and leaves the array alone with RETURNINDEXEDARRAY', () => {
    const a = [30, 10, 20];
    expect(a.sort(Array.NUMERIC | Array.RETURNINDEXEDARRAY)).toEqual([1, 2, 0]);
    expect(a).toEqual([30, 10, 20]);
  });

  it('gives 0 and leaves the array alone with UNIQUESORT when two elements are equal', () => {
    const a = [3, 1, 3];
    expect(a.sort(Array.NUMERIC | Array.UNIQUESORT)).toBe(0);
    expect(a).toEqual([3, 1, 3]);
    expect([3, 1, 2].sort(Array.NUMERIC | Array.UNIQUESORT)).toEqual([1, 2, 3]);
  });

  it('takes a compare function and options: the function compares, DESCENDING turns the order round', () => {
    const byLength = (x: string, y: string): number => x.length - y.length;
    expect(['ccc', 'a', 'bb'].sort(byLength, Array.DESCENDING)).toEqual(['ccc', 'bb', 'a']);
    const a = ['ccc', 'a', 'bb'];
    expect(a.sort(byLength, Array.RETURNINDEXEDARRAY)).toEqual([1, 2, 0]);
    expect(a).toEqual(['ccc', 'a', 'bb']);
    expect(['aa', 'b', 'cc'].sort(byLength, Array.UNIQUESORT)).toBe(0);
  });

  it('keeps the order of elements that compare equal', () => {
    const a = [{ k: 1, t: 'a' }, { k: 0, t: 'b' }, { k: 1, t: 'c' }, { k: 0, t: 'd' }];
    const out = a.sort((x, y) => x.k - y.k, Array.DESCENDING) as typeof a;
    expect(out.map((r) => r.t).join('')).toBe('acbd');
  });

  it('leaves the JavaScript forms as they were', () => {
    const a = [3, 1, 2];
    expect(a.sort()).toBe(a);
    expect(a).toEqual([1, 2, 3]);
    expect([3, 1, 2].sort((x, y) => y - x)).toEqual([3, 2, 1]);
    expect([3, 1, 2].sort(undefined)).toEqual([1, 2, 3]);
    expect([3, 1, 2].sort((x, y) => y - x, 0)).toEqual([3, 2, 1]);
    expect([undefined, 'b', 'a'].sort()).toEqual(['a', 'b', undefined]);
    expect(() => [2, 1].sort('x' as never)).toThrow(TypeError);
  });

  it('is not enumerable, so for-in over an array still lists the indices only', () => {
    const keys: string[] = [];
    for (const k in ['x', 'y']) keys.push(k);
    expect(keys).toEqual(['0', '1']);
    expect(Object.getOwnPropertyDescriptor(Array.prototype, 'sort')?.enumerable).toBe(false);
  });

  it('does not touch typed arrays', () => {
    expect(Array.from(new Float32Array([3, 1, 2]).sort())).toEqual([1, 2, 3]);
  });
});
