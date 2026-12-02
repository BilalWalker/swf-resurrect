// template/shim/zlib.ts and the four ByteArray calls over it, checked against Node's zlib in both directions.
import { deflateRawSync, deflateSync, inflateRawSync, inflateSync, constants } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ByteArray, EOFError, IOError } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { ZlibDataError, adler32, deflateRawStored, deflateZlibStored, inflateRaw, inflateZlib } from '../../template/shim/zlib';

/** Bytes from a small generator, so the test data is the same on every run. */
function noise(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n);
  let x = seed >>> 0;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
}
const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const INPUTS: Array<[string, Uint8Array]> = [
  ['empty', new Uint8Array(0)],
  ['one byte', Uint8Array.of(7)],
  ['short text', text('hello, hello, hello, hello')],
  ['a long run', new Uint8Array(100000).fill(65)],
  ['repeating text', text('level:1;tiles:0,0,1,1,2,0,0,3;'.repeat(3000))],
  ['noise', noise(70000, 1)],
  ['text and noise', Uint8Array.from([...text('abc'.repeat(500)), ...noise(3000, 2), ...text('xyz'.repeat(500))])],
];
const LEVELS = [0, 1, 6, 9];

describe('inflate against Node zlib', () => {
  for (const [name, data] of INPUTS) {
    it(`${name}: zlib and raw streams of every level, and the fixed-code strategy`, () => {
      for (const level of LEVELS) {
        expect(Buffer.from(inflateZlib(deflateSync(data, { level }))).equals(Buffer.from(data)), `zlib level ${level}`).toBe(true);
        const raw = deflateRawSync(data, { level });
        const r = inflateRaw(raw);
        expect(Buffer.from(r.out).equals(Buffer.from(data)), `raw level ${level}`).toBe(true);
        expect(r.end).toBe(raw.length);
      }
      const fixed = deflateSync(data, { strategy: constants.Z_FIXED });
      expect(Buffer.from(inflateZlib(fixed)).equals(Buffer.from(data)), 'fixed codes').toBe(true);
    });
  }
  it('adler32 of "Wikipedia" is 0x11E60398', () => {
    expect(adler32(text('Wikipedia'))).toBe(0x11e60398);
  });
});

describe('stored deflate is read by Node zlib', () => {
  for (const [name, data] of INPUTS) {
    it(name, () => {
      expect(inflateSync(deflateZlibStored(data)).equals(Buffer.from(data))).toBe(true);
      expect(inflateRawSync(deflateRawStored(data)).equals(Buffer.from(data))).toBe(true);
    });
  }
});

describe('data that is not a stream', () => {
  it('throws ZlibDataError: wrong header, wrong checksum, cut short, block type 3, a distance before the start', () => {
    const good = deflateSync(text('hello, hello, hello, hello'));
    expect(() => inflateZlib(text('not zlib at all'))).toThrow(ZlibDataError);
    const badSum = Uint8Array.from(good);
    badSum[badSum.length - 1] ^= 1;
    expect(() => inflateZlib(badSum)).toThrow(/checksum/);
    expect(() => inflateZlib(good.subarray(0, good.length - 6))).toThrow(ZlibDataError);
    expect(() => inflateRaw(Uint8Array.of(0x07))).toThrow(/block type 3/);
    // Fixed block: length 3 at distance 1 with nothing written yet.
    expect(() => inflateRaw(Uint8Array.of(0x03, 0x02, 0x00))).toThrow(ZlibDataError);
    expect(() => inflateRaw(new Uint8Array(0))).toThrow(ZlibDataError);
  });
});

describe('ByteArray compression', () => {
  const filled = (bytes: Uint8Array): ByteArray => {
    const b = new ByteArray();
    b._setBytes(bytes);
    return b;
  };
  it('uncompress reads what Node compressed and leaves the position at 0', () => {
    const b = filled(deflateSync(text('score=1200&name=abc'), { level: 9 }));
    b.position = 5;
    b.uncompress();
    expect([b.length, b.position]).toEqual([19, 0]);
    expect(b.readUTFBytes(b.length)).toBe('score=1200&name=abc');
  });
  it('inflate reads a raw stream; uncompress("deflate") is the same', () => {
    const raw = deflateRawSync(text('abcabcabcabc'));
    const a = filled(raw);
    a.inflate();
    const b = filled(raw);
    b.uncompress('deflate');
    expect([a.toString(), b.toString()]).toEqual(['abcabcabcabc', 'abcabcabcabc']);
  });
  it('compress writes a stream Node reads, moves the position to the end and says it is not smaller', () => {
    takeNamedLimits();
    const b = filled(text('abcabcabcabc'));
    b.compress();
    expect(b.position).toBe(b.length);
    expect(inflateSync(b._bytes()).toString()).toBe('abcabcabcabc');
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['bytearray-compress-stored']);
    const d = filled(text('abcabcabcabc'));
    d.deflate();
    expect(inflateRawSync(d._bytes()).toString()).toBe('abcabcabcabc');
  });
  it('compress then uncompress gives the bytes back, an empty array included', () => {
    for (const [, data] of INPUTS) {
      const b = filled(data);
      b.compress();
      b.uncompress();
      expect(Buffer.from(b._bytes()).equals(Buffer.from(data))).toBe(true);
      expect(b.position).toBe(0);
    }
    const empty = new ByteArray();
    empty.compress();
    empty.uncompress();
    expect(empty.length).toBe(0);
    empty.writeByte(9);
    expect([empty.length, empty[0]]).toEqual([1, 9]);
  });
  it('bad data throws IOError #2058 and leaves the content as it was', () => {
    const b = filled(text('plain text'));
    b.position = 3;
    let thrown: unknown;
    try {
      b.uncompress();
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(IOError);
    expect((thrown as IOError).errorID).toBe(2058);
    expect([b.toString(), b.position]).toEqual(['plain text', 3]);
  });
  it('EOFError is an IOError', () => {
    expect(new EOFError('x', 2030)).toBeInstanceOf(IOError);
    expect(new EOFError('x', 2030).name).toBe('EOFError');
  });
});
