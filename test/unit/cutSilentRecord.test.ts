// Owner decision 21: the cut GameMusicEmu's `recordTrack(buf, ms)` writes silence, msToBytes(ms) zero bytes (or one
// zero sample for 0 ms), then rewinds the buffer; still no sound. mario_crossover_3 `SoundManager.playEmulatedSfx`
// records each sound effect through `recordTrack` and throws "what the hell" when the buffer stays empty, which ended
// `Level.gameLoop` on every tick with a sound and stopped the loading of the sounds at start. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { ByteArray } from '../../template/shim/ByteArray';
import { cutStandIn } from '../../src/translate/classCuts';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const EMU = `package com.gme
{
   import flash.events.EventDispatcher;
   import flash.utils.ByteArray;
   import sample.libgme.CModule;

   public class GameMusicEmu extends EventDispatcher
   {
      public function GameMusicEmu()
      {
         super();
      }
      public function recordTrack(param1:ByteArray, param2:int = 0) : void { CModule.record(param1, param2); }
      public function play(param1:ByteArray = null, param2:Boolean = false) : void { CModule.play(); }
   }
}
`;
const main = 'package\n{\n   import com.gme.GameMusicEmu;\n   public class Main\n   {\n      public var e:GameMusicEmu = new GameMusicEmu();\n   }\n}\n';

function load() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'com.gme.GameMusicEmu', source: EMU },
    ],
    sc,
    tsSyntaxCheck,
  );
  const text = out.classes.find((c) => c.className === 'com.gme.GameMusicEmu')?.text ?? '';
  class EventDispatcher {}
  const shim = { EventDispatcher, ByteArray, trace: () => undefined };
  const sink = { namedLimit: () => undefined };
  const { GameMusicEmu } = evalTranslated(text, { '../../shim': shim, '../../../shim': shim, '../../shim/errorSink': sink, '../../../shim/errorSink': sink });
  return { text, GameMusicEmu };
}

describe('the cut GameMusicEmu records silence (owner decision 21)', () => {
  it('writes the recordTrack body into the stand-in and keeps the other methods neutral', () => {
    const src = cutStandIn('com.gme.GameMusicEmu', EMU)?.source ?? '';
    expect(src).toContain('public function recordTrack(...rest):void { var buf:* = rest[0];');
    expect(src).toContain('public function play(...rest):void { }');
    expect(src).not.toMatch(/CModule/);
    expect(tsSyntaxCheck(load().text)).toEqual([]);
  });

  it('writes msToBytes(ms) zero bytes and rewinds: 1000 ms is 352800 bytes', () => {
    const { GameMusicEmu } = load();
    const b = new ByteArray();
    new GameMusicEmu().recordTrack(b, 1000);
    expect(b.length).toBe(352800);
    expect(b.position).toBe(0);
    expect(b.bytesAvailable).toBe(352800);
    expect(b.readFloat()).toBe(0);
  });

  it('rounds to a whole 8-byte sample, and writes one sample for 0 ms', () => {
    const { GameMusicEmu } = load();
    const e = new GameMusicEmu();
    const one = new ByteArray();
    e.recordTrack(one, 0);
    expect(one.length).toBe(8);
    const odd = new ByteArray();
    e.recordTrack(odd, 1);
    expect(odd.length % 8).toBe(0);
    expect(odd.length).toBe(352);
  });

  it('appends after what the buffer holds, and does nothing without a buffer', () => {
    const { GameMusicEmu } = load();
    const b = new ByteArray();
    b.writeByte(7);
    new GameMusicEmu().recordTrack(b, 0);
    expect(b.length).toBe(9);
    expect(b.position).toBe(0);
    expect(() => new GameMusicEmu().recordTrack(null, 100)).not.toThrow();
  });
});
