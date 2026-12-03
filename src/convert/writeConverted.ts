// IO part of the converter (design, "Converter writer").
// The pure step runs before any write, so a conversion error leaves no output.
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { SceneJson } from '../../template/runtime/scene';
import type { UnsupportedFeatureEntry } from '../pipeline/unsupported';
import type { UnpackResult } from '../unpack/unpack';
import { convertModel } from './convertModel';
import type { ConvertResult } from './convertModel';
import { readUnpacked } from './readUnpacked';
import { serialiseScene } from './sceneJson';

export interface ConvertedArtifact {
  stagingDir: string; // <workDir>/converted
  scenePath: string; // <stagingDir>/assets/scene.json
  shapePaths: string[]; // <id>.shape.json, absolute, sorted by id
  imagePaths: string[]; // images/<bitmapId>.<ext>, absolute, sorted by bitmap id
  scene: SceneJson; // kept in memory for the Emitter (class registry)
  unsupported: UnsupportedFeatureEntry[];
  stats: ConvertResult['stats'];
  /** Bitmap characters linked to a class (a Bitmap or BitmapData subclass), with their image under assets/. */
  embeddedBitmaps?: EmbeddedBitmap[];
  /**
   * DefineBinaryData characters linked to a class (a ByteArray subclass, such as mx.core.ByteArrayAsset), staged under
   * the staging assets/ as binary/<id>.bin (real-games Requirement 9.6). Emit copies and lists the ones it keeps.
   */
  embeddedBinaries?: EmbeddedBinary[];
}

export interface EmbeddedBinary {
  className: string;
  /** `binary/<id>.bin`, relative to assets/. */
  file: string;
  /** The staged file, absolute. */
  path: string;
}

/**
 * The DefineBinaryData characters linked to a class, one entry per (class, character), sorted by class name. A
 * character no class is linked to is left out (nothing could construct it).
 */
export function embeddedBinaryFiles(
  binaryIds: readonly number[],
  symbolClasses: ReadonlyArray<{ id: number; className: string }>,
): Array<{ id: number; className: string }> {
  const ids = new Set(binaryIds);
  const out: Array<{ id: number; className: string }> = [];
  const seen = new Set<string>();
  for (const p of symbolClasses) {
    if (!ids.has(p.id) || seen.has(p.className)) continue;
    seen.add(p.className);
    out.push({ id: p.id, className: p.className });
  }
  return out.sort((a, b) => (a.className < b.className ? -1 : a.className > b.className ? 1 : 0));
}

export interface EmbeddedBitmap {
  className: string;
  /** `images/<id>.<ext>`, relative to assets/. */
  image: string;
}

/**
 * The bitmap characters FFDec exported that are linked to a class, one entry per (class, character), sorted by class
 * name. FFDec names the file `<id>_<qualified.Class>.png|jpg` when one class is linked to the character and `<id>.png`
 * when several are (the compiler shares one character among classes that embed the same image). So the classes come
 * from the SymbolClass pairs of the id, when they are given; the class in the file name is used as well. A file with
 * another extension, or with no class either way, is left out.
 */
export function embeddedBitmapFiles(
  names: readonly string[],
  symbolClasses: ReadonlyArray<{ id: number; className: string }> = [],
): Array<{ file: string; id: number; className: string; ext: string }> {
  const classesOf = new Map<number, string[]>();
  for (const p of symbolClasses) {
    const list = classesOf.get(p.id) ?? [];
    if (!list.includes(p.className)) list.push(p.className);
    classesOf.set(p.id, list);
  }
  const out: Array<{ file: string; id: number; className: string; ext: string }> = [];
  const seen = new Set<string>();
  for (const file of names) {
    const m = /^(\d+)(?:_(.+))?\.(png|jpg|jpeg|gif)$/i.exec(file);
    if (m === null) continue;
    const id = Number(m[1]);
    const ext = m[3].toLowerCase() === 'jpeg' ? 'jpg' : m[3].toLowerCase();
    for (const className of [...(m[2] === undefined ? [] : [m[2]]), ...(classesOf.get(id) ?? [])]) {
      if (seen.has(className)) continue;
      seen.add(className);
      out.push({ file, id, className, ext });
    }
  }
  return out.sort((a, b) => (a.className < b.className ? -1 : a.className > b.className ? 1 : 0));
}

export async function convertStage(unpacked: UnpackResult): Promise<ConvertedArtifact> {
  const model = await readUnpacked(unpacked);
  const result = convertModel(model); // before any write

  const stagingDir = join(unpacked.workDir, 'converted');
  const assetsDir = join(stagingDir, 'assets');
  await mkdir(assetsDir, { recursive: true });

  const shapePaths: string[] = [];
  for (const file of result.shapeFiles) {
    const path = join(assetsDir, file.fileName);
    await writeFile(path, file.content, 'utf8');
    shapePaths.push(path);
  }
  const imagePaths: string[] = [];
  for (const file of result.imageFiles) {
    const path = join(assetsDir, ...file.fileName.split('/'));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.bytes);
    imagePaths.push(path);
  }

  // Images of the bitmap symbols (real-games Requirement 9.7): copied as images/<id>.<ext>.
  if (unpacked.imagesDir !== undefined) {
    for (const b of result.bitmapSymbolImages ?? []) {
      const path = join(assetsDir, 'images', `${b.id}.${b.ext}`);
      if (imagePaths.includes(path)) continue;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, await readFile(join(unpacked.imagesDir, b.file)));
      imagePaths.push(path);
    }
  }

  // Bitmaps linked to a class: copied next to the shape images as images/<id>.<ext> (the same bytes when a shape
  // already uses that character), and listed for the generated classes.ts.
  const embeddedBitmaps: EmbeddedBitmap[] = [];
  if (unpacked.imagesDir !== undefined) {
    let names: string[] = [];
    try {
      names = await readdir(unpacked.imagesDir);
    } catch {
      names = [];
    }
    for (const e of embeddedBitmapFiles(names, model.symbolClasses)) {
      const rel = `images/${e.id}.${e.ext}`;
      const path = join(assetsDir, 'images', `${e.id}.${e.ext}`);
      if (!imagePaths.includes(path)) {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, await readFile(join(unpacked.imagesDir, e.file)));
        imagePaths.push(path);
      }
      embeddedBitmaps.push({ className: e.className, image: rel });
    }
  }

  // Binary data linked to a class: staged as binary/<id>.bin, once per character; Emit decides what goes to the project.
  const embeddedBinaries: EmbeddedBinary[] = [];
  const hexOf = new Map((model.binaryData ?? []).map((b) => [b.id, b.hex] as const));
  const staged = new Set<number>();
  for (const e of embeddedBinaryFiles([...hexOf.keys()], model.symbolClasses)) {
    const file = `binary/${e.id}.bin`;
    const path = join(assetsDir, 'binary', `${e.id}.bin`);
    if (!staged.has(e.id)) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, Buffer.from(hexOf.get(e.id) as string, 'hex'));
      staged.add(e.id);
    }
    embeddedBinaries.push({ className: e.className, file, path });
  }

  // scene.json last, through a temp file, so a partial scene file never exists.
  const scenePath = join(assetsDir, 'scene.json');
  const tmpPath = `${scenePath}.tmp`;
  await writeFile(tmpPath, serialiseScene(result.scene), 'utf8');
  await rename(tmpPath, scenePath);

  return {
    stagingDir,
    scenePath,
    shapePaths,
    imagePaths,
    scene: result.scene,
    unsupported: result.unsupported,
    stats: result.stats,
    embeddedBitmaps,
    ...(embeddedBinaries.length > 0 ? { embeddedBinaries } : {}),
  };
}
