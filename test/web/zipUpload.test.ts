// Zip uploads over real HTTP (no pipeline: the FFDec jar is missing, so an accepted zip stops at the setup check).
// A refused zip never creates a job folder; a zip with several SWFs answers 422 with the names to choose from.
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JobManager } from '../../web/server/jobs';
import { pipelineArgs } from '../../web/server/processTree';
import { startServer } from '../../web/server/main';
import type { RunningServer } from '../../web/server/main';
import { rawZip } from '../support/rawZip';
import { rawRequest, testServerOptions } from './helpers';

const swf = Buffer.from('FWS\x0a\x14\x00\x00\x00 a tiny main swf');

let root: string;
let runsDir: string;
let server: RunningServer | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'swf-zip-upload-'));
  runsDir = join(root, '.work', 'web-runs');
  await mkdir(runsDir, { recursive: true });
  server = await startServer(testServerOptions({ ffdecJar: join(root, 'missing.jar') }), { repoRoot: root, runsDir, log: () => undefined });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(root, { recursive: true, force: true });
});

const post = (body: Uint8Array, headers: Record<string, string>) =>
  rawRequest(server!.port, 'POST', '/api/jobs', Buffer.from(body), { 'content-type': 'application/zip', 'x-filename': 'game.zip', ...headers });

describe('zip upload route', () => {
  it('refuses a hostile zip with 400 and a plain sentence, before any job exists', async () => {
    for (const name of ['../evil.txt', '/abs.txt', 'C:/x.txt', 'a\\b.txt']) {
      const r = await post(rawZip([{ name: 'game.swf', data: swf }, { name, data: 'x' }]), {});
      expect(r.status, name).toBe(400);
      expect(JSON.parse(r.body.toString()).error).toMatch(/^The zip was refused: /);
    }
    const enc = await post(rawZip([{ name: 'game.swf', data: swf, flags: 0x0801 }]), {});
    expect(enc.status).toBe(400);
    expect(await readdir(runsDir)).toEqual([]);
  });

  it('answers 422 with the SWFs to choose from when the main SWF is not clear, and checks a named one', async () => {
    const zip = rawZip([{ name: 'a.swf', data: swf }, { name: 'b.swf', data: swf }]);
    const r = await post(zip, {});
    expect(r.status).toBe(422);
    expect(JSON.parse(r.body.toString())).toEqual({ error: 'The zip has 2 SWFs at its top level; name the main one.', choices: ['a.swf', 'b.swf'] });
    const missing = await post(zip, { 'x-main-swf': 'c.swf' });
    expect(missing.status).toBe(422);
    // A clear main SWF passes the zip checks and reaches the setup check (no FFDec here).
    const named = await post(zip, { 'x-main-swf': 'b.swf' });
    expect(named.status).toBe(503);
    expect(JSON.parse(named.body.toString()).error).toMatch(/FFDec jar was not found/);
    expect(await readdir(runsDir)).toEqual([]);
  });

  it('a body that is not a zip is 415; a SWF upload is never read as a zip', async () => {
    expect((await post(Buffer.from('not a zip'), {})).status).toBe(415);
    const asSwf = await rawRequest(server!.port, 'POST', '/api/jobs', Buffer.from(rawZip([{ name: 'a.swf', data: swf }])), { 'x-filename': 'a.swf' });
    expect(asSwf.status).toBe(415);
  });

  it('keeps the upload size limit for zips', async () => {
    const r = await rawRequest(server!.port, 'POST', '/api/jobs', Buffer.alloc(16), { 'content-type': 'application/zip', 'content-length': String(21 * 1024 * 1024) });
    expect(r.status).toBe(413);
  });

  it('passes the files folder to the pipeline as --side-files', () => {
    const args = pipelineArgs({ repoRoot: 'R', swfPath: 'S', outDir: 'O', workDir: 'W', ffdecJar: 'J', runLimitS: 300, sideFilesDir: 'F' });
    expect(args.slice(-2)).toEqual(['--side-files', 'F']);
    expect(pipelineArgs({ repoRoot: 'R', swfPath: 'S', outDir: 'O', workDir: 'W', ffdecJar: 'J', runLimitS: 300 })).not.toContain('--side-files');
  });
});

describe('zip upload job folder', () => {
  // The job manager's setup check needs Java on the PATH (the pipeline itself fails at once on the fake jar).
  const javaOk = spawnSync('java', ['-version'], { stdio: 'ignore', timeout: 15_000 }).status === 0;
  it.skipIf(!javaOk)('writes the main SWF, the zip and the other files (child SWFs included) into the job, and re-runs from the zip', async () => {
    const jar = join(root, 'fake.jar');
    await writeFile(jar, 'not a jar');
    const jobs = new JobManager({ repoRoot: root, runsDir, ffdecJar: jar, timeoutMs: 60_000, buildPreview: async () => undefined });
    await jobs.load();
    const zip = rawZip([
      { name: 'game.swf', data: swf },
      { name: 'data/', data: '', method: 0 },
      { name: 'data/level.txt', data: 'L1' },
      { name: 'levels/two.swf', data: swf },
    ]);
    try {
      const { id } = await jobs.submitZip(Buffer.from(zip), undefined, false);
      const dir = join(runsDir, id);
      expect((await readFile(join(dir, 'input', 'upload.swf'))).equals(swf)).toBe(true);
      expect((await readFile(join(dir, 'input', 'upload.zip'))).equals(Buffer.from(zip))).toBe(true);
      expect(await readFile(join(dir, 'input', 'files', 'data', 'level.txt'), 'utf8')).toBe('L1');
      expect((await readFile(join(dir, 'input', 'files', 'levels', 'two.swf'))).equals(swf)).toBe(true);
      await expect(readFile(join(dir, 'input', 'files', 'game.swf'))).rejects.toThrow();
      const job = jobs.get(id)!;
      expect(jobs.summary(job).name).toBe('game.swf');
      await jobs.whenSettled(id);
      const again = await jobs.rerun(job);
      expect(again.id).not.toBe(id);
      expect(jobs.get(again.id)).toMatchObject({ zipMain: 'game.swf' });
    } finally {
      await jobs.stop();
    }
  }, 60_000);
});
