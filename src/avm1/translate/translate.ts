// translateAvm1Unit (contract point 2): one AS1/2 script unit -> the body of one TypeScript function with the
// signature `(self: Avm1Object, s: Avm1Scope, rt: Avm1Runtime) => void`; for kind 'class' the body defines the
// class on `_global`. Pure, deterministic, no file access. A construct that cannot be carried over is a named
// problem and the unit is not translated; nothing is dropped silently.
import type { Avm1Problem, Avm1ScriptUnit, Avm1TranslateResult } from '../types';
import type { Stmt } from './ast';
import { Emitter, indentLines } from './emit';
import { Avm1ParseError, parseClassFile, parseEventScript, parseProgram } from './parse';

export interface Avm1TranslateOptions {
  swfVersion: number;
  /**
   * The AS2 classes of the file, by full name (`a.b.C`). FFDec prints a cast (CastOp) as a call, `C(value)`; a call
   * with one argument whose callee is exactly one of these names is translated as the cast.
   */
  classNames?: ReadonlySet<string>;
}

function byLine(a: Avm1Problem, b: Avm1Problem): number {
  return a.line - b.line || (a.construct < b.construct ? -1 : a.construct > b.construct ? 1 : 0);
}

/** Top-level statements per chunk of a long script (see chunked). */
export const CHUNK_STATEMENTS = 100;

/**
 * A very long top-level script is split into arrow functions of CHUNK_STATEMENTS statements each, called in
 * order: TypeScript stops its control flow analysis on one huge function body (TS2563), and it analyses an
 * immediately invoked arrow as part of the outer body, so each part is named first and called after. Top-level
 * code has no locals (a top-level var lives on the clip), so the split changes nothing, unless a top-level return
 * or a label is present; then the script is left whole.
 */
function chunked(lines: string[], body: readonly Stmt[]): string[] {
  if (lines.length <= CHUNK_STATEMENTS || body.some((s) => s.type === 'Return' || s.type === 'Labeled')) return lines;
  const parts: string[] = [];
  const calls: string[] = [];
  for (let i = 0; i < lines.length; i += CHUNK_STATEMENTS) {
    const name = `$part${i / CHUNK_STATEMENTS + 1}`;
    const part = lines.slice(i, i + CHUNK_STATEMENTS).map((l) => indentLines(l, '  '));
    parts.push(`const ${name} = (): void => {\n${part.join('\n')}\n};`);
    calls.push(`${name}();`);
  }
  return [...parts, ...calls];
}

/**
 * FFDec writes a script it could not decompile as one throw of a placeholder error (getproperty, init_array_invalid:
 * `throw new flash.errors.IllegalOperationError("Not decompiled due to error")`; new_method_wrap: `throw new Error("Not
 * decompiled due to timeout")`). That text is not the script, so the unit is not translated.
 */
const NOT_DECOMPILED = /\bthrow\s+new\s+[\w.]+\(\s*"(Not decompiled due to [^"]*)"\s*\)/;

export function translateAvm1Unit(unit: Avm1ScriptUnit, opts: Avm1TranslateOptions): Avm1TranslateResult {
  const placeholder = NOT_DECOMPILED.exec(unit.source);
  if (placeholder !== null) {
    const line = unit.source.slice(0, placeholder.index).split('\n').length;
    return { ok: false, problems: [{ construct: 'ffdec-not-decompiled', line, text: `FFDec could not decompile this script (${placeholder[1]})` }] };
  }
  const em = new Emitter(opts.classNames);
  let lines: string[];
  try {
    if (unit.kind === 'class') {
      const file = parseClassFile(unit.source);
      if (unit.className !== null && file.decl.name !== unit.className) {
        return { ok: false, problems: [{ construct: 'class-name', line: file.decl.line, text: `the file defines ${file.decl.name}, expected ${unit.className}` }] };
      }
      lines = em.classBody(file);
    } else {
      // Event scripts start with their on(...) or onClipEvent(...) header; a DefineButton (version 1) script has none.
      const evented = (unit.kind === 'button' || unit.kind === 'clipEvent') && /^\s*(on|onClipEvent)\s*\(/.test(unit.source.replace(/^﻿/, ''));
      const body = evented ? parseEventScript(unit.source) : parseProgram(unit.source);
      lines = chunked(em.stmts(em.topCtx(), body), body);
    }
  } catch (err) {
    if (err instanceof Avm1ParseError) return { ok: false, problems: [{ construct: err.construct, line: err.line, text: err.text }] };
    throw err;
  }
  if (opts.swfVersion < 7) em.limit('swf-version', 1, `SWF version ${opts.swfVersion}: names are case-insensitive and conversions follow the version; the translation relies on the runtime for both`);
  if (em.shared.problems.length > 0) return { ok: false, problems: [...em.shared.problems].sort(byLine) };
  return { ok: true, code: lines.join('\n'), limits: [...em.shared.limits].sort(byLine) };
}
