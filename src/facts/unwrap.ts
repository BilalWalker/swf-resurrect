/**
 * Unwrap rule (docs/outcome.md "Wrapper files"). Pure: bytes in, values out, never throws; the caller passes the
 * zlib inflate function, as for readFacts.
 *
 * A file F is unwrapped, and the SWF E inside it is converted instead of F, when all of these hold:
 *  1. F's top-level DefineBinaryData tags hold exactly one embedded SWF E (detectEmbeddedSwfs). With two or more
 *     the tool cannot tell which one is the movie, so it does not guess.
 *  2. E is at least half of F (2 * E.sizeBytes >= F's uncompressed length). A loader is mostly its payload; a file
 *     with a large timeline or code of its own that carries a small SWF as an asset is not a wrapper of it.
 *  3. E's bytes are a file the Facts_Reader accepts with the same limits as an upload (signature, version, size limit,
 *     declared length, a readable body; an ActionScript 1/2 file passes, as an upload does since the AVM1 path). For a ZWS payload the
 *     header's compressed length must also fit inside the payload.
 * A file with no embedded SWF can still be a MochiCrypt preloader (mochiCrypt.ts): when a DefineBinaryData that is at
 * least half of F decodes as a MochiCrypt payload to a SWF E that passes rule 3, E is converted the same way. Or it can
 * be apparat's Matryoshka loader, which keeps the movie LZMA-compressed in the LZMA-alone format (lzma.ts): when a
 * DefineBinaryData that is at least half of F has an LZMA-alone header with a known size and decodes to a SWF E that
 * passes rule 3, E is converted the same way.
 * The rule is applied again to E, at most MAX_UNWRAP_DEPTH times in all. When it does not apply, the current file is
 * converted and its embedded SWFs stay the `embedded-swf` gap, exactly as before. The half and the depth are chosen,
 * not measured.
 */
import type { UnwrapStep } from "../outcome/outcome";
import { detectEmbeddedSwfs, type EmbeddedSwf } from "./embeddedSwf";
import { decodeLzma, decodeLzmaAlone } from "./lzma";
import { decodeMochiCrypt } from "./mochiCrypt";
import { readFacts, type FactsLimits, type FactsResult, type InflateFn } from "./readFacts";

/**
 * Largest SWF the rule takes out of a wrapper (its file length; the declared length for a CWS or ZWS one), whatever the
 * upload limit: a loader may hold a movie far larger than itself (mario_crossover_3: 7.6 MB of LZMA, 42.7 MB of SWF),
 * and the upload limit is for the uploaded file. Chosen, not measured.
 */
export const MAX_DECODED_BYTES = 64 * 1024 * 1024;

/** Most wrapper levels that are opened (a wrapper inside a wrapper inside a wrapper). */
export const MAX_UNWRAP_DEPTH = 3;

/** The bytes of the 12 byte ZWS header (signature, version, length, compressed length) and the 5 LZMA property bytes. */
const ZWS_FIXED = 17;

export type FactsOk = Extract<FactsResult, { ok: true }>;

export interface UnwrapResult {
  /** One per level opened, outermost first. Empty when the input file itself is converted. */
  steps: UnwrapStep[];
  /** The file to convert: the input bytes when `steps` is empty. */
  bytes: Uint8Array;
  /** The Facts of `bytes`. */
  read: FactsOk;
  /** Set when the rule found the movie of a wrapper but it is larger than MAX_DECODED_BYTES; the run is then refused. */
  tooLarge?: { characterId: number; sizeBytes: number };
}

/** The one embedded SWF the rule picks inside a file whose Facts were read, or null when rules 1 and 2 do not hold. */
export function unwrapCandidate(read: FactsOk): EmbeddedSwf | null {
  const list = read.embeddedSwfs;
  if (list.length !== 1) return null;
  const e = list[0];
  const wholeLength = read.body.length + 8;
  if (2 * e.sizeBytes < wholeLength) return null;
  return e;
}

/** The payload bytes of an embedded SWF, or null when a ZWS header names more compressed data than the payload holds. */
export function payloadOf(body: Uint8Array, e: EmbeddedSwf): Uint8Array | null {
  if (e.offset < 0 || e.offset + e.sizeBytes > body.length) return null;
  const bytes = body.subarray(e.offset, e.offset + e.sizeBytes);
  if (e.signature === "ZWS") {
    if (bytes.length < ZWS_FIXED) return null;
    const compressed = (bytes[8] | (bytes[9] << 8) | (bytes[10] << 16) | (bytes[11] << 24)) >>> 0;
    if (ZWS_FIXED + compressed > bytes.length) return null;
  }
  return bytes;
}

/** Content bytes a DefineBinaryData tag puts before its data: characterId u16 and a reserved u32. */
const BINARY_PREFIX = 6;

/**
 * The SWF of a MochiCrypt payload (mochiCrypt.ts) inside a file with no plain embedded SWF: the DefineBinaryData whose
 * data is at least half of the file (rule 2) and decodes to a SWF, with that SWF's bytes. Null otherwise.
 */
export function mochiCryptCandidate(read: FactsOk, limits: FactsLimits, inflate: InflateFn): { characterId: number; swf: Uint8Array } | null {
  if (read.embeddedSwfs.length !== 0) return null;
  const wholeLength = read.body.length + 8;
  for (const r of read.binaryRanges) {
    const dataStart = r.start + BINARY_PREFIX;
    if (r.end > read.body.length || 2 * (r.end - dataStart) < wholeLength) continue;
    const swf = decodeMochiCrypt(read.body.subarray(dataStart, r.end), limits.maxSizeBytes, inflate);
    if (swf !== null) return { characterId: read.body[r.start] | (read.body[r.start + 1] << 8), swf };
  }
  return null;
}

/** Bytes of the LZMA-alone header: 5 property bytes and the 8-byte uncompressed size. */
const LZMA_ALONE_HEADER = 13;

/** True when `b` starts like a SWF: FWS, CWS or ZWS and a version byte from 1 to 60 (as embedded detection). */
function swfStart(b: Uint8Array): boolean {
  const sig = String.fromCharCode(b[0], b[1], b[2]);
  return (sig === "FWS" || sig === "CWS" || sig === "ZWS") && b[3] >= 1 && b[3] <= 60;
}

/**
 * The SWF of an apparat Matryoshka payload inside a file with no plain embedded SWF: the DefineBinaryData whose data
 * is at least half of the file (rule 2), starts with an LZMA-alone header that gives a known size of at least 8 bytes
 * and within the limit, and decodes to a SWF, with that SWF's bytes. Null otherwise. The first 8 bytes are decoded
 * alone first, so data that only looks like an LZMA header costs a few bytes of decoding, not the whole stream.
 */
export function lzmaAloneCandidate(
  read: FactsOk,
  limits: FactsLimits,
): { characterId: number; swf: Uint8Array } | { characterId: number; tooLarge: number } | null {
  if (read.embeddedSwfs.length !== 0) return null;
  const wholeLength = read.body.length + 8;
  for (const r of read.binaryRanges) {
    const dataStart = r.start + BINARY_PREFIX;
    if (r.end > read.body.length || 2 * (r.end - dataStart) < wholeLength) continue;
    const data = read.body.subarray(dataStart, r.end);
    if (data.length <= LZMA_ALONE_HEADER || data[0] >= 9 * 5 * 5) continue;
    // A known size below 2^32 (the high four size bytes zero); an unknown size (all 0xFF) is not a Matryoshka payload.
    if (data[9] !== 0 || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) continue;
    const size = (data[5] | (data[6] << 8) | (data[7] << 16) | (data[8] << 24)) >>> 0;
    if (size < 8) continue;
    const head = decodeLzma(data.subarray(0, 5), data.subarray(LZMA_ALONE_HEADER), 8, 8);
    if (head === null || !swfStart(head)) continue;
    const characterId = read.body[r.start] | (read.body[r.start + 1] << 8);
    if (size > limits.maxSizeBytes) return { characterId, tooLarge: size };
    const swf = decodeLzmaAlone(data, limits.maxSizeBytes);
    if (swf !== null) return { characterId, swf };
  }
  return null;
}

/**
 * Applies the unwrap rule to a file whose Facts were read without refusal. `limits` bound each SWF taken out of a
 * wrapper (the pipeline passes MAX_DECODED_BYTES, not the upload limit). A movie found above them sets `tooLarge`.
 */
export function unwrapEmbedded(bytes: Uint8Array, read: FactsOk, limits: FactsLimits, inflate: InflateFn): UnwrapResult {
  const steps: UnwrapStep[] = [];
  let current = { bytes, read };
  while (steps.length < MAX_UNWRAP_DEPTH) {
    const e = unwrapCandidate(current.read);
    let characterId: number;
    let inner: Uint8Array;
    if (e !== null) {
      const payload = payloadOf(current.read.body, e);
      if (payload === null) break;
      // A copy, so the result does not keep the outer body alive and no later step aliases it.
      inner = payload.slice();
      characterId = e.characterId;
    } else {
      const m = mochiCryptCandidate(current.read, limits, inflate) ?? lzmaAloneCandidate(current.read, limits);
      if (m === null) break;
      if ("tooLarge" in m) return { steps, bytes: current.bytes, read: current.read, tooLarge: { characterId: m.characterId, sizeBytes: m.tooLarge } };
      inner = m.swf;
      characterId = m.characterId;
    }
    // The file length, or for CWS and ZWS the declared (decoded) length, whichever is larger.
    const declared = inner.length >= 8 ? (inner[4] | (inner[5] << 8) | (inner[6] << 16) | (inner[7] << 24)) >>> 0 : 0;
    const sizeBytes = inner[0] === 0x46 ? inner.length : Math.max(inner.length, declared);
    if (sizeBytes > limits.maxSizeBytes) return { steps, bytes: current.bytes, read: current.read, tooLarge: { characterId, sizeBytes } };
    const r = readFacts(inner, limits, inflate);
    if (!r.ok) break;
    steps.push({ characterId, signature: r.facts.signature, version: r.facts.version, sizeBytes: inner.length });
    current = { bytes: inner, read: r };
  }
  return { steps, bytes: current.bytes, read: current.read };
}
