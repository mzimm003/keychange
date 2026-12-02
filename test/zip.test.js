// ZIP reader tests, including data-descriptor archives — the format many
// real-world .mxl files use (local header CRC/size fields zeroed, bit 3 set,
// real values in a descriptor after the data, optionally prefixed with the
// 0x08074b50 signature).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readZip, crc32 } from '../src/zip.js';
import { extractXml } from '../src/file.js';

const enc = new TextEncoder();
const decode = (u8) => new TextDecoder().decode(u8);

// Shaped like the META-INF/container.xml inside a real .mxl (e.g. Finale's).
const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container>
  <rootfiles>
    <rootfile full-path="score.xml">
    </rootfile>
  </rootfiles>
</container>`;

const SCORE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Music</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <key><fifths>1</fifths></key>
      </attributes>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>1</duration>
        <voice>1</voice>
        <type>quarter</type>
      </note>
    </measure>
  </part>
</score-partwise>`;

// Hand-build a zip the way a streaming writer would. With descriptors, the
// local headers carry zeroed CRC/size fields and flag bit 3, and each entry's
// data is followed by a 12-byte data descriptor (optionally prefixed with the
// 0x08074b50 signature); the central directory carries the real values.
function buildZip(entries, { descriptors = false, descriptorSignature = true, corruptCrc = false } = {}) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { name, data, method = 8 } of entries) {
    const nameBytes = enc.encode(name);
    const compressed = method === 8 ? deflateRawSync(data) : data;
    const realCrc = crc32(data);
    const storedCrc = corruptCrc ? realCrc ^ 0xffffffff : realCrc;
    const flags = descriptors ? 0x08 : 0;
    const start = offset;

    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true); // version needed
    lh.setUint16(6, flags, true);
    lh.setUint16(8, method, true);
    if (!descriptors) {
      lh.setUint32(14, storedCrc, true);
      lh.setUint32(18, compressed.length, true);
      lh.setUint32(22, data.length, true);
    } // with descriptors the local header's CRC/size fields must be zero
    lh.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(lh.buffer), nameBytes, compressed);

    if (descriptors) {
      if (descriptorSignature) chunks.push(new Uint8Array([0x50, 0x4b, 0x07, 0x08]));
      const dd = new DataView(new ArrayBuffer(12));
      dd.setUint32(0, storedCrc, true);
      dd.setUint32(4, compressed.length, true);
      dd.setUint32(8, data.length, true);
      chunks.push(new Uint8Array(dd.buffer));
      offset += 30 + nameBytes.length + compressed.length + (descriptorSignature ? 4 : 0) + 12;
    } else {
      offset += 30 + nameBytes.length + compressed.length;
    }

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true); // version made by
    cd.setUint16(6, 20, true); // version needed
    cd.setUint16(8, flags, true);
    cd.setUint16(10, method, true);
    cd.setUint32(16, realCrc, true);
    cd.setUint32(20, compressed.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, start, true); // local header offset
    central.push(new Uint8Array(cd.buffer), nameBytes);
  }
  const cdOffset = offset;
  let cdSize = 0;
  for (const c of central) cdSize += c.length;
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, cdOffset, true);
  chunks.push(...central, new Uint8Array(eocd.buffer));
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

test('readZip: data descriptors with signature (stored + deflate)', async () => {
  const zip = buildZip(
    [
      { name: 'META-INF/container.xml', data: enc.encode(CONTAINER_XML), method: 0 },
      { name: 'score.xml', data: enc.encode(SCORE_XML), method: 8 },
    ],
    { descriptors: true, descriptorSignature: true },
  );
  const entries = await readZip(zip);
  assert.deepEqual(Object.keys(entries).sort(), ['META-INF/container.xml', 'score.xml']);
  assert.equal(decode(entries['META-INF/container.xml']), CONTAINER_XML);
  assert.equal(decode(entries['score.xml']), SCORE_XML);
});

test('readZip: data descriptors without signature', async () => {
  const zip = buildZip(
    [
      { name: 'META-INF/container.xml', data: enc.encode(CONTAINER_XML), method: 0 },
      { name: 'score.xml', data: enc.encode(SCORE_XML), method: 8 },
    ],
    { descriptors: true, descriptorSignature: false },
  );
  const entries = await readZip(zip);
  assert.equal(decode(entries['score.xml']), SCORE_XML);
  assert.equal(decode(entries['META-INF/container.xml']), CONTAINER_XML);
});

test('readZip: single deflate entry, descriptor before the central directory', async () => {
  // The no-signature variant locates the descriptor by the next structure —
  // here the central directory header, not another local header.
  const zip = buildZip(
    [{ name: 'score.xml', data: enc.encode(SCORE_XML), method: 8 }],
    { descriptors: true, descriptorSignature: false },
  );
  const entries = await readZip(zip);
  assert.equal(decode(entries['score.xml']), SCORE_XML);
});

test('readZip: CRC mismatch is detected (data descriptor)', async () => {
  const zip = buildZip(
    [{ name: 'score.xml', data: enc.encode(SCORE_XML), method: 8 }],
    { descriptors: true, corruptCrc: true },
  );
  await assert.rejects(readZip(zip), /CRC mismatch/);
});

test('readZip: CRC mismatch is detected (plain entry)', async () => {
  const zip = buildZip(
    [{ name: 'score.xml', data: enc.encode(SCORE_XML), method: 8 }],
    { descriptors: false, corruptCrc: true },
  );
  await assert.rejects(readZip(zip), /CRC mismatch/);
});

test('extractXml: real-world .mxl shape (container.xml + score.xml, descriptors)', async () => {
  // The archive that used to fail with "Zip entries with data descriptors
  // are not supported": META-INF/container.xml is ignored and score.xml is
  // picked up by the fallback chain.
  const zip = buildZip(
    [
      { name: 'META-INF/container.xml', data: enc.encode(CONTAINER_XML), method: 0 },
      { name: 'score.xml', data: enc.encode(SCORE_XML), method: 8 },
    ],
    { descriptors: true, descriptorSignature: true },
  );
  const { xml, xmlName, wasMxl } = await extractXml(zip);
  assert.equal(wasMxl, true);
  assert.equal(xmlName, 'score.xml');
  assert.equal(xml, SCORE_XML);
});
