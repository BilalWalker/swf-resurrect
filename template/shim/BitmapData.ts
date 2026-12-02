import { ByteArray } from './ByteArray';
import { registerClassName } from './classNames';
import type { ColorTransform } from './ColorTransform';
import type { DisplayObject } from './DisplayObject';
import { namedLimit } from './errorSink';
import { ArgumentError } from './errors';
import type { Matrix } from './Matrix';
import type { Point } from './Point';
import { Rectangle } from './Rectangle';

/** flash.display.BitmapDataChannel. */
export class BitmapDataChannel {
  static readonly RED = 1;
  static readonly GREEN = 2;
  static readonly BLUE = 4;
  static readonly ALPHA = 8;
}
registerClassName(BitmapDataChannel, 'BitmapDataChannel');

/** Largest side and largest pixel count of a BitmapData (Flash Player 11 and later). */
const MAX_SIDE = 8191;
const MAX_PIXELS = 16_777_215;

/** Pixels of a display object drawn by the renderer: `width` x `height` RGBA, not premultiplied. */
export interface RasterizedPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Draws a display object into a `width` x `height` pixel area through the matrix, as the renderer shows it (the
 * object's own transform, alpha and visibility left out, as BitmapData.draw does). The Player installs it; without it
 * (no renderer, as in Node tests) draw() of a display object draws nothing and records Named_Limit
 * `bitmapdata-draw-display-object`.
 */
export type DisplayRasterizer = (source: DisplayObject, matrix: Matrix | null, width: number, height: number, smoothing: boolean) => RasterizedPixels | null;

let rasterizer: DisplayRasterizer | null = null;

/** Installs (or with null removes) the renderer behind BitmapData.draw of a display object. Shim-internal. */
export function setDisplayRasterizer(r: DisplayRasterizer | null): void {
  rasterizer = r;
}

/** The pixels of a linked bitmap symbol, by symbol class, for a subclass constructed with no image (embedded images). */
export type EmbeddedPixelsLookup = (cls: Function) => RasterizedPixels | null;
let embeddedLookup: EmbeddedPixelsLookup | null = null;

/** Installs the lookup of embedded bitmap pixels (main.ts, from the converted images). Shim-internal. */
export function setEmbeddedPixelsLookup(lookup: EmbeddedPixelsLookup | null): void {
  embeddedLookup = lookup;
}

/** The pixels of the bitmap symbol a class (or a class it extends) is linked to, or null. Shim-internal. */
export function embeddedPixelsFor(cls: Function): RasterizedPixels | null {
  return embeddedLookup === null ? null : embeddedLookup(cls);
}

function u32(n: number): number {
  return n >>> 0;
}

/**
 * flash.display.BitmapData: a rectangle of 32-bit ARGB pixels held as RGBA bytes, not premultiplied (Flash keeps them
 * premultiplied, so a low alpha can round a colour there; here it does not). A BitmapData that is not transparent has
 * alpha 255 everywhere. Every change raises `_version`, which a Bitmap that shows it compares to push a new texture.
 * draw() of a BitmapData or a Bitmap is done here; draw() of another display object goes to the renderer
 * (setDisplayRasterizer). noise, perlinNoise, threshold, applyFilter, paletteMap, merge, pixelDissolve, compare,
 * hitTest and getColorBoundsRect are Named_Limits that change nothing (or give a neutral value).
 */
export class BitmapData {
  private _w: number;
  private _h: number;
  private readonly _transparent: boolean;
  /** RGBA bytes, row by row; null after dispose(). */
  _data: Uint8ClampedArray | null;
  /** Raised by every change of the pixels. */
  _version = 0;

  constructor(width: number, height: number, transparent = true, fillColor = 0xffffffff) {
    this._transparent = transparent !== false;
    // A subclass linked to a bitmap symbol takes the symbol's image, whatever size the constructor passes (Flash).
    const embedded = new.target !== BitmapData && embeddedLookup !== null ? embeddedLookup(new.target) : null;
    if (embedded !== null) {
      this._w = embedded.width;
      this._h = embedded.height;
      this._data = new Uint8ClampedArray(embedded.data);
      if (!this._transparent) for (let i = 3; i < this._data.length; i += 4) this._data[i] = 255;
      return;
    }
    const w = Math.trunc(Number(width));
    const h = Math.trunc(Number(height));
    if (!(w > 0) || !(h > 0) || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) {
      throw new ArgumentError('Error #2015: Invalid BitmapData.', 2015);
    }
    this._w = w;
    this._h = h;
    this._data = new Uint8ClampedArray(w * h * 4);
    this._fill(0, 0, w, h, this._argbIn(u32(fillColor)));
  }

  /** A transparent BitmapData holding a copy of `px`. Shim-internal (an embedded Bitmap's data). */
  static _fromPixels(px: RasterizedPixels): BitmapData {
    const b = new BitmapData(Math.max(1, px.width), Math.max(1, px.height), true, 0);
    (b._data as Uint8ClampedArray).set(px.data.subarray(0, (b._data as Uint8ClampedArray).length));
    return b;
  }

  get width(): number {
    this._alive();
    return this._w;
  }
  get height(): number {
    this._alive();
    return this._h;
  }
  get transparent(): boolean {
    return this._transparent;
  }
  get rect(): Rectangle {
    this._alive();
    return new Rectangle(0, 0, this._w, this._h);
  }

  private _alive(): Uint8ClampedArray {
    if (this._data === null) throw new ArgumentError('Error #2015: Invalid BitmapData.', 2015);
    return this._data;
  }
  private _changed(): void {
    this._version++;
  }
  /** An ARGB value as it is stored: alpha 255 when the BitmapData is not transparent. */
  private _argbIn(argb: number): number {
    return this._transparent ? argb : u32(argb | 0xff000000);
  }
  private _fill(x0: number, y0: number, x1: number, y1: number, argb: number): void {
    const d = this._alive();
    const a = argb >>> 24;
    const r = (argb >>> 16) & 255;
    const g = (argb >>> 8) & 255;
    const b = argb & 255;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * this._w + x) * 4;
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
        d[i + 3] = a;
      }
    }
  }
  /** The integer area of `rect` inside the BitmapData: [x0, y0, x1, y1), possibly empty. */
  private _clip(rect: Rectangle): [number, number, number, number] {
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(this._w, Math.floor(rect.x + rect.width));
    const y1 = Math.min(this._h, Math.floor(rect.y + rect.height));
    return [x0, y0, Math.max(x0, x1), Math.max(y0, y1)];
  }
  private _inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this._w && y < this._h;
  }

  getPixel(x: number, y: number): number {
    const d = this._alive();
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this._inside(x, y)) return 0;
    const i = (y * this._w + x) * 4;
    return (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
  }
  getPixel32(x: number, y: number): number {
    const d = this._alive();
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this._inside(x, y)) return 0;
    const i = (y * this._w + x) * 4;
    return u32((d[i + 3] << 24) | (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
  }
  setPixel(x: number, y: number, color: number): void {
    const d = this._alive();
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this._inside(x, y)) return;
    const i = (y * this._w + x) * 4;
    d[i] = (color >>> 16) & 255;
    d[i + 1] = (color >>> 8) & 255;
    d[i + 2] = color & 255;
    this._changed();
  }
  setPixel32(x: number, y: number, color: number): void {
    this._alive();
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this._inside(x, y)) return;
    this._fill(x, y, x + 1, y + 1, this._argbIn(u32(color)));
    this._changed();
  }
  fillRect(rect: Rectangle, color: number): void {
    this._alive();
    const [x0, y0, x1, y1] = this._clip(rect);
    this._fill(x0, y0, x1, y1, this._argbIn(u32(color)));
    this._changed();
  }
  lock(): void {}
  unlock(_changeRect: Rectangle | null = null): void {}

  clone(): BitmapData {
    const d = this._alive();
    const c = Object.create(BitmapData.prototype) as BitmapData;
    Object.assign(c, { _w: this._w, _h: this._h, _transparent: this._transparent, _data: new Uint8ClampedArray(d), _version: 0 });
    return c;
  }
  dispose(): void {
    this._data = null;
    this._w = 0;
    this._h = 0;
    this._changed();
  }

  /**
   * Copies a rectangle of `source` to `destPoint`. With mergeAlpha (and a transparent destination) the source is
   * blended over the destination; otherwise its pixels replace the destination's. An alphaBitmapData multiplies the
   * source alpha by its own alpha, read at alphaPoint (0, 0 when absent) plus the offset into the source rectangle.
   */
  copyPixels(
    source: BitmapData, sourceRect: Rectangle, destPoint: Point,
    alphaBitmapData: BitmapData | null = null, alphaPoint: Point | null = null, mergeAlpha = false,
  ): void {
    const d = this._alive();
    const s = source._alive();
    const sx0 = Math.floor(sourceRect.x);
    const sy0 = Math.floor(sourceRect.y);
    const w = Math.floor(sourceRect.width);
    const h = Math.floor(sourceRect.height);
    const dx0 = Math.floor(destPoint.x);
    const dy0 = Math.floor(destPoint.y);
    // Read all of the source first, so a copy within one BitmapData does not read what it wrote.
    const src = source === this ? new Uint8ClampedArray(s) : s;
    const a = alphaBitmapData?._alive() ?? null;
    const ax0 = alphaPoint === null ? 0 : Math.floor(alphaPoint.x);
    const ay0 = alphaPoint === null ? 0 : Math.floor(alphaPoint.y);
    for (let j = 0; j < h; j++) {
      const sy = sy0 + j;
      const dy = dy0 + j;
      if (sy < 0 || sy >= source._h || dy < 0 || dy >= this._h) continue;
      for (let i = 0; i < w; i++) {
        const sx = sx0 + i;
        const dx = dx0 + i;
        if (sx < 0 || sx >= source._w || dx < 0 || dx >= this._w) continue;
        const si = (sy * source._w + sx) * 4;
        let sa = source._transparent ? src[si + 3] : 255;
        if (a !== null && alphaBitmapData !== null) {
          const ax = ax0 + i;
          const ay = ay0 + j;
          sa = ax >= 0 && ay >= 0 && ax < alphaBitmapData._w && ay < alphaBitmapData._h ? (sa * a[(ay * alphaBitmapData._w + ax) * 4 + 3]) / 255 : 0;
        }
        const di = (dy * this._w + dx) * 4;
        if (mergeAlpha || !this._transparent) this._blend(d, di, src[si], src[si + 1], src[si + 2], sa);
        else {
          d[di] = src[si];
          d[di + 1] = src[si + 1];
          d[di + 2] = src[si + 2];
          d[di + 3] = sa;
        }
      }
    }
    this._changed();
  }

  /** Source-over of one pixel (colour not premultiplied, alpha 0..255) onto the pixel at byte index `di`. */
  private _blend(d: Uint8ClampedArray, di: number, r: number, g: number, b: number, a: number): void {
    if (a <= 0) return;
    const da = this._transparent ? d[di + 3] : 255;
    const sa = a / 255;
    const outA = sa + (da / 255) * (1 - sa);
    if (outA <= 0) {
      d[di + 3] = 0;
      return;
    }
    const k = (da / 255) * (1 - sa);
    d[di] = (r * sa + d[di] * k) / outA;
    d[di + 1] = (g * sa + d[di + 1] * k) / outA;
    d[di + 2] = (b * sa + d[di + 2] * k) / outA;
    d[di + 3] = this._transparent ? outA * 255 : 255;
  }

  /** Copies one channel of a rectangle of `source` into one channel at `destPoint` (BitmapDataChannel values). */
  copyChannel(source: BitmapData, sourceRect: Rectangle, destPoint: Point, sourceChannel: number, destChannel: number): void {
    const d = this._alive();
    const s = source._alive();
    const off = (ch: number): number => (ch === 1 ? 0 : ch === 2 ? 1 : ch === 4 ? 2 : ch === 8 ? 3 : -1);
    const so = off(sourceChannel);
    const doff = off(destChannel);
    if (so < 0 || doff < 0) return;
    if (doff === 3 && !this._transparent) return;
    const src = source === this ? new Uint8ClampedArray(s) : s;
    const sx0 = Math.floor(sourceRect.x);
    const sy0 = Math.floor(sourceRect.y);
    for (let j = 0; j < Math.floor(sourceRect.height); j++) {
      for (let i = 0; i < Math.floor(sourceRect.width); i++) {
        const sx = sx0 + i;
        const sy = sy0 + j;
        const dx = Math.floor(destPoint.x) + i;
        const dy = Math.floor(destPoint.y) + j;
        if (!source._inside(sx, sy) || !this._inside(dx, dy)) continue;
        const v = so === 3 && !source._transparent ? 255 : src[(sy * source._w + sx) * 4 + so];
        d[(dy * this._w + dx) * 4 + doff] = v;
      }
    }
    this._changed();
  }

  /** Applies a ColorTransform to the pixels of a rectangle. */
  colorTransform(rect: Rectangle, ct: ColorTransform): void {
    const d = this._alive();
    const [x0, y0, x1, y1] = this._clip(rect);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * this._w + x) * 4;
        d[i] = d[i] * ct.redMultiplier + ct.redOffset;
        d[i + 1] = d[i + 1] * ct.greenMultiplier + ct.greenOffset;
        d[i + 2] = d[i + 2] * ct.blueMultiplier + ct.blueOffset;
        if (this._transparent) d[i + 3] = d[i + 3] * ct.alphaMultiplier + ct.alphaOffset;
      }
    }
    this._changed();
  }

  /** Moves the content by (x, y); the uncovered pixels keep their old values, as in Flash. */
  scroll(x: number, y: number): void {
    const d = this._alive();
    const copy = new Uint8ClampedArray(d);
    x = Math.trunc(x);
    y = Math.trunc(y);
    for (let dy = 0; dy < this._h; dy++) {
      const sy = dy - y;
      if (sy < 0 || sy >= this._h) continue;
      for (let dx = 0; dx < this._w; dx++) {
        const sx = dx - x;
        if (sx < 0 || sx >= this._w) continue;
        const si = (sy * this._w + sx) * 4;
        const di = (dy * this._w + dx) * 4;
        d[di] = copy[si];
        d[di + 1] = copy[si + 1];
        d[di + 2] = copy[si + 2];
        d[di + 3] = copy[si + 3];
      }
    }
    this._changed();
  }

  /** Fills the 4-connected area of pixels equal to the one at (x, y) with `color`. */
  floodFill(x: number, y: number, color: number): void {
    this._alive();
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this._inside(x, y)) return;
    const target = this.getPixel32(x, y);
    const fill = this._argbIn(u32(color));
    if (target === fill) return;
    const stack = [x, y];
    while (stack.length > 0) {
      const py = stack.pop() as number;
      const px = stack.pop() as number;
      if (!this._inside(px, py) || this.getPixel32(px, py) !== target) continue;
      this._fill(px, py, px + 1, py + 1, fill);
      stack.push(px + 1, py, px - 1, py, px, py + 1, px, py - 1);
    }
    this._changed();
  }

  /** The pixels of a rectangle as ARGB unsigned ints, big-endian, row by row. */
  getPixels(rect: Rectangle): ByteArray {
    this._alive();
    const out = new ByteArray();
    const [x0, y0, x1, y1] = this._clip(rect);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.writeUnsignedInt(this.getPixel32(x, y));
    out.position = 0;
    return out;
  }
  /** Writes ARGB unsigned ints read from `bytes` (from its position) into a rectangle, row by row. */
  setPixels(rect: Rectangle, bytes: ByteArray): void {
    this._alive();
    const [x0, y0, x1, y1] = this._clip(rect);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) this._fill(x, y, x + 1, y + 1, this._argbIn(bytes.readUnsignedInt()));
    }
    this._changed();
  }
  getVector(rect: Rectangle): number[] {
    this._alive();
    const out: number[] = [];
    const [x0, y0, x1, y1] = this._clip(rect);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.push(this.getPixel32(x, y));
    return out;
  }
  setVector(rect: Rectangle, inputVector: ArrayLike<number>): void {
    this._alive();
    const [x0, y0, x1, y1] = this._clip(rect);
    let k = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) this._fill(x, y, x + 1, y + 1, this._argbIn(u32(inputVector[k++] ?? 0)));
    }
    this._changed();
  }

  /**
   * Draws `source` into this BitmapData through `matrix`, with `colorTransform`, inside `clipRect`. A BitmapData or a
   * Bitmap is sampled here (nearest pixel, or bilinear with smoothing); another display object is drawn by the
   * renderer (setDisplayRasterizer). The blend mode is not applied (Named_Limit `bitmapdata-draw-blend-mode`).
   */
  draw(
    source: BitmapData | DisplayObject, matrix: Matrix | null = null, colorTransform: ColorTransform | null = null,
    blendMode: string | null = null, clipRect: Rectangle | null = null, smoothing = false,
  ): void {
    this._alive();
    if (blendMode !== null && blendMode !== 'normal') namedLimit('bitmapdata-draw-blend-mode', `draw(): blend mode ${blendMode} is drawn as normal`);
    // A Bitmap (Bitmap.ts sets `_bitmapSource`) is drawn from its BitmapData, here.
    const shown = (source as unknown as { _bitmapSource?: () => BitmapData | null })._bitmapSource?.() ?? null;
    const asBitmap = source instanceof BitmapData ? source : shown;
    const clip = clipRect === null ? [0, 0, this._w, this._h] : this._clip(clipRect);
    if (asBitmap !== null) {
      this._drawBitmapData(asBitmap, matrix, colorTransform, clip, smoothing);
      this._changed();
      return;
    }
    if (rasterizer === null) {
      namedLimit('bitmapdata-draw-display-object', 'draw() of a display object needs the renderer; nothing is drawn');
      return;
    }
    const px = rasterizer(source as DisplayObject, matrix, this._w, this._h, smoothing);
    if (px === null) return;
    const d = this._alive();
    for (let y = clip[1]; y < clip[3]; y++) {
      for (let x = clip[0]; x < clip[2]; x++) {
        const si = (y * px.width + x) * 4;
        if (x >= px.width || y >= px.height) continue;
        this._blendTransformed(d, (y * this._w + x) * 4, px.data[si], px.data[si + 1], px.data[si + 2], px.data[si + 3], colorTransform);
      }
    }
    this._changed();
  }

  private _blendTransformed(d: Uint8ClampedArray, di: number, r: number, g: number, b: number, a: number, ct: ColorTransform | null): void {
    if (ct !== null) {
      r = Math.min(255, Math.max(0, r * ct.redMultiplier + ct.redOffset));
      g = Math.min(255, Math.max(0, g * ct.greenMultiplier + ct.greenOffset));
      b = Math.min(255, Math.max(0, b * ct.blueMultiplier + ct.blueOffset));
      a = Math.min(255, Math.max(0, a * ct.alphaMultiplier + ct.alphaOffset));
    }
    this._blend(d, di, r, g, b, a);
  }

  private _drawBitmapData(src: BitmapData, m: Matrix | null, ct: ColorTransform | null, clip: number[], smoothing: boolean): void {
    const d = this._alive();
    const s = src === this ? new Uint8ClampedArray(src._alive()) : src._alive();
    const a = m?.a ?? 1;
    const b = m?.b ?? 0;
    const c = m?.c ?? 0;
    const dd = m?.d ?? 1;
    const tx = m?.tx ?? 0;
    const ty = m?.ty ?? 0;
    const det = a * dd - b * c;
    if (det === 0) return;
    // Inverse matrix: destination pixel centre -> source coordinates.
    const ia = dd / det;
    const ib = -b / det;
    const ic = -c / det;
    const id = a / det;
    const itx = (c * ty - dd * tx) / det;
    const ity = (b * tx - a * ty) / det;
    // Bounding box of the source in the destination, so only those pixels are visited.
    const corners = [[0, 0], [src._w, 0], [0, src._h], [src._w, src._h]].map(([x, y]) => [a * x + c * y + tx, b * x + dd * y + ty]);
    const x0 = Math.max(clip[0], Math.floor(Math.min(...corners.map((p) => p[0]))));
    const x1 = Math.min(clip[2], Math.ceil(Math.max(...corners.map((p) => p[0]))));
    const y0 = Math.max(clip[1], Math.floor(Math.min(...corners.map((p) => p[1]))));
    const y1 = Math.min(clip[3], Math.ceil(Math.max(...corners.map((p) => p[1]))));
    const opaqueSrc = !src._transparent;
    const sample = (sx: number, sy: number, k: number): number => s[(sy * src._w + sx) * 4 + k];
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const cx = x + 0.5;
        const cy = y + 0.5;
        const u = ia * cx + ic * cy + itx;
        const v = ib * cx + id * cy + ity;
        if (u < 0 || v < 0 || u >= src._w || v >= src._h) continue;
        let r: number;
        let g: number;
        let bl: number;
        let al: number;
        if (!smoothing) {
          const sx = Math.floor(u);
          const sy = Math.floor(v);
          r = sample(sx, sy, 0);
          g = sample(sx, sy, 1);
          bl = sample(sx, sy, 2);
          al = opaqueSrc ? 255 : sample(sx, sy, 3);
        } else {
          const fx = Math.min(Math.max(u - 0.5, 0), src._w - 1);
          const fy = Math.min(Math.max(v - 0.5, 0), src._h - 1);
          const x0s = Math.floor(fx);
          const y0s = Math.floor(fy);
          const x1s = Math.min(x0s + 1, src._w - 1);
          const y1s = Math.min(y0s + 1, src._h - 1);
          const wx = fx - x0s;
          const wy = fy - y0s;
          const lerp = (k: number): number =>
            (sample(x0s, y0s, k) * (1 - wx) + sample(x1s, y0s, k) * wx) * (1 - wy) + (sample(x0s, y1s, k) * (1 - wx) + sample(x1s, y1s, k) * wx) * wy;
          r = lerp(0);
          g = lerp(1);
          bl = lerp(2);
          al = opaqueSrc ? 255 : lerp(3);
        }
        this._blendTransformed(d, (y * this._w + x) * 4, r, g, bl, al, ct);
      }
    }
  }

  noise(..._args: unknown[]): void {
    namedLimit('bitmapdata-noise', 'BitmapData.noise is not drawn');
  }
  perlinNoise(..._args: unknown[]): void {
    namedLimit('bitmapdata-perlinNoise', 'BitmapData.perlinNoise is not drawn');
  }
  threshold(..._args: unknown[]): number {
    namedLimit('bitmapdata-threshold', 'BitmapData.threshold changes nothing and gives 0');
    return 0;
  }
  applyFilter(..._args: unknown[]): void {
    namedLimit('bitmapdata-applyFilter', 'BitmapData.applyFilter is not drawn');
  }
  paletteMap(..._args: unknown[]): void {
    namedLimit('bitmapdata-paletteMap', 'BitmapData.paletteMap is not drawn');
  }
  merge(..._args: unknown[]): void {
    namedLimit('bitmapdata-merge', 'BitmapData.merge is not drawn');
  }
  pixelDissolve(..._args: unknown[]): number {
    namedLimit('bitmapdata-pixelDissolve', 'BitmapData.pixelDissolve is not drawn');
    return 0;
  }
  hitTest(..._args: unknown[]): boolean {
    namedLimit('bitmapdata-hitTest', 'BitmapData.hitTest gives false');
    return false;
  }
  compare(..._args: unknown[]): number {
    namedLimit('bitmapdata-compare', 'BitmapData.compare gives 0');
    return 0;
  }
  getColorBoundsRect(..._args: unknown[]): Rectangle {
    namedLimit('bitmapdata-getColorBoundsRect', 'BitmapData.getColorBoundsRect gives the whole rectangle');
    return this.rect;
  }
}
registerClassName(BitmapData, 'BitmapData');
