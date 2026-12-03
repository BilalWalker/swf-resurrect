import { describe, expect, it } from "vitest";
import { Point } from "../../template/shim/Point";
import { Rectangle } from "../../template/shim/Rectangle";

const t = (r: Rectangle): number[] => [r.x, r.y, r.width, r.height];

describe("Rectangle: corners and size", () => {
  it("gives topLeft, bottomRight and size as new Points each time", () => {
    const r = new Rectangle(10, 20, 30, 40);
    expect(r.topLeft).toBeInstanceOf(Point);
    expect([r.topLeft.x, r.topLeft.y]).toEqual([10, 20]);
    expect([r.bottomRight.x, r.bottomRight.y]).toEqual([40, 60]);
    expect([r.size.x, r.size.y]).toEqual([30, 40]);
    expect(r.topLeft).not.toBe(r.topLeft);
    r.topLeft.x = 99;
    expect(r.x).toBe(10);
  });

  it("moves the corner and keeps the opposite one when topLeft is set", () => {
    const r = new Rectangle(10, 20, 30, 40);
    r.topLeft = new Point(0, 30);
    expect(t(r)).toEqual([0, 30, 40, 30]);
    expect([r.right, r.bottom]).toEqual([40, 60]);
  });

  it("changes the size and keeps the top-left corner when bottomRight or size is set", () => {
    const r = new Rectangle(10, 20, 30, 40);
    r.bottomRight = new Point(15, 25);
    expect(t(r)).toEqual([10, 20, 5, 5]);
    r.size = new Point(7, 8);
    expect(t(r)).toEqual([10, 20, 7, 8]);
  });
});

describe("Rectangle: contains", () => {
  const r = new Rectangle(10, 20, 30, 40);

  it("takes the left and top edges and leaves out the right and bottom edges", () => {
    expect(r.contains(10, 20)).toBe(true);
    expect(r.contains(39.9, 59.9)).toBe(true);
    expect(r.contains(40, 30)).toBe(false);
    expect(r.contains(20, 60)).toBe(false);
    expect(r.contains(9.9, 30)).toBe(false);
    expect(r.containsPoint(new Point(10, 20))).toBe(true);
    expect(r.containsPoint(new Point(40, 60))).toBe(false);
  });

  it("contains a rectangle that lies inside, its far edges allowed on this one's", () => {
    expect(r.containsRect(new Rectangle(10, 20, 30, 40))).toBe(true);
    expect(r.containsRect(new Rectangle(15, 25, 5, 5))).toBe(true);
    expect(r.containsRect(new Rectangle(15, 25, 30, 5))).toBe(false);
    expect(r.containsRect(new Rectangle(5, 25, 10, 5))).toBe(false);
  });

  it("contains nothing when it is empty", () => {
    expect(new Rectangle(0, 0, 0, 10).contains(0, 5)).toBe(false);
  });
});

describe("Rectangle: union and empty", () => {
  it("is empty when the width or the height is 0 or less", () => {
    expect(new Rectangle(1, 2, 0, 5).isEmpty()).toBe(true);
    expect(new Rectangle(1, 2, 5, -1).isEmpty()).toBe(true);
    expect(new Rectangle(1, 2, 5, 5).isEmpty()).toBe(false);
  });

  it("gives the smallest rectangle that holds both", () => {
    expect(t(new Rectangle(0, 0, 10, 10).union(new Rectangle(20, 5, 10, 10)))).toEqual([0, 0, 30, 15]);
    expect(t(new Rectangle(5, 5, 2, 2).union(new Rectangle(0, 0, 10, 10)))).toEqual([0, 0, 10, 10]);
  });

  it("gives a copy of the other when one of the two is empty", () => {
    const a = new Rectangle(5, 6, 7, 8);
    const empty = new Rectangle(100, 100, 0, 0);
    const u1 = a.union(empty);
    const u2 = empty.union(a);
    expect(t(u1)).toEqual([5, 6, 7, 8]);
    expect(t(u2)).toEqual([5, 6, 7, 8]);
    expect(u1).not.toBe(a);
    expect(u2).not.toBe(a);
  });

  it("setEmpty sets all four to 0", () => {
    const r = new Rectangle(1, 2, 3, 4);
    r.setEmpty();
    expect(t(r)).toEqual([0, 0, 0, 0]);
  });
});

describe("Rectangle: copies and changes in place", () => {
  it("clone is an equal rectangle of its own; equals compares the four values", () => {
    const r = new Rectangle(1, 2, 3, 4);
    const c = r.clone();
    expect(c).not.toBe(r);
    expect(c).toBeInstanceOf(Rectangle);
    expect(c.equals(r)).toBe(true);
    c.width = 9;
    expect(c.equals(r)).toBe(false);
    expect(r.width).toBe(3);
  });

  it("setTo and copyFrom set the four values", () => {
    const r = new Rectangle();
    r.setTo(1, 2, 3, 4);
    expect(t(r)).toEqual([1, 2, 3, 4]);
    const o = new Rectangle();
    o.copyFrom(r);
    expect(t(o)).toEqual([1, 2, 3, 4]);
  });

  it("inflate grows on both sides of each axis; inflatePoint takes the amounts from a Point", () => {
    const r = new Rectangle(10, 10, 20, 20);
    r.inflate(2, 3);
    expect(t(r)).toEqual([8, 7, 24, 26]);
    r.inflatePoint(new Point(-2, -3));
    expect(t(r)).toEqual([10, 10, 20, 20]);
  });

  it("offsetPoint moves by a Point", () => {
    const r = new Rectangle(1, 2, 3, 4);
    r.offsetPoint(new Point(10, -2));
    expect(t(r)).toEqual([11, 0, 3, 4]);
  });

  it("prints as (x=, y=, w=, h=)", () => {
    expect(new Rectangle(1, 2.5, 3, 4).toString()).toBe("(x=1, y=2.5, w=3, h=4)");
    expect(String(new Rectangle())).toBe("(x=0, y=0, w=0, h=0)");
  });
});
