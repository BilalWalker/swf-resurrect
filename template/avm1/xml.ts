// AVM1 XML and XMLNode: a document tree built by a lenient parser, read and changed through the AVM1 properties and
// methods, and written back as text. Loading (XML.load, send, sendAndLoad) needs the network and stays a Named_Limit.
//
// Evidence: Ruffle's AVM1 tests (commit 6cc7a26a, MIT OR Apache-2.0), named at each rule.
import { namedLimit } from '../shim/internal';
import type { Avm1Values } from './values';
import type { Avm1Object } from './types';

export const ELEMENT_NODE = 1;
export const TEXT_NODE = 3;

interface XmlNode {
  type: number;
  /** Element name (null for the document node); null for a text node. */
  name: string | null;
  /** Text of a text node; null for an element. */
  value: string | null;
  attributes: Avm1Object;
  children: Avm1Object[];
  parent: Avm1Object | null;
  /** The one childNodes array of this node, refilled after every change (xml_child_nodes_edge_cases). */
  childArray: Avm1Object[] | null;
}

interface XmlDocState {
  status: number;
  xmlDecl: string | undefined;
  docTypeDecl: string | undefined;
  idMap: Avm1Object;
}

const nodes = new WeakMap<object, XmlNode>();
const docs = new WeakMap<object, XmlDocState>();

function hidden(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
}

/** Text escaping of XMLNode.toString: & < > " ' (xml_to_string: "I&apos;m a", "&quot;Test&quot;"). */
export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string);
}

/** Entities the parser reads: the five named ones and numeric ones; any other `&...;` stays as written (xml_unescaping). */
export function unescapeXml(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/g, (m, ent: string) => {
    switch (ent) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      default: {
        const code = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
    }
  });
}

/** One parsed item, before it becomes AVM1 objects. */
export type ParsedItem =
  | { kind: 'element'; name: string; attributes: Array<[string, string]>; children: ParsedItem[] }
  | { kind: 'text'; value: string };

export interface ParseResult {
  items: ParsedItem[];
  status: number;
  xmlDecl: string | undefined;
  docTypeDecl: string | undefined;
}

const isWhite = (c: string | undefined): boolean => c === ' ' || c === '\t' || c === '\r' || c === '\n';

/**
 * The lenient parser. Comments are dropped (xml_ignore_comments); CDATA is a text node (xml_cdata); `<?xml ...?>` is the
 * xmlDecl and `<!DOCTYPE ...>` the docTypeDecl, both kept as written (xml_inspect_xmldecl, xml_inspect_doctype); with
 * ignoreWhite, text that is only whitespace is dropped (xml_ignore_white). Status codes are the documented ones: 0 fine,
 * -2 CDATA, -3 declaration, -4 DOCTYPE, -5 comment not ended, -6 malformed element, -8 attribute value not ended, -9 an
 * element not closed, -10 an end tag without its start tag. Parsing stops at the first error, keeping what was read.
 */
export function parseXml(text: string, ignoreWhite: boolean): ParseResult {
  const root: ParsedItem[] = [];
  const stack: Array<Extract<ParsedItem, { kind: 'element' }>> = [];
  const out: ParseResult = { items: root, status: 0, xmlDecl: undefined, docTypeDecl: undefined };
  const add = (item: ParsedItem): void => {
    (stack.length > 0 ? stack[stack.length - 1]!.children : root).push(item);
  };
  let i = 0;
  const n = text.length;
  while (i < n) {
    if (text[i] !== '<') {
      let j = text.indexOf('<', i);
      if (j < 0) j = n;
      const raw = text.slice(i, j);
      i = j;
      if (ignoreWhite && [...raw].every(isWhite)) continue;
      add({ kind: 'text', value: unescapeXml(raw) });
      continue;
    }
    if (text.startsWith('<!--', i)) {
      const j = text.indexOf('-->', i + 4);
      if (j < 0) {
        out.status = -5;
        break;
      }
      i = j + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', i)) {
      const j = text.indexOf(']]>', i + 9);
      if (j < 0) {
        out.status = -2;
        break;
      }
      add({ kind: 'text', value: text.slice(i + 9, j) });
      i = j + 3;
      continue;
    }
    if (text.startsWith('<?', i)) {
      const j = text.indexOf('?>', i + 2);
      if (j < 0) {
        out.status = -3;
        break;
      }
      const decl = text.slice(i, j + 2);
      if (out.xmlDecl === undefined) out.xmlDecl = decl;
      i = j + 2;
      continue;
    }
    if (text.startsWith('<!', i)) {
      const j = text.indexOf('>', i + 2);
      if (j < 0) {
        out.status = -4;
        break;
      }
      if (out.docTypeDecl === undefined) out.docTypeDecl = text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (text.startsWith('</', i)) {
      const j = text.indexOf('>', i + 2);
      if (j < 0) {
        out.status = -6;
        break;
      }
      const name = text.slice(i + 2, j).trim();
      const top = stack[stack.length - 1];
      if (top === undefined || top.name !== name) {
        out.status = -10;
        break;
      }
      stack.pop();
      i = j + 1;
      continue;
    }
    // A start tag.
    let j = i + 1;
    while (j < n && !isWhite(text[j]) && text[j] !== '/' && text[j] !== '>') j++;
    const name = text.slice(i + 1, j);
    if (name === '') {
      out.status = -6;
      break;
    }
    const attributes: Array<[string, string]> = [];
    let closed: 'open' | 'self' | null = null;
    while (j < n) {
      while (j < n && isWhite(text[j])) j++;
      if (text[j] === '>') {
        closed = 'open';
        j++;
        break;
      }
      if (text[j] === '/' && text[j + 1] === '>') {
        closed = 'self';
        j += 2;
        break;
      }
      let k = j;
      while (k < n && !isWhite(text[k]) && text[k] !== '=' && text[k] !== '>' && text[k] !== '/') k++;
      const attr = text.slice(j, k);
      while (k < n && isWhite(text[k])) k++;
      if (attr === '' || text[k] !== '=') break;
      k++;
      while (k < n && isWhite(text[k])) k++;
      const q = text[k];
      if (q !== '"' && q !== "'") break;
      const end = text.indexOf(q, k + 1);
      if (end < 0) {
        out.status = -8;
        return out;
      }
      if (!attributes.some(([a]) => a === attr)) attributes.push([attr, unescapeXml(text.slice(k + 1, end))]);
      j = end + 1;
    }
    if (closed === null) {
      out.status = -6;
      break;
    }
    const el: Extract<ParsedItem, { kind: 'element' }> = { kind: 'element', name, attributes, children: [] };
    add(el);
    if (closed === 'open') stack.push(el);
    i = j;
  }
  if (out.status === 0 && stack.length > 0) out.status = -9;
  return out;
}

export interface XmlClasses {
  XMLNode: Avm1Object;
  XML: Avm1Object;
}

export function buildXml(v: Avm1Values): XmlClasses {
  const nodeProto: Avm1Object = {};
  const xmlProto: Avm1Object = Object.create(nodeProto) as Avm1Object;

  const data = (o: unknown): XmlNode | undefined => (typeof o === 'object' && o !== null ? nodes.get(o) : undefined);

  const init = (o: Avm1Object, type: number, text: string | null): XmlNode => {
    const d: XmlNode = {
      type,
      name: type === ELEMENT_NODE ? text : null,
      value: type === ELEMENT_NODE ? null : text,
      attributes: {},
      children: [],
      parent: null,
      childArray: null,
    };
    nodes.set(o, d);
    return d;
  };

  /** A node made by the parser or a create method takes XMLNode.prototype as it is at that time (xmlnode_proto). */
  const newNode = (type: number, text: string | null): Avm1Object => {
    const proto = XMLNodeCtor['prototype'];
    const o = Object.create(typeof proto === 'object' && proto !== null ? proto : nodeProto) as Avm1Object;
    init(o, type, text);
    return o;
  };

  const refresh = (d: XmlNode): void => {
    if (d.childArray === null) return;
    d.childArray.length = 0;
    d.childArray.push(...d.children);
  };

  const detach = (child: Avm1Object): void => {
    const c = data(child);
    if (c === undefined || c.parent === null) return;
    const p = data(c.parent);
    c.parent = null;
    if (p === undefined) return;
    const i = p.children.indexOf(child);
    if (i >= 0) p.children.splice(i, 1);
    refresh(p);
  };

  /** True when `a` is `b` or one of its ancestors: a node is never put inside itself (xml_reparenting). */
  const isAncestorOrSelf = (a: Avm1Object, b: Avm1Object): boolean => {
    for (let p: Avm1Object | null = b; p !== null; p = data(p)?.parent ?? null) if (p === a) return true;
    return false;
  };

  /**
   * Puts `child` into `parent` before `before` (or at the end). A node that is already a child of `parent` stays
   * where it is (xml_append_child_with_parent, xml_insert_before: "Failing to swap nodes"); a node of another parent
   * moves (xml_reparenting).
   */
  const insert = (parent: Avm1Object, child: unknown, before: Avm1Object | null): void => {
    const p = data(parent);
    const c = data(child);
    if (p === undefined || c === undefined) return;
    const ch = child as Avm1Object;
    if (c.parent === parent) return;
    if (isAncestorOrSelf(ch, parent)) return;
    if (before !== null && data(before)?.parent !== parent) return;
    detach(ch);
    const at = before === null ? p.children.length : p.children.indexOf(before);
    p.children.splice(at, 0, ch);
    c.parent = parent;
    refresh(p);
  };

  const serialise = (o: Avm1Object): string => {
    const d = data(o);
    if (d === undefined) return '';
    if (d.type !== ELEMENT_NODE) return escapeXml(d.value ?? '');
    const inner = d.children.map(serialise).join('');
    if (d.name === null) return inner;
    let attrs = '';
    // Attributes are made last to first (see build), so the newest-first order of for..in is the written order.
    for (const k of Object.keys(d.attributes).reverse()) attrs += ` ${k}="${escapeXml(v.toString(d.attributes[k]))}"`;
    return d.children.length === 0 ? `<${d.name}${attrs} />` : `<${d.name}${attrs}>${inner}</${d.name}>`;
  };

  const build = (items: ParsedItem[], parent: Avm1Object, idMap: Avm1Object): void => {
    const p = data(parent)!;
    for (const item of items) {
      const o = item.kind === 'text' ? newNode(TEXT_NODE, item.value) : newNode(ELEMENT_NODE, item.name);
      const d = data(o)!;
      d.parent = parent;
      p.children.push(o);
      if (item.kind === 'element') {
        // Made last to first: for..in visits the newest first, so it reads them in written order (xml_attributes_read).
        for (const [k, val] of item.attributes.slice().reverse()) {
          d.attributes[k] = val;
          // idMap: elements with an id attribute, by id (xml_idmap).
          if (k === 'id') idMap[val] = o;
        }
        build(item.children, o, idMap);
      }
    }
    refresh(p);
  };

  const docState = (o: Avm1Object): XmlDocState => {
    let st = docs.get(o);
    if (st === undefined) {
      st = { status: 0, xmlDecl: undefined, docTypeDecl: undefined, idMap: {} };
      docs.set(o, st);
    }
    return st;
  };

  const parseInto = (doc: Avm1Object, text: string): void => {
    let d = data(doc);
    if (d === undefined) d = init(doc, ELEMENT_NODE, null);
    for (const c of d.children.slice()) detach(c);
    const st = docState(doc);
    const r = parseXml(text, v.toBoolean(doc['ignoreWhite']));
    st.status = r.status;
    st.xmlDecl = r.xmlDecl;
    st.docTypeDecl = r.docTypeDecl;
    build(r.items, doc, st.idMap);
  };

  /**
   * The namespace attributes of a node in written order (made last to first, see build): `xmlns` and `xmlns:<prefix>`,
   * the first match winning (xml_namespaces: `xmlnsaaa` counts as `xmlns`; test4 and test5 differ by order).
   */
  const nsEntries = (d: XmlNode): Array<[string, string]> =>
    Object.keys(d.attributes)
      .reverse()
      .filter((k) => k.startsWith('xmlns'))
      .map((k) => [k[5] === ':' ? k.slice(6) : '', v.toString(d.attributes[k])]);

  const lookupNamespace = (o: Avm1Object, prefix: string): string | null => {
    for (let p: Avm1Object | null = o; p !== null; p = data(p)?.parent ?? null) {
      const d = data(p);
      if (d === undefined || d.type !== ELEMENT_NODE || d.name === null) continue;
      for (const [pre, uri] of nsEntries(d)) if (pre === prefix) return uri;
    }
    return null;
  };

  const lookupPrefix = (o: Avm1Object, uri: string): string | null => {
    for (let p: Avm1Object | null = o; p !== null; p = data(p)?.parent ?? null) {
      const d = data(p);
      if (d === undefined || d.type !== ELEMENT_NODE || d.name === null) continue;
      for (const [pre, u] of nsEntries(d)) if (u === uri) return pre;
    }
    return null;
  };

  const prefixOf = (d: XmlNode): string | null => {
    if (d.type !== ELEMENT_NODE || d.name === null) return null;
    const c = d.name.indexOf(':');
    return c < 0 ? '' : d.name.slice(0, c);
  };

  const getter = (target: object, name: string, get: (d: XmlNode, o: Avm1Object) => unknown, set?: (d: XmlNode, value: unknown) => void): void => {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: false,
      get(this: Avm1Object): unknown {
        const d = data(this);
        return d === undefined ? undefined : get(d, this);
      },
      set(this: Avm1Object, value: unknown): void {
        const d = data(this);
        if (d !== undefined && set !== undefined) set(d, value);
      },
    });
  };

  // ---- XMLNode properties (xml, xml_siblings, xml_first_last_child, xml_parent_and_child: null when absent) ----
  getter(nodeProto, 'nodeType', (d) => d.type);
  // nodeName: set on an element; undefined leaves it as it was (xml_to_string).
  getter(nodeProto, 'nodeName', (d) => (d.type === ELEMENT_NODE ? d.name : null), (d, value) => {
    if (d.type === ELEMENT_NODE && value !== undefined && value !== null) d.name = v.toString(value);
  });
  getter(nodeProto, 'nodeValue', (d) => (d.type === ELEMENT_NODE ? null : d.value), (d, value) => {
    if (d.type !== ELEMENT_NODE && value !== undefined && value !== null) d.value = v.toString(value);
  });
  getter(nodeProto, 'attributes', (d) => d.attributes);
  getter(nodeProto, 'childNodes', (d) => {
    if (d.childArray === null) d.childArray = d.children.slice();
    return d.childArray;
  });
  getter(nodeProto, 'firstChild', (d) => d.children[0] ?? null);
  getter(nodeProto, 'lastChild', (d) => d.children[d.children.length - 1] ?? null);
  getter(nodeProto, 'parentNode', (d) => d.parent);
  const sibling = (d: XmlNode, o: Avm1Object, step: number): Avm1Object | null => {
    const p = d.parent === null ? undefined : data(d.parent);
    if (p === undefined) return null;
    return p.children[p.children.indexOf(o) + step] ?? null;
  };
  getter(nodeProto, 'nextSibling', (d, o) => sibling(d, o, 1));
  getter(nodeProto, 'previousSibling', (d, o) => sibling(d, o, -1));
  // prefix, localName, namespaceURI (xml_namespaces): "" for an element without a prefix, null on the document.
  getter(nodeProto, 'prefix', (d) => prefixOf(d));
  getter(nodeProto, 'localName', (d) => {
    if (d.type !== ELEMENT_NODE || d.name === null) return null;
    const c = d.name.indexOf(':');
    return c < 0 ? d.name : d.name.slice(c + 1);
  });
  getter(nodeProto, 'namespaceURI', (d, o) => {
    const pre = prefixOf(d);
    return pre === null ? null : lookupNamespace(o, pre);
  });

  // ---- XMLNode methods ----
  hidden(nodeProto, 'appendChild', function (this: Avm1Object, child: unknown): void {
    insert(this, child, null);
  });
  hidden(nodeProto, 'insertBefore', function (this: Avm1Object, child: unknown, before: unknown): void {
    if (data(before) === undefined) return;
    insert(this, child, before as Avm1Object);
  });
  hidden(nodeProto, 'removeNode', function (this: Avm1Object): void {
    detach(this);
  });
  hidden(nodeProto, 'hasChildNodes', function (this: Avm1Object): boolean {
    return (data(this)?.children.length ?? 0) > 0;
  });
  // cloneNode: type, name, value and attributes, children only when deep; expandos are not copied (xml_clone_expandos).
  const clone = (o: Avm1Object, deep: boolean): Avm1Object => {
    const d = data(o)!;
    const c = newNode(d.type, d.type === ELEMENT_NODE ? d.name : d.value);
    const cd = data(c)!;
    for (const k of Object.keys(d.attributes)) cd.attributes[k] = d.attributes[k];
    if (deep) {
      for (const child of d.children) {
        const cc = clone(child, true);
        data(cc)!.parent = c;
        cd.children.push(cc);
      }
    }
    return c;
  };
  hidden(nodeProto, 'cloneNode', function (this: Avm1Object, deep: unknown): unknown {
    return data(this) === undefined ? undefined : clone(this, v.toBoolean(deep));
  });
  hidden(nodeProto, 'toString', function (this: Avm1Object): string {
    return serialise(this);
  });
  hidden(nodeProto, 'getNamespaceForPrefix', function (this: Avm1Object, prefix: unknown): string | null {
    return lookupNamespace(this, v.toString(prefix));
  });
  hidden(nodeProto, 'getPrefixForNamespace', function (this: Avm1Object, uri: unknown): string | null {
    return lookupPrefix(this, v.toString(uri));
  });

  // new XMLNode(type, value): 1 is an element named value, any other type a text node (xml_to_string).
  const XMLNodeCtor = function (this: Avm1Object, type: unknown, value: unknown): void {
    const t = v.toNumber(type);
    init(this, t === ELEMENT_NODE ? ELEMENT_NODE : TEXT_NODE, value === undefined ? null : v.toString(value));
  } as unknown as Avm1Object;
  XMLNodeCtor['prototype'] = nodeProto;
  hidden(nodeProto, 'constructor', XMLNodeCtor);

  // ---- XML (the document) ----
  hidden(xmlProto, 'ignoreWhite', false);
  hidden(xmlProto, 'contentType', 'application/x-www-form-urlencoded');
  const docGetter = (name: string, get: (st: XmlDocState) => unknown, set?: (st: XmlDocState, value: unknown) => void): void => {
    Object.defineProperty(xmlProto, name, {
      configurable: true,
      enumerable: false,
      get(this: Avm1Object): unknown {
        return data(this) === undefined ? undefined : get(docState(this));
      },
      set(this: Avm1Object, value: unknown): void {
        if (data(this) !== undefined && set !== undefined) set(docState(this), value);
      },
    });
  };
  docGetter('status', (st) => st.status, (st, x) => (st.status = v.toNumber(x)));
  docGetter('xmlDecl', (st) => st.xmlDecl, (st, x) => (st.xmlDecl = x === undefined ? undefined : v.toString(x)));
  docGetter('docTypeDecl', (st) => st.docTypeDecl, (st, x) => (st.docTypeDecl = x === undefined ? undefined : v.toString(x)));
  docGetter('idMap', (st) => st.idMap);
  hidden(xmlProto, 'parseXML', function (this: Avm1Object, text: unknown): void {
    parseInto(this, v.toString(text));
  });
  hidden(xmlProto, 'createElement', function (name: unknown): Avm1Object {
    return newNode(ELEMENT_NODE, v.toString(name));
  });
  hidden(xmlProto, 'createTextNode', function (text: unknown): Avm1Object {
    return newNode(TEXT_NODE, v.toString(text));
  });
  // XML.toString writes the declaration and DOCTYPE before the tree (documented).
  hidden(xmlProto, 'toString', function (this: Avm1Object): string {
    const st = docs.get(this);
    return `${st?.xmlDecl ?? ''}${st?.docTypeDecl ?? ''}${serialise(this)}`;
  });
  for (const name of ['load', 'send', 'sendAndLoad', 'addRequestHeader', 'getBytesLoaded', 'getBytesTotal']) {
    hidden(xmlProto, name, function (): undefined {
      namedLimit(`avm1-unsupported:XML.${name}`, `XML.${name} is not implemented in the AVM1 runtime (it needs loading)`);
      return undefined;
    });
  }

  // new XML(text): an empty document, then text parsed when given (xml_has_child_nodes, xml_inspect_parsexml).
  const XMLCtor = function (this: Avm1Object, text: unknown): void {
    init(this, ELEMENT_NODE, null);
    docState(this);
    if (text !== undefined) parseInto(this, v.toString(text));
  } as unknown as Avm1Object;
  XMLCtor['prototype'] = xmlProto;
  hidden(xmlProto, 'constructor', XMLCtor);

  return { XMLNode: XMLNodeCtor, XML: XMLCtor };
}
