// FFDec escaped names (Core: no node:* import). FFDec prints a name that is not an ActionScript identifier, or that
// is a keyword, between section signs: `§class§`, `§[U§`, `§default finally§` (obfuscators rename classes, packages,
// fields and methods so). The same name is a package folder and file `§native while§/§default finally§.as`. None of
// it is TypeScript. Each escaped name is given one identifier, the same wherever it appears, so the code, the file
// paths and the linked class names keep matching.

const SECTION = '§';

/**
 * The identifier for the escaped name `inner` (the text between the section signs): `$` and then the name, with every
 * character other than an ASCII letter, digit, `_` or `$` written as `_x<hex code point>_`. The leading `$` keeps it
 * apart from every keyword and from the names that were not escaped (FFDec escapes only names that need it).
 */
export function mangleEscapedName(inner: string): string {
  let out = '$';
  for (const ch of inner) {
    const c = ch.codePointAt(0) as number;
    const plain = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
    out += plain ? ch : `_x${c.toString(16)}_`;
  }
  return out;
}

/** The inner text when `segment` is a whole escaped name (`§x§`, x not empty, no section sign in x), else null. */
export function escapedInner(segment: string): string | null {
  if (segment.length < 3 || !segment.startsWith(SECTION) || !segment.endsWith(SECTION)) return null;
  const inner = segment.slice(1, -1);
  return inner.includes(SECTION) ? null : inner;
}

/**
 * A script path (`a/§b c§/§d§.as`) as the class name in the scene (`a.b c.d`) and as the name the project uses
 * (`a.$b_x20_c.$d`). Null when no segment is escaped.
 */
export function escapedScriptClass(relPosix: string): { original: string; mangled: string } | null {
  if (!relPosix.endsWith('.as')) return null;
  const segments = relPosix.slice(0, -3).split('/');
  let any = false;
  const original: string[] = [];
  const mangled: string[] = [];
  for (const s of segments) {
    const inner = escapedInner(s);
    if (inner === null) {
      original.push(s);
      mangled.push(s);
    } else {
      any = true;
      original.push(inner);
      mangled.push(mangleEscapedName(inner));
    }
  }
  return any ? { original: original.join('.'), mangled: mangled.join('.') } : null;
}

/**
 * Walks ActionScript source text and calls `onName` for each escaped name in code (not in a string or a comment), with
 * its start offset, its end offset and its inner text. `§§push`, `§§pop` and the other `§§` forms (two signs together)
 * are not names and are passed over. A name ends at the next section sign on the same line.
 */
function eachEscapedName(src: string, onName: (start: number, end: number, inner: string) => void): void {
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      const e = src.indexOf('\n', i);
      i = e < 0 ? n : e;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      i = j + 1;
      continue;
    }
    if (c === SECTION) {
      if (src[i + 1] === SECTION) {
        i += 2;
        continue;
      }
      let j = i + 1;
      while (j < n && src[j] !== SECTION && src[j] !== '\n') j++;
      if (j < n && src[j] === SECTION && j > i + 1) {
        onName(i, j + 1, src.slice(i + 1, j));
        i = j + 1;
        continue;
      }
    }
    i++;
  }
}

/** The source with every escaped name in code replaced by its identifier (mangleEscapedName); lines keep their numbers. */
export function replaceEscapedNames(src: string): string {
  if (!src.includes(SECTION)) return src;
  let out = '';
  let last = 0;
  eachEscapedName(src, (start, end, inner) => {
    out += src.slice(last, start) + mangleEscapedName(inner);
    last = end;
  });
  return last === 0 ? src : out + src.slice(last);
}

/** The inner texts of the escaped names in code. */
export function escapedNamesIn(src: string): Set<string> {
  const names = new Set<string>();
  if (src.includes(SECTION)) eachEscapedName(src, (_s, _e, inner) => names.add(inner));
  return names;
}
