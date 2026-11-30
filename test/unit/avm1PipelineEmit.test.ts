// AVM1 files of the emit plan (AVM1 contract point 4): one file per translated unit, the index, the started
// main.ts, and an ActionScript 3 plan left as it was.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Avm1ScriptUnit } from '../../src/avm1/types';
import { MAIN_ANCHORS, MainPatchError, patchMainForAvm1, renderAvm1Index, renderAvm1UnitFile } from '../../src/emit/avm1Files';
import { planEmitDetailed } from '../../src/emit/planEmit';

function unit(id: string, kind: Avm1ScriptUnit['kind']): Avm1ScriptUnit {
  return { id, kind, owner: { type: 'root' }, frame: kind === 'frame' ? 1 : null, events: [], className: null, sourcePath: `scripts/${id}.as`, source: '' };
}

describe('AVM1 files of the emit plan', () => {
  const scene = { formatVersion: 2, stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 24 }, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]] } } } as never;
  const main = readFileSync('template/src/main.ts', 'utf8');
  const templates = [
    { path: 'src/main.ts', content: main },
    { path: 'avm1/registry.ts', content: 'export const x = 1;\n' },
    { path: 'runtime/player.ts', content: 'export {};\n' },
  ];
  const u = unit('frame_root_f1', 'frame');

  it('adds one file per unit, the index and the started main.ts', () => {
    const plan = planEmitDetailed({ scene, sceneJson: '{}', templates, translated: [], handwritten: [], avm1: { units: [{ unit: u, code: 's.trace?.(1);' }], swfVersion: 6 } }, []);
    const files = new Map(plan.files.map((f) => [f.path, f.content]));
    expect(files.get('src/avm1/frame_root_f1.ts')).toBe(renderAvm1UnitFile(u, 's.trace?.(1);'));
    expect(files.get('src/avm1/index.ts')).toBe(renderAvm1Index([u], 6));
    expect(files.get('src/main.ts')).toBe(patchMainForAvm1(main));
    expect(files.get('avm1/registry.ts')).toBe('export const x = 1;\n');
  });

  it('leaves an ActionScript 3 plan as it was: no avm1/ runtime files, main.ts untouched', () => {
    const plan = planEmitDetailed({ scene, sceneJson: '{}', templates, translated: [], handwritten: [] }, []);
    const without = planEmitDetailed({ scene, sceneJson: '{}', templates: templates.filter((t) => !t.path.startsWith('avm1/')), translated: [], handwritten: [] }, []);
    expect(plan).toEqual(without);
    expect(plan.files.find((f) => f.path === 'src/main.ts')?.content).toBe(main);
  });

  it('starts AVM1 in the template main.ts: register before the Player, start after it is on the stage', () => {
    const patched = patchMainForAvm1(main).split('\n');
    const at = (text: string): number => patched.findIndex((l) => l.includes(text));
    expect(at("import { startAvm1 } from '../avm1/registry';")).toBeGreaterThan(at(MAIN_ANCHORS.imports));
    expect(at('registerAvm1Scripts();')).toBe(at(MAIN_ANCHORS.beforePlayer) - 1);
    expect(at('startAvm1(player, { swfVersion: avm1SwfVersion });')).toBe(at(MAIN_ANCHORS.afterPlayer) + 1);
    expect(at('startAvm1(player')).toBeLessThan(at('if (play) {'));
  });

  it('refuses to patch a main.ts without the anchor lines', () => {
    expect(() => patchMainForAvm1('console.log(1);\n')).toThrow(MainPatchError);
  });
});
