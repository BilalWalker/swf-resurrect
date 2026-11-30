// A zip upload: the main SWF and the files it loads (Stream 5). Pure apart from node:zlib (through unzip.ts).
// The zip is read with the strict reader, every name follows the side-file rules, and the main SWF is chosen without
// guessing: the one the user named, else the only SWF at the top level. Anything else is refused with a sentence the
// page can show, and the SWFs found are listed so the user can name one.
import { DEFAULT_SIDE_LIMITS, looksLikeSwf, planSideFiles } from '../../src/sidefiles/sidePaths';
import type { SideEntry } from '../../src/sidefiles/sidePaths';
import { extractEntry, readZip, ZipError } from './unzip';
import type { ZipEntryInfo, ZipLimits } from './unzip';
import { DEFAULT_ZIP_LIMITS } from './unzip';

export type ZipPlan =
  | { ok: true; main: ZipEntryInfo; mainBytes: Uint8Array; files: ZipEntryInfo[] }
  | { ok: false; message: string; swfs?: string[] };

/** True when the request says it carries a zip: its content type, or a file name ending in `.zip`. */
export function declaresZip(contentType: string | undefined, rawName: string | undefined): boolean {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (type === 'application/zip' || type === 'application/x-zip-compressed') return true;
  let name = rawName ?? '';
  try {
    name = decodeURIComponent(name);
  } catch {
    // keep the raw text
  }
  return name.toLowerCase().endsWith('.zip');
}

/**
 * Checks a zip upload and picks its main SWF. `mainName` is the path the user named (percent-encoded or not), or
 * undefined. The SWF test reads the first bytes of the top-level files only (and of the named file).
 */
export function planZipUpload(bytes: Uint8Array, mainName: string | undefined, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipPlan {
  const read = readZip(bytes, limits);
  if (!read.ok) return { ok: false, message: `The zip was refused: ${read.reason}.` };
  const files = read.entries.filter((e) => !e.isDirectory);
  let wanted = mainName;
  if (wanted !== undefined) {
    try {
      wanted = decodeURIComponent(wanted);
    } catch {
      return { ok: false, message: 'The name of the main SWF is not readable.' };
    }
  }
  try {
    const isSwf = (e: ZipEntryInfo): boolean => e.size >= 8 && looksLikeSwf(extractEntry(bytes, e).subarray(0, 4));
    const topSwfs = files.filter((e) => !e.path.includes('/') && isSwf(e));
    let main: ZipEntryInfo | undefined;
    if (wanted !== undefined && wanted !== '') {
      main = files.find((e) => e.path === wanted);
      if (main === undefined || !isSwf(main)) {
        return { ok: false, message: `The zip has no SWF named ${JSON.stringify(wanted.slice(0, 80))}.`, swfs: topSwfs.map((e) => e.path) };
      }
    } else if (topSwfs.length === 1) main = topSwfs[0];
    else if (topSwfs.length === 0) return { ok: false, message: 'The zip has no SWF at its top level. Put the main SWF at the top of the zip, next to its folders.' };
    else {
      return {
        ok: false,
        message: `The zip has ${topSwfs.length} SWFs at its top level; name the main one.`,
        swfs: topSwfs.map((e) => e.path),
      };
    }
    // The same rules and limits as --side-files: the plan refuses what the CLI would refuse.
    const entries: SideEntry[] = read.entries.map((e) => ({
      path: e.path,
      kind: e.isDirectory ? 'directory' : 'file',
      size: e.size,
      isSwf: false,
      isMain: e === main,
    }));
    const plan = planSideFiles(entries, DEFAULT_SIDE_LIMITS);
    if (!plan.ok) return { ok: false, message: `The zip was refused: ${plan.reason}${plan.path === null ? '' : ` (${plan.path.slice(0, 80)})`}.` };
    return { ok: true, main, mainBytes: extractEntry(bytes, main), files: files.filter((e) => e !== main) };
  } catch (err) {
    if (err instanceof ZipError) return { ok: false, message: `The zip was refused: ${err.message}.` };
    throw err;
  }
}
