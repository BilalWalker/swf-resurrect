// switch and try/catch/finally statements. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

function one(body: string): { text: string; kinds: string[] } {
  const src = `package {\n public class K {\n  public var n:int;\n  public function g():void {}\n${body}\n }\n}\n`;
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
  const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
  return { text: c.text, kinds: c.diagnostics.map((d) => d.kind).filter((k) => k !== 'loose-type') };
}

describe('switch', () => {
  it('keeps the cases, fallthrough, a ternary test, blocks and default, with members resolved inside', () => {
    const { text, kinds } = one(`  public function f(a:int):String {
   switch (a) {
    case 1:
    case 2:
      n = a > 1 ? 2 : 3;
      break;
    case n + 1: { trace("x"); }
      return "b";
    default:
      var local:int = a;
      n = local;
   }
   return "a";
  }`);
    expect(kinds).toEqual([]);
    expect(text).toMatch(/switch \(a\) \{\s*case 1:\s*case 2:\s*this\.n = \(a > 1 \? 2 : 3\) \| 0;\s*break;\s*case this\.n \+ 1:/);
    expect(text).toMatch(/default:\s*var local: number = a;\s*this\.n = local;/);
    expect(tsSyntaxCheck(text)).toEqual([]);
  });
});

describe('try', () => {
  it('one catch of Error catches all; several typed clauses test in order and rethrow; finally is kept', () => {
    const { text, kinds } = one(`  public function f():String {
   try {
     g();
   } catch (e:TypeError) {
     trace(e.message);
   } catch (r:RangeError) {
     return r.message;
   } finally {
     n++;
   }
   try { g(); } catch (err:Error) { n = 1; }
   try { g(); } finally { n = 2; }
   return "a";
  }`);
    expect(kinds).toEqual([]);
    expect(text).toMatch(/\} catch \(\$caught: any\) \{\s*if \(\$caught instanceof TypeError\) \{\s*var e: any = \$caught;/);
    expect(text).toMatch(/\} else if \(\$caught instanceof RangeError\) \{\s*var r: any = \$caught;\s*return r\.message;\s*\} else \{\s*throw \$caught;\s*\}/);
    expect(text).toMatch(/\} finally \{\s*this\.n\+\+;\s*\}/);
    expect(text).toMatch(/\} catch \(err: any\) \{\s*this\.n = 1;\s*\}/);
    expect(text).toMatch(/try \{\s*this\.g\(\);\s*\} finally \{\s*this\.n = 2;\s*\}/);
    expect(tsSyntaxCheck(text)).toEqual([]);
  });

  it('a catch variable is a local, not a member', () => {
    const { text } = one('  public function f():void {\n   try { g(); } catch (n:Error) { trace(n); }\n  }');
    expect(text).toContain('trace(n);');
  });
});
