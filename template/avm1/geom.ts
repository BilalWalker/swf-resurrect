// flash.geom.Point. Every read of x, y and length goes through the object's own properties, in the order the player
// reads them, so getters (addProperty) and overridden methods are seen as in Flash.
//
// Evidence: Ruffle's AVM1 test `point` (commit 6cc7a26a, MIT OR Apache-2.0), named at each rule.
import type { Avm1Values } from './values';
import type { Avm1Object } from './types';

function hidden(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
}

/** An AVM1 property read: undefined on undefined, null and primitives. */
function get(o: unknown, key: string): unknown {
  return (typeof o === 'object' || typeof o === 'function') && o !== null ? (o as Avm1Object)[key] : undefined;
}

export function buildPoint(v: Avm1Values, mathOf: () => unknown): Avm1Object {
  const num = (x: unknown): number => v.toNumber(x);
  const proto: Avm1Object = {};
  // new Point() is (0, 0); otherwise x and y are the arguments as given (point: new Point(1) is (x=1, y=undefined)).
  const PointCtor = function (this: Avm1Object, ...args: unknown[]): void {
    this['x'] = args.length === 0 ? 0 : args[0];
    this['y'] = args.length === 0 ? 0 : args[1];
  } as unknown as Avm1Object;
  PointCtor['prototype'] = proto;
  hidden(proto, 'constructor', PointCtor);
  const make = (x: unknown, y: unknown): Avm1Object => Reflect.construct(PointCtor as unknown as new (...a: unknown[]) => Avm1Object, [x, y]);
  const isPoint = (o: unknown): boolean => {
    if (typeof o !== 'object' || o === null) return false;
    const p = PointCtor['prototype'];
    for (let q = Object.getPrototypeOf(o) as unknown; q !== null && q !== undefined; q = Object.getPrototypeOf(q)) if (q === p) return true;
    return false;
  };

  // toString reads x, then y.
  hidden(proto, 'toString', function (this: unknown): string {
    const x = get(this, 'x');
    return `(x=${v.toString(x)}, y=${v.toString(get(this, 'y'))})`;
  });
  // add and subtract read this.y, other.y, this.x, other.x; add is the AVM1 + (point: add(undefined) is NaN).
  hidden(proto, 'add', function (this: unknown, other: unknown): Avm1Object {
    const y = v.add(get(this, 'y'), get(other, 'y'));
    const x = v.add(get(this, 'x'), get(other, 'x'));
    return make(x, y);
  });
  hidden(proto, 'subtract', function (this: unknown, other: unknown): Avm1Object {
    const ty = get(this, 'y');
    const y = num(ty) - num(get(other, 'y'));
    const tx = get(this, 'x');
    const x = num(tx) - num(get(other, 'x'));
    return make(x, y);
  });
  // equals: only a Point (by prototype) can be equal; reads other.x, this.x, then other.y, this.y, with AVM1 ==
  // ('1' equals 1, NaN equals NaN); `this` need not be a Point.
  hidden(proto, 'equals', function (this: unknown, other: unknown): boolean {
    if (!isPoint(other)) return false;
    const ox = get(other, 'x');
    if (!v.eq(get(this, 'x'), ox)) return false;
    const oy = get(other, 'y');
    return v.eq(get(this, 'y'), oy);
  });
  // clone reads y, then x.
  hidden(proto, 'clone', function (this: unknown): Avm1Object {
    const y = get(this, 'y');
    return make(get(this, 'x'), y);
  });
  // length reads x twice, then y twice.
  Object.defineProperty(proto, 'length', {
    configurable: true,
    enumerable: false,
    get(this: unknown): number {
      const xx = num(get(this, 'x')) * num(get(this, 'x'));
      const yy = num(get(this, 'y')) * num(get(this, 'y'));
      return Math.sqrt(xx + yy);
    },
  });
  // normalize(len): when this.length is above 0, x and y are scaled by len / length (len is read only then); a
  // length of NaN, 0 or undefined leaves the point as it is (point: new Point(NaN, 100).normalize() keeps it).
  hidden(proto, 'normalize', function (this: unknown, len: unknown): void {
    const length = num(get(this, 'length'));
    if (!(length > 0)) return;
    const f = num(len) / length;
    const t = this as Avm1Object;
    t['x'] = num(get(t, 'x')) * f;
    t['y'] = num(get(t, 'y')) * f;
  });
  // offset(dx, dy): x then y, each read and written, with the AVM1 + (point: offset(500) gives y NaN).
  hidden(proto, 'offset', function (this: unknown, dx: unknown, dy: unknown): void {
    const t = this as Avm1Object;
    if (typeof t !== 'object' || t === null) return;
    t['x'] = v.add(get(t, 'x'), dx);
    t['y'] = v.add(get(t, 'y'), dy);
  });

  // Point.distance(a, b) is a.subtract(b).length, both looked up on the objects (point: a plain object gives
  // undefined; an overridden subtract is called).
  hidden(PointCtor, 'distance', function (a: unknown, b: unknown): unknown {
    const sub = get(a, 'subtract');
    if (typeof sub !== 'function') return undefined;
    return get((sub as (o: unknown) => unknown).call(a, b), 'length');
  });
  // Point.interpolate(a, b, f) is b + (a - b) * f per axis, y first, with the AVM1 + (point: two string points
  // give "20-5").
  hidden(PointCtor, 'interpolate', function (a: unknown, b: unknown, f: unknown): Avm1Object {
    const by = get(b, 'y');
    const y = v.add(by, (num(get(a, 'y')) - num(get(b, 'y'))) * num(f));
    const bx = get(b, 'x');
    const x = v.add(bx, (num(get(a, 'x')) - num(get(b, 'x'))) * num(f));
    return make(x, y);
  });
  // Point.polar(len, angle): y = len * Math.sin(angle) first, then x with Math.cos, through the current Math object
  // (point: a script that replaces Math.sin sees it called).
  hidden(PointCtor, 'polar', function (len: unknown, angle: unknown): Avm1Object {
    const M = mathOf() as Avm1Object;
    const call = (name: string): unknown => {
      const fn = get(M, name);
      return typeof fn === 'function' ? (fn as (x: unknown) => unknown).call(M, angle) : undefined;
    };
    const sin = call('sin');
    const y = num(len) * num(sin);
    const cos = call('cos');
    const x = num(len) * num(cos);
    return make(x, y);
  });
  return PointCtor;
}

const CT_FIELDS = ['redMultiplier', 'greenMultiplier', 'blueMultiplier', 'alphaMultiplier', 'redOffset', 'greenOffset', 'blueOffset', 'alphaOffset'] as const;
const CT_DEFAULTS = [1, 1, 1, 1, 0, 0, 0, 0];

/**
 * flash.geom.ColorTransform (color_transform): eight numbers, defaults 1, 1, 1, 1, 0, 0, 0, 0; the fields, rgb,
 * concat and toString are enumerable accessors and methods of the prototype; a field set to a non-number reads NaN.
 */
export function buildColorTransform(v: Avm1Values): Avm1Object {
  const data = new WeakMap<object, number[]>();
  const of = (o: unknown): number[] | undefined => (typeof o === 'object' && o !== null ? data.get(o) : undefined);
  const proto: Avm1Object = {};
  const Ctor = function (this: Avm1Object, ...args: unknown[]): void {
    data.set(this, CT_DEFAULTS.map((d, i) => (args.length === 0 || args[i] === undefined ? d : v.toNumber(args[i]))));
  } as unknown as Avm1Object;
  Ctor['prototype'] = proto;
  Object.defineProperty(proto, 'constructor', { value: Ctor, writable: true, configurable: true, enumerable: false });
  const visible = (name: string, d: PropertyDescriptor): void => {
    Object.defineProperty(proto, name, { ...d, configurable: true, enumerable: true });
  };
  // Made in this order, so for..in (newest first) lists toString, concat, rgb, blueOffset ... alphaMultiplier.
  for (const name of ['alphaMultiplier', 'redMultiplier', 'greenMultiplier', 'blueMultiplier', 'alphaOffset', 'redOffset', 'greenOffset', 'blueOffset'] as const) {
    const i = CT_FIELDS.indexOf(name);
    visible(name, {
      get(this: unknown): unknown {
        return of(this)?.[i];
      },
      set(this: unknown, x: unknown) {
        const d = of(this);
        if (d !== undefined) d[i] = v.toNumber(x);
      },
    });
  }
  // rgb: the three colour offsets as 0xRRGGBB; setting it sets those offsets from a 32-bit integer and the three
  // colour multipliers to 0 (color_transform: "RGB", "RGB set", and 2^65 gives 0).
  visible('rgb', {
    get(this: unknown): unknown {
      const d = of(this);
      if (d === undefined) return undefined;
      return (((d[4]! | 0) & 255) << 16) | (((d[5]! | 0) & 255) << 8) | ((d[6]! | 0) & 255);
    },
    set(this: unknown, x: unknown) {
      const d = of(this);
      if (d === undefined) return;
      const n = v.toNumber(x) | 0;
      d[0] = d[1] = d[2] = 0;
      d[4] = (n >> 16) & 255;
      d[5] = (n >> 8) & 255;
      d[6] = n & 255;
    },
  });
  // concat(second): this then second: each multiplier multiplies, each offset adds this multiplier times the second's
  // offset (color_transform: "combine"); anything else leaves it as it is ("Bad concat").
  visible('concat', {
    value: function (this: unknown, second: unknown): void {
      const d = of(this);
      const s = of(second);
      if (d === undefined || s === undefined) return;
      for (let i = 0; i < 4; i++) {
        d[i + 4] = d[i + 4]! + d[i]! * s[i + 4]!;
        d[i] = d[i]! * s[i]!;
      }
    },
    writable: true,
  });
  visible('toString', {
    value: function (this: unknown): string {
      const d = of(this);
      if (d === undefined) return '[object Object]';
      return `(${CT_FIELDS.map((f, i) => `${f}=${v.toString(d[i])}`).join(', ')})`;
    },
    writable: true,
  });
  return Ctor;
}

/**
 * flash.geom.Rectangle (rectangle). Flash's own Rectangle is ActionScript, and this follows what that code does,
 * read for read: the AVM1 + (so string fields join), AVM1 comparisons (a NaN comparison is undefined, and `a <= b`
 * is the negation of `b < a`), && that gives an operand, arguments of a call read last to first, and methods
 * (isEmpty, setEmpty, clone) and Math looked up when used. The prototype's members are enumerable.
 */
export function buildRectangle(v: Avm1Values, Point: Avm1Object, mathOf: () => unknown): Avm1Object {
  const num = (x: unknown): number => v.toNumber(x);
  const truthy = (x: unknown): boolean => v.toBoolean(x);
  const ge = (a: unknown, b: unknown): boolean => !truthy(v.lt(a, b));
  const le = (a: unknown, b: unknown): boolean => !truthy(v.lt(b, a));
  const gt = (a: unknown, b: unknown): unknown => v.lt(b, a);
  /** AVM1 a && b && ...: the first operand that is false, else the last. */
  const and = (...parts: Array<() => unknown>): unknown => {
    let r: unknown;
    for (const p of parts) {
      r = p();
      if (!truthy(r)) return r;
    }
    return r;
  };
  const method = (o: unknown, name: string, ...args: unknown[]): unknown => {
    const f = get(o, name);
    return typeof f === 'function' ? (f as (...a: unknown[]) => unknown).apply(o, args) : undefined;
  };
  const math = (name: string, a: unknown, b: unknown): unknown => method(mathOf(), name, a, b);
  const set = (o: unknown, key: string, value: unknown): void => {
    if ((typeof o === 'object' || typeof o === 'function') && o !== null) Reflect.set(o as object, key, value);
  };
  const proto: Avm1Object = {};
  const Rect = function (this: Avm1Object, ...args: unknown[]): void {
    if (args.length === 0) {
      method(this, 'setEmpty');
      return;
    }
    this['x'] = args[0];
    this['y'] = args[1];
    this['width'] = args[2];
    this['height'] = args[3];
  } as unknown as Avm1Object;
  Rect['prototype'] = proto;
  Object.defineProperty(proto, 'constructor', { value: Rect, writable: true, configurable: true, enumerable: false });
  const make = (...args: unknown[]): Avm1Object => Reflect.construct(Rect as unknown as new (...a: unknown[]) => Avm1Object, args);
  const makePoint = (x: unknown, y: unknown): Avm1Object => Reflect.construct(Point as unknown as new (...a: unknown[]) => Avm1Object, [x, y]);
  const isRect = (o: unknown): boolean => {
    if (typeof o !== 'object' || o === null) return false;
    const p = Rect['prototype'];
    for (let q = Object.getPrototypeOf(o) as unknown; q !== null && q !== undefined; q = Object.getPrototypeOf(q)) if (q === p) return true;
    return false;
  };
  const fn = (name: string, f: (this: unknown, ...a: unknown[]) => unknown): void => {
    Object.defineProperty(proto, name, { value: f, writable: true, configurable: true, enumerable: true });
  };
  const accessor = (name: string, getter: (this: unknown) => unknown, setter: (this: unknown, x: unknown) => void): void => {
    Object.defineProperty(proto, name, { get: getter, set: setter, configurable: true, enumerable: true });
  };

  // Made in this order, so for..in (newest first) lists toString, equals, union ... setEmpty, clone.
  fn('clone', function () {
    const h = get(this, 'height');
    const w = get(this, 'width');
    const y = get(this, 'y');
    return make(get(this, 'x'), y, w, h);
  });
  // setEmpty: x = y = width = height = 0, which sets height first.
  fn('setEmpty', function () {
    set(this, 'height', 0);
    set(this, 'width', 0);
    set(this, 'y', 0);
    set(this, 'x', 0);
    return undefined;
  });
  fn('isEmpty', function () {
    const a = le(get(this, 'width'), 0);
    return a || le(get(this, 'height'), 0);
  });
  accessor('left', function () {
    return get(this, 'x');
  }, function (x) {
    const w = get(this, 'width');
    set(this, 'width', v.add(w, num(get(this, 'x')) - num(x)));
    set(this, 'x', x);
  });
  accessor('right', function () {
    const x = get(this, 'x');
    return v.add(x, get(this, 'width'));
  }, function (r) {
    set(this, 'width', num(r) - num(get(this, 'x')));
  });
  accessor('top', function () {
    return get(this, 'y');
  }, function (y) {
    const h = get(this, 'height');
    set(this, 'height', v.add(h, num(get(this, 'y')) - num(y)));
    set(this, 'y', y);
  });
  accessor('bottom', function () {
    const y = get(this, 'y');
    return v.add(y, get(this, 'height'));
  }, function (b) {
    set(this, 'height', num(b) - num(get(this, 'y')));
  });
  accessor('topLeft', function () {
    const y = get(this, 'y');
    return makePoint(get(this, 'x'), y);
  }, function (p) {
    const w = get(this, 'width');
    set(this, 'width', v.add(w, num(get(this, 'x')) - num(get(p, 'x'))));
    const h = get(this, 'height');
    set(this, 'height', v.add(h, num(get(this, 'y')) - num(get(p, 'y'))));
    set(this, 'x', get(p, 'x'));
    set(this, 'y', get(p, 'y'));
  });
  accessor('bottomRight', function () {
    const y = get(this, 'y');
    const b = v.add(y, get(this, 'height'));
    const x = get(this, 'x');
    return makePoint(v.add(x, get(this, 'width')), b);
  }, function (p) {
    const px = get(p, 'x');
    set(this, 'width', num(px) - num(get(this, 'x')));
    const py = get(p, 'y');
    set(this, 'height', num(py) - num(get(this, 'y')));
  });
  accessor('size', function () {
    const h = get(this, 'height');
    return makePoint(get(this, 'width'), h);
  }, function (p) {
    set(this, 'width', get(p, 'x'));
    set(this, 'height', get(p, 'y'));
  });
  // inflate and inflatePoint: x -= d; width += 2 * d; then y and height (rectangle: "self.inflate(dx, dy) with valueOf").
  const inflate = (t: unknown, dx: () => unknown, dy: () => unknown): void => {
    const x = get(t, 'x');
    set(t, 'x', num(x) - num(dx()));
    const w = get(t, 'width');
    set(t, 'width', v.add(w, 2 * num(dx())));
    const y = get(t, 'y');
    set(t, 'y', num(y) - num(dy()));
    const h = get(t, 'height');
    set(t, 'height', v.add(h, 2 * num(dy())));
  };
  fn('inflate', function (dx, dy) {
    inflate(this, () => dx, () => dy);
    return undefined;
  });
  fn('inflatePoint', function (p) {
    inflate(this, () => get(p, 'x'), () => get(p, 'y'));
    return undefined;
  });
  // offset and offsetPoint: x += d with the AVM1 + (rectangle: offset with two strings joins them).
  fn('offset', function (dx, dy) {
    set(this, 'x', v.add(get(this, 'x'), dx));
    set(this, 'y', v.add(get(this, 'y'), dy));
    return undefined;
  });
  fn('offsetPoint', function (p) {
    const x = get(this, 'x');
    set(this, 'x', v.add(x, get(p, 'x')));
    const y = get(this, 'y');
    set(this, 'y', v.add(y, get(p, 'y')));
    return undefined;
  });
  fn('contains', function (x, y) {
    return and(
      () => ge(x, get(this, 'x')),
      () => {
        const l = get(this, 'x');
        return v.lt(x, v.add(l, get(this, 'width')));
      },
      () => ge(y, get(this, 'y')),
      () => {
        const t = get(this, 'y');
        return v.lt(y, v.add(t, get(this, 'height')));
      },
    );
  });
  fn('containsPoint', function (p) {
    return and(
      () => {
        const px = get(p, 'x');
        return ge(px, get(this, 'x'));
      },
      () => {
        const px = get(p, 'x');
        const l = get(this, 'x');
        return v.lt(px, v.add(l, get(this, 'width')));
      },
      () => {
        const py = get(p, 'y');
        return ge(py, get(this, 'y'));
      },
      () => {
        const py = get(p, 'y');
        const t = get(this, 'y');
        return v.lt(py, v.add(t, get(this, 'height')));
      },
    );
  });
  fn('containsRectangle', function (r) {
    const rx = get(r, 'x');
    const r1 = v.add(rx, get(r, 'width'));
    const ry = get(r, 'y');
    const b1 = v.add(ry, get(r, 'height'));
    const tx = get(this, 'x');
    const r2 = v.add(tx, get(this, 'width'));
    const ty = get(this, 'y');
    const b2 = v.add(ty, get(this, 'height'));
    return and(
      () => {
        const a = get(r, 'x');
        return ge(a, get(this, 'x'));
      },
      () => v.lt(get(r, 'x'), r2),
      () => {
        const a = get(r, 'y');
        return ge(a, get(this, 'y'));
      },
      () => v.lt(get(r, 'y'), b2),
      () => gt(r1, get(this, 'x')),
      () => le(r1, r2),
      () => gt(b1, get(this, 'y')),
      () => le(b1, b2),
    );
  });
  // intersection: a new Rectangle (setEmpty), empty when either is empty, else the overlap, emptied when it has no
  // area (rectangle: "intersection: property access order", "setEmpty dispatch").
  fn('intersection', function (r) {
    const result = make();
    if (truthy(method(this, 'isEmpty')) || truthy(method(r, 'isEmpty'))) {
      method(result, 'setEmpty');
      return result;
    }
    let a = get(r, 'x');
    set(result, 'x', math('max', get(this, 'x'), a));
    a = get(r, 'y');
    set(result, 'y', math('max', get(this, 'y'), a));
    const rr = v.add(get(r, 'x'), get(r, 'width'));
    const tr = v.add(get(this, 'x'), get(this, 'width'));
    set(result, 'width', num(math('min', tr, rr)) - num(get(result, 'x')));
    const rb = v.add(get(r, 'y'), get(r, 'height'));
    const tb = v.add(get(this, 'y'), get(this, 'height'));
    set(result, 'height', num(math('min', tb, rb)) - num(get(result, 'y')));
    if (le(get(result, 'width'), 0) || le(get(result, 'height'), 0)) method(result, 'setEmpty');
    return result;
  });
  fn('intersects', function (r) {
    return !truthy(method(method(this, 'intersection', r), 'isEmpty'));
  });
  // union: the other's clone when this is empty, this clone when the other is empty, else the bounding rectangle.
  fn('union', function (r) {
    if (truthy(method(this, 'isEmpty'))) return method(r, 'clone');
    if (truthy(method(r, 'isEmpty'))) return method(this, 'clone');
    const result = make();
    let a = get(r, 'x');
    set(result, 'x', math('min', get(this, 'x'), a));
    a = get(r, 'y');
    set(result, 'y', math('min', get(this, 'y'), a));
    const rr = v.add(get(r, 'x'), get(r, 'width'));
    const tr = v.add(get(this, 'x'), get(this, 'width'));
    set(result, 'width', num(math('max', tr, rr)) - num(get(result, 'x')));
    const rb = v.add(get(r, 'y'), get(r, 'height'));
    const tb = v.add(get(this, 'y'), get(this, 'height'));
    set(result, 'height', num(math('max', tb, rb)) - num(get(result, 'y')));
    return result;
  });
  // equals: only a Rectangle; other.x == this.x, then y, width, height (rectangle: "equals: property access order").
  fn('equals', function (o) {
    if (!isRect(o)) return false;
    return and(
      () => {
        const a = get(o, 'x');
        return v.eq(a, get(this, 'x'));
      },
      () => {
        const a = get(o, 'y');
        return v.eq(a, get(this, 'y'));
      },
      () => {
        const a = get(o, 'width');
        return v.eq(a, get(this, 'width'));
      },
      () => {
        const a = get(o, 'height');
        return v.eq(a, get(this, 'height'));
      },
    );
  });
  fn('toString', function () {
    const x = get(this, 'x');
    const y = get(this, 'y');
    const w = get(this, 'width');
    const h = get(this, 'height');
    return `(x=${v.toString(x)}, y=${v.toString(y)}, w=${v.toString(w)}, h=${v.toString(h)})`;
  });
  return Rect;
}

/**
 * flash.geom.Matrix (matrix). Flash's Matrix is ActionScript too; this follows that code read for read, as Ruffle's
 * matrix test shows: the AVM1 + where the code adds (so string fields join), AVM1 == against 0 for the skew tests,
 * arguments of an inner call read last to first, and identity, concat, rotate, scale, createBox, deltaTransformPoint
 * and Math looked up when used. The prototype's methods are enumerable.
 */
export function buildMatrix(v: Avm1Values, Point: Avm1Object, mathOf: () => unknown): Avm1Object {
  const num = (x: unknown): number => v.toNumber(x);
  const nonZero = (x: unknown): boolean => !v.eq(x, 0);
  const method = (o: unknown, name: string, ...args: unknown[]): unknown => {
    const f = get(o, name);
    return typeof f === 'function' ? (f as (...a: unknown[]) => unknown).apply(o, args) : undefined;
  };
  const set = (o: unknown, key: string, value: unknown): void => {
    if ((typeof o === 'object' || typeof o === 'function') && o !== null) Reflect.set(o as object, key, value);
  };
  const proto: Avm1Object = {};
  const Matrix = function (this: Avm1Object, ...args: unknown[]): void {
    if (args.length === 0) {
      method(this, 'identity');
      return;
    }
    this['a'] = args[0];
    this['b'] = args[1];
    this['c'] = args[2];
    this['d'] = args[3];
    this['tx'] = args[4];
    this['ty'] = args[5];
  } as unknown as Avm1Object;
  Matrix['prototype'] = proto;
  Object.defineProperty(proto, 'constructor', { value: Matrix, writable: true, configurable: true, enumerable: false });
  const make = (...args: unknown[]): Avm1Object => Reflect.construct(Matrix as unknown as new (...a: unknown[]) => Avm1Object, args);
  const makePoint = (x: unknown, y: unknown): Avm1Object => Reflect.construct(Point as unknown as new (...a: unknown[]) => Avm1Object, [x, y]);
  const fn = (name: string, f: (this: unknown, ...a: unknown[]) => unknown): void => {
    Object.defineProperty(proto, name, { value: f, writable: true, configurable: true, enumerable: true });
  };
  const mul = (a: unknown, b: unknown): number => num(a) * num(b);

  // Made in this order, so for..in (newest first) lists toString, transformPoint ... invert, concat.
  // concat(m): this then m; the skew terms only when this.b, this.c, m.b or m.c is not 0 (matrix: "concat").
  fn('concat', function (m) {
    let a: unknown = mul(get(this, 'a'), get(m, 'a'));
    let d: unknown = mul(get(this, 'd'), get(m, 'd'));
    let b: unknown = 0;
    let c: unknown = 0;
    let tx: unknown = v.add(mul(get(this, 'tx'), get(m, 'a')), get(m, 'tx'));
    let ty: unknown = v.add(mul(get(this, 'ty'), get(m, 'd')), get(m, 'ty'));
    if (nonZero(get(this, 'b')) || nonZero(get(this, 'c')) || nonZero(get(m, 'b')) || nonZero(get(m, 'c'))) {
      a = v.add(a, mul(get(this, 'b'), get(m, 'c')));
      d = v.add(d, mul(get(this, 'c'), get(m, 'b')));
      const b1 = mul(get(this, 'a'), get(m, 'b'));
      b = v.add(b, b1 + mul(get(this, 'b'), get(m, 'd')));
      const c1 = mul(get(this, 'c'), get(m, 'a'));
      c = v.add(c, c1 + mul(get(this, 'd'), get(m, 'c')));
      tx = v.add(tx, mul(get(this, 'ty'), get(m, 'c')));
      ty = v.add(ty, mul(get(this, 'tx'), get(m, 'b')));
    }
    set(this, 'a', a);
    set(this, 'b', b);
    set(this, 'c', c);
    set(this, 'd', d);
    set(this, 'tx', tx);
    set(this, 'ty', ty);
    return undefined;
  });
  // invert: without skew 1/a and 1/d; with skew through the determinant (0 gives identity()) and the translation
  // through deltaTransformPoint (matrix: "invert").
  fn('invert', function () {
    if (!nonZero(get(this, 'b')) && !nonZero(get(this, 'c'))) {
      set(this, 'a', 1 / num(get(this, 'a')));
      set(this, 'd', 1 / num(get(this, 'd')));
      set(this, 'c', 0);
      set(this, 'b', 0);
      set(this, 'tx', -num(get(this, 'a')) * num(get(this, 'tx')));
      set(this, 'ty', -num(get(this, 'd')) * num(get(this, 'ty')));
      return undefined;
    }
    const a = get(this, 'a');
    const b = get(this, 'b');
    const c = get(this, 'c');
    const d = get(this, 'd');
    let det = mul(a, d) - mul(b, c);
    if (v.eq(det, 0)) {
      method(this, 'identity');
      return undefined;
    }
    det = 1 / det;
    set(this, 'a', num(d) * det);
    set(this, 'b', -num(b) * det);
    set(this, 'c', -num(c) * det);
    set(this, 'd', num(a) * det);
    const ty = get(this, 'ty');
    const p = method(this, 'deltaTransformPoint', makePoint(get(this, 'tx'), ty));
    set(this, 'tx', -num(get(p, 'x')));
    set(this, 'ty', -num(get(p, 'y')));
    return undefined;
  });
  // createBox(sx, sy, rotation, tx, ty): identity, rotate, scale, then tx and ty (0 when not given).
  fn('createBox', function (...args) {
    method(this, 'identity');
    method(this, 'rotate', args[2]);
    method(this, 'scale', args[0], args[1]);
    set(this, 'tx', args.length > 3 ? args[3] : 0);
    set(this, 'ty', args.length > 4 ? args[4] : 0);
    return undefined;
  });
  // createGradientBox(w, h, rotation, tx, ty) is createBox(w / 1638.4, h / 1638.4, rotation, tx + w / 2, ty + h / 2),
  // rotation, tx and ty 0 when not given (matrix: "createGradientBox ... with valueOf" shows the reading order).
  fn('createGradientBox', function (...args) {
    const [w, h] = args;
    const rot = args.length > 2 ? args[2] : 0;
    const tx = args.length > 3 ? args[3] : 0;
    const ty = args.length > 4 ? args[4] : 0;
    const ny = v.add(ty, num(h) / 2);
    const nx = v.add(tx, num(w) / 2);
    const sy = num(h) / 1638.4;
    const sx = num(w) / 1638.4;
    method(this, 'createBox', sx, sy, rot, nx, ny);
    return undefined;
  });
  fn('clone', function () {
    const ty = get(this, 'ty');
    const tx = get(this, 'tx');
    const d = get(this, 'd');
    const c = get(this, 'c');
    const b = get(this, 'b');
    return make(get(this, 'a'), b, c, d, tx, ty);
  });
  // identity: a = d = 1, b = c = 0, tx = ty = 0, which sets d, a, c, b, ty, tx in that order.
  fn('identity', function () {
    set(this, 'd', 1);
    set(this, 'a', 1);
    set(this, 'c', 0);
    set(this, 'b', 0);
    set(this, 'ty', 0);
    set(this, 'tx', 0);
    return undefined;
  });
  fn('rotate', function (angle) {
    const M = mathOf();
    const cos = method(M, 'cos', angle);
    const sin = method(M, 'sin', angle);
    method(this, 'concat', make(cos, sin, -num(sin), cos, 0, 0));
    return undefined;
  });
  // translate: tx += dx, ty += dy with the AVM1 + (matrix: string arguments join).
  fn('translate', function (dx, dy) {
    set(this, 'tx', v.add(get(this, 'tx'), dx));
    set(this, 'ty', v.add(get(this, 'ty'), dy));
    return undefined;
  });
  fn('scale', function (sx, sy) {
    method(this, 'concat', make(sx, 0, 0, sy, 0, 0));
    return undefined;
  });
  fn('deltaTransformPoint', function (p) {
    const y = v.add(mul(get(this, 'd'), get(p, 'y')), mul(get(this, 'b'), get(p, 'x')));
    const x = v.add(mul(get(this, 'a'), get(p, 'x')), mul(get(this, 'c'), get(p, 'y')));
    return makePoint(x, y);
  });
  fn('transformPoint', function (p) {
    const y = v.add(v.add(mul(get(this, 'd'), get(p, 'y')), mul(get(this, 'b'), get(p, 'x'))), get(this, 'ty'));
    const x = v.add(v.add(mul(get(this, 'a'), get(p, 'x')), mul(get(this, 'c'), get(p, 'y'))), get(this, 'tx'));
    return makePoint(x, y);
  });
  fn('toString', function () {
    const parts = ['a', 'b', 'c', 'd', 'tx', 'ty'].map((k) => `${k}=${v.toString(get(this, k))}`);
    return `(${parts.join(', ')})`;
  });
  return Matrix;
}
