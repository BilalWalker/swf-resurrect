import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { chunksOf, isAvm1Unit } from '../../src/translate/typeCheckParallel';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
vi.setConfig({ testTimeout: 180_000 });

describe('typeCheckProjectParallel', () => {
  it('finds the same errors with the units split over workers as in one program', () => {
    const out = execFileSync(process.execPath, [join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs'), join(repoRoot, 'test', 'support', 'parallelGateDriver.ts')], { encoding: 'utf8', timeout: 170_000 });
    const { single, split, one } = JSON.parse(out) as Record<'single' | 'split' | 'one', { errors: Array<{ file: string; code: number }> }>;
    expect(single.errors.map((e) => `${e.file}:${e.code}`)).toEqual(['src/avm1/u2.ts:2322', 'src/avm1/u5.ts:2339', 'src/broken.ts:2322']);
    expect(split.errors).toEqual(single.errors);
    expect(one).toEqual(single);
  });

  it('takes the units as src/avm1/<id>.ts without the index, and cuts lists into nearly equal chunks', () => {
    expect(['src/avm1/a.ts', 'src/avm1/index.ts', 'src/avm1/x/b.ts', 'src/main.ts'].filter(isAvm1Unit)).toEqual(['src/avm1/a.ts']);
    expect(chunksOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2, 3], [4, 5]]);
    expect(chunksOf([1], 4)).toEqual([[1]]);
  });
});
