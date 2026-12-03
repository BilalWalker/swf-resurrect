import type { DisplayObject } from '../shim/DisplayObject';
import { Shape } from '../shim/Shape';
import { SimpleButton } from '../shim/SimpleButton';
import { TextField } from '../shim/TextField';
import { LoadedImage } from '../shim/Loader';
import { Bitmap } from '../shim/Bitmap';
import type { DisplayObjectContainer } from '../shim/Sprite';
import { isStage, type Stage } from '../shim/Stage';
import type { DrawnBlendMode, NodeHandle, RenderBackend, ShapeBounds, TextDraw } from './backend';
import type { HitArea, HitNode, OutlinePath, ShapeOutline } from './hitTest';
import { flatten, type Ring } from './overlap';
import { namedLimit } from '../shim/errorSink';
import { planGraphics } from './graphicsPlan';
import type { Matrix6 } from './scene';
import type { ShapeJson } from './shapeJson';

/** Leaf display object for a shape symbol. Carries its bounds for hit testing. */
export class ShapeObject extends Shape {
  constructor(
    readonly symbolId: number,
    readonly bounds: ShapeBounds,
    /** The parsed Shape_JSON of the symbol, when the loader kept it. */
    readonly shape: ShapeJson | null = null,
  ) {
    super();
    this._shapeBounds = bounds;
    this._shapeJson = shape;
    this._intrinsicWidth = bounds.width;
    this._intrinsicHeight = bounds.height;
  }
}

export interface Transform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
}

function norm(v: number): number {
  return v === 0 ? 0 : v; // -0 becomes 0
}

/** Matrix (a b c d tx ty) to translation, scale and rotation. Returns whether a skew was dropped. */
export function decomposeMatrix(m: Readonly<Matrix6>): { t: Transform; skewed: boolean } {
  const [a, b, c, d, tx, ty] = m;
  const det = a * d - b * c;
  const scaleX = Math.hypot(a, b);
  const scaleY = (det < 0 ? -1 : 1) * Math.hypot(c, d);
  const rotationDeg = (Math.atan2(b, a) * 180) / Math.PI;
  // Columns (a,b) and (c,d) must be perpendicular for the decomposition to be exact.
  const skewed = Math.abs(a * c + b * d) > 1e-9 * Math.max(1, scaleX * Math.abs(scaleY));
  return {
    t: { x: norm(tx), y: norm(ty), scaleX: norm(scaleX), scaleY: norm(scaleY), rotationDeg: norm(rotationDeg) },
    skewed,
  };
}

interface NodeRecord {
  node: NodeHandle;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  alpha: number;
  visible: boolean;
  /** The blendMode of the object last pushed; 'normal' before the first. */
  blendMode: string;
  /** The node of the mask last given to setMask for `mask` of the object; null for none. */
  maskNode: NodeHandle | null;
  /** The Graphics and its version last pushed; version -1 when nothing was pushed. */
  gfxVersion: number;
  /** The TextField state last pushed, as one key; null when none was pushed. */
  textKey: string | null;
  /** A loaded image was pushed (its image never changes). */
  imagePushed: boolean;
  /** The BitmapData and version a Bitmap last pushed (identity, version and smoothing). */
  bitmapKey: unknown[] | null;
  /** The scale on the stage last passed to setShapeDetail (shapes only); 1 before the first. */
  worldScale: number;
}

/** What a TextField asks the backend to draw; the layout fields only when they differ from a script-made field. */
function textDraw(obj: TextField): TextDraw {
  const d: TextDraw = { text: obj.text, color: obj.textColor, width: obj.width, height: obj.height };
  if (obj._box.x !== 0 || obj._box.y !== 0) {
    d.x = obj._box.x;
    d.y = obj._box.y;
  }
  if (obj._size !== 12) d.size = obj._size;
  if (obj._align !== 'left') d.align = obj._align;
  if (obj._font !== '') d.font = obj._font;
  if (obj._multiline) d.multiline = true;
  if (obj._wordWrap) d.wordWrap = true;
  if (obj._caret) d.caret = true;
  return d;
}

/** Maps display objects to backend nodes and remembers what was last pushed to each. */
export class NodeRegistry {
  private readonly records = new WeakMap<DisplayObject, NodeRecord>();

  register(obj: DisplayObject, node: NodeHandle): void {
    this.records.set(obj, {
      node,
      x: obj.x,
      y: obj.y,
      scaleX: obj._scaleX,
      scaleY: obj._scaleY,
      rotationDeg: obj.rotation,
      alpha: 1,
      visible: true,
      blendMode: 'normal',
      maskNode: null,
      gfxVersion: -1,
      textKey: null,
      imagePushed: false,
      bitmapKey: null,
      worldScale: 1,
    });
  }

  nodeOf(obj: DisplayObject): NodeHandle | undefined {
    return this.records.get(obj)?.node;
  }

  /** Sets the object's transform fields and pushes them to the backend. */
  applyTransform(backend: RenderBackend, obj: DisplayObject, t: Transform): void {
    obj.x = t.x;
    obj.y = t.y;
    obj._setScale(t.scaleX, t.scaleY);
    obj.rotation = t.rotationDeg;
    this.push(backend, obj);
  }

  /**
   * Pushes any x, y, scale, rotation, alpha or visible value that scripts
   * changed since the last push, for the whole subtree.
   */
  syncTree(backend: RenderBackend, obj: DisplayObject, parentScale = this.worldScaleOf(obj._parent)): void {
    this.push(backend, obj);
    // The scale on the stage, for curve detail: the parent's times this object's own (the area factor of its scale).
    const scale = parentScale * Math.sqrt(Math.abs(obj._scaleX * obj._scaleY));
    if (obj instanceof ShapeObject && backend.setShapeDetail !== undefined) {
      const r = this.records.get(obj);
      if (r !== undefined && r.worldScale !== scale) {
        r.worldScale = scale;
        backend.setShapeDetail(r.node, scale);
      }
    }
    const children = (obj as Partial<DisplayObjectContainer>)._children;
    if (children) for (const c of children) this.syncTree(backend, c, scale);
  }

  /** The scale on the stage of `obj` (1 for none): the product of the scales up its parent chain. */
  private worldScaleOf(obj: DisplayObject | Stage | null): number {
    let s = 1;
    for (let p: DisplayObject | Stage | null = obj; p !== null && !isStage(p); p = (p as DisplayObject)._parent) {
      s *= Math.sqrt(Math.abs((p as DisplayObject)._scaleX * (p as DisplayObject)._scaleY));
    }
    return s;
  }

  private push(backend: RenderBackend, obj: DisplayObject): void {
    const r = this.records.get(obj);
    if (r === undefined) return;
    if (
      r.x !== obj.x ||
      r.y !== obj.y ||
      r.scaleX !== obj._scaleX ||
      r.scaleY !== obj._scaleY ||
      r.rotationDeg !== obj.rotation
    ) {
      r.x = obj.x;
      r.y = obj.y;
      r.scaleX = obj._scaleX;
      r.scaleY = obj._scaleY;
      r.rotationDeg = obj.rotation;
      backend.setTransform(r.node, { x: r.x, y: r.y, scaleX: r.scaleX, scaleY: r.scaleY, rotationDeg: r.rotationDeg });
    }
    if (r.alpha !== obj.alpha) {
      r.alpha = obj.alpha;
      backend.setAlpha(r.node, r.alpha);
    }
    // DisplayObject.mask: the node of the mask clips this node. A mask that is not on the display list has no node
    // to clip with; it is looked at again at each push.
    const mask = obj.mask;
    // Off the display list the record may still hold a node the backend has destroyed, so it is not used.
    const maskNode = mask === null || !mask._onStage() ? null : (this.records.get(mask)?.node ?? null);
    if (maskNode !== r.maskNode) {
      r.maskNode = maskNode;
      backend.setMask(r.node, maskNode);
    }
    if (mask !== null && maskNode === null) {
      namedLimit('mask-not-on-display-list', 'a mask that is not on the display list does not clip: the masked object is drawn whole');
    }
    if (r.blendMode !== obj.blendMode) {
      r.blendMode = obj.blendMode;
      const drawn = DRAWN_BLEND_MODES.has(r.blendMode) && backend.setBlendMode !== undefined;
      if (!drawn && r.blendMode !== 'normal') {
        namedLimit(`blend-mode-as-normal:${r.blendMode}`, `blend mode ${r.blendMode} is drawn as normal`);
      }
      backend.setBlendMode?.(r.node, drawn ? (r.blendMode as DrawnBlendMode) : 'normal');
    }
    // Requirement 14.13: only graphics whose version changed are planned and pushed.
    const gfx = obj._gfx;
    if (gfx !== null && gfx.version !== r.gfxVersion) {
      r.gfxVersion = gfx.version;
      backend.setGraphics(r.node, gfx._prims.length === 0 ? null : planGraphics(gfx._prims));
    }
    if (obj instanceof TextField) {
      const key = JSON.stringify([obj.text, obj.textColor, obj.width, obj.height, obj._box, obj._size, obj._align, obj._font, obj._multiline, obj._wordWrap, obj._caret]);
      if (key !== r.textKey) {
        r.textKey = key;
        backend.setText(r.node, obj.text === '' && !obj._caret ? null : textDraw(obj));
      }
    }
    if (obj instanceof LoadedImage && !r.imagePushed) {
      r.imagePushed = true;
      if (backend.setImage !== undefined) backend.setImage(r.node, obj._image);
      else namedLimit('loaded-image-not-drawn', 'this render backend cannot draw an image loaded with Loader');
    }
    if (obj instanceof Bitmap) {
      const bd = obj.bitmapData;
      const live = bd !== null && bd._data !== null ? bd : null;
      const key = [live, live?._version ?? -1, obj.smoothing];
      const old = r.bitmapKey;
      if (old === null || old[0] !== key[0] || old[1] !== key[1] || old[2] !== key[2]) {
        r.bitmapKey = key;
        obj._syncBox();
        if (backend.setBitmap === undefined) namedLimit('bitmap-not-drawn', 'this render backend cannot draw a Bitmap');
        else backend.setBitmap(r.node, live === null ? null : { width: live.width, height: live.height, data: live._data as Uint8ClampedArray, smoothing: obj.smoothing });
      }
    }
    if (r.visible !== obj.visible) {
      r.visible = obj.visible;
      backend.setVisible(r.node, r.visible);
    }
  }
}

/**
 * Deterministic name of a pointer target for reports: `stage` for the Stage_Object, otherwise the `name`
 * chain from the root down (`root1.beetle`), with `#<child index>` for an empty name.
 */
export function describeTarget(obj: DisplayObject | Stage): string {
  if (isStage(obj)) return 'stage';
  const parts: string[] = [];
  for (let o: DisplayObject | Stage | null = obj; o !== null && !isStage(o); o = o._parent) {
    const parent: DisplayObject['_parent'] = o._parent;
    if (o.name !== '') parts.push(o.name);
    else parts.push(`#${parent === null ? 0 : parent._children.indexOf(o)}`);
  }
  return parts.reverse().join('.');
}

/** The blend modes the registry sends to a backend; every other mode is drawn as normal and named. */
const DRAWN_BLEND_MODES: ReadonlySet<string> = new Set(['normal', 'multiply', 'screen', 'add']);
const IDENTITY: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
const outlines = new WeakMap<ShapeJson, ShapeOutline>();

/**
 * The outline of a shape for hit testing, made once per Shape_JSON: every path that has a fill or a stroke, its curves
 * as straight segments (overlap.ts). A closed stroke ring gets its closing segment. A stroke is hit within half its
 * width, at least half a pixel in the shape's own space (a hairline has width 0).
 */
export function outlineOf(shape: ShapeJson): ShapeOutline {
  const have = outlines.get(shape);
  if (have !== undefined) return have;
  const close = (ring: Ring): Ring => (ring.length > 2 ? [...ring, ring[0]!] : ring);
  const made: OutlinePath[] = [];
  for (const p of shape.paths) {
    if (p.fill === null && p.stroke === null) continue;
    const stroked = p.stroke !== null;
    made.push({
      filled: p.fill !== null,
      half: p.stroke === null ? 0 : Math.max(p.stroke.width / 2, 0.5),
      contours: p.contours.map((c) => {
        const outer = flatten(c.outer, IDENTITY);
        const holes = c.holes.flatMap((h) => flatten(h, IDENTITY));
        // A filled path is closed by its fill; its stroke runs round the whole ring.
        return stroked && p.fill !== null ? { outer: outer.map(close), holes: holes.map(close) } : { outer, holes };
      }),
    });
  }
  outlines.set(shape, made);
  return made;
}

/** Snapshot of a display subtree in the shape hitTest expects. */
export interface HitView extends HitNode {
  source: DisplayObject;
  /** Set on the synthetic leaf that carries the code-drawn fills of this object: a non-interactive leaf of its owner. */
  gfxOf?: DisplayObject;
  children: HitView[];
}

/**
 * `isMask` names the mask placements (Scene_JSON `clipDepth`): a mask layer is not a hit target in Flash, so the mask
 * and everything below it are left out of the view.
 */
export function buildHitView(obj: DisplayObject, isMask: (o: DisplayObject) => boolean = () => false): HitView {
  let listed: readonly DisplayObject[] = (obj as Partial<DisplayObjectContainer>)._children ?? [];
  // The hit region of a button is its current state united with its hit-test state, which is not a child (D-C3).
  if (obj instanceof SimpleButton && obj.hitTestState !== null && !listed.includes(obj.hitTestState)) listed = [...listed, obj.hitTestState];
  const kids = listed.filter((k) => !isMask(k));
  const view: HitView = {
    source: obj,
    x: obj.x,
    y: obj.y,
    scaleX: obj._scaleX,
    scaleY: obj._scaleY,
    rotation: obj.rotation,
    visible: obj.visible,
    children: kids.map((k) => buildHitView(k, isMask)),
  };
  // Sprite.hitArea: the shape of the hit area stands for this sprite; its own content and children take no hit.
  const area = (obj as { _hitArea?: DisplayObject | null })._hitArea;
  if (area !== null && area !== undefined) {
    const stand = hitAreaView(obj, area, isMask);
    return { ...view, children: stand === null ? [] : [stand] };
  }
  const areas = graphicsAreas(obj);
  // Graphics draw below the children, so the leaf goes first (topmost-last order).
  if (areas.length > 0) view.children.unshift({ source: obj, gfxOf: obj, x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, visible: true, children: [], areas });
  if (obj instanceof ShapeObject) {
    const outline = obj.shape === null ? undefined : outlineOf(obj.shape);
    return outline === undefined ? { ...view, bounds: obj.bounds } : { ...view, bounds: obj.bounds, outline };
  }
  // A TextField is hit over its whole box, empty or not (Ruffle: the box is the hit area).
  if (obj instanceof TextField) return { ...view, bounds: { x: obj._box.x, y: obj._box.y, width: obj.width, height: obj.height } };
  // A loaded image is hit over its whole box; it is no InteractiveObject, so the Loader above it is the target.
  if (obj instanceof LoadedImage) return { ...view, bounds: { x: 0, y: 0, width: obj._image.width, height: obj._image.height } };
  // A Bitmap is hit over its box; it is no InteractiveObject, so the container above it is the target.
  if (obj instanceof Bitmap && obj._shapeBounds !== null) return { ...view, bounds: { ...obj._shapeBounds } };
  return view;
}

/** A node with one transform part and one child: the steps between two coordinate spaces in the hit view. */
function step(owner: DisplayObject, part: Partial<Pick<HitView, 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation'>>, child: HitView): HitView {
  return { source: owner, x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, visible: true, ...part, children: [child] };
}

/**
 * The hit view of `area` as a child of `owner` in the owner's hit view: every shape of the area is a leaf of the
 * owner (`gfxOf`), so a hit on it picks the owner. The area is taken as visible. It may be anywhere in the display
 * list: the view goes from the owner's space up to the top (each ancestor's inverse: scale, rotation, position, each
 * as its own node, since a hit node applies them in one fixed order) and down again to the area. Null when a scale on
 * the owner's chain is 0.
 */
function hitAreaView(owner: DisplayObject, area: DisplayObject, isMask: (o: DisplayObject) => boolean): HitView | null {
  const mark = (v: HitView): HitView => ({ ...v, gfxOf: owner, children: v.children.map(mark) });
  let inner: HitView = { ...mark(buildHitView(area, isMask)), visible: true };
  // Down from the top to the area: the area's ancestors, nearest last. A direct child of the owner needs none.
  const chainOf = (o: DisplayObject): DisplayObject[] => {
    const out: DisplayObject[] = [];
    for (let p = o._parent; p !== null && !isStage(p); p = (p as DisplayObject)._parent) out.push(p as DisplayObject);
    return out;
  };
  const areaChain = chainOf(area);
  const at = areaChain.indexOf(owner);
  if (at >= 0) {
    // The owner is an ancestor of the area: only the nodes between the two.
    for (const p of areaChain.slice(0, at)) inner = step(owner, { x: p.x, y: p.y, scaleX: p._scaleX, scaleY: p._scaleY, rotation: p.rotation }, inner);
    return inner;
  }
  for (const p of areaChain) inner = step(owner, { x: p.x, y: p.y, scaleX: p._scaleX, scaleY: p._scaleY, rotation: p.rotation }, inner);
  // Up from the owner to the top: the innermost wrapper undoes the topmost ancestor, the outermost the owner itself.
  const up = [owner, ...chainOf(owner)].reverse();
  for (const p of up) {
    if (p._scaleX === 0 || p._scaleY === 0) return null;
    inner = step(owner, { x: -p.x, y: -p.y }, inner);
    inner = step(owner, { rotation: -p.rotation }, inner);
    inner = step(owner, { scaleX: 1 / p._scaleX, scaleY: 1 / p._scaleY }, inner);
  }
  return inner;
}

/**
 * Hit areas of the fills drawn with graphics (circles and polygons with a fill). Strokes are not hit-tested: a
 * stroke-only draw is not a hit area and raises Named_Limit graphics-stroke-not-hit (Flash hits the stroke area).
 */
function graphicsAreas(obj: DisplayObject): HitArea[] {
  const gfx = obj._gfx;
  if (gfx === null || gfx._prims.length === 0) return [];
  const areas: HitArea[] = [];
  for (const d of planGraphics(gfx._prims)) {
    if (d.fill === null) {
      if (d.stroke !== null) namedLimit('graphics-stroke-not-hit', 'a stroke drawn with graphics is not a hit area; only fills are hit-tested');
    } else if (d.kind === 'circle') areas.push({ kind: 'circle', x: d.x, y: d.y, r: d.r });
    else areas.push({ kind: 'polygon', points: d.points });
  }
  return areas;
}
