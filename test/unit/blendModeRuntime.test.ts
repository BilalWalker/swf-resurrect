// DisplayObject.blendMode and the blend mode of a placement reach the render backend.
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { DisplayListEntry, SceneJson } from '../../template/runtime/scene';
import { BlendMode } from '../../template/shim';
import type { DisplayObject } from '../../template/shim/DisplayObject';
import { ArgumentError } from '../../template/shim/errors';
import { takeNamedLimits } from '../../template/shim/internal';
import type { MovieClip } from '../../template/shim/MovieClip';
import { Sprite } from '../../template/shim/Sprite';
import { FakeBackend, type FakeNode } from '../support/fakeBackend';

const ID_CT: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];
function entry(depth: number, symbolId: number, blendMode?: string): DisplayListEntry {
  const e = { depth, symbolId, matrix: [1, 0, 0, 1, 0, 0], colorTransform: ID_CT, name: '' } as DisplayListEntry;
  if (blendMode !== undefined) (e as { blendMode?: string }).blendMode = blendMode;
  return e;
}

/** root with three frames: the shape is placed with `modes[i]` on frame i + 1. */
function build(modes: Array<string | undefined>) {
  const scene: SceneJson = {
    formatVersion: 3,
    stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: {
      '0': { type: 'sprite', frameCount: modes.length, frames: modes.map((m) => [entry(1, 1, m)]), labels: [] },
      '1': { type: 'shape', file: '1.shape.json', origin: { x: 0, y: 0 }, size: { width: 40, height: 30 } },
    },
  };
  const backend = new FakeBackend();
  const clock = new ManualClock();
  const player = new Player({ scene, backend, clock, classRegistry: {}, shapeBounds: new Map([[1, { x: 0, y: 0, width: 40, height: 30 }]]) });
  const root = player.root as MovieClip;
  const child = (): DisplayObject => root.getChildAt(0) as DisplayObject;
  const node = (): FakeNode => backend.nodes.find((n) => n.kind === 'shape' && !n.destroyed)!;
  const step = (): void => {
    clock.advance(100);
    player.update();
  };
  return { player, root, child, node, step };
}

describe('the blend mode of a placement', () => {
  it('a placement with multiply reaches the object and the backend', () => {
    const t = build(['multiply']);
    t.root.stop();
    t.step();
    expect(t.child().blendMode).toBe('multiply');
    expect(t.node().blendMode).toBe('multiply');
  });

  it('a placement without one is normal and the backend is not called', () => {
    const t = build([undefined]);
    t.root.stop();
    t.step();
    expect(t.child().blendMode).toBe('normal');
    expect(t.node().blendMode).toBeUndefined();
  });

  it('the timeline changes it frame by frame, back to normal too', () => {
    const t = build(['screen', 'add', undefined]);
    const seen: Array<string | undefined> = [];
    t.root.stop();
    for (const f of [1, 2, 3]) {
      t.root.gotoAndStop(f);
      t.step();
      seen.push(t.node().blendMode);
    }
    expect(seen).toEqual(['screen', 'add', 'normal']);
  });

  it('a mode a script set is kept while the placement does not change its own', () => {
    const t = build([undefined, undefined, 'add']);
    t.root.stop();
    t.step();
    t.child().blendMode = BlendMode.MULTIPLY;
    t.root.gotoAndStop(2);
    t.step();
    expect(t.node().blendMode).toBe('multiply');
    t.root.gotoAndStop(3);
    t.step();
    expect(t.node().blendMode).toBe('add');
  });
});

describe('DisplayObject.blendMode', () => {
  it('starts normal, keeps a BlendMode value, refuses anything else', () => {
    const s = new Sprite();
    expect(s.blendMode).toBe('normal');
    s.blendMode = BlendMode.HARDLIGHT;
    expect(s.blendMode).toBe('hardlight');
    expect(() => {
      s.blendMode = 'purple';
    }).toThrow(ArgumentError);
    expect(s.blendMode).toBe('hardlight');
  });

  it('a script-made sprite with screen reaches the backend at the next draw', () => {
    const t = build([undefined]);
    const s = new Sprite();
    t.player.stage.addChild(s);
    s.blendMode = BlendMode.SCREEN;
    t.step();
    expect(t.player.stage.getChildAt(1)).toBe(s);
    expect(collect(t).filter((m) => m !== undefined)).toEqual(['screen']);
  });

  it('a mode the backend does not draw is sent as normal and named', () => {
    takeNamedLimits();
    const t = build(['overlay']);
    t.root.stop();
    t.step();
    expect(t.child().blendMode).toBe('overlay');
    expect(t.node().blendMode).toBe('normal');
    expect(takeNamedLimits().map((l) => l.id)).toContain('blend-mode-as-normal:overlay');
  });
});

function collect(t: ReturnType<typeof build>): Array<string | undefined> {
  let top: FakeNode = t.node();
  while (top.parent !== null) top = top.parent;
  const out: Array<string | undefined> = [];
  const walk = (n: FakeNode): void => {
    out.push(n.blendMode);
    n.children.forEach(walk);
  };
  walk(top);
  return out;
}
