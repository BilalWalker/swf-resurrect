/**
 * Side files (Stream 5): the rules for the files a game ships next to its main SWF, shared by the CLI option
 * `--side-files <dir>` and the web app's zip upload. Pure: no node:*, no clock. The inputs are untrusted, so every
 * rule refuses rather than repairs.
 *
 * A path is a posix path relative to the side-file root (the folder the game's relative URLs resolve against). It is
 * refused when it is empty or longer than MAX_PATH_CHARS; has a NUL or another control character; has a backslash, a
 * colon (drive letters, Windows streams) or one of `<>"|?*`; starts with `/`; has an empty, `.` or `..` segment; has a
 * segment that ends in a dot or a space or is a Windows device name (CON, NUL, COM1, ...); or is deeper than MAX_DEPTH.
 * Two paths that differ only in letter case are duplicates (case-insensitive file systems would merge them).
 *
 * The limits are chosen, not measured: generous for a game's data and images, small enough for a shared server.
 */

export interface SideLimits {
  /** Most files (child SWFs included). */
  maxFiles: number;
  /** Largest single file, in bytes. */
  maxFileBytes: number;
  /** Largest sum of the copied files, in bytes. */
  maxTotalBytes: number;
}

export const DEFAULT_SIDE_LIMITS: SideLimits = {
  maxFiles: 1000,
  maxFileBytes: 20 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
};

export const MAX_PATH_CHARS = 240;
export const MAX_DEPTH = 16;

/** Where the side files go in an emitted project; Vite serves `public/` at the base, so the runtime asks `files/...`. */
export const SIDE_FILES_PUBLIC_DIR = 'public/files';

export type PathCheck = { ok: true; segments: string[] } | { ok: false; reason: string };

const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i;
const FORBIDDEN_CHARS = /[<>"|?*:\\]/;

export function checkSidePath(path: string): PathCheck {
  if (path === '') return { ok: false, reason: 'empty path' };
  if (path.length > MAX_PATH_CHARS) return { ok: false, reason: `path longer than ${MAX_PATH_CHARS} characters` };
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return { ok: false, reason: c === 0 ? 'NUL in path' : 'control character in path' };
  }
  if (path.includes('\\')) return { ok: false, reason: 'backslash in path' };
  if (path.includes(':')) return { ok: false, reason: 'colon in path (drive letter or stream)' };
  if (FORBIDDEN_CHARS.test(path)) return { ok: false, reason: 'character not allowed in a file name' };
  if (path.startsWith('/')) return { ok: false, reason: 'absolute path' };
  const segments = path.split('/');
  if (segments.length > MAX_DEPTH) return { ok: false, reason: `deeper than ${MAX_DEPTH} folders` };
  for (const s of segments) {
    if (s === '' || s === '.' || s === '..') return { ok: false, reason: 'empty, . or .. segment' };
    if (s.endsWith('.') || s.endsWith(' ')) return { ok: false, reason: 'segment ends in a dot or a space' };
    if (WINDOWS_DEVICE.test(s)) return { ok: false, reason: 'reserved device name' };
  }
  return { ok: true, segments };
}

/** True when the bytes start like a SWF: FWS, CWS or ZWS and a version byte from 1 to 60 (as embedded detection). */
export function looksLikeSwf(head: ArrayLike<number>): boolean {
  if (head.length < 4) return false;
  const sig = String.fromCharCode(head[0], head[1], head[2]);
  return (sig === 'FWS' || sig === 'CWS' || sig === 'ZWS') && head[3] >= 1 && head[3] <= 60;
}

export interface SideEntry {
  /** Posix path relative to the root, as listed (not yet checked). */
  path: string;
  kind: 'file' | 'directory' | 'symlink' | 'other';
  size: number;
  /** The first bytes start like a SWF. */
  isSwf: boolean;
  /** This entry is the main SWF itself (not copied, not a child SWF). */
  isMain?: boolean;
}

export interface SidePlan {
  /** Files to copy, sorted by path. */
  copy: Array<{ path: string; size: number }>;
  /** SWF files that are not the main SWF: not converted and not copied, reported as `child-swf` gaps. Sorted. */
  childSwfs: string[];
  totalBytes: number;
}

export type SidePlanResult = { ok: true; plan: SidePlan } | { ok: false; reason: string; path: string | null };

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Checks every entry and the limits. The first broken rule refuses the whole set, naming the path: a symbolic link
 * (never followed), anything that is not a file or folder, a bad path, a duplicate, too many files, a file or a total
 * over the limits. Folders only have their path checked.
 */
export function planSideFiles(entries: readonly SideEntry[], limits: SideLimits = DEFAULT_SIDE_LIMITS): SidePlanResult {
  const seen = new Set<string>();
  const copy: SidePlan['copy'] = [];
  const childSwfs: string[] = [];
  let totalBytes = 0;
  let files = 0;
  for (const e of [...entries].sort((a, b) => cmp(a.path, b.path))) {
    const check = checkSidePath(e.path);
    if (!check.ok) return { ok: false, reason: check.reason, path: e.path };
    if (e.kind === 'symlink') return { ok: false, reason: 'symbolic link (not followed)', path: e.path };
    if (e.kind === 'other') return { ok: false, reason: 'not a regular file or folder', path: e.path };
    const key = e.path.toLowerCase();
    if (seen.has(key)) return { ok: false, reason: 'duplicate name (letter case ignored)', path: e.path };
    seen.add(key);
    if (e.kind === 'directory') continue;
    if (!Number.isSafeInteger(e.size) || e.size < 0) return { ok: false, reason: 'bad size', path: e.path };
    if (e.isMain === true) continue;
    files++;
    if (files > limits.maxFiles) return { ok: false, reason: `more than ${limits.maxFiles} files`, path: e.path };
    if (e.isSwf) {
      childSwfs.push(e.path);
      continue;
    }
    if (e.size > limits.maxFileBytes) return { ok: false, reason: `file larger than ${limits.maxFileBytes} bytes`, path: e.path };
    totalBytes += e.size;
    if (totalBytes > limits.maxTotalBytes) return { ok: false, reason: `files larger than ${limits.maxTotalBytes} bytes in all`, path: e.path };
    copy.push({ path: e.path, size: e.size });
  }
  // A file and a folder may not share a name prefix that would put one inside the other (`a` file and `a/b`).
  const fileKeys = new Set(copy.map((c) => c.path.toLowerCase()).concat(childSwfs.map((c) => c.toLowerCase())));
  for (const e of entries) {
    const segs = e.path.toLowerCase().split('/');
    for (let i = 1; i < segs.length; i++) {
      const prefix = segs.slice(0, i).join('/');
      if (fileKeys.has(prefix)) return { ok: false, reason: 'a file and a folder have the same name', path: e.path };
    }
  }
  return { ok: true, plan: { copy, childSwfs, totalBytes } };
}

/**
 * One unsupported-features entry per child SWF: the game may load it, and it was not converted. `avm1` picks the
 * words for what the game sees: an ActionScript 3 Loader gets an ioError, an ActionScript 1/2 file has no Loader.
 */
export function childSwfEntries(childSwfs: readonly string[], avm1 = false): Array<{ kind: 'child-swf'; tag: string; message: string }> {
  const effect = avm1 ? 'so the converted project cannot load it' : 'so a Loader that loads it gets an ioError';
  return childSwfs.map((p) => ({
    kind: 'child-swf' as const,
    tag: p,
    message: `${p} is a SWF next to the main SWF; it is not converted or copied, ${effect}`,
  }));
}

/**
 * The Named_Limit of an ActionScript 1/2 run that copied side files: they are in the project, and the scripts read them
 * with LoadVars and loadVariables (bef909a), but loadMovie, MovieClipLoader and XML.load do not load them. Empty for 0
 * files.
 */
export function avm1SideFilesLimit(copied: number): Array<{ kind: 'avm1-limit'; tag: string; message: string }> {
  if (copied === 0) return [];
  return [{
    kind: 'avm1-limit' as const,
    tag: 'side-files',
    message: `${copied} side file${copied === 1 ? ' was' : 's were'} copied into public/files/; the scripts of an ActionScript 1/2 file read ${copied === 1 ? 'it' : 'them'} with LoadVars and loadVariables, but loadMovie, MovieClipLoader and XML.load do not load ${copied === 1 ? 'it' : 'them'}`,
  }];
}
