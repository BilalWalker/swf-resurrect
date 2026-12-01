// Object.watch / unwatch (template/avm1/watch.ts), from Ruffle's `watch` test.
import { describe, expect, it } from 'vitest';
import { deleteWatched, unwatchProperty, watchProperty } from '../../template/avm1/watch';

describe('watch', () => {
  it('needs a name and a function; passes writes through the watcher and stores its result', () => {
    const o: Record<string, unknown> = {};
    const calls: string[] = [];
    const clamp = function (this: unknown, name: unknown, old: unknown, next: unknown, data: unknown): unknown {
      calls.push(`${String(name)} ${String(old)} ${String(next)} ${JSON.stringify(data)}`);
      return Math.min(Number(next), 10);
    };
    expect(watchProperty(o, [], 'undefined')).toBe(false);
    expect(watchProperty(o, ['v', true], 'v')).toBe(false);
    expect(watchProperty(o, ['v', clamp, { max: 10 }], 'v')).toBe(true);
    o['v'] = 5;
    o['v'] = 11;
    expect(o['v']).toBe(10);
    expect(calls).toEqual(['v undefined 5 {"max":10}', 'v 5 11 {"max":10}']);
  });
  it('a throwing watcher leaves undefined; delete keeps the watch; unwatch gives true once', () => {
    const o: Record<string, unknown> = { v: 1 };
    const seen: unknown[] = [];
    watchProperty(o, ['v', (_n: unknown, old: unknown, next: unknown) => {
      seen.push(old);
      if (next === 'bad') throw new Error('no');
      return next;
    }], 'v');
    expect(() => (o['v'] = 'bad')).toThrow();
    expect(o['v']).toBeUndefined();
    o['v'] = 2;
    expect(deleteWatched(o, 'v')).toBe(true);
    o['v'] = 3;
    expect(seen).toEqual([1, undefined, undefined]);
    expect(unwatchProperty(o, ['v'], 'v')).toBe(true);
    expect(unwatchProperty(o, ['v'], 'v')).toBe(false);
    o['v'] = 4;
    expect(o['v']).toBe(4);
    expect(Object.keys(o)).toEqual(['v']);
  });
  it('the old value of an inherited property is the inherited one (LoggingWatcher)', () => {
    const proto = { value: true };
    const o = Object.create(proto) as Record<string, unknown>;
    const olds: unknown[] = [];
    watchProperty(o, ['value', (_n: unknown, old: unknown, next: unknown) => (olds.push(old), next)], 'value');
    o['value'] = true;
    o['value'] = false;
    expect(olds).toEqual([true, true]);
  });
});
