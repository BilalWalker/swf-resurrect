import { describe, expect, it } from 'vitest';
import type { SpriteSymbol } from '../../template/runtime/scene';
import { ScriptQueue } from '../../template/runtime/scriptQueue';
import { buildFrameOne, withConstructionContext, type ConstructionContext } from '../../template/shim/internal';
import { FrameLabel, MovieClip, Scene } from '../../template/shim/MovieClip';

function clip(sym: SpriteSymbol): MovieClip {
  const ctx: ConstructionContext = {
    symbol: sym,
    symbolId: 1,
    scripts: new ScriptQueue(),
    named: false,
    instance: null,
    hooks: {
      createChild: () => new MovieClip(),
      childAttached: () => {},
      childDetached: () => {},
      applyMatrix: () => {},
      applyColorTransform: () => {},
      constructFrameOne: (mc) => buildFrameOne(mc),
    },
  };
  return withConstructionContext(ctx, () => new MovieClip());
}
const frames = (n: number): [][] => Array.from({ length: n }, () => []);
const plain = (s: Scene): unknown => ({ name: s.name, numFrames: s.numFrames, labels: s.labels.map((l) => [l.name, l.frame]) });

describe('MovieClip.scenes and currentScene', () => {
  it('a timeline without scene data is one scene, "Scene 1", over all its frames', () => {
    const mc = clip({ type: 'sprite', frameCount: 5, frames: frames(5), labels: [{ name: 'mid', frame: 3 }] });
    expect(mc.scenes.map(plain)).toEqual([{ name: 'Scene 1', numFrames: 5, labels: [['mid', 3]] }]);
    expect(mc.currentScene.name).toBe('Scene 1');
    expect(mc.currentScene).toBeInstanceOf(Scene);
    expect(mc.currentScene.labels[0]).toBeInstanceOf(FrameLabel);
  });
  it('a clip made with new, with no symbol, is one scene of one frame', () => {
    const mc = new MovieClip();
    expect(mc.scenes.map(plain)).toEqual([{ name: 'Scene 1', numFrames: 1, labels: [] }]);
    expect(mc.currentScene.name).toBe('Scene 1');
  });
  it('lists the scenes in order, each with its frame count and its labels counted from its start', () => {
    const mc = clip({
      type: 'sprite',
      frameCount: 10,
      frames: frames(10),
      labels: [{ name: 'a', frame: 1 }, { name: 'b', frame: 4 }, { name: 'c', frame: 6 }, { name: 'end', frame: 10 }],
      scenes: [{ name: 'Intro', firstFrame: 1 }, { name: 'Game', firstFrame: 4 }, { name: 'Over', firstFrame: 9 }],
    });
    expect(mc.scenes.map(plain)).toEqual([
      { name: 'Intro', numFrames: 3, labels: [['a', 1]] },
      { name: 'Game', numFrames: 5, labels: [['b', 1], ['c', 3]] },
      { name: 'Over', numFrames: 2, labels: [['end', 2]] },
    ]);
  });
  it('currentScene follows the frame', () => {
    const mc = clip({
      type: 'sprite',
      frameCount: 6,
      frames: frames(6),
      labels: [],
      scenes: [{ name: 'Intro', firstFrame: 1 }, { name: 'Game', firstFrame: 4 }],
    });
    expect(mc.currentScene.name).toBe('Intro');
    mc.gotoAndStop(1, 'Game');
    expect([mc.currentScene.name, mc.currentScene.numFrames, mc.currentFrame]).toEqual(['Game', 3, 1]);
  });
});
