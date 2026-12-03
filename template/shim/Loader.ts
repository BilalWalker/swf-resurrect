import { registerClassName } from './classNames';
import { DisplayObject } from './DisplayObject';
import { ArgumentError } from './errors';
import { namedLimit } from './errorSink';
import { Event, EventDispatcher } from './events';
import { defaultInstanceName, defaultNamesAreSuppressed, takeInstanceNumber } from './internal';
import { netEnv, runRequest } from './netEnv';
import type { DecodedImage } from './netEnv';
import { IOErrorEvent, ProgressEvent, SecurityErrorEvent, UncaughtErrorEvents } from './netEvents';
import { DisplayObjectContainer } from './Sprite';
import type { URLRequest } from './URLRequest';

/**
 * The display object of a loaded image (Flash gives a `Bitmap`; it prints as one). Its box is the image size, so it
 * counts in `width`, `height` and `getBounds` and is hit over that box. The runtime draws `_image` through the
 * backend (`setImage`). Not exported: `flash.display.Bitmap` stays a gap for code that builds one itself.
 */
export class LoadedImage extends DisplayObject {
  readonly _image: DecodedImage;
  constructor(image: DecodedImage) {
    super();
    this._image = image;
    this._shapeBounds = { x: 0, y: 0, width: image.width, height: image.height };
    this._intrinsicWidth = image.width;
    this._intrinsicHeight = image.height;
    if (!defaultNamesAreSuppressed()) this.name = defaultInstanceName(takeInstanceNumber());
  }
}
registerClassName(LoadedImage, 'Bitmap');

/** The image types a Loader takes, by their first bytes. */
export function imageTypeOf(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif';
  return null;
}

function isSwf(bytes: Uint8Array, path: string): boolean {
  if (/\.swf$/i.test(path)) return true;
  if (bytes.length < 4) return false;
  const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2]);
  return (sig === 'FWS' || sig === 'CWS' || sig === 'ZWS') && bytes[3] >= 1 && bytes[3] <= 60;
}

/** `flash.display.LoaderInfo` of a Loader: the events of its loads and what they read. */
export class LoaderInfo extends EventDispatcher {
  bytesLoaded = 0;
  bytesTotal = 0;
  url = '';
  contentType: string | null = null;
  width = 0;
  height = 0;
  /** Where a script listens for errors nothing caught; no event is dispatched (netEvents.ts). */
  readonly uncaughtErrorEvents = new UncaughtErrorEvents();
  /** The Loader this object belongs to. */
  readonly loader: Loader;
  constructor(loader: Loader) {
    super();
    this.loader = loader;
  }
  get content(): DisplayObject | null {
    return this.loader.content;
  }
}
registerClassName(LoaderInfo, 'LoaderInfo');

/**
 * `flash.display.Loader` for PNG, JPEG and GIF images among the project's side files (netEnv.ts). The image becomes the
 * Loader's only child and `content`. Events go to `contentLoaderInfo`, later than `load` returns: `open`, one
 * `progress` with the whole size, `init`, `complete`. A missing file gives `ioError` (#2035); another type gives
 * `ioError` (#2124); a URL that leaves the project is never fetched and gives `securityError` (#2048) when a
 * securityError listener is there, else `ioError` (#2035), as a host that does not answer (our choice). A SWF is a
 * child SWF: it is not converted, so it gives `ioError` and records `child-swf:<path>` (the converter reports the
 * side-file SWFs as `child-swf` gaps too). A GIF shows its first frame. The event order follows the AS3
 * documentation; neither read in Ruffle nor measured.
 */
export class Loader extends DisplayObjectContainer {
  readonly contentLoaderInfo: LoaderInfo;
  private _content: DisplayObject | null = null;
  private _generation = 0;

  constructor() {
    super();
    this.contentLoaderInfo = new LoaderInfo(this);
    if (!defaultNamesAreSuppressed()) this.name = defaultInstanceName(takeInstanceNumber());
  }

  get content(): DisplayObject | null {
    return this._content;
  }

  load(request: URLRequest, _context: any = null): void {
    this.unloadContent(false);
    const generation = ++this._generation;
    const live = (): boolean => generation === this._generation;
    const info = this.contentLoaderInfo;
    void runRequest(request).then(async (r) => {
      if (!live()) return;
      info.url = r.url;
      if (r.kind === 'refused') {
        if (!info.hasEventListener(SecurityErrorEvent.SECURITY_ERROR)) {
          // Nobody listens for securityError: the script sees what a host that does not answer gives.
          info.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2035: URL Not Found. URL: ${r.url}`, 2035));
          return;
        }
        info.dispatchEvent(new SecurityErrorEvent(SecurityErrorEvent.SECURITY_ERROR, false, false, `Error #2048: Security sandbox violation: ${r.url} is outside the project and was not loaded.`, 2048));
        return;
      }
      info.dispatchEvent(new Event(Event.OPEN));
      if (!live()) return;
      if (r.kind !== 'loaded') {
        info.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2035: URL Not Found. URL: ${r.url}`, 2035));
        return;
      }
      await this.showBytes(r.bytes, r.url, r.path, live);
    });
  }

  /**
   * Loads from bytes the script holds: a PNG, JPEG or GIF image becomes the content, with the events of `load` (they
   * come later than this returns). SWF bytes are a child SWF: not converted, so `ioError` and the Named_Limit
   * `child-swf-bytes`. Null bytes are a TypeError (#2007); no bytes are an ArgumentError (#2004), as in the AS3
   * documentation (not measured).
   */
  loadBytes(bytes: { _bytes(): Uint8Array } | null, _context: any = null): void {
    if (bytes === null || bytes === undefined) throw new TypeError('Error #2007: Parameter bytes must be non-null.');
    const data = typeof bytes._bytes === 'function' ? bytes._bytes() : new Uint8Array(0);
    if (data.length === 0) throw new ArgumentError('Error #2004: One of the parameters is invalid.', 2004);
    this.unloadContent(false);
    const generation = ++this._generation;
    const live = (): boolean => generation === this._generation;
    const info = this.contentLoaderInfo;
    void Promise.resolve().then(async () => {
      if (!live()) return;
      info.dispatchEvent(new Event(Event.OPEN));
      if (!live()) return;
      await this.showBytes(data, '', '', live);
    });
  }

  /** The end of a load once the bytes are here: a SWF is refused, an image is decoded and becomes the content. */
  private async showBytes(bytes: Uint8Array, url: string, path: string, live: () => boolean): Promise<void> {
    const info = this.contentLoaderInfo;
    const from = path === '' ? '' : ` URL: ${url}`;
    if (isSwf(bytes, path)) {
      if (path === '') namedLimit('child-swf-bytes', 'a SWF was given to Loader.loadBytes; child SWFs are not converted, so it was not loaded');
      else namedLimit(`child-swf:${path}`, `${path} is a SWF loaded with Loader; child SWFs are not converted, so it was not loaded`);
      info.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2124: Loaded file is a SWF that was not converted.${from}`, 2124));
      return;
    }
    const type = imageTypeOf(bytes);
    let image: DecodedImage | null = null;
    if (type !== null) {
      try {
        image = await netEnv().decodeImage(bytes, type);
      } catch {
        image = null;
      }
    }
    if (!live()) return;
    if (type === null || image === null) {
      info.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2124: Loaded file is an unknown type.${from}`, 2124));
      return;
    }
    const n = bytes.length;
    info.bytesLoaded = n;
    info.bytesTotal = n;
    info.contentType = type;
    info.width = image.width;
    info.height = image.height;
    info.dispatchEvent(new ProgressEvent(ProgressEvent.PROGRESS, false, false, n, n));
    if (!live()) return;
    const content = new LoadedImage(image);
    this._content = content;
    this.addChild(content);
    info.dispatchEvent(new Event(Event.INIT));
    if (!live()) return;
    info.dispatchEvent(new Event(Event.COMPLETE));
  }

  /** Stops a load in progress: its events are dropped. */
  close(): void {
    this._generation++;
  }

  /** Removes the loaded content; `unload` is dispatched on contentLoaderInfo when there was content. */
  unload(): void {
    this._generation++;
    this.unloadContent(true);
  }

  private unloadContent(announce: boolean): void {
    const c = this._content;
    if (c === null) return;
    this._content = null;
    if (c.parent === this) this.removeChild(c);
    const info = this.contentLoaderInfo;
    info.bytesLoaded = 0;
    info.bytesTotal = 0;
    info.contentType = null;
    info.width = 0;
    info.height = 0;
    if (announce) info.dispatchEvent(new Event(Event.UNLOAD));
  }
}
registerClassName(Loader, 'Loader');
