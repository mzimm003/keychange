#!/usr/bin/env node
// rekey — re-key MusicXML sheet music to a new key.
//
// Usage:
//   rekey INPUT --to "G major" [--from "C major"] [--shift +7] [-o OUTPUT]
//   rekey serve [PORT]
//   rekey --list-keys
//
// Input: .musicxml or .mxl (MuseScore's zipped format). Output mirrors the
// input format. The transposition is a rigid pitch shift: melody contour and
// octave structure are preserved exactly.

import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rekey, detectKey, parseKeyName, KEYS, extractXml, makeArchive } from './src/index.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function fail(msg) {
  console.error(`rekey: ${msg}`);
  process.exit(1);
}

function usage() {
  console.log(`rekey — re-key MusicXML sheet music to a new key

Usage:
  rekey INPUT --to "KEY" [--from "KEY"] [--shift N] [-o OUTPUT]
  rekey serve [PORT]
  rekey --list-keys

Options:
  --to KEY        target key (e.g. "G major", "Bb", "g minor"); see --list-keys
  --from KEY      override the detected original key
  --shift N       explicit semitone shift instead of --to (e.g. +7, -2)
  -o, --out FILE  output file (default: INPUT with ".rekeyed" inserted)
  -h, --help      show this help

Input: .musicxml or .mxl (MuseScore's zipped format). The output mirrors the
input format. Transposition is a rigid pitch shift — melody contour and octave
structure are preserved exactly; only the key signature and note spellings
change.`);
}

function sigLabel(fifths) {
  if (fifths === 0) return 'no sharps/flats';
  const n = Math.abs(fifths);
  return `${n} ${fifths > 0 ? 'sharp' : 'flat'}${n > 1 ? 's' : ''}`;
}

function listKeys() {
  for (const mode of ['major', 'minor']) {
    console.log(`\n${mode === 'major' ? 'Major' : 'Minor'}:`);
    for (const k of KEYS.filter((x) => x.mode === mode)) {
      console.log(`  ${k.name.padEnd(10)}  ${sigLabel(k.fifths)}`);
    }
  }
  console.log('');
}

function defaultOutput(input, wasMxl) {
  const ext = wasMxl ? '.mxl' : '.musicxml';
  const base = input.replace(/\.(musicxml|mxl)$/i, '');
  return `${base}.rekeyed${ext}`;
}

async function runTransposition(positionals, values) {
  const input = positionals[0];
  if (!existsSync(input)) fail(`input file not found: ${input}`);

  let toKey = null, fromKey = null, shift = null;
  if (values.to) {
    toKey = parseKeyName(values.to);
    if (!toKey) fail(`unknown key "${values.to}" (try --list-keys)`);
  }
  if (values.from) {
    fromKey = parseKeyName(values.from);
    if (!fromKey) fail(`unknown key "${values.from}" (try --list-keys)`);
  }
  if (values.shift !== undefined) {
    shift = Number(values.shift);
    if (!Number.isInteger(shift)) fail(`--shift must be an integer, got "${values.shift}"`);
  }
  if (!toKey && shift === null) fail('specify a target key with --to "KEY" or a semitone count with --shift N');
  if (toKey && shift !== null) fail('use either --to or --shift, not both');

  const buf = readFileSync(input);
  const { xml, xmlName, entries, wasMxl } = await extractXml(buf);
  const detected = detectKey(xml);
  const from = fromKey ?? (detected ? { name: detected.description } : { name: 'C major (assumed — no key signature)' });
  const fromPc = fromKey ? fromKey.pc : detected ? detected.pc : 0;
  const delta = shift ?? toKey.pc - fromPc;

  const outXml = rekey(xml, { toKey, fromKey, shift });
  const out = wasMxl ? makeArchive(outXml, { xmlName, entries }) : new TextEncoder().encode(outXml);
  const outPath = values.out ?? values.o ?? defaultOutput(input, wasMxl);
  writeFileSync(outPath, out);

  console.log(`Input:     ${input}${wasMxl ? ' (.mxl)' : ''}`);
  console.log(`Detected:  ${from.name}`);
  if (toKey) console.log(`Target:    ${toKey.name}  (${sigLabel(toKey.fifths)})`);
  console.log(`Delta:     ${delta > 0 ? '+' : ''}${delta} semitone${Math.abs(delta) === 1 ? '' : 's'}`);
  console.log(`Wrote:     ${outPath}`);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.musicxml': 'application/vnd.recordare.musicxml+xml',
  '.mxl': 'application/vnd.recordare.musicxml',
};

function serve(portArg) {
  const webRoot = path.join(ROOT, 'web');
  const srcRoot = path.join(ROOT, 'src');
  const port = Number(portArg) || 8080;

  // Map a URL path to a file. The web app lives in web/ but imports from
  // ../src, so /src/* resolves to the project's src/ directory. Returns null
  // for anything that escapes its root (path traversal).
  function resolve(p) {
    if (p === '/') p = '/index.html';
    let base, sub;
    if (p.startsWith('/src/')) {
      base = srcRoot;
      sub = p.slice('/src/'.length);
    } else {
      base = webRoot;
      sub = p.slice(1);
    }
    const file = path.normalize(path.join(base, sub));
    if (file !== base && !file.startsWith(base + path.sep)) return null;
    return file;
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    const file = resolve(decodeURIComponent(url.pathname));
    if (!file || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  server.listen(port, () => {
    console.log(`rekey web app:  http://localhost:${port}`);
    console.log('Drop a .musicxml or .mxl file onto the page. Ctrl+C to stop.');
  });
}

async function main() {
  // Join "--shift -5" into "--shift=-5" so negative semitone counts parse.
  const argv = [];
  for (let i = 0; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a === '--shift' && i + 1 < process.argv.length && /^-\d+$/.test(process.argv[i + 1])) {
      argv.push(`--shift=${process.argv[i + 1]}`);
      i++;
    } else {
      argv.push(a);
    }
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(2),
    allowPositionals: true,
    options: {
      to: { type: 'string' },
      from: { type: 'string' },
      shift: { type: 'string' },
      o: { type: 'string', short: 'o' },
      out: { type: 'string' },
      'list-keys': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) return usage();
  if (values['list-keys']) return listKeys();
  if (positionals[0] === 'serve') return serve(positionals[1]);
  if (positionals.length === 0) {
    usage();
    process.exit(1);
  }
  await runTransposition(positionals, values);
}

main().catch((e) => fail(e.message));
