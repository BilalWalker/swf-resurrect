// Decodes the images of the bitmap characters that classes are linked to (classes.ts `embeddedBitmaps`) before the
// Player starts, so a Bitmap or BitmapData subclass has its pixels when it is constructed (Flash embeds them).
import { setEmbeddedPixelsLookup, type RasterizedPixels } from '../shim/BitmapData';
import { namedLimit } from '../shim/errorSink';

/** Fetches and decodes each image (`assetBase` + path) and installs the lookup by class (or a class it extends). */
export async function loadEmbeddedBitmaps(list: ReadonlyArray<readonly [Function, string]>, assetBase = 'assets/'): Promise<void> {
  const byClass = new Map<Function, RasterizedPixels>();
  for (const [cls, path] of list) {
    try {
      const response = await fetch(assetBase + path);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const image = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('no 2d context');
      ctx.drawImage(image, 0, 0);
      byClass.set(cls, { width: image.width, height: image.height, data: ctx.getImageData(0, 0, image.width, image.height).data });
      image.close();
    } catch {
      namedLimit(`embedded-bitmap-not-loaded:${path}`, 'the image of a bitmap symbol could not be decoded; its class has no pixels');
    }
  }
  setEmbeddedPixelsLookup((cls) => {
    for (let c: unknown = cls; typeof c === 'function' && c !== Function.prototype; c = Object.getPrototypeOf(c)) {
      const px = byClass.get(c);
      if (px !== undefined) return px;
    }
    return null;
  });
}
