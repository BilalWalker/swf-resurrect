// User namespaces (Core, pure). No node:* imports, no regular expressions.
//
// Box2D and the Flex framework put members in namespaces of their own (`b2internal var m_world:b2World;`, read as
// `b2internal::m_world` or, after `use namespace b2internal;`, as `m_world`). The project has one scope per class, so
// the scanner reads such a member as public, and this pass removes the `ns::` qualifier of every namespace the file
// opens or declares members in. The qualifier holds no line break, so every line keeps its number.

import { tokenize } from './tokenizer';
import type { Token } from './tokenizer';

const MEMBER_WORDS: ReadonlySet<string> = new Set(['var', 'const', 'function', 'static', 'override', 'final']);
const NOT_NAMESPACES: ReadonlySet<string> = new Set([
  'public', 'private', 'protected', 'internal', 'static', 'override', 'final', 'dynamic', 'native',
  'var', 'const', 'function', 'class', 'interface', 'namespace', 'use', 'import', 'package', 'get', 'set', 'return',
  'new', 'else', 'case', 'typeof', 'delete', 'in', 'is', 'as', 'throw', 'default',
]);

const LEADING_MODIFIERS: ReadonlySet<string> = new Set(['override', 'static', 'final', 'native']);

function isP(t: Token | undefined, text: string): boolean {
  return t !== undefined && t.kind === 'punct' && t.text === text;
}

/** The user namespaces of a file: those it opens with `use namespace` and those that qualify a member declaration. */
export function userNamespaces(toks: readonly Token[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + 1 < toks.length; i++) {
    const t = toks[i];
    if (t.kind !== 'id') continue;
    const nx = toks[i + 1];
    if (t.text === 'use' && nx.kind === 'id' && nx.text === 'namespace' && toks[i + 2]?.kind === 'id') out.add(toks[i + 2].text);
    else if (!NOT_NAMESPACES.has(t.text) && nx.kind === 'id' && MEMBER_WORDS.has(nx.text) && !isP(toks[i - 1], '.')) {
      // `ns var x` / `ns function f`: an identifier right before a member word, at the start of a declaration.
      const prev = toks[i - 1];
      const starts = prev === undefined || isP(prev, ';') || isP(prev, '{') || isP(prev, '}') || isP(prev, ']');
      if (starts || (prev.kind === 'id' && LEADING_MODIFIERS.has(prev.text))) out.add(t.text);
    }
  }
  return out;
}

/** The source with `ns::` removed for each user namespace of the file. */
export function stripUserNamespaces(src: string): string {
  if (src.indexOf('::') < 0) return src;
  const toks = tokenize(src).filter((t) => t.kind !== 'comment');
  const names = userNamespaces(toks);
  if (names.size === 0) return src;
  let out = '';
  let last = 0;
  for (let i = 0; i + 2 < toks.length; i++) {
    const t = toks[i];
    if (t.kind !== 'id' || !names.has(t.text) || !isP(toks[i + 1], '::') || toks[i + 2].kind !== 'id') continue;
    out += src.slice(last, t.start);
    last = toks[i + 1].end;
  }
  return out + src.slice(last);
}
