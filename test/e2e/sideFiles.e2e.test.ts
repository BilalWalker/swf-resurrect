// Side files with real FFDec (Stream 5): the committed clickgoto sample plus a folder of side files built here.
// The files land in public/files/ of the project and in files/ of its Vite build; a child SWF is a named gap.
// clickgoto does not load files itself (no AS3 compiler here to build one that does), so the loading classes are
// tested in test/unit/netShim.test.ts, not through this run.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseOutcome } from '../../src/outcome/outcomeFile';
import { buildProject } from '../../src/verify/edge/buildProject';
import { PIPELINE_SLOTS, withSlot } from '../support/slots';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const JAR = process.env.SWF_RESURRECT_FFDEC || join(REPO_ROOT, 'tools', 'ffdec', 'ffdec-cli.jar');
const SAMPLE = join(REPO_ROOT, 'samples', 'clickgoto', 'test.swf');

function cli(args: string[]): Promise<{ code: number | null; output: string }> {
  const tsx = join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  return withSlot('pipeline', PIPELINE_SLOTS, () => new Promise((res, rej) => {
    const child = spawn(process.execPath, [tsx, 'src/pipeline/cli.ts', ...args, '--ffdec', JAR], { cwd: REPO_ROOT, windowsHide: true });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    child.on('error', rej);
    child.on('close', (code) => res({ code, output }));
  }));
}

describe.skipIf(!existsSync(JAR))('side files with FFDec', () => {
  let tmp: string;
  beforeAll(async () => { tmp = await mkdtemp(join(tmpdir(), 'side-e2e-')); });
  afterAll(async () => { await rm(tmp, { recursive: true, force: true }); });

  it('copies the side files into the project and its build, and names the child SWF as a gap', async () => {
    const game = join(tmp, 'game');
    await mkdir(join(game, 'data'), { recursive: true });
    await copyFile(SAMPLE, join(game, 'main.swf'));
    await writeFile(join(game, 'data', 'level1.txt'), 'score=10&name=Ann');
    await copyFile(SAMPLE, join(game, 'data', 'bonus.swf'));
    const out = join(tmp, 'out');
    const r = await cli([join(game, 'main.swf'), out, '--side-files', game]);
    expect(r.code, r.output).toBe(0);
    expect(r.output).toContain('[side-files] ok (1 copied, 1 child SWFs not converted)');
    expect(await readFile(join(out, 'public', 'files', 'data', 'level1.txt'), 'utf8')).toBe('score=10&name=Ann');
    expect(existsSync(join(out, 'public', 'files', 'main.swf'))).toBe(false);
    expect(existsSync(join(out, 'public', 'files', 'data', 'bonus.swf'))).toBe(false);
    const o = parseOutcome(await readFile(join(out, 'outcome.json'), 'utf8'));
    expect(o.outcome).toBe('converted-with-gaps');
    expect(o.gaps.find((g) => g.kind === 'child-swf')).toEqual({ kind: 'child-swf', count: 1, examples: ['data/bonus.swf'] });

    const built = await buildProject(out);
    try {
      expect(await readFile(join(built.distDir, 'files', 'data', 'level1.txt'), 'utf8')).toBe('score=10&name=Ann');
    } finally {
      await built.dispose();
    }
  }, 10 * 60 * 1000);

  it('refuses a side-file folder with a link before any stage runs', async () => {
    const game = join(tmp, 'bad');
    await mkdir(game, { recursive: true });
    await copyFile(SAMPLE, join(game, 'main.swf'));
    const { symlink } = await import('node:fs/promises');
    await symlink(tmp, join(game, 'up'), 'junction');
    const r = await cli([join(game, 'main.swf'), join(tmp, 'out-bad'), '--side-files', game]);
    expect(r.code).toBe(2);
    expect(r.output).toContain('side files refused: symbolic link (not followed) (up)');
    expect(existsSync(join(tmp, 'out-bad'))).toBe(false);
  }, 120_000);
});
