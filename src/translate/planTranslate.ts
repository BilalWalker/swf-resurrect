// Pure planning step of the Translate stage (design 3). No node:* imports.

import { replaceEscapedNames } from '../convert/ffdecNames';
import type { SceneJson } from '../../template/runtime/scene';
import { symbolClassNames } from '../../template/runtime/scene';
import { qualifiedFromScriptPath } from '../convert/qualifiedName';
import { DuplicateClassError } from './errors';
import type { FlashApiGapUse } from './flashApiGaps';
import { findImportCuts } from './initHazards';
import type { ImportCycleProblem } from './initHazards';
import { buildMemberTables } from './memberTables';
import { scan } from './scanner';
import type { Node } from './scanner';
import { SHIM_MEMBER_TABLE } from './shimMembers.generated';
import { SHIM_IMPORT_NAMES } from './shimNames';
import { normalizeNewlines, tokenize, type Token } from './tokenizer';
import { as3InterfaceName } from './interfaceDecl';
import { translate } from './translate';
import { hasEmbedMetadata, namedClasses } from './classNameLiterals';
import { cutStandIn, withNamedLimit } from './classCuts';
import type { ClassCut } from './classCuts';
import type { Diagnostic, ImportRecord, LineSpan, SyntaxCheck } from './types';

export type { ImportRecord } from './types';

/** `symbols`: classes of Scene_JSON symbols; `symbols-and-names`: also classes named by a string literal in a reached class; `all`: every exported class. */
export type SeedRule = 'symbols' | 'symbols-and-names' | 'all';

export interface ScriptSource {
  className: string; // Qualified_Name
  source: string;
}

export interface TranslatedClass {
  className: string;
  fileName: string; // "<ClassName>.ts"
  text: string;
  diagnostics: Diagnostic[];
  spans: LineSpan[];
  /** As written in the source. */
  extendsName: string | null;
  /** Resolved through the import plan; null when the base has no source. */
  extendsQualified: string | null;
  /** lash.utils.Proxy when the class extends it and the Shim has no flash_utils_Proxy (Requirement 20.1). */
  unsupportedBase?: string;
  importRecords: ImportRecord[];
  /** The source declares an AS3 interface that could not be translated: nothing is emitted for it but comments. */
  as3Interface?: boolean;
  /** The D5 fallback produced this file (translated output did not parse); absent otherwise. */
  parseFailed?: true;
  /** Where a cut import is read through getDefinitionByName (Requirement 37.3); absent when none. */
  cutSites?: Array<{ target: string; line: number }>;
  /** Value imports of other classes, with cuttable as the import-cycle analysis read them. */
  valueImports?: Array<{ target: string; cuttable: boolean }>;
  /** Flash classes and members that are neither in the Shim nor usable from the Flash_API_Table; absent when none. */
  flashApiGaps?: FlashApiGapUse[];
  /** The owner decided to cut this class: its file is a generated stand-in (real-games Requirement 24.4); absent otherwise. */
  classCut?: ClassCut;
  /**
   * Public constants and variables of the class, then its public accessors, in source order, for describeType (real-games D39);
   * absent when none.
   */
  constants?: ClassConstant[];
}

/**
 * One public constant as describeType lists it, or with `access` one public accessor, static or instance (a getter and a setter
 * of one name are one entry): `type` in the Flash form (`pkg::Name`) when it can be told.
 */
export interface ClassConstant {
  name: string;
  type: string;
  isStatic: boolean;
  access?: 'readonly' | 'writeonly' | 'readwrite';
  /** True for a public `var` (static or not): describeType lists it as `<variable>` (owner decision 16). */
  variable?: true;
}

const TOP_LEVEL_TYPES: ReadonlySet<string> = new Set([
  'int', 'uint', 'Number', 'String', 'Boolean', 'Object', 'Array', 'Class', 'Function', 'XML', 'XMLList', 'Date', 'RegExp', 'Error', 'Namespace', 'QName', '*',
]);

/** `pkg.Name` in the form getQualifiedClassName gives it: `pkg::Name`. */
function flashQualified(q: string): string {
  const at = q.lastIndexOf('.');
  return at < 0 ? q : `${q.slice(0, at)}::${q.slice(at + 1)}`;
}

/**
 * The public constants and variables a class declares, in source order, then its public accessors, static and instance
 * (real-games D39, owner decisions 11, 12, 16 and 17). A type names a class of the program through its import or its package and is given as
 * `pkg::Name`; a top-level type as written; any other as written too. An accessor's type is its getter's return type,
 * else its setter's parameter type; `rangeText` reads a getter's return type (without it the type is `*`).
 */
export function publicConstants(
  nodes: readonly Node[], simple: string, pkg: string, records: readonly ImportRecord[], classes: ReadonlySet<string>,
  rangeText?: (from: number, to: number) => string,
): ClassConstant[] {
  const imported = new Map<string, string>();
  for (const r of records) if (r.kind === 'class' && r.target !== undefined) for (const n of r.names) imported.set(n.alias ?? n.name, r.target);
  const typeOf = (t: string | null): string => {
    if (t === null) return '*';
    if (TOP_LEVEL_TYPES.has(t)) return t;
    const target = imported.get(t) ?? (classes.has(pkg === '' ? t : `${pkg}.${t}`) ? (pkg === '' ? t : `${pkg}.${t}`) : null);
    return target === null ? t : flashQualified(target);
  };
  const out: ClassConstant[] = [];
  // Keyed by the static flag and the name: a static and an instance accessor of one name are two entries.
  const accessors = new Map<string, { name: string; isStatic: boolean; get: string | null; set: string | null }>();
  for (const n of nodes) {
    const body = n.kind === 'package' ? n.body : [n];
    for (const c of body) {
      if (c.kind !== 'class' || c.name !== simple) continue;
      for (const m of c.body.nodes) {
        if (m.kind === 'accessor' && m.modifiers.includes('public')) {
          const isStatic = m.modifiers.includes('static');
          const key = `${isStatic ? 's' : 'i'}:${m.name}`;
          const a = accessors.get(key) ?? { name: m.name, isStatic, get: null, set: null };
          if (m.accessor === 'get') a.get = m.returnType === null || rangeText === undefined ? '*' : rangeText(m.returnType.from, m.returnType.to);
          else a.set = m.params[0]?.typeText ?? '*';
          accessors.set(key, a);
          continue;
        }
        if (m.kind !== 'field' || !m.modifiers.includes('public')) continue;
        for (const d of m.decl.declarators) {
          out.push({ name: d.name, type: typeOf(d.typeText), isStatic: m.modifiers.includes('static'), ...(m.decl.isConst ? {} : { variable: true as const }) });
        }
      }
    }
  }
  for (const a of accessors.values()) {
    const access = a.get === null ? 'writeonly' : a.set === null ? 'readonly' : 'readwrite';
    out.push({ name: a.name, type: typeOf(a.get ?? a.set), isStatic: a.isStatic, access });
  }
  return out;
}

export interface TranslateArtifact {
  classes: TranslatedClass[]; // emitted set only, sorted by className
  /** Script paths (relative, posix) that give no Qualified_Name; sorted. */
  skippedScripts: string[];
  /** Import cycles that could not be cut (problem import-cycle, Requirement 37.5); sorted by className. */
  importCycles?: ImportCycleProblem[];
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Keys script paths (relative to the scripts directory, posix separators) by Qualified_Name.
 * A path that gives no Qualified_Name is skipped. Two paths with the same Qualified_Name throw.
 */
export function keyScriptPaths(relPaths: readonly string[]): { keyed: Array<{ qualified: string; path: string }>; skipped: string[] } {
  const byName = new Map<string, string[]>();
  const skipped: string[] = [];
  for (const p of relPaths) {
    const q = qualifiedFromScriptPath(p);
    if (q === null) skipped.push(p);
    else byName.set(q, [...(byName.get(q) ?? []), p]);
  }
  const keyed: Array<{ qualified: string; path: string }> = [];
  for (const [q, ps] of byName) {
    if (ps.length > 1) throw new DuplicateClassError(q, ps);
    keyed.push({ qualified: q, path: ps[0] });
  }
  return { keyed, skipped: skipped.sort(compareCodeUnits) };
}

/**
 * The qualified name a script declares when FFDec gave its file another name: on a file system that ignores case,
 * FFDec writes the second of `Ǻ` and `ǻ` as `ǻ_2.as` (angry-birds-online). Only a file whose name is the declared
 * class or interface name plus `_<digits>`, in the same package as its folder, is renamed; null otherwise.
 */
export function caseCollisionName(qualified: string, source: string): string | null {
  const dot = qualified.lastIndexOf('.');
  const pkg = dot < 0 ? '' : qualified.slice(0, dot);
  const simple = qualified.slice(dot + 1);
  const m = /^(.+)_\d+$/.exec(simple);
  if (m === null) return null;
  const decl = /(?:^|[\s;{}])(?:class|interface)\s+([^\s{]+)/.exec(source);
  const pk = /(?:^|\s)package\s+([^\s{]*)\s*\{/.exec(source);
  if (decl === null || pk === null || pk[1] !== pkg || decl[1] !== m[1]) return null;
  return pkg === '' ? decl[1] : `${pkg}.${decl[1]}`;
}

/**
 * For each symbol with a className, the instance names of its frame-1 placements (design 21.1, D38).
 * The Pipeline builds it from Scene_JSON; a class without an entry has the rule off.
 */
export function childNamesByClass(scene: SceneJson): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const sym of Object.values(scene.symbols)) {
    if (sym.type !== 'sprite') continue;
    for (const className of symbolClassNames(sym)) {
      const names = out.get(className) ?? new Set<string>();
      for (const p of sym.frames[0] ?? []) if (p.name !== '') names.add(p.name);
      out.set(className, names);
    }
  }
  return out;
}

/** Transpiles every source, then keeps the emit closure (Req 4.3). */
export function planTranslate(
  sources: readonly ScriptSource[],
  scene: SceneJson,
  syntaxCheck: SyntaxCheck,
  skippedScripts: readonly string[] = [],
  childNamesByClass?: ReadonlyMap<string, ReadonlySet<string>>,
  /** Which classes seed the closure (D-E2). Default: the symbols, then the names their code holds. */
  seedRule: SeedRule = 'symbols-and-names',
): TranslateArtifact {
  // Names FFDec escaped (`§class§`, `§[U§`) become identifiers first, the same in every file (ffdecNames.ts).
  // A class the owner decided to cut is translated from its generated stand-in (real-games D38).
  const cutOf = new Map<string, ClassCut>();
  const sorted = [...sources]
    .map((s) => ({ ...s, source: replaceEscapedNames(s.source) }))
    .map((s) => {
      const standIn = cutStandIn(s.className, s.source);
      if (standIn === null) return s;
      cutOf.set(s.className, standIn.cut);
      return { ...s, source: standIn.source };
    })
    .sort((a, b) => compareCodeUnits(a.className, b.className));
  const siblingClasses: ReadonlySet<string> = new Set(sorted.map((s) => s.className));

  // First pass: scan every source and build the member tables once (design 18.6).
  const scanned = sorted.map((s) => {
    const text = normalizeNewlines(s.source);
    const tokens = tokenize(text);
    return { qualified: s.className, nodes: scan(tokens).nodes, text, tokens };
  });
  const tables = buildMemberTables(scanned, SHIM_MEMBER_TABLE);
  const programUsesXml = scanned.some((f) => f.tokens.some(makesXml));
  const nodesOf = new Map(scanned.map((f) => [f.qualified, f.nodes]));
  const rangeTextOf = new Map(scanned.map((f) => [f.qualified, (from: number, to: number) => f.text.slice(f.tokens[from].start, f.tokens[to - 1].end)]));

  const sameClassBody = copiesBySource(sorted);
  const translated = new Map<string, TranslatedClass>();
  const translateOne = (s: ScriptSource, cuts?: ReadonlySet<string>, selfRegister = false): TranslatedClass => {
    const dot = s.className.lastIndexOf('.');
    const pathPackage = dot < 0 ? '' : s.className.slice(0, dot);
    const simple = s.className.slice(dot + 1);
    const r = translate(s.source, {
      shimNames: SHIM_IMPORT_NAMES,
      tables,
      selfQualified: s.className,
      siblingClasses,
      programUsesXml,
      childNames: childNamesByClass?.get(s.className),
      sameClassBody,
      syntaxCheck,
      ...(cuts !== undefined ? { cuts } : {}),
      ...(selfRegister ? { selfRegister } : {}),
    });
    const info = r.classes.find((c) => c.name === simple) ?? r.classes[0];
    const diagnostics = r.diagnostics;
    if (info !== undefined && (r.packageName !== pathPackage || info.name !== simple)) {
      const declared = r.packageName === '' ? info.name : `${r.packageName}.${info.name}`;
      diagnostics.push({
        kind: 'unsupported-construct',
        line: 1,
        message: `package declaration "${declared}" does not match the path; the path name "${s.className}" is used`,
      });
      diagnostics.sort((a, b) => a.line - b.line || compareCodeUnits(a.kind, b.kind) || compareCodeUnits(a.message, b.message));
    }
    const cut = cutOf.get(s.className);
    const constants = publicConstants(nodesOf.get(s.className) ?? [], simple, pathPackage, r.importRecords, siblingClasses, rangeTextOf.get(s.className));
    return {
      className: s.className,
      fileName: `${s.className}.ts`,
      text: cut === undefined ? r.text : withNamedLimit(r.text, cut, pathPackage === '' ? 0 : pathPackage.split('.').length),
      diagnostics,
      spans: r.spans,
      extendsName: info?.extendsName ?? null,
      extendsQualified: info?.extendsQualified ?? null,
      ...(info?.unsupportedBase !== undefined ? { unsupportedBase: info.unsupportedBase } : {}),
      importRecords: r.importRecords,
      as3Interface: as3InterfaceName(s.source) !== null && r.interfaceTranslated !== true,
      ...(r.parseFailed === true ? { parseFailed: true as const } : {}),
      ...(r.cutSites !== undefined ? { cutSites: r.cutSites } : {}),
      ...(r.valueImports !== undefined ? { valueImports: r.valueImports } : {}),
      ...(r.flashApiGaps !== undefined ? { flashApiGaps: r.flashApiGaps } : {}),
      ...(cut !== undefined ? { classCut: cut } : {}),
      ...(constants.length > 0 ? { constants } : {}),
    };
  };
  for (const s of sorted) translated.set(s.className, translateOne(s));

  const emitted = new Set<string>();
  const queue: string[] = [];
  for (const sym of Object.values(scene.symbols)) {
    for (const name of symbolClassNames(sym as { className?: string; classAliases?: string[] })) {
      if (translated.has(name) && !emitted.has(name)) {
        emitted.add(name);
        queue.push(name);
      }
    }
  }
  // Asset classes (`[Embed(...)]`) are in the movie whether or not code names them; a name built at run time finds them.
  if (seedRule === 'symbols-and-names') {
    for (const s of sorted) {
      if (!emitted.has(s.className) && hasEmbedMetadata(s.source)) {
        emitted.add(s.className);
        queue.push(s.className);
      }
    }
  }
  if (seedRule === 'all') {
    for (const name of translated.keys()) {
      emitted.add(name);
      queue.push(name);
    }
  }
  const sourceText = new Map(sorted.map((s) => [s.className, s.source]));
  while (queue.length > 0) {
    const name = queue.pop() as string;
    const cls = translated.get(name);
    if (cls === undefined) continue;
    const named = seedRule === 'symbols-and-names' ? namedClasses(sourceText.get(name) as string, siblingClasses) : [];
    const next = [cls.extendsQualified, ...cls.importRecords.map((r) => (r.kind === 'class' ? (r.target ?? null) : null)), ...named];
    for (const n of next) {
      if (n != null && translated.has(n) && !emitted.has(n)) {
        emitted.add(n);
        queue.push(n);
      }
    }
  }

  // Import cycles (Requirement 37): a class whose translated base reaches it through value imports.
  const bases = new Map<string, string>();
  const edges: Array<{ from: string; to: string; cuttable: boolean }> = [];
  for (const name of emitted) {
    const cls = translated.get(name) as TranslatedClass;
    if (cls.extendsQualified !== null && emitted.has(cls.extendsQualified)) bases.set(name, cls.extendsQualified);
    for (const v of cls.valueImports ?? []) if (emitted.has(v.target)) edges.push({ from: name, to: v.target, cuttable: v.cuttable });
  }
  const hazards = findImportCuts({ bases, edges });
  const cutsOf = new Map<string, Set<string>>();
  for (const c of hazards.cuts) cutsOf.set(c.from, (cutsOf.get(c.from) ?? new Set<string>()).add(c.to));
  const sourceOf = new Map(sorted.map((s) => [s.className, s]));
  // A cut target registers itself when its module is evaluated, so the cut reads work during module evaluation too.
  const cutTargets = new Set(hazards.cuts.map((c) => c.to));
  for (const name of [...new Set([...cutsOf.keys(), ...cutTargets])].sort(compareCodeUnits)) {
    if (!sourceOf.has(name)) continue;
    translated.set(name, translateOne(sourceOf.get(name) as ScriptSource, cutsOf.get(name), cutTargets.has(name)));
  }

  return {
    importCycles: hazards.problems,
    classes: [...emitted].sort(compareCodeUnits).map((n) => translated.get(n) as TranslatedClass),
    skippedScripts: [...skippedScripts].sort(compareCodeUnits),
  };
}

/**
 * Whether two classes are copies: the same source once the package header (`package a.b` up to `{`) is taken out, and
 * no `static var` (a mutable static would be two states, so the copy bound matters). Pure.
 */
export function copiesBySource(sources: readonly ScriptSource[]): (a: string, b: string) => boolean {
  const body = new Map<string, string | null>();
  for (const s of sources) {
    const src = normalizeNewlines(s.source);
    const toks = tokenize(src).filter((t) => t.kind !== 'comment');
    let key: string | null = null;
    const p = toks.findIndex((t) => t.kind === 'id' && t.text === 'package');
    const brace = p < 0 ? -1 : toks.findIndex((t, i) => i > p && t.kind === 'punct' && t.text === '{');
    const mutableStatic = toks.some((t, i) => t.kind === 'id' && t.text === 'static' && toks[i + 1]?.kind === 'id' && toks[i + 1]?.text === 'var');
    if (brace > 0 && !mutableStatic) key = src.slice(0, toks[p].start) + src.slice(toks[brace].start);
    body.set(s.className, key);
  }
  return (a, b) => {
    if (a === b) return true;
    const x = body.get(a);
    return x !== undefined && x !== null && x === body.get(b);
  };
}

/**
 * A token through which a program can make an XML value: the names XML, XMLList and describeType, an XML literal, and
 * the E4X operators `@` and `..`.
 */
function makesXml(t: Token): boolean {
  if (t.kind === 'xml') return true;
  if (t.kind === 'id') return t.text === 'XML' || t.text === 'XMLList' || t.text === 'describeType';
  return t.kind === 'punct' && (t.text === '@' || t.text === '..');
}
