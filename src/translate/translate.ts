// Transpiler entry points (design 1). Pure: no node:* imports, no regular
// expressions, no Date, no Math.random, no localeCompare.
//
// `translateCore` wires tokenizer, scanner, rewrite and emitTs, and installs the
// constructor hook (design 1.6) and method binding (design 1.7). `translate` adds
// the injected syntax check and the D5 fallback.

import { stripUserNamespaces } from './userNamespaces';
import { canonicalClassPath } from '../convert/qualifiedName';
import { emitTs, escapeComment, PROXY_SHIM_NAME } from './emitTs';
import type { BodyItem, EmitHooks, SuperHoist } from './emitTs';
import { planFileImports } from './importPlan';
import type { ImportPlanInput } from './importPlan';
import { findFlashApiGaps } from './flashApiGaps';
import { buildMemberTables, emittedMemberName, inheritedAccessorHalf, orderByDeclaration } from './memberTables';
import { SHIM_MEMBER_TABLE } from './shimMembers.generated';
import type { ImportPlan } from './importPlan';
import { collectReferences, createImportLines, createRewriter } from './rewrite';
import { childBodies, scan } from './scanner';
import type { ClassNode, InterfaceNode, MethodNode, Node } from './scanner';
import { declareUnwrittenRegisters } from './registers';
import { normalizeNewlines, tokenize } from './tokenizer';
import type { Token } from './tokenizer';
import type { ClassInfo, TranslateOptions, TranslateResult } from './types';

/** True when `node` is the expression statement `super(...)`. */
function isSuperCall(tokens: readonly Token[], node: Node): boolean {
  if (node.kind !== 'statement' || node.stmt !== 'expr' || node.expr === null) return false;
  let i = node.expr.from;
  while (i < node.expr.to && tokens[i].kind === 'comment') i++;
  const a = tokens[i];
  if (a === undefined || a.kind !== 'id' || a.text !== 'super') return false;
  i++;
  while (i < node.expr.to && tokens[i].kind === 'comment') i++;
  const b = tokens[i];
  return b !== undefined && b.kind === 'punct' && b.text === '(';
}

/** True when a token run holds `name` as an assignment target (`name =` or `this.name =`, not `==`). */
function assignsName(tokens: readonly Token[], nodes: readonly Node[], name: string): boolean {
  for (const n of nodes) {
    for (let i = n.range.from; i < n.range.to; i++) {
      const t = tokens[i];
      if (t.kind !== 'id' || t.text !== name) continue;
      let j = i + 1;
      while (j < n.range.to && tokens[j].kind === 'comment') j++;
      const nx = tokens[j];
      if (nx !== undefined && j < n.range.to && nx.kind === 'punct' && nx.text === '=') return true;
    }
  }
  return false;
}

/**
 * Instance fields of `cls` that the arguments of the `super(...)` statement read as `this.f` or as a bare `f`
 * (design D14). A constructor parameter of the same name shadows a bare read.
 */
function superArgumentFields(tokens: readonly Token[], cls: ClassNode, ctor: MethodNode, superNode: Node): SuperHoist[] {
  const fields = new Map<string, SuperHoist['decl']>();
  for (const m of cls.body.nodes) {
    if (m.kind !== 'field' || m.modifiers.indexOf('static') >= 0) continue;
    for (const dc of m.decl.declarators) fields.set(dc.name, dc);
  }
  if (fields.size === 0 || superNode.kind !== 'statement' || superNode.expr === null) return [];
  const params = new Set(ctor.params.map((p) => p.name));
  const sig: Token[] = [];
  for (let i = superNode.expr.from; i < superNode.expr.to; i++) if (tokens[i].kind !== 'comment') sig.push(tokens[i]);
  const found: string[] = [];
  for (let i = 2; i < sig.length; i++) {
    const t = sig[i];
    if (t.kind !== 'id' || !fields.has(t.text) || found.includes(t.text)) continue;
    const prev = sig[i - 1];
    const viaThis = prev.kind === 'punct' && prev.text === '.' && sig[i - 2].kind === 'id' && sig[i - 2].text === 'this';
    const bare = !(prev.kind === 'punct' && prev.text === '.') && !params.has(t.text);
    if (viaThis || bare) found.push(t.text);
  }
  const rest = ctor.body.nodes.filter((n) => n !== superNode);
  return found.map((name) => ({ decl: fields.get(name) as SuperHoist['decl'], bodyAssigns: assignsName(tokens, rest, name) }));
}
/** Every statement inside `nodes`, nested bodies included (not the bodies of function expressions, which are tokens). */
function statementsIn(nodes: readonly Node[], out: Node[] = []): Node[] {
  for (const n of nodes) {
    if (n.kind !== 'statement') continue;
    out.push(n);
    for (const b of childBodies(n)) statementsIn(b.nodes, out);
  }
  return out;
}

/**
 * The one `super(...)` statement of a constructor that has none at the top level but one inside a block, as an
 * obfuscator writes it (`while(true) { if(!_loc2_) { super(); ... } ... }`, the guard always true). In JavaScript
 * `this` may not be used before super returns, and the binds use it, so the call is moved to the top. Null when there
 * is none, more than one, or its arguments read a local of the constructor (they could not be read at the top).
 */
/** The `super(...)` statements nested in blocks of a constructor (not its top-level statements). */
function nestedSuperCalls(tokens: readonly Token[], ctor: MethodNode): Node[] {
  return statementsIn(ctor.body.nodes).filter((n) => !ctor.body.nodes.includes(n) && isSuperCall(tokens, n));
}

function nestedSuperToMove(tokens: readonly Token[], ctor: MethodNode): Node | null {
  const nested = nestedSuperCalls(tokens, ctor);
  if (nested.length !== 1) return null;
  const call = nested[0] as Extract<Node, { kind: 'statement' }>;
  const locals = new Set<string>();
  for (let i = ctor.body.nodes[0]?.range.from ?? 0; i < (ctor.body.nodes[ctor.body.nodes.length - 1]?.range.to ?? 0); i++) {
    if (tokens[i].kind === 'id' && (tokens[i].text === 'var' || tokens[i].text === 'const') && tokens[i + 1]?.kind === 'id') locals.add(tokens[i + 1].text);
  }
  const e = call.expr as { from: number; to: number };
  for (let i = e.from; i < e.to; i++) if (tokens[i].kind === 'id' && locals.has(tokens[i].text)) return null;
  return call;
}

/** `names` with `name` added once (a file that calls getDefinitionByName itself and also has a cut import). */
function withName(names: readonly string[], name: string): string[] {
  return names.includes(name) ? [...names] : [...names, name];
}

/** Method names a class binds in its constructor, in declaration order (Requirement 22.13). */
export type MethodValues = ReadonlyMap<string, readonly string[]>;

function constructorHook(
  tokens: readonly Token[], values: MethodValues, emitted: (className: string, name: string) => string = (_c, n) => n,
): NonNullable<EmitHooks['constructorBody']> {
  return (cls: ClassNode, ctor: MethodNode | null): BodyItem[] | null => {
    const binds: BodyItem[] = (values.get(cls.name) ?? []).map((name) => emitted(cls.name, name)).map((name) => ({
      kind: 'generated',
      text: `this.${name} = this.${name}.bind(this);`,
    }));
    const extendsBase = cls.extendsName !== null;

    if (ctor === null) {
      if (binds.length === 0) return null;
      return extendsBase ? [{ kind: 'generated', text: 'super(...args);' }, ...binds] : binds;
    }

    const body = ctor.body.nodes;
    /* A class without extends cannot call super() (TS2335); an AS3 super() there is dropped. */
    const superIdx = body.findIndex((n) => isSuperCall(tokens, n));
    const hoisting = extendsBase && superIdx >= 0 && superArgumentFields(tokens, cls, ctor, body[superIdx]).length > 0;
    // A class without a base: nested super() calls (an obfuscator's guarded ones) are dropped like a top-level one.
    const nestedDropped = extendsBase ? [] : nestedSuperCalls(tokens, ctor);
    if (!hoisting && binds.length === 0 && (extendsBase ? superIdx === 0 : superIdx < 0) && nestedSuperToMove(tokens, ctor) === null && nestedDropped.length === 0) return null;

    const items: BodyItem[] = nestedDropped.map((node) => ({ kind: 'movedSuper', node, drop: true }));
    // Statements AS3 runs before super(...), such as the locals its arguments read (bloons-tower-defense-5).
    const preSuper = extendsBase && !hoisting && superIdx > 0;
    if (preSuper) items.push({ kind: 'preSuper', nodes: body.slice(0, superIdx) });
    if (extendsBase) {
      const moved = superIdx < 0 ? nestedSuperToMove(tokens, ctor) : null;
      if (moved !== null) items.push({ kind: 'movedSuper', node: moved });
      else if (superIdx < 0) items.push({ kind: 'generated', text: 'super();' });
      else {
        const hoists = superArgumentFields(tokens, cls, ctor, body[superIdx]);
        items.push(hoists.length > 0 ? { kind: 'super', node: body[superIdx], hoists } : { kind: 'node', node: body[superIdx] });
      }
    }
    items.push(...binds);
    body.forEach((n, i) => {
      if (i !== superIdx && !(preSuper && i < superIdx)) items.push({ kind: 'node', node: n });
    });
    return items;
  };
}

/**
 * Field form of the binds (design 21.2): the first instance member, so its initialiser runs right after
 * `super` returns and before every other initialiser. Null for a class without binds.
 */
function bindsField(className: string, names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const body = names.map((n) => `    this.${n} = this.${n}.bind(this);`).join('\n');
  return `private readonly __binds_${className} = (() => {\n${body}\n  })();`;
}

/**
 * Head of a synthesised constructor (Requirement 22.13). A class with a base forwards its arguments, typed with
 * ConstructorParameters of the extends clause as written (...args: any[] gives TS2556).
 */
function forwardingHead(cls: ClassNode): string {
  if (cls.extendsName === null) return 'public constructor()';
  return `public constructor(...args: ConstructorParameters<typeof ${cls.extendsName}>)`;
}

function findPackageName(nodes: readonly Node[]): string {
  for (const n of nodes) if (n.kind === 'package') return n.name;
  return '';
}

/** Targets of extends, implements and interface-extends names that have a source (load-time uses). */
function collectHeritageTargets(nodes: readonly Node[], plan: ImportPlan, out: Set<string>): void {
  const add = (name: string): void => {
    const target = name.indexOf('.') >= 0 ? plan.bindingOfChain.has(name) ? name : null : (plan.bindingOfBare.get(name) ?? null);
    if (target !== null) out.add(target);
  };
  for (const n of nodes) {
    if (n.kind === 'package') collectHeritageTargets(n.body, plan, out);
    else if (n.kind === 'class') {
      if (n.extendsName !== null) add(n.extendsName);
      for (const x of n.implementsNames) add(x);
    } else if (n.kind === 'interface') {
      for (const x of n.extendsNames) add(x);
    }
  }
}

/** Identifiers of translated text that do not follow a `.`; the import lines do not count. */
function identifiersOf(text: string): Set<string> {
  const out = new Set<string>();
  const toks = tokenize(text);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.kind !== 'id') continue;
    const prev = toks[i - 1];
    if (prev !== undefined && prev.kind === 'punct' && prev.text === '.') continue;
    out.add(t.text);
  }
  return out;
}

const CUT_MARK = "getDefinitionByName('";

/** Every place a cut import is read through the registry, in (line, target) order. */
function findCutSites(text: string): Array<{ target: string; line: number }> {
  const sites: Array<{ target: string; line: number }> = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    let from = 0;
    for (;;) {
      const at = lines[i].indexOf(CUT_MARK, from);
      if (at < 0) break;
      const start = at + CUT_MARK.length;
      const end = lines[i].indexOf("'", start);
      if (end < 0) break;
      sites.push({ target: lines[i].slice(start, end), line: i + 1 });
      from = end;
    }
  }
  return sites.sort((a, b) => a.line - b.line || cmp(a.target, b.target));
}
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Qualified_Name that 
ame (as written in extends) stands for, or null when it has no source. */
function resolveHeritage(name: string, plan: ImportPlan): string | null {
  if (name.indexOf('.') >= 0) return plan.bindingOfChain.has(name) ? name : null;
  return plan.bindingOfBare.get(name) ?? null;
}

const UNSUPPORTED_PROXY = 'flash.utils.Proxy';
/** The base is flash.utils.Proxy (written bare or qualified) and no emitted class stands for the name. */
function isProxyBase(name: string, plan: ImportPlan): boolean {
  return (name === 'Proxy' || name === UNSUPPORTED_PROXY) && resolveHeritage(name, plan) === null;
}
function collectClasses(nodes: readonly Node[], out: ClassInfo[], plan: ImportPlan, shimNames: ReadonlySet<string>): void {
  for (const n of nodes) {
    if (n.kind === 'package') collectClasses(n.body, out, plan, shimNames);
    else if (n.kind === 'class') {
      // With the Shim class (the user's decision of 2026-12-03, as3-coverage D21) the base is supported.
      const unsupported = n.extendsName !== null && !shimNames.has(PROXY_SHIM_NAME) && isProxyBase(n.extendsName, plan);
      out.push({
        name: n.name,
        extendsName: n.extendsName,
        extendsQualified: n.extendsName === null ? null : resolveHeritage(n.extendsName, plan),
        ...(unsupported ? { unsupportedBase: UNSUPPORTED_PROXY } : {}),
      });
    }
  }
}

/** `flash.<package>.<Class>` written in extends is the Shim class of that simple name when the Shim has it. */
function shimHeritage(name: string, shimNames: ReadonlySet<string>): string {
  if (!name.startsWith('flash.')) return name;
  const last = name.slice(name.lastIndexOf('.') + 1);
  return shimNames.has(last) ? last : name;
}

/** Rewrites dotted extends and implements names that the plan binds to their binding. */
function bindHeritage(nodes: readonly Node[], plan: ImportPlan, shimNames: ReadonlySet<string>): void {
  for (const n of nodes) {
    if (n.kind === 'package') bindHeritage(n.body, plan, shimNames);
    else if (n.kind === 'class') {
      // The Shim class (or, without it, an unbound name): never the JavaScript global (Requirement 20.2).
      if (n.extendsName !== null && isProxyBase(n.extendsName, plan)) n.extendsName = PROXY_SHIM_NAME;
      else if (n.extendsName !== null) n.extendsName = plan.bindingOfChain.get(n.extendsName) ?? shimHeritage(n.extendsName, shimNames);
      // A name with no source file (a Flash API interface such as IEventDispatcher) has no token: it stays in
      // the TypeScript clause as a type and is left out of declareImplements, always, so the output is stable.
      n.implementsTokens = n.implementsNames.filter((x) => resolveHeritage(x, plan) !== null).map((x) => plan.bindingOfChain.get(x) ?? x);
      n.implementsNames = n.implementsNames.map((x) => plan.bindingOfChain.get(x) ?? x);
    } else if (n.kind === 'interface') {
      // A parent with a source file has a token; one without is a type-only name (no run-time reference).
      n.parentTokens = n.extendsNames.filter((x) => resolveHeritage(x, plan) !== null).map((x) => plan.bindingOfChain.get(x) ?? x);
      n.extendsNames = n.extendsNames.map((x) => plan.bindingOfChain.get(x) ?? x);
    }
  }
}

/** Shim functions the output can name without the source naming them. */
const LATE_SHIM_CALLS: readonly string[] = ['isInstanceOf', 'isFlashProxy', 'proxyValues', 'toXML', 'toXMLList', 'xmlLiteral', 'isXMLValue', 'getDefinitionByName'];

/** A class of the file extends flash.utils.Proxy (read before bindHeritage). */
function extendsShimProxy(nodes: readonly Node[], plan: ImportPlan): boolean {
  return nodes.some((n) =>
    n.kind === 'package' ? extendsShimProxy(n.body, plan) : n.kind === 'class' && n.extendsName !== null && isProxyBase(n.extendsName, plan),
  );
}

function hasImplementedToken(nodes: readonly Node[], plan: ImportPlan): boolean {
  return nodes.some((n) =>
    n.kind === 'package'
      ? hasImplementedToken(n.body, plan)
      : n.kind === 'class' && n.implementsNames.some((x) => resolveHeritage(x, plan) !== null),
  );
}

function findInterfaces(nodes: readonly Node[], out: InterfaceNode[] = []): InterfaceNode[] {
  for (const n of nodes) {
    if (n.kind === 'package') findInterfaces(n.body, out);
    else if (n.kind === 'interface') out.push(n);
  }
  return out;
}

/** Decision D5: the whole file as `// AS3:` comments plus one line-1 Diagnostic. */
function fallback(source: string, firstMessage: string): TranslateResult {
  const lines = normalizeNewlines(source).split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const text = lines.map((l) => ('// AS3: ' + escapeComment(l)).trimEnd()).join('\n') + '\n';
  return {
    text,
    diagnostics: [
      {
        kind: 'unsupported-construct',
        line: 1,
        message: `translated output does not parse: ${firstMessage}`,
      },
    ],
    spans: [{ startLine: 1, endLine: lines.length, kind: 'unsupported' }],
    classes: [],
    packageName: '',
    importRecords: [],
    parseFailed: true,
  };
}

/**
 * Translate one AS3 file, then run the injected syntax check (decisions D4, D5).
 * Blank or whitespace-only input returns empty text and skips the check.
 */
export function translate(source: string, options: TranslateOptions): TranslateResult {
  const result = translateCore(source, options);
  if (source.trim() === '') return result;
  const errors = options.syntaxCheck(result.text);
  if (errors.length === 0) return result;
  return fallback(source, errors[0].message);
}

/** Translate one AS3 file. Does not run the syntax check. */
export function translateCore(source: string, options: TranslateOptions): TranslateResult {
  // Guard registers an obfuscator reads and nothing writes are declared first (registers.ts).
  const src = declareUnwrittenRegisters(stripUserNamespaces(normalizeNewlines(source)));
  const tokens = tokenize(src);
  const { nodes } = scan(tokens);

  // The import plan is built once and shared by the rewriter and the import lines.
  const refs = collectReferences(tokens, nodes, options.siblingClasses);
  const planInput: ImportPlanInput = {
    selfQualified: options.selfQualified,
    declared: refs.declared,
    shimNames: options.shimNames,
    known: options.siblingClasses,
    imports: refs.imports,
    bare: refs.bare,
    chains: refs.chains,
    ...(options.sameClassBody !== undefined ? { sameClassBody: options.sameClassBody } : {}),
  };
  // Member tables are built from the unrewritten nodes: base names are read as written.
  const tables =
    options.tables ?? buildMemberTables([{ qualified: options.selfQualified, nodes, tokens }], SHIM_MEMBER_TABLE);
  let plan = planFileImports(planInput);

  // Forced imports (design 18.5): a dry resolution pass collects the classes the rules want
  // imported (the declaring class of an inherited static); when one is not bound yet the plan
  // is made again with those targets forced, and the rewriting pass uses the final plan.
  const values = new Map<string, string[]>();
  // Classes in which an instance field initialiser reads a method value take the field form (design 21.2, D25).
  const fieldForm = new Set<string>();
  const dryRewriter = createRewriter(nodes, {
    shimNames: options.shimNames, plan, tables, self: options.selfQualified,
    onMethodValue: (cls, name, inFieldInit) => {
      const list = values.get(cls) ?? [];
      if (!list.includes(name)) list.push(name);
      values.set(cls, list);
      if (inFieldInit) fieldForm.add(cls);
    },
  });
  emitTs(nodes, { source: src, tokens, rewriter: dryRewriter });
  // Only imports of statements the dry pass kept count; a rolled-back statement left none (design 21.8).
  const wanted = new Set<string>(dryRewriter.forcedTargets?.() ?? []);
  // The dry pass found which methods are used as values; the binds follow declaration order.
  const dot = options.selfQualified.lastIndexOf('.');
  const selfSimple = options.selfQualified.slice(dot + 1);
  const bound = new Map<string, string[]>();
  for (const [name, used] of values) {
    const key = name === selfSimple ? options.selfQualified : dot < 0 ? name : `${options.selfQualified.slice(0, dot)}.${name}`;
    bound.set(name, orderByDeclaration(tables, key, new Set(used)));
  }
  // The constructor form is the default; the field form replaces it for a class that needs it.
  const constructorBinds = new Map<string, string[]>();
  const fieldBinds = new Map<string, string[]>();
  for (const [name, list] of bound) (fieldForm.has(name) ? fieldBinds : constructorBinds).set(name, list);
  if ([...wanted].some((t) => !plan.imports.some((p) => p.target === t))) {
    plan = planFileImports({ ...planInput, forced: [...wanted].sort(cmp) });
  }
  const selfPath = canonicalClassPath(options.selfQualified);
  // A name a class binds is never imported from the Shim.
  const shimUsed = [...refs.bare.keys()].filter(
    (n) => !refs.declared.has(n) && options.shimNames.has(n) && !plan.bindingOfBare.has(n),
  );
  // A Shim class written with its Flash package: imported under its own name, or as `Shim_Name` when a class of the
  // program (declared here or imported) holds that name in this file.
  const flashBindings = new Map<string, string>();
  for (const name of [...refs.flashNames.keys()].sort(cmp)) {
    if (!options.shimNames.has(name)) continue;
    const taken = refs.declared.has(name) || plan.bindingOfBare.has(name) || plan.imports.some((p) => p.binding === name);
    if (!taken) {
      flashBindings.set(name, name);
      if (!shimUsed.includes(name)) shimUsed.push(name);
    } else {
      flashBindings.set(name, `Shim_${name}`);
      shimUsed.push(`${name} as Shim_${name}`);
    }
  }
  const selfRegister = options.selfRegister === true && options.shimNames.has('registerDefinitions') && !refs.declared.has('registerDefinitions');
  if (selfRegister && !shimUsed.includes('registerDefinitions')) shimUsed.push('registerDefinitions');
  // A translated interface file names the token factory and the token type (design 21.5).
  if (findInterfaces(nodes).length > 0) {
    for (const n of ['AS3InterfaceToken', 'defineInterface']) if (!shimUsed.includes(n)) shimUsed.push(n);
  }
  // A class that implements an interface with a source file calls declareImplements after its declaration.
  if (hasImplementedToken(nodes, plan) && !shimUsed.includes('declareImplements')) shimUsed.push('declareImplements');
  // A class that extends flash.utils.Proxy extends the Shim's flash_utils_Proxy (as3-coverage D21).
  if (options.shimNames.has(PROXY_SHIM_NAME) && !shimUsed.includes(PROXY_SHIM_NAME) && extendsShimProxy(nodes, plan)) shimUsed.push(PROXY_SHIM_NAME);
  // Heritage uses are load-time uses: never cuttable (Requirement 37.2).
  const fixedTargets = new Set<string>();
  collectHeritageTargets(nodes, plan, fixedTargets);

  // Class info is read before the heritage names are rewritten to their bindings.
  const classes: ClassInfo[] = [];
  collectClasses(nodes, classes, plan, options.shimNames);
  bindHeritage(nodes, plan, options.shimNames);

  const cutActive = new Set<string>([...(options.cuts ?? [])].filter((q) => plan.imports.some((p) => p.target === q)));
  const rewriter = createRewriter(nodes, {
    shimNames: options.shimNames, plan, tables, self: options.selfQualified, cutTargets: cutActive, flashBindings,
  });
  const classKey = (name: string): string =>
    name === selfSimple ? options.selfQualified : dot < 0 ? name : `${options.selfQualified.slice(0, dot)}.${name}`;
  const emitOnce = (imports: { lines: string[] }): ReturnType<typeof emitTs> =>
    emitTs(nodes, {
      source: src,
      tokens,
      rewriter,
      xmlValues: options.programUsesXml ?? true,
      hooks: {
        importLines: () => imports.lines,
        constructorBody: constructorHook(tokens, constructorBinds, (c, n) => emittedMemberName(tables, classKey(c), n)),
        syntheticConstructorHead: forwardingHead,
        firstInstanceMember: (cls: ClassNode) =>
          bindsField(cls.name, (fieldBinds.get(cls.name) ?? []).map((n) => emittedMemberName(tables, classKey(cls.name), n))),
        childFieldNames: () => options.childNames ?? null,
        memberName: (cls: ClassNode, name: string) => emittedMemberName(tables, classKey(cls.name), name),
        interfaceQualifiedName: () => options.selfQualified,
        inheritedAccessorHalf: (cls: ClassNode, name: string, half: 'get' | 'set') => inheritedAccessorHalf(tables, classKey(cls.name), name, half),
      },
    });

  let imports: ReturnType<typeof createImportLines>;
  let out: ReturnType<typeof emitTs>;
  if (cutActive.size === 0) {
    imports = createImportLines(plan, selfPath, shimUsed);
    out = emitOnce(imports);
  } else {
    // Pass 1 drops every cut import; a cut class still named in a type position gets `import type` in pass 2.
    const drop = new Map<string, 'drop' | 'type'>([...cutActive].map((q) => [q, 'drop']));
    imports = createImportLines(plan, selfPath, withName(shimUsed, 'getDefinitionByName'), drop);
    out = emitOnce(imports);
    const remaining = identifiersOf(out.text);
    const typed = new Map<string, 'drop' | 'type'>();
    for (const q of cutActive) {
      const binding = plan.imports.find((p) => p.target === q)?.binding as string;
      typed.set(q, remaining.has(binding) ? 'type' : 'drop');
    }
    const usesRegistry = out.text.indexOf("getDefinitionByName('") >= 0;
    const needsPass2 = [...typed.values()].some((m) => m === 'type') || !usesRegistry;
    if (needsPass2) {
      imports = createImportLines(plan, selfPath, usesRegistry ? withName(shimUsed, 'getDefinitionByName') : shimUsed, typed);
      out = emitOnce(imports);
    }
  }
  // Shim calls the rewriter and the emitter write themselves: `isInstanceOf(` for `x is cls` with cls in a local,
  // `isFlashProxy(` and `proxyValues(` in the for-each values helper (FOR_EACH_VALUES).
  const late = LATE_SHIM_CALLS.filter((n) => out.text.indexOf(`${n}(`) >= 0 && !shimUsed.includes(n) && options.shimNames.has(n));
  if (late.length > 0) {
    shimUsed.push(...late);
    if (cutActive.size > 0) {
      const typed = new Map<string, 'drop' | 'type'>();
      const remaining = identifiersOf(out.text);
      for (const q of cutActive) {
        const binding = plan.imports.find((p) => p.target === q)?.binding as string;
        typed.set(q, remaining.has(binding) ? 'type' : 'drop');
      }
      const reg = out.text.indexOf("getDefinitionByName('") >= 0;
      imports = createImportLines(plan, selfPath, reg ? withName(shimUsed, 'getDefinitionByName') : shimUsed, typed);
    } else {
      imports = createImportLines(plan, selfPath, shimUsed);
    }
    out = emitOnce(imports);
  }
  const classUses = rewriter.classUses?.() ?? [];
  const byTarget = new Map<string, boolean>();
  for (const u of classUses) byTarget.set(u.target, (byTarget.get(u.target) ?? true) && u.cuttable);
  for (const t of fixedTargets) byTarget.set(t, false);
  const valueImports = [...byTarget.entries()]
    .filter(([t]) => t !== options.selfQualified)
    .sort((x, y) => cmp(x[0], y[0]))
    .map(([target, cuttable]) => ({ target, cuttable }));
  const cutSites = findCutSites(out.text);
  const flashApiGaps = findFlashApiGaps({
    tokens, imports: refs.imports, shimNames: options.shimNames, shimMembers: SHIM_MEMBER_TABLE,
    declared: refs.declared, known: options.siblingClasses,
  });
  // The interface is translated when its node survived the emit (a rolled-back node is an unsupported span).
  const interfaces = findInterfaces(nodes);
  const interfaceTranslated =
    interfaces.length > 0 &&
    interfaces.every((i) => !out.spans.some((s) => s.kind === 'unsupported' && s.startLine <= i.startLine && s.endLine >= i.endLine));
  const diagnostics =
    plan.diagnostics.length === 0
      ? out.diagnostics
      : [...out.diagnostics, ...plan.diagnostics].sort(
          (a, b) => a.line - b.line || cmp(a.kind, b.kind) || cmp(a.message, b.message),
        );
  // A cut target registers itself right after its module defines it (see TranslateOptions.selfRegister).
  const selfClass = selfRegister ? classes.find((c) => c.name === selfSimple) : undefined;
  const text =
    selfClass === undefined
      ? out.text
      : `${out.text}${out.text.endsWith('\n') ? '' : '\n'}registerDefinitions({ ${JSON.stringify(options.selfQualified)}: ${selfSimple} });\n`;
  return {
    text,
    diagnostics,
    spans: out.spans,
    classes,
    packageName: findPackageName(nodes),
    importRecords: imports.records,
    valueImports,
    ...(cutSites.length > 0 ? { cutSites } : {}),
    ...(flashApiGaps.length > 0 ? { flashApiGaps } : {}),
    ...(interfaceTranslated ? { interfaceTranslated } : {}),
  };
}