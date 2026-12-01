// The AVM1 scope chain as one Proxy (contract point 3): `with` objects, then the timeline clip, then `_global`.
// Function activations are real TypeScript locals in the translated code, so they never reach this object.
//
// Evidence (Ruffle AVM1 tests at commit 6cc7a26a, expected output):
// - timeline_function_def: a function defined by one frame script is found by a later frame script of the same clip
//   (definitions land on the clip).
// - goto_frame: `clip.run = function () { gotoAndStop(5); }` defined in the root's frame 4 and called from the clip
//   moves the root, not the clip: a function keeps the scope it was defined in.
// - set_interval: reading a name nobody defined (`param2` inside `obj.tick`) gives undefined, not an error.
// SWF 6 and earlier look names up without case (documented); `fold` turns that on.
import type { Avm1Object, Avm1Scope } from './types';
import { deleteWatched } from './watch';

export interface ScopeInfo {
  /** `with` objects, innermost first. */
  readonly withs: readonly object[];
  /** The timeline clip object (the scope's target). */
  readonly target: Avm1Object;
  readonly global: Avm1Object;
  /** Names are looked up without case (SWF 6 and earlier). */
  readonly fold: boolean;
  /**
   * The scope of a tellTarget whose target was not found: names resolve on the root, and the timeline actions of the
   * body (GotoFrame, GotoLabel, Play, Stop, NextFrame, PreviousFrame) have no clip to act on and do nothing.
   */
  readonly noTarget?: true;
}

const infos = new WeakMap<object, ScopeInfo>();

/** The chain of a scope Proxy, or undefined for any other value. */
export function scopeInfo(v: unknown): ScopeInfo | undefined {
  return typeof v === 'object' && v !== null ? infos.get(v) : undefined;
}

/**
 * The property name under which `o` (or its prototype chain) holds `name`: `name` itself, or with `fold` the first own
 * or inherited name equal to it without case. Undefined when there is none.
 */
export function keyIn(o: object, name: string, fold: boolean): string | undefined {
  if (name in o) return name;
  if (!fold) return undefined;
  const low = name.toLowerCase();
  for (let p: object | null = o; p !== null; p = Object.getPrototypeOf(p) as object | null) {
    for (const k of Object.getOwnPropertyNames(p)) if (k.toLowerCase() === low) return k;
  }
  return undefined;
}

export function makeScope(target: Avm1Object, global: Avm1Object, withs: readonly object[] = [], fold = false, noTarget = false): Avm1Scope {
  const info: ScopeInfo = noTarget ? { withs, target, global, fold, noTarget: true } : { withs, target, global, fold };
  const chain: object[] = [...withs, target];
  const isGlobal = (name: string): boolean => name === '_global' || (fold && name.toLowerCase() === '_global');
  const proxy = new Proxy({} as Avm1Scope, {
    get(_t, name) {
      if (typeof name === 'symbol') return undefined;
      if (isGlobal(name)) return global;
      // SWF 6 and earlier: the variable "this" in any case is the timeline clip, also inside a function or a with
      // (this_swf5, this_swf6: tHiS is _level0, also in `new f()`); SWF 7 has no such variable (this_swf7).
      if (fold && name.toLowerCase() === 'this') return target;
      for (const o of chain) {
        const k = keyIn(o, name, fold);
        if (k !== undefined) return (o as Avm1Object)[k];
      }
      const g = keyIn(global, name, fold);
      return g === undefined ? undefined : global[g];
    },
    set(_t, name, value) {
      if (typeof name === 'symbol') return false;
      // A `with` object takes the write only when it already holds the name; otherwise the clip does. `_global` never
      // takes a write through the scope (documented: an assignment to a free name defines it on the timeline).
      for (const o of withs) {
        const k = keyIn(o, name, fold);
        if (k !== undefined) {
          Reflect.set(o, k, value);
          return true;
        }
      }
      // Reflect.set: a read-only property (ASSetPropFlags 4) keeps its value without an error.
      Reflect.set(target, name, value);
      return true;
    },
    has(_t, name) {
      if (typeof name === 'symbol') return false;
      return isGlobal(name) || chain.some((o) => keyIn(o, name, fold) !== undefined) || keyIn(global, name, fold) !== undefined;
    },
    deleteProperty(_t, name) {
      if (typeof name === 'symbol') return false;
      for (const o of chain) {
        const k = keyIn(o, name, fold);
        if (k !== undefined) return deleteWatched(o, k) ?? Reflect.deleteProperty(o, k);
      }
      // A name no scope holds: false (delete2: "delete2 ' b'" gives false).
      return false;
    },
  });
  infos.set(proxy, info);
  return proxy;
}
