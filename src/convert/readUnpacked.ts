import { readdir, readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { XMLValidator } from 'fast-xml-parser';
import { MissingExportError } from '../unpack/errors';
import type { UnpackResult } from '../unpack/unpack';
import { extractClassProperties } from './classProps';
import { MalformedSvgError } from './errors';
import { parseStructure, readDumpHeader } from './ffdecXml';
import type { ClassSourceModel, ShapeAssetModel, TagsModel, UnsupportedObservation } from './model';
import { extractSvgOrigin } from './svgOrigin';
import { imageSize } from './imageSize';
import { InvalidClassNameError, parseQualifiedName, scriptRelPath } from './qualifiedName';
import { symbolClassPairs } from './classLinks';


function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function listSvgFiles(shapesDir: string): Promise<string[] | null> {
  try {
    const names = await readdir(shapesDir);
    return names.filter((n) => n.toLowerCase().endsWith('.svg')).sort(byCodeUnit);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/**
 * The character id of an exported SVG file name: `<id>.svg`, or `<id>_<export name>.svg`, which is how FFDec names
 * the file of a character that has a linkage name (ExportAssets). Null for any other name.
 */
export function svgFileId(file: string): number | null {
  const m = /^(\d+)(?:_.*)?\.svg$/i.exec(file);
  if (m === null) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) ? id : null;
}

async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** scripts/<pkg segments>/<Cls>.as for a dotted name; throws when the result leaves the scripts directory. */
function scriptFilePath(scriptsDir: string, className: string): string {
  const root = resolve(scriptsDir);
  const file = resolve(root, ...scriptRelPath(className).split('/'));
  const rel = relative(root, file);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw new InvalidClassNameError(className, 'resolves outside the scripts directory', 'convert');
  }
  return file;
}

/** The character ids that a placement of the root, a sprite or a button record refers to. */
function placedIds(structure: ReturnType<typeof parseStructure>): Set<number> {
  const out = new Set<number>();
  for (const t of [structure.root, ...structure.sprites]) {
    for (const op of t.ops) if (op.kind === 'place' && op.characterId !== undefined) out.add(op.characterId);
  }
  for (const b of structure.buttons) for (const r of b.records) out.add(r.characterId);
  return out;
}

/**
 * The exported image of each placed DefineBits* character (real-games Requirement 9.7): FFDec names it `<id>.<ext>` or
 * `<id>_<qualified.Class>.<ext>`; the first in name order is taken. An image whose size cannot be read is left out.
 */
async function readBitmapImages(
  imagesDir: string | undefined,
  bitmapIds: readonly number[],
  placed: ReadonlySet<number>,
): Promise<NonNullable<TagsModel['bitmapImages']>> {
  const wanted = new Set(bitmapIds.filter((id) => placed.has(id)));
  if (imagesDir === undefined || wanted.size === 0) return [];
  let names: string[];
  try {
    names = (await readdir(imagesDir)).sort();
  } catch {
    return [];
  }
  const out: NonNullable<TagsModel['bitmapImages']> = [];
  const done = new Set<number>();
  for (const file of names) {
    const m = /^(\d+)(?:_.+)?\.(png|jpg|jpeg|gif)$/i.exec(file);
    if (m === null) continue;
    const id = Number(m[1]);
    if (!wanted.has(id) || done.has(id)) continue;
    const size = imageSize(new Uint8Array(await readFile(join(imagesDir, file))));
    if (size === null) continue;
    const raw = m[2].toLowerCase();
    out.push({ id, file, ext: raw === 'jpeg' ? 'jpg' : (raw as 'png' | 'jpg' | 'gif'), ...size });
    done.add(id);
  }
  return out.sort((a, b) => a.id - b.id);
}

/** Reads the FFDec output directory into a plain-data TagsModel. */
export async function readUnpacked(unpacked: UnpackResult): Promise<TagsModel> {
  const dumpText = await readFile(unpacked.structureDumpPath, 'utf8');
  const { xmlVersion, header } = readDumpHeader(dumpText);
  const structure = parseStructure(dumpText);

  // Class links are the SymbolClassTag pairs of the dump in tag order. symbols.csv holds the pairs of SymbolClassTag and
  // ExportAssetsTag items in file tag order, so it is not read here.
  const dumpPairs = structure.symbolClassPairs;
  for (const p of dumpPairs) parseQualifiedName(p.className, 'convert'); // throws InvalidClassNameError; the name is kept unchanged
  const symbolClasses = symbolClassPairs([], dumpPairs);

  const files = await listSvgFiles(unpacked.shapesDir);
  if (files === null && structure.declaredShapeIds.length > 0) {
    throw new MissingExportError(['shapes']);
  }
  const shapeAssets: ShapeAssetModel[] = [];
  const shapeSeen = new Set<number>();
  for (const file of files ?? []) {
    const id = svgFileId(file);
    if (id === null || shapeSeen.has(id)) continue; // `<id>.svg` sorts before `<id>_<name>.svg` and wins
    shapeSeen.add(id);
    const svg = await readFile(join(unpacked.shapesDir, file), 'utf8');
    if (svg === '') {
      shapeAssets.push({ id, svg: '', origin: null });
      continue;
    }
    if (XMLValidator.validate(svg) !== true) throw new MalformedSvgError(file);
    shapeAssets.push({ id, svg, origin: extractSvgOrigin(svg) });
  }
  shapeAssets.sort((a, b) => a.id - b.id);

  // Static text: texts/<id>.svg per staticTextIds entry. A missing, empty or invalid file is a Named_Limit (10.4).
  // Static edit texts (wasStatic and readOnly) are in staticTextIds too (D12, F7); other edit texts are never looked up.
  const textAssets: ShapeAssetModel[] = [];
  const unsupported: UnsupportedObservation[] = [...structure.unsupported];
  // A text with a linkage name is `texts/<id>_<export name>.svg`, as for shapes.
  const textFileById = new Map<number, string>();
  for (const file of (await listSvgFiles(unpacked.textsDir)) ?? []) {
    const id = svgFileId(file);
    if (id !== null && !textFileById.has(id)) textFileById.set(id, file);
  }
  for (const id of [...new Set(structure.staticTextIds)].sort((a, b) => a - b)) {
    const svg = await readOptional(join(unpacked.textsDir, textFileById.get(id) ?? `${id}.svg`));
    if (svg === null || svg === '' || XMLValidator.validate(svg) !== true) {
      unsupported.push({
        kind: 'text',
        tagName: 'DefineTextTag',
        characterId: id,
        message: `static text is not drawn; texts/${id}.svg is missing, empty or invalid (character ${id})`,
      });
      continue;
    }
    textAssets.push({ id, svg, origin: extractSvgOrigin(svg) });
  }

  const classSources: ClassSourceModel[] = [];
  const seen = new Set<string>();
  for (const { className } of symbolClasses) {
    if (seen.has(className)) continue;
    seen.add(className);
    const src = await readOptional(scriptFilePath(unpacked.scriptsDir, className));
    classSources.push({ className, properties: src === null ? null : extractClassProperties(src) });
  }

  const bitmapImages = await readBitmapImages(unpacked.imagesDir, structure.bitmapIds, placedIds(structure));

  return {
    xmlVersion: { major: xmlVersion.major, minor: xmlVersion.minor },
    header,
    background: structure.background,
    root: structure.root,
    sprites: structure.sprites,
    declaredShapeIds: structure.declaredShapeIds,
    morphShapeIds: structure.morphShapeIds,
    staticTextIds: structure.staticTextIds,
    bitmapIds: structure.bitmapIds,
    ...(structure.binaryData.length > 0 ? { binaryData: structure.binaryData } : {}),
    ...(bitmapImages.length > 0 ? { bitmapImages } : {}),
    buttons: structure.buttons,
    editTexts: structure.editTexts,
    scenes: structure.scenes,
    shapeAssets,
    textAssets,
    symbolClasses,
    classSources,
    unsupported,
  };
}
