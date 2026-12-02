import { describe, expect, it } from "vitest";
import { takeNamedLimits } from "../../template/shim/errorSink";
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
