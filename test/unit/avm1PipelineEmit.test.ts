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
    const plan = planEmitDetailed({ scene, sceneJson: '{}', templates, translated: [], handwritten: [], avm1: { units: [{ unit: u, code: 's.trace?.(1);' }], swfVersion: 6, exports: [['Clip', 2]] } }, []);
    const files = new Map(plan.files.map((f) => [f.path, f.content]));
    expect(files.get('src/avm1/frame_root_f1.ts')).toBe(renderAvm1UnitFile(u, 's.trace?.(1);'));
    expect(files.get('src/avm1/index.ts')).toBe(renderAvm1Index([u], 6, [['Clip', 2]]));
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
    expect(at("import { avm1Exports, avm1SwfVersion, registerAvm1Scripts } from './avm1/index';")).toBe(at("import { startAvm1 } from '../avm1/registry';") + 1);
    expect(at('startAvm1(player, { swfVersion: avm1SwfVersion, exports: avm1Exports });')).toBe(at(MAIN_ANCHORS.afterPlayer) + 1);
    expect(at('startAvm1(player')).toBeLessThan(at('if (play) {'));
  });

  it('sets the file length with the scripts when it is known, and leaves the index as it was when it is not', () => {
    const withLength = renderAvm1Index([u], 8, [], 356);
    expect(withLength).toContain("import { registerAvm1Script, setAvm1FileLength } from '");
    expect(withLength).toContain('export function registerAvm1Scripts(): void {\n  setAvm1FileLength(356);');
    for (const bad of [undefined, 0, -1, 1.5, Number.NaN]) {
      const text = renderAvm1Index([u], 8, [], bad);
      expect(text).toBe(renderAvm1Index([u], 8, []));
      expect(text).not.toContain('setAvm1FileLength');
    }
  });

  it('writes the export table into the index as an exported constant, in the order given', () => {
    const text = renderAvm1Index([u], 8, [['Clip', 2], ['__proto__', 4], ['a"b', 3]]);
    expect(text).toContain([
      'export const avm1Exports: Record<string, number> = {',
      '  "Clip": 2,',
      '  ["__proto__"]: 4,',
      '  "a\\"b": 3,',
      '};',
    ].join('\n'));
    expect(renderAvm1Index([u], 8, [])).toContain('export const avm1Exports: Record<string, number> = {};');
    expect(renderAvm1Index([u], 8, [['Clip', 2]])).toBe(renderAvm1Index([u], 8, [['Clip', 2]]));
    // The literal gives the names as own properties, __proto__ included.
    const literal = /avm1Exports: Record<string, number> = (\{[\s\S]*?\});/.exec(text)?.[1] ?? '';
    const value = new Function(`return ${literal};`)() as Record<string, number>;
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(Object.entries(value)).toEqual([['Clip', 2], ['__proto__', 4], ['a"b', 3]]);
  });

  it('refuses to patch a main.ts without the anchor lines', () => {
    expect(() => patchMainForAvm1('console.log(1);\n')).toThrow(MainPatchError);
  });
});
