import type { RenderBackend, ShapeBounds } from './backend';
import { parseScene, type SceneJson } from './scene';
import { parseShapeJson, type ShapeJson } from './shapeJson';
import { startInOrder } from './fetchPool';

export const SCENE_URL = 'assets/scene.json';
export const ASSET_BASE = 'assets/';

export interface LoadedScene {
  scene: SceneJson;
  shapeBounds: Map<number, ShapeBounds>;
  /** The parsed Shape_JSON per shape symbol (kept for getBounds and pixelsOverlap). */
  shapes: Map<number, ShapeJson>;
}

/** Fetches text from a URL; rejects on network failure or a non-OK status. */
export type FetchText = (url: string) => Promise<string>;

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Loads Scene_JSON and every shape asset.
 * Returns null after showing an error through the backend when anything fails:
 * invalid or unreachable Scene_JSON (Req 6.6) or a failed or refused shape load (Req 6.7).
 * The caller must not start playback on null.
 */
export async function loadScene(
  fetchText: FetchText, backend: RenderBackend,
  /** Called when the scene has been parsed, then once for each shape that has been loaded (the loading panel). */
  onLoaded?: (what: 'scene' | 'shape', scene: SceneJson) => void,
): Promise<LoadedScene | null> {
  let scene: SceneJson;
  try {
    scene = parseScene(await fetchText(SCENE_URL));
  } catch (err) {
    backend.showError(`Scene_JSON failed to load (${SCENE_URL}): ${describe(err)}`);
    return null;
  }
  onLoaded?.('scene', scene);

  const shapeBounds = new Map<number, ShapeBounds>();
  const shapes = new Map<number, ShapeJson>();
  // Requirement 26.8: the shape files are fetched and parsed up to 8 at a time; they are handed over in scene order.
  const entries = Object.entries(scene.symbols).filter(([, sym]) => sym.type === 'shape') as Array<[string, Extract<SceneJson['symbols'][string], { type: 'shape' }>]>;
  const parsed = startInOrder(entries, async ([, sym]) => parseShapeJson(await fetchText(`${ASSET_BASE}${sym.file}`)));
  for (let i = 0; i < entries.length; i++) {
    const [key, sym] = entries[i];
    const id = Number(key);
    try {
      const got = await parsed[i];
      if (got.ok === false) throw got.error; // `=== false`: the emitted project checks without strictNullChecks, where `!got.ok` does not narrow
      const shape = got.value;
      shapeBounds.set(id, await backend.loadShape(id, shape, ASSET_BASE));
      shapes.set(id, shape);
      onLoaded?.('shape', scene);
    } catch (err) {
      backend.showError(`Shape asset ${sym.file} failed to load: ${describe(err)}`);
      return null;
    }
  }
  return { scene, shapeBounds, shapes };
}
