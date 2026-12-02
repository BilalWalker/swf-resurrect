import { namedLimit } from './errorSink';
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

/**
 * `transform` of a display object (flash.geom.Transform), its 3D part only: `perspectiveProjection` and `matrix3D`
 * are kept and read back, and draw nothing. `matrix` and `colorTransform` are not here yet.
 *
 * The root clip has a PerspectiveProjection from the start, as in Flash; another object gives null until one is set.
 */
export class Transform {
  private projection: PerspectiveProjection | null;
  private m3d: Matrix3D | null = null;
  constructor(isRoot: boolean) {
    this.projection = isRoot ? new PerspectiveProjection() : null;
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
