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
 *     declared length, a readable body; an ActionScript 1/2 file passes, as an upload does since the AVM1 path). A ZWS payload is header facts
 *     only (there is no LZMA decoder), so for ZWS the header's compressed length must also fit inside the payload.
 * A file with no embedded SWF can still be a MochiCrypt preloader (mochiCrypt.ts): when a DefineBinaryData that is at
 * least half of F decodes as a MochiCrypt payload to a SWF E that passes rule 3, E is converted the same way.
 * The rule is applied again to E, at most MAX_UNWRAP_DEPTH times in all. When it does not apply, the current file is
 * converted and its embedded SWFs stay the `embedded-swf` gap, exactly as before. The half and the depth are chosen,
 * not measured.
 */
import type { UnwrapStep } from "../outcome/outcome";
import { detectEmbeddedSwfs, type EmbeddedSwf } from "./embeddedSwf";
import { decodeMochiCrypt } from "./mochiCrypt";
import { readFacts, type FactsLimits, type FactsResult, type InflateFn } from "./readFacts";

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

/** Applies the unwrap rule to a file whose Facts were read without refusal. */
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
      const m = mochiCryptCandidate(current.read, limits, inflate);
      if (m === null) break;
      inner = m.swf;
      characterId = m.characterId;
    }
    const r = readFacts(inner, limits, inflate);
    if (!r.ok) break;
    steps.push({ characterId, signature: r.facts.signature, version: r.facts.version, sizeBytes: inner.length });
    current = { bytes: inner, read: r };
  }
  return { steps, bytes: current.bytes, read: current.read };
}
