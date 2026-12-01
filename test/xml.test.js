import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseXml, serializeXml, XmlError } from '../src/xml.js';

test('parses elements, attributes, text, self-closing tags', () => {
  const doc = parseXml(`<root a="1" b='two words'><child>hi</child><empty/></root>`);
  const root = doc.children[0];
  assert.equal(root.name, 'root');
  assert.deepEqual(root.attrs, { a: '1', b: 'two words' });
  assert.equal(root.children.length, 2);
  assert.equal(root.children[0].name, 'child');
  assert.equal(root.children[0].children[0].text, 'hi');
  assert.equal(root.children[1].name, 'empty');
  assert.equal(root.children[1].children.length, 0);
});

test('decodes entities and CDATA', () => {
  const doc = parseXml(`<t>a &amp; b &lt;c&gt; &#x41; &#66; <![CDATA[raw <text>]]>tail</t>`);
  const t = doc.children[0];
  assert.equal(t.children.map((c) => c.text).join(''), 'a & b <c> A B raw <text>tail');
});

test('keeps DOCTYPE, skips PIs and comments', () => {
  const src = `<?xml version="1.0"?>\n<!DOCTYPE score-partwise PUBLIC "-//X//DTD//EN" "http://x.dtd">\n<!-- a comment -->\n<?some pi data?>\n<r/>\n`;
  const doc = parseXml(src);
  assert.ok(doc.doctype.startsWith('<!DOCTYPE'));
  assert.equal(doc.children.length, 1);
  assert.equal(doc.children[0].name, 'r');
});

test('drops whitespace-only text nodes', () => {
  const doc = parseXml(`<a>\n  <b>1</b>\n</a>`);
  const a = doc.children[0];
  assert.equal(a.children.length, 1);
});

test('serialize -> parse round-trip', () => {
  const src = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE r>\n<r x="a&b">\n  <c>1</c>\n  <e/>\n</r>\n`;
  const once = parseXml(src);
  const out = serializeXml(once);
  const twice = parseXml(out);
  assert.equal(serializeXml(twice), out); // stable
  const r = twice.children[0];
  assert.equal(r.attrs.x, 'a&b');
  assert.equal(r.children[0].children[0].text, '1');
});

test('serialization escapes text and attributes', () => {
  const doc = parseXml('<r a="&lt;&amp;&gt;&quot;"><t>&amp;&lt;&gt;&quot;</t></r>');
  assert.equal(doc.children[0].attrs.a, '<&>"');
  const out = serializeXml(doc);
  assert.ok(out.includes('a="&lt;&amp;&gt;&quot;"'));
  assert.ok(out.includes('<t>&amp;&lt;&gt;"</t>'));
});

test('throws useful errors', () => {
  assert.throws(() => parseXml('<a><b></a>'), /Mismatched closing tag/);
  assert.throws(() => parseXml('<a>'), /Unclosed element/);
  assert.throws(() => parseXml('<a b=1>'), /Expected quoted value/);
  assert.throws(() => parseXml('<a/><a/>'), /Multiple root elements/);
  assert.ok(XmlError);
});
