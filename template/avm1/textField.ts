// AVM1 text field objects (TextField placed from a DefineEditText) and the VARIABLE binding.
//
// A text field is found by its instance name like a child clip (`param.max_x`) and gives an object with `text`,
// `htmlText`, `textColor`, `variable` and the display properties `_x` ... `_name`. A field with a VARIABLE shows the
// value of that timeline variable and writes its own text back to it (Flash and Ruffle `EditText` text binding):
//   - when the field is first seen (at the start, and before and after the scripts of each frame step) and the
//     variable is undefined, the variable is set to the field's text;
//   - after that, at each of those points, a variable that holds a value is shown as its string;
//   - setting `text` (by script, or by typing into an input field) also sets the variable.
// HTML text is kept as plain text (tags removed); text formats, scrolling and restrict are Named_Limits.
import type { DisplayObject } from '../shim/DisplayObject';
import { namedLimit } from '../shim/internal';
import { DisplayObjectContainer } from '../shim/Sprite';
import { TextField } from '../shim/TextField';
import type { Avm1Engine, Avm1Record } from './engine';
import type { Avm1Object } from './types';

const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };

/** Plain text of HTML text, as Flash's `text` reads it: tags removed, entities decoded, a paragraph end or <br> as \r. */
export function plainOfHtml(html: string): string {
  const text = html
    .replace(/<br\s*\/?>/gi, '\r')
    .replace(/<\/p\s*>/gi, '\r')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
  return text.endsWith('\r') ? text.slice(0, -1) : text;
}

/** The clip path and the variable name of a VARIABLE: `a.b.c`, `/a/b:c`, `_root:c` or a bare name. */
export function splitVariable(path: string): { clip: string; name: string } {
  const colon = path.lastIndexOf(':');
  if (colon >= 0) return { clip: path.slice(0, colon), name: path.slice(colon + 1) };
  const dot = path.lastIndexOf('.');
  if (dot >= 0) return { clip: path.slice(0, dot), name: path.slice(dot + 1) };
  return { clip: '', name: path };
}

interface Prop {
  get(f: TextField): unknown;
  set?(f: TextField, v: unknown): void;
}

/** Text fields of the AVM1 runtime: one object per TextField, the name lookup and the VARIABLE binding. */
export class Avm1TextFields {
  private readonly objects = new WeakMap<TextField, Avm1Object>();
  private readonly fieldOf = new WeakMap<object, TextField>();
  /** Bound fields whose variable was already read or created once. */
  private readonly bound = new WeakSet<TextField>();

  constructor(private readonly e: Avm1Engine) {}

  /** A text field child of the clip with that instance name (without case below SWF 7), or undefined. */
  childByName(rec: Avm1Record, name: string): Avm1Object | undefined {
    const d = rec.display;
    if (!(d instanceof DisplayObjectContainer)) return undefined;
    const fold = this.e.options.swfVersion < 7;
    const want = fold ? name.toLowerCase() : name;
    for (const c of d._children) {
      if (c instanceof TextField && (fold ? c.name.toLowerCase() : c.name) === want) return this.objectOf(c);
    }
    return undefined;
  }

  /** The TextField behind an object this runtime made, or undefined. */
  fieldOfObject(v: unknown): TextField | undefined {
    return typeof v === 'object' && v !== null ? this.fieldOf.get(v) : undefined;
  }

  /** The AVM1 object of a text field, made once. */
  objectOf(f: TextField): Avm1Object {
    const had = this.objects.get(f);
    if (had !== undefined) return had;
    // TextField.prototype of _global: methods that scripts add there (v2 components add move, setSize, setFocus) apply.
    const ctor = this.e.global['TextField'] as { prototype?: unknown } | undefined;
    const proto = typeof ctor?.prototype === 'object' && ctor.prototype !== null ? ctor.prototype : Object.prototype;
    const obj = Object.create(proto) as Avm1Object;
    for (const [name, p] of Object.entries(this.props())) {
      Object.defineProperty(obj, name, {
        get: () => p.get(f),
        set: (v: unknown) => {
          if (p.set !== undefined) p.set(f, v);
        },
        enumerable: false,
        configurable: true,
      });
    }
    const natives: Record<string, (...args: unknown[]) => unknown> = {
      setTextFormat: () => this.limit('setTextFormat'),
      setNewTextFormat: () => this.limit('setNewTextFormat'),
      getTextFormat: () => (this.limit('getTextFormat'), {}),
      getNewTextFormat: () => (this.limit('getNewTextFormat'), {}),
      replaceSel: () => this.limit('replaceSel'),
      removeTextField: () => {
        this.e.removeDisplay(f);
        return undefined;
      },
      getDepth: () => this.e.depthOf(f),
      toString: () => this.pathOf(f),
    };
    for (const [name, fn] of Object.entries(natives)) {
      Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true, enumerable: false });
    }
    this.objects.set(f, obj);
    this.fieldOf.set(obj, f);
    return obj;
  }

  /** Sets the text of a field, as script or typing does: HTML is kept as plain text, and a VARIABLE is written too. */
  setText(f: TextField, text: string): void {
    f.text = text;
    this.writeVariable(f);
  }

  /** Every bound field on the stage shows its variable (or creates it once). Run around each frame step. */
  syncVariables(): void {
    this.walk(this.e.player.root, (f) => this.syncField(f));
  }

  private walk(d: DisplayObject, visit: (f: TextField) => void): void {
    if (d instanceof TextField) {
      if (d._variable !== '') visit(d);
      return;
    }
    if (d instanceof DisplayObjectContainer) for (const c of d._children) this.walk(c, visit);
  }

  /** The clip object and name a field's VARIABLE names, relative to the clip the field is in. */
  private target(f: TextField): { obj: Avm1Object; name: string } | undefined {
    const parent = f._parent;
    const rec = parent === null ? undefined : this.e.recordOf(parent as DisplayObject);
    if (rec === undefined || rec.removed) return undefined;
    const { clip, name } = splitVariable(f._variable);
    if (name === '') return undefined;
    const at = this.e.resolvePath(rec, clip);
    return at === undefined || at.removed ? undefined : { obj: at.obj, name };
  }

  private syncField(f: TextField): void {
    const t = this.target(f);
    if (t === undefined) return;
    const value = t.obj[t.name];
    if (!this.bound.has(f)) {
      this.bound.add(f);
      if (value === undefined) {
        t.obj[t.name] = f.text;
        return;
      }
    }
    if (value === undefined) return;
    const s = this.e.values.toString(value);
    const shown = f._html ? plainOfHtml(s) : s;
    if (shown !== f.text) f.text = shown;
  }

  /** After typing into a field: its VARIABLE is written, then its onChanged handler runs with the field. */
  edited(f: TextField): void {
    this.writeVariable(f);
    const obj = this.objects.get(f);
    const handler = obj === undefined ? undefined : obj['onChanged'];
    if (typeof handler === 'function') this.e.callFunction(handler, obj, [obj], `AVM1 onChanged of ${this.pathOf(f)}`);
    this.e.queue.drain();
  }

  private writeVariable(f: TextField): void {
    if (f._variable === '') return;
    const t = this.target(f);
    if (t === undefined) return;
    this.bound.add(f);
    t.obj[t.name] = f.text;
  }

  private pathOf(f: TextField): string {
    const parent = f._parent;
    const rec = parent === null ? undefined : this.e.recordOf(parent as DisplayObject);
    return rec === undefined ? f.name : `${this.e.targetOf(rec).replace(/^\/$/, '')}/${f.name}`;
  }

  private limit(what: string): undefined {
    namedLimit(`avm1-textfield:${what}`, `TextField.${what} is not implemented: text formats are not kept`);
    return undefined;
  }

  private propsCache: Readonly<Record<string, Prop>> | null = null;

  private props(): Readonly<Record<string, Prop>> {
    if (this.propsCache !== null) return this.propsCache;
    const e = this.e;
    const num = (v: unknown): number | null => {
      const n = e.values.toNumber(v);
      return Number.isFinite(n) ? n : null;
    };
    const twips = (n: number): number => Math.round(n * 20) / 20;
    const flag = (what: string): Prop => ({ get: () => false, set: () => this.limit(what) });
    this.propsCache = {
      text: {
        get: (f) => {
          if (f._variable !== '') this.syncField(f);
          return f.text;
        },
        set: (f, v) => this.setText(f, e.values.toString(v)),
      },
      htmlText: {
        get: (f) => f.text,
        set: (f, v) => {
          namedLimit('avm1-textfield:htmlText', 'htmlText is kept as plain text: tags and formats are dropped');
          this.setText(f, plainOfHtml(e.values.toString(v)));
        },
      },
      textColor: { get: (f) => f.textColor, set: (f, v) => { const n = num(v); if (n !== null) f.textColor = n; } },
      variable: { get: (f) => (f._variable === '' ? null : f._variable), set: (f, v) => { f._variable = v === null || v === undefined ? '' : e.values.toString(v); } },
      length: { get: (f) => f.text.length },
      html: { get: (f) => f._html, set: (f, v) => { f._html = e.values.toBoolean(v); } },
      multiline: { get: (f) => f._multiline, set: (f, v) => { f._multiline = e.values.toBoolean(v); } },
      wordWrap: { get: (f) => f._wordWrap, set: (f, v) => { f._wordWrap = e.values.toBoolean(v); } },
      selectable: { get: (f) => f.selectable, set: (f, v) => { f.selectable = e.values.toBoolean(v); } },
      type: { get: (f) => (f._input ? 'input' : 'dynamic'), set: (f, v) => { f._input = e.values.toString(v) === 'input'; } },
      textWidth: { get: (f) => f.textWidth },
      textHeight: { get: (f) => f._size },
      maxChars: { get: () => null, set: () => this.limit('maxChars') },
      restrict: { get: () => null, set: () => this.limit('restrict') },
      scroll: { get: () => 1, set: () => this.limit('scroll') },
      maxscroll: { get: () => 1 },
      hscroll: { get: () => 0, set: () => this.limit('hscroll') },
      border: flag('border'),
      background: flag('background'),
      password: flag('password'),
      embedFonts: flag('embedFonts'),
      autoSize: { get: () => 'none', set: () => this.limit('autoSize') },
      _x: { get: (f) => f.x, set: (f, v) => { const n = num(v); if (n !== null) f.x = twips(n); } },
      _y: { get: (f) => f.y, set: (f, v) => { const n = num(v); if (n !== null) f.y = twips(n); } },
      _xscale: { get: (f) => f.scaleX * 100, set: (f, v) => { const n = num(v); if (n !== null) f.scaleX = n / 100; } },
      _yscale: { get: (f) => f.scaleY * 100, set: (f, v) => { const n = num(v); if (n !== null) f.scaleY = n / 100; } },
      _alpha: { get: (f) => f.alpha * 100, set: (f, v) => { const n = num(v); if (n !== null) f.alpha = n / 100; } },
      _visible: { get: (f) => f.visible, set: (f, v) => { f.visible = e.values.toBoolean(v); } },
      _rotation: { get: (f) => f.rotation, set: (f, v) => { const n = num(v); if (n !== null) f.rotation = n; } },
      _width: { get: (f) => f.width, set: (f, v) => { const n = num(v); if (n !== null) f.width = n; } },
      _height: { get: (f) => f.height, set: (f, v) => { const n = num(v); if (n !== null) f.height = n; } },
      _name: { get: (f) => f.name, set: (f, v) => { f.name = e.values.toString(v); } },
      _parent: {
        get: (f) => {
          const p = f._parent;
          return p === null ? undefined : e.recordOf(p as DisplayObject)?.obj;
        },
      },
      _target: { get: (f) => this.pathOf(f) },
    };
    return this.propsCache;
  }
}
