// A Flash class written with its package (`flash.utils.Timer`) is the Shim's class, also in a file where a class of
// the program has the same simple name. A converted game has its own `utils.Timer` and writes the Flash one whole:
// `var t:flash.utils.Timer = new flash.utils.Timer(100,1)` and `flash.events.TimerEvent.TIMER`. The Flash name was
// written as the bare simple name, which the file binds to the game's class. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const timer =
  'package utils\n{\n   public class Timer\n   {\n      public var delay:Number;\n' +
  '      public function Timer(d:Number = 0)\n      {\n         super();\n         this.delay = d;\n      }\n   }\n}\n';
const timerEvent =
  'package events\n{\n   public class TimerEvent\n   {\n      public static const complete:String = "complete";\n   }\n}\n';
const level =
  'package levels\n{\n   import events.TimerEvent;\n   import utils.Timer;\n' +
  '   public class Level\n   {\n' +
  '      private var cashTimer:flash.utils.Timer = new flash.utils.Timer(100,1);\n' +
  '      private var own:Timer = new Timer(0.5);\n' +
  '      public function Level()\n      {\n         super();\n' +
  '         this.cashTimer.addEventListener(flash.events.TimerEvent.TIMER,this.tick);\n' +
  '         var name:String = TimerEvent.complete;\n' +
  '      }\n' +
  '      public function tick(e:flash.events.TimerEvent) : void\n      {\n         var t:flash.utils.Timer = this.cashTimer;\n      }\n' +
  '   }\n}\n';
const plain =
  'package levels\n{\n   public class Plain\n   {\n' +
  '      public function make() : Object\n      {\n         var t:flash.utils.Timer = new flash.utils.Timer(5);\n         return flash.events.TimerEvent.TIMER;\n      }\n' +
  '   }\n}\n';
const main =
  'package\n{\n   import levels.Level;\n   import levels.Plain;\n   public class Main\n   {\n' +
  '      public var level:Level = new Level();\n      public var plain:Plain = new Plain();\n   }\n}\n';

function text(name: string): string {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'utils.Timer', source: timer },
      { className: 'events.TimerEvent', source: timerEvent },
      { className: 'levels.Level', source: level },
      { className: 'levels.Plain', source: plain },
    ],
    sc,
    tsSyntaxCheck,
  );
  return out.classes.find((c) => c.className === name)?.text ?? '';
}

describe('a Flash class written with its package beside a class of the program with the same name', () => {
  const t = text('levels.Level');

  it('imports the Shim classes under their own bindings and the classes of the program under theirs', () => {
    expect(t).toContain("import { Timer as Shim_Timer, TimerEvent as Shim_TimerEvent } from '../../shim';");
    expect(t).toContain("import { Timer } from '../utils/Timer';");
    expect(t).toContain("import { TimerEvent } from '../events/TimerEvent';");
  });

  it('constructs the Shim class, not the class of the program', () => {
    expect(t).toContain('new Shim_Timer(100,1)');
    expect(t).not.toContain('new flash.');
  });

  it('keeps the class of the program where the bare name is written', () => {
    expect(t).toContain('own: Timer | null = new Timer(0.5)');
    expect(t).toContain('= TimerEvent.complete;');
  });

  it('reads a static of the Shim class and leaves the member name', () => {
    expect(t).toContain('addEventListener(Shim_TimerEvent.TIMER,this.tick)');
    expect(t).not.toContain('flash.events');
  });

  it('writes the type with the Shim binding', () => {
    expect(t).toContain('cashTimer: Shim_Timer | null');
    expect(t).toContain('tick(e: Shim_TimerEvent | null)');
    expect(t).toContain('var t: Shim_Timer | null');
    expect(t).not.toContain('flash.utils');
  });

  it('parses', () => {
    expect(tsSyntaxCheck(t)).toEqual([]);
  });
});

describe('a Flash class written with its package where no class of the program has the name', () => {
  const t = text('levels.Plain');

  it('imports the Shim class under its own name and uses it', () => {
    expect(t).toContain("import { Timer, TimerEvent } from '../../shim';");
    expect(t).toContain('new Timer(5)');
    expect(t).toContain('return TimerEvent.TIMER;');
    expect(t).not.toContain('Shim_');
    expect(t).not.toContain("from '../utils/Timer'");
  });
});
