// An AS3 class prints as `[class Name]` (`String(C)`, `C.toString()`, concatenation); a JavaScript class prints its
// source. mario_crossover_3 `StringUtils.readClassData` takes `Class(c).toString()`, cuts 22 characters
// (`[class BackgroundInfo_`) and reads skin, theme and set numbers out of the rest; with the class source every number
// was 0, `BackgroundInfo.BG_SET_ARR` stayed empty and `LevelGraphicLayerContainer.setBackgrounds` stopped on
// "object null is not iterable". Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const asset = 'package a\n{\n   public class Info_bg_016_08_01_00\n   {\n   }\n}\n';
const reader =
  'package a\n{\n   public class Reader\n   {\n' +
  '      public static function read(c:Class) : Array\n      {\n' +
  '         var s:String = Class(c).toString();\n         s = s.substr(12,s.length - 12 - 1);\n' +
  '         return [s.substr(0,2),int(s.substr(3,3)),int(s.substr(7,2)),int(s.substr(10,2))];\n      }\n' +
  '      public static function name(c:Class) : String\n      {\n         return String(c) + "|" + c;\n      }\n   }\n}\n';
const own =
  'package a\n{\n   public class Own\n   {\n' +
  '      public static function toString() : String\n      {\n         return "mine";\n      }\n   }\n}\n';
const main =
  'package\n{\n   import a.Info_bg_016_08_01_00;\n   import a.Own;\n   import a.Reader;\n   public class Main\n   {\n' +
  '      public var r:Reader = new Reader();\n      public var c:Class = Info_bg_016_08_01_00;\n      public var o:Class = Own;\n   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Info_bg_016_08_01_00', source: asset },
      { className: 'a.Reader', source: reader },
      { className: 'a.Own', source: own },
    ],
    sc,
    tsSyntaxCheck,
  );
  return (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
}

describe('a class prints as [class Name]', () => {
  it('writes the unqualified name as text', () => {
    expect(run()('a.Info_bg_016_08_01_00')).toContain('value: () => "[class Info_bg_016_08_01_00]"');
  });

  it('gives toString, String() and concatenation the Flash text, so names can be parsed', () => {
    const t = run();
    const { Info_bg_016_08_01_00 } = evalTranslated(t('a.Info_bg_016_08_01_00'), { '../shim': {} });
    const { Reader } = evalTranslated(t('a.Reader'), { '../shim': {} });
    expect(Reader.read(Info_bg_016_08_01_00)).toEqual(['bg', 16, 8, 1]);
    expect(Reader.name(Info_bg_016_08_01_00)).toBe('[class Info_bg_016_08_01_00]|[class Info_bg_016_08_01_00]');
  });

  it('keeps a static toString the class declares', () => {
    const t = run();
    expect(t('a.Own')).not.toContain('[class Own]');
    const { Own } = evalTranslated(t('a.Own'), { '../shim': {} });
    expect(String(Own)).toBe('mine');
  });

  it('leaves the string of an instance alone', () => {
    const t = run();
    const { Info_bg_016_08_01_00 } = evalTranslated(t('a.Info_bg_016_08_01_00'), { '../shim': {} });
    expect(String(new Info_bg_016_08_01_00())).toBe('[object Object]');
  });
});
