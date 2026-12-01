// Test helpers: build small MusicXML scores and inspect their pitches.

import { parseXml } from '../src/xml.js';
import { walk, textOf } from '../src/parse.js';
import { pcOf as pc } from '../src/theory.js';

function noteXml(step, alter, octave, accidental) {
  const alterXml = alter ? `\n          <alter>${alter}</alter>` : '';
  const accXml = accidental ? `\n        <accidental>${accidental}</accidental>` : '';
  return `      <note>
        <pitch>
          <step>${step}</step>${alterXml}
          <octave>${octave}</octave>
        </pitch>${accXml}
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>`;
}

// parts: number of parts; notes: [{step, alter, octave, accidental?}] shared
// by all parts; fifths: home key signature; midKeyChanges: {measureIndex: fifths}
// (0-based, must be > 0); noKey: omit <key> entirely.
export function buildScore({ parts = 1, notes = [], fifths = 0, midKeyChanges = {}, noKey = false } = {}) {
  const perPart = [];
  for (let p = 0; p < parts; p++) {
    const measures = [];
    const nMeasures = Math.max(1, Math.ceil(notes.length / 4));
    for (let m = 0; m < nMeasures; m++) {
      const measureNotes = notes
        .slice(m * 4, m * 4 + 4)
        .map((n) => noteXml(n.step, n.alter ?? 0, n.octave, n.accidental))
        .join('\n');
      let attrs = '';
      if (m === 0) {
        const keyXml = noKey ? '' : `\n        <key><fifths>${fifths}</fifths></key>`;
        attrs = `      <attributes>
        <divisions>1</divisions>${keyXml}
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>`;
      } else if (midKeyChanges[m] !== undefined) {
        attrs = `      <attributes>
        <key><fifths>${midKeyChanges[m]}</fifths></key>
      </attributes>`;
      }
      measures.push(`    <measure number="${m + 1}">\n${attrs}\n${measureNotes}\n    </measure>`);
    }
    perPart.push(`  <part id="P${p + 1}">\n${measures.join('\n')}\n  </part>`);
  }
  const partList = Array.from(
    { length: parts },
    (_, i) => `    <score-part id="P${i + 1}">\n      <part-name>Music ${i + 1}</part-name>\n    </score-part>`
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.w3.org/2011/10/musicxml.dtd">
<score-partwise version="4.0">
  <part-list>
${partList}
  </part-list>
${perPart.join('\n')}
</score-partwise>
`;
}

// All pitches in document order: [{ step, alter, octave, midi }]
export function pitchesOf(xml) {
  const doc = parseXml(xml);
  const out = [];
  for (const n of walk(doc.children[0])) {
    if (n.type === 'element' && n.name === 'pitch') {
      const step = textOf(n, 'step');
      const alterRaw = textOf(n, 'alter');
      const alter = alterRaw === undefined ? 0 : parseInt(alterRaw, 10);
      const octave = parseInt(textOf(n, 'octave'), 10);
      out.push({ step, alter, octave, midi: (octave + 1) * 12 + pc(step, alter) });
    }
  }
  return out;
}

// Key signatures in document order (fifths values).
export function keySignaturesOf(xml) {
  const doc = parseXml(xml);
  const out = [];
  for (const n of walk(doc.children[0])) {
    if (n.type === 'element' && n.name === 'key') {
      const t = textOf(n, 'fifths');
      out.push(t === undefined || t === '' ? 0 : parseInt(t, 10));
    }
  }
  return out;
}
