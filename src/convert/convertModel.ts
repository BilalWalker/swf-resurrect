// PURE: TagsModel -> ConvertResult (design, "Converter pure part").
// No fs, child_process, clock, randomness or locale-dependent calls.
import { DEFAULT_SCENE_NAME, validateScene } from '../../template/runtime/scene';
import type { BitmapSymbol, ButtonSymbol, DisplayListEntry, SceneJson, ShapeSymbol, SpriteSymbol, TextSymbol } from '../../template/runtime/scene';
import { printShapeJson } from '../../template/runtime/shapeJson';
import { sortUnsupported } from '../pipeline/unsupported';
import type { UnsupportedFeatureEntry } from '../pipeline/unsupported';
import { buildButton } from './buttons';
import { buildClassLinks } from './classLinks';
import { MalformedFrameDataError, ShapeExportError, SymbolCycleError, UnknownSymbolError } from './errors';
import type { EditTextModel, TagsModel, TimelineModel, UnsupportedKind } from './model';
import { resolveMasks } from './masks';
import { resolveTimeline } from './resolveTimeline';
import type { DroppedPlacement } from './resolveTimeline';
import { svgToShapeJson } from './svgToShape';

export interface ShapeFile {
  fileName: string; // "<id>.shape.json"
  content: string; // canonical Shape_JSON text
}

export interface ImageFile {
  fileName: string; // "images/<bitmapId>.<ext>"
  bytes: Uint8Array;
}

export interface ConvertResult {
  scene: SceneJson;
  shapeFiles: ShapeFile[]; // sorted by numeric id
  imageFiles: ImageFile[]; // sorted by bitmap id
  /** Images of the bitmap symbols (real-games Requirement 9.7): `images/<file>` of the FFDec export, copied to assets/images/<id>.<ext>. */
  bitmapSymbolImages?: Array<{ id: number; file: string; ext: string }>;
  unsupported: UnsupportedFeatureEntry[]; // sorted, total order
  warnings: string[]; // sorted
  stats: { svgWritten: number; morphSkipped: number; declaredShapes: number; placementsDropped?: number };
}

/** Character kinds whose placements are dropped (Requirement 3.8). */
const DROPPED_CHARACTER_KINDS: ReadonlySet<UnsupportedKind> = new Set<UnsupportedKind>([
  'text',
  'sound',
  'button',
  'video',
]);

function isId(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function malformed(item: string, spriteId: number | 'root' = 'root', frame: number | null = null): never {
  throw new MalformedFrameDataError(spriteId, frame, item);
}

function validateTimeline(t: TimelineModel, who: number | 'root'): void {
  if (!t || !Array.isArray(t.ops)) malformed('ops must be an array', who);
  if (t.declaredFrameCount !== null && !isId(t.declaredFrameCount)) malformed('invalid declaredFrameCount', who);
  for (const op of t.ops) {
    if (typeof op !== 'object' || op === null) malformed('operation must be an object', who);
    if (op.kind === 'place' || op.kind === 'remove') {
      if (!isId(op.depth)) malformed(`invalid depth ${String(op.depth)}`, who);
      if (op.characterId !== undefined && !isId(op.characterId)) {
        malformed(`invalid character id ${String(op.characterId)}`, who);
      }
    }
    if (op.kind === 'place' && op.matrix !== undefined) {
      const m = op.matrix;
      if (!Number.isInteger(m.txTwips) || !Number.isInteger(m.tyTwips)) {
        malformed(`non-integer translation at depth ${op.depth}`, who);
      }
    }
  }
}

function validateModel(model: TagsModel): void {
  if (typeof model !== 'object' || model === null) malformed('model must be an object');
  const lists: Array<[string, unknown]> = [
    ['sprites', model.sprites],
    ['declaredShapeIds', model.declaredShapeIds],
    ['morphShapeIds', model.morphShapeIds],
    ['shapeAssets', model.shapeAssets],
    ['symbolClasses', model.symbolClasses],
    ['classSources', model.classSources],
    ['unsupported', model.unsupported],
  ];
  for (const [name, list] of lists) if (!Array.isArray(list)) malformed(`${name} must be an array`);
  for (const id of model.declaredShapeIds) if (!isId(id)) malformed(`invalid shape id ${String(id)}`);
  for (const id of model.morphShapeIds) if (!isId(id)) malformed(`invalid morph shape id ${String(id)}`);
  for (const a of model.shapeAssets) if (!isId(a.id)) malformed(`invalid shape asset id ${String(a.id)}`);
  for (const s of model.symbolClasses) if (!isId(s.id)) malformed(`invalid symbolClass id ${String(s.id)}`);
  for (const b of model.buttons ?? []) {
    if (!isId(b.id)) malformed(`invalid button id ${String(b.id)}`);
    for (const r of b.records) {
      if (!isId(r.characterId) || !isId(r.depth)) malformed(`invalid record in button ${b.id}`);
    }
  }
  for (const o of model.unsupported) {
    if (o.characterId !== undefined && !isId(o.characterId)) malformed(`invalid observation id ${String(o.characterId)}`);
  }
  validateTimeline(model.root, 'root');
  for (const s of model.sprites) {
    if (!isId(s.id)) malformed(`invalid sprite id ${String(s.id)}`);
    validateTimeline(s, s.id);
  }
  const h = model.header;
  if (!h || ![h.widthPx, h.heightPx, h.frameRate].every((n) => Number.isFinite(n)) || h.frameRate <= 0) {
    malformed('invalid header');
  }
}

function colourHex(bg: TagsModel['background']): string {
  if (bg === null) return '#ffffff';
  const part = (n: number): string => {
    if (!Number.isInteger(n) || n < 0 || n > 255) malformed(`invalid background colour component ${String(n)}`);
    return n.toString(16).padStart(2, '0');
  };
  return `#${part(bg.r)}${part(bg.g)}${part(bg.b)}`;
}

function sortedUnique(ids: readonly number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

/** Root scenes: the SWF's list within the frame count, else one scene at frame 1. */
function rootScenes(
  scenes: TagsModel['scenes'],
  frameCount: number,
  warnings: string[],
): Array<{ name: string; firstFrame: number }> {
  const kept: Array<{ name: string; firstFrame: number }> = [];
  for (const s of scenes ?? []) {
    if (s.firstFrame > frameCount || (kept.length > 0 && s.firstFrame <= kept[kept.length - 1].firstFrame)) {
      warnings.push(`scene "${s.name}" at frame ${s.firstFrame} is outside the ${frameCount} frames or repeats a frame; ignored`);
      continue;
    }
    kept.push({ name: s.name, firstFrame: s.firstFrame });
  }
  return kept.length > 0 ? kept : [{ name: DEFAULT_SCENE_NAME, firstFrame: 1 }];
}
/** Scale factor of a placement matrix: the square root of the area it scales by (1 without a matrix). */
function matrixScale(m: { a: number; b: number; c: number; d: number } | undefined): number {
  if (m === undefined) return 1;
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
}

/**
 * The smallest scale each character is placed at directly, over every timeline and button record. A move without a
 * character changes the scale of the character at that depth. Nesting is not followed: a shape inside a sprite that is
 * itself enlarged counts with the scale of its own placement only. Used for strokes thinner than one pixel.
 */
export function placementScales(model: TagsModel): Map<number, number> {
  const out = new Map<number, number>();
  const note = (id: number, scale: number): void => {
    if (!Number.isFinite(scale) || scale <= 0) return;
    const was = out.get(id);
    if (was === undefined || scale < was) out.set(id, scale);
  };
  for (const tl of [model.root, ...model.sprites]) {
    const atDepth = new Map<number, number>();
    for (const op of tl.ops) {
      if (op.kind === 'remove') atDepth.delete(op.depth);
      if (op.kind !== 'place') continue;
      if (op.characterId !== undefined) atDepth.set(op.depth, op.characterId);
      const id = op.characterId ?? atDepth.get(op.depth);
      if (id !== undefined && (op.characterId !== undefined || op.matrix !== undefined)) note(id, matrixScale(op.matrix));
    }
  }
  for (const b of model.buttons ?? []) for (const r of b.records) note(r.characterId, matrixScale(r.matrix));
  return out;
}

/** The Scene_JSON symbol of a text field. Lengths stay in px; -0 is written as 0. */
export function textSymbol(f: EditTextModel): TextSymbol {
  const z = (n: number): number => (n === 0 ? 0 : n);
  const sym: TextSymbol = {
    type: 'text',
    box: { x: z(f.bounds.xMin), y: z(f.bounds.yMin), width: z(Math.max(0, f.bounds.xMax - f.bounds.xMin)), height: z(Math.max(0, f.bounds.yMax - f.bounds.yMin)) },
    text: f.text,
    size: z(f.size),
    color: f.color,
    align: f.align,
  };
  if (f.variable !== '') sym.variable = f.variable;
  if (f.font !== '') sym.font = f.font;
  if (!f.readOnly) sym.input = true;
  if (f.html) sym.html = true;
  if (f.multiline) sym.multiline = true;
  if (f.wordWrap) sym.wordWrap = true;
  if (f.password) sym.password = true;
  if (f.selectable) sym.selectable = true;
  if (f.border) sym.border = true;
  if (f.maxLength !== undefined) sym.maxChars = f.maxLength;
  return sym;
}

/** Named_Limits of one text field: what it has that is not drawn or not kept as written. */
function textFieldLimits(f: EditTextModel): string[] {
  const out = [`text field ${f.id}: drawn with a browser font${f.font === '' ? '' : ` in place of "${f.font}"`}; glyph shapes and metrics differ from Flash`];
  if (f.html) out.push(`text field ${f.id}: HTML text is drawn as plain text; its tags and per-run formats are not kept`);
  if (f.password) out.push(`text field ${f.id}: password field is drawn as plain text`);
  if (f.border) out.push(`text field ${f.id}: border and background are not drawn`);
  if (f.maxLength !== undefined) out.push(`text field ${f.id}: maxChars is not enforced`);
  if (f.alpha < 1) out.push(`text field ${f.id}: text colour alpha is not drawn`);
  if (f.leading !== 0 || f.indent !== 0 || f.leftMargin !== 0 || f.rightMargin !== 0) {
    out.push(`text field ${f.id}: leading, indent and margins are not drawn`);
  }
  return out;
}

export function convertModel(model: TagsModel): ConvertResult {
  validateModel(model);
  const warnings: string[] = [];
  const unsupported: UnsupportedFeatureEntry[] = [];

  // Index.
  const spriteById = new Map<number, TimelineModel>();
  for (const s of model.sprites) {
    if (s.id === 0 || spriteById.has(s.id)) malformed(`duplicate or reserved sprite id ${s.id}`, s.id);
    spriteById.set(s.id, s);
  }
  const assetById = new Map<number, TagsModel['shapeAssets'][number]>();
  for (const a of model.shapeAssets) {
    if (assetById.has(a.id)) malformed(`duplicate shape asset ${a.id}`);
    assetById.set(a.id, a);
  }
  // Every class name stays linked (Requirement 26.1): one primary name per id, the other names are aliases.
  const links = buildClassLinks(model.symbolClasses);
  const classById = new Map<number, string>();
  for (const [id, l] of links) classById.set(id, l.primary);
  const propsByClass = new Map<string, string[] | null>();
  for (const c of model.classSources) propsByClass.set(c.className, c.properties);

  const shapeIds = sortedUnique(model.declaredShapeIds);
  const morphIds = sortedUnique(model.morphShapeIds);
  const morphSet = new Set(morphIds);
  const shapeSet = new Set(shapeIds);
  for (const id of morphIds) {
    if (shapeSet.has(id) || spriteById.has(id) || id === 0) malformed(`character id ${id} defined twice`);
  }
  for (const id of shapeIds) {
    if (spriteById.has(id) || id === 0) malformed(`character id ${id} defined twice`);
  }

  // Shapes.
  const symbols: Record<string, ShapeSymbol | SpriteSymbol | ButtonSymbol | TextSymbol> = {};
  const shapeFiles: ShapeFile[] = [];
  const images = new Map<number, ImageFile>();
  const scales = placementScales(model);
  const addShape = (id: number, asset: TagsModel['shapeAssets'][number], kind: 'shape' | 'text', label: string): void => {
    if (asset.svg === null) throw new ShapeExportError(id, 'missing');
    if (asset.svg === '') throw new ShapeExportError(id, 'empty');
    const built = svgToShapeJson(asset.svg.replace(/\r\n?/g, '\n'), kind, undefined, scales.get(id) ?? 1);
    shapeFiles.push({ fileName: `${id}.shape.json`, content: printShapeJson(built.shape) });
    for (const img of built.images) {
      if (!images.has(img.bitmapId)) {
        images.set(img.bitmapId, { fileName: `images/${img.bitmapId}.${img.ext}`, bytes: img.bytes });
      }
    }
    for (const limit of built.limits) unsupported.push({ kind: limit.kind, id, message: limit.message });
    const w = /\bwidth="([\d.]+)px"/.exec(asset.svg);
    const h = /\bheight="([\d.]+)px"/.exec(asset.svg);
    if (w === null || h === null) warnings.push(`${label} ${id}: no px width or height in SVG; using size 0 x 0`);
    if (asset.origin === null) {
      warnings.push(`${label} ${id}: no origin wrapper found in SVG; using (0, 0)`);
    }
    const x = asset.origin?.x ?? 0;
    const y = asset.origin?.y ?? 0;
    symbols[String(id)] = {
      type: 'shape',
      file: `${id}.shape.json`,
      origin: { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y },
      size: { width: w === null ? 0 : Number(w[1]), height: h === null ? 0 : Number(h[1]) },
    };
  };
  for (const id of shapeIds) {
    if (morphSet.has(id)) continue;
    addShape(id, assetById.get(id) ?? { id, svg: null, origin: null }, 'shape', 'shape');
  }
  // Static text: a shape symbol built from texts/<id>.svg like a shape (Requirement 10.2, 10.3).
  const textDrawn = new Set<number>();
  for (const asset of [...(model.textAssets ?? [])].sort((a, b) => a.id - b.id)) {
    if (!isId(asset.id)) malformed(`invalid text asset id ${String(asset.id)}`);
    if (textDrawn.has(asset.id) || symbols[String(asset.id)] !== undefined || spriteById.has(asset.id) || asset.id === 0) {
      malformed(`character id ${asset.id} defined twice`);
    }
    addShape(asset.id, asset, 'text', 'text');
    textDrawn.add(asset.id);
    unsupported.push({
      kind: 'text-metrics',
      id: asset.id,
      message: 'glyph shapes come from the embedded font outlines; the original font hinting is not reproduced',
    });
  }

  // Text fields: dynamic and input DefineEditText (static ones are drawn above as text shapes).
  const textIds = new Set<number>();
  for (const f of [...(model.editTexts ?? [])].sort((a, b) => a.id - b.id)) {
    if (!isId(f.id)) malformed(`invalid text field id ${String(f.id)}`);
    if (textIds.has(f.id) || symbols[String(f.id)] !== undefined || spriteById.has(f.id) || f.id === 0) {
      malformed(`character id ${f.id} defined twice`);
    }
    symbols[String(f.id)] = textSymbol(f);
    textIds.add(f.id);
    for (const message of textFieldLimits(f)) unsupported.push({ kind: 'text', id: f.id, message });
  }

  // Unsupported observations and morph shapes.
  const unsupportedChars = new Map<number, UnsupportedKind>();
  for (const id of morphIds) {
    unsupportedChars.set(id, 'morph-shape');
    unsupported.push({ kind: 'morph-shape', id, message: 'morph shapes are unsupported' });
  }
  for (const o of model.unsupported) {
    if (o.kind === 'morph-shape' && o.characterId !== undefined && morphSet.has(o.characterId)) continue;
    if (o.characterId !== undefined && DROPPED_CHARACTER_KINDS.has(o.kind)) {
      unsupportedChars.set(o.characterId, o.kind);
    }
    const entry: UnsupportedFeatureEntry = {
      kind: o.kind,
      tag: o.tagName,
      message: o.message ?? `${o.tagName} (${o.kind}) is unsupported`,
    };
    if (o.characterId !== undefined) entry.id = o.characterId;
    unsupported.push(entry);
  }

  // Static text without a readable asset is dropped as kind text (the reader already recorded why); drawn text is kept.
  // DefineBits characters are never placed directly.
  for (const id of model.staticTextIds ?? []) {
    if (!textDrawn.has(id) && !unsupportedChars.has(id)) unsupportedChars.set(id, 'text');
  }
  const bitmapSet = new Set<number>();
  // A placed DefineBits character with an exported image is a bitmap symbol (real-games Requirement 9.7, D41); without
  // an image its placements are dropped with kind bitmap-fill (breadth Requirement 9.6).
  const imageOf = new Map((model.bitmapImages ?? []).map((b) => [b.id, b] as const));
  const bitmapSymbolImages: Array<{ id: number; file: string; ext: string }> = [];
  for (const id of model.bitmapIds ?? []) {
    if (unsupportedChars.has(id)) continue;
    const image = imageOf.get(id);
    if (image !== undefined && symbols[String(id)] === undefined && !spriteById.has(id) && id !== 0) {
      const symbol: BitmapSymbol = { type: 'bitmap', image: `images/${id}.${image.ext}`, width: image.width, height: image.height };
      (symbols as Record<string, unknown>)[String(id)] = symbol;
      bitmapSymbolImages.push({ id, file: image.file, ext: image.ext });
      continue;
    }
    unsupportedChars.set(id, 'bitmap-fill');
    bitmapSet.add(id);
  }

  // Buttons (Scene_JSON 4). A record whose character is not drawn, or not defined, is left out and says why.
  const buttonIds = new Set<number>();
  const buttonEdges = new Map<number, number[]>();
  const sortedButtons = [...(model.buttons ?? [])].sort((a, b) => a.id - b.id);
  for (const b of sortedButtons) {
    if (b.id === 0 || buttonIds.has(b.id) || spriteById.has(b.id) || symbols[String(b.id)] !== undefined || unsupportedChars.has(b.id)) {
      malformed(`character id ${b.id} defined twice`);
    }
    const kept = b.records.filter((r) => {
      const kind = unsupportedChars.get(r.characterId);
      if (kind !== undefined) {
        unsupported.push({
          kind,
          id: r.characterId,
          message: `button ${b.id}: a record for character ${r.characterId} is left out; that character is not drawn`,
        });
        return false;
      }
      if (symbols[String(r.characterId)] === undefined && !spriteById.has(r.characterId)) {
        warnings.push(`button ${b.id}: record for undefined character ${r.characterId} left out`);
        return false;
      }
      return true;
    });
    const built = buildButton({ ...b, records: kept }, classById.get(b.id), links.get(b.id)?.aliases);
    symbols[String(b.id)] = built.symbol;
    buttonIds.add(b.id);
    for (const l of built.limits) unsupported.push({ kind: l.kind, id: b.id, message: l.message });
    buttonEdges.set(b.id, [...new Set(kept.map((r) => r.characterId).filter((c) => spriteById.has(c)))].sort((x, y) => x - y));
  }
  if (buttonIds.size > 0) {
    unsupported.push({
      kind: 'button-sound',
      message: 'DefineButtonSound and DefineButtonCxform tags are not read: button sounds are not played and the button colour transform tag is ignored',
    });
  }

  // Timelines.
  const timelines: Array<[number, TimelineModel]> = [[0, model.root]];
  for (const id of [...spriteById.keys()].sort((a, b) => a - b)) {
    timelines.push([id, spriteById.get(id) as TimelineModel]);
  }
  const edges = new Map<number, number[]>();
  let placementsDropped = 0;
  const recordDropped = (d: DroppedPlacement): void => {
    if (d.kind !== 'mask') placementsDropped++;
    const id = d.spriteId;
    const where = `${d.kind} at depth ${d.depth} in ${id === 0 ? 'root timeline' : `sprite ${id}`}, frame ${d.frame}`;
    unsupported.push({
      kind: d.kind,
      message:
        d.kind === 'mask'
          ? `mask is not drawn; the masked content is drawn without the mask (${where}, character ${d.characterId ?? -1})`
          : d.kind === 'bitmap-fill' && bitmapSet.has(d.characterId ?? -1)
            ? `placement dropped: DefineBits character placed directly (${where})`
            : `placement dropped: ${where}`,
      context: { spriteId: d.spriteId, frame: d.frame, depth: d.depth },
    });
  };
  for (const [id, t] of timelines) {
    const r = resolveTimeline({
      spriteId: id,
      ops: t.ops,
      declaredFrameCount: t.declaredFrameCount,
      unsupportedCharacters: unsupportedChars,
    });
    warnings.push(...r.warnings);
    for (const d of r.droppedPlacements) recordDropped(d);
    for (const k of r.keptWithLimit) {
      if (k.kind === 'mask') {
        unsupported.push({
          kind: 'mask',
          id: k.characterId,
          message: `invalid clip depth ${String(k.clipDepth)} at depth ${k.depth} in ${id === 0 ? 'root timeline' : `sprite ${id}`}, frame ${k.frame}; the placement is drawn without the mask (character ${k.characterId})`,
          context: { spriteId: k.spriteId, frame: k.frame, depth: k.depth },
        });
        continue;
      }
      unsupported.push({
        kind: k.kind,
        id: k.characterId,
        message:
          k.kind === 'filter'
            ? `filter list is not drawn; the character is drawn without it (character ${k.characterId})`
            : `blend mode is not drawn; the character is drawn normally (character ${k.characterId})`,
        context: { spriteId: k.spriteId, frame: k.frame, depth: k.depth },
      });
    }
    const sprite: SpriteSymbol = {
      type: 'sprite',
      frameCount: r.frames.length,
      frames: r.frames,
      labels: r.labels,
    };
    const className = classById.get(id);
    if (className !== undefined) sprite.className = className;
    const aliases = links.get(id)?.aliases ?? [];
    if (aliases.length > 0) sprite.classAliases = aliases;
    if (id === 0) sprite.scenes = rootScenes(model.scenes, r.frames.length, warnings);
    symbols[String(id)] = sprite;

    // Reference check (Requirement 4.7) and edges for the cycle check.
    const targets = new Set<number>();
    r.frames.forEach((frame: DisplayListEntry[], fi: number) => {
      for (const e of frame) {
        if (!Object.prototype.hasOwnProperty.call(symbols, String(e.symbolId)) && !spriteById.has(e.symbolId)) {
          throw new UnknownSymbolError(e.symbolId, id, fi + 1, e.depth);
        }
        if (spriteById.has(e.symbolId) || buttonIds.has(e.symbolId)) targets.add(e.symbolId);
      }
    });
    edges.set(id, [...targets].sort((a, b) => a - b));
  }

  // Masks: classification needs the whole symbol graph, so it runs after every timeline exists. Every decision is
  // made against the unresolved symbols, then applied (Requirement 12.3).
  const resolved = timelines.map(([id]) => {
    const sprite = symbols[String(id)] as SpriteSymbol;
    return { sprite, ...resolveMasks(id, sprite.frames, symbols) };
  });
  for (const m of resolved) {
    m.sprite.frames = m.frames;
    for (const d of m.dropped) recordDropped(d);
    for (const l of m.limits) {
      const where = `mask at depth ${l.depth} in ${l.spriteId === 0 ? 'root timeline' : `sprite ${l.spriteId}`}, frame ${l.frame}`;
      unsupported.push({
        kind: 'mask',
        message: `nested masks are not verified against Flash; the mask is drawn (${where}, character ${l.characterId})`,
        context: { spriteId: l.spriteId, frame: l.frame, depth: l.depth },
      });
    }
  }

  // Cycle check (iterative-free DFS; depth is bounded by the sprite count).
  const state = new Map<number, 1 | 2>(); // 1 = on stack, 2 = done
  const stack: number[] = [];
  const visit = (id: number): void => {
    state.set(id, 1);
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      const s = state.get(next);
      if (s === 1) throw new SymbolCycleError([...stack.slice(stack.indexOf(next)), next]);
      if (s === undefined) visit(next);
    }
    stack.pop();
    state.set(id, 2);
  };
  for (const [id, targets] of buttonEdges) edges.set(id, targets);
  for (const [id] of timelines) if (state.get(id) === undefined) visit(id);
  for (const id of buttonIds) if (state.get(id) === undefined) visit(id);

  // Class links on non-sprites.
  for (const id of [...classById.keys()].sort((a, b) => a - b)) {
    if (id !== 0 && !spriteById.has(id) && !buttonIds.has(id)) {
      warnings.push(`symbolClass: id ${id} (${classById.get(id)}) is not a sprite; class link ignored`);
    }
  }

  // Unbound instance names (Requirement 8.7).
  for (const [id] of timelines) {
    const className = classById.get(id);
    if (className === undefined) continue;
    const known = [className, ...(links.get(id)?.aliases ?? [])].map((n) => propsByClass.get(n));
    if (known.every((p) => p === undefined || p === null)) continue;
    const declared = new Set(known.flatMap((p) => p ?? []));
    const names = new Set<string>();
    for (const frame of (symbols[String(id)] as SpriteSymbol).frames) {
      for (const e of frame) if (e.name !== '' && !declared.has(e.name)) names.add(e.name);
    }
    for (const name of [...names].sort(cmpStr)) {
      unsupported.push({
        kind: 'unbound-instance',
        id,
        message: `instance ${name} has no property in class ${className}`,
      });
    }
  }

  const scene: SceneJson = {
    formatVersion: bitmapSymbolImages.length > 0 ? 5 : buttonIds.size > 0 || textIds.size > 0 ? 4 : 3,
    stage: {
      width: model.header.widthPx,
      height: model.header.heightPx,
      backgroundColor: colourHex(model.background),
      frameRate: model.header.frameRate,
    },
    rootSymbolId: 0,
    symbols,
  };
  validateScene(scene);

  shapeFiles.sort((a, b) => parseInt(a.fileName, 10) - parseInt(b.fileName, 10));
  const imageFiles = [...images.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  return {
    scene,
    shapeFiles,
    imageFiles,
    ...(bitmapSymbolImages.length > 0 ? { bitmapSymbolImages } : {}),
    unsupported: sortUnsupported(unsupported),
    warnings: [...warnings].sort(cmpStr),
    stats: { svgWritten: shapeFiles.length, morphSkipped: morphIds.length, declaredShapes: shapeIds.length + morphIds.length, placementsDropped },
  };
}
