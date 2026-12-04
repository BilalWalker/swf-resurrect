// A Dictionary reached through a chain that starts at a static field of a class of the program gets the Map
// rewrite, as a chain that starts at `this` or a local does: `Main.instance.factory.table[k]`. A converted game
// reads its weapon table this way; left as index syntax the read gave undefined. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const main =
  'package\n{\n   import a.Factory;\n   import a.User;\n   import flash.utils.Dictionary;\n   public class Main\n   {\n' +
  '      public static var instance:Main;\n' +
  '      public static var shared:Dictionary = new Dictionary();\n' +
  '      public static var loose:Object = {};\n' +
  '      public var factory:Factory = new Factory();\n' +
  '      public var names:Array = [];\n' +
  '      public var user:User = new User();\n' +
  '   }\n}\n';
const factory =
  'package a\n{\n   import flash.utils.Dictionary;\n   public class Factory\n   {\n' +
  '      public var table:Dictionary = new Dictionary();\n' +
  '   }\n}\n';
const user =
  'package a\n{\n   public class User\n   {\n' +
  '      public function read() : Object\n      {\n         return Main.instance.factory.table["k"];\n      }\n' +
  '      public function store(o:Object) : void\n      {\n         Main.instance.factory.table[o] = 1;\n         Main.shared[o] = 2;\n      }\n' +
  '      public function direct(o:Object) : Object\n      {\n         return Main.shared[o];\n      }\n' +
  '      public function plain(i:int) : Object\n      {\n         return Main.instance.names[i];\n      }\n' +
  '      public function untyped(k:String) : Object\n      {\n         return Main.loose[k];\n      }\n' +
  '      public function shadow(Main:Object) : Object\n      {\n         return Main.shared["k"];\n      }\n' +
  '   }\n}\n';

function text(name: string): string {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Factory', source: factory },
      { className: 'a.User', source: user },
    ],
    sc,
    tsSyntaxCheck,
  );
  return out.classes.find((c) => c.className === name)?.text ?? '';
}

describe('a Dictionary reached from a static field of a class', () => {
  it('reads through the chain with get', () => {
    expect(text('a.User')).toContain('Main.instance.factory.table.get("k")');
  });

  it('stores through the chain with set', () => {
    const t = text('a.User');
    expect(t).toContain('Main.instance.factory.table.set(o, 1)');
    expect(t).toContain('Main.shared.set(o, 2)');
  });

  it('reads a static Dictionary field of another class with get', () => {
    expect(text('a.User')).toContain('Main.shared.get(o)');
  });

  it('leaves a chain that ends at an Array as index syntax', () => {
    expect(text('a.User')).toContain('Main.instance.names[i]');
  });

  it('leaves an untyped static as index syntax', () => {
    expect(text('a.User')).toContain('Main.loose[k]');
  });

  it('leaves a parameter that hides the class name as index syntax', () => {
    expect(text('a.User')).toContain('Main.shared["k"]');
  });
});
