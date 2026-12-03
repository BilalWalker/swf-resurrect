// A loop that holds a `§§goto` is a statement gap as a whole: FFDec could not decompile its jumps, and without the
// jump that leaves it the loop could run forever. papasfreezeria `flipline.api.§_-4q§.§final catch§` froze the tab.
// Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';
import { LOOP_GOTO_REASON } from '../../src/translate/emitTs';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

// The shape FFDec wrote for papasfreezeria (names made plain): guard registers never written, and two jumps.
const main =
  'package\n{\n   public class Main\n   {\n      public var a:* = 0;\n      public var b:* = 0;\n      public var c:* = 0;\n      public var d:* = 0;\n      public var e:* = 0;\n' +
  '      public function setup(p1:*, p7:Boolean, p8:Boolean) : *\n      {\n         var _loc9_:Main = this;\n         _loc9_.a = p1;\n' +
  '         loop0:\n         while(true)\n         {\n            while(true)\n            {\n               if(!_loc10_)\n               {\n                  _loc9_.b = 2;\n                  if(_loc11_)\n                  {\n                     break;\n                  }\n               }\n' +
  '               if(!_loc10_)\n               {\n                  break;\n               }\n               addr00cf:\n               _loc9_.c = p7;\n               if(!_loc10_)\n               {\n                  break loop0;\n               }\n               §§goto(addr00e4);\n            }\n' +
  '            _loc9_.d = 4;\n            §§goto(addr00cf);\n         }\n         _loc9_.e = p8;\n         addr00e4:\n      }\n' +
  '      public function plain(n:int) : int\n      {\n         var s:int = 0;\n         while(n > 0)\n         {\n            s += n;\n            n--;\n         }\n         return s;\n      }\n' +
  '   }\n}\n';

function run() {
  const out = planTranslate([{ className: 'Main', source: main }], sc, tsSyntaxCheck);
  const c = out.classes.find((x) => x.className === 'Main');
  expect(c?.text ?? '').toContain('class Main');
  return c!;
}

describe('a loop that holds a §§goto', () => {
  it('is left out as one statement gap, with a Diagnostic that says why', () => {
    const c = run();
    expect(c.text).not.toMatch(/^\s*(loop0: )?while \(true\)/m);
    expect(c.text).toContain('// AS3:          while(true)');
    expect(c.diagnostics.some((d) => d.message.startsWith(LOOP_GOTO_REASON))).toBe(true);
  });

  it('keeps the statements before and after the loop, and loops without a jump', () => {
    const c = run();
    expect(c.text).toContain('_loc9_.a = p1;');
    expect(c.text).toContain('_loc9_.e = p8;');
    expect(c.text).toMatch(/while \(n > 0\)/);
  });

  it('returns instead of running forever', () => {
    const { Main } = evalTranslated(run().text, { '../shim': {} });
    const m = new Main();
    m.setup(1, true, true);
    expect(m.a).toBe(1);
    expect(m.e).toBe(true);
    expect(m.plain(3)).toBe(6);
  });
});
