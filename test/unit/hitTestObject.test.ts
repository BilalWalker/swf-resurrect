import { describe, expect, it } from 'vitest';
import { Shape, Sprite } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';

/** A shape whose content box is (0, 0, w, h) in its own space. */
function box(w: number, h: number, x = 0, y = 0): Shape {
  const s = new Shape();
  s._shapeBounds = { x: 0, y: 0, width: w, height: h };
  s.x = x;
  s.y = y;
  return s;
}

describe('DisplayObject.hitTestObject', () => {
  it('is true when the boxes overlap and false when they are apart or only touch', () => {
    const a = box(10, 10);
    expect(a.hitTestObject(box(10, 10, 5, 5))).toBe(true);
    expect(a.hitTestObject(box(10, 10, 20, 0))).toBe(false);
    expect(a.hitTestObject(box(10, 10, 0, 30))).toBe(false);
    expect(a.hitTestObject(box(10, 10, 10, 0))).toBe(false);
    expect(a.hitTestObject(a)).toBe(true);
    expect(box(10, 10, 5, 5).hitTestObject(a)).toBe(true);
  });

  it('compares in stage coordinates, through each parent chain and scale', () => {
    const left = new Sprite();
    const right = new Sprite();
    right.x = 100;
    const a = box(10, 10);
    const b = box(10, 10);
    left.addChild(a);
    right.addChild(b);
    expect(a.hitTestObject(b)).toBe(false);
    right.x = 5;
    expect(a.hitTestObject(b)).toBe(true);
    right.x = 15;
    expect(a.hitTestObject(b)).toBe(false);
    left.scaleX = 2;
    expect(a.hitTestObject(b)).toBe(true);
    // A container hits with the box of its children.
    expect(left.hitTestObject(right)).toBe(true);
    right.y = 50;
    expect(left.hitTestObject(right)).toBe(false);
  });

  it('takes the box of a rotated object, not its shape', () => {
    const a = box(10, 10);
    const b = box(100, 2, 12, 12);
    expect(a.hitTestObject(b)).toBe(false);
    b.rotation = 90;
    // Rotated a quarter turn about (12, 12) the bar covers x 10..12, y 12..112: still clear of a.
    expect(a.hitTestObject(b)).toBe(false);
    b.x = 11;
    b.y = 5;
    expect(a.hitTestObject(b)).toBe(true);
  });

  it('is false for an object without content, and throws for null', () => {
    const a = box(10, 10);
    expect(a.hitTestObject(new Sprite())).toBe(false);
    expect(new Sprite().hitTestObject(a)).toBe(false);
    expect(() => a.hitTestObject(null as never)).toThrow(/#2007/);
  });
});

describe('DisplayObject.hitTestPoint', () => {
  it('tests a stage point against the box, through the parent chain', () => {
    const holder = new Sprite();
    holder.x = 100;
    holder.y = 50;
    const a = box(10, 20, 5, 5);
    holder.addChild(a);
    expect(a.hitTestPoint(105, 55)).toBe(true);
    expect(a.hitTestPoint(114.9, 74.9)).toBe(true);
    expect(a.hitTestPoint(115, 60)).toBe(false);
    expect(a.hitTestPoint(104.9, 60)).toBe(false);
    expect(a.hitTestPoint(5, 5)).toBe(false);
    expect(holder.hitTestPoint(110, 60)).toBe(true);
    holder.scaleX = 2;
    expect(a.hitTestPoint(125, 60)).toBe(true);
    expect(new Sprite().hitTestPoint(0, 0)).toBe(false);
  });

  it('tests the box with shapeFlag true too, and names that limit', () => {
    const a = box(10, 10);
    takeNamedLimits();
    expect(a.hitTestPoint(5, 5)).toBe(true);
    expect(takeNamedLimits().map((l) => l.id)).not.toContain('hitTestPoint-shapeFlag-box');
    expect(a.hitTestPoint(5, 5, true)).toBe(true);
    expect(takeNamedLimits().map((l) => l.id)).toContain('hitTestPoint-shapeFlag-box');
  });
});

describe('DisplayObject.cacheAsBitmap', () => {
  it('starts false, is stored as a Boolean and is not listed by for-in', () => {
    const s = new Sprite();
    expect(s.cacheAsBitmap).toBe(false);
    s.cacheAsBitmap = true;
    expect(s.cacheAsBitmap).toBe(true);
    s.cacheAsBitmap = 0 as never;
    expect(s.cacheAsBitmap).toBe(false);
    const keys: string[] = [];
    for (const k in s) keys.push(k);
    expect(keys).not.toContain('cacheAsBitmap');
  });
});
