// Job manager: queue (one pipeline at a time), child process, preview build, cache and
// persistence. Job directories live under <repo>/.work/web-runs/<jobId>/:
//   input/upload.swf   uploaded SWF (samples run from samples/<name>/test.swf in place,
//                      so the verify stage finds their reference/ folder); for a zip upload, its main SWF
//   input/upload.zip   a zip upload as sent (kept for a re-run)
//   input/files/       the other files of a zip upload, passed to the pipeline as --side-files
//   out/               pipeline output: emitted project and reports
//   work/              pipeline work directory (--keep-work)
//   app/               the built emitted project (preview)
//   project.zip        made on first download
//   job.json           summary and log, written when the job ends
import { existsSync } from 'node:fs';
import { cp, lstat, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import type { JobSummary, LogLine, SampleInfo, SetupStatus, SourceFile } from '../shared/api';
import { abort, applyLine, buildFinished, initialState, pipelineExited, start } from './jobState';
import { backstopMs } from './options';
import { readOutcomeFile } from './outcome';
import type { JobState } from './jobState';
import { cliArgs, javaAvailable, killTree, spawnPipeline } from './processTree';
import type { PipelineCommand } from './processTree';
import type { TakeResult } from './rateLimit';
import { planRetention } from './retention';
import type { RetentionDecision, RetentionEntry, RetentionPolicy } from './retention';
import { summariseResults } from './results';
import type { ResultSummary } from './results';
import { parseLine, redactPaths, splitLines } from './stageLines';
import { cacheKey, displayName, isJobId, MAX_UPLOAD_BYTES, newJobId } from './upload';
import { buildZip } from './zip';
import type { ZipEntry } from './zip';
import { checkSidePath } from '../../src/sidefiles/sidePaths';
import { extractEntry } from './unzip';
import { planZipUpload } from './zipUpload';
import { createHash } from 'node:crypto';

export interface JobManagerOptions {
  repoRoot: string;
  runsDir: string;
  ffdecJar: string;
  /** The run limit given to the pipeline (`--run-limit`); the server's own kill comes later (backstopMs). */
  timeoutMs: number;
  /** Most jobs waiting at once; further submissions are refused. */
  maxQueued?: number;
  /** Builds the emitted project for the preview; injected so the module stays light to import. */
  buildPreview(projectDir: string, appDir: string): Promise<void>;
  /** When to delete old job directories (see retention.ts). Absent: never. */
  retention?: RetentionPolicy;
  /**
   * Asked once per new job (not for cache hits or a job already running for the same SWF), with
   * the client's address; a refusal becomes a 429. Absent: every job is admitted.
   */
  admit?(client: string): TakeResult;
  /** False: gallery only; uploads (and re-runs of uploads) are refused with 403. Default true. */
  uploadsEnabled?: boolean;
  /** Starts the pipeline child process; tests inject one. Default: processTree's spawnPipeline. */
  spawnPipeline?(c: PipelineCommand): ChildProcess;
}

export type JobListener = (event: 'job' | 'log', data: JobSummary | LogLine) => void;

interface Job {
  id: string;
  name: string;
  source: 'sample' | 'upload';
  sample: string | null;
  sha256: string;
  swfPath: string;
  dir: string;
  /** Path of the main SWF inside the zip of a zip upload; null for a SWF upload or a sample. */
  zipMain: string | null;
  state: JobState;
  log: LogLine[];
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  results: ResultSummary | null;
  sourceFiles: SourceFile[];
  hasApp: boolean;
  listeners: Set<JobListener>;
  child: ChildProcess | null;
}

interface PersistedJob {
  formatVersion: 1;
  id: string;
  name: string;
  source: 'sample' | 'upload';
  sample: string | null;
  sha256: string;
  swfPath: string;
  /** Absent in jobs persisted before zip uploads existed. */
  zipMain?: string | null;
  state: JobState;
  log: LogLine[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export class SubmitError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Seconds the client should wait (sent as Retry-After). */
    readonly retryAfterS?: number,
    /** For a zip whose main SWF must be named: the SWFs found at its top level. */
    readonly choices?: string[],
  ) {
    super(message);
  }
}

export const UPLOADS_DISABLED_MESSAGE =
  'Uploads are disabled on this host. Pick one of the samples instead; to convert your own .swf, run SWF Resurrect on your own machine.';

/** Client key for jobs started by the server itself (pre-warm, tests). */
export const LOCAL_CLIENT = 'local';

const MAX_LOG_LINES = 2000;

/**
 * The part of the pipeline CLI (src/pipeline/cli.ts) the server calls in its own process. It is loaded at run time
 * and typed here instead of imported for its types: the engine is type-checked with tsconfig.json, the server with
 * the stricter tsconfig.web.json (no unused names), which the engine's own imports are not written for.
 */
interface PipelineCli {
  factsRefusal(argv: readonly string[]): Promise<string | null>;
  FACTS_ONLY_STAGES: unknown;
  main(
    argv: readonly string[],
    deps: { io: { out(s: string): void; err(s: string): void }; stages: unknown; cwd: string; signals: false },
  ): Promise<number>;
}

const CLI_URL = new URL('../../src/pipeline/cli.ts', import.meta.url).href;

async function loadCli(): Promise<PipelineCli> {
  return (await import(CLI_URL)) as PipelineCli;
}

/**
 * While setup is not ready, every POST re-checks it. `java -version` runs synchronously and blocks
 * the event loop (seconds when the machine is busy), so its result is reused for this long; the jar
 * check is a cheap existsSync and always runs. Java installed meanwhile is seen within 10 s.
 */
export const JAVA_RECHECK_MS = 10_000;

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** Total size of the regular files under dir (symbolic links are not followed). */
async function dirSize(dir: string): Promise<number> {
  let total = 0;
  const visit = async (d: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(d, e.name);
      if (e.isDirectory()) await visit(full);
      else if (e.isFile()) total += await lstat(full).then((st) => st.size, () => 0);
    }
  };
  await visit(dir);
  return total;
}

/** Files under dir (recursively), as forward-slash paths relative to dir, skipping `skip` names. */
async function walk(dir: string, skip: ReadonlySet<string>): Promise<string[]> {
  const out: string[] = [];
  const visit = async (d: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (skip.has(e.name)) continue;
      const full = join(d, e.name);
      if (e.isDirectory()) await visit(full);
      else if (e.isFile()) out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  await visit(dir);
  return out;
}

function parseProvenance(text: string): { author: string | null; licence: string | null } {
  const field = (name: string): string | null => {
    const m = text.match(new RegExp(`^\\|\\s*${name}\\s*\\|\\s*(.*?)\\s*\\|\\s*$`, 'mi'));
    return m === null ? null : m[1];
  };
  // The credit shows the name only: "Zabuzard (GitHub user; ...)" becomes "Zabuzard".
  const author = field('Author')?.replace(/\s*\(.*\)\s*$/, '') ?? null;
  return { author: author === '' ? null : author, licence: field('Licen[cs]e') };
}

export class JobManager {
  private readonly jobs = new Map<string, Job>();
  /** sha256 -> id of a finished, successful job. */
  private readonly cache = new Map<string, string>();
  private readonly queue: Job[] = [];
  private running: Job | null = null;
  private sampleHashes: Map<string, string> | null = null;
  private setup: SetupStatus | null = null;
  /** Last `java -version` result while setup is not ready; see JAVA_RECHECK_MS. */
  private javaCheck: { ok: boolean; atMs: number } | null = null;
  private stopping = false;
  private readonly settledWaiters = new Map<string, Array<(s: JobSummary) => void>>();
  private sweeping: Promise<RetentionDecision[]> | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  /** Refusals being settled in this process (settleRefusal); stop() waits for them. */
  private readonly settling = new Set<Promise<void>>();

  constructor(private readonly opts: JobManagerOptions) {}

  get uploadsEnabled(): boolean {
    return this.opts.uploadsEnabled ?? true;
  }

  get samplesDir(): string {
    return join(this.opts.repoRoot, 'samples');
  }

  /**
   * The SWF of a sample: samples/<name>/test.swf, or for a sample that may not be committed (its
   * licence differs, e.g. spacer) the fetched copy in .work/samples/<name>/test.swf. Null when neither exists.
   */
  private sampleSwf(name: string): string | null {
    for (const p of [join(this.samplesDir, name, 'test.swf'), join(this.opts.repoRoot, '.work', 'samples', name, 'test.swf')]) {
      if (existsSync(p)) return p;
    }
    return null;
  }

  /** Loads finished jobs from earlier server runs so their links and the cache keep working. */
  async load(): Promise<void> {
    // The pipeline CLI module is loaded once in the background, so the first refusal settled here does not wait for it.
    if (this.uploadsEnabled) void loadCli().catch(() => undefined);
    await mkdir(this.opts.runsDir, { recursive: true });
    for (const name of await readdir(this.opts.runsDir)) {
      if (!isJobId(name)) continue;
      const p = (await readJson(join(this.opts.runsDir, name, 'job.json'))) as PersistedJob | undefined;
      if (p?.formatVersion !== 1 || p.id !== name) continue;
      const job: Job = {
        id: p.id,
        name: p.name,
        source: p.source,
        sample: p.sample,
        sha256: p.sha256,
        swfPath: p.swfPath,
        dir: join(this.opts.runsDir, name),
        zipMain: typeof p.zipMain === 'string' ? p.zipMain : null,
        // Jobs persisted before the Outcome_File existed have no `outcome`.
        state: { ...p.state, outcome: p.state.outcome ?? null },
        log: p.log,
        createdAt: new Date(p.createdAt),
        startedAt: p.startedAt === null ? null : new Date(p.startedAt),
        finishedAt: p.finishedAt === null ? null : new Date(p.finishedAt),
        results: null,
        sourceFiles: [],
        hasApp: false,
        listeners: new Set(),
        child: null,
      };
      await this.collectArtifacts(job);
      this.jobs.set(job.id, job);
      if (job.state.status === 'succeeded') {
        const prev = this.cache.get(job.sha256);
        const prevJob = prev === undefined ? undefined : this.jobs.get(prev);
        if (prevJob === undefined || (prevJob.finishedAt ?? 0) < (job.finishedAt ?? 0)) this.cache.set(job.sha256, job.id);
      }
    }
  }

  /** Java and the FFDec jar; re-checked while not ready. */
  setupStatus(): SetupStatus {
    if (this.setup?.ready === true) return this.setup;
    const problems: string[] = [];
    if (!existsSync(this.opts.ffdecJar)) {
      problems.push(
        `The FFDec jar was not found at ${redactPaths(this.opts.ffdecJar, [[this.opts.repoRoot, '<repo>']])}. ` +
          'Download FFDec (see .kiro/steering/tech.md) to tools/ffdec/, or set SWF_RESURRECT_FFDEC to the path of ffdec-cli.jar.',
      );
    }
    const now = Date.now();
    if (this.javaCheck === null || now - this.javaCheck.atMs >= JAVA_RECHECK_MS) this.javaCheck = { ok: javaAvailable(), atMs: now };
    if (!this.javaCheck.ok) problems.push('Java was not found. FFDec needs Java 17 or newer on the PATH.');
    this.setup = {
      ready: problems.length === 0,
      problems,
      maxUploadBytes: MAX_UPLOAD_BYTES,
      timeoutSeconds: this.opts.timeoutMs / 1000,
      uploadsEnabled: this.uploadsEnabled,
    };
    return this.setup;
  }

  private async sampleHashMap(): Promise<Map<string, string>> {
    if (this.sampleHashes !== null) return this.sampleHashes;
    const map = new Map<string, string>();
    for (const s of await this.sampleNames()) {
      map.set(cacheKey(await readFile(this.sampleSwf(s) ?? '')), s);
    }
    this.sampleHashes = map;
    return map;
  }

  private async sampleNames(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.samplesDir);
    } catch {
      return [];
    }
    const out: string[] = [];
    for (const n of names.sort()) {
      if (/^[a-z0-9][a-z0-9_-]*$/i.test(n) && this.sampleSwf(n) !== null) out.push(n);
    }
    return out;
  }

  async listSamples(): Promise<SampleInfo[]> {
    const hashes = await this.sampleHashMap();
    const byName = new Map([...hashes].map(([h, n]) => [n, h]));
    const out: SampleInfo[] = [];
    for (const name of await this.sampleNames()) {
      const swf = this.sampleSwf(name) ?? '';
      let prov: { author: string | null; licence: string | null } = { author: null, licence: null };
      try {
        prov = parseProvenance(await readFile(join(this.samplesDir, name, 'PROVENANCE.md'), 'utf8'));
      } catch {
        // no provenance file
      }
      const h = byName.get(name);
      out.push({
        name,
        bytes: (await stat(swf)).size,
        author: prov.author,
        licence: prov.licence,
        cachedJobId: h === undefined ? null : (this.cachedJob(h)?.id ?? null),
      });
    }
    return out;
  }

  private cachedJob(sha: string): Job | undefined {
    const id = this.cache.get(sha);
    const job = id === undefined ? undefined : this.jobs.get(id);
    if (job === undefined || !existsSync(job.dir)) return undefined;
    return job;
  }

  async submitSample(name: string, rerun: boolean, client = LOCAL_CLIENT): Promise<{ id: string; cached: boolean }> {
    if (!(await this.sampleNames()).includes(name)) throw new SubmitError(404, `No sample named ${name}`);
    const swfPath = this.sampleSwf(name) ?? '';
    const bytes = await readFile(swfPath);
    return this.submit({ name: `${name}.swf`, source: 'sample', sample: name, sha256: cacheKey(bytes), swfPath, bytes: null }, rerun, client);
  }

  async submitUpload(bytes: Buffer, rawName: string | undefined, rerun: boolean, client = LOCAL_CLIENT): Promise<{ id: string; cached: boolean }> {
    const sha = cacheKey(bytes);
    // Bytes identical to a sample run as that sample, so verify finds its reference folder.
    const sample = (await this.sampleHashMap()).get(sha);
    if (sample !== undefined) return this.submitSample(sample, rerun, client);
    return this.submit({ name: displayName(rawName), source: 'upload', sample: null, sha256: sha, swfPath: '', bytes }, rerun, client);
  }

  /**
   * A zip upload: the main SWF and the files it loads. The zip is checked and the main SWF chosen before a job exists
   * (src/sidefiles/sidePaths.ts rules, web/server/unzip.ts limits); a refusal is a 400, or a 422 that lists the SWFs
   * to choose from. `mainName` is the path the user named, or undefined.
   */
  async submitZip(bytes: Buffer, mainName: string | undefined, rerun: boolean, client = LOCAL_CLIENT): Promise<{ id: string; cached: boolean }> {
    if (!this.uploadsEnabled) throw new SubmitError(403, UPLOADS_DISABLED_MESSAGE);
    const plan = planZipUpload(bytes, mainName);
    if (!plan.ok) throw new SubmitError(plan.swfs !== undefined && plan.swfs.length > 1 ? 422 : 400, plan.message, undefined, plan.swfs);
    const sha = createHash('sha256').update(bytes).update(`\0main:${plan.main.path}`).digest('hex');
    const base = plan.main.path.split('/').pop() ?? plan.main.path;
    return this.submit(
      { name: displayName(base), source: 'upload', sample: null, sha256: sha, swfPath: '', bytes: Buffer.from(plan.mainBytes), zip: { bytes, main: plan.main.path } },
      rerun,
      client,
    );
  }

  /** Runs the same SWF again, bypassing the cache. */
  async rerun(job: Job, client = LOCAL_CLIENT): Promise<{ id: string; cached: boolean }> {
    if (job.source === 'sample' && job.sample !== null) return this.submitSample(job.sample, true, client);
    if (job.zipMain !== null) {
      let zip: Buffer;
      try {
        zip = await readFile(join(job.dir, 'input', 'upload.zip'));
      } catch {
        throw new SubmitError(410, 'The uploaded zip of this job is no longer on the server. Upload it again.');
      }
      return this.submitZip(zip, job.zipMain, true, client);
    }
    let bytes: Buffer;
    try {
      bytes = await readFile(job.swfPath);
    } catch {
      throw new SubmitError(410, 'The uploaded SWF of this job is no longer on the server. Upload it again.');
    }
    return this.submitUpload(bytes, job.name, true, client);
  }

  private async submit(
    s: { name: string; source: 'sample' | 'upload'; sample: string | null; sha256: string; swfPath: string; bytes: Buffer | null; zip?: { bytes: Buffer; main: string } },
    rerun: boolean,
    client: string,
  ): Promise<{ id: string; cached: boolean }> {
    if (this.stopping) throw new SubmitError(503, 'The server is shutting down.');
    if (s.source === 'upload' && !this.uploadsEnabled) throw new SubmitError(403, UPLOADS_DISABLED_MESSAGE);
    if (!rerun) {
      const hit = this.cachedJob(s.sha256);
      if (hit !== undefined) return { id: hit.id, cached: true };
    }
    // The same SWF already waiting or running: share that job.
    const active = [this.running, ...this.queue].find((j) => j !== null && j.sha256 === s.sha256);
    if (active) return { id: active.id, cached: false };
    const admitted = this.opts.admit?.(client) ?? { ok: true };
    if (!admitted.ok) {
      const minutes = Math.ceil(admitted.retryAfterS / 60);
      throw new SubmitError(
        429,
        `Too many conversions started from your address. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}; samples that have risen before still open at once.`,
        admitted.retryAfterS,
      );
    }
    const setup = this.setupStatus();
    if (!setup.ready) throw new SubmitError(503, setup.problems.join(' '));
    if (this.queue.length >= (this.opts.maxQueued ?? 8)) {
      throw new SubmitError(503, 'Too many conversions are waiting. Try again in a few minutes.');
    }
    const id = newJobId();
    const dir = join(this.opts.runsDir, id);
    await mkdir(dir, { recursive: true });
    let swfPath = s.swfPath;
    if (s.bytes !== null) {
      await mkdir(join(dir, 'input'), { recursive: true });
      swfPath = join(dir, 'input', 'upload.swf');
      await writeFile(swfPath, s.bytes);
    }
    if (s.zip !== undefined) {
      try {
        await this.writeZipFiles(dir, s.zip.bytes, s.zip.main);
      } catch (err) {
        await rm(dir, { recursive: true, force: true });
        throw new SubmitError(400, `The zip was refused: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const job: Job = {
      id,
      name: s.name,
      source: s.source,
      sample: s.sample,
      sha256: s.sha256,
      swfPath,
      dir,
      zipMain: s.zip?.main ?? null,
      state: initialState(),
      log: [],
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
      results: null,
      sourceFiles: [],
      hasApp: false,
      listeners: new Set(),
      child: null,
    };
    this.jobs.set(id, job);
    // A file the Facts refuse is settled at once, without waiting in the queue for a pipeline process.
    if (await this.refusedByFacts(job)) {
      const settling = this.settleRefusal(job)
        .catch(async (err: unknown) => {
          this.addLog(job, { stream: 'server', text: `internal error: ${err instanceof Error ? err.message : String(err)}` });
          this.setState(job, abort(job.state, 'internal server error, see the log'));
          await this.settled(job);
        })
        .finally(() => this.settling.delete(settling));
      this.settling.add(settling);
      return { id, cached: false };
    }
    this.queue.push(job);
    this.publishQueue();
    this.pump();
    return { id, cached: false };
  }

  /**
   * Writes a checked zip upload into the job: the zip as sent, and every file but the main SWF under input/files/
   * (child SWFs too: the pipeline reports them). Each path is checked again; a file is never overwritten.
   */
  private async writeZipFiles(dir: string, bytes: Buffer, main: string): Promise<void> {
    const plan = planZipUpload(bytes, main);
    if (!plan.ok) throw new Error(plan.message);
    await writeFile(join(dir, 'input', 'upload.zip'), bytes);
    const root = join(dir, 'input', 'files');
    await mkdir(root, { recursive: true });
    for (const e of plan.files) {
      const check = checkSidePath(e.path);
      if (!check.ok) throw new Error(check.reason);
      const target = join(root, ...check.segments);
      await mkdir(join(target, '..'), { recursive: true });
      await writeFile(target, extractEntry(bytes, e), { flag: 'wx' });
    }
  }

  /** Jobs running (0 or 1) and waiting, for the health check. */
  queueCounts(): { running: number; queued: number } {
    return { running: this.running === null ? 0 : 1, queued: this.queue.length };
  }

  /**
   * Resolves once the job has finished and its result is persisted and (on success) cached;
   * at once for a job that already finished. Undefined for an unknown id.
   */
  whenSettled(id: string): Promise<JobSummary> | undefined {
    const job = this.get(id);
    if (job === undefined) return undefined;
    if (job.finishedAt !== null && this.running !== job && !this.queue.includes(job)) return Promise.resolve(this.summary(job));
    return new Promise((res) => {
      const list = this.settledWaiters.get(id) ?? [];
      list.push(res);
      this.settledWaiters.set(id, list);
    });
  }

  /** Bundled sample names (samples/<name>/test.swf). */
  samples(): Promise<string[]> {
    return this.sampleNames();
  }

  get(id: string): Job | undefined {
    return isJobId(id) ? this.jobs.get(id) : undefined;
  }

  summary(job: Job): JobSummary {
    const qi = this.queue.indexOf(job);
    return {
      id: job.id,
      name: job.name,
      source: job.source,
      sample: job.sample,
      sha256: job.sha256,
      status: job.state.status,
      queuePosition: qi < 0 ? null : qi + 1,
      stages: job.state.stages,
      warnings: job.state.warnings,
      error: job.state.error,
      outcome: job.state.outcome,
      verifyNotes: job.state.verifyNotes,
      zip: job.zipMain === null ? null : { main: job.zipMain, copied: job.state.sideFiles?.copied ?? null, childSwfs: job.state.sideFiles?.childSwfs ?? null },
      createdAt: job.createdAt.toISOString(),
      startedAt: job.startedAt?.toISOString() ?? null,
      finishedAt: job.finishedAt?.toISOString() ?? null,
      timeoutSeconds: this.opts.timeoutMs / 1000,
      results: job.results,
      artifacts: {
        app: job.hasApp,
        report: existsSync(join(job.dir, 'out', 'fidelity-report.html')),
        project: existsSync(join(job.dir, 'out', 'package.json')),
        sourceFiles: job.sourceFiles.length,
      },
    };
  }

  log(job: Job): LogLine[] {
    return job.log;
  }

  subscribe(job: Job, listener: JobListener): () => void {
    job.listeners.add(listener);
    return () => job.listeners.delete(listener);
  }

  private emitJob(job: Job): void {
    const s = this.summary(job);
    for (const l of job.listeners) l('job', s);
  }

  private addLog(job: Job, line: LogLine): void {
    if (job.log.length >= MAX_LOG_LINES) return;
    const entry = { stream: line.stream, text: job.log.length === MAX_LOG_LINES - 1 ? '(log truncated)' : line.text };
    job.log.push(entry);
    for (const l of job.listeners) l('log', entry);
  }

  private setState(job: Job, state: JobState): void {
    if (state === job.state) return;
    job.state = state;
    this.emitJob(job);
  }

  private publishQueue(): void {
    for (const j of this.queue) this.emitJob(j);
  }

  private pump(): void {
    if (this.running !== null || this.stopping) return;
    const job = this.queue.shift();
    if (job === undefined) return;
    this.running = job;
    this.publishQueue();
    void this.run(job)
      .catch((err: unknown) => {
        this.addLog(job, { stream: 'server', text: `internal error: ${err instanceof Error ? err.message : String(err)}` });
        this.setState(job, abort(job.state, 'internal server error, see the log'));
      })
      .finally(async () => {
        await this.settled(job, () => {
          this.running = null;
        });
        this.pump();
      });
  }

  /**
   * A job has ended: it is persisted, cached on success and published; `released` frees its slot; then whoever waits
   * for it is told.
   */
  private async settled(job: Job, released: () => void = () => undefined): Promise<void> {
    job.finishedAt ??= new Date();
    job.child = null;
    await this.persist(job).catch(() => undefined);
    if (job.state.status === 'succeeded') this.cache.set(job.sha256, job.id);
    this.emitJob(job);
    released();
    const waiters = this.settledWaiters.get(job.id) ?? [];
    this.settledWaiters.delete(job.id);
    for (const w of waiters) w(this.summary(job));
  }

  /** The pipeline command of a job: the same for the child process and for a refusal settled in this process. */
  private command(job: Job): PipelineCommand {
    const runLimitS = Math.max(1, Math.round(this.opts.timeoutMs / 1000));
    // A fetched sample's SWF is not next to its reference folder: name the folder.
    const ref = job.sample === null ? null : join(this.samplesDir, job.sample, 'reference');
    const besideRef = ref !== null && job.swfPath === join(this.samplesDir, job.sample ?? '', 'test.swf');
    const referenceDir = ref !== null && !besideRef && existsSync(ref) ? ref : undefined;
    // The name the site shows for the job is the game's name on its own page (the upload is stored as upload.swf).
    const title = job.name.replace(/\.swf$/i, '').trim();
    return {
      repoRoot: this.opts.repoRoot,
      swfPath: job.swfPath,
      outDir: join(job.dir, 'out'),
      workDir: join(job.dir, 'work'),
      ffdecJar: this.opts.ffdecJar,
      runLimitS,
      ...(referenceDir === undefined ? {} : { referenceDir }),
      ...(job.zipMain === null ? {} : { sideFilesDir: join(job.dir, 'input', 'files') }),
      ...(title === '' ? {} : { title }),
    };
  }

  /**
   * True when the engine's own Facts stage refuses the job's SWF (not a SWF, damaged, encrypted, too large...), read
   * with the size limit the pipeline will use. Such a run never reaches FFDec, so it needs no pipeline process.
   */
  private async refusedByFacts(job: Job): Promise<boolean> {
    try {
      return (await (await loadCli()).factsRefusal(cliArgs(this.command(job)))) !== null;
    } catch {
      return false; // not decided here: the pipeline process runs and reports as it always did
    }
  }

  /**
   * Settles a job the Facts refuse at once, without the queue and without a child process: the pipeline CLI's own
   * main runs in this process with the job's arguments, so the Outcome_File, the output lines and the files are the
   * ones the child would have written. Its stages are never reached (the Facts refuse first); one that is reached
   * throws, and the run then ends as `failed` like any internal error.
   */
  private async settleRefusal(job: Job): Promise<void> {
    job.startedAt = new Date();
    this.setState(job, start(job.state));
    const c = this.command(job);
    const pending = { stdout: '', stderr: '' };
    const write = (stream: 'stdout' | 'stderr') => (s: string): void => {
      const { lines, rest } = splitLines(pending[stream], s);
      pending[stream] = rest;
      for (const l of lines) this.onLine(job, stream, l);
    };
    let code: number | null;
    let reason: string | undefined;
    try {
      const cli = await loadCli();
      code = await cli.main(cliArgs(c), { io: { out: write('stdout'), err: write('stderr') }, stages: cli.FACTS_ONLY_STAGES, cwd: this.opts.repoRoot, signals: false });
    } catch (err) {
      code = null;
      reason = `the refusal could not be written: ${err instanceof Error ? err.message : String(err)}`;
    }
    for (const stream of ['stdout', 'stderr'] as const) {
      if (pending[stream] !== '') this.onLine(job, stream, pending[stream]);
    }
    await this.finish(job, pipelineExited(job.state, code, reason, await readOutcomeFile(c.outDir)));
    await this.settled(job);
  }

  private async run(job: Job): Promise<void> {
    job.startedAt = new Date();
    this.setState(job, start(job.state));
    const outDir = join(job.dir, 'out');
    const exit = await new Promise<{ code: number | null; reason?: string }>((resolveExit) => {
      let reason: string | undefined;
      const command = this.command(job);
      const runLimitS = command.runLimitS;
      const child = (this.opts.spawnPipeline ?? spawnPipeline)(command);
      job.child = child;
      // Backstop only: the engine stops at runLimitS and reports `refused time-limit` itself.
      const killAfterMs = backstopMs(runLimitS * 1000);
      const timer = setTimeout(() => {
        reason = `the conversion did not stop at its ${runLimitS} s limit and was ended by the server after ${killAfterMs / 1000} s`;
        killTree(child);
      }, killAfterMs);
      const pending = { stdout: '', stderr: '' };
      const onData = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
        const { lines, rest } = splitLines(pending[stream], chunk.toString('utf8'));
        pending[stream] = rest;
        for (const l of lines) this.onLine(job, stream, l);
      };
      child.stdout?.on('data', onData('stdout'));
      child.stderr?.on('data', onData('stderr'));
      child.on('error', (err) => {
        reason = `the pipeline could not start: ${err.message}`;
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        for (const stream of ['stdout', 'stderr'] as const) {
          if (pending[stream] !== '') this.onLine(job, stream, pending[stream]);
        }
        if (this.stopping && reason === undefined) reason = 'the server stopped';
        resolveExit({ code, ...(reason === undefined ? {} : { reason }) });
      });
    });
    const exited = pipelineExited(job.state, exit.code, exit.reason, await readOutcomeFile(outDir));
    if (exited.status !== 'running') {
      await this.finish(job, exited);
      return;
    }
    this.setState(job, exited);

    // Preview build: the emitted project built with the repo's Vite and PixiJS.
    let buildError: string | null;
    try {
      const appDir = join(job.dir, 'app');
      await rm(appDir, { recursive: true, force: true });
      await this.opts.buildPreview(outDir, appDir);
      buildError = existsSync(join(appDir, 'index.html')) ? null : 'the build wrote no index.html';
    } catch (err) {
      const message = redactPaths(err instanceof Error ? err.message : String(err), [[this.opts.repoRoot, '<repo>']]);
      this.addLog(job, { stream: 'server', text: `preview build failed: ${message}` });
      buildError = message.split('\n')[0];
    }
    await this.finish(job, buildFinished(job.state, buildError));
  }

  /** Final transition: results and artifacts are read before the finished state is published. */
  private async finish(job: Job, state: JobState): Promise<void> {
    job.finishedAt = new Date();
    await this.collectArtifacts(job).catch(() => undefined);
    this.setState(job, state);
  }

  private onLine(job: Job, stream: 'stdout' | 'stderr', raw: string): void {
    // Redact first, so error and warning messages in the state carry no server paths either.
    const text = redactPaths(raw, [
      [job.dir, '<job>'],
      [this.opts.repoRoot, '<repo>'],
    ]);
    this.addLog(job, { stream, text });
    this.setState(job, applyLine(job.state, parseLine(text)));
  }

  private async collectArtifacts(job: Job): Promise<void> {
    const out = join(job.dir, 'out');
    if (!existsSync(out)) return;
    const [f, t, u] = await Promise.all([
      readJson(join(out, 'fidelity-report.json')),
      readJson(join(out, 'translation-report.json')),
      readJson(join(out, 'unsupported-features.json')),
    ]);
    job.results = f === undefined && t === undefined && u === undefined ? null : summariseResults(f, t, u);
    const files = await walk(join(out, 'src'), new Set(['node_modules']));
    job.sourceFiles = [];
    for (const p of files) {
      if (!/\.(ts|js|json)$/.test(p)) continue;
      job.sourceFiles.push({ path: `src/${p}`, bytes: (await stat(join(out, 'src', ...p.split('/')))).size });
    }
    job.hasApp = existsSync(join(job.dir, 'app', 'index.html'));
  }

  private async persist(job: Job): Promise<void> {
    const p: PersistedJob = {
      formatVersion: 1,
      id: job.id,
      name: job.name,
      source: job.source,
      sample: job.sample,
      sha256: job.sha256,
      swfPath: job.swfPath,
      zipMain: job.zipMain,
      state: job.state,
      log: job.log,
      createdAt: job.createdAt.toISOString(),
      startedAt: job.startedAt?.toISOString() ?? null,
      finishedAt: job.finishedAt?.toISOString() ?? null,
    };
    await writeFile(join(job.dir, 'job.json'), JSON.stringify(p), 'utf8');
  }

  sourceFiles(job: Job): SourceFile[] {
    return job.sourceFiles;
  }

  dirs(job: Job): { out: string; app: string; swf: string } {
    return { out: join(job.dir, 'out'), app: join(job.dir, 'app'), swf: job.swfPath };
  }

  /** The emitted project as a zip (made once, then reused). Leaves out node_modules and dist. */
  async projectZip(job: Job): Promise<{ path: string; fileName: string } | null> {
    const out = join(job.dir, 'out');
    if (job.state.status !== 'succeeded' || !existsSync(join(out, 'package.json'))) return null;
    const stem = job.name.replace(/\.swf$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'project';
    const fileName = `${stem}-resurrected.zip`;
    const zipPath = join(job.dir, 'project.zip');
    if (!existsSync(zipPath)) {
      const entries: ZipEntry[] = [];
      for (const rel of await walk(out, new Set(['node_modules', 'dist']))) {
        const full = join(out, ...rel.split('/'));
        const [data, st] = await Promise.all([readFile(full), stat(full)]);
        entries.push({ name: `${stem}-resurrected/${rel}`, data, mtime: st.mtime });
      }
      const tmp = `${zipPath}.${process.pid}.tmp`;
      await writeFile(tmp, buildZip(entries));
      await rm(zipPath, { force: true });
      await cp(tmp, zipPath);
      await rm(tmp, { force: true });
    }
    return { path: zipPath, fileName };
  }

  /**
   * Applies the retention policy once: deletes old or excess job directories, never a queued or
   * running job and never the cached result of a bundled sample. Returns what was deleted.
   * Concurrent calls share one sweep.
   */
  sweep(nowMs = Date.now()): Promise<RetentionDecision[]> {
    const policy = this.opts.retention;
    if (policy === undefined || this.stopping) return Promise.resolve([]);
    this.sweeping ??= this.sweepOnce(policy, nowMs).finally(() => {
      this.sweeping = null;
    });
    return this.sweeping;
  }

  /** Sweeps now and then every intervalMs until stop(). Errors are passed to onError. */
  startSweeper(intervalMs: number, onSwept: (deleted: RetentionDecision[]) => void, onError: (err: unknown) => void): Promise<void> {
    const run = (): Promise<void> => this.sweep().then(onSwept, onError);
    if (intervalMs > 0 && this.opts.retention !== undefined) {
      this.sweepTimer = setInterval(() => void run(), intervalMs);
      this.sweepTimer.unref();
    }
    return run();
  }

  private async sweepOnce(policy: RetentionPolicy, nowMs: number): Promise<RetentionDecision[]> {
    const protectedIds = new Set<string>();
    for (const sha of (await this.sampleHashMap()).keys()) {
      const id = this.cache.get(sha);
      if (id !== undefined) protectedIds.add(id);
    }
    const activeIds = new Set([this.running, ...this.queue].filter((j) => j !== null).map((j) => j.id));
    let names: string[];
    try {
      names = await readdir(this.opts.runsDir);
    } catch {
      return [];
    }
    const entries: RetentionEntry[] = [];
    for (const name of names) {
      if (!isJobId(name)) continue;
      const dir = join(this.opts.runsDir, name);
      const st = await stat(dir).catch(() => null);
      if (st === null || !st.isDirectory()) continue;
      const job = this.jobs.get(name);
      entries.push({
        id: name,
        active: activeIds.has(name),
        protected: protectedIds.has(name),
        orphan: job === undefined,
        lastUsedMs: (job?.finishedAt ?? job?.createdAt ?? st.mtime).getTime(),
        bytes: await dirSize(dir),
      });
    }
    const decisions = planRetention(entries, policy, nowMs);
    const deleted: RetentionDecision[] = [];
    for (const d of decisions) {
      // Re-check: a job may have been queued again while the sizes were being read.
      if (this.stopping || [this.running, ...this.queue].some((j) => j?.id === d.id)) continue;
      const job = this.jobs.get(d.id);
      this.jobs.delete(d.id);
      if (job !== undefined && this.cache.get(job.sha256) === d.id) this.cache.delete(job.sha256);
      await rm(join(this.opts.runsDir, d.id), { recursive: true, force: true });
      deleted.push(d);
    }
    return deleted;
  }

  /** Stops the running pipeline (killing its process tree) and fails waiting jobs. */
  async stop(): Promise<void> {
    this.stopping = true;
    if (this.sweepTimer !== null) clearInterval(this.sweepTimer);
    await this.sweeping?.catch(() => undefined);
    for (const j of this.queue.splice(0)) {
      j.finishedAt = new Date();
      this.setState(j, abort(j.state, 'the server stopped before this job started'));
      const waiters = this.settledWaiters.get(j.id) ?? [];
      this.settledWaiters.delete(j.id);
      for (const w of waiters) w(this.summary(j));
    }
    // A refusal settled in this process writes only small files and ends on its own.
    await Promise.allSettled([...this.settling]);
    const r = this.running;
    if (r?.child) killTree(r.child);
    // Give the close handler a moment to run and persist.
    for (let i = 0; i < 50 && this.running !== null; i++) await new Promise((res) => setTimeout(res, 100));
  }
}
