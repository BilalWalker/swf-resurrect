import { BufferImageSource, ColorMatrixFilter, Container, FillGradient, FillPattern, Graphics, ImageSource, Matrix, RenderTexture, Sprite, Text, Texture, type FillInput, type Renderer } from 'pixi.js';
import type { BitmapDraw, ImageDraw, NodeHandle, RenderBackend, ShapeBounds, TextDraw, DrawnBlendMode } from '../backend';
import { colourMatrix } from '../colourMatrix';
import type { GfxDraw } from '../graphicsPlan';
import type { ColorTransform8 } from '../scene';
import { GRADIENT_HALF_EXTENT, GRADIENT_TEXTURE_SIZE } from '../gradientMatrix';
import { assertShapeDrawn, DRAWN_FILLS, ShapeJsonError, type DrawnFills, type PathCmd, type ShapeFill, type ShapeJson, type ShapePath } from '../shapeJson';

/** Per-node values that combine into the Pixi alpha. */
interface NodeState {
  alpha: number;
  colorAlpha: number;
}

export interface PixiBackendOptions {
  /** Where the error element is appended. Defaults to document.body. */
  errorHost?: HTMLElement;
  /** The fill kinds this backend may draw; defaults to DRAWN_FILLS. A fill outside it is refused and named. */
  caps?: DrawnFills;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function tracePath(g: Graphics, cmds: readonly PathCmd[], smoothness?: number): void {
  for (const c of cmds) {
    switch (c[0]) {
      case 'M':
        g.moveTo(c[1], c[2]);
        break;
      case 'L':
        g.lineTo(c[1], c[2]);
        break;
      case 'Q':
        g.quadraticCurveTo(c[1], c[2], c[3], c[4], smoothness);
        break;
      case 'C':
        g.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6], smoothness);
        break;
      case 'Z':
        g.closePath();
        break;
    }
  }
}

/** True when the path draws at least one line or curve; a path of moves and closes only has no area and no outline. */
export function hasSegment(cmds: readonly PathCmd[]): boolean {
  return cmds.some((c) => c[0] === 'L' || c[0] === 'Q' || c[0] === 'C');
}

/**
 * Looks at the last instruction of `g`, which the caller just added with fill() or stroke(): true when its path gave
 * PixiJS at least one shape primitive. One that gave none draws nothing and is removed, and the answer is false.
 */
function keepIfDrawn(g: Graphics, action: 'fill' | 'stroke'): boolean {
  const list = g.context.instructions as unknown as Array<{ action?: string; data?: { path?: { shapePath?: { shapePrimitives?: unknown[] } } } }>;
  const last = list[list.length - 1];
  if (last === undefined || last.action !== action) return false;
  const primitives = last.data?.path?.shapePath?.shapePrimitives;
  if (Array.isArray(primitives) && primitives.length > 0) return true;
  list.pop();
  return false;
}

const WRAP_MODE = { pad: 'clamp-to-edge', reflect: 'mirror-repeat', repeat: 'repeat' } as const;

/** '#rrggbb' and an alpha in 0..1 as '#rrggbbaa', which Pixi's Color reads. */
function stopColor(color: string, alpha: number): string {
  return color + Math.round(clamp01(alpha) * 255).toString(16).padStart(2, '0');
}

/**
 * The Pixi fill for a linear gradient (design section 3, "Gradient matrix"). Pixi 8.22.0 sources relied on, under
 * node_modules/pixi.js/lib/scene/graphics/shared:
 * - fill/FillGradient.mjs:33 and :97: `wrapMode` is the texture address mode (pad: clamp-to-edge, reflect:
 *   mirror-repeat, repeat: repeat); :45 `textureSpace`: with 'global' the start/end points are in shape space, not in
 *   0..1 of the shape bounds (:106 scales by the texture size only for 'local').
 * - fill/FillGradient.mjs:66-109 `buildLinearGradient`: the texture is textureSize x 1 (:90, createLinearGradient
 *   along x) and `transform` (:103-109) maps texture pixels to start/end. With start (-819.2, 0) and end (819.2, 0)
 *   that transform is the texture-to-FFDec-square map of gradientMatrix.ts.
 * - fill/FillGradient.mjs:116-119 `buildGradient` builds the texture and the transform; `texture` and `transform`
 *   are public (pixi.js.d.ts:25662, :25664).
 * - utils/convertFillInputToFillStyle.mjs:38-44 `handleFillGradient` copies `value.transform` into the fill style when
 *   `g.fill(grad)` runs, so the replacement below must happen before that call.
 * - maths/matrix/Matrix.mjs:355 `append(m)` computes `this x m`: the FFDec matrix is the receiver.
 */
function linearGradient(fill: Extract<ShapeFill, { kind: 'gradient' }>): FillGradient {
  const grad = new FillGradient({
    type: 'linear',
    start: { x: -GRADIENT_HALF_EXTENT, y: 0 },
    end: { x: GRADIENT_HALF_EXTENT, y: 0 },
    textureSpace: 'global',
    colorStops: fill.stops.map((s) => ({ offset: s.offset, color: stopColor(s.color, s.alpha) })),
    wrapMode: WRAP_MODE[fill.spread],
  });
  grad.buildGradient();
  grad.transform = new Matrix(...fill.matrix).append(grad.transform);
  return grad;
}

/**
 * The Pixi fill for a radial gradient. Same transform path as `linearGradient`; the texture is replaced. Pixi 8.22.0
 * sources relied on, under node_modules/pixi.js/lib/scene/graphics/shared:
 * - fill/FillGradient.mjs:129-174 `buildRadialGradient`: with centre and outerCentre (0, 0), innerRadius 0 and
 *   outerRadius 819.2 the transform is scale(1/scale) then translate(-819.2, -819.2) (:166-173, 'global'), where
 *   scale = textureSize / (2 * 819.2) (:140): the texture-to-FFDec-square map of gradientMatrix.ts ('radial').
 * - fill/FillGradient.mjs:152-153: Pixi first fills the whole texture with the LAST stop colour, opaque to the
 *   gradient's own alpha, and :154-159 draws the gradient over it. A first stop with alpha 0 then shows the last
 *   stop colour in the centre, not transparency (Requirement 8.2). So the texture is replaced by an own canvas drawn
 *   without that pre-fill; `texture` is public and `buildGradient` returns early once it is set (:130).
 * - fill/FillGradient.mjs:160-165: the texture is an `ImageSource` with `addressMode: wrapMode` (clamp-to-edge for pad).
 * - The canvas gradient is `createRadialGradient(128 + fx*k, 128 + fy*k, 0, 128, 128, 128)`, k = 128 / 819.2: the focal
 *   point of the SWF gradient in texture pixels, the circle of radius 819.2 in texture pixels 128.
 */
function radialGradient(fill: Extract<ShapeFill, { kind: 'gradient' }>): FillGradient {
  const grad = new FillGradient({
    type: 'radial',
    center: { x: 0, y: 0 },
    outerCenter: { x: 0, y: 0 },
    innerRadius: 0,
    outerRadius: GRADIENT_HALF_EXTENT,
    textureSpace: 'global',
    colorStops: fill.stops.map((s) => ({ offset: s.offset, color: stopColor(s.color, s.alpha) })),
    wrapMode: WRAP_MODE[fill.spread],
  });
  grad.buildGradient();
  const size = GRADIENT_TEXTURE_SIZE;
  const half = size / 2;
  const k = half / GRADIENT_HALF_EXTENT;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new ShapeJsonError('radial gradient: no 2d canvas context');
  const fx = fill.focal?.x ?? 0;
  const fy = fill.focal?.y ?? 0;
  const g2 = ctx.createRadialGradient(half + fx * k, half + fy * k, 0, half, half, half);
  for (const s of fill.stops) g2.addColorStop(s.offset, stopColor(s.color, s.alpha));
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, size, size);
  grad.texture?.destroy(true);
  grad.texture = new Texture({ source: new ImageSource({ resource: canvas, addressMode: WRAP_MODE[fill.spread] }) });
  grad.transform = new Matrix(...fill.matrix).append(grad.transform!);
  return grad;
}

/** The decoded textures of one shape, by image|smooth (see loadBitmapTextures). */
type BitmapTextures = ReadonlyMap<string, Texture>;

const bitmapKey = (image: string, smooth: boolean): string => `${image}|${smooth ? 'smooth' : 'nearest'}`;

/**
 * Loads one image for a texture. The request is a CORS request: a page with an opaque origin (a sandboxed frame,
 * as the web app's preview is) may only upload an image to WebGL when it was fetched that way; without it
 * `texImage2D` throws a SecurityError and nothing is drawn. On the project's own origin it changes nothing.
 */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ShapeJsonError(`bitmap fill: image failed to load: ${url}`));
    img.src = url;
  });
}

/**
 * Loads the image of every bitmap fill of a shape from `assetBase + fill.image` through an HTMLImageElement. A failed
 * load rejects with a ShapeJsonError naming the image; the loader shows it and does not start playback. Pixi 8.22.0
 * sources relied on, under node_modules/pixi.js/lib/scene/graphics/shared:
 * - fill/FillPattern.mjs:26-49: `new FillPattern(texture, 'repeat')` sets both address modes of the texture source
 *   to `repeat` (:8-12, :44-48); `setTransform` (:55-64) copies the matrix into `transform`.
 * - utils/convertFillInputToFillStyle.mjs:30-37 `handleFillPattern`: the style takes `value.texture` and
 *   `value.transform` as `matrix` when `g.fill(pattern)` runs, so the transform is set before that call.
 * - utils/generateTextureFillMatrix.mjs:10 and :43-44: the style matrix is inverted and the texture is scaled by
 *   1 / source size, so the pattern transform maps texture PIXELS to shape space, the same convention as a SWF fill
 *   matrix, with no further scaling here.
 * - `scaleMode` of the ImageSource is 'nearest' when the SWF fill is not smoothed, 'linear' otherwise.
 */
async function loadBitmapTextures(shape: ShapeJson, assetBase: string): Promise<BitmapTextures> {
  const out = new Map<string, Texture>();
  for (const path of shape.paths) {
    const fill = path.fill;
    if (fill === null || fill.kind !== 'bitmap') continue;
    const key = bitmapKey(fill.image, fill.smooth);
    if (out.has(key)) continue;
    const img = await loadImage(assetBase + fill.image);
    out.set(key, new Texture({ source: new ImageSource({ resource: img, scaleMode: fill.smooth ? 'linear' : 'nearest' }) }));
  }
  return out;
}

function bitmapPattern(fill: Extract<ShapeFill, { kind: 'bitmap' }>, textures: BitmapTextures): FillPattern {
  const texture = textures.get(bitmapKey(fill.image, fill.smooth));
  if (texture === undefined) throw new ShapeJsonError(`bitmap fill: image not loaded: ${fill.image}`);
  const pattern = new FillPattern(texture, 'repeat');
  pattern.setTransform(new Matrix(...fill.matrix));
  return pattern;
}

/** drawFill: the fill check first (no warn-and-skip), then the fill of one contour; holes are cut out of it. */
function drawFill(g: Graphics, path: ShapePath, textures: BitmapTextures, smoothness?: number): void {
  const fill = path.fill;
  if (fill === null) return;
  let style: FillInput;
  if (fill.kind === 'solid') style = { color: fill.color, alpha: fill.alpha };
  else if (fill.kind === 'gradient') style = fill.type === 'linear' ? linearGradient(fill) : radialGradient(fill);
  else style = bitmapPattern(fill, textures);
  for (const contour of path.contours) {
    // An outline without a segment fills nothing, and PixiJS builds no primitive for it: a hole cut into that
    // throws when the batches are built, on every frame, which blanks the whole stage. Such a contour is passed over.
    if (!hasSegment(contour.outer)) continue;
    tracePath(g, contour.outer, smoothness);
    g.fill(style);
    // The same throw comes from an outline that has segments and still gives PixiJS no primitive (a degenerate
    // one). Whether the fill just added has one is asked of PixiJS itself. One without is taken out again: it draws
    // nothing, and left in, a later cut() can reach it (cut also gives the hole to the instruction before the last
    // when the last already has one) and throw all the same.
    if (!keepIfDrawn(g, 'fill')) continue;
    // All holes of the contour go into one path and one cut(). PixiJS cut() looks at the last two instructions (for a
    // fill followed by its stroke): when the last already has a hole, the new one is added to the instruction before
    // it as well. One cut per hole therefore gave every hole after the first to the previous contour's fill too, and
    // a small outline with large holes it does not contain triangulates into solid colour (a black box over a
    // character's head in a real file). The first cut of a fill sets its hole and stops there.
    const holes = contour.holes.filter(hasSegment);
    if (holes.length > 0) {
      for (const hole of holes) tracePath(g, hole, smoothness);
      g.cut();
    }
  }
}

function drawStroke(g: Graphics, path: ShapePath, smoothness?: number): void {
  const s = path.stroke;
  if (s === null) return;
  for (const contour of path.contours) {
    tracePath(g, contour.outer, smoothness);
    for (const hole of contour.holes) tracePath(g, hole, smoothness);
    g.stroke({ width: s.width, color: s.color, alpha: s.alpha, cap: s.cap, join: s.join, miterLimit: s.miterLimit });
    keepIfDrawn(g, 'stroke');
  }
}

/**
 * Curve detail by on-screen scale. PixiJS flattens a curve once, when it is drawn, with a tolerance in the shape's own
 * units (GraphicsContextSystem bezierSmoothness 0.5: about half a unit), so a shape shown enlarged (a symbol placed at
 * scale 21) shows its straight pieces. A shape is drawn again for a larger scale level: level n is for world scales up
 * to 2^n, with smoothness 1 - 0.5 / 2^n, which keeps the tolerance about half a screen pixel. Levels stop at
 * MAX_DETAIL_LEVEL (32x); PixiJS caps smoothness at 0.99 and its recursion at 8 halvings in any case.
 */
export const MAX_DETAIL_LEVEL = 5;

/** The detail level for a world scale: 0 up to scale 1, then the power of two at or above it, at most MAX_DETAIL_LEVEL. */
export function detailLevel(worldScale: number): number {
  if (!(worldScale > 1)) return 0;
  return Math.min(MAX_DETAIL_LEVEL, Math.ceil(Math.log2(worldScale) - 1e-9));
}

/** The PixiJS smoothness of a detail level; undefined (PixiJS's default) for level 0. */
export function detailSmoothness(level: number): number | undefined {
  return level <= 0 ? undefined : Math.min(0.99, 1 - 0.5 / 2 ** level);
}

/** Draws every path in order: its fill (outer contours with holes cut), then its stroke. `level`: curve detail. */
export function drawShape(shape: ShapeJson, textures: BitmapTextures, level = 0): Graphics {
  const g = new Graphics();
  const smoothness = detailSmoothness(level);
  shape.paths.forEach((path) => {
    drawFill(g, path, textures, smoothness);
    drawStroke(g, path, smoothness);
  });
  return g;
}
/**
 * Draws the plan of code-made graphics. Flash defaults: round caps and joins. The path is traced again for the stroke
 * so a fill never changes the stroke. Strokes are in local space, so a scaled container scales the line (Requirement
 * 14.8; Pixi `pixelLine` is off by default).
 */
function drawGfx(g: Graphics, ops: readonly GfxDraw[]): void {
  for (const op of ops) {
    const trace = (): void => {
      if (op.kind === 'circle') {
        g.circle(op.x, op.y, op.r);
        return;
      }
      op.points.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    };
    if (op.fill !== null) {
      trace();
      g.fill({ color: op.fill });
    }
    if (op.stroke !== null) {
      trace();
      g.stroke({ width: op.stroke.width, color: op.stroke.color, cap: 'round', join: 'round' });
    }
  }
}
/**
 * PixiJS 8.22 implementation of RenderBackend. The only file importing pixi.js.
 * Stage creation and pointer wiring belong to the boot code; this class owns
 * the display nodes only.
 */
export class PixiBackend implements RenderBackend {
  /** Per shape symbol: the drawing at each detail level made so far (level 0 at load), with what redraws it. */
  private readonly templates = new Map<number, { shape: ShapeJson; textures: BitmapTextures; levels: Map<number, Graphics> }>();
  /** The symbol and detail level of the Graphics a shape node shows. */
  private readonly shapeNodes = new WeakMap<Container, { symbolId: number; level: number }>();
  private readonly state = new WeakMap<Container, NodeState>();
  /** The code-made Graphics of a node; it is child 0 of that node once it exists. */
  private readonly gfx = new WeakMap<Container, Graphics>();
  /** The Text child of a TextField node. */
  private readonly texts = new WeakMap<Container, Text>();
  /** The Sprite child of a loaded-image node. */
  private readonly images = new WeakMap<Container, Sprite>();
  private readonly bitmaps = new WeakMap<Container, Sprite>();
  private readonly errorHost: HTMLElement | undefined;
  private readonly caps: DrawnFills;
  private errorElement: HTMLElement | null = null;

  constructor(options: PixiBackendOptions = {}) {
    this.errorHost = options.errorHost;
    this.caps = options.caps ?? DRAWN_FILLS;
  }

  async loadShape(symbolId: number, shape: ShapeJson, assetBase: string): Promise<ShapeBounds> {
    // Throws ShapeJsonError on a fill that is not drawn or an image that does not load; the loader shows it and does not start playback.
    assertShapeDrawn(shape, this.caps);
    const textures = await loadBitmapTextures(shape, assetBase);
    const graphics = drawShape(shape, textures);
    const b = graphics.getLocalBounds().rectangle;
    this.templates.set(symbolId, { shape, textures, levels: new Map([[0, graphics]]) });
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }
  createContainer(): NodeHandle {
    return this.track(new Container());
  }

  createShape(symbolId: number): NodeHandle {
    const container = this.track(new Container());
    const template = this.templates.get(symbolId);
    if (template === undefined) return container;
    // Shallow clone shares the GraphicsContext. Paths are already in shape-origin space,
    // so the shape's own origin is the container origin: no offset.
    container.addChild((template.levels.get(0) as Graphics).clone());
    this.shapeNodes.set(container, { symbolId, level: 0 });
    return container;
  }

  /**
   * The shape node is shown at `worldScale` (its scale on the stage): it shows the drawing of that detail level,
   * drawn once per symbol and level when first needed, and swapped in only when the level changes.
   */
  setShapeDetail(node: NodeHandle, worldScale: number): void {
    const c = node as Container;
    const at = this.shapeNodes.get(c);
    if (at === undefined || c.destroyed) return;
    const level = detailLevel(worldScale);
    if (level === at.level) return;
    const template = this.templates.get(at.symbolId);
    if (template === undefined) return;
    let drawn = template.levels.get(level);
    if (drawn === undefined) {
      drawn = drawShape(template.shape, template.textures, level);
      template.levels.set(level, drawn);
    }
    const old = c.children[0];
    c.addChildAt(drawn.clone(), 0);
    if (old !== undefined) {
      c.removeChild(old);
      old.destroy();
    }
    at.level = level;
  }

  createClipGroup(): NodeHandle {
    return this.track(new Container());
  }

  /**
   * Clip group mask (design section 5, D4). Pixi 8.22.0 sources relied on, under node_modules/pixi.js/lib:
   * - scene/container/container-mixins/effectsMixin.mjs:34-45 `set mask`: a Container value goes through
   *   MaskEffectManager.getMaskEffect (rendering/mask/MaskEffectManager.mjs:25-34), which picks the first effect class
   *   whose test accepts it; rendering/mask/stencil/StencilMask.mjs:39-41 accepts any Container (the stencil path).
   * - rendering/mask/stencil/StencilMask.mjs:15-18 `init`: `includeInBuild = false` and `measurable = false` on the mask,
   *   so a mask that is also a sibling in the scene graph is not collected as content.
   * - rendering/mask/stencil/StencilMaskPipe.mjs:11-49 `push`: the mask container is collected once, between
   *   pushMaskBegin and pushMaskEnd, with `includeInBuild` set back to false at :38; :76-80 draws it into the stencil
   *   buffer with `colorMask.setMask(0)`, so its own pixels never reach the colour buffer; :81-87 `pushMaskEnd` sets
   *   MASK_ACTIVE and re-enables colour (:87). The mask keeps its own transform because it is collected in the scene
   *   graph (design section 5 measurement); `visible = false` would drop it from that collection, so it is never hidden.
   */
  setMask(group: NodeHandle, mask: NodeHandle | null): void {
    (group as Container).mask = mask === null ? null : (mask as Container);
  }

  addChildAt(parent: NodeHandle, child: NodeHandle, index: number): void {
    const p = parent as Container;
    // The node's own Graphics holds child index 0, so a child index counts from 1 once it exists.
    p.addChildAt(child as Container, index + (this.gfx.has(p) ? 1 : 0));
  }

  removeChild(parent: NodeHandle, child: NodeHandle): void {
    (parent as Container).removeChild(child as Container);
  }

  setTransform(
    node: NodeHandle,
    t: { x: number; y: number; scaleX: number; scaleY: number; rotationDeg: number },
  ): void {
    const c = node as Container;
    c.position.set(t.x, t.y);
    c.scale.set(t.scaleX, t.scaleY);
    c.angle = t.rotationDeg;
  }

  setAlpha(node: NodeHandle, alpha: number): void {
    const c = node as Container;
    this.stateOf(c).alpha = alpha;
    this.applyAlpha(c);
  }

  setVisible(node: NodeHandle, visible: boolean): void {
    (node as Container).visible = visible;
  }

  /**
   * Pixi 8 draws these three with plain WebGL blend functions (node_modules/pixi.js/lib/rendering/renderers/gl/state/
   * mapWebGLBlendModesToPixi.mjs: `multiply` is DST_COLOR, ONE_MINUS_SRC_ALPHA; `screen` is ONE,
   * ONE_MINUS_SRC_COLOR; `add` is ONE, ONE), so a transparent texel leaves what is below unchanged. 'normal' gives
   * 'inherit', the default of a Pixi node, so a child of a blended container is mixed as its parent.
   */
  setBlendMode(node: NodeHandle, mode: DrawnBlendMode): void {
    (node as Container).blendMode = mode === 'normal' ? 'inherit' : mode;
  }

  setColorMultiplier(node: NodeHandle, r: number, g: number, b: number, a: number): void {
    const c = node as Container;
    const to8 = (v: number): number => Math.round(clamp01(v) * 255);
    c.tint = (to8(r) << 16) | (to8(g) << 8) | to8(b);
    this.stateOf(c).colorAlpha = clamp01(a);
    this.applyAlpha(c);
  }

  /**
   * A colour transform with offsets as a ColorMatrixFilter on the node (design section 4). Pixi 8.22.0 sources relied
   * on, under node_modules/pixi.js/lib/filters/defaults/color-matrix:
   * - ColorMatrixFilter.mjs:1178-1183 `matrix` setter: a 20-number row-major 4x5 array (rows r, g, b, a; the fifth
   *   column is the offset on 0..1 channels), which is the layout of colourMatrix().
   * - ColorMatrixFilter.mjs:1208-1213 `alpha` (uAlpha, default 1): the blend between the source and the transformed
   *   colour; it stays 1 so the whole matrix is applied.
   * - colorMatrixFilter.frag.mjs: the shader un-premultiplies the texel (`color.rgb /= color.a`), applies the matrix
   *   and premultiplies with the result alpha, so a transparent texel stays transparent unless the alpha row adds to
   *   it; that is why the Player strips the alpha add term first.
   * The tint and the colour alpha of setColorMultiplier are reset so the multiplier is not applied twice.
   */
  setColorOffset(node: NodeHandle, ct: Readonly<ColorTransform8> | null): void {
    const c = node as Container;
    // A script can still hold a Color of a clip that was removed; its node is destroyed and takes no filter (PixiJS
    // throws on the effects list it no longer has).
    if (c.destroyed) return;
    if (ct === null) {
      c.filters = null;
      return;
    }
    c.tint = 0xffffff;
    this.stateOf(c).colorAlpha = 1;
    this.applyAlpha(c);
    const filter = new ColorMatrixFilter();
    filter.matrix = colourMatrix(ct) as typeof filter.matrix;
    c.filters = [filter];
  }

  setGraphics(node: NodeHandle, ops: readonly GfxDraw[] | null): void {
    const c = node as Container;
    let g = this.gfx.get(c);
    if (g === undefined) {
      if (ops === null) return;
      g = new Graphics();
      this.gfx.set(c, g);
      c.addChildAt(g, 0);
    }
    g.clear();
    if (ops !== null) drawGfx(g, ops);
  }
  /** One line, no wrap, 12px Times New Roman, 2 pixels in from the node origin (Flash's gutter). */
  setText(node: NodeHandle, text: TextDraw | null): void {
    const c = node as Container;
    let t = this.texts.get(c);
    if (text === null) {
      if (t !== undefined) t.visible = false;
      return;
    }
    if (t === undefined) {
      t = new Text({ text: '', style: { fontFamily: 'Times New Roman', fontSize: 12, fill: 0 } });
      t.position.set(2, 2);
      this.texts.set(c, t);
      c.addChild(t);
    }
    t.visible = true;
    // Flash ends a line with \r (and \n); a single-line field draws only up to the first line end.
    const lines = text.text.replace(/\r\n?/g, '\n');
    t.text = (text.multiline === true ? lines : lines.split('\n')[0]!) + (text.caret === true ? '|' : '');
    t.style.fill = text.color;
    t.style.fontSize = text.size ?? 12;
    // An embedded font is not loaded in the page: the name is tried first, then a sans-serif face.
    t.style.fontFamily = text.font !== undefined ? [text.font, 'Arial', 'sans-serif'] : 'Times New Roman';
    const align = text.align === 'justify' ? 'left' : (text.align ?? 'left');
    t.style.align = align;
    t.style.wordWrap = text.wordWrap === true;
    t.style.wordWrapWidth = Math.max(1, text.width - 4);
    // The 2 px gutter of Flash, inside the box; an aligned line is placed against its edge or centre of the box.
    const x = (text.x ?? 0) + 2;
    t.anchor.set(align === 'right' ? 1 : align === 'center' ? 0.5 : 0, 0);
    t.position.set(align === 'right' ? x + text.width - 4 : align === 'center' ? x + (text.width - 4) / 2 : x, (text.y ?? 0) + 2);
  }
  /** A loaded image (Loader): one Sprite child at the node origin, at the image's own size. */
  setImage(node: NodeHandle, image: ImageDraw | null): void {
    const c = node as Container;
    const old = this.images.get(c);
    if (old !== undefined) {
      this.images.delete(c);
      old.destroy({ texture: true, textureSource: true });
    }
    if (image === null) return;
    const texture = new Texture({ source: new ImageSource({ resource: image.source as ImageBitmap }) });
    const sprite = new Sprite(texture);
    sprite.width = image.width;
    sprite.height = image.height;
    this.images.set(c, sprite);
    c.addChild(sprite);
  }
  private renderer: Renderer | null = null;
  /** The renderer BitmapData.draw of a display object renders with (main.ts sets it once the Application exists). */
  setRenderer(renderer: Renderer): void {
    this.renderer = renderer;
  }

  /**
   * Renders the node alone through `matrix` into a transparent `width` x `height` texture and reads the pixels back,
   * unpremultiplied. The node's own transform, alpha and visibility are set aside for the call and put back after it,
   * as is its place in its parent.
   */
  rasterize(node: NodeHandle, matrix: readonly [number, number, number, number, number, number], width: number, height: number): Uint8ClampedArray | null {
    const r = this.renderer;
    if (r === null || width <= 0 || height <= 0) return null;
    const c = node as Container;
    const parent = c.parent;
    const index = parent === null ? -1 : parent.getChildIndex(c);
    const saved = { m: c.localTransform.clone(), visible: c.visible, alpha: c.alpha };
    const holder = new Container();
    const target = RenderTexture.create({ width, height, resolution: 1 });
    try {
      holder.addChild(c);
      c.setFromMatrix(new Matrix(...matrix));
      c.visible = true;
      c.alpha = 1;
      r.render({ container: holder, target, clear: true, clearColor: [0, 0, 0, 0] });
      const { pixels } = r.extract.pixels(target);
      const out = new Uint8ClampedArray(pixels.length);
      for (let i = 0; i < pixels.length; i += 4) {
        const a = pixels[i + 3];
        out[i + 3] = a;
        if (a === 0) continue;
        out[i] = (pixels[i] * 255) / a;
        out[i + 1] = (pixels[i + 1] * 255) / a;
        out[i + 2] = (pixels[i + 2] * 255) / a;
      }
      return out;
    } finally {
      holder.removeChild(c);
      c.setFromMatrix(saved.m);
      c.visible = saved.visible;
      c.alpha = saved.alpha;
      if (parent !== null) parent.addChildAt(c, Math.min(index, parent.children.length));
      target.destroy(true);
      holder.destroy();
    }
  }

  /** A Bitmap: one Sprite child at the node origin whose texture holds a copy of the pixels; replaced on each change. */
  setBitmap(node: NodeHandle, bitmap: BitmapDraw | null): void {
    const c = node as Container;
    const old = this.bitmaps.get(c);
    if (old !== undefined) {
      this.bitmaps.delete(c);
      old.destroy({ texture: true, textureSource: true });
    }
    if (bitmap === null || bitmap.width <= 0 || bitmap.height <= 0) return;
    const source = new BufferImageSource({
      resource: new Uint8Array(bitmap.data),
      width: bitmap.width,
      height: bitmap.height,
      format: 'rgba8unorm',
      alphaMode: 'premultiply-alpha-on-upload',
      scaleMode: bitmap.smoothing ? 'linear' : 'nearest',
    });
    const sprite = new Sprite(new Texture({ source }));
    this.bitmaps.set(c, sprite);
    // Below the node's own children, as the content of a leaf.
    c.addChildAt(sprite, 0);
  }

  destroyNode(node: NodeHandle): void {
    // Releases the subtree. The shared GraphicsContext belongs to the template; a code-made one is destroyed here.
    this.destroyGfx(node as Container);
    (node as Container).destroy({ children: true, context: false });
  }

  showError(message: string): void {
    const host = this.errorHost ?? document.body;
    if (this.errorElement === null) {
      const el = document.createElement('div');
      el.setAttribute('role', 'alert');
      el.id = 'swf-resurrect-error';
      el.style.cssText = 'color:#b00020;font:14px sans-serif;padding:8px;';
      host.appendChild(el);
      this.errorElement = el;
    }
    this.errorElement.textContent = message;
  }

  private destroyGfx(c: Container): void {
    const g = this.gfx.get(c);
    if (g !== undefined) {
      this.gfx.delete(c);
      c.removeChild(g);
      g.destroy({ context: true });
    }
    for (const k of [...c.children]) this.destroyGfx(k as Container);
  }
  private track(c: Container): Container {
    this.state.set(c, { alpha: 1, colorAlpha: 1 });
    return c;
  }

  private stateOf(c: Container): NodeState {
    let s = this.state.get(c);
    if (s === undefined) {
      s = { alpha: 1, colorAlpha: 1 };
      this.state.set(c, s);
    }
    return s;
  }

  private applyAlpha(c: Container): void {
    const s = this.stateOf(c);
    c.alpha = clamp01(s.alpha * s.colorAlpha);
  }
}
