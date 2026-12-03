import { registerClassName } from './classNames';
import { namedLimit, reportCaughtError } from './errorSink';
import { Event, EventDispatcher } from './events';
import { runRequest } from './netEnv';
import { IOErrorEvent, ProgressEvent, SecurityErrorEvent } from './netEvents';
import { URLVariables } from './URLVariables';
import type { URLRequest } from './URLRequest';

/** `flash.net.URLLoaderDataFormat`. */
export const URLLoaderDataFormat = { TEXT: 'text', BINARY: 'binary', VARIABLES: 'variables' } as const;

/**
 * `flash.net.URLLoader` over the project's own side files (netEnv.ts, runtime/localUrl.ts). Events come later than
 * `load` returns, never inside it: on success `open`, one `progress` with the whole size, then `complete` with `data`
 * set (text decoded as UTF-8; variables as URLVariables; binary as a Uint8Array, since ByteArray is not in the Shim:
 * Named_Limit `urlloader-binary-uint8array`). A missing file gives `open` then `ioError` (#2032); a URL that leaves the
 * project is never fetched and gives `securityError` (#2048) when a securityError listener is there, else `ioError`
 * (#2032), as a host that does not answer (our choice: a script that listens for ioError only can go on); a POST is
 * not sent and gives `ioError`. A later `load`
 * or `close` drops the events of an earlier one. The event order follows the AS3 documentation; neither read in Ruffle
 * nor measured. `httpStatus` is not dispatched.
 */
export class URLLoader extends EventDispatcher {
  data: any = null;
  dataFormat: string = URLLoaderDataFormat.TEXT;
  bytesLoaded = 0;
  bytesTotal = 0;
  private _generation = 0;

  constructor(request: URLRequest | null = null) {
    super();
    if (request !== null) this.load(request);
  }

  load(request: URLRequest): void {
    const generation = ++this._generation;
    const live = (): boolean => generation === this._generation;
    void runRequest(request).then((r) => {
      if (!live()) return;
      if (r.kind === 'refused') {
        if (!this.hasEventListener(SecurityErrorEvent.SECURITY_ERROR)) {
          // Nobody listens for securityError: the script sees what a host that does not answer gives.
          this.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2032: Stream Error. URL: ${r.url}`, 2032));
          return;
        }
        this.dispatchEvent(new SecurityErrorEvent(SecurityErrorEvent.SECURITY_ERROR, false, false, `Error #2048: Security sandbox violation: ${r.url} is outside the project and was not loaded.`, 2048));
        return;
      }
      this.dispatchEvent(new Event(Event.OPEN));
      if (!live()) return;
      if (r.kind !== 'loaded') {
        this.dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, `Error #2032: Stream Error. URL: ${r.url}`, 2032));
        return;
      }
      const n = r.bytes.length;
      this.bytesLoaded = n;
      this.bytesTotal = n;
      this.dispatchEvent(new ProgressEvent(ProgressEvent.PROGRESS, false, false, n, n));
      if (!live()) return;
      try {
        this.data = this.decode(r.bytes);
      } catch (err) {
        // URLVariables.decode throws Error #2101 on a body that is not name=value pairs; Flash throws it uncaught.
        reportCaughtError({ site: 'URLLoader.load', message: err instanceof Error ? err.message : String(err), className: null });
        return;
      }
      this.dispatchEvent(new Event(Event.COMPLETE));
    });
  }

  close(): void {
    this._generation++;
  }

  private decode(bytes: Uint8Array): unknown {
    if (this.dataFormat === URLLoaderDataFormat.BINARY) {
      namedLimit('urlloader-binary-uint8array', 'URLLoader binary data is a Uint8Array: ByteArray is not in the Shim');
      return bytes;
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    return this.dataFormat === URLLoaderDataFormat.VARIABLES ? new URLVariables(text) : text;
  }
}

registerClassName(URLLoader, 'URLLoader');
