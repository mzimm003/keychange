// Pure music theory: pitch classes, key signatures, and re-spelling.
// No XML, no I/O — everything here is a plain function on numbers and strings.

export const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const BASE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const mod12 = (n) => ((n % 12) + 12) % 12;

export function pcOf(step, alter = 0) {
  const base = BASE_PC[step];
  if (base === undefined) throw new Error(`Unknown note name: ${step}`);
  return mod12(base + alter);
}

export function midiOf(step, alter, octave) {
  return (octave + 1) * 12 + pcOf(step, alter);
}

export function fromMidi(midi) {
  return { pc: mod12(midi), octave: Math.floor(midi / 12) - 1 };
}

// Key signature note names, in the order sharps/flats are added.
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

// { step: alter } for a key signature given in fifths (e.g. 2 -> {F:1, C:1}).
export function keyAccidentals(fifths) {
  const m = {};
  if (fifths > 0) {
    for (let i = 0; i < fifths; i++) {
      const step = SHARP_ORDER[i % SHARP_ORDER.length];
      m[step] = (m[step] ?? 0) + 1;
    }
  } else if (fifths < 0) {
    for (let i = 0; i < -fifths; i++) {
      const step = FLAT_ORDER[i % FLAT_ORDER.length];
      m[step] = (m[step] ?? 0) - 1;
    }
  }
  return m;
}

// Standard (major-key) signature for a pitch class.
const PC_TO_FIFTHS = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: 7, 5: -1, 10: -2, 3: -3, 8: -4 };
export function fifthsOfPc(pc) {
  return PC_TO_FIFTHS[mod12(pc)];
}

const FIFTHS_TO_PC = { 0: 0, 1: 7, 2: 2, 3: 9, 4: 4, 5: 11, 6: 6, 7: 1, '-1': 5, '-2': 10, '-3': 3, '-4': 8, '-5': 1, '-6': 6, '-7': 11, '-8': 4 };
export function pcOfFifths(fifths) {
  const pc = FIFTHS_TO_PC[fifths];
  if (pc === undefined) throw new Error(`Key signature out of range: ${fifths} fifths`);
  return pc;
}

// Display names for "N sharps/flats" — the major key and its relative minor,
// keyed by fifths (not pitch class) so enharmonic signatures like Cb major vs
// B major stay distinct.
const FIFTHS_TO_MAJOR = { 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#', '-1': 'F', '-2': 'Bb', '-3': 'Eb', '-4': 'Ab', '-5': 'Db', '-6': 'Gb', '-7': 'Cb', '-8': 'Fb' };
const FIFTHS_TO_REL_MINOR = { 0: 'A', 1: 'E', 2: 'B', 3: 'F#', 4: 'C#', 5: 'G#', 6: 'D#', 7: 'A#', '-1': 'D', '-2': 'G', '-3': 'C', '-4': 'F', '-5': 'Bb', '-6': 'Eb', '-7': 'Ab', '-8': 'Db' };

export function describeFifths(fifths) {
  if (fifths === 0) return 'C major / A minor (no sharps or flats)';
  const major = FIFTHS_TO_MAJOR[fifths];
  const minor = FIFTHS_TO_REL_MINOR[fifths];
  if (major === undefined || minor === undefined) throw new Error(`Key signature out of range: ${fifths} fifths`);
  const n = Math.abs(fifths);
  const what = fifths > 0 ? `${n} sharp${n > 1 ? 's' : ''}` : `${n} flat${n > 1 ? 's' : ''}`;
  return `${what} (${major} major / ${minor} minor)`;
}

// The 28 standard key spellings (14 major + 14 minor), including the
// enharmonic variants Gb/F# and Db/C# majors and Ab/G#, Eb/D#, Db/C# minors.
// Signatures span -8..+7 fifths; Db minor has 8 flats (incl. a B double-flat).
export const KEYS = [
  { name: 'C major', pc: 0, fifths: 0, mode: 'major' },
  { name: 'G major', pc: 7, fifths: 1, mode: 'major' },
  { name: 'D major', pc: 2, fifths: 2, mode: 'major' },
  { name: 'A major', pc: 9, fifths: 3, mode: 'major' },
  { name: 'E major', pc: 4, fifths: 4, mode: 'major' },
  { name: 'B major', pc: 11, fifths: 5, mode: 'major' },
  { name: 'F# major', pc: 6, fifths: 6, mode: 'major' },
  { name: 'C# major', pc: 1, fifths: 7, mode: 'major' },
  { name: 'Gb major', pc: 6, fifths: -6, mode: 'major' },
  { name: 'F major', pc: 5, fifths: -1, mode: 'major' },
  { name: 'Bb major', pc: 10, fifths: -2, mode: 'major' },
  { name: 'Eb major', pc: 3, fifths: -3, mode: 'major' },
  { name: 'Ab major', pc: 8, fifths: -4, mode: 'major' },
  { name: 'Db major', pc: 1, fifths: -5, mode: 'major' },
  { name: 'A minor', pc: 9, fifths: 0, mode: 'minor' },
  { name: 'E minor', pc: 4, fifths: 1, mode: 'minor' },
  { name: 'B minor', pc: 11, fifths: 2, mode: 'minor' },
  { name: 'F# minor', pc: 6, fifths: 3, mode: 'minor' },
  { name: 'C# minor', pc: 1, fifths: 4, mode: 'minor' },
  { name: 'G# minor', pc: 8, fifths: 5, mode: 'minor' },
  { name: 'D# minor', pc: 3, fifths: 6, mode: 'minor' },
  { name: 'C minor', pc: 0, fifths: -3, mode: 'minor' },
  { name: 'G minor', pc: 7, fifths: -2, mode: 'minor' },
  { name: 'D minor', pc: 2, fifths: -1, mode: 'minor' },
  { name: 'Ab minor', pc: 8, fifths: -7, mode: 'minor' },
  { name: 'Eb minor', pc: 3, fifths: -6, mode: 'minor' },
  { name: 'Bb minor', pc: 10, fifths: -5, mode: 'minor' },
  { name: 'Db minor', pc: 1, fifths: -8, mode: 'minor' },
];

// Parse a key name like "G", "g major", "Gm", "g minor", "F#", "bb", "Db maj",
// "G# minor". Returns the matching KEYS entry or null.
export function parseKeyName(str) {
  if (typeof str !== 'string') return null;
  const s = str.trim().toLowerCase().replace(/\u266f/g, '#').replace(/\u266d/g, 'b');
  const m = s.match(/^([cdefgab])(bb|#|b|x)?(\s*(major|maj|minor|min|m))?$/);
  if (!m) return null;
  const tonic = m[1].toUpperCase() + (m[2] === '#' ? '#' : m[2] === 'b' ? 'b' : m[2] === 'bb' ? 'bb' : m[2] === 'x' ? 'x' : '');
  const isMinor = m[4] === 'minor' || m[4] === 'min' || m[4] === 'm';
  const name = `${tonic} ${isMinor ? 'minor' : 'major'}`;
  return KEYS.find((k) => k.name === name) ?? null;
}

// Choose the spelling (step, alter) for a pitch class in a given key
// signature.
//
// Cost: in-key = 0, natural = 1, single accidental = 2, double accidental
// = 4. Ties break on: (1) matching the original note's accidental
// direction (preserves the composer's spelling through the transposition),
// (2) the conventional alteration direction of the degree (C#, D#, Eb, F#,
// Gb, A#, Bb), (3) the key's side of the circle of fifths (sharp keys
// prefer sharp spellings, flat keys prefer flat spellings; in C major the
// conventional spellings are C#, D#, F#, A# ... and Bb, not A#), (4) step
// order.
const DEGREE_DIRECTION = { C: 1, D: 1, E: -1, F: 1, G: -1, A: 1, B: -1 };
const C_MAJOR_DIRECTION = { 1: 1, 3: 1, 6: 1, 8: 1, 10: -1 };

function sidePreference(fifths, pc) {
  if (fifths > 0) return 1;
  if (fifths < 0) return -1;
  return C_MAJOR_DIRECTION[pc] ?? 0;
}

export function respell(pc, fifths, preferSign = 0) {
  const keyAlt = keyAccidentals(fifths);
  const sidePref = sidePreference(fifths, pc);
  let best = null;
  for (const step of STEPS) {
    let alter = mod12(pc - BASE_PC[step]);
    if (alter > 6) alter -= 12; // range [-6..6], unique per (step, pc)
    const kAlt = keyAlt[step] ?? 0;
    let cost;
    if (alter === kAlt) cost = 0;
    else if (alter === 0) cost = 1;
    else cost = Math.abs(alter) === 1 ? 2 : 4;
    const sign = Math.sign(alter);
    const signPref = preferSign !== 0 && sign === preferSign ? 0 : 1;
    const degreeMatch = DEGREE_DIRECTION[step] === sign ? 0 : 1;
    const sideMatch = sidePref !== 0 && sign === sidePref ? 0 : 1;
    const rank = [cost, Math.abs(alter), signPref, degreeMatch, sideMatch, STEPS.indexOf(step)];
    if (best === null || rankLess(rank, best.rank)) best = { step, alter, rank };
  }
  return { step: best.step, alter: best.alter };
}

function rankLess(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}
