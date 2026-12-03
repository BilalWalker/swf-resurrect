import { describe, expect, it } from 'vitest';
import { parseStructure } from '../../src/convert/ffdecXml';
import type { TimelineOp } from '../../src/convert/model';
import { resolveTimeline } from '../../src/convert/resolveTimeline';
import { SceneParseError, validateScene } from '../../template/runtime/scene';

/** One PlaceObject3Tag dump with the given blend attributes (flag and value as FFDec 26.4.0 writes them). */
function placeOf(blendAttrs: string): Extract<TimelineOp, { kind: 'place' }> {
  const xml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<swf _xmlExportMajor="4" _xmlExportMinor="2" frameCount="1" frameRate="24.0">',
    '<tags>',
    `<item type="PlaceObject3Tag" ${blendAttrs} characterId="1" depth="3" placeFlagHasMatrix="false" placeFlagMove="false"/>`,
    '<item type="ShowFrameTag"/>',
    '</tags>',
    '</swf>',
  ].join('\n');
  const op = parseStructure(xml).root.ops.find((o) => o.kind === 'place');
  if (!op || op.kind !== 'place') throw new Error('no placement parsed');
  return op;
}

const show: TimelineOp = { kind: 'showFrame' };
const run = (ops: TimelineOp[]) => resolveTimeline({ spriteId: 6, ops, declaredFrameCount: null });

describe('blend mode on a placement', () => {
  it.each([
    ['2', 'layer'],
    ['3', 'multiply'],
    ['8', 'add'],
    ['13', 'overlay'],
    ['14', 'hardlight'],
  ])('SWF blend mode %s is read as %s', (value, name) => {
    expect(placeOf(`blendMode="${value}" placeFlagHasBlendMode="true"`).blendMode).toBe(name);
  });

  it.each([
    ['blendMode 0', 'blendMode="0" placeFlagHasBlendMode="true"'],
    ['blendMode 1', 'blendMode="1" placeFlagHasBlendMode="true"'],
    ['blendMode 15', 'blendMode="15" placeFlagHasBlendMode="true"'],
    ['flag true, value absent', 'placeFlagHasBlendMode="true"'],
  ])('%s is read as normal', (_n, attrs) => {
    expect(placeOf(attrs).blendMode).toBe('normal');
  });

  it('a placement without the flag carries no blend mode', () => {
    expect(placeOf('blendMode="3" placeFlagHasBlendMode="false"').blendMode).toBeUndefined();
  });

  it('is written on the entry, kept by a move without one and cleared by normal', () => {
    const r = run([
      { kind: 'place', depth: 1, characterId: 7, move: false, blendMode: 'multiply', hasBlendMode: true },
      { kind: 'place', depth: 2, characterId: 7, move: false },
      show,
      { kind: 'place', depth: 1, move: true, matrix: { a: 1, b: 0, c: 0, d: 1, txTwips: 20, tyTwips: 0 } },
      show,
      { kind: 'place', depth: 1, characterId: 8, move: true },
      show,
      { kind: 'place', depth: 1, move: true, blendMode: 'normal' },
      show,
    ]);
    expect(r.frames.map((f) => f[0]!.blendMode)).toEqual(['multiply', 'multiply', 'multiply', undefined]);
    expect(r.frames.every((f) => !('blendMode' in f[1]!))).toBe(true);
    expect(r.frames[3]!.every((e) => !('blendMode' in e))).toBe(true);
  });

  it('a new placement at a depth does not inherit the blend mode of the one it replaces', () => {
    const r = run([
      { kind: 'place', depth: 1, characterId: 7, move: false, blendMode: 'screen', hasBlendMode: true },
      show,
      { kind: 'remove', depth: 1 },
      { kind: 'place', depth: 1, characterId: 7, move: false },
      show,
    ]);
    expect(r.frames[0]![0]!.blendMode).toBe('screen');
    expect('blendMode' in r.frames[1]![0]!).toBe(false);
  });
});

describe('validateScene blendMode', () => {
  const scene = (blendMode: unknown) => ({
    formatVersion: 3,
    stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 24 },
    rootSymbolId: 0,
    symbols: {
      '0': {
        type: 'sprite',
        frameCount: 1,
        frames: [[{ depth: 1, symbolId: 1, matrix: [1, 0, 0, 1, 0, 0], colorTransform: [1, 1, 1, 1, 0, 0, 0, 0], name: '', blendMode }]],
        labels: [],
      },
      '1': { type: 'shape', file: '1.shape.json', origin: { x: 0, y: 0 }, size: { width: 1, height: 1 } },
    },
  });
  it.each(['multiply', 'hardlight', 'layer', undefined])('accepts %s', (mode) => {
    expect(() => validateScene(scene(mode))).not.toThrow();
  });
  it.each(['normal', 'MULTIPLY', 3, ''])('refuses %s', (mode) => {
    expect(() => validateScene(scene(mode))).toThrow(SceneParseError);
  });
});
