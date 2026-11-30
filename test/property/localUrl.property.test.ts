// The URL rule of the loading classes (template/runtime/localUrl.ts): whatever a game asks for, an accepted URL is a
// file under the project's files/ folder on the page's own origin.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolveLocalUrl, sideFileHref } from '../../template/runtime/localUrl';
import { fcConfig } from './config';

const PAGE = 'https://host.example/api/jobs/abc/app/';
const piece = fc.constantFrom(
  '..', '.', '', 'a', 'data', 'x.png', '%2e%2e', '%2F', '%5C', '%00', '%', '%zz', 'http:', 'https://evil.example', '//evil', 'C:', '\\', '?q=1', '#f',
  'javascript:x', 'é', '%C3%A9', ' ', '..%2f', 'files', '@evil.example',
);
const url = fc.oneof(fc.array(piece, { maxLength: 6 }).map((p) => p.join('/')), fc.array(piece, { maxLength: 4 }).map((p) => p.join('')), fc.string({ maxLength: 30 }));

describe('resolveLocalUrl properties', () => {
  it('an accepted URL fetches a file below files/ on the page origin, and nothing else', () => {
    fc.assert(
      fc.property(url, fc.constantFrom('', 'bin', 'a/b'), (u, base) => {
        const r = resolveLocalUrl(u, base);
        if (!r.ok) {
          expect(r.path).toBe('');
          return;
        }
        const segs = r.path.split('/');
        expect(segs.every((s) => s !== '' && s !== '.' && s !== '..' && !/[\u0000-\u001f\\/]/.test(s))).toBe(true);
        const target = new URL(sideFileHref(r.path), PAGE);
        expect(target.origin).toBe('https://host.example');
        expect(target.href.startsWith(`${PAGE}files/`)).toBe(true);
        expect(target.search).toBe('');
        expect(target.hash).toBe('');
      }),
      fcConfig,
    );
  });

  it('a URL with a scheme or starting with a slash is always refused', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9+.-]{0,8}$/), fc.string({ maxLength: 20 }), (scheme, rest) => {
        expect(resolveLocalUrl(`${scheme}:${rest}`).ok).toBe(false);
        expect(resolveLocalUrl(`/${rest}`).ok).toBe(false);
      }),
      fcConfig,
    );
  });
});
