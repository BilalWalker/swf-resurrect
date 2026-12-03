// Sprite.startDrag and stopDrag: the sprite follows the pointer in its parent's coordinates, inside the bounds.
import { beforeEach, describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import type { Player } from '../../template/runtime/player';
import { Rectangle } from '../../template/shim/Rectangle';
import { Sprite } from '../../template/shim/Sprite';
import { playerOn } from '../support/playerOn';

let player: Player;
beforeEach(() => {
  player = playerOn(new ManualClock());
});

function onStage(x = 0, y = 0): Sprite {
  const s = new Sprite();
  s.x = x;
  s.y = y;
  player.stage.addChild(s);
  return s;
}

describe('Sprite.startDrag and stopDrag', () => {
  it('keeps the offset between the pointer and the sprite', () => {
    const s = onStage(10, 20);
    player.dispatchMouseMove(15, 25);
    s.startDrag();
    expect([s.x, s.y]).toEqual([10, 20]);
    player.dispatchMouseMove(40, 60);
    expect([s.x, s.y]).toEqual([35, 55]);
  });

  it('lockCenter puts the registration point at the pointer at once', () => {
    const s = onStage(10, 20);
    player.dispatchMouseMove(50, 50);
    s.startDrag(true);
    expect([s.x, s.y]).toEqual([50, 50]);
    player.dispatchMouseMove(70, 30);
    expect([s.x, s.y]).toEqual([70, 30]);
  });

  it('stopDrag ends it: later moves change nothing', () => {
    const s = onStage();
    player.dispatchMouseMove(5, 5);
    s.startDrag();
    player.dispatchMouseMove(20, 20);
    s.stopDrag();
    player.dispatchMouseMove(90, 90);
    expect([s.x, s.y]).toEqual([15, 15]);
  });

  it('bounds limit the position; a width of 0 holds x', () => {
    const s = onStage(30, 40);
    player.dispatchMouseMove(30, 40);
    s.startDrag(false, new Rectangle(30, 20, 0, 50));
    player.dispatchMouseMove(80, 60);
    expect([s.x, s.y]).toEqual([30, 60]);
    player.dispatchMouseMove(0, 99);
    expect([s.x, s.y]).toEqual([30, 70]);
    player.dispatchMouseMove(0, 0);
    expect([s.x, s.y]).toEqual([30, 20]);
  });

  it('moves in the coordinates of a rotated, scaled parent', () => {
    const parent = onStage(50, 50);
    parent.rotation = 90;
    parent.scaleX = 2;
    parent.scaleY = 2;
    const s = new Sprite();
    parent.addChild(s);
    player.dispatchMouseMove(50, 50);
    s.startDrag(true);
    // 20 px down the stage is 10 units along the parent's x axis, which points down after a turn of 90 degrees.
    player.dispatchMouseMove(50, 70);
    expect(s.x).toBeCloseTo(10, 9);
    expect(s.y).toBeCloseTo(0, 9);
  });

  it('a second startDrag takes the drag over, and any sprite may stop it', () => {
    const a = onStage();
    const b = onStage();
    player.dispatchMouseMove(1, 1);
    a.startDrag();
    b.startDrag();
    player.dispatchMouseMove(11, 11);
    expect([a.x, a.y, b.x, b.y]).toEqual([0, 0, 10, 10]);
    a.stopDrag();
    player.dispatchMouseMove(50, 50);
    expect([b.x, b.y]).toEqual([10, 10]);
  });
});
