import { BitmapData, embeddedPixelsFor } from './BitmapData';
import { registerClassName } from './classNames';
import { DisplayObject } from './DisplayObject';
import { defaultInstanceName, defaultNamesAreSuppressed, takeInstanceNumber } from './internal';

/** flash.display.PixelSnapping. */
export class PixelSnapping {
  static readonly NEVER = 'never';
  static readonly ALWAYS = 'always';
  static readonly AUTO = 'auto';
}
registerClassName(PixelSnapping, 'PixelSnapping');

/**
 * flash.display.Bitmap: shows a BitmapData at its origin, at the data's own size. The runtime pushes the pixels to the
 * renderer as a texture whenever the BitmapData's version changes (stageTree.ts). Its box is the BitmapData's size, so
 * it counts in width, height and getBounds. pixelSnapping is stored and not applied; smoothing picks linear or nearest
 * sampling when the Bitmap is scaled.
 */
export class Bitmap extends DisplayObject {
  private _bd: BitmapData | null = null;
  pixelSnapping: string;
  smoothing: boolean;

  constructor(bitmapData: BitmapData | null = null, pixelSnapping = 'auto', smoothing = false) {
    super();
    this.pixelSnapping = pixelSnapping;
    this.smoothing = smoothing;
    // A subclass linked to a bitmap symbol (a Flex BitmapAsset, an exported image class) shows the symbol's image.
    if (bitmapData === null && new.target !== Bitmap) {
      const px = embeddedPixelsFor(new.target);
      if (px !== null) bitmapData = BitmapData._fromPixels(px);
    }
    this.bitmapData = bitmapData;
    if (!defaultNamesAreSuppressed()) this.name = defaultInstanceName(takeInstanceNumber());
  }

  get bitmapData(): BitmapData | null {
    return this._bd;
  }
  set bitmapData(v: BitmapData | null) {
    this._bd = v instanceof BitmapData ? v : null;
    this._syncBox();
  }

  /** The size the box takes: the BitmapData's, 0 x 0 without one or after dispose(). */
  _syncBox(): void {
    const bd = this._bd;
    const w = bd !== null && bd._data !== null ? bd.width : 0;
    const h = bd !== null && bd._data !== null ? bd.height : 0;
    this._shapeBounds = { x: 0, y: 0, width: w, height: h };
    this._intrinsicWidth = w;
    this._intrinsicHeight = h;
  }

  /** For BitmapData.draw: a Bitmap is drawn from its data. */
  _bitmapSource(): BitmapData | null {
    return this._bd;
  }
}
registerClassName(Bitmap, 'Bitmap');
