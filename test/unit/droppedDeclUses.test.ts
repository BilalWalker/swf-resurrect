// A statement that uses a local whose declaration is left untranslated is left untranslated too. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const SRC = `package {
 import flash.utils.describeType;
 public class K {
  public var n:int = 0;
  public function init(o:Object):void {
   var constant:XML = null;
   var name:String = null;
   var foleyType:XML = describeType(K);
   for each(constant in foleyType.constant) {
    name = constant.@name;
    n++;
   }
   if (foleyType != null) { n = 1; }
   var copy:* = foleyType;
   trace(copy);
   o.foleyType = 2;
   n = 5;
  }
  public function other():void {
   var foleyType:int = 3;
   n = foleyType;
  }
 }
}
`;

describe('uses of a dropped declaration', () => {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
  const c = planTranslate([{ className: 'K', source: SRC }], sc, tsSyntaxCheck).classes[0];
  it('drops the loop, the if and the var that read it, and through that var its own uses', () => {
    expect(c.text).toContain('// AS3: for each(constant in foleyType.constant)');
    expect(c.text).toContain('// AS3: if (foleyType != null) { n = 1; }');
    expect(c.text).toContain('// AS3: var copy:* = foleyType;');
    expect(c.text).toContain('// AS3: trace(copy);');
    const reasons = c.diagnostics.filter((d) => d.kind === 'unsupported-construct').map((d) => d.message);
    expect(reasons.some((m) => m.includes('uses "foleyType", whose declaration is not translated'))).toBe(true);
    expect(reasons.some((m) => m.includes('uses "copy", whose declaration is not translated'))).toBe(true);
  });
  it('keeps statements that do not use it, member names, and other functions', () => {
    expect(c.text).toContain('var name: string | null = null;');
    expect(c.text).toContain('o.foleyType = 2;');
    expect(c.text).toContain('this.n = 5;');
    expect(c.text).toContain('var foleyType: number = 3;');
    expect(c.text).toContain('this.n = foleyType;');
    expect(tsSyntaxCheck(c.text)).toEqual([]);
  });
});
