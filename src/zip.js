// Minimal ZIP reader/writer for .mxl (zipped MusicXML) files.
//
// Reading: supports stored (0) and deflate (8) entries, scanning local file
// headers sequentially. Writing: entries are stored uncompressed, which is
// a valid zip that every MusicXML reader accepts.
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
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  if (expectedSize !== undefined && out.length !== expectedSize) {
    throw new Error('Zip entry size mismatch after inflate');
  }
  return out;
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
    const csize = dv.getUint32(off + 18, true);
    const usize = dv.getUint32(off + 22, true);
    const fnlen = dv.getUint16(off + 26, true);
    const exlen = dv.getUint16(off + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(off + 30, off + 30 + fnlen));
    const dataStart = off + 30 + fnlen + exlen;
    if (flags & 0x08) throw new Error('Zip entries with data descriptors are not supported');
    if (dataStart + csize > bytes.length) throw new Error('Corrupt zip: truncated entry data');
    let data;
    if (method === 0) {
      data = bytes.slice(dataStart, dataStart + csize);
    } else if (method === 8) {
      data = await inflateRaw(bytes.subarray(dataStart, dataStart + csize), usize);
    } else {
      throw new Error(`Unsupported zip compression method: ${method}`);
    }
    entries[name] = data;
    off = dataStart + csize;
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
