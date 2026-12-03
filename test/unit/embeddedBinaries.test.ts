// Embedded binary data (real-games Requirement 9.6, design D40): a DefineBinaryData character linked to a class is
// carried as assets/binary/<id>.bin and listed in classes.ts `embeddedBinaries`; data of a cut class is not carried.
// Fixture_Classes only (mario_crossover_3 shapes: LevelData_SmbXmlData on tag 963; song data of the cut GameMusicEmu).
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { parseStructure } from '../../src/convert/ffdecXml';
import { embeddedBinaryFiles } from '../../src/convert/writeConverted';
import { buildClassesTs, planEmitDetailed } from '../../src/emit/planEmit';
import { isCutData } from '../../src/translate/classCuts';
import type { TranslatedClass } from '../../src/translate/planTranslate';

const dump = (items: string[]): string =>
  [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<swf _xmlExportMajor="4" _xmlExportMinor="2" frameCount="1" frameRate="24.0">',
    '<tags>',
    ...items,
    '<item type="ShowFrameTag"/>',
    '</tags>',
    '</swf>',
  ].join('\n');

const scene = { formatVersion: 3, stage: { width: 10, height: 10, frameRate: 24, backgroundColor: '#ffffff' }, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]], labels: [] } } } as unknown as SceneJson;

describe('embedded binary data', () => {
  it('reads each DefineBinaryData tag: the id from `tag`, the bytes from `binaryData` as hex', () => {
    const s = parseStructure(dump([
      '<item type="DefineBinaryDataTag" binaryData="3C4C4556454C44415441" forceWriteAsLong="true" reserved="0" tag="963"/>',
      '<item type="DefineBinaryDataTag" binaryData="" forceWriteAsLong="true" reserved="0" tag="5"/>',
      '<item type="DefineBinaryDataTag" binaryData="xyz" forceWriteAsLong="true" reserved="0" tag="6"/>',
    ]));
    expect(s.binaryData).toEqual([{ id: 963, hex: '3c4c4556454c44415441' }, { id: 5, hex: '' }]);
    expect(Buffer.from(s.binaryData[0].hex, 'hex').toString('latin1')).toBe('<LEVELDATA');
    expect(s.unsupported).toEqual([{ kind: 'other-tag', tagName: 'DefineBinaryDataTag' }]);
  });

  it('carries only characters a class is linked to, one entry per class, sorted by class', () => {
    const pairs = [
      { id: 963, className: 'com.smbc.level.LevelData_SmbXmlData' },
      { id: 391, className: 'com.smbc.level.LevelData_LostLevelsXmlData' },
      { id: 963, className: 'com.smbc.level.LevelData_Copy' },
      { id: 7, className: 'game.Sprite7' },
    ];
    expect(embeddedBinaryFiles([963, 391, 12], pairs)).toEqual([
      { id: 963, className: 'com.smbc.level.LevelData_Copy' },
      { id: 391, className: 'com.smbc.level.LevelData_LostLevelsXmlData' },
      { id: 963, className: 'com.smbc.level.LevelData_SmbXmlData' },
    ]);
  });

  it('names data of the cut GameMusicEmu only when that cut applies', () => {
    const cut = new Set(['class-cut:com.gme.GameMusicEmu']);
    expect(isCutData('com.explodingRabbit.cross.games.GameMegaMan7_BurstManData', cut)).toBe(true);
    expect(isCutData('com.smbc.sound.MusicInfo_NinjaGaiden2Nsf', cut)).toBe(true);
    expect(isCutData('sample.libgme_2F_var_2F_x.Data', cut)).toBe(true);
    expect(isCutData('com.smbc.level.LevelData_SmbXmlData', cut)).toBe(false);
    expect(isCutData('com.smbc.sound.MusicInfo_NinjaGaiden2Nsf', new Set())).toBe(false);
  });

  it('lists the kept classes in classes.ts, imported, with their file under assets/', () => {
    const t = buildClassesTs(scene, ['com.smbc.level.LevelData_SmbXmlData'], new Set(), new Map(), false, new Map(), [], null, [
      { className: 'com.smbc.level.LevelData_SmbXmlData', file: 'binary/963.bin' },
      { className: 'game.NotEmitted', file: 'binary/4.bin' },
    ]);
    expect(t).toContain("import { LevelData_SmbXmlData as com_smbc_level_LevelData_SmbXmlData } from './com/smbc/level/LevelData_SmbXmlData';");
    expect(t).toContain('export const embeddedBinaries: ReadonlyArray<readonly [Function, string]> = [\n  [com_smbc_level_LevelData_SmbXmlData, "binary/963.bin"],\n];');
    expect(t).not.toContain('NotEmitted');
    expect(buildClassesTs(scene, ['com.smbc.level.LevelData_SmbXmlData'])).not.toContain('embeddedBinaries');
  });

  it('Emit plan: copies the bytes of emitted classes and leaves out the data of a cut class', () => {
    const cls = (className: string, extra: Partial<TranslatedClass> = {}): TranslatedClass =>
      ({ className, fileName: `${className}.ts`, text: `export class ${className.slice(className.lastIndexOf('.') + 1)} {}\n`, diagnostics: [], importRecords: [], ...extra }) as unknown as TranslatedClass;
    const out = planEmitDetailed(
      {
        scene,
        sceneJson: '{}',
        templates: [],
        handwritten: [],
        translated: [
          cls('com.gme.GameMusicEmu', { classCut: { limitId: 'class-cut:com.gme.GameMusicEmu', detail: 'd' } }),
          cls('com.smbc.level.LevelData_SmbXmlData'),
          cls('com.smbc.sound.MusicInfo_NinjaGaiden2Nsf'),
        ],
        embeddedBinaries: [
          { className: 'com.smbc.level.LevelData_SmbXmlData', file: 'binary/963.bin' },
          { className: 'com.smbc.sound.MusicInfo_NinjaGaiden2Nsf', file: 'binary/1500.bin' },
          { className: 'game.Missing', file: 'binary/2.bin' },
        ],
      },
      [],
    );
    expect(out.binaryFiles).toEqual(['binary/963.bin']);
    const classesTs = out.files.find((f) => f.path === 'src/classes.ts')?.content ?? '';
    expect(classesTs).toContain('"binary/963.bin"');
    expect(classesTs).not.toContain('1500.bin');
  });
});
