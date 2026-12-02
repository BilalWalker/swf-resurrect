import { Vector3D } from './Vector3D';

/**
 * flash.geom.Matrix3D: a 4 by 4 matrix for computation. Nothing is drawn in 3D: no display object reads one.
 *
 * `rawData` holds 16 numbers, column by column: a point (x, y, z) goes to
 *   x' = r[0]*x + r[4]*y + r[8]*z  + r[12]
 *   y' = r[1]*x + r[5]*y + r[9]*z  + r[13]
 *   z' = r[2]*x + r[6]*y + r[10]*z + r[14]
 * so the translation is r[12], r[13], r[14]. `append(m)` applies `m` after this matrix; `prepend(m)` applies it
 * before.
 *
 * Evidence: layout and order from the AS3 language reference as remembered; not measured against Flash or Ruffle.
 */
const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** `after` times `first`, both column by column: a point goes through `first`, then through `after`. */
function product(after: readonly number[], first: readonly number[]): number[] {
  const out: number[] = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += after[k * 4 + row]! * first[col * 4 + k]!;
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function translation(x: number, y: number, z: number): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

function scaling(x: number, y: number, z: number): number[] {
  return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
}

/** A turn of `degrees` about `axis` (made length 1 here) through `pivot`. An axis of length 0 gives the identity. */
function rotation(degrees: number, axis: Vector3D, pivot: Vector3D | null): number[] {
  const len = axis.length;
  if (len === 0) return IDENTITY.slice();
  const x = axis.x / len;
  const y = axis.y / len;
  const z = axis.z / len;
  const rad = (degrees * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const t = 1 - c;
  const turn = [
    c + x * x * t, x * y * t + z * s, x * z * t - y * s, 0,
    x * y * t - z * s, c + y * y * t, y * z * t + x * s, 0,
    x * z * t + y * s, y * z * t - x * s, c + z * z * t, 0,
    0, 0, 0, 1,
  ];
  if (pivot === null) return turn;
  return product(translation(pivot.x, pivot.y, pivot.z), product(turn, translation(-pivot.x, -pivot.y, -pivot.z)));
}

export class Matrix3D {
  private raw: number[];
  /** The identity, or the 16 numbers of `v`. A list of another length gives the identity. */
  constructor(v: readonly number[] | null = null) {
    this.raw = v !== null && v.length === 16 ? Array.from(v) : IDENTITY.slice();
  }
  /** A copy: changing the returned list does not change the matrix. */
  get rawData(): number[] {
    return this.raw.slice();
  }
  /** Takes 16 numbers; a list of another length is ignored. */
  set rawData(v: readonly number[]) {
    if (v.length === 16) this.raw = Array.from(v);
  }
  /** The translation, as a new vector. */
  get position(): Vector3D {
    return new Vector3D(this.raw[12], this.raw[13], this.raw[14]);
  }
  set position(p: Vector3D) {
    this.raw[12] = p.x;
    this.raw[13] = p.y;
    this.raw[14] = p.z;
  }
  get determinant(): number {
    const m = this.raw as readonly number[] as number[];
    const a = (i: number): number => m[i]!;
    return (
      (a(0) * a(5) - a(4) * a(1)) * (a(10) * a(15) - a(14) * a(11)) -
      (a(0) * a(9) - a(8) * a(1)) * (a(6) * a(15) - a(14) * a(7)) +
      (a(0) * a(13) - a(12) * a(1)) * (a(6) * a(11) - a(10) * a(7)) +
      (a(4) * a(9) - a(8) * a(5)) * (a(2) * a(15) - a(14) * a(3)) -
      (a(4) * a(13) - a(12) * a(5)) * (a(2) * a(11) - a(10) * a(3)) +
      (a(8) * a(13) - a(12) * a(9)) * (a(2) * a(7) - a(6) * a(3))
    );
  }
  identity(): void {
    this.raw = IDENTITY.slice();
  }
  clone(): Matrix3D {
    return new Matrix3D(this.raw);
  }
  copyFrom(m: Matrix3D): void {
    this.raw = m.rawData;
  }
  /** Applies `lhs` after this matrix. */
  append(lhs: Matrix3D): void {
    this.raw = product(lhs.raw, this.raw);
  }
  /** Applies `rhs` before this matrix. */
  prepend(rhs: Matrix3D): void {
    this.raw = product(this.raw, rhs.raw);
  }
  appendTranslation(x: number, y: number, z: number): void {
    this.raw = product(translation(x, y, z), this.raw);
  }
  prependTranslation(x: number, y: number, z: number): void {
    this.raw = product(this.raw, translation(x, y, z));
  }
  appendScale(xScale: number, yScale: number, zScale: number): void {
    this.raw = product(scaling(xScale, yScale, zScale), this.raw);
  }
  prependScale(xScale: number, yScale: number, zScale: number): void {
    this.raw = product(this.raw, scaling(xScale, yScale, zScale));
  }
  /** Turns by `degrees` about `axis`, through `pivotPoint` when given, after what the matrix already does. */
  appendRotation(degrees: number, axis: Vector3D, pivotPoint: Vector3D | null = null): void {
    this.raw = product(rotation(degrees, axis, pivotPoint), this.raw);
  }
  prependRotation(degrees: number, axis: Vector3D, pivotPoint: Vector3D | null = null): void {
    this.raw = product(this.raw, rotation(degrees, axis, pivotPoint));
  }
  /** The point through the matrix, translation included; w of the result is that of the full product. */
  transformVector(v: Vector3D): Vector3D {
    const r = this.raw as readonly number[] as number[];
    return new Vector3D(
      r[0]! * v.x + r[4]! * v.y + r[8]! * v.z + r[12]!,
      r[1]! * v.x + r[5]! * v.y + r[9]! * v.z + r[13]!,
      r[2]! * v.x + r[6]! * v.y + r[10]! * v.z + r[14]!,
      r[3]! * v.x + r[7]! * v.y + r[11]! * v.z + r[15]!,
    );
  }
  /** As transformVector, without the translation. */
  deltaTransformVector(v: Vector3D): Vector3D {
    const r = this.raw as readonly number[] as number[];
    return new Vector3D(
      r[0]! * v.x + r[4]! * v.y + r[8]! * v.z,
      r[1]! * v.x + r[5]! * v.y + r[9]! * v.z,
      r[2]! * v.x + r[6]! * v.y + r[10]! * v.z,
      0,
    );
  }
  /** Swaps rows and columns. */
  transpose(): void {
    const r = this.raw;
    const out: number[] = [];
    for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) out.push(r[row * 4 + col]!);
    this.raw = out;
  }
}
