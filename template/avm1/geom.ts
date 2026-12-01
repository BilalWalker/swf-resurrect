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
