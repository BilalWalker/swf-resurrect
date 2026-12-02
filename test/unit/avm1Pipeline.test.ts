// AVM1 branch of the pipeline (AVM1 contract point 4) with injected stages, and the AVM1 files of the emit plan.
// No Java: the translation is given as data.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NO_AVM1_EXPORTS } from '../../src/avm1/model/exports';
import type { Avm1Translation } from '../../src/avm1/stage';
import type { Avm1ScriptUnit, Avm1TranslateResult } from '../../src/avm1/types';
import type { EmitOptions } from '../../src/emit/emit';
import { avm1Report, avm1Unsupported } from '../../src/pipeline/avm1Branch';
import { runPipeline } from '../../src/pipeline/pipeline';
import { collectSideFiles } from '../../src/sidefiles/collectSideFiles';
import type { PipelineArgs, PipelineStages } from '../../src/pipeline/pipeline';
import { gateError } from '../support/gateError';
import { TAG, buildSwf, tag } from '../support/hostileSwf';

let tmp: string;
let out: string;
let err: string;
const io = { out: (s: string) => void (out += s), err: (s: string) => void (err += s) };

function unit(id: string, kind: Avm1ScriptUnit['kind'], over: Partial<Avm1ScriptUnit> = {}): Avm1ScriptUnit {
  return { id, kind, owner: { type: 'root' }, frame: kind === 'frame' ? 1 : null, events: [], className: null, sourcePath: `scripts/${id}.as`, source: '', ...over };
}

const OK = (code: string, limits: Array<{ construct: string; line: number; text: string }> = []): Avm1TranslateResult => ({ ok: true, code, limits });
const FAIL = (construct: string, line: number): Avm1TranslateResult => ({ ok: false, problems: [{ construct, line, text: `${construct} text` }, { construct: 'eval', line: line + 1, text: 'eval text' }] });

interface Run {
  emitted: EmitOptions[];
  unpackInputs: unknown[];
}

function stages(t: Avm1Translation, run: Run, gateErrors: ReturnType<typeof gateError>[] = []): PipelineStages {
  return {
    async unpack(i) {
      run.unpackInputs.push(i);
      return { workDir: tmp, structureDumpPath: join(tmp, 'structure.xml'), avm1: true } as never;
    },
    async convert() {
      return {
        stagingDir: '', scenePath: '', shapePaths: [], imagePaths: [],
        scene: { formatVersion: 2, stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 24 }, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]] } } },
        unsupported: [
          { kind: 'button-avm1-actions', id: 7, message: 'button 7 has AVM1 button actions; they are ignored' },
          { kind: 'button-avm1-actions', id: 9, message: 'button 9 has AVM1 button actions; they are ignored' },
        ],
        stats: { svgWritten: 0, morphSkipped: 0, declaredShapes: 0, placementsDropped: 0 },
      } as never;
    },
    async translate() {
      throw new Error('the AS3 translate stage must not run for an AS1/2 file');
    },
    async avm1Translate() {
      return t;
    },
    async emit(_a, o) {
      run.emitted.push(o);
      await mkdir(o.outputDir, { recursive: true });
      return { outputDir: o.outputDir, files: [], omissions: [], loose: [], classPaths: [], gate: null };
    },
    async typeCheck() {
      return { errors: gateErrors } as never;
    },
  };
}

function args(): PipelineArgs {
  return {
    swfPath: join(tmp, 'a.swf'), outputDir: join(tmp, 'out'), force: false, keepWork: false, ffdecJarPath: 'jar',
    templateDir: 't', handwrittenDir: null, handwrittenClasses: [], cwd: tmp, homeDir: tmp,
  };
}

const json = async (name: string) => JSON.parse(await readFile(join(tmp, 'out', name), 'utf8'));

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'avm1-pipe-'));
  await writeFile(join(tmp, 'a.swf'), buildSwf({ version: 8, tags: [tag(TAG.DoAction, [0])] }));
  out = '';
  err = '';
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe('AVM1 branch of runPipeline', () => {
  const translation: Avm1Translation = {
    units: [unit('frame_root_f1', 'frame'), unit('button_b7_1', 'button', { owner: { type: 'button', characterId: 7 }, events: ['press'] }), unit('frame_root_f2', 'frame', { frame: 2 })],
    results: [OK('s.trace?.(1);', [{ construct: 'getURL', line: 3, text: 'getURL(...) is passed to the runtime' }]), OK('s.stop?.();'), FAIL('tellTarget', 4)],
    exports: { table: [['Clip', 2], ['ball', 5]], conflicts: [{ names: ['Dup', 'dup'], characterIds: [3, 4] }] },
  };

  it('counts units as classes, emits the translated ones and names the untranslated construct in the gap', async () => {
    const run: Run = { emitted: [], unpackInputs: [] };
    const exit = await runPipeline(args(), stages(translation, run), io);
    expect(exit).toBe(0);
    expect(run.unpackInputs[0]).toMatchObject({ acceptAvm1: true });
    expect(run.emitted).toHaveLength(1);
    expect(run.emitted[0].avm1).toEqual({ swfVersion: 8, units: [{ unit: translation.units[0], code: 's.trace?.(1);' }, { unit: translation.units[1], code: 's.stop?.();' }], exports: [['Clip', 2], ['ball', 5]], fileLength: (await readFile(join(tmp, 'a.swf'))).length });
    expect(run.emitted[0].translated).toEqual([]);
    const o = await json('outcome.json');
    expect(o.outcome).toBe('converted-with-gaps');
    expect(o.numbers).toMatchObject({
      candidateClasses: 3, translatedClasses: 2, cleanClasses: 2, looseClasses: 0, untranslatedCodeClasses: 0,
      unparsedClasses: 0, unsupportedClasses: 1, omittedClasses: 1, typeErrors: 0, consideredClasses: 3,
    });
    expect(o.gaps).toEqual([{ kind: 'untranslated-code', count: 1, examples: ['scripts/frame_root_f2.as: tellTarget at line 4 (and 1 more); the script is not run'] }]);
    expect(o.reason).toBe('2 of 3 classes translated, 0 type errors; most gaps: untranslated-code (1)');
    expect(out).toContain('[translate] ok (3 ActionScript 1/2 scripts: 2 translated, 1 not translated)');
  });

  it('writes the units into the Translation_Report and the limits and gaps into unsupported-features.json', async () => {
    await runPipeline(args(), stages(translation, { emitted: [], unpackInputs: [] }), io);
    const report = await json('translation-report.json');
    expect(report.classes.map((c: { className: string; status: string; omitted: boolean }) => [c.className, c.status, c.omitted])).toEqual([
      ['button_b7_1', 'clean', false], ['frame_root_f1', 'clean', false], ['frame_root_f2', 'unsupported', true],
    ]);
    const failed = report.classes.find((c: { className: string }) => c.className === 'frame_root_f2');
    expect(failed.diagnostics.map((d: { kind: string; line: number }) => [d.kind, d.line])).toEqual([['class-omitted', 1], ['unsupported-construct', 4], ['unsupported-construct', 5]]);
    const entries = (await json('unsupported-features.json')).entries as Array<{ kind: string; id?: number; tag?: string; message: string }>;
    // Button 7 has a translated script, so Convert's "ignored" entry is gone; button 9 has no unit and keeps it.
    expect(entries.filter((e) => e.kind === 'button-avm1-actions').map((e) => e.id)).toEqual([9]);
    expect(entries.filter((e) => e.kind === 'avm1-limit')).toEqual([
      {
        kind: 'avm1-limit', tag: 'ExportAssets',
        message: 'linkage names "Dup", "dup" (equal without case) are exported for the characters 3, 4; they are left out of the export table, so attachMovie and Object.registerClass do not find them',
      },
      { kind: 'avm1-limit', tag: 'frame_root_f1', message: 'scripts/frame_root_f1.as: getURL at line 3: getURL(...) is passed to the runtime' },
    ]);
    // A Named_Limit, not a gap: the only gap stays the untranslated unit.
    expect((await json('outcome.json')).gaps.map((g: { kind: string }) => g.kind)).toEqual(['untranslated-code']);
    expect(entries.filter((e) => e.kind === 'untranslated-code').map((e) => e.tag)).toEqual(['frame_root_f2']);
  });

  it('counts a unit with gate errors in its own file as loose and the errors as type errors', async () => {
    const errs = [gateError({ file: 'src/avm1/frame_root_f1.ts', line: 5, code: 2339, message: "Property 'x' does not exist" }), gateError({ file: 'src/main.ts', line: 1, code: 2307, message: 'Cannot find module' })];
    await runPipeline(args(), stages(translation, { emitted: [], unpackInputs: [] }, errs), io);
    const o = await json('outcome.json');
    expect(o.numbers).toMatchObject({ translatedClasses: 2, cleanClasses: 1, looseClasses: 1, typeErrors: 2 });
    expect(o.gaps.find((g: { kind: string }) => g.kind === 'type-error')).toMatchObject({ count: 2 });
  });

  it('refuses nothing-translated when no unit translates', async () => {
    const t: Avm1Translation = { units: [unit('frame_root_f1', 'frame')], results: [FAIL('tellTarget', 1)], exports: NO_AVM1_EXPORTS };
    const exit = await runPipeline(args(), stages(t, { emitted: [], unpackInputs: [] }), io);
    expect(exit).toBe(3);
    const o = await json('outcome.json');
    expect(o).toMatchObject({ outcome: 'refused', reasonCode: 'nothing-translated' });
  });

  it('converts a file with no script as timeline only', async () => {
    const exit = await runPipeline(args(), stages({ units: [], results: [], exports: NO_AVM1_EXPORTS }, { emitted: [], unpackInputs: [] }), io);
    expect(exit).toBe(0);
    expect(await json('outcome.json')).toMatchObject({ outcome: 'converted', reason: '0 of 0 classes translated', numbers: { candidateClasses: 0 } });
  });
});

describe('side files on the AVM1 branch', () => {
  it('copies them after Emit and names each child SWF as a gap, as on the ActionScript 3 path', async () => {
    const root = join(tmp, 'game');
    await mkdir(join(root, 'levels'), { recursive: true });
    const swf = buildSwf({ version: 8, tags: [tag(TAG.DoAction, [0])] });
    await writeFile(join(root, 'main.swf'), swf);
    await writeFile(join(root, 'levels', 'one.txt'), 'L1');
    await writeFile(join(root, 'levels', 'two.swf'), swf);
    const plan = await collectSideFiles(root, join(root, 'main.swf'));
    if (!plan.ok) throw new Error(plan.reason);
    const t: Avm1Translation = { units: [unit('frame_root_f1', 'frame')], results: [OK('s.stop?.();')], exports: NO_AVM1_EXPORTS };
    const a: PipelineArgs = { ...args(), swfPath: join(root, 'main.swf'), sideFiles: { root, plan: plan.plan } };
    expect(await runPipeline(a, stages(t, { emitted: [], unpackInputs: [] }), io)).toBe(0);
    expect(await readFile(join(tmp, 'out', 'public', 'files', 'levels', 'one.txt'), 'utf8')).toBe('L1');
    await expect(readFile(join(tmp, 'out', 'public', 'files', 'levels', 'two.swf'))).rejects.toThrow();
    expect(out).toContain('[side-files] ok (1 copied, 1 child SWFs not converted)');
    const o = await json('outcome.json');
    expect(o.outcome).toBe('converted-with-gaps');
    expect(o.gaps).toContainEqual({ kind: 'child-swf', count: 1, examples: ['levels/two.swf'] });
    const entries = (await json('unsupported-features.json')).entries as Array<{ kind: string; tag?: string; message: string }>;
    // The words fit an ActionScript 1/2 file: it has no Loader, so no ioError is promised.
    expect(entries).toContainEqual({
      kind: 'child-swf', tag: 'levels/two.swf',
      message: 'levels/two.swf is a SWF next to the main SWF; it is not converted or copied, so the converted project cannot load it',
    });
    // Copied is not usable: the scripts cannot load the files yet, and the run says so by name (a Named_Limit, not a gap).
    expect(entries).toContainEqual({
      kind: 'avm1-limit', tag: 'side-files',
      message: '1 side file was copied into public/files/, but the scripts of an ActionScript 1/2 file cannot load it yet (loadMovie, loadVariables, LoadVars and MovieClipLoader are not carried over)',
    });
    expect(o.gaps.map((g: { kind: string }) => g.kind)).toEqual(['child-swf']);
  });

  it('removes the copies again when a later stage fails', async () => {
    const root = join(tmp, 'game');
    await mkdir(root, { recursive: true });
    await writeFile(join(root, 'main.swf'), buildSwf({ version: 8, tags: [tag(TAG.DoAction, [0])] }));
    await writeFile(join(root, 'one.txt'), 'L1');
    const plan = await collectSideFiles(root, join(root, 'main.swf'));
    if (!plan.ok) throw new Error(plan.reason);
    const t: Avm1Translation = { units: [unit('frame_root_f1', 'frame')], results: [OK('s.stop?.();')], exports: NO_AVM1_EXPORTS };
    const failing: PipelineStages = { ...stages(t, { emitted: [], unpackInputs: [] }), async typeCheck() { throw new Error('boom'); } };
    const a: PipelineArgs = { ...args(), swfPath: join(root, 'main.swf'), sideFiles: { root, plan: plan.plan } };
    expect(await runPipeline(a, failing, io)).toBe(1);
    await expect(readFile(join(tmp, 'out', 'public', 'files', 'one.txt'))).rejects.toThrow();
  });
});

describe('avm1Unsupported and avm1Report', () => {
  it('give one gap entry per untranslated unit and one Named_Limit per limit, deterministic', () => {
    const t: Avm1Translation = { units: [unit('a', 'frame'), unit('b', 'frame')], results: [FAIL('eval', 2), OK('', [{ construct: 'fscommand', line: 1, text: 't' }])], exports: NO_AVM1_EXPORTS };
    expect(avm1Unsupported(t)).toEqual([
      { kind: 'untranslated-code', tag: 'a', message: 'scripts/a.as: eval at line 2 (and 1 more); the script is not run' },
      { kind: 'avm1-limit', tag: 'b', message: 'scripts/b.as: fscommand at line 1: t' },
    ]);
    expect(avm1Report(t, null)).toEqual(avm1Report(t, null));
    const one: Avm1Translation = { units: [], results: [], exports: { table: [], conflicts: [{ names: ['Clip'], characterIds: [2, 7] }] } };
    expect(avm1Unsupported(one)).toEqual([{
      kind: 'avm1-limit', tag: 'ExportAssets',
      message: 'linkage name "Clip" is exported for the characters 2, 7; it is left out of the export table, so attachMovie and Object.registerClass do not find it',
    }]);
    expect(avm1Report(t, null).omittedClasses).toEqual([{ className: 'a', reason: { kind: 'emit-failed' }, symbolIds: [] }]);
  });
});
