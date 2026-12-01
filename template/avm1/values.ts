// AVM1 value conversions and operators. Pure: no display object, no module state. `swfVersion` is the version of the
// SWF whose code runs (the rules below changed between versions 5, 6 and 7).
//
// Evidence: the conversions follow the expected output of Ruffle's AVM1 tests (commit 6cc7a26a, MIT OR Apache-2.0)
// where a test shows them, named at each rule; the rest follows the ActionScript 2.0 Language Reference and is marked
// "documented".

/** Marks the objects whose AVM1 `typeof` is 'movieclip' and whose string form is a target path. */
export interface DisplayLike {
  readonly avm1Kind: 'movieclip' | 'button' | 'textfield';
  avm1Path(): string;
}

const displayLikes = new WeakMap<object, DisplayLike>();

/** Registers `obj` (a clip or button object) so conversions treat it as a display object. */
export function markDisplayObject(obj: object, like: DisplayLike): void {
  displayLikes.set(obj, like);
}

export function displayLikeOf(v: unknown): DisplayLike | undefined {
  return typeof v === 'object' && v !== null ? displayLikes.get(v) : undefined;
}

/** Functions made by `rt.fn` and the runtime's own natives print as `[type Function]` (documented). */
export function isCallable(v: unknown): v is (...args: unknown[]) => unknown {
  return typeof v === 'function';
}

/**
 * AVM1 number to string: 15 significant digits; exponent form when the decimal exponent is below -5 or at least 15
 * ("1e+21", "1.5e-7"); `NaN`, `Infinity`, `-Infinity`; -0 prints as 0. Documented (Flash Player prints at most 15
 * significant digits); the exponent bounds follow JavaScript's own fixed range for the values a test shows.
 */
export function numberToString(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (n === Infinity) return 'Infinity';
  if (n === -Infinity) return '-Infinity';
  if (n === 0) return '0';
  // The decimal exponent after rounding to 15 digits (log10 rounds 999999999999998 up to 15).
  const exp = Number(Number(n.toPrecision(15)).toExponential().split('e')[1]);
  if (exp < -5 || exp >= 15) {
    const [mantissa, e] = n.toExponential(14).split('e') as [string, string];
    const m = mantissa.includes('.') ? mantissa.replace(/0+$/, '').replace(/\.$/, '') : mantissa;
    const ev = Number(e);
    return `${m}e${ev >= 0 ? '+' : '-'}${Math.abs(ev)}`;
  }
  return String(Number(n.toPrecision(15)));
}

/**
 * AVM1 string to number (SWF 5 and later): an empty or blank string is NaN; `0x` hexadecimal is read; leading
 * whitespace is skipped; anything else after the number gives NaN. Documented.
 */
export function stringToNumber(s: string, swfVersion: number): number {
  // SWF 4 reads the leading decimal number and 0 when there is none: '150a' is 150, '0x96' is 0, 'ab' is 0
  // (add_swf4: "'300' + '150a'" is 450, "'300' + '0x96' + '010'" is 310; equals_swf4_alt: "'100' == '100ABC'" is 1).
  if (swfVersion < 5) {
    const m = /^[\s\u0000]*([-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?)/i.exec(s);
    return m === null ? 0 : Number(m[1]);
  }
  const t = s.replace(/^[\s\u0000]+/, '');
  if (t === '') return NaN;
  if (swfVersion >= 6) {
    // SWF 6 and later read 0x hexadecimal, and a leading 0 with octal digits as octal when nothing comes before it;
    // both keep the low 32 bits as a signed integer, then take the sign (swf6_global_funcs, swf7_global_funcs:
    // "0x1999999981ffffff" is -2113929217, "037777777777" is -1, "-037777777777" is 1, "+010" is 8, " 010" is 10).
    const int32 = (digits: string, sign: string): number => {
      const n = Number(BigInt.asIntN(32, BigInt(digits)));
      return sign === '-' ? -n : n;
    };
    const hex = /^([-+]?)0x([0-9a-f]+)$/i.exec(t);
    if (hex !== null) return int32(`0x${hex[2]}`, hex[1] as string);
    const oct = /^([-+]?)0([0-7]+)$/.exec(s);
    if (oct !== null) return int32(`0o${oct[2]}`, oct[1] as string);
  }
  // Trailing whitespace is not skipped (is_finite: isFinite("  5  ") is false).
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return NaN;
  return Number(t);
}

export class Avm1Values {
  constructor(readonly swfVersion: number) {}

  /** ToPrimitive: valueOf first, then toString, as AVM1 Add2 and Less2 do (documented). */
  toPrimitive(v: unknown): unknown {
    if (typeof v !== 'object' && typeof v !== 'function') return v;
    if (v === null) return v;
    if (displayLikeOf(v) !== undefined) return displayLikeOf(v)!.avm1Path();
    const o = v as { valueOf?: unknown; toString?: unknown };
    if (typeof o.valueOf === 'function') {
      const p = (o.valueOf as () => unknown).call(v);
      if ((typeof p !== 'object' && typeof p !== 'function') || p === null) return p;
    }
    return this.toString(v);
  }

  toNumber(v: unknown): number {
    switch (typeof v) {
      case 'number':
        return v;
      case 'boolean':
        return v ? 1 : 0;
      case 'string':
        return stringToNumber(v, this.swfVersion);
      case 'undefined':
        // SWF 6 and earlier read undefined as 0 (documented); SWF 7 as NaN.
        return this.swfVersion >= 7 ? NaN : 0;
      default:
        if (v === null) return this.swfVersion >= 7 ? NaN : 0;
        if (typeof v === 'function') return NaN;
        {
          const p = this.toPrimitive(v);
          return typeof p === 'object' && p !== null ? NaN : this.toNumber(p);
        }
    }
  }

  toString(v: unknown): string {
    switch (typeof v) {
      case 'string':
        return v;
      case 'number':
        return numberToString(v);
      case 'boolean':
        // SWF 4 prints a boolean as 1 or 0; it is still a boolean (swf4_actions_bool: "trace(true)" gives 1, and
        // "typeof (true == '1')" gives boolean).
        if (this.swfVersion < 5) return v ? '1' : '0';
        return v ? 'true' : 'false';
      case 'undefined':
        // SWF 6 and earlier print undefined as an empty string in a string context (documented).
        return this.swfVersion >= 7 ? 'undefined' : '';
      case 'function': {
        const own = (v as { toString?: unknown }).toString;
        if (typeof own === 'function' && own !== Function.prototype.toString) return String(own.call(v));
        return '[type Function]';
      }
      default: {
        if (v === null) return 'null';
        const like = displayLikeOf(v);
        if (like !== undefined) {
          const ts = (v as { toString?: unknown }).toString;
          // A clip prints as its target path (execution_order4: "_level0.clip1: frame 1").
          if (typeof ts !== 'function' || (ts as { avm1Native?: boolean }).avm1Native === true) return like.avm1Path();
          return this.toString(ts.call(v));
        }
        if (Array.isArray(v) && (v as { toString: unknown }).toString === Array.prototype.toString) {
          // Every index up to length, a hole as undefined and never read from a prototype (global_array: new Array(10)
          // prints "undefined" ten times; array_prototyping: Array.prototype[0] does not fill a hole).
          const parts: string[] = [];
          for (let i = 0; i < v.length; i++) parts.push(this.toString(Object.prototype.hasOwnProperty.call(v, i) ? (v as unknown[])[i] : undefined));
          return parts.join(',');
        }
        const ts = (v as { toString?: unknown }).toString;
        if (typeof ts === 'function') {
          const r = ts.call(v);
          return typeof r === 'string' ? r : this.toString(r);
        }
        // An object with no toString to call prints as [type Object] (issue_768: trace(_global)).
        return '[type Object]';
      }
    }
  }

  /** SWF 7: a non-empty string is true; SWF 6 and earlier: the string as a number (documented). */
  toBoolean(v: unknown): boolean {
    switch (typeof v) {
      case 'boolean':
        return v;
      case 'number':
        return v !== 0 && !Number.isNaN(v);
      case 'string':
        if (this.swfVersion >= 7) return v.length > 0;
        {
          const n = stringToNumber(v, this.swfVersion);
          return n !== 0 && !Number.isNaN(n);
        }
      case 'undefined':
        return false;
      default:
        return v !== null;
    }
  }

  typeOf(v: unknown): string {
    if (v === null) return 'null';
    const like = displayLikeOf(v);
    if (like !== undefined) return like.avm1Kind === 'movieclip' ? 'movieclip' : 'object';
    switch (typeof v) {
      case 'function':
        return 'function';
      case 'object':
        return 'object';
      case 'bigint':
      case 'symbol':
        return 'object';
      default:
        return typeof v;
    }
  }

  /** Add2: strings concatenate (each side through AVM1 toString), anything else adds as numbers. */
  add(a: unknown, b: unknown): string | number {
    // SWF 4: `+` is the numeric Add (add_swf4: "'ab' + 'cd'" is 0); strings join with the separate `add` operator.
    if (this.swfVersion < 5) {
      const na = this.toNumber(a);
      return na + this.toNumber(b);
    }
    const pa = this.toPrimitive(a);
    const pb = this.toPrimitive(b);
    if (typeof pa === 'string' || typeof pb === 'string') return this.toString(pa) + this.toString(pb);
    return this.toNumber(pa) + this.toNumber(pb);
  }

  /**
   * Equals2 (SWF 6 and later), documented. SWF 4: the numeric Equals, which reads the right side first
   * (equals_swf4_alt: "undefined == 0" is true, "n == n" with NaN is false, obj_2's valueOf runs before obj_1's).
   */
  eq(a: unknown, b: unknown): boolean {
    if (this.swfVersion < 5) {
      const nb = this.toNumber(b);
      return this.toNumber(a) === nb;
    }
    // An object with neither valueOf nor toString to call has no primitive value, so it equals null and undefined
    // (global_is_bare: "_global == null" is true).
    const bare = (x: unknown): boolean =>
      typeof x === 'object' && x !== null && displayLikeOf(x) === undefined && typeof (x as { valueOf?: unknown }).valueOf !== 'function' && typeof (x as { toString?: unknown }).toString !== 'function';
    if (a === undefined || a === null) return b === undefined || b === null || bare(b);
    if (b === undefined || b === null) return bare(a);
    const ta = typeof a;
    const tb = typeof b;
    const objA = ta === 'object' || ta === 'function';
    const objB = tb === 'object' || tb === 'function';
    if (objA && objB) return a === b;
    if (objA) return this.eq(this.toPrimitive(a), b);
    if (objB) return this.eq(a, this.toPrimitive(b));
    // Two numbers: NaN equals NaN (equals2_swf5/6/7: "NaN == NaN" and "{valueOf:NaN} == NaN" are true), but a string
    // that reads as NaN does not ('"NaN" == NaN' is false, below).
    if (ta === tb) return ta === 'number' ? a === b || (Number.isNaN(a) && Number.isNaN(b)) : a === b;
    if (ta === 'boolean') return this.eq(a ? 1 : 0, b);
    if (tb === 'boolean') return this.eq(a, b ? 1 : 0);
    return this.toNumber(a) === this.toNumber(b);
  }

  /** Less2: two strings compare by code unit; otherwise numbers, and undefined when either is NaN (documented). */
  lt(a: unknown, b: unknown): boolean | undefined {
    // SWF 4: the numeric Less, false when a side is NaN (lessthan_swf4_alt: "'0x10' < '16'" is true, "n < n" false).
    if (this.swfVersion < 5) {
      const na = this.toNumber(a);
      return na < this.toNumber(b);
    }
    const pa = this.toPrimitive(a);
    const pb = this.toPrimitive(b);
    if (typeof pa === 'string' && typeof pb === 'string') return pa < pb;
    const na = this.toNumber(pa);
    const nb = this.toNumber(pb);
    if (Number.isNaN(na) || Number.isNaN(nb)) return undefined;
    return na < nb;
  }
}
