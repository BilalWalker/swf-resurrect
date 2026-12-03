import { XMLParser } from 'fast-xml-parser';
import { BLEND_MODE_NAMES } from '../../template/runtime/scene';
import { MissingHeaderValueError, XmlVersionError } from '../unpack/errors';
import type {
  ColorTransformModel,
  MatrixModel,
  SpriteModel,
  ButtonModel,
  EditTextModel,
  ButtonRecordModel,
  TimelineModel,
  TimelineOp,
  UnsupportedKind,
  UnsupportedObservation,
} from './model';

// FFDec XML element and attribute names. Verified against the dump of
// samples/clickgoto/test.swf (test/fixtures/clickgoto/structure.xml), FFDec 26.4.0,
// _xmlExportMajor=4, _xmlExportMinor=2. Line numbers refer to that fixture.
// Names marked UNVERIFIED do not occur in the sample; they come from FFDec's documented
// class names and must be confirmed on a real SWF before being relied on.

// SVG origin sign: each exported shape SVG wraps its paths in <g transform="matrix(1.0, 0.0, 0.0, 1.0, tx, ty)">.
// The paths inside the wrapper are already in shape-origin coordinates; Convert strips the wrapper and
// records (tx, ty) as the origin (used for bounds), and the runtime does not shift. See
// test/fixtures/clickgoto/FINDINGS.md, section "Task 2.3" (with its correction note). Also there: use the ShowFrameTag count,
// not the sprite frameCount attribute, as the real frame count.

/** Verified on FFDec 26.4.0: the sample dump has _xmlExportMajor="4" (structure.xml line 5). */
export const SUPPORTED_XML_MAJOR = 4;

export const FFDEC_XML = {
  root: {
    /** Verified on FFDec 26.4.0 (line 5): root element name. */
    element: 'swf',
    /** Verified on FFDec 26.4.0 (line 5): root attribute. */
    exportMajor: '_xmlExportMajor',
    /** Verified on FFDec 26.4.0 (line 5): root attribute. */
    exportMinor: '_xmlExportMinor',
    /** Verified on FFDec 26.4.0 (line 5): root attribute, plain decimal string ("24.0"), not fixed-point. */
    frameRate: 'frameRate',
    /** Verified on FFDec 26.4.0 (line 5): root attribute, root timeline frame count ("3"). */
    frameCount: 'frameCount',
    /** Verified on FFDec 26.4.0 (line 6): CHILD element of root (not an attribute), holds the stage RECT. */
    displayRect: 'displayRect',
    /** Verified on FFDec 26.4.0 (line 6): attributes of displayRect, integer twips. Width px = (Xmax - Xmin) / 20. */
    rectXmin: 'Xmin',
    /** Verified on FFDec 26.4.0 (line 6). */
    rectXmax: 'Xmax',
    /** Verified on FFDec 26.4.0 (line 6). */
    rectYmin: 'Ymin',
    /** Verified on FFDec 26.4.0 (line 6). */
    rectYmax: 'Ymax',
    /** Verified on FFDec 26.4.0 (line 7): container element holding the root tag list. */
    tags: 'tags',
  },

  item: {
    /** Verified on FFDec 26.4.0 (lines 8-9, 81): every tag is an <item> whose `type` attribute names the tag class. */
    element: 'item',
    /** Verified on FFDec 26.4.0 (line 8). */
    kindAttr: 'type',
  },

  fileAttributes: {
    /** Verified on FFDec 26.4.0 (line 8). */
    tag: 'FileAttributesTag',
    /** Verified on FFDec 26.4.0 (line 8): attribute value "true" for an AS3 SWF. */
    as3Flag: 'actionScript3',
  },

  background: {
    /** Verified on FFDec 26.4.0 (line 9). */
    tag: 'SetBackgroundColorTag',
    /** Verified on FFDec 26.4.0 (line 10): child element, type="RGB". */
    colorChild: 'backgroundColor',
    /** Verified on FFDec 26.4.0 (line 10): integer attributes 0..255. */
    red: 'red',
    /** Verified on FFDec 26.4.0 (line 10). */
    green: 'green',
    /** Verified on FFDec 26.4.0 (line 10). */
    blue: 'blue',
  },

  shape: {
    /** Verified on FFDec 26.4.0 (line 23): the only shape definition tag present in the sample. */
    defineShape4: 'DefineShape4Tag',
    /** Verified on FFDec 26.4.0 (breadth design section 7: observed in `3_joystick`). */
    defineShape: 'DefineShapeTag',
    /** Verified on FFDec 26.4.0 (breadth design section 7: observed in `3_joystick`). */
    defineShape2: 'DefineShape2Tag',
    /** Verified on FFDec 26.4.0 (breadth design section 7: observed in `3_joystick`). */
    defineShape3: 'DefineShape3Tag',
    /** Verified on FFDec 26.4.0 (line 23) for DefineShape4Tag and (breadth design section 7, `3_joystick`) for DefineShapeTag, DefineShape2Tag and DefineShape3Tag: the id attribute is `shapeId`. */
    idAttr: 'shapeId',
    /** Verified on FFDec 26.4.0 (line 25): child element, RECT in twips (Xmin/Xmax/Ymin/Ymax). */
    shapeBounds: 'shapeBounds',
  },

  morph: {
    /** UNVERIFIED (not in sample; FFDec class name). */
    defineMorphShape: 'DefineMorphShapeTag',
    /** Verified on FFDec 26.4.0 (breadth design section 7: observed in `click_block`). */
    defineMorphShape2: 'DefineMorphShape2Tag',
    /** Verified on FFDec 26.4.0 for DefineMorphShape2Tag (breadth design section 7, `click_block`). UNVERIFIED for DefineMorphShapeTag. */
    idAttr: 'characterId',
  },

  /** Static text definitions: ids go to `staticTextIds`. */
  staticText: {
    /** Verified on FFDec 26.4.0 (breadth design section 7: observed in `static_text`). */
    defineText: 'DefineTextTag',
    /** UNVERIFIED (not observed; FFDec class name). */
    defineText2: 'DefineText2Tag',
    /** Verified on FFDec 26.4.0 (breadth design section 7, `static_text`) for DefineTextTag. UNVERIFIED for DefineText2Tag. Note the capital D: `characterID`. */
    idAttr: 'characterID',
  },

  /** Bitmap definitions (DefineBits*): ids go to `bitmapIds`; never placed directly. */
  bitmap: {
    /** Verified on FFDec 26.4.0 (breadth design section 7: observed in `bitmapbuttons`, `acid-color-0`, `click_block`). */
    defineBits: 'DefineBitsTag',
    /** Verified on FFDec 26.4.0 (breadth design section 7). */
    defineBitsJpeg3: 'DefineBitsJPEG3Tag',
    /** Verified on FFDec 26.4.0 (breadth design section 7). */
    defineBitsLossless: 'DefineBitsLosslessTag',
    /** Verified on FFDec 26.4.0 (breadth design section 7). */
    defineBitsLossless2: 'DefineBitsLossless2Tag',
    /** Verified on FFDec 26.4.0 (breadth design section 7): `characterID`, capital D. */
    idAttr: 'characterID',
  },

  /**
   * DefineBinaryData (real-games Requirement 9.6): the bytes of an embedded file, carried when a class is linked to it.
   * Verified on FFDec 26.4.0 (mario_crossover_3, the SWF inside the wrapper: 499 tags; tag 963, linked to
   * `com.smbc.level.LevelData_SmbXmlData`, has `binaryData` starting `3c4c4556454c44415441`, the text `<LEVELDATA`):
   * the id is the attribute `tag`, the bytes are the attribute `binaryData` as lower-case hex.
   */
  binaryData: {
    tag: 'DefineBinaryDataTag',
    idAttr: 'tag',
    dataAttr: 'binaryData',
  },

  /** Font definition tags (`DefineFont*Tag`): only their names are read (for text fields). Matched by prefix. */
  fontTagPrefix: 'DefineFont',

  /**
   * DefineEditText of a dynamic or input text field. Verified on FFDec 26.4.0 (dumps of three local files with 3, 21 and
   * more text fields): attributes of the item, a `bounds` RECT child and a `textColor` RGBA child; lengths in twips;
   * `initialText` only when `hasText` is true, HTML when `html` is true; `align` 0 left, 1 right, 2 center, 3 justify.
   * The one exception is `maxLength` (see there).
   */
  editText: {
    tag: 'DefineEditTextTag',
    idAttr: 'characterID',
    boundsChild: 'bounds',
    colorChild: 'textColor',
    hasText: 'hasText',
    initialText: 'initialText',
    html: 'html',
    hasFont: 'hasFont',
    fontId: 'fontId',
    fontHeight: 'fontHeight',
    hasTextColor: 'hasTextColor',
    hasLayout: 'hasLayout',
    align: 'align',
    leftMargin: 'leftMargin',
    rightMargin: 'rightMargin',
    indent: 'indent',
    leading: 'leading',
    variableName: 'variableName',
    readOnly: 'readOnly',
    multiline: 'multiline',
    wordWrap: 'wordWrap',
    password: 'password',
    noSelect: 'noSelect',
    border: 'border',
    hasMaxLength: 'hasMaxLength',
    // UNVERIFIED: name from the FFDec class; not observed with hasMaxLength true.
    maxLength: 'maxLength',
    /** On DefineFont2Tag and DefineFont3Tag items (verified on FFDec 26.4.0, same dumps). */
    fontIdAttr: 'fontId',
    fontNameAttr: 'fontName',
  },

  /** Tag name -> unsupported kind. */
  unsupportedKinds: {
    /** Verified on FFDec 26.4.0 (breadth design section 7: `click_block`), id attribute `characterID`. */ DefineEditTextTag: 'text',
    /** UNVERIFIED */ DefineSoundTag: 'sound',
    /** UNVERIFIED */ SoundStreamHeadTag: 'sound',
    /** UNVERIFIED */ SoundStreamHead2Tag: 'sound',
    /** Measured on a generated file (FFDec 26.4.0 -xml2swf then -swf2xml, test/support/buttonSwf.ts; robustness F3, U5, Open_Item O11), id attribute `buttonId`. */ DefineButtonTag: 'button',
    /** Verified on FFDec 26.4.0 (breadth design section 7: `bitmapbuttons`), id attribute `buttonId`. */ DefineButton2Tag: 'button',
    /** UNVERIFIED */ DefineVideoStreamTag: 'video',
  },

  /** Id attribute per unsupported tag; tags not listed use `characterID` (UNVERIFIED for the tags marked UNVERIFIED above). */
  unsupportedIdAttr: {
    DefineEditTextTag: 'characterID',
    DefineButtonTag: 'buttonId',
    DefineButton2Tag: 'buttonId',
  },
  /** Default id attribute for an unsupported tag with no entry in `unsupportedIdAttr` (UNVERIFIED for those tags). */
  unsupportedIdAttrDefault: 'characterID',
  /**
   * Button tags and records. DefineButton2Tag and BUTTONRECORD: verified on FFDec 26.4.0 (36 tags in a local wild
   * file). DefineButtonTag: measured on a generated file (test/support/buttonSwf.ts; Requirement 20.3, Open_Item O11).
   */
  button: {
    tagV1: 'DefineButtonTag',
    tagV2: 'DefineButton2Tag',
    idAttr: 'buttonId',
    trackAsMenu: 'trackAsMenu',
    actionBytes: 'actionBytes',
    /** DefineButton2Tag child list of AVM1 actions (measured with 20.1: <actions/> when empty). */
    actions: 'actions',
    characters: 'characters',
    record: 'BUTTONRECORD',
    stateUp: 'buttonStateUp',
    stateOver: 'buttonStateOver',
    stateDown: 'buttonStateDown',
    stateHit: 'buttonStateHitTest',
    characterId: 'characterId',
    placeDepth: 'placeDepth',
    hasBlendMode: 'buttonHasBlendMode',
    hasFilterList: 'buttonHasFilterList',
    placeMatrix: 'placeMatrix',
    colorTransform: 'colorTransform',
  },
  sprite: {
    /** Verified on FFDec 26.4.0 (line 79). */
    tag: 'DefineSpriteTag',
    /** Verified on FFDec 26.4.0 (line 79): the sprite id attribute is `spriteId` (not characterId). */
    idAttr: 'spriteId',
    /** Verified on FFDec 26.4.0 (line 79): declared sprite frame count attribute. */
    frameCountAttr: 'frameCount',
    /** Verified on FFDec 26.4.0 (line 80): child element holding the sprite's tags as <item>s. */
    subTags: 'subTags',
  },

  timeline: {
    /** Verified on FFDec 26.4.0 (line 84): ends a frame, both in sprites and at root. */
    showFrame: 'ShowFrameTag',
    /** Verified on FFDec 26.4.0 (tweendemo fixture structure.xml lines 1120, 1236, 1337): tag name; labels start, middle, gone. */
    frameLabel: 'FrameLabelTag',
    /** Verified on FFDec 26.4.0 (tweendemo fixture lines 1120, 1236, 1337): label name attribute. */
    frameLabelNameAttr: 'name',
    /**
     * Verified on FFDec 26.4.0 (lines 13-22): this tag exists, with <frameNums/> and <frameNames/> children
     * (empty in the sample). Whether labels appear there instead of FrameLabelTag is UNVERIFIED.
     */
    sceneAndLabelData: 'DefineSceneAndFrameLabelDataTag',
    /** Verified on FFDec 26.4.0 (spacer dump, lines 12-23): child list of <item>0-based frame index</item>. */
    sceneOffsets: 'sceneOffsets',
    /** Verified on FFDec 26.4.0 (spacer dump, lines 12-23): child list of <item>scene name</item>, same order as the offsets. */
    sceneNames: 'sceneNames',
  },

  place: {
    /** Verified on FFDec 26.4.0 (line 81). */
    placeObject2: 'PlaceObject2Tag',
    /** UNVERIFIED (not in sample; FFDec class name). */
    placeObject: 'PlaceObjectTag',
    /** Verified on FFDec 26.4.0 (Ruffle 4a8d396, visual/blend_modes/add and visual/cache_as_bitmap/contains_grown_filter): type="PlaceObject3Tag". */
    placeObject3: 'PlaceObject3Tag',
    /** Verified on FFDec 26.4.0 (line 81): attribute, present only when placeFlagHasCharacter is true. */
    characterId: 'characterId',
    /** Verified on FFDec 26.4.0 (line 81). */
    depth: 'depth',
    /** Verified on FFDec 26.4.0 (line 155): attribute, present only when placeFlagHasName is true. */
    name: 'name',
    /** Verified on FFDec 26.4.0 (line 85): "true" with characterId present means replace the character at the depth. */
    flagMove: 'placeFlagMove',
    /** Verified on FFDec 26.4.0 (line 81). */
    flagHasCharacter: 'placeFlagHasCharacter',
    /** Verified on FFDec 26.4.0 (line 81). */
    flagHasMatrix: 'placeFlagHasMatrix',
    /** Verified on FFDec 26.4.0 (line 81). */
    flagHasColorTransform: 'placeFlagHasColorTransform',
    /** Verified on FFDec 26.4.0 (line 81). */
    flagHasName: 'placeFlagHasName',
    /** Verified on FFDec 26.4.0 (line 81, and Ruffle 4a8d396 visual/simple_shapes/masks): the flag. */
    flagHasClipDepth: 'placeFlagHasClipDepth',
    /** Verified on FFDec 26.4.0 (Ruffle 4a8d396, visual/simple_shapes/masks, line 45: PlaceObject2Tag characterId=1 clipDepth=11 depth=1 ... placeFlagHasClipDepth=true; also from_shumway/3_joystick, clipDepth=33 depth=16). */
    clipDepth: 'clipDepth',
    /** Verified on FFDec 26.4.0 (line 81): flag on PlaceObject2Tag. Ratio is not used by the pipeline. */
    flagHasRatio: 'placeFlagHasRatio',
    /** Verified on FFDec 26.4.0 (Ruffle 4a8d396, visual/cache_as_bitmap/contains_grown_filter, PlaceObject3Tag in sprite 3: placeFlagHasFilterList="true"; "false" on placements without a filter). */
    flagHasFilterList: 'placeFlagHasFilterList',
    /** Verified on FFDec 26.4.0 (same placement): child element holding one <item type="GLOWFILTER"> per filter. */
    surfaceFilterList: 'surfaceFilterList',
    /** Verified on FFDec 26.4.0 (Ruffle 4a8d396, visual/blend_modes/add, PlaceObject3Tag line 1046: placeFlagHasBlendMode="true"). */
    flagHasBlendMode: 'placeFlagHasBlendMode',
    /** Verified on FFDec 26.4.0 (same placement): blendMode="8" (SWF blend mode number, 8 is add), present with the flag. */
    blendMode: 'blendMode',
  },

  remove: {
    /** Verified on FFDec 26.4.0 (tweendemo fixture line 1338, depth="10"; the only attribute besides forceWriteAsLong). */
    removeObject2: 'RemoveObject2Tag',
    /** UNVERIFIED (not in either fixture; FFDec class name). Fields assumed `characterId` and `depth`. */
    removeObject: 'RemoveObjectTag',
    /** Verified on FFDec 26.4.0 for RemoveObject2Tag (tweendemo fixture line 1338). UNVERIFIED for RemoveObjectTag. */
    depth: 'depth',
  },

  matrix: {
    /** Verified on FFDec 26.4.0 (line 82): child element of the placement, type="MATRIX". Absent when placeFlagHasMatrix is false (line 85). */
    element: 'matrix',
    /** Verified on FFDec 26.4.0 (line 156): integer twips (2870 = 143.5 px). Divide by 20. */
    translateX: 'translateX',
    /** Verified on FFDec 26.4.0 (line 156): integer twips (5400 = 270 px). */
    translateY: 'translateY',
    /** Verified on FFDec 26.4.0 (line 82): flag; when "false" the scale attributes are omitted (identity scale 1,1). */
    hasScale: 'hasScale',
    /** Verified on FFDec 26.4.0 (line 82): flag; when "false" the rotate/skew attributes are omitted (0,0). */
    hasRotate: 'hasRotate',
    /**
     * Verified on FFDec 26.4.0 (tweendemo fixture lines 1122 to 1333, e.g. 1122 scaleX="0.59999084", 1333 scaleX="-1.3999939"):
     * a PLAIN DECIMAL, used as is (no division). Omitted when hasScale is false (clickgoto fixture line 82).
     */
    scaleX: 'scaleX',
    /** Verified on FFDec 26.4.0 (tweendemo fixture line 1122, 1333): plain decimal, as scaleX. */
    scaleY: 'scaleY',
    /** Verified on FFDec 26.4.0 (tweendemo fixture lines 1122, 1127 rotateSkew0="0.04624939"): plain decimal, used as is. Omitted when hasRotate is false. */
    rotateSkew0: 'rotateSkew0',
    /** Verified on FFDec 26.4.0 (tweendemo fixture line 1127 rotateSkew1="-0.04624939"): plain decimal, as rotateSkew0. */
    rotateSkew1: 'rotateSkew1',
  },

  colorTransform: {
    /** Verified on FFDec 26.4.0 (tweendemo fixture line 1123, type="CXFORMWITHALPHA"): child element of the placement. */
    element: 'colorTransform',
    /** Verified on FFDec 26.4.0 (tweendemo fixture line 1123, "256"): integer in 1/256 units, divided by 256. */
    redMultTerm: 'redMultTerm',
    /** Verified on FFDec 26.4.0 (tweendemo fixture line 1123): as redMultTerm. */
    greenMultTerm: 'greenMultTerm',
    /** Verified on FFDec 26.4.0 (tweendemo fixture line 1123): as redMultTerm. */
    blueMultTerm: 'blueMultTerm',
    /** Verified on FFDec 26.4.0 (tweendemo fixture lines 1123 "256", 1128 "252", 1334 "77"): as redMultTerm. */
    alphaMultTerm: 'alphaMultTerm',
    /** Verified on FFDec 26.4.0 (`acid-color-2` swf2xml, redAddTerm="255", hasAddTerms="true"); not in the committed fixtures. */
    redAddTerm: 'redAddTerm',
    /** Verified on FFDec 26.4.0 (`acid-color-2` swf2xml, greenAddTerm="255"). */
    greenAddTerm: 'greenAddTerm',
    /** Verified on FFDec 26.4.0 (`acid-color-2` swf2xml, blueAddTerm="248"). */
    blueAddTerm: 'blueAddTerm',
    /** Verified on FFDec 26.4.0 (`acid-color-2` swf2xml, alphaAddTerm="0" on all three placements; a nonzero value was written by xml2swf and read back by the pipeline in sub-task 11.8). */
    alphaAddTerm: 'alphaAddTerm',
  },

  symbolClass: {
    /** Verified on FFDec 26.4.0 (line 1108). The csv export is the pipeline's source; this tag is the structure-dump cross-check. */
    tag: 'SymbolClassTag',
    /** Verified on FFDec 26.4.0 (line 1109): list of <item>ids</item>; id 0 is the root. */
    ids: 'tags',
    /** Verified on FFDec 26.4.0 (line 1114): list of <item>class names</item>, parallel to `tags`. */
    names: 'names',
  },
} as const;

// ---------------------------------------------------------------------------
// Dump header (Requirements 2.2, 2.6, 2.9, 2.10). Pure: no node:fs / child_process.
// ---------------------------------------------------------------------------

/** Stage and root-timeline facts read from the root element of the swf2xml dump. */
export interface SwfHeader {
  widthPx: number;
  heightPx: number;
  frameRate: number;
  frameCount: number;
}

export interface XmlVersion {
  major: number;
  minor: number;
}

const TWIPS_PER_PIXEL = 20;

function finiteNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw !== 'string' || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Reads the XML export version and the header values from the root element of a swf2xml dump.
 * Only the head of the document (up to the root tag list) is parsed.
 * @throws XmlVersionError when `_xmlExportMajor` is missing or unreadable.
 * @throws MissingHeaderValueError naming each of frameRate, frameCount, stageRect that is missing or not finite.
 */
export function readDumpHeader(xmlText: string): { xmlVersion: XmlVersion; header: SwfHeader } {
  const r = FFDEC_XML.root;
  const tagsAt = xmlText.indexOf(`<${r.tags}`);
  const head = tagsAt >= 0 ? `${xmlText.slice(0, tagsAt)}</${r.element}>` : xmlText;
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseAttributeValue: false });
  let root: Record<string, unknown> | undefined;
  try {
    const parsed = parser.parse(head) as Record<string, unknown>;
    root = parsed[r.element] as Record<string, unknown> | undefined;
  } catch {
    root = undefined;
  }
  const attr = (name: string): unknown => (root && typeof root === 'object' ? root[`@_${name}`] : undefined);

  const major = finiteNumber(attr(r.exportMajor));
  if (major === undefined) throw new XmlVersionError('missing', String(SUPPORTED_XML_MAJOR));
  const minor = finiteNumber(attr(r.exportMinor)) ?? 0;

  const missing: string[] = [];
  const frameRate = finiteNumber(attr(r.frameRate));
  if (frameRate === undefined) missing.push('frameRate');
  const frameCount = finiteNumber(attr(r.frameCount));
  if (frameCount === undefined) missing.push('frameCount');

  const rect = root && typeof root === 'object' ? (root[r.displayRect] as Record<string, unknown> | undefined) : undefined;
  const get = (name: string): number | undefined =>
    rect && typeof rect === 'object' ? finiteNumber(rect[`@_${name}`]) : undefined;
  const xMin = get(r.rectXmin);
  const xMax = get(r.rectXmax);
  const yMin = get(r.rectYmin);
  const yMax = get(r.rectYmax);
  if (xMin === undefined || xMax === undefined || yMin === undefined || yMax === undefined) {
    missing.push('stageRect');
  }

  if (missing.length > 0) throw new MissingHeaderValueError(missing);

  return {
    xmlVersion: { major, minor },
    header: {
      widthPx: ((xMax as number) - (xMin as number)) / TWIPS_PER_PIXEL,
      heightPx: ((yMax as number) - (yMin as number)) / TWIPS_PER_PIXEL,
      frameRate: frameRate as number,
      frameCount: frameCount as number,
    },
  };
}

/** Throws `XmlVersionError(found, supported)` when the major version is not `SUPPORTED_XML_MAJOR`. */
export function checkXmlVersion(version: XmlVersion): void {
  if (version.major !== SUPPORTED_XML_MAJOR) {
    throw new XmlVersionError(`${version.major}.${version.minor}`, String(SUPPORTED_XML_MAJOR));
  }
}

/** True when the head of the dump holds a FileAttributesTag item with the ActionScript 3 flag set to true. */
export function isAs3Dump(xmlHead: string): boolean {
  const f = FFDEC_XML.fileAttributes;
  const item = new RegExp(`<${FFDEC_XML.item.element}\\b[^>]*\\b${FFDEC_XML.item.kindAttr}="${f.tag}"[^>]*>`).exec(xmlHead);
  if (!item) return false;
  return new RegExp(`\\b${f.as3Flag}="true"`).test(item[0]);
}

// ---------------------------------------------------------------------------
// Structure parsing (Requirements 3.7, 4.3, 4.4, 4.9). Pure.
// ---------------------------------------------------------------------------

type PNode = Record<string, unknown>;

const ATTR = ':@';
const PREFIX = '@_';

function attrsOf(node: PNode): Record<string, string> {
  const a = node[ATTR];
  return a && typeof a === 'object' ? (a as Record<string, string>) : {};
}
function childrenOf(node: PNode, tag: string): PNode[] {
  const c = node[tag];
  return Array.isArray(c) ? (c as PNode[]) : [];
}
/** Element name of a preserveOrder node (the single key other than the attribute bag). */
function nameOf(node: PNode): string | undefined {
  return Object.keys(node).find((k) => k !== ATTR && k !== '#text');
}
function findChild(node: PNode, tag: string, childName: string): { attrs: Record<string, string>; node: PNode } | undefined {
  for (const ch of childrenOf(node, tag)) {
    if (nameOf(ch) === childName) return { attrs: attrsOf(ch), node: ch };
  }
  return undefined;
}
const attrNum = (a: Record<string, string>, key: string): number | undefined => finiteNumber(a[`${PREFIX}${key}`]);
const attrStr = (a: Record<string, string>, key: string): string | undefined => a[`${PREFIX}${key}`];
const attrBool = (a: Record<string, string>, key: string): boolean => attrStr(a, key) === 'true';

const CXFORM_UNIT = 256;

function parseMatrix(attrs: Record<string, string>): MatrixModel {
  const m = FFDEC_XML.matrix;
  const hasScale = attrBool(attrs, m.hasScale);
  const hasRotate = attrBool(attrs, m.hasRotate);
  return {
    a: hasScale ? (attrNum(attrs, m.scaleX) ?? 1) : 1,
    b: hasRotate ? (attrNum(attrs, m.rotateSkew0) ?? 0) : 0,
    c: hasRotate ? (attrNum(attrs, m.rotateSkew1) ?? 0) : 0,
    d: hasScale ? (attrNum(attrs, m.scaleY) ?? 1) : 1,
    txTwips: attrNum(attrs, m.translateX) ?? 0,
    tyTwips: attrNum(attrs, m.translateY) ?? 0,
  };
}

function parseColorTransform(attrs: Record<string, string>): ColorTransformModel {
  const c = FFDEC_XML.colorTransform;
  const mul = (k: string): number => (attrNum(attrs, k) ?? CXFORM_UNIT) / CXFORM_UNIT;
  const add = (k: string): number => attrNum(attrs, k) ?? 0;
  return {
    mul: [mul(c.redMultTerm), mul(c.greenMultTerm), mul(c.blueMultTerm), mul(c.alphaMultTerm)],
    add: [add(c.redAddTerm), add(c.greenAddTerm), add(c.blueAddTerm), add(c.alphaAddTerm)],
  };
}

interface ParseCtx {
  unsupported: UnsupportedObservation[];
}

const KNOWN_PLACE_TAGS: ReadonlySet<string> = new Set([
  FFDEC_XML.place.placeObject,
  FFDEC_XML.place.placeObject2,
  FFDEC_XML.place.placeObject3,
]);

function parsePlace(item: PNode, kind: string, ctx: ParseCtx): TimelineOp | undefined {
  const p = FFDEC_XML.place;
  const attrs = attrsOf(item);
  const depth = attrNum(attrs, p.depth);
  if (!KNOWN_PLACE_TAGS.has(kind) || depth === undefined) {
    ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    return undefined;
  }
  const op: Extract<TimelineOp, { kind: 'place' }> = {
    kind: 'place',
    depth,
    move: attrBool(attrs, p.flagMove),
  };
  const characterId = attrNum(attrs, p.characterId);
  if (characterId !== undefined) op.characterId = characterId;
  const matrix = findChild(item, FFDEC_XML.item.element, FFDEC_XML.matrix.element);
  if (matrix) op.matrix = parseMatrix(matrix.attrs);
  const ct = findChild(item, FFDEC_XML.item.element, FFDEC_XML.colorTransform.element);
  if (ct) op.colorTransform = parseColorTransform(ct.attrs);
  const name = attrStr(attrs, p.name);
  if (name !== undefined) op.name = name;
  if (attrBool(attrs, p.flagHasClipDepth)) {
    const cd = attrNum(attrs, p.clipDepth);
    if (cd !== undefined) op.clipDepth = cd;
  }
  if (attrBool(attrs, p.flagHasFilterList)) op.hasFilters = true;
  // Blend mode 0 and 1 are normal and drawn exactly; an absent value counts as normal (Requirement 13.3).
  if (attrBool(attrs, p.flagHasBlendMode)) {
    const mode = attrNum(attrs, p.blendMode);
    if (mode !== undefined && mode !== 0 && mode !== 1) op.hasBlendMode = true;
    // SWF blend modes 2 to 14 are Flash's named modes; 0, 1, an absent value and any other number are drawn as normal.
    op.blendMode = mode !== undefined && Number.isInteger(mode) && mode >= 2 && mode <= 14 ? BLEND_MODE_NAMES[mode - 2] : 'normal';
  }
  return op;
}

const REMOVE_TAGS: ReadonlySet<string> = new Set([FFDEC_XML.remove.removeObject, FFDEC_XML.remove.removeObject2]);
const SHAPE_TAGS: ReadonlySet<string> = new Set([
  FFDEC_XML.shape.defineShape,
  FFDEC_XML.shape.defineShape2,
  FFDEC_XML.shape.defineShape3,
  FFDEC_XML.shape.defineShape4,
]);
const MORPH_TAGS: ReadonlySet<string> = new Set([FFDEC_XML.morph.defineMorphShape, FFDEC_XML.morph.defineMorphShape2]);
const STATIC_TEXT_TAGS: ReadonlySet<string> = new Set([FFDEC_XML.staticText.defineText, FFDEC_XML.staticText.defineText2]);
const BITMAP_TAGS: ReadonlySet<string> = new Set([
  FFDEC_XML.bitmap.defineBits,
  FFDEC_XML.bitmap.defineBitsJpeg3,
  FFDEC_XML.bitmap.defineBitsLossless,
  FFDEC_XML.bitmap.defineBitsLossless2,
]);
const IGNORED_DEFINE_TAGS: ReadonlySet<string> = new Set([FFDEC_XML.timeline.sceneAndLabelData]);

function readTimelineOp(item: PNode, kind: string, ctx: ParseCtx): TimelineOp | undefined {
  const attrs = attrsOf(item);
  if (kind === FFDEC_XML.timeline.showFrame) return { kind: 'showFrame' };
  if (kind === FFDEC_XML.timeline.frameLabel) {
    const name = attrStr(attrs, FFDEC_XML.timeline.frameLabelNameAttr);
    return name === undefined ? undefined : { kind: 'label', name };
  }
  if (REMOVE_TAGS.has(kind)) {
    const depth = attrNum(attrs, FFDEC_XML.remove.depth);
    if (depth === undefined) {
      ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
      return undefined;
    }
    const op: Extract<TimelineOp, { kind: 'remove' }> = { kind: 'remove', depth };
    const cid = attrNum(attrs, FFDEC_XML.place.characterId);
    if (cid !== undefined) op.characterId = cid;
    return op;
  }
  if (kind.startsWith('PlaceObject')) return parsePlace(item, kind, ctx);
  return undefined;
}

/**
 * Parses the structure dump: background, root timeline, sprites, shape ids and unsupported observations.
 * Matrix translations stay in twips. Root `declaredFrameCount` comes from the root header; a sprite's from its
 * frame count attribute.
 */
export function parseStructure(xmlText: string): {
  background: { r: number; g: number; b: number } | null;
  root: TimelineModel;
  sprites: SpriteModel[];
  declaredShapeIds: number[];
  morphShapeIds: number[];
  staticTextIds: number[];
  bitmapIds: number[];
  /** DefineBinaryData tags: id and the bytes as hex, in tag order. */
  binaryData: Array<{ id: number; hex: string }>;
  /** DefineButton and DefineButton2 tags with a characters list. */
  buttons: ButtonModel[];
  /** DefineEditText tags that are not static (dynamic and input text fields). */
  editTexts: EditTextModel[];
  /** From DefineSceneAndFrameLabelData; empty when the tag is absent. firstFrame is 1-based. */
  scenes: Array<{ name: string; firstFrame: number }>;
  /** (id, name) pairs of the SymbolClassTag items in tag order, names exactly as dumped; empty when the tag is absent. */
  symbolClassPairs: Array<{ id: number; className: string }>;
  unsupported: UnsupportedObservation[];
} {
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: PREFIX,
    parseAttributeValue: false,
    parseTagValue: false,
  });
  const doc = parser.parse(xmlText) as PNode[];
  const swf = doc.find((n) => nameOf(n) === FFDEC_XML.root.element);
  const ctx: ParseCtx = { unsupported: [] };
  const out = {
    background: null as { r: number; g: number; b: number } | null,
    root: { declaredFrameCount: null as number | null, ops: [] as TimelineOp[] },
    sprites: [] as SpriteModel[],
    declaredShapeIds: [] as number[],
    morphShapeIds: [] as number[],
    staticTextIds: [] as number[],
    bitmapIds: [] as number[],
    binaryData: [] as Array<{ id: number; hex: string }>,
    buttons: [] as ButtonModel[],
    editTexts: [] as EditTextModel[],
    scenes: [] as Array<{ name: string; firstFrame: number }>,
    symbolClassPairs: [] as Array<{ id: number; className: string }>,
    unsupported: ctx.unsupported,
  };
  if (!swf) return out;
  out.root.declaredFrameCount = attrNum(attrsOf(swf), FFDEC_XML.root.frameCount) ?? null;

  const tagsNode = childrenOf(swf, FFDEC_XML.root.element).find((n) => nameOf(n) === FFDEC_XML.root.tags);
  const items = tagsNode ? childrenOf(tagsNode, FFDEC_XML.root.tags) : [];
  const fontNames = new Map<number, string>();
  for (const item of items) {
    if (nameOf(item) !== FFDEC_XML.item.element) continue;
    const attrs = attrsOf(item);
    const kind = attrStr(attrs, FFDEC_XML.item.kindAttr);
    if (kind === undefined) continue;

    if (kind === FFDEC_XML.background.tag) {
      const c = findChild(item, FFDEC_XML.item.element, FFDEC_XML.background.colorChild);
      if (c) {
        out.background = {
          r: attrNum(c.attrs, FFDEC_XML.background.red) ?? 0,
          g: attrNum(c.attrs, FFDEC_XML.background.green) ?? 0,
          b: attrNum(c.attrs, FFDEC_XML.background.blue) ?? 0,
        };
      }
    } else if (kind === FFDEC_XML.sprite.tag) {
      const id = attrNum(attrs, FFDEC_XML.sprite.idAttr);
      if (id === undefined) {
        ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
        continue;
      }
      const sub = findChild(item, FFDEC_XML.item.element, FFDEC_XML.sprite.subTags);
      const subItems = sub ? childrenOf(sub.node, FFDEC_XML.sprite.subTags) : [];
      out.sprites.push({
        id,
        declaredFrameCount: attrNum(attrs, FFDEC_XML.sprite.frameCountAttr) ?? null,
        ops: collectOps(subItems, ctx),
      });
    } else if (SHAPE_TAGS.has(kind)) {
      const id = attrNum(attrs, FFDEC_XML.shape.idAttr);
      if (id !== undefined) out.declaredShapeIds.push(id);
      else ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    } else if (MORPH_TAGS.has(kind)) {
      const id = attrNum(attrs, FFDEC_XML.morph.idAttr);
      if (id !== undefined) out.morphShapeIds.push(id);
      ctx.unsupported.push(id !== undefined ? { kind: 'morph-shape', tagName: kind, characterId: id } : { kind: 'morph-shape', tagName: kind });
    } else if (kind === 'DefineEditTextTag' && attrBool(attrs, 'wasStatic') && attrBool(attrs, 'readOnly')) {
      // Static edit text (as3-coverage D12, F7): FFDec exports its glyph SVG like DefineTextTag.
      const id = attrNum(attrs, FFDEC_XML.staticText.idAttr);
      if (id !== undefined) out.staticTextIds.push(id);
      else ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    } else if (kind === FFDEC_XML.editText.tag) {
      // Dynamic or input text (static edit text is the branch above): a text field symbol.
      const field = readEditText(item);
      if (field !== undefined) out.editTexts.push(field);
      else ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    } else if (kind.startsWith(FFDEC_XML.fontTagPrefix)) {
      const id = attrNum(attrs, FFDEC_XML.editText.fontIdAttr);
      const name = attrStr(attrs, FFDEC_XML.editText.fontNameAttr);
      if (id !== undefined && name !== undefined) fontNames.set(id, cleanFontName(name));
    } else if (kind === FFDEC_XML.button.tagV1 || kind === FFDEC_XML.button.tagV2) {
      // A button with a characters list is delivered as a button symbol; without one it stays an unsupported button.
      const button = readButton(item, kind);
      if (button) out.buttons.push(button);
      else {
        const id = attrNum(attrs, FFDEC_XML.button.idAttr);
        ctx.unsupported.push(id !== undefined ? { kind: 'button', tagName: kind, characterId: id } : { kind: 'button', tagName: kind });
      }
    } else if (kind in FFDEC_XML.unsupportedKinds) {
      const k = FFDEC_XML.unsupportedKinds[kind as keyof typeof FFDEC_XML.unsupportedKinds] as UnsupportedKind;
      const idAttr =
        (FFDEC_XML.unsupportedIdAttr as Record<string, string>)[kind] ?? FFDEC_XML.unsupportedIdAttrDefault;
      const id = attrNum(attrs, idAttr);
      const obs: UnsupportedObservation = { kind: k, tagName: kind };
      if (id !== undefined) obs.characterId = id;
      if (kind === 'DefineEditTextTag') obs.message = 'dynamic text (DefineEditText) is not rendered';
      ctx.unsupported.push(obs);
    } else if (STATIC_TEXT_TAGS.has(kind)) {
      const id = attrNum(attrs, FFDEC_XML.staticText.idAttr);
      if (id !== undefined) out.staticTextIds.push(id);
      else ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    } else if (kind === FFDEC_XML.binaryData.tag) {
      const id = attrNum(attrs, FFDEC_XML.binaryData.idAttr);
      const hex = attrs[`${PREFIX}${FFDEC_XML.binaryData.dataAttr}`];
      if (id !== undefined && typeof hex === 'string' && /^(?:[0-9a-fA-F]{2})*$/.test(hex)) out.binaryData.push({ id, hex: hex.toLowerCase() });
      else ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    } else if (BITMAP_TAGS.has(kind)) {
      const id = attrNum(attrs, FFDEC_XML.bitmap.idAttr);
      if (id !== undefined) out.bitmapIds.push(id);
      else ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    } else if (kind === FFDEC_XML.timeline.sceneAndLabelData) {
      out.scenes = readScenes(item);
    } else if (kind === FFDEC_XML.symbolClass.tag) {
      const ids = itemTexts(item, FFDEC_XML.symbolClass.ids);
      const names = itemTexts(item, FFDEC_XML.symbolClass.names);
      for (let i = 0; i < Math.min(ids.length, names.length); i++) {
        const id = Number(ids[i]);
        if (Number.isSafeInteger(id) && id >= 0) out.symbolClassPairs.push({ id, className: names[i] });
      }
    } else if (IGNORED_DEFINE_TAGS.has(kind) || kind.startsWith(FFDEC_XML.fontTagPrefix)) {
      // known, nothing to read
    } else if (kind.startsWith('Define')) {
      ctx.unsupported.push({ kind: 'other-tag', tagName: kind });
    } else {
      const op = readTimelineOp(item, kind, ctx);
      if (op) out.root.ops.push(op);
    }
  }
  for (const f of out.editTexts) {
    const fontId = (f as EditTextModel & { fontId?: number }).fontId;
    delete (f as EditTextModel & { fontId?: number }).fontId;
    if (fontId !== undefined) f.font = fontNames.get(fontId) ?? '';
  }
  return out;
}

/** A DefineFont name as dumped: FFDec writes the terminating NUL as the six characters \u0000. */
function cleanFontName(name: string): string {
  return name.replace(/(\\u0000|\u0000)+$/, '').trim();
}

const HTML_ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };

/**
 * Plain text of an HTML text field, as Flash's `text` reads it: tags removed, entities decoded, and a paragraph end or
 * <br> as "\r" (the last paragraph has none).
 */
export function htmlToPlainText(html: string): string {
  const text = html
    .replace(/<br\s*\/?>/gi, '\r')
    .replace(/<\/p\s*>/gi, '\r')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
      return HTML_ENTITIES[e.toLowerCase()] ?? m;
    });
  return text.endsWith('\r') ? text.slice(0, -1) : text;
}

const ALIGNS: readonly EditTextModel['align'][] = ['left', 'right', 'center', 'justify'];

/** One DefineEditTextTag item that is not static, or undefined without an id. Lengths are turned from twips to px. */
function readEditText(item: PNode): (EditTextModel & { fontId?: number }) | undefined {
  const a = attrsOf(item);
  const e = FFDEC_XML.editText;
  const id = attrNum(a, e.idAttr);
  if (id === undefined) return undefined;
  const px = (key: string, dflt = 0): number => (attrNum(a, key) ?? dflt * 20) / 20;
  const b = findChild(item, FFDEC_XML.item.element, e.boundsChild);
  const bn = (key: string): number => (b === undefined ? 0 : (attrNum(b.attrs, key) ?? 0) / 20);
  const c = attrBool(a, e.hasTextColor) ? findChild(item, FFDEC_XML.item.element, e.colorChild) : undefined;
  const ch = (key: string, dflt: number): number => (c === undefined ? dflt : (attrNum(c.attrs, key) ?? dflt));
  const html = attrBool(a, e.html);
  const raw = attrBool(a, e.hasText) ? (attrStr(a, e.initialText) ?? '') : '';
  const field: EditTextModel & { fontId?: number } = {
    id,
    bounds: { xMin: bn('Xmin'), yMin: bn('Ymin'), xMax: bn('Xmax'), yMax: bn('Ymax') },
    text: html ? htmlToPlainText(raw) : raw,
    html,
    size: attrBool(a, e.hasFont) ? px(e.fontHeight, 12) : 12,
    color: (ch('red', 0) << 16) | (ch('green', 0) << 8) | ch('blue', 0),
    alpha: ch('alpha', 255) / 255,
    align: attrBool(a, e.hasLayout) ? (ALIGNS[attrNum(a, e.align) ?? 0] ?? 'left') : 'left',
    variable: attrStr(a, e.variableName) ?? '',
    readOnly: attrBool(a, e.readOnly),
    multiline: attrBool(a, e.multiline),
    wordWrap: attrBool(a, e.wordWrap),
    password: attrBool(a, e.password),
    selectable: !attrBool(a, e.noSelect),
    border: attrBool(a, e.border),
    font: '',
    leftMargin: px(e.leftMargin),
    rightMargin: px(e.rightMargin),
    indent: px(e.indent),
    leading: px(e.leading),
  };
  if (attrBool(a, e.hasMaxLength)) {
    const max = attrNum(a, e.maxLength);
    if (max !== undefined) field.maxLength = max;
  }
  const fontId = attrBool(a, e.hasFont) ? attrNum(a, e.fontId) : undefined;
  if (fontId !== undefined) field.fontId = fontId;
  return field;
}

/** One DefineButtonTag or DefineButton2Tag item, or undefined when it has no id or no characters list. */
function readButton(item: PNode, kind: string): ButtonModel | undefined {
  const b = FFDEC_XML.button;
  const attrs = attrsOf(item);
  const id = attrNum(attrs, b.idAttr);
  const chars = findChild(item, FFDEC_XML.item.element, b.characters);
  if (id === undefined || !chars) return undefined;
  const records: ButtonRecordModel[] = [];
  for (const rec of childrenOf(chars.node, b.characters)) {
    if (nameOf(rec) !== FFDEC_XML.item.element) continue;
    const ra = attrsOf(rec);
    if (attrStr(ra, FFDEC_XML.item.kindAttr) !== b.record) continue;
    const characterId = attrNum(ra, b.characterId);
    const depth = attrNum(ra, b.placeDepth);
    if (characterId === undefined || depth === undefined) continue;
    const r: ButtonRecordModel = {
      up: attrBool(ra, b.stateUp),
      over: attrBool(ra, b.stateOver),
      down: attrBool(ra, b.stateDown),
      hit: attrBool(ra, b.stateHit),
      characterId,
      depth,
      hasBlendMode: attrBool(ra, b.hasBlendMode),
      hasFilterList: attrBool(ra, b.hasFilterList),
    };
    const matrix = findChild(rec, FFDEC_XML.item.element, b.placeMatrix);
    if (matrix) r.matrix = parseMatrix(matrix.attrs);
    const ct = findChild(rec, FFDEC_XML.item.element, b.colorTransform);
    if (ct) r.colorTransform = parseColorTransform(ct.attrs);
    records.push(r);
  }
  let hasActions: boolean;
  if (kind === b.tagV1) {
    hasActions = (attrStr(attrs, b.actionBytes) ?? '') !== '';
  } else {
    const actions = findChild(item, FFDEC_XML.item.element, b.actions);
    hasActions = actions !== undefined && childrenOf(actions.node, b.actions).some((n) => nameOf(n) === FFDEC_XML.item.element);
  }
  return { id, trackAsMenu: kind === b.tagV2 && attrBool(attrs, b.trackAsMenu), hasActions, records };
}

function itemTexts(item: PNode, listName: string): string[] {
  const list = childrenOf(item, FFDEC_XML.item.element).find((n) => nameOf(n) === listName);
  if (!list) return [];
  const out: string[] = [];
  for (const it of childrenOf(list, listName)) {
    if (nameOf(it) !== FFDEC_XML.item.element) continue;
    const t = childrenOf(it, FFDEC_XML.item.element).find((n) => '#text' in n);
    out.push(t ? String(t['#text']) : '');
  }
  return out;
}
/** Scenes of a DefineSceneAndFrameLabelData item: 0-based offsets become 1-based first frames, sorted ascending. */
function readScenes(item: PNode): Array<{ name: string; firstFrame: number }> {
  const offsets = itemTexts(item, FFDEC_XML.timeline.sceneOffsets);
  const names = itemTexts(item, FFDEC_XML.timeline.sceneNames);
  const scenes: Array<{ name: string; firstFrame: number }> = [];
  offsets.forEach((o, i) => {
    const n = Number(o);
    if (o.trim() !== '' && Number.isInteger(n) && n >= 0) scenes.push({ name: names[i] ?? '', firstFrame: n + 1 });
  });
  return scenes.sort((a, b) => a.firstFrame - b.firstFrame);
}
function collectOps(items: PNode[], ctx: ParseCtx): TimelineOp[] {
  const ops: TimelineOp[] = [];
  for (const item of items) {
    if (nameOf(item) !== FFDEC_XML.item.element) continue;
    const kind = attrStr(attrsOf(item), FFDEC_XML.item.kindAttr);
    if (kind === undefined) continue;
    const op = readTimelineOp(item, kind, ctx);
    if (op) ops.push(op);
  }
  return ops;
}