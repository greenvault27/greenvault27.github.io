// Uploads run outside the pages so they carry on while you browse.
import { api, html, useState, useEffect, Icon, bytes, left, plural, sendFile, cancelFile } from './ui.js';

const FILES = 4;
let items = [];
const listeners = new Set();
let queued = false;
const changed = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; listeners.forEach((f) => f()); }, 120); } };
export const uploadDone = new Set(); // pages add a callback to refresh themselves

export const uploading = (project, folder) => items.some((i) => ['waiting', 'uploading'].includes(i.state) && !i.ready && !i.fileId && !i.where.asset_id && i.where.project_id === project && (i.where.folder_id ?? null) === (folder ?? null));
// Files that have arrived and are being made ready to watch, in the background.
export const preparing = (id) => items.some((i) => i.fileId === id && i.prep && i.state === 'uploading');
export const busyUploading = () => items.some((i) => ['waiting', 'uploading'].includes(i.state));

export function addFiles(files, where) {
  for (const file of files) items.push({ id: Math.random(), file, where, name: file.name, size: file.size, state: 'waiting', done: 0, live: new Map(), marks: [] });
  changed(); pump(); dispatchEvent(new Event('uploads'));
}

function pump() {
  while (items.filter((i) => i.state === 'uploading').length < FILES) {
    const next = items.find((i) => i.state === 'waiting');
    if (!next) break;
    next.state = 'uploading';
    sendFile(next, changed).then(() => { next.state = 'done'; if (next.prep) items = items.filter((i) => i !== next); // it left the list when it had arrived
      uploadDone.forEach((f) => f(next)); }, (e) => {
      if (next.state === 'cancelled') { items = items.filter((i) => i !== next); return; }
      next.state = 'failed'; next.error = e.message; next.final = e.final; // final: trying again can't help
    }).finally(() => {
      changed(); pump(); dispatchEvent(new Event('uploads')); if (next.preview) setTimeout(() => URL.revokeObjectURL(next.preview), 15_000);
      // Once everything has arrived, tidy the list away by itself.
      if (items.every((i) => i.state === 'done')) setTimeout(() => { if (items.every((i) => i.state === 'done')) { items = []; changed(); } }, 5000);
    });
  }
}

const clear = () => { items = items.filter((i) => i.state === 'uploading'); changed(); };
function cancel(i) {
  const was = i.state;
  i.state = 'cancelled';
  if (was !== 'done') cancelFile(i);
  items = items.filter((x) => x !== i);
  changed(); pump();
}

addEventListener('beforeunload', (e) => { if (items.some((i) => ['waiting', 'uploading'].includes(i.state))) e.preventDefault(); });

const sent = (i) => (i.state === 'done' ? i.size : Math.min(i.size, i.done + [...i.live.values()].reduce((a, b) => a + b, 0)));
// Speed over the last few seconds, and how long the rest will take at that speed.
let known = Number((() => { try { return localStorage.getItem('speed'); } catch { return 0; } })()) || 0;
function meter(i) {
  const now = Date.now(), wire = i.wire ?? sent(i), m = i.marks;
  if (!m.length || now - m[m.length - 1][0] > 250) m.push([now, wire]);
  while (m.length > 2 && now - m[0][0] > 4000) m.shift();
  const span = (now - m[0][0]) / 1000, moved = wire - m[0][1];
  const rate = span > 0.7 && moved > 0 ? moved / span : 0;
  if (rate && span > 2) { known = rate; try { localStorage.setItem('speed', String(Math.round(rate))); } catch { /* only a guess for next time */ } }
  const l = i.left, use = rate || known;
  if (!i.stage) return { rate, wait: use ? (i.size - sent(i)) / use : NaN };
  if (!l) return { rate, wait: NaN };
  const making = l.making > 0.12 ? ((now - l.since) / 1000 / l.making) * (1 - l.making) : l.making !== undefined ? NaN : 0;
  return { rate: l.making === undefined ? rate : 0, wait: use ? making + l.bytes / use : NaN };
}
const speed = (r) => (r ? `${(r / 1e6).toFixed(r < 1e6 ? 2 : 1)} MB/s` : '');
const facts = (i) => { const { rate, wait } = meter(i); return i.stage && i.stage !== 'Uploading' ? 'Preparing' : [speed(rate), left(wait)].filter(Boolean).join(' · ') || 'Starting'; };

// What has arrived leaves the list; the rest happens in the background.
const all_ = () => items.filter((i) => !(i.prep && i.state === 'uploading'));
export function UploadTray() {
  const [, tick] = useState(0), [open, setOpen] = useState(true);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); const t = setInterval(() => { if (busyUploading()) f(); }, 500); return () => { listeners.delete(f); clearInterval(t); }; }, []);
  const items = all_();
  if (!items.length) return null;
  const active = items.filter((i) => ['waiting', 'uploading'].includes(i.state)), failed = items.filter((i) => i.state === 'failed');
  const total = items.reduce((s, i) => s + i.size, 0), got = items.reduce((s, i) => s + sent(i), 0);
  const all = active.filter((i) => i.state === 'uploading').map(meter), rate = all.reduce((s, x) => s + x.rate, 0);
  const queue = active.filter((i) => i.state === 'waiting').reduce((s, i) => s + i.size, 0);
  const wait = all.length ? Math.max(...all.map((x) => x.wait)) + (queue ? queue / (rate || known) : 0) : NaN;
  const title = active.length ? (active.every((i) => i.stage === 'Preparing') ? 'Preparing' : `Uploading ${plural(active.length, 'file')}`) : failed.length ? `${plural(failed.length, 'file')} not finished` : 'All done';
  return html`<section class="tray ${active.length ? 'busy' : ''}" aria-label="Uploads">
    <header><button class="tray-title" aria-expanded=${open} onClick=${() => setOpen(!open)}><span>${title}<small>${active.length ? [speed(rate), left(wait)].filter(Boolean).join(' · ') : ''}</small></span><b>${active.some((i) => i.stage !== 'Preparing') ? `${Math.floor((got / total) * 100)}%` : ''}</b></button>
      ${!active.length && html`<button class="icon-btn" aria-label="Clear list" onClick=${clear}><${Icon} i="x" size="18" /></button>`}</header>
    ${open && html`<ul>${items.map((i) => html`<li key=${i.id}>${i.preview ? html`<img src=${i.preview} alt="" />` : html`<span class="pic"><${Icon} i="file" size="18" /></span>`}<div><b title=${i.name}>${i.name}</b>
      <small>${i.state === 'uploading' ? html`${i.ready && html`<em>Ready to share</em> · `}${facts(i)}` : i.state === 'done' ? `${bytes(i.size)}, uploaded` : i.state === 'failed' ? html`${i.ready && html`<em>Ready to share</em> · `}${i.error}` : 'Waiting'}</small>
      ${i.state === 'uploading' && i.stage !== 'Preparing' && html`<span class="line"><i style=${{ width: `${(sent(i) / i.size) * 100}%` }}></i></span>`}</div>
      ${i.state === 'failed' && !i.final && html`<button class="btn small" onClick=${() => { i.state = 'waiting'; i.marks = []; changed(); pump(); }}>Resume</button>`}
      ${i.state === 'done' ? html`<${Icon} i="check" size="18" />` : html`<button class="icon-btn" aria-label=${`Cancel ${i.name}`} onClick=${() => cancel(i)}><${Icon} i="x" size="18" /></button>`}</li>`)}</ul>`}
  </section>`;
}

// Files on their way up, shown as cards in the folder they are going to.
// Redraws whoever calls it when an upload moves on.
export function useUploads() { const [, tick] = useState(0); useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => listeners.delete(f); }, []); }
export function Arriving({ project, folder }) {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => listeners.delete(f); }, []);
  return items.filter((i) => ['waiting', 'uploading'].includes(i.state) && !i.ready && !i.fileId && !i.where.asset_id && i.where.project_id === project && (i.where.folder_id ?? null) === folder)
    .map((i) => html`<article class="card asset ghost" key=${i.id}><div class="thumb">${i.preview ? html`<img src=${i.preview} alt="" />` : html`<span class="ph"><span class="spin"></span></span>`}${i.stage !== 'Preparing' && html`<i class="going" style=${{ width: `${(sent(i) / i.size) * 100}%` }}></i>`}</div>
      <div class="card-body"><h3 title=${i.name}>${i.name}</h3><p><span class="note-line">${i.state === 'waiting' ? 'Waiting' : facts(i)}</span></p></div></article>`);
}

// Reads a drop that may contain folders, keeping their structure.
export async function readDrop(dt) {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...dt.files].map((file) => ({ file, path: [] }));
  const out = [];
  const walk = async (e, path) => {
    if (e.isFile) { const file = await new Promise((ok, no) => e.file(ok, no)); if (!/^(\.|Thumbs\.db$)/.test(file.name)) out.push({ file, path }); return; }
    const rd = e.createReader();
    for (;;) {
      const batch = await new Promise((ok, no) => rd.readEntries(ok, no));
      if (!batch.length) break;
      for (const x of batch) await walk(x, [...path, e.name]);
    }
  };
  for (const e of entries) await walk(e, []);
  return out;
}
export async function addTree(list, project_id, parent_id) {
  const groups = new Map();
  for (const { file, path } of list) { const k = JSON.stringify(path); groups.set(k, [...(groups.get(k) || []), file]); }
  for (const [k, files] of groups) {
    const path = JSON.parse(k);
    const folder_id = path.length ? (await api('/folders/ensure', { method: 'POST', body: { project_id, parent_id, path } })).id : parent_id;
    addFiles(files, { project_id, folder_id });
  }
}
