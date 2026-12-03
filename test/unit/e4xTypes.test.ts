// E4X first version (translate D11): XML and XMLList types, `new XML`, the `XML(v)` and `XMLList(v)` conversions,
// and plain child access, which the Shim's Proxy answers at run time. Run against test/support/xmlStub.
import { describe, expect, it } from 'vitest';
import { translateMain } from '../support/e4xHarness';

const PLUGINS = '<data><Plugins><Plugin id="a"/><Plugin id="b"/></Plugins><title>PvZ</title></data>';

describe('E4X types and conversions (D11)', () => {
  it('translates XML-typed declarations, new XML and plain child access', () => {
    const r = translateMain(
      '      public function count(s:String) : int\n      {\n         var xml:XML = new XML(s);\n' +
        '         var len:int = int(xml.Plugins.Plugin.length());\n         return len;\n      }\n' +
        '      public function title(s:String) : String\n      {\n         var x:XML = XML(s);\n         return String(x.title);\n      }',
    );
    expect(r.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(r.text).toContain('var xml: XML | null = new XML(s);');
    expect(r.text).toContain('toXML(s)');
    expect(r.text).toMatch(/import \{[^}]*\bXML\b[^}]*\} from '\.\.?\/shim'/);
    expect(r.text).toMatch(/import \{[^}]*\btoXML\b[^}]*\} from '\.\.?\/shim'/);
    const m = new r.Main();
    expect(m.count(PLUGINS)).toBe(2);
    expect(m.title(PLUGINS)).toBe('PvZ');
  });

  it('translates XMLList(v) as toXMLList(v)', () => {
    const r = translateMain('      public function n(s:String) : int\n      {\n         var l:XMLList = XMLList(s);\n         return l.length();\n      }');
    expect(r.text).toContain('var l: XMLList | null = toXMLList(s);');
    expect(new r.Main().n('<a/><b/><c/>')).toBe(3);
  });
});
