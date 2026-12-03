// E4X attributes (translate D11): read, write and delete, run against the Shim's XML.
import { describe, expect, it } from 'vitest';
import { translateMain } from '../support/e4xHarness';
import { XML } from '../../template/shim/XML';

const FN = (sig: string, body: string): string => `      public function ${sig}\n      {\n${body}\n      }`;

describe('E4X attributes (D11)', () => {
  it('reads .@a, .@* and .@[e]', () => {
    const r = translateMain(
      [
        FN('v(x:XML) : Number', '         return Number(x.@v);'),
        FN('count(x:XML) : int', '         return x.@*.length();'),
        FN('byName(x:XML, n:String) : String', '         return String(x.item.@[n]);'),
      ].join('\n'),
    );
    expect(r.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(r.text).toContain('Number(x.$attr("v"))');
    expect(r.text).toContain('x.$attr("*").length()');
    expect(r.text).toContain('x.item.$attr(n)');
    const m = new r.Main();
    expect(m.v(new XML('<lvl v="1.5" w="2"/>'))).toBe(1.5);
    expect(m.count(new XML('<lvl v="1.5" w="2"/>'))).toBe(2);
    expect(m.byName(new XML('<a><item id="7"/></a>'), 'id')).toBe('7');
  });

  it('compares an attribute with a number as AS3 does', () => {
    const r = translateMain(FN('isOne(x:XML) : Boolean', '         return x.@id == 1;'));
    expect(new r.Main().isOne(new XML('<a id="1"/>'))).toBe(true);
  });

  it('writes .@a = v and deletes .@a', () => {
    const r = translateMain(
      FN('set(x:XML) : String', '         x.@id = 5;\n         x.item.@name = "n" + 1;\n         delete x.@gone;\n         return x.toXMLString();'),
    );
    expect(r.text).toContain('x.$setAttr("id", 5);');
    expect(r.text).toContain('x.item.$setAttr("name", "n" + 1);');
    expect(r.text).toContain('x.$deleteAttr("gone");');
    expect(new r.Main().set(new XML('<a gone="1"><item/></a>'))).toBe('<a id="5">\n  <item name="n1"/>\n</a>');
  });

  it('leaves a compound assignment to an attribute untranslated', () => {
    const r = translateMain(FN('inc(x:XML) : void', '         x.@n += 1;'));
    expect(r.diagnostics.some((d) => d.message.includes('"+=" on an E4X attribute'))).toBe(true);
  });
});
