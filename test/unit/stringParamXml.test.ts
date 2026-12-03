// A String parameter given an XML or XMLList holds its text: AVM2 converts the argument to the declared type on the
// call. mario_crossover_3 LevelData: `LevelID.getWorldNumber(_loc2_.@ID)` with `getWorldNumber(param1:String)`.
// Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { XML, isXMLValue } from '../../template/shim/XML';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const ids =
  'package a\n{\n   public class Ids\n   {\n' +
  '      public static function world(id:String, n:int = 0, rest:Object = null) : int\n      {\n         return int(id.substr(0, id.indexOf("-")));\n      }\n' +
  '      public function Ids(name:String)\n      {\n         super();\n         trace(name.length);\n      }\n' +
  '      public function untyped(v:*, x:XML) : void\n      {\n      }\n' +
  '   }\n}\n';

const main =
  'package\n{\n   import a.Ids;\n   public class Main\n   {\n' +
  '      public function f(x:XML) : int\n      {\n         return Ids.world(x.@ID);\n      }\n' +
  '   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Ids', source: ids },
    ],
    sc,
    tsSyntaxCheck,
  );
  const text = out.classes.find((c) => c.className === 'a.Ids')?.text ?? '';
  expect(text).toContain('class Ids');
  return text;
}

describe('a String parameter given an XML value', () => {
  it('converts the XML value to its text on entry, in methods and constructors', () => {
    const text = run();
    expect(text).toContain('if (isXMLValue(id)) id = String(id);');
    expect(text).toContain('if (isXMLValue(name)) name = String(name);');
    expect(text).toMatch(/import \{[^}]*\bisXMLValue\b[^}]*\}/);
  });

  it('leaves parameters of other types alone', () => {
    const text = run();
    expect(text).not.toContain('isXMLValue(rest)');
    expect(text).not.toContain('isXMLValue(v)');
    expect(text).not.toContain('isXMLValue(x)');
  });

  it('adds no check, and no import, in a program that can make no XML value', () => {
    const plain = 'package\n{\n   import a.Ids;\n   public class Main\n   {\n      public function f(s:String) : int\n      {\n         return Ids.world(s);\n      }\n   }\n}\n';
    const out = planTranslate(
      [
        { className: 'Main', source: plain },
        { className: 'a.Ids', source: ids.replace(', x:XML', '') },
      ],
      sc,
      tsSyntaxCheck,
    );
    const text = out.classes.find((c) => c.className === 'a.Ids')?.text ?? '';
    expect(text).toContain('class Ids');
    expect(text).not.toContain('isXMLValue');
  });

  it('gives the attribute text that String methods work on', () => {
    const level = new XML('<LEVEL ID="3-2"/>');
    let id: unknown = (level as unknown as { $attr(n: string): unknown }).$attr('ID');
    expect(isXMLValue(id)).toBe(true);
    if (isXMLValue(id)) id = String(id);
    expect(id).toBe('3-2');
    expect((id as string).indexOf('-')).toBe(1);
  });
});
