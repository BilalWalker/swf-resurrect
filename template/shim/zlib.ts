// DEFLATE (RFC 1951) and its zlib wrapper (RFC 1950), for ByteArray. Pure functions over bytes, synchronous: AS3 code
// reads the result on the next line, so the browser's DecompressionStream (asynchronous) cannot serve it.
//
// Reading is complete: stored, fixed and dynamic blocks. Writing is not a compressor: it wraps the bytes in stored
// blocks, which every reader accepts and which is a few bytes longer than the input.

/** Thrown for bytes that are not valid DEFLATE or zlib data; ByteArray turns it into Flash's Error #2058. */
export class ZlibDataError extends Error {}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const MAX_BITS = 15;

/** A canonical Huffman code: how many codes there are of each length, and the symbols in code order. */
interface Huffman {
  readonly counts: Uint16Array;
  readonly symbols: Uint16Array;
}

function huffman(lengths: ArrayLike<number>, n: number): Huffman {
  const counts = new Uint16Array(MAX_BITS + 1);
  for (let i = 0; i < n; i++) counts[lengths[i]!]!++;
  // More codes of some length than that length has room for: not a code.
  let left = 1;
  for (let len = 1; len <= MAX_BITS; len++) {
    left = left * 2 - counts[len]!;
    if (left < 0) throw new ZlibDataError('over-subscribed Huffman code');
  }
  const offsets = new Uint16Array(MAX_BITS + 2);
  for (let len = 1; len <= MAX_BITS; len++) offsets[len + 1] = offsets[len]! + counts[len]!;
  const symbols = new Uint16Array(n);
  for (let s = 0; s < n; s++) if (lengths[s] !== 0) symbols[offsets[lengths[s]!]!++] = s;
  return { counts, symbols };
}

let fixed: { lit: Huffman; dist: Huffman } | null = null;
function fixedCodes(): { lit: Huffman; dist: Huffman } {
  if (fixed !== null) return fixed;
  const l = new Uint8Array(288);
  l.fill(8, 0, 144);
  l.fill(9, 144, 256);
  l.fill(7, 256, 280);
  l.fill(8, 280, 288);
  fixed = { lit: huffman(l, 288), dist: huffman(new Uint8Array(30).fill(5), 30) };
  return fixed;
}

/**
 * Inflates the raw DEFLATE stream that starts at `start`. Returns the bytes and the index after the last byte the
 * stream used. Throws ZlibDataError for a stream that is cut short or not valid.
 */
export function inflateRaw(src: Uint8Array, start = 0): { out: Uint8Array; end: number } {
  let pos = start;
  let bitBuf = 0;
  let bitCount = 0;
  let out = new Uint8Array(Math.max(256, (src.length - start) * 4));
  let outLen = 0;

  const bits = (n: number): number => {
    while (bitCount < n) {
      if (pos >= src.length) throw new ZlibDataError('the data ends inside a block');
      bitBuf |= src[pos++]! << bitCount;
      bitCount += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return v;
  };
  const decode = (h: Huffman): number => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= MAX_BITS; len++) {
      code |= bits(1);
      const count = h.counts[len]!;
      if (code - count < first) return h.symbols[index + (code - first)]!;
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new ZlibDataError('a code that is not in the Huffman table');
  };
  const room = (n: number): void => {
    if (outLen + n <= out.length) return;
    const next = new Uint8Array(Math.max(out.length * 2, outLen + n));
    next.set(out.subarray(0, outLen));
    out = next;
  };

  let last = false;
  while (!last) {
    last = bits(1) === 1;
    const type = bits(2);
    if (type === 0) {
      // Stored: the rest of the current byte is skipped, then LEN, its complement, and LEN bytes.
      bitBuf = 0;
      bitCount = 0;
      if (pos + 4 > src.length) throw new ZlibDataError('the data ends inside a stored block');
      const len = src[pos]! | (src[pos + 1]! << 8);
      const nlen = src[pos + 2]! | (src[pos + 3]! << 8);
      if ((len ^ 0xffff) !== nlen) throw new ZlibDataError('the length of a stored block does not match its complement');
      pos += 4;
      if (pos + len > src.length) throw new ZlibDataError('the data ends inside a stored block');
      room(len);
      out.set(src.subarray(pos, pos + len), outLen);
      outLen += len;
      pos += len;
      continue;
    }
    if (type === 3) throw new ZlibDataError('block type 3');
    let lit: Huffman;
    let dist: Huffman;
    if (type === 1) ({ lit, dist } = fixedCodes());
    else {
      const nLit = bits(5) + 257;
      const nDist = bits(5) + 1;
      const nCode = bits(4) + 4;
      if (nLit > 286 || nDist > 30) throw new ZlibDataError('too many length or distance codes');
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < nCode; i++) codeLengths[CODE_LENGTH_ORDER[i]!] = bits(3);
      const lengthCode = huffman(codeLengths, 19);
      const lengths = new Uint8Array(nLit + nDist);
      let i = 0;
      while (i < nLit + nDist) {
        const sym = decode(lengthCode);
        if (sym < 16) {
          lengths[i++] = sym;
          continue;
        }
        let value = 0;
        let repeat: number;
        if (sym === 16) {
          if (i === 0) throw new ZlibDataError('a repeat with no length before it');
          value = lengths[i - 1]!;
          repeat = 3 + bits(2);
        } else if (sym === 17) repeat = 3 + bits(3);
        else repeat = 11 + bits(7);
        if (i + repeat > nLit + nDist) throw new ZlibDataError('a repeat past the end of the code lengths');
        while (repeat-- > 0) lengths[i++] = value;
      }
      if (lengths[256] === 0) throw new ZlibDataError('no end-of-block code');
      lit = huffman(lengths, nLit);
      dist = huffman(lengths.subarray(nLit), nDist);
    }
    for (;;) {
      const sym = decode(lit);
      if (sym < 256) {
        room(1);
        out[outLen++] = sym;
        continue;
      }
      if (sym === 256) break;
      const li = sym - 257;
      if (li >= 29) throw new ZlibDataError('a length code that is not valid');
      const len = LEN_BASE[li]! + bits(LEN_EXTRA[li]!);
      const di = decode(dist);
      if (di >= 30) throw new ZlibDataError('a distance code that is not valid');
      const d = DIST_BASE[di]! + bits(DIST_EXTRA[di]!);
      if (d > outLen) throw new ZlibDataError('a distance that reaches before the start of the output');
      room(len);
      // Byte by byte: the source may overlap what is being written (a run).
      for (let k = 0; k < len; k++, outLen++) out[outLen] = out[outLen - d]!;
    }
  }
  return { out: out.slice(0, outLen), end: pos };
}

export function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; ) {
    // 5552 bytes is the most that can be summed before the sums must be reduced.
    const stop = Math.min(bytes.length, i + 5552);
    for (; i < stop; i++) {
      a += bytes[i]!;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Reads a zlib stream: checks the two header bytes and the Adler-32 at the end. */
export function inflateZlib(src: Uint8Array): Uint8Array {
  if (src.length < 6) throw new ZlibDataError('too short for a zlib stream');
  const cmf = src[0]!;
  const flg = src[1]!;
  if ((cmf & 0x0f) !== 8 || ((cmf << 8) | flg) % 31 !== 0) throw new ZlibDataError('not a zlib header');
  if ((flg & 0x20) !== 0) throw new ZlibDataError('a zlib stream with a preset dictionary');
  const { out, end } = inflateRaw(src, 2);
  if (end + 4 > src.length) throw new ZlibDataError('the zlib checksum is missing');
  const want = ((src[end]! << 24) | (src[end + 1]! << 16) | (src[end + 2]! << 8) | src[end + 3]!) >>> 0;
  if (adler32(out) !== want) throw new ZlibDataError('the zlib checksum does not match');
  return out;
}

/** A valid raw DEFLATE stream that holds `src` in stored blocks (no compression): 5 bytes more per 65535 bytes. */
export function deflateRawStored(src: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(src.length / 0xffff));
  const out = new Uint8Array(src.length + blocks * 5);
  let o = 0;
  for (let b = 0; b < blocks; b++) {
    const from = b * 0xffff;
    const len = Math.min(0xffff, src.length - from);
    out[o++] = b === blocks - 1 ? 1 : 0;
    out[o++] = len & 0xff;
    out[o++] = len >>> 8;
    out[o++] = ~len & 0xff;
    out[o++] = (~len >>> 8) & 0xff;
    out.set(src.subarray(from, from + len), o);
    o += len;
  }
  return out;
}

/** A valid zlib stream that holds `src` in stored blocks. */
export function deflateZlibStored(src: Uint8Array): Uint8Array {
  const raw = deflateRawStored(src);
  const out = new Uint8Array(raw.length + 6);
  out[0] = 0x78;
  out[1] = 0x01;
  out.set(raw, 2);
  const sum = adler32(src);
  out[out.length - 4] = sum >>> 24;
  out[out.length - 3] = (sum >>> 16) & 0xff;
  out[out.length - 2] = (sum >>> 8) & 0xff;
  out[out.length - 1] = sum & 0xff;
  return out;
}
