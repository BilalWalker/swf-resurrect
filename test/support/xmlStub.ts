// A small stand-in for the Shim XML and XMLList (translate D11), for translator tests until the Shim lands. It has
// the names the translator emits and enough E4X behaviour to run translated code: Proxy child access, attributes,
// descendants, filters, literals, iteration and string values. It is not the Shim and is not shipped.

type Kind = 'element' | 'text' | 'attribute';

interface XNode {
  kind: Kind;
  name: string;
  value: string; // text and attribute nodes
  attrs: Array<{ name: string; value: string }>;
  children: XNode[];
  parent: XNode | null;
}

function el(name: string): XNode {
  return { kind: 'element', name, value: '', attrs: [], children: [], parent: null };
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function unescape(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '&') {
      const end = s.indexOf(';', i);
      const ent = end > i ? ENTITIES[s.slice(i + 1, end)] : undefined;
      if (ent !== undefined) {
        out += ent;
        i = end;
        continue;
      }
    }
    out += s[i];
  }
  return out;
}
function escapeText(s: string): string {
  return s.split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;');
}
function escapeAttr(s: string): string {
  return escapeText(s).split('"').join('&quot;');
}

/** Parses elements, attributes and text (whitespace-only text is dropped, as XML.ignoreWhitespace). */
function parse(src: string): XNode[] {
  let i = 0;
  const isName = (c: string): boolean => c !== undefined && /[A-Za-z0-9_:.\-]/.test(c);
  const ws = (): void => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const nodes = (parent: XNode | null, close: string | null): XNode[] => {
    const out: XNode[] = [];
    while (i < src.length) {
      if (src.startsWith('</', i)) {
        const end = src.indexOf('>', i);
        const name = src.slice(i + 2, end).trim();
        if (close === null || name !== close) throw new Error(`xmlStub: unexpected </${name}>`);
        i = end + 1;
        return out;
      }
      if (src[i] === '<') {
        i++;
        let name = '';
        while (isName(src[i])) name += src[i++];
        const n = el(name);
        n.parent = parent;
        for (;;) {
          ws();
          if (src.startsWith('/>', i)) {
            i += 2;
            break;
          }
          if (src[i] === '>') {
            i++;
            n.children = nodes(n, name);
            break;
          }
          let an = '';
          while (isName(src[i])) an += src[i++];
          ws();
          i++; // =
          ws();
          const q = src[i++];
          const end = src.indexOf(q, i);
          n.attrs.push({ name: an, value: unescape(src.slice(i, end)) });
          i = end + 1;
        }
        out.push(n);
        continue;
      }
      const next = src.indexOf('<', i);
      const raw = src.slice(i, next < 0 ? src.length : next);
      i = next < 0 ? src.length : next;
      if (raw.trim() !== '') out.push({ kind: 'text', name: '', value: unescape(raw.trim()), attrs: [], children: [], parent });
    }
    if (close !== null) throw new Error(`xmlStub: <${close}> is not closed`);
    return out;
  };
  return nodes(null, null);
}

function markup(n: XNode): string {
  if (n.kind === 'text') return escapeText(n.value);
  if (n.kind === 'attribute') return escapeAttr(n.value);
  const attrs = n.attrs.map((a) => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
  if (n.children.length === 0) return `<${n.name}${attrs}/>`;
  return `<${n.name}${attrs}>${n.children.map(markup).join('')}</${n.name}>`;
}
function simple(n: XNode): boolean {
  return n.kind !== 'element' || n.children.every((c) => c.kind === 'text');
}
function stringOf(n: XNode): string {
  if (n.kind !== 'element') return n.value;
  return simple(n) ? n.children.map((c) => c.value).join('') : markup(n);
}
function matches(n: XNode, name: string): boolean {
  return n.kind === 'element' && (name === '*' || n.name === name);
}
function descendantsOf(n: XNode, name: string, out: XNode[]): void {
  for (const c of n.children) {
    if (name.startsWith('@')) {
      const an = name.slice(1);
      for (const a of c.attrs) if (an === '*' || a.name === an) out.push(attrNode(c, a.name, a.value));
    } else if (matches(c, name)) out.push(c);
    descendantsOf(c, name, out);
  }
}
function attrNode(owner: XNode, name: string, value: string): XNode {
  return { kind: 'attribute', name, value, attrs: [], children: [], parent: owner };
}

function proxied<T extends object>(target: T, items: () => XNode[], self: () => XNode | null): T {
  return new Proxy(target, {
    get(t, key, recv) {
      if (typeof key === 'symbol' || key in t) return Reflect.get(t, key, recv);
      const ix = Number(key);
      if (Number.isInteger(ix) && String(ix) === key) {
        const n = items()[ix];
        return n === undefined ? undefined : wrap(n);
      }
      return (t as unknown as { $child(n: string): unknown }).$child(key);
    },
    set(t, key, value) {
      if (typeof key === 'symbol' || key in t) return Reflect.set(t, key, value);
      const owner = self() ?? items()[0];
      if (owner === undefined) return true;
      const kids = owner.children.filter((c) => matches(c, key));
      const text = isXMLValue(value) ? null : String(value);
      if (kids.length === 0) {
        const n = el(key);
        n.parent = owner;
        owner.children.push(n);
        kids.push(n);
      }
      if (text !== null) kids[0].children = [{ kind: 'text', name: '', value: text, attrs: [], children: [], parent: kids[0] }];
      return true;
    },
    has(t, key) {
      if (typeof key === 'symbol' || key in t) return true;
      return items().some((n) => n.children.some((c) => matches(c, key)));
    },
    deleteProperty(t, key) {
      if (typeof key === 'symbol') return true;
      for (const n of items()) n.children = n.children.filter((c) => !matches(c, key));
      return true;
    },
    ownKeys() {
      return items().map((_, k) => String(k));
    },
    getOwnPropertyDescriptor(_t, key) {
      const ix = Number(key);
      const n = items()[ix];
      return n === undefined ? undefined : { value: wrap(n), enumerable: true, configurable: true, writable: true };
    },
  });
}

class Base {
  [key: string]: any;
  protected nodes(): XNode[] {
    return [];
  }
  $attr(name: string): XMLList {
    const out: XNode[] = [];
    for (const n of this.nodes()) for (const a of n.attrs) if (name === '*' || a.name === name) out.push(attrNode(n, a.name, a.value));
    return listOf(out);
  }
  $setAttr(name: string, v: unknown): void {
    for (const n of this.nodes()) {
      const a = n.attrs.find((x) => x.name === name);
      if (a === undefined) n.attrs.push({ name, value: String(v) });
      else a.value = String(v);
    }
  }
  $deleteAttr(name: string): void {
    for (const n of this.nodes()) n.attrs = n.attrs.filter((a) => a.name !== name);
  }
  $child(name: string | number): XMLList {
    if (typeof name === 'number') {
      const n = this.nodes()[0]?.children[name];
      return listOf(n === undefined ? [] : [n]);
    }
    return listOf(this.nodes().flatMap((n) => n.children.filter((c) => matches(c, name))));
  }
  $children(): XMLList {
    return listOf(this.nodes().flatMap((n) => n.children));
  }
  $descendants(name: string): XMLList {
    const out: XNode[] = [];
    for (const n of this.nodes()) descendantsOf(n, name, out);
    return listOf(out);
  }
  $filter(fn: (e: XML) => unknown): XMLList {
    return listOf(this.nodes().filter((n) => Boolean(fn(wrap(n)))));
  }
  attribute(name: string): XMLList {
    return this.$attr(name);
  }
  attributes(): XMLList {
    return this.$attr('*');
  }
  child(name: string): XMLList {
    return this.$child(name);
  }
  children(): XMLList {
    return this.$children();
  }
  elements(name = '*'): XMLList {
    return listOf(this.nodes().flatMap((n) => n.children.filter((c) => matches(c, name))));
  }
  descendants(name = '*'): XMLList {
    return this.$descendants(name);
  }
  text(): XMLList {
    return listOf(this.nodes().flatMap((n) => n.children.filter((c) => c.kind === 'text')));
  }
  toXMLString(): string {
    return this.nodes().map(markup).join('\n');
  }
  toString(): string {
    const ns = this.nodes();
    return ns.length === 1 ? stringOf(ns[0]) : ns.every(simple) ? ns.map(stringOf).join('') : ns.map(markup).join('\n');
  }
  valueOf(): string {
    return this.toString();
  }
  *[Symbol.iterator](): Iterator<XML> {
    for (const n of this.nodes()) yield wrap(n);
  }
}

export class XML extends Base {
  /** @internal */ _n!: XNode;
  constructor(v: unknown = '') {
    super();
    const n = isXMLValue(v) ? (v as Base)['nodes']()[0] : parse(String(v ?? ''))[0];
    this._n = n ?? el('');
    const node = this._n;
    return proxied(this, () => [node], () => node);
  }
  protected nodes(): XNode[] {
    return [this._n];
  }
  length(): number {
    return 1;
  }
  name(): string {
    return this._n.name;
  }
  localName(): string {
    return this._n.name;
  }
  parent(): XML | undefined {
    return this._n.parent === null ? undefined : wrap(this._n.parent);
  }
  appendChild(c: unknown): XML {
    const n = isXMLValue(c) ? (c as Base)['nodes']()[0] : parse(String(c))[0];
    if (n !== undefined) {
      n.parent = this._n;
      this._n.children.push(n);
    }
    return this;
  }
}

export class XMLList extends Base {
  /** @internal */ _ns!: XNode[];
  constructor(v: unknown = '') {
    super();
    const nodes = isXMLValue(v) ? (v as Base)['nodes']().slice() : parse(String(v ?? ''));
    this._ns = nodes;
    return proxied(this, () => nodes, () => null);
  }
  protected nodes(): XNode[] {
    return this._ns;
  }
  length(): number {
    return this.nodes().length;
  }
  name(): string | undefined {
    return this.nodes().length === 1 ? this.nodes()[0].name : undefined;
  }
}

function wrap(n: XNode): XML {
  const x = Object.create(XML.prototype) as XML;
  x._n = n;
  return proxied(x, () => [n], () => n);
}
function listOf(ns: XNode[]): XMLList {
  const l = Object.create(XMLList.prototype) as XMLList;
  l._ns = ns;
  return proxied(l, () => ns, () => null);
}

export function isXMLValue(v: unknown): boolean {
  return v instanceof Base;
}
export function toXML(v: unknown): XML {
  return v instanceof XML ? v : new XML(v);
}
export function toXMLList(v: unknown): XMLList {
  return v instanceof XMLList ? v : new XMLList(v);
}
/** `parts[k]` and `values[k]` alternate; a value after a part that ends with `=` is an attribute value. */
export function xmlLiteral(parts: readonly string[], values: readonly unknown[]): XML | XMLList {
  let s = parts[0];
  for (let k = 0; k < values.length; k++) {
    const v = values[k];
    if (s.trimEnd().endsWith('=')) s += `"${escapeAttr(String(v))}"`;
    else s += isXMLValue(v) ? (v as Base).toXMLString() : escapeText(String(v));
    s += parts[k + 1];
  }
  if (s.startsWith('<>')) return new XMLList(s.slice(2, s.length - 3));
  return new XML(s);
}

/** The module table entry for `../shim` (or any relative Shim path) in evalTranslated. */
export const xmlShim = { XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue, trace: () => undefined };
