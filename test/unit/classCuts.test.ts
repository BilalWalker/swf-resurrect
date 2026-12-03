// The owner's cut of GameMusicEmu (real-games Requirement 24.4, D38): the class becomes a stand-in with the same members,
// it records a Named_Limit when constructed, and the classes that use it are translated. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { CLASS_CUTS, classCutRule, cutStandIn, withNamedLimit } from '../../src/translate/classCuts';
import { planTranslate } from '../../src/translate/planTranslate';
import { classCutProblems } from '../../src/pipeline/pipeline';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const EMU = `package com.gme
{
   import flash.events.EventDispatcher;
   import flash.utils.ByteArray;
   import com.other.Song;
   import sample.libgme.CModule;

   public class GameMusicEmu extends EventDispatcher
   {
      public static const SAMPLE_RATE:int = 44100;
      public static const BYTES_PER_SECOND:int = SAMPLE_RATE * 8;
      private static const READ:int = Song.CYCLE;
      public static const OTHER:int = Song.CYCLE;
      public var currentSong:Song;
      public var port1:int = -1;
      private var bufPtr:int;
      public function GameMusicEmu(param1:int)
      {
         super();
         bufPtr = CModule.malloc(16);
      }
      public static function bytesToMs(param1:uint) : int { return param1 / 176; }
      public function get isPlaying() : Boolean { return libgme.playing(bufPtr); }
      public function get volume() : Number { return 1; }
      public function set volume(param1:Number) : void { libgme.setVolume(param1); }
      public function trackName(param1:int) : String { return "x"; }
      public function data() : ByteArray { return new ByteArray(); }
      public function play(param1:ByteArray = null, param2:Boolean = false) : void { libgme.play(bufPtr); }
      private function onSampleData(param1:Object) : void { }
   }
}
`;

const USER = `package com.smbc
{
   import com.gme.GameMusicEmu;

   public class SoundManager
   {
      public var player:GameMusicEmu;
      public var rate:int;
      public function SoundManager()
      {
         player = new GameMusicEmu(0);
         player.volume = 0.5;
         player.play(null, true);
         rate = GameMusicEmu.SAMPLE_RATE;
      }
   }
}
`;

const scene = (root: string): SceneJson =>
  ({ formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: root } } }) as unknown as SceneJson;

describe('class cuts (owner decision 9)', () => {
  it('has one row: GameMusicEmu when it imports libgme as built by Alchemy 2 or Alchemy 1', () => {
    expect(CLASS_CUTS.map((r) => r.className)).toEqual(['com.gme.GameMusicEmu']);
    expect(classCutRule('com.gme.GameMusicEmu', EMU)?.limitId).toBe('class-cut:com.gme.GameMusicEmu');
    const alchemy1 = EMU.replace('import sample.libgme.CModule;', 'import cmodule.libgme.CLibInit;');
    expect(classCutRule('com.gme.GameMusicEmu', alchemy1)?.limitId).toBe('class-cut:com.gme.GameMusicEmu');
  });

  it('cuts nothing else: another class name, or GameMusicEmu without the Alchemy import', () => {
    expect(cutStandIn('com.other.GameMusicEmu', EMU.replace('package com.gme', 'package com.other'))).toBeNull();
    expect(cutStandIn('com.gme.GameMusicEmu', EMU.replace('   import sample.libgme.CModule;\n', ''))).toBeNull();
    expect(cutStandIn('com.smbc.SoundManager', USER)).toBeNull();
  });

  it('keeps the base, the flash imports and the non-private members, with neutral bodies', () => {
    const r = cutStandIn('com.gme.GameMusicEmu', EMU);
    expect(r).not.toBeNull();
    const src = r?.source ?? '';
    expect(src).toContain('public class GameMusicEmu extends EventDispatcher');
    expect(src).toContain('import flash.utils.ByteArray;');
    expect(src).not.toMatch(/libgme|CModule|com\.other|Song\.CYCLE/);
    expect(src).toContain('public static const SAMPLE_RATE:int = 44100;');
    expect(src).toContain('public static const BYTES_PER_SECOND:int = SAMPLE_RATE * 8;');
    expect(src).toContain('public static var OTHER:int = 0;');
    expect(src).toContain('public var currentSong:* = null;');
    expect(src).toContain('public function GameMusicEmu(...rest) { super(); }');
    expect(src).toContain('public function get isPlaying():Boolean { return false; }');
    expect(src).toContain('public function set volume(value:Number):void { }');
    expect(src).toContain('public function trackName(...rest):String { return null; }');
    expect(src).toContain('public function play(...rest):void { }');
    expect(src).not.toMatch(/READ|bufPtr|onSampleData/);
  });

  it('adds the Named_Limit call without moving lines', () => {
    const text = "import { EventDispatcher } from '../../../shim';\n\nexport class A extends EventDispatcher {\n  constructor() {\n    super();\n  }\n}\n";
    const out = withNamedLimit(text, { limitId: 'class-cut:x', detail: 'd' }, 2);
    expect(out.split('\n').length).toBe(text.split('\n').length);
    expect(out.split('\n')[0]).toBe("import { EventDispatcher } from '../../../shim';");
    expect(out.split('\n')[2]).toBe("import { namedLimit } from '../../../shim/errorSink'; export class A extends EventDispatcher {");
    expect(out.split('\n')[4]).toBe('    super(); namedLimit("class-cut:x", "d");');
  });

  it('translates the stand-in and its user; the stand-in records the Named_Limit and the report lists the cut', () => {
    const out = planTranslate(
      [
        { className: 'com.gme.GameMusicEmu', source: EMU },
        { className: 'com.smbc.SoundManager', source: USER },
      ],
      scene('com.smbc.SoundManager'),
      tsSyntaxCheck,
    );
    const emu = out.classes.find((c) => c.className === 'com.gme.GameMusicEmu');
    const user = out.classes.find((c) => c.className === 'com.smbc.SoundManager');
    expect(emu?.classCut?.limitId).toBe('class-cut:com.gme.GameMusicEmu');
    expect(emu?.text).toContain("import { namedLimit } from '../../../shim/errorSink';");
    expect(emu?.text).toContain('namedLimit("class-cut:com.gme.GameMusicEmu"');
    expect(emu?.text).not.toMatch(/sample\/libgme|CModule/);
    expect(emu?.importRecords.filter((r) => r.kind === 'class')).toEqual([]);
    expect(user?.classCut).toBeUndefined();
    expect(user?.text).toContain('new GameMusicEmu(0)');
    expect(classCutProblems(out.classes)).toEqual([
      { kind: 'class-cut', className: 'com.gme.GameMusicEmu', message: expect.stringContaining('class-cut:com.gme.GameMusicEmu: GameMusicEmu is cut') },
    ]);
  });
});
