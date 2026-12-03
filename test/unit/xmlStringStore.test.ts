// An E4X value stored with `=` into a local declared String is stored as its text, as AVM2 coerces on the store:
// `name = list[i].@name` (mario_crossover_3 GameSettingsValues) and `map = area.MAP` with `area` a local declared XML
// (mario_crossover_3 LevelData.getCurrentLevel, then `map.split("],")`). Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';
import { XML, XMLList, isXMLValue, toXML, toXMLList, xmlLiteral } from '../../template/shim/XML';

const LEVELS = `package game
{
   public class Levels
   {
      public static function find(xml:XML, id:String, area:String):Array
      {
         var map:String = null;
         var kind:String = null;
         var a:XML = null;
         var other:Object = null;
         for each (var l:XML in xml.*)
         {
            if (l.@ID == id)
            {
               for each (a in l.*)
               {
                  if (a.@ID == area)
                  {
                     map = a.MAP;
                     kind = a.@TYPE;
                     other = a.MAP;
                  }
               }
            }
         }
         return [map.split("],").length, kind.toUpperCase(), typeof other];
      }
   }
}
`;

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'game.Levels' } } } as unknown as SceneJson;

describe('E4X child stored into a String local', () => {
  const c = planTranslate([{ className: 'game.Levels', source: LEVELS }], scene, tsSyntaxCheck).classes.find((x) => x.className === 'game.Levels')!;

  it('is written String(...) for a local declared XML; a store into an Object slot is unchanged', () => {
    expect(c.text).toContain('map = String(a.MAP);');
    expect(c.text).toContain('kind = String(a.$attr("TYPE"));');
    expect(c.text).toContain('other = a.MAP;');
    expect(tsSyntaxCheck(c.text)).toEqual([]);
  });

  it('runs: the stored value is a string', () => {
    const shim = { XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue };
    const { Levels } = evalTranslated(c.text, { '../../shim': shim });
    const xml = new XML('<LEVELDATA><LEVEL ID="1-1"><AREA ID="a" TYPE="ground"><MAP>[1,2],[3,4],[5]</MAP></AREA></LEVEL></LEVELDATA>');
    expect(Levels.find(xml, '1-1', 'a')).toEqual([3, 'GROUND', 'object']);
  });
});
