// Command line entry: swf-resurrect <input.swf> <output-dir> [options].
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs as nodeParseArgs } from 'node:util';
import { convertStage } from '../convert/writeConverted';
import { checkClassFiles } from '../emit/bundlerGuard';
import { emit } from '../emit/emit';
import { translateStage } from '../translate/translateStage';
import { typeCheckProject } from '../translate/typeCheckGate';
import { typeCheckProjectParallel } from '../translate/typeCheckParallel';
import { recover } from '../recover/recover';
import { unpack } from '../unpack/unpack';
import { listOverrideClasses, readHandwrittenSet } from './handwrittenSet';
import type { HandwrittenEntry } from './handwrittenSet';
import { resolveLimits } from './limits';
import { factsStage, runPipeline } from './pipeline';
import type { ReasonCode } from '../outcome/outcome';
import type { PipelineArgs, PipelineIo, PipelineStages } from './pipeline';
import { installSignalHandlers } from './signals';
import { collectSideFiles } from '../sidefiles/collectSideFiles';

export interface CliOptions {
  swfPath: string;
  outputDir: string;
  force: boolean;
  workDir?: string;
  keepWork: boolean;
  ffdecJarPath?: string;
  handwrittenDir?: string;
  verify?: true;
  verifyFrames?: number;
  referenceDir?: string;
  maxSize?: string;
  runLimit?: string;
  stageLimit?: string;
  sideFilesDir?: string;
  /** The game's name for the emitted page (real-games Requirement 26). */
  title?: string;
}

export type ParsedArgs = { ok: true; options: CliOptions } | { ok: false; message: string; exitCode: 2 };

export const USAGE =
  'Usage: pipeline <input.swf> <output-dir> [--force] [--work-dir <dir>] [--keep-work] [--ffdec <jar>] [--handwritten <dir>] [--verify] [--verify-frames <n>] [--reference-dir <dir>] [--max-size <MiB>] [--run-limit <seconds>] [--stage-limit <seconds>] [--side-files <dir>] [--title <text>]';

/** Pure: argv excludes the node binary and script path. Usage errors give exit code 2. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  let parsed;
  try {
    parsed = nodeParseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        force: { type: 'boolean' },
        'work-dir': { type: 'string' },
        'keep-work': { type: 'boolean' },
        ffdec: { type: 'string' },
        handwritten: { type: 'string' },
        verify: { type: 'boolean' },
        'verify-frames': { type: 'string' },
        'reference-dir': { type: 'string' },
        'max-size': { type: 'string' },
        'run-limit': { type: 'string' },
        'stage-limit': { type: 'string' },
        'side-files': { type: 'string' },
        title: { type: 'string' },
      },
    });
  } catch (err) {
    return { ok: false, message: `${err instanceof Error ? err.message : String(err)}\n${USAGE}`, exitCode: 2 };
  }
  const { values, positionals } = parsed;
  if (positionals.length !== 2) {
    return {
      ok: false,
      message: `Expected 2 positional arguments (input.swf, output-dir), got ${positionals.length}\n${USAGE}`,
      exitCode: 2,
    };
  }
  for (const [name, v] of [
    ['--work-dir', values['work-dir']],
    ['--ffdec', values.ffdec],
    ['--handwritten', values.handwritten],
    ['--reference-dir', values['reference-dir']],
    ['--side-files', values['side-files']],
    ['--title', values.title],
  ] as const) {
    if (v === '') return { ok: false, message: `${name} needs a non-empty value\n${USAGE}`, exitCode: 2 };
  }
  const verifyFramesText = values['verify-frames'];
  if (verifyFramesText !== undefined) {
    if (values.verify !== true) {
      return { ok: false, message: `--verify-frames needs --verify\n${USAGE}`, exitCode: 2 };
    }
    if (!/^[1-9][0-9]*$/.test(verifyFramesText)) {
      return { ok: false, message: `--verify-frames needs a positive integer\n${USAGE}`, exitCode: 2 };
    }
  }
  for (const [name, v] of [['--max-size', values['max-size']], ['--run-limit', values['run-limit']], ['--stage-limit', values['stage-limit']]] as const) {
    if (v !== undefined && !/^[1-9][0-9]*$/.test(v)) {
      return { ok: false, message: `${name} needs a positive integer\n${USAGE}`, exitCode: 2 };
    }
  }
  const options: CliOptions = {
    swfPath: positionals[0],
    outputDir: positionals[1],
    force: values.force === true,
    keepWork: values['keep-work'] === true,
  };
  if (values['work-dir'] !== undefined) options.workDir = values['work-dir'];
  if (values.ffdec !== undefined) options.ffdecJarPath = values.ffdec;
  if (values.handwritten !== undefined) options.handwrittenDir = values.handwritten;
  if (values['reference-dir'] !== undefined) options.referenceDir = values['reference-dir'];
  if (values['max-size'] !== undefined) options.maxSize = values['max-size'];
  if (values['run-limit'] !== undefined) options.runLimit = values['run-limit'];
  if (values['stage-limit'] !== undefined) options.stageLimit = values['stage-limit'];
  if (values['side-files'] !== undefined) options.sideFilesDir = values['side-files'];
  if (values.title !== undefined) options.title = values.title;
  if (values.verify === true) options.verify = true;
  if (verifyFramesText !== undefined) options.verifyFrames = Number(verifyFramesText);
  return { ok: true, options };
}

/** handwritten/<parent directory name of the SWF>/ under the repo root. */
export function defaultHandwrittenDir(repoRoot: string, swfPath: string): string {
  return join(repoRoot, 'handwritten', basename(dirname(resolve(swfPath))));
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const realStages: PipelineStages = {
  unpack,
  recover,
  convert: convertStage,
  translate: translateStage,
  emit,
  gate: (files) => typeCheckProject({ files, repoRoot: REPO_ROOT }),
  guard: checkClassFiles,
  async typeCheck(outputDir, files) {
    const map = new Map<string, string>();
    for (const f of files) map.set(f, await readFile(join(outputDir, ...f.split('/')), 'utf8'));
    // A large ActionScript 1/2 project checks its units on worker threads (typeCheckParallel.ts).
    return typeCheckProjectParallel({ files: map, repoRoot: REPO_ROOT });
  },
  verify: async (req) => (await import('../verify/edge/verifyStage')).verifyStage(req),
};

/** The limit options of a command line, for resolveLimits. */
function limitOptionsOf(o: CliOptions): { maxSize?: string; runLimit?: string; stageLimit?: string } {
  const limitOptions: { maxSize?: string; runLimit?: string; stageLimit?: string } = {};
  if (o.maxSize !== undefined) limitOptions.maxSize = o.maxSize;
  if (o.runLimit !== undefined) limitOptions.runLimit = o.runLimit;
  if (o.stageLimit !== undefined) limitOptions.stageLimit = o.stageLimit;
  return limitOptions;
}

/**
 * For a program that starts the pipeline as a child process (the web server): the reason code the Facts stage refuses
 * this command line's input with, or null when it does not, or when the command line, the limits or the file cannot
 * be read (the child then reports that as it always does). The same argument parsing, limits and Facts stage as
 * main and runPipeline; it only reads the file, and starts no FFDec process.
 */
export async function factsRefusal(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<ReasonCode | null> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) return null;
  const o = parsed.options;
  const resolved = resolveLimits({ options: limitOptionsOf(o), env });
  if (!resolved.ok) return null;
  try {
    return (await factsStage(resolve(o.swfPath), resolved.limits.maxSizeMiB * 1024 * 1024)).refusal;
  } catch {
    return null;
  }
}

const notReached = (): never => {
  throw new Error('a stage was reached in a run that the Facts were to refuse');
};

/**
 * Stages for main when factsRefusal gave a reason code: the Facts stage refuses before any of them, so none is
 * reached. One that is reached throws, and the run ends `failed` like any internal error; it never converts.
 */
export const FACTS_ONLY_STAGES: PipelineStages = { unpack: notReached, convert: notReached, translate: notReached, emit: notReached, typeCheck: notReached };

/** What main runs with; the command line gives none of these. */
export interface MainDeps {
  /** Default: stdout and stderr of the process. */
  io?: PipelineIo;
  /** Default: the real stages. */
  stages?: PipelineStages;
  /** Default: process.cwd(). */
  cwd?: string;
  /** Default true: SIGINT and SIGTERM stop the run. False for a run inside another program (the web server). */
  signals?: boolean;
}

export async function main(argv: readonly string[], deps: MainDeps = {}): Promise<number> {
  const io = deps.io ?? {
    out: (s: string) => void process.stdout.write(s),
    err: (s: string) => void process.stderr.write(s),
  };
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    io.err(`${parsed.message}\n`);
    return parsed.exitCode;
  }
  const o = parsed.options;
  const resolved = resolveLimits({ options: limitOptionsOf(o), env: process.env });
  if (!resolved.ok) {
    io.err(`error [pipeline]: ${resolved.message}\n${USAGE}\n`);
    return 2;
  }

  let handwrittenDir: string | null;
  if (o.handwrittenDir !== undefined) {
    handwrittenDir = resolve(o.handwrittenDir);
    if (!(await isDirectory(handwrittenDir))) {
      io.err(`error [pipeline]: handwritten directory not found: ${handwrittenDir}\n`);
      return 2;
    }
  } else {
    const candidate = defaultHandwrittenDir(REPO_ROOT, o.swfPath);
    handwrittenDir = (await isDirectory(candidate)) ? candidate : null;
  }

  let referenceDir: string | null = null;
  if (o.referenceDir !== undefined) {
    referenceDir = resolve(o.referenceDir);
    if (!(await isDirectory(referenceDir))) {
      io.err(`error [pipeline]: reference directory not found: ${referenceDir}\n`);
      return 2;
    }
  }

  // Side files (--side-files): listed and checked before anything runs; a broken rule is a usage error naming the file.
  let sideFiles: PipelineArgs['sideFiles'];
  if (o.sideFilesDir !== undefined) {
    const root = resolve(o.sideFilesDir);
    if (!(await isDirectory(root))) {
      io.err(`error [pipeline]: side-files directory not found: ${root}
`);
      return 2;
    }
    const plan = await collectSideFiles(root, resolve(o.swfPath));
    if (!plan.ok) {
      io.err(`error [pipeline]: side files refused: ${plan.reason}${plan.path === null ? '' : ` (${plan.path})`}
`);
      return 2;
    }
    sideFiles = { root, plan: plan.plan };
  }

  const handwrittenClasses = handwrittenDir === null ? [] : await listOverrideClasses(handwrittenDir);
  let handwrittenSet: HandwrittenEntry[];
  try {
    handwrittenSet = await readHandwrittenSet(join(REPO_ROOT, 'handwritten'));
  } catch (err) {
    io.err(`error [pipeline]: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  const args: PipelineArgs = {
    swfPath: o.swfPath,
    outputDir: o.outputDir,
    force: o.force,
    keepWork: o.keepWork,
    ffdecJarPath: o.ffdecJarPath ?? join(REPO_ROOT, 'tools', 'ffdec', 'ffdec-cli.jar'),
    templateDir: join(REPO_ROOT, 'template'),
    handwrittenDir,
    handwrittenClasses,
    handwrittenSet,
    referenceDir,
    cwd: deps.cwd ?? process.cwd(),
    homeDir: homedir(),
    limits: resolved.limits,
  };
  if (o.workDir !== undefined) args.workDir = o.workDir;
  if (sideFiles !== undefined) args.sideFiles = sideFiles;
  if (o.title !== undefined) args.title = o.title;
  if (o.verify === true) args.verify = o.verifyFrames === undefined ? {} : { frames: o.verifyFrames };
  const stages = deps.stages ?? realStages;
  if (deps.signals === false) return runPipeline(args, stages, io);
  const signals = installSignalHandlers(process);
  args.onGuard = signals.onGuard;
  try {
    return await runPipeline(args, stages, io);
  } finally {
    signals.dispose();
  }
}

const invokedAsScript = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedAsScript) {
  // process.exit after stdout is flushed: an abandoned (timed-out) stage must not keep the event loop alive (D-A5).
  const finish = (code: number): void => {
    process.exitCode = code;
    process.stdout.write('', () => process.exit(code));
  };
  main(process.argv.slice(2)).then(finish, (err: unknown) => {
    process.stderr.write(`error [pipeline]: ${err instanceof Error ? err.message : String(err)}\n`);
    finish(1);
  });
}
