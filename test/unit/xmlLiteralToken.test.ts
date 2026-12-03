// An E4X XML literal is one token, so its span ends at the literal and the next member is kept. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tokenize } from '../../src/translate/tokenizer';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const kinds = (src: string): string[] => tokenize(src).map((t) => `${t.kind}:${t.text}`);

describe('E4X XML literal tokens', () => {
  it('reads an element with CDATA, a quote, a slash and a closing tag as one token', () => {
    const lit = '<script>\n  <![CDATA[ function() { var s = "a/b"; return \'x\'; } ]]>\n</script>';
    expect(kinds(`var x:XML = ${lit};`)).toEqual(['id:var', 'id:x', 'punct::', 'id:XML', 'punct:=', `xml:${lit}`, 'punct:;']);
  });
  it('reads nested, self-closing, attribute and {expression} forms', () => {
    expect(kinds('return <a href="x/y" n={v}><b/>{k > 1 ? "<" : ">"}</a>;')[1]).toBe('xml:<a href="x/y" n={v}><b/>{k > 1 ? "<" : ">"}</a>');
    expect(kinds('f(<c/>, <>t</>)')).toEqual(['id:f', 'punct:(', 'xml:<c/>', 'punct:,', 'xml:<>t</>', 'punct:)']);
  });
  it('leaves comparisons and type arguments alone', () => {
    expect(kinds('if (a <b) c = d<e;').filter((t) => t.startsWith('xml'))).toEqual([]);
    expect(kinds('var v:Vector.<int> = new <int>[1];').filter((t) => t.startsWith('xml'))).toEqual([]);
    expect(kinds('x = y < z && w > 2;').filter((t) => t.startsWith('xml'))).toEqual([]);
  });
});

describe('a field with an XML literal', () => {
  it('is translated through xmlLiteral and the next field is kept (bloonstd4 HTMLDOM)', () => {
    const src =
      'package {\n public class K {\n  public static var js:XML = <script>\n   <![CDATA[\n    function() { return document.referrer; }\n   ]]>\n  </script>;\n' +
      '  private var _referrer:String;\n  public function f():String {\n   return _referrer;\n  }\n }\n}\n';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(c.text).toContain('xmlLiteral(["<script>');
    expect(c.text).toContain('</script>"], [])');
    expect(c.text).toContain('private declare _referrer: string | null;');
    expect(c.text).toContain('return this._referrer;');
  });
});
