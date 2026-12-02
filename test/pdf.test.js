import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildJpegPdf } from '../src/pdf.js';

// Hardcoded synthetic baseline JPEG (SOI, SOF0 for 1x1 @ 8 bpc, SOS, a couple
// of payload bytes, EOI). buildJpegPdf embeds it opaquely; the assertions
// below verify the PDF structure around it, not JPEG decodability.
const JPEG = new Uint8Array([
  0xff, 0xd8, // SOI
  0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, // SOF0
  0xff, 0xda, 0x00, 0x04, 0x01, 0x00, // SOS
  0x12, 0x34, 0x56, 0x78, // payload
  0xff, 0xd9, // EOI
]);

// buildJpegPdf returns a Uint8Array; view it as a latin1 string so byte
// offsets map 1:1 to string indices (all structural checks are on ASCII).
function asText(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return s;
}

// Parse the xref table at `xrefOffset` and verify every in-use entry's offset
// points at the exact "N 0 obj" bytes. Returns the entry count.
function verifyXref(text, xrefOffset) {
  assert.ok(text.startsWith('xref\n', xrefOffset), 'startxref must point at "xref"');
  let p = xrefOffset + 5; // after "xref\n"
  const nl = text.indexOf('\n', p);
  const [subStart, countStr] = text.slice(p, nl).split(' ');
  assert.equal(subStart, '0', 'xref subsection starts at object 0');
  const count = Number(countStr);
  assert.ok(Number.isInteger(count) && count >= 2, 'xref entry count');
  p = nl + 1; // first entry
  for (let i = 0; i < count; i++) {
    const entry = text.slice(p, p + 20);
    assert.equal(entry.length, 20, `entry ${i} is 20 bytes`);
    assert.ok(
      entry.slice(18) === ' \n' || entry.slice(18) === '\r\n',
      `entry ${i} ends with a 2-char EOL`
    );
    const offset = Number(entry.slice(0, 10));
    const type = entry[17];
    if (i === 0) {
      assert.equal(type, 'f', 'object 0 is the free object');
      assert.equal(offset, 0, 'object 0 offset is 0');
    } else {
      assert.equal(type, 'n', `object ${i} is in use`);
      const expect = `${i} 0 obj`;
      assert.ok(
        text.startsWith(expect, offset),
        `object ${i}: xref offset ${offset} must point at "${expect}", found ${JSON.stringify(text.slice(offset, offset + 12))}`
      );
    }
    p += 20;
  }
  return count;
}

test('buildJpegPdf: header, DCTDecode, xref offsets, trailer, startxref', () => {
  const pages = [
    { jpeg: JPEG, width: 1275, height: 1650 },
    { jpeg: JPEG, width: 1275, height: 1650 },
  ];
  const pdf = buildJpegPdf(pages);
  const text = asText(pdf);

  assert.ok(text.startsWith('%PDF-'), 'starts with %PDF-');
  assert.ok(text.startsWith('%PDF-1.4'), 'PDF 1.4');
  assert.ok(text.includes('/DCTDecode'), 'uses /DCTDecode for JPEGs');
  assert.equal((text.match(/\/DCTDecode/g) || []).length, 2, 'one XObject per page');

  // startxref points at the xref table; verify every offset from there.
  const m = text.match(/startxref\s+(\d+)\s*%%EOF/);
  assert.ok(m, 'has "startxref <offset> %%EOF" at the end');
  const count = verifyXref(text, Number(m[1]));

  // Trailer.
  const size = Number(text.match(/\/Size\s+(\d+)/)[1]);
  assert.equal(size, count, '/Size equals the xref entry count');
  assert.ok(text.includes('/Root 1 0 R'), 'trailer /Root points at the catalog');
  assert.ok(text.trimEnd().endsWith('%%EOF'), 'ends with %%EOF');

  // The JPEG bytes are embedded intact in the first image XObject.
  const imgIdx = text.indexOf('7 0 obj');
  const streamStart = text.indexOf('stream\n', imgIdx) + 'stream\n'.length;
  assert.equal(text.slice(streamStart, streamStart + JPEG.length), asText(JPEG), 'JPEG bytes embedded verbatim');
});

test('buildJpegPdf: single page, dimensions, and aspect-fit centering', () => {
  const pdf = buildJpegPdf([{ jpeg: JPEG, width: 1700, height: 2500 }]);
  const text = asText(pdf);
  assert.ok(text.includes('/Count 1'), 'one page');
  assert.ok(text.includes('/Width 1700 /Height 2500'), 'image dimensions recorded');
  assert.ok(text.includes('/MediaBox [0 0 612 792]'), 'Letter page box');
  assert.ok(text.includes('/ColorSpace /DeviceRGB'), 'DeviceRGB');
  assert.ok(text.includes('/BitsPerComponent 8'), '8 bpc');

  // Aspect-fit: a 1700x2500 image on a 612x792 page is height-limited
  // (792/2500 < 612/1700), so it is drawn 538.56x792, centered at x=36.72, y=0.
  assert.ok(
    text.includes('q 538.56 0 0 792 36.72 0 cm /Im1 Do Q'),
    'aspect-fit centered content stream'
  );
});

test('buildJpegPdf: multi-page count and per-page content streams', () => {
  const pages = [0, 1, 2].map(() => ({ jpeg: JPEG, width: 1275, height: 1650 }));
  const pdf = buildJpegPdf(pages);
  const text = asText(pdf);
  assert.ok(text.includes('/Count 3'), 'three pages');
  assert.equal((text.match(/\/DCTDecode/g) || []).length, 3, 'three image XObjects');
  assert.ok(text.includes('/Kids [3 0 R 4 0 R 5 0 R]'), 'page tree lists all three pages');
  // Each page references its own image (/Im1, /Im2, /Im3).
  for (const im of ['/Im1', '/Im2', '/Im3']) assert.ok(text.includes(im), `has ${im}`);
  // Verify the xref for the whole (larger) document too: objects 1..11 plus
  // the free entry 0 = 12 entries.
  const m = text.match(/startxref\s+(\d+)\s*%%EOF/);
  const count = verifyXref(text, Number(m[1]));
  assert.equal(count, 12, '3 pages -> 11 objects + free entry = 12 xref entries');
});

test('buildJpegPdf: rejects empty or malformed input', () => {
  assert.throws(() => buildJpegPdf([]), /non-empty/);
  assert.throws(() => buildJpegPdf([{ jpeg: new Uint8Array(0), width: 1, height: 1 }]), /non-empty jpeg/);
  assert.throws(() => buildJpegPdf([{ jpeg: JPEG, width: 0, height: 10 }]), /positive integer/);
  assert.throws(() => buildJpegPdf([{ jpeg: JPEG, width: 1.5, height: 10 }]), /positive integer/);
});
