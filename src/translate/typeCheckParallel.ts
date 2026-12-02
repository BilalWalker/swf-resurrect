// The type-check gate of a large ActionScript 1/2 project, split over worker threads (Edge: node:worker_threads).
//
// An AVM1 project is mostly its translated units, src/avm1/<id>.ts, which import only the runtime's types and never
// each other. Checking them is most of the gate's time (5298 units of one file, 847k lines, took 34 s of 40 s). Each
// worker builds a program of the runtime and one chunk of units and reports that chunk's diagnostics; the main
// thread checks everything else (the runtime, the Shim, src/main.ts, src/avm1/index.ts) at the same time. The
// result is the same set of errors as one program gives, sorted the same way.
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { checkProgram, typeCheckProject, type GateError, type GateInput, type GateResult } from './typeCheckGate';

/** Fewer units than this are checked in one program, as before (the workers' start-up would cost more). */
export const PARALLEL_MIN_UNITS = 1000;

/** A translated AVM1 unit: src/avm1/<id>.ts, not the index that registers them. */
export function isAvm1Unit(rel: string): boolean {
  return rel.startsWith('src/avm1/') && rel.endsWith('.ts') && !rel.slice('src/avm1/'.length).includes('/') && rel !== 'src/avm1/index.ts';
}

/** `items` in `n` chunks of nearly equal size, in order. */
export function chunksOf<T>(items: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  const size = Math.ceil(items.length / n);
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortErrors(errors: GateError[]): GateError[] {
  return errors.sort(
    (a, b) => byCodeUnit(a.file, b.file) || a.line - b.line || a.column - b.column || a.code - b.code || byCodeUnit(a.message, b.message),
  );
}

/** Workers used for a large project: half the cores, at most 4 (each holds a program of the runtime); below 2, none. */
function workerCount(): number {
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

/** The gate over `input`: in one program, or with the units split over workers when there are many. */
export async function typeCheckProjectParallel(input: GateInput, workers = workerCount(), minUnits = PARALLEL_MIN_UNITS): Promise<GateResult> {
  const units = [...input.files.keys()].filter(isAvm1Unit).sort(byCodeUnit);
  // One worker would only run the units beside a much smaller main check, for a second copy of the runtime and a
  // worker's start-up: on a machine with 2 or 3 cores (half the cores is then 1) the single program is as fast.
  if (units.length < minUnits || workers < 2) return typeCheckProject(input);
  const shared: Array<[string, string]> = [...input.files].filter(([rel]) => !isAvm1Unit(rel));
  const jobs = chunksOf(units, workers).map(
    (chunk) =>
      new Promise<GateResult>((resolveJob, rejectJob) => {
        const files = [...shared, ...chunk.map((rel): [string, string] => [rel, input.files.get(rel) as string])];
        const w = new Worker(new URL('./typeCheckWorker.ts', import.meta.url), {
          workerData: { files, repoRoot: input.repoRoot, chunk },
        });
        w.once('message', (r: GateResult) => resolveJob(r));
        w.once('error', rejectJob);
        w.once('exit', (code) => {
          if (code !== 0) rejectJob(new Error(`type-check worker exited with code ${code}`));
        });
      }),
  );
  // The rest of the project, here, while the workers check the units.
  const main = checkProgram(input, { roots: (rel) => !isAvm1Unit(rel), report: (rel) => !isAvm1Unit(rel), global: true });
  const parts = [main, ...(await Promise.all(jobs))];
  const moduleEval: Record<string, NonNullable<GateResult['moduleEval']>[string]> = {};
  for (const p of parts) Object.assign(moduleEval, p.moduleEval ?? {});
  return { errors: sortErrors(parts.flatMap((p) => p.errors)), moduleEval };
}
