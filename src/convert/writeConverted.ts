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
}

export interface EmbeddedBitmap {
  className: string;
  /** `images/<id>.<ext>`, relative to assets/. */
  image: string;
}

/**
 * The bitmap characters FFDec exported with a class name in the file name (`<id>_<qualified.Class>.png|jpg`), sorted by
 * class name. A file without a class or with another extension is left out.
 */
export function embeddedBitmapFiles(names: readonly string[]): Array<{ file: string; id: number; className: string; ext: string }> {
  const out: Array<{ file: string; id: number; className: string; ext: string }> = [];
  for (const file of names) {
    const m = /^(\d+)_(.+)\.(png|jpg|jpeg|gif)$/i.exec(file);
    if (m === null) continue;
    out.push({ file, id: Number(m[1]), className: m[2], ext: m[3].toLowerCase() === 'jpeg' ? 'jpg' : m[3].toLowerCase() });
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
    for (const e of embeddedBitmapFiles(names)) {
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
  };
}
