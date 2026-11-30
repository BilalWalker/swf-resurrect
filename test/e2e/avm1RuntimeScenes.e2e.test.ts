// The committed scene.json of every AVM1 runtime fixture is what this repository's Convert writes for its test.swf
// (FFDec -swf2xml and -export shape,script,text, then readUnpacked, convertModel, serialiseScene). Skipped when Java or
// the FFDec jar (SWF_RESURRECT_FFDEC, else tools/ffdec/ffdec-cli.jar) is absent.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { convertModel } from '../../src/convert/convertModel';
import { readDumpHeader } from '../../src/convert/ffdecXml';
import { readUnpacked } from '../../src/convert/readUnpacked';
import { serialiseScene } from '../../src/convert/sceneJson';
import type { UnpackResult } from '../../src/unpack/unpack';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const JAR = process.env.SWF_RESURRECT_FFDEC ?? resolve(repoRoot, 'tools/ffdec/ffdec-cli.jar');
const FIXTURES = join(repoRoot, 'test', 'fixtures', 'avm1Runtime');

function skipReason(): string | null {
  if (!existsSync(JAR)) return `FFDec jar not found at ${JAR}`;
  const java = spawnSync('java', ['-version'], { encoding: 'utf8', windowsHide: true });
  if (java.status !== 0) return 'java is not on the PATH';
  return null;
}
const reason = skipReason();

function ffdec(args: string[]): void {
  const r = spawnSync('java', ['-jar', JAR, ...args], { encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  if (r.status !== 0) throw new Error(`ffdec ${args.join(' ')} failed (${r.status}): ${r.stdout}${r.stderr}`);
}

describe.skipIf(reason !== null)('AVM1 runtime fixtures: scene.json is Convert output', () => {
  for (const name of readdirSync(FIXTURES).sort()) {
    it(`${name}/scene.json`, async () => {
      const work = mkdtempSync(join(tmpdir(), 'avm1-scene-'));
      try {
        const swf = join(FIXTURES, name, 'test.swf');
        const dump = join(work, 'structure.xml');
        ffdec(['-swf2xml', swf, dump]);
        ffdec(['-format', 'text:svg', '-export', 'shape,script,text', work, swf]);
        const { xmlVersion, header } = readDumpHeader(readFileSync(dump, 'utf8'));
        const unpacked: UnpackResult = {
          workDir: work,
          shapesDir: join(work, 'shapes'),
          textsDir: join(work, 'texts'),
          structureDumpPath: dump,
          scriptsDir: join(work, 'scripts'),
          header,
          xmlVersion,
        };
        const scene = serialiseScene(convertModel(await readUnpacked(unpacked)).scene);
        expect(scene).toBe(readFileSync(join(FIXTURES, name, 'scene.json'), 'utf8'));
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    }, 180_000);
  }
});
