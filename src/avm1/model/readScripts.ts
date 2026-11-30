// AVM1 script model (contract point 1): the scripts FFDec exported for an ActionScript 1/2 file, each with the
// timeline, button or placement it belongs to. `buildAvm1Units` is pure; `readAvm1Scripts` reads the files.
//
// File names were read in FFDec 26.4.0 exports of the Ruffle avm1 tests (`.work/`), relative to `scripts/`:
//   frame_N/DoAction.as, frame_N/DoAction_K.as                        root frame script (K-th DoAction of frame N)
//   DefineSprite_ID[_Name]/frame_N/DoAction[_K].as                    sprite frame script
//   [DefineSprite_ID[_Name]/]frame_N/PlaceObjectV_CHAR_DEPTH/CLIPACTIONRECORD <header>[_K].as   clip event
//   DefineButton2_ID/BUTTONCONDACTION <header>[_K].as                 button action
//   __Packages/a/b/C.as                                               AS2 class a.b.C (a DoInitAction)
//   <exportName>.as, DoInitAction[_K].as                              other DoInitAction (#initclip)
// The `<header>` is the first line of the source, for example `on(press)` or `onClipEvent(enterFrame)`.
// A file that matches none of these is left out; the pipeline counts it as not considered.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Avm1Owner, Avm1ScriptUnit } from '../types';
import { parseAvm1Dump } from './dump';
import type { Avm1Dump } from './dump';
import { buildAvm1Exports } from './exports';
import type { Avm1Exports } from './exports';

export interface ScriptFile {
  /** Posix path relative to the `scripts/` directory. */
  path: string;
  text: string;
}

/** Flash key codes of `on(keyPress "<Name>")` (SWF specification, BUTTONCONDACTION CondKeyPress). */
const KEY_NAMES: Readonly<Record<string, number>> = {
  Left: 1, Right: 2, Home: 3, End: 4, Insert: 5, Delete: 6, Backspace: 8, Enter: 13,
  Up: 14, Down: 15, PageUp: 16, PageDown: 17, Tab: 18, Escape: 19, Space: 32,
};

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Decodes the key of `keyPress "<Enter>"`, `keyPress "a"` or `keyPress "\x07"`; null when it is none of these. */
export function keyCodeOf(literal: string): number | null {
  const m = /^"(.*)"$/.exec(literal.trim());
  if (m === null) return null;
  const body = m[1];
  const named = /^<(\w+)>$/.exec(body);
  if (named !== null) return KEY_NAMES[named[1]] ?? null;
  const hex = /^\\x([0-9a-fA-F]{2})$/.exec(body);
  if (hex !== null) return parseInt(hex[1], 16);
  if (body === '\\"' || body === '\\\\') return body.charCodeAt(1);
  if (body.length === 1) return body.charCodeAt(0);
  return null;
}

/**
 * Events of the header line of a button or clip event script: `on(release, releaseOutside)` gives
 * ['release', 'releaseOutside'], `on(keyPress "<Left>")` gives ['keyPress:1']. Null when the first line is no header.
 */
export function headerEvents(source: string): string[] | null {
  const first = source.replace(/^﻿/, '').trimStart();
  const m = /^(on|onClipEvent)\s*\(([^)]*)\)/.exec(first);
  if (m === null) return null;
  const parts: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < m[2].length; i++) {
    const c = m[2][i];
    if (c === '\\' && quoted) {
      cur += c + (m[2][i + 1] ?? '');
      i++;
      continue;
    }
    if (c === '"') quoted = !quoted;
    if (c === ',' && !quoted) {
      parts.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  parts.push(cur.trim());
  const events: string[] = [];
  for (const p of parts) {
    if (p === '') return null;
    const key = /^keyPress\s+(.+)$/.exec(p);
    if (key !== null) {
      const code = keyCodeOf(key[1]);
      if (code === null) return null;
      events.push(`keyPress:${code}`);
    } else if (/^\w+$/.test(p)) events.push(p);
    else return null;
  }
  return events;
}

type Parsed =
  | { kind: 'frame'; timeline: 'root' | number; frame: number; k: number }
  | { kind: 'clipEvent'; timeline: 'root' | number; frame: number; characterId: number; depth: number; header: string; k: number }
  | { kind: 'button'; characterId: number; header: string; k: number }
  | { kind: 'class'; className: string }
  | { kind: 'initClipName'; name: string }
  | { kind: 'initClipAnon'; k: number };

const SPRITE = String.raw`(?:DefineSprite_(\d+)(?:_[^/]*)?/)?`;
const FRAME_RE = new RegExp(String.raw`^${SPRITE}frame_(\d+)/DoAction(?:_(\d+))?\.as$`);
const CLIP_RE = new RegExp(String.raw`^${SPRITE}frame_(\d+)/PlaceObject\d?_(\d+)_(?:[^/]*_)?(\d+)/CLIPACTIONRECORD (.+?)(?:_(\d+))?\.as$`);
const BUTTON_RE = /^DefineButton2?_(\d+)(?:_[^/]*)?\/BUTTONCONDACTION (.+?)(?:_(\d+))?\.as$/;
const BUTTON1_RE = /^DefineButton_(\d+)(?:_[^/]*)?\/DefineButton_\d+\.as$/;
const CLASS_RE = /^__Packages\/(.+)\.as$/;
const INIT_ANON_RE = /^DoInitAction(?:_(\d+))?\.as$/;
const ROOT_FILE_RE = /^([^/]+)\.as$/;

function timelineOf(sprite: string | undefined): 'root' | number {
  return sprite === undefined ? 'root' : Number(sprite);
}

/** Classifies one exported path; null for a path of no known shape. */
export function parseScriptPath(path: string): Parsed | null {
  let m = FRAME_RE.exec(path);
  if (m !== null) return { kind: 'frame', timeline: timelineOf(m[1]), frame: Number(m[2]), k: m[3] === undefined ? 1 : Number(m[3]) };
  m = CLIP_RE.exec(path);
  if (m !== null) {
    return { kind: 'clipEvent', timeline: timelineOf(m[1]), frame: Number(m[2]), characterId: Number(m[3]), depth: Number(m[4]), header: m[5], k: m[6] === undefined ? 1 : Number(m[6]) };
  }
  m = BUTTON_RE.exec(path);
  if (m !== null) return { kind: 'button', characterId: Number(m[1]), header: m[2], k: m[3] === undefined ? 1 : Number(m[3]) };
  m = BUTTON1_RE.exec(path);
  if (m !== null) return { kind: 'button', characterId: Number(m[1]), header: '', k: 1 };
  m = CLASS_RE.exec(path);
  if (m !== null) return { kind: 'class', className: m[1].split('/').join('.') };
  m = INIT_ANON_RE.exec(path);
  if (m !== null) return { kind: 'initClipAnon', k: m[1] === undefined ? 1 : Number(m[1]) };
  m = ROOT_FILE_RE.exec(path);
  if (m !== null) return { kind: 'initClipName', name: m[1] };
  return null;
}

function sameEvents(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((e) => b.includes(e));
}

interface EventFile {
  file: ScriptFile;
  k: number;
  header: string;
  events: string[] | null;
}

/**
 * Puts the files of one button or placement in record order: record i takes the first unused file (lowest
 * suffix) whose header events equal its events. When that does not pair every file with a record, the files keep
 * the order of their names. Returns the files with their events and 1-based record index.
 */
function orderByRecords(files: EventFile[], records: readonly string[][] | undefined): Array<{ f: EventFile; events: string[]; index: number }> {
  const byName = [...files].sort((a, b) => cmp(a.header, b.header) || a.k - b.k);
  const fallback = byName.map((f, i) => ({ f, events: f.events ?? [], index: i + 1 }));
  if (records === undefined || records.length !== files.length || files.some((f) => f.events === null)) return fallback;
  const used = new Set<EventFile>();
  const out: Array<{ f: EventFile; events: string[]; index: number }> = [];
  for (const [i, rec] of records.entries()) {
    const f = byName.find((x) => !used.has(x) && sameEvents(x.events as string[], rec));
    if (f === undefined) return fallback;
    used.add(f);
    out.push({ f, events: f.events as string[], index: i + 1 });
  }
  return out;
}

function timelineKey(t: 'root' | number): string {
  return t === 'root' ? 'root' : `s${t}`;
}

function timelineRank(t: 'root' | number): number {
  return t === 'root' ? -1 : t;
}

/** True when the text is an AS2 class or interface file (optional imports, then `class` or `interface`). */
export function isClassSource(text: string): boolean {
  const body = text.replace(/^﻿/, '').replace(/^\s*(?:import\s+[\w.*]+\s*;\s*)*/, '');
  return /^(?:(?:dynamic|intrinsic)\s+)*(?:class|interface)\s/.test(body);
}

/** A file-name-safe id part from a class or export name. */
function safePart(name: string): string {
  return name.replace(/[^A-Za-z0-9]/g, '_');
}

/**
 * The units of an export, in the order the runtime registers them: the DoInitAction scripts (classes and
 * #initclip) in tag order, then frame scripts (root first, then sprites by id; frame; DoAction order), then
 * button actions (button id, record order), then clip events (timeline, frame, depth, record order).
 * Ids are unique also when compared without case (they name files). Deterministic for the same input.
 */
export function buildAvm1Units(files: readonly ScriptFile[], dump: Avm1Dump): Avm1ScriptUnit[] {
  const sorted = [...files].sort((a, b) => cmp(a.path, b.path));
  const init: Avm1ScriptUnit[] = [];
  const frames: Array<{ u: Avm1ScriptUnit; key: [number, number, number] }> = [];
  const buttons = new Map<number, EventFile[]>();
  const clips = new Map<string, { timeline: 'root' | number; frame: number; characterId: number; depth: number; files: EventFile[] }>();
  const classes = new Map<string, ScriptFile>();
  const named = new Map<string, ScriptFile>();
  const anon = new Map<number, ScriptFile>();

  for (const file of sorted) {
    const p = parseScriptPath(file.path);
    if (p === null) continue;
    const sourcePath = `scripts/${file.path}`;
    if (p.kind === 'frame') {
      const owner: Avm1Owner = p.timeline === 'root' ? { type: 'root' } : { type: 'sprite', characterId: p.timeline };
      const id = `frame_${timelineKey(p.timeline)}_f${p.frame}${p.k === 1 ? '' : `_${p.k}`}`;
      frames.push({ u: { id, kind: 'frame', owner, frame: p.frame, events: [], className: null, sourcePath, source: file.text }, key: [timelineRank(p.timeline), p.frame, p.k] });
    } else if (p.kind === 'button') {
      const list = buttons.get(p.characterId) ?? [];
      // A DefineButton (version 1) script has no header: its one action list runs on release.
      list.push({ file, k: p.k, header: p.header, events: p.header === '' ? ['release'] : headerEvents(file.text) });
      buttons.set(p.characterId, list);
    } else if (p.kind === 'clipEvent') {
      const key = `${timelineKey(p.timeline)}:${p.frame}:${p.depth}:${p.characterId}`;
      const entry = clips.get(key) ?? { timeline: p.timeline, frame: p.frame, characterId: p.characterId, depth: p.depth, files: [] };
      entry.files.push({ file, k: p.k, header: p.header, events: headerEvents(file.text) });
      clips.set(key, entry);
    } else if (p.kind === 'class') classes.set(p.className, file);
    else if (p.kind === 'initClipName') named.set(p.name, file);
    else anon.set(p.k, file);
  }

  // DoInitAction scripts in tag order. A __Packages export is a class; an exported sprite is <name>.as; an
  // unexported one is the K-th DoInitAction.as.
  const usedClasses = new Set<string>();
  let anonK = 0;
  for (const ia of dump.initActions) {
    const name = ia.exportName;
    if (name !== null && name.startsWith('__Packages.')) {
      const className = name.slice('__Packages.'.length);
      const file = classes.get(className);
      if (file === undefined || usedClasses.has(className)) continue;
      usedClasses.add(className);
      // swfmill and hand-made files export plain #initclip code under __Packages too: only a class file is a class.
      if (!isClassSource(file.text)) {
        init.push({ id: `initclip_s${ia.spriteId}`, kind: 'initClip', owner: { type: 'sprite', characterId: ia.spriteId }, frame: null, events: [], className: null, sourcePath: `scripts/${file.path}`, source: file.text });
        continue;
      }
      init.push({ id: `class_${safePart(className)}`, kind: 'class', owner: { type: 'sprite', characterId: ia.spriteId }, frame: null, events: [], className, sourcePath: `scripts/${file.path}`, source: file.text });
    } else if (name !== null && named.has(name)) {
      const file = named.get(name) as ScriptFile;
      named.delete(name);
      init.push({ id: `initclip_s${ia.spriteId}`, kind: 'initClip', owner: { type: 'sprite', characterId: ia.spriteId }, frame: null, events: [], className: null, sourcePath: `scripts/${file.path}`, source: file.text });
    } else if (name === null) {
      anonK++;
      const file = anon.get(anonK);
      if (file === undefined) continue;
      init.push({ id: `initclip_s${ia.spriteId}`, kind: 'initClip', owner: { type: 'sprite', characterId: ia.spriteId }, frame: null, events: [], className: null, sourcePath: `scripts/${file.path}`, source: file.text });
    }
  }

  frames.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);

  const buttonUnits: Avm1ScriptUnit[] = [];
  for (const id of [...buttons.keys()].sort((a, b) => a - b)) {
    const records = dump.buttons.find((b) => b.characterId === id)?.records;
    for (const { f, events, index } of orderByRecords(buttons.get(id) as EventFile[], records)) {
      buttonUnits.push({ id: `button_b${id}_${index}`, kind: 'button', owner: { type: 'button', characterId: id }, frame: null, events, className: null, sourcePath: `scripts/${f.file.path}`, source: f.file.text });
    }
  }

  const clipUnits: Avm1ScriptUnit[] = [];
  const clipKeys = [...clips.values()].sort(
    (a, b) => timelineRank(a.timeline) - timelineRank(b.timeline) || a.frame - b.frame || a.depth - b.depth || a.characterId - b.characterId,
  );
  for (const c of clipKeys) {
    const records = dump.placements.find((p) => p.parent === c.timeline && p.frame === c.frame && p.depth === c.depth && p.characterId === c.characterId)?.records;
    for (const { f, events, index } of orderByRecords(c.files, records)) {
      clipUnits.push({
        id: `clip_${timelineKey(c.timeline)}_f${c.frame}_d${c.depth}_${index}`,
        kind: 'clipEvent',
        owner: { type: 'placement', parent: c.timeline, frame: c.frame, depth: c.depth },
        frame: null,
        events,
        className: null,
        sourcePath: `scripts/${f.file.path}`,
        source: f.file.text,
      });
    }
  }

  return uniqueIds([...init, ...frames.map((f) => f.u), ...buttonUnits, ...clipUnits]);
}

/** Appends `_2`, `_3`... to an id that equals an earlier one without regard to case. */
function uniqueIds(units: Avm1ScriptUnit[]): Avm1ScriptUnit[] {
  const seen = new Set<string>();
  return units.map((u) => {
    let id = u.id;
    for (let n = 2; seen.has(id.toLowerCase()); n++) id = `${u.id}_${n}`;
    seen.add(id.toLowerCase());
    return id === u.id ? u : { ...u, id };
  });
}

async function listScripts(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const rel = prefix === '' ? e.name : `${prefix}/${e.name}`;
    if (e.isDirectory()) out.push(...(await listScripts(join(dir, e.name), rel)));
    else if (e.isFile() && e.name.endsWith('.as')) out.push(rel);
  }
  return out;
}

/** Reads `<workDir>/scripts` and the structure dump (a file path) and returns the units (see buildAvm1Units). */
export async function readAvm1Scripts(workDir: string, structureDump: string): Promise<Avm1ScriptUnit[]> {
  return (await readAvm1Model(workDir, structureDump)).units;
}

/** The units of readAvm1Scripts and the linkage names of the same dump, read once. */
export async function readAvm1Model(workDir: string, structureDump: string): Promise<{ units: Avm1ScriptUnit[]; exports: Avm1Exports }> {
  const scriptsDir = join(workDir, 'scripts');
  const paths = (await listScripts(scriptsDir)).sort(cmp);
  const files: ScriptFile[] = [];
  for (const p of paths) files.push({ path: p, text: await readFile(join(scriptsDir, ...p.split('/')), 'utf8') });
  const dump = parseAvm1Dump(await readFile(structureDump, 'utf8'));
  return { units: buildAvm1Units(files, dump), exports: buildAvm1Exports(dump.exports) };
}
