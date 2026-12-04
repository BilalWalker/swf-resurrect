// Expression and type rewriting (design 1.4, 1.5). Pure: no node:* imports, no
// regular expressions, no Date, no Math.random, no localeCompare.
//
// `createRewriter` returns the `Rewriter` that emitTs.ts calls for every expression
// and type annotation. It copies the source text between tokens unchanged and edits
// only the token patterns listed in the design. `createImportLines` writes the
// generated import lines. The helpers at the bottom (`visitRanges`,
// `collectOwnMethods`, `findValueReferencedMethods`) are reused by task 8.1.

import { canonicalClassPath, relativeSpecifier, shimSpecifier } from '../convert/qualifiedName';
import type { QualifiedName } from '../convert/qualifiedName';
import type { ImportDecl, ImportPlan } from './importPlan';
import { childBodies, extraRanges, splitAngleTokens } from './scanner';
import type { ClassNode, InterfaceNode, Node, TokRange } from './scanner';
import { tokenize } from './tokenizer';
import type { Token } from './tokenizer';
import type { MemberContext, RewriteContext, RewriteResult, Rewriter, TokenSlice } from './emitTs';
import { isReference, resolveIdentifier } from './implicitThis';
import { chainEnd, emittedMemberName, instanceFieldType, instanceStartValue, instanceValueClass, instanceValueType, isPlainDictionaryClass, lookupInstance, staticFieldType } from './memberTables';
import { coerceToDeclared } from './intCoerce';
import { moduleSafeName } from './moduleReserved';
import type { MemberKindFound, MemberTables } from './memberTables';
import type { Diagnostic, ImportRecord } from './types';

export interface RewriteOptions {
  /** AS3-visible names the Shim exports. */
  shimNames: ReadonlySet<string>;
  /** Import plan of this file: dotted chains are rewritten to their binding. */
  plan: ImportPlan;
  /** Member tables of every class with a source plus the Shim (Requirement 22). */
  tables: MemberTables;
  /** Qualified_Name of the file's class. */
  self: QualifiedName;
  /** Receives every class a resolution wants imported (inherited statics); used by the dry pass. */
  onImportTarget?: (target: QualifiedName) => void;
  /**
   * Receives every instance method of a translated class (own or of a translated superclass) that an
   * expression uses as a value, once per use, in source order (Requirement 22.13); used by the dry pass.
   */
  onMethodValue?: (className: string, name: string, inFieldInit: boolean) => void;
  /**
   * Classes whose value uses are read through `getDefinitionByName` (the import-cycle cut, Requirement 37.3).
   * Their import line is dropped or made type-only by the caller.
   */
  cutTargets?: ReadonlySet<QualifiedName>;
  /**
   * The binding of each Shim class the file names with its Flash package (`flash.utils.Timer`), by simple name: the
   * name itself, or `Shim_Name` when a class of the program holds the name in this file (see flashClassSegment).
   */
  flashBindings?: ReadonlyMap<string, string>;
}

/**
 * The class segment of a chain that starts at `flash`: the first segment after it that starts with a capital
 * (`flash.events.TimerEvent.TIMER` gives the index of `TimerEvent`), else the last one. `segs` are the identifiers of
 * the chain, `flash` first.
 */
export function flashClassSegment(segs: readonly string[]): number {
  for (let k = 1; k < segs.length; k++) if (/^[A-Z]/.test(segs[k])) return k;
  return segs.length - 1;
}

/** The binding of `flash.pkg.Name` written as a type, or null: the chain function of rewriteType for such a name. */
function flashTypeBinding(options: RewriteOptions, text: string): string | null {
  if (!text.startsWith('flash.')) return null;
  const segs = text.split('.');
  if (flashClassSegment(segs) !== segs.length - 1) return null;
  const name = segs[segs.length - 1];
  return options.shimNames.has(name) ? (options.flashBindings?.get(name) ?? name) : null;
}

/** A value use of an imported class in an expression (Requirement 37.2): `cuttable` inside a method body or an instance field initialiser. */
export interface ClassUse {
  target: QualifiedName;
  cuttable: boolean;
}

/** Right-hand sides of `is` / `instanceof` that JS `instanceof` gets wrong. */
const PRIMITIVE_IS_TYPES: ReadonlySet<string> = new Set([
  'int', 'uint', 'Number', 'String', 'Boolean', 'Object', 'Array',
]);

/** Classes whose `new` gives a primitive in AS3 (see newPrimitive). */
const NEW_PRIMITIVE_TYPES: ReadonlySet<string> = new Set(['Number', 'Boolean', 'String', 'int', 'uint']);

/** Types `x as T` stays a plain TS cast for: primitives and the types instanceof cannot test the AS3 way. */
const AS_CAST_ONLY_TYPES: ReadonlySet<string> = new Set([
  ...PRIMITIVE_IS_TYPES, 'Class', 'Function', 'Vector', '*', 'XML', 'XMLList',
]);

/** The static constants of int and uint. */
const INT_CONSTANTS: Readonly<Record<string, string>> = {
  'int.MAX_VALUE': '2147483647',
  'int.MIN_VALUE': '(-2147483648)',
  'uint.MAX_VALUE': '4294967295',
  'uint.MIN_VALUE': '0',
};

/** Class names whose call form converts a value (or builds one) instead of casting it; never rewritten as a cast. */
const CONVERSION_NAMES: ReadonlySet<string> = new Set([
  'int', 'uint', 'Number', 'String', 'Boolean', 'Object', 'Array', 'XML', 'XMLList', 'Date', 'RegExp', 'Function', 'Class', 'Vector', 'Namespace', 'QName',
]);

/** Depth-0 tokens that end the left operand of `is`: operators that bind looser than a relational one. */
const OPERAND_STOPS: ReadonlySet<string> = new Set([
  '&&', '||', '?', ':', ',', '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=', '&&=', '||=',
  '==', '!=', '===', '!==', '&', '|', '^', '<', '>', '<=', '>=', ';',
]);
/** Namespaces that name the default one in `x.public::name` (translate D11). */
const ACCESS_NAMESPACES: ReadonlySet<string> = new Set(['public', 'internal', 'protected', 'private']);

/** XML and XMLList public method names (translate D11): a child of such a name is read through `$child`. */
const XML_METHOD_NAMES: ReadonlySet<string> = new Set([
  'addNamespace', 'appendChild', 'attribute', 'attributes', 'child', 'childIndex', 'children', 'comments', 'contains',
  'copy', 'descendants', 'elements', 'hasComplexContent', 'hasSimpleContent', 'inScopeNamespaces', 'insertChildAfter',
  'insertChildBefore', 'length', 'localName', 'name', 'namespace', 'namespaceDeclarations', 'nodeKind', 'normalize',
  'parent', 'prependChild', 'processingInstructions', 'removeNamespace', 'replace', 'setChildren', 'setLocalName',
  'setName', 'setNamespace', 'text', 'toString', 'toXMLString', 'valueOf',
]);

const ASSIGN_OPS: ReadonlySet<string> = new Set([
  '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=',
]);
const OPERAND_STOP_WORDS: ReadonlySet<string> = new Set(['return', 'throw', 'case', 'in', 'is', 'as', 'instanceof', 'else']);

/** Depth-0 operators that bind looser than `|` (they force `((X) | 0)`). */
const LOOSE_OPERATORS: ReadonlySet<string> = new Set([
  '||', '&&', '?', ',', '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=',
  '&&=', '||=',
]);

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function countNewlines(s: string): number {
  let n = 0;
  for (let k = 0; k < s.length; k++) if (s.charCodeAt(k) === 10) n++;
  return n;
}

/** Offset after the `{…}` that starts at `from`, strings inside skipped (as the tokenizer reads it). */
function xmlBraceEnd(src: string, from: number): number {
  let depth = 0;
  for (let k = from; k < src.length; k++) {
    const c = src[k];
    if (c === '"' || c === "'") {
      const q = src.indexOf(c, k + 1);
      if (q < 0) break;
      k = q;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return k + 1;
  }
  throw new ExprError('E4X literal with an unclosed "{"');
}

/**
 * The literal text between its `{…}` expressions, and those expressions with their offsets. Quoted attribute
 * values, comments, CDATA sections and processing instructions are text (E4X reads no `{…}` in them).
 */
export function splitXmlLiteral(src: string): { parts: string[]; exprs: Array<{ text: string; offset: number }> } {
  const parts: string[] = [];
  const exprs: Array<{ text: string; offset: number }> = [];
  let from = 0;
  let inTag = false;
  let k = 0;
  const skipTo = (close: string): void => {
    const q = src.indexOf(close, k);
    k = q < 0 ? src.length : q + close.length;
  };
  while (k < src.length) {
    const c = src[k];
    if (!inTag && src.startsWith('<!--', k)) skipTo('-->');
    else if (!inTag && src.startsWith('<![CDATA[', k)) skipTo(']]>');
    else if (!inTag && src.startsWith('<?', k)) skipTo('?>');
    else if (c === '<') {
      inTag = true;
      k++;
    } else if (c === '>' && inTag) {
      inTag = false;
      k++;
    } else if (inTag && (c === '"' || c === "'")) {
      k++;
      skipTo(c);
    } else if (c === '{') {
      const end = xmlBraceEnd(src, k);
      parts.push(src.slice(from, k));
      exprs.push({ text: src.slice(k + 1, end - 1), offset: k + 1 });
      from = end;
      k = end;
    } else k++;
  }
  parts.push(src.slice(from));
  return { parts, exprs };
}

/** Significant tokens of a slice, with `>>`/`>>>` split inside `.<...>`. */
function sigTokens(slice: TokenSlice): Token[] {
  return splitAngleTokens(slice.tokens.slice(slice.from, slice.to)).filter((t) => t.kind !== 'comment');
}

// ---------------------------------------------------------------------------
// Public API

/**
 * Build the Rewriter for one file. `nodes` are the scanner's nodes for the same
 * file; they supply the own-method names used for `this.` qualification.
 */
export function createRewriter(nodes: readonly Node[], options: RewriteOptions): Rewriter {
  const declared = new Set<string>();
  visitClasses(nodes, (c) => declared.add(c.name));
  const classNames = new Set<string>([...declared, ...options.shimNames, ...options.plan.bindingOfBare.keys()]);
  for (const p of options.plan.imports) classNames.add(p.binding);
  const bindingOfTarget = new Map<QualifiedName, string>();
  for (const p of options.plan.imports) bindingOfTarget.set(p.target, p.binding);
  const targetOfBinding = new Map<string, QualifiedName>();
  for (const p of options.plan.imports) targetOfBinding.set(p.binding, p.target);
  // Bare names written as another binding: an imported module-reserved name (`yield` -> `yield$`), and the file's own
  // package-level function of such a name, which emitTs declares as `yield$` (moduleReserved.ts).
  const bareRename = new Map<string, { text: string; target: QualifiedName | null }>();
  for (const [name, target] of options.plan.bindingOfBare) {
    const binding = bindingOfTarget.get(target);
    if (binding !== undefined && binding !== name) bareRename.set(name, { text: binding, target });
  }
  for (const name of packageFunctionNames(nodes)) {
    if (moduleSafeName(name) !== name) bareRename.set(name, { text: moduleSafeName(name), target: null });
  }
  const env: ExprEnv = {
    options, classNames, bindingOf: (q) => bindingOfTarget.get(q) ?? null, targetOfBinding,
    cut: options.cutTargets ?? EMPTY_SET,
    usesDictionary: declaresDictionary(nodes),
    bareRename,
  };
  // Forced imports and class uses in source order; the statement rollback of emitTs truncates it (design 21.8).
  const log: Array<{ forced: QualifiedName } | { use: ClassUse }> = [];
  return {
    forcedMark: () => log.length,
    forcedRollback: (n: number) => {
      log.length = Math.min(log.length, n);
    },
    forcedTargets: () => log.flatMap((e) => ('forced' in e ? [e.forced] : [])),
    classUses: () => log.flatMap((e) => ('use' in e ? [e.use] : [])),
    isPlainDictionaryClass(name: string): boolean {
      const tables = options.tables;
      const local = selfKey(options.self, name);
      const target =
        targetOfBinding.get(name) ??
        options.plan.bindingOfBare.get(name) ??
        (tables.classes.has(name) ? name : tables.classes.has(local) ? local : null);
      return target !== null && isPlainDictionaryClass(tables, target);
    },
    preSuperField(className: string, name: string): 'own' | 'inherited' | null {
      // Requirement 18.6 as amended, real-games D42: a field of a translated class known to the tables, not an
      // accessor. `name` is the emitted name; a renamed private (`f$Cls`) is looked up as `f`.
      const self = selfKey(options.self, className);
      const look = (n: string) => lookupInstance(options.tables, self, n);
      let found = look(name);
      if (found === null && name.includes('$')) found = look(name.slice(0, name.indexOf('$')));
      if (found === null || (found.kind !== 'field' && found.kind !== 'constant')) return null;
      if (found.rule === 'own-instance') return 'own';
      return found.rule === 'translated-super' ? 'inherited' : null;
    },
    inheritedStartValue(className: string, name: string): string | null {
      // Owner decision 19: what an inherited field holds before the base class's constructor has run.
      const self = selfKey(options.self, className);
      return instanceStartValue(options.tables, self, name) ?? (name.includes('$') ? instanceStartValue(options.tables, self, name.slice(0, name.indexOf('$'))) : null);
    },
    isDictionary(slice: TokenSlice, ctx: RewriteContext): boolean {
      const toks = sigTokens(slice);
      if (toks.length === 0) return false;
      return new ExprRewriter(slice.source, toks, env, ctx.locals ?? EMPTY_SET, ctx.member ?? null, ctx.localTypes ?? EMPTY_MAP).wholeDictionary();
    },
    isUntyped(slice: TokenSlice, ctx: RewriteContext): boolean {
      const toks = sigTokens(slice);
      if (toks.length === 0) return false;
      return new ExprRewriter(slice.source, toks, env, ctx.locals ?? EMPTY_SET, ctx.member ?? null, ctx.localTypes ?? EMPTY_MAP).wholeUntyped();
    },
    expression(slice: TokenSlice, ctx: RewriteContext): RewriteResult {
      const toks = sigTokens(slice);
      if (toks.length === 0) return { text: '' };
      const rw = new ExprRewriter(slice.source, toks, env, ctx.locals ?? EMPTY_SET, ctx.member ?? null, ctx.localTypes ?? EMPTY_MAP);
      rw.functionExpr = ctx.functionExpr ?? null;
      try {
        const text = rw.run();
        for (const target of rw.importTargets) {
          log.push({ forced: target });
          options.onImportTarget?.(target);
        }
        for (const use of rw.classUses) log.push({ use });
        if (ctx.member !== undefined && options.onMethodValue !== undefined) {
          for (const name of rw.methodValues) options.onMethodValue(ctx.member.className, name, ctx.member.fieldInit === true);
        }
        return rw.diags.length > 0 ? { text, diagnostics: rw.diags } : { text };
      } catch (e) {
        if (e instanceof ExprError) return { text: '', unsupported: e.reason };
        throw e;
      }
    },
    type(slice: TokenSlice | null, ctx: RewriteContext): RewriteResult {
      return rewriteType(slice, ctx, (text) => options.plan.bindingOfChain.get(text) ?? flashTypeBinding(options, text));
    },
    fieldDefault(slice: TokenSlice | null): string | null {
      if (slice === null) return null;
      const toks = sigTokens(slice);
      if (toks.length !== 1 || toks[0].kind !== 'id') return null;
      switch (toks[0].text) {
        case 'int':
        case 'uint':
          return '0';
        case 'Number':
          return 'NaN';
        case 'Boolean':
          return 'false';
        default:
          return null;
      }
    },
  };
}

/** What a file names: the input of `planFileImports` (design 14.3, step 2). */
export interface FileReferences {
  declared: Set<string>;
  imports: ImportDecl[];
  bare: Map<string, number>;
  chains: Array<{ text: string; qn: QualifiedName; line: number }>;
  /** Simple names of the classes written with their Flash package (`flash.utils.Timer`), with the first line. */
  flashNames: Map<string, number>;
}

/**
 * Collects the declared class names, the import declarations, the bare identifiers
 * (not preceded by `.`, plus `implements` names) and the dotted chains that equal a
 * known Qualified_Name. The first identifier of a matched chain is not a bare name.
 */
export function collectReferences(
  tokens: readonly Token[], nodes: readonly Node[], known: ReadonlySet<QualifiedName>,
): FileReferences {
  const declared = new Set<string>();
  const imports: ImportDecl[] = [];
  const bare = new Map<string, number>();
  const chains: FileReferences['chains'] = [];
  const flashNames = new Map<string, number>();
  const addBare = (name: string, line: number): void => {
    const prev = bare.get(name);
    if (prev === undefined || line < prev) bare.set(name, line);
  };
  const walkImports = (list: readonly Node[], inPackage: boolean): void => {
    for (const n of list) {
      if (n.kind === 'package') walkImports(n.body, true);
      else if (n.kind === 'import') imports.push({ path: n.path, wildcard: n.wildcard, inPackage });
    }
  };
  walkImports(nodes, false);
  const addNamed = (names: readonly string[], line: number): void => {
    for (const n of names) {
      if (n.indexOf('.') >= 0) {
        if (known.has(n)) chains.push({ text: n, qn: n, line });
        else addBare(n.slice(0, n.indexOf('.')), line);
      } else {
        addBare(n, line);
      }
    }
  };
  visitClasses(nodes, (c) => {
    declared.add(c.name);
    addNamed(c.implementsNames, c.startLine);
  });
  visitInterfaces(nodes, (i) => {
    declared.add(i.name);
    addNamed(i.extendsNames, i.startLine);
  });
  visitRanges(nodes, (r) => {
    const sig: Token[] = [];
    for (let i = r.from; i < r.to; i++) if (tokens[i].kind !== 'comment') sig.push(tokens[i]);
    let i = 0;
    while (i < sig.length) {
      const t = sig[i];
      const prev = sig[i - 1];
      if (t.kind !== 'id' || (prev !== undefined && prev.kind === 'punct' && prev.text === '.')) {
        i++;
        continue;
      }
      let j = i;
      while (isP(sig, j + 1, '.') && sig[j + 2] !== undefined && sig[j + 2].kind === 'id') j += 2;
      let matched = false;
      for (let k = j; k > i; k -= 2) {
        const text = sig.slice(i, k + 1).map((x) => x.text).join('');
        if (known.has(text)) {
          chains.push({ text, qn: text, line: t.line });
          matched = true;
          break;
        }
      }
      // `flash.errors.IllegalOperationError` written out whole (FFDec does in a method it could not decompile, and
      // where a class of the program has the same simple name): the class is the Shim's of that simple name. It is
      // not a bare name: a bare name could bind a class of the program (`utils.Timer` beside `flash.utils.Timer`).
      if (!matched && t.text === 'flash' && j > i) {
        const segs: string[] = [];
        for (let k = i; k <= j; k += 2) segs.push(sig[k].text);
        const name = segs[flashClassSegment(segs)];
        if (!flashNames.has(name)) flashNames.set(name, t.line);
      } else if (!matched) addBare(t.text, t.line);
      i = j + 1;
    }
  });
  return { declared, imports, bare, chains, flashNames };
}

/** The lines of the generated imports and their records (design 14.3, step 5). */
export function createImportLines(
  plan: ImportPlan, selfPath: string, shimUsed: readonly string[],
  /** Cut imports: 'drop' writes no line, 'type' writes `import type`. */
  cut: ReadonlyMap<QualifiedName, 'drop' | 'type'> = new Map(),
): { lines: string[]; records: ImportRecord[] } {
  const lines: string[] = [];
  const records: ImportRecord[] = [];
  // An entry is a name, or `Name as Binding` for a Shim class whose name a class of the program holds in this file.
  const shim = [...shimUsed].sort(cmp);
  if (shim.length > 0) {
    lines.push(`import { ${shim.join(', ')} } from '${shimSpecifier(selfPath)}';`);
    records.push({
      line: lines.length,
      kind: 'shim',
      names: shim.map((entry) => {
        const at = entry.indexOf(' as ');
        return at < 0 ? { name: entry } : { name: entry.slice(0, at), alias: entry.slice(at + 4) };
      }),
    });
  }
  const classes = plan.imports
    .map((p) => ({ p, spec: relativeSpecifier(selfPath, canonicalClassPath(p.target)) }))
    .sort((a, b) => cmp(a.spec, b.spec) || cmp(a.p.binding, b.p.binding));
  for (const { p, spec } of classes) {
    const mode = cut.get(p.target);
    if (mode === 'drop') continue;
    const simple = p.target.slice(p.target.lastIndexOf('.') + 1);
    const text = p.aliased ? `${simple} as ${p.binding}` : simple;
    lines.push(`import ${mode === 'type' ? 'type ' : ''}{ ${text} } from '${spec}';`);
    records.push({
      line: lines.length,
      kind: 'class',
      names: [p.aliased ? { name: simple, alias: p.binding } : { name: simple }],
      target: p.target,
      ...(mode === 'type' ? { typeOnly: true } : {}),
    });
  }
  return { lines, records };
}
// ---------------------------------------------------------------------------
// Structure helpers (also used by task 8.1)

/** Call `fn` for every token range that holds expression or type text, skipping unsupported nodes. */
export function visitRanges(nodes: readonly Node[], fn: (r: TokRange) => void): void {
  for (const n of nodes) {
    switch (n.kind) {
      case 'package':
        visitRanges(n.body, fn);
        break;
      case 'class':
        if (n.extendsRange !== null) fn(n.extendsRange);
        visitRanges(n.body.nodes, fn);
        break;
      case 'interface':
        visitRanges(n.members, fn);
        break;
      case 'field':
        for (const d of n.decl.declarators) {
          if (d.type !== null) fn(d.type);
          if (d.init !== null) fn(d.init);
        }
        break;
      case 'method':
      case 'accessor':
        for (const p of n.params) {
          if (p.type !== null) fn(p.type);
          if (p.init !== null) fn(p.init);
        }
        if (n.returnType !== null) fn(n.returnType);
        visitRanges(n.body.nodes, fn);
        break;
      case 'statement': {
        if (n.decl !== null) {
          for (const d of n.decl.declarators) {
            if (d.type !== null) fn(d.type);
            if (d.init !== null) fn(d.init);
          }
        }
        for (const r of [n.expr, n.init, n.step, n.lhs, n.iterable, ...extraRanges(n)]) if (r !== null) fn(r);
        // A local function declaration: its whole text (parameters, types and body) as one range.
        if (n.fn !== undefined) fn({ from: n.fn.range.from, to: n.fn.range.to });
        for (const b of childBodies(n)) visitRanges(b.nodes, fn);
        break;
      }
      default:
        break;
    }
  }
}

function visitClasses(nodes: readonly Node[], fn: (c: ClassNode) => void): void {
  for (const n of nodes) {
    if (n.kind === 'package') visitClasses(n.body, fn);
    else if (n.kind === 'class') fn(n);
  }
}

export function visitInterfaces(nodes: readonly Node[], fn: (i: InterfaceNode) => void): void {
  for (const n of nodes) {
    if (n.kind === 'package') visitInterfaces(n.body, fn);
    else if (n.kind === 'interface') fn(n);
  }
}

/** Names of non-static, non-constructor methods (accessors excluded) of every class in `nodes`. */
export function collectOwnMethods(nodes: readonly Node[]): ReadonlySet<string> {
  const out = new Set<string>();
  visitClasses(nodes, (c) => {
    for (const m of c.body.nodes) {
      if (m.kind === 'method' && !m.isConstructor && m.modifiers.indexOf('static') < 0) out.add(m.name);
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Types

const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_MAP: ReadonlyMap<string, string> = new Map();

/** Names of the package-level functions the file declares (a method outside any class). */
function packageFunctionNames(nodes: readonly Node[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'package') out.push(...packageFunctionNames(n.body));
    else if (n.kind === 'method') out.push(n.name);
  }
  return out;
}

/** True when the file declares a field, parameter or local whose type is Dictionary. */
function declaresDictionary(nodes: readonly Node[]): boolean {
  const isDict = (t: string | null): boolean => t !== null && (t === 'Dictionary' || t.endsWith('.Dictionary'));
  const walk = (list: readonly Node[]): boolean => {
    for (const n of list) {
      switch (n.kind) {
        case 'package':
          if (walk(n.body)) return true;
          break;
        case 'class':
          if (walk(n.body.nodes)) return true;
          break;
        case 'field':
          if (n.decl.declarators.some((d) => isDict(d.typeText))) return true;
          break;
        case 'method':
        case 'accessor':
          if (n.params.some((p) => isDict(p.typeText)) || walk(n.body.nodes)) return true;
          break;
        case 'statement':
          if (n.decl !== null && n.decl.declarators.some((d) => isDict(d.typeText))) return true;
          if (childBodies(n).some((b) => walk(b.nodes))) return true;
          break;
        default:
          break;
      }
    }
    return false;
  };
  return walk(nodes);
}

function mapName(name: string): string {
  switch (name) {
    case 'int':
    case 'uint':
    case 'Number':
      return 'number';
    case 'String':
      return 'string';
    case 'Boolean':
      return 'boolean';
    case 'Object':
    case 'Class':
      return 'any';
    case 'Array':
      return 'any[]';
    case 'Vector':
      return 'any[]';
    default:
      return name;
  }
}

interface ExprEnv {
  options: RewriteOptions;
  classNames: ReadonlySet<string>;
  bindingOf(q: QualifiedName): string | null;
  targetOfBinding: ReadonlyMap<string, QualifiedName>;
  cut: ReadonlySet<QualifiedName>;
  /** The file declares something of type Dictionary: undecided index sites are then named (Requirement 13.6). */
  usesDictionary: boolean;
  /** Bare names written as another binding (moduleReserved.ts), with the import target when imported. */
  bareRename: ReadonlyMap<string, { text: string; target: QualifiedName | null }>;
}

/** The registry read of describeType, which Emit writes into src/classes.ts (real-games D39). */
export const DESCRIBE_TYPE_READ = "(getDefinitionByName('flash.utils.describeType'))";

/** The registry read of a cut class; parenthesised so `new` and member access keep their meaning. */
function cutRead(target: QualifiedName): string {
  return `(getDefinitionByName('${target}'))`;
}

/** Key of a class of the file in the member tables (design 18.3): the file's Qualified_Name for the class named like the file. */
export function selfKey(self: QualifiedName, className: string): QualifiedName {
  const dot = self.lastIndexOf('.');
  if (self.slice(dot + 1) === className) return self;
  return dot < 0 ? className : `${self.slice(0, dot)}.${className}`;
}

/** An instance method of a translated class, own or inherited: not a static, a field, an accessor or a Shim member. */
function isBindableMethod(found: MemberKindFound): boolean {
  return found.kind === 'method' && (found.rule === 'own-instance' || found.rule === 'translated-super');
}

class ExprError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Binding the import plan gives a dotted type name (design 21.8), or null when it has no source. */
type ChainBinding = (dotted: string) => string | null;
const noChain: ChainBinding = () => null;

interface Parsed {
  text: string;
  /** Wrap the already written operand that starts at token `from` (see `range`). */
  wrap?: { from: number; before: string; after: string };
  /** Index of the first token after the type. */
  next: number;
}

/**
 * Parse a type at `j`: `*`, a dotted name, or `Vector.<T>` (nested). Returns null
 * when the tokens are not a type. `>` tokens must already be split.
 */
function parseType(toks: readonly Token[], j: number, chain: ChainBinding = noChain): Parsed | null {
  const t = toks[j];
  if (t === undefined) return null;
  if (t.kind === 'punct' && t.text === '*') return { text: 'any', next: j + 1 };
  if (t.kind !== 'id') return null;
  let k = j;
  let name = t.text;
  while (isP(toks, k + 1, '.') && toks[k + 2] !== undefined && toks[k + 2].kind === 'id') {
    name += '.' + toks[k + 2].text;
    k += 2;
  }
  if (isP(toks, k + 1, '.<')) {
    if (t.text !== 'Vector' && toks[k].text !== 'Vector') return null;
    const inner = parseType(toks, k + 2, chain);
    if (inner === null || !isP(toks, inner.next, '>')) return null;
    return { text: inner.text + '[]', next: inner.next + 1 };
  }
  return { text: k === j ? mapName(name) : (chain(name) ?? name), next: k + 1 };
}

function isP(toks: readonly Token[], i: number, text: string): boolean {
  const t = toks[i];
  return t !== undefined && t.kind === 'punct' && t.text === text;
}

function rewriteType(slice: TokenSlice | null, ctx: RewriteContext, chain: ChainBinding): RewriteResult {
  const role = ctx.role ?? 'local';
  const toks = slice === null ? null : sigTokens(slice);
  const absent = toks === null || toks.length === 0;
  const star = toks !== null && toks.length === 1 && toks[0].kind === 'punct' && toks[0].text === '*';
  const loose = (what: string): Diagnostic => ({ kind: 'loose-type', line: ctx.line, message: what });

  if (role === 'rest') {
    return { text: 'any[]', diagnostics: [loose('rest parameter is typed any[]')] };
  }
  if (role === 'return' && (absent || star)) {
    if (ctx.hasValueReturn !== true) return { text: 'void' };
    return { text: 'any', diagnostics: [loose('return type is not annotated; emitted as any')] };
  }
  if (absent || star) {
    const what = absent ? 'missing type annotation; emitted as any' : 'type * is emitted as any';
    return { text: 'any', diagnostics: [loose(what)] };
  }
  const parsed = parseType(toks as Token[], 0, chain);
  if (parsed === null || parsed.next !== (toks as Token[]).length) {
    return { text: '', unsupported: 'unsupported type annotation' };
  }
  return { text: admitNull(parsed.text) };
}

/** TypeScript text that already admits `null`, or that must not (Requirement 3.2): left as written. */
const NO_NULL_SUFFIX: ReadonlySet<string> = new Set(['number', 'boolean', 'void', 'any', 'never']);

/**
 * `T | null` for every AS3 reference type (Requirement 3.1, 3.9): classes, interfaces, `String`, `Array`,
 * `Vector`, `Function`. `int`, `uint`, `Number` and `Boolean` (`number`, `boolean`) and `void` stay as they
 * are; `any` (`Object`, `*`) already admits null. The text is the same whatever `strictNullChecks` is.
 */
export function admitNull(text: string): string {
  return NO_NULL_SUFFIX.has(text) ? text : `${text} | null`;
}

// ---------------------------------------------------------------------------
// Expressions

class ExprRewriter {
  readonly diags: Diagnostic[] = [];
  /** Methods this expression uses as values, in source order (Requirement 22.13). */
  readonly methodValues: string[] = [];
  /** Classes this expression wants imported; kept only when the expression is not unsupported. */
  readonly importTargets: string[] = [];
  /** Value uses of imported classes in this expression (for the import-cycle analysis). */
  readonly classUses: ClassUse[] = [];
  /** Renders a function expression at its `function` token (the emitter's; see RewriteContext.functionExpr). */
  functionExpr: ((tok: Token) => { text: string; end: Token } | null) | null = null;

  constructor(
    private readonly src: string,
    private readonly toks: readonly Token[],
    private readonly env: ExprEnv,
    private readonly locals: ReadonlySet<string>,
    private readonly member: MemberContext | null,
    private readonly localTypes: ReadonlyMap<string, string> = EMPTY_MAP,
  ) {
    this.opts = env.options;
  }

  private readonly opts: RewriteOptions;
  private readonly chainOfType: ChainBinding = (text) => this.opts.plan.bindingOfChain.get(text) ?? flashTypeBinding(this.opts, text);

  run(): string {
    return this.range(0, this.toks.length);
  }

  private isP(i: number, text: string): boolean {
    return isP(this.toks, i, text);
  }

  private isId(i: number, text: string): boolean {
    const t = this.toks[i];
    return t !== undefined && t.kind === 'id' && t.text === text;
  }

  /** Rewrite tokens `[lo, hi)`, copying the source text between them. */
  private range(lo: number, hi: number): string {
    if (lo >= hi) return '';
    let out = '';
    let prevEnd = this.toks[lo].start;
    let i = lo;
    /** Output offset where each token's text starts (after the gap before it). */
    const starts = new Map<number, number>();
    while (i < hi) {
      const t = this.toks[i];
      out += this.src.slice(prevEnd, t.start);
      starts.set(i, out.length);
      const r = this.step(i, hi, lo);
      if (r.wrap !== undefined) {
        // A postfix type test: the operand is already written; surround it and drop the gap before the operator.
        const at = starts.get(r.wrap.from) ?? out.length;
        const operand = out.slice(at).trimEnd();
        out = out.slice(0, at) + r.wrap.before + operand + r.wrap.after;
      }
      out += r.text;
      prevEnd = this.toks[r.next - 1].end;
      i = r.next;
    }
    return out;
  }

  private raw(i: number): Parsed {
    return { text: this.toks[i].text, next: i + 1 };
  }

  private gap(i: number): string {
    return this.src.slice(this.toks[i].end, this.toks[i + 1].start);
  }

  private step(i: number, hi: number, lo: number): Parsed {
    const t = this.toks[i];
    if (t.kind === 'punct' && ASSIGN_OPS.has(t.text) && i > lo) {
      const stored = this.intStore(i, hi, lo);
      if (stored !== null) return stored;
    }
    if (t.kind === 'punct' && (t.text === '++' || t.text === '--')) {
      const pre = this.dictionaryPrefix(i, hi);
      if (pre !== null) return pre;
    }
    // `§§push(x)`, `§§pop()`, `§§goto(addr)`: FFDec could not decompile this code (it prints stack operations and
    // jumps). They are no TypeScript; the statement is left untranslated instead of breaking the whole file.
    if (t.kind === 'id' && t.text === 'function' && this.functionExpr !== null) {
      const fx = this.functionExpr(t);
      if (fx === null) throw new ExprError('function expressions are not supported');
      let k = i;
      while (k < hi && this.toks[k] !== fx.end) k++;
      if (k >= hi) throw new ExprError('function expression past the end of the expression');
      return { text: fx.text, next: k + 1 };
    }
    if (t.text.includes('§')) throw new ExprError('FFDec could not decompile this code (a §§ stack or jump form)');
    // E4X attributes (translate D11): `x.@a`, `x.@*`, `x.@[e]` read through $attr, `x.@a = v` writes through $setAttr.
    if (t.kind === 'punct' && t.text === '.' && this.isP(i + 1, '@')) return this.e4xAttribute(i, hi);
    // E4X descendants `x..a`, `x..*`, `x..@a` and children `x.*` (translate D11).
    if (t.kind === 'punct' && t.text === '..') return this.e4xDescendants(i, hi);
    if (t.kind === 'punct' && t.text === '.' && this.isP(i + 1, '*')) {
      this.noE4xStore(i + 2, '.*');
      return { text: '.$children()', next: i + 2 };
    }
    // E4X filter `x.(pred)` (translate D11): the predicate runs once per item, named `__e`.
    if (t.kind === 'punct' && t.text === '.' && this.isP(i + 1, '(')) return this.e4xFilter(i, hi);
    if (t.kind === 'punct' && t.text === '@') {
      if (!this.inE4xFilter) throw new ExprError('E4X "@" is not supported');
      const a = this.e4xAttributeName(i, hi);
      this.noE4xStore(a.next, '@');
      return { text: `__e.$attr(${a.arg})`, next: a.next };
    }
    if (t.kind === 'xml') {
      // `list += <b/>` appends in E4X; as TypeScript it would concatenate strings (a named gap of D11).
      if (this.isP(i - 1, '+=')) throw new ExprError('E4X append "+=" with an XML literal is not supported');
      return { text: this.e4xLiteral(t), next: i + 1 };
    }
    if (t.kind !== 'id') return this.raw(i);
    if (this.inE4xFilter) {
      const item = this.e4xFilterName(i);
      if (item !== null) return item;
    }
    // `x.public::name` (also internal, protected, private): the namespace is the default one, so this is `x.name`.
    // Other namespaces (`x.ns::name`) stay refused by the scanner (a named gap of D11).
    if (ACCESS_NAMESPACES.has(t.text) && this.isP(i - 1, '.') && this.isP(i + 1, '::') && this.toks[i + 2]?.kind === 'id') {
      const name = this.toks[i + 2].text;
      const m = this.member;
      if (m !== null && !m.isStatic && this.isId(i - 2, 'this') && !(i >= 3 && this.isP(i - 3, '.'))) {
        return { text: emittedMemberName(this.opts.tables, selfKey(this.opts.self, m.className), name), next: i + 3 };
      }
      return { text: name, next: i + 3 };
    }
    if (i > 0 && (this.isP(i - 1, '.') || this.isP(i - 1, '::'))) {
      // `this.name` where name is a renamed private of the class (per-class AS3 privates, see memberTables).
      const m = this.member;
      if (m !== null && !m.isStatic && this.isP(i - 1, '.') && this.isId(i - 2, 'this') && !(i >= 3 && this.isP(i - 3, '.'))) {
        const emitted = emittedMemberName(this.opts.tables, selfKey(this.opts.self, m.className), t.text);
        if (emitted !== t.text) return { text: emitted, next: i + 1 };
      }
      const child = this.e4xMethodNamedChild(i);
      if (child !== null) return child;
      return this.raw(i);
    }
    if (t.text === 'new' && this.isP(i + 1, '<')) return this.vectorLiteral(i, hi);
    if (t.text === 'new') {
      const prim = this.newPrimitive(i, hi);
      if (prim !== null) return prim;
    }
    // `local.super.name`: FFDec's autoDeobfuscate writes `super.a = super.b = v` as `var _temp_1:* = this;
    // super.b = v; _temp_1.super.a = v;`. `super` is never a property name in AS3, so this is `super.name`.
    if (this.locals.has(t.text) && this.isP(i + 1, '.') && this.isId(i + 2, 'super') && this.isP(i + 3, '.')) {
      return { text: 'super', next: i + 3 };
    }
    const bound = this.chainBinding(i);
    if (bound !== null) return bound;
    const renamed = this.env.bareRename.get(t.text);
    if (renamed !== undefined && !this.locals.has(t.text) && isReference(this.toks, i)) {
      if (renamed.target !== null) this.noteUse(renamed.target);
      return { text: renamed.text, next: i + 1 };
    }
    // `describeType(v)`: the function Emit writes into src/classes.ts and registers under its Flash name; it lists
    // constants only (real-games D39).
    if (t.text === 'describeType' && this.isP(i + 1, '(') && !this.locals.has(t.text) && !this.isP(i - 1, '.') && !this.isId(i - 1, 'new')) {
      return { text: DESCRIBE_TYPE_READ, next: i + 1 };
    }
    // `XML(v)` and `XMLList(v)` convert (an XML stays itself, a string is parsed); the Shim classes are not callable.
    if ((t.text === 'XML' || t.text === 'XMLList') && this.isP(i + 1, '(') && !this.isId(i - 1, 'new') && !this.locals.has(t.text)) {
      return { text: t.text === 'XML' ? 'toXML' : 'toXMLList', next: i + 1 };
    }
    if ((t.text === 'Class' || t.text === 'Function') && this.isP(i + 1, '(')) {
      const c = this.anyCast(i, hi);
      if (c !== null) return c;
    }
    if (t.text === 'flash' && this.isP(i + 1, '.') && isReference(this.toks, i) && !this.locals.has('flash')) {
      // flash.<package>.<Class> -> the Shim class of that simple name, when the Shim has it. A member read after the
      // class stays (`flash.events.TimerEvent.TIMER`), and the binding is `Shim_Name` when a class of the program
      // holds the simple name in this file.
      const segs = ['flash'];
      let j = i;
      while (this.isP(j + 1, '.') && this.toks[j + 2] !== undefined && this.toks[j + 2].kind === 'id') {
        j += 2;
        segs.push(this.toks[j].text);
      }
      const at = flashClassSegment(segs);
      const name = segs[at];
      if (j > i && this.opts.shimNames.has(name)) return { text: this.opts.flashBindings?.get(name) ?? name, next: i + 2 * at + 1 };
    }
    const cast = this.classCast(i, hi);
    if (cast !== null) return cast;
    const cutRef = this.classValue(i);
    if (cutRef !== null) return cutRef;
    if (t.text === 'this') this.noteExplicitThis(i);
    else if (this.locals.has(t.text)) this.noteOwnTypedLocal(i);
    const dict = this.dictionaryIndex(i, hi);
    if (dict !== null) return dict;
    switch (t.text) {
      case 'int':
      case 'uint':
        return this.intCall(i, hi);
      case 'Vector':
        if (this.isP(i + 1, '.<')) return this.vector(i, hi);
        return this.raw(i);
      case 'is':
      case 'instanceof':
      case 'as':
        if (i > 0) return this.typeOperator(i, lo);
        return this.raw(i);
      case 'delete': {
        const attr = this.e4xDeleteAttribute(i, hi);
        if (attr !== null) return attr;
        this.checkDelete(i);
        return this.dictionaryDelete(i, hi) ?? this.raw(i);
      }
      case 'in':
        if (i > 0) return this.dictionaryIn(i, lo, hi);
        return this.raw(i);
      default:
        break;
    }
    const head = this.resolveHead(i);
    const chain = this.parentChain(i, head);
    if (chain !== null) return chain;
    return { text: head, next: i + 1 };
  }

  /** The text of the identifier at i after implicit-this resolution (design 18.5). */
  private resolveHead(i: number): string {
    const t = this.toks[i];
    const member = this.member;
    if (member === null || !isReference(this.toks, i)) return t.text;
    const self = selfKey(this.opts.self, member.className);
    const r = resolveIdentifier(t.text, t.line, {
      tables: this.opts.tables,
      self,
      className: member.className,
      isStatic: member.isStatic,
      locals: this.locals,
      classNames: this.env.classNames,
      bindingOf: this.env.bindingOf,
    });
    switch (r.kind) {
      case 'leave':
        return t.text;
      case 'diagnose':
        this.diags.push(r.diagnostic);
        return t.text;
      default:
        if (r.importTarget !== null) {
          this.importTargets.push(r.importTarget);
          this.noteUse(r.importTarget);
          const binding = this.env.bindingOf(r.importTarget);
          if (this.env.cut.has(r.importTarget) && binding !== null && r.text.startsWith(binding + '.')) {
            return cutRead(r.importTarget) + r.text.slice(binding.length);
          }
        }
        if (isBindableMethod(r.found) && this.isValuePosition(i + 1)) this.methodValues.push(t.text);
        if (r.found.rule === 'own-instance') {
          const emitted = emittedMemberName(this.opts.tables, self, t.text);
          if (emitted !== t.text) return `this.${emitted}`;
        }
        return r.text;
    }
  }

  /** True when the token at `next` does not make the preceding name a call or a member access. */
  private isValuePosition(next: number): boolean {
    return !this.isP(next, '(') && !this.isP(next, '.');
  }

  /** `this.name` used as a value, where `name` is an instance method of a translated class. */
  private noteExplicitThis(i: number): void {
    const member = this.member;
    const nameTok = this.toks[i + 2];
    if (member === null || member.isStatic || !this.isP(i + 1, '.') || nameTok === undefined || nameTok.kind !== 'id') {
      return;
    }
    if (!this.isValuePosition(i + 3)) return;
    const found = lookupInstance(this.opts.tables, selfKey(this.opts.self, member.className), nameTok.text);
    if (found !== null && isBindableMethod(found)) this.methodValues.push(nameTok.text);
  }

  /**
   * `local.name` used as a value, where the local is typed as the current class and `name` is one of its instance
   * methods: an AS3 method closure stays bound to its object whatever reference it was read through, and
   * obfuscated code reads methods through a `this` alias (`var screen:Self = this; o.f = screen.setupScreen`).
   */
  private noteOwnTypedLocal(i: number): void {
    const member = this.member;
    const nameTok = this.toks[i + 2];
    if (member === null || !this.isP(i + 1, '.') || nameTok === undefined || nameTok.kind !== 'id') return;
    if (!this.isValuePosition(i + 3) || !isReference(this.toks, i)) return;
    const declared = this.localTypes.get(this.toks[i].text);
    if (declared === undefined || declared === '') return;
    const self = selfKey(this.opts.self, member.className);
    const simple = declared.slice(declared.lastIndexOf('.') + 1);
    if (declared !== self && (declared.includes('.') || simple !== member.className)) return;
    const found = lookupInstance(this.opts.tables, self, nameTok.text);
    if (found !== null && isBindableMethod(found)) this.methodValues.push(nameTok.text);
  }

  /** A dotted chain that the import plan binds, unless its first identifier is a local. */
  private chainBinding(i: number): Parsed | null {
    if (this.opts.plan.bindingOfChain.size === 0 || this.locals.has(this.toks[i].text)) return null;
    let j = i;
    while (this.isP(j + 1, '.') && this.toks[j + 2] !== undefined && this.toks[j + 2].kind === 'id') j += 2;
    for (let k = j; k > i; k -= 2) {
      const text = this.toks.slice(i, k + 1).map((x) => x.text).join('');
      const binding = this.opts.plan.bindingOfChain.get(text);
      if (binding !== undefined) {
        const target = this.env.targetOfBinding.get(binding);
        if (target !== undefined) {
          this.noteUse(target);
          if (this.env.cut.has(target)) return { text: cutRead(target), next: k + 1 };
        }
        return { text: binding, next: k + 1 };
      }
    }
    return null;
  }

  /** Records a value use of an imported class. Cuttable inside a method body or an instance field initialiser. */
  private noteUse(target: QualifiedName): void {
    const m = this.member;
    this.classUses.push({ target, cuttable: m !== null && m.fieldInit !== false });
  }

  /** A bare identifier that is an imported class in a value position: noted, and read through the registry when cut. */
  private classValue(i: number): Parsed | null {
    const t = this.toks[i];
    const target = this.env.targetOfBinding.get(t.text);
    if (target === undefined || this.locals.has(t.text) || !isReference(this.toks, i)) return null;
    this.noteUse(target);
    return this.env.cut.has(target) ? { text: cutRead(target), next: i + 1 } : null;
  }

  private closeOf(open: number, hi: number): number {
    let depth = 0;
    for (let q = open; q < hi; q++) {
      const t = this.toks[q];
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') {
        depth--;
        if (depth === 0) return q;
      }
    }
    throw new ExprError('unbalanced parentheses');
  }

  /**
   * `Type(x)` with a class name and one argument is an AS3 cast, not a call: it gives x itself (and throws a
   * TypeError when x is of another type). JavaScript cannot call a class, so the call form throws for every x. The
   * cast is written as its operand; the type check of the cast is not carried over. Names that convert instead of
   * cast (String, Number, Array, XML, ...), Error classes (`Error("text")` makes an error) and a local variable of
   * the same name are left as they are.
   */
  /** `Class(x)` and `Function(x)`: AS3 casts that convert nothing; the operand as any. */
  private anyCast(i: number, hi: number): Parsed | null {
    if (!isReference(this.toks, i) || this.locals.has(this.toks[i].text) || this.isId(i - 1, 'new')) return null;
    const close = this.closeOf(i + 1, hi);
    if (close === i + 2) return null;
    let depth = 0;
    for (let q = i + 2; q < close; q++) {
      const x = this.toks[q];
      if (x.kind !== 'punct') continue;
      if (x.text === '(' || x.text === '[' || x.text === '{') depth++;
      else if (x.text === ')' || x.text === ']' || x.text === '}') depth--;
      else if (depth === 0 && x.text === ',') return null;
    }
    return { text: `(${this.range(i + 2, close)} as any)`, next: close + 1 };
  }

  private classCast(i: number, hi: number): Parsed | null {
    const t = this.toks[i];
    if (t.kind !== 'id' || !this.isP(i + 1, '(')) return null;
    if (!this.env.classNames.has(t.text) || this.locals.has(t.text) || !isReference(this.toks, i)) return null;
    // The names in classNames include the Shim's functions (trace, getTimer, ...): a class starts with a capital.
    if (!/^[A-Z]/.test(t.text) || CONVERSION_NAMES.has(t.text) || /Error$/.test(t.text)) return null;
    if (this.isId(i - 1, 'new') || this.isId(i - 1, 'function')) return null;
    const close = this.closeOf(i + 1, hi);
    if (close === i + 2) return null;
    let depth = 0;
    for (let q = i + 2; q < close; q++) {
      const x = this.toks[q];
      if (x.kind !== 'punct') continue;
      if (x.text === '(' || x.text === '[' || x.text === '{') depth++;
      else if (x.text === ')' || x.text === ']' || x.text === '}') depth--;
      else if (depth === 0 && x.text === ',') return null;
    }
    return { text: `(${this.range(i + 2, close)} as any)`, next: close + 1 };
  }

  private intCall(i: number, hi: number): Parsed {
    const word = this.toks[i].text;
    // int.MAX_VALUE and the like: the constants of the class, as numbers.
    if (this.isP(i + 1, '.') && this.toks[i + 2] !== undefined && this.toks[i + 2].kind === 'id') {
      const value = INT_CONSTANTS[`${word}.${this.toks[i + 2].text}`];
      if (value !== undefined) return { text: value, next: i + 3 };
    }
    if (!this.isP(i + 1, '(')) throw new ExprError(`"${word}" used as a value`);
    const close = this.closeOf(i + 1, hi);
    if (close === i + 2) throw new ExprError(`${word}() without an argument`);
    const inner = this.range(i + 2, close);
    const op = word === 'int' ? '| 0' : '>>> 0';
    const text = this.needsWrap(i + 2, close) ? `((${inner}) ${op})` : `(${inner} ${op})`;
    return { text, next: close + 1 };
  }

  /**
   * `new Number(x)`, `new Boolean(x)`, `new String(x)`, `new int(x)`, `new uint(x)`: AS3 gives the primitive (0, false,
   * "" without an argument), so the conversion call without `new`; a JS wrapper object would be truthy and no number.
   * Null when the class after `new` is none of these or a local of that name.
   */
  private newPrimitive(i: number, hi: number): Parsed | null {
    const c = this.toks[i + 1];
    if (c === undefined || c.kind !== 'id' || !NEW_PRIMITIVE_TYPES.has(c.text) || this.locals.has(c.text)) return null;
    if (this.isP(i + 2, '.')) return null;
    const isInt = c.text === 'int' || c.text === 'uint';
    if (!this.isP(i + 2, '(')) return { text: isInt ? '0' : `${c.text}()`, next: i + 2 };
    const close = this.closeOf(i + 2, hi);
    if (close === i + 3) return { text: isInt ? '0' : `${c.text}()`, next: close + 1 };
    if (isInt) return this.intCall(i + 1, hi);
    return { text: `${c.text}(${this.range(i + 3, close)})`, next: close + 1 };
  }

  /** True when a depth-0 token in `[lo, hi)` binds looser than `|` (or is a TS `as`). */
  private needsWrap(lo: number, hi: number): boolean {
    let depth = 0;
    for (let q = lo; q < hi; q++) {
      const t = this.toks[q];
      if (t.kind === 'punct') {
        if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
        else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
        else if (depth === 0 && LOOSE_OPERATORS.has(t.text)) return true;
      } else if (t.kind === 'id' && depth === 0 && t.text === 'as') {
        return true;
      }
    }
    return false;
  }

  private vector(i: number, hi: number): Parsed {
    const inner = parseType(this.toks, i + 2, this.chainOfType);
    if (inner === null || !this.isP(inner.next, '>')) throw new ExprError('unsupported Vector type');
    const next = inner.next + 1;
    if (this.isId(i - 1, 'new')) return this.newVector(i, inner, next, hi);
    if (this.isP(next, '(')) return this.vectorCopy(i, inner, next, hi);
    // A value (`[v, Vector.<T>]`, `c == Vector.<T>`): the class of a Vector, which is Array in the project.
    return { text: 'Array', next };
  }

  /**
   * `new <T>[a, b]`, the Vector literal: an array literal, as a Vector is an array in the project (`Vector.<T>` is
   * `T[]`). The element type is dropped; elements of an int or uint Vector are not coerced.
   */
  private vectorLiteral(i: number, hi: number): Parsed {
    let depth = 0;
    let q = i + 1;
    for (; q < hi; q++) {
      const t = this.toks[q];
      if (t.kind !== 'punct') continue;
      if (t.text === '<' || t.text === '.<') depth++;
      else if (t.text === '>') depth--;
      else if (t.text === '>>') depth -= 2;
      else if (t.text === '>>>') depth -= 3;
      if (depth <= 0) break;
    }
    if (depth !== 0 || !this.isP(q + 1, '[')) throw new ExprError('unsupported Vector literal');
    const close = this.closeOf(q + 1, hi);
    return { text: `[${this.range(q + 2, close)}]`, next: close + 1 };
  }

  /**
   * `new Vector.<T>(length, fixed)` (after `new`): an array of `length` elements (converted to uint), each the default
   * value of T: 0 for int, uint and Number, false for Boolean, null otherwise. A bare JS `new Array(n, true)` would be
   * the two elements `[n, true]`, and `new Array(n)` leaves holes. `fixed` is evaluated and not enforced: the length
   * of a fixed Vector can still change. `new Vector.<T>()` stays `new Array<T>()`.
   */
  private newVector(i: number, inner: Parsed, next: number, hi: number): Parsed {
    const plain = { text: `Array<${inner.text}>`, next };
    if (!this.isP(next, '(')) return plain;
    const close = this.closeOf(next, hi);
    if (close === next + 1) return plain;
    const commas: number[] = [];
    let depth = 0;
    for (let q = next + 1; q < close; q++) {
      const t = this.toks[q];
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
      else if (depth === 0 && t.text === ',') commas.push(q);
    }
    if (commas.length > 1) throw new ExprError('Vector constructor with more than two arguments');
    const lenEnd = commas.length === 0 ? close : commas[0];
    const lenTok = this.toks[next + 1];
    const len = lenEnd === next + 2 && lenTok.kind === 'num' && /^\d+$/.test(lenTok.text) ? lenTok.text : `(${this.range(next + 1, lenEnd)}) >>> 0`;
    let length = len;
    if (commas.length === 1) {
      const f = this.toks[commas[0] + 1];
      const literal = commas[0] + 2 === close && f.kind === 'id' && (f.text === 'true' || f.text === 'false');
      if (!literal) length = `[${len}, ${this.range(commas[0] + 1, close)}][0]`;
    }
    const elem = inner.next === i + 3 ? this.toks[i + 2].text : '';
    const fill = elem === 'int' || elem === 'uint' || elem === 'Number' ? '0' : elem === 'Boolean' ? 'false' : 'null as any';
    return { text: `Array<${inner.text}>(${length}).fill(${fill})`, next: close + 1 };
  }

  /** `Vector.<T>(x)`: a copy of x as an array; int and uint elements go through the int and uint coercion. */
  private vectorCopy(i: number, inner: Parsed, open: number, hi: number): Parsed {
    const close = this.closeOf(open, hi);
    if (close === open + 1) throw new ExprError('Vector conversion call without an argument');
    let depth = 0;
    for (let q = open + 1; q < close; q++) {
      const t = this.toks[q];
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
      else if (depth === 0 && t.text === ',') throw new ExprError('Vector conversion call with more than one argument');
    }
    const arg = this.range(open + 1, close);
    const elem = inner.next === i + 3 ? this.toks[i + 2].text : '';
    const op = elem === 'int' ? '| 0' : elem === 'uint' ? '>>> 0' : null;
    const text = op === null ? `Array.from(${arg})` : `Array.from(${arg}, (v: any) => (v ${op}))`;
    return { text, next: close + 1 };
  }

  // -- Dictionary index syntax (as3-coverage D10, Requirement 13.2, 13.6) --------------------------

  /**
   * The receiver that starts at token `i`: `this.name` or a bare name that is a parameter, a local, a field or a
   * getter, followed by any `.field` and `[index]` steps whose types are known (`this.v[i]` with v declared
   * `Vector.<Dictionary>`, `o.d` with o declared as a class of the program; mario_crossover_3 `STAT_VEC[i][obj]`).
   * A getter's type is its declared return type (mario_crossover_3 `this.level.ALL_ANIM_TMRS_DCT`, level a getter).
   * `kind` is `dict` when its type is Dictionary, `unknown` when it is a bare name with no annotation or declared
   * `*` or `Object` (a Dictionary may sit behind it), `other` for any other type. Null when it is none of these, and
   * when a chain of steps ends at a type that is not Dictionary. Steps stop before `hi`.
   * `text` resolves the written name (implicit `this`, inherited statics) and records the imports it needs.
   */
  private receiver(i: number, hi: number = this.toks.length): { kind: 'dict' | 'unknown' | 'other'; name: string; next: number; text: () => string } | null {
    const base = this.baseReceiver(i);
    if (base === null) return null;
    let type = base.declared;
    // The translated class `type` names as its declaring file resolves it, when known (see instanceValueClass).
    let typeClass = base.declaredClass;
    const isDict = (): boolean => (typeClass !== null ? this.extendsDictionary(typeClass) : type !== null && this.isDictionaryType(type));
    let next = base.next;
    let steps = 0;
    while (type !== null && !isDict()) {
      if (this.isP(next, '.') && this.toks[next + 1]?.kind === 'id' && next + 1 < hi) {
        const owner = typeClass ?? this.classOfType(type);
        const name = this.toks[next + 1].text;
        const field = owner === null ? null : instanceValueType(this.opts.tables, owner, name);
        if (field === null || owner === null) break;
        type = field;
        typeClass = instanceValueClass(this.opts.tables, owner, name);
        next += 2;
      } else if (this.isP(next, '[') && next < hi) {
        const elem = /^Vector\.<\s*(.+?)\s*>$/.exec(type);
        if (elem === null) break;
        let close: number;
        try {
          close = this.closeOf(next, hi);
        } catch {
          break;
        }
        if (close === next + 1) break;
        type = elem[1];
        typeClass = null;
        next = close + 1;
      } else break;
      steps++;
    }
    if (steps === 0) return base;
    if (type === null || !isDict()) return null;
    const end = next;
    const name = this.toks.slice(i, end).map((x) => x.text).join('');
    return { kind: 'dict', name, next: end, text: () => this.range(i, end) };
  }

  /** The first name of a receiver (see `receiver`), with its declared type text when it has one. */
  private baseReceiver(i: number): { kind: 'dict' | 'unknown' | 'other'; declared: string | null; declaredClass: QualifiedName | null; name: string; next: number; text: () => string } | null {
    const t = this.toks[i];
    if (t === undefined || t.kind !== 'id') return null;
    const classify = (declared: string | null, declaredClass: QualifiedName | null = null): 'dict' | 'unknown' | 'other' | null => {
      if (declared === null) return null;
      if (declaredClass !== null ? this.extendsDictionary(declaredClass) : this.isDictionaryType(declared)) return 'dict';
      return declared === '' || declared === '*' || declared === 'Object' ? 'unknown' : 'other';
    };
    const member = this.member;
    if (t.text === 'this' && !this.isP(i + 1, '.')) {
      // Bare `this` inside an instance member of a class that extends Dictionary: `this[k]`, `for each (v in this)`.
      if (member === null || member.isStatic || !this.extendsDictionary(selfKey(this.opts.self, member.className))) return null;
      return { kind: 'dict', declared: null, declaredClass: null, name: 'this', next: i + 1, text: () => 'this' };
    }
    if (t.text === 'this') {
      const nameTok = this.toks[i + 2];
      if (member === null || member.isStatic || !this.isP(i + 1, '.') || nameTok === undefined || nameTok.kind !== 'id') return null;
      const declared = instanceValueType(this.opts.tables, selfKey(this.opts.self, member.className), nameTok.text);
      const declaredClass = instanceValueClass(this.opts.tables, selfKey(this.opts.self, member.className), nameTok.text);
      const kind = classify(declared, declaredClass);
      return kind === null ? null : { kind, declared, declaredClass, name: nameTok.text, next: i + 3, text: () => `this.${emittedMemberName(this.opts.tables, selfKey(this.opts.self, member.className), nameTok.text)}` };
    }
    if (!isReference(this.toks, i)) return null;
    if (this.locals.has(t.text)) {
      const declared = this.localTypes.get(t.text) ?? '';
      const kind = classify(declared);
      return kind === null ? null : { kind, declared, declaredClass: null, name: t.text, next: i + 1, text: () => t.text };
    }
    if (this.env.classNames.has(t.text)) {
      // `Cls.field` with Cls a class of the program and field one of its statics: the type is the declared one, so a
      // chain that starts at a singleton reaches its Dictionary (`Main.instance.factory.table[k]`).
      const nameTok = this.toks[i + 2];
      const cls = this.classOfType(t.text);
      if (cls === null || !this.isP(i + 1, '.') || nameTok === undefined || nameTok.kind !== 'id') return null;
      const declared = staticFieldType(this.opts.tables, cls, nameTok.text);
      const kind = classify(declared);
      return kind === null ? null : { kind, declared, declaredClass: null, name: `${t.text}.${nameTok.text}`, next: i + 3, text: () => this.range(i, i + 3) };
    }
    if (member === null) return null;
    const self = selfKey(this.opts.self, member.className);
    const declared = member.isStatic
      ? staticFieldType(this.opts.tables, self, t.text)
      : (instanceValueType(this.opts.tables, self, t.text) ?? staticFieldType(this.opts.tables, self, t.text));
    const declaredClass = !member.isStatic && instanceValueType(this.opts.tables, self, t.text) !== null ? instanceValueClass(this.opts.tables, self, t.text) : null;
    const kind = classify(declared, declaredClass);
    return kind === null ? null : { kind, declared, declaredClass, name: t.text, next: i + 1, text: () => this.resolveHead(i) };
  }

  /** The translated class a declared type text names, or null (Shim, built-in and untyped names). */
  private classOfType(declared: string): QualifiedName | null {
    if (declared === '' || declared === '*' || declared === 'Object') return null;
    const tables = this.opts.tables;
    const local = selfKey(this.opts.self, declared);
    const target =
      this.env.targetOfBinding.get(declared) ??
      this.opts.plan.bindingOfBare.get(declared) ??
      (tables.classes.has(declared) ? declared : tables.classes.has(local) ? local : null);
    return target !== null && tables.classes.has(target) ? target : null;
  }

  /** True when a declared type is Dictionary or a translated class whose `extends` chain ends at the Shim Dictionary. */
  private isDictionaryType(declared: string): boolean {
    if (declared === 'Dictionary' || declared.endsWith('.Dictionary')) return true;
    if (declared === '' || declared === '*' || declared === 'Object') return false;
    const tables = this.opts.tables;
    const local = selfKey(this.opts.self, declared);
    const target =
      this.env.targetOfBinding.get(declared) ??
      this.opts.plan.bindingOfBare.get(declared) ??
      (tables.classes.has(declared) ? declared : tables.classes.has(local) ? local : null);
    return target !== null && this.extendsDictionary(target);
  }

  /** True when the translated class `cls` extends the Shim Dictionary, directly or through translated classes. */
  private extendsDictionary(cls: QualifiedName): boolean {
    if (!this.opts.tables.classes.has(cls)) return false;
    const end = chainEnd(this.opts.tables, cls);
    return end.kind === 'shim' && end.name === 'Dictionary';
  }

  private undecided(name: string, line: number, form: string): void {
    this.diags.push({
      kind: 'loose-type',
      line,
      message: `Dictionary index: "${name}" is not known to be a Dictionary, so ${form} is left as index syntax`,
    });
  }

  /** `R[k]`, `R[k] = v` and `R[k] op= v` on a receiver typed Dictionary. Null when the tokens are not that. */
  private dictionaryIndex(i: number, hi: number): Parsed | null {
    const r = this.receiver(i, hi);
    if (r === null || r.next >= hi || !this.isP(r.next, '[') || r.kind === 'other') return null;
    if (r.kind === 'unknown') {
      if (this.env.usesDictionary) this.undecided(r.name, this.toks[i].line, `"${r.name}[...]"`);
      return null;
    }
    const open = r.next;
    const close = this.closeOf(open, hi);
    if (close === open + 1) throw new ExprError('Dictionary index without a key');
    const recv = r.text();
    const key = this.range(open + 1, close);
    const after = this.toks[close + 1];
    if (after !== undefined && after.kind === 'punct' && (after.text === '++' || after.text === '--')) {
      // `R[k]++`: the new value is stored and the expression gives the old one.
      if (!this.simpleKey(open + 1, close)) throw new ExprError(`"${after.text}" on a Dictionary index with a computed key cannot be translated`);
      const op = after.text[0];
      const back = op === '+' ? '-' : '+';
      return { text: `(${recv}.set(${key}, ${recv}.get(${key}) ${op} 1), ${recv}.get(${key}) ${back} 1)`, next: close + 2 };
    }
    if (after !== undefined && after.kind === 'punct' && ASSIGN_OPS.has(after.text)) {
      const end = this.assignmentEnd(close + 2, hi);
      if (end === close + 2) throw new ExprError('Dictionary index assignment without a value');
      const value = this.range(close + 2, end);
      if (after.text === '=') return { text: `${recv}.set(${key}, ${value})`, next: end };
      if (!this.simpleKey(open + 1, close)) {
        throw new ExprError(`"${after.text}" on a Dictionary index with a computed key cannot be translated`);
      }
      const op = after.text.slice(0, -1);
      return { text: `${recv}.set(${key}, ${recv}.get(${key}) ${op} (${value}))`, next: end };
    }
    return { text: `${recv}.get(${key})`, next: close + 1 };
  }

  /** True when all the tokens are one receiver typed Dictionary. */
  wholeDictionary(): boolean {
    const r = this.receiver(0);
    return r !== null && r.kind === 'dict' && r.next === this.toks.length;
  }

  /**
   * `x = e` and `x op= e` with x a local, `this.f` or a bare field declared int or uint: the stored value is coerced as
   * AVM2 does (`x = (e) | 0`, `x = (x op (e)) | 0`). Null when the left side is no such slot. Bitwise compound
   * operators already give an int32, so on an int slot they are kept.
   */
  private intStore(i: number, hi: number, lo: number): Parsed | null {
    const op = this.toks[i].text;
    let from = i - 1;
    const nameTok = this.toks[from];
    if (nameTok === undefined || nameTok.kind !== 'id') return null;
    let declared: string | null = null;
    const member = this.member;
    /** `local.f` with a local typed as a class of the program: only an E4X attribute stored into a String field. */
    let viaLocal = false;
    if (from - 2 >= lo && this.isP(from - 1, '.') && this.locals.has(this.toks[from - 2]?.text ?? '') && !(from - 3 >= lo && this.isP(from - 3, '.'))) {
      const localType = this.localTypes.get(this.toks[from - 2].text) ?? null;
      const owner = localType === null ? null : (this.env.targetOfBinding.get(localType) ?? (member !== null && localType === member.className ? selfKey(this.opts.self, localType) : null));
      if (owner === null) return null;
      declared = instanceFieldType(this.opts.tables, owner, nameTok.text);
      viaLocal = true;
      from -= 2;
    } else if (from - 2 >= lo && this.isP(from - 1, '.') && this.isId(from - 2, 'this')) {
      from -= 2;
      if (from - 1 >= lo && this.isP(from - 1, '.')) return null;
      if (member === null || member.isStatic) return null;
      declared = instanceFieldType(this.opts.tables, selfKey(this.opts.self, member.className), nameTok.text);
    } else {
      if (from - 1 >= lo && (this.isP(from - 1, '.') || this.isP(from - 1, '::'))) return null;
      if (this.locals.has(nameTok.text)) declared = this.localTypes.get(nameTok.text) ?? null;
      else if (member !== null && !this.env.classNames.has(nameTok.text)) {
        const self = selfKey(this.opts.self, member.className);
        declared = member.isStatic
          ? staticFieldType(this.opts.tables, self, nameTok.text)
          : (instanceFieldType(this.opts.tables, self, nameTok.text) ?? staticFieldType(this.opts.tables, self, nameTok.text));
      }
    }
    if (declared === 'String') return op === '=' ? this.attributeToString(i, hi) : null;
    if (viaLocal || (declared !== 'int' && declared !== 'uint')) return null;
    if (declared === 'int' && (op === '&=' || op === '|=' || op === '^=' || op === '<<=' || op === '>>=')) return null;
    // The right side runs to a depth-0 `,` or the bracket that closes around the assignment.
    let end = i + 1;
    let depth = 0;
    for (; end < hi; end++) {
      const t = this.toks[end];
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') {
        if (depth === 0) break;
        depth--;
      } else if (depth === 0 && (t.text === ',' || t.text === ';')) break;
    }
    if (end === i + 1) return null;
    const rhs = this.range(i + 1, end);
    const single = end === i + 2 && this.toks[i + 1].kind === 'id' && this.locals.has(this.toks[i + 1].text);
    if (op === '=') return { text: `= ${coerceToDeclared(declared, rhs, single ? this.localTypes.get(this.toks[i + 1].text) : null)}`, next: end };
    const lhs = this.range(from, i).trim();
    return { text: `= ${coerceToDeclared(declared, `${lhs} ${op.slice(0, -1)} (${rhs.trim()})`)}`, next: end };
  }

  /**
   * `= x.@a` into a slot declared String: AVM2 stores the attribute's text, so the XMLList is converted (`String(...)`).
   * The receiver is a name followed by `.name` and `[index]` steps (`list[i].@name`, mario_crossover_3
   * `GameSettingsValues`). `= x.child` with `x` a local declared XML or XMLList is converted the same way
   * (`_loc2_ = _loc9_.MAP`, mario_crossover_3 `LevelData`). Null for any other right side, which is left as it is.
   */
  private attributeToString(i: number, hi: number): Parsed | null {
    let end = i + 1;
    let depth = 0;
    for (; end < hi; end++) {
      const t = this.toks[end];
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') {
        if (depth === 0) break;
        depth--;
      } else if (depth === 0 && (t.text === ';' || t.text === ',')) break;
    }
    if (this.toks[i + 1]?.kind !== 'id') return null;
    // `name(.name | [index])*.@name`, or `local(.name | [index])*.name` with the local declared XML or XMLList (a child
    // element, such as `_loc9_.MAP`, stored as its text).
    const attribute = end - (i + 1) >= 4 && this.isP(end - 3, '.') && this.isP(end - 2, '@') && this.toks[end - 1].kind === 'id';
    const rootType = this.locals.has(this.toks[i + 1].text) ? (this.localTypes.get(this.toks[i + 1].text) ?? null) : null;
    const child = !attribute && (rootType === 'XML' || rootType === 'XMLList') && end - (i + 1) >= 3 && this.isP(end - 2, '.') && this.toks[end - 1].kind === 'id';
    if (!attribute && !child) return null;
    const stepsEnd = attribute ? end - 3 : end - 2;
    let k = i + 2;
    while (k < stepsEnd) {
      if (this.isP(k, '.') && this.toks[k + 1]?.kind === 'id' && k + 1 < stepsEnd) k += 2;
      else if (this.isP(k, '[')) {
        const close = this.closeOf(k, end);
        if (close <= k + 1 || close >= stepsEnd) return null;
        k = close + 1;
      } else return null;
    }
    return { text: `= String(${this.range(i + 1, end).trim()})`, next: end };
  }

  /** True when the tokens are one name whose declared type is `*`, `Object` or none. */
  wholeUntyped(): boolean {
    const r = this.receiver(0);
    return r !== null && r.kind === 'unknown' && r.next === this.toks.length;
  }

  /** `++R[k]` and `--R[k]` on a receiver typed Dictionary: the new value is stored and the expression gives it. */
  private dictionaryPrefix(i: number, hi: number): Parsed | null {
    if (this.toks[i + 1] === undefined || this.toks[i + 1].kind !== 'id') return null;
    const r = this.receiver(i + 1, hi);
    if (r === null || r.kind !== 'dict' || r.next >= hi || !this.isP(r.next, '[')) return null;
    const open = r.next;
    const close = this.closeOf(open, hi);
    if (close === open + 1) throw new ExprError('Dictionary index without a key');
    if (!this.simpleKey(open + 1, close)) {
      throw new ExprError(`"${this.toks[i].text}" on a Dictionary index with a computed key cannot be translated`);
    }
    const after = this.toks[close + 1];
    if (after !== undefined && after.kind === 'punct' && (after.text === '.' || after.text === '[' || after.text === '(')) return null;
    const recv = r.text();
    const key = this.range(open + 1, close);
    const op = this.toks[i].text[0];
    return { text: `(${recv}.set(${key}, ${recv}.get(${key}) ${op} 1), ${recv}.get(${key}))`, next: close + 1 };
  }

  /** `delete R[k]` on a receiver typed Dictionary becomes `R.delete(k)`; null leaves the JS `delete`. */
  private dictionaryDelete(i: number, hi: number): Parsed | null {
    const r = this.receiver(i + 1, hi);
    if (r === null || r.kind !== 'dict' || r.next >= hi || !this.isP(r.next, '[')) return null;
    const close = this.closeOf(r.next, hi);
    if (close === r.next + 1 || this.isP(close + 1, '.') || this.isP(close + 1, '[')) return null;
    return { text: `${r.text()}.delete(${this.range(r.next + 1, close)})`, next: close + 1 };
  }

  /** `k in R` on a receiver typed Dictionary becomes `R.has(k)`. */
  private dictionaryIn(i: number, lo: number, hi: number): Parsed {
    const r = this.receiver(i + 1, hi);
    if (r === null || r.kind === 'other' || this.isP(r.next, '.') || this.isP(r.next, '[') || this.isP(r.next, '(')) return this.raw(i);
    if (r.kind === 'unknown') {
      if (this.env.usesDictionary) this.undecided(r.name, this.toks[i].line, `"in ${r.name}"`);
      return this.raw(i);
    }
    const from = this.operandStart(i, lo);
    if (from >= i || r.next > hi) throw new ExprError('"in" without an operand');
    return { text: '', next: r.next, wrap: { from, before: `${r.text()}.has(`, after: ')' } };
  }

  /** The attribute name after the `@` at `j` as a call argument: `"a"`, `"*"` or the rewritten `[e]` expression. */
  private e4xAttributeName(j: number, hi: number): { arg: string; next: number } {
    const n = this.toks[j + 1];
    if (n === undefined) throw new ExprError('E4X "@" without a name');
    if (n.kind === 'id') return { arg: JSON.stringify(n.text), next: j + 2 };
    if (n.kind === 'punct' && n.text === '*') return { arg: '"*"', next: j + 2 };
    if (n.kind === 'punct' && n.text === '[') {
      const close = this.closeOf(j + 1, hi);
      if (close <= j + 2) throw new ExprError('E4X "@[]" without a name');
      return { arg: this.range(j + 2, close).trim(), next: close + 1 };
    }
    throw new ExprError(`E4X "@${n.text}" is not supported`);
  }

  /** `.@a` read (`.$attr("a")`) or `.@a = v` written (`.$setAttr("a", v)`); the `.` is at `i` (translate D11). */
  private e4xAttribute(i: number, hi: number): Parsed {
    const a = this.e4xAttributeName(i + 1, hi);
    const op = this.toks[a.next];
    if (op !== undefined && op.kind === 'punct' && op.text === '=') {
      const end = this.assignmentEnd(a.next + 1, hi);
      if (end === a.next + 1) throw new ExprError('E4X attribute assignment without a value');
      return { text: `.$setAttr(${a.arg}, ${this.range(a.next + 1, end).trim()})`, next: end };
    }
    if (op !== undefined && op.kind === 'punct' && (ASSIGN_OPS.has(op.text) || op.text === '++' || op.text === '--')) {
      throw new ExprError(`"${op.text}" on an E4X attribute is not supported`);
    }
    return { text: `.$attr(${a.arg})`, next: a.next };
  }

  /** `..a`, `..*`, `..@a`, `..@*` at `i` become `.$descendants("a")` (`"*"`, `"@a"`, `"@*"`) (translate D11). */
  private e4xDescendants(i: number, hi: number): Parsed {
    const n = this.toks[i + 1];
    let name: string | null = null;
    let next = i + 2;
    if (n !== undefined && n.kind === 'id') name = n.text;
    else if (n !== undefined && n.kind === 'punct' && n.text === '*') name = '*';
    else if (n !== undefined && n.kind === 'punct' && n.text === '@') {
      const a = this.toks[i + 2];
      if (a !== undefined && (a.kind === 'id' || (a.kind === 'punct' && a.text === '*'))) name = `@${a.text}`;
      next = i + 3;
    }
    if (name === null || next > hi) throw new ExprError(`E4X "..${n?.text ?? ''}" is not supported`);
    this.noE4xStore(next, '..');
    return { text: `.$descendants(${JSON.stringify(name)})`, next };
  }

  /** True while the tokens of an E4X filter predicate are rewritten (bare names may be the item's). */
  private inE4xFilter = false;

  /** `.(pred)` at `i` becomes `.$filter((__e: any) => pred')`; see e4xFilterName and the bare `@` in step. */
  private e4xFilter(i: number, hi: number): Parsed {
    const close = this.closeOf(i + 1, hi);
    if (close <= i + 2) throw new ExprError('E4X ".()" without a predicate');
    const saved = this.inE4xFilter;
    this.inE4xFilter = true;
    let pred: string;
    try {
      pred = this.range(i + 2, close).trim();
    } finally {
      this.inE4xFilter = saved;
    }
    this.noE4xStore(close + 1, '.(');
    return { text: `.$filter((__e: any) => ${pred})`, next: close + 1 };
  }

  /**
   * A bare name inside a filter predicate: E4X looks it up in the item first. A called XML method (`name()`) is the
   * item's; a name that is no local, member, class or global is the item's child. Locals and members win (a limit).
   */
  private e4xFilterName(i: number): Parsed | null {
    const t = this.toks[i];
    if (!isReference(this.toks, i) || this.locals.has(t.text)) return null;
    if (XML_METHOD_NAMES.has(t.text) && this.isP(i + 1, '(')) return { text: `__e.${t.text}`, next: i + 1 };
    const member = this.member;
    if (member === null || this.env.bareRename.has(t.text)) return null;
    const r = resolveIdentifier(t.text, t.line, {
      tables: this.opts.tables,
      self: selfKey(this.opts.self, member.className),
      className: member.className,
      isStatic: member.isStatic,
      locals: this.locals,
      classNames: this.env.classNames,
      bindingOf: this.env.bindingOf,
    });
    if (r.kind !== 'diagnose' || this.isP(i + 1, '(')) return null;
    return { text: `__e.$child(${JSON.stringify(t.text)})`, next: i + 1 };
  }

  /**
   * An E4X literal `<a b={e1}>{e2}</a>` becomes `xmlLiteral(["<a b=", ">", "</a>"], [e1', e2'])`: the Shim joins the
   * parts with the values (quoted and escaped as attribute values, escaped as text) and parses the result. Each
   * `{e}` is rewritten as an expression of this scope.
   */
  private e4xLiteral(t: Token): string {
    const split = splitXmlLiteral(t.text);
    const values = split.exprs.map((e) => {
      const line = t.line + countNewlines(t.text.slice(0, e.offset));
      const toks = splitAngleTokens(tokenize(e.text))
        .filter((k) => k.kind !== 'comment')
        .map((k) => ({ ...k, line: k.line + line - 1, endLine: k.endLine + line - 1 }));
      if (toks.length === 0) throw new ExprError('E4X literal with an empty "{}"');
      const rw = new ExprRewriter(e.text, toks, this.env, this.locals, this.member, this.localTypes);
      rw.inE4xFilter = this.inE4xFilter;
      const text = rw.run().trim();
      this.diags.push(...rw.diags);
      this.methodValues.push(...rw.methodValues);
      this.importTargets.push(...rw.importTargets);
      this.classUses.push(...rw.classUses);
      return text;
    });
    return `xmlLiteral([${split.parts.map((p) => JSON.stringify(p)).join(', ')}], [${values.join(', ')}])`;
  }

  /** Throws when the token at `k` stores into the E4X query just read: the result is a new XMLList, not a place. */
  private noE4xStore(k: number, form: string): void {
    const op = this.toks[k];
    if (op !== undefined && op.kind === 'punct' && (ASSIGN_OPS.has(op.text) || op.text === '++' || op.text === '--')) {
      throw new ExprError(`"${op.text}" on E4X "${form}" is not supported`);
    }
  }

  /**
   * `x.name` where the receiver is a local typed XML or XMLList (`x`, or `x.a.b` child access from it) and `name` is an
   * XML method name that is not called: the Proxy would give the method, so this reads the child through `$child`.
   */
  private e4xMethodNamedChild(i: number): Parsed | null {
    const t = this.toks[i];
    if (!XML_METHOD_NAMES.has(t.text) || !this.isP(i - 1, '.') || this.isP(i + 1, '(')) return null;
    let r = i - 2;
    while (r >= 2 && this.isP(r - 1, '.') && this.toks[r].kind === 'id' && !XML_METHOD_NAMES.has(this.toks[r].text)) r -= 2;
    const root = this.toks[r];
    if (root === undefined || root.kind !== 'id' || (r > 0 && (this.isP(r - 1, '.') || this.isP(r - 1, '..')))) return null;
    if (!this.locals.has(root.text)) return null;
    const type = (this.localTypes.get(root.text) ?? '').trim();
    if (type !== 'XML' && type !== 'XMLList') return null;
    this.noE4xStore(i + 1, `.${t.text}`);
    return { text: `$child(${JSON.stringify(t.text)})`, next: i + 1 };
  }

  /** `delete R.@a` becomes `R.$deleteAttr("a")` when the operand ends with the attribute; else null. */
  private e4xDeleteAttribute(i: number, hi: number): Parsed | null {
    let depth = 0;
    let at = -1;
    let q = i + 1;
    for (; q < hi; q++) {
      const t = this.toks[q];
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') {
        if (depth === 0) break;
        depth--;
      } else if (depth === 0 && t.text === '.' && this.isP(q + 1, '@')) at = q;
      else if (depth === 0 && t.text !== '.' && t.text !== '@' && t.text !== '*') break;
    }
    if (at < 0) return null;
    const a = this.e4xAttributeName(at + 1, hi);
    if (a.next !== q) return null;
    return { text: `${this.range(i + 1, at).trim()}.$deleteAttr(${a.arg})`, next: a.next };
  }

  /** True when the key tokens `[lo, hi)` are names, literals and member access only (no call, no side effect). */
  private simpleKey(lo: number, hi: number): boolean {
    for (let q = lo; q < hi; q++) {
      const t = this.toks[q];
      if (t.kind === 'punct' && t.text !== '.') return false;
    }
    return true;
  }

  /** End of the assignment value that starts at `from`: before a depth-0 `,`, an unmatched `?:` colon or a closing bracket. */
  private assignmentEnd(from: number, hi: number): number {
    let depth = 0;
    let pending = 0;
    for (let q = from; q < hi; q++) {
      const t = this.toks[q];
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') {
        if (depth === 0) return q;
        depth--;
      } else if (depth === 0) {
        if (t.text === '?') pending++;
        else if (t.text === ':') {
          if (pending === 0) return q;
          pending--;
        } else if (t.text === ',' || t.text === ';') return q;
      }
    }
    return hi;
  }
  /** `delete` is kept as a JavaScript `delete` of a property; `delete x` of a plain name is not translatable. */
  private checkDelete(i: number): void {
    const operand = this.toks[i + 1];
    const named = operand !== undefined && operand.kind === 'id' && (this.isP(i + 2, '.') || this.isP(i + 2, '['));
    if (!named) throw new ExprError('"delete" of something other than a property access cannot be translated');
  }

  /** Start of the left operand of the type operator at `i`: after the nearest looser operator or open bracket, but not before `lo`. */
  private operandStart(i: number, lo: number): number {
    let depth = 0;
    for (let q = i - 1; q >= lo; q--) {
      const t = this.toks[q];
      if (t.kind === 'punct') {
        if (t.text === ')' || t.text === ']' || t.text === '}') depth++;
        else if (t.text === '(' || t.text === '[' || t.text === '{') {
          if (depth === 0) return q + 1;
          depth--;
        } else if (depth === 0 && OPERAND_STOPS.has(t.text)) return q + 1;
      } else if (t.kind === 'id' && depth === 0 && OPERAND_STOP_WORDS.has(t.text)) {
        return q + 1;
      }
    }
    return lo;
  }

  private typeOperator(i: number, lo: number): Parsed {
    const word = this.toks[i].text;
    if (i + 1 >= this.toks.length) throw new ExprError(`"${word}" without a type`);
    const rhs = parseType(this.toks, i + 1, this.chainOfType);
    if (rhs === null) throw new ExprError(`unsupported type after "${word}"`);
    if (word !== 'as' && this.isP(rhs.next, '(')) {
      // `x is Class(c)`: the right operand is an expression (a cast or call) that gives the class, not a type name.
      const from = this.operandStart(i, lo);
      if (from >= i) throw new ExprError(`"${word}" without an operand`);
      const close = this.closeOf(rhs.next, this.toks.length);
      // `Class(c)` casts c to Class, which gives c itself; JavaScript has no `Class` to call.
      const castOnly = rhs.next === i + 2 && this.toks[i + 1].text === 'Class' && !this.locals.has('Class');
      if (castOnly && close === rhs.next + 1) throw new ExprError(`"${word} Class()" without an argument`);
      const cls = castOnly ? this.range(rhs.next + 1, close) : this.range(i + 1, close + 1);
      return { text: '', next: close + 1, wrap: { from, before: 'isInstanceOf(', after: `, ${cls})` } };
    }
    if (word !== 'as') {
      const first = this.toks[i + 1].text;
      const single = rhs.next === i + 2;
      if (single && (first === 'Array' || first === 'Class')) {
        const from = this.operandStart(i, lo);
        if (from >= i) throw new ExprError(`"${word} ${first}" without an operand`);
        return first === 'Array'
          ? { text: '', next: rhs.next, wrap: { from, before: 'Array.isArray(', after: ')' } }
          : { text: '', next: rhs.next, wrap: { from, before: '(typeof ', after: ' === "function")' } };
      }
      if (single && word === 'is' && PRIMITIVE_IS_TYPES.has(first)) {
        // A primitive is no instance in JS: `is` tests the value's type, as AVM2 does.
        const from = this.operandStart(i, lo);
        if (from >= i) throw new ExprError(`"${word} ${first}" without an operand`);
        const wrap =
          first === 'int'
            ? { before: '((v: any): boolean => typeof v === "number" && (v | 0) === v)(', after: ')' }
            : first === 'uint'
              ? { before: '((v: any): boolean => typeof v === "number" && v >>> 0 === v)(', after: ')' }
              : { before: 'isInstanceOf(', after: `, ${first})` };
        return { text: '', next: rhs.next, wrap: { from, ...wrap } };
      }
      if (single && PRIMITIVE_IS_TYPES.has(first)) {
        throw new ExprError(`"${word} ${first}" cannot be translated to instanceof`);
      }
      if (first === 'Vector') {
        throw new ExprError(`"${word} Vector" cannot be translated to instanceof`);
      }
    }
    if (word === 'is' && rhs.next === i + 2 && this.locals.has(this.toks[i + 1].text)) {
      // The class is a value held in a variable: JS instanceof is false for primitives, so the shim decides.
      const from = this.operandStart(i, lo);
      if (from >= i) throw new ExprError(`"${word} ${this.toks[i + 1].text}" without an operand`);
      return { text: '', next: rhs.next, wrap: { from, before: 'isInstanceOf(', after: `, ${this.toks[i + 1].text})` } };
    }
    const asName = this.toks[i + 1].text;
    if (word === 'as' && rhs.next === i + 2 && this.toks[i + 1].kind === 'id' && rhs.text === asName && !AS_CAST_ONLY_TYPES.has(asName) && !this.locals.has(asName)) {
      // AS3 `x as C` is null when x is no C (`if (getChildAt(i) as Body)` skips a plain Shape); a TS cast is not.
      const from = this.operandStart(i, lo);
      if (from >= i) throw new ExprError(`"as ${rhs.text}" without an operand`);
      let value = rhs.text;
      const target = this.env.targetOfBinding.get(value);
      if (target !== undefined) {
        this.noteUse(target);
        if (this.env.cut.has(target)) value = cutRead(target);
      }
      const before = `((v: any): ${rhs.text} => (v instanceof ${value} ? v : null))(`;
      return { text: '', next: rhs.next, wrap: { from, before, after: ')' } };
    }
    const kw = word === 'as' ? 'as' : 'instanceof';
    let text = rhs.text;
    if (word !== 'as' && rhs.next === i + 2) {
      const target = this.env.targetOfBinding.get(text);
      if (target !== undefined && !this.locals.has(text)) {
        this.noteUse(target);
        if (this.env.cut.has(target)) text = cutRead(target);
      }
    }
    return { text: kw + this.gap(i) + text, next: rhs.next };
  }

  /**
   * `<chain>.parent.<member>` with `<chain>` an identifier chain: wrap the part up
   * to and including `parent` as `(<chain>.parent as any)` and report one loose-type.
   */
  private parentChain(i: number, head: string): Parsed | null {
    let j = i;
    while (this.isP(j + 1, '.') && this.toks[j + 2] !== undefined && this.toks[j + 2].kind === 'id') j += 2;
    for (let k = i + 2; k < j; k += 2) {
      if (this.toks[k].text !== 'parent') continue;
      const line = this.toks[k].line;
      const member = this.toks[k + 2].text;
      this.diags.push({
        kind: 'loose-type',
        line,
        message: `".parent.${member}" is not statically typed; parent is cast to any`,
      });
      const text = `(${head}${this.src.slice(this.toks[i].end, this.toks[k].end)} as any)`;
      return { text, next: k + 1 };
    }
    return null;
  }
}
