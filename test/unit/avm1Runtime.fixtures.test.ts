// Every AVM1 runtime fixture carries a valid PROVENANCE.md whose SHA-256 is the committed test.swf's.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { licencePointers, validateProvenance } from '../support/provenance';
import { FIXTURES } from '../support/avm1RuntimeHarness';

const root = join(FIXTURES, '..', '..', '..');

describe('AVM1 runtime fixtures', () => {
  for (const name of readdirSync(FIXTURES).sort()) {
    it(`${name} has the upstream files, a valid PROVENANCE.md and the right SHA-256`, () => {
      const dir = join(FIXTURES, name);
      for (const f of ['test.swf', 'output.txt', 'test.toml', 'scene.json', 'units.ts', 'PROVENANCE.md']) {
        expect(existsSync(join(dir, f)), `${name}/${f}`).toBe(true);
      }
      const note = readFileSync(join(dir, 'PROVENANCE.md'), 'utf8');
      expect(validateProvenance(note, { clickSample: false })).toEqual([]);
      for (const p of licencePointers(note)) expect(existsSync(join(root, p)), p).toBe(true);
      const sha = createHash('sha256').update(readFileSync(join(dir, 'test.swf'))).digest('hex');
      expect(note).toContain(sha);
      expect(note).toContain('6cc7a26a97b3ee7652f2d82653d88f36031e713a');
    });
  }
});
