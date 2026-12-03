// Groups the list of what was left out for the result page. A file with 64 scripts gets the same limit 64 times,
// once per script; shown row by row it buries the other entries. Entries that say the same thing become one row
// with a count and the places it applies to. Nothing is dropped: every entry is in exactly one group.

export interface GraveEntry {
  kind: string;
  message: string;
  id: number | null;
  tag: string | null;
}

export interface GraveGroup {
  kind: string;
  /** What the pipeline says, without the place it said it about. */
  message: string;
  /** One per entry that names a place, in list order. */
  places: string[];
  /** Entries in the group; at least `places.length`. */
  count: number;
}

// A message can begin with the place it is about: a script file ("scripts/.../x.as: ") or a text field
// ("text field 22: "). That part differs per entry and the rest does not, so it moves to the places.
const SCRIPT_PLACE = /^(.+?\.as): ([\s\S]+)$/;
const TEXT_FIELD_PLACE = /^(text field \d+): ([\s\S]+)$/;

function split(message: string): { place: string | null; rest: string } {
  const m = SCRIPT_PLACE.exec(message) ?? TEXT_FIELD_PLACE.exec(message);
  return m === null ? { place: null, rest: message } : { place: m[1]!, rest: m[2]! };
}

/** Entries with the same kind and the same message (place removed) form one group, in order of first appearance. */
export function groupUnsupported(list: ReadonlyArray<GraveEntry>): GraveGroup[] {
  const groups = new Map<string, GraveGroup>();
  for (const u of list) {
    const { place, rest } = split(u.message);
    const key = `${u.kind}\u0000${rest}`;
    let g = groups.get(key);
    if (g === undefined) groups.set(key, (g = { kind: u.kind, message: rest, places: [], count: 0 }));
    g.count += 1;
    const where = [u.id !== null ? `id ${u.id}` : null, u.tag, place].filter((x): x is string => x !== null && x !== '').join(' · ');
    if (where !== '') g.places.push(where);
  }
  return [...groups.values()];
}
