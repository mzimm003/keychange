// Tree helpers over the generic XML tree from xml.js, plus score validation.

import { parseXml } from './xml.js';

export function parseScore(xmlString) {
  const doc = parseXml(xmlString);
  const root = doc.children.find((c) => c.type === 'element');
  if (!root) throw new Error('No root element in document');
  if (root.name === 'score-timewise') {
    throw new Error('score-timewise MusicXML is not supported; export as partwise (score-partwise)');
  }
  if (root.name !== 'score-partwise') {
    throw new Error(`Not a MusicXML partwise file (root element is <${root.name}>)`);
  }
  return doc;
}

export function isElement(node, name) {
  return node.type === 'element' && node.name === name;
}

export function children(el, name) {
  return el.children.filter((c) => isElement(c, name));
}

export function child(el, name) {
  return children(el, name)[0];
}

export function textOf(el, name) {
  const c = child(el, name);
  if (!c) return undefined;
  const t = c.children.find((x) => x.type === 'text');
  return t ? t.text : '';
}

export function makeElement(name, attrs = {}, kids = []) {
  return { type: 'element', name, attrs, children: kids };
}

export function makeText(s) {
  return { type: 'text', text: s };
}

// Depth-first walk over elements and text nodes.
export function* walk(node) {
  yield node;
  for (const c of node.children) {
    if (c.type === 'element') yield* walk(c);
  }
}

export function findElements(root, name) {
  return [...walk(root)].filter((n) => isElement(n, name));
}

export function assignParents(node) {
  for (const c of node.children) {
    if (c.type === 'element') {
      c.parent = node;
      assignParents(c);
    }
  }
}
