// Real-games Requirement 26.8, owner decision 23, design D44: the game page loads its files up to 8 at a time, and the
// result is the same as a load one after another.
import { describe, expect, it } from 'vitest';
import { LOAD_LIMIT, startInOrder } from '../../template/runtime/fetchPool';
import { loadScene, SCENE_URL } from '../../template/runtime/loader';
import { loadPlacedBitmaps } from '../../template/runtime/placedBitmaps';
import type { SceneJson } from '../../template/runtime/scene';
import { FakeBackend } from '../support/fakeBackend';

/** Records the symbol id of each loadShape call, in call order. */
class OrderBackend extends FakeBackend {
  readonly loadedShapes: number[] = [];
  override async loadShape(...args: Parameters<FakeBackend['loadShape']>): ReturnType<FakeBackend['loadShape']> {
    this.loadedShapes.push(args[0]);
    return super.loadShape(...args);
  }
}

const EMPTY_SHAPE = JSON.stringify({ formatVersion: 1, paths: [] });
const tick = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

function sceneWith(shapes: number, bitmaps = 0): SceneJson {
  const symbols: Record<string, unknown> = { '0': { type: 'sprite', frameCount: 1, frames: [[]], labels: [] } };
  for (let i = 1; i <= shapes; i++) symbols[String(i)] = { type: 'shape', file: `${i}.shape.json`, origin: { x: 0, y: 0 }, size: { width: 1, height: 1 } };
  for (let i = 1; i <= bitmaps; i++) symbols[String(100 + i)] = { type: 'bitmap', image: `images/${100 + i}.png`, width: 2, height: 2 };
  return { formatVersion: 5, stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 }, rootSymbolId: 0, symbols } as unknown as SceneJson;
}

/** A fetch that answers after a delay (later files answer sooner) and counts the requests open at once. */
function slowFetch(files: Record<string, string>) {
  const stats = { open: 0, most: 0, order: [] as string[] };
  const fetchText = async (url: string): Promise<string> => {
    stats.open++;
    stats.most = Math.max(stats.most, stats.open);
    stats.order.push(url);
    const n = Number(/(\d+)\.shape/.exec(url)?.[1] ?? 0);
    await tick(url === SCENE_URL ? 0 : Math.max(1, 40 - n));
    stats.open--;
    const text = files[url];
    if (text === undefined) throw new Error('HTTP 404');
    return text;
  };
  return { fetchText, stats };
}

describe('startInOrder', () => {
  it('keeps at most the limit open and returns the outcomes in the list order', async () => {
    let open = 0;
    let most = 0;
    const out = startInOrder([...Array(20).keys()], async (i) => {
      open++;
      most = Math.max(most, open);
      await tick(20 - i);
      open--;
      if (i === 5) throw new Error('five');
      return i * 2;
    }, 4);
    const got = await Promise.all(out);
    expect(most).toBe(4);
    expect(got.map((g) => (g.ok ? g.value : (g.error as Error).message))).toEqual([...Array(20).keys()].map((i) => (i === 5 ? 'five' : i * 2)));
  });

  it('defaults to 8, handles an empty list and a load that throws before it returns a promise', async () => {
    expect(LOAD_LIMIT).toBe(8);
    expect(startInOrder([], async () => 1)).toEqual([]);
    const [a, b] = startInOrder([1, 2], (i) => { if (i === 1) throw new Error('sync'); return Promise.resolve(i); });
    expect(await a).toEqual({ ok: false, error: new Error('sync') });
    expect(await b).toEqual({ ok: true, value: 2 });
  });
});

describe('loadScene fetches shapes several at a time', () => {
  it('opens up to 8 requests, and hands the shapes to the backend and the callback in scene order', async () => {
    const files: Record<string, string> = { [SCENE_URL]: JSON.stringify(sceneWith(20)) };
    for (let i = 1; i <= 20; i++) files[`assets/${i}.shape.json`] = EMPTY_SHAPE;
    const { fetchText, stats } = slowFetch(files);
    const backend = new OrderBackend();
    let shapes = 0;
    const loaded = await loadScene(fetchText, backend, (what) => { if (what === 'shape') shapes++; });
    expect(loaded).not.toBeNull();
    expect(stats.most).toBe(8);
    expect(shapes).toBe(20);
    expect([...loaded!.shapeBounds.keys()]).toEqual([...Array(20).keys()].map((i) => i + 1));
    expect(backend.loadedShapes).toEqual([...Array(20).keys()].map((i) => i + 1));
  });

  it('reports the first failing shape in scene order, with the same message, even when a later one fails sooner', async () => {
    const files: Record<string, string> = { [SCENE_URL]: JSON.stringify(sceneWith(12)) };
    for (let i = 1; i <= 12; i++) if (i !== 3 && i !== 9) files[`assets/${i}.shape.json`] = EMPTY_SHAPE;
    const { fetchText } = slowFetch(files);
    const backend = new OrderBackend();
    let shapes = 0;
    expect(await loadScene(fetchText, backend, (what) => { if (what === 'shape') shapes++; })).toBeNull();
    expect(backend.errors).toEqual(['Shape asset 3.shape.json failed to load: HTTP 404']);
    expect(shapes).toBe(2);
  });
});

describe('loadPlacedBitmaps decodes several at a time', () => {
  it('keeps the symbol order, leaves out an image that fails, and counts each one', async () => {
    let open = 0;
    let most = 0;
    let n = 0;
    const px = await loadPlacedBitmaps(sceneWith(0, 12), 'assets/', async (url) => {
      open++;
      most = Math.max(most, open);
      await tick(30 - Number(/(\d+)\.png/.exec(url)![1]) + 100);
      open--;
      if (url.endsWith('104.png')) throw new Error('bad image');
      return { width: 2, height: 2, data: new Uint8ClampedArray(16) } as never;
    }, () => void n++);
    expect(most).toBe(8);
    expect(n).toBe(12);
    expect([...px.keys()]).toEqual([101, 102, 103, 105, 106, 107, 108, 109, 110, 111, 112]);
  });
});
