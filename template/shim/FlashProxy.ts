import { registerClassName } from './classNames';
import { IllegalOperationError } from './errors';
import { namedLimit } from './errorSink';

/** The most names one enumeration reads: a nextNameIndex that never gives 0 must not hang the page. */
const MAX_ENUMERATED = 1 << 20;

type Key = string | symbol;
type Methods = Record<string, (...args: unknown[]) => unknown>;

function notImplemented(id: number, method: string): never {
  throw new IllegalOperationError(`Error #${id}: The Proxy class does not implement ${method}. It must be overridden by a subclass.`, id);
}

/** The names a class and its base classes list in a static `_proxyFixedNames`. */
function listedNames(target: object): Set<string> {
  const names = new Set<string>();
  for (let c: unknown = target.constructor; typeof c === 'function'; c = Object.getPrototypeOf(c)) {
    const list: unknown = Object.prototype.hasOwnProperty.call(c, '_proxyFixedNames') ? (c as { _proxyFixedNames?: unknown })._proxyFixedNames : null;
    if (Array.isArray(list)) for (const n of list) names.add(String(n));
  }
  return names;
}

/**
 * flash.utils.Proxy. It is exported as `flash_utils_Proxy`, so the name never meets the JavaScript global `Proxy`.
 *
 * A subclass overrides the flash_proxy methods (plain methods here) and they answer for every name that is not a
 * fixed member of the object:
 *
 *   p.name            getProperty(name)
 *   p.name = v        setProperty(name, v)
 *   name in p         hasProperty(name)        also p.hasOwnProperty(name)
 *   delete p.name     deleteProperty(name)
 *   p.name(a, b)      callProperty(name, a, b) see below
 *   for (k in p)      nextNameIndex, nextName
 *   for each (v in p) nextNameIndex, nextValue (through `for (v of p)` or `proxyValues(p)`)
 *
 * A name is a fixed member when the object or a class on its chain has it (a method, an accessor, a field with a
 * value) or when a class on the chain lists it in a static `_proxyFixedNames` array. A field that is only declared
 * (`declare x: T`) does not exist until it is assigned, so the first assignment would go to setProperty: such a field
 * needs a value or a place in `_proxyFixedNames`. Symbol keys are never sent to the flash_proxy methods.
 *
 * Differences from Flash, by our choice:
 * - JavaScript reads `p.name` before it calls the result, so `p.name(a)` first calls getProperty(name). When the class
 *   overrides callProperty and getProperty gives a function, reading gives a function that calls callProperty with
 *   the name (so a function read from such an object is not the function getProperty gave). Any other value is
 *   called as it is, and that fails as JavaScript fails ("is not a function"); callProperty is not reached.
 * - `delete p.name` calls deleteProperty and its result is not the value of the delete expression.
 * - An enumeration of an object whose class does not override nextNameIndex gives no names (Named_Limit
 *   `proxy-enumeration-not-implemented`); Flash throws Error #2105 there.
 * The error numbers of the methods that are not overridden are from memory of the Flash runtime errors and are not
 * read in Ruffle or measured.
 */
export class flash_utils_Proxy {
  constructor() {
    const target = this as unknown as Record<Key, unknown> & Methods;
    const base = flash_utils_Proxy.prototype as unknown as Methods;
    const listed = listedNames(this);
    /** The names of the enumeration last run: `for (k in p)` asks for each one's descriptor after it. */
    let lastNames = new Set<string>();
    const fixed = (key: Key): boolean => typeof key === 'symbol' || key in target || listed.has(key);
    const overrides = (method: string): boolean => target[method] !== base[method];
    let self: this;
    const handler: ProxyHandler<Record<Key, unknown> & Methods> = {
      get(t, key, receiver) {
        if (fixed(key)) return Reflect.get(t, key, receiver) as unknown;
        const name = key as string;
        const value = self.getProperty(name);
        if (typeof value === 'function' && overrides('callProperty')) {
          return (...args: unknown[]): unknown => self.callProperty(name, ...args);
        }
        return value;
      },
      set(t, key, value, receiver) {
        if (fixed(key)) return Reflect.set(t, key, value, receiver);
        self.setProperty(key as string, value);
        return true;
      },
      has(t, key) {
        if (fixed(key)) return true;
        return Boolean(self.hasProperty(key as string));
      },
      deleteProperty(t, key) {
        if (typeof key === 'symbol' || Object.prototype.hasOwnProperty.call(t, key)) return Reflect.deleteProperty(t, key);
        if (fixed(key)) return true;
        // The result is dropped: in a module a false result of this trap is a TypeError.
        self.deleteProperty(key);
        return true;
      },
      ownKeys() {
        lastNames = new Set(enumerate(self, (i) => String(self.nextName(i))) as string[]);
        return [...lastNames];
      },
      getOwnPropertyDescriptor(t, key) {
        const own = Reflect.getOwnPropertyDescriptor(t, key);
        if (own !== undefined || typeof key === 'symbol') return own;
        if (fixed(key)) return undefined;
        const exists = lastNames.has(key) || (overrides('hasProperty') && Boolean(self.hasProperty(key)));
        if (!exists) return undefined;
        return { value: self.getProperty(key), writable: true, enumerable: true, configurable: true };
      },
    };
    self = new globalThis.Proxy(target, handler) as unknown as this;
    return self;
  }

  getProperty(_name: any): any {
    return notImplemented(2088, 'getProperty');
  }
  setProperty(_name: any, _value: any): void {
    notImplemented(2089, 'setProperty');
  }
  callProperty(_name: any, ..._rest: any[]): any {
    return notImplemented(2090, 'callProperty');
  }
  hasProperty(_name: any): boolean {
    return notImplemented(2091, 'hasProperty');
  }
  deleteProperty(_name: any): boolean {
    return notImplemented(2092, 'deleteProperty');
  }
  getDescendants(_name: any): any {
    return notImplemented(2093, 'getDescendants');
  }
  nextNameIndex(_index: number): number {
    return notImplemented(2105, 'nextNameIndex');
  }
  nextName(_index: number): string | null {
    return notImplemented(2106, 'nextName');
  }
  nextValue(_index: number): any {
    return notImplemented(2107, 'nextValue');
  }
  /** True when the name is an XML attribute name. Names here are strings, so it is always false. */
  isAttribute(_name: any): boolean {
    return false;
  }
  /** `for each (v in p)` written as `for (v of p)`: the values nextValue gives. The method is added below the class. */
  declare readonly _values: () => IterableIterator<any>;
}
registerClassName(flash_utils_Proxy, 'Proxy');
function values(this: flash_utils_Proxy): IterableIterator<any> {
  return proxyValues(this)[Symbol.iterator]();
}
// Added by name here: the Shim member list does not read computed member names.
Object.defineProperty(flash_utils_Proxy.prototype, '_values', { value: values, writable: true, configurable: true });
Object.defineProperty(flash_utils_Proxy.prototype, Symbol.iterator, { value: values, writable: true, configurable: true });

/** Walks nextNameIndex from 0 until it gives 0 and reads one item for each index. */
function enumerate(p: flash_utils_Proxy, read: (index: number) => unknown): unknown[] {
  const out: unknown[] = [];
  if (p.nextNameIndex === flash_utils_Proxy.prototype.nextNameIndex) {
    namedLimit('proxy-enumeration-not-implemented', 'a flash.utils.Proxy object whose class does not override nextNameIndex is enumerated: it gives no names');
    return out;
  }
  let index = Number(p.nextNameIndex(0));
  while (index !== 0 && Number.isFinite(index) && out.length < MAX_ENUMERATED) {
    out.push(read(index));
    index = Number(p.nextNameIndex(index));
  }
  return out;
}

/** True for an object made by a class that extends flash.utils.Proxy. */
export function isFlashProxy(value: unknown): value is flash_utils_Proxy {
  return value instanceof flash_utils_Proxy;
}

/** The values `for each (v in p)` walks: nextValue of every index nextNameIndex gives. */
export function proxyValues(p: flash_utils_Proxy): any[] {
  return enumerate(p, (i) => p.nextValue(i));
}
