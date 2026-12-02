// The AVM1 engine: one per Player. It keeps an AVM1 record for every clip and button on the display list, runs the
// frame scripts, clip events and handler methods in AVM1 order through the action queue, and turns the AVM1 display
// calls (goto, attachMovie, duplicateMovieClip, removeMovieClip, swapDepths) into calls on the existing shim objects.
// The Player still advances every timeline (`stepTops`); the engine runs after each frame step through
// `Player.setAvm1Hooks` and reads what changed.
//
// Evidence for the order (Ruffle AVM1 tests at commit 6cc7a26a, expected output; each named where it is used):
// - execution_order1, execution_order2, execution_order4: clips run newest first, the root last ("childB frame 2" before
//   "childA frame 2"; "_level0.clip2: frame 2, _level0.clip1: frame 2, _level0.clip1.child: frame 1, _level0: frame 2").
// - clip_events: a clip placed in a step gets no enterFrame in that step; its load event is queued before its frame 1
//   script, which is queued before the events of its own children; a frame's removals are queued before its frame
//   script and its placements after it.
// - execution_order2 and execution_order3: after a goto, the placements of frames passed on the way are queued before
//   the target frame's script and the target frame's own placements after it.
import type { DisplayObject } from '../shim/DisplayObject';
import { attachChild, detachChild, globalToLocal, namedLimit, reportCaughtError } from '../shim/internal';
import { MovieClip } from '../shim/MovieClip';
import { Avm1TextFields } from './textField';
import { Avm1Loads } from './loadVars';
import { SimpleButton } from '../shim/SimpleButton';
import { trace as shimTrace } from '../shim/trace';
import { DisplayObjectContainer, Sprite } from '../shim/Sprite';
import { isStage } from '../shim/Stage';
import type { Player, PointerTarget } from '../runtime/player';
import type { DisplayListEntry, SpriteSymbol } from '../runtime/scene';
import { frameScriptSite, messageOf } from '../runtime/errorReport';
import { ActionQueue, type ActionPriority } from './actionQueue';
import { buildPrototypes, makeClipObject, type Prototypes } from './clipObject';
import { buildGlobals, escapeAvm1, unescapeAvm1, type GlobalState } from './globals';
import { makeRuntime } from './rt';
import { makeScope } from './scope';
import type { Avm1Object, Avm1Runtime, Avm1Scope, Avm1UnitFn, Avm1UnitMeta } from './types';
import { Avm1Values, markDisplayObject } from './values';

export interface Avm1Unit {
  readonly meta: Avm1UnitMeta;
  readonly fn: Avm1UnitFn;
}

export interface Avm1StartOptions {
  swfVersion: number;
  /**
   * Linkage names of the SWF's ExportAssets tag, mapped to character ids. `attachMovie` and `Object.registerClass` need
   * them; Scene_JSON does not carry them. Absent: both report a Named_Limit and do nothing.
   */
  exports?: Record<string, number>;
  /**
   * The SWF's FileLength (uncompressed), for `getBytesTotal()` and `getBytesLoaded()` of the root. Absent: both give
   * 1, as before this was known, and a loading screen that waits for a number of bytes never ends.
   */
  fileLength?: number;
}

/** The AVM1 view of one clip or button. */
export interface Avm1Record {
  readonly display: DisplayObject;
  readonly kind: 'movieclip' | 'button';
  /** The AVM1 object: a Proxy over `vars`. */
  readonly obj: Avm1Object;
  readonly vars: Avm1Object;
  /** The scope of code that runs on this clip's timeline. */
  readonly scope: Avm1Scope;
  name: string;
  removed: boolean;
  /** The absolute frame the engine last saw. */
  lastFrame: number;
  /** The AVM1 children (clips and buttons) the engine last saw, in display order. */
  known: DisplayObject[];
  /** Clip actions of the placement (onClipEvent / on), copied by duplicateMovieClip. */
  clipActions: readonly Avm1Unit[];
  /** The character id of the symbol, when known. */
  symbolId: number | null;
}

/** AVM1 depth range for attachMovie and duplicateMovieClip (attach_movie: 2130690044 is placed, 2130690045 is not). */
export const MAX_DEPTH = 2130690044;
export const MIN_DEPTH = -16384;
/** Timeline depth d is AVM1 depth d - 16384 (documented; remove_movie_clip: a timeline clip cannot be removed). */
export const TIMELINE_DEPTH_OFFSET = 16384;
const ID_MATRIX: DisplayListEntry['matrix'] = [1, 0, 0, 1, 0, 0];
const ID_COLOR: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];

/** Clip events and the handler method each one also calls (documented MovieClip event handlers). */
const EVENT_METHOD: Readonly<Record<string, string | null>> = {
  load: 'onLoad',
  unload: 'onUnload',
  enterFrame: 'onEnterFrame',
  mouseDown: 'onMouseDown',
  mouseUp: 'onMouseUp',
  mouseMove: 'onMouseMove',
  keyDown: null,
  keyUp: null,
  data: 'onData',
  initialize: null,
  construct: null,
  press: 'onPress',
  release: 'onRelease',
  releaseOutside: 'onReleaseOutside',
  rollOver: 'onRollOver',
  rollOut: 'onRollOut',
  dragOver: 'onDragOver',
  dragOut: 'onDragOut',
};
const BUTTON_EVENTS = ['press', 'release', 'releaseOutside', 'rollOver', 'rollOut', 'dragOver', 'dragOut'] as const;
type ButtonEvent = (typeof BUTTON_EVENTS)[number];
const BUTTON_METHODS = BUTTON_EVENTS.map((e) => EVENT_METHOD[e] as string);

/** True when `event` is an event name this runtime knows (`keyPress:<SWF key code>` included). */
export function isKnownEvent(event: string): boolean {
  return Object.prototype.hasOwnProperty.call(EVENT_METHOD, event) || keyPressCode(event) !== null;
}

/**
 * SWF key codes of BUTTONCONDACTION CondKeyPress and the clip event keyPress (SWF specification: 1 Left, 2 Right, 3 Home,
 * 4 End, 5 Insert, 6 Delete, 8 Backspace, 13 Enter, 14 Up, 15 Down, 16 PageUp, 17 PageDown, 18 Tab, 19 Escape, 32 and
 * above a character) to the Flash key code the Player dispatches.
 */
const SWF_KEY_TO_FLASH: Readonly<Record<number, number>> = {
  1: 37, 2: 39, 3: 36, 4: 35, 5: 45, 6: 46, 8: 8, 13: 13, 14: 38, 15: 40, 16: 33, 17: 34, 18: 9, 19: 27,
};

/**
 * The Flash key code of an event `keyPress:<SWF key code>` (the model's form), or null for any other event. A character
 * key maps to its key: a letter to its upper-case code, so `a` and `A` both fire on key 65 (the Player has no
 * character or Shift state: Named_Limit avm1-keyPress-case at start).
 */
function keyPressCode(event: string): number | null {
  const m = /^keyPress:(\d+)$/.exec(event);
  if (m === null) return null;
  const code = Number(m[1]);
  const special = SWF_KEY_TO_FLASH[code];
  if (special !== undefined) return special;
  if (code >= 32 && code < 127) return String.fromCharCode(code).toUpperCase().charCodeAt(0);
  return null;
}

function isTracked(d: DisplayObject): boolean {
  return d instanceof Sprite || d instanceof SimpleButton;
}

/** ToInt32. */
function toInt32(n: number): number {
  return n | 0;
}

/** ASCII-only lower case: labels compare without case for A-Z only (goto_label: 'BADÀ' does not find 'BADà'). */
function asciiLower(s: string): string {
  return s.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

export interface GotoTarget {
  frame: number;
  /** False when the frame was past the end and clamped to the last one: its script does not run. */
  runActions: boolean;
}

export class Avm1Engine {
  readonly values: Avm1Values;
  readonly queue = new ActionQueue();
  readonly global: Avm1Object;
  readonly rt: Avm1Runtime;
  readonly protos: Prototypes;
  readonly state: GlobalState;
  readonly root: Avm1Record;
  private readonly records = new WeakMap<DisplayObject, Avm1Record>();
  private readonly byObject = new WeakMap<object, Avm1Record>();
  /** Newest first (execution_order4). */
  private execList: Avm1Record[] = [];
  private nameCounter = 0;
  private readonly frameUnits = new Map<string, Avm1Unit[]>();
  private readonly buttonUnits = new Map<number, Avm1Unit[]>();
  private readonly placementUnits = new Map<string, Avm1Unit[]>();
  /** AVM1 depth of children placed or moved by script. */
  private readonly scriptDepth = new WeakMap<DisplayObject, number>();
  /** Classes of Object.registerClass, by character id. */
  readonly registeredClasses = new Map<number, unknown>();
  private readonly exports: ReadonlyMap<string, number>;
  /** Text fields placed from DefineEditText: their AVM1 objects and VARIABLE binding. */
  readonly textFields: Avm1TextFields = new Avm1TextFields(this);
  /** LoadVars and loadVariables: requests in flight, results delivered at the start of a frame step. */
  readonly loads: Avm1Loads = new Avm1Loads(this, escapeAvm1, unescapeAvm1);
  private hovered: Avm1Record | null = null;
  private pressed: Avm1Record | null = null;
  private dragging: { rec: Avm1Record; dx: number; dy: number; bounds: [number, number, number, number] | null } | null = null;

  constructor(
    readonly player: Player,
    readonly options: Avm1StartOptions,
    units: readonly Avm1Unit[],
  ) {
    this.values = new Avm1Values(options.swfVersion);
    const exp = new Map<string, number>();
    for (const [name, id] of Object.entries(options.exports ?? {})) exp.set(asciiLower(name), id);
    this.exports = exp;
    if (options.swfVersion < 7) {
      namedLimit('avm1-swf6-object-case', `SWF version ${options.swfVersion}: names on clips, scopes and _global are found without case, but properties of plain objects and arrays keep their case (Flash ignores it)`);
    }
    if (options.swfVersion < 5) {
      namedLimit('avm1-swf4-operators', `SWF version ${options.swfVersion}: + == < are run as the SWF 4 numeric operators (the decompiled text does not tell them from the SWF 5 ones a later compiler may have written), and NaN and Infinity are the numbers`);
    }
    this.protos = buildPrototypes(this);
    const g = buildGlobals(this);
    this.global = g.global;
    this.state = g.state;
    this.rt = makeRuntime(this);
    this.indexUnits(units);
    this.root = this.makeRecord(player.root, 'movieclip', '', [], this.rootSymbolId());
  }

  // ---- units ----

  private rootSymbolId(): number {
    return (this.player.root as Sprite)._ctx?.symbolId ?? 0;
  }

  private ownerKey(display: DisplayObject): string | null {
    if (display === this.player.root) return 'root';
    const id = (display as Sprite)._ctx?.symbolId;
    return id === undefined ? null : `sprite:${id}`;
  }

  private indexUnits(units: readonly Avm1Unit[]): void {
    const push = <K>(map: Map<K, Avm1Unit[]>, key: K, u: Avm1Unit): void => {
      const list = map.get(key);
      if (list === undefined) map.set(key, [u]);
      else list.push(u);
    };
    for (const u of units) {
      const m = u.meta;
      for (const e of m.events) if (/^keyPress:\d+$/.test(e) && /^[A-Za-z]$/.test(String.fromCharCode(Number(e.slice(9))))) namedLimit('avm1-keyPress-case', 'a keyPress letter fires on its key whatever the case or Shift state');
      for (const e of m.events) if (!isKnownEvent(e)) namedLimit(`avm1-event:${e}`, `the AVM1 event "${e}" of ${m.id} is never sent`);
      if (m.kind === 'frame') {
        const key = m.owner.type === 'root' ? 'root' : m.owner.type === 'sprite' ? `sprite:${m.owner.characterId}` : null;
        if (key === null || m.frame === null) throw new Error(`registerAvm1Script: frame unit ${m.id} needs a root or sprite owner and a frame`);
        push(this.frameUnits, `${key}#${m.frame}`, u);
      } else if (m.kind === 'button') {
        if (m.owner.type !== 'button') throw new Error(`registerAvm1Script: button unit ${m.id} needs a button owner`);
        push(this.buttonUnits, m.owner.characterId, u);
      } else if (m.kind === 'clipEvent') {
        if (m.owner.type !== 'placement') throw new Error(`registerAvm1Script: clipEvent unit ${m.id} needs a placement owner`);
        push(this.placementUnits, `${m.owner.parent}|${m.owner.frame}|${m.owner.depth}`, u);
      }
    }
  }

  /** Runs one unit on a record; a throw is reported to the error sink and the movie goes on. */
  runUnit(u: Avm1Unit, rec: Avm1Record): void {
    try {
      u.fn(rec.obj, rec.scope, this.rt);
    } catch (thrown) {
      const site = u.meta.kind === 'frame' && u.meta.frame !== null
        ? frameScriptSite(rec === this.root ? 'root' : `symbol ${rec.symbolId ?? '?'}`, u.meta.frame)
        : `AVM1 ${u.meta.kind} ${u.meta.id}`;
      this.uncaught(thrown);
      reportCaughtError({ site, message: messageOf(thrown), className: null });
    }
  }

  /** Calls a handler function with `this` = `thisObj`; a throw is reported. */
  callFunction(f: unknown, thisObj: unknown, args: unknown[], site: string): unknown {
    if (typeof f !== 'function') return undefined;
    try {
      return (f as (...a: unknown[]) => unknown).apply(thisObj, args);
    } catch (thrown) {
      this.uncaught(thrown);
      reportCaughtError({ site, message: messageOf(thrown), className: null });
      return undefined;
    }
  }

  /**
   * A value thrown by the script's own `throw` and caught by nobody is written to the trace as the player does
   * (uncaught_exception, uncaught_exception_bubbled: "Warning: Uncaught exception, Oh no!"). A JavaScript Error is a
   * failure of the runtime or of a translation, not an AVM1 throw, and is only reported.
   */
  private uncaught(thrown: unknown): void {
    if (thrown instanceof Error) return;
    shimTrace(`Warning: Uncaught exception, ${this.values.toString(thrown)}`);
  }

  /** Runs a class or init-clip unit at start with the root as `this`. Returns the error, or null. */
  runStartUnit(u: Avm1Unit): unknown {
    try {
      u.fn(this.root.obj, this.root.scope, this.rt);
      return null;
    } catch (thrown) {
      return thrown;
    }
  }

  // ---- records ----

  private makeRecord(display: DisplayObject, kind: 'movieclip' | 'button', name: string, clipActions: readonly Avm1Unit[], symbolId: number | null): Avm1Record {
    const proto = kind === 'button' ? this.protos.button : this.registeredProto(symbolId) ?? this.protos.movieClip;
    const partial: { -readonly [K in keyof Avm1Record]?: Avm1Record[K] } = {
      display, kind, name, removed: false, lastFrame: this.frameOf(display), known: [], clipActions, symbolId,
    };
    const rec = partial as Avm1Record;
    const { obj, vars } = makeClipObject(this, rec, proto);
    partial.obj = obj;
    partial.vars = vars;
    partial.scope = makeScope(obj, this.global, [], this.options.swfVersion < 7);
    this.records.set(display, rec);
    this.byObject.set(obj, rec);
    markDisplayObject(obj, { avm1Kind: kind, avm1Path: () => this.pathOf(rec) });
    if (display.name !== name && name !== '') display.name = name;
    return rec;
  }

  private registeredProto(symbolId: number | null): Avm1Object | null {
    if (symbolId === null) return null;
    const cls = this.registeredClasses.get(symbolId) as { prototype?: unknown } | undefined;
    const p = cls?.prototype;
    return typeof p === 'object' && p !== null ? (p as Avm1Object) : null;
  }

  recordOf(d: DisplayObject): Avm1Record | undefined {
    return this.records.get(d);
  }

  /** The record behind a clip or button object, or behind a scope (its target clip). */
  recordOfObject(v: unknown): Avm1Record | undefined {
    return typeof v === 'object' && v !== null ? this.byObject.get(v) : undefined;
  }

  frameOf(d: DisplayObject): number {
    return d instanceof MovieClip ? d._absoluteFrame : 1;
  }

  totalFramesOf(d: DisplayObject): number {
    return d instanceof MovieClip ? d.totalFrames : 1;
  }

  /** The AVM1 children of a display object: clips and buttons; for a button, those of its drawn state. */
  avmChildren(d: DisplayObject): DisplayObject[] {
    if (d instanceof SimpleButton) {
      const state = d._children[0];
      return state instanceof DisplayObjectContainer ? state._children.filter(isTracked) : [];
    }
    if (d instanceof DisplayObjectContainer) return d._children.filter(isTracked);
    return [];
  }

  /** The AVM1 parent: the container, or the button whose state holds the object; undefined for the root. */
  parentDisplay(d: DisplayObject): DisplayObject | undefined {
    const p = d._parent;
    if (p === null || isStage(p)) return undefined;
    if (!isTracked(p as DisplayObject) && (p as DisplayObject)._parent instanceof SimpleButton) return (p as DisplayObject)._parent as SimpleButton;
    return p as DisplayObject;
  }

  parentRecord(rec: Avm1Record): Avm1Record | undefined {
    const p = this.parentDisplay(rec.display);
    return p === undefined ? undefined : this.records.get(p);
  }

  /** `_level0.a.b` (execution_order4); a removed clip keeps its last name. */
  pathOf(rec: Avm1Record): string {
    if (rec === this.root) return '_level0';
    const p = rec.removed ? undefined : this.parentRecord(rec);
    return p === undefined ? rec.name : `${this.pathOf(p)}.${rec.name}`;
  }

  /** `_target`: `/a/b`, the root `/`. */
  targetOf(rec: Avm1Record): string {
    if (rec === this.root) return '/';
    const p = this.parentRecord(rec);
    if (p === undefined) return `/${rec.name}`;
    const pt = this.targetOf(p);
    return `${pt === '/' ? '' : pt}/${rec.name}`;
  }

  alive(rec: Avm1Record): boolean {
    return !rec.removed && rec.display._onStage();
  }

  /** The first AVM1 child with this instance name, in display order (case-sensitive from SWF 7). */
  childByName(rec: Avm1Record, name: string): Avm1Record | undefined {
    const fold = this.options.swfVersion < 7;
    const want = fold ? name.toLowerCase() : name;
    for (const c of this.avmChildren(rec.display)) {
      const r = this.records.get(c);
      if (r === undefined || r.removed) continue;
      if ((fold ? r.name.toLowerCase() : r.name) === want) return r;
    }
    return undefined;
  }

  // ---- placement and naming ----

  /** The timeline entry that placed `d` in its parent, with the parent. */
  private timelineEntry(d: DisplayObject): { parent: Sprite; depth: number; entry: DisplayListEntry } | null {
    const p = d._parent;
    if (!(p instanceof Sprite)) return null;
    for (const [depth, tl] of p._timelineChildren) if (tl.child === d) return { parent: p, depth, entry: tl.entry };
    return null;
  }

  /**
   * The frame of the PlaceObject that created the timeline child at `depth`: the first frame of the run of frames up to
   * `frame` that hold the same symbol at that depth. Scene_JSON keeps no tag order, so a symbol removed and placed again
   * at the same depth in consecutive frames reads as one placement, with one exception that can be told: a frame of
   * the run that has clip actions of its own for this depth. Clip actions exist only on a PlaceObject that places a
   * new character, so that frame starts a new instance and the walk back stops there.
   */
  private placementFrame(symbol: SpriteSymbol, frame: number, depth: number, symbolId: number, parentKey: string): number {
    let f = frame;
    while (f > 1 && !this.placementUnits.has(`${parentKey}|${f}|${depth}`) && (symbol.frames[f - 2] ?? []).some((e) => e.depth === depth && e.symbolId === symbolId)) f--;
    return f;
  }

  private parentKeyOf(parent: Sprite): string {
    return parent === this.player.root ? 'root' : String(parent._ctx?.symbolId ?? '?');
  }

  /**
   * The clip actions a frame gives the timeline child `d` when that frame places a new instance over the one that is
   * there (same symbol, same depth): the units registered for exactly this parent, frame and depth, unless they are
   * the ones the record already runs. Null when the frame places nothing new at that depth.
   */
  private replacingActions(d: DisplayObject, frame: number, running: readonly Avm1Unit[]): readonly Avm1Unit[] | null {
    const te = this.timelineEntry(d);
    if (te === null) return null;
    const units = this.placementUnits.get(`${this.parentKeyOf(te.parent)}|${frame}|${te.depth}`);
    return units === undefined || units === running ? null : units;
  }

  private placementActions(d: DisplayObject): { name: string | null; actions: Avm1Unit[]; symbolId: number | null } {
    const te = this.timelineEntry(d);
    const ownSymbol = d instanceof Sprite ? (d._ctx?.symbolId ?? null) : null;
    if (te === null) return { name: null, actions: [], symbolId: ownSymbol };
    const parentKey = this.parentKeyOf(te.parent);
    const sym = te.parent._ctx?.symbol;
    const frame = sym === undefined ? 1 : this.placementFrame(sym, this.frameOf(te.parent), te.depth, te.entry.symbolId, parentKey);
    const actions = this.placementUnits.get(`${parentKey}|${frame}|${te.depth}`) ?? [];
    return { name: te.entry.name === '' ? null : te.entry.name, actions, symbolId: te.entry.symbolId };
  }

  private nextDefaultName(): string {
    // default_names: unnamed clips, buttons and texts take instance1, instance2 ... in creation order; shapes do not.
    this.nameCounter++;
    return `instance${this.nameCounter}`;
  }

  // ---- queueing ----

  queueAction(priority: ActionPriority, rec: Avm1Record | null, run: () => void, runWhenRemoved = false): void {
    this.queue.push(priority, { owner: rec, runWhenRemoved, run });
  }

  /** Queues the clip actions for `event`, then the handler method (looked up when it runs). */
  queueClipEvent(rec: Avm1Record, event: string, priority: ActionPriority = 0, runWhenRemoved = false): void {
    for (const u of rec.clipActions) {
      if (u.meta.events.includes(event)) this.queueAction(priority, rec, () => this.runUnit(u, rec), runWhenRemoved);
    }
    const method = EVENT_METHOD[event];
    if (method !== null && method !== undefined) {
      this.queueAction(priority, rec, () => this.callMethod(rec, method), runWhenRemoved);
    }
  }

  private callMethod(rec: Avm1Record, method: string, args: unknown[] = []): void {
    const f = rec.obj[method];
    if (typeof f === 'function') this.callFunction(f, rec.obj, args, `AVM1 ${method} on ${this.pathOf(rec)}`);
  }

  /** `call(frame)`: the frame's script runs at once, not queued. */
  runFrameNow(rec: Avm1Record, frame: number): void {
    const key = this.ownerKey(rec.display);
    if (key === null) return;
    for (const u of this.frameUnits.get(`${key}#${frame}`) ?? []) this.runUnit(u, rec);
  }

  /** Color.setRGB / setTransform: the colour transform through the Player's hook. */
  applyColor(rec: Avm1Record, ct: DisplayListEntry['colorTransform']): void {
    this.hooks().applyColorTransform(rec.display, ct);
  }

  private queueFrame(rec: Avm1Record, frame: number): void {
    const key = this.ownerKey(rec.display);
    if (key === null) return;
    for (const u of this.frameUnits.get(`${key}#${frame}`) ?? []) this.queueAction(0, rec, () => this.runUnit(u, rec));
  }

  // ---- instantiation and removal ----

  /** Start: the root and the tree its frame 1 built (the Player constructor ran no AVM1 code). */
  startRoot(): void {
    this.textFields.syncVariables();
    this.execList = [this.root];
    this.queueFrame(this.root, this.root.lastFrame);
    for (const c of this.avmChildren(this.root.display)) this.instantiate(c, {});
    this.root.known = this.avmChildren(this.root.display);
    // The root gets its load event too, after its first frame's script and the tree that frame built, so an onLoad
    // set by frame 1 runs (root_onload).
    this.queueClipEvent(this.root, 'load');
  }

  /**
   * A new clip or button and the subtree its first frame built: on(initialize) (priority 2), on(construct) and a
   * registered class constructor (priority 1), load, the current frame's script, then the children (clip_events).
   */
  instantiate(d: DisplayObject, opts: { name?: string; clipActions?: readonly Avm1Unit[]; initObject?: unknown }): Avm1Record {
    const kind = d instanceof SimpleButton ? 'button' : 'movieclip';
    const placed = this.placementActions(d);
    const name = opts.name ?? placed.name ?? this.nextDefaultName();
    const rec = this.makeRecord(d, kind, name, opts.clipActions ?? placed.actions, placed.symbolId);
    this.execList.unshift(rec);
    if (opts.initObject !== undefined && opts.initObject !== null && typeof opts.initObject === 'object') {
      // attach_movie: the init object's properties are set before any script of the clip runs (mc._x is 100 at once).
      for (const k of this.rt.keys(opts.initObject)) rec.obj[k] = (opts.initObject as Avm1Object)[k];
    }
    this.queueClipEvent(rec, 'initialize', 2);
    this.queueClipEvent(rec, 'construct', 1);
    const cls = rec.symbolId === null ? undefined : this.registeredClasses.get(rec.symbolId);
    if (typeof cls === 'function') {
      this.queueAction(1, rec, () => this.callFunction(cls, rec.obj, [], `AVM1 constructor of ${this.pathOf(rec)}`));
    }
    if (kind === 'movieclip') {
      this.queueClipEvent(rec, 'load');
      this.queueFrame(rec, rec.lastFrame);
    }
    for (const c of this.avmChildren(d)) this.instantiate(c, {});
    rec.known = this.avmChildren(d);
    return rec;
  }

  /** Removal: children first, each gets its unload events (which run although the clip is gone) and is marked removed. */
  unloadSubtree(rec: Avm1Record): void {
    if (rec.removed) return;
    for (const c of rec.known) {
      const r = this.records.get(c);
      if (r !== undefined) this.unloadSubtree(r);
    }
    rec.removed = true;
    if (this.hovered === rec) this.hovered = null;
    if (this.pressed === rec) this.pressed = null;
    if (this.dragging?.rec === rec) this.dragging = null;
    const i = this.execList.indexOf(rec);
    if (i >= 0) this.execList.splice(i, 1);
    this.queueClipEvent(rec, 'unload', 0, true);
  }

  /**
   * Compares a record with its display object after a frame step or a goto: removals (unload), the new frame's script,
   * the new children. After a goto, children placed on the way come before the script (execution_order3), those of the
   * target frame after it (execution_order2).
   */
  processChanges(rec: Avm1Record, mode: 'advance' | 'goto', runActions = true): void {
    const current = this.avmChildren(rec.display);
    for (const d of rec.known) {
      if (current.includes(d)) continue;
      const r = this.records.get(d);
      if (r !== undefined) this.unloadSubtree(r);
    }
    const frame = this.frameOf(rec.display);
    const changed = frame !== rec.lastFrame;
    const added = current.filter((d) => !rec.known.includes(d) && this.records.get(d) === undefined);
    const early = mode === 'goto' ? added.filter((d) => !this.placedInFrame(rec, d, frame)) : [];
    // A child that stays (same symbol, same depth) but for which this frame has clip actions of its own was removed
    // and placed again by the original: the old instance is unloaded, and the display object starts over as the new
    // one, at its first frame, with the new clip actions (a start button often gets its on(press) this way, on the
    // last frame of a fade-in).
    const replaced: DisplayObject[] = [];
    if (changed) {
      for (const d of current) {
        const r = this.records.get(d);
        if (r === undefined || r.removed || !rec.known.includes(d)) continue;
        if (this.replacingActions(d, frame, r.clipActions) === null) continue;
        this.unloadSubtree(r);
        if (d instanceof MovieClip) MovieClip.prototype.gotoAndPlay.call(d, 1);
        replaced.push(d);
      }
    }
    rec.lastFrame = frame;
    for (const d of early) this.instantiate(d, {});
    if (changed && runActions) this.queueFrame(rec, frame);
    for (const d of replaced) this.instantiate(d, {});
    for (const d of added) if (!early.includes(d)) this.instantiate(d, {});
    rec.known = current;
  }

  private placedInFrame(rec: Avm1Record, d: DisplayObject, frame: number): boolean {
    const te = this.timelineEntry(d);
    const sym = (rec.display as Sprite)._ctx?.symbol;
    if (te === null || sym === undefined || frame <= 1) return true;
    return !(sym.frames[frame - 2] ?? []).some((e) => e.depth === te.depth && e.symbolId === te.entry.symbolId);
  }

  // ---- the frame step ----

  /** Player hook: after one frame step (the timelines have advanced). */
  afterFrameStep(): void {
    // Loads that arrived since the last step are delivered first, then fields placed by this step are bound before
    // its scripts run, as at placement in Flash.
    this.loads.tick();
    this.textFields.syncVariables();
    for (const rec of this.execList.slice()) {
      if (!this.alive(rec)) continue;
      if (rec.kind === 'movieclip') this.queueClipEvent(rec, 'enterFrame');
      this.processChanges(rec, 'advance');
    }
    this.queue.drain();
    // After the frame's own scripts: a sound they started is over one frame later, not in the same one.
    this.state.soundTick();
    this.queue.drain();
    this.textFields.syncVariables();
  }

  /** Reconciles every live record (after code that may change the display list outside a frame step), then drains. */
  settle(): void {
    for (const rec of this.execList.slice()) if (this.alive(rec)) this.processChanges(rec, 'advance', false);
    this.queue.drain();
  }

  // ---- goto ----

  /** Frame label lookup without case for A-Z (goto_frame2: "someframe2" finds "SomeFrame2"); the first match. */
  private labelFrame(d: DisplayObject, label: string): number | null {
    const labels = (d as Sprite)._ctx?.symbol.labels ?? [];
    const want = asciiLower(label);
    for (const l of labels) if (asciiLower(l.name) === want) return l.frame;
    return null;
  }

  /**
   * The goto target for a frame value (goto_methods, goto_frame2, goto_label):
   * - an integer number: ToInt32, then a frame at or below 0 (after a 32-bit wrap of frame - 1) is ignored and a frame
   *   past the end goes to the last frame without its script (2147483648 and -2147483648 give the last frame,
   *   -2147483647, -99, 0 and NaN change nothing, 4294967298 is frame 2);
   * - anything else is turned into a string: "path:frame" names another clip (goto_frame_number "/:3"), a string of
   *   digits is a frame number, otherwise a label (4.123, "invalid", "BAD" change nothing; undefined and false find the
   *   labels "undefined" and "false").
   * `bias` is the scene offset of the two-argument global form (FFDec prints `gotoAndPlay(13, n)`).
   */
  resolveGoto(rec: Avm1Record, value: unknown, bias = 0): { rec: Avm1Record; target: GotoTarget } | null {
    let targetRec = rec;
    let frame: number | null = null;
    if (typeof value === 'number' && Number.isInteger(value)) {
      frame = toInt32(value);
    } else {
      let text = this.values.toString(value);
      const colon = text.lastIndexOf(':');
      if (colon >= 0) {
        const path = text.slice(0, colon);
        const found = this.resolvePath(rec, path);
        if (found === undefined) return null;
        targetRec = found;
        text = text.slice(colon + 1);
      }
      if (/^\d+$/.test(text)) frame = toInt32(Number(text));
      else {
        const f = this.labelFrame(targetRec.display, text);
        if (f === null) return null;
        frame = f;
      }
    }
    frame = toInt32(frame + bias);
    const index = toInt32(frame - 1);
    if (index < 0) return null;
    const total = this.totalFramesOf(targetRec.display);
    if (index + 1 > total) return { rec: targetRec, target: { frame: total, runActions: false } };
    return { rec: targetRec, target: { frame: index + 1, runActions: true } };
  }

  /** Moves a clip to an absolute frame, sets play or stop, and queues what the move started. */
  gotoFrame(rec: Avm1Record, target: GotoTarget, play: boolean): void {
    const mc = rec.display;
    if (!(mc instanceof MovieClip) || rec.removed) return;
    const scenes = mc._ctx?.symbol.scenes ?? [{ name: 'Scene 1', firstFrame: 1 }];
    let scene = scenes[0]!;
    for (const sc of scenes) if (sc.firstFrame <= target.frame) scene = sc;
    const rel = target.frame - scene.firstFrame + 1;
    if (target.frame !== mc._absoluteFrame) {
      // Through the prototype, as for play and stop: a child clip may be named like one of these methods.
      const sceneName = mc._ctx?.symbol.scenes === undefined ? undefined : scene.name;
      if (play) MovieClip.prototype.gotoAndPlay.call(mc, rel, sceneName);
      else MovieClip.prototype.gotoAndStop.call(mc, rel, sceneName);
    } else if (play) MovieClip.prototype.play.call(mc);
    else MovieClip.prototype.stop.call(mc);
    this.processChanges(rec, 'goto', target.runActions);
  }

  // ---- paths ----

  /**
   * A target path: dot (`_root.a.b`, `a.b`, `_parent`) or slash (`/a/b`, `../a`, `/`) syntax, relative to `rec`.
   * Unknown parts give undefined.
   */
  resolvePath(rec: Avm1Record, path: string): Avm1Record | undefined {
    if (path === '') return rec;
    let cur: Avm1Record | undefined = rec;
    let parts: string[];
    if (path.includes('/')) {
      if (path.startsWith('/')) {
        cur = this.root;
        path = path.slice(1);
      }
      parts = path.split('/').filter((p) => p !== '');
    } else parts = path.split('.');
    for (const part of parts) {
      if (cur === undefined) return undefined;
      if (part === '..' || part === '_parent') cur = this.parentRecord(cur);
      else if (part === '_root' || /^_level\d+$/.test(part)) cur = this.root;
      else if (part === 'this') continue;
      else cur = this.childByName(cur, part);
    }
    return cur;
  }

  /** A clip given as an object, or as a path string relative to `rec`. */
  targetRecord(rec: Avm1Record, v: unknown): Avm1Record | undefined {
    const direct = this.recordOfObject(v);
    if (direct !== undefined) return direct;
    if (typeof v === 'string') return this.resolvePath(rec, v);
    if (v === undefined || v === null) return undefined;
    return this.resolvePath(rec, this.values.toString(v));
  }

  // ---- depths and script-made clips ----

  depthOf(d: DisplayObject): number {
    const own = this.scriptDepth.get(d);
    if (own !== undefined) return own;
    const p = d._parent;
    if (p instanceof Sprite) {
      const depth = p._depthOf(d);
      if (depth !== undefined) return depth - TIMELINE_DEPTH_OFFSET;
    }
    return 0;
  }

  childAtDepth(parent: DisplayObject, depth: number): DisplayObject | undefined {
    if (!(parent instanceof DisplayObjectContainer)) return undefined;
    return parent._children.find((c) => this.depthOf(c) === depth);
  }

  private indexForDepth(parent: DisplayObjectContainer, depth: number, skip?: DisplayObject): number {
    let i = 0;
    for (const c of parent._children) {
      if (c === skip) continue;
      if (this.depthOf(c) < depth) i++;
    }
    return i;
  }

  private hooks(): NonNullable<Sprite['_ctx']>['hooks'] {
    const ctx = (this.player.root as Sprite)._ctx;
    if (ctx === null) throw new Error('AVM1: the root clip has no construction context');
    return ctx.hooks;
  }

  /** Takes a child off the display list (timeline or script) and unloads it. */
  removeDisplay(child: DisplayObject): void {
    const parent = child._parent;
    if (!(parent instanceof DisplayObjectContainer)) return;
    const rec = this.records.get(child);
    const te = this.timelineEntry(child);
    if (te !== null) te.parent._removeTimelineChild(te.depth, { child, entry: te.entry }, false);
    else if (detachChild(parent, child)) this.hooks().childDetached(parent, child);
    this.scriptDepth.delete(child);
    const prec = this.records.get(parent as DisplayObject);
    if (prec !== undefined) prec.known = prec.known.filter((c) => c !== child);
    if (rec !== undefined) this.unloadSubtree(rec);
  }

  /**
   * attachMovie / duplicateMovieClip: a new instance of `symbolId` at an AVM1 depth of `parentRec`, replacing what is
   * there. Returns the new record, or undefined when the parent cannot hold children.
   */
  placeScriptClip(parentRec: Avm1Record, symbolId: number, name: string, depth: number, opts: { clipActions?: readonly Avm1Unit[]; initObject?: unknown; copyFrom?: DisplayObject } = {}): Avm1Record | undefined {
    const parent = parentRec.display;
    if (!(parent instanceof Sprite) || parentRec.removed) return undefined;
    const existing = this.childAtDepth(parent, depth);
    if (existing !== undefined) this.removeDisplay(existing);
    const hooks = this.hooks();
    const entry: DisplayListEntry = { depth: 0, symbolId, matrix: ID_MATRIX, colorTransform: ID_COLOR, name };
    const child = hooks.createChild(entry);
    const src = opts.copyFrom;
    if (src !== undefined) {
      child.x = src.x;
      child.y = src.y;
      child.scaleX = src.scaleX;
      child.scaleY = src.scaleY;
      child.rotation = src.rotation;
      child.alpha = src.alpha;
      child.visible = src.visible;
      const te = this.timelineEntry(src);
      if (te !== null) hooks.applyColorTransform(child, te.entry.colorTransform);
    }
    child.name = name;
    this.scriptDepth.set(child, depth);
    const index = this.indexForDepth(parent, depth);
    attachChild(parent, child, index);
    hooks.childAttached(parent, child, index);
    const rec = this.instantiate(child, { name, clipActions: opts.clipActions ?? [], initObject: opts.initObject });
    parentRec.known = this.avmChildren(parent);
    return rec;
  }

  /** createEmptyMovieClip: a clip with no symbol (one empty frame). */
  placeEmptyClip(parentRec: Avm1Record, name: string, depth: number): Avm1Record | undefined {
    const parent = parentRec.display;
    if (!(parent instanceof Sprite) || parentRec.removed) return undefined;
    const existing = this.childAtDepth(parent, depth);
    if (existing !== undefined) this.removeDisplay(existing);
    const child = new MovieClip();
    child.name = name;
    this.scriptDepth.set(child, depth);
    const index = this.indexForDepth(parent, depth);
    attachChild(parent, child, index);
    this.hooks().childAttached(parent, child, index);
    const rec = this.instantiate(child, { name, clipActions: [] });
    parentRec.known = this.avmChildren(parent);
    return rec;
  }

  /** The character id of a linkage name (ExportAssets), without case for A-Z (attach_movie: "cLiP" finds "Clip"). */
  exportedSymbol(linkage: string): number | undefined {
    if (this.options.exports === undefined) {
      namedLimit('avm1-exports-missing', 'startAvm1 got no export table: attachMovie and Object.registerClass do nothing');
      return undefined;
    }
    return this.exports.get(asciiLower(linkage));
  }

  /** swapDepths: exchanges the depth of `rec` with `depth` (and with the object there). */
  swapDepth(rec: Avm1Record, depth: number): void {
    const d = rec.display;
    const parent = d._parent;
    if (!(parent instanceof DisplayObjectContainer)) return;
    const mine = this.depthOf(d);
    if (mine === depth) return;
    const other = this.childAtDepth(parent, depth);
    const leaveTimeline = (o: DisplayObject): void => {
      const te = this.timelineEntry(o);
      if (te === null) return;
      te.parent._timelineChildren.delete(te.depth);
      namedLimit('avm1-swapDepths-timeline', 'a timeline clip moved by swapDepths leaves timeline control; a later frame may place its symbol again at the old depth');
    };
    leaveTimeline(d);
    if (other !== undefined) leaveTimeline(other);
    this.scriptDepth.set(d, depth);
    if (other !== undefined) this.scriptDepth.set(other, mine);
    const reorder = (o: DisplayObject): void => {
      const i = parent._children.indexOf(o);
      if (i >= 0) parent._children.splice(i, 1);
      parent._children.splice(this.indexForDepth(parent, this.depthOf(o)), 0, o);
    };
    reorder(d);
    if (other !== undefined) reorder(other);
    this.hooks().childAttached(parent, d, parent._children.indexOf(d));
    const prec = this.records.get(parent);
    if (prec !== undefined) prec.known = this.avmChildren(parent);
  }

  // ---- input ----

  /**
   * The AVM1 mouse target for a Hit_Target: the outermost enabled button, or clip with a button handler, up the
   * parent chain. The pick goes from the root down and stops at the first clip that acts as a button (Ruffle
   * `mouse_pick_avm1`, read), so a button inside such a clip does not get the mouse: the clip does. A disabled one
   * is passed over, which lets what is inside it be picked.
   */
  private mouseTarget(target: PointerTarget): Avm1Record | null {
    if (isStage(target)) return null;
    let found: Avm1Record | null = null;
    for (let d: DisplayObject | undefined = target as DisplayObject; d !== undefined; d = this.parentDisplay(d)) {
      const rec = this.records.get(d);
      if (rec === undefined || !this.alive(rec)) continue;
      if (rec.kind === 'button') {
        if ((d as SimpleButton).enabled) found = rec;
      } else if (this.hasButtonHandlers(rec) && rec.obj['enabled'] !== false) found = rec;
    }
    return found;
  }

  /**
   * The AVM1 mouse target among everything under the pointer, topmost first: the first shape whose parent chain holds
   * a button or a clip that acts as one. A shape or clip that is no button does not take the mouse from a button
   * below it (Ruffle `mouse_pick_avm1`, read: only a clip in button mode, a button or a text field is picked, and
   * other children are passed over). With an empty list the Hit_Target alone is looked at.
   */
  /** The built-in play, stop, gotoAndPlay, gotoAndStop, nextFrame and prevFrame, set when the clip objects are made. */
  readonly timelineNatives: Record<string, (this: unknown, ...args: unknown[]) => unknown> = {};

  private mouseTargetUnder(target: PointerTarget, under: readonly DisplayObject[]): Avm1Record | null {
    for (const d of under) {
      const t = this.mouseTarget(d as unknown as PointerTarget);
      if (t !== null) return t;
    }
    return under.length === 0 ? this.mouseTarget(target) : null;
  }

  private hasButtonHandlers(rec: Avm1Record): boolean {
    if (rec.clipActions.some((u) => u.meta.events.some((e) => (BUTTON_EVENTS as readonly string[]).includes(e)))) return true;
    return BUTTON_METHODS.some((m) => typeof rec.obj[m] === 'function');
  }

  /** Button actions and handler for one button event. Button actions run on the button's parent timeline. */
  private buttonEvent(rec: Avm1Record, event: ButtonEvent): void {
    if (rec.kind === 'button') {
      const parent = this.parentRecord(rec);
      if (parent !== undefined && rec.symbolId !== null) {
        for (const u of this.buttonUnits.get(rec.symbolId) ?? []) {
          if (u.meta.events.includes(event)) this.queueAction(0, parent, () => this.runUnit(u, parent));
        }
      }
      const method = EVENT_METHOD[event] as string;
      this.queueAction(0, rec, () => this.callMethod(rec, method));
      return;
    }
    this.queueClipEvent(rec, event);
  }

  /** Player hook: one pointer entry with its Hit_Target. */
  pointer(kind: 'move' | 'down' | 'up', target: PointerTarget, under: readonly DisplayObject[] = []): void {
    const broadcast = kind === 'move' ? 'mouseMove' : kind === 'down' ? 'mouseDown' : 'mouseUp';
    for (const rec of this.execList.slice()) if (rec.kind === 'movieclip' && this.alive(rec)) this.queueClipEvent(rec, broadcast);
    this.state.notifyMouse(kind === 'move' ? 'onMouseMove' : kind === 'down' ? 'onMouseDown' : 'onMouseUp');
    if (kind === 'move' && this.dragging !== null) this.dragTo();
    const t = this.mouseTargetUnder(target, under);
    if (kind === 'down') {
      this.updateHover(t);
      if (t !== null) {
        this.pressed = t;
        this.buttonEvent(t, 'press');
      }
    } else if (kind === 'up') {
      const pressed = this.pressed;
      this.pressed = null;
      if (pressed !== null) {
        if (pressed === t) this.buttonEvent(pressed, 'release');
        else {
          this.buttonEvent(pressed, 'releaseOutside');
          if (t !== null) this.buttonEvent(t, 'rollOver');
          this.hovered = t;
        }
      }
      if (pressed === null || pressed === t) this.updateHover(t);
    } else this.updateHover(t);
    this.settle();
  }

  /** rollOver / rollOut, or dragOut / dragOver while the pressed object is left or entered. */
  private updateHover(t: Avm1Record | null): void {
    const cur = this.hovered;
    if (cur === t) return;
    this.hovered = t;
    if (this.pressed !== null) {
      if (cur === this.pressed) this.buttonEvent(cur, 'dragOut');
      else if (t === this.pressed) this.buttonEvent(t, 'dragOver');
      return;
    }
    if (cur !== null && this.alive(cur)) this.buttonEvent(cur, 'rollOut');
    if (t !== null) this.buttonEvent(t, 'rollOver');
  }

  /**
   * Stage key listener: Key listeners run at once; clip key events and button keyPress actions are queued in execution
   * order (newest first). The order between these three was not compared with Flash or Ruffle (no reference test).
   */
  key(type: 'keyDown' | 'keyUp', code: number): void {
    this.state.keyEvent(type, code);
    for (const rec of this.execList.slice()) {
      if (!this.alive(rec)) continue;
      if (rec.kind === 'movieclip') this.queueClipEvent(rec, type);
      if (type !== 'keyDown') continue;
      const units = rec.kind === 'button' && rec.symbolId !== null ? (this.buttonUnits.get(rec.symbolId) ?? []) : rec.clipActions;
      const owner = rec.kind === 'button' ? this.parentRecord(rec) : rec;
      if (owner === undefined) continue;
      for (const u of units) {
        if (u.meta.events.some((e) => keyPressCode(e) === code)) this.queueAction(0, owner, () => this.runUnit(u, owner));
      }
    }
    this.settle();
  }

  // ---- drag ----

  startDrag(rec: Avm1Record, lockCenter: boolean, bounds: [number, number, number, number] | null): void {
    const d = rec.display;
    const p = d._parent;
    const ptr = this.player.pointer;
    const local = p !== null && !isStage(p) ? globalToLocal(p as DisplayObject, ptr.x, ptr.y) : ptr;
    this.dragging = { rec, dx: lockCenter ? 0 : d.x - local.x, dy: lockCenter ? 0 : d.y - local.y, bounds };
    if (lockCenter) this.dragTo();
  }

  stopDrag(): void {
    this.dragging = null;
  }

  private dragTo(): void {
    const g = this.dragging;
    if (g === null) return;
    const d = g.rec.display;
    const p = d._parent;
    const ptr = this.player.pointer;
    const local = p !== null && !isStage(p) ? globalToLocal(p as DisplayObject, ptr.x, ptr.y) : ptr;
    let x = local.x + g.dx;
    let y = local.y + g.dy;
    if (g.bounds !== null) {
      const [l, t, r, b] = g.bounds;
      x = Math.min(Math.max(x, Math.min(l, r)), Math.max(l, r));
      y = Math.min(Math.max(y, Math.min(t, b)), Math.max(t, b));
    }
    d.x = x;
    d.y = y;
  }
}
