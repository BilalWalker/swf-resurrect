/**
 * Class member tables (Requirement 22, design 18.2 and 18.3). Core: no node modules, no
 * regular expressions. Built from scanner nodes plus the generated Shim_Member_Table; used by the
 * implicit-this resolver to find which class of an `extends` chain declares a bare name.
 */

import type { QualifiedName } from '../convert/qualifiedName';
import type { ClassNode, Node } from './scanner';
import type { ShimClassMembers, ShimMemberTable } from './shimMembers';
import type { Token } from './tokenizer';

export type MemberKind = 'field' | 'constant' | 'method' | 'accessor';

export type BaseRef =
  | { kind: 'none' }
  | { kind: 'translated'; qualified: QualifiedName }
  | { kind: 'shim'; name: string }
  | { kind: 'unknown'; name: string };

export interface ClassMembers {
  qualified: QualifiedName;
  simpleName: string;
  instance: ReadonlyMap<string, MemberKind>;
  statics: ReadonlyMap<string, MemberKind>;
  /** Declared type text of each field (as written), by name; absent when the field has no annotation. */
  instanceTypes: ReadonlyMap<string, string>;
  staticTypes: ReadonlyMap<string, string>;
  /** Declared return type text of each instance getter, by name; absent when the getter has no annotation. */
  getterTypes?: ReadonlyMap<string, string>;
  /**
   * The translated class each instance field type or getter return type names, resolved against the imports and
   * package of the file that declares it; absent when the type is no single translated class. A subclass in another
   * file may not import that type (mario_crossover_3 MarioBase reaches LevObj's `level:Level`).
   */
  instanceTypeClasses?: ReadonlyMap<string, QualifiedName>;
  /**
   * Private instance members whose name an ancestor translated class also declares, to the name emitted for them.
   * AS3 privates are per class; TypeScript privates clash across inheritance, so these get a distinct name.
   */
  privateRenames: ReadonlyMap<string, string>;
  /**
   * Constructing the class runs nothing of its own: it declares no constructor, or one whose only statement is
   * `super(...)`, and no instance field initialiser other than a literal (design D42, amended). Absent: not recorded.
   */
  plainConstruction?: boolean;
  /** The halves (`get`, `set`) each instance accessor of the class declares. Absent: not recorded. */
  accessorHalves?: ReadonlyMap<string, ReadonlySet<'get' | 'set'>>;
  /**
   * The text of each instance field initialiser that is a scalar literal (no array), by name: the value the field
   * has before any constructor runs. Absent: not recorded (no tokens).
   */
  instanceConstants?: ReadonlyMap<string, string>;
  base: BaseRef;
}

export interface MemberTables {
  classes: ReadonlyMap<QualifiedName, ClassMembers>;
  shim: ShimMemberTable;
}

export interface FileForTables {
  qualified: QualifiedName;
  nodes: readonly Node[];
  /** The file's tokens; with them, `plainConstruction` is recorded. */
  tokens?: readonly Token[];
}

export type Found =
  | { rule: 'own-instance' }
  | { rule: 'own-static' }
  | { rule: 'inherited-static'; owner: QualifiedName }
  | { rule: 'translated-super'; owner: QualifiedName }
  | { rule: 'shim'; owner: string };
export type MemberKindFound = Found & { kind: MemberKind };

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function packageOf(qn: string): string {
  const i = qn.lastIndexOf('.');
  return i < 0 ? '' : qn.slice(0, i);
}

function simpleOf(qn: string): string {
  return qn.slice(qn.lastIndexOf('.') + 1);
}

function join(pkg: string, simple: string): QualifiedName {
  return pkg === '' ? simple : `${pkg}.${simple}`;
}

interface FileScan {
  imports: Array<{ path: string; wildcard: boolean }>;
  classes: ClassNode[];
}

/** Imports and classes of a file, whether they sit in the package body or after it. */
function scanFile(nodes: readonly Node[], out: FileScan = { imports: [], classes: [] }): FileScan {
  for (const n of nodes) {
    if (n.kind === 'package') scanFile(n.body, out);
    else if (n.kind === 'import') out.imports.push({ path: n.path, wildcard: n.wildcard });
    else if (n.kind === 'class') out.classes.push(n);
  }
  return out;
}

function classTables(cls: ClassNode, tokens: readonly Token[] | undefined): {
  instance: Map<string, MemberKind>; statics: Map<string, MemberKind>;
  instanceTypes: Map<string, string>; staticTypes: Map<string, string>; privates: Set<string>;
  accessorHalves: Map<string, Set<'get' | 'set'>>; getterTypes: Map<string, string>; instanceConstants: Map<string, string>;
} {
  const instanceConstants = new Map<string, string>();
  const instance = new Map<string, MemberKind>();
  const statics = new Map<string, MemberKind>();
  const instanceTypes = new Map<string, string>();
  const staticTypes = new Map<string, string>();
  const privates = new Set<string>();
  const accessorHalves = new Map<string, Set<'get' | 'set'>>();
  const getterTypes = new Map<string, string>();
  const add = (mods: readonly string[], name: string, kind: MemberKind): void => {
    const target = mods.includes('static') ? statics : instance;
    if (mods.includes('private') && !mods.includes('static')) privates.add(name);
    // A getter and a setter are one accessor; a repeated name keeps its first kind.
    if (!target.has(name)) target.set(name, kind);
  };
  for (const m of cls.body.nodes) {
    if (m.kind === 'field') {
      for (const d of m.decl.declarators) {
        add(m.modifiers, d.name, m.decl.isConst ? 'constant' : 'field');
        const types = m.modifiers.includes('static') ? staticTypes : instanceTypes;
        if (d.typeText !== null && !types.has(d.name)) types.set(d.name, d.typeText);
        if (tokens !== undefined && d.init !== null && !m.modifiers.includes('static') && !instanceConstants.has(d.name) && isLiteralTokens(tokens, d.init.from, d.init.to)) {
          const sig = tokens.slice(d.init.from, d.init.to).filter((x) => x.kind !== 'comment');
          if (sig.length > 0 && !sig.some((x) => x.kind === 'punct' && (x.text === '[' || x.text === ']' || x.text === ','))) {
            instanceConstants.set(d.name, sig.map((x) => x.text).join(''));
          }
        }
      }
    } else if (m.kind === 'method') {
      if (!m.isConstructor) add(m.modifiers, m.name, 'method');
    } else if (m.kind === 'accessor') {
      add(m.modifiers, m.name, 'accessor');
      if (!m.modifiers.includes('static')) {
        const halves = accessorHalves.get(m.name) ?? new Set<'get' | 'set'>();
        halves.add(m.accessor);
        accessorHalves.set(m.name, halves);
        if (m.accessor === 'get' && m.returnType !== null && tokens !== undefined && !getterTypes.has(m.name)) {
          getterTypes.set(m.name, tokens.slice(m.returnType.from, m.returnType.to).map((x) => x.text).join(''));
        }
      }
    }
  }
  return { instance, statics, instanceTypes, staticTypes, privates, accessorHalves, getterTypes, instanceConstants };
}

/** True when every token of the range is a literal: numbers, strings, true/false/null/undefined/NaN/Infinity, signs, array brackets and commas. */
export function isLiteralTokens(tokens: readonly Token[], from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    const t = tokens[i];
    if (t.kind === 'comment' || t.kind === 'num' || t.kind === 'str') continue;
    if (t.kind === 'id' && (t.text === 'true' || t.text === 'false' || t.text === 'null' || t.text === 'undefined' || t.text === 'NaN' || t.text === 'Infinity')) continue;
    if (t.kind === 'punct' && (t.text === '-' || t.text === '+' || t.text === '[' || t.text === ']' || t.text === ',')) continue;
    return false;
  }
  return true;
}

/** See ClassMembers.plainConstruction. */
function plainConstruction(cls: ClassNode, tokens: readonly Token[]): boolean {
  for (const m of cls.body.nodes) {
    if (m.kind === 'statement') return false;
    if (m.kind === 'field' && !m.modifiers.includes('static')) {
      for (const d of m.decl.declarators) if (d.init !== null && !isLiteralTokens(tokens, d.init.from, d.init.to)) return false;
    }
    if (m.kind === 'method' && m.isConstructor) {
      const body = m.body.nodes.filter((x) => x.kind !== 'comment');
      if (body.length === 0) continue;
      if (body.length > 1) return false;
      const only = body[0];
      if (only.kind !== 'statement' || only.stmt !== 'expr' || only.expr === null) return false;
      const sig = tokens.slice(only.expr.from, only.expr.to).filter((t) => t.kind !== 'comment');
      if (sig.length < 3 || sig[0].text !== 'super' || sig[1].text !== '(' || sig[sig.length - 1].text !== ')') return false;
      // super(a, b) with the constructor's own parameters or literals only.
      const params = new Set(m.params.map((p) => p.name));
      for (const t of sig.slice(2, -1)) {
        if (t.kind === 'punct' && t.text === ',') continue;
        if (t.kind === 'id' && params.has(t.text)) continue;
        if (!isLiteralTokens([t], 0, 1)) return false;
      }
    }
  }
  return true;
}

/** True when `cls` is a translated class whose chain reaches the Shim Dictionary through classes that construct plainly. */
export function isPlainDictionaryClass(t: MemberTables, cls: QualifiedName): boolean {
  if (!t.classes.has(cls)) return false;
  let plain = true;
  const end = walkChain(t, cls, (_q, m) => {
    if (m.plainConstruction !== true) plain = false;
    return false;
  });
  return plain && end.kind === 'shim' && end.name === 'Dictionary';
}

/** True when a translated ancestor of m declares an instance member name (whatever its access). */
function ancestorDeclares(t: MemberTables, m: ClassMembers, name: string): boolean {
  const seen = new Set<QualifiedName>([m.qualified]);
  let cur = m.base;
  while (cur.kind === 'translated' && !seen.has(cur.qualified)) {
    seen.add(cur.qualified);
    const a = t.classes.get(cur.qualified);
    if (a === undefined) return false;
    if (a.instance.has(name)) return true;
    cur = a.base;
  }
  return false;
}

export function buildMemberTables(files: readonly FileForTables[], shim: ShimMemberTable): MemberTables {
  const scans = files.map((f) => ({ file: f, scan: scanFile(f.nodes) }));

  // Key of every class: the file's Qualified_Name for the class named like the file, `<package>.<name>` otherwise.
  const keyOf = (file: FileForTables, cls: ClassNode): QualifiedName =>
    cls.name === simpleOf(file.qualified) ? file.qualified : join(packageOf(file.qualified), cls.name);

  const known = new Set<QualifiedName>();
  for (const { file, scan } of scans) for (const c of scan.classes) known.add(keyOf(file, c));

  const resolveBase = (selfPkg: string, imports: FileScan['imports'], name: string): BaseRef => {
    if (name.includes('.')) {
      if (known.has(name)) return { kind: 'translated', qualified: name };
      const last = simpleOf(name);
      return Object.hasOwn(shim, last) ? { kind: 'shim', name: last } : { kind: 'unknown', name };
    }
    const explicit = new Set<QualifiedName>();
    for (const imp of imports) {
      if (!imp.wildcard && simpleOf(imp.path) === name && known.has(imp.path)) explicit.add(imp.path);
    }
    let cands = [...explicit].sort(cmp);
    if (cands.length === 0) {
      const samePkg = join(selfPkg, name);
      if (known.has(samePkg)) cands = [samePkg];
    }
    if (cands.length === 0) {
      const wild = new Set<QualifiedName>();
      for (const imp of imports) {
        if (!imp.wildcard) continue;
        const qn = join(imp.path, name);
        if (known.has(qn)) wild.add(qn);
      }
      cands = [...wild].sort(cmp);
    }
    if (cands.length === 1) return { kind: 'translated', qualified: cands[0]! };
    if (cands.length > 1) return { kind: 'unknown', name };
    return Object.hasOwn(shim, name) ? { kind: 'shim', name } : { kind: 'unknown', name };
  };

  const classes = new Map<QualifiedName, ClassMembers>();
  const privateNames = new Map<QualifiedName, Set<string>>();
  for (const { file, scan } of scans) {
    const pkg = packageOf(file.qualified);
    for (const c of scan.classes) {
      const qualified = keyOf(file, c);
      if (classes.has(qualified)) continue;
      const { instance, statics, instanceTypes, staticTypes, privates, accessorHalves, getterTypes, instanceConstants } = classTables(c, file.tokens);
      const plain = file.tokens === undefined ? undefined : plainConstruction(c, file.tokens);
      const base: BaseRef = c.extendsName === null ? { kind: 'none' } : resolveBase(pkg, scan.imports, c.extendsName);
      const instanceTypeClasses = new Map<string, QualifiedName>();
      for (const types of [instanceTypes, getterTypes]) {
        for (const [name, text] of types) {
          if (instanceTypeClasses.has(name) || !/^[\w$.]+$/.test(text)) continue;
          const ref = resolveBase(pkg, scan.imports, text);
          if (ref.kind === 'translated') instanceTypeClasses.set(name, ref.qualified);
        }
      }
      classes.set(qualified, { qualified, simpleName: c.name, instance, statics, instanceTypes, staticTypes, privateRenames: new Map(), accessorHalves, getterTypes, instanceTypeClasses, ...(file.tokens === undefined ? {} : { instanceConstants }), ...(plain === undefined ? {} : { plainConstruction: plain }), base });
      privateNames.set(qualified, privates);
    }
  }
  const result: MemberTables = { classes, shim };
  for (const [qualified, names] of privateNames) {
    if (names.size === 0) continue;
    const m = classes.get(qualified) as ClassMembers;
    const renames = m.privateRenames as Map<string, string>;
    for (const name of [...names].sort(cmp)) {
      if (ancestorDeclares(result, m, name)) renames.set(name, `${name}$${m.simpleName}`);
    }
  }
  return result;
}

/** Walks the translated `extends` chain from `cls` (inclusive); stops at a cycle. Returns the last class and its end. */
function walkChain(t: MemberTables, cls: QualifiedName, visit: (q: QualifiedName, m: ClassMembers) => boolean): BaseRef {
  const seen = new Set<QualifiedName>();
  let cur: QualifiedName = cls;
  for (;;) {
    const m = t.classes.get(cur);
    if (m === undefined) return { kind: 'unknown', name: cur };
    if (seen.has(cur)) return { kind: 'unknown', name: m.simpleName };
    seen.add(cur);
    if (visit(cur, m)) return { kind: 'none' };
    if (m.base.kind !== 'translated') return m.base;
    cur = m.base.qualified;
  }
}

/**
 * Whether an ancestor of `cls` gives instances of `cls` the `half` (get or set) of `name`: the nearest translated
 * ancestor that declares the name decides (a field has both halves, a method neither, an accessor the halves it
 * declares). Null when no translated ancestor declares it and the chain goes on into the Shim or an unknown class.
 */
export function inheritedAccessorHalf(t: MemberTables, cls: QualifiedName, name: string, half: 'get' | 'set'): boolean | null {
  const self = t.classes.get(cls);
  if (self === undefined) return null;
  if (self.base.kind !== 'translated') return self.base.kind === 'none' ? false : null;
  let found: boolean | null = null;
  let hit = false;
  const end = walkChain(t, self.base.qualified, (_q, m) => {
    const kind = m.instance.get(name);
    if (kind === undefined) return false;
    hit = true;
    if (kind === 'field') found = true;
    else if (kind === 'constant') found = half === 'get';
    else if (kind === 'method') found = false;
    else found = m.accessorHalves === undefined ? null : (m.accessorHalves.get(name)?.has(half) ?? false);
    return true;
  });
  if (hit) return found;
  return end.kind === 'none' ? false : null;
}

export function chainEnd(t: MemberTables, cls: QualifiedName): BaseRef {
  return walkChain(t, cls, () => false);
}

function shimLookup(t: MemberTables, start: string, name: string): MemberKindFound | null {
  const seen = new Set<string>();
  let cur: string | null = start;
  while (cur !== null && !seen.has(cur) && Object.hasOwn(t.shim, cur)) {
    seen.add(cur);
    const entry: ShimClassMembers = t.shim[cur]!;
    const hit = entry.members.find((m) => m.name === name);
    if (hit !== undefined) {
      return { rule: 'shim', owner: cur, kind: hit.kind === 'method' ? 'method' : 'field' };
    }
    cur = entry.extends;
  }
  return null;
}

/**
 * Instance context, two passes (as3-coverage D7, Requirement 9): every instance member along the chain
 * (translated classes nearest first, then the Shim chain), then the statics of the translated chain. An
 * inherited instance member therefore wins over a static of the same name in a nearer class.
 */
export function lookupMember(t: MemberTables, cls: QualifiedName, name: string): MemberKindFound | null {
  return lookupInstance(t, cls, name) ?? lookupStatic(t, cls, name);
}

/** Instance members only (rules 1, 3, 4 in that order). */
export function lookupInstance(t: MemberTables, cls: QualifiedName, name: string): MemberKindFound | null {
  let found: MemberKindFound | null = null;
  const end = walkChain(t, cls, (q, m) => {
    const inst = m.instance.get(name);
    if (inst === undefined) return false;
    found = q === cls ? { rule: 'own-instance', kind: inst } : { rule: 'translated-super', owner: q, kind: inst };
    return true;
  });
  if (found !== null) return found;
  return end.kind === 'shim' ? shimLookup(t, end.name, name) : null;
}

/**
 * Declaration order of `names` (Requirement 22.13): the instance methods of `cls` in declaration order,
 * then those of its translated superclasses, nearest base first and in declaration order within each base.
 * A name already placed by a nearer class is not placed again; a name no class declares as a method is
 * dropped.
 */
export function orderByDeclaration(t: MemberTables, cls: QualifiedName, names: ReadonlySet<string>): string[] {
  const out: string[] = [];
  walkChain(t, cls, (_q, m) => {
    for (const [name, kind] of m.instance) {
      if (kind === 'method' && names.has(name) && !out.includes(name)) out.push(name);
    }
    return false;
  });
  return out;
}

/** Static context (rule 2): the own static, then the nearest static of a translated superclass; owner is the declaring class. */
export function lookupStatic(t: MemberTables, cls: QualifiedName, name: string): MemberKindFound | null {
  let found: MemberKindFound | null = null;
  walkChain(t, cls, (q, m) => {
    const st = m.statics.get(name);
    if (st === undefined) return false;
    found = q === cls ? { rule: 'own-static', kind: st } : { rule: 'inherited-static', owner: q, kind: st };
    return true;
  });
  return found;
}

/** The declared type text of an instance field found along the translated chain of cls, or null. */
export function instanceFieldType(t: MemberTables, cls: QualifiedName, name: string): string | null {
  let out: string | null = null;
  walkChain(t, cls, (_q, m) => {
    if (!m.instance.has(name)) return false;
    out = m.instanceTypes.get(name) ?? '';
    return true;
  });
  return out;
}

/**
 * The declared type text of an instance field, or the return type of an instance getter, found along the translated
 * chain of cls; '' when the member has no annotation, null when no class of the chain declares it.
 */
export function instanceValueType(t: MemberTables, cls: QualifiedName, name: string): string | null {
  let out: string | null = null;
  walkChain(t, cls, (_q, m) => {
    if (!m.instance.has(name)) return false;
    out = m.instanceTypes.get(name) ?? m.getterTypes?.get(name) ?? '';
    return true;
  });
  return out;
}

/**
 * The value an instance field found along the translated chain of cls has before any constructor runs, as text: its
 * scalar literal initialiser, else the default of its declared type (`0`, `NaN`, `false`, else `null`). Null when no
 * class of the chain declares it, or when its initialiser is computed and so has not run yet in AS3 (`null` text).
 */
export function instanceStartValue(t: MemberTables, cls: QualifiedName, name: string): string | null {
  let out: string | null = null;
  walkChain(t, cls, (_q, m) => {
    if (!m.instance.has(name)) return false;
    const type = m.instanceTypes.get(name) ?? '';
    const dflt = type === 'int' || type === 'uint' ? '0' : type === 'Number' ? 'NaN' : type === 'Boolean' ? 'false' : type === '' || type === '*' ? 'undefined' : 'null';
    out = m.instanceConstants?.get(name) ?? dflt;
    return true;
  });
  return out;
}

/**
 * The translated class the type of an instance field or getter names, as its declaring file resolves it, found along
 * the translated chain of cls; null when no class of the chain declares it or the type is no translated class.
 */
export function instanceValueClass(t: MemberTables, cls: QualifiedName, name: string): QualifiedName | null {
  let out: QualifiedName | null = null;
  walkChain(t, cls, (_q, m) => {
    if (!m.instance.has(name)) return false;
    out = m.instanceTypeClasses?.get(name) ?? null;
    return true;
  });
  return out;
}

/** The declared type text of a static field found along the translated chain of cls, or null. */
export function staticFieldType(t: MemberTables, cls: QualifiedName, name: string): string | null {
  let out: string | null = null;
  walkChain(t, cls, (_q, m) => {
    if (!m.statics.has(name)) return false;
    out = m.staticTypes.get(name) ?? '';
    return true;
  });
  return out;
}


/** The name emitted for an instance member of `cls`: a renamed private (see ClassMembers.privateRenames) or the name itself. */
export function emittedMemberName(t: MemberTables, cls: QualifiedName, name: string): string {
  return t.classes.get(cls)?.privateRenames.get(name) ?? name;
}