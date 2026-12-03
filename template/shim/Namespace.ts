import { registerClassName } from './classNames';

/**
 * The AS3 top-level Namespace: a prefix and a URI. Here it is a value only: a script builds one, reads `prefix` and
 * `uri`, and turns it into its URI as a string. It does not qualify names (`ns::name` is not translated).
 *
 * new Namespace()            prefix "", uri ""
 * new Namespace(uri)         the URI; prefix is undefined, or "" when the URI is ""
 * new Namespace(namespace)   a copy
 * new Namespace(prefix, uri) both
 * The rules follow the AS3 documentation; neither read in Ruffle nor measured.
 */
export class Namespace {
  readonly prefix: string | undefined;
  readonly uri: string;
  constructor(...args: unknown[]) {
    if (args.length === 0) {
      this.prefix = '';
      this.uri = '';
    } else if (args.length === 1) {
      const from = args[0];
      if (from instanceof Namespace) {
        this.prefix = from.prefix;
        this.uri = from.uri;
      } else {
        this.uri = String(from);
        this.prefix = this.uri === '' ? '' : undefined;
      }
    } else {
      const uri = args[1];
      this.uri = uri instanceof Namespace ? uri.uri : String(uri);
      const prefix = args[0];
      this.prefix = prefix === undefined || prefix === null ? undefined : String(prefix);
    }
  }
  toString(): string {
    return this.uri;
  }
  valueOf(): string {
    return this.uri;
  }
}
registerClassName(Namespace, 'Namespace');
