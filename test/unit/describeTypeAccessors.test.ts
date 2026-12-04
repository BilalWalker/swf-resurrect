// describeType of an instance lists its public accessors (real-games Requirement 18.8, D39, owner decision 17). A
// converted game keeps its values in private fields behind public get/set pairs and copies an object by walking
// `describeType(obj).variable` and then `describeType(obj).accessor`. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { buildClassesTs } from '../../src/emit/planEmit';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';
import { XML, XMLList, isXMLValue, toXML, toXMLList, xmlLiteral } from '../../template/shim/XML';
import { getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions } from '../../template/shim/utils';
import { takeNamedLimits, namedLimit } from '../../template/shim/errorSink';

const UNIT = `package game
{
   public class Unit
   {
      private var id_:String = "u";
      private var level_:int = 1;
      public var note:String = "n";
      public function get id():String { return id_; }
      public function set id(v:String):void { id_ = v; }
      public function get level():int { return level_; }
      protected function get guarded():int { return 5; }
      private function get own():int { return 6; }
      internal function get near():int { return 7; }
      public static function get shared():int { return 8; }
   }
}
`;

const WEAPON = `package game
{
   import flash.utils.describeType;
   public class Weapon extends Unit
   {
      private var range_:Number = 10;
      private var target_:Unit;
      public function get range():Number { return range_; }
      public function set range(v:Number):void { range_ = v; }
      public function get target():Unit { return target_; }
      public function set target(v:Unit):void { target_ = v; }
      public function set boost(v:int):void { range_ += v; }
      public static function clone(src:Object):Object
      {
         var x:XML = null;
         var name:String = null;
         var out:Object = new (src.constructor)();
         for each (x in describeType(src).variable)
         {
            name = x.attribute("name");
            out[name] = src[name];
         }
         for each (x in describeType(src).accessor)
         {
            name = x.attribute("name");
            if (x.@access == "readwrite") out[name] = src[name];
         }
         return out;
      }
      public static function listed(v:*):Array
      {
         var out:Array = [];
         for each (var a:XML in describeType(v).accessor) out.push(a.@name + ":" + a.@access + ":" + a.@type + ":" + a.@declaredBy);
         return out;
      }
   }
}
`;

const LATE = `package game
{
   public class Late extends Unit
   {
      private var late_:int = 0;
      public function set level(v:int):void { late_ = v; }
   }
}
`;

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Weapon' } } } as unknown as SceneJson;

describe('describeType lists the public accessors of an instance', () => {
  const unit = planTranslate([{ className: 'game.Unit', source: UNIT }], { ...scene, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Unit' } } } as unknown as SceneJson, tsSyntaxCheck).classes.find((c) => c.className === 'game.Unit')!;
  const out = planTranslate([{ className: 'game.Unit', source: UNIT }, { className: 'game.Weapon', source: WEAPON }], scene, tsSyntaxCheck);
  const weapon = out.classes.find((c) => c.className === 'game.Weapon')!;
  const late = planTranslate(
    [{ className: 'game.Unit', source: UNIT }, { className: 'game.Late', source: LATE }],
    { ...scene, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Late' } } } as unknown as SceneJson,
    tsSyntaxCheck,
  ).classes.find((c) => c.className === 'game.Late')!;

  it('records each public accessor once, with its access, and no private, protected or internal one', () => {
    expect(unit.constants).toEqual([
      { name: 'note', type: 'String', isStatic: false, variable: true },
      { name: 'id', type: 'String', isStatic: false, access: 'readwrite' },
      { name: 'level', type: 'int', isStatic: false, access: 'readonly' },
      { name: 'shared', type: 'int', isStatic: true, access: 'readonly' },
    ]);
    expect(weapon.constants).toEqual([
      { name: 'range', type: 'Number', isStatic: false, access: 'readwrite' },
      { name: 'target', type: 'game::Unit', isStatic: false, access: 'readwrite' },
      { name: 'boost', type: 'int', isStatic: false, access: 'writeonly' },
    ]);
  });

  describe('at run time', () => {
    const constants = new Map([['game.Unit', unit.constants ?? []], ['game.Weapon', weapon.constants ?? []], ['game.Late', late.constants ?? []]]);
    const classesTs = buildClassesTs(scene, ['game.Late', 'game.Unit', 'game.Weapon'], new Set(), new Map(), true, new Map(), [], constants);
    const shim = {
      XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue, trace: () => undefined,
      getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions,
    };
    const { Unit } = evalTranslated(unit.text, { '../../shim': shim });
    const { Weapon } = evalTranslated(weapon.text, { '../../shim': shim, './Unit': { Unit } });
    const { Late } = evalTranslated(late.text, { '../../shim': shim, './Unit': { Unit } });
    evalTranslated(classesTs, { '../shim': shim, '../shim/errorSink': { namedLimit }, './game/Unit': { Unit }, './game/Weapon': { Weapon }, './game/Late': { Late } });

    it('writes classes.ts that parses', () => {
      expect(tsSyntaxCheck(classesTs)).toEqual([]);
    });

    it('lists the accessors of the class, then of its bases, with name, access, type and declaredBy', () => {
      expect(Weapon.listed(new Weapon())).toEqual([
        'range:readwrite:Number:game::Weapon',
        'target:readwrite:game::Unit:game::Weapon',
        'boost:writeonly:int:game::Weapon',
        'id:readwrite:String:game::Unit',
        'level:readonly:int:game::Unit',
      ]);
      expect(Weapon.listed(new Unit())).toEqual(['id:readwrite:String:game::Unit', 'level:readonly:int:game::Unit']);
    });

    it('lists a name once when a getter and a setter sit in different classes of the chain', () => {
      expect(Weapon.listed(new Late())).toEqual(['level:readwrite:int:game::Late', 'id:readwrite:String:game::Unit']);
    });

    it('keeps static accessors for the class and instance accessors for the instance', () => {
      expect(Weapon.listed(Unit)).toEqual(['shared:readonly:int:game::Unit']);
      expect(Weapon.listed(Weapon)).toEqual([]);
    });

    it('lets a clone helper copy the values behind the accessors, inherited ones included', () => {
      const src = new Weapon();
      src.range = 70;
      src.target = new Unit();
      src.id = 'tack';
      src.note = 'kept';
      const copy = Weapon.clone(src);
      expect(copy).not.toBe(src);
      expect(copy).toBeInstanceOf(Weapon);
      expect([copy.range, copy.id, copy.note, copy.level]).toEqual([70, 'tack', 'kept', 1]);
      expect(copy.target).toBe(src.target);
    });

    it('still records the Named_Limit, which no longer names instance accessors', () => {
      takeNamedLimits();
      Weapon.listed(new Weapon());
      const limits = takeNamedLimits();
      expect(limits.map((l) => l.id)).toEqual(['describeType-constants-only']);
      expect(limits[0]!.detail).not.toContain('instance accessors');
      expect(limits[0]!.detail).toContain('the accessors of a Flash base class');
    });

    it('gives no accessor for a value that is not of a translated class', () => {
      expect(Weapon.listed({ a: 1 })).toEqual([]);
    });
  });
});
