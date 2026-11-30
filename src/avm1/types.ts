// Shared types of the AVM1 (ActionScript 1/2) path: the script model (contract point 1) and the
// translator (contract point 2) of the AVM1 streams brief. The shapes are the contract's text; only the
// type names that the contract uses without spelling out (Avm1Limit, the result alias) are added here.
// Pure types: no imports, no code.

/** One script of an AS1/2 file, as FFDec exported it, with where it runs (contract point 1). */
export type Avm1ScriptUnit = {
  id: string,
  kind: 'frame' | 'button' | 'clipEvent' | 'class' | 'initClip',
  owner: { type: 'root' } | { type: 'sprite', characterId: number }
       | { type: 'button', characterId: number }
       | { type: 'placement', parent: 'root' | number, frame: number, depth: number },
  frame: number | null,            // 1-based, for kind 'frame'
  events: string[],                // for button / clipEvent, e.g. ['release','releaseOutside']
  className: string | null,        // for kind 'class', e.g. 'com.x.Ball'
  sourcePath: string, source: string,
};

export type Avm1UnitKind = Avm1ScriptUnit['kind'];
export type Avm1Owner = Avm1ScriptUnit['owner'];

/** A construct the translator cannot carry over; the unit is then not translated (contract point 2). */
export type Avm1Problem = { construct: string, line: number, text: string };

/**
 * A construct that was translated with a known difference from AVM1 (a Named_Limit). The contract names the
 * type but not its shape; it has the shape of Avm1Problem so both can be reported the same way.
 */
export type Avm1Limit = { construct: string, line: number, text: string };

/** Result of translateAvm1Unit (contract point 2). */
export type Avm1TranslateResult =
  | { ok: true, code: string, limits: Avm1Limit[] }
  | { ok: false, problems: Avm1Problem[] };
