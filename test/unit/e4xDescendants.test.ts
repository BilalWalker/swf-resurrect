// E4X descendants, children and method-named children (translate D11), run against the Shim's XML.
import { describe, expect, it } from 'vitest';
import { translateMain } from '../support/e4xHarness';
import { XML } from '../../template/shim/XML';

const FN = (sig: string, body: string): string => `      public function ${sig}\n      {\n${body}\n      }`;
const DOC = '<lvl><row><cell id="1"/><cell id="2"/></row><row><cell id="3"/><name>Bob</name></row></lvl>';

describe('E4X descendants and children (D11)', () => {
  it('reads ..a, ..*, ..@a and .*', () => {
    const r = translateMain(
      [
        FN('cells(x:XML) : int', '         return x..cell.length();'),
        FN('all(x:XML) : int', '         return x..*.length();'),
        FN('ids(x:XML) : String', '         var s:String = "";\n         for each(var a:XML in x..@id) { s += a; }\n         return s;'),
        FN('kids(x:XML) : int', '         return x.*.length();'),
        FN('lastId(x:XML) : String', '         return String(x..cell[2].@id);'),
      ].join('\n'),
    );
    expect(r.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(r.text).toContain('x.$descendants("cell").length()');
    expect(r.text).toContain('x.$descendants("*").length()');
    expect(r.text).toContain('x.$descendants("@id")');
    expect(r.text).toContain('x.$children().length()');
    const m = new r.Main();
    const x = new XML(DOC);
    expect(m.cells(x)).toBe(3);
    expect(m.all(x)).toBe(7); // as AS3: the text node of <name> counts
    expect(m.ids(x)).toBe('123');
    expect(m.kids(x)).toBe(2);
    expect(m.lastId(x)).toBe('3');
  });

  it('reads a child named like an XML method through $child on a typed receiver, and keeps calls', () => {
    const r = translateMain(FN('who(x:XML) : String', '         var row:XMLList = x.row;\n         return row.name + ":" + x.name();'));
    expect(r.text).toContain('row.$child("name")');
    expect(r.text).toContain('x.name()');
    expect(new r.Main().who(new XML(DOC))).toBe('Bob:lvl');
  });

  it('leaves untyped receivers and stores into a query untranslated or unchanged', () => {
    const r = translateMain(
      [FN('u(o:Object) : *', '         return o.name;'), FN('w(x:XML) : void', '         x..cell = 1;')].join('\n'),
    );
    expect(r.text).toContain('return o.name;');
    const reasons = r.diagnostics.filter((d) => d.kind === 'unsupported-construct').map((d) => d.message);
    expect(reasons.some((m) => m.includes('"=" on E4X ".."'))).toBe(true);
  });
});
