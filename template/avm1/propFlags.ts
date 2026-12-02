// ASSetPropFlags: the AVM1 property attributes on plain JavaScript properties.
//   1 dont-enumerate   -> the property is not enumerable
//   2 dont-delete      -> rt.del leaves it (the JavaScript property stays configurable, so the flag can be cleared)
//   4 read-only        -> a data property is not writable (writes through rt.set and the scopes do nothing)
//   128, 1024, 4096, 8192, 16384: the property exists only from SWF 6, 7, 8, 9, 10 on, and 256 hides it in SWF 6
//   only; a hidden property is taken off the object and kept aside, and put back when the flag is cleared
//   (as_set_prop_flags_version_swf5..9: SWF 5 hides 0x7480, SWF 6 0x7500, SWF 7 0x7000, SWF 8 0x6000, SWF 9 0x4000).
// The new attributes are (old & ~clear) | set (as_set_prop_flags: "ASSetPropFlags(o, 'a', 1, 1)" leaves a hidden).

const DONT_ENUM = 1;
const DONT_DELETE = 2;
const READ_ONLY = 4;
/** Version flag -> the first SWF version that sees the property. */
const VERSION_FLAGS: ReadonlyArray<readonly [number, number]> = [[128, 6], [1024, 7], [4096, 8], [8192, 9], [16384, 10]];
const HIDDEN_IN_SWF6 = 256;

// The JavaScript built-in prototypes are AVM1's too (Object.prototype is AVM1 Object.prototype). A property a movie puts
// on one of them (`Object.prototype.lifeBar = this`) is kept non-enumerable in JavaScript, or every for..in of the page
// (PixiJS builds shader uniforms that way) would meet it; AVM1 still enumerates it, through avm1HiddenNames.
const HOST_PROTOTYPES: ReadonlySet<object> = new Set<object>([
  Object.prototype, Array.prototype, Function.prototype, String.prototype, Number.prototype, Boolean.prototype,
]);
const avm1EnumOf = new WeakMap<object, Set<string>>();

/** True for a JavaScript built-in prototype that AVM1 shares. */
export function isHostPrototype(obj: object): boolean {
  return HOST_PROTOTYPES.has(obj);
}

/** Sets a property of a host prototype: a new one is AVM1-enumerable but not JavaScript-enumerable. */
export function setOnHostPrototype(obj: object, name: string, value: unknown): void {
  const d = Object.getOwnPropertyDescriptor(obj, name);
  if (d !== undefined) {
    Reflect.set(obj, name, value);
    return;
  }
  Object.defineProperty(obj, name, { value, writable: true, configurable: true, enumerable: false });
  let set = avm1EnumOf.get(obj);
  if (set === undefined) avm1EnumOf.set(obj, (set = new Set()));
  set.add(name);
}

/** Marks an own property of a host prototype as AVM1-enumerable and makes it non-enumerable in JavaScript. */
export function hideOnHostPrototype(obj: object, name: string): void {
  const d = Object.getOwnPropertyDescriptor(obj, name);
  if (d === undefined || d.configurable === false) return;
  Object.defineProperty(obj, name, { ...d, enumerable: false });
  let set = avm1EnumOf.get(obj);
  if (set === undefined) avm1EnumOf.set(obj, (set = new Set()));
  set.add(name);
}

/** The own names of a host prototype that AVM1 enumerates although JavaScript does not. */
export function avm1HiddenNames(obj: object): string[] {
  const set = avm1EnumOf.get(obj);
  if (set === undefined) return [];
  return [...set].filter((n) => Object.prototype.hasOwnProperty.call(obj, n));
}

const flagsOf = new WeakMap<object, Map<string, number>>();
const hiddenOf = new WeakMap<object, Map<string, PropertyDescriptor>>();

/** True when ASSetPropFlags made `name` on `obj` dont-delete. */
export function isDontDelete(obj: object, name: string): boolean {
  return ((flagsOf.get(obj)?.get(name) ?? 0) & DONT_DELETE) !== 0;
}

export function hiddenByVersion(flags: number, swfVersion: number): boolean {
  if ((flags & HIDDEN_IN_SWF6) !== 0 && swfVersion === 6) return true;
  return VERSION_FLAGS.some(([bit, from]) => (flags & bit) !== 0 && swfVersion < from);
}

/** Applies ASSetPropFlags(obj, names, set, clear) for a SWF of `swfVersion`; `names` null means every own name. */
export function setPropFlags(obj: object, names: readonly string[] | null, set: number, clear: number, swfVersion: number): void {
  let flags = flagsOf.get(obj);
  if (flags === undefined) flagsOf.set(obj, (flags = new Map()));
  let hidden = hiddenOf.get(obj);
  if (hidden === undefined) hiddenOf.set(obj, (hidden = new Map()));
  const list = names ?? [...Object.getOwnPropertyNames(obj), ...hidden.keys()];
  for (const name of list) {
    const aside = hidden.get(name);
    const d = aside ?? Object.getOwnPropertyDescriptor(obj, name);
    if (d === undefined || d.configurable === false) continue;
    const host = HOST_PROTOTYPES.has(obj);
    const enumerable = d.enumerable === true || (host && (avm1EnumOf.get(obj)?.has(name) ?? false));
    const old = flags.get(name) ?? ((enumerable ? 0 : DONT_ENUM) | ('value' in d && d.writable === false ? READ_ONLY : 0));
    const next = (old & ~clear) | set;
    flags.set(name, next);
    // On a host prototype the JavaScript property stays non-enumerable; AVM1 enumeration is kept in avm1EnumOf.
    const nd: PropertyDescriptor = { ...d, enumerable: !host && (next & DONT_ENUM) === 0 };
    if (host) {
      let names = avm1EnumOf.get(obj);
      if (names === undefined) avm1EnumOf.set(obj, (names = new Set()));
      if ((next & DONT_ENUM) === 0) names.add(name);
      else names.delete(name);
    }
    if ('value' in d) nd.writable = (next & READ_ONLY) === 0;
    if (hiddenByVersion(next, swfVersion)) {
      if (aside === undefined) Reflect.deleteProperty(obj, name);
      hidden.set(name, nd);
    } else {
      hidden.delete(name);
      Object.defineProperty(obj, name, nd);
    }
  }
}
