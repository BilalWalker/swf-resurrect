// E4X filter predicates `x.(pred)` (translate D11), run against test/support/xmlStub.
import { describe, expect, it } from 'vitest';
import { translateMain } from '../support/e4xHarness';
import { XML } from '../support/xmlStub';

const FN = (sig: string, body: string): string => `      public function ${sig}\n      {\n${body}\n      }`;
const DOC = '<lvl><e id="1" k="a"><w>3</w></e><e id="2" k="b"><w>9</w></e><f id="2"/></lvl>';

describe('E4X filter (D11)', () => {
  it('reads @a, called XML methods and child names from the item; locals and members from the scope', () => {
    const r = translateMain(
      [
        '      public var want:String = "b";',
        FN('byId(x:XML, id:int) : String', '         return String(x.e.(@id == id).@k);'),
        FN('heavy(x:XML) : int', '         return x.e.(w > 5).length();'),
        FN('named(x:XML) : int', '         return x.*.(name() == "f").length();'),
        FN('member(x:XML) : String', '         return String(x.e.(@k == want).@id);'),
        FN('nested(x:XML) : int', '         return x.(e.(@id == 2).length() > 0).length();'),
      ].join('\n'),
    );
    expect(r.diagnostics.filter((d) => d.kind === 'unsupported-construct' || d.kind === 'unresolved-identifier')).toEqual([]);
    expect(r.text).toContain('x.e.$filter((__e: any) => __e.$attr("id") == id).$attr("k")');
    expect(r.text).toContain('x.e.$filter((__e: any) => __e.$child("w") > 5).length()');
    expect(r.text).toContain('x.$children().$filter((__e: any) => __e.name() == "f").length()');
    expect(r.text).toContain('__e.$attr("k") == this.want');
    const m = new r.Main();
    const x = new XML(DOC);
    expect(m.byId(x, 2)).toBe('b');
    expect(m.heavy(x)).toBe(1);
    expect(m.named(x)).toBe(1);
    expect(m.member(x)).toBe('2');
    expect(m.nested(x)).toBe(1);
  });

  it('still refuses a bare @ outside a filter', () => {
    const r = translateMain(FN('f(o:Object) : *', '         return o[@a];'));
    const reasons = r.diagnostics.filter((d) => d.kind === 'unsupported-construct').map((d) => d.message);
    expect(reasons.some((m) => m.includes('E4X or namespace syntax'))).toBe(true);
  });
});
