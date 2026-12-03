// Internal API used by the runtime. Not re-exported from index.ts; translated code never sees it.
import { broadcast, clearRenderRequest, renderIsRequested } from '../runtime/broadcast';
import type { DisplayListEntry, SpriteSymbol } from '../runtime/scene';
import type { DisplayObject } from './DisplayObject';
import { Event } from './events';
import type { MovieClip } from './MovieClip';
import type { SimpleButton } from './SimpleButton';
import type { DisplayObjectContainer, Sprite } from './Sprite';
import { isStage, type ParentNode, type Stage } from './Stage';

/** What a clip needs from the runtime to build and update its timeline children. */
export interface ClipHooks {
  /** Creates the display object (and backend node) for an entry. Does not attach it. */
  createChild(entry: DisplayListEntry): DisplayObject;
  /** Called after a child has been inserted at `index` in the parent's child list. */
  childAttached(parent: DisplayObjectContainer, child: DisplayObject, index: number): void;
  /** Called after a child has been removed from the parent; the runtime destroys its node. */
  childDetached(parent: DisplayObjectContainer, child: DisplayObject): void;
  applyMatrix(child: DisplayObject, matrix: DisplayListEntry['matrix']): void;
  applyColorTransform(child: DisplayObject, ct: DisplayListEntry['colorTransform']): void;
  /**
   * The display-list entry that now describes a timeline child: called when the child is created and on every render of
   * a retained child. Supports the Player's clip groups (Scene_JSON `clipDepth`). Optional: a runtime without clip
   * groups can leave it out.
   */
  entryUpdated?(child: DisplayObject, entry: DisplayListEntry): void;
  /**
   * Called once by the Sprite constructor (which MovieClip inherits), as soon as the instance exists (Requirement 24,
   * D24): register the backend node, set the root state, then call buildFrameOne(sprite) so that the named children
   * are bound before any derived field initialiser or constructor statement runs.
   */
  constructFrameOne(sprite: Sprite): void;
}

/** Frame-script queue, as seen by a clip. ScriptQueue satisfies it. */
export interface ClipScripts {
  enqueue(host: MovieClip, frame: number): void;
  drain(): void;
}

/**
 * Goto_Extra_Cycle support (design section 8, G7). Supplied by the Player only; clips built
 * without a Player have no cycle and keep the plain goto behaviour.
 */
export interface ClipCycle {
  /** True while a frame step, the initial build or another cycle is on the call stack. */
  readonly busy: boolean;
  /** frameConstructed, queued frame scripts, exitFrame over the whole stage tree. */
  runGotoCycle(): void;
}

export interface ConstructionContext {
  symbol: SpriteSymbol;
  symbolId: number;
  scripts: ClipScripts;
  hooks: ClipHooks;
  cycle?: ClipCycle;
  /** The Stage_Object, set by the Player for the root clip only; the Sprite constructor adopts it as its parent. */
  rootParent?: Stage;
  /** The placement had an instance name (Requirement 28.2): the clip then takes no Default_Instance_Name. */
  named: boolean;
  /** Set by the Sprite constructor as soon as the instance exists; read by the Player after a throw (21.3). */
  instance: Sprite | null;
}

/** Context for a MovieClip built by script (
ew Cls()), found from the constructor chain; null when none. */
export type ContextForConstructor = (newTarget: Function) => ConstructionContext | null;

let contextForConstructor: ContextForConstructor | null = null;

/** Installed by the Player when it is constructed (one movie per Player, D39); null removes it. */
export function setContextForConstructor(provider: ContextForConstructor | null): void {
  contextForConstructor = provider;
}

/**
 * The context a MovieClip constructor consumes: the active one (taken, so that a 
ew Cls() from script in a
 * constructor body does not see it), else the one the Player finds for 
ewTarget, else null.
 */
export function takeConstructionContext(newTarget: Function): ConstructionContext | null {
  const active = current;
  if (active !== null) {
    current = null;
    return active;
  }
  return contextForConstructor === null ? null : contextForConstructor(newTarget);
}

let current: ConstructionContext | null = null;

/** The context a MovieClip constructor running right now should read, or null. */
export function currentConstructionContext(): ConstructionContext | null {
  return current;
}

/** Runs `fn` with `ctx` visible to MovieClip constructors. Restores the previous context on exit. */
export function withConstructionContext<T>(ctx: ConstructionContext, fn: () => T): T {
  const previous = current;
  current = ctx;
  try {
    return fn();
  } finally {
    current = previous;
  }
}

/** What the Player runs inside the `SimpleButton` constructor of a button placement: builds the four states from the symbol. */
export type ButtonBuilder = (button: SimpleButton) => void;

let currentButtonBuilder: ButtonBuilder | null = null;

/** Runs `fn` with `build` visible to the next `SimpleButton` constructor, which takes it (a nested `new` sees none). */
export function withButtonBuilder<T>(build: ButtonBuilder, fn: () => T): T {
  const previous = currentButtonBuilder;
  currentButtonBuilder = build;
  try {
    return fn();
  } finally {
    currentButtonBuilder = previous;
  }
}

/** The builder the running `SimpleButton` constructor consumes, or null for a button made by script. */
export function takeButtonBuilder(): ButtonBuilder | null {
  const b = currentButtonBuilder;
  currentButtonBuilder = null;
  return b;
}

/**
 * The Instance_Counter (Requirement 28.2, D35): one number sequence per movie, starting at 0. Reset by the Player
 * constructor, taken by a clip, a shape or a script-created display object that has no instance name.
 */
let instanceCounter = 0;

export function resetInstanceCounter(): void {
  instanceCounter = 0;
}

export function takeInstanceNumber(): number {
  return instanceCounter++;
}

/** Default_Instance_Name for a number from takeInstanceNumber. */
export function defaultInstanceName(n: number): string {
  return `instance${n}`;
}

let defaultNamesSuppressed = 0;

/**
 * Runs `fn` so that a Shape constructed inside it takes no number. The Player uses it for ShapeObject, whose number
 * it takes itself, and only for a placement without a name.
 */
export function withoutDefaultName<T>(fn: () => T): T {
  defaultNamesSuppressed++;
  try {
    return fn();
  } finally {
    defaultNamesSuppressed--;
  }
}

/** True while withoutDefaultName is on the stack. */
export function defaultNamesAreSuppressed(): boolean {
  return defaultNamesSuppressed > 0;
}

/** Inserts `child` at `index` (clamped) in `parent`'s child list, detaching it from any other parent first. */
export function attachChild(parent: DisplayObjectContainer, child: DisplayObject, index?: number): void {
  for (let p: DisplayObject | ParentNode | null = parent; p !== null; p = p._parent) {
    if (p === child) throw new Error('attachChild: a display object cannot contain itself or an ancestor');
  }
  const old = child._parent;
  if (old !== null && 'removeChild' in old) old.removeChild(child);
  const i = index === undefined ? parent._children.length : Math.max(0, Math.min(index, parent._children.length));
  parent._children.splice(i, 0, child);
  child._parent = parent;
}

/** Removes `child` from `parent` if it is still a child. Returns whether it was removed. */
export function detachChild(parent: DisplayObjectContainer, child: DisplayObject): boolean {
  if (child._parent !== parent) return false;
  // No events here: the timeline decides when `removed` fires (design section 8, G6).
  const i = parent._children.indexOf(child);
  if (i >= 0) parent._children.splice(i, 1);
  child._parent = null;
  return true;
}

// The class-name registration lives in classNames.ts (Stage.ts needs it and internal.ts imports Stage.ts).
export { classNameOf, registerClassName } from './classNames';
// The Caught_Error sink lives in errorSink.ts (events.ts needs it and must not import this file).
export { namedLimit, reportCaughtError, setCaughtErrorSink, takeNamedLimits } from './errorSink';
// The pointer position lives in pointerState.ts (Stage.ts needs it and internal.ts imports Stage.ts).
export { getPointerPosition, setPointerPosition } from './pointerState';
// The drag of Sprite.startDrag lives in drag.ts; the Player moves the dragged sprite after a pointer move.
export { stopDragAll, updateDrag } from './drag';
/**
 * Maps a stage point into the local space of `obj` through its parent chain (the inverse of
 * p' = T + R * S * local at each level, topmost ancestor first). Returns (0, 0) when any scale on the
 * chain is 0, since the mapping has no inverse.
 */
export function globalToLocal(obj: DisplayObject, x: number, y: number): { x: number; y: number } {
  const chain: DisplayObject[] = [];
  for (let p: DisplayObject | ParentNode | null = obj; p !== null && !isStage(p); p = p._parent) chain.push(p);
  let px = x;
  let py = y;
  for (let i = chain.length - 1; i >= 0; i--) {
    const n = chain[i]!;
    if (n._scaleX === 0 || n._scaleY === 0) return { x: 0, y: 0 };
    const rad = (n.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = px - n.x;
    const dy = py - n.y;
    px = (cos * dx + sin * dy) / n._scaleX;
    py = (-sin * dx + cos * dy) / n._scaleY;
  }
  return { x: px, y: py };
}

/**
 * Makes stage the parent of 
oot and its only child. Used by the Player and by tests; the root must not
 * already have another parent.
 */
export function attachRoot(stage: Stage, root: Sprite): void {
  root._parent = stage;
  stage._children = [root];
}

/** Builds the frame-1 children of sprite: what a constructFrameOne hook calls once the node is registered. */
export function buildFrameOne(sprite: Sprite): void {
  sprite._buildFrameOne();
}

/** Renders the clip's current frame into its children. */
export function renderFrame(mc: MovieClip): void {
  mc._renderFrame();
}

function isClipLike(o: DisplayObject): boolean {
  return typeof (o as Partial<Sprite>)._exitFrame === 'function';
}

/** Snapshot of every Sprite or MovieClip under `root` (root included), parents before children, display order. */
export function clipsPreOrder(root: Sprite): Sprite[] {
  const out: Sprite[] = [];
  const walk = (o: DisplayObject): void => {
    if (!isClipLike(o)) return;
    out.push(o as Sprite);
    for (const c of [...(o as Sprite)._children]) walk(c);
  };
  walk(root);
  return out;
}

/** Snapshot of every Sprite or MovieClip under `root` (root included), children first in display order, root last. */
export function clipsPostOrder(root: Sprite): Sprite[] {
  const out: Sprite[] = [];
  const walk = (o: DisplayObject): void => {
    if (!isClipLike(o)) return;
    for (const c of [...(o as Sprite)._children]) walk(c);
    out.push(o as Sprite);
  };
  walk(root);
  return out;
}

/**
 * Queues the frame-1 script of every clip below `holder` that the timeline created and that has not run it yet,
 * parents before children. Called by a goto after it has queued the holder's own script.
 */
export function enqueuePendingBelow(holder: Sprite): void {
  for (const clip of clipsPreOrder(holder)) {
    if (clip === holder || !clip._frameOnePending) continue;
    clip._frameOnePending = false;
    clip._enqueueFrameScript();
  }
}

/** True when `o` is `root` or still a descendant of it. */
export function isAttachedTo(o: DisplayObject, root: DisplayObject): boolean {
  for (let p: DisplayObject | ParentNode | null = o; p !== null; p = p._parent) if (p === root) return true;
  return false;
}


/**
 * EXIT_FRAME pass (phase E): one `exitFrame` to every registered listener, in registration order (Broadcast_Event,
 * as3-coverage Requirement 7.9). The argument is kept for callers that pass the root; the order no longer depends on it.
 */
export function exitFrame(_root?: Sprite): void {
  broadcast(Event.EXIT_FRAME, () => new Event(Event.EXIT_FRAME));
}

/**
 * RENDER pass: when `stage.invalidate()` was called since the last one, one `render` event per registered listener,
 * before the display list is drawn. A call to `invalidate()` from a `render` listener is dropped, as in Flash. The
 * Player calls this before it synchronises the display list.
 */
export function renderPass(): void {
  if (!renderIsRequested()) return;
  try {
    broadcast(Event.RENDER, () => new Event(Event.RENDER));
  } finally {
    clearRenderRequest();
  }
}

/** FRAME_CONSTRUCTED pass (Goto_Extra_Cycle, design G7): one `frameConstructed` per registered listener. */
export function frameConstructed(_root?: Sprite): void {
  broadcast(Event.FRAME_CONSTRUCTED, () => new Event(Event.FRAME_CONSTRUCTED));
}

/**
 * One frame step over the tops (the root and the Stage children), phases A to D of design "Player tick":
 * A advance, post-order per top; B broadcast `enterFrame`; C flush adds per top, broadcast `frameConstructed`;
 * D frame scripts, pre-order per top, root top first. Phase E (`exitFrame`) is `exitFrame()`, run by the Player.
 * The clip lists of A to C are snapshots taken before the step, so clips created during it are not advanced. D walks
 * the tree as it is then: a clip the timeline created in this step runs its frame-1 script here, after its parent's.
 */
export function stepTops(tops: readonly Sprite[]): void {
  const posts = tops.map((t) => clipsPostOrder(t));
  const changed = new Set<Sprite>();
  // A. advance, children first (a child's `removed` bubbles while the parent is still on its old frame)
  tops.forEach((top, i) => {
    for (const clip of posts[i]!) if (isAttachedTo(clip, top) && clip._advance()) changed.add(clip);
  });
  // B. enterFrame
  broadcast(Event.ENTER_FRAME, () => new Event(Event.ENTER_FRAME));
  // C. added for children created by backward moves, then frameConstructed
  tops.forEach((top, i) => {
    for (const clip of posts[i]!) if (isAttachedTo(clip, top)) clip._flushAdds();
  });
  broadcast(Event.FRAME_CONSTRUCTED, () => new Event(Event.FRAME_CONSTRUCTED));
  // D. frame scripts, root first, only clips whose frame changed
  let queuedOn: ClipScripts | null = null;
  for (const top of tops) {
    for (const clip of clipsPreOrder(top)) {
      if (!changed.has(clip) && !clip._frameOnePending) continue;
      clip._frameOnePending = false;
      queuedOn = clip._enqueueFrameScript() ?? queuedOn;
    }
  }
  (queuedOn as ClipScripts | null)?.drain();
}

/** Advances one tick for `mc` and every clip below it. */
export function step(mc: Sprite): void {
  stepTops([mc]);
}

let futureParent: object | null = null;

/**
 * The parent a timeline child is being created for. Flash places a timeline child before its constructor runs, so
 * `root` and `stage` already answer there; here the child is attached after it is built. The parent clip sets itself
 * for the time of the creation, and the display object under construction takes it once (so that what the child's
 * own constructor creates does not see it).
 */
export function withFutureParent<T>(parent: object, fn: () => T): T {
  const previous = futureParent;
  futureParent = parent;
  try {
    return fn();
  } finally {
    futureParent = previous;
  }
}

/** Taken by the DisplayObject constructor; null outside the creation of a timeline child. */
export function takeFutureParent(): object | null {
  const p = futureParent;
  futureParent = null;
  return p;
}
