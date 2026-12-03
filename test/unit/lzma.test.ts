import { describe, expect, it } from "vitest";
import { decodeLzma, decodeLzmaAlone } from "../../src/facts/lzma";

// Fixtures made once with Python's lzma module (liblzma): FORMAT_ALONE streams (unknown size, end marker) and one
// FORMAT_RAW LZMA1 stream (lc=0 lp=2 pb=0, dict 64 KiB, end marker). The plain bytes are rebuilt here.

const MAX = 1 << 20;

/** Bytes from a 31-bit LCG; the same generator made the fixtures. */
function pseudoRandom(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    out[i] = (x >>> 16) & 0xff;
  }
  return out;
}

const WORDS = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu"];

/** Words in a cycle of 13 plus a run of 5000 "z": long matches and rep matches. */
function repetitive(): Uint8Array {
  let s = "";
  for (let i = 0; i < 3000; i++) s += WORDS[(i * 7) % 13] + String(i % 10) + (i % 5 ? " " : "\n");
  return new TextEncoder().encode(s + "z".repeat(5000));
}

function mixed(): Uint8Array {
  const r = repetitive();
  const out = new Uint8Array(10500);
  out.set(r.subarray(0, 6000), 0);
  out.set(pseudoRandom(1500, 7), 6000);
  out.set(r.subarray(0, 3000), 7500);
  return out;
}

const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

const EMPTY = b64("XQAAgAD//////////wCD//v//8AAAAA=");
const TEXT = b64("XQAAgAD//////////wAkGUmYbxYCh7TP5eHtiDDExDjJ8wcR9S3lYUf//6J2AAA=");
const REP = b64([
  "XQAAgAD//////////wAwmwpnJI9YmTqveKytHK//ED5qGQkdGx0FhHyjyPfI2Oe6XPXL72n7/+hKu7D+6hTMr2JwmcNTKBuc+hBv",
  "txWUVI9GDeztdI63uEhEMo15udOvP/8f46cub64Px7JYZkUa2A6dUWfam4VESxkvy60/vCfWGiv9UhDG1M93jqiaO8emosIjjEPu",
  "ZbNpJnsIKwE7Lfmuo26wLOMb1K9is1KR2ejDLUGwc6hMbToOYj2vOChZXQyU2qYaZMrblc+3C+uUsr+3WhvPRqfOik4yu7dgJ16F",
  "AZ+qrRle5OYUO6uW0xNPxPY8NmkzqnDfsysEXK2qJEV+/4MtXbOfOUQkeGUAWdR5VLrUkOFHbQW38EhWwjQqs7VWYKHEUm3PsI5m",
  "THoA1cInlcsI4bzBXAA5jistj0+PqKg3g2uNV9ZhobQrprlEMYOWGFr989NzHQpv7///7tjLAA==",
].join(""));
const RANDOM = b64([
  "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",
].join(""));
const RAW = b64([
  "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",
].join(""));

/** Props for the raw stream: (pb * 5 + lp) * 9 + lc = 18, dictionary 64 KiB. */
const RAW_PROPS = new Uint8Array([18, 0, 0, 1, 0]);

/** The LZMA-alone stream with its size field set to `size`. */
function withSize(alone: Uint8Array, size: number): Uint8Array {
  const b = alone.slice();
  for (let i = 0; i < 8; i++) b[5 + i] = i < 4 ? (size >>> (8 * i)) & 0xff : 0;
  return b;
}

describe("decodeLzmaAlone", () => {
  it("decodes an empty stream", () => {
    expect(decodeLzmaAlone(EMPTY, MAX)).toEqual(new Uint8Array(0));
    expect(decodeLzmaAlone(withSize(EMPTY, 0), MAX)).toEqual(new Uint8Array(0));
  });

  it("decodes short text", () => {
    expect(new TextDecoder().decode(decodeLzmaAlone(TEXT, MAX)!)).toBe("Hello, LZMA! Hello, LZMA! Hello again.");
  });

  it("decodes highly repetitive data (long and rep matches)", () => {
    expect(decodeLzmaAlone(REP, MAX)).toEqual(repetitive());
  });

  it("decodes incompressible pseudo-random bytes", () => {
    expect(decodeLzmaAlone(RANDOM, MAX)).toEqual(pseudoRandom(4096, 12345));
  });

  it("decodes a known size with an end marker after it", () => {
    expect(decodeLzmaAlone(withSize(REP, repetitive().length), MAX)).toEqual(repetitive());
    expect(decodeLzmaAlone(withSize(RANDOM, 4096), MAX)).toEqual(pseudoRandom(4096, 12345));
  });

  it("decodes a known size without needing the end marker", () => {
    // Drop trailing bytes while the known-size decode still succeeds: the end marker is never read.
    const full = withSize(RANDOM, 4096);
    let n = full.length;
    while (decodeLzmaAlone(full.subarray(0, n - 1), MAX) !== null) n--;
    expect(n).toBeLessThan(full.length);
    expect(decodeLzmaAlone(full.subarray(0, n), MAX)).toEqual(pseudoRandom(4096, 12345));
    expect(decodeLzmaAlone(RANDOM.subarray(0, n), MAX)).toBeNull();
  });

  it("refuses truncated data", () => {
    expect(decodeLzmaAlone(RANDOM.subarray(0, RANDOM.length - 10), MAX)).toBeNull();
    expect(decodeLzmaAlone(REP.subarray(0, 200), MAX)).toBeNull();
    expect(decodeLzmaAlone(TEXT.subarray(0, 12), MAX)).toBeNull();
    expect(decodeLzmaAlone(new Uint8Array(0), MAX)).toBeNull();
  });

  it("refuses corrupted props", () => {
    const b = TEXT.slice();
    b[0] = 225;
    expect(decodeLzmaAlone(b, MAX)).toBeNull();
  });

  it("refuses a declared size above the limit without decoding", () => {
    expect(decodeLzmaAlone(withSize(REP, repetitive().length), 1000)).toBeNull();
    const huge = REP.slice();
    huge.fill(0x7f, 5, 13);
    expect(decodeLzmaAlone(huge, MAX)).toBeNull();
  });

  it("refuses output beyond the limit when the size is unknown", () => {
    expect(decodeLzmaAlone(REP, repetitive().length - 1)).toBeNull();
    expect(decodeLzmaAlone(REP, repetitive().length)).toEqual(repetitive());
  });

  it("refuses an end marker before the declared size", () => {
    expect(decodeLzmaAlone(withSize(TEXT, 100), MAX)).toBeNull();
  });

  it("never throws on corrupted bytes", () => {
    for (let i = 13; i < RANDOM.length; i += 97) {
      const b = RANDOM.slice();
      b[i] ^= 0x55;
      expect(() => decodeLzmaAlone(b, 8192)).not.toThrow();
    }
  });
});

describe("decodeLzma", () => {
  it("decodes non-default lc/lp/pb with unknown size and an end marker", () => {
    expect(decodeLzma(RAW_PROPS, RAW, -1, MAX)).toEqual(mixed());
  });

  it("decodes non-default lc/lp/pb with a known size and an end marker", () => {
    expect(decodeLzma(RAW_PROPS, RAW, 10500, MAX)).toEqual(mixed());
  });

  it("refuses wrong props, truncated data and sizes over the limit", () => {
    expect(decodeLzma(new Uint8Array([93, 0, 0, 1, 0]), RAW, -1, MAX)).not.toEqual(mixed());
    expect(decodeLzma(new Uint8Array([225, 0, 0, 1, 0]), RAW, -1, MAX)).toBeNull();
    expect(decodeLzma(RAW_PROPS.subarray(0, 4), RAW, -1, MAX)).toBeNull();
    expect(decodeLzma(RAW_PROPS, RAW.subarray(0, RAW.length - 6), -1, MAX)).toBeNull();
    expect(decodeLzma(RAW_PROPS, RAW, 10500, 10499)).toBeNull();
    expect(decodeLzma(RAW_PROPS, RAW, -1, 10499)).toBeNull();
  });
});
