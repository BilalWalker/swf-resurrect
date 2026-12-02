import { describe, expect, it } from "vitest";
import { Matrix } from "../../template/shim/Matrix";
import { Point } from "../../template/shim/Point";

const parts = (m: Matrix): number[] => [m.a, m.b, m.c, m.d, m.tx, m.ty];
const close = (got: number[], want: number[]): void => {
  expect(got.length).toBe(want.length);
  got.forEach((g, i) => expect(g, `index ${i}`).toBeCloseTo(want[i]!, 10));
};

describe("Matrix", () => {
  it("constructs as the identity, or from six numbers", () => {
    expect(parts(new Matrix())).toEqual([1, 0, 0, 1, 0, 0]);
    expect(parts(new Matrix(1, 2, 3, 4, 5, 6))).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("identity, setTo, copyFrom and clone", () => {
    const m = new Matrix(1, 2, 3, 4, 5, 6);
    const c = m.clone();
    expect(c).not.toBe(m);
    expect(parts(c)).toEqual(parts(m));
    m.identity();
    expect(parts(m)).toEqual([1, 0, 0, 1, 0, 0]);
    m.setTo(6, 5, 4, 3, 2, 1);
    expect(parts(m)).toEqual([6, 5, 4, 3, 2, 1]);
    m.copyFrom(c);
    expect(parts(m)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("translate moves tx and ty only", () => {
    const m = new Matrix(2, 0, 0, 3, 1, 1);
    m.translate(10, 20);
    expect(parts(m)).toEqual([2, 0, 0, 3, 11, 21]);
  });
  it("scale multiplies every column, the translation too", () => {
    const m = new Matrix(1, 2, 3, 4, 5, 6);
    m.scale(2, 10);
    expect(parts(m)).toEqual([2, 20, 6, 40, 10, 60]);
  });
  it("rotate turns the axes and the translation", () => {
    const m = new Matrix(1, 0, 0, 1, 10, 0);
    m.rotate(Math.PI / 2);
    close(parts(m), [0, 1, -1, 0, 0, 10]);
  });
  it("concat applies this matrix first, then the argument", () => {
    const m = new Matrix(1, 2, 3, 4, 5, 6);
    m.concat(new Matrix(7, 8, 9, 10, 11, 12));
    expect(parts(m)).toEqual([25, 28, 57, 64, 100, 112]);
    // A point through the product equals the point through each in turn.
    const first = new Matrix(1, 2, 3, 4, 5, 6);
    const second = new Matrix(7, 8, 9, 10, 11, 12);
    const p = new Point(3, -2);
    const step = second.transformPoint(first.transformPoint(p));
    const both = m.transformPoint(p);
    expect([both.x, both.y]).toEqual([step.x, step.y]);
  });
  it("invert undoes the matrix", () => {
    const m = new Matrix(2, 1, -1, 3, 5, -4);
    const inv = m.clone();
    inv.invert();
    const round = m.clone();
    round.concat(inv);
    close(parts(round), [1, 0, 0, 1, 0, 0]);
    const p = inv.transformPoint(m.transformPoint(new Point(7, 9)));
    close([p.x, p.y], [7, 9]);
  });
  it("invert of a matrix with determinant 0 gives the identity", () => {
    const m = new Matrix(1, 2, 2, 4, 5, 6);
    m.invert();
    expect(parts(m)).toEqual([1, 0, 0, 1, 0, 0]);
  });
  it("transformPoint adds the translation, deltaTransformPoint does not", () => {
    const m = new Matrix(1, 2, 3, 4, 5, 6);
    const p = m.transformPoint(new Point(10, 100));
    expect([p.x, p.y]).toEqual([315, 426]);
    const d = m.deltaTransformPoint(new Point(10, 100));
    expect([d.x, d.y]).toEqual([310, 420]);
  });
  it("createBox is identity, rotate, scale, then the translation", () => {
    const m = new Matrix(9, 9, 9, 9, 9, 9);
    m.createBox(2, 3);
    expect(parts(m)).toEqual([2, 0, 0, 3, 0, 0]);
    m.createBox(2, 3, Math.PI / 2, 7, 8);
    close(parts(m), [0, 3, -2, 0, 7, 8]);
  });
  it("createGradientBox scales by the size over 1638.4 and centres the box", () => {
    const m = new Matrix();
    m.createGradientBox(1638.4, 3276.8, 0, 10, 20);
    expect(parts(m)).toEqual([1, 0, 0, 2, 10 + 819.2, 20 + 1638.4]);
  });
  it("toString lists the six fields", () => {
    expect(new Matrix(1, 2, 3, 4, 5, 6).toString()).toBe("(a=1, b=2, c=3, d=4, tx=5, ty=6)");
  });
});
