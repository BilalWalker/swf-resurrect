// Side files (--side-files, src/sidefiles/): path rules, the folder walk, the copy and the pipeline wiring.
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectSideFiles, copySideFiles } from '../../src/sidefiles/collectSideFiles';
import { checkSidePath, looksLikeSwf, planSideFiles } from '../../src/sidefiles/sidePaths';
import { parseArgs, main } from '../../src/pipeline/cli';
import { runPipeline } from '../../src/pipeline/pipeline';
import type { PipelineArgs, PipelineStages } from '../../src/pipeline/pipeline';
import { buildSwf, TAG, tag } from '../support/hostileSwf';

describe('checkSidePath', () => {
  it('accepts nested plain names', () => {
    expect(checkSidePath('data/level1.xml')).toEqual({ ok: true, segments: ['data', 'level1.xml'] });
    expect(checkSidePath('a b/ünï-çødé_1.png').ok).toBe(true);
  });
  it.each([
    ['', 'empty path'],
    ['../x', 'empty, . or .. segment'],
    ['a/../../x', 'empty, . or .. segment'],
    ['./x', 'empty, . or .. segment'],
    ['a//b', 'empty, . or .. segment'],
    ['a/', 'empty, . or .. segment'],
    ['/etc/passwd', 'absolute path'],
    ['C:/x', 'colon in path (drive letter or stream)'],
    ['x.txt:stream', 'colon in path (drive letter or stream)'],
    ['a\\b', 'backslash in path'],
    ['a\0b', 'NUL in path'],
    ['a\nb', 'control character in path'],
    ['a?b', 'character not allowed in a file name'],
    ['dir./x', 'segment ends in a dot or a space'],
    ['x ', 'segment ends in a dot or a space'],
    ['CON', 'reserved device name'],
    ['data/nul.txt', 'reserved device name'],
    ['Com1.log', 'reserved device name'],
  ])('refuses %j (%s)', (path, reason) => {
    expect(checkSidePath(path)).toEqual({ ok: false, reason });
  });
  it('refuses over-long and over-deep paths', () => {
    expect(checkSidePath('a'.repeat(241)).ok).toBe(false);
    expect(checkSidePath(Array(17).fill('a').join('/')).ok).toBe(false);
    expect(checkSidePath(Array(16).fill('a').join('/')).ok).toBe(true);
  });
  it('knows a SWF by its first bytes', () => {
    expect(looksLikeSwf([0x46, 0x57, 0x53, 10])).toBe(true);
    expect(looksLikeSwf([0x43, 0x57, 0x53, 9])).toBe(true);
    expect(looksLikeSwf([0x46, 0x57, 0x53, 0])).toBe(false);
    expect(looksLikeSwf([0x89, 0x50, 0x4e, 0x47])).toBe(false);
    expect(looksLikeSwf([0x46, 0x57])).toBe(false);
  });
});

describe('planSideFiles', () => {
  const f = (path: string, size = 1, isSwf = false) => ({ path, kind: 'file' as const, size, isSwf });
  it('copies files, sets child SWFs apart, skips the main SWF and folders', () => {
    const r = planSideFiles([f('b.txt', 2), { path: 'd', kind: 'directory', size: 0, isSwf: false }, f('d/level.swf', 9, true), { ...f('main.swf', 5, true), isMain: true }, f('a.png', 3)]);
    expect(r).toEqual({ ok: true, plan: { copy: [{ path: 'a.png', size: 3 }, { path: 'b.txt', size: 2 }], childSwfs: ['d/level.swf'], totalBytes: 5 } });
  });
  it('refuses a link, a device, a duplicate in another case, a file-folder clash and each limit', () => {
    expect(planSideFiles([{ path: 'x', kind: 'symlink', size: 0, isSwf: false }])).toMatchObject({ ok: false, path: 'x' });
    expect(planSideFiles([{ path: 'x', kind: 'other', size: 0, isSwf: false }])).toMatchObject({ ok: false });
    expect(planSideFiles([f('A.txt'), f('a.txt')])).toMatchObject({ ok: false, reason: 'duplicate name (letter case ignored)' });
    expect(planSideFiles([f('a'), f('a/b')])).toMatchObject({ ok: false, reason: 'a file and a folder have the same name' });
    const limits = { maxFiles: 2, maxFileBytes: 10, maxTotalBytes: 15 };
    expect(planSideFiles([f('a'), f('b'), f('c')], limits)).toMatchObject({ ok: false, reason: 'more than 2 files' });
    expect(planSideFiles([f('a', 11)], limits)).toMatchObject({ ok: false, reason: 'file larger than 10 bytes' });
    expect(planSideFiles([f('a', 8), f('b', 8)], limits)).toMatchObject({ ok: false, reason: 'files larger than 15 bytes in all' });
    expect(planSideFiles([f('a', 8), f('b', 7)], limits).ok).toBe(true);
    expect(planSideFiles([f('a', -1)])).toMatchObject({ ok: false, reason: 'bad size' });
  });
});

describe('collect and copy', () => {
  let tmp: string;
  beforeEach(async () => { tmp = await mkdtemp(join(tmpdir(), 'side-')); });
  afterEach(async () => { await rm(tmp, { recursive: true, force: true }); });

  const swf = buildSwf({ tags: [tag(TAG.DoABC, [1, 2, 3])] });
  async function folder(): Promise<string> {
    const root = join(tmp, 'game');
    await mkdir(join(root, 'data', 'img'), { recursive: true });
    await writeFile(join(root, 'main.swf'), swf);
    await writeFile(join(root, 'data', 'level1.txt'), 'hello');
    await writeFile(join(root, 'data', 'img', 'a.png'), Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2]));
    await writeFile(join(root, 'data', 'child.swf'), swf);
    await writeFile(join(root, 'notes.swf'), 'not really a swf');
    return root;
  }

  it('lists a folder, skips the main SWF, sets child SWFs apart by content, and copies the rest under public/files', async () => {
    const root = await folder();
    const r = await collectSideFiles(root, join(root, 'main.swf'));
    expect(r).toEqual({
      ok: true,
      plan: {
        copy: [{ path: 'data/img/a.png', size: 6 }, { path: 'data/level1.txt', size: 5 }, { path: 'notes.swf', size: 16 }],
        childSwfs: ['data/child.swf'],
        totalBytes: 27,
      },
    });
    if (!r.ok) return;
    const out = join(tmp, 'out');
    const written: string[] = [];
    expect(await copySideFiles({ root, plan: r.plan }, out, (p) => written.push(p))).toEqual([
      'public/files/data/img/a.png', 'public/files/data/level1.txt', 'public/files/notes.swf',
    ]);
    expect(written).toHaveLength(3);
    expect(await readFile(join(out, 'public', 'files', 'data', 'level1.txt'), 'utf8')).toBe('hello');
  });

  it('refuses a folder that holds a link or a junction, and never follows it', async () => {
    const root = await folder();
    const outside = join(tmp, 'outside');
    await mkdir(outside);
    await writeFile(join(outside, 'secret.txt'), 'x');
    await symlink(outside, join(root, 'data', 'link'), 'junction');
    const r = await collectSideFiles(root, join(root, 'main.swf'));
    expect(r).toEqual({ ok: false, reason: 'symbolic link (not followed)', path: 'data/link' });
  });

  it('fails the copy when a file changed size after the listing', async () => {
    const root = await folder();
    const r = await collectSideFiles(root, join(root, 'main.swf'));
    if (!r.ok) throw new Error('plan');
    await writeFile(join(root, 'data', 'level1.txt'), 'hello, longer now');
    await expect(copySideFiles({ root, plan: r.plan }, join(tmp, 'out'))).rejects.toThrow(/changed size/);
  });

  it('the copy re-checks every path, so a hand-made plan cannot leave the project', async () => {
    const root = await folder();
    await expect(copySideFiles({ root, plan: { copy: [{ path: '../x', size: 1 }], childSwfs: [], totalBytes: 1 } }, join(tmp, 'out'))).rejects.toThrow(/refused/);
  });

  it('the CLI takes --side-files and refuses a bad folder as a usage error', async () => {
    const p = parseArgs(['a.swf', 'out', '--side-files', 'dir']);
    expect(p.ok && p.options.sideFilesDir).toBe('dir');
    expect(parseArgs(['a.swf', 'out', '--side-files', '']).ok).toBe(false);
    const root = await folder();
    await symlink(join(tmp), join(root, 'up'), 'junction');
    const errs: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((s: string) => { errs.push(String(s)); return true; }) as typeof process.stderr.write;
    try {
      expect(await main([join(root, 'main.swf'), join(tmp, 'out'), '--side-files', root])).toBe(2);
      expect(await main([join(root, 'main.swf'), join(tmp, 'out'), '--side-files', join(tmp, 'missing')])).toBe(2);
    } finally {
      process.stderr.write = write;
    }
    expect(errs.join('')).toContain('error [pipeline]: side files refused: symbolic link (not followed) (up)');
    expect(errs.join('')).toContain('side-files directory not found');
  });
});

describe('side files in the pipeline', () => {
  let tmp: string;
  beforeEach(async () => { tmp = await mkdtemp(join(tmpdir(), 'side-pipe-')); });
  afterEach(async () => { await rm(tmp, { recursive: true, force: true }); });
  const tc = (className: string) => ({ className, fileName: `${className}.ts`, text: '', diagnostics: [], spans: [], extendsName: null, extendsQualified: null, importRecords: [] });
  const stages = (failGate = false): PipelineStages => ({
    async unpack() { return {} as never; },
    async convert() {
      return {
        stagingDir: '', scenePath: '', shapePaths: [], imagePaths: [],
        scene: { formatVersion: 2, stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 24 }, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]] } } },
        unsupported: [], stats: { svgWritten: 0, morphSkipped: 0, declaredShapes: 0, placementsDropped: 0 },
      } as never;
    },
    async translate() { return { classes: [tc('A')], skippedScripts: [] }; },
    async emit(_a, o) {
      await mkdir(o.outputDir, { recursive: true });
      return { outputDir: o.outputDir, files: [], omissions: [], loose: [], classPaths: [], gate: null };
    },
    async typeCheck() { if (failGate) throw new Error('boom'); return { errors: [] } as never; },
  });

  it('copies the files after Emit, reports child SWFs as gaps, and removes the copies after a failure', async () => {
    const root = join(tmp, 'game');
    await mkdir(join(root, 'levels'), { recursive: true });
    const swf = buildSwf({ tags: [tag(TAG.DoABC, [1, 2, 3])] });
    await writeFile(join(root, 'main.swf'), swf);
    await writeFile(join(root, 'levels', 'one.txt'), 'L1');
    await writeFile(join(root, 'levels', 'two.swf'), swf);
    const plan = await collectSideFiles(root, join(root, 'main.swf'));
    if (!plan.ok) throw new Error(plan.reason);
    const args = (out: string): PipelineArgs => ({
      swfPath: join(root, 'main.swf'), outputDir: out, force: false, keepWork: false, ffdecJarPath: 'jar',
      templateDir: 't', handwrittenDir: null, handwrittenClasses: [], cwd: tmp, homeDir: tmp, sideFiles: { root, plan: plan.plan },
    });
    const lines: string[] = [];
    expect(await runPipeline(args(join(tmp, 'out')), stages(), { out: (s) => lines.push(s), err: () => undefined })).toBe(0);
    expect(await readFile(join(tmp, 'out', 'public', 'files', 'levels', 'one.txt'), 'utf8')).toBe('L1');
    expect(lines.join('')).toContain('[side-files] ok (1 copied, 1 child SWFs not converted)');
    const o = JSON.parse(await readFile(join(tmp, 'out', 'outcome.json'), 'utf8'));
    expect(o.outcome).toBe('converted-with-gaps');
    expect(o.gaps).toEqual([{ kind: 'child-swf', count: 1, examples: ['levels/two.swf'] }]);
    const u = JSON.parse(await readFile(join(tmp, 'out', 'unsupported-features.json'), 'utf8'));
    expect(u.entries).toContainEqual(expect.objectContaining({ kind: 'child-swf', tag: 'levels/two.swf' }));

    expect(await runPipeline(args(join(tmp, 'out2')), stages(true), { out: () => undefined, err: () => undefined })).toBe(1);
    await expect(readFile(join(tmp, 'out2', 'public', 'files', 'levels', 'one.txt'))).rejects.toThrow();
  });
});
