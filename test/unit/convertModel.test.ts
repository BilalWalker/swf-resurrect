import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { convertModel, placementScales } from '../../src/convert/convertModel';
import { UnknownSymbolError } from '../../src/convert/errors';
import type { TagsModel, TimelineOp } from '../../src/convert/model';
import { readDumpHeader } from '../../src/convert/ffdecXml';
import { readUnpacked } from '../../src/convert/readUnpacked';
import { serialiseUnsupported } from '../../src/pipeline/unsupported';
import { validateScene } from '../../template/runtime/scene';
import type { SpriteSymbol } from '../../template/runtime/scene';

describe('convertModel', () => {
  it('converts the Click_Sample model to symbols 0..6 with the expected placements', async () => {
    const dir = resolve(__dirname, '../fixtures/clickgoto');
    const { xmlVersion, header } = readDumpHeader(readFileSync(resolve(dir, 'structure.xml'), 'utf8'));
    const model = await readUnpacked({
      workDir: dir,
      shapesDir: resolve(dir, 'shapes'),
      textsDir: resolve(dir, 'texts'),
      structureDumpPath: resolve(dir, 'structure.xml'),
      scriptsDir: resolve(dir, 'scripts'),
      header,
      xmlVersion,
    });
    const result = convertModel(model);

    expect(Object.keys(result.scene.symbols).sort()).toEqual(['0', '1', '2', '3', '4', '5', '6']);
    expect(result.shapeFiles.map((f) => f.fileName)).toEqual(['1.shape.json', '2.shape.json', '4.shape.json', '5.shape.json']);
    expect(result.shapeFiles.every((f) => !f.content.includes('\r'))).toBe(true);

    const root = result.scene.symbols['0'] as SpriteSymbol;
    expect(root.className).toBe('MainTimeline');
    expect(root.frameCount).toBe(3);
    const entries = root.frames[0];
    const left = entries.find((e) => e.name === 'l_button');
    const right = entries.find((e) => e.name === 'r_button');
    expect([left?.symbolId, left?.matrix[4], left?.matrix[5]]).toEqual([6, 143.5, 270]);
    expect([right?.symbolId, right?.matrix[4], right?.matrix[5]]).toEqual([3, 415, 272.5]);

    expect(result.unsupported.filter((u) => u.kind === 'unbound-instance')).toEqual([]);
    expect(JSON.parse(serialiseUnsupported(result.unsupported)).formatVersion).toBe(1);
  });

  const svg = '<svg><g transform="matrix(1,0,0,1,0,0)"><path d="M0 0"/></g></svg>';
  const place = (depth: number, characterId: number): TimelineOp => ({ kind: 'place', depth, characterId, move: false });
  const modelWith = (ops: TimelineOp[], extra: Partial<TagsModel>): TagsModel => ({
    xmlVersion: { major: 4, minor: 2 },
    header: { widthPx: 100, heightPx: 100, frameRate: 12, frameCount: 1 },
    background: null,
    root: { declaredFrameCount: 1, ops: [...ops, { kind: 'showFrame' }] },
    sprites: [],
    declaredShapeIds: [1],
    morphShapeIds: [],
    staticTextIds: [],
    bitmapIds: [],
    shapeAssets: [{ id: 1, svg, origin: { x: 0, y: 0 } }],
    textAssets: [],
    symbolClasses: [],
    classSources: [],
    unsupported: [],
    ...extra,
  });

  it('drops placements of static text, DefineBits, button, sound and video characters', () => {
    const model = modelWith([place(1, 1), place(2, 2), place(3, 3), place(4, 4), place(5, 5), place(6, 6)], {
      staticTextIds: [2],
      bitmapIds: [3],
      unsupported: [
        { kind: 'button', tagName: 'DefineButton2Tag', characterId: 4 },
        { kind: 'sound', tagName: 'DefineSoundTag', characterId: 5 },
        { kind: 'video', tagName: 'DefineVideoStreamTag', characterId: 6 },
      ],
    });
    const r = convertModel(model);
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => e.symbolId)).toEqual([1]);
    const drops = r.unsupported.filter((u) => u.context !== undefined);
    expect(drops.map((d) => [d.kind, d.context])).toEqual([
      ['bitmap-fill', { spriteId: 0, frame: 1, depth: 3 }],
      ['button', { spriteId: 0, frame: 1, depth: 4 }],
      ['sound', { spriteId: 0, frame: 1, depth: 5 }],
      ['text', { spriteId: 0, frame: 1, depth: 2 }],
      ['video', { spriteId: 0, frame: 1, depth: 6 }],
    ].sort((a, b) => (a[0] as string).localeCompare(b[0] as string)) as never);
    expect(drops.find((d) => d.kind === 'bitmap-fill')?.message).toContain('DefineBits character placed directly');
  });

  it('keeps filtered and blend-mode placements and names the limit with the character id', () => {
    const model = modelWith(
      [
        place(1, 1),
        { kind: 'place', depth: 2, characterId: 1, move: false, hasFilters: true },
        { kind: 'place', depth: 3, characterId: 1, move: false, hasBlendMode: true },
        { kind: 'place', depth: 4, characterId: 1, move: false, hasFilters: true, hasBlendMode: true },
      ],
      {},
    );
    const r = convertModel(model);
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => e.depth)).toEqual([1, 2, 3, 4]);
    const filter = 'filter list is not drawn; the character is drawn without it (character 1)';
    const blend = 'blend mode is not drawn; the character is drawn normally (character 1)';
    const kept = r.unsupported.filter((u) => u.context !== undefined).map((u) => [u.kind, u.id, u.message, u.context?.depth]);
    expect(kept).toEqual([
      ['blend-mode', 1, blend, 3],
      ['blend-mode', 1, blend, 4],
      ['filter', 1, filter, 2],
      ['filter', 1, filter, 4],
    ]);
  });

  it('keeps a trivial mask placement with its clipDepth and records no mask limit', () => {
    const model = modelWith([{ kind: 'place', depth: 1, characterId: 1, move: false, clipDepth: 3 }, place(2, 1)], {});
    const r = convertModel(model);
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => [e.depth, e.clipDepth])).toEqual([
      [1, 3],
      [2, undefined],
    ]);
    expect(r.unsupported.filter((u) => u.kind === 'mask')).toEqual([]);
  });

  it('records a clipDepth below the depth as a mask limit and keeps a valid Scene_JSON', () => {
    const model = modelWith([{ kind: 'place', depth: 4, characterId: 1, move: false, clipDepth: 2 }, { kind: 'showFrame' }], {});
    const r = convertModel(model);
    const lim = r.unsupported.filter((u) => u.kind === 'mask');
    expect(lim).toHaveLength(1);
    expect(lim[0]).toMatchObject({ id: 1, context: { spriteId: 0, frame: 1, depth: 4 } });
    expect(lim[0]!.message).toContain('invalid clip depth 2');
    expect(lim[0]!.message).toContain('drawn without the mask');
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0]).toHaveLength(1);
    expect(() => validateScene(r.scene)).not.toThrow();
  });
  it('keeps a nested mask and records one nested-mask limit', () => {
    const model = modelWith(
      [{ kind: 'place', depth: 1, characterId: 1, move: false, clipDepth: 5 }, { kind: 'place', depth: 3, characterId: 1, move: false, clipDepth: 4 }, place(4, 1)],
      {},
    );
    const r = convertModel(model);
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => e.depth)).toEqual([1, 3, 4]);
    const masks = r.unsupported.filter((u) => u.kind === 'mask');
    expect(masks).toHaveLength(1);
    expect(masks[0]?.message).toContain('nested masks are not verified against Flash');
    expect(masks[0]?.message).toContain('depth 3 in root timeline, frame 1');
    expect(masks[0]?.context).toEqual({ spriteId: 0, frame: 1, depth: 3 });
  });
  it('removes a non-trivial mask and records it as a mask limit', () => {    // Sprite 2 holds a nested sprite entry, so it is not a Trivial_Mask.
    const model = modelWith([{ kind: 'place', depth: 1, characterId: 2, move: false, clipDepth: 3 }, place(2, 1)], {
      sprites: [{ id: 2, declaredFrameCount: 1, ops: [place(1, 3), { kind: 'showFrame' }] }, { id: 3, declaredFrameCount: 1, ops: [place(1, 1), { kind: 'showFrame' }] }],
    });
    const r = convertModel(model);
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => e.depth)).toEqual([2]);
    const masks = r.unsupported.filter((u) => u.kind === 'mask');
    expect(masks).toHaveLength(1);
    expect(masks[0]?.message).toContain('mask is not drawn; the masked content is drawn without the mask');
    expect(masks[0]?.context).toEqual({ spriteId: 0, frame: 1, depth: 1 });
  });

  it('draws static text as a shape symbol and records one text-metrics entry', () => {
    const textSvg = '<svg width="40px" height="12px"><g transform="matrix(1,0,0,1,-9.35,-0.4)"><path d="M0 0 L5 5"/></g></svg>';
    const model = modelWith([place(1, 1), place(2, 2)], {
      staticTextIds: [2],
      textAssets: [{ id: 2, svg: textSvg, origin: { x: -9.35, y: -0.4 } }],
    });
    const r = convertModel(model);
    expect(r.scene.symbols['2']).toEqual({
      type: 'shape',
      file: '2.shape.json',
      origin: { x: -9.35, y: -0.4 },
      size: { width: 40, height: 12 },
    });
    expect(r.shapeFiles.map((f) => f.fileName)).toEqual(['1.shape.json', '2.shape.json']);
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => e.symbolId)).toEqual([1, 2]);
    expect(r.unsupported.filter((u) => u.context !== undefined)).toEqual([]);
    expect(r.unsupported.filter((u) => u.kind === 'text-metrics')).toEqual([
      {
        kind: 'text-metrics',
        id: 2,
        message: 'glyph shapes come from the embedded font outlines; the original font hinting is not reproduced',
      },
    ]);
  });

  it('drops dynamic text placements with the DefineEditText message', () => {
    const model = modelWith([place(1, 1), place(2, 2)], {
      unsupported: [
        {
          kind: 'text',
          tagName: 'DefineEditTextTag',
          characterId: 2,
          message: 'dynamic text (DefineEditText) is not rendered',
        },
      ],
    });
    const r = convertModel(model);
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => e.symbolId)).toEqual([1]);
    const texts = r.unsupported.filter((u) => u.kind === 'text');
    expect(texts.some((u) => u.context === undefined && u.message === 'dynamic text (DefineEditText) is not rendered')).toBe(true);
    expect(texts.filter((u) => u.context !== undefined)).toHaveLength(1);
  });

  // as3-coverage Requirement 15.8 left htmlText, autoSize, defaultTextFormat and multiline out of the TextField, so a
  // script that used one stayed a type-check diagnostic. They are provided now (a game that builds its text by script
  // stopped without them). The rule's aim stays: the two that do not behave as in Flash say so by name at run time.
  it('provides htmlText, autoSize, defaultTextFormat and multiline, and names the two that differ from Flash (15.8)', async () => {
    const shim = await import('../../template/shim');
    const { takeNamedLimits } = await import('../../template/shim/errorSink');
    expect(Object.keys(shim)).toContain('TextField');
    const tf = new shim.TextField();
    for (const m of ['htmlText', 'autoSize', 'defaultTextFormat', 'multiline']) expect(m in tf).toBe(true);
    takeNamedLimits();
    tf.htmlText = '<b>x</b>';
    tf.autoSize = 'left';
    const ids = takeNamedLimits().map((l) => l.id);
    expect(ids).toContain('textfield-htmlText-plain');
    expect(ids).toContain('textfield-autoSize-stored');
  });

  it('still throws UnknownSymbolError for an id nobody defines', () => {
    expect(() => convertModel(modelWith([place(1, 77)], {}))).toThrow(UnknownSymbolError);
  });
});

describe('placementScales', () => {
  const m = (a: number, d: number, b = 0, c = 0) => ({ a, b, c, d, txTwips: 0, tyTwips: 0 });
  it('takes the smallest direct scale of each character, moves included, buttons too', () => {
    const model = {
      root: {
        declaredFrameCount: 2,
        ops: [
          { kind: 'place', depth: 1, characterId: 5, move: false, matrix: m(21, 21) },
          { kind: 'place', depth: 2, characterId: 6, move: false },
          { kind: 'showFrame' },
          { kind: 'place', depth: 1, move: true, matrix: m(3, 12) },
        ] as TimelineOp[],
      },
      sprites: [{ id: 9, declaredFrameCount: 1, ops: [{ kind: 'place', depth: 1, characterId: 7, move: false, matrix: m(0, 0, 2, -2) }] as TimelineOp[] }],
      buttons: [{ id: 10, records: [{ up: true, over: false, down: false, hit: false, characterId: 7, depth: 1, matrix: m(1.5, 1.5), hasBlendMode: false, hasFilterList: false }] }],
    } as unknown as TagsModel;
    const s = placementScales(model);
    expect(s.get(5)).toBe(6);
    expect(s.get(6)).toBe(1);
    expect(s.get(7)).toBe(1.5);
    expect(s.has(8)).toBe(false);
  });
});
