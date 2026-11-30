// Type-checks translated AVM1 units the way the pipeline's gate does: the template's tsconfig.json, the unit files
// at src/avm1/<id>.ts, and the test stand-in of the runtime registry at avm1/registry.ts (contract types).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Avm1ScriptUnit } from '../../src/avm1/types';
import { renderAvm1Index, renderAvm1UnitFile } from '../../src/emit/avm1Files';
import { typeCheckProject } from '../../src/translate/typeCheckGate';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

/** The stand-in runtime files as an Emitted_Project holds them: posix path -> text. */
export function standInRuntimeFiles(): Map<string, string> {
  const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  return new Map([
    ['avm1/registry.ts', read('./avm1StandIn/registry.ts')],
    ['avm1/rt.ts', read('./avm1StandIn/rt.ts')],
  ]);
}

/** Gate errors as `file:line: message`, for the units, their index and the stand-in runtime. */
export function typeCheckUnits(units: ReadonlyArray<{ unit: Avm1ScriptUnit; code: string }>): string[] {
  const files = new Map<string, string>([['tsconfig.json', readFileSync(`${repoRoot}template/tsconfig.json`, 'utf8')], ...standInRuntimeFiles()]);
  for (const u of units) files.set(`src/avm1/${u.unit.id}.ts`, renderAvm1UnitFile(u.unit, u.code));
  files.set('src/avm1/index.ts', renderAvm1Index(units.map((u) => u.unit), 8, []));
  const gate = typeCheckProject({ files, repoRoot });
  return gate.errors.map((e) => `${e.file}:${e.line}: ${e.message}`);
}
