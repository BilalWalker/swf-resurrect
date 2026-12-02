// Dynamic and input text fields (DefineEditText that is not static): reader, converter and Scene_JSON.
import { describe, expect, it } from 'vitest';
import { convertModel, textSymbol } from '../../src/convert/convertModel';
import { htmlToPlainText, parseStructure } from '../../src/convert/ffdecXml';
import type { TagsModel } from '../../src/convert/model';
import { validateScene } from '../../template/runtime/scene';
import type { SceneJson, SpriteSymbol } from '../../template/runtime/scene';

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

// Attribute shapes as FFDec 26.4.0 writes them (seen in the dumps of three local files).
const font = '<item type="DefineFont3Tag" fontId="195" fontName="Straker FETCH\\u0000" fontFlagsBold="false"/>';
const htmlField =
  '<item type="DefineEditTextTag" align="2" autoSize="false" border="false" characterID="196" fontHeight="480" fontId="195" ' +
  'forceWriteAsLong="true" hasFont="true" hasFontClass="false" hasLayout="true" hasMaxLength="false" hasText="true" ' +
  'hasTextColor="true" html="true" indent="0" initialText="&lt;p align=&quot;center&quot;&gt;&lt;font face=&quot;Straker&quot; ' +
  'size=&quot;24&quot;&gt;444&lt;/font&gt;&lt;/p&gt;" leading="-100" leftMargin="0" multiline="false" noSelect="false" ' +
  'password="false" readOnly="true" rightMargin="0" useOutlines="true" variableName="" wasStatic="false" wordWrap="false">' +
  '<bounds type="RECT" Xmax="1120" Xmin="-40" Ymax="580" Ymin="-40" nbits="12"/>' +
  '<textColor type="RGBA" alpha="255" blue="153" green="255" red="255"/></item>';
const inputField =
  '<item type="DefineEditTextTag" align="0" border="true" characterID="7" fontHeight="300" hasFont="false" hasLayout="false" ' +
  'hasMaxLength="false" hasText="false" hasTextColor="false" html="false" multiline="false" noSelect="false" password="false" ' +
  'readOnly="false" variableName="_root.playername" wasStatic="false" wordWrap="false">' +
  '<bounds type="RECT" Xmax="2000" Xmin="0" Ymax="400" Ymin="0" nbits="12"/></item>';

describe('htmlToPlainText', () => {
  it('drops tags, decodes entities and ends paragraphs with \\r', () => {
    expect(htmlToPlainText('<p align="center"><font size="24">444</font></p>')).toBe('444');
    expect(htmlToPlainText('<p>a &amp; b</p><p>c&lt;d&#33;</p>')).toBe('a & b\rc<d!');
    expect(htmlToPlainText('one<br/>two<BR>three')).toBe('one\rtwo\rthree');
  });
});

describe('parseStructure text fields', () => {
  it('reads box, text, size, colour, alignment and font name in px', () => {
    const s = parseStructure(dump([font, htmlField]));
    expect(s.unsupported).toEqual([]);
    expect(s.editTexts).toEqual([
      {
        id: 196,
        bounds: { xMin: -2, yMin: -2, xMax: 56, yMax: 29 },
        text: '444',
        html: true,
        size: 24,
        color: 0xffff99,
        alpha: 1,
        align: 'center',
        variable: '',
        readOnly: true,
        multiline: false,
        wordWrap: false,
        password: false,
        selectable: true,
        border: false,
        font: 'Straker FETCH',
        leftMargin: 0,
        rightMargin: 0,
        indent: 0,
        leading: -5,
      },
    ]);
  });
  it('defaults an input field without font, colour or layout to 12 px black left', () => {
    const [f] = parseStructure(dump([inputField])).editTexts;
    expect(f).toMatchObject({ id: 7, text: '', size: 12, color: 0, align: 'left', readOnly: false, variable: '_root.playername', border: true, font: '' });
  });
});

describe('convertModel text fields', () => {
  const model = (): TagsModel => {
    const s = parseStructure(dump([font, htmlField, inputField]));
    return {
      xmlVersion: { major: 4, minor: 2 },
      header: { widthPx: 100, heightPx: 100, frameRate: 12, frameCount: 1 },
      background: null,
      root: {
        declaredFrameCount: 1,
        ops: [
          { kind: 'place', depth: 1, characterId: 196, move: false, name: 'score' },
          { kind: 'place', depth: 2, characterId: 7, move: false },
          { kind: 'showFrame' },
        ],
      },
      sprites: [],
      declaredShapeIds: [],
      morphShapeIds: [],
      staticTextIds: [],
      bitmapIds: [],
      editTexts: s.editTexts,
      shapeAssets: [],
      textAssets: [],
      symbolClasses: [],
      classSources: [],
      unsupported: s.unsupported,
    };
  };
  it('writes text symbols in a formatVersion 4 scene and keeps their placements', () => {
    const r = convertModel(model());
    expect(r.scene.formatVersion).toBe(4);
    expect(r.scene.symbols['196']).toEqual({
      type: 'text',
      box: { x: -2, y: -2, width: 58, height: 31 },
      text: '444',
      size: 24,
      color: 0xffff99,
      align: 'center',
      font: 'Straker FETCH',
      html: true,
      selectable: true,
    });
    expect(r.scene.symbols['7']).toEqual({
      type: 'text',
      box: { x: 0, y: 0, width: 100, height: 20 },
      text: '',
      size: 12,
      color: 0,
      align: 'left',
      variable: '_root.playername',
      input: true,
      selectable: true,
      border: true,
    });
    expect((r.scene.symbols['0'] as SpriteSymbol).frames[0].map((e) => [e.symbolId, e.name])).toEqual([[196, 'score'], [7, '']]);
    expect(r.stats.placementsDropped).toBe(0);
  });
  it('names what is not drawn as text Named_Limits of the field', () => {
    const msgs = convertModel(model()).unsupported.filter((u) => u.kind === 'text').map((u) => [u.id, u.message]);
    expect(msgs).toContainEqual([196, 'text field 196: HTML text is drawn as plain text; its tags and per-run formats are not kept']);
    expect(msgs).toContainEqual([196, 'text field 196: drawn with a browser font in place of "Straker FETCH"; glyph shapes and metrics differ from Flash']);
    expect(msgs).toContainEqual([196, 'text field 196: leading, indent and margins are not drawn']);
    expect(msgs).toContainEqual([7, 'text field 7: border and background are not drawn']);
  });
});

describe('validateScene text symbols', () => {
  const scene = (sym: unknown, formatVersion = 4): unknown => ({
    formatVersion,
    stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 12 },
    rootSymbolId: 0,
    symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]], labels: [] }, '5': sym },
  });
  const ok = textSymbol({
    id: 5, bounds: { xMin: 0, yMin: 0, xMax: 10, yMax: 5 }, text: 'x', html: false, size: 10, color: 1, alpha: 1, align: 'right',
    variable: 'v', readOnly: false, multiline: true, wordWrap: false, password: false, selectable: false, border: false, font: '',
    leftMargin: 0, rightMargin: 0, indent: 0, leading: 0, maxLength: 3,
  });
  it('accepts a text symbol in formatVersion 4 only', () => {
    expect(() => validateScene(scene(ok))).not.toThrow();
    expect(() => validateScene(scene(ok, 3))).toThrow(/needs formatVersion 4/);
  });
  it('rejects a bad alignment, colour or flag', () => {
    expect(() => validateScene(scene({ ...ok, align: 'middle' }))).toThrow(/align/);
    expect(() => validateScene(scene({ ...ok, color: 0x1000000 }))).toThrow(/color/);
    expect(() => validateScene(scene({ ...ok, input: false }))).toThrow(/input/);
  });
  it('maxChars and multiline are kept', () => {
    expect(ok).toMatchObject({ maxChars: 3, multiline: true, input: true, variable: 'v' });
    expect((scene(ok) as SceneJson).symbols['5']).toBe(ok);
  });
});
