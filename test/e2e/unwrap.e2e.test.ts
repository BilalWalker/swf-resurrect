// Unwrap rule with real FFDec (docs/outcome.md "Wrapper files"): a synthetic wrapper built here around the committed
// clickgoto sample converts to the same project as clickgoto itself. The wrapper is never written to the repository.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseOutcome } from '../../src/outcome/outcomeFile';
import { binaryDataTag, buildSwf } from '../support/hostileSwf';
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

async function srcFiles(dir: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const rel of (await readdir(join(dir, 'src'), { recursive: true })).sort()) {
    const p = join(dir, 'src', rel);
    if (/\.(ts|json)$/.test(rel)) out.set(rel.split('\\').join('/'), await readFile(p, 'utf8'));
  }
  return out;
}

describe.skipIf(!existsSync(JAR))('unwrap with FFDec', () => {
  let tmp: string;
  beforeAll(async () => { tmp = await mkdtemp(join(tmpdir(), 'unwrap-e2e-')); });
  afterAll(async () => { await rm(tmp, { recursive: true, force: true }); });

  it('a CWS wrapper around clickgoto gives the same project as clickgoto, and says it was unwrapped', async () => {
    const inner = new Uint8Array(await readFile(SAMPLE));
    const wrapper = buildSwf({ signature: 'CWS', tags: [binaryDataTag(46, inner)] });
    await writeFile(join(tmp, 'wrapper.swf'), wrapper);
    const [w, plain] = await Promise.all([
      cli([join(tmp, 'wrapper.swf'), join(tmp, 'out-wrapper')]),
      cli([SAMPLE, join(tmp, 'out-plain')]),
    ]);
    expect(plain.code, plain.output).toBe(0);
    expect(w.code, w.output).toBe(0);
    expect(w.output).toContain('[unwrap] ok (the SWF inside the wrapper is converted: id 46)');
    const ow = parseOutcome(await readFile(join(tmp, 'out-wrapper', 'outcome.json'), 'utf8'));
    const op = parseOutcome(await readFile(join(tmp, 'out-plain', 'outcome.json'), 'utf8'));
    expect(ow.unwrapped).toEqual({
      wrapper: { signature: 'CWS', version: 10, sizeBytes: wrapper.length },
      steps: [{ characterId: 46, signature: String.fromCharCode(inner[0], inner[1], inner[2]), version: inner[3], sizeBytes: inner.length }],
    });
    expect(ow.outcome).toBe(op.outcome);
    expect(ow.numbers).toEqual(op.numbers);
    expect(ow.facts).toEqual(op.facts);
    expect(ow.gaps).toEqual(op.gaps);
    expect(ow.reason).toBe(`the SWF inside the wrapper (id 46, ${(inner.length / (1024 * 1024)).toFixed(1)} MiB) was converted; ${op.reason}`);
    expect(await srcFiles(join(tmp, 'out-wrapper'))).toEqual(await srcFiles(join(tmp, 'out-plain')));
    // The input file is not changed.
    expect(Buffer.from(await readFile(join(tmp, 'wrapper.swf'))).equals(Buffer.from(wrapper))).toBe(true);
  }, 10 * 60 * 1000);
});
