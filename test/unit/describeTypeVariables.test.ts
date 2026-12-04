// describeType lists public variables (real-games Requirement 18.8, D39, owner decision 16): a clone helper that walks
// `describeType(obj).variable` copies the fields of an object, inherited ones included. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { buildClassesTs } from '../../src/emit/planEmit';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';
import { XML, XMLList, isXMLValue, toXML, toXMLList, xmlLiteral } from '../../template/shim/XML';
import { getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions } from '../../template/shim/utils';
import { takeNamedLimits, namedLimit } from '../../template/shim/errorSink';

const BASE = `package game
{
   public class Base
   {
      public var id:int = 1;
      public var owner:Base;
      protected var hidden:int = 7;
      public static var made:int = 0;
   }
}
`;

const SHOT = `package game
{
   import flash.utils.describeType;
   public class Shot extends Base
   {
      public var projectile:String = "dart";
      public var speed:Number = 2.5;
      public var tags:Array;
      public const KIND:int = 3;
      private var secret:int = 9;
      internal var near:int = 4;
      public static var count:int = 0;
      public function get twice():Number { return speed * 2; }
      public static function clone(src:Object):Object
      {
         var out:Object = new (src.constructor)();
         for each (var v:XML in describeType(src).variable) out[v.@name] = src[v.@name];
         return out;
      }
      public static function listed(v:*):Array
      {
         var out:Array = [];
         for each (var c:XML in describeType(v).variable) out.push(c.@name + ":" + c.@type);
         return out;
      }
      public static function deep(v:*):int { return describeType(v)..variable.length(); }
      public static function attrs(v:*):String { return describeType(v).variable[0].toXMLString(); }
   }
}
`;

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Shot' } } } as unknown as SceneJson;

describe('describeType lists public variables', () => {
  const out = planTranslate([{ className: 'game.Base', source: BASE }, { className: 'game.Shot', source: SHOT }], scene, tsSyntaxCheck);
  const base = out.classes.find((c) => c.className === 'game.Base')!;
  const shot = out.classes.find((c) => c.className === 'game.Shot')!;

  it('records each public var with its Flash type name, static or not, and no private, protected or internal one', () => {
    expect(base.constants).toEqual([
      { name: 'id', type: 'int', isStatic: false, variable: true },
      { name: 'owner', type: 'game::Base', isStatic: false, variable: true },
      { name: 'made', type: 'int', isStatic: true, variable: true },
    ]);
    expect(shot.constants).toEqual([
      { name: 'projectile', type: 'String', isStatic: false, variable: true },
      { name: 'speed', type: 'Number', isStatic: false, variable: true },
      { name: 'tags', type: 'Array', isStatic: false, variable: true },
      { name: 'KIND', type: 'int', isStatic: false },
      { name: 'count', type: 'int', isStatic: true, variable: true },
      { name: 'twice', type: 'Number', isStatic: false, access: 'readonly' },
    ]);
  });

  describe('at run time', () => {
    const constants = new Map([['game.Base', base.constants ?? []], ['game.Shot', shot.constants ?? []]]);
    const classesTs = buildClassesTs(scene, ['game.Base', 'game.Shot'], new Set(), new Map(), true, new Map(), [], constants);
    const shim = {
      XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue, trace: () => undefined,
      getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions,
    };
    const { Base } = evalTranslated(base.text, { '../../shim': shim });
    const { Shot } = evalTranslated(shot.text, { '../../shim': shim, './Base': { Base } });
    evalTranslated(classesTs, { '../shim': shim, '../shim/errorSink': { namedLimit }, './game/Base': { Base }, './game/Shot': { Shot } });

    it('writes classes.ts that parses', () => {
      expect(tsSyntaxCheck(classesTs)).toEqual([]);
      expect(tsSyntaxCheck(shot.text)).toEqual([]);
    });

    it('lists the instance variables of the class, then of its bases, with name and type', () => {
      expect(Shot.listed(new Shot())).toEqual(['projectile:String', 'speed:Number', 'tags:Array', 'id:int', 'owner:game::Base']);
      expect(Shot.listed(new Base())).toEqual(['id:int', 'owner:game::Base']);
      expect(Shot.deep(new Shot())).toBe(5);
      expect(Shot.attrs(new Shot())).toBe('<variable name="projectile" type="String"/>');
    });

    it('lists the static variables of a class for the class itself, not the inherited ones', () => {
      expect(Shot.listed(Shot)).toEqual(['count:int']);
      expect(Shot.listed(Base)).toEqual(['made:int']);
    });

    it('lets a clone helper copy every public field, inherited ones included', () => {
      const src = new Shot();
      src.projectile = 'bomb';
      src.speed = 9;
      src.tags = ['a'];
      src.id = 42;
      src.owner = new Base();
      const copy = Shot.clone(src);
      expect(copy).not.toBe(src);
      expect(copy).toBeInstanceOf(Shot);
      expect([copy.projectile, copy.speed, copy.id]).toEqual(['bomb', 9, 42]);
      expect(copy.tags).toBe(src.tags);
      expect(copy.owner).toBe(src.owner);
    });

    it('keeps constants out of the variable list and still records the Named_Limit, which no longer names variables', () => {
      takeNamedLimits();
      expect(Shot.listed(new Shot())).not.toContain('KIND:int');
      const limits = takeNamedLimits();
      expect(limits.map((l) => l.id)).toEqual(['describeType-constants-only']);
      expect(limits[0]!.detail).toContain('methods, the accessors of a Flash base class');
      expect(limits[0]!.detail).not.toContain('variables, methods');
    });

    it('gives no variable for a value that is not of a translated class', () => {
      expect(Shot.listed({ a: 1 })).toEqual([]);
    });
  });
});
