// Side-file path rules (src/sidefiles/sidePaths.ts): an accepted path never leaves the root, on Windows or posix.
import { posix, win32 } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkSidePath, planSideFiles } from '../../src/sidefiles/sidePaths';
import type { SideEntry } from '../../src/sidefiles/sidePaths';
import { fcConfig } from './config';

const ROOTS = [
  { p: posix, root: '/srv/job/public/files' },
  { p: win32, root: 'D:\\runs\\job\\public\\files' },
];

/** Segments chosen to break out: traversal, drive letters, separators, devices, trailing dots, encodings, controls. */
const nasty = fc.constantFrom(
  '..', '.', '', 'a', 'B', 'C:', 'c:\\x', '\\', '\\\\host\\share', '/etc', 'con', 'NUL.txt', 'com1', 'a.', 'a ', ' ', '%2e%2e',
  '..\\..', 'x\0y', 'x\ny', '\u202e', 'é', 'data', 'img.png', '~', '$', 'a:b', '*', '?', 'lpt9.log', '.hidden', '...',
);
const nastyPath = fc.array(nasty, { minLength: 1, maxLength: 6 }).chain((segs) =>
  fc.constantFrom('/', '\\', '//').map((sep) => segs.join(sep)),
);
const safeName = fc.stringMatching(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,11}[A-Za-z0-9_-]$/).filter((s) => !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s));

function inside(segments: string[]): boolean {
  return ROOTS.every(({ p, root }) => {
    const full = p.resolve(root, ...segments);
    return full.startsWith(root + p.sep) && p.relative(root, full).split(p.sep).every((s) => s !== '..');
  });
}

describe('side-file path rules', () => {
  it('an accepted path resolves inside the root on posix and on Windows, segment for segment', () => {
    fc.assert(
      fc.property(fc.oneof(nastyPath, fc.string({ maxLength: 40 }), fc.string({ unit: 'binary', maxLength: 20 })), (path) => {
        const r = checkSidePath(path);
        if (!r.ok) return;
        expect(r.segments.join('/')).toBe(path);
        expect(inside(r.segments)).toBe(true);
        expect(path).not.toMatch(/[\\:\0]/);
        expect(r.segments.some((s) => s === '..' || s === '.' || s === '')).toBe(false);
      }),
      fcConfig,
    );
  });

  it('every path of plain names up to the depth limit is accepted', () => {
    fc.assert(
      fc.property(fc.array(safeName, { minLength: 1, maxLength: 8 }), (segs) => {
        const r = checkSidePath(segs.join('/'));
        expect(r.ok).toBe(true);
      }),
      fcConfig,
    );
  });

  it('a path with a traversal, absolute or drive part anywhere is refused', () => {
    fc.assert(
      fc.property(
        fc.array(safeName, { maxLength: 3 }),
        fc.constantFrom('..', '/abs', 'C:', 'x\\y', 'a/./b', 'a//b', 'nul', 'x\0', 'D:/z'),
        fc.array(safeName, { maxLength: 3 }),
        (before, bad, after) => {
          const path = [...before, bad, ...after].join('/');
          expect(checkSidePath(path).ok).toBe(false);
        },
      ),
      fcConfig,
    );
  });

  it('a plan never copies a path the rules refuse, and keeps within the limits', () => {
    const entry: fc.Arbitrary<SideEntry> = fc.record({
      path: fc.oneof(nastyPath, fc.array(safeName, { minLength: 1, maxLength: 3 }).map((s) => s.join('/'))),
      kind: fc.constantFrom<'file' | 'directory' | 'symlink' | 'other'>('file', 'file', 'file', 'directory', 'symlink', 'other'),
      size: fc.integer({ min: 0, max: 5000 }),
      isSwf: fc.boolean(),
    });
    const limits = { maxFiles: 5, maxFileBytes: 4000, maxTotalBytes: 9000 };
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 10 }), (entries) => {
        const r = planSideFiles(entries, limits);
        if (!r.ok) return;
        expect(entries.some((e) => e.kind === 'symlink' || e.kind === 'other')).toBe(false);
        for (const c of r.plan.copy) {
          expect(checkSidePath(c.path).ok).toBe(true);
          expect(c.size).toBeLessThanOrEqual(limits.maxFileBytes);
        }
        expect(r.plan.copy.length + r.plan.childSwfs.length).toBeLessThanOrEqual(limits.maxFiles);
        expect(r.plan.totalBytes).toBeLessThanOrEqual(limits.maxTotalBytes);
        const keys = [...r.plan.copy.map((c) => c.path), ...r.plan.childSwfs].map((p) => p.toLowerCase());
        expect(new Set(keys).size).toBe(keys.length);
      }),
      fcConfig,
    );
  });
});
