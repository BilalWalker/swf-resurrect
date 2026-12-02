// AVM1 LoadVars, loadVariables and loadVariablesNum over the project's own side files (shim/netEnv.ts runRequest:
// a URL that leaves the project is refused, a POST is not sent, a missing file is a Named_Limit).
//
// A load is fetched at once and delivered at the start of a later frame step, never inside the script that asked for
// it (Flash delivers it between frames too):
//   - LoadVars.load(url): onData(text) runs with the file's text, or with undefined when it could not be loaded; the
//     built-in onData decodes the text into the object's properties, sets `loaded`, and calls onLoad(true), or
//     onLoad(false) when there is no text. getBytesLoaded and getBytesTotal give the file's length after the load.
//   - sendAndLoad(url, target, method): a GET loads the file into `target` like load; a POST (the default) is not sent
//     (a converted project has no server), so the target gets onLoad(false).
//   - loadVariables(url, target) / loadVariablesNum(url, level): the file's variables are set on the clip, then its
//     data event runs (onClipEvent(data) and onData).
// The text is read as UTF-8 (a byte order mark is dropped); names and values are URL-decoded, `+` is a space.
import { runRequest } from '../shim/netEnv';
import { namedLimit } from '../shim/internal';
import type { Avm1Engine, Avm1Record } from './engine';
import type { Avm1Object } from './types';

/** Decodes `a=1&b=two` into name/value pairs: URL-decoded, `+` a space, an empty name left out. */
export function decodeVariables(text: string, unescape: (s: string) => string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const part of text.split('&')) {
    if (part === '') continue;
    const eq = part.indexOf('=');
    const rawName = eq < 0 ? part : part.slice(0, eq);
    const rawValue = eq < 0 ? '' : part.slice(eq + 1);
    const name = unescape(rawName.replace(/\+/g, ' ')).replace(/^\s+/, '');
    if (name === '') continue;
    out.push([name, unescape(rawValue.replace(/\+/g, ' '))]);
  }
  return out;
}

function textOf(bytes: Uint8Array): string {
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function hidden(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
}

/** Loads of this runtime: requests in flight and the results waiting for the next frame step. */
export class Avm1Loads {
  private ready: Array<() => void> = [];
  private inFlight = 0;

  constructor(
    private readonly e: Avm1Engine,
    private readonly escape: (s: string) => string,
    private readonly unescape: (s: string) => string,
  ) {}

  /** Start of a frame step: every load that has arrived is delivered, in the order it arrived. */
  tick(): void {
    if (this.ready.length === 0) return;
    const now = this.ready;
    this.ready = [];
    for (const deliver of now) deliver();
    this.e.queue.drain();
  }

  /** True while a request is waiting for its file (tests wait for this). */
  get busy(): boolean {
    return this.inFlight > 0;
  }

  /** Fetches `url` (GET, or POST which is not sent) and calls `done(text or undefined, bytes)` at a later frame step. */
  private fetch(url: string, method: string, done: (text: string | undefined, length: number) => void): void {
    this.inFlight++;
    void runRequest({ url, method }).then(
      (r) => {
        this.inFlight--;
        this.ready.push(() => (r.kind === 'loaded' ? done(textOf(r.bytes), r.bytes.length) : done(undefined, 0)));
      },
      () => {
        this.inFlight--;
        this.ready.push(() => done(undefined, 0));
      },
    );
  }

  /** The `LoadVars` class of _global. */
  buildLoadVars(objectProto: object): Avm1Object {
    const e = this.e;
    const v = e.values;
    const proto = Object.create(objectProto) as Avm1Object;
    const Ctor = function (): void {} as unknown as Avm1Object;
    Ctor['prototype'] = proto;
    hidden(proto, 'constructor', Ctor);
    const call = (obj: Avm1Object, method: string, args: unknown[]): void => {
      const f = obj[method];
      e.callFunction(f, obj, args, `AVM1 LoadVars.${method}`);
    };
    const startLoad = (target: Avm1Object, url: unknown, method: string): boolean => {
      if (url === undefined || url === null) return false;
      hidden(target, '__bytesLoaded', 0);
      hidden(target, '__bytesTotal', undefined);
      this.fetch(v.toString(url), method, (text, length) => {
        hidden(target, '__bytesLoaded', length);
        hidden(target, '__bytesTotal', length);
        call(target, 'onData', [text]);
      });
      return true;
    };
    hidden(proto, 'load', function (this: Avm1Object, url: unknown): boolean {
      return startLoad(this, url, 'GET');
    });
    hidden(proto, 'sendAndLoad', function (this: Avm1Object, url: unknown, target: unknown, method?: unknown): boolean {
      const into = typeof target === 'object' && target !== null ? (target as Avm1Object) : null;
      if (into === null) return false;
      return startLoad(into, url, method === undefined ? 'POST' : v.toString(method).toUpperCase());
    });
    hidden(proto, 'send', function (this: Avm1Object, url: unknown): boolean {
      namedLimit('avm1-loadvars-send', `LoadVars.send(${String(url).slice(0, 80)}) opens a page: it is not sent`);
      return false;
    });
    hidden(proto, 'onData', function (this: Avm1Object, src: unknown): void {
      if (src === undefined) {
        call(this, 'onLoad', [false]);
        return;
      }
      call(this, 'decode', [src]);
      this['loaded'] = true;
      call(this, 'onLoad', [true]);
    });
    hidden(proto, 'onLoad', (): undefined => undefined);
    const unescape = this.unescape;
    const escape = this.escape;
    hidden(proto, 'decode', function (this: Avm1Object, text: unknown): void {
      for (const [name, value] of decodeVariables(v.toString(text), unescape)) e.rt.set(this, name, value);
    });
    hidden(proto, 'toString', function (this: Avm1Object): string {
      const parts: string[] = [];
      for (const k of e.rt.keys(this)) {
        const val = this[k];
        if (typeof val === 'function') continue;
        parts.push(`${escape(k)}=${escape(v.toString(val))}`);
      }
      return parts.join('&');
    });
    hidden(proto, 'getBytesLoaded', function (this: Avm1Object): unknown {
      return this['__bytesLoaded'];
    });
    hidden(proto, 'getBytesTotal', function (this: Avm1Object): unknown {
      return this['__bytesTotal'];
    });
    hidden(proto, 'addRequestHeader', (): undefined => undefined);
    hidden(proto, 'contentType', 'application/x-www-form-urlencoded');
    hidden(proto, 'loaded', false);
    return Ctor;
  }

  /** loadVariables / loadVariablesNum: the file's variables are set on the clip, then its data event runs. */
  loadVariables(rec: Avm1Record | undefined, url: unknown, method?: unknown): void {
    if (rec === undefined || rec.removed || url === undefined || url === null) return;
    const m = method === undefined ? 'GET' : this.e.values.toString(method).toUpperCase() === 'POST' ? 'POST' : 'GET';
    this.fetch(this.e.values.toString(url), m, (text) => {
      if (rec.removed || text === undefined) return;
      for (const [name, value] of decodeVariables(text, this.unescape)) this.e.rt.set(rec.obj, name, value);
      this.e.queueClipEvent(rec, 'data');
    });
  }
}
