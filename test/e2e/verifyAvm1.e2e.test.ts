// Verify for an ActionScript 1/2 file, end to end with real FFDec and headless Chromium: the Timeline_Only frames of
// the converted project are compared with FFDec's frames of the original (Overall_Match), and with a reference
// folder (output.txt, test.toml) the Replay starts the project as its src/main.ts does (scripts registered, then
// startAvm1) and compares the trace. Without one (an upload) the trace is not compared: `no-reference-trace`.
//
// Skipped with the reason when Java or the FFDec jar (SWF_RESURRECT_FFDEC, else tools/ffdec/ffdec-cli.jar) is missing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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
import { verifyStage } from '../../src/verify/edge/verifyStage';
import { withSlot } from '../support/slots';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const fixture = resolve(repoRoot, 'test/fixtures/avm1/goto_frame');
const jar = process.env.SWF_RESURRECT_FFDEC || resolve(repoRoot, 'tools/ffdec/ffdec-cli.jar');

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
  // The AVM1 branch type-checks in the gate stage (not inside Emit), from the files on disk, as the CLI does.
  async typeCheck(outputDir: string, files: readonly string[]) {
    const map = new Map<string, string>();
    for (const f of files) map.set(f, await readFile(join(outputDir, ...f.split('/')), 'utf8'));
    return typeCheckProject({ files: map, repoRoot });
  },
  verify: verifyStage,
};

let work = '';
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'avm1-verify-'));
});
afterAll(() => {
  if (work !== '') rmSync(work, { recursive: true, force: true });
});

interface Fidelity {
  visual: { overallMatch: number | null; comparedFrames: number; notComparedFrames: number };
  behaviour: { status: string; reason?: string; traceScore?: number; referenceLineCount?: number };
}

async function run(name: string, referenceDir: string | null): Promise<{ exit: number; out: string; err: string; fidelity: Fidelity }> {
  const outDir = join(work, name);
  let out = '';
  let err = '';
  const io = { out: (s: string) => void (out += s), err: (s: string) => void (err += s) };
  const exit = await withSlot('pipeline', 3, () => runPipeline({
    swfPath: join(fixture, 'test.swf'), outputDir: outDir, force: false, keepWork: false, ffdecJarPath: jar, templateDir: resolve(repoRoot, 'template'),
    handwrittenDir: null, handwrittenClasses: [], cwd: work, homeDir: homedir(), verify: {}, referenceDir,
  }, stages, io));
  const fidelity = JSON.parse(await readFile(join(outDir, 'fidelity-report.json'), 'utf8')) as Fidelity;
  return { exit, out, err, fidelity };
}

describe.skipIf(reason !== null)(`Verify for an ActionScript 1/2 file${reason === null ? '' : ` (skipped: ${reason})`}`, () => {
  it('compares the frames, and the trace against the reference folder', { timeout: 600_000 }, async () => {
    const r = await run('with-reference', fixture);
    expect(r.exit, r.err).toBe(0);
    expect(r.err).not.toContain('warn [verify]');
    // goto_frame: 6 frames on the root timeline, all sampled; the timeline draws the same shapes as FFDec.
    expect(r.fidelity.visual).toMatchObject({ comparedFrames: 6, notComparedFrames: 0, overallMatch: 100 });
    // The Replay ran the translated scripts through startAvm1: the trace is the reference trace line for line.
    expect(r.fidelity.behaviour).toMatchObject({ status: 'compared', traceScore: 100 });
    expect(r.out).toMatch(/^\[verify\] overall match 100\.00%, trace score 100\.00% -> /m);
  });

  it('does not compare the trace of an upload, which has no reference', { timeout: 600_000 }, async () => {
    const r = await run('upload', null);
    expect(r.exit, r.err).toBe(0);
    expect(r.fidelity.visual.comparedFrames).toBe(6);
    expect(r.fidelity.behaviour).toMatchObject({ status: 'not-compared', reason: 'no-reference-trace' });
    expect(r.out).toMatch(/^\[verify\] overall match 100\.00%, trace score not-compared -> /m);
  });
});
