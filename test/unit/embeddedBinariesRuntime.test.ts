import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEmbeddedBinaries } from '../../template/runtime/embeddedBinaries';
import { ByteArray } from '../../template/shim';
import { setEmbeddedBytesLookup } from '../../template/shim/ByteArray';
import { takeNamedLimits } from '../../template/shim/errorSink';

class LevelData extends ByteArray {}
class LevelDataChild extends LevelData {}
class Other extends ByteArray {}
class Missing extends ByteArray {}

const FILES: Record<string, number[]> = { 'assets/binary/7.bin': [1, 2, 3, 250], 'assets/binary/9.bin': [] };

beforeEach(() => {
  takeNamedLimits();
  vi.stubGlobal('fetch', async (url: string) => {
    const bytes = FILES[url];
    if (bytes === undefined) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(bytes).buffer };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setEmbeddedBytesLookup(null);
});

describe('embedded binary data (real-games D40)', () => {
  it('fills a linked ByteArray subclass at construction: bytes, length, position 0', async () => {
    await loadEmbeddedBinaries([[LevelData, 'binary/7.bin']]);
    const d = new LevelData();
    expect(d.length).toBe(4);
    expect(d.position).toBe(0);
    expect(d.bytesAvailable).toBe(4);
    expect([d[0], d[1], d[2], d[3]]).toEqual([1, 2, 3, 250]);
    expect(d.readUnsignedByte()).toBe(1);
    expect(d).toBeInstanceOf(LevelData);
  });

  it('gives each instance its own copy', async () => {
    await loadEmbeddedBinaries([[LevelData, 'binary/7.bin']]);
    const a = new LevelData();
    const b = new LevelData();
    a[0] = 99;
    a.position = 4;
    a.writeByte(5);
    expect(a.length).toBe(5);
    expect(b[0]).toBe(1);
    expect(b.length).toBe(4);
    expect(new LevelData()[0]).toBe(1);
  });

  it('finds the nearest listed class up the chain, and leaves other classes and plain ByteArray empty', async () => {
    await loadEmbeddedBinaries([[LevelData, 'binary/7.bin']]);
    expect(new LevelDataChild().length).toBe(4);
    expect(new Other().length).toBe(0);
    expect(new ByteArray().length).toBe(0);
  });

  it('takes an empty file as an empty ByteArray that can still grow', async () => {
    await loadEmbeddedBinaries([[Other, 'binary/9.bin']]);
    const o = new Other();
    expect(o.length).toBe(0);
    o.writeInt(7);
    expect(o.length).toBe(4);
    expect(takeNamedLimits().map((l) => l.id).filter((i) => i.startsWith('embedded-binary'))).toEqual([]);
  });

  it('records embedded-binary-not-loaded:<path> for a file that fails and goes on with the rest', async () => {
    await loadEmbeddedBinaries([[Missing, 'binary/404.bin'], [LevelData, 'binary/7.bin']]);
    expect(takeNamedLimits().map((l) => l.id)).toContain('embedded-binary-not-loaded:binary/404.bin');
    expect(new Missing().length).toBe(0);
    expect(new LevelData().length).toBe(4);
  });

  it('uses the asset base it is given', async () => {
    FILES['other/binary/1.bin'] = [8];
    await loadEmbeddedBinaries([[Other, 'binary/1.bin']], 'other/');
    expect(new Other()[0]).toBe(8);
    delete FILES['other/binary/1.bin'];
  });

  it('constructs as before when no lookup is installed', () => {
    setEmbeddedBytesLookup(null);
    expect(new LevelData().length).toBe(0);
  });
});
