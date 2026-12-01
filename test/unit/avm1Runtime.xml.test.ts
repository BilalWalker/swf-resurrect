// AVM1 XML and XMLNode (template/avm1/xml.ts). The expected values come from Ruffle's AVM1 tests named at each case.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Avm1Values } from '../../template/avm1/values';
import { buildXml, escapeXml, parseXml, unescapeXml } from '../../template/avm1/xml';
import type { Avm1Object } from '../../template/avm1/types';

const v = new Avm1Values(8);
const { XML, XMLNode } = buildXml(v);
const make = (ctor: Avm1Object, ...args: unknown[]): Avm1Object => Reflect.construct(ctor as unknown as new (...a: unknown[]) => Avm1Object, args);
const call = (o: Avm1Object, name: string, ...args: unknown[]): unknown => (o[name] as (...a: unknown[]) => unknown).apply(o, args);
const kids = (o: Avm1Object): Avm1Object[] => o['childNodes'] as Avm1Object[];

describe('XML parsing and writing', () => {
  it('writes elements, empty elements and escaped text (xml_to_string)', () => {
    const doc = make(XML, "<test></test>\nI'm a <b>text node</b>!");
    expect(call(doc, 'toString')).toBe("<test />\nI&apos;m a <b>text node</b>!");
    const t2 = make(XMLNode, 1, 'test2');
    call(kids(doc)[0]!, 'appendChild', t2);
    call(t2, 'appendChild', make(XMLNode, 3, '"Test" Node 2'));
    expect(call(kids(doc)[0]!, 'toString')).toBe('<test><test2>&quot;Test&quot; Node 2</test2></test>');
  });
  it('drops comments, reads CDATA as text and keeps the declarations (xml_ignore_comments, xml_cdata, xml_inspect_xmldecl)', () => {
    const doc = make(XML, '<!--c-->a<n><![CDATA[x<y]]></n>');
    expect(kids(doc).map((n) => n['nodeType'])).toEqual([3, 1]);
    expect(kids(kids(doc)[1]!)[0]!['nodeValue']).toBe('x<y');
    const decl = make(XML, "<?xml version='1.0' ?><!DOCTYPE d><a/>");
    expect(decl['xmlDecl']).toBe("<?xml version='1.0' ?>");
    expect(decl['docTypeDecl']).toBe('<!DOCTYPE d>');
    expect(make(XML, '<a/>')['xmlDecl']).toBeUndefined();
  });
  it('reads the five named entities and numeric ones, and leaves others as written (xml_unescaping)', () => {
    expect(unescapeXml('A &amp; &#39; B')).toBe("A & ' B");
    expect(unescapeXml('A & &thing; B')).toBe('A & &thing; B');
    expect(unescapeXml('A &&amp; B')).toBe('A && B');
  });
  it('drops whitespace-only text with ignoreWhite (xml_ignore_white)', () => {
    expect(parseXml('<r>  <f> t </f> </r>', true).items).toEqual([{ kind: 'element', name: 'r', attributes: [], children: [{ kind: 'element', name: 'f', attributes: [], children: [{ kind: 'text', value: ' t ' }] }] }]);
    const keep = parseXml('<r>  <f/></r>', false).items[0];
    expect(keep?.kind === 'element' ? keep.children.length : -1).toBe(2);
  });
  it('gives the documented status codes', () => {
    expect(parseXml('<a></a>', false).status).toBe(0);
    expect(parseXml('<a>', false).status).toBe(-9);
    expect(parseXml('</a>', false).status).toBe(-10);
    expect(parseXml('<!-- x', false).status).toBe(-5);
    expect(parseXml('<![CDATA[ x', false).status).toBe(-2);
    expect(parseXml('<a b="x></a>', false).status).toBe(-8);
  });
  it('escaped text always reads back as the same text', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (s) => {
        const r = parseXml(`<a>${escapeXml(s)}</a>`, false);
        const a = r.items[0];
        return r.status === 0 && a?.kind === 'element' && a.children.length === 1 && a.children[0]?.kind === 'text' && a.children[0].value === s;
      }),
    );
  });
});

describe('XMLNode tree', () => {
  it('gives null for missing relatives and keeps parent and siblings (xml_siblings, xml_parent_and_child)', () => {
    const doc = make(XML, '<a></a><b></b>');
    const [a, b] = kids(doc) as [Avm1Object, Avm1Object];
    expect(a['previousSibling']).toBeNull();
    expect(a['nextSibling']).toBe(b);
    expect(b['parentNode']).toBe(doc);
    expect(doc['parentNode']).toBeNull();
    expect(a['firstChild']).toBeNull();
  });
  it('keeps one childNodes array, refilled after each change (xml_child_nodes_edge_cases)', () => {
    const doc = make(XML, '<l><a></a></l>');
    const list = kids(kids(doc)[0]!);
    call(kids(doc)[0]!, 'appendChild', call(doc, 'createElement', 'c'));
    expect(list.map((n) => n['nodeName'])).toEqual(['a', 'c']);
    expect(kids(kids(doc)[0]!)).toBe(list);
  });
  it('moves a node from another parent, leaves a child of the same parent, never nests a node in itself (xml_reparenting)', () => {
    const doc = make(XML, '<a><b></b></a><c></c>');
    const [a, c] = kids(doc) as [Avm1Object, Avm1Object];
    const b = kids(a)[0]!;
    call(doc, 'appendChild', b);
    expect(call(doc, 'toString')).toBe('<a /><c /><b />');
    call(doc, 'appendChild', c);
    expect(call(doc, 'toString')).toBe('<a /><c /><b />');
    call(b, 'appendChild', doc);
    expect(call(doc, 'toString')).toBe('<a /><c /><b />');
  });
  it('removeNode and insertBefore (xml_remove_node, xml_insert_before)', () => {
    const doc = make(XML, '<a></a><b></b>');
    const [a, b] = kids(doc) as [Avm1Object, Avm1Object];
    call(b, 'removeNode');
    expect(b['parentNode']).toBeNull();
    call(doc, 'insertBefore', b, a);
    expect(call(doc, 'toString')).toBe('<b /><a />');
  });
  it('cloneNode copies the node, its children only when deep, and no expandos (xml_clone_expandos)', () => {
    const doc = make(XML, '<t x="1"><u></u></t>');
    const t = kids(doc)[0]!;
    t['expando'] = 'e';
    const shallow = call(t, 'cloneNode', false) as Avm1Object;
    const deep = call(t, 'cloneNode', true) as Avm1Object;
    expect(kids(shallow).length).toBe(0);
    expect(call(deep, 'toString')).toBe('<t x="1"><u /></t>');
    expect(deep['expando']).toBeUndefined();
  });
  it('resolves namespaces through the ancestors; xmlns without a colon is the default (xml_namespaces)', () => {
    const doc = make(XML, "<p:a xmlns:p='u1'><p:b xmlns:q='u2'></p:b></p:a><c xmlnsaaa='u3'></c>");
    const b = kids(kids(doc)[0]!)[0]!;
    expect(b['prefix']).toBe('p');
    expect(b['localName']).toBe('b');
    expect(b['namespaceURI']).toBe('u1');
    expect(call(b, 'getNamespaceForPrefix', 'q')).toBe('u2');
    expect(call(b, 'getPrefixForNamespace', 'u1')).toBe('p');
    const c = kids(doc)[1]!;
    expect(c['prefix']).toBe('');
    expect(c['namespaceURI']).toBe('u3');
    expect(doc['prefix']).toBeNull();
  });
  it('parseXML replaces the children and fills the one idMap (xml_inspect_parsexml, xml_idmap)', () => {
    const doc = make(XML, "<a id='x'></a>");
    const old = kids(doc)[0]!;
    const map = doc['idMap'] as Avm1Object;
    call(doc, 'parseXML', "<b id='y'></b>");
    expect(old['parentNode']).toBeNull();
    expect(doc['idMap']).toBe(map);
    expect(Object.keys(map)).toEqual(['x', 'y']);
  });
});

describe('namespace lookup order', () => {
  it('the first written namespace attribute wins (xml_namespaces test4, test5)', () => {
    const doc = make(XML, "<a xmlns='u1' xmlns:='u2'></a><b xmlns:='u2' xmlns='u1'></b>");
    expect(kids(doc)[0]!['namespaceURI']).toBe('u1');
    expect(kids(doc)[1]!['namespaceURI']).toBe('u2');
    expect(call(kids(doc)[0]!, 'toString')).toBe('<a xmlns="u1" xmlns:="u2" />');
  });
});
