// The `rt` helpers of contract point 3: exact names, AVM1 semantics.
import type { Avm1Engine } from './engine';
import { isDontDelete } from './propFlags';
import { deleteWatched } from './watch';
import { makeScope, scopeInfo } from './scope';
import type { Avm1Object, Avm1Runtime, Avm1Scope } from './types';

/** Functions made by `rt.fn`: the scope they close over and the clip they were defined on. */
interface FnInfo {
  readonly scope: Avm1Scope;
  readonly base: unknown;
}
const fnInfos = new WeakMap<object, FnInfo>();

/** True for a function made by `rt.fn`. */
export function isAvm1Function(v: unknown): boolean {
  return typeof v === 'function' && fnInfos.has(v);
}

/** Interfaces a class implements (`rt.implements`), keyed by the class prototype. */
const interfacesOf = new WeakMap<object, unknown[]>();

/**
 * `this` of a call: a scope means the function was reached through the scope chain (`s.f()`), and AVM1 then passes the
 * scope's clip (documented ActionCallFunction: `this` is the current timeline).
 */
function normaliseThis(t: unknown): unknown {
  const info = scopeInfo(t);
  return info === undefined ? t : info.target;
}

export function makeRuntime(e: Avm1Engine): Avm1Runtime {
  const v = e.values;

  const instanceOf = (value: unknown, c: unknown): boolean => {
    if (typeof c !== 'function' && (typeof c !== 'object' || c === null)) return false;
    const proto = (c as { prototype?: unknown }).prototype;
    if (typeof proto !== 'object' || proto === null) return false;
    if (typeof value !== 'object' && typeof value !== 'function') return false;
    if (value === null) return false;
    const implementsIface = (cls: unknown, seen: Set<unknown>): boolean => {
      if (seen.has(cls)) return false;
      seen.add(cls);
      if (cls === c) return true;
      const p = (cls as { prototype?: unknown })?.prototype;
      if (typeof p !== 'object' || p === null) return false;
      // An interface that extends another (`interface Pink extends Red`) is either a prototype chain or an
      // implements list; both are followed.
      for (let q: unknown = p; q !== null && q !== undefined; q = Object.getPrototypeOf(q)) {
        if (q === proto) return true;
        for (const i of interfacesOf.get(q as object) ?? []) if (implementsIface(i, seen)) return true;
      }
      return false;
    };
    for (let p: unknown = Object.getPrototypeOf(value); p !== null && p !== undefined; p = Object.getPrototypeOf(p)) {
      if (p === proto) return true;
      for (const i of interfacesOf.get(p as object) ?? []) if (implementsIface(i, new Set())) return true;
    }
    return false;
  };

  const rt: Avm1Runtime = {
    set(target, key, value) {
      if (target === undefined || target === null) return value;
      if (typeof target !== 'object' && typeof target !== 'function') return value;
      // __proto__ set to undefined or null leaves the object with no prototype (equals2_swf7: such a bare object
      // equals undefined); JavaScript would ignore the write. Clips and scopes keep theirs.
      if (String(key) === '__proto__' && (value === undefined || value === null) && e.recordOfObject(target) === undefined && scopeInfo(target) === undefined) {
        Object.setPrototypeOf(target, null);
        return value;
      }
      // A read-only property (ASSetPropFlags 4) keeps its value without an error.
      Reflect.set(target as object, String(key), value);
      return value;
    },
    del(target, key) {
      if (target === undefined || target === null) return false;
      if (typeof target !== 'object' && typeof target !== 'function') return false;
      const k = String(key);
      const watched = deleteWatched(target as object, k);
      if (watched !== undefined) return watched;
      if (isDontDelete(target as object, k)) return false;
      // Deleting a name the object does not have gives false (object_properties: delete o.non_existent).
      if (scopeInfo(target) === undefined && !Object.prototype.hasOwnProperty.call(target, k)) return false;
      return Reflect.deleteProperty(target as object, k);
    },
    typeOf: (x) => v.typeOf(x),
    instanceOf,
    construct(ctor, args) {
      if (typeof ctor !== 'function') return undefined;
      if (isAvm1Function(ctor)) {
        const proto = (ctor as { prototype?: unknown }).prototype;
        const obj = Object.create(typeof proto === 'object' && proto !== null ? proto : Object.prototype) as Avm1Object;
        Object.defineProperty(obj, '__constructor__', { value: ctor, writable: true, configurable: true, enumerable: false });
        const r = (ctor as (...a: unknown[]) => unknown).apply(obj, args);
        return (typeof r === 'object' && r !== null) || typeof r === 'function' ? r : obj;
      }
      return Reflect.construct(ctor as new (...a: unknown[]) => unknown, args);
    },
    keys(x) {
      if (typeof x !== 'object' && typeof x !== 'function') return [];
      if (x === null) return [];
      // AVM1 visits the newest property first (new_object_enumerate: x then y set, "y" is visited first), and the
      // inherited names before the own ones, leaving out the names the object has itself (prototype_enumerate:
      // "d a b e c"). The translator makes literal properties last to first, so a literal reads in written order.
      const enumerate = (o: object, depth: number): string[] => {
        const own = Object.keys(o).reverse();
        const proto = depth < 64 ? (Object.getPrototypeOf(o) as object | null) : null;
        if (proto === null) return own;
        const ownSet = new Set(own);
        return [...enumerate(proto, depth + 1).filter((k) => !ownSet.has(k)), ...own];
      };
      const out = enumerate(x as object, 0);
      const rec = e.recordOfObject(x);
      if (rec !== undefined) {
        // A clip enumerates its named children too, the last placed first (stage_object_enumerate: foo clip3 clip2 clip1).
        for (const c of e.avmChildren(rec.display).slice().reverse()) {
          const r = e.recordOf(c);
          if (r !== undefined && !r.removed && !out.includes(r.name)) out.push(r.name);
        }
      }
      return out;
    },
    withScope(s, obj) {
      const info = scopeInfo(s);
      if (info === undefined) throw new Error('rt.withScope: not a scope');
      if (obj === undefined || obj === null) return s;
      const o = typeof obj === 'object' || typeof obj === 'function' ? (obj as object) : Object(obj);
      return makeScope(info.target, info.global, [o, ...info.withs], info.fold);
    },
    tellTarget(s, target) {
      const info = scopeInfo(s);
      if (info === undefined) throw new Error('rt.tellTarget: not a scope');
      const base = e.recordOfObject(info.target);
      let rec = e.recordOfObject(target);
      if (rec === undefined && base !== undefined) {
        // tell_target_invalid(_swf6): undefined is "" in SWF 6 (the clip itself) and "undefined" in SWF 7 (not found).
        const path = v.toString(target);
        rec = path === '' ? base : e.resolvePath(base, path);
      }
      // tell_target: a target that is not found ("INVALID", 123) is the root.
      const t = rec !== undefined && !rec.removed ? rec : e.root;
      return makeScope(t.obj, info.global, info.withs, info.fold);
    },
    add: (a, b) => v.add(a, b),
    eq: (a, b) => v.eq(a, b),
    // strictly_equals, strictequals_swf6: "NaN === NaN" is true.
    strictEq: (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)),
    lt: (a, b) => v.lt(a, b),
    toNumber: (x) => v.toNumber(x),
    toString: (x) => v.toString(x),
    toBoolean: (x) => v.toBoolean(x),
    fn(self, s, f) {
      const wrapper = function (this: unknown, ...args: unknown[]): unknown {
        return f.apply(normaliseThis(this), args);
      };
      fnInfos.set(wrapper, { scope: s, base: self });
      return wrapper;
    },
    extends(sub, sup) {
      if (typeof sub !== 'function') throw new Error('rt.extends: the subclass is not a function');
      if (typeof sup !== 'function') throw new Error(`rt.extends: the superclass is ${v.typeOf(sup)}`);
      const proto = Object.create((sup as { prototype: object }).prototype) as Avm1Object;
      // AVM1 `extends`: the new prototype holds the superclass constructor for `super()` (documented).
      Object.defineProperty(proto, 'constructor', { value: sub, writable: true, configurable: true, enumerable: false });
      Object.defineProperty(proto, '__constructor__', { value: sup, writable: true, configurable: true, enumerable: false });
      (sub as { prototype: unknown }).prototype = proto;
    },
    implements(cls, ifaces) {
      const proto = (cls as { prototype?: unknown } | undefined)?.prototype;
      if (typeof proto !== 'object' || proto === null) return;
      const list = Array.isArray(ifaces) ? ifaces : [ifaces];
      // An interface that is not defined yet throws, so startAvm1 runs the class unit again after the others.
      for (const i of list) if (typeof i !== 'function') throw new Error(`rt.implements: an interface is ${v.typeOf(i)}`);
      interfacesOf.set(proto, [...(interfacesOf.get(proto) ?? []), ...list]);
    },
  };
  return rt;
}
