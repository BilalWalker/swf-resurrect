// Scene_JSON types and validation. Shared by the pipeline and the emitted runtime.
// No Node imports: this file runs in the browser.

export type Matrix6 = [number, number, number, number, number, number];
export type ColorTransform8 = [number, number, number, number, number, number, number, number];

export interface ShapeSymbol {
  type: 'shape';
  file: string; // "<id>.shape.json"
  origin: { x: number; y: number };
  size: { width: number; height: number }; // SVG width/height in px; bounds are (-origin.x, -origin.y, width, height)
}

export interface DisplayListEntry {
  depth: number; // unique per frame; ascending
  symbolId: number; // key into symbols
  matrix: Matrix6; // a b c d tx ty; tx, ty in px
  colorTransform: ColorTransform8; // rMul gMul bMul aMul rAdd gAdd bAdd aAdd
  name: string; // "" = no instance name
  clipDepth?: number; // only on a mask placement; integer >= depth
  blendMode?: BlendModeName; // omitted when normal
}

/** Flash's blend mode names other than normal, in SWF order (blend mode 2 is `layer`, 14 is `hardlight`). */
export const BLEND_MODE_NAMES = [
  'layer',
  'multiply',
  'screen',
  'lighten',
  'darken',
  'difference',
  'add',
  'subtract',
  'invert',
  'alpha',
  'erase',
  'overlay',
  'hardlight',
] as const;
export type BlendModeName = (typeof BLEND_MODE_NAMES)[number];

export interface SpriteSymbol {
  type: 'sprite';
  className?: string; // omitted when not linked
  /** Further class names linked to this symbol (SymbolClass repeats an id). Omitted when empty. */
  classAliases?: string[];
  frameCount: number; // equals frames.length
  frames: DisplayListEntry[][]; // frames[i] is frame i + 1
  labels: Array<{ name: string; frame: number }>; // frame is 1-based
  /** Root only, formatVersion 3. 1-based first frames, strictly ascending. Absent in a version 2 file; parseScene fills one scene at frame 1. */
  scenes?: SceneEntry[];
}
export interface SceneEntry {
  name: string;
  firstFrame: number; // 1-based
}
/** The name of the default scene of a timeline without scenes: one scene at frame 1. */
export const DEFAULT_SCENE_NAME = 'Scene 1';

/** A DefineButton or DefineButton2 symbol (formatVersion 4). Each state is a display list; `hit` may be empty. */
export interface ButtonSymbol {
  type: 'button';
  className?: string; // omitted when not linked
  /** Further class names linked to this symbol (SymbolClass repeats an id). Omitted when empty. */
  classAliases?: string[];
  trackAsMenu: boolean;
  states: { up: DisplayListEntry[]; over: DisplayListEntry[]; down: DisplayListEntry[]; hit: DisplayListEntry[] };
}
export const BUTTON_STATE_NAMES = ['up', 'over', 'down', 'hit'] as const;

/**
 * A dynamic or input text field (DefineEditText that is not static; formatVersion 4). `box` is the text box in the
 * field's own coordinates, in px. `text` is the initial plain text. Optional flags are written only when true, and
 * `variable`, `font` and `maxChars` only when set.
 */
export interface TextSymbol {
  type: 'text';
  box: { x: number; y: number; width: number; height: number };
  text: string;
  size: number;
  color: number;
  align: 'left' | 'right' | 'center' | 'justify';
  variable?: string;
  font?: string;
  input?: true;
  html?: true;
  multiline?: true;
  wordWrap?: true;
  password?: true;
  selectable?: true;
  border?: true;
  maxChars?: number;
}
const TEXT_ALIGNS: readonly string[] = ['left', 'right', 'center', 'justify'];
const TEXT_FLAGS = ['input', 'html', 'multiline', 'wordWrap', 'password', 'selectable', 'border'] as const;

/**
 * A bitmap character placed directly in a timeline (formatVersion 5; real-games Requirement 9.7, design D41). `image`
 * is `images/<id>.<ext>` under assets/; `width` and `height` are the image's size in px. The Player builds a Bitmap.
 */
export interface BitmapSymbol {
  type: 'bitmap';
  image: string;
  width: number;
  height: number;
}

export interface SceneJson {
  /**
   * 5 is written when the scene holds a bitmap symbol, else 4 when it holds a button or text symbol, else 3. 2 is read:
   * it has no scenes, so the root reads as one scene at frame 1.
   */
  formatVersion: 2 | 3 | 4 | 5;
  stage: { width: number; height: number; backgroundColor: string; frameRate: number };
  rootSymbolId: number;
  /**
   * validateScene also accepts a BitmapSymbol (formatVersion 5). It is not in this union yet: the Player does not build
   * one (design D41, template part), so its code reads only these four. A writer uses SceneSymbolWithBitmap.
   */
  symbols: Record<string, ShapeSymbol | SpriteSymbol | ButtonSymbol | TextSymbol>;
}

/** Every symbol validateScene accepts, a BitmapSymbol included; the type the converter writes. */
export type SceneSymbolWithBitmap = ShapeSymbol | SpriteSymbol | ButtonSymbol | TextSymbol | BitmapSymbol;

const BITMAP_IMAGE = /^images\/(0|[1-9][0-9]*)\.(png|jpg|gif)$/;

export class SceneParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SceneParseError';
  }
}

const MAX_ROOT_FRAMES = 65535;

function fail(path: string, problem: string): never {
  throw new SceneParseError(`${path}: ${problem}`);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkNumber(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'must be a finite number');
  if (Object.is(v, -0)) fail(path, 'must not be -0');
  return v;
}

function checkInt(v: unknown, path: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const n = checkNumber(v, path);
  if (!Number.isInteger(n) || n < min || n > max) {
    fail(path, `must be an integer in ${min}..${max}`);
  }
  return n;
}

function checkNumberTuple(v: unknown, length: number, path: string): void {
  if (!Array.isArray(v) || v.length !== length) fail(path, `must be an array of ${length} numbers`);
  for (let i = 0; i < length; i++) checkNumber(v[i], `${path}[${i}]`);
}

/** One display list (a frame or a button state): depths strictly ascending, every symbol defined. */
function checkEntries(list: unknown[], path: string, symbols: Record<string, unknown>): void {
  let prevDepth = -Infinity;
  list.forEach((entry: unknown, ei: number) => {
    const ep = `${path}[${ei}]`;
    if (!isRecord(entry)) fail(ep, 'must be an object');
    const depth = checkInt(entry.depth, `${ep}.depth`, -Number.MAX_SAFE_INTEGER);
    if (depth <= prevDepth) fail(`${ep}.depth`, 'must be strictly ascending within a frame');
    prevDepth = depth;
    const symbolId = checkInt(entry.symbolId, `${ep}.symbolId`, 0);
    if (!Object.prototype.hasOwnProperty.call(symbols, String(symbolId))) {
      fail(`${ep}.symbolId`, `refers to missing symbol ${symbolId}`);
    }
    checkNumberTuple(entry.matrix, 6, `${ep}.matrix`);
    checkNumberTuple(entry.colorTransform, 8, `${ep}.colorTransform`);
    if (typeof entry.name !== 'string') fail(`${ep}.name`, 'must be a string');
    if (entry.clipDepth !== undefined) checkInt(entry.clipDepth, `${ep}.clipDepth`, depth);
    if (entry.blendMode !== undefined && !(BLEND_MODE_NAMES as readonly unknown[]).includes(entry.blendMode)) {
      fail(`${ep}.blendMode`, `must be one of ${BLEND_MODE_NAMES.join(', ')} when present`);
    }
  });
}

export function validateScene(scene: unknown): asserts scene is SceneJson {
  if (!isRecord(scene)) fail('scene', 'must be an object');
  if (scene.formatVersion !== 2 && scene.formatVersion !== 3 && scene.formatVersion !== 4 && scene.formatVersion !== 5) {
    fail('formatVersion', 'must be 2, 3, 4 or 5');
  }

  const stage = scene.stage;
  if (!isRecord(stage)) fail('stage', 'must be an object');
  checkNumber(stage.width, 'stage.width');
  checkNumber(stage.height, 'stage.height');
  checkNumber(stage.frameRate, 'stage.frameRate');
  if ((stage.frameRate as number) <= 0) fail('stage.frameRate', 'must be greater than 0');
  if (typeof stage.backgroundColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(stage.backgroundColor)) {
    fail('stage.backgroundColor', 'must be "#rrggbb"');
  }

  const rootId = checkInt(scene.rootSymbolId, 'rootSymbolId', 0);
  const symbols = scene.symbols;
  if (!isRecord(symbols)) fail('symbols', 'must be an object');

  for (const key of Object.keys(symbols)) {
    const sym = symbols[key];
    const sp = `symbols[${key}]`;
    if (!/^(0|[1-9][0-9]*)$/.test(key)) fail(sp, 'key must be a decimal symbol id');
    if (!isRecord(sym)) fail(sp, 'must be an object');

    if (sym.type === 'shape') {
      if (sym.file !== `${key}.shape.json`) fail(`${sp}.file`, `must equal "${key}.shape.json"`);
      const origin = sym.origin;
      if (!isRecord(origin)) fail(`${sp}.origin`, 'must be an object');
      checkNumber(origin.x, `${sp}.origin.x`);
      checkNumber(origin.y, `${sp}.origin.y`);
      const size = sym.size;
      if (!isRecord(size)) fail(`${sp}.size`, 'must be an object');
      for (const dim of ['width', 'height'] as const) {
        if (checkNumber(size[dim], `${sp}.size.${dim}`) < 0) fail(`${sp}.size.${dim}`, 'must be >= 0');
      }
    } else if (sym.type === 'sprite') {
      if (sym.className !== undefined && typeof sym.className !== 'string') {
        fail(`${sp}.className`, 'must be a string when present');
      }
      if (sym.classAliases !== undefined && (!Array.isArray(sym.classAliases) || sym.classAliases.some((n: unknown) => typeof n !== 'string'))) {
        fail(`${sp}.classAliases`, 'must be an array of strings when present');
      }
      const max = Number(key) === rootId ? MAX_ROOT_FRAMES : Number.MAX_SAFE_INTEGER;
      const frameCount = checkInt(sym.frameCount, `${sp}.frameCount`, 1, max);
      const frames = sym.frames;
      if (!Array.isArray(frames)) fail(`${sp}.frames`, 'must be an array');
      if (frames.length !== frameCount) {
        fail(`${sp}.frames`, `length ${frames.length} does not equal frameCount ${frameCount}`);
      }
      frames.forEach((frame: unknown, fi: number) => {
        const fp = `${sp}.frames[${fi}]`;
        if (!Array.isArray(frame)) fail(fp, 'must be an array');
        checkEntries(frame, fp, symbols);
      });
      const labels = sym.labels;
      if (!Array.isArray(labels)) fail(`${sp}.labels`, 'must be an array');
      labels.forEach((label: unknown, li: number) => {
        const lp = `${sp}.labels[${li}]`;
        if (!isRecord(label)) fail(lp, 'must be an object');
        if (typeof label.name !== 'string') fail(`${lp}.name`, 'must be a string');
        checkInt(label.frame, `${lp}.frame`, 1, frameCount);
      });
      if (sym.scenes !== undefined) {
        if (Number(key) !== rootId) fail(`${sp}.scenes`, 'is allowed on the root symbol only');
        if (scene.formatVersion < 3) fail(`${sp}.scenes`, 'needs formatVersion 3 or later');
        const scenes = sym.scenes;
        if (!Array.isArray(scenes) || scenes.length === 0) fail(`${sp}.scenes`, 'must be a non-empty array');
        let prev = 0;
        scenes.forEach((sc: unknown, si: number) => {
          const cp = `${sp}.scenes[${si}]`;
          if (!isRecord(sc)) fail(cp, 'must be an object');
          if (typeof sc.name !== 'string') fail(`${cp}.name`, 'must be a string');
          const first = checkInt(sc.firstFrame, `${cp}.firstFrame`, 1, frameCount);
          if (first <= prev) fail(`${cp}.firstFrame`, 'must be strictly ascending');
          prev = first;
        });
      }
    } else if (sym.type === 'text') {
      if (scene.formatVersion < 4) fail(`${sp}.type`, 'a text symbol needs formatVersion 4 or later');
      const box = sym.box;
      if (!isRecord(box)) fail(`${sp}.box`, 'must be an object');
      checkNumber(box.x, `${sp}.box.x`);
      checkNumber(box.y, `${sp}.box.y`);
      for (const dim of ['width', 'height'] as const) {
        if (checkNumber(box[dim], `${sp}.box.${dim}`) < 0) fail(`${sp}.box.${dim}`, 'must be >= 0');
      }
      if (typeof sym.text !== 'string') fail(`${sp}.text`, 'must be a string');
      if (checkNumber(sym.size, `${sp}.size`) < 0) fail(`${sp}.size`, 'must be >= 0');
      checkInt(sym.color, `${sp}.color`, 0, 0xffffff);
      if (typeof sym.align !== 'string' || !TEXT_ALIGNS.includes(sym.align)) fail(`${sp}.align`, 'must be left, right, center or justify');
      for (const k of ['variable', 'font'] as const) {
        if (sym[k] !== undefined && typeof sym[k] !== 'string') fail(`${sp}.${k}`, 'must be a string when present');
      }
      for (const k of TEXT_FLAGS) if (sym[k] !== undefined && sym[k] !== true) fail(`${sp}.${k}`, 'must be true when present');
      if (sym.maxChars !== undefined) checkInt(sym.maxChars, `${sp}.maxChars`, 0);
    } else if (sym.type === 'button') {
      if (scene.formatVersion < 4) fail(`${sp}.type`, 'a button symbol needs formatVersion 4 or later');
      if (sym.className !== undefined && typeof sym.className !== 'string') {
        fail(`${sp}.className`, 'must be a string when present');
      }
      if (sym.classAliases !== undefined && (!Array.isArray(sym.classAliases) || sym.classAliases.some((n: unknown) => typeof n !== 'string'))) {
        fail(`${sp}.classAliases`, 'must be an array of strings when present');
      }
      if (typeof sym.trackAsMenu !== 'boolean') fail(`${sp}.trackAsMenu`, 'must be a boolean');
      const states = sym.states;
      if (!isRecord(states)) fail(`${sp}.states`, 'must be an object');
      for (const name of BUTTON_STATE_NAMES) {
        const list = states[name];
        if (!Array.isArray(list)) fail(`${sp}.states.${name}`, 'must be an array');
        checkEntries(list, `${sp}.states.${name}`, symbols);
      }
    } else if (sym.type === 'bitmap') {
      if (scene.formatVersion < 5) fail(`${sp}.type`, 'a bitmap symbol needs formatVersion 5');
      if (typeof sym.image !== 'string' || !BITMAP_IMAGE.test(sym.image)) fail(`${sp}.image`, 'must be "images/<id>.png", ".jpg" or ".gif"');
      for (const dim of ['width', 'height'] as const) {
        const v = sym[dim];
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) fail(`${sp}.${dim}`, 'must be a positive integer');
      }
    } else {
      fail(`${sp}.type`, 'must be "shape", "sprite", "button", "text" or "bitmap"');
    }
  }

  const root = Object.prototype.hasOwnProperty.call(symbols, String(rootId))
    ? symbols[String(rootId)]
    : undefined;
  if (!isRecord(root) || root.type !== 'sprite') {
    fail('rootSymbolId', `symbol ${rootId} must exist and be a sprite`);
  }
}

export function parseScene(text: string): SceneJson {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    throw new SceneParseError(`scene is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  validateScene(value);
  const root = value.symbols[String(value.rootSymbolId)] as SpriteSymbol;
  if (root.scenes === undefined) root.scenes = [{ name: DEFAULT_SCENE_NAME, firstFrame: 1 }];
  return value;
}

/** Every class name linked to a sprite or button symbol: className first, then the aliases. */
export function symbolClassNames(symbol: { className?: string; classAliases?: readonly string[] }): string[] {
  return symbol.className === undefined ? [] : [symbol.className, ...(symbol.classAliases ?? [])];
}
