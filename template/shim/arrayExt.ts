/**
 * The AS3 members of Array that JavaScript lacks: `sortOn` and the five sort option constants. They are added to the
 * JavaScript Array itself, because a translated `Array` (and a `Vector`) is a JavaScript array. `sortOn` is not
 * enumerable, so `for (k in array)` still lists the indices only.
 *
 * array.sortOn(name)                      by one field, as strings, ascending
 * array.sortOn(name, options)             options: the constants added together
 * array.sortOn([n1, n2], [o1, o2])        by n1, then n2; one option value per field
 * array.sortOn([n1, n2], options)         the one option value holds for every field
 *
 * array.sort(options)                      AS3 form: the elements themselves compared under the options
 * array.sort(compare, options)             AS3 form: the function compares; DESCENDING, UNIQUESORT and
 *                                          RETURNINDEXEDARRAY still apply
 * array.sort() and array.sort(compare)     go to JavaScript's own sort, unchanged
 *
 * From the AS3 documentation, not read in Ruffle and not measured: the five values; an options array whose length
 * differs from the names is ignored; UNIQUESORT gives 0 and leaves the array as it was when two elements are equal in
 * every field; RETURNINDEXEDARRAY gives the indices in sorted order and leaves the array as it was. Ours: with an
 * options array, UNIQUESORT and RETURNINDEXEDARRAY are read from its first value; elements that compare equal keep
 * their order (Flash does not promise an order).
 */
export const ARRAY_CASEINSENSITIVE = 1;
export const ARRAY_DESCENDING = 2;
export const ARRAY_UNIQUESORT = 4;
export const ARRAY_RETURNINDEXEDARRAY = 8;
export const ARRAY_NUMERIC = 16;

declare global {
  interface Array<T> {
    sortOn(fieldName: any, options?: any): any;
    sort(options: number): any;
    sort(compareFn: ((a: T, b: T) => number) | null | undefined, options: number): any;
  }
  interface ArrayConstructor {
    readonly CASEINSENSITIVE: number;
    readonly DESCENDING: number;
    readonly UNIQUESORT: number;
    readonly RETURNINDEXEDARRAY: number;
    readonly NUMERIC: number;
  }
}

function fieldOf(item: unknown, name: string): unknown {
  return (item as Record<string, unknown>)[name];
}

function compareField(a: unknown, b: unknown, options: number): number {
  let result: number;
  if ((options & ARRAY_NUMERIC) !== 0) {
    const x = Number(a);
    const y = Number(b);
    // NaN sorts after every number, as an undefined field would.
    if (Number.isNaN(x) || Number.isNaN(y)) result = Number.isNaN(x) === Number.isNaN(y) ? 0 : Number.isNaN(x) ? 1 : -1;
    else result = x < y ? -1 : x > y ? 1 : 0;
  } else {
    let x = String(a);
    let y = String(b);
    if ((options & ARRAY_CASEINSENSITIVE) !== 0) {
      x = x.toLowerCase();
      y = y.toLowerCase();
    }
    result = x < y ? -1 : x > y ? 1 : 0;
  }
  return (options & ARRAY_DESCENDING) !== 0 ? -result : result;
}

function sortOn(this: unknown[], fieldName: unknown, options: unknown = 0): unknown {
  const names = Array.isArray(fieldName) ? fieldName.map(String) : [String(fieldName)];
  let each: number[];
  if (Array.isArray(options)) each = options.length === names.length ? options.map((o) => Number(o) | 0) : names.map(() => 0);
  else each = names.map(() => Number(options) | 0);
  const first = each[0] ?? 0;
  const compare = (a: unknown, b: unknown): number => {
    for (let i = 0; i < names.length; i++) {
      const c = compareField(fieldOf(a, names[i]!), fieldOf(b, names[i]!), each[i]!);
      if (c !== 0) return c;
    }
    return 0;
  };
  return sortWith(this, compare, first);
}

/**
 * The part `sortOn` and the AS3 forms of `sort` share: a stable sort of the indices, then UNIQUESORT (0 and the
 * array untouched when two elements compare equal), RETURNINDEXEDARRAY (the indices, the array untouched), or the
 * array sorted in place and returned.
 */
function sortWith(arr: unknown[], compare: (a: unknown, b: unknown) => number, flags: number): unknown {
  const order = nativeSort.call(
    arr.map((_, i) => i),
    (i: number, j: number) => compare(arr[i], arr[j]) || i - j,
  ) as number[];
  if ((flags & ARRAY_UNIQUESORT) !== 0) {
    for (let k = 1; k < order.length; k++) if (compare(arr[order[k - 1]!], arr[order[k]!]) === 0) return 0;
  }
  if ((flags & ARRAY_RETURNINDEXEDARRAY) !== 0) return order;
  const sorted = order.map((i) => arr[i]);
  for (let k = 0; k < sorted.length; k++) arr[k] = sorted[k];
  return arr;
}

// Typed by hand: the overloads added above would otherwise be what `typeof Array.prototype.sort` picks.
const nativeSort = Array.prototype.sort as (this: unknown[], compareFn?: (a: any, b: any) => number) => unknown[];

/**
 * `Array.prototype.sort` with the two AS3 forms added. A call JavaScript already understands (no argument, or a
 * function alone) goes straight to the built-in sort, so nothing changes for it. A number where the function would
 * be is the AS3 options value; JavaScript throws "The comparison function must be either a function or undefined"
 * for it. With a function and options, a positive result of the function still means "a after b" and DESCENDING
 * turns the order round.
 */
function sort(this: unknown[], first?: unknown, second?: unknown): unknown {
  if (typeof first === 'number') {
    const options = first | 0;
    return sortWith(this, (a, b) => compareField(a, b, options), options);
  }
  if (typeof second === 'number' && (second | 0) !== 0) {
    const options = second | 0;
    const fn = typeof first === 'function' ? (first as (a: unknown, b: unknown) => number) : null;
    const sign = (options & ARRAY_DESCENDING) !== 0 ? -1 : 1;
    // Without a function the options decide the whole comparison (DESCENDING is inside compareField).
    return sortWith(this, fn === null ? (a, b) => compareField(a, b, options) : (a, b) => sign * Number(fn(a, b)), options);
  }
  return first === undefined || first === null ? nativeSort.call(this) : nativeSort.call(this, first as (a: unknown, b: unknown) => number);
}

const hidden = (value: unknown): PropertyDescriptor => ({ value, writable: true, configurable: true, enumerable: false });
Object.defineProperty(Array.prototype, 'sortOn', hidden(sortOn));
Object.defineProperty(Array.prototype, 'sort', hidden(sort));
Object.defineProperty(Array, 'CASEINSENSITIVE', hidden(ARRAY_CASEINSENSITIVE));
Object.defineProperty(Array, 'DESCENDING', hidden(ARRAY_DESCENDING));
Object.defineProperty(Array, 'UNIQUESORT', hidden(ARRAY_UNIQUESORT));
Object.defineProperty(Array, 'RETURNINDEXEDARRAY', hidden(ARRAY_RETURNINDEXEDARRAY));
Object.defineProperty(Array, 'NUMERIC', hidden(ARRAY_NUMERIC));
