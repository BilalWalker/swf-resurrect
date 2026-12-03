// `for each` and `for in` over null walk nothing, as in AS3; for…of over null would throw (bloonstd4 towerlist).
import { describe, expect, it } from 'vitest';
import { translateMain } from '../support/e4xHarness';

const FN = (sig: string, body: string): string => `      public function ${sig}\n      {\n${body}\n      }`;

describe('for each over null', () => {
  it('runs no iteration for a null Array, Vector, Dictionary or untyped value, and walks a set one', () => {
    const r = translateMain(
      [
        '      public var towerlist:Array;',
        '      public var d:flash.utils.Dictionary;',
        FN('arr() : int', '         var n:int = 0;\n         for each(var t:Object in towerlist) { n++; }\n         return n;'),
        FN('vec(v:Vector.<int>) : int', '         var n:int = 0;\n         for each(var t:int in v) { n += t; }\n         return n;'),
        FN('dict() : int', '         var n:int = 0;\n         for each(var t:* in d) { n++; }\n         for(var k:* in d) { n++; }\n         return n;'),
        FN('any(o:*) : int', '         var n:int = 0;\n         for each(var t:* in o) { n++; }\n         return n;'),
        FN('full() : int', '         towerlist = [1, 2, 3];\n         return arr();'),
      ].join('\n'),
    );
    expect(r.diagnostics.filter((x) => x.kind === 'unsupported-construct')).toEqual([]);
    expect(r.text).toContain('of (this.towerlist ?? [])');
    const m = new r.Main();
    expect(m.arr()).toBe(0);
    expect(m.vec(null)).toBe(0);
    expect(m.dict()).toBe(0);
    expect(m.any(undefined)).toBe(0);
    expect(m.full()).toBe(3);
  });
});
