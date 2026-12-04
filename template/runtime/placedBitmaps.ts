// Decodes the image of every bitmap symbol of the scene (a bitmap character placed directly on a timeline, real-games
// design D41) before the Player starts, so the Player can build a Bitmap with its pixels when the placement appears.
import type { RasterizedPixels } from '../shim/BitmapData';
import { namedLimit } from '../shim/errorSink';
import { decodeImagePixels } from './embeddedBitmaps';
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
  for (const [key, sym] of Object.entries(scene.symbols)) {
    if (sym.type !== 'bitmap') continue;
    try {
      pixels.set(Number(key), await decode(assetBase + sym.image));
    } catch {
      namedLimit(`placed-bitmap-not-loaded:${sym.image}`, 'the image of a placed bitmap could not be decoded; the bitmap is shown transparent');
    }
    onItem?.();
  }
  return pixels;
}
