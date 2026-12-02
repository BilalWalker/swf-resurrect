import { Point } from './Point';

/**
 * flash.geom.Matrix: x' = a*x + c*y + tx, y' = b*x + d*y + ty.
 *
 * Evidence: the formulas are those of the AS1/2 class in template/avm1/geom.ts, which is checked against
 * Ruffle's avm1 `matrix` test (test/unit/avm1Runtime.geom.test.ts). The AS3 class itself was not measured
 * against Flash or Ruffle. A matrix with determinant 0 inverts to the identity, as there.
 */
export class Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
  constructor(a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0) {
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    this.tx = tx;
    this.ty = ty;
  }
  clone(): Matrix {
    return new Matrix(this.a, this.b, this.c, this.d, this.tx, this.ty);
  }
  copyFrom(m: Matrix): void {
    this.setTo(m.a, m.b, m.c, m.d, m.tx, m.ty);
  }
  setTo(a: number, b: number, c: number, d: number, tx: number, ty: number): void {
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    this.tx = tx;
    this.ty = ty;
  }
  identity(): void {
    this.setTo(1, 0, 0, 1, 0, 0);
  }
  /** This matrix, then `m`: a point goes through this one first. */
  concat(m: Matrix): void {
    const { a, b, c, d, tx, ty } = this;
    this.setTo(
      a * m.a + b * m.c,
      a * m.b + b * m.d,
      c * m.a + d * m.c,
      c * m.b + d * m.d,
      tx * m.a + ty * m.c + m.tx,
      tx * m.b + ty * m.d + m.ty,
    );
  }
  invert(): void {
    const { a, b, c, d, tx, ty } = this;
    const det = a * d - b * c;
    if (det === 0) {
      this.identity();
      return;
    }
    const ia = d / det;
    const ib = -b / det;
    const ic = -c / det;
    const id = a / det;
    this.setTo(ia, ib, ic, id, -(ia * tx + ic * ty), -(ib * tx + id * ty));
  }
  /** Rotates by `angle` radians, after what the matrix already does. */
  rotate(angle: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    this.concat(new Matrix(cos, sin, -sin, cos, 0, 0));
  }
  scale(sx: number, sy: number): void {
    this.concat(new Matrix(sx, 0, 0, sy, 0, 0));
  }
  translate(dx: number, dy: number): void {
    this.tx += dx;
    this.ty += dy;
  }
  transformPoint(p: Point): Point {
    return new Point(this.a * p.x + this.c * p.y + this.tx, this.b * p.x + this.d * p.y + this.ty);
  }
  /** As transformPoint, without the translation. */
  deltaTransformPoint(p: Point): Point {
    return new Point(this.a * p.x + this.c * p.y, this.b * p.x + this.d * p.y);
  }
  /** Identity, rotate, scale, then the translation. */
  createBox(scaleX: number, scaleY: number, rotation = 0, tx = 0, ty = 0): void {
    this.identity();
    this.rotate(rotation);
    this.scale(scaleX, scaleY);
    this.tx = tx;
    this.ty = ty;
  }
  /** The matrix that Graphics.beginGradientFill expects for a gradient of this size (1638.4 is the gradient square's side). */
  createGradientBox(width: number, height: number, rotation = 0, tx = 0, ty = 0): void {
    this.createBox(width / 1638.4, height / 1638.4, rotation, tx + width / 2, ty + height / 2);
  }
  toString(): string {
    return `(a=${this.a}, b=${this.b}, c=${this.c}, d=${this.d}, tx=${this.tx}, ty=${this.ty})`;
  }
}
