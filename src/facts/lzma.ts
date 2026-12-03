/**
 * LZMA decoding. Pure: bytes in, bytes or null out, never throws; no node:* module and no dependency.
 *
 * Some movies hold their real SWF LZMA-compressed: a DefineBinaryData in the ".lzma" (LZMA-alone) format that a
 * preloader decodes at run time, or a whole file in the ZWS format. Node's zlib has no LZMA, so this is a small
 * decoder written from the LZMA specification (the public-domain LZMA SDK "lzma-specification" text): a range decoder
 * with adaptive bit probabilities, literals coded by the previous byte (lc/lp bits) and matched against the byte at
 * rep0 after a match, lengths from a three-level length coder, distances from a 6-bit slot plus reverse-coded or
 * direct bits, and four recent distances (rep0..rep3) in a 12-state machine.
 *
 * The whole output is kept, so it is the dictionary; `dictSize` from the properties is not needed and not checked,
 * only that a distance does not reach before the first byte written.
 *
 * Formats:
 * - LZMA-alone (".lzma"): 5 property bytes (the lc/lp/pb byte `(pb * 5 + lp) * 9 + lc`, then the dictionary size,
 *   little-endian 32-bit), an 8-byte little-endian uncompressed size (all 0xFF: unknown, the stream ends with an end
 *   marker), then the compressed stream. See `decodeLzmaAlone`.
 * - ZWS SWF: bytes 0-3 "ZWS" and version, 4-8 the file length (little-endian), 8-12 the compressed length, 12-17 the
 *   5 property bytes, then the raw stream with no size field; the uncompressed size is the file length minus 8, and
 *   Flash sometimes writes an end marker after it. Decode with `decodeLzma(bytes.subarray(12, 17),
 *   bytes.subarray(17), fileLength - 8, max)`.
 */

const NUM_STATES = 12;
const POS_STATES_MAX = 16;
const END_POS_MODEL_INDEX = 14;
const NUM_FULL_DISTANCES = 128;
const MATCH_MIN_LEN = 2;
const PROB_INIT = 1024;
const TOP = 0x1000000;

// One table of 11-bit probabilities; these are the offsets of each model in it.
const IS_MATCH = 0;
const IS_REP = IS_MATCH + NUM_STATES * POS_STATES_MAX;
const IS_REP_G0 = IS_REP + NUM_STATES;
const IS_REP_G1 = IS_REP_G0 + NUM_STATES;
const IS_REP_G2 = IS_REP_G1 + NUM_STATES;
const IS_REP0_LONG = IS_REP_G2 + NUM_STATES;
const POS_SLOT = IS_REP0_LONG + NUM_STATES * POS_STATES_MAX;
const SPEC_POS = POS_SLOT + 4 * 64;
const ALIGN = SPEC_POS + 1 + NUM_FULL_DISTANCES - END_POS_MODEL_INDEX;
const LEN_CODER = ALIGN + 16;
// Within a length coder: choice, choice2, low[16][8], mid[16][8], high[256].
const LEN_LOW = 2;
const LEN_MID = LEN_LOW + POS_STATES_MAX * 8;
const LEN_HIGH = LEN_MID + POS_STATES_MAX * 8;
const LEN_SIZE = LEN_HIGH + 256;
const REP_LEN_CODER = LEN_CODER + LEN_SIZE;
const LITERAL = REP_LEN_CODER + LEN_SIZE;

/** Range decoder over `data` with the probability table. Reading past the end yields zeros and sets `pos` past it. */
class RangeDecoder {
  pos = 5;
  range = 0xffffffff;
  code: number;

  constructor(
    readonly data: Uint8Array,
    readonly probs: Uint16Array,
  ) {
    this.code = ((data[1] << 24) | (data[2] << 16) | (data[3] << 8) | data[4]) >>> 0;
  }

  private normalize(): void {
    if (this.range < TOP) {
      this.range *= 256;
      const p = this.pos++;
      this.code = this.code * 256 + (p < this.data.length ? this.data[p] : 0);
    }
  }

  bit(i: number): number {
    const p = this.probs[i];
    const bound = (this.range >>> 11) * p;
    let b: number;
    if (this.code < bound) {
      this.range = bound;
      this.probs[i] = p + ((2048 - p) >>> 5);
      b = 0;
    } else {
      this.range -= bound;
      this.code -= bound;
      this.probs[i] = p - (p >>> 5);
      b = 1;
    }
    if (this.range < TOP) {
      this.range *= 256;
      const q = this.pos++;
      this.code = this.code * 256 + (q < this.data.length ? this.data[q] : 0);
    }
    return b;
  }

  bitTree(base: number, numBits: number): number {
    let m = 1;
    for (let i = 0; i < numBits; i++) m = (m << 1) | this.bit(base + m);
    return m - (1 << numBits);
  }

  reverseBitTree(base: number, numBits: number): number {
    let m = 1;
    let sym = 0;
    for (let i = 0; i < numBits; i++) {
      const b = this.bit(base + m);
      m = (m << 1) | b;
      sym |= b << i;
    }
    return sym;
  }

  direct(numBits: number): number {
    let res = 0;
    for (let i = 0; i < numBits; i++) {
      this.range = Math.floor(this.range / 2);
      let b = 0;
      if (this.code >= this.range) {
        this.code -= this.range;
        b = 1;
      }
      res = res * 2 + b;
      this.normalize();
    }
    return res;
  }

  len(base: number, posState: number): number {
    if (this.bit(base) === 0) return this.bitTree(base + LEN_LOW + posState * 8, 3);
    if (this.bit(base + 1) === 0) return 8 + this.bitTree(base + LEN_MID + posState * 8, 3);
    return 16 + this.bitTree(base + LEN_HIGH, 8);
  }
}

/**
 * Decodes a raw LZMA stream. `props` is the 5 property bytes, `data` the stream after them, `outSize` the
 * uncompressed size or -1 when it is unknown and the stream must end with an end marker. With a known size, decoding
 * stops at that size; an end marker there is not read, and one before it is an error.
 *
 * Null when the properties are invalid (fewer than 5 bytes or the first above 224), `outSize` exceeds
 * `maxOutputLength`, the output would exceed it, the stream reads past the end of `data`, a distance reaches before
 * the first byte, a match runs past `outSize`, or the stream is otherwise corrupt.
 */
export function decodeLzma(
  props: Uint8Array,
  data: Uint8Array,
  outSize: number,
  maxOutputLength: number,
): Uint8Array | null {
  if (props.length < 5 || props[0] >= 9 * 5 * 5) return null;
  if (!Number.isSafeInteger(outSize) || outSize < -1 || outSize > maxOutputLength) return null;
  const sizeKnown = outSize >= 0;
  let d = props[0];
  const lc = d % 9;
  d = (d - lc) / 9;
  const lp = d % 5;
  const pb = (d - lp) / 5;
  if (sizeKnown && outSize === 0 && data.length === 0) return new Uint8Array(0);
  if (data.length < 5 || data[0] !== 0) return null;

  const probs = new Uint16Array(LITERAL + (0x300 << (lc + lp))).fill(PROB_INIT);
  const rc = new RangeDecoder(data, probs);
  if (rc.code === rc.range) return null;
  const inLen = data.length;

  let out = new Uint8Array(sizeKnown ? outSize : Math.min(maxOutputLength, Math.max(65536, inLen * 4)));
  let cap = out.length;
  const limit = sizeKnown ? outSize : maxOutputLength;
  let outPos = 0;
  const pbMask = (1 << pb) - 1;
  const lpMask = (1 << lp) - 1;
  const lcShift = 8 - lc;
  let state = 0;
  let rep0 = 0;
  let rep1 = 0;
  let rep2 = 0;
  let rep3 = 0;

  for (;;) {
    if (rc.pos > inLen) return null;
    if (sizeKnown && outPos === outSize) break;
    const posState = outPos & pbMask;

    if (rc.bit(IS_MATCH + (state << 4) + posState) === 0) {
      // Literal.
      if (outPos >= cap) {
        if (cap >= limit) return null;
        cap = Math.min(limit, cap * 2);
        const grown = new Uint8Array(cap);
        grown.set(out);
        out = grown;
      }
      const prev = outPos > 0 ? out[outPos - 1] : 0;
      const base = LITERAL + 0x300 * (((outPos & lpMask) << lc) + (prev >>> lcShift));
      let sym = 1;
      if (state >= 7) {
        let matchByte = out[outPos - rep0 - 1];
        do {
          const matchBit = (matchByte >>> 7) & 1;
          matchByte <<= 1;
          const b = rc.bit(base + ((1 + matchBit) << 8) + sym);
          sym = (sym << 1) | b;
          if (matchBit !== b) break;
        } while (sym < 0x100);
      }
      while (sym < 0x100) sym = (sym << 1) | rc.bit(base + sym);
      out[outPos++] = sym;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }

    let len: number;
    if (rc.bit(IS_REP + state) === 0) {
      // Simple match: a new distance.
      rep3 = rep2;
      rep2 = rep1;
      rep1 = rep0;
      len = rc.len(LEN_CODER, posState);
      state = state < 7 ? 7 : 10;
      const lenState = len < 3 ? len : 3;
      const slot = rc.bitTree(POS_SLOT + (lenState << 6), 6);
      if (slot < 4) {
        rep0 = slot;
      } else {
        const numDirect = (slot >>> 1) - 1;
        let dist = (2 | (slot & 1)) * 2 ** numDirect;
        if (slot < END_POS_MODEL_INDEX) {
          dist += rc.reverseBitTree(SPEC_POS + dist - slot, numDirect);
        } else {
          dist += rc.direct(numDirect - 4) * 16;
          dist += rc.reverseBitTree(ALIGN, 4);
        }
        rep0 = dist;
      }
      if (rep0 === 0xffffffff) {
        // End marker.
        if (rc.pos > inLen || rc.code !== 0) return null;
        if (sizeKnown && outPos !== outSize) return null;
        break;
      }
    } else {
      if (outPos === 0) return null;
      if (rc.bit(IS_REP_G0 + state) === 0) {
        if (rc.bit(IS_REP0_LONG + (state << 4) + posState) === 0) {
          // Short rep: one byte at rep0.
          if (rep0 >= outPos) return null;
          if (outPos >= cap) {
            if (cap >= limit) return null;
            cap = Math.min(limit, cap * 2);
            const grown = new Uint8Array(cap);
            grown.set(out);
            out = grown;
          }
          state = state < 7 ? 9 : 11;
          out[outPos] = out[outPos - rep0 - 1];
          outPos++;
          continue;
        }
      } else {
        let dist: number;
        if (rc.bit(IS_REP_G1 + state) === 0) {
          dist = rep1;
        } else {
          if (rc.bit(IS_REP_G2 + state) === 0) {
            dist = rep2;
          } else {
            dist = rep3;
            rep3 = rep2;
          }
          rep2 = rep1;
        }
        rep1 = rep0;
        rep0 = dist;
      }
      len = rc.len(REP_LEN_CODER, posState);
      state = state < 7 ? 8 : 11;
    }

    // Copy len + 2 bytes from rep0 + 1 back.
    if (rep0 >= outPos) return null;
    len += MATCH_MIN_LEN;
    const end = outPos + len;
    if (end > limit) return null;
    if (end > cap) {
      cap = Math.min(limit, Math.max(end, cap * 2));
      const grown = new Uint8Array(cap);
      grown.set(out);
      out = grown;
    }
    let src = outPos - rep0 - 1;
    if (len > 16 && rep0 + 1 >= len) {
      out.copyWithin(outPos, src, src + len);
      outPos = end;
    } else {
      while (outPos < end) out[outPos++] = out[src++];
    }
  }

  if (rc.pos > inLen) return null;
  return outPos === out.length ? out : out.slice(0, outPos);
}

/**
 * Decodes the LZMA-alone (".lzma") format: 5 property bytes, an 8-byte little-endian uncompressed size (all 0xFF when
 * unknown and the stream ends with an end marker), then the stream. Null when the header is short, the declared size
 * exceeds `maxOutputLength` (checked before decoding), or `decodeLzma` fails.
 */
export function decodeLzmaAlone(bytes: Uint8Array, maxOutputLength: number): Uint8Array | null {
  if (bytes.length < 13) return null;
  let unknown = true;
  for (let i = 5; i < 13; i++) if (bytes[i] !== 0xff) unknown = false;
  let size = -1;
  if (!unknown) {
    // Sizes from 2^53 up are far above any limit; refuse them before they lose precision.
    if (bytes[12] !== 0 || bytes[11] > 0x1f) return null;
    size = 0;
    for (let i = 12; i >= 5; i--) size = size * 256 + bytes[i];
    if (size > maxOutputLength) return null;
  }
  return decodeLzma(bytes.subarray(0, 5), bytes.subarray(13), size, maxOutputLength);
}
