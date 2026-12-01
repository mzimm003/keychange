// The transposition engine: rigid pitch shift + cosmetic re-spelling.
//
// rekey(xmlString, { toKey, fromKey, shift }) -> xmlString
//   - toKey:   target key object from theory.parseKeyName (sets the exact
//              target signature, incl. enharmonic spelling choice)
//   - fromKey: optional override of the detected original key
//   - shift:   explicit semitone delta (alternative to toKey)
//
// The delta defaults to the RAW signed difference targetPc - originalPc
// (no mod 12): G major -> C major is -7, not +5. Every note's actual pitch
// (MIDI number) is shifted by that constant, so melody contour and octave
// structure are preserved exactly.

import { parseScore, children, child, textOf, makeElement, makeText, walk, findElements, assignParents } from './parse.js';
import { serializeXml } from './xml.js';
import { pcOf, midiOf, fromMidi, respell, keyAccidentals, pcOfFifths, fifthsOfPc, describeFifths } from './theory.js';

const mod12 = (n) => ((n % 12) + 12) % 12;

export function rekey(xmlString, options = {}) {
  const { toKey = null, fromKey = null, shift = null } = options;
  if (shift === null && toKey === null) throw new Error('Specify a target key (toKey) or a semitone shift (shift)');
  if (shift !== null && toKey !== null) throw new Error('Use either toKey or shift, not both');
  if (shift !== null && !Number.isInteger(shift)) throw new Error('shift must be an integer number of semitones');

  const doc = parseScore(xmlString);
  assignParents(doc);
  const root = doc.children.find((c) => c.type === 'element');
  const parts = findElements(root, 'part');
  if (parts.length === 0) throw new Error('No <part> elements found in score');

  // Home key = first <key> in document order (fifths, or null if none).
  let homeFifths = null;
  for (const part of parts) {
    for (const n of walk(part)) {
      if (n.type === 'element' && n.name === 'key') {
        homeFifths = readFifths(n);
        break;
      }
    }
    if (homeFifths !== null) break;
  }

  const from = fromKey ??
    (homeFifths !== null
      ? { pc: pcOfFifths(homeFifths), name: describeFifths(homeFifths) }
      : { pc: 0, name: 'C major (assumed, no key signature found)' });

  let delta;
  let targetFifths; // signature printed for parts that have none of their own
  if (shift !== null) {
    delta = shift;
    targetFifths = fifthsOfPc(mod12(from.pc + shift));
  } else {
    delta = toKey.pc - from.pc; // raw signed, no mod
    targetFifths = toKey.fifths;
  }

  for (const part of parts) {
    transposePart(part, { delta, homeFifths, toKey, targetFifths });
  }

  return serializeXml(doc);
}

function transposePart(part, { delta, homeFifths, toKey, targetFifths }) {
  let sawKey = false;
  let currentFifths = null; // the NEW key signature in effect at this point

  const partHasKey = [...walk(part)].some((n) => n.type === 'element' && n.name === 'key');
  if (!partHasKey) {
    // A part with no signature is treated as the home key; re-spell against
    // the target signature we are about to print (inserted below if non-zero).
    currentFifths = targetFifths;
  }

  for (const n of walk(part)) {
    if (n.type !== 'element') continue;
    if (n.name === 'key') {
      const f = readFifths(n);
      const isHome = !sawKey && homeFifths !== null && f === homeFifths;
      const nf = isHome && toKey ? toKey.fifths : fifthsOfPc(mod12(pcOfFifths(f) + delta));
      setFifths(n, nf);
      currentFifths = nf;
      sawKey = true;
    } else if (n.name === 'pitch') {
      transposePitch(n, delta, currentFifths);
    }
  }

  if (!partHasKey && currentFifths !== null && currentFifths !== 0) {
    insertKey(part, currentFifths);
  }
}

function readFifths(keyEl) {
  const t = textOf(keyEl, 'fifths');
  if (t === undefined || t === '') return 0;
  const v = parseInt(t, 10);
  if (Number.isNaN(v)) throw new Error(`Invalid <fifths> value: "${t}"`);
  return v;
}

function setFifths(keyEl, fifths) {
  const existing = child(keyEl, 'fifths');
  if (existing) {
    existing.children = [makeText(String(fifths))];
  } else {
    keyEl.children.push(makeElement('fifths', {}, [makeText(String(fifths))]));
  }
}

function transposePitch(pitchEl, delta, fifths) {
  const step = textOf(pitchEl, 'step');
  if (step === undefined) throw new Error('<pitch> without <step>');
  const alterRaw = textOf(pitchEl, 'alter');
  const alter = alterRaw === undefined || alterRaw === '' ? 0 : parseInt(alterRaw, 10);
  if (Number.isNaN(alter)) throw new Error(`Invalid <alter> value: "${alterRaw}"`);
  const octave = parseInt(textOf(pitchEl, 'octave') ?? '', 10);
  if (Number.isNaN(octave)) throw new Error('Missing or invalid <octave>');

  const oldMidi = midiOf(step.toUpperCase(), alter, octave);
  const { pc, octave: newOctave } = fromMidi(oldMidi + delta);
  const { step: newStep, alter: newAlter } = respell(pc, fifths ?? 0, Math.sign(alter));

  pitchEl.children = [
    makeElement('step', {}, [makeText(newStep)]),
    ...(newAlter !== 0 ? [makeElement('alter', {}, [makeText(String(newAlter))])] : []),
    makeElement('octave', {}, [makeText(String(newOctave))]),
  ];

  const note = pitchEl.parent;
  if (note && note.name === 'note') syncAccidental(note, newStep, newAlter, fifths ?? 0);
}

// Keep <accidental> (a child of <note>) consistent with the new spelling:
// omitted when the note is in the new key, present otherwise.
function syncAccidental(noteEl, step, alter, fifths) {
  const keyAlt = keyAccidentals(fifths)[step] ?? 0;
  let acc;
  if (alter === keyAlt) acc = null;
  else if (alter === 0) acc = 'natural';
  else if (alter === 1) acc = 'sharp';
  else if (alter === -1) acc = 'flat';
  else if (alter === 2) acc = 'double-sharp';
  else if (alter === -2) acc = 'double-flat';
  else acc = null; // |alter| > 2 should not occur from respell()

  const existing = child(noteEl, 'accidental');
  if (acc === null) {
    if (existing) noteEl.children = noteEl.children.filter((c) => c !== existing);
    return;
  }
  if (existing) {
    existing.children = [makeText(acc)];
  } else {
    const pitchIdx = noteEl.children.findIndex((c) => c.type === 'element' && c.name === 'pitch');
    const el = makeElement('accidental', {}, [makeText(acc)]);
    noteEl.children.splice(pitchIdx === -1 ? noteEl.children.length : pitchIdx + 1, 0, el);
  }
}

// Insert <key> into the first measure's <attributes> (creating it if needed),
// positioned after <divisions> per the MusicXML element order.
function insertKey(part, fifths) {
  const measure = child(part, 'measure');
  if (!measure) throw new Error('Part has no <measure>; cannot insert key signature');
  let attrs = child(measure, 'attributes');
  if (!attrs) {
    attrs = makeElement('attributes');
    measure.children.unshift(attrs);
  }
  const keyEl = makeElement('key', {}, [makeElement('fifths', {}, [makeText(String(fifths))])]);
  const divIdx = attrs.children.findIndex((c) => c.type === 'element' && c.name === 'divisions');
  attrs.children.splice(divIdx === -1 ? 0 : divIdx + 1, 0, keyEl);
}

// { fifths, pc, description } for the first key signature found, or null.
export function detectKey(xmlString) {
  const doc = parseScore(xmlString);
  const root = doc.children.find((c) => c.type === 'element');
  for (const n of walk(root)) {
    if (n.type === 'element' && n.name === 'key') {
      const fifths = readFifths(n);
      return { fifths, pc: pcOfFifths(fifths), description: describeFifths(fifths) };
    }
  }
  return null;
}
