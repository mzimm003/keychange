// rekey web app — runs entirely in the browser.
//
// The core (../src) is dependency-free and DOM-free, so it runs unchanged in
// the browser. .mxl decompression uses the standard DecompressionStream API.
// The score preview uses OpenSheetMusicDisplay, loaded from a CDN on demand;
// if it can't load (offline), transpose + download still work.

import { rekey, detectKey, parseKeyName, KEYS, extractXml, makeArchive } from '../src/index.js';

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
    setStatus('Done — download when you are happy with it.', false, true);
    renderOsmd(svgResult, outXml, state.name).catch((e) => previewUnavailable(svgResult, e));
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
  setStatus('');
});

zoomSel.addEventListener('change', () => {
  if (state.xml) renderOsmd(svgOriginal, state.xml, state.name).catch((e) => previewUnavailable(svgOriginal, e));
  if (state.outXml) renderOsmd(svgResult, state.outXml, state.name).catch((e) => previewUnavailable(svgResult, e));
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
  if (renderSeq.get(container) !== seq) return; // superseded — a newer render owns the container
  osmd.zoom = Number(zoomSel.value) || 0.5; // load() resets zoom to 1.0, so set it after load; render() reads it
  osmd.render();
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
