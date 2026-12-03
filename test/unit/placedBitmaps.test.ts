// A directly placed bitmap (real-games Requirement 9.7, design D41): a DefineBits character that a placement refers to
// is kept as a Scene_JSON bitmap symbol (formatVersion 5) when FFDec exported its image; otherwise the placement is
// dropped as before (breadth Requirement 9.6). Fixture_Classes only (shape of mario_crossover_3 sprite 128: a
// PlaceObject3 of bitmap character 127 at scale 2).
import { describe, expect, it } from 'vitest';
import { convertModel } from '../../src/convert/convertModel';
import { imageSize } from '../../src/convert/imageSize';
import type { TagsModel, TimelineOp } from '../../src/convert/model';
import { serialiseScene } from '../../src/convert/sceneJson';
import { parseScene, validateScene } from '../../template/runtime/scene';
import type { SceneJson, SpriteSymbol } from '../../template/runtime/scene';

const svg = '<svg><g transform="matrix(1,0,0,1,0,0)"><path d="M0 0"/></g></svg>';
const placeAt = (depth: number, characterId: number, matrix?: { a: number; b: number; c: number; d: number; txTwips: number; tyTwips: number }): TimelineOp =>
  ({ kind: 'place', depth, characterId, move: false, ...(matrix === undefined ? {} : { matrix }) }) as TimelineOp;
const modelWith = (extra: Partial<TagsModel>): TagsModel => ({
  xmlVersion: { major: 4, minor: 2 },
  header: { widthPx: 100, heightPx: 100, frameRate: 12, frameCount: 1 },
  background: null,
  root: { declaredFrameCount: 1, ops: [placeAt(1, 128), { kind: 'showFrame' }] },
  sprites: [{ id: 128, declaredFrameCount: 1, ops: [placeAt(1, 127, { a: 2, b: 0, c: 0, d: 2, txTwips: 0, tyTwips: 0 }), placeAt(2, 1), { kind: 'showFrame' }] }],
  declaredShapeIds: [1],
  morphShapeIds: [],
  staticTextIds: [],
  bitmapIds: [127],
  shapeAssets: [{ id: 1, svg, origin: { x: 0, y: 0 } }],
  textAssets: [],
  symbolClasses: [],
  classSources: [],
  unsupported: [],
  ...extra,
}) as TagsModel;

describe('directly placed bitmaps', () => {
  it('keep the placement and its matrix, with a bitmap symbol, when the image was exported', () => {
    const r = convertModel(modelWith({ bitmapImages: [{ id: 127, file: '127.png', ext: 'png', width: 452, height: 133 }] }));
    expect(r.scene.formatVersion).toBe(5);
    expect(r.scene.symbols['127']).toEqual({ type: 'bitmap', image: 'images/127.png', width: 452, height: 133 });
    const frame = (r.scene.symbols['128'] as SpriteSymbol).frames[0];
    expect(frame.map((e) => [e.depth, e.symbolId])).toEqual([[1, 127], [2, 1]]);
    expect(frame[0].matrix).toEqual([2, 0, 0, 2, 0, 0]);
    expect(r.unsupported.filter((u) => u.kind === 'bitmap-fill')).toEqual([]);
    expect(r.bitmapSymbolImages).toEqual([{ id: 127, file: '127.png', ext: 'png' }]);
    const text = serialiseScene(r.scene);
    expect(JSON.parse(text).formatVersion).toBe(5);
    expect(parseScene(text).symbols['127']).toEqual({ type: 'bitmap', image: 'images/127.png', width: 452, height: 133 });
  });

  it('drop the placement with the bitmap-fill limit when no image was exported, as before', () => {
    const r = convertModel(modelWith({}));
    expect(r.scene.formatVersion).toBe(3);
    expect(r.scene.symbols['127']).toBeUndefined();
    expect((r.scene.symbols['128'] as SpriteSymbol).frames[0].map((e) => e.symbolId)).toEqual([1]);
    expect(r.unsupported.find((u) => u.kind === 'bitmap-fill')?.message).toContain('DefineBits character placed directly');
  });

  it('add no symbol for a bitmap no placement refers to', () => {
    const m = modelWith({ bitmapIds: [127, 300], bitmapImages: [{ id: 127, file: '127_x.Y.png', ext: 'png', width: 2, height: 3 }] });
    const r = convertModel(m);
    expect(r.scene.symbols['300']).toBeUndefined();
    expect(r.scene.symbols['127']).toEqual({ type: 'bitmap', image: 'images/127.png', width: 2, height: 3 });
  });
});

describe('Scene_JSON bitmap symbol contract', () => {
  const base = (formatVersion: number, sym: unknown): unknown => ({
    formatVersion,
    stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 24 },
    rootSymbolId: 0,
    symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[{ depth: 1, symbolId: 7, matrix: [1, 0, 0, 1, 0, 0], colorTransform: [1, 1, 1, 1, 0, 0, 0, 0], name: '' }]], labels: [], scenes: [{ name: 'Scene 1', firstFrame: 1 }] }, '7': sym },
  });
  const ok = { type: 'bitmap', image: 'images/7.png', width: 4, height: 5 };

  it('is accepted at formatVersion 5 and refused before', () => {
    expect(() => validateScene(base(5, ok))).not.toThrow();
    expect(() => validateScene(base(4, ok))).toThrow(/a bitmap symbol needs formatVersion 5/);
    expect(() => validateScene(base(6, ok))).toThrow(/must be 2, 3, 4 or 5/);
  });

  it('checks the image path and the size', () => {
    expect(() => validateScene(base(5, { ...ok, image: 'images/7.bmp' }))).toThrow(/image/);
    expect(() => validateScene(base(5, { ...ok, image: '../7.png' }))).toThrow(/image/);
    expect(() => validateScene(base(5, { ...ok, width: 0 }))).toThrow(/width/);
    expect(() => validateScene(base(5, { ...ok, height: 1.5 }))).toThrow(/height/);
    expect(() => validateScene(base(5, { type: 'picture' }))).toThrow(/"bitmap"/);
  });

  it('keeps buttons and text valid at formatVersion 5', () => {
    const scene = base(5, ok) as SceneJson;
    (scene.symbols as Record<string, unknown>)['8'] = { type: 'button', trackAsMenu: false, states: { up: [], over: [], down: [], hit: [] } };
    expect(() => validateScene(scene)).not.toThrow();
  });
});

describe('imageSize', () => {
  it('reads PNG, GIF and JPEG headers', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0xc4, 0, 0, 0, 0x85]);
    expect(imageSize(png)).toEqual({ width: 452, height: 133 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 10, 0, 3, 0]);
    expect(imageSize(gif)).toEqual({ width: 10, height: 3 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 20, 0, 30, 1, 1, 0x11, 0]);
    expect(imageSize(jpeg)).toEqual({ width: 30, height: 20 });
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
