// The AVM1 corpus number: every Ruffle avm1 test that has test.swf and output.txt, converted by the pipeline and run
// by the scoreboard's runner (test/support/avm1ScoreRunner.ts) for the frames of its test.toml, with its input.json
// replayed. Each test lands in exactly one class:
//   pass          the trace equals output.txt line for line
//   differs       the project ran and the trace differs (first differing line kept)
//   refused       the pipeline refused the file (reason code kept)
//   failed        the pipeline failed (reason code kept), or crashed
//   input         input.json holds input the runner cannot give (named), so the test is not run
//   runner-error  the runner stopped with an error or gave no result
//   timeout       the test did not end within the time bound (pipeline and run together)
// No test is left out or chosen: the list is every directory with test.swf and output.txt. Tags from test.toml
// (known_failure: Ruffle itself does not pass it; audio, video, network, image comparison) are kept with each result
// and counted in the summary, never used to drop a test.
//
//   npx tsx scripts/avm1-corpus.ts [--corpus <dir>] [--out <dir>] [--jobs N] [--timeout-s S] [--only a,b] [--fresh]
//
// Results go to <out>/results/<name>.json (default out: .work/avm1-corpus, ignored by git). A test that already has
// a result is not run again (resumable); --fresh starts over. The summary (counts and the most common causes) is
// printed and written to <out>/summary.md and <out>/summary.json at the end, from every result file present.
// Needs Java and FFDec (SWF_RESURRECT_FFDEC, else tools/ffdec/ffdec-cli.jar).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const DEFAULT_CORPUS = 'D:/swf-resurrect/.work/avm1-ref/ruffle/tests/tests/swfs/avm1';

type Category = 'pass' | 'differs' | 'refused' | 'failed' | 'input' | 'runner-error' | 'timeout';
const CATEGORIES: readonly Category[] = ['pass', 'differs', 'refused', 'failed', 'input', 'runner-error', 'timeout'];

interface CorpusResult {
  name: string;
  category: Category;
  /** Reason code (refused/failed), input problem kinds (input), first error line (runner-error), first difference (differs). */
  detail: string;
  outcome: string | null;
  units: { candidate: number; translated: number } | null;
  /** Constructs of the units that did not translate (unsupported-features.json, untranslated-code). */
  untranslated: string[];
  /** Named_Limits the runtime recorded while running. */
  runtimeLimits: string[];
  tags: string[];
  frames: number;
  durationMs: number;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function tomlTags(toml: string): string[] {
  const tags: string[] = [];
  const has = (re: RegExp): boolean => re.test(toml);
  if (has(/^\s*known_failure\s*=\s*true/m)) tags.push('known_failure');
  if (has(/^\s*with_audio\s*=\s*true/m) || has(/^\[audio_assertions/m)) tags.push('audio');
  if (has(/^\s*with_video\s*=\s*true/m)) tags.push('video');
  if (has(/^\s*use_network\s*=\s*true/m) || has(/^\s*log_fetch\s*=\s*true/m)) tags.push('network');
  if (has(/^\[image_comparisons/m)) tags.push('image_comparison');
  if (has(/^\[shared_objects/m)) tags.push('shared_objects');
  if (has(/^\[player_options\]/m)) tags.push('player_options');
  return tags;
}

/** Kills a process and its children (FFDec's java, the runner). */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

// ---------------------------------------------------------------- one test (child process)

async function runOne(testDir: string, resultPath: string, workRoot: string): Promise<void> {
  const started = Date.now();
  const name = testDir.split(/[\\/]/).pop() as string;
  const { runPipeline } = await import('../src/pipeline/pipeline');
  const { convertStage } = await import('../src/convert/writeConverted');
  const { emit } = await import('../src/emit/emit');
  const { translateStage } = await import('../src/translate/translateStage');
  const { typeCheckProject } = await import('../src/translate/typeCheckGate');
  const { unpack } = await import('../src/unpack/unpack');
  const { parseTickOptions, planReplay } = await import('../src/verify/core/replayPlan');
  const { splitTraceLines } = await import('../src/verify/core/traceFormat');
  type ReplayPlan = import('../src/verify/core/replayPlan').ReplayPlan;
  type Avm1ScoreResult = import('../test/support/avm1ScoreRunner').Avm1ScoreResult;

  const jar = process.env.SWF_RESURRECT_FFDEC || resolve(repoRoot, 'tools/ffdec/ffdec-cli.jar');
  const toml = existsSync(join(testDir, 'test.toml')) ? readFileSync(join(testDir, 'test.toml'), 'utf8') : '';
  const ticks = parseTickOptions(toml);
  const frames = ticks.numFrames ?? ticks.numTicks ?? 1;
  const base: CorpusResult = { name, category: 'failed', detail: '', outcome: null, units: null, untranslated: [], runtimeLimits: [], tags: tomlTags(toml), frames, durationMs: 0 };
  const write = (r: CorpusResult): void => writeFileSync(resultPath, JSON.stringify({ ...r, durationMs: Date.now() - started }, null, 1), 'utf8');

  const work = join(workRoot, name);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const outDir = join(work, 'out');
  try {
    const stages = {
      unpack,
      convert: convertStage,
      translate: translateStage,
      emit,
      gate: (files: ReadonlyMap<string, string>) => typeCheckProject({ files, repoRoot }),
      async typeCheck(): Promise<never> {
        throw new Error('the gate runs inside Emit');
      },
    };
    const io = { out: () => undefined, err: () => undefined };
    try {
      await runPipeline({
        swfPath: join(testDir, 'test.swf'), outputDir: outDir, force: false, keepWork: false, ffdecJarPath: jar, templateDir: resolve(repoRoot, 'template'),
        handwrittenDir: null, handwrittenClasses: [], cwd: work, homeDir: homedir(),
      }, stages, io);
    } catch (e) {
      write({ ...base, category: 'failed', detail: `pipeline threw: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}` });
      return;
    }
    const outcomePath = join(outDir, 'outcome.json');
    if (!existsSync(outcomePath)) {
      write({ ...base, category: 'failed', detail: 'no outcome.json' });
      return;
    }
    const outcome = JSON.parse(readFileSync(outcomePath, 'utf8')) as { outcome: string; reasonCode: string | null; numbers: { candidateClasses: number; translatedClasses: number } | null };
    const unsupportedPath = join(outDir, 'unsupported-features.json');
    const entries = existsSync(unsupportedPath) ? (JSON.parse(readFileSync(unsupportedPath, 'utf8')) as { entries: Array<{ kind: string; message: string }> }).entries : [];
    const untranslated = entries.filter((e) => e.kind === 'untranslated-code').map((e) => /: (\S+) at line \d+/.exec(e.message)?.[1] ?? e.message);
    const withOutcome: CorpusResult = {
      ...base,
      outcome: outcome.outcome,
      units: outcome.numbers === null ? null : { candidate: outcome.numbers.candidateClasses, translated: outcome.numbers.translatedClasses },
      untranslated,
    };
    if (outcome.outcome === 'refused' || outcome.outcome === 'failed') {
      write({ ...withOutcome, category: outcome.outcome, detail: outcome.reasonCode ?? '' });
      return;
    }

    const inputPath = join(testDir, 'input.json');
    let plan: ReplayPlan = { tickCount: frames, tickSource: 'num_frames', pointers: [], keys: [], pressReleasePairs: 0, problems: [] };
    if (existsSync(inputPath)) {
      const planned = planReplay(readFileSync(inputPath, 'utf8'), frames);
      if ('error' in planned) {
        write({ ...withOutcome, category: 'input', detail: planned.error });
        return;
      }
      // Input of a kind the runner cannot send (for example a text or a wheel event): the test is not run. Other plan
      // problems (an unpaired mouse event, input after the last frame) are run as the scoreboard runs them.
      const cannot = planned.problems.flatMap((p) => (p.kind === 'unsupported-input' ? [p.detail] : []));
      if (cannot.length > 0) {
        write({ ...withOutcome, category: 'input', detail: [...new Set(cannot)].sort().join('; ') });
        return;
      }
      plan = planned;
    }

    const planPath = join(work, 'plan.json');
    const runResultPath = join(work, 'result.json');
    writeFileSync(planPath, JSON.stringify(plan), 'utf8');
    // A few tests of the avm1 folder are ActionScript 3 files: they take the AS3 path, and the AVM1 runner cannot run
    // their project.
    if (!existsSync(join(outDir, 'src/avm1/index.ts'))) {
      write({ ...withOutcome, category: 'runner-error', detail: 'not an ActionScript 1/2 project (the file took the ActionScript 3 path); the AVM1 runner cannot run it' });
      return;
    }
    const runner = resolve(repoRoot, 'test/support/avm1ScoreRunner.ts');
    const stderr = await new Promise<string>((done) => {
      const child = spawn(process.execPath, ['--import', 'tsx', runner, outDir, planPath, runResultPath], { cwd: repoRoot, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let text = '';
      child.stderr.on('data', (d: Buffer) => {
        if (text.length < 4000) text += d.toString('utf8');
      });
      child.on('close', () => done(text));
    });
    let result: Avm1ScoreResult;
    try {
      result = JSON.parse(readFileSync(runResultPath, 'utf8')) as Avm1ScoreResult;
    } catch {
      write({ ...withOutcome, category: 'runner-error', detail: `runner gave no result: ${stderr.trim().split('\n')[0] ?? ''}` });
      return;
    }
    const runtimeLimits = result.namedLimits ?? [];
    if (result.error !== null) {
      write({ ...withOutcome, runtimeLimits, category: 'runner-error', detail: result.error.split('\n')[0] ?? '' });
      return;
    }
    const want = splitTraceLines(readFileSync(join(testDir, 'output.txt'), 'utf8'));
    if (JSON.stringify(result.lines) === JSON.stringify(want)) {
      write({ ...withOutcome, runtimeLimits, category: 'pass', detail: '' });
      return;
    }
    let detail = '';
    for (let i = 0; i < Math.max(want.length, result.lines.length); i++) {
      if (want[i] !== result.lines[i]) {
        detail = `line ${i + 1}: want ${JSON.stringify((want[i] ?? '<end>').slice(0, 80))}, got ${JSON.stringify((result.lines[i] ?? '<end>').slice(0, 80))}`;
        break;
      }
    }
    write({ ...withOutcome, runtimeLimits, category: 'differs', detail });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- summary

function top(counts: Map<string, number>, n: number): Array<[string, number]> {
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);
}

function count(values: Iterable<string>): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
}

function summarise(results: CorpusResult[], listed: number): string {
  const by = (c: Category): CorpusResult[] => results.filter((r) => r.category === c);
  const lines: string[] = [];
  lines.push(`AVM1 corpus: ${listed} tests listed (test.swf and output.txt), ${results.length} with a result`, '');
  lines.push('| Class | Count | Share | of them known_failure in Ruffle |', '|---|---|---|---|');
  for (const c of CATEGORIES) {
    const rs = by(c);
    const share = results.length === 0 ? 0 : (100 * rs.length) / results.length;
    lines.push(`| ${c} | ${rs.length} | ${share.toFixed(1)} % | ${rs.filter((r) => r.tags.includes('known_failure')).length} |`);
  }
  if (results.length < listed) lines.push(`| (no result yet) | ${listed - results.length} | | |`);
  const section = (title: string, counts: Map<string, number>, n = 12): void => {
    if (counts.size === 0) return;
    lines.push('', `${title}:`, '| Cause | Tests |', '|---|---|');
    for (const [k, v] of top(counts, n)) lines.push(`| ${k.replace(/\|/g, '\\|')} | ${v} |`);
  };
  section('Refused and failed, by reason code', count([...by('refused'), ...by('failed')].map((r) => `${r.category}: ${r.detail || '(none)'}`)));
  section('Constructs that did not translate (tests that have at least one unit with it, all classes)', count(results.flatMap((r) => [...new Set(r.untranslated)])));
  section('Tests that differ: with an untranslated unit or not', count(by('differs').map((r) => (r.untranslated.length > 0 ? 'some script not translated' : 'every script translated'))));
  section('Runtime Named_Limits in tests that differ (tests that recorded each)', count(by('differs').flatMap((r) => [...new Set(r.runtimeLimits)])), 20);
  section('Input the runner cannot give', count(by('input').map((r) => r.detail)));
  section('Runner errors (first line)', count(by('runner-error').map((r) => r.detail.slice(0, 120))));
  section('Tags of tests that do not pass (from test.toml)', count(results.filter((r) => r.category !== 'pass').flatMap((r) => r.tags)));
  if (by('timeout').length > 0) lines.push('', `Timed out: ${by('timeout').map((r) => r.name).join(', ')}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------- driver

async function main(): Promise<void> {
  if (process.argv[2] === '--one') {
    const [, , , testDir, resultPath, workRoot] = process.argv;
    await runOne(testDir as string, resultPath as string, workRoot as string);
    return;
  }
  const corpus = resolve(arg('corpus') ?? DEFAULT_CORPUS);
  const out = resolve(arg('out') ?? join(repoRoot, '.work/avm1-corpus'));
  const jobs = Math.max(1, Number(arg('jobs') ?? 2));
  const timeoutMs = Math.max(10, Number(arg('timeout-s') ?? 300)) * 1000;
  const only = arg('only')?.split(',');
  const resultsDir = join(out, 'results');
  const workRoot = join(out, 'tmp');
  if (process.argv.includes('--fresh')) rmSync(resultsDir, { recursive: true, force: true });
  mkdirSync(resultsDir, { recursive: true });
  mkdirSync(workRoot, { recursive: true });

  const names = readdirSync(corpus, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(corpus, d.name, 'test.swf')) && existsSync(join(corpus, d.name, 'output.txt')))
    .map((d) => d.name)
    .sort();
  const selected = names.filter((n) => only === undefined || only.includes(n));
  const todo = selected.filter((n) => !existsSync(join(resultsDir, `${n}.json`)));
  console.log(`${names.length} tests listed, ${selected.length} selected, ${selected.length - todo.length} already have a result, ${todo.length} to run (${jobs} at a time, ${timeoutMs / 1000} s each)`);

  let next = 0;
  let done = 0;
  const worker = async (): Promise<void> => {
    while (next < todo.length) {
      const name = todo[next++] as string;
      const resultPath = join(resultsDir, `${name}.json`);
      const started = Date.now();
      const timedOut = await new Promise<boolean>((finish) => {
        const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--one', join(corpus, name), resultPath, workRoot], {
          cwd: repoRoot, stdio: 'ignore', windowsHide: true, detached: process.platform !== 'win32',
        });
        let over = false;
        const timer = setTimeout(() => {
          over = true;
          killTree(child.pid);
        }, timeoutMs);
        child.on('close', () => {
          clearTimeout(timer);
          finish(over);
        });
      });
      if (timedOut || !existsSync(resultPath)) {
        const toml = existsSync(join(corpus, name, 'test.toml')) ? readFileSync(join(corpus, name, 'test.toml'), 'utf8') : '';
        const r: CorpusResult = {
          name, category: timedOut ? 'timeout' : 'failed', detail: timedOut ? `over ${timeoutMs / 1000} s` : 'the test process ended without a result',
          outcome: null, units: null, untranslated: [], runtimeLimits: [], tags: tomlTags(toml), frames: 0, durationMs: Date.now() - started,
        };
        writeFileSync(resultPath, JSON.stringify(r, null, 1), 'utf8');
        rmSync(join(workRoot, name), { recursive: true, force: true });
      }
      done++;
      const r = JSON.parse(readFileSync(resultPath, 'utf8')) as CorpusResult;
      console.log(`[${done}/${todo.length}] ${name}: ${r.category}${r.detail === '' ? '' : ` (${r.detail.slice(0, 100)})`}`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, () => worker()));

  const results = names
    .filter((n) => existsSync(join(resultsDir, `${n}.json`)))
    .map((n) => JSON.parse(readFileSync(join(resultsDir, `${n}.json`), 'utf8')) as CorpusResult);
  const text = summarise(results, names.length);
  console.log(`\n${text}\n`);
  writeFileSync(join(out, 'summary.md'), `${text}\n`, 'utf8');
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, results.filter((r) => r.category === c).length]));
  writeFileSync(join(out, 'summary.json'), JSON.stringify({ listed: names.length, withResult: results.length, counts, results: results.map((r) => ({ name: r.name, category: r.category, detail: r.detail })) }, null, 1), 'utf8');
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
