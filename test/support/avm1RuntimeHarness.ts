// Runs hand-written AVM1 units on the AVM1 runtime with a Ruffle reference test's Scene_JSON, the way Ruffle's test
// runner does: frame 1 is the Player constructor plus startAvm1, then one Player.update per further frame of
// test.toml (`num_frames`), with the input of input.json replayed through the Player's pointer entries.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import { parseScene } from '../../template/runtime/scene';
import { clearAvm1Scripts, registerAvm1Script, startAvm1 } from '../../template/avm1/registry';
import type { Avm1UnitFn, Avm1UnitMeta } from '../../template/avm1/types';
import { setTraceSink } from '../../template/shim/trace';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { parseTickOptions, planReplay } from '../../src/verify/core/replayPlan';
import { FakeBackend } from './fakeBackend';

export interface HandUnit {
  meta: Avm1UnitMeta;
  fn: Avm1UnitFn;
}

export interface FixtureRun {
  lines: string[];
  expected: string[];
  errors: Array<{ site: string; message: string }>;
  limits: Array<{ id: string; detail: string }>;
}

export const FIXTURES = join(__dirname, '..', 'fixtures', 'avm1Runtime');

/** The lines of output.txt (each trace call ends with a newline). */
export function referenceLines(text: string): string[] {
  const parts = text.split('\n');
  if (parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/** A plain unit meta for a frame script of the root or of a sprite. */
export function frameUnit(id: string, owner: 'root' | number, frame: number, fn: Avm1UnitFn): HandUnit {
  return {
    meta: { id, kind: 'frame', owner: owner === 'root' ? { type: 'root' } : { type: 'sprite', characterId: owner }, frame, events: [], className: null },
    fn,
  };
}

export function clipEventUnit(id: string, parent: 'root' | number, frame: number, depth: number, events: string[], fn: Avm1UnitFn): HandUnit {
  return { meta: { id, kind: 'clipEvent', owner: { type: 'placement', parent, frame, depth }, frame: null, events, className: null }, fn };
}

export function buttonUnit(id: string, characterId: number, events: string[], fn: Avm1UnitFn): HandUnit {
  return { meta: { id, kind: 'button', owner: { type: 'button', characterId }, frame: null, events, className: null }, fn };
}

export function classUnit(id: string, className: string, fn: Avm1UnitFn): HandUnit {
  return { meta: { id, kind: 'class', owner: { type: 'root' }, frame: null, events: [], className }, fn };
}

/** Runs one fixture directory with the given units. */
export function runFixture(name: string, units: readonly HandUnit[], opts: { swfVersion: number; exports?: Record<string, number> }): FixtureRun {
  const dir = join(FIXTURES, name);
  const scene = parseScene(readFileSync(join(dir, 'scene.json'), 'utf8'));
  const toml = readFileSync(join(dir, 'test.toml'), 'utf8');
  let input = '[]';
  try {
    input = readFileSync(join(dir, 'input.json'), 'utf8');
  } catch {
    input = '[]';
  }
  const tickOpts = parseTickOptions(toml);
  const plan = planReplay(input, tickOpts.numFrames ?? tickOpts.numTicks, tickOpts.numFrames !== null ? 'num_frames' : 'num_ticks');
  if ('error' in plan) throw new Error(`replay plan: ${plan.error}`);
  if (plan.problems.length > 0) throw new Error(`replay plan problems: ${JSON.stringify(plan.problems)}`);
  const backend = new FakeBackend();
  const shapeBounds = new Map<number, { x: number; y: number; width: number; height: number }>();
  for (const [key, sym] of Object.entries(scene.symbols)) {
    if (sym.type === 'shape') shapeBounds.set(Number(key), { x: -sym.origin.x, y: -sym.origin.y, width: sym.size.width, height: sym.size.height });
  }
  const lines: string[] = [];
  const errors: FixtureRun['errors'] = [];
  takeNamedLimits();
  setTraceSink((...args: unknown[]) => {
    for (const t of String(args[0]).split('\n')) lines.push(t);
  });
  clearAvm1Scripts();
  try {
    for (const u of units) registerAvm1Script(u.meta, u.fn);
    const clock = new ManualClock();
    const player = new Player({
      scene,
      backend,
      clock,
      classRegistry: {},
      shapeBounds,
      onCaughtError: (e) => errors.push({ site: e.site, message: e.message }),
    });
    startAvm1(player, opts);
    for (let tick = 0; tick < plan.tickCount; tick++) {
      if (tick > 0) {
        clock.advance(player.frameIntervalMs);
        player.update();
      }
      for (const p of plan.pointers) {
        if (p.tick !== tick) continue;
        if (p.kind === 'move') player.dispatchMouseMove(p.x, p.y);
        else if (p.kind === 'down') player.dispatchMouseDown(p.x, p.y);
        else player.dispatchMouseUp(p.x, p.y);
      }
      for (const k of plan.keys ?? []) {
        if (k.tick === tick) player.dispatchKey(k.kind === 'down' ? 'keyDown' : 'keyUp', k.keyCode);
      }
    }
  } finally {
    setTraceSink(null);
    clearAvm1Scripts();
  }
  return { lines, expected: referenceLines(readFileSync(join(dir, 'output.txt'), 'utf8')), errors, limits: takeNamedLimits() };
}
