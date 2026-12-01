// factsRefusal: the Facts stage of a command line's input, with main's own argument parsing and limits; and main run
// inside another program (no signal handlers, given io, stages and cwd) for such a refusal.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FACTS_ONLY_STAGES, factsRefusal, main } from '../../src/pipeline/cli';
import { TAG, buildSwf, cut, tag } from '../support/hostileSwf';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cli-facts-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function file(name: string, bytes: Uint8Array): Promise<string> {
  const p = join(root, name);
  await writeFile(p, bytes);
  return p;
}

const valid = (): Uint8Array => buildSwf({ tags: [tag(TAG.FileAttributes, [8, 0, 0, 0])] });

describe('factsRefusal', () => {
  it('gives the reason code of a file the Facts refuse, and null for one they accept', async () => {
    const out = join(root, 'out');
    expect(await factsRefusal([await file('cut.swf', cut(valid(), 12)), out], {})).toBe('damaged');
    expect(await factsRefusal([await file('text.swf', new TextEncoder().encode('plain text, not a movie')), out], {})).toBe('not-swf');
    expect(await factsRefusal([await file('ok.swf', valid()), out], {})).toBeNull();
  });

  it('applies the size limit of the command line and of the environment, as main does', async () => {
    const big = await file('big.swf', buildSwf({ tags: [tag(TAG.DoAction, new Array(2 * 1024 * 1024).fill(0), true)] }));
    expect(await factsRefusal([big, join(root, 'out'), '--max-size', '1'], {})).toBe('too-large');
    expect(await factsRefusal([big, join(root, 'out')], { SWF_RESURRECT_MAX_SIZE_MIB: '1' })).toBe('too-large');
    expect(await factsRefusal([big, join(root, 'out')], {})).toBeNull();
  });

  it('decides nothing for a command line or a file it cannot read', async () => {
    expect(await factsRefusal(['only-one-argument'], {})).toBeNull();
    expect(await factsRefusal([join(root, 'missing.swf'), join(root, 'out')], {})).toBeNull();
    expect(await factsRefusal([await file('cut2.swf', cut(valid(), 12)), join(root, 'out'), '--run-limit', 'x'], {})).toBeNull();
  });
});

describe('main inside another program', () => {
  it('writes the refusal through the given io, with FACTS_ONLY_STAGES never reached', async () => {
    const swf = await file('cut.swf', cut(valid(), 12));
    const lines: string[] = [];
    const code = await main([swf, join(root, 'out'), '--force'], { io: { out: (s) => void lines.push(s), err: (s) => void lines.push(s) }, stages: FACTS_ONLY_STAGES, cwd: root, signals: false });
    expect(code).toBe(3);
    expect(JSON.parse(await readFile(join(root, 'out', 'outcome.json'), 'utf8'))).toMatchObject({ outcome: 'refused', reasonCode: 'damaged' });
    expect(lines.join('')).toContain('error [unpack]: ');
  });

  it('ends failed, never converted, if a stage is reached', async () => {
    const swf = await file('ok.swf', valid());
    const code = await main([swf, join(root, 'out'), '--force'], { io: { out: () => undefined, err: () => undefined }, stages: FACTS_ONLY_STAGES, cwd: root, signals: false });
    expect(code).toBe(1);
    expect(JSON.parse(await readFile(join(root, 'out', 'outcome.json'), 'utf8'))).toMatchObject({ outcome: 'failed' });
  });
});
