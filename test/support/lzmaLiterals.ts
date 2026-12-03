/**
 * A test-only LZMA encoder that codes every byte as a literal (no matches), with the properties lc=3 lp=0 pb=2
 * (0x5d) and no end marker. The output is a valid raw LZMA stream, so tests can build real ZWS files and LZMA-alone
 * payloads of any content without Python or a dependency. Compression is poor by design.
 */

/** The property byte for lc=3 lp=0 pb=2. */
export const LITERAL_PROPS = 0x5d;

/** The raw stream of `data` (no properties, no size), decodable with `decodeLzma([0x5d, dict...], s, data.length)`. */
export function lzmaLiterals(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let low = 0;
  let range = 0xffffffff;
  let cache = 0;
  let cacheSize = 1;
  const shiftLow = (): void => {
    if (low < 0xff000000 || low > 0xffffffff) {
      const carry = low > 0xffffffff ? 1 : 0;
      let temp = cache;
      do {
        out.push((temp + carry) & 0xff);
        temp = 0xff;
      } while (--cacheSize !== 0);
      cache = Math.floor((low % 2 ** 32) / 2 ** 24);
    }
    cacheSize++;
    low = (low % 2 ** 24) * 256;
  };
  const bit = (probs: Uint16Array, i: number, b: number): void => {
    const p = probs[i];
    const bound = (range >>> 11) * p;
    if (b === 0) {
      range = bound;
      probs[i] = p + ((2048 - p) >>> 5);
    } else {
      low += bound;
      range -= bound;
      probs[i] = p - (p >>> 5);
    }
    while (range < 0x1000000) {
      range = (range * 256) >>> 0;
      shiftLow();
    }
  };
  const isMatch = new Uint16Array(4).fill(1024); // state 0 only; pb=2 gives four position states
  const literal = new Uint16Array(0x300 * 8).fill(1024); // lc=3: eight contexts from the previous byte
  for (let pos = 0; pos < data.length; pos++) {
    bit(isMatch, pos & 3, 0);
    const base = 0x300 * ((pos > 0 ? data[pos - 1] : 0) >>> 5);
    let sym = 1;
    for (let k = 7; k >= 0; k--) {
      const b = (data[pos] >>> k) & 1;
      bit(literal, base + sym, b);
      sym = (sym << 1) | b;
    }
  }
  for (let i = 0; i < 5; i++) shiftLow();
  return Uint8Array.from(out);
}

/** A ZWS file around an uncompressed body: header, compressed length, properties (1 MiB dictionary), stream. */
export function zwsFile(version: number, declaredLength: number, body: Uint8Array): Uint8Array {
  const stream = lzmaLiterals(body);
  const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  return Uint8Array.from([0x5a, 0x57, 0x53, version, ...u32(declaredLength), ...u32(stream.length), LITERAL_PROPS, 0, 0, 0x10, 0, ...stream]);
}
