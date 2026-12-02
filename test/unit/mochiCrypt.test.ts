// MochiCrypt payloads (src/facts/mochiCrypt.ts) and the unwrap rule over them (docs/outcome.md "Wrapper files").
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { MOCHICRYPT_KEY_BYTES, MOCHICRYPT_MAX_ENCRYPTED, decodeMochiCrypt } from "../../src/facts/mochiCrypt";
import { readFacts } from "../../src/facts/readFacts";
import { unwrapEmbedded } from "../../src/facts/unwrap";
import { TAG, binaryDataTag, buildSwf, nodeInflate, tag } from "../support/hostileSwf";

const limits = { maxSizeBytes: 20 * 1024 * 1024 };

/** The RC4 XOR of mochicrypt.Preloader.finish, written apart from the decoder: it is its own inverse. */
function rc4Xor(data: Uint8Array): Uint8Array {
  const out = data.slice();
  const n = out.length - MOCHICRYPT_KEY_BYTES;
  const s = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + out[n + (i % 32)]) % 256;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let a = 0;
  let b = 0;
  for (let k = 0; k < Math.min(n, MOCHICRYPT_MAX_ENCRYPTED); k++) {
    a = (a + 1) % 256;
    b = (b + s[a]) % 256;
    [s[a], s[b]] = [s[b], s[a]];
    out[k] ^= s[(s[a] + s[b]) % 256];
  }
  return out;
}

/** A MochiCrypt payload of `swf`: the zlib stream of it, then a 32 byte key, the stream XORed with the key stream. */
function encode(swf: Uint8Array, keySeed = 7): Uint8Array {
  const z = new Uint8Array(deflateSync(swf));
  const key = Array.from({ length: MOCHICRYPT_KEY_BYTES }, (_, i) => (i * 37 + keySeed) & 255);
  return rc4Xor(Uint8Array.from([...z, ...key]));
}

function innerSwf(pad = 400): Uint8Array {
  return buildSwf({ tags: [tag(TAG.DoABC, [1, 2, 3]), tag(77, Array.from({ length: pad }, (_, i) => (i * 13) & 255))] });
}

const unwrap = (bytes: Uint8Array) => {
  const r = readFacts(bytes, limits, nodeInflate);
  if (!r.ok) throw new Error(`expected ok, got ${r.reasonCode}`);
  return unwrapEmbedded(bytes, r, limits, nodeInflate);
};

describe("decodeMochiCrypt", () => {
  it("gives back the SWF of a payload", () => {
    const swf = innerSwf();
    expect(Buffer.from(decodeMochiCrypt(encode(swf), limits.maxSizeBytes, nodeInflate) ?? []).equals(Buffer.from(swf))).toBe(true);
  });

  it("decodes only the first 131072 bytes: the rest of the stream is plain", () => {
    // Pseudo-random bytes (xorshift) do not compress, so the stream is longer than the encrypted part.
    let x = 0x2545f491;
    const noise = Array.from({ length: 200000 }, () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return x & 255;
    });
    const swf = buildSwf({ tags: [tag(77, noise)] });
    const payload = encode(swf);
    expect(payload.length - MOCHICRYPT_KEY_BYTES).toBeGreaterThan(MOCHICRYPT_MAX_ENCRYPTED);
    expect(Buffer.from(decodeMochiCrypt(payload, limits.maxSizeBytes, nodeInflate) ?? []).equals(Buffer.from(swf))).toBe(true);
  });

  it("is null for data that is no payload, a payload that is no SWF, and a SWF over the limit", () => {
    expect(decodeMochiCrypt(new Uint8Array(20), limits.maxSizeBytes, nodeInflate)).toBeNull();
    expect(decodeMochiCrypt(Uint8Array.from({ length: 500 }, (_, i) => i & 255), limits.maxSizeBytes, nodeInflate)).toBeNull();
    expect(decodeMochiCrypt(encode(new TextEncoder().encode("not a movie at all")), limits.maxSizeBytes, nodeInflate)).toBeNull();
    expect(decodeMochiCrypt(encode(innerSwf()), 100, nodeInflate)).toBeNull();
  });

  it("is null when the key was changed", () => {
    const payload = encode(innerSwf());
    payload[payload.length - 1] ^= 0x55;
    expect(decodeMochiCrypt(payload, limits.maxSizeBytes, nodeInflate)).toBeNull();
  });
});

describe("unwrap rule over a MochiCrypt payload", () => {
  it("converts the SWF inside a preloader whose binary data is a MochiCrypt payload", () => {
    const swf = innerSwf();
    const r = unwrap(buildSwf({ signature: "CWS", tags: [tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(7, encode(swf))] }));
    expect(r.steps).toEqual([{ characterId: 7, signature: "FWS", version: 10, sizeBytes: swf.length }]);
    expect(Buffer.from(r.bytes).equals(Buffer.from(swf))).toBe(true);
    expect(r.read.facts.sizeBytes).toBe(swf.length);
  });

  it("skips binary data under half of the file and takes the one that is a payload", () => {
    const swf = innerSwf(2000);
    const small = binaryDataTag(3, Uint8Array.from({ length: 100 }, (_, i) => i));
    const r = unwrap(buildSwf({ tags: [small, tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(9, encode(swf))] }));
    expect(r.steps.map((s) => s.characterId)).toEqual([9]);
  });

  it("does not unwrap a payload smaller than half of the file", () => {
    const big = tag(77, Array.from({ length: 5000 }, (_, i) => (i * 7) & 255));
    const r = unwrap(buildSwf({ tags: [tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(7, encode(innerSwf(50))), big] }));
    expect(r.steps).toEqual([]);
  });

  it("keeps a file whose large binary data is no payload", () => {
    const data = Uint8Array.from({ length: 3000 }, (_, i) => (i * 31) & 255);
    const r = unwrap(buildSwf({ tags: [tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(7, data)] }));
    expect(r.steps).toEqual([]);
  });
});
