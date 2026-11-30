// The strict zip reader (web/server/unzip.ts): round trips, hostile names and damaged bytes.
import { posix, win32 } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkSidePath } from '../../src/sidefiles/sidePaths';
import { extractEntry, readZip, ZipError } from '../../web/server/unzip';
import { buildZip } from '../../web/server/zip';
import { rawZip } from '../support/rawZip';
import { fcConfig } from './config';

const safeName = fc.stringMatching(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,8}[A-Za-z0-9_-]$/).filter((s) => !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s));
const safePath = fc.array(safeName, { minLength: 1, maxLength: 4 }).map((s) => s.join('/'));
const nastySeg = fc.constantFrom('..', '.', '', 'a', 'C:', '\\', '..\\x', 'con', 'b.', 'c ', '%2e%2e', 'x\0', '/', 'ok.txt', 'Ä');
const nastyPath = fc.array(nastySeg, { minLength: 1, maxLength: 5 }).map((s) => s.join('/'));
const mtime = new Date(2026, 0, 1);

describe('zip reader properties', () => {
  it('reads back every file the project writer writes, byte for byte', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.tuple(safePath, fc.uint8Array({ maxLength: 300 })), { maxLength: 6, selector: ([p]) => p.toLowerCase() }), (files) => {
        // A file and a folder of the same name cannot both exist on disk; leave such sets out.
        const names = files.map(([p]) => p.toLowerCase());
        fc.pre(!names.some((n) => names.some((m) => m.startsWith(`${n}/`))));
        const zip = buildZip(files.map(([name, data]) => ({ name, data, mtime })));
        const r = readZip(zip);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.entries.map((e) => e.path)).toEqual(files.map(([p]) => p));
        r.entries.forEach((e, i) => expect(Buffer.from(extractEntry(zip, e)).equals(Buffer.from(files[i][1]))).toBe(true));
      }),
      fcConfig,
    );
  });

  it('an accepted entry name is a plain relative path that stays inside the root on posix and Windows', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(nastyPath, safePath), { minLength: 1, maxLength: 4 }), (names) => {
        const r = readZip(rawZip(names.map((name) => ({ name, data: 'x' }))));
        if (!r.ok) return;
        for (const e of r.entries) {
          const c = checkSidePath(e.path);
          expect(c.ok).toBe(true);
          if (!c.ok) continue;
          for (const [p, root] of [[posix, '/r'], [win32, 'C:\\r']] as const) {
            expect(p.resolve(root, ...c.segments).startsWith(root + p.sep)).toBe(true);
          }
        }
      }),
      fcConfig,
    );
  });

  it('damaged bytes never throw anything but a refusal, and never extract more than the declared size', () => {
    const base = buildZip([
      { name: 'main.swf', data: new Uint8Array(64).fill(7), mtime },
      { name: 'data/t.txt', data: new TextEncoder().encode('some text '.repeat(30)), mtime },
    ]);
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.nat(base.length - 1), fc.integer({ min: 0, max: 255 })), { minLength: 1, maxLength: 4 }), fc.nat(base.length), (flips, cut) => {
        const bytes = base.slice(0, Math.max(cut, base.length - 200));
        for (const [i, v] of flips) if (i < bytes.length) bytes[i] = v;
        let r: ReturnType<typeof readZip>;
        expect(() => (r = readZip(bytes))).not.toThrow();
        r = readZip(bytes);
        if (!r.ok) return;
        for (const e of r.entries) {
          try {
            expect(extractEntry(bytes, e).length).toBe(e.size);
          } catch (err) {
            expect(err).toBeInstanceOf(ZipError);
          }
        }
      }),
      fcConfig,
    );
  });
});
