// Translation_Report (design section 6). Pure: no I/O, no clock, no randomness.
import { canonicalJson } from '../pipeline/canonicalJson';
import type { ClassOmission, LooseClass } from '../emit/classOmissions';
import { omissionMessage } from '../emit/classOmissions';
import type { ClassPathEntry } from '../emit/classPaths';
import type { HandwrittenReportEntry } from '../pipeline/handwrittenSet';
import type { UnsupportedFeatureEntry } from '../pipeline/unsupported';
import { flashApiGapMessage } from './flashApiGaps';
import type { TranslatedClass } from './planTranslate';
import type { GateError, GateResult } from './typeCheckGate';
import type { Diagnostic } from './types';

export type ClassStatus = 'clean' | 'loose' | 'unsupported';

export interface TypeErrorEntry {
  line: number; // emitted .ts line
  column: number;
  code: number;
  message: string;
  /** Convenience only, never used for status. `null` for generated lines and overridden classes. */
  as3Line: number | null;
}

export interface ClassReportEntry {
  className: string;
  status: ClassStatus;
  overridden: boolean;
  /** Left out of the registry (a `class-omitted` Diagnostic explains why). */
  omitted: boolean;
  /** Loose_Class: registered, translated, with gate errors in its own file. Not `status: 'loose'`. */
  loose: boolean;
  diagnostics: Diagnostic[]; // sorted (line, kind); empty when overridden
  typeErrors: TypeErrorEntry[]; // sorted (line, column, code)
  /** The D5 fallback: the translated output did not parse. Written only when true; such a class never counts as translated. */
  parseFailed?: true;
}

/** A condition of the run that the reader must see (Requirements 26.7 and 26.13). */
export interface TranslationProblem {
  kind: 'bundler-guard-unavailable' | 'handwritten-override-unparsable' | 'handwritten-not-in-set' | 'import-cycle' | 'flash-api-gap' | 'class-cut';
  /** Override path relative to the handwritten directory, for handwritten-override-unparsable. */
  path?: string;
  /** flash-api-gap: the translated class that uses the Flash class or member; class-cut: the cut class. */
  className?: string;
  /** flash-api-gap: the qualified Flash class. */
  flashClass?: string;
  /** flash-api-gap: the member; absent for a class gap. */
  member?: string;
  message: string;
  line?: number;
  column?: number;
}

/** The gate runs without strictNullChecks; every other strict flag is on. */
export interface TypeCheckOptionsNote {
  strictNullChecks: false;
}

export interface TranslationReport {
  formatVersion: 1;
  typeCheck: 'ran' | 'skipped';
  /** Options the gate ran with (Requirement 3.8, design D2). strictNullChecks is always false: AS3 reference types are nullable. */
  typeCheckOptions: TypeCheckOptionsNote;
  classes: ClassReportEntry[]; // sorted by className
  omittedClasses: ClassOmission[]; // sorted by className
  otherErrors: GateError[]; // errors in non-class files
  /** Chosen emitted path of each class, sorted by className. */
  classPaths: ClassPathEntry[];
  /** Absent when there is none. Sorted by kind, then path. */
  problems?: TranslationProblem[];
  /** Imports read through getDefinitionByName to cut an import cycle (Requirement 37.3); absent when none. Sorted by (className, line, target). */
  importCuts?: ImportCutSite[];
  /** Hand-written classes of the Handwritten_Set that the project uses, sorted by className (Requirement 33.3, 33.4); absent when none. */
  handwritten?: HandwrittenReportEntry[];
}

/** One rewritten site of the import-cycle cut: a use of 	arget in className at emitted line line. */
export interface ImportCutSite {
  className: string;
  target: string;
  line: number;
}

export interface ReportClassInput {
  className: string;
  overridden: boolean;
  /** Emitted file of the class; default src/<className>.ts. */
  path?: string;
  diagnostics: readonly Diagnostic[];
  /** The D5 fallback produced this class's file. */
  parseFailed?: true;
  /** Maps an emitted line to its AS3 line, or null when generated. Absent means always null. */
  as3LineOf?: (emittedLine: number) => number | null;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function classStatus(diags: readonly Diagnostic[], typeErrorCount: number): ClassStatus {
  if (typeErrorCount > 0 || diags.some((d) => d.kind === 'unsupported-construct' || d.kind === 'unresolved-identifier')) return 'unsupported';
  if (diags.some((d) => d.kind === 'loose-type' || d.kind === 'child-field-initialiser' || d.kind === 'super-argument-field')) return 'loose';
  return 'clean';
}

export interface ReportExtras {
  omissions?: readonly ClassOmission[];
  loose?: readonly LooseClass[];
  classPaths?: readonly ClassPathEntry[];
  problems?: readonly TranslationProblem[];
  importCuts?: readonly ImportCutSite[];
  handwritten?: readonly HandwrittenReportEntry[];
}

/** Line of the class-omitted Diagnostic: the first error line for a syntax error or an unresolved import, else 1. */
function omissionLine(o: ClassOmission): number {
  const r = o.reason;
  if (r.kind === 'bundler-parse') return r.line;
  return r.kind === 'syntax-error' ? r.firstLine : r.kind === 'unresolved-import' || r.kind === 'missing-export' || r.kind === 'load-time-error' ? r.line : 1;
}

export function buildReport(
  classes: readonly ReportClassInput[],
  gate: GateResult | null,
  extras: ReportExtras = {},
): TranslationReport {
  const omissions = [...(extras.omissions ?? [])].sort((a, b) => cmp(a.className, b.className));
  const omittedBy = new Map(omissions.map((o) => [o.className, o]));
  const looseNames = new Set((extras.loose ?? []).map((l) => l.className));
  const byFile = new Map<string, ReportClassInput>();
  for (const c of classes) byFile.set(c.path ?? `src/${c.className}.ts`, c);

  const perClass = new Map<string, GateError[]>();
  const otherErrors: GateError[] = [];
  for (const e of gate?.errors ?? []) {
    const owner = byFile.get(e.file);
    if (owner === undefined) {
      otherErrors.push(e);
    } else {
      const list = perClass.get(owner.className) ?? [];
      list.push(e);
      perClass.set(owner.className, list);
    }
  }

  const entries: ClassReportEntry[] = classes.map((c) => {
    const omission = omittedBy.get(c.className);
    const own: Diagnostic[] = [...c.diagnostics];
    if (omission !== undefined && !c.overridden) {
      own.push({ kind: 'class-omitted', line: omissionLine(omission), message: omissionMessage(omission) });
    }
    const diagnostics = c.overridden
      ? []
      : own.sort((a, b) => a.line - b.line || cmp(a.kind, b.kind) || cmp(a.message, b.message));
    const typeErrors: TypeErrorEntry[] = (perClass.get(c.className) ?? [])
      .map((e) => ({
        line: e.line,
        column: e.column,
        code: e.code,
        message: e.message,
        as3Line: c.overridden || c.as3LineOf === undefined ? null : c.as3LineOf(e.line),
      }))
      .sort((a, b) => a.line - b.line || a.column - b.column || a.code - b.code || cmp(a.message, b.message));
    return {
      className: c.className,
      status: classStatus(diagnostics, typeErrors.length),
      overridden: c.overridden,
      omitted: omission !== undefined,
      loose: looseNames.has(c.className),
      diagnostics,
      typeErrors,
      ...(c.parseFailed === true ? { parseFailed: true as const } : {}),
    };
  });
  entries.sort((a, b) => cmp(a.className, b.className));

  otherErrors.sort(
    (a, b) =>
      cmp(a.file, b.file) || a.line - b.line || a.column - b.column || a.code - b.code || cmp(a.message, b.message),
  );

  const classPaths = [...(extras.classPaths ?? [])]
    .map((p) => ({ className: p.className, originalPath: p.originalPath, path: p.path }))
    .sort((a, b) => cmp(a.className, b.className));

  const problems = [...(extras.problems ?? [])].sort((a, b) => cmp(a.kind, b.kind) || cmp(a.path ?? '', b.path ?? '') || cmp(a.message, b.message));
  const importCuts = [...(extras.importCuts ?? [])].sort((a, b) => cmp(a.className, b.className) || a.line - b.line || cmp(a.target, b.target));
  const handwritten = [...(extras.handwritten ?? [])]
    .map((h) => ({ className: h.className, reason: h.reason, ...(h.licence === undefined ? {} : { licence: h.licence }), replacesTranslated: h.replacesTranslated }))
    .sort((a, b) => cmp(a.className, b.className));
  return {
    formatVersion: 1,
    typeCheck: gate === null ? 'skipped' : 'ran',
    typeCheckOptions: { strictNullChecks: false },
    classes: entries,
    omittedClasses: omissions,
    otherErrors,
    classPaths,
    ...(problems.length === 0 ? {} : { problems }),
    ...(importCuts.length === 0 ? {} : { importCuts }),
    ...(handwritten.length === 0 ? {} : { handwritten }),
  };
}

export function serialiseReport(r: TranslationReport): string {
  return canonicalJson(r, 'translationReport');
}

/** One `flash-api-gap` problem per (class, Flash class, member) of every emitted, non-overridden class (Requirement 17.5). */
export function flashApiGapProblems(classes: readonly TranslatedClass[], overridden: ReadonlySet<string>): TranslationProblem[] {
  const out: TranslationProblem[] = [];
  for (const c of classes) {
    if (overridden.has(c.className)) continue;
    for (const u of c.flashApiGaps ?? []) {
      out.push({
        kind: 'flash-api-gap',
        className: c.className,
        flashClass: u.qualified,
        ...(u.member === undefined ? {} : { member: u.member }),
        message: flashApiGapMessage(c.className, u),
        line: u.line,
      });
    }
  }
  return out;
}

/** One entry per `unsupported-construct` Diagnostic, and one `as3-interface` Named_Limit per AS3 interface that was not translated, of every emitted, non-overridden class. */
export function untranslatedCodeEntries(
  classes: readonly TranslatedClass[],
  overridden: ReadonlySet<string>,
): UnsupportedFeatureEntry[] {
  const out: UnsupportedFeatureEntry[] = [];
  for (const c of classes) {
    if (overridden.has(c.className)) continue;
    if (c.as3Interface === true) {
      out.push({
        kind: 'as3-interface',
        tag: c.className,
        message: `AS3 interface ${c.className} is not translated to TypeScript (a member cannot be expressed); classes that use it as a value are left out of the registry`,
      });
    }
    for (const d of c.diagnostics) {
      if (d.kind !== 'unsupported-construct') continue;
      out.push({ kind: 'untranslated-code', tag: c.className, message: `line ${d.line}: ${d.message}` });
    }
  }
  return out;
}
