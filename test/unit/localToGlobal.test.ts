import { describe, expect, it } from 'vitest';
import { Point, Sprite, Stage } from '../../template/shim';
import { attachRoot } from '../../template/shim/internal';

function chain(): { root: Sprite; mid: Sprite; leaf: Sprite } {
  const stage = new Stage();
  const root = new Sprite();
  attachRoot(stage, root);
  const mid = new Sprite();
  const leaf = new Sprite();
  root.addChild(mid);
  mid.addChild(leaf);
  return { root, mid, leaf };
}

describe('DisplayObject.localToGlobal and globalToLocal', () => {
  it('adds the positions of the object and its parents', () => {
    const { mid, leaf } = chain();
    mid.x = 100;
    mid.y = 50;
    leaf.x = 10;
    leaf.y = 20;
    const g = leaf.localToGlobal(new Point(1, 2));
    expect(g).toBeInstanceOf(Point);
    expect([g.x, g.y]).toEqual([111, 72]);
    const l = leaf.globalToLocal(new Point(111, 72));
    expect([l.x, l.y]).toEqual([1, 2]);
  });

  it('applies scale and rotation of every level', () => {
    const { mid, leaf } = chain();
    mid.x = 100;
    mid.scaleX = 2;
    mid.scaleY = 3;
    leaf.x = 10;
    leaf.rotation = 90;
    // leaf: (5, 0) turns to (0, 5), then moves to (10, 5); mid: scales to (20, 15), then moves to (120, 15).
    const g = leaf.localToGlobal(new Point(5, 0));
    expect(g.x).toBeCloseTo(120, 9);
    expect(g.y).toBeCloseTo(15, 9);
    const l = leaf.globalToLocal(g);
    expect(l.x).toBeCloseTo(5, 9);
    expect(l.y).toBeCloseTo(0, 9);
  });

  it('does not change the point given, and works off the stage', () => {
    const s = new Sprite();
    s.x = 7;
    s.y = -3;
    const p = new Point(1, 1);
    const g = s.localToGlobal(p);
    expect([p.x, p.y]).toEqual([1, 1]);
    expect([g.x, g.y]).toEqual([8, -2]);
  });

  it('globalToLocal gives (0, 0) when a scale on the chain is 0', () => {
    const { mid, leaf } = chain();
    mid.scaleX = 0;
    const l = leaf.globalToLocal(new Point(40, 40));
    expect([l.x, l.y]).toEqual([0, 0]);
  });

  it('agrees with mouseX-style mapping of the root', () => {
    const { root } = chain();
    root.x = 30;
    root.scaleY = 0.5;
    const l = root.globalToLocal(new Point(40, 10));
    expect([l.x, l.y]).toEqual([10, 20]);
  });
});
