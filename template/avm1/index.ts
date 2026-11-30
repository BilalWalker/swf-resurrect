// The ActionScript 1/2 (AVM1) runtime of an emitted project. Translated units import their types from here and the
// generated `src/avm1/index.ts` registers them with `registerAvm1Script`; `main.ts` calls `startAvm1(player, ...)`.
export type { Avm1Object, Avm1Owner, Avm1Runtime, Avm1Scope, Avm1UnitFn, Avm1UnitKind, Avm1UnitMeta } from './types';
export { registerAvm1Script, startAvm1 } from './registry';
export type { Avm1StartOptions } from './engine';
