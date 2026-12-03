// Sprite.hitArea: the shape of another sprite is the hit region of this one.
import { beforeEach, describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import type { Player } from '../../template/runtime/player';
import { MouseEvent } from '../../template/shim/events';
import { Sprite } from '../../template/shim/Sprite';
import { playerOn } from '../support/playerOn';

let player: Player;
let pressed: string[];
beforeEach(() => {
  player = playerOn(new ManualClock());
  pressed = [];
});

function box(x: number, y: number, w: number, h: number): Sprite {
  const s = new Sprite();
  s.graphics.beginFill(0);
  s.graphics.drawRect(x, y, w, h);
  s.graphics.endFill();
  return s;
}
function listen(s: Sprite, name: string): Sprite {
  s.addEventListener(MouseEvent.MOUSE_DOWN, (e) => {
    if (e.target === s) pressed.push(name);
  });
  return s;
}
function press(x: number, y: number): string[] {
  pressed.length = 0;
  player.dispatchMouseDown(x, y);
  player.dispatchMouseUp(x, y);
  return [...pressed];
}

describe('Sprite.hitArea', () => {
  it('is null at first and keeps what it is given', () => {
    const s = new Sprite();
    expect(s.hitArea).toBeNull();
    const h = new Sprite();
    s.hitArea = h;
    expect(s.hitArea).toBe(h);
    s.hitArea = null;
    expect(s.hitArea).toBeNull();
  });

  it('an invisible child as hit area: the owner is hit over the area, not over its own content', () => {
    // The button draws 0..20; its hit box covers 0..100 and is not shown.
    const button = listen(box(0, 0, 20, 20), 'button');
    button.x = 50;
    button.y = 50;
    const hitBox = box(0, 0, 100, 30);
    hitBox.visible = false;
    button.addChild(hitBox);
    player.stage.addChild(button);
    expect(press(60, 60)).toEqual(['button']);
    expect(press(60, 75)).toEqual([]);
    button.hitArea = hitBox;
    expect(press(60, 75)).toEqual(['button']);
    expect(press(140, 60)).toEqual(['button']);
    expect(press(160, 60)).toEqual([]);
    button.hitArea = null;
    expect(press(140, 60)).toEqual([]);
  });

  it('the own content outside the hit area takes no hit', () => {
    const button = listen(box(0, 0, 100, 100), 'button');
    const hitBox = box(0, 0, 10, 10);
    hitBox.visible = false;
    button.addChild(hitBox);
    button.hitArea = hitBox;
    player.stage.addChild(button);
    expect(press(5, 5)).toEqual(['button']);
    expect(press(50, 50)).toEqual([]);
  });

  it('a hit area elsewhere in the display list is mapped through both chains', () => {
    // The owner sits in a scaled, turned holder; the area is a sibling of that holder at 200, 100.
    const holder = new Sprite();
    holder.x = 30;
    holder.y = 40;
    holder.rotation = 90;
    holder.scaleX = 2;
    holder.scaleY = 2;
    const owner = listen(new Sprite(), 'owner');
    owner.x = 7;
    holder.addChild(owner);
    const areaHolder = new Sprite();
    areaHolder.x = 200;
    areaHolder.y = 100;
    const area = box(0, 0, 20, 10);
    area.visible = false;
    areaHolder.addChild(area);
    player.stage.addChild(holder);
    player.stage.addChild(areaHolder);
    owner.hitArea = area;
    expect(press(210, 105)).toEqual(['owner']);
    expect(press(225, 105)).toEqual([]);
    expect(press(210, 115)).toEqual([]);
  });

  it('a child of the owner takes no hit while a hit area is set', () => {
    const owner = listen(new Sprite(), 'owner');
    const child = listen(box(0, 0, 50, 50), 'child');
    owner.addChild(child);
    const area = box(60, 0, 10, 10);
    area.visible = false;
    owner.addChild(area);
    player.stage.addChild(owner);
    expect(press(10, 10)).toEqual(['child']);
    owner.hitArea = area;
    expect(press(10, 10)).toEqual([]);
    expect(press(65, 5)).toEqual(['owner']);
  });
});
