// The AVM1 scope chain as one Proxy (contract point 3): `with` objects, then the timeline clip, then `_global`.
// Function activations are real TypeScript locals in the translated code, so they never reach this object.
//
// Evidence (Ruffle AVM1 tests at commit 6cc7a26a, expected output):
// - timeline_function_def: a function defined by one frame script is found by a later frame script of the same clip
//   (definitions land on the clip).
// - goto_frame: `clip.run = function () { gotoAndStop(5); }` defined in the root's frame 4 and called from the clip
//   moves the root, not the clip: a function keeps the scope it was defined in.
// - set_interval: reading a name nobody defined (`param2` inside `obj.tick`) gives undefined, not an error.
import type { Avm1Object, Avm1Scope } from './types';

export interface ScopeInfo {
  /** `with` objects, innermost first. */
  readonly withs: readonly object[];
  /** The timeline clip object (the scope's target). */
  readonly target: Avm1Object;
  readonly global: Avm1Object;
}

const infos = new WeakMap<object, ScopeInfo>();

/** The chain of a scope Proxy, or undefined for any other value. */
export function scopeInfo(v: unknown): ScopeInfo | undefined {
  return typeof v === 'object' && v !== null ? infos.get(v) : undefined;
}

function holds(o: object, name: string): boolean {
  return name in o;
}

export function makeScope(target: Avm1Object, global: Avm1Object, withs: readonly object[] = []): Avm1Scope {
  const info: ScopeInfo = { withs, target, global };
  const chain: object[] = [...withs, target];
  const proxy = new Proxy({} as Avm1Scope, {
    get(_t, name) {
      if (typeof name === 'symbol') return undefined;
      if (name === '_global') return global;
      for (const o of chain) if (holds(o, name)) return (o as Avm1Object)[name];
      if (holds(global, name)) return global[name];
      return undefined;
    },
    set(_t, name, value) {
      if (typeof name === 'symbol') return false;
      // A `with` object takes the write only when it already holds the name; otherwise the clip does. `_global` never
      // takes a write through the scope (documented: an assignment to a free name defines it on the timeline).
      for (const o of withs) {
        if (holds(o, name)) {
          (o as Avm1Object)[name] = value;
          return true;
        }
      }
      target[name] = value;
      return true;
    },
    has(_t, name) {
      if (typeof name === 'symbol') return false;
      return name === '_global' || chain.some((o) => holds(o, name)) || holds(global, name);
    },
    deleteProperty(_t, name) {
      if (typeof name === 'symbol') return false;
      for (const o of chain) if (holds(o, name)) return delete (o as Avm1Object)[name];
      return true;
    },
  });
  infos.set(proxy, info);
  return proxy;
}
