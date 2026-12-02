/// <reference lib="dom" />
// Curve detail follows the scale on the stage: Pixi flattens curves in the shape's own units, so a shape drawn at its
// own size and placed at scale 20 (dadnme places its art like that) showed its curves as polygons. The stage tree
// passes each shape's scale on the stage to the backend, which swaps in a variant drawn with finer flattening (one
// level per doubling, capped).
import { describe, expect, it } from 'vitest';
import type { Container, Graphics } from 'pixi.js';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { DisplayListEntry, SceneJson } from '../../template/runtime/scene';
import type { NodeHandle } from '../../template/runtime/backend';
import { MAX_DETAIL_LEVEL, PixiBackend, detailLevel, detailSmoothness } from '../../template/runtime/pixi/pixiBackend';
import type { ShapeJson } from '../../template/runtime/shapeJson';
import { FakeBackend } from '../support/fakeBackend';

describe('detail levels', () => {
  it('level 0 up to scale 1, one more per doubling, capped', () => {
    expect([0.5, 1, 1.5, 2, 3, 4, 8, 20, 1e6, NaN].map(detailLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 5, MAX_DETAIL_LEVEL, 0]);
  });
  it('level 0 keeps Pixi default smoothness; higher levels halve the tolerance, below 0.99', () => {
    expect(detailSmoothness(0)).toBeUndefined();
    expect(detailSmoothness(1)).toBeCloseTo(0.75);
    expect(detailSmoothness(2)).toBeCloseTo(0.875);
    expect(detailSmoothness(MAX_DETAIL_LEVEL)).toBeLessThanOrEqual(0.99);
  });
});

const CIRCLE: ShapeJson = {
  formatVersion: 1,
  paths: [
    {
      fill: { kind: 'solid', color: '#ff0000', alpha: 1 },
      stroke: null,
      contours: [
        {
          outer: [
            ['M', 10, 0],
            ['Q', 10, 10, 0, 10],
            ['Q', -10, 10, -10, 0],
            ['Q', -10, -10, 0, -10],
            ['Q', 10, -10, 10, 0],
          ],
          holes: [],
        },
      ],
    },
  ],
} as unknown as ShapeJson;

describe('PixiBackend.setShapeDetail', () => {
  it('swaps the drawn graphics for a finer variant when the scale grows, and back', async () => {
    const backend = new PixiBackend();
    await backend.loadShape(7, CIRCLE, 'assets/');
    const node = backend.createShape(7) as Container;
    const level0 = node.children[0] as Graphics;
    const context0 = level0.context;
    backend.setShapeDetail(node, 1.2); // level 1
    const level1 = node.children[0];
    expect(level1).not.toBe(level0);
    backend.setShapeDetail(node, 1.9); // same level: nothing changes
    expect(node.children[0]).toBe(level1);
    backend.setShapeDetail(node, 0.5); // back to level 0: the cached level-0 drawing, a fresh clone
    expect(node.children).toHaveLength(1);
    expect((node.children[0] as Graphics).context).toBe(context0);
    expect(level1.destroyed).toBe(true);
  });

  it('nodes of one symbol share a cached variant per level', async () => {
    const backend = new PixiBackend();
    await backend.loadShape(7, CIRCLE, 'assets/');
    const a = backend.createShape(7) as Container;
    const b = backend.createShape(7) as Container;
    backend.setShapeDetail(a, 20);
    backend.setShapeDetail(b, 24);
    const ga = a.children[0] as Graphics;
    const gb = b.children[0] as Graphics;
    expect(ga).not.toBe(gb);
    expect(ga.context).toBe(gb.context);
  });

  it('ignores a node that is not a shape', () => {
    const backend = new PixiBackend();
    expect(() => backend.setShapeDetail(backend.createContainer(), 10)).not.toThrow();
  });
});

const ID_CT: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];
function entry(depth: number, symbolId: number, matrix: DisplayListEntry['matrix']): DisplayListEntry {
  return { depth, symbolId, matrix, colorTransform: ID_CT, name: '' };
}

describe('stage tree passes the scale on the stage to setShapeDetail', () => {
  it('the product of the scales of the shape and its parents', () => {
    const scene: SceneJson = {
      formatVersion: 4,
      stage: { width: 300, height: 300, backgroundColor: '#ffffff', frameRate: 10 },
      rootSymbolId: 0,
      symbols: {
        '0': { type: 'sprite', frameCount: 1, frames: [[entry(1, 2, [4, 0, 0, 4, 0, 0])]], labels: [] },
        '2': { type: 'sprite', frameCount: 1, frames: [[entry(1, 1, [3, 0, 0, 3, 0, 0])]], labels: [] },
        '1': { type: 'shape', file: '1.shape.json', origin: { x: 0, y: 0 }, size: { width: 20, height: 20 } },
      },
    };
    const calls: number[] = [];
    class SpyBackend extends FakeBackend {
      setShapeDetail(_node: NodeHandle, worldScale: number): void {
        calls.push(worldScale);
      }
    }
    const clock = new ManualClock();
    const player = new Player({ scene, backend: new SpyBackend(), clock, classRegistry: {}, shapeBounds: new Map([[1, { x: 0, y: 0, width: 20, height: 20 }]]) });
    clock.advance(100);
    player.update();
    expect(calls.at(-1)).toBeCloseTo(12);
    const n = calls.length;
    clock.advance(100);
    player.update();
    expect(calls).toHaveLength(n); // unchanged scale: no call
  });
});
