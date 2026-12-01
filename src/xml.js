// Minimal XML 1.0 parser and serializer, sufficient for MusicXML.
//
// Tree shape:
//   { type: 'doc', doctype: string | null, children: Node[] }
//   { type: 'element', name: string, attrs: { [k]: string }, children: Node[] }
//   { type: 'text', text: string }
//
// Whitespace-only text nodes are dropped. Comments, PIs and DOCTYPE
// (kept on the doc node) are handled; everything else in well-formed
// XML 1.0 (attributes, entities, CDATA, self-closing tags) is supported.

const NAME_START = /[A-Za-z_:]/;
const NAME_CHAR = /[A-Za-z0-9._:\-]/;

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export class XmlError extends Error {
  constructor(message, pos, src) {
    const line = src ? src.slice(0, pos).split('\n').length : 0;
    super(line ? `${message} (line ${line})` : message);
    this.name = 'XmlError';
  }
}

export function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (m, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const cp = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(cp) && cp >= 0 ? String.fromCodePoint(cp) : m;
    }
    return NAMED_ENTITIES[body] ?? m;
  });
}

export function encodeText(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function encodeAttr(s) {
  return encodeText(s).replace(/"/g, '&quot;');
}

class Parser {
  constructor(src) {
    this.s = src;
    this.i = 0;
    this.n = src.length;
  }

  err(msg) {
    throw new XmlError(msg, this.i, this.s);
  }

  ws() {
    while (this.i < this.n && /\s/.test(this.s[this.i])) this.i++;
  }

  startsWith(tag) {
    return this.s.startsWith(tag, this.i);
  }

  skipTo(marker) {
    const end = this.s.indexOf(marker, this.i);
    if (end === -1) this.err(`Unterminated ${marker}`);
    this.i = end + marker.length;
  }

  name() {
    const s = this.s;
    if (this.i >= this.n || !NAME_START.test(s[this.i])) this.err('Expected a name');
    let j = this.i + 1;
    while (j < this.n && NAME_CHAR.test(s[j])) j++;
    const out = s.slice(this.i, j);
    this.i = j;
    return out;
  }

  parseDoc(doc) {
    for (;;) {
      this.ws();
      if (this.i >= this.n) break;
      if (this.startsWith('<?')) {
        this.skipTo('?>');
      } else if (this.startsWith('<!--')) {
        this.skipTo('-->');
      } else if (this.startsWith('<!')) {
        const raw = this.readDecl();
        if (raw.startsWith('<!DOCTYPE')) doc.doctype = raw;
      } else if (this.startsWith('<')) {
        if (doc.children.some((c) => c.type === 'element')) this.err('Multiple root elements');
        doc.children.push(this.element());
      } else {
        this.err('Unexpected content before root element');
      }
    }
    if (doc.children.length === 0) this.err('Empty document');
  }

  // <! ... > possibly containing an internal subset [ ... ]
  readDecl() {
    const start = this.i;
    let j = this.i + 2;
    let depth = 0;
    while (j < this.n) {
      const c = this.s[j];
      if (c === '[') depth++;
      else if (c === ']') depth--;
      else if (c === '>' && depth === 0) break;
      j++;
    }
    if (j >= this.n) this.err('Unterminated declaration');
    this.i = j + 1;
    return this.s.slice(start, this.i);
  }

  element() {
    if (this.s[this.i] !== '<') this.err('Expected <');
    this.i++;
    const name = this.name();
    const el = { type: 'element', name, attrs: {}, children: [] };
    for (;;) {
      this.ws();
      if (this.i >= this.n) this.err(`Unclosed element <${name}>`);
      const c = this.s[this.i];
      if (c === '/') {
        if (this.s[this.i + 1] !== '>') this.err('Expected > after /');
        this.i += 2;
        return el;
      }
      if (c === '>') {
        this.i++;
        break;
      }
      const an = this.name();
      this.ws();
      if (this.s[this.i] !== '=') this.err(`Expected = after attribute "${an}" in <${name}>`);
      this.i++;
      this.ws();
      const q = this.s[this.i];
      if (q !== '"' && q !== "'") this.err(`Expected quoted value for attribute "${an}"`);
      this.i++;
      const end = this.s.indexOf(q, this.i);
      if (end === -1) this.err(`Unterminated attribute value for "${an}"`);
      el.attrs[an] = decodeEntities(this.s.slice(this.i, end));
      this.i = end + 1;
    }
    for (;;) {
      if (this.i >= this.n) this.err(`Unclosed element <${name}>`);
      if (this.startsWith('</')) {
        this.i += 2;
        const close = this.name();
        this.ws();
        if (this.s[this.i] !== '>') this.err('Expected > in closing tag');
        this.i++;
        if (close !== name) this.err(`Mismatched closing tag </${close}> for <${name}>`);
        return el;
      }
      if (this.startsWith('<!--')) {
        this.skipTo('-->');
      } else if (this.startsWith('<![')) {
        const end = this.s.indexOf(']]>', this.i);
        if (end === -1) this.err('Unterminated CDATA section');
        el.children.push({ type: 'text', text: this.s.slice(this.i + 9, end) });
        this.i = end + 3;
      } else if (this.startsWith('<!') || this.startsWith('<?')) {
        this.err(`Unexpected declaration inside <${name}>`);
      } else if (this.startsWith('<')) {
        el.children.push(this.element());
      } else {
        const end = this.s.indexOf('<', this.i);
        const stop = end === -1 ? this.n : end;
        const text = decodeEntities(this.s.slice(this.i, stop));
        this.i = stop;
        if (text.trim() !== '') el.children.push({ type: 'text', text });
      }
    }
  }
}

export function parseXml(src) {
  const doc = { type: 'doc', doctype: null, children: [] };
  new Parser(src).parseDoc(doc);
  return doc;
}

function serEl(el, ind) {
  const attrs = Object.entries(el.attrs)
    .map(([k, v]) => ` ${k}="${encodeAttr(v)}"`)
    .join('');
  const kids = el.children;
  if (kids.length === 0) return `${ind}<${el.name}${attrs}/>`;
  if (kids.every((k) => k.type === 'element')) {
    const inner = kids.map((k) => serEl(k, ind + '  ')).join('\n');
    return `${ind}<${el.name}${attrs}>\n${inner}\n${ind}</${el.name}>`;
  }
  // Text content (possibly mixed with elements): keep inline.
  const inner = kids
    .map((k) => (k.type === 'text' ? encodeText(k.text) : serEl(k, '')))
    .join('');
  return `${ind}<${el.name}${attrs}>${inner}</${el.name}>`;
}

export function serializeXml(doc) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  if (doc.doctype) lines.push(doc.doctype);
  for (const c of doc.children) {
    if (c.type === 'element') lines.push(serEl(c, ''));
  }
  return lines.join('\n') + '\n';
}
