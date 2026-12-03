// A name two wildcard imports match is bound when the matches are copies of one class. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;
const msg = (pkg: string, extra = ''): string =>
  `package ${pkg}\n{\n   public class Msg\n   {\n      public static const SAVE_OK:String = "save ok";\n${extra}   }\n}\n`;
const main =
  'package\n{\n   import a.mynk.*;\n   import a.mynk.shared.*;\n   public class Main\n   {\n      public function f():String\n      {\n         return Msg.SAVE_OK;\n      }\n   }\n}\n';

function run(extra: string) {
  return planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.mynk.Msg', source: msg('a.mynk', extra) },
      { className: 'a.mynk.shared.Msg', source: msg('a.mynk.shared', extra) },
    ],
    sc,
    tsSyntaxCheck,
  ).classes.find((c) => c.className === 'Main');
}

describe('a name two wildcard imports match', () => {
  it('is bound to the first when the matches are copies (bloonstd4 Msg)', () => {
    const c = run('');
    expect(c?.text).toContain("import { Msg } from './a/mynk/Msg';");
    expect(c?.text).toContain('return Msg.SAVE_OK;');
    expect(c?.diagnostics.some((d) => d.message.includes('copies of one class'))).toBe(true);
  });
  it('stays ambiguous when the copies hold a mutable static', () => {
    const c = run('      public static var count:int;\n');
    expect(c?.text).not.toContain('import { Msg }');
    expect(c?.diagnostics.some((d) => d.message.includes('is ambiguous between'))).toBe(true);
  });
});
