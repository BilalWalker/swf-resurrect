import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { FFDEC_JVM_OPTIONS, ffdecJvmOptions, spawnFfdec } from '../../src/unpack/spawnFfdec';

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

  it('adds -Xmx only for a valid SWF_RESURRECT_FFDEC_HEAP', () => {
    expect(ffdecJvmOptions({})).toEqual(['-Xss64m']);
    expect(ffdecJvmOptions({ SWF_RESURRECT_FFDEC_HEAP: '1500m' })).toEqual(['-Xss64m', '-Xmx1500m']);
    expect(ffdecJvmOptions({ SWF_RESURRECT_FFDEC_HEAP: '2g' })).toEqual(['-Xss64m', '-Xmx2g']);
    for (const bad of ['', '0m', '1500', 'lots', '1500m; rm -rf /', '-1g']) {
      expect(ffdecJvmOptions({ SWF_RESURRECT_FFDEC_HEAP: bad })).toEqual(['-Xss64m']);
    }
  });
});
