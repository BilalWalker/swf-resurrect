// TypeScript emitter (design 1.3, 1.5). Pure: no node:* imports, no regular expressions.
//
// emitTs walks the scanner's structure nodes and assembles output text, LineSpan[]
// and Diagnostic[]. Token-level work (expression and type rewriting) is delegated
// to a `Rewriter` callback so rewrite.ts (task 7.1) can plug in. Constructor
// reordering and bind statements (task 8.1) plug in through `EmitHooks`.
//
// Contract with the callbacks:
//  - Token slices refer to the NORMALISED source (see normalizeNewlines) and may
//    contain comment tokens. `>>` and `>>>` are single tokens; rewriters that read
//    generics must run `splitAngleTokens` on the slice first.
//  - A rewriter reports "cannot translate this" by returning `unsupported`. The
//    emitter then rolls back everything the enclosing statement or member wrote and
//    emits that construct as `// AS3:` comments with one unsupported-construct
//    Diagnostic. Callbacks never need to know about spans.

import { normalizeNewlines, tokenize } from './tokenizer';
import type { Token } from './tokenizer';
import { childBodies, functionExprsOf, scan } from './scanner';
import { coerceToDeclared } from './intCoerce';
import type { FunctionExprNode } from './scanner';
import { collectFunctionLocals, collectFunctionLocalTypes } from './implicitThis';
import { moduleSafeName } from './moduleReserved';
import type {
  AccessorNode, Body, ClassNode, Declarator, FieldNode, InterfaceNode, MethodNode, Node, Param,
  StatementNode, TokRange, UnsupportedNode, VarDecl,
} from './scanner';
import type { Diagnostic, LineSpan } from './types';

export interface TokenSlice {
  source: string;
  tokens: readonly Token[];
  /** Half-open range of indices into `tokens`. */
  from: number;
  to: number;
}

export type TypeRole = 'field' | 'param' | 'rest' | 'local' | 'return' | 'accessor';

export interface RewriteContext {
  /** 1-based line the construct starts on (used for Diagnostics when there are no tokens). */
  line: number;
  /** Set for `type`; absent for expressions. */
  role?: TypeRole;
  /** Names of the enclosing function's parameters and local variables (empty outside functions). */
  locals?: ReadonlySet<string>;
  /** Declared type text of those parameters and locals ('' when not annotated). */
  localTypes?: ReadonlyMap<string, string>;
  /** True when the enclosing function's own body has a `return <expr>` (set for return types). */
  hasValueReturn?: boolean;
  /** The class member being emitted (method, accessor or field initialiser); absent outside a class. */
  member?: MemberContext;
  /**
   * The text of the function expression that starts at the `function` token `tok` (an arrow function) and its last
   * token, or null when the scan did not read one there.
   */
  functionExpr?(tok: Token): { text: string; end: Token } | null;
}

export interface MemberContext {
  isStatic: boolean;
  /** True for the initialiser of an instance field (it runs right after `super` returns). */
  fieldInit?: boolean;
  /** Simple name of the enclosing class. */
  className: string;
}

export interface RewriteResult {
  text: string;
  diagnostics?: Diagnostic[];
  /** Set to make the enclosing statement or member unsupported (text is then ignored). */
  unsupported?: string;
}

/**
 * A function body with its local function declarations first: AS3 hoists them to the top of the function, and they
 * are written as `const name = (...) => {...}`, which is defined only from its line on.
 */
function hoistFunctions(nodes: readonly Node[]): readonly Node[] {
  const fns = nodes.filter((n) => n.kind === 'statement' && n.stmt === 'function');
  return fns.length === 0 ? nodes : [...fns, ...nodes.filter((n) => !fns.includes(n))];
}

/** Members of an AS3 Array (and of Object); any other `a.name` read makes `a` a bag of named values. */
/** The values `for each` walks in a value of unknown type: a Map's (Dictionary), an array's elements, an object's own values. */
/** The Shim class for flash.utils.Proxy (as3-coverage D21). */
export const PROXY_SHIM_NAME = 'flash_utils_Proxy';

/** The values `for each (v in o)` walks for an untyped o; a flash.utils.Proxy answers through nextValue (D21). */
export const FOR_EACH_VALUES =
  '((o: any): any[] => o instanceof Map ? [...o.values()] : Array.isArray(o) ? o : isFlashProxy(o) ? proxyValues(o) : Object.values(o ?? {}))';

const ARRAY_MEMBERS: ReadonlySet<string> = new Set([
  'length', 'push', 'pop', 'shift', 'unshift', 'slice', 'splice', 'concat', 'join', 'reverse', 'sort', 'sortOn',
  'indexOf', 'lastIndexOf', 'every', 'some', 'forEach', 'map', 'filter', 'toString', 'toLocaleString', 'valueOf',
  'hasOwnProperty', 'propertyIsEnumerable', 'isPrototypeOf', 'setPropertyIsEnumerable', 'constructor', 'insertAt', 'removeAt',
]);

export interface Rewriter {
  /** An expression (a condition, an initialiser, a whole expression statement, ...). */
  expression(slice: TokenSlice, ctx: RewriteContext): RewriteResult;
  /**
   * A type annotation (the tokens after the colon), or `null` when there is none.
   * Return '' to emit no annotation.
   */
  type(slice: TokenSlice | null, ctx: RewriteContext): RewriteResult;
  /**
   * AS3 default value text for an instance field declared without initialiser, or
   * `null` when the field is emitted with `declare` instead (design 1.5). Absent:
   * fields are emitted as written.
   */
  fieldDefault?(type: TokenSlice | null): string | null;
  /** Length of the forced-import list; saved in a statement's rollback mark. */
  forcedMark?(): number;
  /** Truncate the forced-import list to a length from `forcedMark`. */
  forcedRollback?(mark: number): void;
  /**
   * True when the name is a translated subclass of the Shim Dictionary whose construction runs nothing of its own
   * (design D42, amended). Absent: false.
   */
  isPlainDictionaryClass?(name: string): boolean;
  /**
   * Requirement 18.6 as amended (real-games D42): whether `name`, written before `super()` in a constructor of
   * `className`, is a field of that class (`own`), a field of a translated ancestor (`inherited`), or neither (an
   * accessor, a Shim member, unknown): null keeps the field assigned after the call only. Absent: null.
   */
  preSuperField?(className: string, name: string): 'own' | 'inherited' | null;
  /** The value an inherited field has before its class's constructor runs, as text (see instanceStartValue); null when unknown. */
  inheritedStartValue?(className: string, name: string): string | null;
  /** True when the expression is a whole receiver typed Dictionary (a local, a field, `this.f`). */
  isDictionary?(slice: TokenSlice, ctx: RewriteContext): boolean;
  /** True when the slice is one name declared `*`, `Object` or untyped. */
  isUntyped?(slice: TokenSlice, ctx: RewriteContext): boolean;
  /** Classes that expressions kept so far want imported, in source order. */
  forcedTargets?(): readonly string[];
  /** Value uses of imported classes that expressions kept so far (import-cycle analysis, Requirement 37). */
  classUses?(): ReadonlyArray<{ target: string; cuttable: boolean }>;
}

/** Copies source text unchanged. Used until rewrite.ts exists, and in tests. */
export const identityRewriter: Rewriter = {
  expression: (s) => ({ text: sliceText(s) }),
  type: (s) => ({ text: s === null ? '' : sliceText(s) }),
};

function sliceText(s: TokenSlice): string {
  return s.source.slice(s.tokens[s.from].start, s.tokens[s.to - 1].end);
}

/** A field read in the arguments of super(...): evaluated into a local before the call, assigned after it (D14). */
export interface SuperHoist {
  decl: Declarator;
  /** The constructor body assigns the field (matters for a field without initialiser). */
  bodyAssigns: boolean;
}

function isIdentChar(c: string | undefined): boolean {
  return c !== undefined && ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_' || c === '$');
}

/** Replaces each 	his.<name> that is a whole member access by local. */
function replaceThisField(line: string, name: string, local: string): string {
  const pat = 'this.' + name;
  let out = '';
  let from = 0;
  for (;;) {
    const at = line.indexOf(pat, from);
    if (at < 0) break;
    const before = line[at - 1];
    const after = line[at + pat.length];
    const whole = !isIdentChar(before) && before !== '.' && !isIdentChar(after);
    out += line.slice(from, at) + (whole ? local : pat);
    from = at + pat.length;
  }
  return out + line.slice(from);
}

export type BodyItem =
  | { kind: 'node'; node: Node }
  | { kind: 'super'; node: Node; hoists: SuperHoist[] }
  /** A `super(...)` statement nested in the constructor body, emitted here; at its own place it becomes `;`. */
  | { kind: 'movedSuper'; node: Node; drop?: boolean }
  | { kind: 'generated'; text: string }
  /**
   * Top-level statements that AS3 runs before `super(...)` (they compute its arguments). Emitted before the call
   * when they need no `this` but field reads and writes (those go through `__pre_<f>` locals and are assigned
   * after the call); else emitted after the binds, as before.
   */
  | { kind: 'preSuper'; nodes: Node[] };

export interface EmitHooks {
  /** Lines emitted at the top of the file (the generated imports), in order. */
  importLines?(nodes: readonly Node[]): string[];
  /**
   * Replace a class constructor body. `ctor` is null when the class has none; a
   * non-null result then synthesises `constructor() { ... }`. Return null to keep
   * the constructor exactly as written.
   */
  constructorBody?(cls: ClassNode, ctor: MethodNode | null): BodyItem[] | null;
  /** Signature line of a synthesised constructor, without the opening brace. Default: `constructor()`. */
  syntheticConstructorHead?(cls: ClassNode): string;
  /**
   * Text of a generated instance member placed first in the class body (may hold `\n`, with its own
   * indentation relative to the member), or null for none. Used by the field form of method binds.
   */
  firstInstanceMember?(cls: ClassNode): string | null;
  /** Names of the frame-1 children of the class's linked symbol; fields so named are not initialised. */
  childFieldNames?(cls: ClassNode): ReadonlySet<string> | null;
  /** The name emitted for an instance member of the class (a private renamed because an ancestor declares the name). */
  memberName?(cls: ClassNode, name: string): string;
  /** Qualified_Name written into the token of an interface (design 21.5). Default: the simple name. */
  interfaceQualifiedName?(simple: string): string;
  /**
   * Whether an ancestor gives instances of the class the `half` of accessor `name`: false when no ancestor does,
   * null when it cannot be told (the Shim). Default: null.
   */
  inheritedAccessorHalf?(cls: ClassNode, name: string, half: 'get' | 'set'): boolean | null;
}

export interface EmitInput {
  /** Normalised source text (`\n` newlines). */
  source: string;
  tokens: readonly Token[];
  rewriter?: Rewriter;
  hooks?: EmitHooks;
  /**
   * The program can make an XML value (it uses E4X or describeType): String parameters then convert an XML argument
   * to its text on entry. Absent: true.
   */
  xmlValues?: boolean;
}

export interface EmitOutput {
  /** LF endings, one trailing newline, '' when nothing was emitted. */
  text: string;
  spans: LineSpan[];
  diagnostics: Diagnostic[];
}

/** Convenience: normalise, tokenise, scan and emit. */
export function emitFromSource(source: string, rewriter?: Rewriter, hooks?: EmitHooks): EmitOutput {
  const src = normalizeNewlines(source);
  const tokens = tokenize(src);
  const { nodes } = scan(tokens);
  return emitTs(nodes, { source: src, tokens, rewriter, hooks });
}

export function emitTs(nodes: readonly Node[], input: EmitInput): EmitOutput {
  return new Emitter(input).run(nodes);
}

// ---------------------------------------------------------------------------

/** Words the Translation_Report names when the construct is commented out (Requirement 11.2). */
const NAMED_WORDS: readonly string[] = ['Class', 'Dictionary', 'delete', 'flash_proxy'];

/**
 * `reason` followed by the words of NAMED_WORDS (and `is Array`) that occur in the commented-out tokens and
 * that the reason does not already contain. Deterministic: fixed word order.
 */
export function nameConstructs(reason: string, tokens: readonly Token[], range: TokRange): string {
  const found = new Set<string>();
  for (let i = range.from; i < range.to; i++) {
    const t = tokens[i];
    if (t.kind !== 'id') continue;
    if (NAMED_WORDS.includes(t.text)) found.add(t.text);
    else if (t.text === 'is' || t.text === 'instanceof') {
      const next = tokens.slice(i + 1, range.to).find((x) => x.kind !== 'comment');
      if (next !== undefined && next.kind === 'id' && next.text === 'Array') found.add('is Array');
    }
  }
  const words = ['is Array', ...NAMED_WORDS].filter((w) => found.has(w) && !reason.includes(w));
  return words.length === 0 ? reason : `${reason} (names: ${words.join(', ')})`;
}

/** Diagnostic of a loop left out because it holds a `§§goto` (real-games Requirement 19.2). */
export const LOOP_GOTO_REASON =
  'FFDec could not decompile the jumps of this loop (§§goto); the loop is left out, since without the jump that leaves it the loop could run forever';

/** Parameter types whose slot cannot hold null: AVM2 coerces undefined to their own default, not to null (14.6). */
const NO_NULL_PARAM_TYPES: ReadonlySet<string> = new Set(['*', 'int', 'uint', 'Number', 'Boolean', 'void']);
const LITERAL_WORDS: ReadonlySet<string> = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity']);
const LITERAL_PUNCT: ReadonlySet<string> = new Set(['-', '+', '[', ']', '{', '}', ',', ':']);

class UnsupportedSignal extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

const MODIFIER_ORDER: readonly string[] = ['public', 'private', 'protected', 'static', 'override'];

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function escapeComment(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13) out += '\\r';
    else if (c === 0x2028) out += '\\u2028';
    else if (c === 0x2029) out += '\\u2029';
    else out += text[i];
  }
  return out;
}

class Emitter {
  private lines: string[] = [];
  private spans: LineSpan[] = [];
  private readonly diags: Diagnostic[] = [];
  private readonly source: string;
  private readonly tokens: readonly Token[];
  private readonly rw: Rewriter;
  private readonly xmlValues: boolean;
  private readonly hooks: EmitHooks;
  /** Facts about the function being emitted, passed to the Rewriter. */
  private fn: { locals: ReadonlySet<string>; localTypes: ReadonlyMap<string, string>; hasValueReturn: boolean } | null = null;
  /** Locals of the current function whose declaration was left untranslated: a statement that uses one is too. */
  private dropped = new Set<string>();
  /** Locals of the current function declared by a translated declaration or a parameter: never dropped. */
  private declaredOk = new Set<string>();
  /** Getters of the class being emitted, by name (for the accessor type check). */
  private getters: ReadonlyMap<string, AccessorNode> = new Map();
  /** The member being emitted, for implicit-this resolution. */
  private member: MemberContext | null = null;
  private curClass: ClassNode | null = null;
  /** Instance fields of the class being emitted whose initialiser moved into the constructor (D14). */
  private hoisted: ReadonlySet<string> = new Set();
  /** Nested `super(...)` statements already emitted at the top of their constructor (BodyItem movedSuper). */
  private readonly movedSupers = new Set<Node>();
  /** Lazy static initialisers of the class being emitted: `Cls.__s_name = <init>;`, in declaration order. */
  private lazyStatics: string[] = [];
  /** The class being emitted has statements in its body: every static is then set in `__clinit`, with them. */
  private classStatements = false;
  /** Instance fields of the class being emitted whose constant value lives on the prototype: [emitted name, value]. */
  private protoDefaults: Array<[string, string]> = [];
  /** Collection fields created on first use (D42, amended): emitted name and initialiser text. */
  private protoLazy: Array<[string, string]> = [];
  /** Class whose body is being emitted (its AS3 name), for the pre-super field rule. */
  private preSuperClass: string | null = null;
  /** Fields a constructor of the class being emitted writes before `super()` and shows to the base constructors. */
  private preSuperShown: string[] = [];
  /**
   * Fields of the class being emitted whose computed initialiser its constructor runs before `super()` (Requirement
   * 18.6, owner decision 19), by emitted name: such a field is emitted as `declare`.
   */
  private preInit = new Set<string>();
  /** The emitted line of each plain initialised instance field of the class, and the `declare` form that replaces it. */
  private fieldLines = new Map<string, { at: number; declare: string }>();
  /** The field lines replaced for `preInit`, to put back when the constructor is rolled back as unsupported. */
  private preInitUndo: Array<{ at: number; text: string }> = [];
  /** Nested `super(...)` statements of a class without a base (no TypeScript there); emitted as `;`. */
  private readonly droppedSupers = new Set<Node>();

  constructor(input: EmitInput) {
    this.source = input.source;
    this.tokens = input.tokens;
    this.rw = input.rewriter ?? identityRewriter;
    this.xmlValues = input.xmlValues ?? true;
    this.hooks = input.hooks ?? {};
  }

  run(nodes: readonly Node[]): EmitOutput {
    const imports = this.hooks.importLines?.(nodes) ?? [];
    if (imports.length > 0) {
      for (const l of imports) this.lines.push(l);
      this.lines.push('');
    }
    this.nodeList(nodes, 0, null);
    while (this.lines.length > 0 && this.lines[this.lines.length - 1] === '') this.lines.pop();
    this.spans.sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine || cmp(a.kind, b.kind));
    this.diags.sort((a, b) => a.line - b.line || cmp(a.kind, b.kind) || cmp(a.message, b.message));
    const text = this.lines.length === 0 ? '' : this.lines.join('\n') + '\n';
    return { text, spans: this.spans, diagnostics: this.diags };
  }

  // -- output helpers ------------------------------------------------------

  private ind(d: number): string {
    return '  '.repeat(d);
  }

  private push(d: number, text: string): void {
    const parts = text.split('\n');
    this.lines.push(this.ind(d) + parts[0]);
    for (let i = 1; i < parts.length; i++) this.lines.push(parts[i]);
  }

  private span(startLine: number, endLine: number, kind: LineSpan['kind']): void {
    this.spans.push({ startLine, endLine, kind });
  }

  private blankBefore(): void {
    const last = this.lines[this.lines.length - 1];
    if (last !== undefined && last !== '' && !last.endsWith('{')) this.lines.push('');
  }

  private slice(r: TokRange): TokenSlice {
    return { source: this.source, tokens: this.tokens, from: r.from, to: r.to };
  }

  private take(res: RewriteResult): string {
    if (res.unsupported !== undefined) throw new UnsupportedSignal(res.unsupported);
    if (res.diagnostics) for (const d of res.diagnostics) this.diags.push(d);
    return res.text;
  }

  private expr(r: TokRange): string {
    const line = this.tokens[r.from].line;
    return this.take(this.rw.expression(this.slice(r), {
      line, locals: this.fn?.locals, localTypes: this.fn?.localTypes, member: this.member ?? undefined,
      functionExpr: (tok: Token) => this.functionExpr(tok),
    }));
  }

  private type(r: TokRange | null, line: number, role: TypeRole): string {
    const ctx: RewriteContext = {
      line, role, locals: this.fn?.locals, hasValueReturn: this.fn?.hasValueReturn, member: this.member ?? undefined,
    };
    return this.take(this.rw.type(r === null ? null : this.slice(r), ctx));
  }

  /** Type text without keeping its Diagnostics (used to compare accessor types). */
  private typeQuiet(r: TokRange | null, line: number, role: TypeRole): string {
    const res = this.rw.type(r === null ? null : this.slice(r), { line, role });
    if (res.unsupported !== undefined) throw new UnsupportedSignal(res.unsupported);
    return res.text;
  }

  /** True when `nodes` (and nested statement bodies) contain `return <expr>`. */
  private hasValueReturn(nodes: readonly Node[]): boolean {
    for (const n of nodes) {
      if (n.kind === 'statement') {
        if (n.stmt === 'return' && n.expr !== null) return true;
        if (childBodies(n).some((b) => this.hasValueReturn(b.nodes))) return true;
      } else if (n.kind === 'unsupported') {
        // Conservative: a return with a value inside commented-out code still counts.
        for (let i = n.range.from; i < n.range.to; i++) {
          const t = this.tokens[i];
          if (t.kind !== 'id' || t.text !== 'return') continue;
          let j = i + 1;
          while (j < n.range.to && this.tokens[j].kind === 'comment') j++;
          const nx = this.tokens[j];
          if (j < n.range.to && !(nx.kind === 'punct' && (nx.text === ';' || nx.text === '}'))) return true;
        }
      }
    }
    return false;
  }

  // -- node walk -----------------------------------------------------------

  private nodeList(nodes: readonly Node[], d: number, cls: ClassNode | null): void {
    for (const n of nodes) this.node(n, d, cls, '');
  }

  private node(n: Node, d: number, cls: ClassNode | null, prefix: string): void {
    switch (n.kind) {
      case 'comment': {
        this.span(n.startLine, n.endLine, 'comment');
        this.push(d, this.tokens[n.tokenIdx].text);
        return;
      }
      case 'import':
      case 'metadata':
        this.span(n.startLine, n.endLine, 'dropped');
        return;
      case 'package': {
        this.span(n.startLine, n.openLine, 'structural');
        this.nodeList(n.body, d, null);
        this.span(n.closeLine, n.closeLine, 'structural');
        return;
      }
      case 'unsupported':
        this.unsupported(n, n.reason, d, prefix);
        return;
      default:
        break;
    }
    const usesDropped = n.kind === 'statement' ? this.droppedUse(n) : null;
    if (usesDropped !== null) {
      this.unsupported(n, `uses "${usesDropped}", whose declaration is not translated`, d, prefix);
      return;
    }
    const mark = { l: this.lines.length, s: this.spans.length, d: this.diags.length, f: this.rw.forcedMark?.() ?? 0 };
    try {
      this.supported(n, d, cls, prefix);
    } catch (e) {
      if (!(e instanceof UnsupportedSignal)) throw e;
      this.lines.length = mark.l;
      this.spans.length = mark.s;
      this.diags.length = mark.d;
      this.rw.forcedRollback?.(mark.f);
      this.unsupported(n, e.reason, d, prefix);
      return;
    }
    if (n.kind === 'statement' && this.fn !== null) {
      for (const dc of n.decl?.declarators ?? []) {
        this.declaredOk.add(dc.name);
        this.dropped.delete(dc.name);
      }
    }
    if (n.trailing !== undefined && this.lines.length > 0) {
      this.lines[this.lines.length - 1] += ' ' + this.tokens[n.trailing].text;
    }
  }

  private supported(n: Exclude<Node, UnsupportedNode>, d: number, cls: ClassNode | null, prefix: string): void {
    switch (n.kind) {
      case 'class': return this.classNode(n, d);
      case 'interface': return this.interfaceNode(n, d);
      case 'field': return this.fieldNode(n, d);
      case 'method':
      case 'accessor':
        return this.functionNode(n, d, cls, null);
      case 'statement': return this.statement(n, d, prefix);
      default: return;
    }
  }

  // -- unsupported ---------------------------------------------------------

  private endOffset(n: Node): number {
    if (n.trailing !== undefined) return this.tokens[n.trailing].end;
    return this.tokens[n.range.to - 1].end;
  }

  /** The first dropped local that the header of `n` reads or writes (not its bodies), or null. */
  private droppedUse(n: StatementNode): string | null {
    if (this.fn === null || this.dropped.size === 0) return null;
    const ranges: TokRange[] = [];
    for (const r of [n.expr, n.init, n.step, n.lhs, n.iterable]) if (r !== null) ranges.push(r);
    for (const dc of n.decl?.declarators ?? []) if (dc.init !== null) ranges.push(dc.init);
    for (const c of n.cases ?? []) if (c.test !== null) ranges.push(c.test);
    for (const r of ranges) {
      for (let k = r.from; k < r.to; k++) {
        const t = this.tokens[k];
        if (t.kind !== 'id' || !this.dropped.has(t.text)) continue;
        let q = k - 1;
        while (q >= 0 && this.tokens[q].kind === 'comment') q--;
        const prev = this.tokens[q];
        if (prev !== undefined && prev.kind === 'punct' && (prev.text === '.' || prev.text === '::')) continue;
        return t.text;
      }
    }
    return null;
  }

  /** Inside a function, the names an untranslated `var`/`const` statement declares become dropped locals. */
  private noteDroppedDecl(n: Node): void {
    if (this.fn === null) return;
    if (n.kind === 'statement') {
      for (const dc of n.decl?.declarators ?? []) if (!this.declaredOk.has(dc.name)) this.dropped.add(dc.name);
      return;
    }
    if (n.kind !== 'unsupported') return;
    // `var a:T = x, b:T` as raw tokens: the name after `var`/`const` and after each depth-0 `,`.
    let k = n.range.from;
    while (k < n.range.to && this.tokens[k].kind === 'comment') k++;
    const first = this.tokens[k];
    if (first === undefined || first.kind !== 'id' || (first.text !== 'var' && first.text !== 'const')) return;
    let depth = 0;
    let expectName = true;
    for (k++; k < n.range.to; k++) {
      const t = this.tokens[k];
      if (t.kind === 'comment') continue;
      if (expectName) {
        if (t.kind === 'id' && !this.declaredOk.has(t.text)) this.dropped.add(t.text);
        expectName = false;
        continue;
      }
      if (t.kind !== 'punct') continue;
      if (t.text === '(' || t.text === '[' || t.text === '{') depth++;
      else if (t.text === ')' || t.text === ']' || t.text === '}') depth--;
      else if (depth === 0 && t.text === ',') expectName = true;
      else if (depth === 0 && t.text === ';') break;
    }
  }

  /** True when a token of the range is a `§§goto` that FFDec wrote for a jump it could not decompile. */
  private hasGoto(r: TokRange): boolean {
    for (let i = r.from; i < r.to; i++) if (this.tokens[i].text.startsWith('§§goto')) return true;
    return false;
  }

  private unsupported(n: Node, reason: string, d: number, prefix: string): void {
    this.noteDroppedDecl(n);
    const text = this.source.slice(this.tokens[n.range.from].start, this.endOffset(n));
    const inner = prefix === '' ? d : d + 1;
    if (prefix !== '') this.lines.push(this.ind(d) + prefix + '{');
    for (const l of text.split('\n')) {
      this.lines.push(this.ind(inner) + ('// AS3: ' + escapeComment(l)).trimEnd());
    }
    if (prefix !== '') this.lines.push(this.ind(d) + '}');
    this.span(n.startLine, n.endLine, 'unsupported');
    this.diags.push({ kind: 'unsupported-construct', line: n.startLine, message: nameConstructs(reason, this.tokens, n.range) });
  }

  // -- classes and members -------------------------------------------------

  private classNode(n: ClassNode, d: number): void {
    let head = `export class ${n.name}`;
    if (n.extendsName !== null) head += ` extends ${n.extendsName}`;
    if (n.implementsNames.length > 0) head += ` implements ${n.implementsNames.join(', ')}`;
    this.push(d, head + ' {');
    this.span(n.startLine, n.body.openLine, 'structural');
    const savedClass = this.curClass;
    this.curClass = n;
    try {
      this.proxyFixedNames(n, d);
      this.classBody(n, d);
    } finally {
      this.curClass = savedClass;
    }
    if (n.implementsTokens.length > 0) this.push(d, `declareImplements(${n.name}, ${n.implementsTokens.join(', ')});`);
  }

  /**
   * An exported TypeScript interface plus a token of the same name (design 21.5, D31). An accessor pair is
   * one property (`readonly` for a getter alone); a parameter with a default value is optional.
   */
  private interfaceNode(n: InterfaceNode, d: number): void {
    this.push(d, `export interface ${n.name}${n.extendsNames.length > 0 ? ` extends ${n.extendsNames.join(', ')}` : ''} {`);
    this.span(n.startLine, n.body.openLine, 'structural');
    const savedMember = this.member;
    this.member = null;
    try {
      const groups = new Map<string, Array<MethodNode | AccessorNode>>();
      for (const m of n.members) {
        if (m.kind !== 'accessor') continue;
        groups.set(m.name, [...(groups.get(m.name) ?? []), m]);
      }
      const done = new Set<string>();
      for (const m of n.members) {
        if (m.kind === 'comment') {
          this.node(m, d + 1, null, '');
          continue;
        }
        if (m.kind !== 'method' && m.kind !== 'accessor') continue;
        this.span(m.startLine, m.endLine, 'translated');
        if (m.kind === 'method') {
          this.push(d + 1, `${this.signature(m)};${this.trailingText(m)}`);
        } else if (!done.has(m.name)) {
          done.add(m.name);
          const group = groups.get(m.name) as AccessorNode[];
          this.push(d + 1, this.propertyText(group) + group.map((g) => this.trailingText(g)).join(''));
        }
      }
    } finally {
      this.member = savedMember;
    }
    this.push(d, '}');
    this.span(n.body.closeLine, n.body.closeLine, 'structural');
    const q = this.hooks.interfaceQualifiedName?.(n.name) ?? n.name;
    this.push(d, `export const ${n.name}: AS3InterfaceToken<${n.name}> =`);
    this.push(d + 1, `defineInterface<${n.name}>('${q}', [${n.parentTokens.join(', ')}]);`);
  }

  private trailingText(m: Node): string {
    return m.trailing === undefined ? '' : ' ' + this.tokens[m.trailing].text;
  }

  private signature(m: MethodNode): string {
    const params = m.params.map((p) => {
      const t = this.type(p.type, p.line, p.rest ? 'rest' : 'param');
      return `${p.rest ? '...' : ''}${p.name}${p.init !== null ? '?' : ''}${t === '' ? '' : ': ' + t}`;
    });
    const ret = this.type(m.returnType, m.startLine, 'return');
    return `${m.name}(${params.join(', ')})${ret === '' ? '' : ': ' + ret}`;
  }

  /** One property for the getter and/or setter of a name. The getter's type wins when both exist. */
  private propertyText(group: readonly AccessorNode[]): string {
    const getter = group.find((g) => g.accessor === 'get');
    const setter = group.find((g) => g.accessor === 'set');
    const m = getter ?? (setter as AccessorNode);
    let t: string;
    if (getter !== undefined) {
      t = this.type(getter.returnType, getter.startLine, 'accessor');
      if (setter !== undefined && setter.params.length === 1) {
        const st = this.typeQuiet(setter.params[0].type, setter.params[0].line, 'param');
        if (st !== t) {
          this.diags.push({
            kind: 'loose-type',
            line: setter.startLine,
            message: `setter "${setter.name}" takes ${st} but its getter returns ${t}; using ${t}`,
          });
        }
      }
    } else {
      const p = (setter as AccessorNode).params[0];
      t = p === undefined ? 'any' : this.type(p.type, p.line, 'param');
    }
    return `${getter !== undefined && setter === undefined ? 'readonly ' : ''}${m.name}: ${t};`;
  }

  /**
   * A class that extends the Shim's flash_utils_Proxy lists its instance fields in `_proxyFixedNames`: the Shim sends
   * every name that is not a member of the object to getProperty and setProperty, and a `declare` field does not
   * exist until it is assigned, so `this.f = x` in the constructor would reach setProperty (as3-coverage D21).
   */
  private proxyFixedNames(n: ClassNode, d: number): void {
    if (n.extendsName !== PROXY_SHIM_NAME) return;
    const names: string[] = [];
    for (const m of n.body.nodes) {
      if (m.kind !== 'field' || m.modifiers.indexOf('static') >= 0) continue;
      for (const dc of m.decl.declarators) names.push(JSON.stringify(this.emitName(false, dc.name)));
    }
    if (names.length > 0) this.push(d + 1, `static readonly _proxyFixedNames: readonly string[] = [${names.join(', ')}];`);
  }

  private classBody(n: ClassNode, d: number): void {
    const members = n.body.nodes;
    const getters = new Map<string, AccessorNode>();
    for (const m of members) if (m.kind === 'accessor' && m.accessor === 'get') getters.set(m.name, m);
    this.getters = getters;
    const ctor = members.find((m): m is MethodNode => m.kind === 'method' && m.isConstructor) ?? null;
    const plan = this.hooks.constructorBody?.(n, ctor) ?? null;
    let synthAt = -1;
    if (plan !== null && ctor === null) {
      synthAt = members.findIndex((m) => m.kind === 'method' || m.kind === 'accessor');
      if (synthAt < 0) synthAt = members.length;
    }
    const savedHoisted = this.hoisted;
    const savedLazy = this.lazyStatics;
    this.lazyStatics = [];
    const savedProto = this.protoDefaults;
    this.protoDefaults = [];
    const savedLazy2 = this.protoLazy;
    this.protoLazy = [];
    const savedCur = this.preSuperClass;
    this.preSuperClass = n.name;
    const savedShown = this.preSuperShown;
    this.preSuperShown = [];
    const savedPreInit = this.preInit;
    this.preInit = new Set<string>();
    const savedFieldLines = this.fieldLines;
    this.fieldLines = new Map();
    const savedStatements = this.classStatements;
    this.classStatements = members.some((m) => m.kind === 'statement');
    this.hoisted = new Set((plan ?? []).flatMap((it) => (it.kind === 'super' ? it.hoists.map((h) => h.decl.name) : [])));
    const first = this.hooks.firstInstanceMember?.(n) ?? null;
    if (first !== null) this.push(d + 1, first);
    for (let i = 0; i <= members.length; i++) {
      if (i === synthAt && plan !== null) this.synthConstructor(plan, d + 1, n);
      if (i === members.length) break;
      const m = members[i];
      if (m === ctor && plan !== null) this.node2(m, d + 1, n, plan);
      else if (m.kind === 'statement') this.classStatement(m, d + 1, n);
      else this.node(m, d + 1, n, '');
      if (m.kind === 'accessor') this.inheritedAccessorHalf(m, members, d + 1);
    }
    this.hoisted = savedHoisted;

    if (this.lazyStatics.length > 0) {
      // AS3 initialises a class's statics when the class is first used; JavaScript at module evaluation, before the
      // classes it uses may be defined. Statics with a computed initialiser run here, together and in order, on the
      // first read or write of any of them.
      this.blankBefore();
      this.push(d + 1, 'private static __clinitDone = false;');
      this.push(d + 1, 'private static __clinit(): void {');
      this.push(d + 2, `if (${n.name}.__clinitDone) return;`);
      this.push(d + 2, `${n.name}.__clinitDone = true;`);
      for (const line of this.lazyStatics) this.push(d + 2, line);
      this.push(d + 1, '}');
      if (this.classStatements && !members.some((m) => m.kind === 'field' && m.modifiers.includes('static'))) {
        // No static field runs `__clinit` on first use: the statements run when the module is evaluated.
        this.push(d + 1, `static { ${n.name}.__clinit(); }`);
      }
    }
    this.lazyStatics = savedLazy;
    this.classStatements = savedStatements;
    if (this.protoDefaults.length > 0 || this.protoLazy.length > 0) {
      // AS3 sets every field initialiser before the constructor runs, so a base constructor that calls an override
      // already sees them. A derived TypeScript field is defined only after super() returns, too late, and would also
      // overwrite what the base constructor wrote. A constant value is therefore put on the prototype instead; a fresh
      // collection is made by a prototype accessor on the first read or write, as the instance's own property (D42).
      this.blankBefore();
      this.push(d + 1, 'static {');
      for (const [name, value] of this.protoDefaults) {
        this.push(d + 2, `Object.defineProperty(this.prototype, ${JSON.stringify(name)}, { value: ${value}, writable: true, configurable: true });`);
      }
      for (const [name, value] of this.protoLazy) {
        const own = (v: string): string => `Object.defineProperty(this, ${JSON.stringify(name)}, { value: ${v}, writable: true, enumerable: true, configurable: true })`;
        this.push(d + 2, `Object.defineProperty(this.prototype, ${JSON.stringify(name)}, {`);
        this.push(d + 3, `get() { const v = ${value}; ${own('v')}; return v; },`);
        this.push(d + 3, `set(v: any) { ${own('v')}; },`);
        this.push(d + 3, 'configurable: true,');
        this.push(d + 2, '});');
      }
      this.push(d + 1, '}');
    }
    this.protoDefaults = savedProto;
    this.protoLazy = savedLazy2;
    if (this.preSuperShown.length > 0) {
      // Requirement 18.6 as amended (real-games D42): fields a constructor of this class writes before super() are
      // read with that value by the base constructors while super() runs. One stack per field, shared along the
      // chain (an ancestor that also writes the field made it), holds { p: new.target.prototype, v } while a
      // super() call runs; an accessor here gives the newest entry for the instance's own prototype, else the value
      // the field had without it. Installed once, so no prototype changes while objects are constructed.
      this.blankBefore();
      this.push(d + 1, 'static {');
      this.push(d + 2, 'const proto = this.prototype;');
      this.push(d + 2, 'const shown = (k: string): void => {');
      this.push(d + 3, 'const prev = Object.getOwnPropertyDescriptor(proto, k);');
      this.push(d + 3, 'const key = "__pre$" + k;');
      this.push(d + 3, 'if (!(key in proto)) Object.defineProperty(proto, key, { value: [], writable: true, configurable: true });');
      this.push(d + 3, 'const stack: Array<{ p: object; v: any }> = (proto as any)[key];');
      this.push(d + 3, 'Object.defineProperty(proto, k, {');
      this.push(d + 4, 'get(this: any): any {');
      this.push(d + 5, 'const own = Object.getPrototypeOf(this);');
      this.push(d + 5, 'for (let i = stack.length - 1; i >= 0; i--) if (stack[i].p === own) return stack[i].v;');
      this.push(d + 5, 'if (prev === undefined) return Reflect.get(Object.getPrototypeOf(proto), k, this);');
      this.push(d + 5, 'return prev.get !== undefined ? prev.get.call(this) : prev.value;');
      this.push(d + 4, '},');
      this.push(d + 4, 'set(this: any, v: any): void {');
      this.push(d + 5, 'Object.defineProperty(this, k, { value: v, writable: true, enumerable: true, configurable: true });');
      this.push(d + 4, '},');
      this.push(d + 4, 'configurable: true,');
      this.push(d + 3, '});');
      this.push(d + 2, '};');
      for (const f of this.preSuperShown) this.push(d + 2, `shown(${JSON.stringify(f)});`);
      this.push(d + 1, '}');
    }
    this.preSuperShown = savedShown;
    this.preInit = savedPreInit;
    this.fieldLines = savedFieldLines;
    this.preSuperClass = savedCur;
    if (!members.some((m) => (m.kind === 'method' || m.kind === 'accessor') && m.name === 'toString' && m.modifiers.includes('static'))) {
      // AS3 prints a class as `[class Name]` (`String(C)`, `C.toString()`, concatenation); a JavaScript class prints its
      // source. The name is written as text, so minification cannot change it (D34). mario_crossover_3
      // `StringUtils.readClassData` parses skin, theme and set numbers out of `Class(c).toString()`.
      this.blankBefore();
      this.push(d + 1, `static { Object.defineProperty(this, "toString", { value: () => ${JSON.stringify(`[class ${n.name}]`)}, writable: true, configurable: true }); }`);
    }
    this.push(d, '}');
    this.span(n.body.closeLine, n.body.closeLine, 'structural');
  }

  /**
   * A statement in the class body. AS3 runs it with the static initialisers, in source order, when the class is first
   * used, so its lines go into `__clinit` after the statics declared before it. It is read as code of a static method.
   */
  private classStatement(m: StatementNode, d: number, cls: ClassNode): void {
    const saved = { fn: this.fn, member: this.member, labels: this.labels, dropped: this.dropped, declaredOk: this.declaredOk };
    this.fn = { locals: collectFunctionLocals([], [m]), localTypes: collectFunctionLocalTypes([], [m]), hasValueReturn: false };
    this.member = { isStatic: true, className: cls.name };
    this.labels = [];
    this.dropped = new Set<string>();
    this.declaredOk = new Set<string>();
    const mark = this.lines.length;
    try {
      this.node(m, d, null, '');
    } finally {
      Object.assign(this, saved);
    }
    const ind = this.ind(d);
    for (const line of this.lines.splice(mark)) this.lazyStatics.push(line.startsWith(ind) ? line.slice(ind.length) : line);
  }

  /** Emit the constructor with a replaced body, with the same rollback rule as `node`. */
  private node2(m: Node, d: number, cls: ClassNode, plan: BodyItem[]): void {
    const mark = { l: this.lines.length, s: this.spans.length, d: this.diags.length, f: this.rw.forcedMark?.() ?? 0 };
    try {
      this.functionNode(m as MethodNode, d, cls, plan);
    } catch (e) {
      if (!(e instanceof UnsupportedSignal)) throw e;
      this.lines.length = mark.l;
      this.spans.length = mark.s;
      this.diags.length = mark.d;
      this.rw.forcedRollback?.(mark.f);
      // The constructor is not emitted: the fields it would have initialised keep their own initialisers.
      for (const u of this.preInitUndo) if (u.at < this.lines.length) this.lines[u.at] = u.text;
      this.preInit.clear();
      this.unsupported(m, e.reason, d, '');
    }
    this.preInitUndo = [];
  }

  private synthConstructor(plan: BodyItem[], d: number, cls: ClassNode): void {
    this.blankBefore();
    this.push(d, `${this.hooks.syntheticConstructorHead?.(cls) ?? 'constructor()'} {`);
    this.bodyItems(plan, d + 1);
    this.push(d, '}');
  }

  private bodyItems(items: BodyItem[], d: number): void {
    /** Pre-super statements that need `this`: emitted before the first body statement after the binds. */
    let deferred: Node[] = [];
    /** `this.f = __pre_f;` lines owed once the super call is emitted. */
    let assignBack: string[] = [];
    let superSeen = false;
    for (const it of items) {
      if (it.kind === 'preSuper') {
        const r = this.preSuper(it.nodes, d);
        deferred = r.deferred;
        assignBack = r.assignBack;
        continue;
      }
      if (superSeen && assignBack.length > 0) {
        for (const line of assignBack) this.push(d, line);
        assignBack = [];
      }
      if (it.kind === 'node' && superSeen && deferred.length > 0) {
        for (const n of deferred) this.node(n, d, null, '');
        deferred = [];
      }
      if (it.kind === 'super' || it.kind === 'movedSuper' || (it.kind === 'node' && !superSeen)) superSeen = true;
      if (it.kind === 'generated') this.push(d, it.text);
      else if (it.kind === 'super') this.superItem(it, d);
      else if (it.kind === 'movedSuper') {
        if (it.drop === true) this.droppedSupers.add(it.node);
        else {
          this.push(d, `${this.expr((it.node as StatementNode).expr as TokRange)};`);
          this.movedSupers.add(it.node);
        }
      }
      else this.node(it.node, d, null, '');
    }
    for (const line of assignBack) this.push(d, line);
    for (const n of deferred) this.node(n, d, null, '');
  }

  /**
   * Emits the statements AS3 runs before `super(...)`, with `this.f` field accesses read through `__pre_f` locals,
   * up to the first one in which `this` or `super` is still left (a method call, or `this` as a value); that one and
   * every one after it are given back, to be emitted after the call in their order (Requirement 18.6 as amended,
   * owner decision 18). When the first one needs `this`, all are given back (the order before this rule).
   */
  private preSuper(nodes: Node[], d: number): { deferred: Node[]; assignBack: string[] } {
    const mark = { l: this.lines.length, s: this.spans.length, dg: this.diags.length };
    const marks: Array<{ l: number; s: number; dg: number }> = [];
    for (const n of nodes) {
      marks.push({ l: this.lines.length, s: this.spans.length, dg: this.diags.length });
      this.node(n, d, null, '');
    }
    marks.push({ l: this.lines.length, s: this.spans.length, dg: this.diags.length });
    const field = /\bthis\.([A-Za-z_$][\w$]*)(?![\w$]*\s*\()/g;
    const needsThis = (line: string): boolean =>
      /\bthis\b|\bsuper\b/.test(line.replace(field, '__pre_$1').replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""'));
    const isWrite = (line: string, at: number, f: string): 'set' | 'change' | null => {
      const rest = line.slice(at + 5 + f.length);
      if (/^\s*=(?!=)/.test(rest)) return 'set';
      return /^\s*(\+\+|--|[-+*\/%&|^]=|<<=|>>>?=)/.test(rest) || /(\+\+|--)\s*$/.test(line.slice(0, at)) ? 'change' : null;
    };
    // Owner decision 19: a field read before it is written starts with its initialiser's value (see preSuperStart).
    const starts = new Map<string, { text: string; computed: boolean }>();
    const seen = new Set<string>();
    let first = nodes.length;
    for (let k = 0; k < nodes.length && first === nodes.length; k++) {
      const own = this.lines.slice(marks[k].l, marks[k + 1].l);
      if (own.some(needsThis)) {
        first = k;
        break;
      }
      const added: string[] = [];
      for (const line of own) {
        for (const m of line.matchAll(field)) {
          const f = m[1];
          if (seen.has(f)) continue;
          seen.add(f);
          if (isWrite(line, m.index as number, f) === 'set') continue;
          const start = this.preSuperStart(f, needsThis);
          if (start === 'needs-this') first = k;
          else if (start !== null) {
            starts.set(f, start);
            added.push(f);
          }
        }
      }
      if (first === k) for (const f of added) starts.delete(f);
    }
    // Statements from `first` on run after the call: their lines, spans and diagnostics are emitted again there.
    this.lines.length = marks[first].l;
    this.spans.length = marks[first].s;
    this.diags.length = marks[first].dg;
    const deferred = nodes.slice(first);
    if (first === 0) return { deferred, assignBack: [] };
    const emitted = this.lines.slice(mark.l);
    const fields = new Set<string>();
    const written = new Set<string>();
    const out = emitted.map((line) =>
      line.replace(field, (_m, f: string, at: number) => {
        fields.add(f);
        if (isWrite(line, at, f) !== null) written.add(f);
        return `__pre_${f}`;
      }),
    );
    this.lines.length = mark.l;
    for (const f of fields) {
      const start = starts.get(f);
      this.push(d, start === undefined ? `let __pre_${f}: any;` : `let __pre_${f}: any = ${start.text};`);
      if (start === undefined || !start.computed) continue;
      // The constructor has run the initialiser: the field is written, and its own initialiser is dropped.
      written.add(f);
      this.preInit.add(f);
      const at = this.fieldLines.get(f);
      if (at !== undefined) {
        this.preInitUndo.push({ at: at.at, text: this.lines[at.at] });
        this.lines[at.at] = at.declare;
      }
    }
    this.lines.push(...out);
    // Requirement 18.6 as amended (real-games D42): a written field of a translated class is shown to the base
    // constructors through the stack the class's static block makes; others are only assigned after the call.
    const assignBack: string[] = [];
    const pops: string[] = [];
    for (const f of written) {
      const where = this.preSuperClass === null ? null : (this.rw.preSuperField?.(this.preSuperClass, f) ?? null);
      if (where === null) {
        assignBack.push(`this.${f} = __pre_${f};`);
        continue;
      }
      if (!this.preSuperShown.includes(f)) this.preSuperShown.push(f);
      this.push(d, `const __preStack_${f}: Array<{ p: object; v: any }> = (new.target.prototype as any)[${JSON.stringify(`__pre$${f}`)}];`);
      this.push(d, `__preStack_${f}.push({ p: new.target.prototype, v: __pre_${f} });`);
      pops.push(`__preStack_${f}.pop();`);
      assignBack.push(where === 'own' ? `this.${f} = __pre_${f};` : `if (!Object.hasOwn(this, ${JSON.stringify(f)})) this.${f} = __pre_${f};`);
    }
    return { deferred, assignBack: [...pops, ...assignBack] };
  }

  /**
   * The value a field read before `super(...)` starts with (Requirement 18.6, owner decision 19; real-games D42).
   * For a field of the class itself: its constant initialiser or type default, or `computed` its initialiser's text;
   * `needs-this` when that text holds `this` or `super` or cannot be translated. For an inherited field: its scalar
   * literal initialiser or type default, from the member tables (a computed one has not run yet in AS3: null). Null for any other name (a
   * Shim member, an accessor, a D38 child field, a D14 hoisted field): the local starts undefined, as before.
   */
  private preSuperStart(f: string, needsThis: (line: string) => boolean): { text: string; computed: boolean } | 'needs-this' | null {
    const cls = this.curClass;
    if (cls === null) return null;
    for (const m of cls.body.nodes) {
      if (m.kind !== 'field' || m.modifiers.indexOf('static') >= 0) continue;
      for (const dc of m.decl.declarators) {
        if (this.emitName(false, dc.name) !== f) continue;
        if (this.hoisted.has(dc.name) || (this.hooks.childFieldNames?.(cls)?.has(dc.name) ?? false)) return null;
        if (dc.init === null) {
          if (m.decl.isConst) return null;
          return { text: this.rw.fieldDefault?.(dc.type === null ? null : this.slice(dc.type)) ?? 'null', computed: false };
        }
        const saved = { member: this.member, dg: this.diags.length };
        this.member = { isStatic: false, fieldInit: true, className: cls.name };
        try {
          const text = coerceToDeclared(dc.typeText, this.expr(dc.init), null);
          if (this.isScalarLiteralInit(dc.init)) return { text, computed: false };
          return needsThis(text) ? 'needs-this' : { text, computed: true };
        } catch (e) {
          if (!(e instanceof UnsupportedSignal)) throw e;
          return 'needs-this';
        } finally {
          this.member = saved.member;
          this.diags.length = saved.dg;
        }
      }
    }
    if (this.preSuperClass === null || this.rw.preSuperField?.(this.preSuperClass, f) !== 'inherited') return null;
    const text = this.rw.inheritedStartValue?.(this.preSuperClass, f) ?? null;
    return text === null ? null : { text, computed: false };
  }

  /** D14: const __super_f = <init>;, the call with 	his.f replaced by the local, then 	his.f = __super_f;. */
  private superItem(it: Extract<BodyItem, { kind: 'super' }>, d: number): void {
    const line = it.node.startLine;
    for (const h of it.hoists) {
      const dc = h.decl;
      const t = this.type(dc.type, dc.line, 'field');
      let init: string;
      if (dc.init !== null) init = this.expr(dc.init);
      else {
        const dflt = this.rw.fieldDefault?.(dc.type === null ? null : this.slice(dc.type)) ?? null;
        init = dflt ?? 'undefined as any';
      }
      this.push(d, `const __super_${dc.name}${t === '' ? '' : ': ' + t} = ${init};`);
      this.diags.push({
        kind: 'super-argument-field',
        line,
        message: dc.init !== null
          ? `field "${dc.name}" is read in the arguments of super(...): its initialiser is evaluated before the call and the field is assigned from the same value after it`
          : h.bodyAssigns
            ? `field "${dc.name}" has no initialiser and is read in the arguments of super(...); the default of its type is passed, and the constructor body assigns it, so the argument may differ from the field (limit)`
            : `field "${dc.name}" has no initialiser and is read in the arguments of super(...); the default of its type is passed`,
      });
    }
    const from = this.lines.length;
    this.node(it.node, d, null, '');
    for (let i = from; i < this.lines.length; i++) {
      for (const h of it.hoists) this.lines[i] = replaceThisField(this.lines[i], this.emitName(false, h.decl.name), `__super_${h.decl.name}`);
    }
    for (const h of it.hoists) this.push(d, `this.${this.emitName(false, h.decl.name)} = __super_${h.decl.name};`);
  }

  private modifiers(mods: readonly string[], isConst: boolean): string {
    let out = '';
    for (const m of MODIFIER_ORDER) if (mods.indexOf(m) >= 0) out += m + ' ';
    if (isConst) out += 'readonly ';
    return out;
  }

  private fieldNode(n: FieldNode, d: number): void {
    if (this.curClass === null) {
      // A package-level constant or variable: a module export of the same name.
      const kw = n.decl.isConst ? 'const' : 'let';
      this.push(d, `export ${kw} ${n.decl.declarators.map((x) => this.declaratorText(x, 'local')).join(', ')};`);
      this.span(n.startLine, n.endLine, 'translated');
      return;
    }
    const mods = this.modifiers(n.modifiers, n.decl.isConst);
    const isStatic = n.modifiers.indexOf('static') >= 0;
    const savedMember = this.member;
    this.member = this.curClass === null ? null : { isStatic, fieldInit: !isStatic, className: this.curClass.name };
    try {
      if (isStatic && (this.classStatements || n.decl.declarators.some((dc) => dc.init !== null && !this.isLiteralInit(dc.init)))) {
        this.member = { isStatic: true, className: (this.curClass as ClassNode).name };
        this.lazyStaticDeclarators(n, d);
        this.span(n.startLine, n.endLine, 'translated');
        return;
      }
      this.fieldDeclarators(n, mods, isStatic, d);
    } finally {
      this.member = savedMember;
    }
    this.span(n.startLine, n.endLine, 'translated');
  }

  private fieldDeclarators(n: FieldNode, mods: string, isStatic: boolean, d: number): void {
    const childNames = this.curClass === null || isStatic ? null : this.hooks.childFieldNames?.(this.curClass) ?? null;
    for (const dc of n.decl.declarators) {
      if (childNames !== null && childNames.has(dc.name) && !n.decl.isConst) {
        // A field named like a frame-1 child must not overwrite the bound child (design 21.1, D38).
        if (dc.init === null || this.isNullLiteral(dc.init)) {
          this.push(d, `${mods}declare ${this.declaratorText(dc, 'field', null, true)};`);
          continue;
        }
        this.diags.push({
          kind: 'child-field-initialiser',
          line: dc.line,
          message: `field "${dc.name}" has the name of a timeline child and an initialiser; the initialiser overwrites the bound child`,
        });
      }
      let dflt: string | null = null;
      let declare = false;
      if (dc.init === null && !n.decl.isConst && this.rw.fieldDefault !== undefined) {
        dflt = this.rw.fieldDefault(dc.type === null ? null : this.slice(dc.type));
        declare = dflt === null && !isStatic;
      }
      if (!isStatic && this.hoisted.has(dc.name)) {
        this.push(d, `${mods}${this.declaratorText(dc, 'field', null, true, this.emitName(isStatic, dc.name))};`);
        continue;
      }
      const constant = dc.init !== null ? (this.isScalarLiteralInit(dc.init) ? dc.init : null) : dflt;
      if (constant !== null && this.usesProtoDefaults(isStatic) && !(childNames !== null && childNames.has(dc.name))) {
        const name = this.emitName(isStatic, dc.name);
        const value = typeof constant === 'string' ? constant : coerceToDeclared(dc.typeText, this.expr(constant), null);
        const readonly = mods.indexOf('readonly ') >= 0;
        const access = readonly ? mods.replace('readonly ', '') : mods;
        this.push(d, `${access}declare ${readonly ? 'readonly ' : ''}${this.declaratorText(dc, 'field', null, true, name)};`);
        this.protoDefaults.push([name, value]);
        continue;
      }
      if (dc.init !== null && this.usesProtoDefaults(isStatic) && !(childNames !== null && childNames.has(dc.name)) && this.isCollectionInit(dc.init)) {
        const name = this.emitName(isStatic, dc.name);
        const readonly = mods.indexOf('readonly ') >= 0;
        const access = readonly ? mods.replace('readonly ', '') : mods;
        this.push(d, `${access}declare ${readonly ? 'readonly ' : ''}${this.declaratorText(dc, 'field', null, true, name)};`);
        this.protoLazy.push([name, this.expr(dc.init)]);
        continue;
      }
      const emitted = this.emitName(isStatic, dc.name);
      let text = this.declaratorText(dc, 'field', dflt, false, emitted);
      if (declare) text = 'declare ' + text;
      if (!isStatic && dc.init !== null && !declare) {
        // The constructor may run this initialiser itself, before super() (Requirement 18.6, owner decision 19).
        const readonly = mods.indexOf('readonly ') >= 0;
        // The type is rendered a second time here: its diagnostics are already recorded.
        const dg = this.diags.length;
        const asDeclare = `${readonly ? mods.replace('readonly ', '') : mods}declare ${readonly ? 'readonly ' : ''}${this.declaratorText(dc, 'field', null, true, emitted)};`;
        this.diags.length = dg;
        if (this.preInit.has(emitted)) {
          this.push(d, asDeclare);
          continue;
        }
        this.fieldLines.set(emitted, { at: this.lines.length, declare: this.ind(d) + asDeclare });
      }
      this.push(d, `${mods}${text};`);
    }
  }

  /**
   * True when an initialiser is a literal only (numbers, strings, true, false, null, undefined, NaN, Infinity, signs,
   * and array literals of those): it can run at module evaluation like any constant, so the field stays a plain field.
   */
  private isLiteralInit(r: TokRange): boolean {
    for (let i = r.from; i < r.to; i++) {
      const t = this.tokens[i];
      if (t.kind === 'comment' || t.kind === 'num' || t.kind === 'str') continue;
      if (t.kind === 'id' && (t.text === 'true' || t.text === 'false' || t.text === 'null' || t.text === 'undefined' || t.text === 'NaN' || t.text === 'Infinity')) continue;
      if (t.kind === 'punct' && (t.text === '-' || t.text === '+' || t.text === '[' || t.text === ']' || t.text === ',')) continue;
      return false;
    }
    return true;
  }

  /**
   * A static field with a computed initialiser (see classBody): private storage `__s_<name>`, a getter (and a setter
   * unless const) that run the class's static initialisers first, and `<Cls>.__s_<name> = <init>;` for `__clinit`.
   * A declarator with a literal initialiser or none keeps the same storage and accessors and is set in order too.
   */
  private lazyStaticDeclarators(n: FieldNode, d: number): void {
    const cls = (this.curClass as ClassNode).name;
    let vis = '';
    for (const m of ['public', 'protected', 'private']) if (n.modifiers.indexOf(m) >= 0) vis = m + ' ';
    for (const dc of n.decl.declarators) {
      const t = this.type(dc.type, dc.line, 'field');
      const typed = t === '' ? '' : ': ' + t;
      let init: string;
      if (dc.init !== null) init = coerceToDeclared(dc.typeText, this.expr(dc.init));
      else init = this.rw.fieldDefault?.(dc.type === null ? null : this.slice(dc.type)) ?? 'undefined as any';
      this.push(d, `private static __s_${dc.name}${typed};`);
      this.push(d, `${vis}static get ${dc.name}()${typed} {`);
      this.push(d + 1, `${cls}.__clinit();`);
      this.push(d + 1, `return ${cls}.__s_${dc.name};`);
      this.push(d, '}');
      if (!n.decl.isConst) {
        this.push(d, `${vis}static set ${dc.name}(v${typed}) {`);
        this.push(d + 1, `${cls}.__clinit();`);
        this.push(d + 1, `${cls}.__s_${dc.name} = v;`);
        this.push(d, '}');
      }
      this.lazyStatics.push(`${cls}.__s_${dc.name} = ${init};`);
    }
  }

  /**
   * An initialiser that makes a fresh collection and does nothing else (design D42, amended): an array or object
   * literal of constants; `new Array(...)`, `new Object()`, `new Dictionary(...)` or `new Vector.<T>(...)` with constant
   * arguments; `new X(...)` with constant arguments where X is a translated Dictionary subclass that constructs plainly.
   */
  private isCollectionInit(r: TokRange): boolean {
    const sig: Token[] = [];
    for (let i = r.from; i < r.to; i++) if (this.tokens[i].kind !== 'comment') sig.push(this.tokens[i]);
    if (sig.length === 0) return false;
    const constant = (from: number, to: number): boolean => {
      for (let i = from; i < to; i++) {
        const t = sig[i];
        if (t.kind === 'num' || t.kind === 'str') continue;
        if (t.kind === 'id' && LITERAL_WORDS.has(t.text)) continue;
        if (t.kind === 'id' && sig[i + 1]?.kind === 'punct' && sig[i + 1].text === ':' && i + 1 < to) continue;
        if (t.kind === 'punct' && LITERAL_PUNCT.has(t.text)) continue;
        return false;
      }
      return true;
    };
    const first = sig[0];
    if (first.kind === 'punct' && (first.text === '[' || first.text === '{')) return constant(0, sig.length);
    if (first.kind !== 'id' || first.text !== 'new' || sig[1]?.kind !== 'id') return false;
    const name = sig[1].text;
    let k = 2;
    if (name === 'Vector') {
      if (sig[2]?.text !== '.<') return false;
      let depth = 1;
      for (k = 3; k < sig.length && depth > 0; k++) {
        const x = sig[k].text;
        if (x === '.<' || x === '<') depth++;
        else if (x === '>') depth--;
        else if (x === '>>') depth -= 2;
        else if (x === '>>>') depth -= 3;
      }
      if (depth !== 0) return false;
    }
    // Optional `( constant args )` running to the end.
    let empty = true;
    if (k < sig.length) {
      if (sig[k].text !== '(' || sig[sig.length - 1].text !== ')') return false;
      for (let q = k + 1; q < sig.length - 1; q++) if (sig[q].text === '(' || sig[q].text === ')') return false;
      if (!constant(k + 1, sig.length - 1)) return false;
      empty = k + 1 === sig.length - 1;
    }
    if (name === 'Array' || name === 'Dictionary' || name === 'Vector') return true;
    if (name === 'Object') return empty;
    return this.rw.isPlainDictionaryClass?.(name) === true;
  }

  /** A literal initialiser that is not an array: one value every instance can share. */
  private isScalarLiteralInit(r: TokRange): boolean {
    if (!this.isLiteralInit(r)) return false;
    for (let i = r.from; i < r.to; i++) if (this.tokens[i].kind === 'punct' && this.tokens[i].text === '[') return false;
    return true;
  }

  /**
   * True for an instance field of a class that extends another (not the Proxy Shim, whose fixed names are own
   * fields): only there does a TypeScript field initialiser run after the base constructor (design 21.1).
   */
  private usesProtoDefaults(isStatic: boolean): boolean {
    const cls = this.curClass;
    return !isStatic && cls !== null && cls.extendsName !== null && cls.extendsName !== PROXY_SHIM_NAME;
  }

  /** True when the range is the single token `null` or `undefined`. */
  private isNullLiteral(r: TokRange): boolean {
    const sig = this.tokens.slice(r.from, r.to).filter((t) => t.kind !== 'comment');
    return sig.length === 1 && sig[0].kind === 'id' && (sig[0].text === 'null' || sig[0].text === 'undefined');
  }

  private emitName(isStatic: boolean, name: string): string {
    return isStatic || this.curClass === null ? name : (this.hooks.memberName?.(this.curClass, name) ?? name);
  }

  private bags: ReadonlySet<string> | null = null;
  /**
   * Names the file reads as `name.prop` or `this.name.prop` with a property that is not an Array member: an AS3 Array
   * used as a bag of named values (`sounds.music`). A field or local of such a name declared Array is typed `any`, as
   * a TypeScript array has no such property. A loose-type Diagnostic says so.
   */
  private arrayBags(): ReadonlySet<string> {
    if (this.bags !== null) return this.bags;
    const out = new Set<string>();
    const sig = this.tokens.filter((t) => t.kind !== 'comment');
    for (let i = 0; i + 2 < sig.length; i++) {
      const a = sig[i];
      const dot = sig[i + 1];
      const prop = sig[i + 2];
      if (a.kind !== 'id' || dot.kind !== 'punct' || dot.text !== '.' || prop.kind !== 'id') continue;
      if (i > 0 && sig[i - 1].kind === 'punct' && sig[i - 1].text === '.' && !(i > 1 && sig[i - 2].text === 'this')) continue;
      if (!ARRAY_MEMBERS.has(prop.text)) out.add(a.text);
    }
    this.bags = out;
    return out;
  }

  private declaratorText(dc: Declarator, role: TypeRole, dflt: string | null = null, dropInit = false, name = dc.name): string {
    let t = this.type(dc.type, dc.line, role);
    if (dc.typeText === 'Array' && this.arrayBags().has(dc.name)) {
      t = 'any';
      this.diags.push({ kind: 'loose-type', line: dc.line, message: `"${dc.name}" is an Array read by property name; typed any` });
    }
    let s = name + (t === '' ? '' : ': ' + t);
    if (dropInit) return s;
    if (dc.init !== null) s += ' = ' + coerceToDeclared(dc.typeText, this.expr(dc.init), this.localTypeOf(dc.init));
    else if (dflt !== null) s += ' = ' + dflt;
    return s;
  }

  /** The declared type of the local that the range is, when it is one local name; otherwise null. */
  private localTypeOf(r: TokRange): string | null {
    let only: Token | null = null;
    for (let k = r.from; k < r.to; k++) {
      const t = this.tokens[k];
      if (t.kind === 'comment') continue;
      if (only !== null) return null;
      only = t;
    }
    if (only === null || only.kind !== 'id' || this.fn === null || !this.fn.locals.has(only.text)) return null;
    return this.fn.localTypes.get(only.text) ?? null;
  }

  private paramText(p: Param, typeOverride: string | null = null): string {
    const t = typeOverride ?? this.type(p.type, p.line, p.rest ? 'rest' : 'param');
    let s = (p.rest ? '...' : '') + p.name + (t === '' ? '' : ': ' + t);
    if (p.init !== null) s += ' = ' + this.expr(p.init);
    return s;
  }

  private functionNode(
    n: MethodNode | AccessorNode, d: number, cls: ClassNode | null, plan: BodyItem[] | null,
  ): void {
    const isCtor = n.kind === 'method' && n.isConstructor;
    const locals = collectFunctionLocals(n.params, n.body.nodes);
    const saved = this.fn;
    const savedMember = this.member;
    const savedLabels = this.labels;
    this.labels = [];
    this.fn = { locals, localTypes: collectFunctionLocalTypes(n.params, n.body.nodes), hasValueReturn: this.hasValueReturn(n.body.nodes) };
    const savedDropped = this.dropped;
    const savedDeclared = this.declaredOk;
    this.dropped = new Set<string>();
    this.declaredOk = new Set<string>(n.params.map((p) => p.name));
    this.member = this.curClass === null
      ? null
      : { isStatic: n.modifiers.indexOf('static') >= 0, className: this.curClass.name };
    try {
      const isSetter = n.kind === 'accessor' && n.accessor === 'set';
      let override: string | null = null;
      if (isSetter && n.params.length === 1) override = this.setterTypeOverride(n);
      const params = n.params.map((p) => this.paramText(p, override)).join(', ');
      const ret = isCtor || isSetter
        ? ''
        : this.type(n.returnType, n.startLine, n.kind === 'accessor' ? 'accessor' : 'return');
      const name = isCtor ? 'constructor' : (n.kind === 'accessor' ? n.accessor + ' ' : '') + (isCtor || n.modifiers.indexOf('static') >= 0 ? n.name : this.emitName(false, n.name));
      this.blankBefore();
      // A package-level function: a module export of the same name. A module-reserved name (`yield`) is declared as
      // `yield$` and exported under its own name after the function (moduleReserved.ts).
      const pkgFn = this.curClass === null && n.kind === 'method';
      const safe = moduleSafeName(n.name);
      const head = pkgFn ? (safe === n.name ? `export function ${n.name}` : `function ${safe}`) : `${this.modifiers(n.modifiers, false)}${name}`;
      this.push(d, `${head}(${params})${ret === '' ? '' : ': ' + ret} {`);
      this.span(n.startLine, n.body.openLine, 'translated');
      // An int or uint parameter holds the coerced argument (AVM2 coerces on the call). A String parameter given an
      // XML or XMLList holds its text (`f(x.@id)`, mario_crossover_3 `LevelID.getWorldNumber`); other values pass as
      // they are. A program that can make no XML value has no such check.
      // A parameter of a type that holds null (Object, String, Array, a class, an interface) holds null when given
      // undefined (real-games 14.6, owner decision 20). One with a default takes the default, as JavaScript does.
      for (const p of n.params) {
        if (!p.rest && p.init === null && p.typeText !== null && !NO_NULL_PARAM_TYPES.has(p.typeText)) {
          this.push(d + 1, `if (${p.name} === undefined) ${p.name} = null!;`);
        }
        if (!p.rest && (p.typeText === 'int' || p.typeText === 'uint')) this.push(d + 1, `${p.name} = ${coerceToDeclared(p.typeText, p.name)};`);
        else if (this.xmlValues && !p.rest && p.typeText === 'String') this.push(d + 1, `if (isXMLValue(${p.name})) ${p.name} = String(${p.name});`);
      }
      if (plan !== null) this.bodyItems(plan, d + 1);
      else this.nodeList(hoistFunctions(n.body.nodes), d + 1, cls);
      this.push(d, '}');
      this.span(n.body.closeLine, n.body.closeLine, 'structural');
      if (pkgFn && safe !== n.name) {
        this.push(d, `export { ${safe} as ${n.name} };`);
        this.span(n.body.closeLine, n.body.closeLine, 'structural');
      }
    } finally {
      this.fn = saved;
      this.labels = savedLabels;
      this.dropped = savedDropped;
      this.declaredOk = savedDeclared;
      this.member = savedMember;
    }
  }

  /**
   * An `override` getter without a setter in its class (or a setter without a getter): AS3 keeps the inherited other
   * half, but a JavaScript accessor with one half hides the parent's other half (`o.width = 5` then throws "has only a
   * getter"; mario_crossover_3 `CustomMovieClip`). The missing half is written to delegate to `super`, unless the
   * translated ancestors are known not to have it (a read-only accessor overridden by a getter). Through a Shim
   * parent that has no such half, the delegation fails as the access did before.
   */
  private inheritedAccessorHalf(n: AccessorNode, members: readonly Node[], d: number): void {
    if (n.modifiers.indexOf('override') < 0 || n.modifiers.indexOf('static') >= 0 || this.curClass === null) return;
    const other = n.accessor === 'get' ? 'set' : 'get';
    if (members.some((m) => m.kind === 'accessor' && m.name === n.name && m.accessor === other && m.modifiers.indexOf('static') < 0)) return;
    if (this.hooks.inheritedAccessorHalf?.(this.curClass, n.name, other) === false) return;
    const name = this.emitName(false, n.name);
    const mods = this.modifiers(n.modifiers, false);
    this.blankBefore();
    if (other === 'set') {
      this.push(d, `${mods}set ${name}(value: any) {`);
      this.push(d + 1, `super.${name} = value;`);
    } else {
      this.push(d, `${mods}get ${name}(): any {`);
      this.push(d + 1, `return super.${name};`);
    }
    this.push(d, '}');
  }

  /**
   * For a setter whose getter has a different type: the getter's type, plus one
   * loose-type Diagnostic on the setter line (Req 3.6). Otherwise null.
   */
  private setterTypeOverride(setter: AccessorNode): string | null {
    const getter = this.getters.get(setter.name);
    if (getter === undefined) return null;
    const gt = this.typeQuiet(getter.returnType, getter.startLine, 'accessor');
    const p = setter.params[0];
    const st = this.typeQuiet(p.type, p.line, 'param');
    if (gt === st) return null;
    this.diags.push({
      kind: 'loose-type',
      line: setter.startLine,
      message: `setter "${setter.name}" takes ${st} but its getter returns ${gt}; using ${gt}`,
    });
    return gt;
  }

  // -- statements ----------------------------------------------------------

  private declText(decl: VarDecl): string {
    const kw = decl.isConst ? 'const' : 'var';
    return `${kw} ${decl.declarators.map((x) => this.declaratorText(x, 'local')).join(', ')}`;
  }

  /** Emit a body's statements at depth `d + 1`. */
  private bodyNodes(b: Body, d: number): void {
    this.nodeList(b.nodes, d + 1, null);
  }

  private closer(b: Body): void {
    if (b.braced) this.span(b.closeLine, b.closeLine, 'structural');
  }

  /** Depth of the statement or field being emitted, for the lines of a function expression inside it. */
  private depth = 2;
  private readonly fnExprByToken = new Map<Token, FunctionExprNode>();

  /**
   * A function expression as an arrow function, so `this` and the class members keep the enclosing instance (an AS3
   * closure finds them on its scope chain). Its body sees the enclosing function's locals as well as its own. The
   * return type is left to TypeScript. A name it may have is dropped (a named function expression that calls itself
   * by that name is not handled).
   */
  private functionExpr(tok: Token): { text: string; end: Token } | null {
    if (this.fnExprByToken.size === 0) {
      for (const [i, node] of functionExprsOf(this.tokens)) this.fnExprByToken.set(this.tokens[i], node);
    }
    const node = this.fnExprByToken.get(tok);
    if (node === undefined) return null;
    // In AS3 `this` inside an anonymous function is the receiver of the call (`o.f()`, call/apply) or the global object,
    // not the instance. Bare member names resolve the same either way. In a static method or a package function they
    // are written with the class, so the function keeps its own `this`: a `function`, not an arrow. In an instance
    // method they are written `this.x`, so the arrow keeps the instance, and an explicit `this` is reported.
    const ownThis = this.member === null || this.member.isStatic;
    let explicitThis = false;
    let callee = false;
    for (let i = node.range.from; i < node.range.to; i++) {
      const t = this.tokens[i];
      if (t.kind === 'id' && t.text === 'arguments' && this.tokens[i + 1]?.text === '.' && this.tokens[i + 2]?.text === 'callee') callee = true;
      if (t.kind === 'id' && t.text === 'this' && !explicitThis) {
        explicitThis = true;
        if (ownThis) continue;
        this.diags.push({
          kind: 'loose-type',
          line: t.line,
          message: '"this" inside a function expression is the enclosing instance here; in AS3 it is the global object or what call/apply passes',
        });
      }
    }
    const savedLines = this.lines;
    const savedSpans = this.spans;
    const savedFn = this.fn;
    const savedDepth = this.depth;
    const savedLabels = this.labels;
    const d = this.depth;
    this.lines = [];
    this.spans = [];
    this.labels = [];
    try {
      const own = collectFunctionLocals(node.params, node.body.nodes);
      const ownTypes = collectFunctionLocalTypes(node.params, node.body.nodes);
      this.fn = {
        locals: new Set([...(savedFn?.locals ?? []), ...own]),
        localTypes: new Map([...(savedFn?.localTypes ?? []), ...ownTypes]),
        hasValueReturn: this.hasValueReturn(node.body.nodes),
      };
      const params = node.params.map((p) => this.paramText(p)).join(', ');
      this.nodeList(hoistFunctions(node.body.nodes), d + 1, null);
      let inner = this.lines;
      // `arguments.callee` throws in a module (strict code): the function refers to itself by a name instead.
      if (callee) inner = inner.map((l) => l.split('arguments.callee').join('__callee'));
      const body = (inner.length > 0 ? '\n' + inner.join('\n') : '') + '\n' + this.ind(d) + '}';
      let text: string;
      if (explicitThis && ownThis) {
        text = `function ${callee ? '__callee' : ''}(this: any${params === '' ? '' : ', ' + params}) {` + body;
      } else if (callee) {
        text = `(() => { const __callee = (${params}) => {` + body + '; return __callee; })()';
      } else {
        text = `(${params}) => {` + body;
      }
      return { text, end: this.tokens[node.endToken] };
    } finally {
      this.lines = savedLines;
      this.spans = savedSpans;
      this.fn = savedFn;
      this.depth = savedDepth;
      this.labels = savedLabels;
    }
  }

  /** Labels of the statements around the one being emitted, innermost last; a function starts its own list. */
  private labels: string[] = [];

  private statement(n: StatementNode, d: number, prefix: string): void {
    if (n.label === undefined || n.stmt === 'break' || n.stmt === 'continue') return this.statementInner(n, d, prefix);
    this.labels.push(n.label);
    try {
      this.statementInner(n, d, prefix);
    } finally {
      this.labels.pop();
    }
  }

  private statementInner(n: StatementNode, d: number, prefix: string): void {
    this.depth = d;
    // A loop with a `§§goto` inside: FFDec could not decompile its jumps, and a jump that leaves the loop would be
    // lost, so the loop could run forever (papasfreezeria). The whole loop is the statement gap.
    if ((n.stmt === 'while' || n.stmt === 'do' || n.stmt === 'for' || n.stmt === 'forIn') && this.hasGoto(n.range)) {
      throw new UnsupportedSignal(LOOP_GOTO_REASON);
    }
    const p = n.label !== undefined && n.stmt !== 'break' && n.stmt !== 'continue' ? `${prefix}${n.label}: ` : prefix;
    const whole = (): void => this.span(n.startLine, n.endLine, 'translated');
    switch (n.stmt) {
      case 'empty':
        this.push(d, p + ';');
        return whole();
      case 'expr':
        if (this.movedSupers.has(n)) this.push(d, `${p}; // super(...) is called at the top of the constructor`);
        else if (this.droppedSupers.has(n)) this.push(d, `${p}; // super(): the class has no base class`);
        else this.push(d, `${p}${this.expr(n.expr as TokRange)};`);
        return whole();
      case 'var':
        this.push(d, `${p}${this.declText(n.decl as VarDecl)};`);
        return whole();
      case 'return':
      case 'throw': {
        const e = n.expr === null ? '' : ' ' + this.expr(n.expr);
        this.push(d, `${p}${n.stmt}${e};`);
        return whole();
      }
      case 'break':
      case 'continue':
        // FFDec writes `break loop1` with no `loop1` around it for some obfuscated code; as TypeScript that breaks
        // the parse of the whole file, so this statement alone is left untranslated.
        if (n.label !== undefined && !this.labels.includes(n.label)) {
          return this.unsupported(n, `"${n.stmt} ${n.label}" names no label around it (FFDec could not decompile this code)`, d, prefix);
        }
        this.push(d, `${p}${n.stmt}${n.label === undefined ? '' : ' ' + n.label};`);
        return whole();
      case 'block': {
        const b = n.body as Body;
        this.push(d, p + '{');
        this.span(n.startLine, b.openLine, 'structural');
        this.bodyNodes(b, d);
        this.push(d, '}');
        this.closer(b);
        return;
      }
      case 'while': {
        const b = n.body as Body;
        this.push(d, `${p}while (${this.expr(n.expr as TokRange)}) {`);
        this.span(n.startLine, n.headEndLine, 'translated');
        this.bodyNodes(b, d);
        this.push(d, '}');
        this.closer(b);
        return;
      }
      case 'do': {
        const b = n.body as Body;
        const cond = this.expr(n.expr as TokRange);
        this.push(d, p + 'do {');
        this.span(n.startLine, n.headEndLine, 'translated');
        this.bodyNodes(b, d);
        this.push(d, `} while (${cond});`);
        this.span(b.closeLine, n.elseLine, 'translated');
        return;
      }
      case 'for': {
        const b = n.body as Body;
        const init = n.decl !== null ? this.declText(n.decl) : n.init === null ? '' : this.expr(n.init);
        const cond = n.expr === null ? '' : this.expr(n.expr);
        const step = n.step === null ? '' : this.expr(n.step);
        this.push(d, `${p}for (${init}; ${cond}; ${step}) {`);
        this.span(n.startLine, n.headEndLine, 'translated');
        this.bodyNodes(b, d);
        this.push(d, '}');
        this.closer(b);
        return;
      }
      case 'forIn': {
        const b = n.body as Body;
        let it = this.expr(n.iterable as TokRange);
        // A Dictionary is a Map: `for (k in d)` walks its keys and `for each (v in d)` its values.
        const ir = n.iterable as TokRange;
        const irCtx = { line: this.tokens[ir.from].line, locals: this.fn?.locals, localTypes: this.fn?.localTypes, member: this.member ?? undefined };
        // `for each` over an untyped value walks the values of whatever it holds: a plain object is no JS iterable.
        if (n.forEach && this.rw.isUntyped?.(this.slice(ir), irCtx) === true) it = `${FOR_EACH_VALUES}(${it})`;
        else if (this.rw.isDictionary?.(this.slice(ir), irCtx) === true) {
          // A null Dictionary walks nothing, as in AS3 (Flash behaviour: for-in over null).
          it = it === 'this' ? `this.${n.forEach ? 'values' : 'keys'}()` : `(${it}?.${n.forEach ? 'values' : 'keys'}() ?? [])`;
          const name = n.decl !== null ? n.decl.declarators[0].name : this.expr(n.lhs as TokRange);
          this.push(d, `${p}for (${n.decl !== null ? (n.forEach ? 'const ' : 'var ') : ''}${name} of ${it}) {`);
          this.span(n.startLine, n.headEndLine, 'translated');
          this.bodyNodes(b, d);
          this.push(d, '}');
          this.closer(b);
          return;
        }
        // AS3 walks nothing for `for each (v in null)`; `for…of` over null throws, so a null value walks no items.
        if (n.forEach && !it.startsWith(FOR_EACH_VALUES) && it !== 'this') it = `(${it} ?? [])`;
        let head: string;
        if (n.decl !== null) {
          const name = n.decl.declarators[0].name;
          head = n.forEach ? `for (const ${name} of ${it})` : `for (var ${name} in ${it})`;
        } else {
          const lhs = this.expr(n.lhs as TokRange);
          head = `for (${lhs} ${n.forEach ? 'of' : 'in'} ${it})`;
        }
        this.push(d, `${p}${head} {`);
        this.span(n.startLine, n.headEndLine, 'translated');
        this.bodyNodes(b, d);
        this.push(d, '}');
        this.closer(b);
        return;
      }
      case 'switch': {
        this.push(d, `${p}switch (${this.expr(n.expr as TokRange)}) {`);
        this.span(n.startLine, n.headEndLine, 'translated');
        for (const c of n.cases ?? []) {
          this.push(d + 1, c.test === null ? 'default:' : `case ${this.expr(c.test)}:`);
          this.span(c.line, c.line, 'translated');
          this.nodeList(c.body.nodes, d + 2, null);
        }
        this.push(d, '}');
        this.span(n.endLine, n.endLine, 'structural');
        return;
      }
      case 'try':
        return this.tryStatement(n, d, p);
      case 'function': {
        const fx = this.functionExpr(this.tokens[(n.fn as FunctionExprNode).range.from]);
        if (fx === null) throw new UnsupportedSignal('local function');
        this.push(d, `${p}const ${(n.fn as FunctionExprNode).name} = ${fx.text};`);
        return whole();
      }
      case 'if':
        return this.ifStatement(n, d, p);
      default:
        return;
    }
  }

  /**
   * `try` with its catch clauses and finally. One catch of Error, `*` or no type catches everything, as in AS3 when
   * nothing else is thrown; several clauses become one JavaScript catch that tests the types in order with instanceof
   * and throws on when none matches.
   */
  private tryStatement(n: StatementNode, d: number, p: string): void {
    const b = n.body as Body;
    this.push(d, `${p}try {`);
    this.span(n.startLine, b.openLine, 'translated');
    this.bodyNodes(b, d);
    const catches = n.catches ?? [];
    const catchAll = (t: string | null): boolean => t === null || t === '*' || t === 'Error' || t === 'Object';
    if (catches.length === 1 && catchAll(catches[0].typeText)) {
      const c = catches[0];
      this.push(d, `} catch (${c.name}: any) {`);
      this.span(c.line, c.body.openLine, 'translated');
      this.bodyNodes(c.body, d);
    } else if (catches.length > 0) {
      this.push(d, '} catch ($caught: any) {');
      let k = 0;
      let all = false;
      for (const c of catches) {
        const test = catchAll(c.typeText) ? '' : `if ($caught instanceof ${c.typeText}) `;
        this.push(d + 1, `${k === 0 ? '' : '} else '}${test}{`);
        this.span(c.line, c.body.openLine, 'translated');
        this.push(d + 2, `var ${c.name}: any = $caught;`);
        this.bodyNodes(c.body, d + 1);
        k++;
        if (test === '') {
          all = true;
          break;
        }
      }
      if (!all) {
        this.push(d + 1, '} else {');
        this.push(d + 2, 'throw $caught;');
      }
      this.push(d + 1, '}');
    }
    if (n.finallyBody !== undefined && n.finallyBody !== null) {
      this.push(d, '} finally {');
      this.bodyNodes(n.finallyBody, d);
    }
    this.push(d, '}');
    this.span(n.endLine, n.endLine, 'structural');
  }

  private ifStatement(n: StatementNode, d: number, p: string): void {
    const b = n.body as Body;
    this.push(d, `${p}if (${this.expr(n.expr as TokRange)}) {`);
    this.span(n.startLine, n.headEndLine, 'translated');
    this.bodyNodes(b, d);
    this.closer(b);
    const eb = n.elseBody;
    if (eb === null) {
      this.push(d, '}');
      return;
    }
    this.span(n.elseLine, n.elseOpenLine, 'structural');
    if (n.elseIf) {
      this.node(eb.nodes[0], d, null, '} else ');
      return;
    }
    this.push(d, '} else {');
    this.bodyNodes(eb, d);
    this.push(d, '}');
    this.closer(eb);
  }
}
