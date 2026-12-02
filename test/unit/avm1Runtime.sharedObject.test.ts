// AVM1 SharedObject.getLocal over localStorage (template/avm1/sharedObject.ts).
import { afterEach, describe, expect, it } from 'vitest';
import { buildSharedObject, decodeData, encodeData, setSharedObjectStorage, type SoStorage } from '../../template/avm1/sharedObject';
import { frameUnit } from '../support/avm1RuntimeHarness';
import { sceneOf, sprite, start, type Started } from '../support/avm1RuntimeScene';

class MemoryStorage implements SoStorage {
  readonly items = new Map<string, string>();
  getItem(k: string): string | null {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.items.set(k, v);
  }
  removeItem(k: string): void {
    this.items.delete(k);
  }
}

let current: Started | null = null;
afterEach(() => {
  current?.done();
  current = null;
  setSharedObjectStorage(undefined);
});

describe('SharedObject.getLocal in a movie', () => {
  it('flush writes data; a new movie reads it back through getLocal', () => {
    const store = new MemoryStorage();
    setSharedObjectStorage(store);
    current = start(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.so = s.SharedObject.getLocal('mnb21');
        s.trace(s.so.data.created);
        s.so.data.created = 1;
        s.so.data.namez = 'Sarge';
        s.so.data.medals = [1, 0, 2];
        s.trace(s.so.flush());
        s.trace(s.SharedObject.getLocal('mnb21') === s.so);
      }),
    ]);
    expect(current.lines).toEqual(['undefined', 'true', 'true']);
    current.done();
    current = start(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        const d = s.SharedObject.getLocal('mnb21').data;
        s.trace(d.created);
        s.trace(d.namez);
        s.trace(d.medals.length);
        s.trace(d.medals[2]);
      }),
    ]);
    expect(current.lines).toEqual(['1', 'Sarge', '3', '2']);
  });
  it('an invalid name gives null; clear empties data and the stored copy', () => {
    const store = new MemoryStorage();
    setSharedObjectStorage(store);
    current = start(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.trace(s.SharedObject.getLocal('bad name'));
        s.trace(s.SharedObject.getLocal(''));
        const so = s.SharedObject.getLocal('ok');
        so.data.x = 5;
        so.flush();
        so.clear();
        s.trace(so.data.x);
      }),
    ]);
    expect(current.lines).toEqual(['null', 'null', 'undefined']);
    expect([...store.items.keys()]).toEqual([]);
  });
});

describe('SharedObject without localStorage', () => {
  it('keeps data in memory, flush still returns true, and records the Named_Limit', () => {
    setSharedObjectStorage(null);
    current = start(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        const so = s.SharedObject.getLocal('save');
        so.data.score = 7;
        s.trace(so.flush());
        s.trace(s.SharedObject.getLocal('save').data.score);
      }),
    ]);
    expect(current.lines).toEqual(['true', '7']);
    expect(current.limits()).toContain('avm1-sharedobject-memory');
  });
});

describe('encoding of data', () => {
  it('keeps undefined, NaN, Infinity, Dates, nesting and shared references; drops functions', () => {
    const shared = { n: 1 };
    const d = decodeData(encodeData({ u: undefined, nan: NaN, inf: -Infinity, when: new Date(5), list: [shared, shared], f: () => 1, deep: { a: { b: 'c' } } }));
    expect(Object.keys(d)).toEqual(['u', 'nan', 'inf', 'when', 'list', 'deep']);
    expect(d['u']).toBeUndefined();
    expect(d['nan']).toBeNaN();
    expect(d['inf']).toBe(-Infinity);
    expect((d['when'] as Date).getTime()).toBe(5);
    const list = d['list'] as Array<{ n: number }>;
    expect(Array.isArray(list) && list[0] === list[1] && list[0]!.n === 1).toBe(true);
    expect((d['deep'] as { a: { b: string } }).a.b).toBe('c');
  });
  it('reads a missing or damaged copy as an empty object', () => {
    expect(decodeData(null)).toEqual({});
    expect(decodeData('{not json')).toEqual({});
  });
  it('the local path keys the copy', () => {
    const store = new MemoryStorage();
    setSharedObjectStorage(store);
    const SO = buildSharedObject(() => '/game/index.html') as unknown as { getLocal(n: string, p?: string): { data: Record<string, unknown>; flush(): boolean } };
    const a = SO.getLocal('s');
    a.data['v'] = 1;
    a.flush();
    SO.getLocal('s', '/').flush();
    expect([...store.items.keys()].sort()).toEqual(['swf-resurrect:so:/:s', 'swf-resurrect:so:/game/index.html:s']);
  });
});
