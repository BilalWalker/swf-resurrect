// Stage.invalidate(): one `render` event per listener before the next draw.
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Event } from '../../template/shim/events';
import { Sprite } from '../../template/shim/Sprite';
import { playerOn } from '../support/playerOn';

describe('Stage.invalidate', () => {
  it('no render event without invalidate', () => {
    const clock = new ManualClock();
    const player = playerOn(clock);
    const seen: string[] = [];
    const s = new Sprite();
    player.stage.addChild(s);
    s.addEventListener(Event.RENDER, () => void seen.push('render'));
    clock.advance(100);
    player.update();
    expect(seen).toEqual([]);
  });

  it('after invalidate the listeners get one render event before the draw, then none', () => {
    const clock = new ManualClock();
    const player = playerOn(clock);
    const seen: string[] = [];
    const s = new Sprite();
    player.stage.addChild(s);
    s.addEventListener(Event.RENDER, (e: Event) => {
      seen.push(`${e.type} ${String(e.target === s)}`);
      s.x = 42;
    });
    s.addEventListener(Event.ENTER_FRAME, () => void seen.push('enterFrame'));
    player.stage.invalidate();
    player.stage.invalidate();
    expect(seen).toEqual([]);
    clock.advance(100);
    player.update();
    expect(seen).toEqual(['enterFrame', 'render true']);
    expect(s.x).toBe(42);
    clock.advance(100);
    player.update();
    expect(seen).toEqual(['enterFrame', 'render true', 'enterFrame']);
  });

  it('a pointer event that invalidates is followed by render at once', () => {
    const player = playerOn(new ManualClock());
    const seen: string[] = [];
    player.stage.addEventListener(Event.RENDER, () => void seen.push('render'));
    player.stage.invalidate();
    player.dispatchMouseMove(5, 5);
    expect(seen).toEqual(['render']);
  });

  it('invalidate inside a render listener is dropped; an object off the display list hears render too', () => {
    const clock = new ManualClock();
    const player = playerOn(clock);
    let count = 0;
    const off = new Sprite();
    off.addEventListener(Event.RENDER, () => {
      count++;
      player.stage.invalidate();
    });
    player.stage.invalidate();
    clock.advance(100);
    player.update();
    clock.advance(100);
    player.update();
    expect(count).toBe(1);
  });

  it('a new Player starts with no request', () => {
    const first = playerOn(new ManualClock());
    first.stage.invalidate();
    const clock = new ManualClock();
    const player = playerOn(clock);
    let count = 0;
    player.stage.addEventListener(Event.RENDER, () => void count++);
    clock.advance(100);
    player.update();
    expect(count).toBe(0);
  });
});
