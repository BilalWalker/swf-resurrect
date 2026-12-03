// A timeline shape is hit where it has paint, not over its whole bounding box: an overlay with a hole lets a press
// through the hole reach what is below.
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { hitTest, inOutline } from '../../template/runtime/hitTest';
import { Player } from '../../template/runtime/player';
import type { DisplayListEntry, SceneJson } from '../../template/runtime/scene';
import type { ShapeJson } from '../../template/runtime/shapeJson';
import { outlineOf } from '../../template/runtime/stageTree';
import type { DisplayObject } from '../../template/shim/DisplayObject';
import { MouseEvent } from '../../template/shim/events';
import { FakeBackend } from '../support/fakeBackend';

const ID_CT: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];
function entry(depth: number, symbolId: number, tx = 0, ty = 0): DisplayListEntry {
  return { depth, symbolId, matrix: [1, 0, 0, 1, tx, ty], colorTransform: ID_CT, name: '' };
}
const sprite = (list: DisplayListEntry[]): SceneJson['symbols'][string] => ({ type: 'sprite', frameCount: 1, frames: [list], labels: [] });
const SOLID = { kind: 'solid', color: '#000000', alpha: 1 } as const;
const rect = (x0: number, y0: number, x1: number, y1: number): ShapeJson['paths'][number]['contours'][number]['outer'] => [
  ['M', x0, y0], ['L', x1, y0], ['L', x1, y1], ['L', x0, y1], ['L', x0, y0], ['Z'],
];

/** A border from (-50, -50) to (350, 350) with a hole from (50, 50) to (250, 250). */
const BORDER: ShapeJson = {
  formatVersion: 1,
  paths: [{ contours: [{ outer: rect(-50, -50, 350, 350), holes: [rect(50, 50, 250, 250)] }], fill: SOLID, stroke: null }],
};
const BUTTON_FACE: ShapeJson = { formatVersion: 1, paths: [{ contours: [{ outer: rect(0, 0, 40, 30), holes: [] }], fill: SOLID, stroke: null }] };

/** root: a button clip (40 x 30 at 100, 100), then the border in its own clip above it. */
function build(withShapes = true) {
  const scene: SceneJson = {
    formatVersion: 3,
    stage: { width: 300, height: 300, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: {
      '0': sprite([entry(1, 2, 100, 100), entry(2, 4)]),
      '1': { type: 'shape', file: '1.shape.json', origin: { x: 0, y: 0 }, size: { width: 40, height: 30 } },
      '2': sprite([entry(1, 1)]),
      '3': { type: 'shape', file: '3.shape.json', origin: { x: 0, y: 0 }, size: { width: 400, height: 400 } },
      '4': sprite([entry(1, 3)]),
    },
  };
  const player = new Player({
    scene,
    backend: new FakeBackend(),
    clock: new ManualClock(),
    classRegistry: {},
    shapeBounds: new Map([[1, { x: 0, y: 0, width: 40, height: 30 }], [3, { x: -50, y: -50, width: 400, height: 400 }]]),
    ...(withShapes ? { shapes: new Map([[1, BUTTON_FACE], [3, BORDER]]) } : {}),
  });
  const button = player.root.getChildAt(0) as DisplayObject;
  const border = player.root.getChildAt(1) as DisplayObject;
  const pressed: string[] = [];
  button.addEventListener(MouseEvent.MOUSE_DOWN, () => void pressed.push('button'));
  border.addEventListener(MouseEvent.MOUSE_DOWN, () => void pressed.push('border'));
  return { player, pressed };
}

describe('a timeline shape is hit where it has paint', () => {
  it('a press through the hole of an overlay reaches the button below', () => {
    const { player, pressed } = build();
    player.dispatchMouseDown(110, 110);
    expect(pressed).toEqual(['button']);
  });

  it('a press on the paint of the overlay goes to the overlay', () => {
    const { player, pressed } = build();
    player.dispatchMouseDown(20, 110);
    expect(pressed).toEqual(['border']);
  });

  it('a press in the hole with nothing below hits neither', () => {
    const { player, pressed } = build();
    player.dispatchMouseDown(200, 200);
    expect(pressed).toEqual([]);
  });

  it('without the Shape_JSON the whole bounding box is hit, as before', () => {
    const { player, pressed } = build(false);
    player.dispatchMouseDown(110, 110);
    expect(pressed).toEqual(['border']);
  });
});

describe('outlineOf and inOutline', () => {
  it('a curved fill is not hit in the corner of its box', () => {
    // A quarter disc: from (0, 0) to (100, 0), a curve to (0, 100), back to the corner.
    const shape: ShapeJson = {
      formatVersion: 1,
      paths: [{ contours: [{ outer: [['M', 0, 0], ['L', 100, 0], ['Q', 100, 100, 0, 100], ['L', 0, 0], ['Z']], holes: [] }], fill: SOLID, stroke: null }],
    };
    const o = outlineOf(shape);
    expect(inOutline(o, 20, 20)).toBe(true);
    expect(inOutline(o, 95, 95)).toBe(false);
    expect(outlineOf(shape)).toBe(o);
  });

  it('a stroke with no fill is hit within half its width, a hairline within half a pixel', () => {
    const stroke = { color: '#000000', alpha: 1, width: 10, cap: 'round', join: 'round', miterLimit: 3 } as const;
    const line: ShapeJson = { formatVersion: 1, paths: [{ contours: [{ outer: [['M', 0, 0], ['L', 100, 0]], holes: [] }], fill: null, stroke }] };
    const o = outlineOf(line);
    expect(inOutline(o, 50, 4)).toBe(true);
    expect(inOutline(o, 50, 6)).toBe(false);
    const hair = outlineOf({ formatVersion: 1, paths: [{ contours: [{ outer: [['M', 0, 0], ['L', 100, 0]], holes: [] }], fill: null, stroke: { ...stroke, width: 0 } }] });
    expect(inOutline(hair, 50, 0.4)).toBe(true);
    expect(inOutline(hair, 50, 1)).toBe(false);
  });

  it('the stroke of a filled path widens the hit area by half its width', () => {
    const stroke = { color: '#000000', alpha: 1, width: 8, cap: 'round', join: 'round', miterLimit: 3 } as const;
    const o = outlineOf({ formatVersion: 1, paths: [{ contours: [{ outer: [['M', 0, 0], ['L', 40, 0], ['L', 40, 30], ['L', 0, 30]], holes: [] }], fill: SOLID, stroke }] });
    expect(inOutline(o, 20, 15)).toBe(true);
    expect(inOutline(o, -3, 15)).toBe(true);
    expect(inOutline(o, -5, 15)).toBe(false);
  });

  it('hitTest uses the outline only inside the bounds', () => {
    const node = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, visible: true, bounds: { x: -50, y: -50, width: 400, height: 400 }, outline: outlineOf(BORDER) };
    expect(hitTest(node, 0, 0)).toBe(node);
    expect(hitTest(node, 150, 150)).toBeNull();
    expect(hitTest(node, 500, 0)).toBeNull();
  });
});
