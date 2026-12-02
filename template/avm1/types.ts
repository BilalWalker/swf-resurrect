// Types of the ActionScript 1/2 (AVM1) runtime. Shared by the emitted unit functions (`src/avm1/<id>.ts`), the
// registry and the runtime. No Node imports: this file runs in the browser.

/**
 * Any AVM1 value that has properties: a clip or button object (a Proxy over the display object), a plain object, an
 * array or a function. AVM1 objects are dynamic, so every property is `any`.
 */
export interface Avm1Object {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

/**
 * The AVM1 scope chain as one object (a Proxy): `with` objects first, then the timeline clip, then `_global`. Reading a
 * name nobody has gives `undefined`; writing a name that no `with` object holds creates it on the clip.
 */
export interface Avm1Scope {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

export type Avm1UnitKind = 'frame' | 'button' | 'clipEvent' | 'class' | 'initClip';

/** Who owns a script unit (contract point 1). */
export type Avm1Owner =
  | { type: 'root' }
  | { type: 'sprite'; characterId: number }
  | { type: 'button'; characterId: number }
  | { type: 'placement'; parent: 'root' | number; frame: number; depth: number };

/** The metadata `registerAvm1Script` receives: the script unit without its source (contract point 3). */
export interface Avm1UnitMeta {
  id: string;
  kind: Avm1UnitKind;
  owner: Avm1Owner;
  /** 1-based, for kind 'frame'; null otherwise. */
  frame: number | null;
  /** For 'button' and 'clipEvent': the event names as written in on(...) / onClipEvent(...), e.g. ['release']. */
  events: string[];
  /** For kind 'class': the qualified class name. */
  className: string | null;
}

/** The fixed signature of a translated unit (contract point 2). */
export type Avm1UnitFn = (self: Avm1Object, s: Avm1Scope, rt: Avm1Runtime) => void;

/** The `rt` helpers the translated code calls (contract point 3, exact names). */
export interface Avm1Runtime {
  /** `target[key] = value`; nothing when `target` is undefined or null. Returns `value`. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  set(target: any, key: string | number, value: any): any;
  /** `delete target[key]`; false when `target` is undefined or null. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  del(target: any, key: string | number): boolean;
  /** AVM1 `typeof`: 'movieclip' for a clip, 'null' for null. */
  typeOf(v: unknown): string;
  /** AVM1 `instanceof`, with the interfaces of `rt.implements`. */
  instanceOf(v: unknown, c: unknown): boolean;
  /** AS2 cast `Type(value)` (CastOp): the value when it is an instance of the class (or implements it), else null. */
  cast(c: unknown, v: unknown): unknown;
  /** AVM1 `new`. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  construct(ctor: unknown, args: unknown[]): any;
  /** The names a `for..in` visits, in AVM1 order. */
  keys(v: unknown): string[];
  /** A scope with `obj` in front of `s` (`with (obj)`); `s` itself when `obj` is undefined or null, whose body is skipped. */
  withScope(s: Avm1Scope, obj: unknown): Avm1Scope;
  /**
   * `tellTarget(target)`: a scope like `s` whose base clip is the target, given as a clip or a path from the current
   * base; "" is the current base, and a target that is not found is the root.
   */
  tellTarget(s: Avm1Scope, target: unknown): Avm1Scope;
  /**
   * `eval(value)` with a value that is computed at run time (`eval("ball" + i)`): the variable or clip the path
   * names, as GetVariable reads it: dotted names from the scope, or slash syntax with an optional ":name".
   * `locals` gives the function's local variables by name, which a path may start with. A clip is its own value.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  evalPath(s: Avm1Scope, value: unknown, locals?: Record<string, () => unknown>): any;
  /** `set(name, value)` with a computed name: SetVariable on the same paths as evalPath. Gives back the value. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setPath(s: Avm1Scope, name: unknown, value: unknown): any;
  /**
   * A timeline action written inside a tellTarget body with nothing computed: `play()`, `stop()`, `nextFrame()`,
   * `prevFrame()`, `gotoAndStop(5)`, `gotoAndPlay("label")`. The compiler makes these the SWF actions Play, Stop,
   * NextFrame, PreviousFrame, GotoFrame and GotoLabel, which act on the target clip and do nothing when the target was
   * not found. A computed frame (`gotoAndPlay(n)`) is GotoFrame2, which falls back to the root, and stays a plain call.
   */
  targetAction(s: Avm1Scope, name: string, ...args: unknown[]): void;
  /**
   * A timeline function called with a computed frame or more than one argument (`gotoAndPlay(n)`,
   * `gotoAndStop("Scene", 5)`): GotoFrame2 on the scope's target clip, the root when a tellTarget found none.
   * Like targetAction it runs the built-in action, never a variable or clip that happens to have the same name.
   */
  timelineCall(s: Avm1Scope, name: string, ...args: unknown[]): void;
  /**
   * A call whose function name is a path string (`"../:play"()`, `"/menu:show"(1)`): the clip part is resolved from
   * the scope's clip (slash or dot syntax, `:` or the last `.` or `/` before the name), and the function of that clip
   * is called with the clip as `this`. Undefined when the clip or the function is not found.
   */
  callPath(s: Avm1Scope, path: string, ...args: unknown[]): unknown;
  /** AVM1 `+` (Add2). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  add(a: unknown, b: unknown): any;
  /** AVM1 `===` (StrictEquals): JavaScript's ===, except that two NaN numbers are equal. */
  strictEq(a: unknown, b: unknown): boolean;
  /** AVM1 `==` (Equals2). */
  eq(a: unknown, b: unknown): boolean;
  /** AVM1 `<` (Less2): undefined when a side is NaN. */
  lt(a: unknown, b: unknown): boolean | undefined;
  toNumber(v: unknown): number;
  toString(v: unknown): string;
  toBoolean(v: unknown): boolean;
  /**
   * Wraps a translated function literal. The literal is a plain `function` whose JavaScript `this` is the AVM1 `this`
   * and whose `arguments` are the call's arguments; `s` is the scope the literal closes over.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fn(self: unknown, s: Avm1Scope, f: (this: any, ...args: any[]) => any): any;
  /** `sub extends sup`: `sub.prototype` inherits from `sup.prototype`. */
  extends(sub: unknown, sup: unknown): void;
  /** `cls implements ...ifaces`. */
  implements(cls: unknown, ifaces: unknown[]): void;
}
