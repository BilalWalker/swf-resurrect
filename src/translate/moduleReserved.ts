/**
 * Names AS3 accepts as identifiers that an ES module (always strict mode) rejects as a binding: `yield` and `await`
 * are reserved in module code, `let` and `enum` in strict code. An AS3 package-level function of such a name
 * (Alchemy's `sample.libgme.yield`) is emitted as `<name>$` and exported under its own name
 * (`export { yield$ as yield }`); its importers bind it as `<name>$`, so the export name, and with it the
 * missing-export check of the emitter, stays the AS3 name.
 */
export const MODULE_RESERVED: ReadonlySet<string> = new Set(['yield', 'await', 'let', 'enum']);

/** The binding written for a name: `<name>$` for a module-reserved name, else the name itself. */
export function moduleSafeName(name: string): string {
  return MODULE_RESERVED.has(name) ? `${name}$` : name;
}
