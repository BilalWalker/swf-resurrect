/**
 * Where a URL that the game asks for (URLLoader, Loader) is looked up: only among the project's own side files, which
 * the converter copied to `public/files/` (served at `files/` next to `index.html`). Pure: no fetch, no DOM.
 *
 * Accepted: a relative URL. It resolves against the folder of the main SWF inside the side files (`base`, '' for the
 * top), `.` and `..` segments are applied, the query and the fragment are dropped (a static file has none), and each
 * segment is percent-decoded. Refused, so nothing ever leaves the project: a URL with a scheme (`http:`, `https:`,
 * `data:`, `file:`, `javascript:`, a drive letter), a protocol-relative or root-relative URL (`//host`, `/path`), a
 * backslash, a `..` that climbs above the side files, a segment that decodes to a slash, a backslash, a NUL or another
 * control character, bad percent-encoding, and an empty result or one that names a folder. Ours, not Flash's: Flash
 * would load from another host after a policy check; a converted project never does.
 */

/** The URL prefix of the side files, relative to the page. */
export const SIDE_FILES_URL_PREFIX = 'files/';

/** `path` is '' and `reason` says why when `ok` is false. One flat shape: the emitted project has no strictNullChecks, so a union would not narrow. */
export interface LocalUrl {
  ok: boolean;
  path: string;
  reason: string;
}

const refuse = (reason: string): LocalUrl => ({ ok: false, path: '', reason });

const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

export function resolveLocalUrl(url: unknown, base = ''): LocalUrl {
  if (typeof url !== 'string' || url === '') return refuse('empty URL');
  if (SCHEME.test(url)) return refuse('another host or scheme');
  if (url.startsWith('/')) return refuse('an absolute path outside the project');
  if (url.includes('\\')) return refuse('a backslash in the URL');
  let rest = url;
  const hash = rest.indexOf('#');
  if (hash >= 0) rest = rest.slice(0, hash);
  const query = rest.indexOf('?');
  if (query >= 0) rest = rest.slice(0, query);
  if (rest === '') return refuse('empty URL');
  const out = base === '' ? [] : base.split('/').filter((s) => s !== '');
  const parts = rest.split('/');
  for (let i = 0; i < parts.length; i++) {
    let seg: string;
    try {
      seg = decodeURIComponent(parts[i]);
    } catch {
      return refuse('bad percent-encoding');
    }
    if (/[\u0000-\u001f\u007f/\\]/.test(seg)) return refuse('a segment with a slash, backslash or control character');
    if (seg === '' || seg === '.') {
      if (i === parts.length - 1) return refuse('the URL names a folder, not a file');
      continue;
    }
    if (seg === '..') {
      if (out.length === 0) return refuse('outside the project');
      out.pop();
      if (i === parts.length - 1) return refuse('the URL names a folder, not a file');
      continue;
    }
    out.push(seg);
  }
  if (out.length === 0) return refuse('empty URL');
  return { ok: true, path: out.join('/'), reason: '' };
}

/** The page-relative URL of a resolved side-file path, each segment percent-encoded. */
export function sideFileHref(path: string): string {
  return SIDE_FILES_URL_PREFIX + path.split('/').map(encodeURIComponent).join('/');
}
