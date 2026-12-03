import type { DisplayObject } from './DisplayObject';
import { InteractiveObject } from './InteractiveObject';
import type { DisplayListEntry } from '../runtime/scene';
import {
  addChildAtTo,
  addChildTo,
  announceAdded,
  announceRemoved,
  containsOf,
  getChildAtOf,
  getChildByNameOf,
  getChildIndexOf,
  removeChildFrom,
} from './containerOps';
import { startDragOf, stopDragAll } from './drag';
import { ArgumentError } from './errors';
import { Event } from './events';
import { Graphics } from './Graphics';
import {
  attachChild,
  defaultInstanceName,
  detachChild,
  registerClassName,
  stepTops,
  takeConstructionContext,
  takeInstanceNumber,
  clipsPreOrder,
  withFutureParent,
  type ClipScripts,
  type ConstructionContext,
} from './internal';
import type { ParentNode } from './Stage';

export class DisplayObjectContainer extends InteractiveObject {
  get _children(): DisplayObject[] {
    return this.#_children;
  }
  set _children(v: DisplayObject[]) {
    this.#_children = v;
  }
  #_children: DisplayObject[] = [];
  get mouseChildren(): boolean {
    return this.#mouseChildren;
  }
  set mouseChildren(v: boolean) {
    this.#mouseChildren = v;
  }
  #mouseChildren: boolean = true;
  /** Kept and read back; the tab key does not move the focus. */
  get tabChildren(): boolean {
    return this.#tabChildren;
  }
  set tabChildren(v: boolean) {
    this.#tabChildren = v;
  }
  #tabChildren: boolean = true;

  get numChildren(): number {
    return this._children.length;
  }

  /** Appends at the highest index; a child already on another list is moved. */
  addChild<T extends DisplayObject>(child: T): T {
    return addChildTo(this, child);
  }
  removeChild<T extends DisplayObject>(child: T): T {
    return removeChildFrom(this, child, () => new Error('removeChild: the object is not a child of this container'));
  }
  /** Throws RangeError when the index is out of range, as AS3 does. */
  getChildAt(index: number): DisplayObject {
    return getChildAtOf(this, index);
  }
  /** Direct children only; first match in index order, or null. */
  getChildByName(name: string): DisplayObject | null {
    return getChildByNameOf(this, name);
  }
  /**
   * Puts the child at `index` (0 is the back). RangeError when the index is out of range. A child of this container
   * only changes place, with no event.
   */
  addChildAt<T extends DisplayObject>(child: T, index: number): T {
    return addChildAtTo(this, child, index);
  }
  /** Removes and returns the child at `index`. RangeError when the index is out of range. */
  removeChildAt(index: number): DisplayObject {
    return this.removeChild(getChildAtOf(this, index));
  }
  /**
   * Removes the children from `beginIndex` to `endIndex`, both included; all of them with no arguments. RangeError
   * when an index is out of range. An end past the last child means the last child.
   */
  removeChildren(beginIndex = 0, endIndex = 0x7fffffff): void {
    const count = this._children.length;
    const end = endIndex === 0x7fffffff ? count - 1 : endIndex;
    if (count === 0 && beginIndex === 0 && end < 0) return;
    if (!Number.isInteger(beginIndex) || !Number.isInteger(end) || beginIndex < 0 || end >= count || beginIndex > end + 1) {
      throw new RangeError(`removeChildren: ${beginIndex} to ${endIndex} is out of range`);
    }
    // A copy first: a `removed` listener may change the list.
    for (const child of this._children.slice(beginIndex, end + 1)) if (child._parent === this) this.removeChild(child);
  }
  /** The index of a direct child. ArgumentError for an object that is not one. */
  getChildIndex(child: DisplayObject): number {
    return getChildIndexOf(this, child, () => new ArgumentError('Error #2025: The supplied DisplayObject must be a child of the caller.', 2025));
  }
  /** Moves a child to `index`; the others close the gap. ArgumentError for a non-child, RangeError for a bad index. */
  setChildIndex(child: DisplayObject, index: number): void {
    const from = this.getChildIndex(child);
    if (!Number.isInteger(index) || index < 0 || index >= this._children.length) throw new RangeError(`setChildIndex: index ${index} is out of range`);
    this._children.splice(from, 1);
    this._children.splice(index, 0, child);
  }
  /** Exchanges the places of two children. ArgumentError when one is not a child. */
  swapChildren(child1: DisplayObject, child2: DisplayObject): void {
    this.swapChildrenAt(this.getChildIndex(child1), this.getChildIndex(child2));
  }
  /** Exchanges the children at two indices. RangeError when one is out of range. */
  swapChildrenAt(index1: number, index2: number): void {
    const a = getChildAtOf(this, index1);
    const b = getChildAtOf(this, index2);
    this._children[index1] = b;
    this._children[index2] = a;
  }
  /** True for this container itself and for every object below it, at any depth. */
  contains(child: DisplayObject | null): boolean {
    return containsOf(this, child);
  }
}
/** A child created from the timeline and the display-list entry it was created from. */
export interface TimelineChild {
  child: DisplayObject;
  entry: DisplayListEntry;
}

/**
 * A Sprite has one frame. When the Player (or a script `new Cls()`, D39) supplies a ConstructionContext, this
 * constructor consumes it, as Ruffle's Sprite constructor does (`super(); this.constructChildren();`), and builds and
 * binds the frame-1 children before any derived field initialiser or constructor statement runs (Requirement 24,
 * D24). MovieClip inherits that and adds the timeline on top: it reads `_ctx` and never takes the context again, so a
 * context is consumed once per instance and frame 1 is built once.
 *
 * The timeline child bookkeeping lives here, not in MovieClip, because a MovieClip's own field initialisers have not
 * run while this constructor is running.
 */
export class Sprite extends DisplayObjectContainer {
  /** Stored only: there is no cursor. */
  get buttonMode(): boolean {
    return this.#buttonMode;
  }
  set buttonMode(v: boolean) {
    this.#buttonMode = v;
  }
  #buttonMode: boolean = false;
  get useHandCursor(): boolean {
    return this.#useHandCursor;
  }
  set useHandCursor(v: boolean) {
    this.#useHandCursor = v;
  }
  #useHandCursor: boolean = true;
  get graphics(): Graphics {
    return (this._gfx ??= new Graphics());
  }
  /**
   * Another sprite whose shape is the hit region of this one. While it is set, the pointer hits this sprite where the
   * hit area has a shape, and nowhere else: this sprite's own content and children take no hit. The hit area need not
   * be visible or a child of this sprite; its own mouseEnabled is not looked at.
   */
  get hitArea(): Sprite | null {
    return this.#hitArea;
  }
  set hitArea(v: Sprite | null) {
    this.#hitArea = v ?? null;
  }
  /** Read by the hit view (runtime/stageTree.ts), which must not meet a hitArea a class of the game overrides. */
  get _hitArea(): Sprite | null {
    return this.#hitArea;
  }
  #hitArea: Sprite | null = null;
  /**
   * The sprite follows the pointer until stopDrag or until another sprite starts a drag. `bounds` (a Rectangle in the
   * parent's coordinates) limits where the registration point may go. The position changes on pointer moves.
   */
  startDrag(lockCenter: boolean = false, bounds: { x: number; y: number; width: number; height: number } | null = null): void {
    startDragOf(this, Boolean(lockCenter), bounds ?? null);
  }
  /** Ends the drag in progress, as in Flash whichever sprite started it. */
  stopDrag(): void {
    stopDragAll();
  }
  /** The context this instance was built from; null for a Sprite made by plain script. */
  get _ctx(): ConstructionContext | null {
    return this.#_ctx;
  }
  #_ctx: ConstructionContext | null;
  /** False until frame 1 has been built or rendered; later renders announce `added` / `removed`. */
  get _rendered(): boolean {
    return this.#_rendered;
  }
  set _rendered(v: boolean) {
    this.#_rendered = v;
  }
  #_rendered: boolean = false;
  /** Children created from the timeline, by depth. Children added by script are not in here. */
  get _timelineChildren(): Map<number, TimelineChild> {
    return this.#_timelineChildren;
  }
  #_timelineChildren: Map<number, TimelineChild> = new Map<number, TimelineChild>();

  constructor() {
    super();
    // Read once, at construction (the active context is consumed). With none active, the Player's hooks may find
    // the symbol of `new.target` or of its nearest registered ancestor (D39); otherwise this is an empty Sprite.
    this.#_ctx = takeConstructionContext(new.target);
    const ctx = this._ctx;
    // Default_Instance_Name (Requirement 28.2, D35): taken before the Construction_Bind creates the children, so the
    // numbering is depth-first. The root consumes a number and the Player then names it root1; a named placement takes
    // none. A script-created object (no context) takes the next number too (Requirement 28.3, NOT VERIFIED).
    if (ctx === null || ctx.rootParent || !ctx.named) {
      const name = defaultInstanceName(takeInstanceNumber());
      if (!ctx?.rootParent) this.name = name;
    }
    if (ctx !== null) {
      ctx.instance = this;
      // The root is built with the Stage_Object as parent, so `stage` works inside its constructor.
      if (ctx.rootParent) this._parent = ctx.rootParent;
      // Registers the node, sets the root state and calls `_buildFrameOne`.
      ctx.hooks.constructFrameOne(this);
    }
  }

  /** Creates, attaches and binds the children of frame 1, silently. Called once, by the `constructFrameOne` hook. */
  _buildFrameOne(): void {
    const ctx = this._ctx;
    if (ctx === null) return;
    this._rendered = true;
    for (const entry of ctx.symbol.frames[0] ?? []) this._addTimelineChild(entry, false);
  }

  // ---- internal API (called through shim/internal.ts) ----

  /**
   * Internal: true from the moment the timeline creates this clip (as a child, or below a created child) until its
   * frame-1 script is queued. The first build queues every clip itself and clears it; later the frame step (phase D)
   * or the goto that created the clip queues it, after the script of the clip that holds it.
   */
  get _frameOnePending(): boolean {
    return this.#_frameOnePending;
  }
  set _frameOnePending(v: boolean) {
    this.#_frameOnePending = v;
  }
  #_frameOnePending: boolean = false;

  /** Moves a clip one frame on. A Sprite has one frame and never advances. Returns whether the frame changed. */
  _advance(): boolean {
    return false;
  }

  /** Phase C: creates and announces children whose addition a backward move deferred. A Sprite has none. */
  _flushAdds(): void {}

  /** Queues this clip's frame script for the current frame. A Sprite has no frame scripts: queues nothing. */
  _enqueueFrameScript(): ClipScripts | null {
    return null;
  }

  /**
   * One tick over this clip and the clips below it, in the phases of design section 8 (G5):
   * A advance (children first), B enterFrame (children first), C frameConstructed (children first),
   * D frame scripts (root first, only clips whose frame changed). exitFrame (E) is a separate
   * children-first pass run by the Player (internal.exitFrame).
   * The clips are a snapshot taken before the tick, so clips created during it are not stepped. Sprites take part in
   * B, C and E like MovieClips (Flash dispatches these events on every display object); only MovieClips advance and
   * run frame scripts.
   * Backward moves remove in A and add (`added`) in C, before `frameConstructed`.
   */
  _step(): void {
    stepTops([this]);
  }

  /** Dispatches EXIT_FRAME to this clip only. The runtime walks the tree (see internal.exitFrame). */
  _exitFrame(): void {
    this.dispatchEvent(new Event(Event.EXIT_FRAME));
  }

  /** Position that keeps timeline children in ascending depth order. */
  _indexForDepth(depth: number): number {
    let index = 0;
    for (let i = 0; i < this._children.length; i++) {
      const tl = this._timelineChildren.get(this._depthOf(this._children[i]!) ?? -1);
      if (tl !== undefined && tl.entry.depth < depth) index = i + 1;
    }
    return index;
  }

  _depthOf(child: DisplayObject): number | undefined {
    for (const [depth, tl] of this._timelineChildren) if (tl.child === child) return depth;
    return undefined;
  }

  _removeTimelineChild(depth: number, tl: TimelineChild, events: boolean): void {
    this._timelineChildren.delete(depth);
    this._unexpose(tl.entry.name, tl.child);
    if (events) announceRemoved(tl.child);
    if (detachChild(this, tl.child)) this._ctx?.hooks.childDetached(this, tl.child);
  }

  _addTimelineChild(entry: DisplayListEntry, events: boolean): void {
    const ctx = this._ctx;
    if (ctx === null) return;
    // The child's constructor may ask for root or stage: it is created for this clip (withFutureParent).
    const child = withFutureParent(this, () => ctx.hooks.createChild(entry));
    child._futureParent = null;
    ctx.hooks.entryUpdated?.(child, entry);
    ctx.hooks.applyMatrix(child, entry.matrix);
    ctx.hooks.applyColorTransform(child, entry.colorTransform);
    const index = this._indexForDepth(entry.depth);
    attachChild(this, child, index);
    this._timelineChildren.set(entry.depth, { child, entry });
    ctx.hooks.childAttached(this, child, index);
    this._expose(entry.name, child, true);
    // Every clip in what was just created owes its frame-1 script (see `_frameOnePending`).
    if (child instanceof Sprite) for (const clip of clipsPreOrder(child)) clip._frameOnePending = true;
    if (events) announceAdded(child);
  }

  _expose(name: string, child: DisplayObject, keepDefault = false): void {
    // An unnamed placement keeps its Default_Instance_Name (Requirement 28.2); a rename to '' clears the name.
    if (name !== '' || !keepDefault) child.name = name;
    if (name === '') return;
    try {
      Reflect.set(this, name, child);
    } catch {
      // A property that cannot be set stays unset.
    }
  }

  _unexpose(name: string, child: DisplayObject): void {
    if (name === '') return;
    try {
      if (Reflect.get(this, name) === child) Reflect.deleteProperty(this, name);
    } catch {
      // Nothing to remove.
    }
  }
}

registerClassName(DisplayObjectContainer, 'DisplayObjectContainer');
registerClassName(Sprite, 'Sprite');
export { announceAdded, announceRemoved };
