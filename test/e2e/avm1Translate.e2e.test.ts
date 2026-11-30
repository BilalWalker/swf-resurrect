// The AVM1 script model and translator on real FFDec output (AVM1 contract point 6): FFDec unpacks every fixture of
// test/fixtures/avm1/, the model reads the export, every unit is translated, the output type-checks against the
// types of the AVM1 runtime (template/avm1/), and where a trace depends only on root frame scripts and classes the
// translated code run with the stand-in rt helpers (test/support/avm1StandIn/rt.ts) gives output.txt.
// Skipped with the reason when Java or the FFDec jar (SWF_RESURRECT_FFDEC, else tools/ffdec/ffdec-cli.jar) is missing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAvm1Scripts } from '../../src/avm1/model/readScripts';
import { translateAvm1Unit } from '../../src/avm1/translate/translate';
import type { Avm1ScriptUnit } from '../../src/avm1/types';
import { renderAvm1UnitFile } from '../../src/emit/avm1Files';
import { unpack } from '../../src/unpack/unpack';
import { splitTraceLines } from '../../src/verify/core/traceFormat';
import { evalTranslated } from '../support/evalTranslated';
import { makeRt, makeScope } from '../support/avm1StandIn/rt';
import type { Avm1Object } from '../support/avm1StandIn/rt';
import { typeCheckUnits } from '../support/avm1TypeCheck';
import { withSlot } from '../support/slots';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const fixtures = resolve(repoRoot, 'test/fixtures/avm1');
const jar = process.env.SWF_RESURRECT_FFDEC || resolve(repoRoot, 'tools/ffdec/ffdec-cli.jar');
const names = readdirSync(fixtures, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

function skipReason(): string | null {
  const java = spawnSync('java', ['-version'], { windowsHide: true });
  if (java.error !== undefined || java.status !== 0) return 'Java is not available on PATH';
  if (!existsSync(jar)) return `FFDec jar not found at ${jar} (set SWF_RESURRECT_FFDEC)`;
  return null;
}
const reason = skipReason();

let work = '';
const units = new Map<string, Avm1ScriptUnit[]>();
const asFiles = new Map<string, number>();

function countAs(dir: string): number {
  if (!existsSync(dir)) return 0;
  return (readdirSync(dir, { recursive: true }) as string[]).filter((p) => String(p).endsWith('.as')).length;
}

beforeAll(async () => {
  if (reason !== null) return;
  work = mkdtempSync(join(tmpdir(), 'avm1-translate-e2e-'));
  await Promise.all(names.map((name) => withSlot('pipeline', 3, async () => {
    const workDir = join(work, name);
    mkdirSync(workDir, { recursive: true });
    const u = await unpack({ swfPath: join(fixtures, name, 'test.swf'), workDir, ffdecJarPath: jar, acceptAvm1: true });
    expect(u.avm1).toBe(true);
    units.set(name, await readAvm1Scripts(workDir, u.structureDumpPath));
    asFiles.set(name, countAs(join(workDir, 'scripts')));
  })));
}, 600_000);

afterAll(() => {
  if (work !== '') rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
});

/** Runs the units in order on one clip with the stand-in runtime; the trace lines. */
function runWithStandIn(list: readonly Avm1ScriptUnit[], swfVersion: number): string[] {
  const lines: string[] = [];
  const clip: Avm1Object = { stop: () => undefined };
  const global: Avm1Object = { trace: (v: unknown) => lines.push(v === undefined ? 'undefined' : String(v)), Object, Array, ASSetPropFlags: () => undefined };
  const rt = makeRt();
  const s = makeScope(clip, global);
  for (const u of list) {
    const r = translateAvm1Unit(u, { swfVersion });
    if (!r.ok) throw new Error(`${u.id}: ${JSON.stringify(r.problems)}`);
    const mod = evalTranslated(renderAvm1UnitFile(u, r.code), { '../../avm1/registry': {} });
    (mod.default as (self: Avm1Object, s: unknown, rt: unknown) => void)(clip, s, rt);
  }
  return lines;
}

const swfVersionOf = (name: string): number => readFileSync(join(fixtures, name, 'test.swf'))[3];

describe.skipIf(reason !== null)(`AVM1 model and translator on real FFDec output${reason === null ? '' : ` (skipped: ${reason})`}`, () => {
  it('models every exported .as file of every fixture as one unit', () => {
    for (const name of names) expect(units.get(name)?.length, name).toBe(asFiles.get(name));
  });

  it('keeps the clip event record order of clip_events (initialize1, construct, initialize2)', () => {
    const clip = (units.get('clip_events') ?? []).filter((u) => u.id.startsWith('clip_root_f2_d1_'));
    expect(clip.map((u) => u.events)).toEqual([['initialize'], ['construct'], ['initialize'], ['load'], ['enterFrame'], ['unload']]);
    expect(clip[2].source).toContain('clip initialize2');
  });

  it('reads the button actions of mouse_events and the classes of extends_chain in tag order', () => {
    expect((units.get('mouse_events') ?? []).filter((u) => u.kind === 'button').map((u) => [u.owner, u.events])).toEqual([
      [{ type: 'button', characterId: 2 }, ['press']], [{ type: 'button', characterId: 2 }, ['release']], [{ type: 'button', characterId: 2 }, ['releaseOutside']],
    ]);
    expect((units.get('extends_chain') ?? []).filter((u) => u.kind === 'class').map((u) => u.className)).toEqual([
      'Red', 'Pink', 'Super', 'Blue', 'ChildB', 'GrandchildBA', 'GrandchildBB', 'ChildA',
    ]);
  });

  it('translates every unit of every fixture without a problem, and the output type-checks', () => {
    const all: Array<{ unit: Avm1ScriptUnit; code: string }> = [];
    for (const name of names) {
      for (const u of units.get(name) ?? []) {
        const r = translateAvm1Unit(u, { swfVersion: swfVersionOf(name) });
        expect(r.ok, `${name} ${u.id}: ${r.ok ? '' : JSON.stringify(r.problems)}`).toBe(true);
        if (r.ok) all.push({ unit: { ...u, id: `${name}__${u.id}` }, code: r.code });
      }
    }
    expect(all.length).toBeGreaterThan(50);
    expect(typeCheckUnits(all)).toEqual([]);
  });

  it.each(['extends_chain', 'timeline_function_def'])('%s: the translated root scripts and classes, run with the stand-in, give output.txt', (name) => {
    const list = (units.get(name) ?? []).filter((u) => u.kind === 'class' || u.kind === 'initClip' || (u.kind === 'frame' && u.owner.type === 'root'));
    const want = splitTraceLines(readFileSync(join(fixtures, name, 'output.txt'), 'utf8'));
    expect(runWithStandIn(list, swfVersionOf(name))).toEqual(want);
  });
});
