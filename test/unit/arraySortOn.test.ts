import { describe, expect, it } from 'vitest';
import '../../template/shim';

interface Row {
  name: string;
  n: number;
}
const rows = (): Row[] => [
  { name: 'pear', n: 10 },
  { name: 'Apple', n: 9 },
  { name: 'fig', n: 100 },
  { name: 'apple', n: 2 },
];
const names = (a: Row[]): string => a.map((r) => r.name).join(',');
const nums = (a: Row[]): string => a.map((r) => r.n).join(',');

describe('Array.sortOn', () => {
  it('has the five option constants with the AS3 values', () => {
    expect([Array.CASEINSENSITIVE, Array.DESCENDING, Array.UNIQUESORT, Array.RETURNINDEXEDARRAY, Array.NUMERIC]).toEqual([1, 2, 4, 8, 16]);
  });

  it('sorts in place by one field as strings and returns the array', () => {
    const a = rows();
    expect(a.sortOn('name')).toBe(a);
    expect(names(a)).toBe('Apple,apple,fig,pear');
    // Without NUMERIC a number field is compared as text.
    expect(nums(rows().sortOn('n'))).toBe('10,100,2,9');
  });

  it('applies NUMERIC, DESCENDING and CASEINSENSITIVE, alone and added together', () => {
    expect(nums(rows().sortOn('n', Array.NUMERIC))).toBe('2,9,10,100');
    expect(nums(rows().sortOn('n', Array.NUMERIC | Array.DESCENDING))).toBe('100,10,9,2');
    expect(names(rows().sortOn('name', Array.DESCENDING))).toBe('pear,fig,apple,Apple');
    expect(names(rows().sortOn('name', Array.CASEINSENSITIVE))).toBe('Apple,apple,fig,pear');
    expect(names(rows().sortOn('name', Array.CASEINSENSITIVE | Array.DESCENDING))).toBe('pear,fig,Apple,apple');
  });

  it('sorts by several fields, with one option value for all or one per field', () => {
    const a = [
      { g: 'b', n: 2 },
      { g: 'a', n: 10 },
      { g: 'b', n: 1 },
      { g: 'a', n: 9 },
    ];
    const show = (x: typeof a): string => x.map((r) => `${r.g}${r.n}`).join(',');
    expect(show(a.slice().sortOn(['g', 'n'], [0, Array.NUMERIC]))).toBe('a9,a10,b1,b2');
    expect(show(a.slice().sortOn(['g', 'n'], [Array.DESCENDING, Array.NUMERIC | Array.DESCENDING]))).toBe('b2,b1,a10,a9');
    expect(show(a.slice().sortOn(['g', 'n'], Array.DESCENDING))).toBe('b2,b1,a9,a10');
    // An options array of another length is ignored.
    expect(show(a.slice().sortOn(['g', 'n'], [Array.DESCENDING]))).toBe('a10,a9,b1,b2');
  });

  it('gives the sorted indices with RETURNINDEXEDARRAY and leaves the array as it was', () => {
    const a = rows();
    expect(a.sortOn('n', Array.NUMERIC | Array.RETURNINDEXEDARRAY)).toEqual([3, 1, 0, 2]);
    expect(nums(a)).toBe('10,9,100,2');
  });

  it('gives 0 with UNIQUESORT when two elements are equal, and sorts when none are', () => {
    const a = rows();
    expect(a.sortOn('name', Array.UNIQUESORT | Array.CASEINSENSITIVE)).toBe(0);
    expect(names(a)).toBe('pear,Apple,fig,apple');
    expect(a.sortOn('name', Array.UNIQUESORT)).toBe(a);
    expect(names(a)).toBe('Apple,apple,fig,pear');
  });

  it('keeps the order of elements that compare equal, and sorts an empty array', () => {
    const a = [
      { k: 1, id: 'x' },
      { k: 0, id: 'y' },
      { k: 1, id: 'z' },
    ];
    expect((a.sortOn('k', Array.NUMERIC) as typeof a).map((r) => r.id).join('')).toBe('yxz');
    const empty: Row[] = [];
    expect(empty.sortOn('n')).toBe(empty);
  });

  it('is not enumerable: for-in over an array lists the indices only', () => {
    const keys: string[] = [];
    for (const k in ['a', 'b']) keys.push(k);
    expect(keys).toEqual(['0', '1']);
    expect(Object.keys(Array)).toEqual([]);
    expect(Object.prototype.propertyIsEnumerable.call(Array.prototype, 'sortOn')).toBe(false);
  });
});
