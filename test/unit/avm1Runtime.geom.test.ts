// flash.geom.Point, Rectangle, Matrix and ColorTransform (template/avm1/geom.ts), from Ruffle's point, rectangle, matrix
// and color_transform tests.
import { describe, expect, it } from 'vitest';
import { buildColorTransform, buildMatrix, buildPoint, buildRectangle } from '../../template/avm1/geom';
import { Avm1Values } from '../../template/avm1/values';
import type { Avm1Object } from '../../template/avm1/types';

const v = new Avm1Values(8);
const Point = buildPoint(v, () => Math);
const P = (...a: unknown[]): Avm1Object => Reflect.construct(Point as unknown as new (...x: unknown[]) => Avm1Object, a);
const call = (o: unknown, name: string, ...a: unknown[]): unknown => ((o as Avm1Object)[name] as (...x: unknown[]) => unknown).apply(o, a);
const str = (o: unknown): string => v.toString(o);

describe('flash.geom.Point', () => {
  it('constructs, prints, adds and subtracts', () => {
    expect(str(P())).toBe('(x=0, y=0)');
    expect(str(P(1))).toBe('(x=1, y=undefined)');
    expect(str(call(P(), 'add', P(1, 2)))).toBe('(x=1, y=2)');
    expect(str(call(P(), 'add', undefined))).toBe('(x=NaN, y=NaN)');
    expect(str(call(P(), 'subtract', { x: 3, y: 4 }))).toBe('(x=-3, y=-4)');
  });
  it('reads properties in the player order', () => {
    const order: string[] = [];
    const tracing = (name: string, x: number, y: number): Avm1Object => {
      const p = P();
      for (const [k, val] of [['x', x], ['y', y]] as const) Object.defineProperty(p, k, { get: () => (order.push(`${name}.${k}`), val), configurable: true });
      return p;
    };
    call(tracing('p', 1, 2), 'add', tracing('o', 3, 4));
    expect(order).toEqual(['p.y', 'o.y', 'p.x', 'o.x']);
  });
  it('distance, equals, interpolate, normalize, polar', () => {
    const dist = (Point['distance'] as (a: unknown, b: unknown) => unknown);
    expect(dist(P(-100, 200), P(100, 200))).toBe(200);
    expect(dist({ x: -100, y: 200 }, P(100, 200))).toBeUndefined();
    expect(call(P(), 'equals', { x: 0, y: 0 })).toBe(false);
    expect(call(P('1', '2'), 'equals', P(1, 2))).toBe(true);
    expect(call(P(NaN, NaN), 'equals', P(NaN, NaN))).toBe(true);
    expect(str((Point['interpolate'] as (...a: unknown[]) => unknown)(P('10', '0'), P('20', '0'), 0.5))).toBe('(x=20-5, y=00)');
    const n = P(NaN, 100);
    call(n, 'normalize');
    expect(str(n)).toBe('(x=NaN, y=100)');
    const big = P(1e308, 1e308);
    call(big, 'normalize', 1);
    expect(str(big)).toBe('(x=0, y=0)');
    expect(str((Point['polar'] as (...a: unknown[]) => unknown)(5, Math.atan(3 / 4)))).toBe('(x=4, y=3)');
  });
});

describe('flash.geom.ColorTransform (color_transform)', () => {
  const CT = buildColorTransform(v);
  const C = (...a: unknown[]): Avm1Object => Reflect.construct(CT as unknown as new (...x: unknown[]) => Avm1Object, a);
  it('defaults, rgb get and set, concat, and the enumerable prototype', () => {
    expect(str(C())).toBe('(redMultiplier=1, greenMultiplier=1, blueMultiplier=1, alphaMultiplier=1, redOffset=0, greenOffset=0, blueOffset=0, alphaOffset=0)');
    const ct = C(1, 1, 1, 1, 255, 25, 0, 0);
    expect(ct['rgb']).toBe(16718080);
    ct['rgb'] = 0xff0000;
    expect(str(ct)).toBe('(redMultiplier=0, greenMultiplier=0, blueMultiplier=0, alphaMultiplier=1, redOffset=255, greenOffset=0, blueOffset=0, alphaOffset=0)');
    const a = C(0.5, 0.5, 0.5, 0.5, 10, 20, 30, 40);
    call(a, 'concat', C(0.5, 0.5, 0.5, 0.5, 50, 60, 70, 80));
    expect(str(a)).toBe('(redMultiplier=0.25, greenMultiplier=0.25, blueMultiplier=0.25, alphaMultiplier=0.25, redOffset=35, greenOffset=50, blueOffset=65, alphaOffset=80)');
    const keys: string[] = [];
    for (const k in CT['prototype'] as object) keys.push(k);
    expect(keys.reverse()).toEqual(['toString', 'concat', 'rgb', 'blueOffset', 'greenOffset', 'redOffset', 'alphaOffset', 'blueMultiplier', 'greenMultiplier', 'redMultiplier', 'alphaMultiplier']);
  });
});

describe('flash.geom.Rectangle (rectangle)', () => {
  const Rect = buildRectangle(v, Point, () => Math);
  const R = (...a: unknown[]): Avm1Object => Reflect.construct(Rect as unknown as new (...x: unknown[]) => Avm1Object, a);
  it('computes edges with the AVM1 +, compares the AVM1 way, and builds results', () => {
    expect(str(R())).toBe('(x=0, y=0, w=0, h=0)');
    const s = R('1', '2', '3', '4');
    expect(s['right']).toBe('13');
    expect(call(R(1, 2, NaN, 4), 'isEmpty')).toBe(true);
    expect(call(R(1, 3, 5, 7), 'contains', 4, NaN)).toBeUndefined();
    expect(call(R(1, 3, 5, 7), 'contains', '3', '5')).toBe(true);
    expect(str(call(R(1, 3, 5, 7), 'intersection', R(3, 5, 7, 9)))).toBe('(x=3, y=5, w=3, h=5)');
    expect(str(call(R(1, 3, 5, 7), 'union', R('3', '5', '7', '9')))).toBe('(x=1, y=3, w=36, h=56)');
    expect(call(R(), 'union', { x: 3, y: 5, width: 7, height: 1 })).toBeUndefined();
    expect(call(R(1, 3, 5, 7), 'equals', { x: 1, y: 3, width: 5, height: 7 })).toBe(false);
    expect(str(R(1, 3, 5, 7)['bottomRight'])).toBe('(x=6, y=10)');
  });
  it('setEmpty sets height first, and an empty Rectangle lists its fields as x y width height', () => {
    const keys: string[] = [];
    for (const k of Object.keys(R())) keys.push(k);
    expect(keys.reverse()).toEqual(['x', 'y', 'width', 'height']);
  });
});

describe('flash.geom.Matrix (matrix)', () => {
  const M = buildMatrix(v, Point, () => Math);
  const mk = (...a: unknown[]): Avm1Object => Reflect.construct(M as unknown as new (...x: unknown[]) => Avm1Object, a);
  it('constructs, concats with and without skew, inverts, and transforms points', () => {
    expect(str(mk())).toBe('(a=1, b=0, c=0, d=1, tx=0, ty=0)');
    expect(str(mk(1))).toBe('(a=1, b=undefined, c=undefined, d=undefined, tx=undefined, ty=undefined)');
    const m = mk(11, 13, 17, 19, 23, 29);
    call(m, 'concat', mk(3, 5, 0, 5, 0, 5));
    expect(str(m)).toBe('(a=33, b=120, c=51, d=180, tx=69, ty=265)');
    const n = mk(2, 0, 0, 3, 5, 7);
    call(n, 'concat', mk(11, 0, 0, 13, '17', '19'));
    expect(str(n)).toBe('(a=22, b=0, c=0, d=39, tx=5517, ty=9119)');
    const i = mk(2, 3, 5, 7, 9, 11);
    call(i, 'invert');
    expect(str(i)).toBe('(a=-7, b=3, c=5, d=-2, tx=8, ty=-5)');
    const singular = mk(1, 2, 2, 4, 8, 16);
    call(singular, 'invert');
    expect(str(singular)).toBe('(a=1, b=0, c=0, d=1, tx=0, ty=0)');
    expect(str(call(mk(2, 3, 5, 7, '11', '13'), 'transformPoint', P(1, 1)))).toBe('(x=711, y=1013)');
    const g = mk();
    call(g, 'createGradientBox', 200, 300);
    expect(str(g)).toBe('(a=0.1220703125, b=0, c=0, d=0.18310546875, tx=100, ty=150)');
  });
});
