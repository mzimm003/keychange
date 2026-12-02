# rekey

Re-key sheet music. Give it MusicXML in one key, get MusicXML in another —
as a no-install web app with a visual preview, or as a CLI.

- **In:** `.musicxml` and `.mxl` (MuseScore's default export)
- **Out:** `.musicxml` / `.mxl` (mirrors the input) + side-by-side browser preview
- **Zero dependencies.** No `npm install`, no build step. Node ≥ 18 for the
  CLI; the web page is plain static files.
- **Private by design.** The web app runs entirely in your browser — the file
  never leaves your machine.

## Quick start

### Web app

```sh
node cli.js serve          # → http://localhost:8080
# or: node cli.js serve 9000
```

Drop a `.musicxml` or `.mxl` file onto the page, pick a target key (or a
semitone shift), click **Transpose**, check the side-by-side preview, and
download the result.

Once the re-keyed preview has rendered you can also **Download PNG** or
**Download PDF** (US Letter, one page per sheet, at 200 or 300 DPI) or
**Print** the re-keyed score. The quality choice applies to both image
exports. The export scale sets how large the music is drawn on the page
(and how it paginates); the preview zoom is on-screen only.

The score preview uses [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org/),
loaded from a CDN in your browser. If you're offline the preview shows a
notice, but transposing and downloading still work (the export buttons stay
disabled until the preview can render).

> The page uses ES modules, so it needs to be served over HTTP — `rekey serve`
> does that, or any static file server (`python3 -m http.server` in the repo
> root works too). For a permanent URL you can open from anywhere (e.g. your
> phone), see [Deploy to GitHub Pages](#deploy-to-github-pages).

### CLI

```sh
node cli.js examples/twinkle.musicxml --to "G major"
# Input:     examples/twinkle.musicxml
# Detected:  C major / A minor (no sharps or flats)
# Target:    G major  (1 sharp)
# Delta:     +7 semitones
# Wrote:     examples/twinkle.rekeyed.musicxml
```

```sh
node cli.js song.mxl --to "F major" -o song.fmaj.mxl   # .mxl in → .mxl out
node cli.js song.musicxml --shift -5                   # raw semitone shift
node cli.js song.musicxml --to "g minor" --from "C major"
node cli.js --list-keys                                # all targetable keys
```

`--from` is only needed when the file has no key signature (rekey assumes C
major in that case) or when you want to override the detected key.

## How the transposition works

Every note is treated as an actual pitch (a MIDI number) and shifted by one
constant:

```
newMidi = oldMidi + delta
```

That's a **rigid pitch shift**: melody contour, octave placement, and
intervals are preserved exactly. A monotonically rising line can never
"suddenly drop" after re-keying — the shift is the same for every note.

**Delta.** By default it's the raw signed difference between the target key's
tonic and the original key's tonic, with no wrap-around:

- C major → G major: `+7`
- G major → C major: `−7` (down a fifth — *not* wrapped to `+5`)

You can override it with an explicit semitone count (`--shift +7`), which also
makes room for transposing-instrument offsets later.

**Re-spelling.** After the shift, each note is re-spelled (note name +
accidental) to fit the new key signature, using a fewest-accidentals cost
function with conventional tie-breaks (e.g. in B♭ major, pitch class 3 is
spelled E♭, not D♯; the original note's accidental direction breaks remaining
ties). The key signature is rewritten to the target key, and `<accidental>`
elements are emitted only where the note differs from the new signature.
Re-spelling is cosmetic — it never changes a pitch.

**Untouched:** rhythm, dynamics, lyrics, tempo, ties, tuplets, rests, and
everything else in the file.

**Mid-piece key changes** (modulations) are handled: every `<key>` element is
shifted by the same delta, which is the musically correct default.

## Getting MusicXML out of MuseScore

1. **File → Export → MusicXML** (`.musicxml`), or
2. **File → Save As → MuseScore File** (`.mscz`) — but rekey wants the XML:
   use the MusicXML export.

MuseScore's "MusicXML (compressed)" export produces `.mxl`, which rekey reads
directly.

## Deploy to GitHub Pages

The web app is fully static, so any static host works — GitHub Pages is the
easiest free option: no computer to keep running, reachable from anywhere
(including your phone), and HTTPS out of the box.

1. Push this repo to GitHub (it contains only code and the example files —
   no music).
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from
   a branch**, branch `main`, folder `/ (root)`.
3. Open `https://<you>.github.io/<repo>/` — the root page redirects to the
   app in `web/`.

Your music still never leaves the device: the only network traffic is the
OpenSheetMusicDisplay CDN fetch for the preview (transposing and downloading
work without it).

## Using on your phone

Open the hosted URL in your phone's browser and tap the drop zone to pick a
file — no install needed.

- **Android:** Chrome. **iPhone:** Safari (every iOS browser, including
  "Chrome", runs on Safari's engine).
- **`.musicxml`** works on every modern phone. **`.mxl`** (zipped) needs the
  browser's `DecompressionStream` API — Safari 16.2+ (iOS 16.2+) or any
  modern Chrome/Firefox. On older Safari the page tells you to export
  `.musicxml` instead.
- For an app-like shortcut: **Add to Home Screen** (Android Chrome: menu →
  Add to home screen; iPhone Safari: Share → Add to Home Screen).

## CLI reference

```
rekey INPUT --to "KEY" [--from "KEY"] [--shift N] [-o OUTPUT]
rekey serve [PORT]
rekey --list-keys
```

| Option | Meaning |
| --- | --- |
| `--to KEY` | Target key: `G`, `g major`, `Bb`, `F#`, `g minor`, `G# min`, … |
| `--from KEY` | Override the detected original key |
| `--shift N` | Explicit semitone shift instead of `--to` (e.g. `+7`, `-2`) |
| `-o, --out FILE` | Output file (default: input name with `.rekeyed` inserted) |
| `-h, --help` | Usage |

Key names accept `#`/`b` accidentals, optional `major`/`minor` (default
major), and the Unicode ♯/♭. See `--list-keys` for the full table (28 keys,
including enharmonic spellings like G♭/F♯ major).

## Roadmap (not in v1)

1. **PDF input** — the big one. A separate PDF→MusicXML subproject (evaluating
   Audiveris, oemer, or commercial OCR). v1's pipeline is pure MusicXML in →
   MusicXML out, so any converter plugs straight in.
2. Key changes mid-piece with per-section target keys (v1 shifts every
   signature by the same delta).
3. Transposing instruments (B♭ trumpet, etc.) — `--shift` already covers the
   pitch side.
4. Chord symbol transposition.

## Development

```
src/xml.js       minimal XML 1.0 parser/serializer (zero deps)
src/theory.js    pitch classes, key signatures, re-spelling (pure)
src/parse.js     tree helpers + score validation
src/transpose.js rigid shift + re-spelling engine (rekey, detectKey)
src/zip.js       minimal ZIP read (stored+deflate, data descriptors, CRC-verified) / write (stored)
src/file.js      .mxl ↔ XML layer (Node: node:zlib, browser: DecompressionStream)
src/pdf.js       minimal PDF 1.4 writer for JPEG pages (zero deps, DOM-free)
src/index.js     public API
cli.js           CLI + static server (node:util, node:http)
web/             static web app (OSMD from CDN, optional) + PNG/PDF export & print
test/            node:test suite (unit + contour + round-trip + .mxl + zip + pdf)
```

The core (`src/`) is DOM-free and dependency-free: the same code runs in Node
and in the browser. Tests:

```sh
node --test test/*.test.js
```

Including a **contour regression test** (a strictly ascending line stays
strictly ascending for every shift −11…+11 and several target keys) and a
**round-trip test** (C → G → C reproduces the original sounding pitches).
