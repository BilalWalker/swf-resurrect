import { registerClassName } from './classNames';
import { namedLimit } from './errorSink';

/**
 * E4X: the AS3 top-level classes XML and XMLList, with their own parser (no DOM: this file runs in Node too).
 *
 * An XML or XMLList object is a JavaScript Proxy, so that child access is plain member access as in AS3:
 *
 *   x.name            the child elements named `name` (an XMLList, maybe empty), unless the class has a member of
 *                     that name: then the member (`x.name()`, `x.length()`); read such a child with `x.child("name")`
 *   x["@id"]          the attribute `id`, as `x.$attr("id")`
 *   list[0]           the item (undefined when there is none); `x[0]` on an XML is the XML itself
 *   x.name = v        E4X put: the children named `name` are replaced by one, or one is added
 *   list[0] = v       replaces the item
 *   "name" in x       a child element (or, with "@", an attribute) of that name exists
 *   delete x.name     removes the children named `name`; `delete list[0]` removes the item from its parent
 *   for (k in list)   the indices; for (v of list) the items; an XML is a list of one
 *   "" + x, x == 1    valueOf() gives the text of simple content and the markup of complex content
 *
 * The translator writes the E4X operators as the `$` methods ($attr, $setAttr, $deleteAttr, $child, $children,
 * $descendants, $filter). An XML name cannot start with `$`, so they never hide a child.
 *
 * Differences from Flash, by our choice:
 * - Namespaces are not applied. A name is matched as it is written (`ns:a` is the name "ns:a"), `xmlns` declarations
 *   are kept for output only, and `name()` gives a String, not a QName. The first prefixed name or non-empty default
 *   namespace parsed is recorded as Named_Limit `e4x-namespaces-not-applied`.
 * - `valueOf()` gives a string (Flash gives the object), so that `==` against a string or a number compares the text.
 *   `==` between two XML objects compares identity, and an empty XMLList is not `== undefined`.
 * - appendChild, prependChild and the insert methods insert the node itself when it has no parent and a copy when it
 *   has one.
 * - A document type declaration is skipped. The error numbers of the parser are from memory of the Flash runtime
 *   errors and are not read in Ruffle or measured.
 */

type Kind = 'element' | 'text' | 'attribute' | 'comment' | 'processing-instruction';

interface Node {
  kind: Kind;
  /** The name as written, with its prefix; '' for text and comments. */
  name: string;
  /** The text of a text, attribute, comment or processing-instruction node; '' for an element. */
  value: string;
  attrs: Node[];
  /** The `xmlns` declarations of an element, kept for output. */
  decls: Node[];
  kids: Node[];
  parent: Node | null;
}

function makeNode(kind: Kind, name: string, value: string): Node {
  return { kind, name, value, attrs: [], decls: [], kids: [], parent: null };
}

function copyNode(n: Node): Node {
  const c = makeNode(n.kind, n.name, n.value);
  for (const a of n.attrs) adopt(c, c.attrs, copyNode(a), c.attrs.length);
  for (const d of n.decls) adopt(c, c.decls, copyNode(d), c.decls.length);
  for (const k of n.kids) adopt(c, c.kids, copyNode(k), c.kids.length);
  return c;
}

function adopt(parent: Node, list: Node[], child: Node, index: number): void {
  child.parent = parent;
  list.splice(index, 0, child);
}

function detach(n: Node): void {
  const p = n.parent;
  if (p === null) return;
  for (const list of [p.kids, p.attrs, p.decls]) {
    const i = list.indexOf(n);
    if (i >= 0) list.splice(i, 1);
  }
  n.parent = null;
}

// ---- settings ----

interface Settings {
  ignoreComments: boolean;
  ignoreProcessingInstructions: boolean;
  ignoreWhitespace: boolean;
  prettyPrinting: boolean;
  prettyIndent: number;
}
const DEFAULTS: Settings = { ignoreComments: true, ignoreProcessingInstructions: true, ignoreWhitespace: true, prettyPrinting: true, prettyIndent: 2 };
const settings: Settings = { ...DEFAULTS };

// ---- parser ----

function parseError(id: number, text: string): never {
  throw new TypeError(`Error #${id}: ${text}`);
}
const malformed = (what: string): never => parseError(1090, `XML parser failure: ${what} is malformed.`);

const WS = /^[ \t\r\n]*$/;
const NAME_START = /[A-Za-z_:\u0080-￿]/;
const NAME_CHAR = /[A-Za-z0-9_:.\-\u0080-￿]/;
const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body] ?? whole;
  });
}

function nameNamespaces(): void {
  namedLimit('e4x-namespaces-not-applied', 'XML namespaces are not applied: a prefixed name is matched as it is written, and name() gives a String');
}

/** Parses markup into top-level nodes. Text between the nodes is kept as text nodes (subject to ignoreWhitespace). */
function parseNodes(src: string): Node[] {
  const top: Node[] = [];
  const open: Node[] = [];
  const add = (n: Node): void => {
    const p = open[open.length - 1];
    if (p === undefined) top.push(n);
    else adopt(p, p.kids, n, p.kids.length);
  };
  const addText = (raw: string, literal: boolean): void => {
    if (raw === '') return;
    let text = literal ? raw : decodeEntities(raw);
    if (!literal && settings.ignoreWhitespace) {
      if (WS.test(raw)) return;
      text = text.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
    }
    add(makeNode('text', '', text));
  };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      addText(src.slice(i), false);
      break;
    }
    addText(src.slice(i, lt), false);
    i = lt;
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end < 0) malformed('comment');
      if (!settings.ignoreComments) add(makeNode('comment', '', src.slice(i + 4, end)));
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      if (end < 0) malformed('CDATA');
      addText(src.slice(i + 9, end), true);
      i = end + 3;
    } else if (src.startsWith('<?', i)) {
      const end = src.indexOf('?>', i + 2);
      if (end < 0) malformed('processing instruction');
      const body = src.slice(i + 2, end);
      const m = /^([^ \t\r\n]+)[ \t\r\n]*([\s\S]*)$/.exec(body);
      const target = m?.[1] ?? '';
      // The XML declaration is not a node.
      if (target.toLowerCase() !== 'xml' && !settings.ignoreProcessingInstructions) add(makeNode('processing-instruction', target, m?.[2] ?? ''));
      i = end + 2;
    } else if (src.startsWith('<!', i)) {
      // A document type declaration, with an optional internal subset in [ ].
      let depth = 0;
      let j = i + 2;
      for (; j < n; j++) {
        const c = src[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      if (j >= n) malformed('document type declaration');
      i = j + 1;
    } else if (src[i + 1] === '/') {
      const end = src.indexOf('>', i + 2);
      if (end < 0) malformed('element');
      const name = src.slice(i + 2, end).replace(/[ \t\r\n]+$/, '');
      const top0 = open.pop();
      if (top0 === undefined || top0.name !== name) {
        parseError(1085, `The element type "${top0?.name ?? name}" must be terminated by the matching end-tag "</${top0?.name ?? name}>".`);
      }
      i = end + 1;
    } else {
      let j = i + 1;
      if (j >= n || !NAME_START.test(src[j]!)) malformed('element');
      while (j < n && NAME_CHAR.test(src[j]!)) j++;
      const el = makeNode('element', src.slice(i + 1, j), '');
      if (el.name.includes(':')) nameNamespaces();
      let selfClosed = false;
      for (;;) {
        while (j < n && (src[j] === ' ' || src[j] === '\t' || src[j] === '\r' || src[j] === '\n')) j++;
        if (j >= n) malformed('element');
        if (src[j] === '>') {
          j++;
          break;
        }
        if (src[j] === '/' && src[j + 1] === '>') {
          selfClosed = true;
          j += 2;
          break;
        }
        const start = j;
        if (!NAME_START.test(src[j]!)) malformed('element');
        while (j < n && NAME_CHAR.test(src[j]!)) j++;
        const attrName = src.slice(start, j);
        while (j < n && (src[j] === ' ' || src[j] === '\t' || src[j] === '\r' || src[j] === '\n')) j++;
        if (src[j] !== '=') malformed('element');
        j++;
        while (j < n && (src[j] === ' ' || src[j] === '\t' || src[j] === '\r' || src[j] === '\n')) j++;
        const quote = src[j];
        if (quote !== '"' && quote !== "'") malformed('element');
        const close = src.indexOf(quote as string, j + 1);
        if (close < 0) malformed('element');
        const value = decodeEntities(src.slice(j + 1, close)).replace(/[\t\r\n]/g, ' ');
        j = close + 1;
        const isDecl = attrName === 'xmlns' || attrName.startsWith('xmlns:');
        const target = isDecl ? el.decls : el.attrs;
        if (target.some((a) => a.name === attrName)) parseError(1104, `Attribute "${attrName}" was already specified for element "${el.name}".`);
        if (isDecl && attrName === 'xmlns' && value !== '') nameNamespaces();
        adopt(el, target, makeNode('attribute', attrName, value), target.length);
      }
      add(el);
      if (!selfClosed) open.push(el);
      i = j;
    }
  }
  if (open.length > 0) {
    const name = open[open.length - 1]!.name;
    parseError(1085, `The element type "${name}" must be terminated by the matching end-tag "</${name}>".`);
  }
  return top;
}

/** One node from markup: the single element, or a text node for text alone. */
function parseOne(src: string): Node {
  const nodes = parseNodes(src);
  if (nodes.length === 0) return makeNode('text', '', '');
  const elements = nodes.filter((x) => x.kind === 'element');
  if (elements.length === 1) {
    if (nodes.some((x) => x.kind === 'text')) parseError(1088, 'The markup in the document following the root element must be well-formed.');
    // Comments and processing instructions beside the root element are not part of it.
    return elements[0]!;
  }
  if (nodes.length === 1) return nodes[0]!;
  return parseError(1088, 'The markup in the document following the root element must be well-formed.');
}

// ---- output ----

const escapeText = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/\x22/g, '&quot;').replace(/</g, '&lt;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;').replace(/\t/g, '&#x9;');

function markup(n: Node, depth: number): string {
  const pretty = settings.prettyPrinting;
  const pad = pretty ? ' '.repeat(Math.max(0, settings.prettyIndent) * depth) : '';
  switch (n.kind) {
    case 'text':
      return pad + escapeText(pretty ? n.value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') : n.value);
    case 'attribute':
      return pad + escapeAttr(n.value);
    case 'comment':
      return `${pad}<!--${n.value}-->`;
    case 'processing-instruction':
      return `${pad}<?${n.name}${n.value === '' ? '' : ` ${n.value}`}?>`;
    case 'element': {
      let s = `${pad}<${n.name}`;
      for (const a of [...n.attrs, ...n.decls]) s += ` ${a.name}="${escapeAttr(a.value)}"`;
      const kids = pretty ? n.kids.filter((k) => k.kind !== 'text' || !WS.test(k.value)) : n.kids;
      if (kids.length === 0) return `${s}/>`;
      if (!pretty) return `${s}>${kids.map((k) => markup(k, 0)).join('')}</${n.name}>`;
      if (kids.length === 1 && kids[0]!.kind === 'text') return `${s}>${markup(kids[0]!, 0)}</${n.name}>`;
      return `${s}>\n${kids.map((k) => markup(k, depth + 1)).join('\n')}\n${pad}</${n.name}>`;
    }
  }
}

function hasSimple(n: Node): boolean {
  if (n.kind === 'comment' || n.kind === 'processing-instruction') return false;
  return !n.kids.some((k) => k.kind === 'element');
}

function textOf(n: Node): string {
  if (n.kind !== 'element') return n.value;
  let s = '';
  for (const k of n.kids) if (k.kind === 'text') s += k.value;
  return s;
}

const nodeString = (n: Node): string => (hasSimple(n) ? textOf(n) : markup(n, 0));

function listString(items: readonly Node[]): string {
  const simple = items.length === 1 ? hasSimple(items[0]!) : !items.some((n) => n.kind === 'element');
  if (simple) return items.map((n) => (n.kind === 'comment' || n.kind === 'processing-instruction' ? '' : textOf(n))).join('');
  return items.map((n) => markup(n, 0)).join('\n');
}

function sameNode(a: Node, b: Node): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind || a.name !== b.name || a.value !== b.value) return false;
  if (a.attrs.length !== b.attrs.length || a.kids.length !== b.kids.length) return false;
  for (const x of a.attrs) if (!b.attrs.some((y) => y.name === x.name && y.value === x.value)) return false;
  return a.kids.every((k, i) => sameNode(k, b.kids[i]!));
}

// ---- queries ----

const matches = (n: Node, name: string): boolean => n.kind === 'element' && (name === '*' || n.name === name);

function attrsOf(n: Node, name: string): Node[] {
  if (n.kind !== 'element') return [];
  return name === '*' ? n.attrs.slice() : n.attrs.filter((a) => a.name === name);
}

function childrenOf(n: Node, name: string): Node[] {
  if (name === '*') return n.kids.slice();
  return n.kids.filter((k) => matches(k, name));
}

function descendantsOf(n: Node, name: string, out: Node[]): Node[] {
  if (name.startsWith('@')) {
    out.push(...attrsOf(n, name.slice(1)));
    for (const k of n.kids) descendantsOf(k, name, out);
    return out;
  }
  for (const k of n.kids) {
    if (name === '*' || matches(k, name)) out.push(k);
    descendantsOf(k, name, out);
  }
  return out;
}

const INDEX = /^(0|[1-9][0-9]*)$/;
const attrKey = (name: unknown): string => {
  const s = String(name);
  return s.startsWith('@') ? s.slice(1) : s;
};

// ---- values into nodes ----

/** The nodes a value stands for when it is put into a tree: copies of XML, or one text node. */
function nodesFrom(v: unknown, copy: boolean): Node[] {
  if (v instanceof XML) {
    const n = nodeOf(v);
    return [copy || n.parent !== null ? copyNode(n) : n];
  }
  if (v instanceof XMLList) return itemsOf(v).map((n) => (copy || n.parent !== null ? copyNode(n) : n));
  return [makeNode('text', '', v === null || v === undefined ? '' : String(v))];
}

function valueString(v: unknown): string {
  if (v instanceof XML) return nodeString(nodeOf(v));
  if (v instanceof XMLList) return itemsOf(v).map(nodeString).join(' ');
  return v === null || v === undefined ? '' : String(v);
}

function setAttr(n: Node, name: string, v: unknown): void {
  if (n.kind !== 'element') return;
  const key = attrKey(name);
  const value = valueString(v);
  const old = n.attrs.find((a) => a.name === key);
  if (old !== undefined) old.value = value;
  else adopt(n, n.attrs, makeNode('attribute', key, value), n.attrs.length);
}

function deleteAttr(n: Node, name: string): void {
  const key = attrKey(name);
  for (const a of attrsOf(n, key)) detach(a);
}

/** Gives a node the content a value stands for: an attribute or text takes the string, an element takes children. */
function setContent(n: Node, v: unknown): void {
  if (n.kind !== 'element') {
    n.value = valueString(v);
    return;
  }
  for (const k of n.kids.slice()) detach(k);
  for (const c of nodesFrom(v, true)) if (c.kind !== 'text' || c.value !== '') adopt(n, n.kids, c, n.kids.length);
}

/** E4X put of a child name: the first child of the name is replaced or refilled, the others go, or one is added. */
function putChild(n: Node, name: string, v: unknown): void {
  if (n.kind !== 'element') return;
  const old = n.kids.filter((k) => matches(k, name));
  const isXml = v instanceof XML || v instanceof XMLList;
  if (old.length === 0) {
    if (isXml) {
      for (const c of nodesFrom(v, true)) adopt(n, n.kids, c, n.kids.length);
      return;
    }
    const el = makeNode('element', name, '');
    setContent(el, v);
    adopt(n, n.kids, el, n.kids.length);
    return;
  }
  const first = old[0]!;
  for (const extra of old.slice(1)) detach(extra);
  if (isXml) {
    const at = n.kids.indexOf(first);
    detach(first);
    nodesFrom(v, true).forEach((c, i) => adopt(n, n.kids, c, at + i));
  } else {
    setContent(first, v);
  }
}

function normalizeNode(n: Node): void {
  for (let i = 0; i < n.kids.length; ) {
    const k = n.kids[i]!;
    if (k.kind === 'element') {
      normalizeNode(k);
      i++;
      continue;
    }
    if (k.kind !== 'text') {
      i++;
      continue;
    }
    while (n.kids[i + 1]?.kind === 'text') {
      k.value += n.kids[i + 1]!.value;
      detach(n.kids[i + 1]!);
    }
    if (k.value === '') detach(k);
    else i++;
  }
}

function insertAt(parent: Node, index: number, v: unknown): void {
  if (parent.kind !== 'element') return;
  nodesFrom(v, false).forEach((c, i) => {
    // A node cannot be put inside itself.
    for (let p: Node | null = parent; p !== null; p = p.parent) if (p === c) parseError(1118, 'Illegal cyclical loop between nodes.');
    adopt(parent, parent.kids, c, index + i);
  });
}

// ---- the objects ----

const nodes = new WeakMap<object, Node>();
const wrappers = new WeakMap<Node, XML>();
interface ListState {
  items: Node[];
  /** Where a put on an empty list makes its element: the list is `owner.name`. */
  owner: Node | null;
  name: string | null;
}
const lists = new WeakMap<object, ListState>();

function nodeOf(x: object): Node {
  const n = nodes.get(x);
  if (n === undefined) throw new TypeError('Error #1034: Type Coercion failed: the value is not an XML object.');
  return n;
}
function stateOf(l: object): ListState {
  const s = lists.get(l);
  if (s === undefined) throw new TypeError('Error #1034: Type Coercion failed: the value is not an XMLList object.');
  return s;
}
const itemsOf = (l: object): Node[] => stateOf(l).items;

function isOwn(target: object, key: string): boolean {
  return key in target;
}

const XML_HANDLER: ProxyHandler<object> = {
  get(target, key, receiver) {
    if (typeof key === 'symbol' || isOwn(target, key)) return Reflect.get(target, key, receiver) as unknown;
    if (key.startsWith('$')) return undefined;
    const n = nodeOf(target);
    if (INDEX.test(key)) return key === '0' ? receiver : undefined;
    if (key.startsWith('@')) return makeList(attrsOf(n, key.slice(1)), null, null);
    return makeList(childrenOf(n, key), n, key === '*' ? null : key);
  },
  set(target, key, value) {
    if (typeof key === 'symbol') return Reflect.set(target, key, value);
    const n = nodeOf(target);
    if (INDEX.test(key)) parseError(1087, 'Assignment to indexed XML is not allowed.');
    if (key.startsWith('@')) setAttr(n, key, value);
    else if (key === '*') setContent(n, value);
    else putChild(n, key, value);
    return true;
  },
  has(target, key) {
    if (typeof key === 'symbol') return Reflect.has(target, key);
    const n = nodeOf(target);
    if (INDEX.test(key)) return key === '0';
    if (key.startsWith('@')) return attrsOf(n, key.slice(1)).length > 0;
    return n.kids.some((k) => matches(k, key));
  },
  deleteProperty(target, key) {
    if (typeof key === 'symbol') return Reflect.deleteProperty(target, key);
    const n = nodeOf(target);
    if (key.startsWith('@')) deleteAttr(n, key);
    else if (!INDEX.test(key)) for (const k of childrenOf(n, key)) detach(k);
    return true;
  },
  ownKeys() {
    return ['0'];
  },
  getOwnPropertyDescriptor(target, key) {
    if (key !== '0') return undefined;
    return { value: wrap(nodeOf(target)), writable: true, enumerable: true, configurable: true };
  },
};

function wrap(n: Node): XML {
  let x = wrappers.get(n);
  if (x === undefined) {
    const target = Object.create(XML.prototype) as object;
    x = new Proxy(target, XML_HANDLER) as XML;
    nodes.set(target, n);
    nodes.set(x, n);
    wrappers.set(n, x);
  }
  return x;
}

/** Removes a list item from its tree and from the list. */
function removeItem(s: ListState, index: number): void {
  const n = s.items[index];
  if (n === undefined) return;
  detach(n);
  s.items.splice(index, 1);
}

/** The one item a put on a list goes to; an empty list of `owner.name` makes the element first. */
function putTarget(s: ListState): Node {
  if (s.items.length === 1) return s.items[0]!;
  if (s.items.length === 0 && s.owner !== null && s.name !== null) {
    const el = makeNode('element', s.name, '');
    adopt(s.owner, s.owner.kids, el, s.owner.kids.length);
    s.items.push(el);
    return el;
  }
  return parseError(1089, 'Assignment to lists with more than one item is not supported.');
}

function putIndex(s: ListState, index: number, value: unknown): void {
  const old = s.items[index];
  if (old !== undefined) {
    if (value instanceof XML || value instanceof XMLList) {
      const fresh = nodesFrom(value, true);
      const p = old.parent;
      if (p !== null && old.kind !== 'attribute') {
        const at = p.kids.indexOf(old);
        detach(old);
        fresh.forEach((c, i) => adopt(p, p.kids, c, at + i));
      }
      s.items.splice(index, 1, ...fresh);
    } else {
      setContent(old, value);
    }
    return;
  }
  // Past the end: the value is added to the list and, when the list is `owner.name`, to the owner.
  let fresh: Node[];
  if (value instanceof XML || value instanceof XMLList) fresh = nodesFrom(value, true);
  else if (s.name !== null) {
    const el = makeNode('element', s.name, '');
    setContent(el, value);
    fresh = [el];
  } else fresh = nodesFrom(value, true);
  if (s.owner !== null) {
    const last = s.items[s.items.length - 1];
    const at = last !== undefined && last.parent === s.owner ? s.owner.kids.indexOf(last) + 1 : s.owner.kids.length;
    fresh.forEach((c, i) => adopt(s.owner as Node, (s.owner as Node).kids, c, at + i));
  }
  s.items.push(...fresh);
}

const LIST_HANDLER: ProxyHandler<object> = {
  get(target, key, receiver) {
    if (typeof key === 'symbol' || isOwn(target, key)) return Reflect.get(target, key, receiver) as unknown;
    if (key.startsWith('$')) return undefined;
    const s = stateOf(target);
    if (INDEX.test(key)) {
      const n = s.items[Number(key)];
      return n === undefined ? undefined : wrap(n);
    }
    // A method XML has and XMLList has not works on a list of one item, as in AS3.
    if (typeof (XML.prototype as unknown as Record<string, unknown>)[key] === 'function') {
      const method = (XML.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[key]!;
      return (...args: unknown[]): unknown => {
        if (s.items.length !== 1) parseError(1086, `The ${key} method only works on lists containing one item.`);
        return method.apply(wrap(s.items[0]!), args);
      };
    }
    if (key.startsWith('@')) return makeList(s.items.flatMap((n) => attrsOf(n, key.slice(1))), null, null);
    const found = s.items.flatMap((n) => childrenOf(n, key));
    return s.items.length === 1 && key !== '*' ? makeList(found, s.items[0]!, key) : makeList(found, null, null);
  },
  set(target, key, value) {
    if (typeof key === 'symbol') return Reflect.set(target, key, value);
    const s = stateOf(target);
    if (INDEX.test(key)) putIndex(s, Number(key), value);
    else if (key.startsWith('@')) setAttr(putTarget(s), key, value);
    else if (key === '*') setContent(putTarget(s), value);
    else putChild(putTarget(s), key, value);
    return true;
  },
  has(target, key) {
    if (typeof key === 'symbol') return Reflect.has(target, key);
    const s = stateOf(target);
    if (INDEX.test(key)) return Number(key) < s.items.length;
    if (key.startsWith('@')) return s.items.some((n) => attrsOf(n, key.slice(1)).length > 0);
    return s.items.some((n) => n.kids.some((k) => matches(k, key)));
  },
  deleteProperty(target, key) {
    if (typeof key === 'symbol') return Reflect.deleteProperty(target, key);
    const s = stateOf(target);
    if (INDEX.test(key)) removeItem(s, Number(key));
    else if (key.startsWith('@')) for (const n of s.items) deleteAttr(n, key);
    else for (const n of s.items) for (const k of childrenOf(n, key)) detach(k);
    return true;
  },
  ownKeys(target) {
    return stateOf(target).items.map((_, i) => String(i));
  },
  getOwnPropertyDescriptor(target, key) {
    if (typeof key === 'symbol' || !INDEX.test(key)) return undefined;
    const n = stateOf(target).items[Number(key)];
    if (n === undefined) return undefined;
    return { value: wrap(n), writable: true, enumerable: true, configurable: true };
  },
};

function makeList(items: Node[], owner: Node | null, name: string | null): XMLList {
  const target = Object.create(XMLList.prototype) as object;
  const l = new Proxy(target, LIST_HANDLER) as XMLList;
  const state: ListState = { items, owner, name };
  lists.set(target, state);
  lists.set(l, state);
  return l;
}

/** The nodes of an XML (one) or an XMLList. */
function nodesOfValue(x: XML | XMLList): Node[] {
  return x instanceof XML ? [nodeOf(x)] : itemsOf(x);
}

function childArg(items: readonly Node[], name: unknown): Node[] {
  if (typeof name === 'number' || (typeof name === 'string' && INDEX.test(name))) {
    const i = Number(name);
    return items.flatMap((n) => (n.kids[i] === undefined ? [] : [n.kids[i]!]));
  }
  const key = String(name);
  if (key.startsWith('@')) return items.flatMap((n) => attrsOf(n, key.slice(1)));
  return items.flatMap((n) => childrenOf(n, key));
}

function nodeFromValue(v: unknown, convert: boolean): Node {
  if (v instanceof XML) return convert ? nodeOf(v) : copyNode(nodeOf(v));
  if (v instanceof XMLList) {
    const items = itemsOf(v);
    if (items.length !== 1) parseError(1088, 'The markup in the document following the root element must be well-formed.');
    return convert ? items[0]! : copyNode(items[0]!);
  }
  if (v === null || v === undefined) {
    if (convert) throw new TypeError(`Error #1009: Cannot convert ${v === null ? 'null' : 'undefined'} to XML.`);
    return makeNode('text', '', '');
  }
  if (typeof v === 'string') return parseOne(v);
  if (typeof v === 'number' || typeof v === 'boolean') return makeNode('text', '', String(v));
  // Any other object is read through its string form (a ByteArray gives its text this way).
  return parseOne(String(v));
}

function listFromValue(v: unknown, convert: boolean): Node[] {
  if (v instanceof XMLList) return convert ? itemsOf(v) : itemsOf(v).slice();
  if (v instanceof XML) return [nodeOf(v)];
  if (v === null || v === undefined) {
    if (convert) throw new TypeError(`Error #1009: Cannot convert ${v === null ? 'null' : 'undefined'} to XMLList.`);
    return [];
  }
  if (typeof v === 'string') return parseNodes(v);
  return [makeNode('text', '', String(v))];
}

// The iterators are added below the classes; these declarations give them to the type checker (`for (v of x)`).
// The query methods are declared `any`: translated code compares their result with strings and numbers, as AS3 does.
export interface XML extends Iterable<XML> {}
export interface XMLList extends Iterable<XML> {}

/**
 * The AS3 top-level XML class: one node (an element, a text, an attribute, a comment or a processing instruction).
 * `new XML()` and `new XML(null)` give an empty text node; a string is parsed; an XML is copied.
 */
export class XML {
  [child: string]: any;

  static get ignoreComments(): boolean {
    return settings.ignoreComments;
  }
  static set ignoreComments(v: boolean) {
    settings.ignoreComments = Boolean(v);
  }
  static get ignoreProcessingInstructions(): boolean {
    return settings.ignoreProcessingInstructions;
  }
  static set ignoreProcessingInstructions(v: boolean) {
    settings.ignoreProcessingInstructions = Boolean(v);
  }
  static get ignoreWhitespace(): boolean {
    return settings.ignoreWhitespace;
  }
  static set ignoreWhitespace(v: boolean) {
    settings.ignoreWhitespace = Boolean(v);
  }
  static get prettyPrinting(): boolean {
    return settings.prettyPrinting;
  }
  static set prettyPrinting(v: boolean) {
    settings.prettyPrinting = Boolean(v);
  }
  static get prettyIndent(): number {
    return settings.prettyIndent;
  }
  static set prettyIndent(v: number) {
    settings.prettyIndent = Number.isFinite(v) ? Math.trunc(v) : 0;
  }
  /** The five settings as an object. */
  static settings(): any {
    return { ...settings };
  }
  /** Takes the settings an object has; with no object the defaults return. */
  static setSettings(o: any = null): void {
    if (o === null || o === undefined) {
      Object.assign(settings, DEFAULTS);
      return;
    }
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      if (typeof o[k] === typeof DEFAULTS[k]) (settings as unknown as Record<string, unknown>)[k] = o[k];
    }
  }
  static defaultSettings(): any {
    return { ...DEFAULTS };
  }

  constructor(value: any = null) {
    return wrap(nodeFromValue(value, false));
  }

  // -- the translator's helpers --
  $attr(name: any): any {
    return makeList(attrsOf(nodeOf(this), attrKey(name)), null, null);
  }
  $setAttr(name: any, value: any): void {
    setAttr(nodeOf(this), String(name), value);
  }
  $deleteAttr(name: any): void {
    deleteAttr(nodeOf(this), String(name));
  }
  $child(name: any): any {
    const n = nodeOf(this);
    const key = typeof name === 'number' ? null : String(name);
    return makeList(childArg([n], name), key === null || key === '*' || key.startsWith('@') || INDEX.test(key) ? null : n, key);
  }
  $children(): any {
    return makeList(nodeOf(this).kids.slice(), null, null);
  }
  $descendants(name: any = '*'): any {
    return makeList(descendantsOf(nodeOf(this), String(name), []), null, null);
  }
  $filter(fn: (e: XML) => unknown): any {
    const n = nodeOf(this);
    return makeList(fn(wrap(n)) ? [n] : [], null, null);
  }

  // -- the AS3 methods --
  appendChild(child: any): XML {
    const n = nodeOf(this);
    insertAt(n, n.kids.length, child);
    return wrap(n);
  }
  prependChild(child: any): XML {
    const n = nodeOf(this);
    insertAt(n, 0, child);
    return wrap(n);
  }
  /** Inserts child2 after child1; with child1 null it goes first. Gives undefined when child1 is not a child. */
  insertChildAfter(child1: any, child2: any): any {
    const n = nodeOf(this);
    if (child1 === null || child1 === undefined) {
      insertAt(n, 0, child2);
      return wrap(n);
    }
    const at = child1 instanceof XML || child1 instanceof XMLList ? n.kids.indexOf(nodesOfValue(child1)[0] as Node) : -1;
    if (at < 0) return undefined;
    insertAt(n, at + 1, child2);
    return wrap(n);
  }
  /** Inserts child2 before child1; with child1 null it goes last. Gives undefined when child1 is not a child. */
  insertChildBefore(child1: any, child2: any): any {
    const n = nodeOf(this);
    if (child1 === null || child1 === undefined) {
      insertAt(n, n.kids.length, child2);
      return wrap(n);
    }
    const at = child1 instanceof XML || child1 instanceof XMLList ? n.kids.indexOf(nodesOfValue(child1)[0] as Node) : -1;
    if (at < 0) return undefined;
    insertAt(n, at, child2);
    return wrap(n);
  }
  attribute(name: any): any {
    return makeList(attrsOf(nodeOf(this), attrKey(name)), null, null);
  }
  attributes(): any {
    return makeList(attrsOf(nodeOf(this), '*'), null, null);
  }
  child(name: any): any {
    return this.$child(name);
  }
  /** The place of the node in its parent, -1 without a parent. */
  childIndex(): number {
    const n = nodeOf(this);
    return n.parent === null || n.kind === 'attribute' ? -1 : n.parent.kids.indexOf(n);
  }
  children(): any {
    return this.$children();
  }
  comments(): any {
    return makeList(nodeOf(this).kids.filter((k) => k.kind === 'comment'), null, null);
  }
  processingInstructions(name: any = '*'): any {
    const key = String(name);
    return makeList(nodeOf(this).kids.filter((k) => k.kind === 'processing-instruction' && (key === '*' || k.name === key)), null, null);
  }
  /** True when the value is an XML with the same name, attributes and content. */
  contains(value: any): boolean {
    return value instanceof XML && sameNode(nodeOf(this), nodeOf(value));
  }
  copy(): XML {
    return wrap(copyNode(nodeOf(this)));
  }
  descendants(name: any = '*'): any {
    return this.$descendants(name);
  }
  elements(name: any = '*'): any {
    const key = String(name);
    return makeList(nodeOf(this).kids.filter((k) => matches(k, key)), null, null);
  }
  hasComplexContent(): boolean {
    return !hasSimple(nodeOf(this));
  }
  hasSimpleContent(): boolean {
    return hasSimple(nodeOf(this));
  }
  /** True for a child element of the name, or with "@" an attribute. */
  hasOwnProperty(name: any): boolean {
    const n = nodeOf(this);
    const key = String(name);
    if (INDEX.test(key)) return key === '0';
    if (key.startsWith('@')) return attrsOf(n, key.slice(1)).length > 0;
    return n.kids.some((k) => matches(k, key));
  }
  propertyIsEnumerable(name: any): boolean {
    return String(name) === '0';
  }
  length(): number {
    return 1;
  }
  /** The name without its prefix; null for text and comments. */
  localName(): any {
    const n = nodeOf(this);
    if (n.kind === 'text' || n.kind === 'comment') return null;
    return n.name.slice(n.name.indexOf(':') + 1);
  }
  /** The name as it is written, a String (Flash gives a QName); null for text and comments. */
  name(): any {
    const n = nodeOf(this);
    return n.kind === 'text' || n.kind === 'comment' ? null : n.name;
  }
  setName(name: any): void {
    const n = nodeOf(this);
    if (n.kind === 'element' || n.kind === 'attribute' || n.kind === 'processing-instruction') n.name = String(name);
  }
  setLocalName(name: any): void {
    const n = nodeOf(this);
    if (n.kind !== 'element' && n.kind !== 'attribute' && n.kind !== 'processing-instruction') return;
    const colon = n.name.indexOf(':');
    n.name = (colon < 0 ? '' : n.name.slice(0, colon + 1)) + String(name);
  }
  /** "element", "text", "attribute", "comment" or "processing-instruction". */
  nodeKind(): string {
    return nodeOf(this).kind;
  }
  /** Joins text nodes that touch and drops empty ones, in the whole tree. */
  normalize(): XML {
    const n = nodeOf(this);
    normalizeNode(n);
    return wrap(n);
  }
  /** The parent, or undefined without one. */
  parent(): any {
    const p = nodeOf(this).parent;
    return p === null ? undefined : wrap(p);
  }
  /** Replaces the children of a name (or the child at an index) by the value. */
  replace(name: any, value: any): XML {
    const n = nodeOf(this);
    if (n.kind !== 'element') return wrap(n);
    const isIndex = typeof name === 'number' || INDEX.test(String(name));
    const old = isIndex ? (n.kids[Number(name)] === undefined ? [] : [n.kids[Number(name)]!]) : childrenOf(n, String(name));
    if (old.length === 0) return wrap(n);
    const at = n.kids.indexOf(old[0]!);
    for (const k of old) detach(k);
    nodesFrom(value, true).forEach((c, i) => adopt(n, n.kids, c, at + i));
    return wrap(n);
  }
  setChildren(value: any): XML {
    const n = nodeOf(this);
    setContent(n, value);
    return wrap(n);
  }
  text(): any {
    return makeList(nodeOf(this).kids.filter((k) => k.kind === 'text'), null, null);
  }
  /** The text of simple content; the markup of complex content. */
  toString(): string {
    return nodeString(nodeOf(this));
  }
  toXMLString(): string {
    return markup(nodeOf(this), 0);
  }
  /** As toString (Flash gives the object): `x == "a"` and `Number(x)` read the text. */
  valueOf(): any {
    return nodeString(nodeOf(this));
  }
  toJSON(_key: any = null): any {
    return 'XML';
  }
  /** `for each (v in x)` written as `for (v of x)`: an XML is a list of one. The method is added below the class. */
  declare readonly _values: () => IterableIterator<XML>;
}
registerClassName(XML, 'XML');

/** The AS3 top-level XMLList class: an ordered list of XML nodes. */
export class XMLList {
  [child: string]: any;

  constructor(value: any = null) {
    return makeList(listFromValue(value, false), null, null);
  }

  // -- the translator's helpers --
  $attr(name: any): any {
    const key = attrKey(name);
    return makeList(itemsOf(this).flatMap((n) => attrsOf(n, key)), null, null);
  }
  $setAttr(name: any, value: any): void {
    setAttr(putTarget(stateOf(this)), String(name), value);
  }
  $deleteAttr(name: any): void {
    for (const n of itemsOf(this)) deleteAttr(n, String(name));
  }
  $child(name: any): any {
    const items = itemsOf(this);
    const found = childArg(items, name);
    const key = typeof name === 'number' ? null : String(name);
    const owned = items.length === 1 && key !== null && key !== '*' && !key.startsWith('@') && !INDEX.test(key);
    return owned ? makeList(found, items[0]!, key) : makeList(found, null, null);
  }
  $children(): any {
    return makeList(itemsOf(this).flatMap((n) => n.kids), null, null);
  }
  $descendants(name: any = '*'): any {
    const out: Node[] = [];
    for (const n of itemsOf(this)) descendantsOf(n, String(name), out);
    return makeList(out, null, null);
  }
  $filter(fn: (e: XML) => unknown): any {
    return makeList(itemsOf(this).filter((n) => fn(wrap(n))), null, null);
  }

  // -- the AS3 methods --
  attribute(name: any): any {
    return this.$attr(name);
  }
  attributes(): any {
    return this.$attr('*');
  }
  child(name: any): any {
    return this.$child(name);
  }
  children(): any {
    return this.$children();
  }
  comments(): any {
    return makeList(itemsOf(this).flatMap((n) => n.kids.filter((k) => k.kind === 'comment')), null, null);
  }
  processingInstructions(name: any = '*'): any {
    const key = String(name);
    return makeList(itemsOf(this).flatMap((n) => n.kids.filter((k) => k.kind === 'processing-instruction' && (key === '*' || k.name === key))), null, null);
  }
  /** True when an item is an XML with the same name, attributes and content as the value. */
  contains(value: any): boolean {
    if (!(value instanceof XML)) return false;
    const v = nodeOf(value);
    return itemsOf(this).some((n) => sameNode(n, v));
  }
  copy(): XMLList {
    return makeList(itemsOf(this).map(copyNode), null, null);
  }
  descendants(name: any = '*'): any {
    return this.$descendants(name);
  }
  elements(name: any = '*'): any {
    const key = String(name);
    return makeList(itemsOf(this).flatMap((n) => n.kids.filter((k) => matches(k, key))), null, null);
  }
  hasComplexContent(): boolean {
    return !this.hasSimpleContent();
  }
  hasSimpleContent(): boolean {
    const items = itemsOf(this);
    if (items.length === 1) return hasSimple(items[0]!);
    return !items.some((n) => n.kind === 'element');
  }
  /** True for an index in the list, a child element of the name in an item, or with "@" an attribute. */
  hasOwnProperty(name: any): boolean {
    const items = itemsOf(this);
    const key = String(name);
    if (INDEX.test(key)) return Number(key) < items.length;
    if (key.startsWith('@')) return items.some((n) => attrsOf(n, key.slice(1)).length > 0);
    return items.some((n) => n.kids.some((k) => matches(k, key)));
  }
  propertyIsEnumerable(name: any): boolean {
    const key = String(name);
    return INDEX.test(key) && Number(key) < itemsOf(this).length;
  }
  length(): number {
    return itemsOf(this).length;
  }
  normalize(): XMLList {
    for (const n of itemsOf(this)) normalizeNode(n);
    return this;
  }
  /** The parent all items share, or undefined. */
  parent(): any {
    const items = itemsOf(this);
    const p = items[0]?.parent ?? null;
    if (p === null || items.some((n) => n.parent !== p)) return undefined;
    return wrap(p);
  }
  text(): any {
    return makeList(itemsOf(this).flatMap((n) => n.kids.filter((k) => k.kind === 'text')), null, null);
  }
  /** The text of the items for simple content; their markup, one per line, for complex content. */
  toString(): string {
    return listString(itemsOf(this));
  }
  toXMLString(): string {
    return itemsOf(this).map((n) => markup(n, 0)).join('\n');
  }
  /** As toString (Flash gives the object): `list == "a"` and `Number(list)` read the text. */
  valueOf(): any {
    return listString(itemsOf(this));
  }
  toJSON(_key: any = null): any {
    return 'XMLList';
  }
  /** `for each (v in list)` written as `for (v of list)`: the items. The method is added below the class. */
  declare readonly _values: () => IterableIterator<XML>;
}
registerClassName(XMLList, 'XMLList');

function xmlValues(this: XML): IterableIterator<XML> {
  return [wrap(nodeOf(this))][Symbol.iterator]();
}
function listValues(this: XMLList): IterableIterator<XML> {
  return itemsOf(this).map(wrap)[Symbol.iterator]();
}
// Added by name here: the Shim member list does not read computed member names.
Object.defineProperty(XML.prototype, '_values', { value: xmlValues, writable: true, configurable: true });
Object.defineProperty(XML.prototype, Symbol.iterator, { value: xmlValues, writable: true, configurable: true });
Object.defineProperty(XMLList.prototype, '_values', { value: listValues, writable: true, configurable: true });
Object.defineProperty(XMLList.prototype, Symbol.iterator, { value: listValues, writable: true, configurable: true });

/** `XML(v)`: an XML stays itself, an XMLList of one item gives the item, a string is parsed. null and undefined throw. */
export function toXML(value: unknown): XML {
  return wrap(nodeFromValue(value, true));
}

/** `XMLList(v)`: an XMLList stays itself, an XML gives a list of it, a string is parsed. null and undefined throw. */
export function toXMLList(value: unknown): XMLList {
  if (value instanceof XMLList) return value;
  return makeList(listFromValue(value, true), null, null);
}

/** True for an XML or an XMLList. */
export function isXMLValue(value: unknown): value is XML | XMLList {
  return value instanceof XML || value instanceof XMLList;
}

/**
 * An XML literal with `{expression}` parts: `parts` are the pieces of markup around the expressions and `values` the
 * expression results, one between each two parts. A value after `=` in a tag is an attribute value; any other value
 * in a tag is a name; a value in content is inserted as XML (an XML or XMLList) or as text. `<>...</>` gives an XMLList.
 */
export function xmlLiteral(parts: readonly string[], values: readonly unknown[]): XML | XMLList {
  let src = '';
  let inTag = false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    src += part;
    // Only the markup of the literal decides where a value stands; an inserted value never does.
    for (let j = 0; j < part.length; j++) {
      if (part[j] === '<') inTag = true;
      else if (part[j] === '>') inTag = false;
    }
    if (i >= values.length) continue;
    const v = values[i];
    if (!inTag) src += isXMLValue(v) ? savePretty(() => v.toXMLString()) : escapeText(valueString(v));
    else if (/=[ \t\r\n]*$/.test(part)) src += `"${escapeAttr(valueString(v))}"`;
    else src += valueString(v);
  }
  const trimmed = src.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  if (trimmed.startsWith('<>')) {
    if (!trimmed.endsWith('</>')) malformed('XMLList literal');
    return makeList(parseNodes(trimmed.slice(2, -3)), null, null);
  }
  return wrap(parseOne(trimmed));
}

/** Runs a serialisation without pretty printing, so that inserted markup keeps its text as it is. */
function savePretty(fn: () => string): string {
  const before = settings.prettyPrinting;
  settings.prettyPrinting = false;
  try {
    return fn();
  } finally {
    settings.prettyPrinting = before;
  }
}
