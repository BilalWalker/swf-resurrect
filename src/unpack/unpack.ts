import { access, copyFile, open, readdir, readFile, rm } from 'node:fs/promises';
import { resolve, join, relative } from 'node:path';
import { checkXmlVersion, isAs3Dump, readDumpHeader } from '../convert/ffdecXml';
import type { SwfHeader, XmlVersion } from '../convert/ffdecXml';
import { FfdecNotFoundError, FfdecTimeoutError, MissingExportError, NotAs3Error } from './errors';
import { spawnFfdec } from './spawnFfdec';
import type { FfdecSpawner } from './spawnFfdec';
import { assertValidSwfFile } from './swfSniff';

export type { SwfHeader };

export interface UnpackInput {
  swfPath: string;
  workDir: string;
  ffdecJarPath: string;
  javaCommand?: string;
  timeoutMs?: number;
  /**
   * Stage allowance in ms. When given, each FFDec call is bounded by what is left of it, not by timeoutMs.
   * Without it the fixed 	imeoutMs (default 60 s) applies, as before.
   */
  allowanceMs?: number;
  /** Names the allowance in a timeout error, for example 120 s stage limit. */
  allowanceLabel?: string;
  /** Test seam: milliseconds clock for the remaining allowance. */
  now?: () => number;
  /** Test seam: replaces the real process spawner. */
  spawner?: FfdecSpawner;
  /**
   * Accept a dump whose FileAttributes do not say ActionScript 3 (an AS1/2 file for the AVM1 path) instead of
   * throwing NotAs3Error. The result then has `avm1: true`. Absent or false: the AS3 check as before.
   */
  acceptAvm1?: boolean;
  /**
   * Export the scripts with FFDec's AS3 deobfuscation on (`-config autoDeobfuscate=1`). An obfuscator's dead guards,
   * opaque jumps and stack tricks then decompile to plain code instead of `§§push`, `§§pop` and `§§goto` forms that
   * cannot be translated. The pipeline sets it for an ActionScript 3 file only, so the AVM1 path reads what it read
   * before.
   */
  deobfuscate?: boolean;
  /**
   * Also export the bitmap characters (`images/<id>_<class>.<ext>` for one linked to a class): a Bitmap or BitmapData
   * subclass linked to one takes its image. The pipeline sets it for an ActionScript 3 file only.
   */
  exportImages?: boolean;
}

export interface UnpackResult {
  workDir: string;
  shapesDir: string;
  /** Static text SVGs (texts/<id>.svg); FFDec writes the directory only when the SWF has text. */
  textsDir: string;
  /** Present when exportImages was set: the exported bitmap characters (FFDec writes it only when there are some). */
  imagesDir?: string;
  structureDumpPath: string;
  scriptsDir: string;
  header: SwfHeader;
  xmlVersion: XmlVersion;
  /** Present (true) only when acceptAvm1 was set and the dump is not ActionScript 3. */
  avm1?: true;
}

const AS3_CHECK_BYTES = 64 * 1024;

/** True when the swf2xml dump holds an item of type SymbolClassTag. Pure. */
export function hasSymbolClassTag(xmlText: string): boolean {
  return /<item\b[^>]*\btype\s*=\s*"SymbolClassTag"/.test(xmlText);
}

/** True when the swf2xml dump holds a DefineTextTag, DefineText2Tag or DefineEditTextTag item. Pure. */
export function hasTextTag(xmlText: string): boolean {
  return /<item\b[^>]*\btype\s*=\s*"Define(Text|Text2|EditText)Tag"/.test(xmlText);
}

/**
 * True when ActionScript text holds one of the stack forms FFDec prints for code it could not decompile (`§§push`,
 * `§§pop`, `§§constant(3)`, `§§goto`): an obfuscator's work. Pure.
 */
export function hasStackForms(text: string): boolean {
  return /\u00a7\u00a7[a-z]/.test(text);
}

/** True when deobfuscated ActionScript text holds FFDec's `//unpopped` mark: a pushed value its text lost. Pure. */
export function hasUnpoppedValues(text: string): boolean {
  return /\/\/\s*unpopped\b/.test(text);
}

/** The .as files under `dir`, as paths relative to it; none when it does not exist. */
async function listScripts(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { recursive: true, withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter((e) => e.isFile() && e.name.endsWith('.as')).map((e) => relative(dir, join(e.parentPath, e.name)));
}

/**
 * AVM1 scripts FFDec printed with stack forms are exported again with its deobfuscation on, into a side folder, and
 * each one whose second text has no stack form replaces the first. Only those: on clean AS1/2 code the deobfuscation
 * is not neutral (it rewrites `x = x + 1` as `x++` and can move a loop's tail out of the loop), so the scripts it is
 * not needed for keep the plain export. A failed second export keeps the plain scripts. Returns how many were replaced.
 *
 * When any second text holds `//unpopped`, none is used, in the whole file: FFDec dropped a value the code pushed
 * (gunblood: `_root.gotoAndStop(2)` prints as `2; //unpopped` and then a call with no argument), so the text says less
 * than the bytecode, and the scripts of one file call each other.
 */
async function deobfuscateStackFormScripts(scriptsDir: string, workDir: string, exportScripts: (outDir: string) => Promise<unknown>): Promise<number> {
  const obfuscated: string[] = [];
  for (const rel of await listScripts(scriptsDir)) {
    if (hasStackForms(await readFile(join(scriptsDir, rel), 'utf8'))) obfuscated.push(rel);
  }
  if (obfuscated.length === 0) return 0;
  const sideDir = join(workDir, 'deobfuscated');
  let replaced = 0;
  try {
    await exportScripts(sideDir);
    const usable: string[] = [];
    for (const rel of obfuscated) {
      const second = join(sideDir, 'scripts', rel);
      if (!(await exists(second))) continue;
      const text = await readFile(second, 'utf8');
      if (hasUnpoppedValues(text)) return 0;
      if (!hasStackForms(text)) usable.push(rel);
    }
    for (const rel of usable) {
      await copyFile(join(sideDir, 'scripts', rel), join(scriptsDir, rel));
      replaced++;
    }
  } catch {
    // The plain export stands.
  } finally {
    await rm(sideDir, { recursive: true, force: true });
  }
  return replaced;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readHead(path: string, bytes: number): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buf, 0, bytes, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

/** Unpacks a SWF with two FFDec invocations, run at once: -swf2xml, and -format text:svg -export shape,script,text; a third for AVM1 stack forms (deobfuscateStackFormScripts). */
export async function unpack(input: UnpackInput): Promise<UnpackResult> {
  const swfPath = resolve(input.swfPath);
  const workDir = resolve(input.workDir);
  const jarPath = resolve(input.ffdecJarPath);
  const javaCommand = input.javaCommand ?? 'java';
  const timeoutMs = input.timeoutMs ?? 60_000;
  const spawn = input.spawner ?? spawnFfdec;
  const now = input.now ?? Date.now;
  const startedAt = now();
  const run: FfdecSpawner = async (req) => {
    const bound = input.allowanceMs === undefined ? timeoutMs : Math.max(1, input.allowanceMs - (now() - startedAt));
    try {
      return await spawn({ ...req, timeoutMs: bound });
    } catch (err) {
      if (err instanceof FfdecTimeoutError && input.allowanceMs !== undefined && input.allowanceLabel !== undefined) err.limit = input.allowanceLabel;
      throw err;
    }
  };

  await assertValidSwfFile(swfPath);
  if (!(await exists(jarPath))) throw new FfdecNotFoundError(jarPath);

  const structureDumpPath = join(workDir, 'structure.xml');

  // The dump and the export read the same SWF and write different files, so the two FFDec processes run at once
  // (design D-E3). Both calls get what is left of the stage allowance at their start, which is the whole of it, so
  // the stage as a whole stays inside the allowance. The first error that matters is the one the sequential order gave:
  // a dump error, then not-AS3 or a bad XML version, then an export error. A failed dump or a refused file kills the export.
  const exportAbort = new AbortController();
  const dumpP = run({ javaCommand, jarPath, args: ['-swf2xml', swfPath, structureDumpPath], timeoutMs });
  const exportP = run({
    javaCommand,
    jarPath,
    args: [...(input.deobfuscate === true ? ['-config', 'autoDeobfuscate=1'] : []), '-format', 'text:svg', '-export', input.exportImages === true ? 'shape,script,text,image' : 'shape,script,text', workDir, swfPath],
    timeoutMs,
    signal: exportAbort.signal,
  }).then(
    () => null,
    (error: unknown) => ({ error }),
  );

  let xmlText: string;
  let xmlVersion: XmlVersion;
  let header: SwfHeader;
  let avm1 = false;
  try {
    await dumpP;
    const head = await readHead(structureDumpPath, AS3_CHECK_BYTES);
    if (!isAs3Dump(head)) {
      if (input.acceptAvm1 !== true) throw new NotAs3Error();
      avm1 = true;
    }
    xmlText = await readFile(structureDumpPath, 'utf8');
    ({ xmlVersion, header } = readDumpHeader(xmlText));
    checkXmlVersion(xmlVersion);
  } catch (err) {
    exportAbort.abort(err);
    await exportP;
    throw err;
  }
  if (xmlVersion.minor !== 2) {
    console.warn(`Warning: FFDec XML export minor version is ${xmlVersion.minor}; the verified version is 4.2`);
  }
  const exported = await exportP;
  if (exported !== null) throw exported.error;

  const shapesDir = join(workDir, 'shapes');
  const textsDir = join(workDir, 'texts');
  const scriptsDir = join(workDir, 'scripts');
  const expected: Array<[string, string, boolean]> = [
    ['shapes', shapesDir, true],
    ['structure.xml', structureDumpPath, true],
    // An AS1/2 file without any script has no scripts/ directory; the AVM1 model reads that as no units.
    ['scripts', scriptsDir, !avm1],
    // texts/ is expected only when the dump holds a text definition tag.
    ['texts', textsDir, hasTextTag(xmlText)],
  ];
  const missing: string[] = [];
  for (const [name, path, required] of expected) {
    if (required && !(await exists(path))) missing.push(name);
  }
  if (missing.length > 0) throw new MissingExportError(missing);
  if (avm1) {
    await deobfuscateStackFormScripts(scriptsDir, workDir, (outDir) =>
      run({ javaCommand, jarPath, args: ['-config', 'autoDeobfuscate=1', '-export', 'script', outDir, swfPath], timeoutMs }),
    );
  }

  return {
    workDir,
    shapesDir,
    textsDir,
    structureDumpPath,
    scriptsDir,
    header,
    xmlVersion,
    ...(input.exportImages === true ? { imagesDir: join(workDir, 'images') } : {}),
    ...(avm1 ? { avm1: true as const } : {}),
  };
}
