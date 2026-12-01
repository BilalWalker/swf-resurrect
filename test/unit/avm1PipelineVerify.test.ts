// Verify on the AVM1 branch of the pipeline: an ActionScript 1/2 file gets the same Verify request as an ActionScript 3
// file (the converted SWF, the emitted project, its scene, the unsupported list), with the AVM1 Translation_Report.
// Stages are injected, so no Java and no browser.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NO_AVM1_EXPORTS } from '../../src/avm1/model/exports';
import type { Avm1Translation } from '../../src/avm1/stage';
import type { Avm1ScriptUnit } from '../../src/avm1/types';
import { avm1Report } from '../../src/pipeline/avm1Branch';
import { runPipeline } from '../../src/pipeline/pipeline';
import type { PipelineArgs, PipelineStages, VerifyRequest, VerifySummary } from '../../src/pipeline/pipeline';
import { TAG, buildSwf, tag } from '../support/hostileSwf';

let tmp: string;
let out: string;
let err: string;
const io = { out: (s: string) => void (out += s), err: (s: string) => void (err += s) };

const unit = (id: string, frame: number): Avm1ScriptUnit => ({
  id, kind: 'frame', owner: { type: 'root' }, frame, events: [], className: null, sourcePath: `scripts/${id}.as`, source: '',
});

const translation: Avm1Translation = {
  units: [unit('frame_root_f1', 1)],
  results: [{ ok: true, code: 's.stop?.();', limits: [] }],
  exports: NO_AVM1_EXPORTS,
};

const SCENE = { formatVersion: 2, stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 24 }, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]] } } };

function stages(requests: VerifyRequest[], summary: VerifySummary): PipelineStages {
  return {
    async unpack() {
      return { workDir: tmp, structureDumpPath: join(tmp, 'structure.xml'), avm1: true } as never;
    },
    async convert() {
      return { stagingDir: '', scenePath: '', shapePaths: [], imagePaths: [], scene: SCENE, unsupported: [], stats: { svgWritten: 0, morphSkipped: 0, declaredShapes: 0, placementsDropped: 0 } } as never;
    },
    async translate() {
      throw new Error('the AS3 translate stage must not run for an AS1/2 file');
    },
    async avm1Translate() {
      return translation;
    },
    async emit(_a, o) {
      await mkdir(o.outputDir, { recursive: true });
      return { outputDir: o.outputDir, files: [], omissions: [], loose: [], classPaths: [], gate: null };
    },
    async typeCheck() {
      return { errors: [] } as never;
    },
    async verify(req) {
      requests.push(req);
      return summary;
    },
  };
}

function args(over: Partial<PipelineArgs> = {}): PipelineArgs {
  return {
    swfPath: join(tmp, 'a.swf'), outputDir: join(tmp, 'out'), force: false, keepWork: false, ffdecJarPath: 'jar',
    templateDir: 't', handwrittenDir: null, handwrittenClasses: [], cwd: tmp, homeDir: tmp, ...over,
  };
}

const SUMMARY: VerifySummary = { overallMatch: 87.5, traceScore: null, missing: 0, extra: 0, inputNoteLines: [], jsonPath: 'f.json', htmlPath: 'f.html' };

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'avm1-verify-'));
  await writeFile(join(tmp, 'a.swf'), buildSwf({ version: 8, tags: [tag(TAG.DoAction, [0])] }));
  out = '';
  err = '';
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('Verify on the AVM1 branch', () => {
  it('runs with the AVM1 Translation_Report and prints the verify line; no warning', async () => {
    const requests: VerifyRequest[] = [];
    const exit = await runPipeline(args({ verify: { frames: 4 } }), stages(requests, SUMMARY), io);
    expect(exit).toBe(0);
    expect(requests).toHaveLength(1);
    const req = requests[0]!;
    expect(req).toMatchObject({ swfPath: join(tmp, 'a.swf'), jarPath: 'jar', outputDir: join(tmp, 'out'), projectDir: join(tmp, 'out'), frames: 4, referenceDir: null });
    expect(req.scene).toEqual(SCENE);
    expect(req.translationReport).toEqual(avm1Report(translation, { errors: [] } as never));
    expect(out).toContain('[verify] overall match 87.50%, trace score not-compared -> f.json, f.html');
    expect(err).not.toContain('warn [verify]');
    const stagesRun = (JSON.parse(await readFile(join(tmp, 'out', 'outcome.json'), 'utf8')) as { stages: Array<{ name: string; result: string }> }).stages;
    expect(stagesRun).toContainEqual(expect.objectContaining({ name: 'verify', result: 'ok' }));
  });

  it('passes a named reference folder on, as for ActionScript 3', async () => {
    const requests: VerifyRequest[] = [];
    await runPipeline(args({ verify: {}, referenceDir: join(tmp, 'ref') }), stages(requests, SUMMARY), io);
    expect(requests[0]?.referenceDir).toBe(join(tmp, 'ref'));
    expect(requests[0]).not.toHaveProperty('frames');
  });

  it('does not run Verify without --verify', async () => {
    const requests: VerifyRequest[] = [];
    await runPipeline(args(), stages(requests, SUMMARY), io);
    expect(requests).toEqual([]);
    expect(out).not.toContain('[verify]');
  });
});
