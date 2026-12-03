// An AS3 package-level function named like a word an ES module reserves (`yield`, Alchemy's sample.libgme.yield in
// mario_crossover_3) is declared as `yield$`, exported as `yield`, and imported and called as `yield$`. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { exportedNames } from '../../src/emit/exportedNames';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;
const yieldFn =
  'package a.lib\n{\n   public function yield(n:int = 1) : void\n   {\n      if(n > 1)\n      {\n         yield(n - 1);\n      }\n   }\n}\n';
const main =
  'package\n{\n   import a.lib.yield;\n   public class Main\n   {\n' +
  '      public function f() : void\n      {\n         yield(2);\n         a.lib.yield(3);\n         var o:Object = {};\n         o.yield = 1;\n      }\n   }\n}\n';

function run() {
  const out = planTranslate([{ className: 'Main', source: main }, { className: 'a.lib.yield', source: yieldFn }], sc, tsSyntaxCheck);
  return (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
}

describe('a package-level function with a module-reserved name', () => {
  it('is declared as name$ and exported under its own name', () => {
    const text = run()('a.lib.yield');
    expect(text).toContain('function yield$(n: number = 1): void {');
    expect(text).toContain('yield$(n - 1);');
    expect(text).toContain('export { yield$ as yield };');
    expect(text).not.toContain('export function yield');
    expect(exportedNames(text)).toEqual(new Set(['yield']));
    expect(tsSyntaxCheck(text)).toEqual([]);
  });

  it('is imported, called bare and called by its qualified name as name$; a property of that name stays', () => {
    const text = run()('Main');
    expect(text).toContain("import { yield as yield$ } from './a/lib/yield';");
    expect(text).toContain('yield$(2);');
    expect(text).toContain('yield$(3);');
    expect(text).toContain('o.yield = 1;');
    expect(tsSyntaxCheck(text)).toEqual([]);
  });
});
