// Type-checks translated AVM1 units the way the pipeline's gate does: the template's tsconfig.json, the unit files
// at src/avm1/<id>.ts, their index, and the real AVM1 runtime of template/avm1/ with the Shim and runtime it imports
// (contract types), at the paths an Emitted_Project holds them.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Avm1ScriptUnit } from '../../src/avm1/types';
import { renderAvm1Index, renderAvm1UnitFile } from '../../src/emit/avm1Files';
import { typeCheckProject } from '../../src/translate/typeCheckGate';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

/** The .ts files of template/avm1, template/shim and template/runtime as an Emitted_Project holds them: posix path -> text. */
export function runtimeFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (rel: string): void => {
    for (const e of readdirSync(join(repoRoot, 'template', rel), { withFileTypes: true })) {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(child);
      else if (e.name.endsWith('.ts')) out.set(child, readFileSync(join(repoRoot, 'template', child), 'utf8'));
    }
  };
  for (const dir of ['avm1', 'shim', 'runtime']) walk(dir);
  return out;
}

/** Gate errors as `file:line: message`, for the units and their index against the AVM1 runtime. */
export function typeCheckUnits(units: ReadonlyArray<{ unit: Avm1ScriptUnit; code: string }>): string[] {
  const files = new Map<string, string>([['tsconfig.json', readFileSync(`${repoRoot}template/tsconfig.json`, 'utf8')], ...runtimeFiles()]);
  for (const u of units) files.set(`src/avm1/${u.unit.id}.ts`, renderAvm1UnitFile(u.unit, u.code));
  files.set('src/avm1/index.ts', renderAvm1Index(units.map((u) => u.unit), 8, []));
  const gate = typeCheckProject({ files, repoRoot });
  return gate.errors.map((e) => `${e.file}:${e.line}: ${e.message}`);
}
