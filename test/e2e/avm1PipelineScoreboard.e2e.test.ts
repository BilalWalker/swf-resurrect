// AVM1 scoreboard (AVM1 contract point 4): for each Ruffle avm1 test copied into test/fixtures/avm1/<name>/
// (PROVENANCE.md there), run the pipeline with real FFDec, run the built project headless in Node for the frames of
// test.toml (replaying input.json when there is one), and compare the trace with output.txt. A test passes when the
// trace equals output.txt line for line.
//
// The runtime: when template/avm1/registry.ts exists (the AVM1 runtime of Stream 4 is joined), the real template is
// used. Until then the template is copied with the test stand-in of test/support/avm1StandIn/ as avm1/: it runs
// class and #initclip code and ROOT frame scripts only, with ECMAScript semantics. The two lists below say which
// names must pass in each case; every other name is run and its result printed, not asserted.
//
// Skipped with the reason when Java or the FFDec jar (SWF_RESURRECT_FFDEC, else tools/ffdec/ffdec-cli.jar) is missing.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { convertStage } from '../../src/convert/writeConverted';
import { emit } from '../../src/emit/emit';
import { runPipeline } from '../../src/pipeline/pipeline';
import type { PipelineStages } from '../../src/pipeline/pipeline';
import { translateStage } from '../../src/translate/translateStage';
import { typeCheckProject } from '../../src/translate/typeCheckGate';
import { unpack } from '../../src/unpack/unpack';
import { parseTickOptions, planReplay } from '../../src/verify/core/replayPlan';
import type { ReplayPlan } from '../../src/verify/core/replayPlan';
import { splitTraceLines } from '../../src/verify/core/traceFormat';
import { withSlot } from '../support/slots';
import type { Avm1ScoreResult } from '../support/avm1ScoreRunner';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const fixtures = resolve(repoRoot, 'test/fixtures/avm1');
const jar = process.env.SWF_RESURRECT_FFDEC || resolve(repoRoot, 'tools/ffdec/ffdec-cli.jar');
const realRuntime = existsSync(resolve(repoRoot, 'template/avm1/registry.ts'));

/** Every fixture of the scoreboard (the starting list of the streams brief). */
const ALL = [
  'goto_frame', 'goto_frame2', 'goto_frame_number', 'goto_label', 'goto_methods', 'timeline_function_def', 'button_children',
  'clip_events', 'set_interval', 'attach_movie', 'duplicate_movie_clip', 'extends_chain', 'mouse_events',
];

/**
 * Must pass once the real AVM1 runtime is joined: the four whose hand-written translations Stream 4 proves on its
 * runtime (contract point 6), and extends_chain, which needs only trace, classes and instanceof. Every one of the 13
 * translates without a problem (test/e2e/avm1Translate.e2e.test.ts), so the others are expected to pass as the runtime
 * grows; attach_movie also needs the ExportAssets names, which Scene_JSON does not carry yet.
 */
const EXPECTED_WITH_RUNTIME = ['goto_frame', 'timeline_function_def', 'clip_events', 'set_interval', 'extends_chain'];

/**
 * Pass with the test stand-in (root frame scripts only), measured: their traces come from root frame scripts and
 * classes alone. The others need sprite frame scripts, clip events, buttons, goto semantics or timers.
 */
const EXPECTED_WITH_STAND_IN = ['extends_chain', 'timeline_function_def'];

function skipReason(): string | null {
  const java = spawnSync('java', ['-version'], { windowsHide: true });
  if (java.error !== undefined || java.status !== 0) return 'Java is not available on PATH';
  if (!existsSync(jar)) return `FFDec jar not found at ${jar} (set SWF_RESURRECT_FFDEC)`;
  return null;
}
const reason = skipReason();

const stages: PipelineStages = {
  unpack,
  convert: convertStage,
  translate: translateStage,
  emit,
  gate: (files) => typeCheckProject({ files, repoRoot }),
  async typeCheck() {
    throw new Error('the gate runs inside Emit');
  },
};

let work = '';
let templateDir = '';
const scores = new Map<string, { pass: boolean; detail: string }>();

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'avm1-score-'));
  if (realRuntime) {
    templateDir = resolve(repoRoot, 'template');
  } else {
    templateDir = join(work, 'template');
    cpSync(resolve(repoRoot, 'template'), templateDir, { recursive: true });
    cpSync(resolve(repoRoot, 'test/support/avm1StandIn'), join(templateDir, 'avm1'), { recursive: true });
  }
});

afterAll(() => {
  if (work !== '') rmSync(work, { recursive: true, force: true });
  const rows = ALL.filter((n) => scores.has(n)).map((n) => `| ${n} | ${scores.get(n)?.pass ? 'pass' : 'fail'} | ${scores.get(n)?.detail ?? ''} |`);
  const passed = ALL.filter((n) => scores.get(n)?.pass === true).length;
  console.log(`\nAVM1 scoreboard (${realRuntime ? 'real runtime' : 'test stand-in runtime'}): ${passed} of ${scores.size}\n| Test | Result | Detail |\n|---|---|---|\n${rows.join('\n')}\n`);
});

/** Runs the emitted project headless for the plan and returns the trace. */
async function runProject(projectDir: string, plan: ReplayPlan): Promise<Avm1ScoreResult> {
  const dir = join(work, `run-${Math.random().toString(36).slice(2)}`);
  await mkdir(dir, { recursive: true });
  const planPath = join(dir, 'plan.json');
  const resultPath = join(dir, 'result.json');
  await writeFile(planPath, JSON.stringify(plan), 'utf8');
  const runner = fileURLToPath(new URL('../support/avm1ScoreRunner.ts', import.meta.url));
  const stderr = await new Promise<string>((done) => {
    const child = spawn(process.execPath, ['--import', 'tsx', runner, projectDir, planPath, resultPath], { cwd: repoRoot, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let text = '';
    child.stderr.on('data', (d: Buffer) => { if (text.length < 4000) text += d.toString('utf8'); });
    const timer = setTimeout(() => child.kill(), 60_000);
    child.on('close', () => { clearTimeout(timer); done(text); });
  });
  try {
    return JSON.parse(await readFile(resultPath, 'utf8')) as Avm1ScoreResult;
  } catch {
    return { lines: [], ticksRun: 0, error: `runner gave no result: ${stderr.trim()}`, caughtErrors: [] };
  }
}

/** First differing line, for the printed table. */
function firstDifference(want: readonly string[], got: readonly string[]): string {
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (want[i] !== got[i]) return `line ${i + 1}: want ${JSON.stringify(want[i] ?? '<end>')}, got ${JSON.stringify(got[i] ?? '<end>')}`;
  }
  return '';
}

describe.skipIf(reason !== null)(`AVM1 scoreboard${reason === null ? '' : ` (skipped: ${reason})`}`, () => {
  it.each(ALL)('%s', async (name) => {
    const dir = join(fixtures, name);
    const outDir = join(work, name, 'out');
    const io = { out: () => undefined, err: () => undefined };
    const exit = await withSlot('pipeline', 3, () => runPipeline({
      swfPath: join(dir, 'test.swf'), outputDir: outDir, force: false, keepWork: false, ffdecJarPath: jar, templateDir,
      handwrittenDir: null, handwrittenClasses: [], cwd: work, homeDir: homedir(),
    }, stages, io));
    const outcome = JSON.parse(await readFile(join(outDir, 'outcome.json'), 'utf8')) as { outcome: string; facts: { scriptVersion: string }; numbers: { candidateClasses: number; translatedClasses: number; typeErrors: number } };
    // Every fixture goes the AVM1 path, translates every unit and type-checks against the runtime in use.
    expect(exit, JSON.stringify(outcome)).toBe(0);
    // mouse_events has its only scripts in a DefineButton2 tag, which the Facts do not count: scriptVersion is
    // `unknown` there, and the dump (not AS3) still sends it down the AVM1 path.
    expect(['as1-2', 'unknown']).toContain(outcome.facts.scriptVersion);
    expect(outcome.numbers.translatedClasses).toBe(outcome.numbers.candidateClasses);
    expect(outcome.numbers.typeErrors).toBe(0);
    expect(outcome.outcome).toBe('converted');
    // The linkage names reach the runtime through src/avm1/index.ts (attach_movie: character 2 is "Clip").
    if (name === 'attach_movie') expect(await readFile(join(outDir, 'src/avm1/index.ts'), 'utf8')).toContain('\n  "Clip": 2,\n');

    const toml = readFileSync(join(dir, 'test.toml'), 'utf8');
    const ticks = parseTickOptions(toml);
    const frames = ticks.numFrames ?? ticks.numTicks ?? 1;
    const inputPath = join(dir, 'input.json');
    const planned = existsSync(inputPath) ? planReplay(readFileSync(inputPath, 'utf8'), frames) : null;
    if (planned !== null && 'error' in planned) throw new Error(`input.json of ${name}: ${planned.error}`);
    const plan: ReplayPlan = planned ?? { tickCount: frames, tickSource: 'num_frames', pointers: [], keys: [], pressReleasePairs: 0, problems: [] };
    const result = await runProject(outDir, plan);
    const want = splitTraceLines(readFileSync(join(dir, 'output.txt'), 'utf8'));
    const pass = result.error === null && JSON.stringify(result.lines) === JSON.stringify(want);
    scores.set(name, { pass, detail: result.error !== null ? `runner error: ${result.error.split('\n')[0]}` : pass ? '' : firstDifference(want, result.lines) });
    const mustPass = realRuntime ? EXPECTED_WITH_RUNTIME.includes(name) : EXPECTED_WITH_STAND_IN.includes(name);
    if (mustPass) {
      expect(result.error).toBeNull();
      expect(result.lines).toEqual(want);
    } else if (!realRuntime) {
      // With the stand-in, the measured list is exact: a name that starts to pass must be added above.
      expect(pass, `${name} passes with the stand-in now; add it to EXPECTED_WITH_STAND_IN`).toBe(false);
    }
    await rm(join(work, name), { recursive: true, force: true }).catch(() => undefined);
  }, 240_000);
});
