// A clip that the timeline creates after the first build runs its frame-1 script: in the frame step that creates
// it, or in the goto that creates it, after the script of the clip that holds it.
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { DisplayListEntry, SceneJson, SpriteSymbol } from '../../template/runtime/scene';
import { Event } from '../../template/shim/events';
import { MovieClip } from '../../template/shim/MovieClip';
import type { Sprite } from '../../template/shim/Sprite';
import { FakeBackend } from '../support/fakeBackend';

const ID_CT: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];
const entry = (depth: number, symbolId: number, name = ''): DisplayListEntry => ({ depth, symbolId, matrix: [1, 0, 0, 1, 0, 0], colorTransform: ID_CT, name });
function sprite(frames: DisplayListEntry[][], className?: string): SpriteSymbol {
  const s: SpriteSymbol = { type: 'sprite', frameCount: frames.length, frames, labels: [] };
  if (className !== undefined) s.className = className;
  return s;
}
function play(root: SpriteSymbol, extra: SceneJson['symbols'], registry: Record<string, new (...args: any[]) => Sprite>) {
  const scene: SceneJson = {
    formatVersion: 2,
    stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: { '0': root, '1': { type: 'shape', file: '1.shape.json', origin: { x: 0, y: 0 }, size: { width: 10, height: 10 } }, ...extra },
  };
  const clock = new ManualClock();
  const player = new Player({ scene, backend: new FakeBackend(), clock, classRegistry: registry, shapeBounds: new Map([[1, { x: 0, y: 0, width: 40, height: 30 }]]) });
  const tick = (): void => {
    clock.advance(100);
    player.update();
  };
  return { player, tick };
}

/** A two-frame menu clip whose frame 1 stops it, and inside it a clip with a frame-1 script of its own. */
function menuClasses(log: string[]) {
  class Menu extends MovieClip {
    constructor() {
      super();
      this.addFrameScript(0, () => {
        log.push('menu frame 1');
        this.stop();
      }, 1, () => log.push('menu frame 2'));
    }
  }
  class Inner extends MovieClip {
    constructor() {
      super();
      this.addFrameScript(0, () => log.push('inner frame 1'));
    }
  }
  return { Menu, Inner };
}
const menuSymbols = (): SceneJson['symbols'] => ({
  '2': sprite([[entry(1, 3, 'inner')], [entry(1, 3, 'inner')]], 'Menu'),
  '3': sprite([[entry(1, 1)], [entry(1, 1)]], 'Inner'),
});

describe('frame-1 script of a clip the timeline creates later', () => {
  it('runs when an enterFrame listener of the root calls gotoAndStop on the frame that holds the clip', () => {
    const log: string[] = [];
    class Root extends MovieClip {
      constructor() {
        super();
        this.addFrameScript(0, () => {
          log.push('root frame 1');
          this.stop();
        }, 1, () => log.push('root frame 2'));
        const once = (): void => {
          this.removeEventListener(Event.ENTER_FRAME, once);
          this.gotoAndStop(2);
          log.push('goto returned');
        };
        this.addEventListener(Event.ENTER_FRAME, once);
      }
    }
    const { player, tick } = play(sprite([[entry(1, 1)], [entry(1, 1), entry(2, 2, 'menu')]], 'Root'), menuSymbols(), { Root, ...menuClasses(log) });
    expect(log).toEqual(['root frame 1']);
    tick();
    // The holder's script first, then the new clips, parents before children.
    expect(log).toEqual(['root frame 1', 'root frame 2', 'menu frame 1', 'inner frame 1', 'goto returned']);
    const menu = (player.root as unknown as { menu: MovieClip }).menu;
    tick();
    tick();
    // stop() in the menu's frame 1 held it there; nothing ran twice.
    expect(menu.currentFrame).toBe(1);
    expect(log.filter((l) => l === 'menu frame 1')).toHaveLength(1);
    expect(log).not.toContain('menu frame 2');
  });

  it('runs in the frame step in which the playing timeline reaches the frame that holds the clip', () => {
    const log: string[] = [];
    class Root extends MovieClip {
      constructor() {
        super();
        this.addFrameScript(1, () => {
          log.push('root frame 2');
          this.stop();
        });
      }
    }
    const { player, tick } = play(sprite([[entry(1, 1)], [entry(1, 1), entry(2, 2, 'menu')]], 'Root'), menuSymbols(), { Root, ...menuClasses(log) });
    expect(log).toEqual([]);
    tick();
    expect(log).toEqual(['root frame 2', 'menu frame 1', 'inner frame 1']);
    tick();
    expect((player.root as unknown as { menu: MovieClip }).menu.currentFrame).toBe(1);
    expect(log).toEqual(['root frame 2', 'menu frame 1', 'inner frame 1']);
  });

  it('runs once when a script outside a frame step calls gotoAndStop', () => {
    const log: string[] = [];
    class Root extends MovieClip {
      constructor() {
        super();
        this.addFrameScript(0, () => this.stop());
      }
    }
    const { player, tick } = play(sprite([[entry(1, 1)], [entry(1, 1), entry(2, 2, 'menu')]], 'Root'), menuSymbols(), { Root, ...menuClasses(log) });
    tick();
    (player.root as MovieClip).gotoAndStop(2);
    expect(log).toEqual(['menu frame 1', 'inner frame 1']);
    tick();
    expect(log).toEqual(['menu frame 1', 'inner frame 1']);
  });

  it('the first build still runs each frame-1 script once', () => {
    const log: string[] = [];
    const { tick } = play(sprite([[entry(2, 2, 'menu')]]), menuSymbols(), menuClasses(log));
    expect(log).toEqual(['menu frame 1', 'inner frame 1']);
    tick();
    expect(log.filter((l) => l === 'menu frame 1')).toHaveLength(1);
  });
});
