// Public API for rekey.

export { rekey, detectKey } from './transpose.js';
export {
  parseKeyName,
  KEYS,
  describeFifths,
  respell,
  pcOf,
  midiOf,
  fromMidi,
  keyAccidentals,
  fifthsOfPc,
  pcOfFifths,
} from './theory.js';
export { parseXml, serializeXml } from './xml.js';
export { readZip, writeZip } from './zip.js';
export { extractXml, makeArchive, isZip } from './file.js';
export { buildJpegPdf } from './pdf.js';
