import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { FFDEC_JVM_OPTIONS, spawnFfdec } from '../../src/unpack/spawnFfdec';

const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

describe('FFDec JVM options', () => {
  it('starts java with a 64 MiB thread stack before -jar', async () => {
    expect(FFDEC_JVM_OPTIONS).toEqual(['-Xss64m']);
    const dir = await mkdtemp(join(tmpdir(), 'swf-fake-java-'));
    dirs.push(dir);
    const fake = join(dir, 'java');
    await writeFile(fake, '#!/bin/sh\necho "$@"\n');
    await chmod(fake, 0o755);
    const out = await spawnFfdec({ javaCommand: fake, jarPath: 'ffdec.jar', args: ['-help'], timeoutMs: 10_000 });
    expect(out.stdout.trim()).toBe('-Xss64m -jar ffdec.jar -help');
  });
});
