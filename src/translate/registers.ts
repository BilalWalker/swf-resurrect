// Registers that are read and never declared (Core, pure). No node:* imports, no regular expressions.
//
// An obfuscator puts guards such as `if(!_loc2_) { ... }` into every function: the guard reads a local register that
// no instruction ever writes, so it is undefined and the guarded code always runs. FFDec prints the register by its
// usual name and declares nothing, because nothing stores to it, so the translated read has no binding ("_loc2_ is
// not defined"). This pass declares each such name at the top of its function as `var _locN_;` (undefined, as an
// unwritten register is), on the line of the opening brace so every other line keeps its number.

import type { Token } from './tokenizer';
import { tokenize } from './tokenizer';

/** `_loc` digits `_`: the name FFDec gives a local register. */
export function isRegisterName(s: string): boolean {
  if (s.length < 6 || !s.startsWith('_loc') || !s.endsWith('_')) return false;
  for (let i = 4; i < s.length - 1; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function isP(t: Token | undefined, text: string): boolean {
  return t !== undefined && t.kind === 'punct' && t.text === text;
}

/** Index of the token that closes the bracket opened at `open`, or -1. */
function closing(toks: readonly Token[], open: number): number {
  const o = toks[open].text;
  const c = o === '(' ? ')' : o === '{' ? '}' : ']';
  let depth = 0;
  for (let i = open; i < toks.length; i++) {
    if (toks[i].kind !== 'punct') continue;
    if (toks[i].text === o) depth++;
    else if (toks[i].text === c && --depth === 0) return i;
  }
  return -1;
}

interface Fn {
  params: Set<string>;
  open: number;
  close: number;
}

/** Every `function` with a body: its parameter names and the tokens of its braces. */
function functionsOf(toks: readonly Token[]): Fn[] {
  const out: Fn[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind !== 'id' || t.text !== 'function') continue;
    let p = i + 1;
    while (p < toks.length && toks[p].kind === 'comment') p++;
    // `function get name(`, `function name(` or `function(`.
    while (p < toks.length && toks[p].kind === 'id') p++;
    if (!isP(toks[p], '(')) continue;
    const pc = closing(toks, p);
    if (pc < 0) continue;
    const params = new Set<string>();
    for (let k = p + 1; k < pc; k++) {
      const prev = toks[k - 1];
      if (toks[k].kind === 'id' && (isP(prev, '(') || isP(prev, ',') || isP(prev, '...'))) params.add(toks[k].text);
    }
    // Skip a return type up to the body; an interface method has none.
    let b = pc + 1;
    while (b < toks.length && !isP(toks[b], '{') && !isP(toks[b], ';') && !isP(toks[b], '}')) b++;
    if (!isP(toks[b], '{')) continue;
    const close = closing(toks, b);
    if (close < 0) continue;
    out.push({ params, open: b, close });
  }
  return out;
}

/** The source with `var _locN_;` added after the `{` of each function that reads an undeclared register. */
export function declareUnwrittenRegisters(src: string): string {
  if (src.indexOf('_loc') < 0) return src;
  const toks = tokenize(src);
  const fns = functionsOf(toks);
  const inserts: Array<{ at: number; text: string }> = [];
  for (const f of fns) {
    // Tokens of nested function bodies belong to those functions.
    const nested = fns.filter((g) => g !== f && g.open > f.open && g.close < f.close);
    const inNested = (k: number): boolean => nested.some((g) => k >= g.open && k <= g.close);
    const used: string[] = [];
    const declared = new Set<string>(f.params);
    for (let k = f.open + 1; k < f.close; k++) {
      const t = toks[k];
      if (t.kind !== 'id' || !isRegisterName(t.text) || inNested(k)) continue;
      let q = k - 1;
      while (q > f.open && toks[q].kind === 'comment') q--;
      const prev = toks[q];
      if (isP(prev, '.')) continue;
      // A declaration whose statement holds a `§§` form (`var _loc5_ = §§pop()`) is not translated, so it declares nothing.
      if (prev.kind === 'id' && (prev.text === 'var' || prev.text === 'const')) {
        if (!statementHasStackForm(toks, k, f.close)) declared.add(t.text);
      }
      // `var a:int, _loc3_:int` declares the later names too.
      else if (isP(prev, ',') && declaresAfterComma(toks, f.open, q)) declared.add(t.text);
      else if (!used.includes(t.text)) used.push(t.text);
    }
    const missing = used.filter((n) => !declared.has(n)).sort();
    if (missing.length > 0) inserts.push({ at: toks[f.open].end, text: missing.map((n) => ` var ${n};`).join('') });
  }
  if (inserts.length === 0) return src;
  inserts.sort((a, b) => b.at - a.at);
  let out = src;
  for (const ins of inserts) out = out.slice(0, ins.at) + ins.text + out.slice(ins.at);
  return out;
}

/** True when the `,` at `comma` separates declarators of a `var` statement that starts after `from`. */
function declaresAfterComma(toks: readonly Token[], from: number, comma: number): boolean {
  let depth = 0;
  for (let k = comma - 1; k > from; k--) {
    const t = toks[k];
    if (t.kind === 'punct') {
      if (t.text === ')' || t.text === ']' || t.text === '}') depth++;
      else if (t.text === '(' || t.text === '[' || t.text === '{') {
        if (depth === 0) return false;
        depth--;
      } else if (t.text === ';' && depth === 0) return false;
    } else if (t.kind === 'id' && depth === 0 && (t.text === 'var' || t.text === 'const')) return true;
  }
  return false;
}

/** True when the statement from token `from` to its `;` (or `limit`) at depth 0 holds a `§§` form of FFDec. */
function statementHasStackForm(toks: readonly Token[], from: number, limit: number): boolean {
  let depth = 0;
  for (let k = from; k < limit; k++) {
    const t = toks[k];
    if (t.text.includes('§')) return true;
    if (t.kind !== 'punct') continue;
    if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
    else if (t.text === ')' || t.text === ']' || t.text === '}') {
      if (depth === 0) return false;
      depth--;
    } else if (t.text === ';' && depth === 0) return false;
  }
  return false;
}
