// The linkage names of an AS1/2 file (ExportAssets) as the AVM1 runtime takes them: `startAvm1(player, { exports })`,
// used by attachMovie and Object.registerClass. Pure and deterministic.
//
// The runtime looks a name up without case for A-Z (template/avm1/engine.ts, attach_movie: "cLiP" finds "Clip"). So
// names are grouped by that folded form. A group whose names all lead to one character id goes into the table as it
// is (every spelling, repeats once). A group that leads to two or more ids is ambiguous: which one Flash would take is
// not known here, so none of its names goes into the table and the group is returned as a conflict, to be reported by
// name. A name exported twice under the same id is no conflict.
import type { DumpExport } from './dump';

export interface Avm1ExportConflict {
  /** The names of the group, distinct, in code unit order. */
  names: string[];
  /** The character ids they lead to, ascending. */
  characterIds: number[];
}

export interface Avm1Exports {
  /** Linkage name -> character id, sorted by name in code unit order. */
  table: Array<[string, number]>;
  /** Groups left out of the table, sorted by their first name. */
  conflicts: Avm1ExportConflict[];
}

export const NO_AVM1_EXPORTS: Avm1Exports = { table: [], conflicts: [] };

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Lower case for A-Z only, as the runtime folds a linkage name. */
export function asciiFold(name: string): string {
  return name.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

export function buildAvm1Exports(pairs: readonly DumpExport[]): Avm1Exports {
  const groups = new Map<string, { names: Set<string>; ids: Set<number> }>();
  for (const p of pairs) {
    const key = asciiFold(p.name);
    const g = groups.get(key) ?? { names: new Set<string>(), ids: new Set<number>() };
    g.names.add(p.name);
    g.ids.add(p.characterId);
    groups.set(key, g);
  }
  const table: Array<[string, number]> = [];
  const conflicts: Avm1ExportConflict[] = [];
  for (const g of groups.values()) {
    const names = [...g.names].sort(cmp);
    const ids = [...g.ids].sort((a, b) => a - b);
    if (ids.length === 1) for (const n of names) table.push([n, ids[0]]);
    else conflicts.push({ names, characterIds: ids });
  }
  table.sort((a, b) => cmp(a[0], b[0]));
  conflicts.sort((a, b) => cmp(a.names[0], b.names[0]));
  return { table, conflicts };
}
