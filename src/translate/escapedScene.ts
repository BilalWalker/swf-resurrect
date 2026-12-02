// Scene_JSON names of things FFDec escaped in the scripts (Core: no node:* import). See src/convert/ffdecNames.ts.
import { escapedNamesIn, escapedScriptClass, mangleEscapedName } from '../convert/ffdecNames';
import type { DisplayListEntry, SceneJson } from '../../template/runtime/scene';

/**
 * Gives the linked classes and the placed instances that the scripts name in FFDec's escaped form the identifiers the
 * translated code uses: a class name `native while.default finally` whose script is
 * `§native while§/§default finally§.as` becomes `$native_x20_while.$default_x20_finally`, and an instance named `[U`
 * becomes `$_x5b_U` when some script writes `§[U§`. `getQualifiedClassName` and `name` then give these identifiers,
 * not the original text. Returns true when anything was renamed. Changes `scene` in place.
 */
export function renameEscapedInScene(scene: SceneJson, scriptPaths: readonly string[], sources: readonly string[]): boolean {
  const classes = new Map<string, string>();
  for (const p of scriptPaths) {
    const c = escapedScriptClass(p);
    if (c !== null) classes.set(c.original, c.mangled);
  }
  const instances = new Set<string>();
  for (const src of sources) for (const n of escapedNamesIn(src)) instances.add(n);
  if (classes.size === 0 && instances.size === 0) return false;
  let changed = false;
  const entry = (e: DisplayListEntry): void => {
    if (e.name !== '' && instances.has(e.name)) {
      e.name = mangleEscapedName(e.name);
      changed = true;
    }
  };
  for (const sym of Object.values(scene.symbols)) {
    if (sym.type === 'sprite' || sym.type === 'button') {
      if (sym.className !== undefined && classes.has(sym.className)) {
        sym.className = classes.get(sym.className) as string;
        changed = true;
      }
      if (sym.classAliases !== undefined) {
        sym.classAliases = sym.classAliases.map((a) => {
          const m = classes.get(a);
          if (m === undefined) return a;
          changed = true;
          return m;
        });
      }
    }
    if (sym.type === 'sprite') for (const frame of sym.frames) for (const e of frame) entry(e);
    if (sym.type === 'button') for (const state of Object.values(sym.states)) for (const e of state ?? []) entry(e);
  }
  return changed;
}
