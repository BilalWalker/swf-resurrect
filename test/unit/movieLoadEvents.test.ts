import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { SceneJson, SpriteSymbol } from '../../template/runtime/scene';
import { Event } from '../../template/shim/events';
import type { ProgressEvent } from '../../template/shim/netEvents';
import { FakeBackend } from '../support/fakeBackend';

function play(): { player: Player; clock: ManualClock } {
  const root: SpriteSymbol = { type: 'sprite', frameCount: 2, frames: [[], []], labels: [] };
  const scene: SceneJson = {
    formatVersion: 3,
    stage: { width: 320, height: 240, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: { '0': root },
  };
  const clock = new ManualClock();
  return { player: new Player({ scene, backend: new FakeBackend(), clock, classRegistry: {}, shapeBounds: new Map() }), clock };
}

function step(p: { player: Player; clock: ManualClock }): void {
  p.clock.advance(p.player.frameIntervalMs);
  p.player.update();
}

describe('load events of the movie loaderInfo', () => {
  it('sends progress with every byte, then init and complete, once, after the first frame step', () => {
    const p = play();
    const info = p.player.root.loaderInfo;
    const seen: string[] = [];
    const onProgress = (e: Event): void => {
      const pe = e as ProgressEvent;
      seen.push(`progress ${pe.bytesLoaded}/${pe.bytesTotal}`);
    };
    const onInit = (): void => void seen.push('init');
    const onComplete = (): void => void seen.push('complete');
    info.addEventListener('progress', onProgress);
    info.addEventListener(Event.INIT, onInit);
    info.addEventListener(Event.COMPLETE, onComplete);
    try {
      expect(seen).toEqual([]);
      step(p);
      expect(seen).toEqual(['progress 1/1', 'init', 'complete']);
      step(p);
      step(p);
      expect(seen).toHaveLength(3);
    } finally {
      info.removeEventListener('progress', onProgress);
      info.removeEventListener(Event.INIT, onInit);
      info.removeEventListener(Event.COMPLETE, onComplete);
    }
  });

  it('lets a listener that throws leave the other events to run', () => {
    const p = play();
    const info = p.player.root.loaderInfo;
    const seen: string[] = [];
    const boom = (): void => {
      throw new Error('boom');
    };
    const onComplete = (): void => void seen.push('complete');
    info.addEventListener('progress', boom);
    info.addEventListener(Event.COMPLETE, onComplete);
    try {
      step(p);
      expect(seen).toEqual(['complete']);
    } finally {
      info.removeEventListener('progress', boom);
      info.removeEventListener(Event.COMPLETE, onComplete);
    }
  });
});
