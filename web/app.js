// rekey web app — runs entirely in the browser.
//
// The core (../src) is dependency-free and DOM-free, so it runs unchanged in
// the browser. .mxl decompression uses the standard DecompressionStream API.
// The score preview uses OpenSheetMusicDisplay, loaded from a CDN on demand;
// if it can't load (offline), transpose + download still work.

import { rekey, detectKey, parseKeyName, KEYS, extractXml, makeArchive, buildJpegPdf } from '../src/index.js';

const $ = (id) => document.getElementById(id);

const drop = $('drop');
const fileInput = $('file');
const fileInfo = $('fileinfo');
const srcMeta = $('srcmeta');
const toKeySel = $('toKey');
const shiftInput = $('shift');
const goBtn = $('go');
const statusEl = $('status');
const results = $('results');
const resMeta = $('resmeta');
const svgOriginal = $('svgOriginal');
const svgResult = $('svgResult');
const downloadBtn = $('download');
const resetBtn = $('reset');
const zoomSel = $('zoom');
const scaleSel = $('scale');
const qualitySel = $('quality');
const pngBtn = $('png');
const pdfBtn = $('pdf');
const printBtn = $('print');
const exportHint = $('exportHint');

// Current loaded file state.
let state = {
  name: null,
  buf: null,
  xml: null,
  xmlName: null,
  entries: null,
  wasMxl: false,
  outXml: null,
  outBytes: null,
  outName: null,
};

// ---- key dropdown ----
for (const k of KEYS) {
  const opt = document.createElement('option');
  opt.value = k.name;
  opt.textContent = k.name;
  toKeySel.add(opt);
}

// ---- file loading ----
drop.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) loadFile(fileInput.files[0]);
});
for (const ev of ['dragover', 'dragenter']) {
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
}
for (const ev of ['dragleave', 'drop']) {
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.remove('over');
  });
}
drop.addEventListener('drop', (e) => {
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) loadFile(f);
});

async function loadFile(file) {
  setStatus('');
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const { xml, xmlName, entries, wasMxl } = await extractXml(buf);
    state = { name: file.name, buf, xml, xmlName, entries, wasMxl, outXml: null, outBytes: null, outName: null };

    const detected = detectKey(xml);
    const noteCount = (xml.match(/<note>/g) || []).length;
    srcMeta.innerHTML =
      `<span>File <b>${escapeHtml(file.name)}</b></span>` +
      `<span>Detected key <b>${detected ? escapeHtml(detected.description) : 'none (assuming C major)'}</b></span>` +
      `<span>Notes <b>${noteCount}</b></span>` +
      (wasMxl ? '<span class="pill">.mxl (zipped)</span>' : '');

    fileInfo.style.display = 'block';
    // Show the previews as soon as the file loads: the original must render
    // into a visible container (a hidden one has offsetWidth 0, which breaks
    // OSMD's layout), and the re-keyed panel waits with a placeholder.
    results.style.display = 'block';
    results.classList.add('pending');
    resMeta.innerHTML = '';
    svgOriginal.innerHTML = '';
    resultPlaceholder();
    exportPreviewPending();
    renderOsmd(svgOriginal, xml, state.name).catch((e) => previewUnavailable(svgOriginal, e));
  } catch (e) {
    setStatus(`Could not read ${escapeHtml(file.name)}: ${escapeHtml(e.message)}`, true);
  }
}

// ---- transposition ----
goBtn.addEventListener('click', async () => {
  if (!state.xml) return;
  const keyName = toKeySel.value;
  const shiftRaw = shiftInput.value.trim();

  let options;
  if (keyName) {
    const toKey = parseKeyName(keyName);
    if (!toKey) return setStatus(`Unknown key "${keyName}".`, true);
    if (shiftRaw !== '') return setStatus('Pick a target key OR a semitone shift, not both.', true);
    options = { toKey };
  } else if (shiftRaw !== '') {
    const shift = Number(shiftRaw);
    if (!Number.isInteger(shift)) return setStatus('Semitone shift must be a whole number.', true);
    options = { shift };
  } else {
    return setStatus('Choose a target key or enter a semitone shift.', true);
  }

  goBtn.disabled = true;
  setStatus('Transposing…');
  try {
    const outXml = rekey(state.xml, options);
    const wasMxl = state.wasMxl;
    const outBytes = wasMxl
      ? makeArchive(outXml, { xmlName: state.xmlName, entries: state.entries })
      : new TextEncoder().encode(outXml);
    state.outXml = outXml;
    state.outBytes = outBytes;
    state.outName = state.name.replace(/\.(musicxml|mxl)$/i, '') + (wasMxl ? '.rekeyed.mxl' : '.rekeyed.musicxml');

    const detected = detectKey(state.xml);
    const fromPc = detected ? detected.pc : 0;
    const toKey = options.toKey;
    const delta = options.shift ?? toKey.pc - fromPc;
    const targetName = toKey ? toKey.name : `shift ${delta > 0 ? '+' : ''}${delta}`;
    resMeta.innerHTML =
      `<span>From <b>${detected ? escapeHtml(detected.description) : 'C major (assumed)'}</b></span>` +
      `<span>To <b>${escapeHtml(targetName)}</b></span>` +
      `<span>Delta <b>${delta > 0 ? '+' : ''}${delta} st</b></span>`;

    results.classList.remove('pending');
    exportPreviewPending();
    setStatus('Done — download when you are happy with it.', false, true);
    renderOsmd(svgResult, outXml, state.name)
      .then((ok) => { if (ok) exportPreviewSucceeded(); })
      .catch((e) => { previewUnavailable(svgResult, e); exportPreviewFailed(); });
  } catch (e) {
    setStatus(`Transposition failed: ${escapeHtml(e.message)}`, true);
  } finally {
    goBtn.disabled = false;
  }
});

// ---- download ----
downloadBtn.addEventListener('click', () => {
  if (!state.outBytes) return;
  const mime = state.wasMxl
    ? 'application/vnd.recordare.musicxml'
    : 'application/vnd.recordare.musicxml+xml';
  const blob = new Blob([state.outBytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = state.outName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
});

resetBtn.addEventListener('click', () => {
  state = { name: null, buf: null, xml: null, xmlName: null, entries: null, wasMxl: false, outXml: null, outBytes: null, outName: null };
  fileInput.value = '';
  fileInfo.style.display = 'none';
  results.style.display = 'none';
  results.classList.remove('pending');
  svgOriginal.innerHTML = '';
  svgResult.innerHTML = '';
  toKeySel.value = '';
  shiftInput.value = '';
  exportPreviewPending();
  setStatus('');
});

zoomSel.addEventListener('change', () => {
  if (state.xml) renderOsmd(svgOriginal, state.xml, state.name).catch((e) => previewUnavailable(svgOriginal, e));
  if (state.outXml) {
    exportPreviewPending();
    renderOsmd(svgResult, state.outXml, state.name)
      .then((ok) => { if (ok) exportPreviewSucceeded(); })
      .catch((e) => { previewUnavailable(svgResult, e); exportPreviewFailed(); });
  }
});

function setStatus(msg, isErr = false, isOk = false) {
  statusEl.textContent = msg;
  statusEl.className = isErr ? 'err' : isOk ? 'ok' : '';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// ---- OpenSheetMusicDisplay (best-effort, from CDN) ----
const OSMD_URL = 'https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.6.0/build/opensheetmusicdisplay.min.js';
let osmdPromise = null;
function loadOSMD() {
  if (osmdPromise) return osmdPromise;
  osmdPromise = new Promise((resolve, reject) => {
    if (window.opensheetmusicdisplay) return resolve(window.opensheetmusicdisplay);
    const s = document.createElement('script');
    s.src = OSMD_URL;
    s.onload = () => (window.opensheetmusicdisplay ? resolve(window.opensheetmusicdisplay) : reject(new Error('OSMD global missing')));
    s.onerror = () => {
      osmdPromise = null;
      reject(new Error('could not load OpenSheetMusicDisplay (offline?)'));
    };
    document.head.appendChild(s);
  });
  return osmdPromise;
}

// Guards against a stale render (e.g. a quick zoom change) appending a second
// <svg> to a container that a newer render already owns.
const renderSeq = new Map();

async function renderOsmd(container, xml, title) {
  const lib = await loadOSMD();
  const seq = (renderSeq.get(container) ?? 0) + 1;
  renderSeq.set(container, seq);
  container.innerHTML = '';
  const C = lib.OpenSheetMusicDisplay ?? lib.default?.OpenSheetMusicDisplay;
  if (!C) throw new Error('OpenSheetMusicDisplay class not found');
  // OSMD 1.6.0 API: the container is an HTML element (OSMD appends its own
  // <svg>), load() takes the XML string, render() is synchronous.
  // (draw() is the v2 API — it does not exist in 1.x.)
  const osmd = new C(container);
  await osmd.load(xml, title);
  if (renderSeq.get(container) !== seq) return false; // superseded — a newer render owns the container
  osmd.zoom = Number(zoomSel.value) || 0.5; // load() resets zoom to 1.0, so set it after load; render() reads it
  osmd.render();
  return true;
}

function resultPlaceholder() {
  svgResult.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'placeholder';
  div.textContent = 'Transpose to see the re-keyed score here.';
  svgResult.appendChild(div);
}

function previewUnavailable(container, e) {
  container.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'placeholder';
  div.textContent = `Preview unavailable (${e.message}). Transpose and download still work.`;
  container.appendChild(div);
}

// ---- PNG / PDF export + print (offscreen Letter render) ----
//
// The preview SVGs are CSS-scaled and use OSMD's "Endless" page format (one
// tall SVG), so they are not faithful Letter pages. Export re-renders the
// re-keyed XML offscreen with OSMD's Letter page format: a 1275px-wide
// (Letter @ 150 DPI) hidden container paginated into one SVG per Letter page,
// then rasterizes each page at the chosen DPI. The container must stay laid
// out (not display:none) — OSMD reads container.offsetWidth while rendering.
const EXPORT_WIDTH = 1275; // Letter width at 150 DPI
let exportContainer = null;

// A fresh container per export: OSMD 1.6.0 has no erase(), so removing the
// div (and letting the instance be GC'd) is the cleanup. autoResize:false
// means no window resize listener is attached to leak.
function makeExportContainer() {
  removeExportContainer();
  exportContainer = document.createElement('div');
  exportContainer.className = 'export-canvas';
  document.body.appendChild(exportContainer);
  return exportContainer;
}

function removeExportContainer() {
  if (exportContainer) {
    exportContainer.remove();
    exportContainer = null;
  }
}

// Render the re-keyed XML into Letter pages offscreen; returns the page <svg>
// elements (one per page). The caller is responsible for removing the
// container (removeExportContainer) once it no longer needs the SVGs.
async function renderForExport(xml, title) {
  const lib = await loadOSMD();
  const C = lib.OpenSheetMusicDisplay ?? lib.default?.OpenSheetMusicDisplay;
  if (!C) throw new Error('OpenSheetMusicDisplay class not found');
  const container = makeExportContainer();
  // Letter_P paginates into Letter pages; the 1275px container width drives
  // the page size (Letter @ 150 DPI). The export Scale select drives how
  // large the music is drawn (and thus how it paginates); the preview zoom
  // is on-screen only and no longer affects the export.
  const osmd = new C(container, { pageFormat: 'Letter_P', autoResize: false });
  await osmd.load(xml, title);
  osmd.zoom = Number(scaleSel.value) / 100 || 1; // load() resets zoom; set after load
  osmd.render();
  const svgs = Array.from(container.querySelectorAll('svg'));
  if (svgs.length === 0) throw new Error('no pages rendered for export');
  return svgs;
}

// Rasterize one page SVG to a Blob at the given DPI (scale = DPI/150, since
// the page SVG is Letter @ 150 DPI). The canvas is filled white first so the
// page background is opaque. Returns { blob, width, height }.
function rasterizeSvg(svg, dpi, type, quality) {
  return new Promise((resolve, reject) => {
    const baseW = Number(svg.getAttribute('width')) || EXPORT_WIDTH;
    const baseH = Number(svg.getAttribute('height')) || Math.round((baseW * 792) / 612);
    const scale = dpi / 150;
    const w = Math.round(baseW * scale);
    const h = Math.round(baseH * scale);
    const svgText = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((b) => {
          URL.revokeObjectURL(url);
          if (b) resolve({ blob: b, width: w, height: h });
          else reject(new Error('canvas.toBlob returned null'));
        }, type, quality);
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('could not rasterize a page (SVG-to-image failed)'));
    };
    img.src = url;
  });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function baseName() {
  return state.name.replace(/\.(musicxml|mxl)$/i, '');
}

async function exportAs(dpi, type, quality) {
  const svgs = await renderForExport(state.outXml, state.name);
  const pages = [];
  try {
    for (const svg of svgs) pages.push(await rasterizeSvg(svg, dpi, type, quality));
  } finally {
    removeExportContainer();
  }
  return pages;
}

// ---- export button state ----
// The three export buttons are enabled only once the re-keyed preview has
// rendered successfully (which also proves OSMD loaded). If the preview fails
// (e.g. the CDN is unreachable) they stay disabled and a hint is shown.
let rekeyedReady = false;
let previewFailed = false;
let exportBusy = false;

function updateExportButtons() {
  const disabled = !rekeyedReady || exportBusy;
  for (const b of [pngBtn, pdfBtn, printBtn]) b.disabled = disabled;
  exportHint.style.display = previewFailed ? 'inline' : 'none';
}

function exportPreviewPending() {
  rekeyedReady = false;
  previewFailed = false;
  updateExportButtons();
}

function exportPreviewSucceeded() {
  rekeyedReady = true;
  previewFailed = false;
  updateExportButtons();
}

function exportPreviewFailed() {
  rekeyedReady = false;
  previewFailed = true;
  updateExportButtons();
}

// ---- Download PNG ----
pngBtn.addEventListener('click', async () => {
  if (pngBtn.disabled || exportBusy) return;
  const dpi = Number(qualitySel.value) || 300;
  exportBusy = true;
  updateExportButtons();
  setStatus('Rendering PNG…');
  try {
    const pages = await exportAs(dpi, 'image/png');
    const base = baseName();
    if (pages.length === 1) {
      downloadBlob(pages[0].blob, `${base}.rekeyed.png`);
    } else {
      pages.forEach((p, i) => downloadBlob(p.blob, `${base}.rekeyed-page-${i + 1}.png`));
    }
    setStatus(`Exported ${pages.length} page${pages.length > 1 ? 's' : ''} as PNG (${dpi} DPI).`, false, true);
  } catch (e) {
    setStatus(`PNG export failed: ${escapeHtml(e.message)}`, true);
  } finally {
    exportBusy = false;
    updateExportButtons();
  }
});

// ---- Download PDF ----
pdfBtn.addEventListener('click', async () => {
  if (pdfBtn.disabled || exportBusy) return;
  const dpi = Number(qualitySel.value) || 300;
  exportBusy = true;
  updateExportButtons();
  setStatus('Rendering PDF…');
  try {
    const pages = await exportAs(dpi, 'image/jpeg', 0.92);
    const jpegPages = [];
    for (const p of pages) {
      jpegPages.push({ jpeg: new Uint8Array(await p.blob.arrayBuffer()), width: p.width, height: p.height });
    }
    const pdfBytes = buildJpegPdf(jpegPages);
    downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), `${baseName()}.rekeyed.pdf`);
    setStatus(`Exported ${pages.length} page${pages.length > 1 ? 's' : ''} as PDF (${dpi} DPI).`, false, true);
  } catch (e) {
    setStatus(`PDF export failed: ${escapeHtml(e.message)}`, true);
  } finally {
    exportBusy = false;
    updateExportButtons();
  }
});

// ---- Print ----
// Renders the re-keyed Letter pages into #printPages (shown only under
// @media print) and calls window.print(); each page SVG prints on its own
// page.
printBtn.addEventListener('click', async () => {
  if (printBtn.disabled || exportBusy) return;
  exportBusy = true;
  updateExportButtons();
  setStatus('Preparing print…');
  try {
    const svgs = await renderForExport(state.outXml, state.name);
    const printPages = $('printPages');
    printPages.innerHTML = '';
    for (const svg of svgs) {
      const clone = svg.cloneNode(true);
      // Guarantee a viewBox so CSS "width:100%; height:auto" keeps the Letter
      // aspect ratio on every target browser (some VexFlow builds omit it).
      if (!clone.getAttribute('viewBox')) {
        const w = clone.getAttribute('width') || String(EXPORT_WIDTH);
        const h = clone.getAttribute('height') || String(Math.round((EXPORT_WIDTH * 792) / 612));
        clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
      }
      printPages.appendChild(clone);
    }
    removeExportContainer(); // clones are independent — drop the offscreen source
    void printPages.offsetWidth; // force layout before the print dialog
    window.print();
    printPages.innerHTML = '';
    setStatus('Printed.', false, true);
  } catch (e) {
    setStatus(`Print failed: ${escapeHtml(e.message)}`, true);
  } finally {
    removeExportContainer();
    exportBusy = false;
    updateExportButtons();
  }
});
