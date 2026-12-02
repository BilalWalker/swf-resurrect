import { describe, expect, it } from 'vitest';
import { MouseEvent } from '../../template/shim/events';
import { Graphics } from '../../template/shim/Graphics';
import { setPointerPosition } from '../../template/shim/pointerState';
import { Sprite } from '../../template/shim/Sprite';
import { Stage } from '../../template/shim/Stage';

const path = (g: Graphics): [string, number, number][] =>
  g._prims.flatMap((p) => (p.k === 'moveTo' || p.k === 'lineTo' ? [[p.k, p.x, p.y] as [string, number, number]] : []));

describe('Graphics shapes made of lines', () => {
  it('drawRect is the four sides, from the corner and back to it', () => {
    const g = new Graphics();
    g.drawRect(10, 20, 30, 40);
    expect(path(g)).toEqual([
      ['moveTo', 10, 20],
      ['lineTo', 40, 20],
      ['lineTo', 40, 60],
      ['lineTo', 10, 60],
      ['lineTo', 10, 20],
    ]);
  });
  it('drawRoundRect draws the same rectangle', () => {
    const a = new Graphics();
    a.drawRoundRect(1, 2, 3, 4, 5, 5);
    const b = new Graphics();
    b.drawRect(1, 2, 3, 4);
    expect(path(a)).toEqual(path(b));
  });
  it('curveTo starts at the pen, ends at the anchor and bends toward the control point', () => {
    const g = new Graphics();
    g.moveTo(0, 0);
    g.curveTo(50, 100, 100, 0);
    const p = path(g);
    expect(p.length).toBe(9);
    expect(p[8]).toEqual(['lineTo', 100, 0]);
    // The middle of a quadratic curve: a quarter of each end and half of the control point.
    expect(p[4]).toEqual(['lineTo', 50, 50]);
  });
  it('cubicCurveTo ends at the anchor; a further curve starts where the last one ended', () => {
    const g = new Graphics();
    g.moveTo(0, 0);
    g.cubicCurveTo(0, 10, 10, 10, 10, 0);
    g.curveTo(15, 0, 20, 0);
    const p = path(g);
    expect(p[8]).toEqual(['lineTo', 10, 0]);
    expect(p[9]![1]).toBeGreaterThan(10);
    expect(p[16]).toEqual(['lineTo', 20, 0]);
  });
  it('drawEllipse of a square box is a circle; another box is a closed ring of lines inside it', () => {
    const c = new Graphics();
    c.drawEllipse(0, 0, 20, 20);
    expect(c._prims).toEqual([{ k: 'circle', x: 10, y: 10, r: 10 }]);
    const e = new Graphics();
    e.drawEllipse(0, 0, 40, 20);
    const p = path(e);
    expect(p[0]).toEqual(['moveTo', 40, 10]);
    expect(p[p.length - 1]![1]).toBeCloseTo(40, 9);
    expect(p[p.length - 1]![2]).toBeCloseTo(10, 9);
    for (const [, x, y] of p) {
      expect(x).toBeGreaterThanOrEqual(-1e-9);
      expect(x).toBeLessThanOrEqual(40 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeLessThanOrEqual(20 + 1e-9);
    }
  });
  it('clear puts the pen back at the origin', () => {
    const g = new Graphics();
    g.moveTo(50, 50);
    g.clear();
    g.curveTo(0, 0, 8, 0);
    // From (0, 0): the first of 8 steps of a curve to (8, 0) with its control point at the origin.
    expect(path(g)[0]).toEqual(['lineTo', 0.125, 0]);
  });
});

describe('Stage size, mouse event coordinates and stored input properties', () => {
  it('a Stage has stageWidth and stageHeight, 0 until the Player sets them', () => {
    const s = new Stage();
    expect([s.stageWidth, s.stageHeight]).toEqual([0, 0]);
    s.stageWidth = 550;
    expect(s.stageWidth).toBe(550);
  });
  it('a MouseEvent carries the pointer position of the moment it was made', () => {
    setPointerPosition(120, 45);
    const e = new MouseEvent(MouseEvent.CLICK);
    setPointerPosition(0, 0);
    expect([e.stageX, e.stageY]).toEqual([120, 45]);
    // With no target the local position is the stage position.
    expect([e.localX, e.localY]).toEqual([120, 45]);
  });
  it('localX and localY are in the coordinates of the target', () => {
    const s = new Sprite();
    s.x = 100;
    s.y = 40;
    setPointerPosition(120, 45);
    let seen: number[] = [];
    s.addEventListener(MouseEvent.CLICK, (ev) => {
      const m = ev as MouseEvent;
      seen = [m.localX, m.localY, m.stageX, m.stageY];
    });
    s.dispatchEvent(new MouseEvent(MouseEvent.CLICK));
    expect(seen).toEqual([20, 5, 120, 45]);
    setPointerPosition(0, 0);
  });
  it('tabChildren is kept and read back on a container and on the Stage, with stageFocusRect and focus', () => {
    const s = new Sprite();
    expect([s.tabChildren, s.mouseChildren]).toEqual([true, true]);
    s.tabChildren = false;
    expect(s.tabChildren).toBe(false);
    const stage = new Stage();
    expect([stage.tabChildren, stage.stageFocusRect, stage.focus]).toEqual([true, true, null]);
    stage.tabChildren = false;
    stage.stageFocusRect = false;
    stage.focus = s;
    expect([stage.tabChildren, stage.stageFocusRect, stage.focus]).toEqual([false, false, s]);
  });
  it('contextMenu, tabEnabled, tabIndex, doubleClickEnabled and focusRect are kept and read back', () => {
    const s = new Sprite();
    expect([s.contextMenu, s.tabEnabled, s.tabIndex, s.doubleClickEnabled, s.focusRect]).toEqual([null, false, -1, false, null]);
    const menu = {};
    s.contextMenu = menu;
    s.doubleClickEnabled = true;
    expect([s.contextMenu === menu, s.doubleClickEnabled]).toEqual([true, true]);
  });
});
