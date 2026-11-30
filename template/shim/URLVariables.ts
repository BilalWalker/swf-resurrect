import { registerClassName } from './classNames';

function decodePart(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/**
 * `flash.net.URLVariables`: name/value pairs of a URL-encoded string, as dynamic properties. `decode` reads
 * `a=1&b=two`; a pair without `=` throws Error #2101 as Flash documents; a name given twice becomes an array of its
 * values. `+` is read as a space and bad percent-encoding is kept as written. Neither read in Ruffle nor measured: the
 * documentation's behaviour, chosen by us where it is silent.
 */
export class URLVariables {
  [name: string]: any;

  constructor(source: string | null = null) {
    if (source !== null) this.decode(source);
  }

  decode(source: string): void {
    for (const pair of String(source).split('&')) {
      if (pair === '') continue;
      const at = pair.indexOf('=');
      if (at < 0) throw new Error('Error #2101: The String passed to URLVariables.decode() must be a URL-encoded query string containing name/value pairs.');
      const name = decodePart(pair.slice(0, at));
      const value = decodePart(pair.slice(at + 1));
      const own = Object.prototype.hasOwnProperty.call(this, name);
      const have: unknown = own ? this[name] : undefined;
      // defineProperty, so a pair named __proto__ is a plain property and never the prototype setter.
      const set = (v: unknown): void => void Object.defineProperty(this, name, { value: v, writable: true, enumerable: true, configurable: true });
      if (!own) set(value);
      else if (Array.isArray(have)) have.push(value);
      else set([have, value]);
    }
  }

  toString(): string {
    const out: string[] = [];
    for (const name of Object.keys(this)) {
      const v: unknown = this[name];
      for (const one of Array.isArray(v) ? v : [v]) out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(one))}`);
    }
    return out.join('&');
  }
}

registerClassName(URLVariables, 'URLVariables');
