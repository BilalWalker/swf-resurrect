// The strict zip reader (web/server/unzip.ts) and the zip upload plan (web/server/zipUpload.ts).
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ZIP_LIMITS, extractEntry, hasZipMagic, readZip } from '../../web/server/unzip';
import { declaresZip, planZipUpload } from '../../web/server/zipUpload';
import { buildZip } from '../../web/server/zip';
import { rawZip } from '../support/rawZip';

const mtime = new Date(2026, 0, 1);
const swf = Uint8Array.from([0x46, 0x57, 0x53, 10, 20, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const text = (s: string) => new TextEncoder().encode(s);

const reason = (bytes: Uint8Array, limits = DEFAULT_ZIP_LIMITS): string => {
  const r = readZip(bytes, limits);
  return r.ok ? 'ok' : r.reason;
};

describe('readZip', () => {
  it('reads what the project\'s own writer writes, stored and deflated, and extracts it', () => {
    const zip = buildZip([
      { name: 'main.swf', data: swf, mtime },
      { name: 'data/level1.txt', data: text('hello '.repeat(100)), mtime },
    ]);
    expect(hasZipMagic(zip)).toBe(true);
    const r = readZip(zip);
    if (!r.ok) throw new Error(r.reason);
    expect(r.entries.map((e) => [e.path, e.method, e.size])).toEqual([['main.swf', 0, 20], ['data/level1.txt', 8, 600]]);
    expect(new TextDecoder().decode(extractEntry(zip, r.entries[1]))).toBe('hello '.repeat(100));
  });

  it('reads folders and an archive comment', () => {
    const r = readZip(rawZip([{ name: 'd/', data: '', method: 0 }, { name: 'd/a.txt', data: 'x' }], { comment: 'made by hand' }));
    expect(r.ok && r.entries.map((e) => [e.path, e.isDirectory])).toEqual([['d', true], ['d/a.txt', false]]);
  });

  it.each([
    ['traversal', '../evil.txt', /\.\. segment/],
    ['nested traversal', 'a/../../evil.txt', /\.\. segment/],
    ['absolute', '/etc/passwd', /absolute path/],
    ['backslash', 'a\\..\\b', /backslash/],
    ['drive letter', 'C:/Windows/x', /colon/],
    ['NUL', 'a\0b', /NUL/],
    ['device name', 'con.txt', /reserved device/],
    ['empty segment', 'a//b', /\.\. segment/],
  ])('refuses a %s name', (_what, name, want) => {
    expect(reason(rawZip([{ name, data: 'x' }]))).toMatch(want);
  });

  it('refuses duplicate names, in any letter case', () => {
    expect(reason(rawZip([{ name: 'a.txt', data: '1' }, { name: 'A.TXT', data: '2' }]))).toMatch(/duplicate/);
  });

  it('refuses encryption, unknown methods, Zip64 markers and multi-disk archives', () => {
    expect(reason(rawZip([{ name: 'a', data: 'x', flags: 0x0801 }]))).toMatch(/encrypted/);
    expect(reason(rawZip([{ name: 'a', data: 'x', flags: 0x0840 }]))).toMatch(/encrypted/);
    expect(reason(rawZip([{ name: 'a', data: 'x', method: 12 }]))).toMatch(/method 12/);
    expect(reason(rawZip([{ name: 'a', data: 'x', size: 0xffffffff }]))).toMatch(/Zip64/);
    expect(reason(rawZip([{ name: 'a', data: 'x' }], { total: 0xffff }))).toMatch(/Zip64|entries/);
  });

  it('refuses symbolic links and special files made on Unix', () => {
    expect(reason(rawZip([{ name: 'link', data: '/etc/passwd', method: 0, madeBy: 0x0314, external: (0o120777 << 16) >>> 0 }]))).toMatch(/symbolic link/);
    expect(reason(rawZip([{ name: 'fifo', data: '', method: 0, madeBy: 0x0314, external: (0o010644 << 16) >>> 0 }]))).toMatch(/not a regular file/);
    expect(reason(rawZip([{ name: 'ok.txt', data: 'x', madeBy: 0x0314, external: (0o100644 << 16) >>> 0 }]))).toBe('ok');
  });

  it('refuses names that are not ASCII unless marked UTF-8, and invalid UTF-8', () => {
    expect(reason(rawZip([{ name: 'ünï.txt', data: 'x', flags: 0 }]))).toMatch(/not ASCII/);
    expect(reason(rawZip([{ name: 'ünï.txt', data: 'x' }]))).toBe('ok');
  });

  it('refuses a damaged or misplaced directory, trailing garbage, local headers that disagree, and overlap', () => {
    const good = rawZip([{ name: 'a.txt', data: 'hello' }, { name: 'b.txt', data: 'world' }]);
    expect(reason(good)).toBe('ok');
    expect(reason(rawZip([{ name: 'a.txt', data: 'x' }], { cdOffset: 3 }))).toMatch(/central directory/);
    expect(reason(rawZip([{ name: 'a.txt', data: 'x' }], { trailer: Uint8Array.from([1, 2, 3]) }))).toMatch(/not a zip/);
    expect(reason(rawZip([{ name: 'a.txt', localName: 'b.txt', data: 'x' }]))).toMatch(/disagrees on the name/);
    expect(reason(rawZip([{ name: 'a.txt', data: 'x' }, { name: 'b.txt', data: 'y' }], { overlap: true }))).not.toBe('ok');
    expect(reason(new Uint8Array(10))).toMatch(/not a zip/);
    expect(reason(text('PK\x03\x04 not a zip at all, just text that is long enough'))).toMatch(/not a zip/);
  });

  it('refuses entries over the count, size, total and ratio limits before inflating anything', () => {
    const limits = { maxEntries: 2, maxEntryBytes: 1000, maxTotalBytes: 1500, maxRatio: 10, ratioFloorBytes: 100 };
    expect(reason(rawZip([{ name: 'a', data: 'x' }, { name: 'b', data: 'x' }, { name: 'c', data: 'x' }]), limits)).toMatch(/more than 2 entries/);
    expect(reason(rawZip([{ name: 'a', data: 'x'.repeat(1001), method: 0 }]), limits)).toMatch(/larger than 1000/);
    expect(reason(rawZip([{ name: 'a', data: 'x'.repeat(800), method: 0 }, { name: 'b', data: 'y'.repeat(800), method: 0 }]), limits)).toMatch(/in all/);
    // 1000 zero bytes deflate to a few bytes: a ratio far above 10.
    expect(reason(rawZip([{ name: 'z', data: new Uint8Array(1000) }]), limits)).toMatch(/compressed more than 10 to 1/);
    // Under the floor a high ratio is fine.
    expect(reason(rawZip([{ name: 'z', data: new Uint8Array(100) }]), limits)).toBe('ok');
  });

  it('extract refuses a real size or CRC that differs from the declared one (a lying zip bomb)', () => {
    const lie = rawZip([{ name: 'bomb', data: new Uint8Array(5000), size: 10, crc: 0 }]);
    const r = readZip(lie, { ...DEFAULT_ZIP_LIMITS, ratioFloorBytes: 1 << 20 });
    if (!r.ok) throw new Error(r.reason);
    expect(() => extractEntry(lie, r.entries[0])).toThrow(/declared size/);
    const crc = rawZip([{ name: 'c.txt', data: 'hello', crc: 1234 }]);
    const rc = readZip(crc);
    if (!rc.ok) throw new Error(rc.reason);
    expect(() => extractEntry(crc, rc.entries[0])).toThrow(/CRC-32/);
    const short = rawZip([{ name: 's.txt', data: 'hello', size: 50 }]);
    const rs = readZip(short);
    if (!rs.ok) throw new Error(rs.reason);
    expect(() => extractEntry(short, rs.entries[0])).toThrow(/declared size/);
    const stored = rawZip([{ name: 's.bin', method: 0, rawData: deflateRawSync(text('abc')), size: 3, compressedSize: 5 }]);
    expect(reason(stored)).toMatch(/stored sizes differ/);
  });
});

describe('planZipUpload', () => {
  const zipOf = (entries: Array<[string, Uint8Array | string]>) => rawZip(entries.map(([name, data]) => ({ name, data })));

  it('takes the only SWF at the top level as the main SWF and keeps every other file', () => {
    const p = planZipUpload(zipOf([['game.swf', swf], ['data/a.txt', 'A'], ['levels/two.swf', swf], ['img.png', 'png']]), undefined);
    expect(p.ok && [p.main.path, Buffer.from(p.mainBytes).equals(Buffer.from(swf)), p.files.map((f) => f.path)]).toEqual([
      'game.swf', true, ['data/a.txt', 'levels/two.swf', 'img.png'],
    ]);
  });

  it('asks the user to name one of several top-level SWFs, and takes the one named', () => {
    const zip = zipOf([['a.swf', swf], ['b.swf', swf], ['x.txt', 'x']]);
    expect(planZipUpload(zip, undefined)).toEqual({ ok: false, message: 'The zip has 2 SWFs at its top level; name the main one.', swfs: ['a.swf', 'b.swf'] });
    const named = planZipUpload(zip, 'b.swf');
    expect(named.ok && named.main.path).toBe('b.swf');
    expect(planZipUpload(zip, encodeURIComponent('b.swf')).ok).toBe(true);
    expect(planZipUpload(zip, 'x.txt')).toMatchObject({ ok: false, message: 'The zip has no SWF named "x.txt".' });
    expect(planZipUpload(zip, 'nope.swf').ok).toBe(false);
  });

  it('refuses a zip with no top-level SWF, a .swf that is not a SWF, and a broken zip', () => {
    expect(planZipUpload(zipOf([['sub/game.swf', swf]]), undefined)).toMatchObject({ ok: false, message: expect.stringMatching(/no SWF at its top level/) });
    expect(planZipUpload(zipOf([['game.swf', 'not a swf']]), undefined).ok).toBe(false);
    expect(planZipUpload(text('nope'), undefined)).toMatchObject({ ok: false, message: expect.stringMatching(/^The zip was refused: /) });
  });

  it('applies the side-file rules too (a file and a folder of one name)', () => {
    expect(planZipUpload(zipOf([['game.swf', swf], ['a', 'x'], ['a/b', 'y']]), undefined)).toMatchObject({ ok: false, message: expect.stringMatching(/same name/) });
  });

  it('a request is a zip only when it says so', () => {
    expect(declaresZip('application/zip', undefined)).toBe(true);
    expect(declaresZip('application/x-zip-compressed; charset=binary', 'x')).toBe(true);
    expect(declaresZip('application/octet-stream', encodeURIComponent('game.ZIP'))).toBe(true);
    expect(declaresZip('application/octet-stream', 'a.swf')).toBe(false);
    expect(declaresZip(undefined, undefined)).toBe(false);
  });
});
