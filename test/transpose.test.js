import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rekey, detectKey } from '../src/transpose.js';
import { parseKeyName } from '../src/theory.js';
import { buildScore, pitchesOf, keySignaturesOf } from './helpers.js';
import { extractXml, makeArchive } from '../src/file.js';
import { writeZip, readZip } from '../src/zip.js';

const G = parseKeyName('G major');
const C = parseKeyName('C major');
const D = parseKeyName('D major');
const Db = parseKeyName('Db major');

test('C major -> G major: in-key notes re-spell cleanly', () => {
  const xml = buildScore({
    fifths: 0,
    notes: [
      { step: 'C', octave: 4 },
      { step: 'D', octave: 4 },
      { step: 'E', octave: 4 },
      { step: 'F', octave: 4 },
      { step: 'G', octave: 4 },
      { step: 'D', alter: 1, octave: 4, accidental: 'sharp' },
    ],
  });
  const out = rekey(xml, { toKey: G });
  assert.deepEqual(keySignaturesOf(out), [1]);
  const p = pitchesOf(out);
  assert.deepEqual(
    p.map((n) => [n.step, n.alter, n.octave]),
    [
      ['G', 0, 4],
      ['A', 0, 4],
      ['B', 0, 4],
      ['C', 0, 5],
      ['D', 0, 5],
      ['A', 1, 4], // D# -> A# (original sharp direction preserved)
    ]
  );
  // A# must carry an explicit sharp accidental
  const note = out.match(/<note>[\s\S]*?<\/note>/g)[5];
  assert.match(note, /<accidental>sharp<\/accidental>/);
  // in-key notes must NOT carry accidentals
  assert.doesNotMatch(out.match(/<note>[\s\S]*?<\/note>/g)[0], /<accidental>/);
});

test('G major -> C major: raw signed delta is -7 (down a fifth)', () => {
  const xml = buildScore({
    fifths: 1,
    notes: [
      { step: 'F', alter: 1, octave: 4 },
      { step: 'C', octave: 5 },
    ],
  });
  const out = rekey(xml, { toKey: C });
  assert.deepEqual(keySignaturesOf(out), [0]);
  const p = pitchesOf(out);
  // F#4 (66) - 7 = 59 = B3 ; C5 (72) - 7 = 65 = F4
  assert.deepEqual(
    p.map((n) => [n.step, n.alter, n.octave]),
    [
      ['B', 0, 3],
      ['F', 0, 4],
    ]
  );
});

test('no key signature + shift: inserts the target signature', () => {
  const xml = buildScore({
    noKey: true,
    notes: [
      { step: 'C', octave: 4 },
      { step: 'D', octave: 4 },
      { step: 'E', octave: 4 },
      { step: 'F', octave: 4 },
    ],
  });
  const out = rekey(xml, { shift: 7 });
  assert.deepEqual(keySignaturesOf(out), [1]);
  assert.deepEqual(
    pitchesOf(out).map((n) => [n.step, n.octave]),
    [
      ['G', 4],
      ['A', 4],
      ['B', 4],
      ['C', 5],
    ]
  );
});

test('key change mid-piece: every signature shifts by the same delta', () => {
  const xml = buildScore({
    fifths: 0,
    midKeyChanges: { 1: 1 }, // measure 2 modulates to G major
    notes: [
      { step: 'C', octave: 4 },
      { step: 'D', octave: 4 },
      { step: 'E', octave: 4 },
      { step: 'F', octave: 4 },
      { step: 'G', octave: 4 },
      { step: 'A', octave: 4 },
      { step: 'B', octave: 4 },
      { step: 'C', octave: 5 },
    ],
  });
  const out = rekey(xml, { toKey: D }); // delta +2: C->D, G->A
  assert.deepEqual(keySignaturesOf(out), [2, 3]);
  assert.deepEqual(
    pitchesOf(out).map((n) => [n.step, n.alter, n.octave]),
    [
      ['D', 0, 4],
      ['E', 0, 4],
      ['F', 1, 4],
      ['G', 0, 4],
      ['A', 0, 4],
      ['B', 0, 4],
      ['C', 1, 5],
      ['D', 0, 5],
    ]
  );
});

test('multiple parts are all transposed', () => {
  const xml = buildScore({
    parts: 2,
    fifths: 0,
    notes: [
      { step: 'C', octave: 4 },
      { step: 'G', octave: 4 },
    ],
  });
  const out = rekey(xml, { toKey: G });
  assert.deepEqual(keySignaturesOf(out), [1, 1]);
  assert.equal(pitchesOf(out).length, 4);
});

test('enharmonic target: C -> Db major spells flats', () => {
  const xml = buildScore({
    fifths: 0,
    notes: [
      { step: 'C', octave: 4 },
      { step: 'F', octave: 4 },
    ],
  });
  const out = rekey(xml, { toKey: Db }); // delta +1
  assert.deepEqual(keySignaturesOf(out), [-5]);
  assert.deepEqual(
    pitchesOf(out).map((n) => [n.step, n.alter, n.octave]),
    [
      ['D', -1, 4], // C -> Db (in-key, no accidental printed)
      ['G', -1, 4], // F -> Gb in a flat key, not F#
    ]
  );
});

test('--from override with no key signature', () => {
  const xml = buildScore({
    noKey: true,
    notes: [
      { step: 'C', octave: 4 },
      { step: 'D', octave: 4 },
      { step: 'E', octave: 4 },
      { step: 'F', octave: 4 },
    ],
  });
  const out = rekey(xml, { fromKey: parseKeyName('G major'), toKey: C }); // delta -7
  assert.deepEqual(keySignaturesOf(out), []); // stays signature-less
  assert.deepEqual(
    pitchesOf(out).map((n) => [n.step, n.alter, n.octave]),
    [
      ['F', 0, 3],
      ['G', 0, 3],
      ['A', 0, 3],
      ['B', -1, 3],
    ]
  );
});

test('--from override + --shift: target signature is from.pc + shift', () => {
  const xml = buildScore({
    noKey: true,
    notes: [
      { step: 'C', octave: 4 },
      { step: 'D', octave: 4 },
      { step: 'E', octave: 4 },
      { step: 'F', octave: 4 },
    ],
  });
  // Treated as G major (pc 7); shift +3 lands on pc 10 = Bb major (-2 fifths),
  // NOT the naive fifthsOfPc(mod12(3)) = A major that a delta-only rule gives.
  const out = rekey(xml, { fromKey: parseKeyName('G major'), shift: 3 });
  assert.deepEqual(keySignaturesOf(out), [-2]);
  assert.deepEqual(
    pitchesOf(out).map((n) => [n.step, n.alter, n.octave]),
    [
      ['E', -1, 4], // C -> Eb (in-key in Bb major)
      ['F', 0, 4],
      ['G', 0, 4],
      ['A', -1, 4], // F -> Ab (flat key prefers the flat spelling)
    ]
  );
});

test('round-trip C -> G -> C preserves sounding pitches', () => {
  const notes = [
    { step: 'C', octave: 4 },
    { step: 'D', octave: 4 },
    { step: 'E', octave: 4 },
    { step: 'F', octave: 4 },
    { step: 'G', octave: 4 },
    { step: 'D', alter: 1, octave: 4, accidental: 'sharp' },
  ];
  const xml = buildScore({ fifths: 0, notes });
  const toG = rekey(xml, { toKey: G });
  const back = rekey(toG, { toKey: C });
  assert.deepEqual(keySignaturesOf(back), [0]);
  assert.deepEqual(pitchesOf(back).map((n) => n.midi), pitchesOf(xml).map((n) => n.midi));
});

test('contour: a strictly ascending line stays strictly ascending', () => {
  const steps = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C'];
  const notes = steps.map((s, i) => ({
    step: s[0],
    alter: s.includes('#') ? 1 : 0,
    octave: i === steps.length - 1 ? 5 : 4,
  }));
  const xml = buildScore({ fifths: 0, notes });
  const inMidi = pitchesOf(xml).map((n) => n.midi);
  for (let d = -11; d <= 11; d++) {
    if (d === 0) continue;
    const out = rekey(xml, { shift: d });
    const midi = pitchesOf(out).map((n) => n.midi);
    for (let i = 1; i < midi.length; i++) {
      assert.ok(midi[i] > midi[i - 1], `shift ${d}: contour broke at note ${i}`);
    }
    assert.deepEqual(midi, inMidi.map((m) => m + d));
  }
  for (const key of ['G major', 'Eb major', 'Bb major', 'C# major', 'F# minor']) {
    const out = rekey(xml, { toKey: parseKeyName(key) });
    const midi = pitchesOf(out).map((n) => n.midi);
    for (let i = 1; i < midi.length; i++) {
      assert.ok(midi[i] > midi[i - 1], `${key}: contour broke at note ${i}`);
    }
  }
});

test('detectKey reports the first key signature', () => {
  const xml = buildScore({ fifths: -3, notes: [{ step: 'C', octave: 4 }] });
  assert.deepEqual(detectKey(xml), { fifths: -3, pc: 3, description: detectKey(xml).description });
  assert.match(detectKey(xml).description, /3 flats/);
  assert.equal(detectKey(buildScore({ noKey: true, notes: [{ step: 'C', octave: 4 }] })), null);
});

test('rejects timewise and non-MusicXML input', () => {
  assert.throws(() => rekey('<score-timewise><part/></score-timewise>', { toKey: G }), /timewise/);
  assert.throws(() => rekey('<html/>', { toKey: G }), /Not a MusicXML/);
  assert.throws(() => rekey(buildScore({ fifths: 0, notes: [{ step: 'C', octave: 4 }] }), {}), /target key/);
});

test('.mxl round-trip through the zip layer', async () => {
  const xml = buildScore({
    fifths: 0,
    notes: [
      { step: 'C', octave: 4 },
      { step: 'F', octave: 4 },
    ],
  });
  const container = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="musicxml"/></rootfiles></container>';
  const archive = writeZip({ musicxml: new TextEncoder().encode(xml), 'META-INF/container.xml': new TextEncoder().encode(container) });
  const { xml: extracted, xmlName, entries, wasMxl } = await extractXml(archive);
  assert.equal(wasMxl, true);
  assert.equal(xmlName, 'musicxml');
  assert.equal(extracted, xml);

  const outXml = rekey(extracted, { toKey: G });
  const outArchive = makeArchive(outXml, { xmlName, entries });
  const reRead = await readZip(outArchive);
  assert.deepEqual(Object.keys(reRead).sort(), ['META-INF/container.xml', 'musicxml']);
  assert.deepEqual(keySignaturesOf(new TextDecoder().decode(reRead.musicxml)), [1]);
  assert.equal(new TextDecoder().decode(reRead['META-INF/container.xml']), container);

  // plain (unzipped) input passes through unchanged
  const plain = await extractXml(new TextEncoder().encode(xml));
  assert.equal(plain.wasMxl, false);
  assert.equal(plain.xml, xml);
});
