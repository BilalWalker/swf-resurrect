// Test-only stand-in for the AVM1 runtime helpers of the contract (point 3). The translator tests
// (test/unit/avm1Translate.test.ts, test/property/avm1Translate.property.test.ts, test/e2e/avm1Translate.e2e.test.ts)
// run translated code on a plain object with it, to check the translator alone: the real runtime (template/avm1/)
// needs a Player and a scene, and is checked end to end by the scoreboard (test/e2e/avm1PipelineScoreboard.e2e.test.ts)
// and its own tests. It follows the contract's names and signatures exactly and gives ECMAScript semantics, which
// equal AVM1's for SWF 7 and later in the cases the tests use; it is NOT the AVM1 runtime and makes no claim about
// AVM1 behaviour beyond that.

/** A clip or any other AVM1 object: any property may be read or written. */
export type Avm1Object = { [key: string]: any };
/** The scope chain as a Proxy: a missing name reads as undefined, a write lands on the timeline clip. */
export type Avm1Scope = { [key: string]: any };

export interface Avm1Runtime {
  set(target: any, key: any, value: any): void;
  del(target: any, key: any): boolean;
  typeOf(v: any): string;
  instanceOf(v: any, c: any): boolean;
  cast(c: any, v: any): any;
  construct(ctor: any, args: any[]): any;
  keys(v: any): string[];
  withScope(s: Avm1Scope, obj: any): Avm1Scope;
  targetAction(s: Avm1Scope, name: string, ...args: any[]): void;
  timelineCall(s: Avm1Scope, name: string, ...args: any[]): void;
  callPath(s: Avm1Scope, path: string, ...args: any[]): any;
  add(a: any, b: any): any;
  eq(a: any, b: any): boolean;
  strictEq(a: any, b: any): boolean;
  lt(a: any, b: any): boolean | undefined;
  toNumber(v: any): number;
  toString(v: any): string;
  toBoolean(v: any): boolean;
  fn(self: Avm1Object, s: Avm1Scope, f: (this: any, ...args: any[]) => any): any;
  extends(sub: any, sup: any): void;
  implements(cls: any, ifaces: any[]): void;
}

function isObject(v: unknown): v is Record<string, any> {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

/** Interfaces a constructor implements, with the interfaces those extend. */
const IMPLEMENTS = new WeakMap<object, any[]>();

function implementsIface(ctor: any, iface: any, seen: Set<any> = new Set()): boolean {
  if (!isObject(ctor) || seen.has(ctor)) return false;
  seen.add(ctor);
  for (const i of IMPLEMENTS.get(ctor) ?? []) {
    if (i === iface || implementsIface(i, iface, seen)) return true;
  }
  return false;
}

export function makeRt(): Avm1Runtime {
  const rt: Avm1Runtime = {
    set(target, key, value) {
      if (isObject(target)) target[String(key)] = value;
    },
    del(target, key) {
      if (!isObject(target)) return false;
      return delete target[String(key)];
    },
    typeOf(v) {
      if (v === null) return 'null';
      if (isObject(v) && v.__isClip === true) return 'movieclip';
      return typeof v;
    },
    instanceOf(v, c) {
      if (!isObject(v) || typeof c !== 'function') return false;
      for (let p = Object.getPrototypeOf(v); p !== null; p = Object.getPrototypeOf(p)) {
        if (p === c.prototype) return true;
        const ctor = Object.prototype.hasOwnProperty.call(p, 'constructor') ? p.constructor : undefined;
        if (ctor !== undefined && implementsIface(ctor, c)) return true;
      }
      return false;
    },
    cast(c, v) {
      return this.instanceOf(v, c) ? v : null;
    },
    construct(ctor, args) {
      if (typeof ctor !== 'function') return undefined;
      const o = Object.create(isObject(ctor.prototype) ? ctor.prototype : Object.prototype);
      const r = ctor.apply(o, args);
      return isObject(r) ? r : o;
    },
    keys(v) {
      const out: string[] = [];
      if (!isObject(v)) return out;
      for (const k in v) out.push(k);
      return out;
    },
    withScope(s, obj) {
      return new Proxy({}, {
        get: (_t, k) => (isObject(obj) && typeof k === 'string' && k in obj ? obj[k] : s[k as string]),
        set: (_t, k, value) => {
          if (isObject(obj) && typeof k === 'string' && k in obj) obj[k] = value;
          else s[k as string] = value;
          return true;
        },
      });
    },
    // The stand-in has no clips: a timeline action is the function of that name on the scope.
    targetAction: (s, name, ...args) => void s[name]?.(...args),
    timelineCall: (s, name, ...args) => void s[name]?.(...args),
    callPath: (s, path, ...args) => {
      const name = path.slice(Math.max(path.lastIndexOf(':'), path.lastIndexOf('/'), path.lastIndexOf('.')) + 1);
      return s[name]?.(...args);
    },
    add: (a, b) => a + b,
    eq: (a, b) => a == b,
    strictEq: (a, b) => a === b,
    lt: (a, b) => {
      const r = a < b;
      return !r && (Number.isNaN(Number(a)) || Number.isNaN(Number(b))) && !(typeof a === 'string' && typeof b === 'string') ? undefined : r;
    },
    toNumber: (v) => Number(v),
    toString: (v) => String(v),
    toBoolean: (v) => Boolean(v),
    fn(self, _s, f) {
      return function (this: any, ...args: any[]) {
        return f.apply(this === undefined ? self : this, args);
      };
    },
    extends(sub, sup) {
      if (typeof sub !== 'function' || typeof sup !== 'function') return;
      sub.prototype = Object.create(sup.prototype);
      Object.defineProperty(sub.prototype, 'constructor', { value: sub, enumerable: false, writable: true });
    },
    implements(cls, ifaces) {
      if (isObject(cls)) IMPLEMENTS.set(cls, ifaces.filter(isObject));
    },
  };
  return rt;
}

/** A scope over a timeline clip: reads try the clip, then `global`; writes go to the clip. */
export function makeScope(clip: Avm1Object, global: Avm1Object): Avm1Scope {
  return new Proxy({}, {
    get: (_t, k) => {
      if (typeof k !== 'string') return undefined;
      if (k in clip) return clip[k];
      if (k === '_global') return global;
      return global[k];
    },
    set: (_t, k, value) => {
      clip[k as string] = value;
      return true;
    },
    deleteProperty: (_t, k) => delete clip[k as string],
  });
}

/** Text of trace(v): String(v), as AVM1 prints a string, a number or a boolean for SWF 7 and later. */
export function traceText(v: unknown): string {
  return String(v);
}
