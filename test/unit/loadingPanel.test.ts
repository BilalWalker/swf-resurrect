// The loading panel of the emitted page (real-games Requirement 26, design D43): it is on the page from the first
// paint, it moves only when an item has been loaded, it says what failed, and it leaves at the first frame.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LoadingPanel, PANEL_ID, STEP_TEXT, countLoadItems, failureText, findPanel, type PanelElements } from '../../template/runtime/loadingPanel';
import { loadScene, SCENE_URL } from '../../template/runtime/loader';
import { loadPlacedBitmaps } from '../../template/runtime/placedBitmaps';
import type { SceneJson } from '../../template/runtime/scene';
import { withTitle } from '../../src/emit/planEmit';
import { parseArgs } from '../../src/pipeline/cli';
import { cliArgs } from '../../web/server/processTree';
import { FakeBackend } from '../support/fakeBackend';

const html = readFileSync(fileURLToPath(new URL('../../template/index.html', import.meta.url)), 'utf8');

function fake(): PanelElements & { removed: number; attrs: Record<string, string> } {
  const els = {
    removed: 0,
    attrs: {} as Record<string, string>,
    root: { remove: (): void => void els.removed++, setAttribute: (n: string, v: string): void => void (els.attrs[n] = v) },
    step: { textContent: 'Loading the game code' as string | null },
    bar: { style: { width: '' } },
    count: { textContent: '' as string | null },
    error: { textContent: '' as string | null, hidden: true },
  };
  return els;
}

const shape = (file: string) => ({ type: 'shape' as const, file, origin: { x: 0, y: 0 }, size: { width: 1, height: 1 } });
function scene(): SceneJson {
  return {
    formatVersion: 5,
    stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: {
      '0': { type: 'sprite', frameCount: 1, frames: [[]], labels: [] },
      '1': shape('1.shape.json'),
      '2': shape('2.shape.json'),
      '3': { type: 'bitmap', image: 'images/3.png', width: 2, height: 2 },
    },
  } as unknown as SceneJson;
}

describe('the loading panel moves only with what has been loaded', () => {
  it('counts the scene, its shapes and placed bitmaps, and the embedded files', () => {
    expect(countLoadItems(scene(), 0, 0)).toBe(4);
    expect(countLoadItems(scene(), 3, 2)).toBe(9);
  });

  it('shows the step, the bar and the count as items are loaded', () => {
    const els = fake();
    const p = new LoadingPanel(els);
    p.setStep('scene');
    expect(els.step.textContent).toBe(STEP_TEXT.scene);
    expect(els.bar.style.width).toBe('0%');
    expect(els.count.textContent).toBe('');
    p.setTotal(4);
    p.loaded();
    p.setStep('shapes');
    expect([els.step.textContent, els.bar.style.width, els.count.textContent]).toEqual([STEP_TEXT.shapes, '25%', '1 of 4 files']);
    p.loaded();
    p.loaded();
    p.loaded();
    expect([els.bar.style.width, els.count.textContent]).toEqual(['100%', '4 of 4 files']);
    p.loaded();
    expect([p.done, p.total, els.bar.style.width]).toEqual([4, 4, '100%']);
  });

  it('has no clock: nothing changes between loads', () => {
    const src = readFileSync(fileURLToPath(new URL('../../template/runtime/loadingPanel.ts', import.meta.url)), 'utf8');
    expect(src).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|performance\.now|Date\.now/);
    expect(html).not.toMatch(/setTimeout|setInterval|@keyframes|animation:|transition:/);
  });

  it('leaves the page at the first frame, once', () => {
    const els = fake();
    const p = new LoadingPanel(els);
    p.remove();
    p.remove();
    expect([els.removed, p.removed]).toEqual([1, true]);
  });

  it('stays and names the file and the error when loading fails', () => {
    const els = fake();
    const p = new LoadingPanel(els);
    p.setTotal(4);
    p.loaded();
    p.fail('assets/2.shape.json', 'HTTP 404');
    expect(els.error.hidden).toBe(false);
    expect(els.error.textContent).toBe('Loading failed at assets/2.shape.json: HTTP 404');
    expect(els.attrs['data-state']).toBe('failed');
    expect(els.step.textContent).toBe('The game could not be loaded');
    p.loaded();
    p.setStep('starting');
    p.remove();
    expect([els.removed, p.failed, els.step.textContent]).toEqual([0, true, 'The game could not be loaded']);
    expect(failureText(null, 'boom')).toBe('Loading failed: boom');
  });

  it('keeps the counts on a page with no panel', () => {
    const p = new LoadingPanel(findPanel({ getElementById: () => null }));
    p.setTotal(2);
    p.loaded();
    p.fail(null, 'x');
    expect([p.done, p.total, p.failed]).toEqual([1, 2, true]);
  });
});

describe('the loaders report each item', () => {
  const EMPTY_SHAPE = JSON.stringify({ formatVersion: 1, paths: [] });
  const fetcher = (files: Record<string, string>) => async (url: string): Promise<string> => {
    const text = files[url];
    if (text === undefined) throw new Error('HTTP 404');
    return text;
  };

  it('loadScene reports the scene, then each shape, and nothing for a shape that fails', async () => {
    const seen: string[] = [];
    const files = { [SCENE_URL]: JSON.stringify(scene()), 'assets/1.shape.json': EMPTY_SHAPE, 'assets/2.shape.json': EMPTY_SHAPE };
    expect(await loadScene(fetcher(files), new FakeBackend(), (what) => void seen.push(what))).not.toBeNull();
    expect(seen).toEqual(['scene', 'shape', 'shape']);
    seen.length = 0;
    const backend = new FakeBackend();
    expect(await loadScene(fetcher({ [SCENE_URL]: JSON.stringify(scene()), 'assets/1.shape.json': EMPTY_SHAPE }), backend, (what) => void seen.push(what))).toBeNull();
    expect(seen).toEqual(['scene', 'shape']);
    expect(backend.errors[0]).toContain('2.shape.json');
  });

  it('loadPlacedBitmaps reports each bitmap symbol', async () => {
    let n = 0;
    await loadPlacedBitmaps(scene(), 'assets/', async () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }) as never, () => void n++);
    expect(n).toBe(1);
  });

  it('a whole load fills the bar', async () => {
    const els = fake();
    const p = new LoadingPanel(els);
    const files = { [SCENE_URL]: JSON.stringify(scene()), 'assets/1.shape.json': EMPTY_SHAPE, 'assets/2.shape.json': EMPTY_SHAPE };
    const loaded = await loadScene(fetcher(files), new FakeBackend(), (what, sc) => {
      if (what === 'scene') p.setTotal(countLoadItems(sc, 0, 0));
      p.loaded();
    });
    await loadPlacedBitmaps((loaded as NonNullable<typeof loaded>).scene, 'assets/', async () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }) as never, () => p.loaded());
    expect([p.done, p.total, els.bar.style.width]).toEqual([4, 4, '100%']);
  });
});

describe('index.html holds the panel before any script', () => {
  it('has the panel, its parts and its style ahead of the module script', () => {
    const at = (text: string): number => html.indexOf(text);
    for (const id of [PANEL_ID, `${PANEL_ID}-name`, `${PANEL_ID}-step`, `${PANEL_ID}-bar`, `${PANEL_ID}-count`, `${PANEL_ID}-error`]) {
      expect(at(`id="${id}"`)).toBeGreaterThan(0);
      expect(at(`id="${id}"`)).toBeLessThan(at('<script type="module"'));
    }
    expect(at(`#${PANEL_ID} {`)).toBeLessThan(at('</style>'));
    expect(html).toContain(`>${STEP_TEXT.code}<`);
    expect(html).toContain('position: fixed');
  });

  it('is not inside a canvas and asks no other host for anything', () => {
    expect(html).not.toMatch(/<canvas/);
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<link|@import|url\(/);
  });

  it('hides the panel for the Verify_Stage and names a code file that cannot be fetched', () => {
    expect(html).toContain('timelineOnly');
    expect(html).toContain('panel.hidden = true');
    expect(html).toContain("t.tagName === 'SCRIPT'");
    expect(html).toContain('the file could not be fetched');
  });
});

describe("the game's name", () => {
  it('is written into the title of index.html, escaped', () => {
    expect(withTitle(html, 'duck-life-4')).toContain('<title>duck-life-4</title>');
    expect(withTitle(html, 'a <b> & c')).toContain('<title>a &lt;b&gt; &amp; c</title>');
    expect(withTitle(html, '$1 $& name')).toContain('<title>$1 $&amp; name</title>');
    expect(withTitle(html, '  \n ')).toBe(html);
    expect(withTitle('<html></html>\n', 'x')).toBe('<html></html>\n');
  });

  it('is shown by the panel from the page title', () => {
    expect(html).toContain("getElementById('swf-resurrect-loading-name').textContent = document.title");
  });

  it('comes from --title, which the server gives from the name it shows', () => {
    const r = parseArgs(['a.swf', 'out', '--title', 'Duck Life 4']);
    expect(r.ok && r.options.title).toBe('Duck Life 4');
    expect(parseArgs(['a.swf', 'out', '--title', '']).ok).toBe(false);
    const base = { repoRoot: '/r', swfPath: '/r/upload.swf', outDir: '/o', workDir: '/w', ffdecJar: '/f.jar', runLimitS: 60 };
    expect(cliArgs({ ...base, title: 'Duck Life 4' }).slice(-2)).toEqual(['--title', 'Duck Life 4']);
    expect(cliArgs(base)).not.toContain('--title');
  });
});
