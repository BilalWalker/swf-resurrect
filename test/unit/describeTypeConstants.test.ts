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
    expect(color.constants).toEqual([
      { name: 'RED', type: 'game::Color', isStatic: true },
      { name: 'BLUE', type: 'game::Color', isStatic: true },
      { name: 'COUNT', type: 'int', isStatic: true },
      { name: 'id', type: 'int', isStatic: false },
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

  it('leaves classes.ts without describeType when no class calls it', () => {
    const t = buildClassesTs(scene, ['game.Color'], new Set(), new Map(), true, new Map(), []);
    expect(t).not.toContain('describeType');
  });
});
