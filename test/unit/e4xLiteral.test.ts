// E4X literals `<a b={e}>{e}</a>` and `<>…</>` (translate D11), run against the Shim's XML.
import { describe, expect, it } from 'vitest';
import { splitXmlLiteral } from '../../src/translate/rewrite';
import { translateMain } from '../support/e4xHarness';

const FN = (sig: string, body: string): string => `      public function ${sig}\n      {\n${body}\n      }`;

describe('E4X literals (D11)', () => {
  it('splits at {…} outside quoted attribute values, comments and CDATA', () => {
    expect(splitXmlLiteral('<a b={x} c="{y}">{f("}")}<!-- {z} --><![CDATA[{w}]]></a>')).toEqual({
      parts: ['<a b=', ' c="{y}">', '<!-- {z} --><![CDATA[{w}]]></a>'],
      exprs: [
        { text: 'x', offset: 6 },
        { text: 'f("}")', offset: 18 },
      ],
    });
  });

  it('builds XML from a literal with attribute and text values rewritten in scope', () => {
    const r = translateMain(
      [
        '      public var level:int = 4;',
        FN('make(name:String) : String', '         var x:XML = <save lvl={level} who={name}><note>{name + "!"}</note></save>;\n         return x.toXMLString();'),
        FN('plain() : int', '         var x:XML = <a><b/><b/></a>;\n         return x.b.length();'),
        FN('list() : int', '         var l:XMLList = <><i/><i/><i/></>;\n         return l.length();'),
      ].join('\n'),
    );
    expect(r.diagnostics.filter((d) => d.kind === 'unsupported-construct' || d.kind === 'unresolved-identifier')).toEqual([]);
    expect(r.text).toContain('xmlLiteral(["<save lvl=", " who=", "><note>", "</note></save>"], [this.level, name, name + "!"])');
    const m = new r.Main();
    expect(m.make('a<b')).toBe('<save lvl="4" who="a&lt;b">\n  <note>a&lt;b!</note>\n</save>') // AS3 prettyPrinting, indent 2;
    expect(m.plain()).toBe(2);
    expect(m.list()).toBe(3);
  });

  it('leaves an append with += untranslated', () => {
    const r = translateMain(FN('f(x:XML) : void', '         x.items += <item/>;'));
    const reasons = r.diagnostics.filter((d) => d.kind === 'unsupported-construct').map((d) => d.message);
    expect(reasons.some((m) => m.includes('E4X append "+="'))).toBe(true);
  });
});
