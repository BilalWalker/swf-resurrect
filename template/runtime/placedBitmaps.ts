// Decodes the image of every bitmap symbol of the scene (a bitmap character placed directly on a timeline, real-games
// design D41) before the Player starts, so the Player can build a Bitmap with its pixels when the placement appears.
import type { RasterizedPixels } from '../shim/BitmapData';
import { namedLimit } from '../shim/errorSink';
import { decodeImagePixels } from './embeddedBitmaps';
import { startInOrder } from './fetchPool';
import type { SceneJson } from './scene';

/**
 * The pixels of each bitmap symbol, by symbol id. An image that cannot be decoded is left out and recorded as
 * Named_Limit `placed-bitmap-not-loaded:<image>`; the Player then shows that symbol as a transparent Bitmap of the
 * symbol's size. `decode` is the browser decoder unless a test gives another.
 */
export async function loadPlacedBitmaps(
  scene: SceneJson,
  assetBase = 'assets/',
  decode: (url: string) => Promise<RasterizedPixels> = decodeImagePixels,
  /** Called once for each bitmap symbol when its image has been handled, decoded or not (the loading panel). */
  onItem?: () => void,
): Promise<Map<number, RasterizedPixels>> {
  const pixels = new Map<number, RasterizedPixels>();
  const entries = Object.entries(scene.symbols).filter(([, sym]) => sym.type === 'bitmap') as Array<[string, Extract<SceneJson['symbols'][string], { type: 'bitmap' }>]>;
  const decoded = startInOrder(entries, ([, sym]) => decode(assetBase + sym.image));
  for (let i = 0; i < entries.length; i++) {
    const [key, sym] = entries[i];
    const got = await decoded[i];
    if (got.ok) pixels.set(Number(key), got.value);
    else {
      namedLimit(`placed-bitmap-not-loaded:${sym.image}`, 'the image of a placed bitmap could not be decoded; the bitmap is shown transparent');
    }
    onItem?.();
  }
  return pixels;
}
