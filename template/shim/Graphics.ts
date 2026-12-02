import { namedLimit } from './errorSink';

/** The winding names of `flash.display.GraphicsPathWinding`. */
export const GraphicsPathWinding = { NON_ZERO: 'nonZero', EVEN_ODD: 'evenOdd' } as const;

/** flash.display.GradientType, SpreadMethod and InterpolationMethod: the names that beginGradientFill takes. */
export class GradientType {
  static readonly LINEAR = 'linear';
  static readonly RADIAL = 'radial';
}
export class SpreadMethod {
  static readonly PAD = 'pad';
  static readonly REFLECT = 'reflect';
  static readonly REPEAT = 'repeat';
}
export class InterpolationMethod {
  static readonly RGB = 'rgb';
  static readonly LINEAR_RGB = 'linearRGB';
}

/** What beginBitmapFill reads of a BitmapData (this file does not import it). */
export interface BitmapFillSource {
  readonly width: number;
  readonly height: number;
  getPixel32(x: number, y: number): number;
}

/** One recorded call. The runtime's graphics plan turns a list of these into draw operations. */
export type GfxPrim =
  | { k: 'lineStyle'; width: number; color: number }
  | { k: 'lineOff' }
  | { k: 'beginFill'; color: number }
  | { k: 'endFill' }
  | { k: 'circle'; x: number; y: number; r: number }
  | { k: 'moveTo'; x: number; y: number }
  | { k: 'lineTo'; x: number; y: number };

/** Straight segments per curve; an ellipse uses six times as many. */
const CURVE_STEPS = 8;

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/**
 * `Sprite.graphics` and `Shape.graphics` (as3-coverage task 15.1, Requirement 14). It only records primitives and
 * draws nothing; the Player pushes them to the backend when `version` changes. `drawPath` is expanded here.
 */
export class Graphics {
  /** The recorded primitives, in call order. Read by the runtime; not part of the AS3 surface. */
  _prims: GfxPrim[] = [];
  /** Increments on every call, so the runtime can tell whether the content changed. */
  version = 0;
  /** A fill is open, and it already has a segment or circle (a further subpath makes Named_Limit `fill-multiple-subpaths`). */
  private _fillOpen = false;
  private _fillHasShape = false;
  /** Where the last moveTo or lineTo ended: a curve starts there. (0, 0) at first and after clear. */
  private _pen = { x: 0, y: 0 };

  lineStyle(thickness?: number, color = 0, ..._ignored: unknown[]): void {
    // Flash reads alpha, pixelHinting, scaleMode, caps, joints and miterLimit too (Requirement 14.12).
    if (arguments.length > 2) namedLimit('lineStyle-args', 'lineStyle: arguments after color are ignored');
    if (thickness === undefined || Number.isNaN(thickness)) this._prims.push({ k: 'lineOff' });
    else this._prims.push({ k: 'lineStyle', width: Math.min(255, Math.max(0, thickness)), color: num(color) });
    this.version++;
  }

  beginFill(color = 0, alpha = 1): void {
    // The alpha is accepted and not drawn (Requirement 14.12).
    if (alpha !== 1) namedLimit('beginFill-alpha', 'beginFill: an alpha other than 1 is not drawn');
    this._fillOpen = true;
    this._fillHasShape = false;
    this._prims.push({ k: 'beginFill', color: num(color) });
    this.version++;
  }

  /**
   * Drawn as a plain fill in the first colour of the gradient: gradients made by script are not drawn (Named_Limit
   * `gradient-fill-solid`). The other arguments are accepted and not used.
   */
  beginGradientFill(_type: string, colors: ArrayLike<number>, alphas?: ArrayLike<number> | null, ..._rest: unknown[]): void {
    namedLimit('gradient-fill-solid', 'beginGradientFill: a gradient made by script is drawn as one colour, its first');
    const a = alphas?.[0];
    this.beginFill(num(colors?.[0]), typeof a === 'number' ? a : 1);
  }

  /**
   * The bitmap is not drawn (Named_Limit `bitmap-fill-solid`). The shape is filled with one colour, the average of
   * up to 16 by 16 evenly spaced pixels of the bitmap, weighted by alpha. When the average alpha of those pixels is
   * under one half the shape gets no fill, so a mostly transparent bitmap (smoke, a glow) does not become a solid
   * block. matrix, repeat and smooth are accepted and not used.
   */
  beginBitmapFill(bitmap: BitmapFillSource, _matrix?: unknown, _repeat = true, _smooth = false): void {
    if (bitmap === null || bitmap === undefined) throw new TypeError('Error #2007: Parameter bitmap must be non-null.');
    namedLimit('bitmap-fill-solid', 'beginBitmapFill: the bitmap is not drawn; the shape gets its average colour, or no fill when the bitmap is mostly transparent');
    const w = Math.max(0, Math.trunc(num(bitmap.width)));
    const h = Math.max(0, Math.trunc(num(bitmap.height)));
    const nx = Math.min(16, w);
    const ny = Math.min(16, h);
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const argb = bitmap.getPixel32(Math.floor(((i + 0.5) * w) / nx), Math.floor(((j + 0.5) * h) / ny)) >>> 0;
        const pa = argb >>> 24;
        a += pa;
        r += ((argb >>> 16) & 0xff) * pa;
        g += ((argb >>> 8) & 0xff) * pa;
        b += (argb & 0xff) * pa;
      }
    }
    const samples = nx * ny;
    if (samples === 0 || a / samples < 127.5) {
      // A new fill ends the one before it; this one draws nothing.
      this.endFill();
      return;
    }
    this.beginFill((Math.round(r / a) << 16) | (Math.round(g / a) << 8) | Math.round(b / a));
  }

  endFill(): void {
    this._fillOpen = false;
    this._fillHasShape = false;
    this._prims.push({ k: 'endFill' });
    this.version++;
  }

  drawCircle(x: number, y: number, radius: number): void {
    this._noteSubpath(true);
    this._prims.push({ k: 'circle', x: num(x), y: num(y), r: Math.abs(num(radius)) });
    this.version++;
  }

  moveTo(x: number, y: number): void {
    this._noteSubpath(false);
    this._pen = { x: num(x), y: num(y) };
    this._prims.push({ k: 'moveTo', x: num(x), y: num(y) });
    this.version++;
  }

  lineTo(x: number, y: number): void {
    if (this._fillOpen) this._fillHasShape = true;
    this._pen = { x: num(x), y: num(y) };
    this._prims.push({ k: 'lineTo', x: num(x), y: num(y) });
    this.version++;
  }

  /** The four sides as lines, from (x, y) and back to it. */
  drawRect(x: number, y: number, width: number, height: number): void {
    const [l, t, r, b] = [num(x), num(y), num(x) + num(width), num(y) + num(height)];
    this.moveTo(l, t);
    this.lineTo(r, t);
    this.lineTo(r, b);
    this.lineTo(l, b);
    this.lineTo(l, t);
  }

  /** Drawn as drawRect: the corners are not rounded (Named_Limit `drawRoundRect-corners`). */
  drawRoundRect(x: number, y: number, width: number, height: number, _ellipseWidth = 0, _ellipseHeight = 0): void {
    namedLimit('drawRoundRect-corners', 'drawRoundRect: the corners are drawn square');
    this.drawRect(x, y, width, height);
  }

  /** The ellipse inside the box. A circle is drawn as one; another ellipse as 48 straight segments. */
  drawEllipse(x: number, y: number, width: number, height: number): void {
    const rx = num(width) / 2;
    const ry = num(height) / 2;
    const cx = num(x) + rx;
    const cy = num(y) + ry;
    if (rx === ry) {
      this.drawCircle(cx, cy, rx);
      return;
    }
    this.moveTo(cx + rx, cy);
    for (let i = 1; i <= CURVE_STEPS * 6; i++) {
      const a = (i / (CURVE_STEPS * 6)) * Math.PI * 2;
      this.lineTo(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
    }
  }

  /** A quadratic curve from the pen to the anchor, drawn as 8 straight segments. */
  curveTo(controlX: number, controlY: number, anchorX: number, anchorY: number): void {
    const { x: x0, y: y0 } = this._pen;
    const [cx, cy, ax, ay] = [num(controlX), num(controlY), num(anchorX), num(anchorY)];
    for (let i = 1; i <= CURVE_STEPS; i++) {
      const t = i / CURVE_STEPS;
      const u = 1 - t;
      this.lineTo(u * u * x0 + 2 * u * t * cx + t * t * ax, u * u * y0 + 2 * u * t * cy + t * t * ay);
    }
  }

  /** A cubic curve from the pen to the anchor, drawn as 8 straight segments. */
  cubicCurveTo(controlX1: number, controlY1: number, controlX2: number, controlY2: number, anchorX: number, anchorY: number): void {
    const { x: x0, y: y0 } = this._pen;
    const [x1, y1, x2, y2, x3, y3] = [num(controlX1), num(controlY1), num(controlX2), num(controlY2), num(anchorX), num(anchorY)];
    for (let i = 1; i <= CURVE_STEPS; i++) {
      const t = i / CURVE_STEPS;
      const u = 1 - t;
      this.lineTo(
        u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
      );
    }
  }

  /** A moveTo or circle inside a fill that already has a shape starts another subpath: drawn separately, no hole cut. */
  private _noteSubpath(isShape: boolean): void {
    if (!this._fillOpen) return;
    if (this._fillHasShape) namedLimit('fill-multiple-subpaths', 'a fill with more than one subpath is drawn as separate shapes; no hole is cut');
    if (isShape) this._fillHasShape = true;
  }

  /**
   * Command 1 is moveTo and command 2 is lineTo, two data values each. Any other command skips its data (it is
   * not skipped by one value, so a later command keeps its own pair) and records the Named_Limit once. The winding
   * is accepted and not used.
   */
  drawPath(commands: ArrayLike<number>, data: ArrayLike<number>, _winding: string = GraphicsPathWinding.EVEN_ODD): void {
    let at = 0;
    for (let i = 0; i < commands.length; i++) {
      const c = commands[i];
      if (c === 1) this.moveTo(data[at] as number, data[at + 1] as number);
      else if (c === 2) this.lineTo(data[at] as number, data[at + 1] as number);
      else namedLimit('drawPath-command', `drawPath: command ${String(c)} is not drawn and its data is skipped`);
      at += 2;
    }
    this.version++;
  }

  clear(): void {
    this._fillOpen = false;
    this._fillHasShape = false;
    this._pen = { x: 0, y: 0 };
    this._prims = [];
    this.version++;
  }
}
