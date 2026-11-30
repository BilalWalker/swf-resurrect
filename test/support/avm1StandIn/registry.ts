// Test-only stand-in for template/avm1/registry.ts (AVM1 contract point 3), used by the AVM1 translator and
// pipeline tests until the real runtime is joined. Same exported names and signatures as the contract:
// registerAvm1Script(unitMeta, fn), startAvm1(player, { swfVersion }) and the types Avm1Object, Avm1Scope,
// Avm1Runtime. It is deliberately tiny: it runs class and #initclip units once, then the frame scripts of the
// ROOT timeline only, each time the root enters a frame; buttons, clip events, sprite frame scripts and handler
// properties are not run. `trace` lines go to globalThis.__avm1StandInTrace. It imports only ./rt, so it
// type-checks both in the repository and inside an Emitted_Project (copied to avm1/registry.ts and avm1/rt.ts).
import { makeRt, makeScope } from './rt';
import type { Avm1Object, Avm1Runtime, Avm1Scope } from './rt';

export type { Avm1Object, Avm1Runtime, Avm1Scope };

export interface Avm1UnitMeta {
  id: string;
  kind: 'frame' | 'button' | 'clipEvent' | 'class' | 'initClip';
  owner: { type: 'root' } | { type: 'sprite'; characterId: number } | { type: 'button'; characterId: number }
    | { type: 'placement'; parent: 'root' | number; frame: number; depth: number };
  frame: number | null;
  events: string[];
  className: string | null;
}

type UnitFn = (self: Avm1Object, s: Avm1Scope, rt: Avm1Runtime) => void;

const units: Array<{ meta: Avm1UnitMeta; fn: UnitFn }> = [];

export function registerAvm1Script(unitMeta: Avm1UnitMeta, fn: UnitFn): void {
  units.push({ meta: unitMeta, fn });
}

function emitTrace(v: unknown): void {
  const sink = (globalThis as { __avm1StandInTrace?: (line: string) => void }).__avm1StandInTrace;
  sink?.(v === undefined ? 'undefined' : String(v));
}

/** The root MovieClip of the Player, as far as the stand-in reads it. */
interface RootClip {
  currentFrame: number;
  totalFrames: number;
  stop(): void;
  play(): void;
  gotoAndStop(f: unknown): void;
  gotoAndPlay(f: unknown): void;
  nextFrame(): void;
  prevFrame(): void;
}

export function startAvm1(player: { root: unknown; update(): void }, opts: { swfVersion: number; exports?: Record<string, number> }): void {
  void opts;
  const root = player.root as RootClip;
  const rt = makeRt();
  const global: Avm1Object = {
    trace: emitTrace, Object, Array, Math, String, Number, Boolean,
    getTimer: (): number => 0, ASSetPropFlags: (): void => undefined,
  };
  const clip: Avm1Object = {};
  Object.defineProperties(clip, {
    _currentframe: { get: (): number => root.currentFrame },
    _totalframes: { get: (): number => root.totalFrames },
    stop: { value: () => root.stop() },
    play: { value: () => root.play() },
    gotoAndStop: { value: (f: unknown) => root.gotoAndStop(f) },
    gotoAndPlay: { value: (f: unknown) => root.gotoAndPlay(f) },
    nextFrame: { value: () => root.nextFrame() },
    prevFrame: { value: () => root.prevFrame() },
    _root: { get: (): Avm1Object => clip },
  });
  const s = makeScope(clip, global);
  const run = (u: { fn: UnitFn }): void => {
    try {
      u.fn(clip, s, rt);
    } catch (e) {
      console.error(e);
    }
  };
  for (const u of units) if (u.meta.kind === 'class' || u.meta.kind === 'initClip') run(u);
  const frameScripts = (frame: number): void => {
    for (const u of units) if (u.meta.kind === 'frame' && u.meta.owner.type === 'root' && u.meta.frame === frame) run(u);
  };
  frameScripts(root.currentFrame);
  const update = player.update.bind(player);
  player.update = (): void => {
    const before = root.currentFrame;
    update();
    if (root.currentFrame !== before) frameScripts(root.currentFrame);
  };
}
