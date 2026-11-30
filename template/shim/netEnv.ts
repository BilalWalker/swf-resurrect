// How the loading classes reach the project's side files. The default uses the page's fetch and createImageBitmap;
// tests and other hosts replace it with setNetEnv. Every request first goes through resolveLocalUrl
// (runtime/localUrl.ts): a URL that leaves the project is never fetched.
import { resolveLocalUrl, sideFileHref } from '../runtime/localUrl';
import { namedLimit } from './errorSink';

/** `bytes` is null and `message` says why when `ok` is false (a flat shape: the emitted project has no strictNullChecks). */
export interface FetchedFile {
  ok: boolean;
  bytes: Uint8Array | null;
  message: string;
}

export interface DecodedImage {
  /** Whatever the render backend draws (an ImageBitmap in the browser). */
  source: unknown;
  width: number;
  height: number;
}

export interface NetEnv {
  /** Fetches one side file by its checked path below `files/`. Never rejects. */
  fetchFile(path: string): Promise<FetchedFile>;
  /** Decodes PNG, JPEG or GIF bytes; rejects when they are not an image. */
  decodeImage(bytes: Uint8Array, mimeType: string): Promise<DecodedImage>;
}

const browserEnv: NetEnv = {
  async fetchFile(path) {
    if (typeof fetch !== 'function' || typeof document === 'undefined') return { ok: false, bytes: null, message: 'no page to load from' };
    // Same base as the page, no cookies, and a redirect is an error: a redirect could lead to another host.
    const url = new URL(sideFileHref(path), document.baseURI);
    try {
      const res = await fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-cache' });
      if (!res.ok) return { ok: false, bytes: null, message: `HTTP ${res.status}` };
      return { ok: true, bytes: new Uint8Array(await res.arrayBuffer()), message: '' };
    } catch (err) {
      return { ok: false, bytes: null, message: err instanceof Error ? err.message : String(err) };
    }
  },
  async decodeImage(bytes, mimeType) {
    const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: mimeType }));
    return { source: bitmap, width: bitmap.width, height: bitmap.height };
  },
};

let env: NetEnv = browserEnv;

/** Replaces how files are fetched and images decoded; null restores the page's own. */
export function setNetEnv(next: NetEnv | null): void {
  env = next ?? browserEnv;
}

export function netEnv(): NetEnv {
  return env;
}

/** What one request ended in. `path` is the side-file path for a URL that was allowed. */
export type RequestResult =
  | { kind: 'refused'; url: string; reason: string }
  | { kind: 'not-sent'; url: string; reason: string }
  | { kind: 'failed'; url: string; path: string; message: string }
  | { kind: 'loaded'; url: string; path: string; bytes: Uint8Array };

/**
 * Runs one request of a loader. A URL that leaves the project is refused and recorded (`url-refused:<url>`), a POST
 * is not sent (a static project has no server; `url-post-not-sent`), and a file that is missing records
 * `url-not-found:<path>`. All three are Named_Limits, so the run's report names them.
 */
export async function runRequest(request: { url: string; method: string } | null): Promise<RequestResult> {
  const url = request === null ? '' : String(request.url ?? '');
  const where = resolveLocalUrl(url);
  if (!where.ok) {
    namedLimit(`url-refused:${url.slice(0, 160)}`, `a load of ${url.slice(0, 160)} was refused: ${where.reason}; a converted project loads only its own files`);
    return { kind: 'refused', url, reason: where.reason };
  }
  if (String(request?.method ?? 'GET').toUpperCase() === 'POST') {
    namedLimit('url-post-not-sent', `a POST to ${url.slice(0, 160)} was not sent: a converted project has no server`);
    return { kind: 'not-sent', url, reason: 'a POST needs a server' };
  }
  const got = await env.fetchFile(where.path);
  if (!got.ok || got.bytes === null) {
    namedLimit(`url-not-found:${where.path}`, `${where.path} could not be loaded (${got.message}); is it among the side files?`);
    return { kind: 'failed', url, path: where.path, message: got.message };
  }
  return { kind: 'loaded', url, path: where.path, bytes: got.bytes };
}
