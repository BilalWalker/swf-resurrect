// IO part of the AVM1 translate stage: the script model over the unpacked files, then the translator per unit.
import type { Avm1Exports } from './model/exports';
import { readAvm1Model } from './model/readScripts';
import { translateAvm1Unit } from './translate/translate';
import type { Avm1ScriptUnit, Avm1TranslateResult } from './types';

export interface Avm1Translation {
  /** Every unit of the model, in registration order. */
  units: Avm1ScriptUnit[];
  /** The translation of each unit, same order as units. */
  results: Avm1TranslateResult[];
  /** The linkage names (ExportAssets) for startAvm1, and the ambiguous ones left out. */
  exports: Avm1Exports;
}

export async function avm1TranslateStage(workDir: string, structureDumpPath: string, opts: { swfVersion: number }): Promise<Avm1Translation> {
  const { units, exports } = await readAvm1Model(workDir, structureDumpPath);
  const classNames = new Set(units.flatMap((u) => (u.kind === 'class' && u.className !== null ? [u.className] : [])));
  return { units, results: units.map((u) => translateAvm1Unit(u, { ...opts, classNames })), exports };
}
