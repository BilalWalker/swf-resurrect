import { describe, expect, it } from "vitest";
import { ColorTransform } from "../../template/shim/ColorTransform";

const parts = (c: ColorTransform): number[] => [
  c.redMultiplier, c.greenMultiplier, c.blueMultiplier, c.alphaMultiplier,
  c.redOffset, c.greenOffset, c.blueOffset, c.alphaOffset,
];

describe("ColorTransform", () => {
  it("constructs as the identity, or from eight numbers", () => {
    expect(parts(new ColorTransform())).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
    expect(parts(new ColorTransform(1, 2, 3, 4, 5, 6, 7, 8))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it("color reads the three colour offsets as 0xRRGGBB", () => {
    expect(new ColorTransform(1, 1, 1, 1, 0x12, 0x34, 0x56, 99).color).toBe(0x123456);
    expect(new ColorTransform().color).toBe(0);
  });
  it("setting color sets the colour offsets, zeroes the colour multipliers and leaves alpha", () => {
    const c = new ColorTransform(1, 1, 1, 0.5, 0, 0, 0, 7);
    c.color = 0xff8001;
    expect(parts(c)).toEqual([0, 0, 0, 0.5, 255, 128, 1, 7]);
    expect(c.color).toBe(0xff8001);
  });
  it("concat multiplies the multipliers and adds the second's offsets through this one's multipliers", () => {
    const c = new ColorTransform(2, 3, 4, 0.5, 10, 20, 30, 40);
    c.concat(new ColorTransform(5, 6, 7, 0.5, 1, 2, 3, 4));
    expect(parts(c)).toEqual([10, 18, 28, 0.25, 12, 26, 42, 42]);
  });
  it("toString lists the eight fields", () => {
    expect(new ColorTransform().toString()).toBe(
      "(redMultiplier=1, greenMultiplier=1, blueMultiplier=1, alphaMultiplier=1, redOffset=0, greenOffset=0, blueOffset=0, alphaOffset=0)",
    );
  });
});
