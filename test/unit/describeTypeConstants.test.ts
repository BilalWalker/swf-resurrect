// describeType, constants only (real-games Requirement 18.8, D39): the Translator reads it from the registry, Emit writes
// it into src/classes.ts, and an Enum.initEnum-style loop names each constant (mario_crossover_3). Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { DESCRIBE_TYPE_READ } from '../../src/translate/rewrite';
import { buildClassesTs } from '../../src/emit/planEmit';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';
import { XML, XMLList, isXMLValue, toXML, toXMLList, xmlLiteral } from '../../template/shim/XML';
import { getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions } from '../../template/shim/utils';
import { takeNamedLimits, namedLimit } from '../../template/shim/errorSink';

const COLOR = `package game
{
   import flash.utils.describeType;
   public class Color
   {
      public static const RED:Color = new Color();
      public static const BLUE:Color = new Color();
      public static const COUNT:int = 2;
      private static const HIDDEN:int = 1;
      public static var notConst:int;
      public const id:int = 5;
      private var _name:String;
      public function get name():String { return _name; }
      public static function init():void
      {
         var e:Color = null;
         for each (var c:XML in describeType(Color).constant)
         {
            if (c.@type != "game::Color") continue;
            e = Color[c.@name];
            e._name = c.@name;
         }
      }
      public static function listed(v:*):Array
      {
         var out:Array = [];
         for each (var c:XML in describeType(v).constant) out.push(c.@name + ":" + c.@type);
         return out;
      }
      public static function typeName(v:*):String { return describeType(v).@name; }
   }
}
`;

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Color' } } } as unknown as SceneJson;

describe('describeType, constants only', () => {
  const out = planTranslate([{ className: 'game.Color', source: COLOR }], scene, tsSyntaxCheck);
  const color = out.classes.find((c) => c.className === 'game.Color')!;

  it('is read from the registry and is no longer a statement gap', () => {
    expect(color.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(color.text).toContain(`${DESCRIBE_TYPE_READ}(Color)`);
    expect(color.text).toMatch(/import \{[^}]*getDefinitionByName[^}]*\} from '..\/..\/shim'/);
    expect(tsSyntaxCheck(color.text)).toEqual([]);
    // An attribute stored into a String field through a typed local is its text, as AVM2 stores it.
    expect(color.text).toContain('e._name = String(c.$attr("name"));');
  });

  it('records the public constants in source order, with Flash type names', () => {
    // The public variable is recorded too, marked as one (owner decision 16), and the public instance accessor
    // (owner decision 17); private members are not.
    expect(color.constants).toEqual([
      { name: 'RED', type: 'game::Color', isStatic: true },
      { name: 'BLUE', type: 'game::Color', isStatic: true },
      { name: 'COUNT', type: 'int', isStatic: true },
      { name: 'notConst', type: 'int', isStatic: true, variable: true },
      { name: 'id', type: 'int', isStatic: false },
      { name: 'name', type: 'String', isStatic: false, access: 'readonly' },
    ]);
  });

  it('runs: classes.ts registers describeType, and an initEnum loop names each constant', () => {
    const classesTs = buildClassesTs(scene, ['game.Color'], new Set(), new Map(), true, new Map(), [], new Map([['game.Color', color.constants ?? []]]));
    expect(classesTs).toContain('"flash.utils.describeType": describeType,');
    expect(tsSyntaxCheck(classesTs)).toEqual([]);
    const shim = {
      XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue, trace: () => undefined,
      getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions,
    };
    const { Color } = evalTranslated(color.text, { '../../shim': shim });
    evalTranslated(classesTs, { '../shim': shim, '../shim/errorSink': { namedLimit }, './game/Color': { Color } });
    takeNamedLimits();
    expect(Color.listed(Color)).toEqual(['RED:game::Color', 'BLUE:game::Color', 'COUNT:int']);
    expect(Color.listed(Color.RED)).toEqual(['id:int']);
    expect(String(Color.typeName(Color))).toBe('game::Color');
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['describeType-constants-only']);
    Color.init();
    expect(Color.RED.name).toBe('RED');
    expect(Color.BLUE.name.toLowerCase()).toBe('blue');
    expect(Color.listed({})).toEqual([]);
  });

  it('gives the constants to the descendant form `describeType(cls)..constant` too (mario_crossover_3 CharacterInfo)', () => {
    const INFO = `package game
{
   import flash.utils.describeType;
   public class Info
   {
      private static var ctr:int = -1;
      public static const IND_NUM:int = ctr = ctr + 1;
      public static const Mario:Array = [1, "Mario"];
      public static const Luigi:Array = [0, "Luigi"];
      private static var _arr:Array = [];
      public static function initiate():Array
      {
         var list:XMLList = describeType(Info)..constant;
         var n:int = list.length();
         if (!n) throw new Error("cannot initiate");
         for (var i:int = 0; i < n; i++) if (list[i].@type == "Array") _arr.push(Info[list[i].@name]);
         return _arr;
      }
   }
}
`;
    const infoScene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Info' } } } as unknown as SceneJson;
    const info = planTranslate([{ className: 'game.Info', source: INFO }], infoScene, tsSyntaxCheck).classes.find((c) => c.className === 'game.Info')!;
    expect(info.text).toContain(`${DESCRIBE_TYPE_READ}(Info).$descendants("constant")`);
    const classesTs = buildClassesTs(infoScene, ['game.Info'], new Set(), new Map(), true, new Map(), [], new Map([['game.Info', info.constants ?? []]]));
    const shim = {
      XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue, trace: () => undefined,
      getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions,
    };
    const { Info } = evalTranslated(info.text, { '../../shim': shim });
    evalTranslated(classesTs, { '../shim': shim, '../shim/errorSink': { namedLimit }, './game/Info': { Info } });
    expect(Info.initiate()).toEqual([[1, 'Mario'], [0, 'Luigi']]);
    takeNamedLimits();
  });

  describe('public static accessors of a class (owner decision 12)', () => {
    const SETTINGS = `package game
{
   import flash.utils.describeType;
   public class Settings
   {
      private static const IND_VALUE:int = 0;
      private static const IND_NAME:int = 1;
      public static const PREFIX:String = "palette";
      private static const _paletteAll:Array = [0, "all"];
      private static const _palette8Bit:Array = [1, "8bit"];
      public static const names:Object = {};
      private static var _mode:Boolean;
      public static function initiate():Boolean
      {
         var list:XMLList = describeType(Settings)..accessor;
         var n:int = list.length();
         if (!n) throw new Error("cannot initiate");
         var name:String = null;
         for (var i:int = 0; i < n; i++)
         {
            name = list[i].@name;
            var v:Object = Settings["_" + name];
            if (name.indexOf(PREFIX) != -1 && Boolean(v)) names[v[IND_NAME]] = v[IND_VALUE];
         }
         return true;
      }
      public static function get paletteAll():int { return _paletteAll[IND_VALUE]; }
      public static function get palette8Bit():int { return _palette8Bit[IND_VALUE]; }
      public static function get mode():Boolean { return _mode; }
      public static function set mode(value:Boolean):void { _mode = value; }
      public static function set sink(value:Settings):void { }
      private static function get hidden():int { return 1; }
      public function get instanceOnly():int { return 2; }
      public static function listed():Array
      {
         var out:Array = [];
         for each (var a:XML in describeType(Settings)..accessor) out.push(a.@name + ":" + a.@access + ":" + a.@type + ":" + a.@declaredBy);
         return out;
      }
      public static function ofInstance():int { return describeType(new Settings()).accessor.length(); }
   }
}
`;
    const sScene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Settings' } } } as unknown as SceneJson;
    const settings = planTranslate([{ className: 'game.Settings', source: SETTINGS }], sScene, tsSyntaxCheck).classes.find((c) => c.className === 'game.Settings')!;

    it('stores an indexed attribute into a String local as its text', () => {
      expect(settings.text).toContain('name = String(list[i].$attr("name"));');
    });

    it('records each public static accessor once, get and set merged, after the constants', () => {
      expect(settings.constants).toEqual([
        { name: 'PREFIX', type: 'String', isStatic: true },
        { name: 'names', type: 'Object', isStatic: true },
        { name: 'paletteAll', type: 'int', isStatic: true, access: 'readonly' },
        { name: 'palette8Bit', type: 'int', isStatic: true, access: 'readonly' },
        { name: 'mode', type: 'Boolean', isStatic: true, access: 'readwrite' },
        { name: 'sink', type: 'game::Settings', isStatic: true, access: 'writeonly' },
        { name: 'instanceOnly', type: 'int', isStatic: false, access: 'readonly' },
      ]);
    });

    it('runs: a GameSettingsValues-style loop reads @name, and a get/set pair is listed once', () => {
      const classesTs = buildClassesTs(sScene, ['game.Settings'], new Set(), new Map(), true, new Map(), [], new Map([['game.Settings', settings.constants ?? []]]));
      expect(tsSyntaxCheck(classesTs)).toEqual([]);
      const shim = {
        XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue, trace: () => undefined,
        getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions,
      };
      const { Settings } = evalTranslated(settings.text, { '../../shim': shim });
      evalTranslated(classesTs, { '../shim': shim, '../shim/errorSink': { namedLimit }, './game/Settings': { Settings } });
      takeNamedLimits();
      expect(Settings.initiate()).toBe(true);
      expect(Settings.names).toEqual({ all: 0, '8bit': 1 });
      expect(Settings.listed()).toEqual([
        'paletteAll:readonly:int:game::Settings',
        'palette8Bit:readonly:int:game::Settings',
        'mode:readwrite:Boolean:game::Settings',
        'sink:writeonly:game::Settings:game::Settings',
      ]);
      // The instance lists its own accessor and none of the static ones (owner decision 17).
      expect(Settings.ofInstance()).toBe(1);
      expect(takeNamedLimits().map((l) => l.id)).toEqual(['describeType-constants-only']);
    });
  });

  it('leaves classes.ts without describeType when no class calls it', () => {
    const t = buildClassesTs(scene, ['game.Color'], new Set(), new Map(), true, new Map(), []);
    expect(t).not.toContain('describeType');
  });
});
