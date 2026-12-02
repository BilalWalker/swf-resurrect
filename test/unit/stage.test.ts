import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { SceneJson, SpriteSymbol } from '../../template/runtime/scene';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { Event, MouseEvent } from '../../template/shim/events';
import { attachRoot, withFutureParent } from '../../template/shim/internal';
import { MovieClip } from '../../template/shim/MovieClip';
import { Sprite } from '../../template/shim/Sprite';
import { Stage } from '../../template/shim/Stage';
import { FakeBackend } from '../support/fakeBackend';

function tree() {
  const stage = new Stage();
  const root = new MovieClip();
  attachRoot(stage, root);
  root._isStageRoot = true;
  const child = new Sprite();
  root.addChild(child);
  return { stage, root, child };
}

describe('root and loaderInfo of a display object', () => {
  it('root is the root clip for it and everything on its display list, null for a detached object', () => {
    const { root, child } = tree();
    const deep = new Sprite();
    child.addChild(deep);
    expect([root.root === root, child.root === root, deep.root === root]).toEqual([true, true, true]);
    expect(new Sprite().root).toBeNull();
    child.removeChild(deep);
    expect(deep.root).toBeNull();
  });
  it('loaderInfo is that of the movie: loaded equals total from the start, so a preloader that waits for that goes on', () => {
    const { root, child } = tree();
    const info = root.loaderInfo;
    expect(child.loaderInfo).toBe(info);
    expect(info.bytesLoaded).toBe(info.bytesTotal);
    expect(info.bytesTotal).toBeGreaterThan(0);
    // The pattern of a timeline preloader: this.root.loaderInfo.bytesLoaded against bytesTotal.
    expect(child.root?.loaderInfo.bytesLoaded === child.root?.loaderInfo.bytesTotal).toBe(true);
  });
  it('stage.loaderInfo is the same object, so stage.loaderInfo.url answers', () => {
    const { root } = tree();
    expect(root.stage).not.toBeNull();
    expect(root.stage!.loaderInfo).toBe(root.loaderInfo);
    expect(root.stage!.loaderInfo.url.split('/')[2]).toBe('');
  });
  it('loaderInfo.url is a local file URL, so the host part that a site lock reads is the empty string', () => {
    const { root } = tree();
    takeNamedLimits();
    const url = root.loaderInfo.url;
    expect(url).toBe('file:///movie.swf');
    expect(root.loaderInfo.loaderURL).toBe(url);
    // The pattern of a site lock: the host is the third part; a local file has none.
    expect(url.split('/')[2]).toBe('');
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['loaderinfo-movie-url']);
  });
});

describe('root and stage inside the constructor of a timeline child', () => {
  it('answer for the clip the child is being created for, once, and not after it is built', () => {
    // Flash places a timeline child before its constructor runs; a preloader clip reads this.root there.
    const { stage, root, child } = tree();
    let seenRoot: unknown = 'unset';
    let seenStage: unknown = 'unset';
    let inner: Sprite | null = null;
    class Reader extends Sprite {
      constructor() {
        super();
        seenRoot = this.root;
        seenStage = this.stage;
        // What the constructor creates itself is not a timeline child of that clip.
        inner = new Sprite();
      }
    }
    const made = withFutureParent(child, () => new Reader());
    expect(seenRoot).toBe(root);
    expect(seenStage).toBe(stage);
    expect((inner as Sprite | null)?.root).toBeNull();
    made._futureParent = null;
    expect([made.root, made.stage]).toEqual([null, null]);
    child.addChild(made);
    expect(made.root).toBe(root);
    // Outside such a creation a new object has neither.
    expect([new Sprite().root, new Sprite().stage]).toEqual([null, null]);
  });
});

describe('Stage_Object', () => {
  it('stage is null for a detached object and the Stage_Object for one on the stage', () => {
    const { stage, root, child } = tree();
    expect(new Sprite().stage).toBeNull();
    expect(child.stage).toBe(stage);
    expect(root.stage).toBe(stage);
  });

  it('root.parent is the Stage_Object, which is not the root', () => {
    const { stage, root } = tree();
    expect(root.parent).toBe(stage);
    expect(stage._children).toEqual([root]);
    expect(stage as unknown).not.toBe(root);
  });

  it('a bubbling click at a child reaches a Stage_Object listener in phase 3', () => {
    const { stage, child } = tree();
    const seen: Event[] = [];
    let current: unknown;
    stage.addEventListener(MouseEvent.CLICK, (e) => {
      seen.push(e);
      current = e.currentTarget;
      expect(e.eventPhase).toBe(3);
    });
    child.dispatchEvent(new MouseEvent(MouseEvent.CLICK));
    expect(seen).toHaveLength(1);
    expect(current).toBe(stage);
    expect(seen[0]!.target).toBe(child);
  });

  it('an event dispatched at the Stage_Object does not reach the root', () => {
    const { stage, root } = tree();
    let hits = 0;
    root.addEventListener(MouseEvent.CLICK, () => hits++);
    stage.dispatchEvent(new MouseEvent(MouseEvent.CLICK));
    expect(hits).toBe(0);
  });

  it('the Player owns the Stage_Object: readable in a root constructor, root.parent is it, it is not the root', () => {
    let inCtor: unknown = 'unset';
    let parentInCtor: unknown = 'unset';
    class Main extends MovieClip {
      constructor() {
        super();
        inCtor = this.stage;
        parentInCtor = this.parent;
      }
    }
    const rootSym: SpriteSymbol = { type: 'sprite', frameCount: 1, frames: [[]], labels: [], className: 'Main' };
    const scene: SceneJson = {
      formatVersion: 2,
      stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
      rootSymbolId: 0,
      symbols: { '0': rootSym },
    };
    const player = new Player({ scene, backend: new FakeBackend(), clock: new ManualClock(), classRegistry: { Main }, shapeBounds: new Map() });
    expect(inCtor).toBe(player.stage);
    expect(parentInCtor).toBe(player.stage);
    expect(player.root.parent).toBe(player.stage);
    expect(player.stage as unknown).not.toBe(player.root);
    expect(player.stage._children).toEqual([player.root]);
    expect(player.root.stage).toBe(player.stage);
  });

  it('a pointer entry over empty space is delivered to the Stage_Object listener and not to a root clip listener', () => {
    const rootSym: SpriteSymbol = { type: 'sprite', frameCount: 1, frames: [[]], labels: [] };
    const scene: SceneJson = {
      formatVersion: 2,
      stage: { width: 100, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
      rootSymbolId: 0,
      symbols: { '0': rootSym },
    };
    const player = new Player({ scene, backend: new FakeBackend(), clock: new ManualClock(), classRegistry: {}, shapeBounds: new Map() });
    const onStage: string[] = [];
    let onRoot = 0;
    for (const t of [MouseEvent.MOUSE_MOVE, MouseEvent.MOUSE_DOWN, MouseEvent.MOUSE_UP, MouseEvent.CLICK]) {
      player.stage.addEventListener(t, (e) => {
        expect(e.target).toBe(player.stage);
        onStage.push(e.type);
      });
      player.root.addEventListener(t, () => onRoot++);
    }
    player.dispatchMouseDown(50, 50);
    player.dispatchMouseUp(50, 50);
    expect(onStage).toEqual(['mouseMove', 'mouseDown', 'mouseUp', 'click']);
    expect(onRoot).toBe(0);
  });
});
