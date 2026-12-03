// The unwrap rule in the pipeline (docs/outcome.md "Wrapper files"): the SWF inside a wrapper is the file every
// FFDec stage reads, the input is never changed, and the Outcome says so. Stages are stubs; no Java.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decideOutcome } from '../../src/outcome/outcome';
import type { OutcomeNumbers } from '../../src/outcome/outcome';
import { parseOutcome } from '../../src/outcome/outcomeFile';
import { unwrapStatement } from '../../src/outcome/reasons';
import { factsStage, runPipeline } from '../../src/pipeline/pipeline';
import type { PipelineArgs, PipelineStages } from '../../src/pipeline/pipeline';
import type { VerifyRequest } from '../../src/verify/edge/verifyStage';
import { TAG, binaryDataTag, buildSwf, tag } from '../support/hostileSwf';
import { LITERAL_PROPS, lzmaLiterals } from '../support/lzmaLiterals';

const METADATA = 77;
const inner = (pad = 300, tags: number[][] = []): Uint8Array =>
  buildSwf({ signature: 'CWS', width: 320, height: 240, tags: [tag(TAG.DoABC, [1, 2, 3]), tag(METADATA, Array.from({ length: pad }, () => 0x20)), ...tags] });
const wrapper = (payload: Uint8Array, id = 46, extra: number[][] = []): Uint8Array =>
  buildSwf({ signature: 'FWS', tags: [tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(id, payload), ...extra] });

describe('unwrap in the pipeline', () => {
  let tmp: string;
  beforeEach(async () => { tmp = await mkdtemp(join(tmpdir(), 'pipe-unwrap-')); });
  afterEach(async () => { await rm(tmp, { recursive: true, force: true }); });

  const tc = (className: string) => ({ className, fileName: `${className}.ts`, text: '', diagnostics: [], spans: [], extendsName: null, extendsQualified: null, importRecords: [] });
  const seen: { unpack: Uint8Array | null; unpackPath: string | null; verifyPath: string | null } = { unpack: null, unpackPath: null, verifyPath: null };
  const stages = (): PipelineStages => ({
    async unpack(i) {
      seen.unpackPath = i.swfPath;
      seen.unpack = new Uint8Array(await readFile(i.swfPath));
      return {} as never;
    },
    async convert() {
      return {
        stagingDir: '', scenePath: '', shapePaths: [], imagePaths: [],
        scene: { formatVersion: 2, stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 24 }, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]] } } },
        unsupported: [], stats: { svgWritten: 0, morphSkipped: 0, declaredShapes: 0, placementsDropped: 0 },
      } as never;
    },
    async translate() { return { classes: [tc('A')], skippedScripts: [] }; },
    async emit(_a, o) {
      await mkdir(o.outputDir, { recursive: true });
      return { outputDir: o.outputDir, files: [], omissions: [], loose: [], classPaths: [], gate: null };
    },
    async typeCheck() { return { errors: [] } as never; },
    async verify(req: VerifyRequest) {
      seen.verifyPath = req.swfPath;
      return { overallMatch: null, traceScore: null, missing: 0, extra: 0, inputNoteLines: [], jsonPath: 'j', htmlPath: 'h' } as never;
    },
  });
  const run = async (bytes: Uint8Array, verify = false) => {
    seen.unpack = null; seen.unpackPath = null; seen.verifyPath = null;
    await writeFile(join(tmp, 'a.swf'), bytes);
    const out: string[] = [];
    const a: PipelineArgs = {
      swfPath: join(tmp, 'a.swf'), outputDir: join(tmp, 'out'), force: false, keepWork: false, ffdecJarPath: 'jar',
      templateDir: 't', handwrittenDir: null, handwrittenClasses: [], cwd: tmp, homeDir: tmp,
      ...(verify ? { verify: {} } : {}),
    };
    const code = await runPipeline(a, stages(), { out: (s) => out.push(s), err: () => undefined });
    const text = await readFile(join(tmp, 'out', 'outcome.json'), 'utf8');
    return { code, o: JSON.parse(text), parsed: parseOutcome(text), out: out.join('') };
  };

  it('converts the SWF inside, records it and says so; the input file is unchanged', async () => {
    const payload = inner();
    const file = wrapper(payload);
    const { code, o, parsed, out } = await run(file, true);
    expect(code).toBe(0);
    expect(Buffer.from(seen.unpack!).equals(Buffer.from(payload))).toBe(true);
    expect(seen.unpackPath).not.toBe(join(tmp, 'a.swf'));
    expect(seen.verifyPath).toBe(seen.unpackPath);
    expect(Buffer.from(await readFile(join(tmp, 'a.swf'))).equals(Buffer.from(file))).toBe(true);
    expect(o.outcome).toBe('converted');
    expect(o.gaps).toEqual([]);
    expect('embeddedSwfs' in o).toBe(false);
    expect(o.unwrapped).toEqual({
      steps: [{ characterId: 46, signature: 'CWS', sizeBytes: payload.length, version: 10 }],
      wrapper: { signature: 'FWS', sizeBytes: file.length, version: 10 },
    });
    expect(parsed.unwrapped).toEqual(o.unwrapped);
    // Facts describe the converted file.
    expect(o.facts).toMatchObject({ signature: 'CWS', sizeBytes: payload.length, stage: { width: 320, height: 240 } });
    expect(o.reason).toBe('the SWF inside the wrapper (id 46, 0.0 MiB) was converted; 1 of 1 classes translated');
    expect(out).toContain('[unwrap] ok (the SWF inside the wrapper is converted: id 46)\n');
  });

  it('a nested wrapper names every level; an embedded SWF left inside the converted file stays the gap', async () => {
    const leftover1 = buildSwf({ tags: [tag(METADATA, [1, 2, 3])] });
    const leftover2 = buildSwf({ tags: [tag(METADATA, [4, 5, 6])] });
    const innermost = inner(600, [binaryDataTag(7, leftover1), binaryDataTag(8, leftover2)]);
    const { o } = await run(wrapper(wrapper(innermost, 3), 46));
    expect(o.unwrapped.steps.map((s: { characterId: number }) => s.characterId)).toEqual([46, 3]);
    expect(o.outcome).toBe('converted-with-gaps');
    expect(o.gaps).toEqual([{ kind: 'embedded-swf', count: 2, examples: [`id 7: FWS v10, ${leftover1.length} bytes`, `id 8: FWS v10, ${leftover2.length} bytes`] }]);
    expect(o.embeddedSwfs).toEqual({ count: 2, totalBytes: leftover1.length + leftover2.length, largestBytes: leftover1.length });
    expect(o.reason).toMatch(/^the SWF inside the wrapper \(ids 46 > 3, 0\.0 MiB\) was converted; the file is a wrapper around another SWF that was not converted \(2 embedded, 0\.0 MiB\); 1 of 1 classes translated/);
  });

  it('keeps today\'s behaviour when the rule does not apply (two embedded SWFs)', async () => {
    const { o } = await run(buildSwf({ tags: [tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(1, inner()), binaryDataTag(2, inner())] }));
    expect(seen.unpackPath).toBe(join(tmp, 'a.swf'));
    expect('unwrapped' in o).toBe(false);
    expect(o.outcome).toBe('converted-with-gaps');
    expect(o.gaps[0]).toMatchObject({ kind: 'embedded-swf', count: 2 });
    expect(o.reason).toMatch(/^the file is a wrapper around another SWF that was not converted \(2 embedded/);
  });

  it('the upload limit is for the uploaded file: a SWF inside that is larger is still taken out', async () => {
    const big = buildSwf({ tags: [tag(TAG.DoABC, [1, 2, 3]), tag(METADATA, new Array(200_000).fill(0x20))] });
    const file = buildSwf({ signature: 'CWS', tags: [tag(TAG.DoABC, [1, 2, 3]), binaryDataTag(46, big)] });
    await writeFile(join(tmp, 'a.swf'), file);
    const read = await factsStage(join(tmp, 'a.swf'), 50_000);
    expect(file.length).toBeLessThan(50_000);
    expect(read.refusal).toBeNull();
    expect(read.unwrapped?.record.steps).toEqual([{ characterId: 46, signature: 'FWS', version: 10, sizeBytes: big.length }]);
  });

  it('a SWF inside a wrapper above 64 MiB refuses the run with its own sentence (apparat LZMA-alone)', async () => {
    const plain = inner();
    const size = 65 * 1024 * 1024;
    const payload = Uint8Array.from([LITERAL_PROPS, 0, 0, 0x80, 0, size & 255, (size >> 8) & 255, (size >> 16) & 255, size >>> 24, 0, 0, 0, 0, ...lzmaLiterals(plain)]);
    const { o, code } = await run(wrapper(payload, 1));
    expect(code).toBe(3);
    expect(o.outcome).toBe('refused');
    expect(o.reasonCode).toBe('too-large');
    expect(o.reason).toBe('the SWF inside the wrapper (id 1) is 65.0 MiB, larger than the 64.0 MiB limit for a SWF taken out of a wrapper');
    expect(seen.unpackPath).toBeNull();
  });

  it('a refusal of the wrapper itself comes first and nothing is unwrapped', async () => {
    // A damaged wrapper (declared length one too long). An ActionScript 1/2 wrapper, the case here before the AVM1
    // path, is no longer refused.
    const plain = buildSwf({ tags: [tag(TAG.DoAction, [0]), binaryDataTag(1, inner(300))] });
    const damaged = buildSwf({ declaredLength: plain.length + 1, tags: [tag(TAG.DoAction, [0]), binaryDataTag(1, inner(300))] });
    const { o, code } = await run(damaged);
    expect(code).toBe(3);
    expect(o.reasonCode).toBe('damaged');
    expect(seen.unpackPath).toBeNull();
    expect('unwrapped' in o).toBe(false);
  });
});

describe('unwrap statement and reason', () => {
  const numbers: OutcomeNumbers = {
    candidateClasses: 5, translatedClasses: 4, cleanClasses: 4, looseClasses: 0, untranslatedCodeClasses: 0, unparsedClasses: 0,
    unsupportedClasses: 1, omittedClasses: 0, typeErrors: 2, droppedPlacements: 0, namedLimits: 0, stubDependentClasses: 0, consideredClasses: 5, totalClasses: 5, notConsideredClasses: 0,
  };
  const limits = { maxSizeMiB: 20, runLimitS: 300, stageLimitS: 60, stageWeights: {} };
  const unwrapped = { wrapper: { signature: 'FWS' as const, version: 10, sizeBytes: 9000000 }, steps: [{ characterId: 46, signature: 'CWS' as const, version: 10, sizeBytes: 7349081 }] };

  it('states the id path and the size of the converted file', () => {
    expect(unwrapStatement(unwrapped)).toBe('the SWF inside the wrapper (id 46, 7.0 MiB) was converted; ');
    expect(unwrapStatement({ steps: [{ characterId: 46, sizeBytes: 1 }, { characterId: 3, sizeBytes: 2 * 1024 * 1024 }] })).toBe('the SWF inside the wrapper (ids 46 > 3, 2.0 MiB) was converted; ');
    expect(unwrapStatement({ steps: [] })).toBe('');
  });

  it('leads a gaps sentence after the recovery prefix and is never cut; the 200 limit holds', () => {
    const d = decideOutcome({ facts: null, stages: [], failure: null, numbers, gaps: [{ kind: 'type-error', count: 2, examples: [] }], limits, recovery: null, unwrapped });
    expect(d.outcome).toBe('converted-with-gaps');
    expect(d.reason).toBe('the SWF inside the wrapper (id 46, 7.0 MiB) was converted; 4 of 5 classes translated, 2 type errors; most gaps: type-error (2)');
    const rec = { attempted: true, skipped: null, failedStep: null, fallback: false, renamedIdentifiers: 1, deobfuscated: true, candidateClasses: 99999, recoveredClasses: 99999, unrecoverableClasses: 0 };
    const deep = { ...unwrapped, steps: [65535, 65534, 65533].map((characterId) => ({ characterId, signature: 'CWS' as const, version: 10, sizeBytes: 99 * 1024 * 1024 })) };
    const big = { ...numbers, candidateClasses: 99999, translatedClasses: 99998, untranslatedCodeClasses: 99999, typeErrors: 99999, totalClasses: 999999, notConsideredClasses: 900000 };
    const long = decideOutcome({ facts: null, stages: [], failure: null, numbers: big, gaps: [{ kind: 'type-error', count: 99999, examples: [] }, { kind: 'embedded-swf', count: 9, examples: [] }], limits, recovery: rec, unwrapped: deep, embeddedSwfs: { count: 9, totalBytes: 1, largestBytes: 1 } });
    expect(long.reason.length).toBeLessThanOrEqual(200);
    expect(long.reason).toContain('obfuscated: names renamed, 99999 of 99999 classes recovered; the SWF inside the wrapper (ids 65535 > 65534 > 65533, 99.0 MiB) was converted; 99998 of 99999 classes translated');
  });

  it('a converted run without gaps names it too', () => {
    const clean = { ...numbers, translatedClasses: 5, cleanClasses: 5, unsupportedClasses: 0, typeErrors: 0 };
    expect(decideOutcome({ facts: null, stages: [], failure: null, numbers: clean, gaps: [], limits, recovery: null, unwrapped }).reason).toBe(
      'the SWF inside the wrapper (id 46, 7.0 MiB) was converted; 5 of 5 classes translated',
    );
  });
});
