// Synthetic scenes for AVM1 runtime unit tests: a Player on the FakeBackend with the given units, started at once.
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { ButtonSymbol, DisplayListEntry, SceneJson, SpriteSymbol } from '../../template/runtime/scene';
import type { Avm1Engine } from '../../template/avm1/engine';
import { clearAvm1Scripts, registerAvm1Script, setAvm1FileLength, startAvm1 } from '../../template/avm1/registry';
import { setTraceSink } from '../../template/shim/trace';
import { takeNamedLimits } from '../../template/shim/errorSink';
import type { HandUnit } from './avm1RuntimeHarness';
import { FakeBackend } from './fakeBackend';

const ID_CT: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];

export function entry(depth: number, symbolId: number, name = '', tx = 0, ty = 0): DisplayListEntry {
  return { depth, symbolId, matrix: [1, 0, 0, 1, tx, ty], colorTransform: ID_CT, name };
}

export function sprite(frames: DisplayListEntry[][], labels: Array<{ name: string; frame: number }> = []): SpriteSymbol {
  return { type: 'sprite', frameCount: frames.length, frames, labels };
}

export function button(states: DisplayListEntry[]): ButtonSymbol {
  return { type: 'button', trackAsMenu: false, states: { up: states, over: states, down: states, hit: states } };
}

/** Symbol 1 is a 40 x 30 shape at the origin; symbol 0 is the root. */
export function sceneOf(root: SpriteSymbol, extra: SceneJson['symbols'] = {}, frameRate = 10): SceneJson {
  return {
    formatVersion: 4,
    stage: { width: 200, height: 200, backgroundColor: '#ffffff', frameRate },
    rootSymbolId: 0,
    symbols: { '0': root, '1': { type: 'shape', file: '1.shape.json', origin: { x: 0, y: 0 }, size: { width: 40, height: 30 } }, ...extra },
  };
}

export interface Started {
  player: Player;
  engine: Avm1Engine;
  backend: FakeBackend;
  lines: string[];
  errors: Array<{ site: string; message: string }>;
  /** Runs n frame steps. */
  step(n?: number): void;
  /** Named_Limits recorded since the start (taken once). */
  limits(): string[];
  /** Restores the trace sink and the registry. */
  done(): void;
}

let nextFileLength: number | undefined;

/** The next `start` runs as a project whose index set this file length (as `registerAvm1Scripts` does); one start only. */
export function setAvm1FileLengthForNextStart(bytes: number): void {
  nextFileLength = bytes;
}

export function start(scene: SceneJson, units: readonly HandUnit[], opts: { swfVersion?: number; exports?: Record<string, number> } = {}): Started {
  const lines: string[] = [];
  const errors: Started['errors'] = [];
  takeNamedLimits();
  setTraceSink((...args: unknown[]) => void lines.push(String(args[0])));
  clearAvm1Scripts();
  if (nextFileLength !== undefined) setAvm1FileLength(nextFileLength);
  nextFileLength = undefined;
  for (const u of units) registerAvm1Script(u.meta, u.fn);
  const backend = new FakeBackend();
  const clock = new ManualClock();
  const shapeBounds = new Map([[1, { x: 0, y: 0, width: 40, height: 30 }]]);
  const player = new Player({ scene, backend, clock, classRegistry: {}, shapeBounds, onCaughtError: (e) => void errors.push({ site: e.site, message: e.message }) });
  const engine = startAvm1(player, { swfVersion: opts.swfVersion ?? 15, ...(opts.exports === undefined ? {} : { exports: opts.exports }) });
  return {
    player,
    engine,
    backend,
    lines,
    errors,
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        clock.advance(player.frameIntervalMs);
        player.update();
      }
    },
    limits: () => takeNamedLimits().map((l) => l.id),
    done() {
      setTraceSink(null);
      clearAvm1Scripts();
    },
  };
}
