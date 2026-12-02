import { describe, expect, it } from "vitest";
import { ColorTransform } from "../../template/shim/ColorTransform";
import { takeNamedLimits } from "../../template/shim/errorSink";
import { Matrix } from "../../template/shim/Matrix";
import { Matrix3D } from "../../template/shim/Matrix3D";
import { Point } from "../../template/shim/Point";
import { Sprite } from "../../template/shim/Sprite";
import { PerspectiveProjection } from "../../template/shim/Transform";

describe("DisplayObject.transform, the 3D part", () => {
  it("is one object per display object", () => {
    const s = new Sprite();
    expect(s.transform).toBe(s.transform);
    expect(new Sprite().transform).not.toBe(s.transform);
  });
  it("the root clip has a PerspectiveProjection from the start; another object has none until one is set", () => {
    const root = new Sprite();
    root._isStageRoot = true;
    const pp = root.transform.perspectiveProjection;
    expect(pp).toBeInstanceOf(PerspectiveProjection);
    expect(pp!.fieldOfView).toBe(55);
    const other = new Sprite();
    expect(other.transform.perspectiveProjection).toBeNull();
    const mine = new PerspectiveProjection();
    other.transform.perspectiveProjection = mine;
    expect(other.transform.perspectiveProjection).toBe(mine);
  });
  it("keeps projectionCenter, and fieldOfView and focalLength follow each other", () => {
    const pp = new PerspectiveProjection();
    pp.projectionCenter = new Point(275, 200);
    expect([pp.projectionCenter.x, pp.projectionCenter.y]).toEqual([275, 200]);
    pp.fieldOfView = 90;
    expect(pp.focalLength).toBeCloseTo(250, 10);
    pp.focalLength = 250 / Math.tan(Math.PI / 6);
    expect(pp.fieldOfView).toBeCloseTo(60, 10);
    pp.fieldOfView = 0;
    pp.fieldOfView = 180;
    expect(pp.fieldOfView).toBeCloseTo(60, 10);
  });
  it("keeps matrix3D, and says once that nothing is drawn in 3D", () => {
    takeNamedLimits();
    const s = new Sprite();
    expect(s.transform.matrix3D).toBeNull();
    const m = new Matrix3D();
    s.transform.matrix3D = m;
    expect(s.transform.matrix3D).toBe(m);
    void new PerspectiveProjection();
    expect(takeNamedLimits().map((l) => l.id)).toEqual(["perspective-not-drawn"]);
  });
});

describe("DisplayObject.transform, matrix and colorTransform", () => {
  it("matrix reads the object's place, scale and turn, as a copy", () => {
    const s = new Sprite();
    s.x = 10;
    s.y = 20;
    s.scaleX = 2;
    s.scaleY = 3;
    s.rotation = 90;
    const m = s.transform.matrix;
    expect([m.tx, m.ty]).toEqual([10, 20]);
    expect(m.a).toBeCloseTo(0, 10);
    expect(m.b).toBeCloseTo(2, 10);
    expect(m.c).toBeCloseTo(-3, 10);
    expect(m.d).toBeCloseTo(0, 10);
    m.tx = 99;
    expect(s.x).toBe(10);
  });
  it("assigning a matrix sets x, y, scaleX, scaleY and rotation", () => {
    takeNamedLimits();
    const s = new Sprite();
    const m = new Matrix();
    m.createBox(2, 3, Math.PI / 2, 7, 8);
    s.transform.matrix = m;
    expect([s.x, s.y]).toEqual([7, 8]);
    expect(s.scaleX).toBeCloseTo(3, 10);
    expect(s.scaleY).toBeCloseTo(2, 10);
    expect(s.rotation).toBeCloseTo(90, 10);
    const back = s.transform.matrix;
    expect([back.a, back.b, back.c, back.d].map((n) => Math.round(n * 1e9) / 1e9)).toEqual([0, 3, -2, 0]);
    expect(takeNamedLimits().map((l) => l.id)).not.toContain("transform-matrix-skew");
  });
  it("a mirrored matrix keeps its mirror in scaleY; a skewed one is named", () => {
    takeNamedLimits();
    const s = new Sprite();
    s.transform.matrix = new Matrix(1, 0, 0, -1, 0, 0);
    expect([s.scaleX, s.scaleY, s.rotation]).toEqual([1, -1, 0]);
    s.transform.matrix = new Matrix(1, 0, 0.5, 1, 0, 0);
    expect(takeNamedLimits().map((l) => l.id)).toContain("transform-matrix-skew");
  });
  it("colorTransform draws its alpha multiplier, keeps the rest and says a colour change is not drawn", () => {
    takeNamedLimits();
    const s = new Sprite();
    s.transform.colorTransform = new ColorTransform(1, 1, 1, 0.5);
    expect(s.alpha).toBe(0.5);
    expect(takeNamedLimits().map((l) => l.id)).not.toContain("transform-colortransform-not-drawn");
    s.transform.colorTransform = new ColorTransform(1, 0, 0, 1, 0, 0, 255, 0);
    const c = s.transform.colorTransform;
    expect([c.greenMultiplier, c.blueOffset, c.alphaMultiplier, s.alpha]).toEqual([0, 255, 1, 1]);
    expect(takeNamedLimits().map((l) => l.id)).toContain("transform-colortransform-not-drawn");
    s.alpha = 0.25;
    expect(s.transform.colorTransform.alphaMultiplier).toBe(0.25);
  });
});
