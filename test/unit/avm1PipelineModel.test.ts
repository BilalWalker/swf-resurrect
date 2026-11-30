// AVM1 script model (contract point 1): path shapes, event headers and unit order. The paths and script texts
// are the ones FFDec 26.4.0 wrote for the Ruffle avm1 tests clip_events, mouse_events, extends_chain,
// attach_movie_stop, clip_constructors, globals_monkeypatch and on_construct; the dumps keep only the
// elements and attributes the model reads, in FFDec's shape. test/e2e/avm1PipelineModel.e2e.test.ts runs the
// same reader on real FFDec output.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseAvm1Dump } from '../../src/avm1/model/dump';
import { asciiFold, buildAvm1Exports } from '../../src/avm1/model/exports';
import { buildAvm1Units, headerEvents, isClassSource, keyCodeOf, parseScriptPath } from '../../src/avm1/model/readScripts';
import type { ScriptFile } from '../../src/avm1/model/readScripts';
import { fcConfig } from '../property/config';

const flags = (on: string): string => `<eventFlags type="CLIPEVENTFLAGS" clipEventLoad="${on === 'load'}" clipEventEnterFrame="${on === 'enterFrame'}" clipEventUnload="${on === 'unload'}" clipEventInitialize="${on === 'initialize'}" clipEventConstruct="${on === 'construct'}" clipEventPress="false"/>`;
const record = (on: string): string => `<item type="CLIPACTIONRECORD" actionBytes="00" keyCode="0">${flags(on)}</item>`;
const swf = (version: number, tags: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?><!--\nWARNING\n--><swf _xmlExportMajor="4" _xmlExportMinor="2" type="SWF" version="${version}"><displayRect type="RECT"/><tags>${tags}</tags></swf>`;

/** clip_events: root frames 1 to 4, sprite 4 with a placement of sprite 3 at depth 2, root placement of 4 at depth 1 in frame 2. */
const CLIP_EVENTS_DUMP = swf(15, [
  '<item type="FileAttributesTag" actionScript3="false"/>',
  '<item type="DoActionTag" actionBytes="00"/>',
  '<item type="ShowFrameTag"/>',
  '<item type="DoActionTag" actionBytes="00"/>',
  '<item type="DefineSpriteTag" frameCount="1" spriteId="3"><subTags><item type="DoActionTag" actionBytes="00"/><item type="ShowFrameTag"/></subTags></item>',
  '<item type="DefineSpriteTag" frameCount="1" spriteId="4"><subTags><item type="DoActionTag" actionBytes="00"/>',
  '<item type="PlaceObject2Tag" characterId="3" depth="2" placeFlagHasClipActions="true"><clipActions type="CLIPACTIONS"><clipActionRecords>',
  record('initialize'), record('construct'), record('load'), record('enterFrame'), record('unload'),
  '</clipActionRecords></clipActions></item><item type="ShowFrameTag"/></subTags></item>',
  '<item type="PlaceObject2Tag" characterId="4" depth="1" name="clip" placeFlagHasClipActions="true"><clipActions type="CLIPACTIONS"><clipActionRecords>',
  record('initialize'), record('construct'), record('initialize'), record('load'), record('enterFrame'), record('unload'),
  '</clipActionRecords></clipActions></item>',
  '<item type="ShowFrameTag"/>',
  '<item type="DoActionTag" actionBytes="00"/>',
  '<item type="ShowFrameTag"/>',
  '<item type="DoActionTag" actionBytes="00"/>',
  '<item type="ShowFrameTag"/>',
].join(''));

const ev = (header: string, body: string): string => `${header}{\n   ${body}\n}\n`;
const CLIP_EVENTS_FILES: ScriptFile[] = [
  { path: 'DefineSprite_3/frame_1/DoAction.as', text: 'trace("child frame 1");\n' },
  { path: 'DefineSprite_4/frame_1/DoAction.as', text: 'trace("clip frame 1");\n' },
  { path: 'DefineSprite_4/frame_1/PlaceObject2_3_2/CLIPACTIONRECORD on(construct).as', text: ev('on(construct)', 'trace("child construct");') },
  { path: 'DefineSprite_4/frame_1/PlaceObject2_3_2/CLIPACTIONRECORD on(initialize).as', text: ev('on(initialize)', 'trace("child initialize");') },
  { path: 'DefineSprite_4/frame_1/PlaceObject2_3_2/CLIPACTIONRECORD onClipEvent(enterFrame).as', text: ev('onClipEvent(enterFrame)', 'trace("child enterframe");') },
  { path: 'DefineSprite_4/frame_1/PlaceObject2_3_2/CLIPACTIONRECORD onClipEvent(load).as', text: ev('onClipEvent(load)', 'trace("child load");') },
  { path: 'DefineSprite_4/frame_1/PlaceObject2_3_2/CLIPACTIONRECORD onClipEvent(unload).as', text: ev('onClipEvent(unload)', 'trace("child unload");') },
  { path: 'frame_1/DoAction.as', text: 'trace("frame 1");\n' },
  { path: 'frame_2/DoAction.as', text: 'trace("frame 2");\n' },
  { path: 'frame_2/PlaceObject2_4_1/CLIPACTIONRECORD on(construct).as', text: ev('on(construct)', 'trace("clip construct");') },
  { path: 'frame_2/PlaceObject2_4_1/CLIPACTIONRECORD on(initialize).as', text: ev('on(initialize)', 'trace("clip initialize1");') },
  { path: 'frame_2/PlaceObject2_4_1/CLIPACTIONRECORD on(initialize)_2.as', text: ev('on(initialize)', 'trace("clip initialize2");') },
  { path: 'frame_2/PlaceObject2_4_1/CLIPACTIONRECORD onClipEvent(enterFrame).as', text: ev('onClipEvent(enterFrame)', 'trace("clip enterFrame");') },
  { path: 'frame_2/PlaceObject2_4_1/CLIPACTIONRECORD onClipEvent(load).as', text: ev('onClipEvent(load)', 'trace("clip load");') },
  { path: 'frame_2/PlaceObject2_4_1/CLIPACTIONRECORD onClipEvent(unload).as', text: ev('onClipEvent(unload)', 'trace("clip unload");') },
  { path: 'frame_3/DoAction.as', text: 'trace("frame 3");\n' },
  { path: 'frame_4/DoAction.as', text: 'trace("frame 4");\nstop();\n' },
];

describe('parseScriptPath', () => {
  it('reads every path shape FFDec 26.4.0 wrote for the reference tests', () => {
    expect(parseScriptPath('frame_12/DoAction.as')).toEqual({ kind: 'frame', timeline: 'root', frame: 12, k: 1 });
    expect(parseScriptPath('frame_1/DoAction_2.as')).toEqual({ kind: 'frame', timeline: 'root', frame: 1, k: 2 });
    expect(parseScriptPath('DefineSprite_2_Clip/frame_1/DoAction.as')).toEqual({ kind: 'frame', timeline: 2, frame: 1, k: 1 });
    expect(parseScriptPath('DefineSprite_3_child/frame_3/DoAction.as')).toEqual({ kind: 'frame', timeline: 3, frame: 3, k: 1 });
    expect(parseScriptPath('frame_2/PlaceObject2_4_1/CLIPACTIONRECORD on(initialize)_2.as')).toEqual({
      kind: 'clipEvent', timeline: 'root', frame: 2, characterId: 4, depth: 1, header: 'on(initialize)', k: 2,
    });
    expect(parseScriptPath('frame_1/PlaceObject2_2_custom_clip_1/CLIPACTIONRECORD on(construct).as')).toMatchObject({ kind: 'clipEvent', characterId: 2, depth: 1 });
    expect(parseScriptPath('DefineSprite_4/frame_1/PlaceObject2_3_2/CLIPACTIONRECORD onClipEvent(load).as')).toMatchObject({ kind: 'clipEvent', timeline: 4, frame: 1, characterId: 3, depth: 2 });
    expect(parseScriptPath('DefineButton2_2/BUTTONCONDACTION on(releaseOutside).as')).toEqual({ kind: 'button', characterId: 2, header: 'on(releaseOutside)', k: 1 });
    expect(parseScriptPath('DefineButton2_6/BUTTONCONDACTION on(dragOut)_2.as')).toEqual({ kind: 'button', characterId: 6, header: 'on(dragOut)', k: 2 });
    expect(parseScriptPath('DefineButton_1/DefineButton_1.as')).toEqual({ kind: 'button', characterId: 1, header: '', k: 1 });
    expect(parseScriptPath('__Packages/mx/utils/Delegate.as')).toEqual({ kind: 'class', className: 'mx.utils.Delegate' });
    expect(parseScriptPath('DoInitAction.as')).toEqual({ kind: 'initClipAnon', k: 1 });
    expect(parseScriptPath('foo1.as')).toEqual({ kind: 'initClipName', name: 'foo1' });
    expect(parseScriptPath('mx/core/FontAsset.as')).toBeNull();
    expect(parseScriptPath('frame_1/other.as')).toBeNull();
  });
});

describe('headerEvents and keyCodeOf', () => {
  it('reads the events of on(...) and onClipEvent(...) headers', () => {
    expect(headerEvents('on(press){\n}')).toEqual(['press']);
    expect(headerEvents('onClipEvent(enterFrame){\n}')).toEqual(['enterFrame']);
    expect(headerEvents('on(release, releaseOutside){\n}')).toEqual(['release', 'releaseOutside']);
    expect(headerEvents('on(keyPress "<Enter>"){\n}')).toEqual(['keyPress:13']);
    expect(headerEvents('on(keyPress "\\x07"){\n}')).toEqual(['keyPress:7']);
    expect(headerEvents('on(keyPress "a", press){\n}')).toEqual(['keyPress:97', 'press']);
    expect(headerEvents('trace(1);')).toBeNull();
  });
  it('maps the named keys of the SWF specification', () => {
    expect(keyCodeOf('"<Left>"')).toBe(1);
    expect(keyCodeOf('"<Tab>"')).toBe(18);
    expect(keyCodeOf('"<Unknown>"')).toBeNull();
    expect(keyCodeOf('","')).toBe(44);
  });
});

describe('isClassSource', () => {
  it('tells a class or interface file from #initclip code under __Packages', () => {
    expect(isClassSource('class ChildA extends Super\n{\n}\n')).toBe(true);
    expect(isClassSource('interface Pink extends Red\n{\n}\n')).toBe(true);
    expect(isClassSource('import mx.utils.Delegate;\nclass a.B\n{\n}\n')).toBe(true);
    expect(isClassSource('dynamic class X\n{\n}\n')).toBe(true);
    expect(isClassSource('Object.registerClass("main",Main);\n')).toBe(false);
  });
});

describe('buildAvm1Units on clip_events', () => {
  const units = buildAvm1Units(CLIP_EVENTS_FILES, parseAvm1Dump(CLIP_EVENTS_DUMP));

  it('gives one unit per file, frame scripts before clip events, root before sprites', () => {
    expect(units.map((u) => u.id)).toEqual([
      'frame_root_f1', 'frame_root_f2', 'frame_root_f3', 'frame_root_f4', 'frame_s3_f1', 'frame_s4_f1',
      'clip_root_f2_d1_1', 'clip_root_f2_d1_2', 'clip_root_f2_d1_3', 'clip_root_f2_d1_4', 'clip_root_f2_d1_5', 'clip_root_f2_d1_6',
      'clip_s4_f1_d2_1', 'clip_s4_f1_d2_2', 'clip_s4_f1_d2_3', 'clip_s4_f1_d2_4', 'clip_s4_f1_d2_5',
    ]);
  });

  it('keeps the record order of the dump: initialize1, construct, initialize2 (the _2 file), load', () => {
    const clip = units.filter((u) => u.id.startsWith('clip_root'));
    expect(clip.map((u) => u.source.match(/"(.*)"/)?.[1])).toEqual([
      'clip initialize1', 'clip construct', 'clip initialize2', 'clip load', 'clip enterFrame', 'clip unload',
    ]);
    expect(clip.map((u) => u.events)).toEqual([['initialize'], ['construct'], ['initialize'], ['load'], ['enterFrame'], ['unload']]);
    expect(clip[0]).toMatchObject({ kind: 'clipEvent', owner: { type: 'placement', parent: 'root', frame: 2, depth: 1 }, frame: null, className: null });
    expect(units.find((u) => u.id === 'clip_s4_f1_d2_1')).toMatchObject({ owner: { type: 'placement', parent: 4, frame: 1, depth: 2 }, events: ['initialize'] });
  });

  it('fills frame units as the contract says', () => {
    expect(units[0]).toEqual({
      id: 'frame_root_f1', kind: 'frame', owner: { type: 'root' }, frame: 1, events: [], className: null,
      sourcePath: 'scripts/frame_1/DoAction.as', source: 'trace("frame 1");\n',
    });
    expect(units.find((u) => u.id === 'frame_s4_f1')).toMatchObject({ owner: { type: 'sprite', characterId: 4 }, frame: 1 });
  });

  it('falls back to file-name order when the files do not pair with the records', () => {
    const noRecords = parseAvm1Dump(swf(15, '<item type="ShowFrameTag"/>'));
    const clip = buildAvm1Units(CLIP_EVENTS_FILES, noRecords).filter((u) => u.id.startsWith('clip_root'));
    expect(clip.map((u) => u.sourcePath.split('CLIPACTIONRECORD ')[1])).toEqual([
      'on(construct).as', 'on(initialize).as', 'on(initialize)_2.as', 'onClipEvent(enterFrame).as', 'onClipEvent(load).as', 'onClipEvent(unload).as',
    ]);
  });
});

describe('buildAvm1Units: buttons, classes and #initclip', () => {
  it('orders button actions by condition record and reads keyPress codes (mouse_events, button_keypress)', () => {
    const cond = (a: Record<string, string>): string =>
      `<item type="BUTTONCONDACTION" actionBytes="00" condIdleToOverDown="false" condIdleToOverUp="false" condKeyPress="${a.key ?? '0'}" condOutDownToIdle="${a.out ?? 'false'}" condOutDownToOverDown="false" condOverDownToIdle="false" condOverDownToOutDown="false" condOverDownToOverUp="${a.rel ?? 'false'}" condOverUpToIddle="false" condOverUpToOverDown="${a.press ?? 'false'}"/>`;
    const dump = parseAvm1Dump(swf(8, `<item type="DefineButton2Tag" buttonId="2"><characters/><actions>${cond({ press: 'true' })}${cond({ key: '13' })}${cond({ rel: 'true' })}${cond({ out: 'true' })}</actions></item><item type="ShowFrameTag"/>`));
    expect(dump.buttons).toEqual([{ characterId: 2, records: [['press'], ['keyPress:13'], ['release'], ['releaseOutside']] }]);
    const files: ScriptFile[] = [
      { path: 'DefineButton2_2/BUTTONCONDACTION on(keyPress Enter).as', text: ev('on(keyPress "<Enter>")', 'gotoAndStop(2);') },
      { path: 'DefineButton2_2/BUTTONCONDACTION on(press).as', text: ev('on(press)', 'trace("pressed");') },
      { path: 'DefineButton2_2/BUTTONCONDACTION on(release).as', text: ev('on(release)', 'trace("released");') },
      { path: 'DefineButton2_2/BUTTONCONDACTION on(releaseOutside).as', text: ev('on(releaseOutside)', 'trace("outside");') },
    ];
    const units = buildAvm1Units(files, dump);
    expect(units.map((u) => [u.id, u.kind, u.events])).toEqual([
      ['button_b2_1', 'button', ['press']],
      ['button_b2_2', 'button', ['keyPress:13']],
      ['button_b2_3', 'button', ['release']],
      ['button_b2_4', 'button', ['releaseOutside']],
    ]);
    expect(units[0].owner).toEqual({ type: 'button', characterId: 2 });
  });

  it('gives a DefineButton (version 1) script the release event (globals_monkeypatch)', () => {
    const dump = parseAvm1Dump(swf(6, '<item type="DefineButtonTag" buttonId="1"/><item type="ShowFrameTag"/>'));
    const units = buildAvm1Units([{ path: 'DefineButton_1/DefineButton_1.as', text: 'trace("x");\n' }], dump);
    expect(units).toMatchObject([{ id: 'button_b1_1', kind: 'button', events: ['release'], owner: { type: 'button', characterId: 1 } }]);
  });

  it('puts the DoInitAction scripts first, in tag order, classes by their __Packages export (extends_chain)', () => {
    const init = (id: number, name: string): string =>
      `<item type="DefineSpriteTag" frameCount="0" spriteId="${id}"><subTags/></item><item type="ExportAssetsTag"><tags><item>${id}</item></tags><names><item>${name}</item></names></item><item type="DoInitActionTag" actionBytes="00" spriteId="${id}"/>`;
    const dump = parseAvm1Dump(swf(8, `${init(3, '__Packages.Red')}${init(5, '__Packages.Super')}${init(9, '__Packages.ChildA')}<item type="DoActionTag" actionBytes="00"/><item type="ShowFrameTag"/>`));
    const files: ScriptFile[] = [
      { path: '__Packages/ChildA.as', text: 'class ChildA extends Super\n{\n}\n' },
      { path: '__Packages/Red.as', text: 'interface Red\n{\n}\n' },
      { path: '__Packages/Super.as', text: 'class Super\n{\n}\n' },
      { path: 'frame_1/DoAction.as', text: 'var obj = new ChildA();\n' },
    ];
    const units = buildAvm1Units(files, dump);
    expect(units.map((u) => [u.id, u.kind, u.className])).toEqual([
      ['class_Red', 'class', 'Red'],
      ['class_Super', 'class', 'Super'],
      ['class_ChildA', 'class', 'ChildA'],
      ['frame_root_f1', 'frame', null],
    ]);
    expect(units[0]).toMatchObject({ owner: { type: 'sprite', characterId: 3 }, frame: null, sourcePath: 'scripts/__Packages/Red.as' });
  });

  it('reads #initclip code of an exported sprite (<name>.as), an unexported one (DoInitAction.as) and swfmill code under __Packages', () => {
    const dump = parseAvm1Dump(swf(8, [
      '<item type="DefineSpriteTag" frameCount="0" spriteId="2"><subTags/></item>',
      '<item type="ExportAssetsTag"><tags><item>2</item></tags><names><item>foo1</item></names></item>',
      '<item type="DefineSpriteTag" frameCount="0" spriteId="7"><subTags/></item>',
      '<item type="ExportAssetsTag"><tags><item>7</item></tags><names><item>__Packages.swfmill.registerClass.main</item></names></item>',
      '<item type="DoInitActionTag" spriteId="7"/>',
      '<item type="DefineSpriteTag" frameCount="0" spriteId="4"><subTags/></item>',
      '<item type="DoInitActionTag" spriteId="4"/>',
      '<item type="DoInitActionTag" spriteId="2"/>',
      '<item type="ShowFrameTag"/>',
    ].join('')));
    const units = buildAvm1Units([
      { path: 'DoInitAction.as', text: 'attachMovie("TestAsset","testAsset",30);\n' },
      { path: '__Packages/swfmill/registerClass/main.as', text: 'Object.registerClass("main",Main);\n' },
      { path: 'foo1.as', text: 'Object.registerClass("foo1",Foo);\n' },
    ], dump);
    expect(units.map((u) => [u.id, u.kind, u.sourcePath])).toEqual([
      ['initclip_s7', 'initClip', 'scripts/__Packages/swfmill/registerClass/main.as'],
      ['initclip_s4', 'initClip', 'scripts/DoInitAction.as'],
      ['initclip_s2', 'initClip', 'scripts/foo1.as'],
    ]);
  });

  it('leaves out a file of no known shape', () => {
    const units = buildAvm1Units([{ path: 'mx/core/FontAsset.as', text: 'package mx.core {}' }], parseAvm1Dump(swf(10, '')));
    expect(units).toEqual([]);
  });
});

describe('buildAvm1Units properties', () => {
  it('gives the same units for any order of the input files', () => {
    const dump = parseAvm1Dump(CLIP_EVENTS_DUMP);
    const expected = buildAvm1Units(CLIP_EVENTS_FILES, dump);
    fc.assert(
      fc.property(fc.shuffledSubarray(CLIP_EVENTS_FILES, { minLength: CLIP_EVENTS_FILES.length, maxLength: CLIP_EVENTS_FILES.length }), (files) => {
        expect(buildAvm1Units(files, dump)).toEqual(expected);
      }),
      fcConfig,
    );
  });

  it('gives ids that are unique without regard to case and safe as file names', () => {
    const name = fc.stringMatching(/^[A-Za-z][A-Za-z0-9_]{0,6}(\.[A-Za-z][A-Za-z0-9_]{0,4}){0,2}$/);
    fc.assert(
      fc.property(fc.uniqueArray(name, { minLength: 1, maxLength: 8 }), (names) => {
        const tags = names
          .map((n, i) => `<item type="DefineSpriteTag" frameCount="0" spriteId="${i + 1}"><subTags/></item><item type="ExportAssetsTag"><tags><item>${i + 1}</item></tags><names><item>__Packages.${n}</item></names></item><item type="DoInitActionTag" spriteId="${i + 1}"/>`)
          .join('');
        const files = names.map((n) => ({ path: `__Packages/${n.split('.').join('/')}.as`, text: `class ${n}\n{\n}\n` }));
        const units = buildAvm1Units(files, parseAvm1Dump(swf(8, tags)));
        const ids = units.map((u) => u.id.toLowerCase());
        expect(new Set(ids).size).toBe(ids.length);
        for (const u of units) expect(u.id).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);
      }),
      fcConfig,
    );
  });
});

describe('linkage names (ExportAssets) for startAvm1', () => {
  const exportTag = (pairs: Array<[number, string]>): string =>
    `<item type="ExportAssetsTag"><tags>${pairs.map(([id]) => `<item>${id}</item>`).join('')}</tags><names>${pairs.map(([, n]) => `<item>${n}</item>`).join('')}</names></item>`;

  it('reads every name of every ExportAssets tag in tag order, repeats kept (attach_movie: "Clip" is 2)', () => {
    const dump = parseAvm1Dump(swf(8, `${exportTag([[2, 'Clip'], [5, 'ball']])}<item type="ShowFrameTag"/>${exportTag([[2, 'Clip'], [7, '__Packages.A']])}`));
    expect(dump.exports).toEqual([
      { name: 'Clip', characterId: 2 }, { name: 'ball', characterId: 5 }, { name: 'Clip', characterId: 2 }, { name: '__Packages.A', characterId: 7 },
    ]);
    expect(buildAvm1Exports(dump.exports)).toEqual({ table: [['Clip', 2], ['__Packages.A', 7], ['ball', 5]], conflicts: [] });
  });

  it('keeps names equal without case that lead to one id, and leaves out names that lead to two ids', () => {
    expect(buildAvm1Exports([
      { name: 'clip', characterId: 2 }, { name: 'Clip', characterId: 2 },
      { name: 'Dup', characterId: 4 }, { name: 'dUP', characterId: 3 },
      { name: 'Same', characterId: 9 }, { name: 'Same', characterId: 8 },
    ])).toEqual({
      table: [['Clip', 2], ['clip', 2]],
      conflicts: [{ names: ['Dup', 'dUP'], characterIds: [3, 4] }, { names: ['Same'], characterIds: [8, 9] }],
    });
    // Only A-Z fold, as in the runtime: "É" and "é" are two names.
    expect(buildAvm1Exports([{ name: 'É', characterId: 1 }, { name: 'é', characterId: 2 }]).conflicts).toEqual([]);
    expect(asciiFold('AbÉz')).toBe('abÉz');
  });

  it('for any list: deterministic in any order, no folded name both in the table and in a conflict, every name accounted for', () => {
    const pair = fc.record({ name: fc.stringMatching(/^[A-Ca-c_]{1,3}$/), characterId: fc.integer({ min: 1, max: 4 }) });
    fc.assert(
      fc.property(fc.array(pair, { maxLength: 12 }), fc.integer(), (pairs, seed) => {
        const r = buildAvm1Exports(pairs);
        const shuffled = [...pairs].sort((a, b) => ((a.name.length * 31 + a.characterId + seed) % 7) - ((b.name.length * 31 + b.characterId + seed) % 7));
        expect(buildAvm1Exports(shuffled)).toEqual(r);
        const tableKeys = new Set(r.table.map(([n]) => asciiFold(n)));
        for (const c of r.conflicts) {
          expect(c.characterIds.length).toBeGreaterThan(1);
          for (const n of c.names) expect(tableKeys.has(asciiFold(n))).toBe(false);
        }
        for (const [n, id] of r.table) expect(pairs.filter((p) => asciiFold(p.name) === asciiFold(n)).every((p) => p.characterId === id)).toBe(true);
        const covered = new Set([...r.table.map(([n]) => n), ...r.conflicts.flatMap((c) => c.names)]);
        expect(covered).toEqual(new Set(pairs.map((p) => p.name)));
        expect(r.table.map(([n]) => n)).toEqual([...r.table.map(([n]) => n)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
      }),
      fcConfig,
    );
  });
});
