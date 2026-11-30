// Child process of the AVM1 scoreboard test (test/e2e/avm1PipelineScoreboard.e2e.test.ts). Run as:
//   node --import tsx test/support/avm1ScoreRunner.ts <projectDir> <planJson> <resultJson>
// Runs an Emitted_Project of an ActionScript 1/2 file headless in Node, the way src/main.ts starts it (register the
// scripts, build the Player, startAvm1 with the SWF version and the export table of src/avm1/index.ts), for plan.tickCount frames, replaying the planned pointer and key input, and
// writes the trace lines. Everything is imported from the project, so the Player and the AVM1 runtime under avm1/
// share one Shim. Modelled on src/verify/edge/replayRunner.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ShapeBounds } from '../../template/runtime/backend';
import { FakeBackend } from '../../src/verify/edge/fakeBackend';
import type { ReplayPlan } from '../../src/verify/core/replayPlan';
import { formatTraceCall, splitTraceLines } from '../../src/verify/core/traceFormat';

export interface Avm1ScoreResult {
  lines: string[];
  ticksRun: number;
  error: string | null;
  caughtErrors: string[];
  /** Named_Limits the runtime recorded during the run (ids), for scripts/avm1-corpus.ts; absent when not read. */
  namedLimits?: string[];
}

async function main(): Promise<void> {
  const [projectArg, planPath, resultPath] = process.argv.slice(2);
  if (projectArg === undefined || planPath === undefined || resultPath === undefined) throw new Error('usage: avm1ScoreRunner <projectDir> <planJson> <resultJson>');
  const projectDir = resolve(projectArg);
  const plan = JSON.parse(readFileSync(planPath, 'utf8')) as ReplayPlan;
  const load = (rel: string): Promise<any> => import(pathToFileURL(resolve(projectDir, rel)).href);
  const lines: string[] = [];
  const caughtErrors: string[] = [];
  let ticksRun = 0;
  let error: string | null = null;
  let setTraceSink: ((fn: ((...args: unknown[]) => void) | null) => void) | null = null;
  let takeNamedLimits: (() => Array<{ id: string }>) | null = null;
  try {
    const [playerMod, clockMod, loaderMod, traceMod, internalMod, classesMod, eventsMod, indexMod, registryMod] = await Promise.all([
      load('runtime/player.ts'),
      load('runtime/clock.ts'),
      load('runtime/loader.ts'),
      load('shim/trace.ts'),
      load('shim/internal.ts'),
      load('src/classes.ts'),
      load('shim/events.ts'),
      load('src/avm1/index.ts'),
      load('avm1/registry.ts'),
    ]);
    setTraceSink = traceMod.setTraceSink;
    takeNamedLimits = (await load('shim/errorSink.ts')).takeNamedLimits;
    const sink = (...args: unknown[]): void => {
      // trace("") is one empty line (splitTraceLines gives none for empty text).
      const text = formatTraceCall(args);
      if (text === '') lines.push('');
      else for (const t of splitTraceLines(text)) lines.push(t);
    };
    traceMod.setTraceSink(sink);

    const readText = (rel: string): string => readFileSync(resolve(projectDir, rel), 'utf8');
    const backend = new FakeBackend();
    const rawScene = JSON.parse(readText('assets/scene.json')) as {
      symbols: Record<string, { type: string; origin?: { x: number; y: number }; size?: { width: number; height: number } }>;
    };
    for (const [key, sym] of Object.entries(rawScene.symbols)) {
      if (sym.type !== 'shape' || sym.origin === undefined || sym.size === undefined) continue;
      const b: ShapeBounds = { x: -sym.origin.x, y: -sym.origin.y, width: sym.size.width, height: sym.size.height };
      backend.shapeBounds.set(Number(key), b);
    }
    const loaded = await loaderMod.loadScene(async (url: string) => readText(url), backend);
    if (loaded === null) throw new Error(`scene load failed: ${backend.errors.join('; ')}`);

    // The order of src/main.ts: register, build the Player, start AVM1.
    indexMod.registerAvm1Scripts();
    const clock = new clockMod.ManualClock();
    const player = new playerMod.Player({
      scene: loaded.scene,
      backend,
      clock,
      classRegistry: classesMod.classRegistry,
      shapeBounds: loaded.shapeBounds,
      shapes: loaded.shapes,
      onCaughtError: (c: { site: string; message: string }) => void caughtErrors.push(`${c.site}: ${c.message}`),
    });
    registryMod.startAvm1(player, { swfVersion: indexMod.avm1SwfVersion, exports: indexMod.avm1Exports });

    for (let tick = 0; tick < plan.tickCount; tick++) {
      if (tick === 0) internalMod.exitFrame(player.root);
      else {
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
        if (k.tick !== tick) continue;
        player.dispatchKey(k.kind === 'down' ? eventsMod.KeyboardEvent.KEY_DOWN : eventsMod.KeyboardEvent.KEY_UP, k.keyCode);
      }
      ticksRun = tick + 1;
    }
  } catch (e) {
    error = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
  } finally {
    setTraceSink?.(null);
  }
  const namedLimits = takeNamedLimits === null ? undefined : takeNamedLimits().map((l) => l.id).sort();
  const result: Avm1ScoreResult = { lines, ticksRun, error, caughtErrors, ...(namedLimits === undefined ? {} : { namedLimits }) };
  writeFileSync(resultPath, JSON.stringify(result), 'utf8');
}

void main();
