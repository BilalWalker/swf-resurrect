/**
 * MochiCrypt payloads (docs/outcome.md "Wrapper files"). Pure: bytes in, values out, never throws; the caller passes
 * the zlib inflate function, as for readFacts.
 *
 * MochiCrypt wraps a movie in a small preloader whose class `mochicrypt.Payload` is a DefineBinaryData. At run time the
 * preloader decodes it and hands the result to `Loader.loadBytes`: the last 32 bytes are an RC4 key, the bytes before
 * them are XORed with the RC4 key stream (only the first 131072 of them; the rest are plain), and the whole buffer is
 * then a zlib stream whose output is the SWF. This decodes the data the same way, so the movie inside can be
 * converted instead of the preloader. Read from the preloader code of such a file (`mochicrypt.Preloader.finish`).
 */
import type { InflateFn } from "./readFacts";

/** Length of the RC4 key at the end of the data. */
export const MOCHICRYPT_KEY_BYTES = 32;
/** Most data bytes the key stream is applied to. */
export const MOCHICRYPT_MAX_ENCRYPTED = 131072;

const MIN_VERSION = 1;
const MAX_VERSION = 60;

/**
 * The SWF a MochiCrypt payload holds, or null when `data` does not decode to one: too short, the first two decoded
 * bytes are no zlib header, the stream does not inflate within `maxOutputLength`, or the result does not start like a
 * SWF (FWS, CWS or ZWS and a plausible version byte).
 */
export function decodeMochiCrypt(data: Uint8Array, maxOutputLength: number, inflate: InflateFn): Uint8Array | null {
  const n = data.length - MOCHICRYPT_KEY_BYTES;
  if (n < 2) return null;
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + data[n + (i & 0x1f)]) & 0xff;
    const u = s[i];
    s[i] = s[j];
    s[j] = u;
  }
  const out = data.slice();
  const count = Math.min(n, MOCHICRYPT_MAX_ENCRYPTED);
  for (let k = 0, i = 0, j = 0; k < count; k++) {
    i = (i + 1) & 0xff;
    const u = s[i];
    j = (j + u) & 0xff;
    const v = s[j];
    s[i] = v;
    s[j] = u;
    out[k] ^= s[(u + v) & 0xff];
  }
  // A zlib header: deflate (CM 8) with a window of at most 32 KiB, and the check bits.
  if ((out[0] & 0x0f) !== 8 || out[0] >> 4 > 7 || ((out[0] << 8) | out[1]) % 31 !== 0) return null;
  let swf: Uint8Array;
  try {
    swf = inflate(out, maxOutputLength);
  } catch {
    return null;
  }
  if (swf.length < 8) return null;
  const sig = String.fromCharCode(swf[0], swf[1], swf[2]);
  if (sig !== "FWS" && sig !== "CWS" && sig !== "ZWS") return null;
  if (swf[3] < MIN_VERSION || swf[3] > MAX_VERSION) return null;
  return swf;
}
