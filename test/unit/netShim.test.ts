// The loading classes (Stream 5): URLRequest, URLVariables, URLLoader, Loader and LoaderInfo over an injected
// environment (no network), and the URL rule of template/runtime/localUrl.ts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveLocalUrl, sideFileHref } from '../../template/runtime/localUrl';
import { buildHitView, NodeRegistry } from '../../template/runtime/stageTree';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { setCaughtErrorSink } from '../../template/shim/errorSink';
import { Event, IOErrorEvent, Loader, ProgressEvent, URLLoader, URLLoaderDataFormat, URLRequest, URLVariables } from '../../template/shim/index';
import { LoadedImage, imageTypeOf } from '../../template/shim/Loader';
import { setNetEnv } from '../../template/shim/netEnv';
import type { NetEnv } from '../../template/shim/netEnv';

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const settle = () => new Promise((r) => setTimeout(r, 0));

let files: Record<string, Uint8Array>;
let fetched: string[];
const env: NetEnv = {
  async fetchFile(path) {
    fetched.push(path);
    const b = files[path];
    return b === undefined ? { ok: false, bytes: null, message: 'HTTP 404' } : { ok: true, bytes: b, message: '' };
  },
  async decodeImage(bytes) {
    if (imageTypeOf(bytes) === null) throw new Error('not an image');
    return { source: { fake: true }, width: 40, height: 30 };
  },
};

beforeEach(() => {
  files = {};
  fetched = [];
  setNetEnv(env);
  takeNamedLimits();
});
afterEach(() => {
  setNetEnv(null);
  setCaughtErrorSink(null);
});

describe('resolveLocalUrl', () => {
  it('resolves relative URLs inside the side files, drops query and fragment, decodes segments', () => {
    expect(resolveLocalUrl('data/level1.xml')).toMatchObject({ ok: true, path: 'data/level1.xml' });
    expect(resolveLocalUrl('./data/../img/a%20b.png?nocache=12#x')).toMatchObject({ ok: true, path: 'img/a b.png' });
    expect(resolveLocalUrl('a.txt', 'bin')).toMatchObject({ ok: true, path: 'bin/a.txt' });
    expect(resolveLocalUrl('../a.txt', 'bin')).toMatchObject({ ok: true, path: 'a.txt' });
    expect(sideFileHref('img/a b.png')).toBe('files/img/a%20b.png');
  });
  it.each([
    'http://example.com/a.xml', 'https://x/y', 'HTTP://x', '//evil.example/a', '/etc/passwd', 'file:///c:/x', 'data:text/plain,hi',
    'javascript:alert(1)', 'C:/x.txt', 'c:x', '..', '../a.txt', 'a/../../b', 'a\\b', 'a%2fb', 'a%5cb', '%2e%2e/x', 'a%00b', '%E0%A4%A', 'dir/', '', '?q', '#f',
  ])('refuses %j', (url) => {
    const r = resolveLocalUrl(url);
    expect(r.ok, url).toBe(false);
    expect(r.path).toBe('');
    expect(r.reason).not.toBe('');
  });
  it('refuses a non-string URL', () => {
    expect(resolveLocalUrl(null).ok).toBe(false);
    expect(resolveLocalUrl(42).ok).toBe(false);
  });
});

describe('URLRequest and URLVariables', () => {
  it('URLRequest keeps its fields', () => {
    const r = new URLRequest('a.txt');
    expect([r.url, r.method, r.data, r.contentType]).toEqual(['a.txt', 'GET', null, 'application/x-www-form-urlencoded']);
    expect(new URLRequest().url).toBe('');
  });
  it('URLVariables decodes pairs, repeats into arrays, and encodes back', () => {
    const v = new URLVariables('score=10&name=Ann+Lee&tag=a&tag=b%26c&empty=');
    expect(v.score).toBe('10');
    expect(v.name).toBe('Ann Lee');
    expect(v.tag).toEqual(['a', 'b&c']);
    expect(v.empty).toBe('');
    expect(v.toString()).toBe('score=10&name=Ann%20Lee&tag=a&tag=b%26c&empty=');
    expect(() => new URLVariables('novalue')).toThrow(/Error #2101/);
  });
  it('a pair named __proto__ is a plain value, never the prototype', () => {
    const v = new URLVariables('__proto__=x&a=1');
    expect(Object.getPrototypeOf(v)).toBe(URLVariables.prototype);
    expect(Object.keys(v)).toEqual(['__proto__', 'a']);
  });
});

describe('URLLoader', () => {
  const watch = (t: { addEventListener(type: string, l: (e: Event) => void): void }) => {
    const seen: string[] = [];
    for (const type of ['open', 'progress', 'complete', 'ioError', 'securityError', 'init', 'unload']) t.addEventListener(type, (e) => seen.push(e instanceof ProgressEvent ? `${type}:${e.bytesLoaded}/${e.bytesTotal}` : type));
    return seen;
  };

  it('loads text after load returns: open, progress, complete, with data and byte counts', async () => {
    files['data/l1.txt'] = enc('\ufeffhéllo');
    const u = new URLLoader();
    const seen = watch(u);
    u.load(new URLRequest('data/l1.txt?v=2'));
    expect(seen).toEqual([]);
    await settle();
    expect(seen).toEqual(['open', 'progress:9/9', 'complete']);
    expect(u.data).toBe('héllo');
    expect([u.bytesLoaded, u.bytesTotal]).toEqual([9, 9]);
    expect(fetched).toEqual(['data/l1.txt']);
  });

  it('loads variables and binary data; binary is a Uint8Array and says so', async () => {
    files['v.txt'] = enc('a=1&b=two');
    const v = new URLLoader();
    v.dataFormat = URLLoaderDataFormat.VARIABLES;
    v.load(new URLRequest('v.txt'));
    files['b.bin'] = Uint8Array.from([1, 2, 3]);
    const b = new URLLoader();
    b.dataFormat = URLLoaderDataFormat.BINARY;
    b.load(new URLRequest('b.bin'));
    await settle();
    expect(v.data).toBeInstanceOf(URLVariables);
    expect(v.data.b).toBe('two');
    expect(Array.from(b.data as Uint8Array)).toEqual([1, 2, 3]);
    expect(takeNamedLimits().map((l) => l.id)).toContain('urlloader-binary-uint8array');
  });

  it('a constructor with a request loads at once', async () => {
    files['a.txt'] = enc('x');
    const u = new URLLoader(new URLRequest('a.txt'));
    await settle();
    expect(u.data).toBe('x');
  });

  it('a missing file gives open then ioError #2032 and records url-not-found', async () => {
    const u = new URLLoader();
    const seen = watch(u);
    let err: IOErrorEvent | null = null;
    u.addEventListener('ioError', (e) => (err = e as IOErrorEvent));
    u.load(new URLRequest('nope.txt'));
    await settle();
    expect(seen).toEqual(['open', 'ioError']);
    expect(err!.errorID).toBe(2032);
    expect(err!.text).toContain('nope.txt');
    expect(takeNamedLimits().map((l) => l.id)).toContain('url-not-found:nope.txt');
  });

  it('another host with no securityError listener gives ioError: #2032 for URLLoader, #2035 for Loader; never fetched', async () => {
    const u = new URLLoader();
    const l = new Loader();
    const seen: string[] = [];
    u.addEventListener('ioError', (e) => seen.push(`u ${(e as IOErrorEvent).errorID}`));
    u.addEventListener('complete', () => seen.push('u complete'));
    l.contentLoaderInfo.addEventListener('ioError', (e) => seen.push(`l ${(e as IOErrorEvent).errorID}`));
    u.load(new URLRequest('http://scores.example.test/top.php'));
    l.load(new URLRequest('http://scores.example.test/a.png'));
    expect(seen).toEqual([]);
    await settle();
    expect(seen.sort()).toEqual(['l 2035', 'u 2032']);
    expect(fetched).toEqual([]);
    expect(takeNamedLimits().map((x) => x.id).filter((i) => i.startsWith('url-refused:'))).toHaveLength(2);
  });

  it('another host is never fetched: securityError #2048 and url-refused', async () => {
    const u = new URLLoader();
    const seen = watch(u);
    u.load(new URLRequest('https://evil.example/steal?c=1'));
    await settle();
    expect(seen).toEqual(['securityError']);
    expect(fetched).toEqual([]);
    expect(takeNamedLimits().map((l) => l.id)).toContain('url-refused:https://evil.example/steal?c=1');
  });

  it('a POST is not sent: ioError and url-post-not-sent', async () => {
    files['score.php'] = enc('x');
    const r = new URLRequest('score.php');
    r.method = 'POST';
    const u = new URLLoader();
    const seen = watch(u);
    u.load(r);
    await settle();
    expect(seen).toEqual(['open', 'ioError']);
    expect(fetched).toEqual([]);
    expect(takeNamedLimits().map((l) => l.id)).toContain('url-post-not-sent');
  });

  it('close and a later load drop the events of an earlier load', async () => {
    files['a.txt'] = enc('A');
    files['b.txt'] = enc('B');
    const u = new URLLoader();
    const seen = watch(u);
    u.load(new URLRequest('a.txt'));
    u.load(new URLRequest('b.txt'));
    await settle();
    expect(u.data).toBe('B');
    expect(seen.filter((s) => s === 'complete')).toHaveLength(1);
    const c = new URLLoader();
    const seenC = watch(c);
    c.load(new URLRequest('a.txt'));
    c.close();
    await settle();
    expect(seenC).toEqual([]);
  });

  it('variables that are not name=value pairs report a caught error and no complete', async () => {
    const caught: string[] = [];
    setCaughtErrorSink((e) => caught.push(e.message));
    files['v.txt'] = enc('just text');
    const u = new URLLoader();
    u.dataFormat = 'variables';
    const seen = watch(u);
    u.load(new URLRequest('v.txt'));
    await settle();
    expect(seen).toEqual(['open', 'progress:9/9']);
    expect(caught[0]).toMatch(/#2101/);
  });
});

describe('Loader', () => {
  it('loads an image as its only child: open, progress, init, complete; content is a Bitmap of the image size', async () => {
    files['img/a.png'] = PNG;
    const l = new Loader();
    const info = l.contentLoaderInfo;
    const seen: string[] = [];
    for (const t of ['open', 'progress', 'init', 'complete', 'ioError']) info.addEventListener(t, () => seen.push(t));
    l.load(new URLRequest('img/a.png'));
    expect(l.content).toBeNull();
    await settle();
    await settle();
    expect(seen).toEqual(['open', 'progress', 'init', 'complete']);
    expect(l.content).toBeInstanceOf(LoadedImage);
    expect(l.numChildren).toBe(1);
    expect(String(l.content)).toBe('[object Bitmap]');
    expect([info.width, info.height, info.contentType, info.bytesTotal, info.url]).toEqual([40, 30, 'image/png', 10, 'img/a.png']);
    expect(info.content).toBe(l.content);
    expect(info.loader).toBe(l);
    expect([l.width, l.height]).toEqual([40, 30]);
    l.scaleX = 2;
    expect(l.width).toBe(80);
  });

  it('a child SWF is not loaded: ioError and child-swf:<path>', async () => {
    files['levels/two.swf'] = enc('FWS\x0a1234');
    const l = new Loader();
    const errs: number[] = [];
    l.contentLoaderInfo.addEventListener('ioError', (e) => errs.push((e as IOErrorEvent).errorID));
    l.load(new URLRequest('levels/two.swf'));
    await settle();
    expect(errs).toEqual([2124]);
    expect(l.content).toBeNull();
    expect(takeNamedLimits().map((x) => x.id)).toContain('child-swf:levels/two.swf');
  });

  it('a file of another type is ioError #2124; a missing one #2035; another host securityError', async () => {
    files['t.txt'] = enc('text');
    const codes: string[] = [];
    for (const url of ['t.txt', 'missing.png', 'http://x.example/a.png']) {
      const l = new Loader();
      l.contentLoaderInfo.addEventListener('ioError', (e) => codes.push(`io ${(e as IOErrorEvent).errorID}`));
      l.contentLoaderInfo.addEventListener('securityError', () => codes.push('security'));
      l.load(new URLRequest(url));
    }
    await settle();
    await settle();
    expect(codes.sort()).toEqual(['io 2035', 'io 2124', 'security']);
  });

  it('unload removes the content and dispatches unload; the image box is a hit area', async () => {
    files['a.png'] = PNG;
    const l = new Loader();
    l.load(new URLRequest('a.png'));
    await settle();
    await settle();
    const img = l.content as LoadedImage;
    expect(buildHitView(img).bounds).toEqual({ x: 0, y: 0, width: 40, height: 30 });
    let unloaded = 0;
    l.contentLoaderInfo.addEventListener('unload', () => unloaded++);
    l.unload();
    expect(l.content).toBeNull();
    expect(l.numChildren).toBe(0);
    expect(unloaded).toBe(1);
  });

  it('the runtime pushes a loaded image to a backend that draws images once, and names the limit when it cannot', () => {
    const img = new LoadedImage({ source: 's', width: 4, height: 5 });
    const calls: unknown[] = [];
    const base = { setTransform() {}, setAlpha() {}, setVisible() {}, setGraphics() {}, setText() {} };
    const reg = new NodeRegistry();
    reg.register(img, 'node');
    reg.syncTree({ ...base, setImage: (n: unknown, i: unknown) => calls.push([n, i]) } as never, img);
    reg.syncTree({ ...base, setImage: (n: unknown, i: unknown) => calls.push([n, i]) } as never, img);
    expect(calls).toEqual([['node', { source: 's', width: 4, height: 5 }]]);
    const other = new LoadedImage({ source: 's', width: 1, height: 1 });
    reg.register(other, 'n2');
    takeNamedLimits();
    reg.syncTree(base as never, other);
    expect(takeNamedLimits().map((x) => x.id)).toContain('loaded-image-not-drawn');
  });
});
