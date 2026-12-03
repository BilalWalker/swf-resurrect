// DisplayObject.mask: the mask clips the masked object in the backend, is not drawn as art and takes no hit.
import { beforeEach, describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { SceneJson } from '../../template/runtime/scene';
import { MouseEvent } from '../../template/shim/events';
import { takeNamedLimits } from '../../template/shim/internal';
import { Sprite } from '../../template/shim/Sprite';
import { FakeBackend, type FakeNode } from '../support/fakeBackend';

let player: Player;
let backend: FakeBackend;
let clock: ManualClock;
beforeEach(() => {
  const scene: SceneJson = {
    formatVersion: 3,
    stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]], labels: [] } },
  };
  backend = new FakeBackend();
  clock = new ManualClock();
  player = new Player({ scene, backend, clock, classRegistry: {}, shapeBounds: new Map() });
  takeNamedLimits();
});

function box(w: number, h: number): Sprite {
  const s = new Sprite();
  s.graphics.beginFill(0xff0000);
  s.graphics.drawRect(0, 0, w, h);
  s.graphics.endFill();
  return s;
}
function draw(): void {
  clock.advance(100);
  player.update();
}
/** The live node that has `mask` set, with the node it is clipped by. */
function clipped(): Array<[FakeNode, FakeNode]> {
  return backend.nodes.filter((n) => !n.destroyed && n.mask !== null).map((n) => [n, n.mask!]);
}

describe('DisplayObject.mask', () => {
  it('is null at first; an object masks one object at a time', () => {
    const a = new Sprite();
    const b = new Sprite();
    const m = new Sprite();
    expect(a.mask).toBeNull();
    a.mask = m;
    expect([a.mask, m._maskOwner]).toEqual([m, a]);
    b.mask = m;
    expect([a.mask, b.mask, m._maskOwner]).toEqual([null, m, b]);
    b.mask = null;
    expect([b.mask, m._maskOwner]).toEqual([null, null]);
  });

  it('the node of the masked object is clipped by the node of the mask, and null clears it', () => {
    const art = box(80, 80);
    const m = box(20, 20);
    player.stage.addChild(art);
    player.stage.addChild(m);
    art.mask = m;
    draw();
    const pairs = clipped();
    expect(pairs).toHaveLength(1);
    expect(pairs[0]![0]).not.toBe(pairs[0]![1]);
    expect(pairs[0]![1].destroyed).toBe(false);
    art.mask = null;
    draw();
    expect(clipped()).toEqual([]);
  });

  it('a mask that is not on the display list does not clip and is named; added later it clips', () => {
    const art = box(80, 80);
    const m = box(20, 20);
    player.stage.addChild(art);
    art.mask = m;
    draw();
    expect(clipped()).toEqual([]);
    expect(takeNamedLimits().map((l) => l.id)).toContain('mask-not-on-display-list');
    player.stage.addChild(m);
    draw();
    expect(clipped()).toHaveLength(1);
    player.stage.removeChild(m);
    draw();
    expect(clipped()).toEqual([]);
  });

  it('the mask takes no pointer hit; what is below it does', () => {
    const below = box(50, 50);
    const art = box(80, 80);
    art.x = 200;
    const m = box(50, 50);
    const pressed: string[] = [];
    below.addEventListener(MouseEvent.MOUSE_DOWN, () => void pressed.push('below'));
    m.addEventListener(MouseEvent.MOUSE_DOWN, () => void pressed.push('mask'));
    player.stage.addChild(below);
    player.stage.addChild(art);
    player.stage.addChild(m);
    player.dispatchMouseDown(10, 10);
    player.dispatchMouseUp(10, 10);
    expect(pressed).toEqual(['mask']);
    art.mask = m;
    pressed.length = 0;
    player.dispatchMouseDown(10, 10);
    player.dispatchMouseUp(10, 10);
    expect(pressed).toEqual(['below']);
  });
});
