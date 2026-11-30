// Type-checks translated AVM1 units the way the pipeline's gate does: the template's tsconfig.json, the unit files
// at src/avm1/<id>.ts and their index, against the real contract types of the AVM1 runtime (template/avm1/types.ts).
// The registry is a facade at avm1/registry.ts that re-exports those types and declares registerAvm1Script with the
// signature of template/avm1/registry.ts, so the check does not pull in the whole runtime (the Shim, the Player):
// that full check runs in the pipeline's gate, on every scoreboard fixture (test/e2e/avm1PipelineScoreboard.e2e.test.ts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Avm1ScriptUnit } from '../../src/avm1/types';
import { renderAvm1Index, renderAvm1UnitFile } from '../../src/emit/avm1Files';
import { typeCheckProject } from '../../src/translate/typeCheckGate';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const REGISTRY_FACADE = [
  "export type { Avm1Object, Avm1Runtime, Avm1Scope, Avm1UnitFn, Avm1UnitMeta } from './types';",
  "import type { Avm1UnitFn, Avm1UnitMeta } from './types';",
  'export function registerAvm1Script(unitMeta: Avm1UnitMeta, fn: Avm1UnitFn): void {',
  '  void unitMeta;',
  '  void fn;',
  '}',
  '',
].join('\n');

/** The runtime files the check uses, as an Emitted_Project holds them: posix path -> text. */
export function runtimeFiles(): Map<string, string> {
  return new Map([
    ['avm1/types.ts', readFileSync(`${repoRoot}template/avm1/types.ts`, 'utf8')],
    ['avm1/registry.ts', REGISTRY_FACADE],
  ]);
}

/** Gate errors as `file:line: message`, for the units and their index against the AVM1 contract types. */
export function typeCheckUnits(units: ReadonlyArray<{ unit: Avm1ScriptUnit; code: string }>): string[] {
  const files = new Map<string, string>([['tsconfig.json', readFileSync(`${repoRoot}template/tsconfig.json`, 'utf8')], ...runtimeFiles()]);
  for (const u of units) files.set(`src/avm1/${u.unit.id}.ts`, renderAvm1UnitFile(u.unit, u.code));
  files.set('src/avm1/index.ts', renderAvm1Index(units.map((u) => u.unit), 8, []));
  const gate = typeCheckProject({ files, repoRoot });
  return gate.errors.map((e) => `${e.file}:${e.line}: ${e.message}`);
}
