# Re-key — Plan

Portable JavaScript tool: reads MusicXML sheet music, re-keys it to a new key,
produces MusicXML in the new key. Usable as a no-install web app (with visual
preview) and as a CLI.

## Transposition model (the core)

- Each note is an actual pitch (MIDI number). Transposition is a **rigid
  shift**: `newMidi = oldMidi + delta`. Contour and octave structure are
  provably preserved — a monotonically rising melody can never suddenly drop.
- **Delta:**
  - Default (no mod): `targetPc − originalPc`, raw signed (−11…+11).
    G→C is −7 (down a fifth), *not* wrapped to +5 (up a fourth).
  - Override: explicit semitone count (`--shift +7`), which subsumes
    interval names and (later) transposing-instrument offsets.
- Mod-12 is used **only** to read the pitch class for re-spelling (note name +
  accidental chosen to fit the new key signature, fewest-accidentals cost
  function). Re-spelling is cosmetic — it never changes the pitch.
- Key signature rewritten to the target key; `<accidental>` emitted only when
  it differs from the new signature.

## v1 scope

- **In:** `.musicxml` + `.mxl` (MuseScore's default export)
- **Out:** `.musicxml` / `.mxl` (mirrors input) + side-by-side browser
  preview (OpenSheetMusicDisplay)
- **Interfaces:** static web page (drag & drop, no server required, no build
  step, music never leaves the machine) + Node CLI (incl. `rekey serve` to
  host the web page)
- **CLI:** `rekey song.musicxml --to "G major" [--from "C major"]
  [--shift +7] [-o out.musicxml]`
- **Edge cases:** multiple instruments with different keys, notes with no
  explicit accidental (inherited from the current key signature), enharmonic
  spellings (F# vs Gb chosen by cost + original accidental direction),
  `.mxl` zipping, no key signature (assume C major, overridable),
  modulating pieces (every key signature shifts by the same delta)
- **Untouched:** rhythm, dynamics, lyrics, tempo, ties, tuplets, rests

## Architecture

```
src/xml.js         minimal XML 1.0 parser/serializer (well-formed input)
src/theory.js      pitch classes, key signatures, intervals, re-spelling (pure)
src/parse.js       tree helpers + score validation
src/transpose.js   rigid shift + re-spelling engine (rekey, detectKey)
src/zip.js         minimal ZIP read (stored+deflate) / write (stored)
src/file.js        .mxl ↔ XML layer (Node: node:zlib, browser: DecompressionStream)
src/index.js       public API
cli.js             CLI (node:util parseArgs, node:http serve)
web/index.html     drag & drop + preview (OSMD from CDN, optional)
```

**Zero runtime dependencies.** Node stdlib only; the web page is static and
degrades gracefully offline (transpose + download still work; preview needs
the OSMD CDN).

## Testing

- `node:test` + `node:assert` (no framework).
- Unit tests on `theory.js` (re-spelling, key detection, delta computation
  incl. the no-mod default) and `xml.js` / `zip.js` round-trips.
- **Contour test:** for a monotonically non-decreasing input, assert the
  output is also monotonically non-decreasing.
- Integration tests on hand-crafted fixtures; round-trip C→G→C = identity.

## Roadmap (out of v1)

1. **PDF input** — must-have down the road; separate PDF→MusicXML subproject
   (evaluate Audiveris, oemer, or commercial OCR later). v1's XML pipeline is
   designed so any converter plugs straight in.
2. Key changes mid-piece with per-section target keys (v1 shifts every
   signature by the same delta, which is the musically correct default).
3. Transposing instruments (B♭ trumpet, etc.).
4. Chord symbol transposition.
5. Direct PDF/PNG output. — **Done** (web app: PNG/PDF export at 200/300 DPI + print; `src/pdf.js`)

## Milestones

1. Core library + unit tests (incl. contour test)
2. CLI
3. Web app with preview
4. Polish: error messages, README (incl. "getting MusicXML out of MuseScore")
