/**
 * flash.geom.Vector3D: x, y, z and w. Only x, y and z take part in length, add, subtract, dot and cross, as in Flash.
 *
 * Evidence: from the AS3 language reference as remembered; not measured against Flash or Ruffle.
 */
export class Vector3D {
  static get X_AXIS(): Vector3D {
    return new Vector3D(1, 0, 0);
  }
  static get Y_AXIS(): Vector3D {
    return new Vector3D(0, 1, 0);
  }
  static get Z_AXIS(): Vector3D {
    return new Vector3D(0, 0, 1);
  }
  x: number;
  y: number;
  z: number;
  w: number;
  constructor(x = 0, y = 0, z = 0, w = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }
  get length(): number {
    return Math.sqrt(this.lengthSquared);
  }
  get lengthSquared(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  add(a: Vector3D): Vector3D {
    return new Vector3D(this.x + a.x, this.y + a.y, this.z + a.z);
  }
  subtract(a: Vector3D): Vector3D {
    return new Vector3D(this.x - a.x, this.y - a.y, this.z - a.z);
  }
  incrementBy(a: Vector3D): void {
    this.x += a.x;
    this.y += a.y;
    this.z += a.z;
  }
  decrementBy(a: Vector3D): void {
    this.x -= a.x;
    this.y -= a.y;
    this.z -= a.z;
  }
  scaleBy(s: number): void {
    this.x *= s;
    this.y *= s;
    this.z *= s;
  }
  negate(): void {
    this.scaleBy(-1);
  }
  /** Scales to length 1 and returns the old length. A vector of length 0 is left unchanged. */
  normalize(): number {
    const len = this.length;
    if (len > 0) this.scaleBy(1 / len);
    return len;
  }
  dotProduct(a: Vector3D): number {
    return this.x * a.x + this.y * a.y + this.z * a.z;
  }
  /** The cross product, with w 1. */
  crossProduct(a: Vector3D): Vector3D {
    return new Vector3D(this.y * a.z - this.z * a.y, this.z * a.x - this.x * a.z, this.x * a.y - this.y * a.x, 1);
  }
  clone(): Vector3D {
    return new Vector3D(this.x, this.y, this.z, this.w);
  }
  copyFrom(a: Vector3D): void {
    this.x = a.x;
    this.y = a.y;
    this.z = a.z;
  }
  setTo(x: number, y: number, z: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
  }
  /** Compares x, y and z; w too when `allFour` is true. */
  equals(a: Vector3D, allFour = false): boolean {
    return this.x === a.x && this.y === a.y && this.z === a.z && (!allFour || this.w === a.w);
  }
  toString(): string {
    return `Vector3D(${this.x}, ${this.y}, ${this.z})`;
  }
  static distance(a: Vector3D, b: Vector3D): number {
    return a.subtract(b).length;
  }
}
