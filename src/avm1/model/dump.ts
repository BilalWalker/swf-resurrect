// What the AVM1 script model needs from FFDec's -swf2xml dump (format 4.x): the SWF version, the
// script-carrying tags with their place in the timelines, and the order of the event records. Pure: text in,
// values out. Element and attribute names were read in dumps of FFDec 26.4.0 (`.work/` exports of the Ruffle
// avm1 tests clip_events, mouse_events, extends_chain and goto_frame).
import { XMLParser } from 'fast-xml-parser';

/** Where a timeline lives: the root, or a DefineSprite by character id. */
export type TimelineRef = 'root' | number;

/** A PlaceObject2/3 tag with clip actions. */
export interface DumpPlacement {
  parent: TimelineRef;
  /** 1-based frame of the timeline in which the tag stands. */
  frame: number;
  depth: number;
  characterId: number | null;
  /** One event list per CLIPACTIONRECORD, in record order (the order AVM1 runs them in). */
  records: string[][];
}

/** A DefineButton2 tag with condition actions, or a DefineButton tag with actions. */
export interface DumpButton {
  characterId: number;
  /** One event list per BUTTONCONDACTION, in record order. A DefineButton (version 1) has one record, `release`. */
  records: string[][];
}

/** A DoInitAction tag, in tag order, with the name its sprite is exported under (null when not exported). */
export interface DumpInitAction {
  spriteId: number;
  exportName: string | null;
}

/** One name of an ExportAssets tag (a linkage name), in tag and item order. */
export interface DumpExport {
  name: string;
  characterId: number;
}

export interface Avm1Dump {
  swfVersion: number;
  /** DoAction tags per timeline and frame: key `${timeline}:${frame}`, value the count. */
  doActions: Map<string, number>;
  placements: DumpPlacement[];
  buttons: DumpButton[];
  initActions: DumpInitAction[];
  /** Every name of every top-level ExportAssets tag, in tag and item order, repeats kept. */
  exports: DumpExport[];
}

type PNode = Record<string, unknown>;
const ATTR = ':@';

function nameOf(node: PNode): string | undefined {
  return Object.keys(node).find((k) => k !== ATTR && k !== '#text');
}
function attrs(node: PNode): Record<string, string> {
  const a = node[ATTR];
  return a !== null && typeof a === 'object' ? (a as Record<string, string>) : {};
}
function kids(node: PNode): PNode[] {
  const name = nameOf(node);
  if (name === undefined) return [];
  const c = node[name];
  return Array.isArray(c) ? (c as PNode[]) : [];
}
function child(node: PNode, element: string): PNode | undefined {
  return kids(node).find((k) => nameOf(k) === element);
}
function items(node: PNode | undefined): PNode[] {
  return node === undefined ? [] : kids(node).filter((k) => nameOf(k) === 'item');
}
function int(v: string | undefined): number | null {
  if (v === undefined || !/^-?\d+$/.test(v)) return null;
  return Number(v);
}

/** CLIPEVENTFLAGS attribute -> event name as FFDec prints it in `onClipEvent(...)` / `on(...)`. */
export const CLIP_EVENT_FLAGS: ReadonlyArray<readonly [string, string]> = [
  ['clipEventLoad', 'load'],
  ['clipEventEnterFrame', 'enterFrame'],
  ['clipEventUnload', 'unload'],
  ['clipEventMouseMove', 'mouseMove'],
  ['clipEventMouseDown', 'mouseDown'],
  ['clipEventMouseUp', 'mouseUp'],
  ['clipEventKeyDown', 'keyDown'],
  ['clipEventKeyUp', 'keyUp'],
  ['clipEventData', 'data'],
  ['clipEventInitialize', 'initialize'],
  ['clipEventPress', 'press'],
  ['clipEventRelease', 'release'],
  ['clipEventReleaseOutside', 'releaseOutside'],
  ['clipEventRollOver', 'rollOver'],
  ['clipEventRollOut', 'rollOut'],
  ['clipEventDragOver', 'dragOver'],
  ['clipEventDragOut', 'dragOut'],
  ['clipEventKeyPress', 'keyPress'],
  ['clipEventConstruct', 'construct'],
];

/** BUTTONCONDACTION attribute -> event name. Two conditions map to dragOver and two to dragOut (menu buttons). */
export const BUTTON_COND_FLAGS: ReadonlyArray<readonly [string, string]> = [
  ['condIdleToOverUp', 'rollOver'],
  ['condOverUpToIddle', 'rollOut'], // FFDec 26.4.0 spells it so
  ['condOverUpToIdle', 'rollOut'],
  ['condOverUpToOverDown', 'press'],
  ['condOverDownToOverUp', 'release'],
  ['condOverDownToOutDown', 'dragOut'],
  ['condOutDownToOverDown', 'dragOver'],
  ['condOutDownToIdle', 'releaseOutside'],
  ['condIdleToOverDown', 'dragOver'],
  ['condOverDownToIdle', 'dragOut'],
];

function flagEvents(a: Record<string, string>, table: ReadonlyArray<readonly [string, string]>): string[] {
  const out: string[] = [];
  for (const [flag, event] of table) if (a[flag] === 'true' && !out.includes(event)) out.push(event);
  return out;
}

function clipRecordEvents(record: PNode): string[] {
  const flags = child(record, 'eventFlags');
  const events = flagEvents(flags === undefined ? {} : attrs(flags), CLIP_EVENT_FLAGS);
  return events.map((e) => (e === 'keyPress' ? `keyPress:${attrs(record).keyCode ?? '0'}` : e));
}

function buttonRecordEvents(record: PNode): string[] {
  const a = attrs(record);
  const events = flagEvents(a, BUTTON_COND_FLAGS);
  const key = int(a.condKeyPress);
  if (key !== null && key !== 0) events.push(`keyPress:${key}`);
  return events;
}

function walkTimeline(tags: PNode[], timeline: TimelineRef, out: Avm1Dump): void {
  let frame = 1;
  for (const tag of tags) {
    const a = attrs(tag);
    const type = a.type;
    if (type === 'ShowFrameTag') {
      frame++;
    } else if (type === 'DoActionTag') {
      const key = `${timeline}:${frame}`;
      out.doActions.set(key, (out.doActions.get(key) ?? 0) + 1);
    } else if ((type === 'PlaceObject2Tag' || type === 'PlaceObject3Tag') && a.placeFlagHasClipActions === 'true') {
      const records = items(child(child(tag, 'clipActions') ?? {}, 'clipActionRecords')).map(clipRecordEvents);
      out.placements.push({ parent: timeline, frame, depth: int(a.depth) ?? 0, characterId: int(a.characterId), records });
    } else if (type === 'DefineSpriteTag' && timeline === 'root') {
      const id = int(a.spriteId);
      if (id !== null) walkTimeline(items(child(tag, 'subTags')), id, out);
    } else if (type === 'DefineButton2Tag') {
      const id = int(a.buttonId);
      if (id !== null) out.buttons.push({ characterId: id, records: items(child(tag, 'actions')).map(buttonRecordEvents) });
    } else if (type === 'DefineButtonTag') {
      const id = int(a.buttonId);
      if (id !== null) out.buttons.push({ characterId: id, records: [['release']] });
    } else if (type === 'DoInitActionTag') {
      const id = int(a.spriteId);
      if (id !== null) out.initActions.push({ spriteId: id, exportName: null });
    }
  }
}

function exportPairs(tags: PNode[]): DumpExport[] {
  const out: DumpExport[] = [];
  for (const tag of tags) {
    if (attrs(tag).type !== 'ExportAssetsTag') continue;
    const ids = items(child(tag, 'tags')).map((n) => int(textOf(n)));
    const ns = items(child(tag, 'names')).map(textOf);
    ids.forEach((id, i) => {
      if (id !== null && ns[i] !== undefined) out.push({ name: ns[i], characterId: id });
    });
  }
  return out;
}

/** The first name each character id is exported under. */
function exportNames(pairs: readonly DumpExport[]): Map<number, string> {
  const names = new Map<number, string>();
  for (const p of pairs) if (!names.has(p.characterId)) names.set(p.characterId, p.name);
  return names;
}

function textOf(node: PNode): string {
  for (const k of kids(node)) {
    const t = k['#text'];
    if (t !== undefined) return String(t);
  }
  return '';
}

/** Reads the dump. Throws only when the text is not an FFDec dump (no `swf` root). */
export function parseAvm1Dump(xmlText: string): Avm1Dump {
  const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', parseAttributeValue: false, parseTagValue: false });
  const doc = parser.parse(xmlText) as PNode[];
  const swf = doc.find((n) => nameOf(n) === 'swf');
  if (swf === undefined) throw new Error('the structure dump has no swf element');
  const tags = items(child(swf, 'tags'));
  const out: Avm1Dump = { swfVersion: int(attrs(swf).version) ?? 0, doActions: new Map(), placements: [], buttons: [], initActions: [], exports: exportPairs(tags) };
  walkTimeline(tags, 'root', out);
  const names = exportNames(out.exports);
  out.initActions = out.initActions.map((i) => ({ spriteId: i.spriteId, exportName: names.get(i.spriteId) ?? null }));
  return out;
}
