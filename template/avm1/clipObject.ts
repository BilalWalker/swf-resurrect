// AVM1 clip and button objects: a Proxy over a plain object that holds the clip's variables, in front of the shim
// display object. Property lookup order (documented AVM1 order, see each test named below):
//   1. the clip's own variables;
//   2. the path names `_root`, `_parent`, `_levelN`, `_global`;
//   3. a child clip or button with that instance name (button_children: `_parent[n]` finds the clip by name);
//   4. the display properties `_x`, `_y`, ... (never case-sensitive);
//   5. the prototype chain (MovieClip.prototype methods).
import type { DisplayObject } from '../shim/DisplayObject';
import { namedLimit } from '../shim/internal';
import { MovieClip } from '../shim/MovieClip';
import type { SimpleButton } from '../shim/SimpleButton';
import { Sprite } from '../shim/Sprite';
import { isStage } from '../shim/Stage';
import { applyAffine, IDENTITY, invert, multiply, transformMatrix, type Affine } from '../runtime/affine';
import type { Avm1Engine, Avm1Record } from './engine';
import { MAX_DEPTH, MIN_DEPTH, TIMELINE_DEPTH_OFFSET } from './engine';
import { keyIn, scopeInfo } from './scope';
import type { Avm1Object } from './types';

export interface Prototypes {
  movieClip: Avm1Object;
  button: Avm1Object;
  /** The `_global.MovieClip` constructor (its prototype is `movieClip`). */
  MovieClip: Avm1Object;
  Button: Avm1Object;
}

interface DisplayProp {
  get(e: Avm1Engine, r: Avm1Record): unknown;
  set?(e: Avm1Engine, r: Avm1Record, v: unknown): void;
}

/** Twips: AVM1 stores positions in 1/20 pixel (documented). */
function twips(n: number): number {
  return Math.round(n * 20) / 20;
}

function normaliseDegrees(r: number): number {
  let x = r % 360;
  if (x > 180) x -= 360;
  if (x <= -180) x += 360;
  return x;
}

function num(e: Avm1Engine, v: unknown): number | null {
  const n = e.values.toNumber(v);
  return Number.isFinite(n) ? n : null;
}

const DISPLAY_PROPS: Readonly<Record<string, DisplayProp>> = {
  _x: { get: (_e, r) => r.display.x, set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.x = twips(n); } },
  _y: { get: (_e, r) => r.display.y, set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.y = twips(n); } },
  _xscale: { get: (_e, r) => r.display.scaleX * 100, set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.scaleX = n / 100; } },
  _yscale: { get: (_e, r) => r.display.scaleY * 100, set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.scaleY = n / 100; } },
  _alpha: { get: (_e, r) => r.display.alpha * 100, set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.alpha = n / 100; } },
  _visible: { get: (_e, r) => r.display.visible, set: (e, r, v) => { r.display.visible = e.values.toBoolean(v); } },
  _rotation: { get: (_e, r) => normaliseDegrees(r.display.rotation), set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.rotation = normaliseDegrees(n); } },
  _width: { get: (_e, r) => r.display.width, set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.width = n; } },
  _height: { get: (_e, r) => r.display.height, set: (e, r, v) => { const n = num(e, v); if (n !== null) r.display.height = n; } },
  _name: { get: (_e, r) => r.name, set: (e, r, v) => { r.name = e.values.toString(v); r.display.name = r.name; } },
  _currentframe: { get: (e, r) => e.frameOf(r.display) },
  _totalframes: { get: (e, r) => e.totalFramesOf(r.display) },
  _framesloaded: { get: (e, r) => e.totalFramesOf(r.display) },
  _target: { get: (e, r) => e.targetOf(r) },
  _xmouse: { get: (_e, r) => r.display.mouseX },
  _ymouse: { get: (_e, r) => r.display.mouseY },
  _droptarget: { get: () => '' },
  _url: { get: () => { namedLimit('avm1-url', '_url is empty: the movie has no URL here'); return ''; } },
  _quality: { get: () => 'HIGH', set: () => namedLimit('avm1-quality', '_quality is stored nowhere') },
  _highquality: { get: () => 1, set: () => namedLimit('avm1-quality', '_quality is stored nowhere') },
  _focusrect: { get: () => true, set: () => namedLimit('avm1-focusrect', '_focusrect has no effect') },
  _soundbuftime: { get: () => 5, set: () => namedLimit('avm1-sound', 'sound is not played') },
};

const PROP_BY_LOWER = new Map(Object.entries(DISPLAY_PROPS).map(([k, p]) => [k.toLowerCase(), p] as const));

function displayProp(name: string): DisplayProp | undefined {
  return name.charCodeAt(0) === 95 /* _ */ ? PROP_BY_LOWER.get(name.toLowerCase()) : undefined;
}

/** Handler properties a clip can hold that this runtime never calls: setting one records a Named_Limit. */
const UNSENT_HANDLERS = new Set(['onKeyDown', 'onKeyUp', 'onSetFocus', 'onKillFocus', 'onData', 'onDragOver', 'onDragOut']);

export function makeClipObject(e: Avm1Engine, rec: Avm1Record, proto: Avm1Object): { obj: Avm1Object; vars: Avm1Object } {
  const vars = Object.create(proto) as Avm1Object;
  // SWF 6 and earlier: every name without case (documented); display properties never have case.
  const fold = e.options.swfVersion < 7;
  const ownKey = (target: object, name: string): string | undefined => {
    if (Object.prototype.hasOwnProperty.call(target, name)) return name;
    if (!fold) return undefined;
    const low = name.toLowerCase();
    return Object.getOwnPropertyNames(target).find((k) => k.toLowerCase() === low);
  };
  const pathValue = (raw: string): { found: boolean; value?: unknown } => {
    const name = fold ? raw.toLowerCase() : raw;
    if (name === '_root') return { found: true, value: e.root.obj };
    if (name === '_parent') return { found: true, value: e.parentRecord(rec)?.obj };
    if (name === '_global') return { found: true, value: e.global };
    if (/^_level\d+$/.test(name)) return { found: true, value: name === '_level0' ? e.root.obj : undefined };
    return { found: false };
  };
  const obj = new Proxy(vars, {
    get(target, name, receiver) {
      if (typeof name === 'symbol') return Reflect.get(target, name, receiver);
      const own = ownKey(target, name);
      if (own !== undefined) return target[own];
      const path = pathValue(name);
      if (path.found) return path.value;
      const child = e.childByName(rec, name);
      if (child !== undefined) return child.obj;
      const field = e.textFields.childByName(rec, name);
      if (field !== undefined) return field;
      const p = displayProp(name);
      if (p !== undefined) return p.get(e, rec);
      if (fold && !(name in target)) {
        const k = keyIn(target, name, true);
        if (k !== undefined) return Reflect.get(target, k, receiver);
      }
      return Reflect.get(target, name, receiver);
    },
    set(target, name, value, receiver) {
      if (typeof name === 'string') {
        const p = displayProp(name);
        if (p !== undefined) {
          if (p.set !== undefined) p.set(e, rec, value);
          return true;
        }
        if (UNSENT_HANDLERS.has(name) && typeof value === 'function') {
          namedLimit(`avm1-handler:${name}`, `${name} is stored but never called by this runtime`);
        }
        const own = ownKey(target, name);
        if (own !== undefined && own !== name) {
          Reflect.set(target, own, value, receiver);
          return true;
        }
      }
      // A read-only property (ASSetPropFlags 4) keeps its value; AVM1 gives no error.
      Reflect.set(target, name, value, receiver);
      return true;
    },
    has(target, name) {
      if (typeof name === 'symbol') return Reflect.has(target, name);
      if (ownKey(target, name) !== undefined) return true;
      if (pathValue(name).found) return true;
      if (e.childByName(rec, name) !== undefined) return true;
      if (e.textFields.childByName(rec, name) !== undefined) return true;
      if (displayProp(name) !== undefined) return true;
      return fold ? keyIn(target, name, true) !== undefined : Reflect.has(target, name);
    },
  });
  return { obj, vars };
}

/** Defines non-enumerable natives on an AVM1 prototype. */
function defineNatives(target: object, natives: Record<string, (this: unknown, ...args: unknown[]) => unknown>): void {
  for (const [name, f] of Object.entries(natives)) {
    Object.defineProperty(target, name, { value: f, writable: true, configurable: true, enumerable: false });
  }
}

/** A method that records a Named_Limit and does nothing else. */
function unsupported(what: string): (this: unknown, ...args: unknown[]) => unknown {
  return function (): undefined {
    namedLimit(`avm1-unsupported:${what}`, `${what} is not implemented in the AVM1 runtime`);
    return undefined;
  };
}

/** The concatenated matrix of a display object up to the Stage. */
function concatenated(d: DisplayObject): Affine {
  let m: Affine = IDENTITY;
  for (let p: DisplayObject | null = d; p !== null; ) {
    m = multiply(transformMatrix(p), m);
    const up: DisplayObject['_parent'] = p._parent;
    p = up === null || isStage(up) ? null : (up as DisplayObject);
  }
  return m;
}

export function buildPrototypes(e: Avm1Engine): Prototypes {
  const v = e.values;
  /** The record behind `this`: a clip object, or a scope (a call through the scope chain: the global-function form). */
  const self = (t: unknown): { rec: Avm1Record | undefined; global: boolean } => {
    const info = scopeInfo(t);
    if (info !== undefined) return { rec: e.recordOfObject(info.target), global: true };
    return { rec: e.recordOfObject(t), global: false };
  };
  const live = (r: Avm1Record | undefined): r is Avm1Record => r !== undefined && !r.removed;
  const clipOf = (t: unknown): Avm1Record | undefined => {
    const r = self(t).rec;
    return live(r) && r.kind === 'movieclip' ? r : undefined;
  };

  const movieBytes = (t: unknown): number => {
    const r = self(t).rec;
    const n = e.options.fileLength;
    return r === e.root && n !== undefined && n > 0 ? n : 1;
  };

  const goto = (t: unknown, args: unknown[], play: boolean): void => {
    const { rec, global } = self(t);
    if (!live(rec) || rec.kind !== 'movieclip') return;
    let resolved;
    if (global && args.length >= 2) {
      // The global two-argument form: (scene, frame). FFDec prints the scene as its frame offset (goto_frame2
      // `gotoAndPlay(13, n)` goes to frame 13 + n); a scene name is looked up in the root's scenes.
      const sc = args[0];
      let bias = 0;
      if (typeof sc === 'number') bias = sc;
      else {
        const scenes = (rec.display as Sprite)._ctx?.symbol.scenes ?? [];
        const found = scenes.find((x) => x.name === v.toString(sc));
        if (found === undefined) return;
        bias = found.firstFrame - 1;
      }
      resolved = e.resolveGoto(rec, args[1], bias);
    } else resolved = e.resolveGoto(rec, args[0]);
    if (resolved === null) return;
    e.gotoFrame(resolved.rec, resolved.target, play);
  };

  const mcNatives: Record<string, (this: unknown, ...args: unknown[]) => unknown> = {
    play(this: unknown) {
      const r = clipOf(this);
      // Through the prototype: a child named "play" is a property of the shim clip and would hide the method.
      if (r !== undefined && r.display instanceof MovieClip) MovieClip.prototype.play.call(r.display);
    },
    stop(this: unknown) {
      const r = clipOf(this);
      if (r !== undefined && r.display instanceof MovieClip) MovieClip.prototype.stop.call(r.display);
    },
    gotoAndPlay(this: unknown, ...args: unknown[]) {
      goto(this, args, true);
    },
    gotoAndStop(this: unknown, ...args: unknown[]) {
      goto(this, args, false);
    },
    // goto_methods: prevFrame at frame 1 and nextFrame at the last frame change nothing.
    nextFrame(this: unknown) {
      const r = clipOf(this);
      if (r === undefined) return;
      const f = e.frameOf(r.display);
      if (f < e.totalFramesOf(r.display)) e.gotoFrame(r, { frame: f + 1, runActions: true }, false);
    },
    prevFrame(this: unknown) {
      const r = clipOf(this);
      if (r === undefined) return;
      const f = e.frameOf(r.display);
      if (f > 1) e.gotoFrame(r, { frame: f - 1, runActions: true }, false);
    },
    getDepth(this: unknown) {
      const r = self(this).rec;
      return r === undefined ? undefined : e.depthOf(r.display);
    },
    getNextHighestDepth(this: unknown) {
      const r = clipOf(this);
      if (r === undefined) return undefined;
      let max = -1;
      for (const c of (r.display as Sprite)._children) max = Math.max(max, e.depthOf(c));
      return max + 1;
    },
    getInstanceAtDepth(this: unknown, depth: unknown) {
      const r = clipOf(this);
      if (r === undefined) return undefined;
      const c = e.childAtDepth(r.display, v.toNumber(depth));
      return c === undefined ? undefined : e.recordOf(c)?.obj;
    },
    swapDepths(this: unknown, target: unknown) {
      const r = self(this).rec;
      if (!live(r)) return;
      const other = e.recordOfObject(target);
      const field = other === undefined ? e.textFields.fieldOfObject(target) : undefined;
      const depth = other !== undefined ? e.depthOf(other.display) : field !== undefined ? e.depthOf(field) : v.toNumber(target);
      if (!Number.isFinite(depth)) return;
      e.swapDepth(r, Math.trunc(depth));
    },
    // attach_movie: an unknown linkage name gives undefined and leaves the depth alone; depths outside
    // -16384..2130690044 give undefined; the init object's properties are on the clip at once.
    attachMovie(this: unknown, linkage: unknown, name: unknown, depth: unknown, init: unknown) {
      const r = clipOf(this);
      if (r === undefined) return undefined;
      const id = e.exportedSymbol(v.toString(linkage));
      if (id === undefined) return undefined;
      const d = v.toNumber(depth);
      if (!Number.isFinite(d) || d < MIN_DEPTH || d > MAX_DEPTH) return undefined;
      return e.placeScriptClip(r, id, v.toString(name), Math.trunc(d), { initObject: init })?.obj;
    },
    createEmptyMovieClip(this: unknown, name: unknown, depth: unknown) {
      const r = clipOf(this);
      if (r === undefined) return undefined;
      // The depth is read as a 32-bit integer and wraps (create_empty_movie_clip: depth 4294967296 is depth 0 and
      // replaces the clip there).
      const d = v.toNumber(depth) | 0;
      return e.placeEmptyClip(r, v.toString(name), d)?.obj;
    },
    // duplicate_movie_clip: the method takes (name, depth, init); the global function takes (target, name, depth) with
    // the compiler's 16384 added to the depth. The copy keeps the matrix and the clip events, not the variables or the
    // frame (`clip1._currentframe` is 1).
    duplicateMovieClip(this: unknown, ...args: unknown[]) {
      const { rec, global } = self(this);
      let src: Avm1Record | undefined;
      let name: string;
      let depth: number;
      let init: unknown;
      if (global) {
        if (!live(rec)) return undefined;
        src = e.targetRecord(rec, args[0]);
        name = v.toString(args[1]);
        depth = v.toNumber(args[2]) - TIMELINE_DEPTH_OFFSET;
      } else {
        src = rec;
        name = v.toString(args[0]);
        depth = v.toNumber(args[1]);
        init = args[2];
      }
      if (!live(src) || src.kind !== 'movieclip' || src === e.root) return undefined;
      const parent = e.parentRecord(src);
      if (parent === undefined || !Number.isFinite(depth) || depth < MIN_DEPTH || depth > MAX_DEPTH) return undefined;
      const symbolId = src.display instanceof Sprite ? src.display._ctx?.symbolId : undefined;
      if (symbolId === undefined) {
        namedLimit('avm1-duplicate-empty', 'duplicateMovieClip of a clip made by createEmptyMovieClip is not implemented');
        return undefined;
      }
      return e.placeScriptClip(parent, symbolId, name, Math.trunc(depth), { clipActions: src.clipActions, initObject: init, copyFrom: src.display })?.obj;
    },
    // remove_movie_clip: only depths 0 to 2130690031 are removed; a timeline clip (negative depth) stays.
    removeMovieClip(this: unknown, ...args: unknown[]) {
      const { rec, global } = self(this);
      // A text field, as target or as `this`: removed under the same depth rule as a clip.
      const field = e.textFields.fieldOfObject(global ? args[0] : this);
      if (field !== undefined) {
        const depth = e.depthOf(field);
        if (depth >= 0 && depth <= 2130690031) e.removeDisplay(field);
        return;
      }
      if (!live(rec)) return;
      const target = global ? e.targetRecord(rec, args[0]) : rec;
      if (!live(target) || target === e.root) return;
      const depth = e.depthOf(target.display);
      if (depth < 0 || depth > 2130690031) return;
      e.removeDisplay(target.display);
    },
    hitTest(this: unknown, ...args: unknown[]) {
      const r = self(this).rec;
      if (!live(r)) return false;
      const stage = r.display.stage;
      if (stage === null) return false;
      const box = r.display.getBounds(stage);
      if (args.length >= 2) {
        if (v.toBoolean(args[2])) namedLimit('avm1-hitTest-shapeFlag', 'hitTest with shapeFlag tests the bounding box');
        const x = v.toNumber(args[0]);
        const y = v.toNumber(args[1]);
        return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
      }
      const o = e.targetRecord(r, args[0]);
      if (!live(o)) return false;
      const ob = o.display.getBounds(stage);
      return box.x <= ob.x + ob.width && ob.x <= box.x + box.width && box.y <= ob.y + ob.height && ob.y <= box.y + box.height;
    },
    getBounds(this: unknown, space: unknown) {
      const r = self(this).rec;
      if (!live(r)) return undefined;
      const s = space === undefined ? r : e.targetRecord(r, space);
      const b = r.display.getBounds(s === undefined ? r.display : s.display);
      return { xMin: b.x, xMax: b.x + b.width, yMin: b.y, yMax: b.y + b.height };
    },
    localToGlobal(this: unknown, pt: unknown) {
      const r = self(this).rec;
      if (!live(r) || typeof pt !== 'object' || pt === null) return;
      const p = pt as Avm1Object;
      const [x, y] = applyAffine(concatenated(r.display), v.toNumber(p['x']), v.toNumber(p['y']));
      p['x'] = x;
      p['y'] = y;
    },
    globalToLocal(this: unknown, pt: unknown) {
      const r = self(this).rec;
      if (!live(r) || typeof pt !== 'object' || pt === null) return;
      const p = pt as Avm1Object;
      const inv = invert(concatenated(r.display));
      if (inv === null) return;
      const [x, y] = applyAffine(inv, v.toNumber(p['x']), v.toNumber(p['y']));
      p['x'] = x;
      p['y'] = y;
    },
    startDrag(this: unknown, ...args: unknown[]) {
      const { rec, global } = self(this);
      if (!live(rec)) return;
      const target = global ? e.targetRecord(rec, args[0]) : rec;
      const a = global ? args.slice(1) : args;
      if (!live(target)) return;
      const bounds = a.length >= 5 ? ([1, 2, 3, 4].map((i) => v.toNumber(a[i])) as [number, number, number, number]) : null;
      e.startDrag(target, v.toBoolean(a[0]), bounds);
    },
    stopDrag() {
      e.stopDrag();
    },
    // get_bytes_total: the root gives the movie's FileLength for both (the converted project is loaded whole before
    // any script runs). Any other clip gives 1: the size of its own tag is not kept.
    getBytesLoaded(this: unknown) {
      return movieBytes(this);
    },
    getBytesTotal(this: unknown) {
      return movieBytes(this);
    },
    toString(this: unknown) {
      const r = self(this).rec;
      return r === undefined ? '[object Object]' : e.pathOf(r);
    },
    // Drawing API on the shim Graphics: colours and alphas as AVM1 gives them (alpha 0 to 100).
    clear(this: unknown) {
      const r = clipOf(this);
      if (r !== undefined) (r.display as Sprite).graphics.clear();
    },
    beginFill(this: unknown, color: unknown, alpha: unknown) {
      const r = clipOf(this);
      if (r !== undefined) (r.display as Sprite).graphics.beginFill(v.toNumber(color), alpha === undefined ? 1 : v.toNumber(alpha) / 100);
    },
    endFill(this: unknown) {
      const r = clipOf(this);
      if (r !== undefined) (r.display as Sprite).graphics.endFill();
    },
    lineStyle(this: unknown, thickness: unknown, color: unknown, alpha: unknown) {
      const r = clipOf(this);
      if (r === undefined) return;
      if (alpha !== undefined) namedLimit('avm1-lineStyle-alpha', 'lineStyle alpha and the arguments after it are ignored');
      (r.display as Sprite).graphics.lineStyle(thickness === undefined ? undefined : v.toNumber(thickness), v.toNumber(color ?? 0));
    },
    moveTo(this: unknown, x: unknown, y: unknown) {
      const r = clipOf(this);
      if (r !== undefined) (r.display as Sprite).graphics.moveTo(v.toNumber(x), v.toNumber(y));
    },
    lineTo(this: unknown, x: unknown, y: unknown) {
      const r = clipOf(this);
      if (r !== undefined) (r.display as Sprite).graphics.lineTo(v.toNumber(x), v.toNumber(y));
    },
    curveTo(this: unknown, _cx: unknown, _cy: unknown, x: unknown, y: unknown) {
      const r = clipOf(this);
      if (r === undefined) return;
      namedLimit('avm1-curveTo', 'curveTo draws a straight line to the anchor point');
      (r.display as Sprite).graphics.lineTo(v.toNumber(x), v.toNumber(y));
    },
  };
  for (const name of [
    'loadMovie', 'unloadMovie', 'getURL', 'createTextField', 'attachAudio', 'attachBitmap', 'setMask',
    'beginGradientFill', 'beginBitmapFill', 'lineGradientStyle', 'getSWFVersion', 'getTextSnapshot', 'getRect', 'setScale9Grid',
  ]) mcNatives[name] = unsupported(`MovieClip.${name}`);
  // loadVariables(url, method): the side file's variables are set on the clip, then its data event (loadVars.ts).
  // Called bare (through the scope) it is the global action loadVariables(url, target, method).
  mcNatives['loadVariables'] = function (this: unknown, url: unknown, a?: unknown, b?: unknown) {
    const { rec, global } = self(this);
    if (global) e.loads.loadVariables(rec === undefined ? undefined : e.targetRecord(rec, a), url, b);
    else e.loads.loadVariables(clipOf(this), url, a);
  };
  (mcNatives['toString'] as { avm1Native?: boolean }).avm1Native = true;

  // The timeline actions as the runtime calls them for a bare play(), stop(), gotoAndStop(...): the built-in ones,
  // whatever a clip or a variable of the same name holds.
  for (const name of ['play', 'stop', 'gotoAndPlay', 'gotoAndStop', 'nextFrame', 'prevFrame']) e.timelineNatives[name] = mcNatives[name]!;
  const movieClip: Avm1Object = {};
  defineNatives(movieClip, mcNatives);
  Object.defineProperty(movieClip, 'enabled', { value: true, writable: true, configurable: true, enumerable: false });
  Object.defineProperty(movieClip, 'useHandCursor', { value: true, writable: true, configurable: true, enumerable: false });

  const button: Avm1Object = {};
  const btnToString = function (this: unknown): string {
    const r = self(this).rec;
    return r === undefined ? '[object Object]' : e.pathOf(r);
  };
  (btnToString as { avm1Native?: boolean }).avm1Native = true;
  defineNatives(button, {
    getDepth: mcNatives['getDepth']!,
    swapDepths: mcNatives['swapDepths']!,
    getBounds: mcNatives['getBounds']!,
    hitTest: mcNatives['hitTest']!,
    localToGlobal: mcNatives['localToGlobal']!,
    globalToLocal: mcNatives['globalToLocal']!,
    toString: btnToString,
  });
  Object.defineProperty(button, 'enabled', {
    configurable: true,
    enumerable: false,
    get(this: unknown) {
      const r = self(this).rec;
      return r === undefined ? true : (r.display as SimpleButton).enabled;
    },
    set(this: unknown, value: unknown) {
      const r = self(this).rec;
      if (r !== undefined) (r.display as SimpleButton).enabled = v.toBoolean(value);
    },
  });
  Object.defineProperty(button, 'useHandCursor', { value: true, writable: true, configurable: true, enumerable: false });

  const MovieClipCtor = function MovieClip(): void {} as unknown as Avm1Object;
  MovieClipCtor['prototype'] = movieClip;
  Object.defineProperty(movieClip, 'constructor', { value: MovieClipCtor, writable: true, configurable: true, enumerable: false });
  const ButtonCtor = function Button(): void {} as unknown as Avm1Object;
  ButtonCtor['prototype'] = button;
  Object.defineProperty(button, 'constructor', { value: ButtonCtor, writable: true, configurable: true, enumerable: false });
  return { movieClip, button, MovieClip: MovieClipCtor, Button: ButtonCtor };
}
