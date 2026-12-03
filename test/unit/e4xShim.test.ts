import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { XML, XMLList, isXMLValue, toXML, toXMLList, xmlLiteral } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';

const DOC = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE shop [ <!ELEMENT shop ANY> ]>
<shop name="corner" open='true'>
  <!-- stock -->
  <item id="1" price="2.5">Apple</item>
  <item id="2" price="10">Pear &amp; <b>plum</b></item>
  <item id="3" price="7"><![CDATA[a < b]]></item>
  <owner><first>Ann</first><last>Lee</last></owner>
  <empty/>
</shop>`;

beforeEach(() => {
  XML.setSettings();
  takeNamedLimits();
});
afterEach(() => {
  XML.setSettings();
});

describe('the XML parser', () => {
  it('reads elements, attributes in either quote, entities and CDATA, and skips the declaration and the doctype', () => {
    const x = new XML(DOC);
    expect(x.name()).toBe('shop');
    expect(x.nodeKind()).toBe('element');
    expect(String(x.$attr('name'))).toBe('corner');
    expect(String(x.$attr('open'))).toBe('true');
    expect(x.children().length()).toBe(5);
    expect(String(x.item[0])).toBe('Apple');
    expect(x.item[1].text().toString()).toBe('Pear &');
    expect(String(x.item[2])).toBe('a < b');
    expect(x.empty.length()).toBe(1);
    expect(x.empty[0].children().length()).toBe(0);
  });

  it('reads numeric character references and leaves an unknown entity as it is', () => {
    const x = new XML('<a t="&#65;&#x42;">&#x263A; &nope; &quot;q&apos;</a>');
    expect(String(x.$attr('t'))).toBe('AB');
    expect(String(x)).toBe('☺ &nope; "q\'');
  });

  it('drops white space text and trims text by default, and keeps both with ignoreWhitespace false', () => {
    expect(new XML('<a>\n  <b> hi </b>\n</a>').children().length()).toBe(1);
    expect(String(new XML('<a> hi </a>'))).toBe('hi');
    XML.ignoreWhitespace = false;
    const x = new XML('<a>\n  <b> hi </b>\n</a>');
    expect(x.children().length()).toBe(3);
    expect(String(x.b)).toBe(' hi ');
  });

  it('drops comments and processing instructions by default and keeps them when asked', () => {
    const src = '<a><!--c--><?go now?><b/></a>';
    const x = new XML(src);
    expect(x.children().length()).toBe(1);
    expect(x.comments().length()).toBe(0);
    XML.ignoreComments = false;
    XML.ignoreProcessingInstructions = false;
    const y = new XML(src);
    expect(y.children().length()).toBe(3);
    expect(y.comments()[0].nodeKind()).toBe('comment');
    expect(y.processingInstructions()[0].name()).toBe('go');
    expect(y.processingInstructions('other').length()).toBe(0);
    XML.prettyPrinting = false;
    expect(y.toXMLString()).toBe(src);
  });

  it('throws a TypeError for markup that is not well formed', () => {
    expect(() => new XML('<a><b></a>')).toThrow(/#1085/);
    expect(() => new XML('<a>')).toThrow(/#1085/);
    expect(() => new XML('<a/><b/>')).toThrow(/#1088/);
    expect(() => new XML('<a b=1/>')).toThrow(/#1090/);
    expect(() => new XML('<a b="1" b="2"/>')).toThrow(/#1104/);
    expect(() => new XML('<a b="1"')).toThrow(TypeError);
  });

  it('gives a text node for text alone, and an empty text node for nothing', () => {
    expect(new XML('hello').nodeKind()).toBe('text');
    expect(String(new XML('hello'))).toBe('hello');
    expect(new XML().nodeKind()).toBe('text');
    expect(new XML(null).toXMLString()).toBe('');
    expect(String(new XML(5))).toBe('5');
  });

  it('keeps a prefixed name as it is written and names the limit', () => {
    const x = new XML('<s:a xmlns:s="urn:x"><s:b>1</s:b></s:a>');
    expect(x.name()).toBe('s:a');
    expect(x.localName()).toBe('a');
    expect(x.attributes().length()).toBe(0);
    expect(String(x['s:b'])).toBe('1');
    expect(takeNamedLimits().map((l) => l.id)).toContain('e4x-namespaces-not-applied');
    XML.prettyPrinting = false;
    expect(x.toXMLString()).toBe('<s:a xmlns:s="urn:x"><s:b>1</s:b></s:a>');
  });
});

describe('child and attribute access', () => {
  it('reads children by member name, by child(), by index and through lists', () => {
    const x = new XML(DOC);
    expect(x.item).toBeInstanceOf(XMLList);
    expect(x.item.length()).toBe(3);
    expect(x.item[0]).toBeInstanceOf(XML);
    expect(x.item[3]).toBeUndefined();
    expect(String(x.owner.first)).toBe('Ann');
    expect(String(x.child('owner').child('last'))).toBe('Lee');
    expect(x.child(0).$attr('id').toString()).toBe('1');
    expect(x.nothing.length()).toBe(0);
    expect(x.nothing.deeper.length()).toBe(0);
    expect(x[0]).toBe(x);
    expect(x[1]).toBeUndefined();
    expect(x.item[0]).toBe(x.item[0]);
    expect(x.$child('*').length()).toBe(5);
    expect(x.$children().length()).toBe(5);
    expect(x.elements().length()).toBe(5);
    expect(x.elements('item').length()).toBe(3);
  });

  it('reads attributes with $attr, attribute(), attributes() and an "@" key', () => {
    const x = new XML(DOC);
    expect(String(x.item.$attr('id'))).toBe('123');
    expect(x.item.$attr('id').length()).toBe(3);
    expect(x.$attr('*').length()).toBe(2);
    expect(x.attributes().length()).toBe(2);
    expect(String(x.attribute('name'))).toBe('corner');
    expect(String(x['@name'])).toBe('corner');
    expect(x.$attr('missing').length()).toBe(0);
    expect(String(x.$attr('missing'))).toBe('');
    expect(x.item[0].$attr('id')[0].nodeKind()).toBe('attribute');
    expect(x.item[0].$attr('id')[0].name()).toBe('id');
    expect(x.item[0].$attr('id')[0].parent()).toBe(x.item[0]);
  });

  it('compares and converts through valueOf as AS3 code expects', () => {
    const x = new XML(DOC);
    expect(x.item[0].$attr('id') == 1).toBe(true);
    expect(x.$attr('name') == 'corner').toBe(true);
    expect(Number(x.item[1].$attr('price')) + 1).toBe(11);
    expect(parseFloat(x.item[0].$attr('price'))).toBe(2.5);
    expect('n=' + x.owner.first).toBe('n=Ann');
    expect(`${x.item[0]}`).toBe('Apple');
  });

  it('answers in, hasOwnProperty and for-in', () => {
    const x = new XML(DOC);
    expect('owner' in x).toBe(true);
    expect('nope' in x).toBe(false);
    expect('@name' in x).toBe(true);
    expect('@nope' in x).toBe(false);
    expect(x.hasOwnProperty('item')).toBe(true);
    expect(x.hasOwnProperty('@open')).toBe(true);
    expect(x.hasOwnProperty('nope')).toBe(false);
    expect(x.item.hasOwnProperty('2')).toBe(true);
    expect(x.item.hasOwnProperty('3')).toBe(false);
    const keys: string[] = [];
    for (const k in x.item) keys.push(k);
    expect(keys).toEqual(['0', '1', '2']);
    const own: string[] = [];
    for (const k in x) own.push(k);
    expect(own).toEqual(['0']);
    expect(2 in x.item).toBe(true);
    expect(3 in x.item).toBe(false);
  });

  it('iterates: a list gives its items, an XML gives itself', () => {
    const x = new XML(DOC);
    expect([...x.item].map((i: XML) => String(i.$attr('id')))).toEqual(['1', '2', '3']);
    const self = [...x];
    expect(self.length).toBe(1);
    expect(self[0]).toBe(x);
    expect([...x.item._values()].length).toBe(3);
    // Typed receivers, as the translator writes `for each`.
    const typedList: XMLList = x.item;
    const typedXml: XML = x;
    const seen: string[] = [];
    for (const v of typedList) seen.push(String(v.$attr('id')));
    for (const v of typedXml) seen.push(v.name());
    expect(seen).toEqual(['1', '2', '3', 'shop']);
  });

  it('gives its items to Object.values, Object.keys and Object.entries (an untyped for each reads them so)', () => {
    const x = new XML(DOC);
    const values = Object.values(x.item) as XML[];
    expect(values.length).toBe(3);
    expect(values[1]).toBe(x.item[1]);
    expect(Object.keys(x.item)).toEqual(['0', '1', '2']);
    expect(Object.entries(x.item).map(([k, v]) => `${k}:${String((v as XML).$attr('id'))}`)).toEqual(['0:1', '1:2', '2:3']);
    expect(Object.values(x.nothing)).toEqual([]);
    const one = Object.values(x) as XML[];
    expect(one.length).toBe(1);
    expect(one[0]).toBe(x);
    expect(Object.values(x.$attr('*')).map(String)).toEqual(['corner', 'true']);
    expect(Object.getOwnPropertyDescriptor(x.item, '1')?.enumerable).toBe(true);
    expect(Object.getOwnPropertyDescriptor(x.item, '3')).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(x.item, 'name')).toBeUndefined();
  });

  it('gives undefined for an unknown $ name, so a helper is never taken for a child', () => {
    const x = new XML('<a/>');
    expect(x.$nope).toBeUndefined();
    expect(x.children().$nope).toBeUndefined();
  });

  it('finds descendants: elements by name, all nodes, and attributes, in document order', () => {
    const x = new XML('<r id="0"><a id="1"><b id="2">t</b></a><b id="3"/></r>');
    expect(x.$descendants('b').length()).toBe(2);
    expect(String(x.$descendants('b').$attr('id'))).toBe('23');
    expect(x.$descendants('*').length()).toBe(4);
    expect(x.descendants().length()).toBe(4);
    expect(String(x.$descendants('@id'))).toBe('0123');
    expect(x.a.$descendants('b').length()).toBe(1);
    expect(x.$descendants('*').$filter((e: XML) => e.name() === 'b').length()).toBe(2);
  });

  it('filters a list by a predicate, and an XML as a list of one', () => {
    const x = new XML(DOC);
    const dear = x.item.$filter((e: XML) => Number(e.$attr('price')) > 5);
    expect(dear).toBeInstanceOf(XMLList);
    expect(String(dear.$attr('id'))).toBe('23');
    expect(x.item.$filter((e: XML) => e.$attr('id') == '2')[0]).toBe(x.item[1]);
    expect(x.$filter(() => true).length()).toBe(1);
    expect(x.$filter(() => 0).length()).toBe(0);
  });

  it('calls an XML method on a list of one item and throws #1086 on any other list', () => {
    const x = new XML(DOC);
    expect(x.owner.name()).toBe('owner');
    expect(x.owner.first.localName()).toBe('first');
    expect(x.owner.childIndex()).toBe(3);
    expect(() => x.item.name()).toThrow(/#1086/);
    expect(() => x.nothing.name()).toThrow(/#1086/);
  });
});

describe('text and markup', () => {
  it('gives text for simple content and markup for complex content', () => {
    const x = new XML(DOC);
    expect(x.item[0].hasSimpleContent()).toBe(true);
    expect(x.item[1].hasComplexContent()).toBe(true);
    expect(x.item[0].toString()).toBe('Apple');
    expect(x.item[0].toXMLString()).toBe('<item id="1" price="2.5">Apple</item>');
    expect(x.owner.toString()).toBe('<owner>\n  <first>Ann</first>\n  <last>Lee</last>\n</owner>');
    expect(x.owner.children().toString()).toBe('<first>Ann</first>\n<last>Lee</last>');
    expect(x.owner.children().toXMLString()).toBe('<first>Ann</first>\n<last>Lee</last>');
    expect(x.owner.first.text().toString()).toBe('Ann');
    expect(x.empty.toXMLString()).toBe('<empty/>');
    expect(x.empty.toString()).toBe('');
    expect(x.item.text().length()).toBe(3);
  });

  it('prints with prettyIndent, or on one line without prettyPrinting, and escapes', () => {
    const x = new XML('<a t="&quot;&lt;&amp;"><b>1 &lt; 2 &amp; 3</b><c/></a>');
    XML.prettyIndent = 4;
    expect(x.toXMLString()).toBe('<a t="&quot;&lt;&amp;">\n    <b>1 &lt; 2 &amp; 3</b>\n    <c/>\n</a>');
    XML.prettyPrinting = false;
    expect(x.toXMLString()).toBe('<a t="&quot;&lt;&amp;"><b>1 &lt; 2 &amp; 3</b><c/></a>');
    expect(new XML(x.toXMLString()).contains(x)).toBe(true);
  });

  it('keeps and restores the settings', () => {
    expect(XML.settings()).toEqual({ ignoreComments: true, ignoreProcessingInstructions: true, ignoreWhitespace: true, prettyPrinting: true, prettyIndent: 2 });
    XML.ignoreWhitespace = false;
    XML.prettyIndent = 1;
    const saved = XML.settings();
    XML.setSettings(XML.defaultSettings());
    expect(XML.ignoreWhitespace).toBe(true);
    XML.setSettings(saved);
    expect([XML.ignoreWhitespace, XML.prettyIndent]).toEqual([false, 1]);
    XML.setSettings();
    expect(XML.settings()).toEqual(XML.defaultSettings());
  });
});

describe('changing a tree', () => {
  beforeEach(() => {
    XML.prettyPrinting = false;
  });

  it('puts a child by member assignment: adds, refills the first and removes the rest, or replaces by XML', () => {
    const x = new XML('<a><b k="1">x</b><b>y</b><c/></a>');
    x.d = 'new';
    expect(x.toXMLString()).toBe('<a><b k="1">x</b><b>y</b><c/><d>new</d></a>');
    x.b = 5;
    expect(x.toXMLString()).toBe('<a><b k="1">5</b><c/><d>new</d></a>');
    x.c = new XML('<z>1</z>');
    expect(x.toXMLString()).toBe('<a><b k="1">5</b><z>1</z><d>new</d></a>');
    (x as any).name = 'child named like a method';
    expect(x.child('name').toString()).toBe('child named like a method');
    expect(x.name()).toBe('a');
  });

  it('puts through a list: an existing item, a new element of an empty child list, an index', () => {
    const x = new XML('<a><b><c>1</c></b></a>');
    x.b.c = 2;
    expect(x.toXMLString()).toBe('<a><b><c>2</c></b></a>');
    x.e.f = 'deep';
    expect(x.toXMLString()).toBe('<a><b><c>2</c></b><e><f>deep</f></e></a>');
    x.b[0] = 'text';
    expect(x.toXMLString()).toBe('<a><b>text</b><e><f>deep</f></e></a>');
    x.b[1] = 'more';
    expect(x.toXMLString()).toBe('<a><b>text</b><b>more</b><e><f>deep</f></e></a>');
    x.b[0] = new XML('<q/>');
    expect(x.toXMLString()).toBe('<a><q/><b>more</b><e><f>deep</f></e></a>');
    const many = new XML('<a><b/><b/></a>');
    expect(() => {
      many.b.c = 1;
    }).toThrow(/#1089/);
    expect(() => {
      many[0] = 1;
    }).toThrow(/#1087/);
  });

  it('sets and deletes attributes', () => {
    const x = new XML('<a k="1"><b/></a>');
    x.$setAttr('k', 2);
    x.$setAttr('n', 'a"b');
    x['@m'] = true;
    x.b.$setAttr('id', 7);
    expect(x.toXMLString()).toBe('<a k="2" n="a&quot;b" m="true"><b id="7"/></a>');
    x.$deleteAttr('n');
    delete x['@m'];
    x.b.$deleteAttr('id');
    expect(x.toXMLString()).toBe('<a k="2"><b/></a>');
    x.$attr('k')[0] = 9;
    expect(String(x.$attr('k'))).toBe('9');
  });

  it('deletes children by name and list items by index', () => {
    const x = new XML('<a><b>1</b><c/><b>2</b></a>');
    const bs = x.b;
    delete bs[0];
    expect(bs.length()).toBe(1);
    expect(x.toXMLString()).toBe('<a><c/><b>2</b></a>');
    delete x.b;
    expect(x.toXMLString()).toBe('<a><c/></a>');
    delete x.nothing;
    expect(x.toXMLString()).toBe('<a><c/></a>');
  });

  it('appends, prepends and inserts: the node itself without a parent, a copy with one, text for a string', () => {
    const x = new XML('<a><m/></a>');
    const fresh = new XML('<n/>');
    expect(x.appendChild(fresh)).toBe(x);
    expect(fresh.parent()).toBe(x);
    x.prependChild('t');
    x.appendChild(x.m);
    expect(x.toXMLString()).toBe('<a>t<m/><n/><m/></a>');
    expect(x.insertChildAfter(x.n[0], new XML('<o/>'))).toBe(x);
    expect(x.insertChildBefore(x.n[0], new XMLList('<p/><q/>'))).toBe(x);
    expect(x.toXMLString()).toBe('<a>t<m/><p/><q/><n/><o/><m/></a>');
    expect(x.insertChildAfter(new XML('<stranger/>'), new XML('<r/>'))).toBeUndefined();
    x.insertChildAfter(null, new XML('<first/>'));
    x.insertChildBefore(null, new XML('<last/>'));
    expect(x.children()[0].name()).toBe('first');
    expect(x.children()[x.children().length() - 1].name()).toBe('last');
    expect(() => x.m[0].appendChild(x)).toThrow(/#1118/);
  });

  it('replaces, sets children, renames, copies and normalizes', () => {
    const x = new XML('<a><b/><c/><b/></a>');
    x.replace('b', new XML('<z/>'));
    expect(x.toXMLString()).toBe('<a><z/><c/></a>');
    x.replace(1, 'txt');
    expect(x.toXMLString()).toBe('<a><z/>txt</a>');
    x.replace('none', 'x');
    expect(x.toXMLString()).toBe('<a><z/>txt</a>');
    x.setChildren(new XMLList('<p/><q/>'));
    expect(x.toXMLString()).toBe('<a><p/><q/></a>');
    x.setName('root');
    x.p.setLocalName('pp');
    expect(x.toXMLString()).toBe('<root><pp/><q/></root>');
    const c = x.copy();
    expect(c).not.toBe(x);
    expect(c.parent()).toBeUndefined();
    expect(c.contains(x)).toBe(true);
    c.q = 1;
    expect(c.contains(x)).toBe(false);
    expect(x.toXMLString()).toBe('<root><pp/><q/></root>');
    const t = new XML('<a/>');
    t.appendChild('one');
    t.appendChild('two');
    t.appendChild('');
    expect(t.children().length()).toBe(3);
    expect(t.normalize()).toBe(t);
    expect(t.children().length()).toBe(1);
    expect(String(t)).toBe('onetwo');
  });

  it('answers parent, childIndex, contains and length', () => {
    const x = new XML(DOC);
    expect(x.parent()).toBeUndefined();
    expect(x.item[1].parent()).toBe(x);
    expect(x.item.parent()).toBe(x);
    expect(x.$descendants('*').parent()).toBeUndefined();
    expect(x.item[2].childIndex()).toBe(2);
    expect(x.childIndex()).toBe(-1);
    expect(x.length()).toBe(1);
    expect(x.item.contains(x.item[1])).toBe(true);
    expect(x.item.contains(x.owner[0])).toBe(false);
    expect(x.item.copy()[0]).not.toBe(x.item[0]);
    expect(x.item.copy().length()).toBe(3);
  });
});

describe('conversion and literals', () => {
  it('new XML copies, toXML keeps', () => {
    const x = new XML('<a><b/></a>');
    expect(toXML(x)).toBe(x);
    expect(new XML(x)).not.toBe(x);
    expect(new XML(x).contains(x)).toBe(true);
    expect(toXML(x.b)).toBe(x.b[0]);
    expect(toXML('<c/>').name()).toBe('c');
    expect(() => toXML(null)).toThrow(TypeError);
    expect(() => toXML(undefined)).toThrow(TypeError);
    expect(() => toXML(new XMLList('<a/><b/>'))).toThrow(TypeError);
  });

  it('new XMLList and toXMLList', () => {
    expect(new XMLList().length()).toBe(0);
    expect(new XMLList(null).length()).toBe(0);
    const l = new XMLList('<a/><b>1</b>');
    expect(l.length()).toBe(2);
    expect(toXMLList(l)).toBe(l);
    expect(new XMLList(l)).not.toBe(l);
    const x = new XML('<a/>');
    expect(toXMLList(x).length()).toBe(1);
    expect(toXMLList(x)[0]).toBe(x);
    expect(toXMLList('<a/><b/>').length()).toBe(2);
    expect(() => toXMLList(null)).toThrow(TypeError);
  });

  it('isXMLValue', () => {
    expect(isXMLValue(new XML('<a/>'))).toBe(true);
    expect(isXMLValue(new XMLList())).toBe(true);
    expect(isXMLValue('<a/>')).toBe(false);
    expect(isXMLValue(null)).toBe(false);
    expect(isXMLValue({})).toBe(false);
  });

  it('builds a literal: attribute values, text, inserted XML, a computed name, and a list', () => {
    XML.prettyPrinting = false;
    const inner = new XML('<i k="1">in</i>');
    const x = xmlLiteral(['<a b=', ' c="2">', '<x>', '</x>', '</a>'], ['1 "<&', 'a < b', inner]) as XML;
    expect(x).toBeInstanceOf(XML);
    expect(String(x.$attr('b'))).toBe('1 "<&');
    expect(x.toXMLString()).toBe('<a b="1 &quot;&lt;&amp;" c="2">a &lt; b<x><i k="1">in</i></x></a>');
    expect(inner.parent()).toBeUndefined();
    const named = xmlLiteral(['<', ' ', '="v"></', '>'], ['tag', 'attr', 'tag']) as XML;
    expect(named.toXMLString()).toBe('<tag attr="v"/>');
    const list = xmlLiteral(['<><a/>', '</>'], [new XMLList('<b/><c/>')]);
    expect(list).toBeInstanceOf(XMLList);
    expect(list.length()).toBe(3);
    expect(xmlLiteral(['<a/>'], [])).toBeInstanceOf(XML);
    expect((xmlLiteral(['<></>'], []) as XMLList).length()).toBe(0);
  });
});
