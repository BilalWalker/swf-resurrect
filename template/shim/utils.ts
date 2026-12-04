// flash.utils additions. Own module: no import of the display classes, so it never joins an import cycle.
import { registeredNameOf } from './classNames';
const definitions = new Map<string, unknown>();
/** Class to the Qualified_Name it was first registered under (`pkg.Name`). */
const qualifiedNames = new WeakMap<Function, string>();

/** Fills the definition registry. `classes.ts` calls it with every emitted class, before the Player is constructed. */
export function registerDefinitions(table: Readonly<Record<string, unknown>>): void {
  for (const key of Object.keys(table)) {
    const value = table[key];
    definitions.set(key, value);
    // The first name a class is registered under is the name getQualifiedClassName gives.
    if (typeof value === 'function' && !qualifiedNames.has(value)) qualifiedNames.set(value, key);
  }
}

/** `pkg::Name`, the form getQualifiedClassName gives, as the registry key `pkg.Name`. Any other text is unchanged. */
function registryKey(name: string): string {
  const at = name.lastIndexOf('::');
  return at < 0 ? name : `${name.slice(0, at)}.${name.slice(at + 2)}`;
}

/** The Flash form of a registry key: `pkg.sub.Name` is `pkg.sub::Name`; a name with no package is unchanged. */
function flashName(key: string): string {
  const at = key.lastIndexOf('.');
  return at < 0 ? key : `${key.slice(0, at)}::${key.slice(at + 1)}`;
}

/** The class registered under the Qualified_Name `name`, written `pkg.Name` or `pkg::Name`. Throws like Flash's ReferenceError when there is none. */
export function getDefinitionByName(name: string): any {
  const key = registryKey(String(name));
  if (definitions.has(key)) return definitions.get(key);
  const topLevel = TOP_LEVEL_CLASSES.get(key);
  if (topLevel === undefined) throw new Error(`ReferenceError: Error #1065: Variable ${name} is not defined.`);
  return topLevel;
}

/**
 * The top-level classes of ActionScript that are JavaScript's own here. Flash finds them by name as it finds any
 * class (`getDefinitionByName(getQualifiedClassName([]))` gives Array); a registered class of the same name wins.
 */
const TOP_LEVEL_CLASSES: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ['Array', Array], ['Object', Object], ['String', String], ['Number', Number], ['Boolean', Boolean],
  ['Date', Date], ['RegExp', RegExp], ['Error', Error], ['Function', Function], ['Math', Math],
]);

/** True when a class is registered under `name`. For ApplicationDomain.hasDefinition. */
export function hasDefinitionNamed(name: string): boolean {
  const key = registryKey(String(name));
  return definitions.has(key) || TOP_LEVEL_CLASSES.has(key);
}

/** Every registered name, sorted by code unit. For ApplicationDomain.getQualifiedDefinitionNames. */
export function definitionNames(): string[] {
  return [...definitions.keys()].sort();
}

/**
 * The class name of an instance or of a class object. The name comes from a registry (never from
 * constructor.name, which a minified build mangles): a class of the Shim gives its short name (`Sprite`; Flash gives
 * `flash.display::Sprite`), a class of the game gives its Qualified_Name in the Flash form (`pkg.sub::Name`), and a
 * class in neither registry gives its JavaScript function name.
 */
export function getQualifiedClassName(value: unknown): string {
  if (value === null || value === undefined) return String(value);
  const cls = typeof value === 'function' ? value : (value as object).constructor;
  if (typeof cls !== 'function') return typeof value;
  return nameOfClass(cls);
}

/**
 * A class registered with registerDefinitions under a name with a package gives that name as `pkg::Name`, whatever
 * short name it also has (the Player gives every linked class its short name for toString). Else the short name
 * given to registerClassName (the Shim's own classes), else a registered name with no package, else the JavaScript
 * function name.
 */
function nameOfClass(cls: Function): string {
  const key = qualifiedNames.get(cls);
  if (key !== undefined && key.includes('.')) return flashName(key);
  return registeredNameOf(cls) ?? key ?? cls.name;
}

/**
 * The name of the base class of an instance or of a class object, in the form getQualifiedClassName gives; null for
 * a class with no base class and for a value that has no class.
 */
export function getQualifiedSuperclassName(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const cls = typeof value === 'function' ? value : (value as object).constructor;
  if (typeof cls !== 'function') return null;
  const base: unknown = Object.getPrototypeOf(cls);
  if (typeof base !== 'function' || base === Function.prototype) return cls === Object ? null : 'Object';
  return nameOfClass(base);
}
let timeSource: (() => number) | null = null;
let timeStart = 0;
/** Shim-internal: the Player calls this once when it is constructed, so getTimer() reads the Player clock. */
export function setTimeSource(now: () => number): void {
  timeSource = now;
  timeStart = now();
}
/** Whole milliseconds since the Player was constructed, from the Player clock and never Date.now(). 0 with no Player. */
export function getTimer(): number {
  return timeSource === null ? 0 : Math.floor(timeSource() - timeStart);
}

/**
 * `value is cls` where `cls` is a Class held in a variable. JS `instanceof` is false for primitives, so Number, String
 * and Boolean compare by typeof; Object and `*` accept any value that is not null or undefined.
 */
export function isInstanceOf(value: unknown, cls: unknown): boolean {
  if (cls === Number) return typeof value === 'number';
  if (cls === String) return typeof value === 'string';
  if (cls === Boolean) return typeof value === 'boolean';
  if (cls === Object) return value !== null && value !== undefined;
  return typeof cls === 'function' && value instanceof cls;
}
