// Loader.loadBytes: an image from bytes becomes the content; SWF bytes are a child SWF and are not loaded.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArgumentError, ByteArray, Loader } from '../../template/shim/index';
import type { IOErrorEvent } from '../../template/shim/index';
import { takeNamedLimits } from '../../template/shim/internal';
import { imageTypeOf } from '../../template/shim/Loader';
import { setNetEnv } from '../../template/shim/netEnv';

const settle = () => new Promise((r) => setTimeout(r, 0));
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
function bytesOf(values: number[]): ByteArray {
  const b = new ByteArray();
  for (const v of values) b.writeByte(v);
  return b;
}

beforeEach(() => {
  setNetEnv({
    async fetchFile() {
      return { ok: false, bytes: null, message: 'no files here' };
    },
    async decodeImage(bytes) {
      if (imageTypeOf(bytes) === null) throw new Error('not an image');
      return { source: { fake: true }, width: 40, height: 30 };
    },
  });
  takeNamedLimits();
});
afterEach(() => {
  setNetEnv(null);
});

describe('Loader.loadBytes', () => {
  it('shows an image: open, progress, init, complete, later than the call', async () => {
    const l = new Loader();
    const seen: string[] = [];
    for (const t of ['open', 'progress', 'init', 'complete', 'ioError']) l.contentLoaderInfo.addEventListener(t, (e) => void seen.push(e.type));
    l.loadBytes(bytesOf(PNG_HEAD));
    expect(seen).toEqual([]);
    await settle();
    await settle();
    expect(seen).toEqual(['open', 'progress', 'init', 'complete']);
    expect(l.numChildren).toBe(1);
    expect([l.contentLoaderInfo.width, l.contentLoaderInfo.height, l.contentLoaderInfo.bytesTotal]).toEqual([40, 30, 10]);
  });

  it('SWF bytes are not loaded: ioError 2124 and child-swf-bytes', async () => {
    const l = new Loader();
    const errs: number[] = [];
    l.contentLoaderInfo.addEventListener('ioError', (e) => void errs.push((e as IOErrorEvent).errorID));
    l.loadBytes(bytesOf([0x43, 0x57, 0x53, 10, 1, 2, 3, 4]));
    await settle();
    await settle();
    expect(errs).toEqual([2124]);
    expect(l.content).toBeNull();
    expect(takeNamedLimits().map((x) => x.id)).toContain('child-swf-bytes');
  });

  it('bytes of an unknown type give ioError 2124', async () => {
    const l = new Loader();
    const errs: number[] = [];
    l.contentLoaderInfo.addEventListener('ioError', (e) => void errs.push((e as IOErrorEvent).errorID));
    l.loadBytes(bytesOf([1, 2, 3, 4, 5]));
    await settle();
    await settle();
    expect(errs).toEqual([2124]);
  });

  it('null bytes and empty bytes throw', () => {
    const l = new Loader();
    expect(() => l.loadBytes(null)).toThrow(TypeError);
    expect(() => l.loadBytes(new ByteArray())).toThrow(ArgumentError);
  });

  it('a later load drops the events of an earlier one', async () => {
    const l = new Loader();
    const seen: string[] = [];
    for (const t of ['complete', 'ioError']) l.contentLoaderInfo.addEventListener(t, (e) => void seen.push(e.type));
    l.loadBytes(bytesOf([1, 2, 3]));
    l.loadBytes(bytesOf(PNG_HEAD));
    await settle();
    await settle();
    expect(seen).toEqual(['complete']);
  });
});
