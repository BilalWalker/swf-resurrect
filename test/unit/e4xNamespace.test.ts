// `x.public::name` and the other access namespaces read as `x.name` (translate D11); other namespaces stay refused.
import { describe, expect, it } from 'vitest';
import { translateMain } from '../support/e4xHarness';
import { XML } from '../../template/shim/XML';

const FN = (sig: string, body: string): string => `      public function ${sig}\n      {\n${body}\n      }`;

describe('access-namespace qualified names (D11)', () => {
  it('drops public::, internal::, protected:: and private:: after a dot', () => {
    const r = translateMain(
      [
        '      private var n:int = 3;',
        FN('a(x:XML) : String', '         return String(x.public::item.@id);'),
        FN('b(o:Object) : *', '         return o.internal::k;'),
        FN('c() : int', '         return this.private::n;'),
      ].join('\n'),
    );
    expect(r.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(r.text).toContain('x.item.$attr("id")');
    expect(r.text).toContain('o.k;');
    const m = new r.Main();
    expect(m.a(new XML('<a><item id="9"/></a>'))).toBe('9');
    expect(m.b({ k: 5 })).toBe(5);
    expect(m.c()).toBe(3);
  });

  it('leaves a user namespace untranslated', () => {
    const r = translateMain(FN('f(x:XML) : *', '         return x.ns::item;'));
    const reasons = r.diagnostics.filter((d) => d.kind === 'unsupported-construct').map((d) => d.message);
    expect(reasons.some((m) => m.includes('E4X or namespace syntax'))).toBe(true);
  });
});
