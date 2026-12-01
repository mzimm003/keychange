import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pcOf,
  midiOf,
  fromMidi,
  keyAccidentals,
  fifthsOfPc,
  pcOfFifths,
  parseKeyName,
  respell,
  KEYS,
} from '../src/theory.js';

test('pcOf / midiOf / fromMidi round-trip', () => {
  assert.equal(pcOf('C'), 0);
  assert.equal(pcOf('C', 1), 1);
  assert.equal(pcOf('C', -1), 11);
  assert.equal(pcOf('B', 1), 0); // B# = C
  assert.equal(midiOf('C', 0, 4), 60);
  assert.equal(midiOf('C', 1, 4), 61);
  assert.equal(midiOf('B', -1, 4), 70);
  assert.deepEqual(fromMidi(60), { pc: 0, octave: 4 });
  assert.deepEqual(fromMidi(59), { pc: 11, octave: 3 });
  assert.deepEqual(fromMidi(0), { pc: 0, octave: -1 });
  for (let m = -24; m < 144; m++) {
    const { pc, octave } = fromMidi(m);
    const { step, alter } = stepOfPc(pc);
    assert.equal(midiOf(step, alter, octave), m, `round-trip at midi ${m}`);
  }
});

function stepOfPc(pc) {
  return [
    { step: 'C', alter: 0 }, { step: 'C', alter: 1 }, { step: 'D', alter: 0 },
    { step: 'D', alter: 1 }, { step: 'E', alter: 0 }, { step: 'F', alter: 0 },
    { step: 'F', alter: 1 }, { step: 'G', alter: 0 }, { step: 'G', alter: 1 },
    { step: 'A', alter: 0 }, { step: 'A', alter: 1 }, { step: 'B', alter: 0 },
  ][pc];
}

test('keyAccidentals follows sharp/flat order', () => {
  assert.deepEqual(keyAccidentals(0), {});
  assert.deepEqual(keyAccidentals(2), { F: 1, C: 1 });
  assert.deepEqual(keyAccidentals(-2), { B: -1, E: -1 });
  assert.deepEqual(keyAccidentals(7), { F: 1, C: 1, G: 1, D: 1, A: 1, E: 1, B: 1 });
});

test('fifthsOfPc / pcOfFifths agree', () => {
  for (const pc of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    assert.equal(pcOfFifths(fifthsOfPc(pc)), pc);
  }
  assert.equal(fifthsOfPc(7), 1); // G
  assert.equal(fifthsOfPc(5), -1); // F
  assert.equal(pcOfFifths(-4), 8); // Ab
});

test('parseKeyName accepts common spellings', () => {
  assert.equal(parseKeyName('G').name, 'G major');
  assert.equal(parseKeyName('g major').name, 'G major');
  assert.equal(parseKeyName('Gm').name, 'G minor');
  assert.equal(parseKeyName('g minor').name, 'G minor');
  assert.equal(parseKeyName('F#').name, 'F# major');
  assert.equal(parseKeyName('f# maj').name, 'F# major');
  assert.equal(parseKeyName('bb').name, 'Bb major');
  assert.equal(parseKeyName('Bb').name, 'Bb major');
  assert.equal(parseKeyName('Db major').fifths, -5);
  assert.equal(parseKeyName('C# major').fifths, 7);
  assert.equal(parseKeyName('Gb major').fifths, -6);
  assert.equal(parseKeyName('G# minor').fifths, 5);
  assert.equal(parseKeyName('Ab minor').fifths, -7);
  assert.equal(parseKeyName('Db minor').fifths, -8);
  assert.equal(parseKeyName('A').pc, 9);
  assert.equal(parseKeyName('a').mode, 'major');
  assert.equal(parseKeyName('am').mode, 'minor');
});

test('parseKeyName rejects nonsense', () => {
  assert.equal(parseKeyName('H major'), null);
  assert.equal(parseKeyName('C## major'), null);
  assert.equal(parseKeyName(''), null);
  assert.equal(parseKeyName('123'), null);
  assert.equal(parseKeyName(null), null);
});

test('KEYS table is consistent', () => {
  for (const k of KEYS) {
    // The signature's tonic is the key itself for majors and the relative
    // major for minors.
    const expected = k.mode === 'major' ? k.pc : (k.pc + 3) % 12;
    assert.equal(pcOfFifths(k.fifths), expected, k.name);
  }
});

test('respell picks in-key spellings', () => {
  // G major (1 sharp): F# is in key, no accidental needed
  assert.deepEqual(respell(6, 1), { step: 'F', alter: 1 });
  // C major: B natural
  assert.deepEqual(respell(11, 0), { step: 'B', alter: 0 });
  // Bb major: pc 3 -> Eb (in key), not D#
  assert.deepEqual(respell(3, -2), { step: 'E', alter: -1 });
  // C major: pc 10 -> Bb (not Cb or A##)
  assert.deepEqual(respell(10, 0), { step: 'B', alter: -1 });
});

test('respell uses accidentals for out-of-key pitch classes', () => {
  // C major: pc 1 -> C# (prefer sharp when original was sharp)
  assert.deepEqual(respell(1, 0, 1), { step: 'C', alter: 1 });
  assert.deepEqual(respell(1, 0, -1), { step: 'D', alter: -1 });
  // C major: pc 3 tie between D# and Eb broken by preferred direction
  assert.deepEqual(respell(3, 0, 1), { step: 'D', alter: 1 });
  assert.deepEqual(respell(3, 0, -1), { step: 'E', alter: -1 });
  // G major: pc 3 -> D# (D is in key, needs a sharp)
  assert.deepEqual(respell(3, 1), { step: 'D', alter: 1 });
});

test('respell emits naturals to cancel key signature', () => {
  // G major: pc 5 -> F natural (cost 1), not E# or Gb
  assert.deepEqual(respell(5, 1), { step: 'F', alter: 0 });
});
