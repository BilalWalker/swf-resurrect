// A file the engine's Facts stage refuses is settled by the server at once: no pipeline process is started and the
// job does not wait in the queue. The Outcome_File, the files and the output lines are the ones the pipeline CLI writes
// as a child process for the same file and arguments (compared here with a real child run).
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JobManager } from '../../web/server/jobs';
import { REPO_ROOT } from '../../web/server/main';
import { cliArgs, pipelineArgs } from '../../web/server/processTree';
import type { PipelineCommand } from '../../web/server/processTree';
import { TAG, buildSwf, cut, tag } from '../support/hostileSwf';

const javaOk = spawnSync('java', ['-version'], { stdio: 'ignore', timeout: 15_000 }).status === 0;

let root: string;
let runsDir: string;
let jobs: JobManager | undefined;
let spawned: PipelineCommand[];
/** Children of the fake spawn that are still open; close(code) ends one. */
let open: Array<{ child: ChildProcess; close(code: number): void }>;

/** A child process that prints nothing and ends only when the test closes it. */
function fakeSpawn(c: PipelineCommand): ChildProcess {
  spawned.push(c);
  const child = new EventEmitter() as unknown as ChildProcess & EventEmitter;
  Object.assign(child, { stdout: new EventEmitter(), stderr: new EventEmitter(), pid: undefined, exitCode: null, signalCode: null });
  open.push({ child, close: (code) => child.emit('close', code) });
  return child;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'swf-facts-refusal-'));
  runsDir = join(root, 'runs');
  await mkdir(runsDir, { recursive: true });
  // The setup check needs a jar file that exists; it is never run here.
  const jar = join(root, 'ffdec-cli.jar');
  await writeFile(jar, '');
  spawned = [];
  open = [];
  jobs = new JobManager({ repoRoot: REPO_ROOT, runsDir, ffdecJar: jar, timeoutMs: 60_000, buildPreview: async () => undefined, spawnPipeline: fakeSpawn });
});

afterEach(async () => {
  for (const o of open) o.close(1);
  await jobs?.stop();
  await rm(root, { recursive: true, force: true });
});

const damaged = (): Buffer => Buffer.from(cut(buildSwf({ tags: [tag(TAG.FileAttributes, [8, 0, 0, 0])] }), 12));

/** Runs the pipeline CLI as the server's child would, into outDir; resolves with its exit code and output lines. */
function childRun(c: PipelineCommand): Promise<{ code: number | null; lines: string[] }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, pipelineArgs(c), { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.stderr.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.on('close', (code) => done({ code, lines: out.split('\n').filter((l) => l !== '') }));
  });
}

/** The Outcome_File with the only time-dependent field (durationMs) set to 0. */
async function outcomeOf(outDir: string): Promise<unknown> {
  const o = JSON.parse(await readFile(join(outDir, 'outcome.json'), 'utf8')) as { stages: Array<{ durationMs: number }> };
  for (const s of o.stages) s.durationMs = 0;
  return o;
}

describe.skipIf(!javaOk)('refusals the Facts decide (the setup check needs Java)', () => {
  it('settles a damaged SWF and a file that is not a SWF without starting a pipeline process', async () => {
    for (const [bytes, code] of [[damaged(), 'damaged'], [Buffer.from('this is a plain text file, not a movie'), 'not-swf']] as const) {
      const { id } = await jobs!.submitUpload(bytes, `${code}.swf`, true);
      const j = await jobs!.whenSettled(id);
      expect(j?.status).toBe('refused');
      expect(j?.outcome).toMatchObject({ outcome: 'refused', reasonCode: code });
      expect(j?.queuePosition).toBeNull();
      expect(j?.error).toBeNull();
      expect(j?.stages.some((s) => s.status === 'failed')).toBe(false);
      expect(j?.finishedAt).not.toBeNull();
    }
    expect(spawned).toEqual([]);
  });

  it('does not wait behind a running job', async () => {
    const valid = Buffer.from(buildSwf({ tags: [tag(TAG.FileAttributes, [8, 0, 0, 0])] }));
    const first = await jobs!.submitUpload(valid, 'game.swf', true);
    expect(spawned).toHaveLength(1);
    expect(jobs!.queueCounts()).toEqual({ running: 1, queued: 0 });
    const { id } = await jobs!.submitUpload(damaged(), 'cut.swf', true);
    const j = await jobs!.whenSettled(id);
    expect(j?.status).toBe('refused');
    // The first job still runs: the refusal neither queued behind it nor took its place.
    expect(jobs!.queueCounts()).toEqual({ running: 1, queued: 0 });
    expect(spawned).toHaveLength(1);
    open[0]!.close(1);
    expect((await jobs!.whenSettled(first.id))?.status).toBe('failed');
  });

  it('writes the same Outcome_File, files and output lines as the pipeline child process', { timeout: 120_000 }, async () => {
    const { id } = await jobs!.submitUpload(damaged(), 'cut.swf', true);
    const j = await jobs!.whenSettled(id);
    const jobDir = join(runsDir, id);
    const inProcess = await outcomeOf(join(jobDir, 'out'));
    const log = jobs!.log(jobs!.get(id)!).map((l) => l.text);

    // The child as the server starts it, on the same input, into a second job-like folder.
    const other = join(root, 'child');
    await mkdir(other, { recursive: true });
    const c: PipelineCommand = { repoRoot: REPO_ROOT, swfPath: join(jobDir, 'input', 'upload.swf'), outDir: join(other, 'out'), workDir: join(other, 'work'), ffdecJar: join(root, 'ffdec-cli.jar'), runLimitS: 60 };
    const child = await childRun(c);
    expect(child.code).toBe(3);
    expect(inProcess).toEqual(await outcomeOf(c.outDir));
    expect((await readdir(join(jobDir, 'out'))).sort()).toEqual((await readdir(c.outDir)).sort());
    expect(log).toEqual(child.lines.map((l) => l.replace(/\r$/, '')));
    expect(j?.outcome?.reason).toBe((JSON.parse(await readFile(join(c.outDir, 'outcome.json'), 'utf8')) as { reason: string }).reason);
    // Both ran with the server's own arguments.
    expect(cliArgs(c)).toContain('--verify');
  });
});
