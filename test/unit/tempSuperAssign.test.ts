// FFDec's autoDeobfuscate writes `super.scaleX = super.scaleY = 1;` as `var _temp_1:* = this; super.scaleY = 1;
// _temp_1.super.scaleX = 1;` (fl.core.UIComponent in jacksmith-14015, papasfreezeria, ssf2). Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'C' } } } as unknown as SceneJson;
const src =
  'package\n{\n   import flash.display.Sprite;\n   public class C extends Sprite\n   {\n' +
  '      public function C()\n      {\n         super();\n         var _temp_1:* = this;\n         super.scaleY = 1;\n         _temp_1.super.scaleX = 1;\n         var o:Object = {};\n         o.x = _temp_1.x;\n      }\n   }\n}\n';

describe('a local followed by .super. (FFDec temp of this)', () => {
  it('is written as super', () => {
    const text = planTranslate([{ className: 'C', source: src }], sc, tsSyntaxCheck).classes[0].text;
    expect(text).toContain('super.scaleY = 1;');
    expect(text).toContain('super.scaleX = 1;');
    expect(text).not.toContain('.super.');
    expect(text).toContain('o.x = _temp_1.x;');
  });
});
