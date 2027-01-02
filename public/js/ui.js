import { html, useState, useEffect, useRef } from './html.js';
import { api, fileUrl, playUrl, toHref, navigate } from './backend.js';
import { Living } from './living.js';
export * from './html.js';
import { lang, speak } from './lang.js';
export { lang, tr, LANGS } from './lang.js';
export * from './backend.js';

export const APP = document.querySelector('meta[name=app-name]').content;

// ---- moving between pages
export function go(url, replace) {
  navigate(url, replace);
  dispatchEvent(new Event('route'));
  scrollTo(0, 0);
}
export function Link({ href, children, ...p }) {
  return html`<a href=${toHref(href)} ...${p} onClick=${(e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault(); go(href);
  }}>${children}</a>`;
}

// ---- wording
export function bytes(n) {
  if (!n) return '0 MB';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(4, Math.floor(Math.log(n) / Math.log(1000)));
  const x = n / 1000 ** i;
  const said = `${i > 1 && x < 10 ? Number(x.toFixed(1)) : Math.round(x)} ${u[i]}`;
  return document.documentElement.dir === 'rtl' ? `\u2066${said}\u2069` : said; // keeps the number before the unit
}
export function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 604800) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: 'numeric' });
}
export function left(s) {
  if (!(s >= 0) || s > 86400) return '';
  if (s < 5) return 'a few seconds left';
  if (s < 60) return `${Math.ceil(s / 5) * 5} sec left`;
  if (s < 3600) return `${Math.ceil(s / 60)} min left`;
  return `${Math.floor(s / 3600)} hr ${Math.round((s % 3600) / 60)} min left`;
}
const two = (n) => String(n).padStart(2, '0');
export function clock(t) {
  t = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(t / 3600);
  return `${h ? h + ':' : ''}${h ? two(Math.floor(t / 60) % 60) : Math.floor(t / 60)}:${two(t % 60)}`;
}
// Hours:minutes:seconds:frames, counted at the file's own frame rate.
export function timecode(t, fps) {
  if (!fps) return clock(t);
  const base = Math.round(fps), f = Math.floor((t || 0) * fps + 0.02), s = Math.floor(f / base);
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(f % base)}`;
}
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// The six to pick from. The two after them can't be picked any more, but files that have them still say so.
export const STAGES = { pending: 'To do', progress: 'Editing', review: 'In review', changes: 'Revisions', approved: 'Approved', done: 'Delivered' };
export const STATUS = { ...STAGES, hold: 'On hold', overdue: 'Overdue', none: 'No status' };
export const Status = ({ s }) => html`<span class="status label s-${s}">${STATUS[s]}</span>`;
// The menu every file's status is set from. `now` is the current one, if there is just one.
export const statusItems = (now, run) => [...Object.entries(STAGES).map(([k, label]) => ({ pill: k, label, on: k === now, run: () => run(k) })), now !== 'none' && { clear: true, label: 'Clear', run: () => run('none') }];

// ---- small choices remembered in this browser
let saved = { rail: true };
try { saved = { rail: true, ...JSON.parse(localStorage.getItem('prefs')) }; } catch { /* storage is off */ }
export const prefs = () => saved;
export function setPref(k, v) {
  saved = { ...saved, [k]: v };
  try { localStorage.setItem('prefs', JSON.stringify(saved)); } catch { /* it still applies until the page closes */ }
  dispatchEvent(new Event('prefs'));
}

// Both take effect at once, without loading the page again, so uploads carry on.
export function setTheme(to) {
  setPref('theme', to); document.documentElement.dataset.theme = to;
  const bar = document.querySelector('meta[name=theme-color]'); if (bar) bar.content = to === 'light' ? '#e6ece8' : '#040605';
}
export async function setLang(to) { try { await speak(to); setPref('lang', to); dispatchEvent(new Event('language')); } catch { toast("That language couldn't be loaded. Check your connection and try again."); } }

// ---- brand
export const Logo = ({ size = 28 }) => html`<svg class="logo" width=${size} height=${size} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#2fc87a" /><g fill="none" stroke="#08140d" stroke-width="2.6" stroke-linecap="round"><circle cx="16" cy="16" r="8.2" /><path d="M16 16V11.6M16 16l3.8 2.2M16 16l-3.8 2.2" /></g></svg>`;
// The last word of the name is set in green.
export const Wordmark = () => { const w = APP.split(' '), last = w.length > 1 ? w.pop() : ''; return html`<span class="word" translate="no">${w.join(' ')}${last && html` <em translate="no">${last}</em>`}</span>`; };

// ---- icons
const P = {
  home: '<path d="M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.250a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.730l-.22.380a2 2 0 0 0 .73 2.73l.15.100a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.090a2 2 0 0 0-.73 2.73l.22.380a2 2 0 0 0 2.73.730l.15-.08a2 2 0 0 1 2 0l.43.250a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.080a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.080a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>', list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', sort: '<path d="M4 6h16M4 12h10M4 18h5"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/>',
  tree: '<rect x="3.500" y="4" width="17" height="16" rx="3"/><path d="M10 4v16M5.800 8.500h1.700M5.800 12h1.700M5.800 15.500h1.700"/>', film: '<rect x="3.500" y="6" width="12" height="12" rx="2.500"/><path d="M15.500 10.500l5-3v9l-5-3"/>', swap: '<path d="M8 10l4-4 4 4M8 14l4 4 4-4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v4h4"/>',
  audio: '<path d="M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4"/>',
  up: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', down: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  fold: '<path d="M6 9.5l6 6 6-6"/>', view: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>', board: '<rect x="4" y="4" width="4.6" height="16" rx="1.5"/><rect x="10" y="4" width="4.6" height="10" rx="1.5"/><rect x="16" y="4" width="4.6" height="13" rx="1.5"/>', addfolder: '<path d="M20 11V9.5a2 2 0 0 0-2-2h-7L9 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7M18 14v7M14.5 17.5h7"/>', tag: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12.2l2.400 2.400 4.600-4.900"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>', archive: '<path d="M4 5h16v4H4zM5.5 9v10h13V9M10 13h4"/>', image: '<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4.5 16.5l4.5-4 3.5 3 3-2.5 4 3.5M15.5 9.5h.01"/>', move: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  globe: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17"/>', theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>', moon: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>', sun: '<circle cx="12" cy="12" r="3.800"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>', out: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9"/>',
  brand: '<path d="M12 3.500l2.300 4.900 5.200.700-3.800 3.700.900 5.200-4.600-2.500L7.400 18l.900-5.200L4.500 9.100l5.200-.700z"/>', chart: '<path d="M5 19V11M12 19V5M19 19v-5"/>', disk: '<ellipse cx="12" cy="6.500" rx="7.500" ry="3"/><path d="M4.500 6.500v11c0 1.700 3.400 3 7.500 3s7.500-1.300 7.500-3v-11M4.500 12c0 1.700 3.400 3 7.500 3s7.500-1.300 7.500-3"/>', keys: '<rect x="3" y="6" width="18" height="12" rx="2.500"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>', shield: '<path d="M12 3.500l7 2.500v5.500c0 4.300-2.900 7.400-7 9-4.100-1.600-7-4.700-7-9V6z"/>', mail: '<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M4 7.500l8 5.500 8-5.500"/>', phone: '<rect x="7" y="3" width="10" height="18" rx="2.500"/><path d="M11 18h2"/>', card: '<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M3.500 10h17M7 14.500h3"/>', people: '<circle cx="9" cy="8.500" r="3.300"/><path d="M3.300 19c.500-3 2.700-4.700 5.700-4.700s5.200 1.700 5.700 4.700M15.500 5.600a3.200 3.200 0 0 1 0 5.800M17.500 14.800c1.800.600 2.900 2 3.200 4.200"/>', person: '<circle cx="12" cy="8.500" r="3.800"/><path d="M4.500 20c.800-4 3.800-6 7.500-6s6.700 2 7.500 6"/>',
  pin: '<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6zM12 15v5"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  chat: '<path d="M4.5 19.500l1.200-3.900a8 8 0 1 1 3 2.800z"/><path d="M9.300 9.200c.200 3 2.600 5.300 5.500 5.600"/>', send: '<path d="M20.500 3.500L10 14M20.500 3.500L14 20.500l-4-6.500-6.500-4z"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>', eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>', copyto: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8.500 13.200h7M12.700 10.400l2.800 2.800-2.800 2.800"/>',
  more: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></g>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M4 12.5l5 5L20 6.5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M20 12H4M11 5l-7 7 7 7"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4"/>', left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  sound: '<path d="M4 10v4h4l5 4V6L8 10zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>', mute: '<path d="M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4"/>',
  full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', pen: '<path d="M4 20l1-4L16.5 4.5l3 3L8 19zM14 7l3 3"/>',
  comment: '<path d="M4 5h16v11H11l-5 4v-4H4z"/>', lock: '<path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>', undo: '<path d="M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>',
};
export const Icon = ({ i, size = 20 }) => html`<svg class="icon i-${i}" width=${size} height=${size} viewBox="0 0 24 24" aria-hidden="true"
  dangerouslySetInnerHTML=${{ __html: P[i] }} />`;

// ---- messages
let push = () => {};
export const toast = (msg, action) => push({ msg, action, id: Math.random() });
export const fail = (e) => toast(e.message);
// A message that stays while something is being done: say() changes it, done() ends it.
export function working(msg, stop) {
  const id = Math.random(), action = stop && { label: 'Cancel', run: stop };
  push({ msg, action, id, stay: true });
  return { say: (m) => push({ msg: m, action, id, stay: true }), done: (m) => push({ msg: m, id }) };
}
// Some browsers only allow copying right after a click, so wording that is still on its way is handed over as a promise.
export async function copyText(text, said = 'Link copied') { try { if (text?.then && globalThis.ClipboardItem) { const later = text; text = null; await navigator.clipboard.write([new ClipboardItem({ 'text/plain': later.then((t) => new Blob([t], { type: 'text/plain' })) })]).catch(async () => navigator.clipboard.writeText(await later)); } else await navigator.clipboard.writeText(await text); toast(said); } catch { toast('Copying was blocked. Select the link and copy it.'); } }
export function Toasts() {
  const [list, set] = useState([]);
  push = (t) => { set((l) => { const i = l.findIndex((x) => x.id === t.id); return i < 0 ? [...l.slice(-2), t] : t.msg ? l.map((x) => (x.id === t.id ? t : x)) : l.filter((x) => x.id !== t.id); }); if (!t.stay) setTimeout(() => set((l) => l.filter((x) => x.id !== t.id)), t.action ? 8000 : 5000); };
  return html`<div class="toasts" role="status">${list.map((t) => html`<div class="toast" key=${t.id}>${t.msg}
    ${t.action && html`<button class="text" onClick=${() => { t.action.run(); set((l) => l.filter((x) => x.id !== t.id)); }}>${t.action.label}</button>`}</div>`)}</div>`;
}

// ---- dialogs and menus
export function Dialog({ title, top, onClose, children, cls = '', hold }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return html`<dialog ref=${ref} class="dialog ${cls}" aria-label=${title} onCancel=${(e) => { e.preventDefault(); onClose(); }}
    onMouseDown=${(e) => { if (e.target === ref.current && !hold) onClose(); }}>
    <div class="dialog-in"><header>${top ?? html`<h2>${title}</h2>`}<button class="icon-btn" aria-label="Close" onClick=${onClose}><${Icon} i="x" /></button></header>${children}</div>
  </dialog>`;
}
export function NameDialog({ title, label, value = '', action, onSave, onClose, cancel = onClose }) {
  const [v, set] = useState(value), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const ref = useRef();
  useEffect(() => { ref.current.focus(); ref.current.select(); }, []);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await onSave(v); onClose(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return html`<${Dialog} title=${title} onClose=${cancel}><form onSubmit=${save}>
    <label class="field">${label}<input ref=${ref} value=${v} maxlength="200" onInput=${(e) => set(e.target.value)} /></label>
    ${err && html`<p class="error" role="alert">${err}</p>`}
    <footer><button type="button" class="btn" onClick=${cancel}>Cancel</button><button class="btn primary" disabled=${busy || !v.trim()}>${action}</button></footer>
  </form><//>`;
}
export function Confirm({ title, children, action, onYes, onClose, plain, no = 'Cancel' }) {
  const [busy, setBusy] = useState(false);
  return html`<${Dialog} title=${title} onClose=${onClose}><p>${children}</p><footer>
    <button class="btn" onClick=${onClose}>${no}</button>
    <button class=${`btn ${plain ? 'primary' : 'danger'}`} disabled=${busy} onClick=${async () => { setBusy(true); try { await onYes(); } catch (e) { fail(e); } onClose(); }}>${action}</button></footer><//>`;
}
// Opens a menu upwards when the screen's edge, the phone's bottom bar or the upload box is in the way below.
export function place(el) {
  if (!el || el.closest('.side, .controls')) return;
  const by = el.parentElement.getBoundingClientRect(), left = by.left + el.offsetLeft, right = left + el.offsetWidth, tall = el.offsetHeight + 8;
  const floor = Math.min(innerHeight, ...[...document.querySelectorAll('.tray, .side')].map((x) => x.getBoundingClientRect()).filter((r) => r.top > by.bottom && r.left < right && r.right > left).map((r) => r.top));
  const above = by.bottom + tall > floor && by.top > tall, shift = left < 8 ? 8 - left : Math.min(0, innerWidth - 8 - right);
  if (above) el.classList.add('above');
  // The board scrolls sideways and would cut a menu off, so there it floats above the page instead.
  if (el.closest('.board')) Object.assign(el.style, { position: 'fixed', top: `${above ? by.top - tall + 4 : by.bottom + 4}px`, bottom: 'auto', left: `${left + shift}px`, right: 'auto' });
  else if (shift) el.style.translate = `${Math.round(shift)}px 0`; // back onto the screen
}
// An item is a button. With `icon` it gets one, `line` draws a rule above it, and `flip` makes it a switch
// that leaves the menu open.
export function Menu({ label, icon = 'more', children, items, cls = 'icon-btn', head }) {
  const [open, show] = useState(false), [into, setInto] = useState(null), ref = useRef(), set = (on) => { show(on); setInto(null); };
  useEffect(() => {
    if (!open) return;
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) set(false); };
    addEventListener('mousedown', off); addEventListener('keydown', off);
    return () => { removeEventListener('mousedown', off); removeEventListener('keydown', off); };
  }, [open]);
  return html`<div class="menu" ref=${ref}>
    <button class=${cls} aria-label=${label} aria-expanded=${open} onClick=${(e) => { e.preventDefault(); e.stopPropagation(); set(!open); }}>${children || html`<${Icon} i=${icon} />`}</button>
    ${open && html`<div class=${`menu-list ${items.some((it) => it?.pill) ? 'labels' : ''}`} key=${into ? into.label : 'top'} ref=${place}>${into ? html`<button class="menu-back" onClick=${(e) => { e.preventDefault(); e.stopPropagation(); setInto(null); }}><${Icon} i="left" size="16" /><span>${into.label}</span></button>` : head && html`<div class="menu-head">${head}</div>`}${(into ? into.into : items).filter(Boolean).map((it) => it.title ? html`<p class="menu-head">${it.title}</p>` : html`${it.line && html`<hr />`}<button class=${it.pill ? `label s-${it.pill}` : it.clear ? 'clear' : it.danger ? 'danger' : ''} aria-current=${it.pill && it.on ? 'true' : undefined} role=${it.flip ? 'switch' : undefined} aria-checked=${it.flip ? !!it.on : undefined} onClick=${(e) => { e.stopPropagation(); if (it.into) { e.preventDefault(); return setInto(it); } if (!it.flip) set(false); it.run(); }}>${it.icon && html`<${Icon} i=${it.icon} size="17" />`}<span translate=${it.own ? 'no' : undefined}>${it.label}${it.tag && html`<em>${it.tag}</em>`}</span>${it.note && html`<small>${it.note}</small>`}${it.into && html`<${Icon} i="right" size="15" />`}${it.count > 0 && html`<small>${it.count}</small>`}${it.pill ? '' : it.flip ? html`<i class="flip"></i>` : it.on && html`<${Icon} i="check" size="16" />`}</button>`)}</div>`}
  </div>`;
}

// Loads data for a page, and again whenever refresh() is called.
export function useLoad(fn, deps) {
  const [s, set] = useState({}), n = useRef(0);
  const load = async () => {
    const me = ++n.current;
    try { const data = await fn(); if (me === n.current) set({ data }); } catch (e) { if (me === n.current) set((o) => (o.data ? o : { error: e })); }
  };
  const again = useRef(); again.current = load;
  useEffect(() => { set({}); load(); return () => { n.current++; }; }, deps);
  // The hosted version announces other people's changes as they happen.
  useEffect(() => { const f = () => again.current(); addEventListener('data', f); return () => removeEventListener('data', f); }, []);
  return { ...s, refresh: load };
}
export const Loading = ({ error }) => html`<div class="state">${error ? html`<p>${error.message}</p>` : html`<span class="spin" aria-label="Loading"></span>`}</div>`;

// Plays three seconds of a video on its card while the mouse is over it.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
export function usePeek() {
  const [on, set] = useState(false), wait = useRef(0);
  useEffect(() => () => clearTimeout(wait.current), []);
  return [on, {
    onPointerEnter: (e) => { if (e.pointerType === 'mouse' && !calm.matches) wait.current = setTimeout(() => set(true), 140); },
    onPointerLeave: () => { clearTimeout(wait.current); set(false); },
  }];
}
export function Peek({ v, base = '' }) {
  const [ready, setReady] = useState(false), src = v.clip ? fileUrl(base, 'clip', v) : v.proxies?.length ? playUrl(v.proxies.at(-1).id) : fileUrl(base, 'media', v);
  // Older videos have no short preview of their own, so three seconds of the video itself are used.
  const from = v.clip ? 0 : Math.max(0, Math.min((v.duration || 0) * 0.25, (v.duration || 0) - 3));
  if (!src) return null;
  return html`<video class="peek ${ready ? 'on' : ''}" src=${src} muted loop=${!!v.clip} autoplay playsinline disablepictureinpicture tabindex="-1" aria-hidden="true"
    ref=${(el) => { if (el) el.muted = true; }} onLoadedMetadata=${(e) => { if (from) e.target.currentTime = from; }} onPlaying=${() => setReady(true)}
    onTimeUpdate=${(e) => { if (!v.clip && e.target.currentTime > from + 3) e.target.currentTime = from; }} />${ready && html`<i class="peek-bar"></i>`}`;
}

const dayOf = (t) => new Date(t).toLocaleDateString(lang() === 'en' ? undefined : lang(), { day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
export const factsOf = (a) => [a.where, dayOf(a.version.created_at), bytes(a.bytes ?? a.version.size)].filter(Boolean).join(' · ');
export const Tick = ({ on, set, label }) => html`<label class="tick" title=${label}><input type="checkbox" checked=${on} aria-label=${label} onClick=${(e) => { e.stopPropagation(); set(e.target.checked, e.shiftKey); }} /></label>`;
export const Picture = ({ v, base, size = 34, style, children }) => html`<div class="thumb" style=${style}>${v.thumb && fileUrl(base, 'thumb', v) ? html`<img src=${fileUrl(base, 'thumb', v)} alt="" loading="lazy" />` : html`<span class="ph"><${Icon} i=${v.kind === 'audio' ? 'audio' : 'file'} size=${size} /></span>`}${children}</div>`;
// The name of an icon, shown beside it while the mouse is over it.
export const Tip = ({ children, k }) => html`<i class="tip" aria-hidden="true"><b>${children}</b>${k && html`<kbd>${k}</kbd>`}</i>`;
// The watermark: the first letter of the owner's name in a circle. It scales with whatever it sits on.
export const Mark = ({ name }) => html`<svg class="wmark" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18.500" /><text x="20" y="27" text-anchor="middle">${([...String(name).trim()][0] || 'G').toUpperCase()}</text></svg>`;
// The colour a client page wears, made readable on the theme it is shown in.
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lightOf = (c) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function brandLook(accent) {
  if (!accent) return undefined;
  let c = rgbOf(accent); const day = prefs().theme === 'light', to = day ? 0 : 255;
  for (let i = 0; i < 12 && (day ? lightOf(c) > 0.24 : lightOf(c) < 0.16); i++) c = c.map((x) => Math.round(x + (to - x) * 0.1));
  return { '--accent': `rgb(${c.join(' ')})`, '--glow': c.join(' '), '--on': lightOf(c) > 0.3 ? '#07100b' : '#ffffff' };
}
// A file. The owner's pages add a tick box, a status and a menu; clients see their own verdict on it.
// A video that has arrived, and can't be watched until its first copy has been made. It gets two hours before we stop saying so.
export const getting = (v) => !!v.prep && !v.playable && Date.now() - v.prep < 2 * 3600_000;
export function AssetCard({ a, base, href, menu, drag, tick, stat, mark, prep, view = {} }) {
  const v = a.version, [over, hover] = usePeek(), verdict = !stat && ['approved', 'changes'].includes(a.status);
  return html`<article class="card asset ${tick?.on ? 'picked' : ''}" ...${drag} ...${hover}>
    <${Link} href=${href} class="card-link" aria-label=${a.name} />${tick && html`<${Tick} ...${tick} />`}
    <${Picture} v=${v} base=${base}>${over && view.play !== false && v.kind === 'video' && v.playable && html`<${Peek} v=${v} base=${base} />`}
      ${mark && ['video', 'image'].includes(v.kind) && html`<${Mark} name=${mark} />`}${v.duration ? html`<span class="dur">${clock(v.duration)}</span>` : ''}
      ${v.n > 1 && html`<span class="ver">v${v.n}</span>`}${(prep || getting(v)) && html`<span class="draft prep" title="You can leave this page open and carry on. It gets ready by itself.">Preparing</span>`}${v.draft && !v.proxies && html`<span class="draft" title="Ready to watch and share. The full-quality file replaces this copy when its upload finishes.">Quick copy</span>`}<//>
    <div class="card-body"><h3 title=${a.name} translate="no">${a.name}</h3>${menu}
      ${(view.info !== false || a.comments > 0) && html`<p>${verdict ? html`<${Status} s=${a.status} />` : html`<span class="note-line">${view.info !== false && factsOf(a)}</span>`}${a.comments > 0 && html`<span class="count" title="Open comments"><${Icon} i="comment" size="15" />${a.comments}</span>`}</p>`}</div>${stat}
  </article>`;
}
// Cover art for projects: [file, name, the shade behind the title].
export const COVERS = [['glass', 'Glass folder', '#07382a'], ['photos', 'Photos', '#0b4a2c'], ['play', 'Play', '#0a1a13'], ['silk', 'Golden silk', '#6b4606']];
const coverFile = (name) => new URL(`../covers/${name}.webp`, import.meta.url).href;
export const coverOf = (key) => { const i = COVERS.findIndex(([k]) => k === key); return i < 0 ? null : i; };
const mix = (s) => [...s].reduce((n, c) => Math.imul(n ^ c.codePointAt(0), 16777619) >>> 0, 2166136261);
// Gives each one a cover from its id, so it stays the same, but never that of the two before it.
export function scenes(list) {
  const out = new Map(), last = [];
  for (const { id } of [...list].sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || (a.id < b.id ? -1 : 1))) {
    let n = (mix(id) >>> 7) % COVERS.length;
    while (last.includes(n)) n = (n + 1) % COVERS.length;
    out.set(id, n); last.push(n); if (last.length > 2) last.shift();
  }
  return out;
}
const layer = (name, cls = '') => html`<img src=${coverFile(name)} class=${cls} alt="" draggable=${false} />`;
// What moves in each cover. Things behind the glass are drawn twice, sharp and blurred, and the two move as one:
// the blurred ones only show through the glass, so nothing has to be blurred while it moves.
const glass = (name, moving) => html`${layer(`${name}-back`)}${moving.map((m) => layer(`${name}-${m}`, `go m-${m}`))}<span class="pane">${layer(`${name}-back-blur`)}${moving.map((m) => layer(`${name}-${m}-blur`, `go m-${m}`))}</span>${layer(`${name}-front`)}`;
const MOVING = {
  glass: () => glass('glass', ['page']), photos: () => glass('photos', ['one', 'two']),
  play: () => html`${glass('play', ['one', 'two'])}<svg class="to-play" viewBox="0 0 284 284"><path d="M124.3 93v42a4.2 4.2 0 0 0 6.3 3.6l33.6-21a4.2 4.2 0 0 0 0-7.2l-33.6-21a4.2 4.2 0 0 0-6.3 3.6z" /></svg><svg class="to-pause left" viewBox="0 0 284 284"><rect x="121" y="92" width="14" height="44" rx="5" /></svg><svg class="to-pause right" viewBox="0 0 284 284"><rect x="149" y="92" width="14" height="44" rx="5" /></svg>`,
  silk: () => [0, 1, 2, 3, 4].map((n) => layer(`silk-${n}`, `s${n}`)),
};
export const Art = ({ look, still, id = '' }) => html`<img class="cover-pic" src=${coverFile(COVERS[look][0])} alt="" draggable=${false} />${!still && html`<span class="scene ${COVERS[look][0]}" aria-hidden="true" style=${{ '--late': `${-(mix(id) % 30)}s` }}>${MOVING[COVERS[look][0]]()}</span>`}`;
export const Cover = ({ id, look, picture, name, sub, chips }) => html`<div class="cover" style=${{ '--shade': picture ? '#06120e' : COVERS[look][2] }}>${picture ? html`<${Living} src=${picture} id=${id} />` : html`<${Art} id=${id} look=${look} />`}
      ${chips?.length > 0 && html`<span class="chips">${chips.map(([icon, label]) => html`<span title=${label}><${Icon} i=${icon} size="14" /></span>`)}</span>`}
      <div class="cover-text"><h3 title=${name} translate="no">${name}</h3><p>${sub}</p></div></div>`;
export const Tile = ({ foot, href, menu, cls = '', drop, ...cover }) => html`<article class="card tile ${cls}" ...${drop}><${Link} href=${href} class="card-link" aria-label=${cover.name} />
    <${Cover} ...${cover} /><div class="tile-foot"><span>${foot}</span>${menu}</div></article>`;
// A folder inside a project, like one on a computer, with a look at what it holds. Only projects have cover art.
export const FolderCard = ({ f, href, menu, drop, base = '', tick }) => html`<article class="card folder ${tick?.on ? 'picked' : ''}" ...${drop}><${Link} href=${href} class="card-link" aria-label=${f.name} />${tick && html`<${Tick} ...${tick} />`}
    <div class="peeks n${f.peek?.length || 0}">${f.peek?.length ? f.peek.map((x, i) => (x.version ? html`<${Picture} key=${i} v=${x.version} base=${base} size="20" />` : html`<div class="thumb" key=${i}><span class="ph"><${Icon} i="folder" size="22" /></span></div>`)) : html`<div class="thumb"><span class="ph"><${Icon} i="folder" size="30" /></span></div>`}</div>
    <div class="card-body"><h3 title=${f.name} translate="no">${f.name}</h3>${menu}<p><span class="note-line">${[f.items ? plural(f.items, 'item') : 'Empty', f.bytes > 0 && bytes(f.bytes)].filter(Boolean).join(' · ')}</span></p></div></article>`;
