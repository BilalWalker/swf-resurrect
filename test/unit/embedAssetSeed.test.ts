// Asset classes with [Embed] metadata are kept, though only a name built at run time reaches them.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { hasEmbedMetadata } from '../../src/translate/classNameLiterals';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const SOUND = `package
{
   import flash.media.Sound;
   [Embed(source="/_assets/26_BGM0.mp3")]
   public dynamic class BGM0 extends Sound
   {
      public function BGM0()
      {
         super();
      }
   }
}`;
const LOOPER = `package
{
   import flash.utils.getDefinitionByName;
   public class Looper
   {
      public var a:Array = [];
      public function Looper(n:int)
      {
         var i:int = 0;
         while (i < n) { a[i] = Class(getDefinitionByName("BGM" + i)); i++; }
      }
   }
}`;
const UNUSED = `package
{
   public class Unused
   {
      public function Unused() {}
   }
}`;

describe('[Embed] asset classes seed the closure', () => {
  it('recognises the metadata and nothing else', () => {
    expect(hasEmbedMetadata(SOUND)).toBe(true);
    expect(hasEmbedMetadata(LOOPER)).toBe(false);
    expect(hasEmbedMetadata('// [Embed(source="x")]\nclass A {}')).toBe(false);
  });
  it('keeps BGM0, which only a run-time name reaches, and drops an unreached class', () => {
    const scene = { formatVersion: 3, rootSymbolId: 0, symbols: { '0': { type: 'sprite', className: 'Looper', frameCount: 1, labels: [], frames: [[]] } } } as unknown as SceneJson;
    const sources = [{ className: 'BGM0', source: SOUND }, { className: 'Looper', source: LOOPER }, { className: 'Unused', source: UNUSED }];
    expect(planTranslate(sources, scene, tsSyntaxCheck).classes.map((c) => c.className)).toEqual(['BGM0', 'Looper']);
    expect(planTranslate(sources, scene, tsSyntaxCheck, [], undefined, 'symbols').classes.map((c) => c.className)).toEqual(['Looper']);
  });
});
