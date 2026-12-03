// A bitmap character placed directly on a timeline is a Bitmap child with its own BitmapData (real-games design D41).
import { beforeEach, describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { loadPlacedBitmaps } from '../../template/runtime/placedBitmaps';
import { Player } from '../../template/runtime/player';
import { validateScene, type DisplayListEntry, type SceneJson } from '../../template/runtime/scene';
import { Bitmap } from '../../template/shim/Bitmap';
import type { RasterizedPixels } from '../../template/shim/BitmapData';
import { takeNamedLimits } from '../../template/shim/internal';
import type { MovieClip } from '../../template/shim/MovieClip';
import { FakeBackend } from '../support/fakeBackend';

const ID_CT: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];
const entry = (depth: number, symbolId: number, matrix: number[] = [1, 0, 0, 1, 0, 0], name = ''): DisplayListEntry =>
  ({ depth, symbolId, matrix, colorTransform: ID_CT, name }) as DisplayListEntry;

/** 2 by 2: red, green, blue, half-transparent white. */
const PIXELS: RasterizedPixels = {
  width: 2,
  height: 2,
  data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 128]),
};

function sceneOf(frames: DisplayListEntry[][], extra: SceneJson['symbols'] = {}): SceneJson {
  return {
    formatVersion: 5,
    stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: {
      '0': { type: 'sprite', frameCount: frames.length, frames, labels: [] },
      '7': { type: 'bitmap', image: 'images/7.png', width: 2, height: 2 },
      ...extra,
    },
  };
}

function build(scene: SceneJson, pixels: ReadonlyMap<number, RasterizedPixels> = new Map([[7, PIXELS]])) {
  const backend = new FakeBackend();
  const clock = new ManualClock();
  const player = new Player({ scene, backend, clock, classRegistry: {}, shapeBounds: new Map(), bitmapPixels: pixels });
  return { backend, clock, player, root: player.root as MovieClip };
}

beforeEach(() => {
  takeNamedLimits();
});

describe('a placed bitmap symbol in the Player', () => {
  it('passes validateScene and builds a Bitmap child with the image pixels and the symbol size', () => {
    const scene = sceneOf([[entry(1, 7)]]);
    expect(() => validateScene(JSON.parse(JSON.stringify(scene)))).not.toThrow();
    const { root } = build(scene);
    expect(root.numChildren).toBe(1);
    const b = root.getChildAt(0);
    expect(b).toBeInstanceOf(Bitmap);
    const bd = (b as Bitmap).bitmapData!;
    expect([bd.width, bd.height, bd.transparent]).toEqual([2, 2, true]);
    expect(bd.getPixel32(0, 0)).toBe(0xffff0000);
    expect(bd.getPixel32(1, 0)).toBe(0xff00ff00);
    expect(bd.getPixel32(0, 1)).toBe(0xff0000ff);
    expect(bd.getPixel32(1, 1)).toBe(0x80ffffff);
    expect([b.width, b.height]).toEqual([2, 2]);
  });

  it('applies the placement matrix and gives the Bitmap a node under the root', () => {
    const { root, backend } = build(sceneOf([[entry(1, 7, [2, 0, 0, 2, 30, 40])]]));
    const b = root.getChildAt(0) as Bitmap;
    expect([b.x, b.y, b.scaleX, b.scaleY]).toEqual([30, 40, 2, 2]);
    expect([b.width, b.height]).toEqual([4, 4]);
    const placed = backend.nodes.filter((n) => !n.destroyed && n.transform.x === 30 && n.transform.y === 40);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.transform.scaleX).toBe(2);
    expect(placed[0]!.parent).not.toBeNull();
  });

  it('names an unnamed placement with a Default_Instance_Name and keeps a given name', () => {
    const { root } = build(sceneOf([[entry(1, 7), entry(2, 7, [1, 0, 0, 1, 0, 0], 'logo')]]));
    expect(root.getChildAt(0).name).toMatch(/^instance[0-9]+$/);
    expect(root.getChildAt(1).name).toBe('logo');
    expect(root.getChildByName('logo')).toBe(root.getChildAt(1));
  });

  it('gives each placement its own BitmapData', () => {
    const { root } = build(sceneOf([[entry(1, 7), entry(2, 7)]]));
    const a = (root.getChildAt(0) as Bitmap).bitmapData!;
    const b = (root.getChildAt(1) as Bitmap).bitmapData!;
    expect(a).not.toBe(b);
    a.setPixel32(0, 0, 0xff123456);
    expect(b.getPixel32(0, 0)).toBe(0xffff0000);
    expect(PIXELS.data[0]).toBe(255);
  });

  it('keeps the placement inside a nested sprite and removes it when the timeline does', () => {
    const scene = sceneOf([[entry(1, 9)], []], { '9': { type: 'sprite', frameCount: 1, frames: [[entry(1, 7)]], labels: [] } });
    const { root, clock, player } = build(scene);
    const inner = root.getChildAt(0) as MovieClip;
    expect(inner.getChildAt(0)).toBeInstanceOf(Bitmap);
    clock.advance(100);
    player.update();
    expect(root.numChildren).toBe(0);
  });

  it('shows a transparent Bitmap of the symbol size when the image was not decoded', () => {
    const { root } = build(sceneOf([[entry(1, 7)]]), new Map());
    const b = root.getChildAt(0) as Bitmap;
    expect(b).toBeInstanceOf(Bitmap);
    expect([b.bitmapData!.width, b.bitmapData!.height]).toEqual([2, 2]);
    expect(b.bitmapData!.getPixel32(0, 0)).toBe(0);
  });

  it('copies the common part when the decoded image has another size than the symbol', () => {
    const wide: RasterizedPixels = { width: 3, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255]) };
    const { root } = build(sceneOf([[entry(1, 7)]]), new Map([[7, wide]]));
    const bd = (root.getChildAt(0) as Bitmap).bitmapData!;
    expect([bd.width, bd.height]).toEqual([2, 2]);
    expect(bd.getPixel32(0, 0)).toBe(0xff010203);
    expect(bd.getPixel32(1, 0)).toBe(0xff040506);
    expect(bd.getPixel32(0, 1)).toBe(0);
  });

  it('builds the Bitmap in a button state as well', () => {
    const scene = sceneOf([[entry(1, 8)]], {
      '8': { type: 'button', trackAsMenu: false, states: { up: [entry(1, 7)], over: [entry(1, 7)], down: [entry(1, 7)], hit: [entry(1, 7)] } } as SceneJson['symbols'][string],
    });
    expect(() => build(scene)).not.toThrow();
  });
});

describe('loadPlacedBitmaps', () => {
  it('decodes the image of each bitmap symbol by id, from the asset base', async () => {
    const asked: string[] = [];
    const got = await loadPlacedBitmaps(sceneOf([[entry(1, 7)]]), 'assets/', async (url) => {
      asked.push(url);
      return PIXELS;
    });
    expect(asked).toEqual(['assets/images/7.png']);
    expect([...got.keys()]).toEqual([7]);
    expect(got.get(7)).toBe(PIXELS);
  });

  it('records placed-bitmap-not-loaded:<image> for one that fails and leaves it out', async () => {
    const scene = sceneOf([[entry(1, 7)]], { '11': { type: 'bitmap', image: 'images/11.jpg', width: 1, height: 1 } });
    const got = await loadPlacedBitmaps(scene, 'assets/', async (url) => {
      if (url.endsWith('7.png')) throw new Error('bad image');
      return PIXELS;
    });
    expect([...got.keys()]).toEqual([11]);
    expect(takeNamedLimits().map((l) => l.id)).toContain('placed-bitmap-not-loaded:images/7.png');
  });

  it('asks for nothing in a scene without bitmap symbols', async () => {
    const scene = sceneOf([[]]);
    delete (scene.symbols as Record<string, unknown>)['7'];
    let calls = 0;
    const got = await loadPlacedBitmaps(scene, 'assets/', async () => {
      calls++;
      return PIXELS;
    });
    expect([calls, got.size]).toEqual([0, 0]);
  });
});
