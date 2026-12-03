// Unwrap rule (docs/outcome.md "Wrapper files", src/facts/unwrap.ts): synthetic wrapper files built in the test.
import { describe, expect, it } from "vitest";
import { readFacts } from "../../src/facts/readFacts";
import { MAX_UNWRAP_DEPTH, unwrapEmbedded } from "../../src/facts/unwrap";
import type { FactsOk } from "../../src/facts/unwrap";
import { TAG, binaryDataTag, buildSwf, cut, flipByte, nodeInflate, tag } from "../support/hostileSwf";
import { LITERAL_PROPS, lzmaLiterals } from "../support/lzmaLiterals";

const limits = { maxSizeBytes: 20 * 1024 * 1024 };
const METADATA = 77;

/** A real small SWF with `pad` bytes of a Metadata tag, so it can outweigh the wrapper around it. */
function innerSwf(sig: "FWS" | "CWS" | "ZWS", pad = 200, extra: number[][] = []): Uint8Array {
  return buildSwf({ signature: sig, tags: [tag(TAG.DoABC, [1, 2, 3]), tag(METADATA, Array.from({ length: pad }, () => 0x20)), ...extra] });
}

const wrap = (inner: Uint8Array, id = 46, sig: "FWS" | "CWS" = "FWS", extra: number[][] = []): Uint8Array =>
  buildSwf({ signature: sig, tags: [tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(id, inner), ...extra] });

const read = (bytes: Uint8Array): FactsOk => {
  const r = readFacts(bytes, limits, nodeInflate);
  if (!r.ok) throw new Error(`expected ok, got ${r.reasonCode}`);
  return r;
};
const unwrap = (bytes: Uint8Array, l = limits) => unwrapEmbedded(bytes, read(bytes), l, nodeInflate);

describe("unwrap rule", () => {
  for (const sig of ["FWS", "CWS", "ZWS"] as const) {
    for (const outer of ["FWS", "CWS"] as const) {
      it(`takes a ${sig} SWF out of a ${outer} wrapper that holds only it`, () => {
        const inner = innerSwf(sig);
        const r = unwrap(wrap(inner, 46, outer));
        expect(r.steps).toEqual([{ characterId: 46, signature: sig, version: 10, sizeBytes: inner.length }]);
        expect(Buffer.from(r.bytes).equals(Buffer.from(inner))).toBe(true);
        expect(r.read.facts.signature).toBe(sig);
        expect(r.read.facts.sizeBytes).toBe(inner.length);
      });
    }
  }

  it("keeps the input when there is no embedded SWF", () => {
    const bytes = innerSwf("FWS");
    const r = unwrap(bytes);
    expect(r.steps).toEqual([]);
    expect(r.bytes).toBe(bytes);
  });

  it("does not guess between two embedded SWFs", () => {
    const bytes = buildSwf({ tags: [binaryDataTag(1, innerSwf("FWS", 400)), binaryDataTag(2, innerSwf("CWS", 400))] });
    const r = unwrap(bytes);
    expect(r.steps).toEqual([]);
    expect(r.read.embeddedSwfs).toHaveLength(2);
  });

  it("does not unwrap an embedded SWF smaller than half of the file (an asset, not a wrapper)", () => {
    const big = tag(METADATA, Array.from({ length: 2000 }, () => 0x41));
    const r = unwrap(wrap(innerSwf("FWS", 200), 46, "FWS", [big]));
    expect(r.steps).toEqual([]);
    expect(r.read.embeddedSwfs).toHaveLength(1);
  });

  it("the half is measured on the uncompressed length of a CWS wrapper", () => {
    const big = tag(METADATA, Array.from({ length: 2000 }, () => 0x41)); // compresses to a few bytes
    expect(unwrap(wrap(innerSwf("FWS", 200), 46, "CWS", [big])).steps).toEqual([]);
  });

  it("does not unwrap a payload the Facts_Reader refuses", () => {
    // Declared length one too long: damaged.
    const damaged = innerSwf("FWS");
    damaged[4] += 1;
    expect(unwrap(wrap(damaged)).steps).toEqual([]);
    // ActionScript 1 or 2 is no refusal since the AVM1 path: such a payload passes, as the same file uploaded does.
    const as2 = buildSwf({ tags: [tag(TAG.DoAction, [0]), tag(METADATA, Array.from({ length: 200 }, () => 1))] });
    expect(unwrap(wrap(as2)).steps).toHaveLength(1);
    // Larger than the size limit of an upload.
    const inner = innerSwf("FWS", 600);
    const over = unwrap(wrap(inner), { maxSizeBytes: inner.length - 1 });
    expect(over.steps).toEqual([]);
    expect(over.tooLarge).toEqual({ characterId: 46, sizeBytes: inner.length });
    expect(unwrap(wrap(inner), { maxSizeBytes: inner.length }).steps).toHaveLength(1);
    expect(unwrap(wrap(inner), { maxSizeBytes: inner.length }).tooLarge).toBeUndefined();
  });

  it("does not unwrap a ZWS payload whose compressed length runs past its end", () => {
    const z = innerSwf("ZWS", 200);
    const past = z.length - 17 + 1;
    z.set([past & 255, (past >> 8) & 255, 0, 0], 8);
    expect(unwrap(wrap(z)).steps).toEqual([]);
  });

  it("opens a wrapper inside a wrapper, at most MAX_UNWRAP_DEPTH levels", () => {
    const innermost = innerSwf("CWS", 300);
    let file = innermost;
    const levels: Uint8Array[] = [innermost];
    for (let i = 0; i < 5; i++) {
      file = wrap(file, 10 + i, i % 2 === 0 ? "FWS" : "CWS");
      levels.unshift(file);
    }
    // levels[0] is the outermost file (5 wrappers), levels[5] the innermost.
    expect(MAX_UNWRAP_DEPTH).toBe(3);
    const r = unwrap(levels[0]);
    expect(r.steps.map((s) => s.characterId)).toEqual([14, 13, 12]);
    expect(Buffer.from(r.bytes).equals(Buffer.from(levels[3]))).toBe(true);
    // The level that was not opened still holds its embedded SWF, so it stays the embedded-swf gap.
    expect(r.read.embeddedSwfs.map((e) => e.characterId)).toEqual([11]);
    const two = unwrap(levels[3]);
    expect(two.steps.map((s) => s.characterId)).toEqual([11, 10]);
    expect(Buffer.from(two.bytes).equals(Buffer.from(innermost))).toBe(true);
    expect(two.read.embeddedSwfs).toEqual([]);
  });

  it("never throws for a wrapper cut at any length or with any one byte changed", () => {
    const whole = wrap(wrap(innerSwf("CWS", 100), 2), 1, "FWS");
    expect(unwrap(whole).steps).toHaveLength(2);
    const variants: Uint8Array[] = [];
    for (let n = 0; n < whole.length; n++) variants.push(cut(whole, n), flipByte(whole, n));
    for (const v of variants) {
      const r = readFacts(v, limits, nodeInflate);
      if (r.ok) expect(() => unwrapEmbedded(v, r, limits, nodeInflate)).not.toThrow();
    }
  });
});

/** The LZMA-alone form apparat's Matryoshka keeps the movie in: properties, the 8-byte size (or all 0xFF), the stream. */
function lzmaAlone(plain: Uint8Array, knownSize = true): Uint8Array {
  const size = knownSize ? [plain.length & 255, (plain.length >> 8) & 255, (plain.length >> 16) & 255, (plain.length >>> 24) & 255, 0, 0, 0, 0] : new Array(8).fill(0xff);
  return Uint8Array.from([LITERAL_PROPS, 0, 0, 0x80, 0, ...size, ...lzmaLiterals(plain)]);
}

describe("unwrap rule: apparat Matryoshka (LZMA-alone payload)", () => {
  it("takes the SWF out of an LZMA-alone payload that is most of the file (mario_crossover_3)", () => {
    const inner = innerSwf("CWS", 400);
    const r = unwrap(wrap(lzmaAlone(inner), 1));
    expect(r.steps).toEqual([{ characterId: 1, signature: "CWS", version: 10, sizeBytes: inner.length }]);
    expect(Buffer.from(r.bytes).equals(Buffer.from(inner))).toBe(true);
  });

  it("does not take a payload with an unknown size, that is less than half of the file, or that is no SWF", () => {
    const inner = innerSwf("FWS", 400);
    expect(unwrap(wrap(lzmaAlone(inner, false), 1)).steps).toEqual([]);
    const small = wrap(lzmaAlone(innerSwf("FWS", 20)), 1, "FWS", [tag(METADATA, new Array(600).fill(0x20))]);
    expect(unwrap(small).steps).toEqual([]);
    expect(unwrap(wrap(lzmaAlone(new Uint8Array(400).fill(0x41)), 1)).steps).toEqual([]);
  });

  it("reports a payload whose size is above the limit without decoding it; does not take a cut stream", () => {
    const inner = innerSwf("FWS", 400);
    const over = unwrap(wrap(lzmaAlone(inner), 1), { maxSizeBytes: inner.length - 1 });
    expect(over.steps).toEqual([]);
    expect(over.tooLarge).toEqual({ characterId: 1, sizeBytes: inner.length });
    // A declared size of 65 MiB on a small stream: refused from the header and the first 8 bytes alone.
    const claimed = lzmaAlone(inner);
    claimed.set([0, 0, 0x10, 0x04], 5);
    expect(unwrap(wrap(claimed, 1), { maxSizeBytes: 64 * 1024 * 1024 }).tooLarge).toEqual({ characterId: 1, sizeBytes: 65 * 1024 * 1024 });
    const data = lzmaAlone(inner);
    expect(unwrap(wrap(data.subarray(0, data.length - 40), 1)).steps).toEqual([]);
  });
});
