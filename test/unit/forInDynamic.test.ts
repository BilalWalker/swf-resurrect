// AS3 for-in on a display object lists only its dynamic properties. A translated `for (k in clip) delete clip[k]`
// (an ad library's clean-up) must not see or delete the Shim's own state.
import { describe, expect, it } from 'vitest';
import { EventDispatcher, Event } from '../../template/shim/events';
import { DisplayObject } from '../../template/shim/DisplayObject';
import { InteractiveObject } from '../../template/shim/InteractiveObject';
import { step } from '../../template/shim/internal';
import { MovieClip } from '../../template/shim/MovieClip';
import { DisplayObjectContainer, Sprite } from '../../template/shim/Sprite';

function forIn(o: object): string[] {
  const keys: string[] = [];
  for (const k in o) keys.push(k);
  return keys;
}

describe('for-in over a Shim object', () => {
  it('lists nothing on a new object of each class in the display chain', () => {
    for (const o of [new EventDispatcher(), new DisplayObject(), new InteractiveObject(), new DisplayObjectContainer(), new Sprite(), new MovieClip()]) {
      expect(forIn(o), o.constructor.name).toEqual([]);
      expect(Object.keys(o), o.constructor.name).toEqual([]);
    }
  });
  it('lists the dynamic properties of a MovieClip, and only those', () => {
    const mc = new MovieClip();
    mc.score = 3;
    mc.fadeFunction = () => undefined;
    mc.x = 40;
    mc.name = 'ad';
    mc.gotoAndStop(1);
    expect(forIn(mc)).toEqual(['score', 'fadeFunction']);
  });
  it('the fields still read and write through their names, and a write lists nothing', () => {
    const s = new Sprite();
    s.x = 12;
    s.visible = false;
    s.mouseChildren = false;
    expect([s.x, s.visible, s.mouseChildren]).toEqual([12, false, false]);
    expect(forIn(s)).toEqual([]);
  });
  it('deleting every listed property leaves a clip that still works in the tree', () => {
    const root = new Sprite();
    const mc = new MovieClip();
    root.addChild(mc);
    const child = new Sprite();
    mc.addChild(child);
    mc.loaded = true;
    mc.timer = 5;
    let frames = 0;
    mc.addEventListener(Event.ENTER_FRAME, () => frames++);
    // What the translated clean-up does.
    for (const k in mc) delete mc[k];
    expect([mc.loaded, mc.timer]).toEqual([undefined, undefined]);
    expect(mc.parent).toBe(root);
    expect(mc.numChildren).toBe(1);
    expect(mc.currentFrame).toBe(1);
    expect(() => step(root)).not.toThrow();
    expect(frames).toBe(1);
    root.removeChild(mc);
    expect(mc.parent).toBeNull();
  });
  it('delete on the name of a Shim field removes nothing', () => {
    const mc = new MovieClip();
    const root = new Sprite();
    root.addChild(mc);
    for (const k of ['_parent', '_children', 'frameScripts', 'frame', 'x', 'listeners']) delete mc[k];
    expect([mc.parent, mc.numChildren, mc.currentFrame, mc.x]).toEqual([root, 0, 1, 0]);
    expect(() => step(root)).not.toThrow();
  });
  it('a subclass field set after construction is an ordinary property again', () => {
    // Not hidden: only the Shim's own fields are private.
    class Hud extends Sprite {
      lives = 3;
    }
    expect(forIn(new Hud())).toEqual(['lives']);
  });
});
