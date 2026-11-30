// Edge of the side-file rules (sidePaths.ts): lists a folder without following links, and copies a checked plan into
// an emitted project. The folder is untrusted: a file that changed size between the listing and the copy fails the copy.
import { lstat, mkdir, open, readdir, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { DEFAULT_SIDE_LIMITS, SIDE_FILES_PUBLIC_DIR, checkSidePath, looksLikeSwf, planSideFiles } from './sidePaths';
import type { SideEntry, SideLimits, SidePlan, SidePlanResult } from './sidePaths';

/** A plan with the folder it was made from. */
export interface SideFiles {
  root: string;
  plan: SidePlan;
}

async function head(path: string): Promise<Uint8Array> {
  const fh = await open(path, 'r');
  try {
    const buf = new Uint8Array(4);
    const { bytesRead } = await fh.read(buf, 0, 4, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

function samePath(a: string, b: string): boolean {
  const x = resolve(a);
  const y = resolve(b);
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/**
 * Lists `root` (links are reported, never followed) and plans the copy. `mainSwf`, when it lies in the folder, is
 * skipped. The walk stops early once there are more entries than the file limit allows, so a huge folder is not read whole.
 */
export async function collectSideFiles(root: string, mainSwf: string, limits: SideLimits = DEFAULT_SIDE_LIMITS): Promise<SidePlanResult> {
  const base = resolve(root);
  const entries: SideEntry[] = [];
  const cap = limits.maxFiles * 2 + 64; // files plus folders; more than this is refused by the plan anyway
  const visit = async (dir: string): Promise<void> => {
    const names = (await readdir(dir)).sort();
    for (const name of names) {
      if (entries.length > cap) return;
      const full = join(dir, name);
      const rel = relative(base, full).split(sep).join('/');
      const st = await lstat(full);
      if (st.isSymbolicLink()) entries.push({ path: rel, kind: 'symlink', size: 0, isSwf: false });
      else if (st.isDirectory()) {
        entries.push({ path: rel, kind: 'directory', size: 0, isSwf: false });
        if (checkSidePath(rel).ok) await visit(full);
      } else if (st.isFile()) {
        const isMain = samePath(full, mainSwf);
        entries.push({ path: rel, kind: 'file', size: st.size, isSwf: !isMain && looksLikeSwf(await head(full)), isMain });
      } else entries.push({ path: rel, kind: 'other', size: 0, isSwf: false });
    }
  };
  await visit(base);
  if (entries.length > cap) return { ok: false, reason: `more than ${limits.maxFiles} files`, path: null };
  return planSideFiles(entries, limits);
}

/** Reads a file of a known size; throws when it is now a link, not a file, or of another size. */
async function readExact(path: string, size: number): Promise<Uint8Array> {
  const st = await lstat(path);
  if (!st.isFile()) throw new Error(`side file is no longer a regular file: ${path}`);
  const fh = await open(path, 'r');
  try {
    const buf = new Uint8Array(size + 1);
    let got = 0;
    for (;;) {
      const { bytesRead } = await fh.read(buf, got, buf.length - got, got);
      if (bytesRead === 0) break;
      got += bytesRead;
      if (got > size) break;
    }
    if (got !== size) throw new Error(`side file changed size while it was copied: ${path}`);
    return buf.subarray(0, size);
  } finally {
    await fh.close();
  }
}

/**
 * Copies the planned files to `<outputDir>/public/files/<path>` and returns the written paths, relative to the output
 * directory, for the cleanup journal. Paths are checked again here, so a plan cannot write outside that folder.
 */
export async function copySideFiles(files: SideFiles, outputDir: string, onWrite: (rel: string) => void = () => undefined): Promise<string[]> {
  const target = resolve(outputDir, ...SIDE_FILES_PUBLIC_DIR.split('/'));
  const written: string[] = [];
  for (const f of files.plan.copy) {
    const check = checkSidePath(f.path);
    if (!check.ok) throw new Error(`side file path refused: ${check.reason}`);
    const dest = resolve(target, ...check.segments);
    if (!dest.startsWith(target + sep)) throw new Error('side file path leaves the project');
    const bytes = await readExact(resolve(files.root, ...check.segments), f.size);
    await mkdir(resolve(dest, '..'), { recursive: true });
    await writeFile(dest, bytes, { flag: 'wx' });
    const rel = `${SIDE_FILES_PUBLIC_DIR}/${f.path}`;
    onWrite(rel);
    written.push(rel);
  }
  return written;
}
