import { ArgumentError } from './errors';
import type { Graphics } from './Graphics';
import { EventDispatcher, type Event } from './events';
import { classNameOf, getPointerPosition, globalToLocal, registerClassName, takeFutureParent } from './internal';
import type { DisplayObjectContainer } from './Sprite';
import type { Box } from '../runtime/affine';
import type { ShapeJson } from '../runtime/shapeJson';
import { concatenatedAffine, containerSize, contentBounds, setContentSize } from './bounds';
import { applyAffine, invert } from '../runtime/affine';
import { Point } from './Point';
import { namedLimit } from './errorSink';
import type { Rectangle } from './Rectangle';
import { isStage, type ParentNode, type Stage } from './Stage';
import { movieLoaderInfo, type MovieLoaderInfo } from './movieInfo';
import { Transform } from './Transform';

/** Every flash.display.BlendMode value. */
const BLEND_MODES: ReadonlySet<string> = new Set([
  'normal', 'layer', 'multiply', 'screen', 'lighten', 'darken', 'difference', 'add', 'subtract', 'invert', 'alpha', 'erase', 'overlay', 'hardlight', 'shader',
]);

export class DisplayObject extends EventDispatcher {
  get x(): number {
    return this.#x;
  }
  set x(v: number) {
    this.#x = v;
  }
  #x: number = 0;
  get y(): number {
    return this.#y;
  }
  set y(v: number) {
    this.#y = v;
  }
  #y: number = 0;
  get scaleX(): number {
    return this.#scaleX;
  }
  set scaleX(v: number) {
    this.#scaleX = v;
  }
  #scaleX: number = 1;
  get scaleY(): number {
    return this.#scaleY;
  }
  set scaleY(v: number) {
    this.#scaleY = v;
  }
  #scaleY: number = 1;
  /**
   * The stored scale. The runtime draws, measures and hit-tests with these and never with scaleX and scaleY: a class
   * of the game may override those two (a component that reports width / startWidth as its scale), and the override
   * must not reach the matrix of the object.
   */
  get _scaleX(): number {
    return this.#scaleX;
  }
  get _scaleY(): number {
    return this.#scaleY;
  }
  /** Sets the stored scale without the scaleX and scaleY setters: a timeline placement writes the matrix itself. */
  _setScale(scaleX: number, scaleY: number): void {
    this.#scaleX = scaleX;
    this.#scaleY = scaleY;
  }
  /** Degrees. */
  get rotation(): number {
    return this.#rotation;
  }
  set rotation(v: number) {
    this.#rotation = v;
  }
  #rotation: number = 0;
  get visible(): boolean {
    return this.#visible;
  }
  set visible(v: boolean) {
    this.#visible = v;
  }
  #visible: boolean = true;
  get name(): string {
    return this.#name;
  }
  set name(v: string) {
    this.#name = v;
  }
  #name: string = '';

  /** Unscaled content size, set by the runtime from backend bounds. Not part of the AS3 surface. */
  get _intrinsicWidth(): number {
    return this.#_intrinsicWidth;
  }
  set _intrinsicWidth(v: number) {
    this.#_intrinsicWidth = v;
  }
  #_intrinsicWidth: number = 0;
  get _intrinsicHeight(): number {
    return this.#_intrinsicHeight;
  }
  set _intrinsicHeight(v: number) {
    this.#_intrinsicHeight = v;
  }
  #_intrinsicHeight: number = 0;
  /** Set by the runtime on shape symbols only: the bounds and the parsed Shape_JSON (read by getBounds and pixelsOverlap). */
  get _shapeBounds(): Box | null {
    return this.#_shapeBounds;
  }
  set _shapeBounds(v: Box | null) {
    this.#_shapeBounds = v;
  }
  #_shapeBounds: Box | null = null;
  get _shapeJson(): ShapeJson | null {
    return this.#_shapeJson;
  }
  set _shapeJson(v: ShapeJson | null) {
    this.#_shapeJson = v;
  }
  #_shapeJson: ShapeJson | null = null;
  /** Maintained by DisplayObjectContainer only. */
  get _parent(): ParentNode | null {
    return this.#_parent;
  }
  set _parent(v: ParentNode | null) {
    this.#_parent = v;
  }
  #_parent: ParentNode | null = null;

  /**
   * While a timeline child is being constructed: the clip it is created for and will be attached to (internal.ts,
   * withFutureParent). `root` and `stage` follow it when there is no parent yet, as they answer in a Flash
   * constructor of a timeline child. Null again once the child is built.
   */
  get _futureParent(): ParentNode | null {
    return this.#_futureParent;
  }
  set _futureParent(v: ParentNode | null) {
    this.#_futureParent = v;
  }
  #_futureParent: ParentNode | null = takeFutureParent() as ParentNode | null;

  /** Set by the Player on the root clip only. A clip is on the stage when its parent chain ends at such a root. */
  get _isStageRoot(): boolean {
    return this.#_isStageRoot;
  }
  set _isStageRoot(v: boolean) {
    this.#_isStageRoot = v;
  }
  #_isStageRoot: boolean = false;
  /** The Graphics of a Sprite or Shape, created on first use of graphics; the runtime reads it. */
  get _gfx(): Graphics | null {
    return this.#_gfx;
  }
  set _gfx(v: Graphics | null) {
    this.#_gfx = v;
  }
  #_gfx: Graphics | null = null;
  private get _alpha(): number {
    return this.#_alpha;
  }
  private set _alpha(v: number) {
    this.#_alpha = v;
  }
  #_alpha: number = 1;
  private get _filters(): object[] {
    return this.#_filters;
  }
  private set _filters(v: object[]) {
    this.#_filters = v;
  }
  #_filters: object[] = [];
  /** A copy of the stored list (Requirement 16.1, 16.4). Filters are stored, not drawn. */
  get filters(): object[] {
    return this._filters.slice();
  }
  set filters(v: object[]) {
    this._filters = Array.from(v ?? []);
    // Each filter class is named once; no filter class is drawn yet (Requirement 16.3).
    for (const f of this._filters) namedLimit(`filter-not-drawn:${classNameOf(f)}`, 'filters are stored and not drawn');
  }

  /**
   * How the object is mixed with what is below it: a flash.display.BlendMode value. A timeline placement sets it too.
   * The render backend draws multiply, screen and add; any other value but normal is drawn as normal and recorded as
   * the Named_Limit `blend-mode-as-normal:<mode>` (stageTree.ts). A value that is no blend mode is an ArgumentError
   * (#2008), as in the AS3 documentation.
   */
  get blendMode(): string {
    return this.#blendMode;
  }
  set blendMode(v: string) {
    const mode = String(v);
    if (!BLEND_MODES.has(mode)) throw new ArgumentError('Error #2008: Parameter blendMode must be one of the accepted values.', 2008);
    this.#blendMode = mode;
  }
  #blendMode: string = 'normal';

  /**
   * The object whose filled area clips this one; null for none. The mask itself is not drawn and takes no pointer
   * hit. An object masks one object at a time: given to a second, it leaves the first. The pointer still hits the
   * masked object outside the mask (Flash clips the hit region too).
   */
  get mask(): DisplayObject | null {
    return this.#mask;
  }
  set mask(v: DisplayObject | null) {
    const next = v ?? null;
    if (next === this.#mask) return;
    if (this.#mask !== null) this.#mask.#maskOwner = null;
    if (next !== null) {
      if (next.#maskOwner !== null) next.#maskOwner.#mask = null;
      next.#maskOwner = this;
    }
    this.#mask = next;
  }
  #mask: DisplayObject | null = null;
  /** The object this one masks, or null. Read by the Player: a mask is left out of the hit view. */
  get _maskOwner(): DisplayObject | null {
    return this.#maskOwner;
  }
  #maskOwner: DisplayObject | null = null;

  get alpha(): number {
    return this._alpha;
  }
  set alpha(v: number) {
    // NaN has no sensible clamp; keep the previous value.
    if (Number.isNaN(v)) return;
    this._alpha = Math.min(1, Math.max(0, v));
  }

  /** True for a Sprite or MovieClip: its size comes from its content, not from an intrinsic size. */
  private sizedByContent(): boolean {
    return this._shapeBounds !== null || (this._intrinsicWidth === 0 && this._intrinsicHeight === 0 && '_children' in this);
  }

  /** A container gives the width of its transformed content box in the parent's space (rotation included). */
  get width(): number {
    if (this.sizedByContent()) return containerSize(this).width;
    return this._intrinsicWidth * Math.abs(this._scaleX);
  }
  set width(v: number) {
    if (this.sizedByContent()) {
      setContentSize(this, 'w', v);
      return;
    }
    if (this._intrinsicWidth > 0 && Number.isFinite(v)) this.scaleX = v / this._intrinsicWidth;
  }

  get height(): number {
    if (this.sizedByContent()) return containerSize(this).height;
    return this._intrinsicHeight * Math.abs(this._scaleY);
  }
  set height(v: number) {
    if (this.sizedByContent()) {
      setContentSize(this, 'h', v);
      return;
    }
    if (this._intrinsicHeight > 0 && Number.isFinite(v)) this.scaleY = v / this._intrinsicHeight;
  }

  /**
   * Delivers at the target (eventPhase 2) and, when the event bubbles, to each ancestor in turn
   * (eventPhase 3, currentTarget set). The target stays this object. The ancestor chain is
   * taken before delivery starts, so listeners that re-parent objects do not change it.
   */
  override dispatchEvent(e: Event): void {
    e.target = this;
    e.eventPhase = 2;
    e.currentTarget = this;
    const ancestors: ParentNode[] = [];
    if (e.bubbles) for (let p = this._parent; p !== null; p = p._parent) ancestors.push(p);
    this._deliver(e);
    for (const p of ancestors) {
      e.eventPhase = 3;
      e.currentTarget = p;
      p._deliver(e);
    }
  }
  /** True when the parent chain (this object included) reaches the Stage_Object or a root marked by the Player. */
  _onStage(): boolean {
    for (let p: DisplayObject | ParentNode | null = this; p !== null; p = p._parent) {
      if (isStage(p) || p._isStageRoot) return true;
    }
    return false;
  }
  /**
   * The content bounds in the space of 	argetCoordinateSpace (this object when null or omitted). Empty content gives the
   * rectangle (0, 0, 0, 0).
   */
  getBounds(targetCoordinateSpace: DisplayObject | Stage | null = null): Rectangle {
    return contentBounds(this, targetCoordinateSpace);
  }
  /**
   * True when the bounding boxes of the two objects overlap, both taken in stage coordinates (the box of getBounds,
   * carried through each object's own transform and parent chain). An object without content has no box and hits
   * nothing. The shapes are not compared, only the boxes, as in Flash.
   */
  hitTestObject(obj: DisplayObject): boolean {
    if (obj === null || obj === undefined) throw new TypeError('Error #2007: Parameter obj must be non-null.');
    const a = this._stageBox();
    const b = obj._stageBox();
    if (a === null || b === null) return false;
    return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  }
  /**
   * True when the point, in stage coordinates, is inside the bounding box of the object (the box of hitTestObject).
   * With `shapeFlag` true Flash tests the drawn shape; here the box is still what is tested, and the Named_Limit
   * `hitTestPoint-shapeFlag-box` records it.
   */
  hitTestPoint(x: number, y: number, shapeFlag = false): boolean {
    if (shapeFlag) namedLimit('hitTestPoint-shapeFlag-box', 'hitTestPoint with shapeFlag true tests the bounding box, not the drawn shape');
    const box = this._stageBox();
    if (box === null) return false;
    const px = Number(x);
    const py = Number(y);
    return px >= box[0] && px < box[2] && py >= box[1] && py < box[3];
  }
  /** Internal: the content box in stage coordinates as [left, top, right, bottom]; null without content. */
  _stageBox(): [number, number, number, number] | null {
    const own = contentBounds(this, null);
    if (own.width === 0 && own.height === 0) return null;
    const m = concatenatedAffine(this);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [x, y] of [[own.x, own.y], [own.x + own.width, own.y], [own.x, own.y + own.height], [own.x + own.width, own.y + own.height]] as const) {
      const [gx, gy] = applyAffine(m, x, y);
      xs.push(gx);
      ys.push(gy);
    }
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  /**
   * A drawing hint in Flash (keep the object as a bitmap between frames). It is stored and read back; drawing here
   * does not change with it.
   */
  get cacheAsBitmap(): boolean {
    return this.#cacheAsBitmap;
  }
  set cacheAsBitmap(v: boolean) {
    this.#cacheAsBitmap = Boolean(v);
  }
  #cacheAsBitmap = false;
  /** Maps a point in this object's coordinate space to stage coordinates, through this object and its parent chain. */
  localToGlobal(point: Point): Point {
    const [x, y] = applyAffine(concatenatedAffine(this), Number(point.x), Number(point.y));
    return new Point(x, y);
  }
  /**
   * Maps a point in stage coordinates to this object's coordinate space. Gives (0, 0) when a scale on the parent
   * chain is 0, since the mapping has no inverse (the same choice as mouseX and mouseY).
   */
  globalToLocal(point: Point): Point {
    const into = invert(concatenatedAffine(this));
    if (into === null) return new Point(0, 0);
    const [x, y] = applyAffine(into, Number(point.x), Number(point.y));
    return new Point(x, y);
  }
  /** Pointer x in this object's coordinate space; 0 when a scale on the parent chain is 0. */
  get mouseX(): number {
    const p = getPointerPosition();
    return globalToLocal(this, p.x, p.y).x;
  }
  /** Pointer y in this object's coordinate space; 0 when a scale on the parent chain is 0. */
  get mouseY(): number {
    const p = getPointerPosition();
    return globalToLocal(this, p.x, p.y).y;
  }
  /** The Stage_Object when this object is on the stage (itself excluded unless it is the Stage), else null. */
  get stage(): Stage | null {
    for (let p: DisplayObject | ParentNode | null = this; p !== null; p = isStage(p) ? null : (p._parent ?? p._futureParent)) if (isStage(p)) return p;
    return null;
  }
  get parent(): ParentNode | null {
    return this._parent;
  }
  /**
   * `flash.display.DisplayObject.root`: the root clip of the movie when this object is on its display list (the
   * root clip gives itself), else null. An object that hangs on the Stage_Object outside the root clip gives null
   * here, where Flash gives the Stage.
   */
  get root(): DisplayObject | null {
    for (let p: DisplayObject | ParentNode | null = this; p !== null; p = p._parent ?? p._futureParent) {
      if (isStage(p)) return null;
      if (p._isStageRoot) return p;
    }
    return null;
  }
  private get _transform(): Transform | null {
    return this.#_transform;
  }
  private set _transform(v: Transform | null) {
    this.#_transform = v;
  }
  #_transform: Transform | null = null;
  /**
   * `transform` (Transform.ts): made on first use and kept. It is the root's transform, with a
   * PerspectiveProjection from the start, when this object is the root clip at that first use.
   */
  get transform(): Transform {
    this._transform ??= new Transform(this._isStageRoot, this);
    return this._transform;
  }
  /** `loaderInfo`: the one of the movie (movieInfo.ts), for every display object. */
  get loaderInfo(): MovieLoaderInfo {
    return movieLoaderInfo;
  }
  /** `[object ClassName]` from the class-name registration (Requirement 28.1). */
  toString(): string {
    return `[object ${classNameOf(this)}]`;
  }
}

registerClassName(DisplayObject, 'DisplayObject');
