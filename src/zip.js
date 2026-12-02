// Minimal ZIP reader/writer for .mxl (zipped MusicXML) files.
//
// Reading: supports stored (0) and deflate (8) entries, scanning local file
// headers sequentially, including entries written with data descriptors
// (bit 3 of the general-purpose flags — the CRC and sizes live in a block
// after the data instead of the local header; many real-world .mxl files
// use this). Entry data is CRC-verified. Writing: entries are stored
// uncompressed, which is a valid zip that every MusicXML reader accepts.
//
// Inflate backend: node:zlib under Node, DecompressionStream in browsers.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function inflateRaw(data, expectedSize) {
  if (typeof process !== 'undefined' && process.versions?.node) {
    const zlib = await import('node:zlib');
    return new Uint8Array(zlib.inflateRawSync(Buffer.from(data)));
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'This browser cannot open .mxl (zipped) files: it lacks the ' +
        'DecompressionStream API (needs Safari 16.2+ / iOS 16.2+, or any ' +
        'modern Chrome/Firefox). Export the score as .musicxml (unzipped) instead.'
    );
  }
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  if (expectedSize !== undefined && out.length !== expectedSize) {
    throw new Error('Zip entry size mismatch after inflate');
  }
  return out;
}

// Locate a data descriptor (bit 3 set: the local header's CRC/size fields are
// zero and the real values follow the entry data). Two variants exist in the
// wild: with the 0x08074b50 signature (Java, Info-ZIP) and without (some
// streaming writers). Both are found by scanning for the next structure and
// requiring the descriptor's compressed-size field to exactly match the
// distance from the data start — random deflate bytes will not pass.
// Returns { crc, csize, usize, descLen }; descLen is the descriptor's byte
// length (12, or 16 with the signature prefix).
function findDataDescriptor(bytes, dv, dataStart) {
  // Variant 1: descriptor prefixed with its signature.
  for (let s = dataStart; s + 16 <= bytes.length; s++) {
    if (
      bytes[s] === 0x50 && bytes[s + 1] === 0x4b &&
      bytes[s + 2] === 0x07 && bytes[s + 3] === 0x08
    ) {
      const csize = dv.getUint32(s + 8, true);
      if (csize === s - dataStart) {
        return {
          crc: dv.getUint32(s + 4, true),
          csize,
          usize: dv.getUint32(s + 12, true),
          descLen: 16,
        };
      }
    }
  }
  // Variant 2: no signature — the descriptor's 12 bytes sit directly before
  // the next structure (local header, central directory, or end of archive).
  for (let p = dataStart + 12; p + 4 <= bytes.length; p++) {
    if (bytes[p] !== 0x50 || bytes[p + 1] !== 0x4b) continue;
    const b2 = bytes[p + 2];
    const b3 = bytes[p + 3];
    const isNext =
      (b2 === 0x03 && b3 === 0x04) || // local file header
      (b2 === 0x01 && b3 === 0x02) || // central directory file header
      (b2 === 0x05 && b3 === 0x06);   // end of central directory
    if (!isNext) continue;
    const csize = dv.getUint32(p - 8, true);
    if (csize === p - 12 - dataStart) {
      return {
        crc: dv.getUint32(p - 12, true),
        csize,
        usize: dv.getUint32(p - 4, true),
        descLen: 12,
      };
    }
  }
  throw new Error('Corrupt zip: could not locate the data descriptor');
}

export async function readZip(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = {};
  let off = 0;
  while (off + 30 <= bytes.length) {
    const sig = dv.getUint32(off, true);
    if (sig === 0x02014b50) break; // central directory: done
    if (sig !== 0x04034b50) throw new Error(`Corrupt zip: bad signature at offset ${off}`);
    const flags = dv.getUint16(off + 6, true);
    const method = dv.getUint16(off + 8, true);
    const fnlen = dv.getUint16(off + 26, true);
    const exlen = dv.getUint16(off + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(off + 30, off + 30 + fnlen));
    const dataStart = off + 30 + fnlen + exlen;
    let crc, csize, usize, next;
    if (flags & 0x08) {
      // Data descriptor: the local header's CRC/size fields are zero and the
      // real values follow the data.
      const dd = findDataDescriptor(bytes, dv, dataStart);
      crc = dd.crc;
      csize = dd.csize;
      usize = dd.usize;
      next = dataStart + csize + dd.descLen;
    } else {
      crc = dv.getUint32(off + 14, true);
      csize = dv.getUint32(off + 18, true);
      usize = dv.getUint32(off + 22, true);
      next = dataStart + csize;
    }
    if (dataStart + csize > bytes.length) throw new Error('Corrupt zip: truncated entry data');
    let data;
    if (method === 0) {
      data = bytes.slice(dataStart, dataStart + csize);
    } else if (method === 8) {
      data = await inflateRaw(bytes.subarray(dataStart, dataStart + csize), usize);
    } else {
      throw new Error(`Unsupported zip compression method: ${method}`);
    }
    if (crc32(data) !== crc) throw new Error(`Corrupt zip: CRC mismatch for ${name}`);
    entries[name] = data;
    off = next;
  }
  if (Object.keys(entries).length === 0) throw new Error('Not a zip archive');
  return entries;
}

export function writeZip(entries) {
  const names = Object.keys(entries);
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const name of names) {
    const data = entries[name];
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true); // version needed
    lh.setUint16(8, 0, true); // method: stored
    lh.setUint16(12, 0x0021, true); // date: 1980-01-01
    lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, data.length, true);
    lh.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(lh.buffer), nameBytes, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(14, 0x0021, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdOffset = offset;
  let cdSize = 0;
  for (const c of central) cdSize += c.length;
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, names.length, true);
  eocd.setUint16(10, names.length, true);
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
