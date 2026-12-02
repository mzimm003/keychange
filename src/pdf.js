// Minimal PDF 1.4 writer for JPEG pages — zero deps, DOM-free.
//
// buildJpegPdf produces a US Letter (612x792 pt) PDF with one page per input
// JPEG, each aspect-fit and centered on its page. The xref table is computed
// from the actual bytes, so every offset is exact. Used by the web app to
// export the re-keyed score; the core stays dependency-free.

const LETTER_W = 612;
const LETTER_H = 792;

// %PDF-1.4 header plus a binary comment (high-bit bytes) so viewers treat the
// file as binary.
const HEADER = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, // %PDF-1.4\n
  0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a, // %<binary>\n
]);

function u8(str) {
  return new TextEncoder().encode(str);
}

// Round to 2 decimals to keep content streams short and avoid float noise.
function fmt(v) {
  return String(Math.round(v * 100) / 100);
}

export function buildJpegPdf(pages) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('buildJpegPdf: pages must be a non-empty array');
  }
  for (const p of pages) {
    if (!(p && p.jpeg instanceof Uint8Array) || p.jpeg.length === 0) {
      throw new Error('buildJpegPdf: each page needs a non-empty jpeg Uint8Array');
    }
    if (!Number.isInteger(p.width) || !Number.isInteger(p.height) || p.width <= 0 || p.height <= 0) {
      throw new Error('buildJpegPdf: each page needs positive integer width/height');
    }
  }

  const n = pages.length;
  // Object layout:
  //   1            catalog
  //   2            pages
  //   3 .. 3+n-1   page objects
  //   3+n .. 3+2n-1 content streams
  //   3+2n .. 3+3n-1 image XObjects
  const firstPageObj = 3;
  const firstContentObj = 3 + n;
  const firstImageObj = 3 + 2 * n;
  const total = 2 + 3 * n; // highest object number (images end at 3+3n-1)
  const entryCount = total + 1; // xref entries (incl. free object 0)

  const offsets = new Array(total + 1); // 1-based; offsets[0] unused
  const parts = [];
  let pos = 0;
  const push = (bytes) => { parts.push(bytes); pos += bytes.length; };
  const pushStr = (s) => push(u8(s));

  push(HEADER);

  // 1: catalog
  offsets[1] = pos;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: pages
  const kids = pages.map((_, i) => `${firstPageObj + i} 0 R`).join(' ');
  offsets[2] = pos;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

  for (let i = 0; i < n; i++) {
    const pageObj = firstPageObj + i;
    const contentObj = firstContentObj + i;
    const imgObj = firstImageObj + i;
    const page = pages[i];

    // Aspect-fit the image (width x height px) onto the Letter page and
    // center it. The cm matrix scales the unit image to dw x dh at (x, y).
    const scale = Math.min(LETTER_W / page.width, LETTER_H / page.height);
    const dw = page.width * scale;
    const dh = page.height * scale;
    const x = (LETTER_W - dw) / 2;
    const y = (LETTER_H - dh) / 2;
    const content = `q ${fmt(dw)} 0 0 ${fmt(dh)} ${fmt(x)} ${fmt(y)} cm /Im${i + 1} Do Q`;
    const contentBytes = u8(content);

    // Page object
    offsets[pageObj] = pos;
    pushStr(
      `${pageObj} 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LETTER_W} ${LETTER_H}] ` +
      `/Resources << /ProcSet [/PDF /ImageC] /XObject << /Im${i + 1} ${imgObj} 0 R >> >> ` +
      `/Contents ${contentObj} 0 R >>\nendobj\n`
    );

    // Content stream
    offsets[contentObj] = pos;
    pushStr(`${contentObj} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    push(contentBytes);
    pushStr('\nendstream\nendobj\n');

    // Image XObject (the JPEG bytes, embedded opaquely)
    offsets[imgObj] = pos;
    pushStr(
      `${imgObj} 0 obj\n` +
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`
    );
    push(page.jpeg);
    pushStr('\nendstream\nendobj\n');
  }

  // xref table — offsets recorded above are exact byte positions.
  const xrefPos = pos;
  let xref = `xref\n0 ${entryCount}\n`;
  xref += '0000000000 65535 f \n';
  for (let i = 1; i <= total; i++) {
    xref += offsets[i].toString().padStart(10, '0') + ' 00000 n \n';
  }
  pushStr(xref);
  pushStr(`trailer\n<< /Size ${entryCount} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  // Concatenate all parts into one buffer.
  const out = new Uint8Array(pos);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
