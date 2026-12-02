import { ColorTransform } from './ColorTransform';
import { namedLimit } from './errorSink';
import { Matrix } from './Matrix';
import type { Matrix3D } from './Matrix3D';
import { Point } from './Point';

/** The stage width that ties fieldOfView to focalLength. The Shim does not know the real one; 500 is Flash's own example. */
const BASIS_WIDTH = 500;

/**
 * flash.geom.PerspectiveProjection: stored, not drawn. A converted project draws in two dimensions only, so the
 * values change nothing on screen; the Named_Limit `perspective-not-drawn` says so the first time one is made.
 *
 * `fieldOfView` (degrees, 55 at first) and `focalLength` follow each other as in Flash, focalLength =
 * (width / 2) / tan(fieldOfView / 2), but over a width of 500 and not the real stage width. `projectionCenter`
 * starts at (0, 0), where Flash starts at the centre of the stage. Chosen by us; not measured.
 */
export class PerspectiveProjection {
  private fov = 55;
  projectionCenter: Point = new Point(0, 0);
  constructor() {
    namedLimit('perspective-not-drawn', 'PerspectiveProjection and Matrix3D of a display object are stored and not drawn (no 3D)');
  }
  get fieldOfView(): number {
    return this.fov;
  }
  /** Flash takes more than 0 and less than 180; another value is ignored here (Flash throws). */
  set fieldOfView(v: number) {
    if (v > 0 && v < 180) this.fov = v;
  }
  get focalLength(): number {
    return BASIS_WIDTH / 2 / Math.tan((this.fov * Math.PI) / 360);
  }
  set focalLength(v: number) {
    if (v > 0) this.fov = (Math.atan(BASIS_WIDTH / 2 / v) * 360) / Math.PI;
  }
}

/** What a Transform reads and writes on the display object it belongs to. */
export interface TransformOwner {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  alpha: number;
}

/**
 * `transform` of a display object (flash.geom.Transform). `matrix` reads and sets the object's place, scale and
 * turn. `colorTransform` draws its alpha only. `perspectiveProjection` and `matrix3D` are kept and draw nothing.
 *
 * The root clip has a PerspectiveProjection from the start, as in Flash; another object gives null until one is set.
 */
export class Transform {
  private projection: PerspectiveProjection | null;
  private m3d: Matrix3D | null = null;
  private readonly owner: TransformOwner | null;
  private colour = new ColorTransform();
  constructor(isRoot: boolean, owner: TransformOwner | null = null) {
    this.projection = isRoot ? new PerspectiveProjection() : null;
    this.owner = owner;
  }
  /**
   * The object's place as a matrix, made from its x, y, scaleX, scaleY and rotation each time it is read: a copy, so
   * changing it changes nothing until it is assigned back.
   */
  get matrix(): Matrix {
    const o = this.owner;
    if (o === null) return new Matrix();
    const rad = (o.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return new Matrix(cos * o.scaleX, sin * o.scaleX, -sin * o.scaleY, cos * o.scaleY, o.x, o.y);
  }
  /**
   * Sets x, y, scaleX, scaleY and rotation from the matrix. A display object has no skew here: a matrix with skew
   * keeps its place, its x-axis turn and both scales, the skew is dropped, and the Named_Limit
   * `transform-matrix-skew` says so.
   */
  set matrix(m: Matrix) {
    const o = this.owner;
    if (o === null || m === null || m === undefined) return;
    const sx = Math.hypot(m.a, m.b);
    const det = m.a * m.d - m.b * m.c;
    const sy = sx === 0 ? Math.hypot(m.c, m.d) : det / sx;
    if (sx !== 0 && Math.abs(m.a * m.c + m.b * m.d) > 1e-9 * Math.max(1, sx * Math.abs(sy))) {
      namedLimit('transform-matrix-skew', 'transform.matrix: the skew of the matrix is not kept; place, turn and scale are');
    }
    o.x = m.tx;
    o.y = m.ty;
    o.scaleX = sx;
    o.scaleY = sy;
    o.rotation = sx === 0 ? 0 : (Math.atan2(m.b, m.a) * 180) / Math.PI;
  }
  /** A copy of the last one assigned, with the object's alpha as its alphaMultiplier. */
  get colorTransform(): ColorTransform {
    const c = this.colour;
    return new ColorTransform(c.redMultiplier, c.greenMultiplier, c.blueMultiplier, this.owner?.alpha ?? c.alphaMultiplier, c.redOffset, c.greenOffset, c.blueOffset, c.alphaOffset);
  }
  /**
   * Kept and read back. Only the alphaMultiplier is drawn, as the object's alpha; a colour change is not, and the
   * Named_Limit `transform-colortransform-not-drawn` says so the first time one is assigned.
   */
  set colorTransform(v: ColorTransform) {
    if (v === null || v === undefined) return;
    this.colour = new ColorTransform(v.redMultiplier, v.greenMultiplier, v.blueMultiplier, v.alphaMultiplier, v.redOffset, v.greenOffset, v.blueOffset, v.alphaOffset);
    if (this.owner !== null) this.owner.alpha = v.alphaMultiplier;
    const plain = v.redMultiplier === 1 && v.greenMultiplier === 1 && v.blueMultiplier === 1 && v.redOffset === 0 && v.greenOffset === 0 && v.blueOffset === 0 && v.alphaOffset === 0;
    if (!plain) namedLimit('transform-colortransform-not-drawn', 'transform.colorTransform: only the alpha multiplier is drawn; the colour change is kept and not drawn');
  }
  get perspectiveProjection(): PerspectiveProjection | null {
    return this.projection;
  }
  set perspectiveProjection(v: PerspectiveProjection | null) {
    this.projection = v;
  }
  get matrix3D(): Matrix3D | null {
    return this.m3d;
  }
  set matrix3D(v: Matrix3D | null) {
    if (v !== null) namedLimit('perspective-not-drawn', 'PerspectiveProjection and Matrix3D of a display object are stored and not drawn (no 3D)');
    this.m3d = v;
  }
}
