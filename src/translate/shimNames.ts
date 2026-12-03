/**
 * Names the Emitted_Project Shim provides. Pure data: this file must not
 * import from the Shim. The list is generated from the exports of
 * `template/shim/index.ts` by `npm run gen:shim-members` (design D1).
 */
import { SHIM_EXPORT_NAMES } from './shimMembers.generated';

/**
 * The E4X names the translator emits (translate D11). They are listed here as well as in the generated table, so
 * the translator names them the same way before and after the Shim side is regenerated.
 */
export const E4X_SHIM_NAMES: readonly string[] = ['XML', 'XMLList', 'toXML', 'toXMLList', 'xmlLiteral', 'isXMLValue'];

/** Names exported by the Shim; imported from '../shim' in translated code. */
export const SHIM_AS3_NAMES: ReadonlySet<string> = new Set(SHIM_EXPORT_NAMES);

/** The names translated code may import from the Shim: its exports and the E4X names (translate D11). */
export const SHIM_IMPORT_NAMES: ReadonlySet<string> = new Set([...SHIM_EXPORT_NAMES, ...E4X_SHIM_NAMES]);
