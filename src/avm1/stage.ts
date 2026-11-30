// IO part of the AVM1 translate stage: the script model over the unpacked files, then the translator per unit.
import { readAvm1Scripts } from './model/readScripts';
import { translateAvm1Unit } from './translate/translate';
import type { Avm1ScriptUnit, Avm1TranslateResult } from './types';

export interface Avm1Translation {
  /** Every unit of the model, in registration order. */
  units: Avm1ScriptUnit[];
  /** The translation of each unit, same order as units. */
  results: Avm1TranslateResult[];
}

export async function avm1TranslateStage(workDir: string, structureDumpPath: string, opts: { swfVersion: number }): Promise<Avm1Translation> {
  const units = await readAvm1Scripts(workDir, structureDumpPath);
  return { units, results: units.map((u) => translateAvm1Unit(u, opts)) };
}
