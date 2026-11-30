// Plain-data model produced by the converter IO reader and consumed by the pure converter.
// Types only; JSON-serialisable; no classes, Map or Date.
import type { SwfHeader } from './ffdecXml';

export interface TagsModel {
  xmlVersion: { major: number; minor: number };
  header: SwfHeader; // from the swf2xml dump root element (readDumpHeader)
  background: { r: number; g: number; b: number } | null; // null = tag absent -> #ffffff
  root: TimelineModel; // symbol id 0; declaredFrameCount = header.frameCount
  sprites: SpriteModel[]; // any order; converter sorts by id
  declaredShapeIds: number[]; // character ids of shape definition tags (non-morph)
  morphShapeIds: number[]; // character ids of morph shape definition tags
  staticTextIds: number[]; // character ids of DefineText / DefineText2 tags
  bitmapIds: number[]; // character ids of DefineBits* tags
  /** DefineButton / DefineButton2 symbols the converter delivers as button symbols (Scene_JSON 4). Absent: none. */
  buttons?: ButtonModel[];
  /** DefineSceneAndFrameLabelData scenes, firstFrame 1-based. Absent or empty: one scene at frame 1. */
  scenes?: Array<{ name: string; firstFrame: number }>;
  shapeAssets: ShapeAssetModel[]; // one per file found under shapes/
  textAssets: ShapeAssetModel[]; // one per static text id whose texts/<id>.svg is present and valid
  symbolClasses: SymbolClassEntry[]; // from symbols.csv
  classSources: ClassSourceModel[];
  unsupported: UnsupportedObservation[]; // tags seen but not handled
}

export interface TimelineModel {
  declaredFrameCount: number | null;
  ops: TimelineOp[];
}
export interface SpriteModel extends TimelineModel {
  id: number;
}

export type TimelineOp =
  | {
      kind: 'place';
      depth: number;
      characterId?: number;
      move: boolean;
      matrix?: MatrixModel;
      colorTransform?: ColorTransformModel;
      name?: string;
      clipDepth?: number;
      hasFilters?: boolean;
      /** True only for a blend mode other than normal (0 and 1); normal is drawn exactly. */
      hasBlendMode?: boolean;
    }
  | { kind: 'remove'; depth: number; characterId?: number }
  | { kind: 'label'; name: string }
  | { kind: 'showFrame' };

export interface MatrixModel {
  a: number;
  b: number;
  c: number;
  d: number;
  txTwips: number;
  tyTwips: number;
}
export interface ColorTransformModel {
  mul: [number, number, number, number]; // r g b a
  add: [number, number, number, number];
}

/** One BUTTONRECORD: the character it places and the states whose flag is true. */
export interface ButtonRecordModel {
  up: boolean;
  over: boolean;
  down: boolean;
  hit: boolean;
  characterId: number;
  depth: number; // placeDepth
  matrix?: MatrixModel;
  /** DefineButton2 only (CXFORMWITHALPHA). */
  colorTransform?: ColorTransformModel;
  hasBlendMode: boolean;
  hasFilterList: boolean;
}
export interface ButtonModel {
  id: number;
  trackAsMenu: boolean; // DefineButton2 only; false for DefineButton
  /** True when the tag holds AVM1 button actions (<actions> items, or non-empty ctionBytes); they are ignored. */
  hasActions: boolean;
  records: ButtonRecordModel[];
}

export interface ShapeAssetModel {
  id: number;
  svg: string | null; // null = no file; "" = zero-byte file
  origin: { x: number; y: number } | null; // from extractSvgOrigin; px
}
export interface SymbolClassEntry {
  id: number; // 0 = root
  className: string;
}
export interface ClassSourceModel {
  className: string;
  properties: string[] | null; // null = source file absent
}

export type UnsupportedKind =
  | 'text'
  | 'sound'
  | 'button'
  | 'filter'
  | 'mask'
  | 'video'
  | 'morph-shape'
  | 'unbound-instance'
  | 'untranslated-class'
  | 'class-omitted'
  | 'as3-interface'
  | 'unrecoverable-class'
  | 'obfuscation-recovered'
  | 'untranslated-code'
  | 'other-tag'
  | 'gradient-fill'
  | 'gradient-spread'
  | 'gradient-focal'
  | 'bitmap-fill'
  | 'bitmap-smoothing'
  | 'text-metrics'
  | 'stroke-style'
  | 'blend-mode'
  | 'button-duplicate-depth'
  | 'button-record-effects'
  | 'button-avm1-actions'
  | 'button-sound'
  | 'child-swf'
  /** A known difference of a translated ActionScript 1/2 script (the AVM1 path); a Named_Limit. */
  | 'avm1-limit';
export interface UnsupportedObservation {
  kind: UnsupportedKind;
  tagName: string;
  characterId?: number;
  /** Overrides the default entry message when set. */
  message?: string;
}
