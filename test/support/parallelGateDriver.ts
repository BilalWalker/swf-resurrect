// Run with tsx (the gate's worker threads need its loader): prints the gate of a small AVM1 project checked in one
// program and split over workers, as JSON. Used by typeCheckParallel.test.ts.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { typeCheckProject } from '../../src/translate/typeCheckGate';
import { typeCheckProjectParallel } from '../../src/translate/typeCheckParallel';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function readTree(dir: string, prefix = ''): [string, string][] {
  const out: [string, string][] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...readTree(full, `${prefix}${name}/`));
    else if (name !== '.gitkeep') out.push([`${prefix}${name}`, readFileSync(full, 'utf8').replace(/\r\n/g, '\n')]);
  }
  return out;
}

const files = new Map(readTree(join(repoRoot, 'template')));
const head = "import type { Avm1Object, Avm1Runtime, Avm1Scope } from '../../avm1/registry';\n";
for (let i = 1; i <= 6; i++) {
  const body = i === 2 ? '  const n: number = "text";\n' : i === 5 ? '  rt.nope(s);\n' : '  rt.targetAction(s, "stop");\n';
  files.set(`src/avm1/u${i}.ts`, `${head}export default function u${i}(self: Avm1Object, s: Avm1Scope, rt: Avm1Runtime): void {\n${body}}\n`);
}
files.set('src/broken.ts', 'export const x: string = 1;\n');

const single = typeCheckProject({ files, repoRoot });
const split = await typeCheckProjectParallel({ files, repoRoot }, 2, 2);
// One worker (a 2-core machine): the single program, no worker.
const one = await typeCheckProjectParallel({ files, repoRoot }, 1, 2);
process.stdout.write(JSON.stringify({ single, split, one }));
