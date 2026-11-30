// A small, strict zip reader for untrusted uploads (PKWARE APPNOTE 6.3). Pure apart from node:zlib.
// It reads the central directory, never trusts a local header beyond checking it, and refuses rather than repairs:
// encryption, Zip64, multi-disk archives, methods other than stored and deflate, names that are not plain relative
// paths (src/sidefiles/sidePaths.ts), duplicate names, symbolic links and other special entries, overlapping or
// out-of-range data, a declared size that the data does not match (checked again after inflating, with the CRC-32),
// and archives over the entry, size and compression-ratio limits. Entries are inflated one at a time, each bounded by
// its declared size, so a zip bomb never inflates past the limits.
import { crc32, inflateRawSync } from 'node:zlib';
import { checkSidePath } from '../../src/sidefiles/sidePaths';

export interface ZipLimits {
  /** Most entries, folders included. */
  maxEntries: number;
  /** Largest uncompressed entry, in bytes. */
  maxEntryBytes: number;
  /** Largest sum of the uncompressed entries, in bytes. */
  maxTotalBytes: number;
  /** Largest uncompressed / compressed ratio of one entry above `ratioFloorBytes`. */
  maxRatio: number;
  /** Entries up to this uncompressed size are not ratio-checked (a tiny file compresses very well). */
  ratioFloorBytes: number;
}

/** Chosen, not measured: the same per-file and total limits as `--side-files`, a ratio that deflate rarely passes on real data. */
export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 2000,
  maxEntryBytes: 20 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
  maxRatio: 100,
  ratioFloorBytes: 64 * 1024,
};

export interface ZipEntryInfo {
  /** Posix path without a trailing slash; checked by checkSidePath. */
  path: string;
  isDirectory: boolean;
  method: 0 | 8;
  compressedSize: number;
  size: number;
  crc: number;
  /** First byte of the compressed data. */
  dataStart: number;
}

export type ZipRead = { ok: true; entries: ZipEntryInfo[] } | { ok: false; reason: string };

export class ZipError extends Error {}

const EOCD = 0x06054b50;
const CEN = 0x02014b50;
const LOC = 0x04034b50;
const ZIP64_LOCATOR = 0x07064b50;

const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number): number => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

const utf8 = new TextDecoder('utf-8', { fatal: true });

function fail(reason: string): never {
  throw new ZipError(reason);
}

/** The End of Central Directory record: the last signature whose comment ends exactly at the end of the file. */
function findEnd(b: Uint8Array): number {
  const min = Math.max(0, b.length - 22 - 0xffff);
  for (let o = b.length - 22; o >= min; o--) {
    if (u32(b, o) === EOCD && o + 22 + u16(b, o + 20) === b.length) return o;
  }
  return fail('not a zip file (no end of central directory)');
}

function readDirectory(b: Uint8Array, limits: ZipLimits): ZipEntryInfo[] {
  if (b.length < 22) fail('not a zip file (too short)');
  const end = findEnd(b);
  if (end >= 20 && u32(b, end - 20) === ZIP64_LOCATOR) fail('Zip64 archives are not supported');
  const disk = u16(b, end + 4);
  const cdDisk = u16(b, end + 6);
  const onDisk = u16(b, end + 8);
  const total = u16(b, end + 10);
  const cdSize = u32(b, end + 12);
  const cdOffset = u32(b, end + 16);
  if (disk !== 0 || cdDisk !== 0 || onDisk !== total) fail('multi-disk archives are not supported');
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail('Zip64 archives are not supported');
  if (total > limits.maxEntries) fail(`more than ${limits.maxEntries} entries`);
  if (cdOffset + cdSize !== end) fail('the central directory is not where the end record says');

  const entries: ZipEntryInfo[] = [];
  const seen = new Set<string>();
  const ranges: Array<[number, number]> = [];
  let totalBytes = 0;
  let o = cdOffset;
  for (let i = 0; i < total; i++) {
    if (o + 46 > end || u32(b, o) !== CEN) fail('damaged central directory');
    const madeBy = u16(b, o + 4) >> 8;
    const flags = u16(b, o + 8);
    const method = u16(b, o + 10);
    const crc = u32(b, o + 16);
    const compressedSize = u32(b, o + 20);
    const size = u32(b, o + 24);
    const nameLen = u16(b, o + 28);
    const extraLen = u16(b, o + 30);
    const commentLen = u16(b, o + 32);
    const startDisk = u16(b, o + 34);
    const external = u32(b, o + 38);
    const localOffset = u32(b, o + 42);
    const next = o + 46 + nameLen + extraLen + commentLen;
    if (next > end) fail('damaged central directory');
    const nameBytes = b.subarray(o + 46, o + 46 + nameLen);
    o = next;

    if ((flags & 0x0001) !== 0 || (flags & 0x0040) !== 0) fail('encrypted entries are not supported');
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) fail('Zip64 archives are not supported');
    if (startDisk !== 0) fail('multi-disk archives are not supported');
    if (method !== 0 && method !== 8) fail(`compression method ${method} is not supported (only stored and deflate)`);
    let raw: string;
    const ascii = nameBytes.every((c) => c < 0x80);
    if (!ascii && (flags & 0x0800) === 0) fail('an entry name is not ASCII and not marked UTF-8');
    try {
      raw = utf8.decode(nameBytes);
    } catch {
      return fail('an entry name is not valid UTF-8');
    }
    const isDirectory = raw.endsWith('/');
    const path = isDirectory ? raw.slice(0, -1) : raw;
    const check = checkSidePath(path);
    if (!check.ok) fail(`entry ${JSON.stringify(path.slice(0, 80))}: ${check.reason}`);
    // Unix mode in the high 16 bits (made by Unix, 3, or macOS, 19): only regular files and folders.
    if (madeBy === 3 || madeBy === 19) {
      const type = (external >>> 16) & 0o170000;
      if (type === 0o120000) fail(`entry ${JSON.stringify(path)}: symbolic links are not allowed`);
      if (type !== 0 && type !== 0o100000 && type !== 0o040000) fail(`entry ${JSON.stringify(path)}: not a regular file or folder`);
      if (type === 0o040000 && !isDirectory) fail(`entry ${JSON.stringify(path)}: a folder without a trailing slash`);
    }
    const key = path.toLowerCase();
    if (seen.has(key)) fail(`entry ${JSON.stringify(path)}: duplicate name (letter case ignored)`);
    seen.add(key);
    if (isDirectory && (size !== 0 || compressedSize !== 0)) fail(`entry ${JSON.stringify(path)}: a folder with data`);
    if (method === 0 && compressedSize !== size) fail(`entry ${JSON.stringify(path)}: stored sizes differ`);
    if (size > limits.maxEntryBytes) fail(`entry ${JSON.stringify(path)}: larger than ${limits.maxEntryBytes} bytes`);
    totalBytes += size;
    if (totalBytes > limits.maxTotalBytes) fail(`the files are larger than ${limits.maxTotalBytes} bytes in all`);
    if (size > limits.ratioFloorBytes && size > compressedSize * limits.maxRatio) {
      fail(`entry ${JSON.stringify(path)}: compressed more than ${limits.maxRatio} to 1`);
    }

    // The local header must agree with the central directory on the name; its data must fit before the directory.
    if (localOffset + 30 > cdOffset || u32(b, localOffset) !== LOC) fail(`entry ${JSON.stringify(path)}: damaged local header`);
    if ((u16(b, localOffset + 6) & 0x0001) !== 0) fail('encrypted entries are not supported');
    if (u16(b, localOffset + 8) !== method) fail(`entry ${JSON.stringify(path)}: local header disagrees on the method`);
    const lNameLen = u16(b, localOffset + 26);
    const lExtraLen = u16(b, localOffset + 28);
    const lName = b.subarray(localOffset + 30, localOffset + 30 + lNameLen);
    if (lNameLen !== nameLen || !lName.every((c, k) => c === nameBytes[k])) fail(`entry ${JSON.stringify(path)}: local header disagrees on the name`);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > cdOffset) fail(`entry ${JSON.stringify(path)}: data runs into the central directory`);
    ranges.push([localOffset, dataEnd]);
    entries.push({ path, isDirectory, method, compressedSize, size, crc, dataStart });
  }
  if (o !== end) fail('damaged central directory');
  // Overlapping entries are the trick of the overlapping zip bomb: refuse them.
  ranges.sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) fail('entries overlap');
  return entries;
}

/** Reads and checks the central directory of a zip. Never throws. */
export function readZip(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipRead {
  try {
    return { ok: true, entries: readDirectory(bytes, limits) };
  } catch (err) {
    if (err instanceof ZipError) return { ok: false, reason: err.message };
    return { ok: false, reason: 'damaged zip file' };
  }
}

/**
 * The uncompressed data of one checked entry. Throws ZipError when inflating gives another size than declared (the
 * output is capped one byte past the declared size, so it never grows further) or the CRC-32 differs.
 */
export function extractEntry(bytes: Uint8Array, e: ZipEntryInfo): Uint8Array {
  const data = bytes.subarray(e.dataStart, e.dataStart + e.compressedSize);
  let out: Uint8Array;
  if (e.method === 0) out = data;
  else {
    try {
      out = new Uint8Array(inflateRawSync(data, { maxOutputLength: e.size + 1 }));
    } catch {
      throw new ZipError(`entry ${JSON.stringify(e.path)}: the data does not inflate to its declared size`);
    }
  }
  if (out.length !== e.size) throw new ZipError(`entry ${JSON.stringify(e.path)}: real size differs from the declared size`);
  if (crc32(out) !== e.crc) throw new ZipError(`entry ${JSON.stringify(e.path)}: CRC-32 differs`);
  return out;
}

/** True when the bytes start like a zip (a local header, or the end record of an empty zip). */
export function hasZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && (u32(bytes, 0) === LOC || u32(bytes, 0) === EOCD);
}
