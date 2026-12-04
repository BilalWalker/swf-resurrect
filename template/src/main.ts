import { Application } from 'pixi.js';
import { loadScene } from '../runtime/loader';
import { canvasToStage } from '../runtime/canvasToStage';
import { flashKeyCode, preventsDefault } from '../runtime/keyMap';
import { ManualClock } from '../runtime/clock';
import type { Inspection } from '../runtime/inspect';
import { Player } from '../runtime/player';
import { KeyboardEvent } from '../shim';
import { takeNamedLimits } from '../shim/errorSink';
import { setTextMeasure } from '../shim/textMeasure';
import { PixiBackend } from '../runtime/pixi/pixiBackend';
import { classRegistry } from './classes';
import * as classes from './classes';
import { loadEmbeddedBitmaps } from '../runtime/embeddedBitmaps';
import { loadEmbeddedBinaries } from '../runtime/embeddedBinaries';
import { loadPlacedBitmaps } from '../runtime/placedBitmaps';
import { parseTimelineOnly, runTimelineOnly } from './timelineOnly';
import { LoadingPanel, countLoadItems, findPanel } from '../runtime/loadingPanel';

declare global {
  interface Window {
    /** Present only with ?play=1 (Play_Tests). */
    __swfPlay?: {
      step(n: number): void;
      /** Draws the stage once. step() renders only every 60 steps; call this before a screenshot or pixel read. */
      render(): void;
      key(type: 'keyDown' | 'keyUp', code: number): void;
      click(x: number, y: number): void;
      /** One pointer event at a stage point: a held button needs `down` and `up` apart. */
      mouse(type: 'move' | 'down' | 'up', x: number, y: number): void;
      /** Types text into the focused input field (no key events), as the page does for printable keys. */
      type(text: string): void;
      inspect(): Inspection;
      errors(): Array<{ site: string; message: string }>;
      /** Ids of the Named_Limits raised so far (each once). */
      namedLimits(): string[];
    };
  }
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

// The loading panel of index.html (real-games Requirement 26). It is moved only by items that have been loaded.
const panel = new LoadingPanel(findPanel(document));

async function boot(): Promise<void> {
  // TextField.textWidth is measured in the browser (Named_Limit device-font-metrics).
  const measureContext = document.createElement('canvas').getContext('2d');
  if (measureContext !== null) {
    setTextMeasure((text, font) => {
      measureContext.font = font;
      return measureContext.measureText(text).width;
    });
  }
  const backend = new PixiBackend();

  // Req 6.6 and 6.7: on failure an error is shown and no frame is rendered.
  const embedded = (classes as Record<string, unknown>).embeddedBitmaps;
  const binaries = (classes as Record<string, unknown>).embeddedBinaries;
  panel.setStep('scene');
  const loaded = await loadScene(fetchText, backend, (what, sc) => {
    if (what === 'scene') {
      panel.setTotal(countLoadItems(sc, Array.isArray(embedded) ? embedded.length : 0, Array.isArray(binaries) ? binaries.length : 0));
      panel.loaded();
      panel.setStep('shapes');
    } else panel.loaded();
  });
  if (loaded === null) {
    // 25.6: a load error is the only startup failure. loadScene has put the reason in the alert; keep it and name the stage.
    const reason = document.getElementById('swf-resurrect-error')?.textContent ?? 'the scene or an asset could not be loaded';
    backend.showError(`Startup failed: ${reason}`);
    panel.fail(null, reason);
    return;
  }
  const only = parseTimelineOnly(window.location.search);
  if (only !== null) {
    await runTimelineOnly(loaded, backend, only);
    return;
  }
  const { scene, shapeBounds, shapes } = loaded;

  const app = new Application();
  await app.init({
    width: scene.stage.width,
    height: scene.stage.height,
    background: scene.stage.backgroundColor,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
    autoStart: false, // rendering is driven by the loop below
  });
  document.body.appendChild(app.canvas);
  // BitmapData.draw of a display object renders with it.
  backend.setRenderer(app.renderer);

  // ?play=1 (Play_Tests, as3-coverage Requirement 25.7): a manual clock and no requestAnimationFrame loop; the test steps.
  const play = new URLSearchParams(window.location.search).get('play') === '1';
  const manual = new ManualClock();
  const errors: Array<{ site: string; message: string }> = [];
  const one = (): void => panel.loaded();
  // Classes linked to a bitmap character (only in a project that has some) get their pixels at construction.
  panel.setStep('images');
  if (Array.isArray(embedded) && embedded.length > 0) await loadEmbeddedBitmaps(embedded, undefined, one);
  // A bitmap placed directly on a timeline is shown from its decoded image (real-games design D41).
  const bitmapPixels = await loadPlacedBitmaps(scene, undefined, undefined, one);
  // Classes linked to embedded binary data (a ByteArrayAsset) hold their bytes at construction.
  if (Array.isArray(binaries) && binaries.length > 0) {
    panel.setStep('data');
    await loadEmbeddedBinaries(binaries, undefined, one);
  }
  panel.setStep('starting');
  const player = new Player({
    scene,
    backend,
    bitmapPixels,
    clock: play ? manual : { now: () => performance.now() },
    classRegistry,
    shapeBounds,
    shapes,
    ...(play ? { onCaughtError: (e: { site: string; message: string }) => void errors.push({ site: e.site, message: e.message }) } : {}),
  });
  app.stage.addChild(player.stageNode as Parameters<typeof app.stage.addChild>[0]);

  // Pointer events cover mouse, touch and pen. Canvas pixels map to stage coordinates; the canvas may be
  // scaled by CSS. touch-action none keeps a touch drag from scrolling the page and cancelling the pointer.
  const canvas = app.canvas;
  canvas.style.touchAction = 'none';
  const toStage = (ev: PointerEvent): { x: number; y: number } | null =>
    canvasToStage(ev, canvas.getBoundingClientRect(), scene.stage);
  canvas.addEventListener('pointermove', (ev: PointerEvent) => {
    const p = toStage(ev);
    if (p !== null) player.dispatchMouseMove(p.x, p.y);
  });
  canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
    const p = toStage(ev);
    if (p === null) return;
    // Capture so a release outside the canvas still reaches pointerup (a release-outside for the Player).
    canvas.setPointerCapture?.(ev.pointerId);
    player.dispatchMouseDown(p.x, p.y);
  });
  canvas.addEventListener('pointerup', (ev: PointerEvent) => {
    const p = toStage(ev);
    if (p !== null) player.dispatchMouseUp(p.x, p.y);
  });

  // Keyboard (as3-coverage D4): the listener is on window, not the canvas. Each browser repeat is a further keyDown.
  const onKey = (type: typeof KeyboardEvent.KEY_DOWN | typeof KeyboardEvent.KEY_UP) => (ev: globalThis.KeyboardEvent): void => {
    // An input field with the typing focus takes the characters and the editing keys; the key event is sent as well.
    if (type === KeyboardEvent.KEY_DOWN && player.textInput.focused !== null && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      if (ev.key === 'Backspace' || ev.key === 'Enter') {
        ev.preventDefault();
        player.textInput.key(ev.key);
      } else if (ev.key.length === 1 || (ev.key.length === 2 && ev.key.codePointAt(0)! > 0xffff)) {
        ev.preventDefault();
        player.textInput.type(ev.key);
      }
    }
    const code = flashKeyCode(ev);
    if (code === null) return;
    if (preventsDefault(code)) ev.preventDefault();
    player.dispatchKey(type, code);
  };
  window.addEventListener('keydown', onKey(KeyboardEvent.KEY_DOWN));
  window.addEventListener('keyup', onKey(KeyboardEvent.KEY_UP));
  // Focus: a page inside an iframe gets key events only once the frame has focus. A click in the frame focuses it;
  // window.focus() on pointerdown and the focusable canvas on load keep that true when the parent does not focus it.
  canvas.tabIndex = 0;
  canvas.style.outline = 'none';
  canvas.addEventListener('pointerdown', () => {
    window.focus();
    canvas.focus({ preventScroll: true });
  });
  window.focus();
  canvas.focus({ preventScroll: true });

  if (play) {
    let steps = 0;
    const limits = new Set<string>();
    window.__swfPlay = {
      step: (n: number): void => {
        for (let i = 0; i < n; i++) {
          manual.advance(player.frameIntervalMs);
          player.update();
          if (++steps % 60 === 0) app.render();
        }
      },
      render: (): void => app.render(),
      key: (type: 'keyDown' | 'keyUp', code: number): void => player.dispatchKey(type === 'keyDown' ? KeyboardEvent.KEY_DOWN : KeyboardEvent.KEY_UP, code),
      click: (x: number, y: number): void => player.dispatchClick(x, y),
      mouse: (type: 'move' | 'down' | 'up', x: number, y: number): void => {
        if (type === 'move') player.dispatchMouseMove(x, y);
        else if (type === 'down') player.dispatchMouseDown(x, y);
        else player.dispatchMouseUp(x, y);
      },
      type: (text: string): void => player.textInput.type(text),
      inspect: (): Inspection => player.inspect(),
      errors: (): Array<{ site: string; message: string }> => errors.slice(),
      namedLimits: (): string[] => {
        for (const l of takeNamedLimits()) limits.add(l.id);
        return [...limits];
      },
    };
    // The test drives the drawing: the panel must not be in its pictures.
    panel.remove();
    return;
  }
  const loop = (): void => {
    player.update();
    app.render();
    // The first frame is drawn: the loading panel leaves the page.
    panel.remove();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

boot().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(err);
  if (parseTimelineOnly(window.location.search) !== null) {
    window.__swfResurrect = { ready: false, error: message };
  }
  new PixiBackend().showError(`Startup failed: ${message}`);
  panel.fail(null, message);
});
