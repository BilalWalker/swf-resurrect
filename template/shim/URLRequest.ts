import { registerClassName } from './classNames';

/** `flash.net.URLRequestMethod`. */
export const URLRequestMethod = { GET: 'GET', POST: 'POST' } as const;

/**
 * `flash.net.URLRequest`: the request a loader reads. Only `url` and `method` are used (localUrl.ts decides where a URL
 * may go); `data`, `contentType` and `requestHeaders` are kept for the game and sent nowhere. `url` starts as '' (Flash
 * starts it at null; '' keeps string code working, ours).
 */
export class URLRequest {
  url = '';
  method: string = URLRequestMethod.GET;
  data: any = null;
  contentType = 'application/x-www-form-urlencoded';
  requestHeaders: any[] = [];

  constructor(url: string | null = null) {
    if (url !== null) this.url = url;
  }
}

registerClassName(URLRequest, 'URLRequest');
