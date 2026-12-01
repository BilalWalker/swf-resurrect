// Object.watch and unwatch: a watched property becomes an accessor that keeps the value and passes every write
// through the watcher, which returns the value to store (watch: the clamper keeps a variable between min and max).
//
// Evidence: Ruffle's AVM1 test `watch` (commit 6cc7a26a, MIT OR Apache-2.0):
//   - watch() and watch(name) and watch(name, not-a-function) give false; watch(name, fn[, data]) gives true and a
//     second watch of the same name replaces the watcher;
//   - the watcher is called as fn(name, oldValue, newValue, userData) with `this` the object, and its result is stored;
//   - a watcher that throws leaves the property undefined and the error goes on to the writer;
//   - deleting a watched property removes the value but not the watch (the next write reports "from undefined");
//   - unwatch(name) gives true once, then false; unwatch() gives false.
// Not covered: a watcher that writes its own property again (watch_recursion_*: Flash stops the recursion at a depth
// this runtime does not have, so it ends in a JavaScript stack overflow that is reported as an error), and watching a
// property made by addProperty (watch_virtual_property), which records the Named_Limit avm1-watch-virtual.

import { namedLimit } from '../shim/internal';

interface Watch {
  fn: (this: unknown, ...args: unknown[]) => unknown;
  userData: unknown;
  value: unknown;
  present: boolean;
}

const watches = new WeakMap<object, Map<string, Watch>>();

function watchOf(obj: object, name: string): Watch | undefined {
  return watches.get(obj)?.get(name);
}

/** The value read: the watched one, or while the object has none of its own, the inherited one. */
function current(obj: object, name: string, w: Watch): unknown {
  if (w.present) return w.value;
  const proto = Object.getPrototypeOf(obj) as object | null;
  return proto === null ? undefined : Reflect.get(proto, name, obj);
}

function define(obj: object, name: string, w: Watch): void {
  Object.defineProperty(obj, name, {
    configurable: true,
    enumerable: w.present,
    get: () => current(obj, name, w),
    set(this: unknown, next: unknown) {
      // The old value of an inherited property is the inherited one (watch: LoggingWatcher's prototype value true).
      const old = current(obj, name, w);
      let stored: unknown;
      try {
        stored = w.fn.call(this, name, old, next, w.userData);
      } catch (err) {
        w.value = undefined;
        w.present = true;
        define(obj, name, w);
        throw err;
      }
      w.value = stored;
      if (!w.present) {
        w.present = true;
        define(obj, name, w);
      }
    },
  });
}

/** obj.watch(name, fn, userData): true when the watcher is set. */
export function watchProperty(obj: object, args: readonly unknown[], name: string): boolean {
  if (args.length < 2 || typeof args[1] !== 'function') return false;
  const fn = args[1] as Watch['fn'];
  const existing = watchOf(obj, name);
  if (existing !== undefined) {
    existing.fn = fn;
    existing.userData = args[2];
    return true;
  }
  const d = Object.getOwnPropertyDescriptor(obj, name);
  if (d !== undefined && (d.configurable === false || !('value' in d))) {
    namedLimit('avm1-watch-virtual', `watch of "${name}", a property made by addProperty or a native one, is not implemented`);
    return false;
  }
  const w: Watch = { fn, userData: args[2], value: d?.value, present: d !== undefined };
  let map = watches.get(obj);
  if (map === undefined) watches.set(obj, (map = new Map()));
  map.set(name, w);
  define(obj, name, w);
  return true;
}

/** obj.unwatch(name): true when a watcher was removed; the property keeps its value as a plain property. */
export function unwatchProperty(obj: object, args: readonly unknown[], name: string): boolean {
  if (args.length === 0) return false;
  const w = watchOf(obj, name);
  if (w === undefined) return false;
  watches.get(obj)?.delete(name);
  if (w.present) Object.defineProperty(obj, name, { configurable: true, enumerable: true, writable: true, value: w.value });
  else Reflect.deleteProperty(obj, name);
  return true;
}

/** delete of a watched property: the value goes, the watch stays. Undefined when `name` is not watched. */
export function deleteWatched(obj: object, name: string): boolean | undefined {
  const w = watchOf(obj, name);
  if (w === undefined) return undefined;
  if (!w.present) return false;
  w.present = false;
  w.value = undefined;
  define(obj, name, w);
  return true;
}
