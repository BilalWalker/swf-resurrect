import { describe, expect, it } from 'vitest';
import { embeddedBitmapFiles } from '../../src/convert/writeConverted';
import { buildClassesTs } from '../../src/emit/planEmit';
import type { SceneJson } from '../../template/runtime/scene';

describe('embedded bitmaps', () => {
  it('reads the class and the id from the names FFDec exports, and leaves other files out', () => {
    expect(embeddedBitmapFiles(['13_a.b.Title_CLASS.jpg', '2_Img.PNG', '7.png', 'x_y.svg'])).toEqual([
      { file: '2_Img.PNG', id: 2, className: 'Img', ext: 'png' },
      { file: '13_a.b.Title_CLASS.jpg', id: 13, className: 'a.b.Title_CLASS', ext: 'jpg' },
    ]);
  });

  it('links every class of a character that several classes share (FFDec then writes `<id>.png`)', () => {
    // mario_crossover_3: character 1032 is linked to BmdInfo_Enemy011 and BmdInfo_Enemy000; FFDec writes 1032.png.
    const pairs = [
      { id: 1032, className: 'g.Enemy011' },
      { id: 1032, className: 'g.Enemy000' },
      { id: 1057, className: 'g.Enemy001' },
      { id: 5, className: 'g.Sprite5' },
    ];
    expect(embeddedBitmapFiles(['1032.png', '1057_g.Enemy001.png', '7.png'], pairs)).toEqual([
      { file: '1032.png', id: 1032, className: 'g.Enemy000', ext: 'png' },
      { file: '1057_g.Enemy001.png', id: 1057, className: 'g.Enemy001', ext: 'png' },
      { file: '1032.png', id: 1032, className: 'g.Enemy011', ext: 'png' },
    ]);
  });

  it('classes.ts lists each present class with its image, imported, and only when there is one', () => {
    const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {} } } } as unknown as SceneJson;
    const ts = buildClassesTs(scene, ['a.b.Title', 'Other'], new Set(), new Map(), false, new Map(), [
      { className: 'a.b.Title', image: 'images/13.jpg' },
      { className: 'gone.Missing', image: 'images/9.png' },
    ]);
    expect(ts).toContain("import { Title as a_b_Title } from './a/b/Title';");
    expect(ts).toContain('  [a_b_Title, "images/13.jpg"],');
    expect(ts).not.toContain('Missing');
    expect(buildClassesTs(scene, ['a.b.Title'])).not.toContain('embeddedBitmaps');
  });
});
