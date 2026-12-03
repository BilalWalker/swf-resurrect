// `_global`: the AVM1 built-ins the translated code reaches as `s.name` (contract point 3). Every name AVM1 has and
// this runtime does not implement is still defined, as a stub that records a Named_Limit (`avm1-unsupported:<name>`)
// when it is used, so a missing feature is reported by name instead of doing nothing silently.
import { namedLimit } from '../shim/internal';
import { trace as shimTrace } from '../shim/trace';
import { getTimer } from '../shim/utils';
import { scheduleInterval, timerNow, timerQueue, type ScheduledTimer } from '../runtime/timers';
import type { Avm1Engine, Avm1Record } from './engine';
import { scopeInfo } from './scope';
import type { Avm1Object } from './types';
import { buildColorTransform, buildMatrix, buildPoint, buildRectangle } from './geom';
import { hideOnHostPrototype, isHostPrototype, setPropFlags } from './propFlags';
import { unwatchProperty, watchProperty } from './watch';
import { buildSharedObject } from './sharedObject';
import { buildXml } from './xml';

export interface GlobalState {
  /** Once per frame step: every sound started since the last one is over; its onSoundComplete runs. */
  soundTick(): void;
  /** Calls `method` on every Mouse listener (`onMouseDown`, `onMouseUp`, `onMouseMove`). */
  notifyMouse(method: string): void;
  /** Updates Key.isDown / Key.getCode and calls the Key listeners. */
  keyEvent(type: 'keyDown' | 'keyUp', code: number): void;
}

type Native = (this: unknown, ...args: unknown[]) => unknown;

function hidden(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
}

function limit(what: string): void {
  namedLimit(`avm1-unsupported:${what}`, `${what} is not implemented in the AVM1 runtime`);
}

/** An object whose every member is a stub function that records `<name>.<member>`. */
function stubObject(name: string): Avm1Object {
  return new Proxy({} as Avm1Object, {
    get(_t, key) {
      if (typeof key === 'symbol') return undefined;
      if (key === 'toString') return () => `[object ${name}]`;
      return function (): undefined {
        limit(`${name}.${key}`);
        return undefined;
      };
    },
    set(_t, key) {
      if (typeof key === 'string') limit(`${name}.${key}`);
      return true;
    },
  });
}

/** A class stub: calling or constructing it, or reading a static member, records the name. */
function stubClass(name: string): Avm1Object {
  const f = function (): Avm1Object {
    limit(name);
    return stubObject(name);
  };
  return new Proxy(f as unknown as Avm1Object, {
    get(target, key) {
      if (typeof key === 'symbol' || key === 'prototype' || key === 'name' || key === 'length') return Reflect.get(target, key);
      return function (): undefined {
        limit(`${name}.${String(key)}`);
        return undefined;
      };
    },
  });
}

/**
 * A package object (`flash`, `flash.geom`): the members it has are real; any other name is a class stub that records
 * `<package>.<name>` when used, so `new flash.display.BitmapData()` is reported by name.
 */
function packageObject(name: string, members: Record<string, unknown>): Avm1Object {
  const t = Object.assign(Object.create(null) as object, members) as Avm1Object;
  return new Proxy(t, {
    get(target, key) {
      if (typeof key === 'symbol') return undefined;
      if (key in target) return target[key];
      return stubClass(`${name}.${key}`);
    },
  });
}

/** Key codes of the AVM1 Key object (documented). */
const KEY_CONSTANTS: Readonly<Record<string, number>> = {
  BACKSPACE: 8, CAPSLOCK: 20, CONTROL: 17, DELETEKEY: 46, DOWN: 40, END: 35, ENTER: 13, ESCAPE: 27, HOME: 36, INSERT: 45,
  LEFT: 37, PGDN: 34, PGUP: 33, RIGHT: 39, SHIFT: 16, SPACE: 32, TAB: 9, UP: 38,
};

/** getProperty / setProperty index order (documented SWF property indices). */
const PROPERTY_INDEX = [
  '_x', '_y', '_xscale', '_yscale', '_currentframe', '_totalframes', '_alpha', '_visible', '_width', '_height', '_rotation',
  '_target', '_framesloaded', '_name', '_droptarget', '_url', '_highquality', '_focusrect', '_soundbuftime', '_quality',
  '_xmouse', '_ymouse',
];

/** AsBroadcaster: `_listeners`, addListener, removeListener, broadcastMessage (documented). */
function initBroadcaster(e: Avm1Engine, o: Avm1Object): void {
  hidden(o, '_listeners', []);
  hidden(o, 'addListener', function (this: Avm1Object, l: unknown): boolean {
    // mouse_listeners: adding a listener twice keeps one entry; null and numbers are listeners too; always true.
    // A `_listeners` that is gone or no array (a tween kit deletes it when it lets go of a target) takes no listener;
    // AVM1 throws nothing there (Ruffle as_broadcaster: only an object list is changed).
    const list = this['_listeners'];
    if (Array.isArray(list) && !list.includes(l)) list.push(l);
    return true;
  });
  hidden(o, 'removeListener', function (this: Avm1Object, l: unknown): boolean {
    const list = this['_listeners'];
    if (!Array.isArray(list)) return false;
    const i = list.indexOf(l);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  });
  hidden(o, 'broadcastMessage', function (this: Avm1Object, name: unknown, ...args: unknown[]): boolean {
    const own = this['_listeners'];
    if (!Array.isArray(own)) return false;
    const list = own.slice();
    const method = e.values.toString(name);
    for (const l of list) {
      if (typeof l !== 'object' && typeof l !== 'function') continue;
      if (l === null) continue;
      const f = (l as Avm1Object)[method];
      e.callFunction(f, l, args, `AVM1 ${method} listener`);
    }
    return list.length > 0;
  });
}

/** AVM1 escape: letters and digits stay, every other UTF-8 byte is %XX (documented). */
export function escapeAvm1(s: string): string {
  let out = '';
  for (const b of new TextEncoder().encode(s)) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

export function unescapeAvm1(s: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const m = /^%([0-9a-fA-F]{2})/.exec(s.slice(i, i + 3));
    if (m !== null) {
      bytes.push(parseInt(m[1]!, 16));
      i += 2;
    } else for (const b of new TextEncoder().encode(s[i]!)) bytes.push(b);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return String.fromCharCode(...bytes);
  }
}

let arraySortInstalled = false;

/**
 * AVM1 `Array.sort(flags)` and `sortOn`: JavaScript's sort throws on a number argument, so the original is only
 * wrapped for that case (every call JavaScript accepts behaves exactly as before). Installed once per page.
 */
function installArrayExtras(): void {
  if (arraySortInstalled) return;
  arraySortInstalled = true;
  // eslint-disable-next-line @typescript-eslint/unbound-method
  // Typed by hand: the Shim's arrayExt adds the AS3 overloads to the global Array type, and `typeof` would pick one.
  const original = Array.prototype.sort as (this: unknown[], compareFn?: (a: any, b: any) => number) => unknown[];
  const sortWith = (arr: unknown[], cmp: ((a: unknown, b: unknown) => number) | null, flags: number): unknown => {
    const numeric = (flags & 16) !== 0;
    const fold = (flags & 1) !== 0;
    const base = cmp ?? ((a: unknown, b: unknown): number => {
      if (numeric) return Number(a) - Number(b);
      const sa = fold ? String(a).toLowerCase() : String(a);
      const sb = fold ? String(b).toLowerCase() : String(b);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    });
    const order = (flags & 2) !== 0 ? (a: unknown, b: unknown): number => -base(a, b) : base;
    const indexed = arr.map((value, index) => ({ value, index }));
    original.call(indexed, (a: { value: unknown }, b: { value: unknown }) => order(a.value, b.value));
    if ((flags & 4) !== 0) {
      for (let i = 1; i < indexed.length; i++) if (order(indexed[i - 1]!.value, indexed[i]!.value) === 0) return 0;
    }
    if ((flags & 8) !== 0) return indexed.map((x) => x.index);
    indexed.forEach((x, i) => (arr[i] = x.value));
    return arr;
  };
  Object.defineProperty(Array.prototype, 'sort', {
    configurable: true,
    writable: true,
    enumerable: false,
    value: function sort(this: unknown[], a?: unknown, b?: unknown): unknown {
      if (a === undefined || typeof a === 'function') {
        if (typeof b === 'number') return sortWith(this, (a as ((x: unknown, y: unknown) => number) | undefined) ?? null, b);
        return original.call(this, a as ((x: unknown, y: unknown) => number) | undefined);
      }
      return sortWith(this, null, Number(a));
    },
  });
  Object.defineProperty(Array.prototype, 'sortOn', {
    configurable: true,
    writable: true,
    enumerable: false,
    value: function sortOn(this: unknown[], field: unknown, flags?: unknown): unknown {
      const key = String(field);
      const f = Number(flags ?? 0);
      const get = (o: unknown): unknown => (typeof o === 'object' && o !== null ? (o as Avm1Object)[key] : undefined);
      const numeric = (f & 16) !== 0;
      const fold = (f & 1) !== 0;
      return sortWith(this, (x, y) => {
        const a = get(x);
        const b = get(y);
        if (numeric) return Number(a) - Number(b);
        const sa = fold ? String(a).toLowerCase() : String(a);
        const sb = fold ? String(b).toLowerCase() : String(b);
        return sa < sb ? -1 : sa > sb ? 1 : 0;
      }, f & ~16 & ~1);
    },
  });
}

let objectExtrasInstalled = false;

/**
 * Object.prototype.addProperty (getter/setter pair, documented; enumerable: prototype_enumerate lists "d"); watch and
 * unwatch are stubs. Installed once.
 */
function installObjectExtras(): void {
  if (objectExtrasInstalled) return;
  objectExtrasInstalled = true;
  hidden(Object.prototype, 'addProperty', function (this: object, name: unknown, getter: unknown, setter: unknown): boolean {
    if (typeof getter !== 'function') return false;
    const key = String(name);
    if (key === '') return false;
    Object.defineProperty(this, key, {
      configurable: true,
      enumerable: true,
      get: getter as () => unknown,
      set: typeof setter === 'function' ? (setter as (v: unknown) => void) : () => undefined,
    });
    if (isHostPrototype(this)) hideOnHostPrototype(this, key);
    return true;
  });
  // isPropertyEnumerable: an own property that for..in visits (as_set_prop_flags).
  hidden(Object.prototype, 'isPropertyEnumerable', function (this: object, name: unknown): boolean {
    return Object.prototype.propertyIsEnumerable.call(this, String(name));
  });
  // watch / unwatch (watch.ts); called through the scope (`watch(...)` on the timeline), they act on its clip.
  const watchTarget = (t: unknown): object | null => {
    const o = scopeInfo(t)?.target ?? t;
    return (typeof o === 'object' || typeof o === 'function') && o !== null ? (o as object) : null;
  };
  hidden(Object.prototype, 'watch', function (this: unknown, ...args: unknown[]): boolean {
    const o = watchTarget(this);
    return o === null ? false : watchProperty(o, args, String(args[0]));
  });
  hidden(Object.prototype, 'unwatch', function (this: unknown, ...args: unknown[]): boolean {
    const o = watchTarget(this);
    return o === null ? false : unwatchProperty(o, args, String(args[0]));
  });
}

export function buildGlobals(e: Avm1Engine): { global: Avm1Object; state: GlobalState } {
  const v = e.values;
  // _global has no prototype: trace(_global) prints [type Object] (issue_768).
  const g = Object.create(null) as Avm1Object;
  installArrayExtras();
  installObjectExtras();
  const def = (name: string, value: unknown): void => hidden(g, name, value);
  /** The clip of the scope a global function was called through (`s.f()` passes the scope as `this`). */
  const callerClip = (t: unknown): Avm1Record | undefined => {
    const info = scopeInfo(t);
    return info === undefined ? e.recordOfObject(t) : e.recordOfObject(info.target);
  };

  // ---- trace ----
  def('trace', function (value: unknown): void {
    // trace prints undefined as "undefined" in every version (documented), the rest through AVM1 toString.
    // A carriage return ends a line as a newline does (trace: "a\rb" is two lines, "a\r\nb" three).
    shimTrace((value === undefined ? 'undefined' : v.toString(value)).replace(/\r/g, '\n'));
  });

  // ---- timers (set_interval) ----
  let nextId = 0;
  const timers = new Map<number, ScheduledTimer>();
  /**
   * set_interval: a function first takes (fn, interval, ...args); an object first takes (obj, methodName, interval,
   * ...args), the method looked up when the timer fires (a missing method does nothing); a missing or undefined
   * interval, or a first argument that is neither, gives undefined and takes no id (`setInterval(tick, undefined)`,
   * `setInterval()`, `setInterval('', 100)`); null and a valueOf object are numbers (`setTimeout(tick, null)` is id 7).
   * Ids count from 1. Timers fire from the Player clock with the AS3 Timer rules (10 ms floor, `runtime/timers.ts`).
   */
  const schedule = (args: unknown[], once: boolean): number | undefined => {
    const first = args[0];
    let call: () => void;
    let interval: unknown;
    let rest: unknown[];
    if (typeof first === 'function') {
      interval = args[1];
      rest = args.slice(2);
      call = () => e.callFunction(first, undefined, rest, 'AVM1 interval');
    } else if (typeof first === 'object' && first !== null) {
      const method = v.toString(args[1]);
      interval = args[2];
      rest = args.slice(3);
      call = () => e.callFunction((first as Avm1Object)[method], first, rest, `AVM1 interval ${method}`);
    } else return undefined;
    if (interval === undefined) return undefined;
    const ms = v.toNumber(interval);
    const id = ++nextId;
    const timer: ScheduledTimer = {
      due: 0,
      interval: scheduleInterval(Number.isFinite(ms) && ms > 0 ? ms : 0),
      scheduled: false,
      tick: () => {
        if (once) {
          timers.delete(id);
          timerQueue().remove(timer);
        }
        call();
        e.queue.drain();
      },
    };
    timers.set(id, timer);
    timerQueue().add(timer, timerNow());
    return id;
  };
  const clear = (id: unknown): void => {
    const n = v.toNumber(id);
    const t = timers.get(n);
    if (t === undefined) return;
    timers.delete(n);
    timerQueue().remove(t);
  };
  def('setInterval', (...args: unknown[]) => schedule(args, false));
  def('setTimeout', (...args: unknown[]) => schedule(args, true));
  def('clearInterval', clear);
  def('clearTimeout', clear);
  def('getTimer', () => getTimer());

  // ---- Key ----
  const keysDown = new Set<number>();
  let lastKey = 0;
  const Key: Avm1Object = {};
  initBroadcaster(e, Key);
  for (const [k, code] of Object.entries(KEY_CONSTANTS)) hidden(Key, k, code);
  hidden(Key, 'isDown', (code: unknown) => keysDown.has(v.toNumber(code)));
  hidden(Key, 'getCode', () => lastKey);
  hidden(Key, 'getAscii', () => {
    namedLimit('avm1-key-ascii', 'Key.getAscii has no character data; it returns the key code for letters, digits and space, else 0');
    if ((lastKey >= 65 && lastKey <= 90) || (lastKey >= 48 && lastKey <= 57) || lastKey === 32) return lastKey;
    return 0;
  });
  hidden(Key, 'isToggled', () => {
    limit('Key.isToggled');
    return false;
  });
  def('Key', Key);

  // ---- Mouse ----
  const Mouse: Avm1Object = {};
  initBroadcaster(e, Mouse);
  hidden(Mouse, 'hide', () => {
    limit('Mouse.hide');
    return 0;
  });
  hidden(Mouse, 'show', () => {
    limit('Mouse.show');
    return 0;
  });
  def('Mouse', Mouse);

  // ---- Stage ----
  const Stage: Avm1Object = {};
  initBroadcaster(e, Stage);
  const sceneStage = (e.player as unknown as { scene: { stage: { width: number; height: number } } }).scene.stage;
  Object.defineProperty(Stage, 'width', { get: () => sceneStage.width, enumerable: false, configurable: true });
  Object.defineProperty(Stage, 'height', { get: () => sceneStage.height, enumerable: false, configurable: true });
  let scaleMode = 'showAll';
  let align = '';
  Object.defineProperty(Stage, 'scaleMode', {
    get: () => scaleMode,
    set: (x: unknown) => {
      scaleMode = v.toString(x);
      namedLimit('stage-scaleMode', 'Stage.scaleMode is stored and has no effect on drawing');
    },
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(Stage, 'align', {
    get: () => align,
    set: (x: unknown) => {
      align = v.toString(x);
      namedLimit('avm1-stage-align', 'Stage.align is stored and has no effect on drawing');
    },
    enumerable: false,
    configurable: true,
  });
  hidden(Stage, 'showMenu', true);
  def('Stage', Stage);

  // ---- AsBroadcaster ----
  const AsBroadcaster: Avm1Object = {};
  // A class (a function) is made a broadcaster too: `AsBroadcaster.initialize(ZigoEngine)` replaces the static
  // addListener that called it (the lazy set-up of the Fuse tween kit, which otherwise calls itself without end).
  hidden(AsBroadcaster, 'initialize', (o: unknown) => {
    if ((typeof o === 'object' || typeof o === 'function') && o !== null) initBroadcaster(e, o as Avm1Object);
  });
  def('AsBroadcaster', AsBroadcaster);

  // ---- constructors ----
  // Object(value) called as a function with no value makes an object with no prototype, which prints as
  // [type Object] (object_function: "Object()", "Object(undefined)", "Object(null)"); `new Object()` is a plain object.
  const ObjectCtor = function (value?: unknown): unknown {
    if (value === undefined || value === null) return new.target === undefined ? Object.create(null) : {};
    return Object(value);
  } as unknown as Avm1Object;
  ObjectCtor['prototype'] = Object.prototype;
  // registerClass: instances of the linked symbol get the class as prototype and constructor (documented).
  hidden(ObjectCtor, 'registerClass', (name: unknown, cls: unknown): boolean => {
    const id = e.exportedSymbol(v.toString(name));
    if (id === undefined) return false;
    if (cls === null || cls === undefined) e.registeredClasses.delete(id);
    else e.registeredClasses.set(id, cls);
    return true;
  });
  def('Object', ObjectCtor);

  // Array(n) with one number is n empty slots. A length JavaScript cannot hold (negative or fractional) gives an empty
  // array instead of an error: AVM1 keeps such a length as given (array_constructor: new Array(-1) has length -1),
  // which a JavaScript array cannot, so only its printing as "" matches (global_array).
  const ArrayCtor = function (...args: unknown[]): unknown[] {
    if (args.length === 1 && typeof args[0] === 'number') {
      const n = args[0];
      return Number.isInteger(n) && n >= 0 && n <= 0xffffffff ? new Array<unknown>(n) : [];
    }
    return args.slice();
  } as unknown as Avm1Object;
  ArrayCtor['prototype'] = Array.prototype;
  for (const [k, n] of Object.entries({ CASEINSENSITIVE: 1, DESCENDING: 2, UNIQUESORT: 4, RETURNINDEXEDARRAY: 8, NUMERIC: 16 })) hidden(ArrayCtor, k, n);
  def('Array', ArrayCtor);

  const StringCtor = function (this: unknown, value?: unknown): unknown {
    const s = arguments.length === 0 ? '' : v.toString(value);
    return new.target === undefined ? s : Object(s);
  } as unknown as Avm1Object;
  StringCtor['prototype'] = String.prototype;
  hidden(StringCtor, 'fromCharCode', (...codes: unknown[]) => String.fromCharCode(...codes.map((c) => v.toNumber(c))));
  def('String', StringCtor);

  const NumberCtor = function (this: unknown, value?: unknown): unknown {
    const n = arguments.length === 0 ? 0 : v.toNumber(value);
    return new.target === undefined ? n : Object(n);
  } as unknown as Avm1Object;
  NumberCtor['prototype'] = Number.prototype;
  for (const k of ['MAX_VALUE', 'MIN_VALUE', 'NaN', 'NEGATIVE_INFINITY', 'POSITIVE_INFINITY'] as const) hidden(NumberCtor, k, Number[k]);
  def('Number', NumberCtor);

  const BooleanCtor = function (this: unknown, value?: unknown): unknown {
    // Boolean() called with nothing gives undefined (swf7_global_funcs: the last line).
    if (new.target === undefined && arguments.length === 0) return undefined;
    const b = v.toBoolean(value);
    return new.target === undefined ? b : Object(b);
  } as unknown as Avm1Object;
  BooleanCtor['prototype'] = Boolean.prototype;
  def('Boolean', BooleanCtor);

  const FunctionCtor = function (): unknown {
    return function (): void {};
  } as unknown as Avm1Object;
  FunctionCtor['prototype'] = Function.prototype;
  def('Function', FunctionCtor);

  // Math: the AVM1 number conversion of the arguments (null and undefined follow the SWF version: math_swf6,
  // math_swf7), a missing argument is NaN (math_min_max: Math.min(1) is NaN), and the first two arguments are always
  // converted, in order, even for a function of one (math_swf7: Math.round({ v: 2 }, { v: 1 }) calls both valueOf).
  const Avm1Math: Avm1Object = {};
  for (const k of ['E', 'LN10', 'LN2', 'LOG10E', 'LOG2E', 'PI', 'SQRT1_2', 'SQRT2'] as const) hidden(Avm1Math, k, Math[k]);
  const mathArgs = (args: unknown[]): [number, number] => {
    const a = args.length > 0 ? v.toNumber(args[0]) : NaN;
    const b = args.length > 1 ? v.toNumber(args[1]) : NaN;
    return [a, b];
  };
  for (const k of ['abs', 'acos', 'asin', 'atan', 'ceil', 'cos', 'exp', 'floor', 'log', 'round', 'sin', 'sqrt', 'tan'] as const) {
    hidden(Avm1Math, k, (...args: unknown[]) => Math[k](mathArgs(args)[0]));
  }
  hidden(Avm1Math, 'atan2', (...args: unknown[]) => Math.atan2(...mathArgs(args)));
  // min() and max() with nothing are Infinity and -Infinity (math_swf7).
  hidden(Avm1Math, 'min', (...args: unknown[]) => (args.length === 0 ? Infinity : Math.min(...mathArgs(args))));
  hidden(Avm1Math, 'max', (...args: unknown[]) => (args.length === 0 ? -Infinity : Math.max(...mathArgs(args))));
  // pow follows C: 1 to any power, and -1 to an infinite power, is 1 (math_swf7: Math.pow(true) is 1).
  hidden(Avm1Math, 'pow', (...args: unknown[]) => {
    const [a, b] = mathArgs(args);
    if (a === 1 || (a === -1 && (b === Infinity || b === -Infinity))) return 1;
    return Math.pow(a, b);
  });
  hidden(Avm1Math, 'random', (...args: unknown[]) => {
    mathArgs(args);
    return Math.random();
  });
  def('Math', Avm1Math);
  def('Date', Date);
  def('MovieClip', e.protos.MovieClip);
  def('Button', e.protos.Button);
  def('NaN', NaN);
  def('Infinity', Infinity);

  // ---- functions ----
  // With no argument the value is NaN, also in SWF 6 where undefined is 0 (is_finite_swf6: isFinite() is false;
  // swf5_global_funcs: isNaN() is true).
  def('isNaN', function (x: unknown): boolean {
    return arguments.length === 0 || Number.isNaN(v.toNumber(x));
  });
  def('isFinite', function (x: unknown): boolean {
    return arguments.length > 0 && Number.isFinite(v.toNumber(x));
  });
  def('parseInt', (s: unknown, radix?: unknown) => parseInt(v.toString(s), radix === undefined ? undefined : v.toNumber(radix)));
  def('parseFloat', (s: unknown) => parseFloat(v.toString(s)));
  def('escape', (s: unknown) => escapeAvm1(v.toString(s)));
  def('unescape', (s: unknown) => unescapeAvm1(v.toString(s)));
  def('int', (x: unknown) => v.toNumber(x) | 0);
  def('random', (n: unknown) => Math.floor(Math.random() * v.toNumber(n)) | 0);
  def('chr', (n: unknown) => String.fromCharCode(v.toNumber(n)));
  def('mbchr', (n: unknown) => String.fromCharCode(v.toNumber(n)));
  def('ord', (s: unknown) => v.toString(s).charCodeAt(0) || 0);
  def('mbord', (s: unknown) => v.toString(s).charCodeAt(0) || 0);
  def('length', (s: unknown) => v.toString(s).length);
  def('mblength', (s: unknown) => v.toString(s).length);
  // SWF 4 substring is 1-based: substring("hello", 2, 3) is "ell" (documented).
  const sub = (s: unknown, i: unknown, n: unknown): string => {
    const str = v.toString(s);
    const start = Math.max(0, v.toNumber(i) - 1);
    const len = v.toNumber(n);
    return len < 0 ? str.slice(start) : str.substr(start, len);
  };
  def('substring', sub);
  def('mbsubstring', sub);
  def('targetPath', function (this: unknown, target: unknown): unknown {
    const r = e.recordOfObject(target);
    return r === undefined ? undefined : e.pathOf(r);
  });
  def('getVersion', () => 'WIN 32,0,0,0');
  // eval("name") / eval("path:name") / eval("path"): a variable, or a clip by path, from the caller's scope.
  def('eval', function (this: unknown, name: unknown): unknown {
    const text = v.toString(name);
    const rec = callerClip(this);
    if (rec === undefined) return undefined;
    const colon = text.lastIndexOf(':');
    if (colon >= 0) return e.resolvePath(rec, text.slice(0, colon))?.obj[text.slice(colon + 1)];
    if (text.includes('/') || text.includes('.')) {
      const dot = text.lastIndexOf('.');
      const asClip = e.resolvePath(rec, text);
      if (asClip !== undefined) return asClip.obj;
      if (dot >= 0) return e.resolvePath(rec, text.slice(0, dot))?.obj[text.slice(dot + 1)];
      return undefined;
    }
    return scopeInfo(this) !== undefined ? (this as Avm1Object)[text] : rec.obj[text];
  });
  const propName = (p: unknown): string => (typeof p === 'number' ? (PROPERTY_INDEX[p] ?? '') : v.toString(p));
  def('getProperty', function (this: unknown, target: unknown, prop: unknown): unknown {
    const rec = callerClip(this);
    const t = rec === undefined ? e.recordOfObject(target) : e.targetRecord(rec, target);
    return t === undefined ? undefined : t.obj[propName(prop)];
  });
  def('setProperty', function (this: unknown, target: unknown, prop: unknown, value: unknown): void {
    const rec = callerClip(this);
    const t = rec === undefined ? e.recordOfObject(target) : e.targetRecord(rec, target);
    if (t !== undefined) t.obj[propName(prop)] = value;
  });
  // call(frame): runs a frame's script at once, on this clip or on "path:frame" (documented).
  def('call', function (this: unknown, frame: unknown): void {
    const rec = callerClip(this);
    if (rec === undefined) return;
    const resolved = e.resolveGoto(rec, frame);
    if (resolved === null || !resolved.target.runActions) return;
    e.runFrameNow(resolved.rec, resolved.target.frame);
  });
  def('updateAfterEvent', () => {
    namedLimit('avm1-updateAfterEvent', 'updateAfterEvent does not redraw between frames; the change shows at the next frame');
  });
  // ASSetPropFlags(obj, names, set, clear): the attributes of propFlags.ts.
  def('ASSetPropFlags', (obj: unknown, names: unknown, set: unknown, clear: unknown) => {
    if (typeof obj !== 'object' && typeof obj !== 'function') return;
    if (obj === null) return;
    // The flags are read before the names, and only null means every name (as_set_prop_flags: valueOf of the flags
    // runs before toString of the names; undefined is the name "undefined").
    const toFlags = (x: unknown): number => (x === undefined ? 0 : v.toNumber(x) | 0);
    const setFlags = toFlags(set);
    const clearFlags = toFlags(clear);
    const list = names === null ? null : Array.isArray(names) ? names.map((x) => v.toString(x)) : v.toString(names).split(',');
    setPropFlags(obj as object, list, setFlags, clearFlags, e.options.swfVersion);
  });
  for (const name of [
    'fscommand', 'getURL', 'loadMovie', 'loadMovieNum', 'unloadMovie', 'unloadMovieNum',
    'print', 'printNum', 'printAsBitmap', 'printAsBitmapNum', 'stopAllSounds', 'toggleHighQuality', 'nextScene', 'prevScene',
    'showRedrawRegions', 'ASnative', 'ASconstructor', 'tellTarget',
  ]) {
    def(name, (() => {
      const f: Native = function (): undefined {
        limit(name);
        return undefined;
      };
      return f;
    })());
  }

  // ---- Color (setRGB / getRGB / setTransform / getTransform on the clip's colour transform) ----
  const ColorCtor = function (this: Avm1Object, target: unknown): void {
    hidden(this, '__target', target);
  } as unknown as Avm1Object;
  const colorProto: Avm1Object = {};
  const colorTarget = (c: Avm1Object): Avm1Record | undefined => {
    const t = c['__target'];
    const r = e.recordOfObject(t);
    if (r !== undefined) return r;
    return typeof t === 'string' ? e.resolvePath(e.root, t) : undefined;
  };
  const ctOf = new WeakMap<object, [number, number, number, number, number, number, number, number]>();
  hidden(colorProto, 'setRGB', function (this: Avm1Object, rgb: unknown): void {
    const r = colorTarget(this);
    if (r === undefined) return;
    const n = v.toNumber(rgb) >>> 0;
    const old = ctOf.get(r.display) ?? [1, 1, 1, 1, 0, 0, 0, 0];
    const ct: [number, number, number, number, number, number, number, number] = [0, 0, 0, old[3], (n >> 16) & 255, (n >> 8) & 255, n & 255, old[7]];
    ctOf.set(r.display, ct);
    e.applyColor(r, ct);
  });
  hidden(colorProto, 'getRGB', function (this: Avm1Object): number {
    const r = colorTarget(this);
    const ct = r === undefined ? undefined : ctOf.get(r.display);
    if (ct === undefined) return 0;
    return (ct[4] << 16) | (ct[5] << 8) | ct[6];
  });
  hidden(colorProto, 'setTransform', function (this: Avm1Object, t: unknown): void {
    const r = colorTarget(this);
    if (r === undefined || typeof t !== 'object' || t === null) return;
    const o = t as Avm1Object;
    const old = ctOf.get(r.display) ?? [1, 1, 1, 1, 0, 0, 0, 0];
    const pick = (k: string, i: number, scale: number): number => (o[k] === undefined ? old[i]! : v.toNumber(o[k]) / scale);
    const ct: [number, number, number, number, number, number, number, number] = [
      pick('ra', 0, 100), pick('ga', 1, 100), pick('ba', 2, 100), pick('aa', 3, 100), pick('rb', 4, 1), pick('gb', 5, 1), pick('bb', 6, 1), pick('ab', 7, 1),
    ];
    ctOf.set(r.display, ct);
    e.applyColor(r, ct);
  });
  hidden(colorProto, 'getTransform', function (this: Avm1Object): Avm1Object {
    const r = colorTarget(this);
    const ct = (r === undefined ? undefined : ctOf.get(r.display)) ?? [1, 1, 1, 1, 0, 0, 0, 0];
    return { ra: ct[0] * 100, ga: ct[1] * 100, ba: ct[2] * 100, aa: ct[3] * 100, rb: ct[4], gb: ct[5], bb: ct[6], ab: ct[7] };
  });
  ColorCtor['prototype'] = colorProto;
  hidden(colorProto, 'constructor', ColorCtor);
  def('Color', ColorCtor);

  // ---- XML, XMLNode (xml.ts) ----
  const xml = buildXml(v);
  def('XMLNode', xml.XMLNode);
  def('XML', xml.XML);

  // ---- Sound: silent. No audio is played (a Named_Limit says so once), but the object keeps what a script sets
  // and its timing contract in the smallest form: a sound that was started is over on the next frame, and its
  // onSoundComplete runs then. A timeline that stops and waits for a voice-over or a jingle to end goes on that way
  // instead of waiting for ever. A sound that was stopped, or started with nothing attached, completes nothing.
  const startedSounds = new Set<Avm1Object>();
  let dueSounds: Avm1Object[] = [];
  const soundLimit = (): void => namedLimit('avm1-sound-silent', 'Sound is not played: a started sound is over on the next frame, where its onSoundComplete runs; position and duration are 0');
  const SoundCtor = function (this: Avm1Object): void {
    soundLimit();
    hidden(this, '$volume', 100);
    hidden(this, '$pan', 0);
    hidden(this, '$attached', false);
  } as unknown as Avm1Object;
  const soundProto: Avm1Object = {};
  hidden(soundProto, 'attachSound', function (this: Avm1Object): void {
    hidden(this, '$attached', true);
  });
  hidden(soundProto, 'loadSound', function (this: Avm1Object): void {
    limit('Sound.loadSound');
  });
  hidden(soundProto, 'start', function (this: Avm1Object): void {
    if (this['$attached'] === true) startedSounds.add(this);
  });
  hidden(soundProto, 'stop', function (this: Avm1Object): void {
    startedSounds.delete(this);
  });
  hidden(soundProto, 'setVolume', function (this: Avm1Object, n: unknown): void {
    hidden(this, '$volume', v.toNumber(n));
  });
  hidden(soundProto, 'getVolume', function (this: Avm1Object): unknown {
    return this['$volume'];
  });
  hidden(soundProto, 'setPan', function (this: Avm1Object, n: unknown): void {
    hidden(this, '$pan', v.toNumber(n));
  });
  hidden(soundProto, 'getPan', function (this: Avm1Object): unknown {
    return this['$pan'];
  });
  hidden(soundProto, 'getBytesLoaded', (): undefined => undefined);
  hidden(soundProto, 'getBytesTotal', (): undefined => undefined);
  hidden(soundProto, 'position', 0);
  hidden(soundProto, 'duration', 0);
  hidden(soundProto, 'constructor', SoundCtor);
  SoundCtor['prototype'] = soundProto;
  def('Sound', SoundCtor);

  // ---- not implemented: every use is reported by name ----
  for (const name of [
    'XMLSocket', 'LocalConnection', 'NetConnection', 'NetStream',
    'Video', 'Camera', 'Microphone', 'TextField', 'TextFormat', 'TextSnapshot', 'ContextMenu', 'ContextMenuItem', 'PrintJob',
    'MovieClipLoader', 'CustomActions', 'ExternalInterface',
  ]) def(name, stubClass(name));
  // LoadVars, loadVariables and loadVariablesNum: the project's own side files (loadVars.ts).
  def('LoadVars', e.loads.buildLoadVars(Object.prototype));
  const scopeClip = (t: unknown): Avm1Record | undefined => {
    const info = scopeInfo(t);
    return e.recordOfObject(info !== undefined ? info.target : t);
  };
  def('loadVariables', function (this: unknown, url: unknown, target: unknown, method?: unknown): void {
    const base = scopeClip(this) ?? e.root;
    e.loads.loadVariables(e.targetRecord(base, target), url, method);
  });
  def('loadVariablesNum', function (this: unknown, url: unknown, level: unknown, method?: unknown): void {
    // Only _level0 exists here: the root.
    if (v.toNumber(level) !== 0) namedLimit('avm1-level', `loadVariablesNum into _level${String(level)}: only _level0 exists`);
    else e.loads.loadVariables(e.root, url, method);
  });
  // SharedObject.getLocal: local saves in localStorage (sharedObject.ts).
  def('SharedObject', buildSharedObject());

  // Error: `message` (default "Error"), `name` "Error", toString gives the message (documented).
  const ErrorCtor = function (this: Avm1Object, message?: unknown): void {
    if (message !== undefined) this['message'] = message;
  } as unknown as Avm1Object;
  const errorProto: Avm1Object = {};
  hidden(errorProto, 'message', 'Error');
  hidden(errorProto, 'name', 'Error');
  hidden(errorProto, 'toString', function (this: Avm1Object): string {
    return v.toString(this['message']);
  });
  hidden(errorProto, 'constructor', ErrorCtor);
  ErrorCtor['prototype'] = errorProto;
  def('Error', ErrorCtor);
  for (const name of ['System', 'Selection', 'Accessibility']) def(name, stubObject(name));
  // flash.geom.Point, Rectangle, Matrix and ColorTransform are real (geom.ts); the rest of the flash packages are stubs that report their names.
  const PointCtor = buildPoint(v, () => g['Math']);
  const geom = {
    Point: PointCtor,
    Rectangle: buildRectangle(v, PointCtor, () => g['Math']),
    Matrix: buildMatrix(v, PointCtor, () => g['Math']),
    ColorTransform: buildColorTransform(v),
  };
  def('flash', packageObject('flash', { geom: packageObject('flash.geom', geom) }));

  const state: GlobalState = {
    soundTick() {
      // Two steps, so that a sound is over on the frame after the one that started it, never in the same one.
      const over = dueSounds.filter((snd) => startedSounds.has(snd));
      for (const snd of over) startedSounds.delete(snd);
      dueSounds = [...startedSounds];
      for (const snd of over) e.callFunction(snd['onSoundComplete'], snd, [], 'AVM1 onSoundComplete');
    },
    notifyMouse(method) {
      (Mouse['broadcastMessage'] as Native).call(Mouse, method);
    },
    keyEvent(type, code) {
      if (type === 'keyDown') {
        keysDown.add(code);
        lastKey = code;
        (Key['broadcastMessage'] as Native).call(Key, 'onKeyDown');
      } else {
        keysDown.delete(code);
        lastKey = code;
        (Key['broadcastMessage'] as Native).call(Key, 'onKeyUp');
      }
    },
  };
  return { global: g, state };
}
