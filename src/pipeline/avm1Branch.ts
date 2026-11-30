// The AVM1 branch of the pipeline (AVM1 contract point 4): what the translated units give to Emit, to the
// unsupported-features list and to the Translation_Report. Pure: no IO, no clock.
//
// Counting: each unit is a candidate "class" of the Outcome numbers. A unit that translated is emitted and
// registered; it counts as translated (clean, or loose when the gate finds errors in its own file). A unit that did
// not translate is not emitted: it is an omitted candidate with the named problems as its diagnostics, and one
// `untranslated-code` entry per unit names its first construct. So zero translated of more than zero units is
// refused `nothing-translated` by the existing rule.
import type { Avm1Translation } from '../avm1/stage';
import type { ClassOmission, LooseClass } from '../emit/classOmissions';
import type { Avm1EmittedUnit } from '../emit/avm1Files';
import { buildReport } from '../translate/report';
import type { TranslationReport } from '../translate/report';
import type { GateResult } from '../translate/typeCheckGate';
import type { UnsupportedFeatureEntry } from './unsupported';

/** Emitted path of a unit's file. */
export function avm1UnitPath(id: string): string {
  return `src/avm1/${id}.ts`;
}

/** The translated units, in unit order, with their code. */
export function avm1EmittedUnits(t: Avm1Translation): Avm1EmittedUnit[] {
  const out: Avm1EmittedUnit[] = [];
  t.units.forEach((unit, i) => {
    const r = t.results[i];
    if (r.ok) out.push({ unit, code: r.code });
  });
  return out;
}

/**
 * One `untranslated-code` gap entry per unit that did not translate (its first problem, and how many more), one
 * `avm1-limit` Named_Limit entry per limit of a translated unit, and one per ambiguous group of linkage names.
 */
export function avm1Unsupported(t: Avm1Translation): UnsupportedFeatureEntry[] {
  const out: UnsupportedFeatureEntry[] = [];
  t.units.forEach((unit, i) => {
    const r = t.results[i];
    if (!r.ok) {
      const p = r.problems[0];
      const more = r.problems.length > 1 ? ` (and ${r.problems.length - 1} more)` : '';
      out.push({ kind: 'untranslated-code', tag: unit.id, message: `${unit.sourcePath}: ${p.construct} at line ${p.line}${more}; the script is not run` });
    } else {
      for (const l of r.limits) out.push({ kind: 'avm1-limit', tag: unit.id, message: `${unit.sourcePath}: ${l.construct} at line ${l.line}: ${l.text}` });
    }
  });
  for (const c of t.exports.conflicts) {
    out.push({
      kind: 'avm1-limit',
      tag: 'ExportAssets',
      message: c.names.length === 1
        ? `linkage name ${JSON.stringify(c.names[0])} is exported for the characters ${c.characterIds.join(', ')}; it is left out of the export table, so attachMovie and Object.registerClass do not find it`
        : `linkage names ${c.names.map((n) => JSON.stringify(n)).join(', ')} (equal without case) are exported for the characters ${c.characterIds.join(', ')}; they are left out of the export table, so attachMovie and Object.registerClass do not find them`,
    });
  }
  return out;
}

/** Units whose own file has gate errors (registered and translated, so loose). */
export function avm1Loose(t: Avm1Translation, gate: GateResult | null): LooseClass[] {
  const out: LooseClass[] = [];
  for (const [i, unit] of t.units.entries()) {
    if (!t.results[i].ok) continue;
    const errs = (gate?.errors ?? []).filter((e) => e.file === avm1UnitPath(unit.id));
    if (errs.length > 0) out.push({ className: unit.id, count: errs.length, firstLine: errs[0].line, firstMessage: errs[0].message });
  }
  return out.sort((a, b) => (a.className < b.className ? -1 : a.className > b.className ? 1 : 0));
}

/** The Translation_Report of an AVM1 run: units as classes (className = unit id), problems as diagnostics. */
export function avm1Report(t: Avm1Translation, gate: GateResult | null): TranslationReport {
  const omissions: ClassOmission[] = [];
  const classes = t.units.map((unit, i) => {
    const r = t.results[i];
    if (!r.ok) omissions.push({ className: unit.id, reason: { kind: 'emit-failed' }, symbolIds: [] });
    return {
      className: unit.id,
      overridden: false,
      path: avm1UnitPath(unit.id),
      diagnostics: r.ok ? [] : r.problems.map((p) => ({ kind: 'unsupported-construct' as const, line: p.line, message: `${p.construct}: ${p.text}` })),
    };
  });
  return buildReport(classes, gate, { omissions, loose: avm1Loose(t, gate) });
}
