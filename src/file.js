// .mxl (zipped MusicXML) <-> XML layer, shared by the CLI and the web app.

import { readZip, writeZip } from './zip.js';

export function isZip(buf) {
  return (
    buf.length >= 4 &&
    buf[0] === 0x50 && // P
    buf[1] === 0x4b && // K
    (buf[2] === 0x03 || buf[2] === 0x05)
  );
}

// { xml, xmlName, entries, wasMxl }
export async function extractXml(buf) {
  if (!isZip(buf)) {
    return { xml: new TextDecoder().decode(buf), xmlName: null, entries: null, wasMxl: false };
  }
  const entries = await readZip(buf);
  const names = Object.keys(entries);
  const xmlName =
    names.find((n) => n.toLowerCase() === 'musicxml') ??
    names.find((n) => !n.startsWith('META-INF') && /\.xml$/i.test(n)) ??
    names.find((n) => /\.xml$/i.test(n));
  if (!xmlName) throw new Error('.mxl archive contains no MusicXML entry');
  return { xml: new TextDecoder().decode(entries[xmlName]), xmlName, entries, wasMxl: true };
}

// Rebuild the archive with the replaced XML entry; other entries preserved.
export function makeArchive(xml, { xmlName, entries }) {
  const out = { ...entries, [xmlName]: new TextEncoder().encode(xml) };
  return writeZip(out);
}
