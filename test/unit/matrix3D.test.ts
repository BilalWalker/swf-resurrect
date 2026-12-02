import { describe, expect, it } from "vitest";
import { Matrix3D } from "../../template/shim/Matrix3D";
import { Vector3D } from "../../template/shim/Vector3D";

const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const xyz = (v: Vector3D): number[] => [v.x, v.y, v.z];
const close = (got: number[], want: number[]): void => {
  expect(got.length).toBe(want.length);
  got.forEach((g, i) => expect(g, `index ${i}`).toBeCloseTo(want[i]!, 10));
};

describe("Vector3D", () => {
  it("length, add, subtract, dot and cross use x, y and z", () => {
    const a = new Vector3D(1, 2, 2, 9);
    expect(a.length).toBe(3);
    expect(xyz(a.add(new Vector3D(1, 1, 1)))).toEqual([2, 3, 3]);
    expect(xyz(a.subtract(new Vector3D(1, 1, 1)))).toEqual([0, 1, 1]);
    expect(a.dotProduct(new Vector3D(2, 0, 1))).toBe(4);
    expect(xyz(Vector3D.X_AXIS.crossProduct(Vector3D.Y_AXIS))).toEqual([0, 0, 1]);
  });
  it("normalize returns the old length; a zero vector stays", () => {
    const a = new Vector3D(0, 3, 4);
    expect(a.normalize()).toBe(5);
    close(xyz(a), [0, 0.6, 0.8]);
    const z = new Vector3D();
    expect(z.normalize()).toBe(0);
    expect(xyz(z)).toEqual([0, 0, 0]);
  });
  it("the axis constants are new vectors each time", () => {
    Vector3D.X_AXIS.x = 5;
    expect(Vector3D.X_AXIS.x).toBe(1);
  });
});

describe("Matrix3D", () => {
  it("constructs as the identity, or from 16 numbers; rawData is a copy", () => {
    expect(new Matrix3D().rawData).toEqual(ID);
    const raw = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
    const m = new Matrix3D(raw);
    expect(m.rawData).toEqual(raw);
    m.rawData[0] = 99;
    expect(m.rawData[0]).toBe(1);
    expect(new Matrix3D([1, 2, 3]).rawData).toEqual(ID);
    m.identity();
    expect(m.rawData).toEqual(ID);
  });
  it("keeps the translation in rawData 12, 13 and 14, and in position", () => {
    const m = new Matrix3D();
    m.appendTranslation(10, 20, 30);
    expect(m.rawData.slice(12, 15)).toEqual([10, 20, 30]);
    expect(xyz(m.position)).toEqual([10, 20, 30]);
    expect(xyz(m.transformVector(new Vector3D(1, 2, 3)))).toEqual([11, 22, 33]);
    expect(xyz(m.deltaTransformVector(new Vector3D(1, 2, 3)))).toEqual([1, 2, 3]);
  });
  it("append applies the change after the matrix, prepend before it", () => {
    const after = new Matrix3D();
    after.appendScale(2, 2, 2);
    after.appendTranslation(10, 0, 0);
    // scale, then move: (1, 0, 0) -> (2, 0, 0) -> (12, 0, 0)
    expect(xyz(after.transformVector(new Vector3D(1, 0, 0)))).toEqual([12, 0, 0]);
    const before = new Matrix3D();
    before.appendScale(2, 2, 2);
    before.prependTranslation(10, 0, 0);
    // move, then scale: (1, 0, 0) -> (11, 0, 0) -> (22, 0, 0)
    expect(xyz(before.transformVector(new Vector3D(1, 0, 0)))).toEqual([22, 0, 0]);
    const s = new Matrix3D();
    s.prependScale(1, 2, 3);
    expect(xyz(s.transformVector(new Vector3D(1, 1, 1)))).toEqual([1, 2, 3]);
  });
  it("append and prepend of a matrix agree with the single steps", () => {
    const move = new Matrix3D();
    move.appendTranslation(10, 0, 0);
    const scale = new Matrix3D();
    scale.appendScale(2, 2, 2);
    const a = scale.clone();
    a.append(move);
    expect(xyz(a.transformVector(new Vector3D(1, 0, 0)))).toEqual([12, 0, 0]);
    const p = scale.clone();
    p.prepend(move);
    expect(xyz(p.transformVector(new Vector3D(1, 0, 0)))).toEqual([22, 0, 0]);
  });
  it("appendRotation turns about an axis, and about a pivot when given", () => {
    const m = new Matrix3D();
    m.appendRotation(90, Vector3D.Z_AXIS);
    close(xyz(m.transformVector(new Vector3D(1, 0, 0))), [0, 1, 0]);
    const x = new Matrix3D();
    x.appendRotation(90, Vector3D.X_AXIS);
    close(xyz(x.transformVector(new Vector3D(0, 1, 0))), [0, 0, 1]);
    const pv = new Matrix3D();
    pv.appendRotation(180, new Vector3D(0, 0, 5), new Vector3D(10, 0, 0));
    close(xyz(pv.transformVector(new Vector3D(11, 0, 0))), [9, 0, 0]);
    const pre = new Matrix3D();
    pre.appendTranslation(5, 0, 0);
    pre.prependRotation(90, Vector3D.Z_AXIS);
    close(xyz(pre.transformVector(new Vector3D(1, 0, 0))), [5, 1, 0]);
  });
  it("a rotation about an axis of length 0 changes nothing", () => {
    const m = new Matrix3D();
    m.appendRotation(90, new Vector3D());
    expect(m.rawData).toEqual(ID);
  });
  it("clone and copyFrom copy the numbers; determinant and transpose", () => {
    const m = new Matrix3D();
    m.appendScale(2, 3, 4);
    m.appendTranslation(1, 2, 3);
    expect(m.determinant).toBe(24);
    const c = m.clone();
    c.identity();
    expect(m.rawData[0]).toBe(2);
    c.copyFrom(m);
    expect(c.rawData).toEqual(m.rawData);
    c.transpose();
    expect([c.rawData[3], c.rawData[7], c.rawData[11]]).toEqual([1, 2, 3]);
  });
});
