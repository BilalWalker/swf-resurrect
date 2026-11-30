// The script registry the emitted project uses (contract point 3, exact shape): `src/avm1/index.ts` calls
// registerAvm1Script once per translated unit, and main.ts calls startAvm1 once the Player exists.
import type { Player } from '../runtime/player';
import { messageOf } from '../runtime/errorReport';
import { reportCaughtError } from '../shim/internal';
import { Avm1Engine, type Avm1StartOptions, type Avm1Unit } from './engine';
import type { Avm1UnitFn, Avm1UnitMeta } from './types';

const units: Avm1Unit[] = [];

/** Registers one translated unit. Units of one frame, event or class run in registration order. */
export function registerAvm1Script(unitMeta: Avm1UnitMeta, fn: Avm1UnitFn): void {
  units.push({
    meta: {
      id: unitMeta.id,
      kind: unitMeta.kind,
      owner: unitMeta.owner,
      frame: unitMeta.frame,
      events: [...unitMeta.events],
      className: unitMeta.className,
    },
    fn,
  });
}

/** Test seam: forgets every registered unit. */
export function clearAvm1Scripts(): void {
  units.length = 0;
}

let current: Avm1Engine | null = null;

/** The engine of the last startAvm1 call (tests and inspection). */
export function currentAvm1Engine(): Avm1Engine | null {
  return current;
}

/** Passes over the class units while each pass defines at least one more class (a subclass may come first). */
const MAX_CLASS_PASSES = 32;

/**
 * Starts the AVM1 runtime on a Player built from Scene_JSON. Call it once, right after the Player is constructed (its
 * constructor runs no AVM1 code). It runs, in order: the class units (`__Packages`, retried while a superclass is
 * still missing), the init-clip units, then frame 1 of the root and of every clip frame 1 built (clip events first),
 * and from then on hooks every frame step, pointer entry and key event.
 *
 * Known difference: init-clip units run at start, not when the frame that holds their DoInitAction is reached.
 */
export function startAvm1(player: Player, options: Avm1StartOptions): Avm1Engine {
  const engine = new Avm1Engine(player, options, units.slice());
  current = engine;
  runClassUnits(engine);
  for (const u of units) {
    if (u.meta.kind !== 'initClip') continue;
    const thrown = engine.runStartUnit(u);
    if (thrown !== null) reportCaughtError({ site: `AVM1 initClip ${u.meta.id}`, message: messageOf(thrown), className: null });
  }
  engine.startRoot();
  engine.queue.drain();
  player.setAvm1Hooks({
    afterFrameStep: () => engine.afterFrameStep(),
    pointer: (kind, target) => engine.pointer(kind, target),
  });
  player.stage.addEventListener('keyDown', (ev) => engine.key('keyDown', (ev as unknown as { keyCode: number }).keyCode));
  player.stage.addEventListener('keyUp', (ev) => engine.key('keyUp', (ev as unknown as { keyCode: number }).keyCode));
  return engine;
}

function runClassUnits(engine: Avm1Engine): void {
  let pending = units.filter((u) => u.meta.kind === 'class');
  let errors = new Map<Avm1Unit, unknown>();
  for (let pass = 0; pass < MAX_CLASS_PASSES && pending.length > 0; pass++) {
    const failed: Avm1Unit[] = [];
    errors = new Map();
    for (const u of pending) {
      const thrown = engine.runStartUnit(u);
      if (thrown !== null) {
        failed.push(u);
        errors.set(u, thrown);
      }
    }
    if (failed.length === pending.length) break;
    pending = failed;
  }
  for (const [u, thrown] of errors) {
    reportCaughtError({ site: `AVM1 class ${u.meta.className ?? u.meta.id}`, message: messageOf(thrown), className: u.meta.className });
  }
}
