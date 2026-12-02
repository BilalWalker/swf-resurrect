// AVM1 SharedObject: local saves (`SharedObject.getLocal(name)`) kept in the browser's localStorage.
//
// getLocal gives one object per name (and local path) for the life of the movie, with `data` read back from storage.
// `flush()` writes `data` at once and returns true; `clear()` empties it and removes the stored copy; `getSize()`
// gives the stored length. As in Flash, `data` is also written when the page goes away (pagehide). What `data` may
// hold: numbers (NaN and the infinities too), strings, booleans, null, undefined, Dates, arrays and objects of those,
// nested and with shared references; functions and clips are left out, and an object of a class comes back as a plain
// object (as in Flash, where AS2 classes are not kept). Without localStorage (blocked, or Node) the data lives only in
// memory: Named_Limit avm1-sharedobject-memory. getRemote and remote shared objects are not implemented.
import { namedLimit } from '../shim/internal';
import type { Avm1Object } from './types';

/** The storage a SharedObject writes to; localStorage in the page. Injected by tests. */
export interface SoStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

let storageOverride: SoStorage | null | undefined;

/** Tests: use `s` as the storage (null: no storage at all); undefined restores the page's localStorage. */
export function setSharedObjectStorage(s: SoStorage | null | undefined): void {
  storageOverride = s;
}

function storage(): SoStorage | null {
  if (storageOverride !== undefined) return storageOverride;
  try {
    const ls = (globalThis as { localStorage?: SoStorage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

/** Characters Flash refuses in a shared object name (getLocal then returns null). */
const BAD_NAME = /[~%&\\;:"',<>?# ]/;

const PREFIX = 'swf-resurrect:so:';

// ---- encoding: a tagged tree, so undefined, NaN, Infinity, Dates and shared references survive ----

type Enc =
  | { t: 'u' }
  | { t: 'n'; v: number | string }
  | { t: 's'; v: string }
  | { t: 'b'; v: boolean }
  | { t: 'z' }
  | { t: 'd'; v: number }
  | { t: 'a'; id: number; v: Array<[string, Enc]> }
  | { t: 'o'; id: number; v: Array<[string, Enc]> }
  | { t: 'r'; id: number };

function encode(value: unknown, seen: Map<object, number>): Enc | null {
  if (value === undefined) return { t: 'u' };
  if (value === null) return { t: 'z' };
  if (typeof value === 'number') return { t: 'n', v: Number.isFinite(value) ? value : String(value) };
  if (typeof value === 'string') return { t: 's', v: value };
  if (typeof value === 'boolean') return { t: 'b', v: value };
  if (value instanceof Date) return { t: 'd', v: value.getTime() };
  if (typeof value !== 'object') return null; // functions and the like are not kept
  const known = seen.get(value);
  if (known !== undefined) return { t: 'r', id: known };
  const id = seen.size;
  seen.set(value, id);
  const entries: Array<[string, Enc]> = [];
  const keys = Array.isArray(value) ? [...Object.keys(value)] : Object.keys(value);
  for (const k of keys) {
    let v: unknown;
    try {
      v = (value as Record<string, unknown>)[k];
    } catch {
      continue;
    }
    const e = encode(v, seen);
    if (e !== null) entries.push([k, e]);
  }
  return Array.isArray(value) ? { t: 'a', id, v: entries } : { t: 'o', id, v: entries };
}

function decode(e: Enc, made: Map<number, unknown>): unknown {
  switch (e.t) {
    case 'u':
      return undefined;
    case 'z':
      return null;
    case 'n':
      return typeof e.v === 'number' ? e.v : Number(e.v);
    case 's':
    case 'b':
      return e.v;
    case 'd':
      return new Date(e.v);
    case 'r':
      return made.get(e.id);
    case 'a':
    case 'o': {
      const out: Record<string, unknown> = e.t === 'a' ? ([] as unknown as Record<string, unknown>) : {};
      made.set(e.id, out);
      for (const [k, v] of e.v) out[k] = decode(v, made);
      return out;
    }
  }
}

/** The stored text of `data`. */
export function encodeData(data: unknown): string {
  return JSON.stringify(encode(data, new Map()));
}

/** `data` read back from stored text; a plain empty object when the text is missing or not readable. */
export function decodeData(text: string | null): Record<string, unknown> {
  if (text === null) return {};
  try {
    const v = decode(JSON.parse(text) as Enc, new Map());
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function hidden(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
}

/** The `SharedObject` class of _global. `page` is the page path that keys the stored copies (location.pathname). */
export function buildSharedObject(page: () => string = defaultPage): Avm1Object {
  const open = new Map<string, Avm1Object>();
  const proto: Avm1Object = {};
  const keyOf = (so: Avm1Object): string => so['__key'] as string;
  const write = (so: Avm1Object): boolean => {
    const s = storage();
    if (s === null) {
      namedLimit('avm1-sharedobject-memory', 'SharedObject data is kept in memory only: localStorage is not available');
      return true;
    }
    try {
      s.setItem(keyOf(so), encodeData(so['data']));
      return true;
    } catch {
      return false;
    }
  };
  hidden(proto, 'flush', function (this: Avm1Object): boolean {
    return write(this);
  });
  hidden(proto, 'clear', function (this: Avm1Object): void {
    this['data'] = {};
    try {
      storage()?.removeItem(keyOf(this));
    } catch {
      // nothing stored to remove
    }
  });
  hidden(proto, 'getSize', function (this: Avm1Object): number {
    return encodeData(this['data']).length;
  });
  hidden(proto, 'close', (): undefined => undefined);
  hidden(proto, 'setFps', (): boolean => false);
  hidden(proto, 'connect', function (): boolean {
    namedLimit('avm1-unsupported:SharedObject.connect', 'remote shared objects are not implemented');
    return false;
  });
  const Ctor = function (): void {} as unknown as Avm1Object;
  Ctor['prototype'] = proto;
  hidden(proto, 'constructor', Ctor);
  hidden(Ctor, 'getLocal', function (name: unknown, localPath?: unknown): Avm1Object | null {
    const n = name === undefined || name === null ? '' : String(name);
    if (n === '' || BAD_NAME.test(n)) return null;
    const path = localPath === undefined || localPath === null ? page() : String(localPath);
    const key = `${PREFIX}${path}:${n}`;
    const had = open.get(key);
    if (had !== undefined) return had;
    const so = Object.create(proto) as Avm1Object;
    hidden(so, '__key', key);
    let text: string | null = null;
    try {
      text = storage()?.getItem(key) ?? null;
    } catch {
      text = null;
    }
    so['data'] = decodeData(text);
    open.set(key, so);
    return so;
  });
  hidden(Ctor, 'getRemote', function (): null {
    namedLimit('avm1-unsupported:SharedObject.getRemote', 'remote shared objects are not implemented');
    return null;
  });
  // Flash writes local data when the movie goes away; the page's pagehide is that moment here.
  const w = globalThis as { addEventListener?: (type: string, fn: () => void) => void };
  if (typeof w.addEventListener === 'function') {
    w.addEventListener('pagehide', () => {
      for (const so of open.values()) write(so);
    });
  }
  return Ctor;
}

function defaultPage(): string {
  try {
    return (globalThis as { location?: { pathname?: string } }).location?.pathname ?? '/';
  } catch {
    return '/';
  }
}
