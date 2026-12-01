// The code-drawn-shapes limit: a translated ActionScript 1/2 script under src/avm1/ that draws with the MovieClip
// drawing methods is named like an AS3 class that draws with graphics.*; the FFDec Reference_Frame has neither.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyStage } from '../../src/verify/edge/verifyStage';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'verify-drawn-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** The knownVisualLimits of a Verify run over a project holding `files` (path under the project -> text). */
async function limits(files: Record<string, string>): Promise<Array<{ kind: string; message: string }>> {
  const project = join(root, 'out');
  for (const [p, text] of Object.entries(files)) {
    await mkdir(join(project, p, '..'), { recursive: true });
    await writeFile(join(project, p), text);
  }
  await verifyStage({
    swfPath: join(root, 'x.swf'),
    jarPath: 'none',
    outputDir: project,
    projectDir: project,
    scene: { formatVersion: 1, stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 30 }, rootSymbolId: 0, symbols: {} } as never,
    unsupported: [],
    translationReport: { formatVersion: 1, typeCheck: 'skipped', classes: [], omittedClasses: [], otherErrors: [], classPaths: [] } as never,
    sampleName: 's',
    referenceDir: null,
    deps: { exportReferenceFrames: async () => new Map() },
  });
  const report = JSON.parse(await readFile(join(project, 'fidelity-report.json'), 'utf8'));
  return report.visual.knownVisualLimits;
}

describe('code-drawn-shapes for ActionScript 1/2', () => {
  it('is named when a script under src/avm1/ calls a drawing method', async () => {
    for (const call of ['self?.beginFill?.(0xff0000, 100);', 's.lineTo?.(10, 10);', 'rt.set(s, "x", 1); self.curveTo?.(1, 2, 3, 4);', 's.lineStyle?.(1);']) {
      const l = await limits({ 'src/avm1/frame_root_f1.ts': `export default function f(): void { ${call} }\n` });
      expect(l.filter((x) => x.kind === 'code-drawn-shapes'), call).toEqual([
        {
          kind: 'code-drawn-shapes',
          message:
            'Shapes drawn by script (the MovieClip drawing methods such as beginFill and lineTo) are not in the FFDec Reference_Frame, so Overall_Match does not compare them; a score of 100 here says nothing about the drawing.',
        },
      ]);
      await rm(join(root, 'out'), { recursive: true, force: true });
    }
  });

  it('is not named for moveTo alone, for a script that draws nothing, or for the names outside src/avm1/', async () => {
    expect(await limits({ 'src/avm1/a.ts': 's.moveTo?.(1, 1); s.trace?.("lineToX");' })).toEqual([]);
    await rm(join(root, 'out'), { recursive: true, force: true });
    // An ActionScript 3 class is judged by graphics.* only, as before.
    expect(await limits({ 'src/Main.ts': 'this.lineTo(1, 2);' })).toEqual([]);
  });

  it('keeps one entry, the graphics.* one, when both are found', async () => {
    const l = await limits({ 'src/Main.ts': 'this.graphics.lineTo(1, 2);', 'src/avm1/a.ts': 's.lineTo?.(1, 2);' });
    expect(l.map((x) => x.kind)).toEqual(['code-drawn-shapes']);
    expect(l[0]?.message).toContain('graphics.*');
  });
});
