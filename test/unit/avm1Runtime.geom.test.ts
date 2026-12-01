// flash.geom.Point (template/avm1/geom.ts), from Ruffle's `point` test.
import { describe, expect, it } from 'vitest';
import { buildPoint } from '../../template/avm1/geom';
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
