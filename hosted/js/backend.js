// How the interface reaches its data without a server of its own. It answers the same calls as the
// server version, using the database (db) and file storage (assets) that platform.js provides:
// claude.ai's in hosted/js/platform.js, or Supabase's in cloud/js/platform.js.
import { prepare, preview, lighter, sizeUp, smaller, warm, look, copiesFor, copies, still, Refused } from './media.js';
import { arrange, crc32, freeName, safeName, zipper } from './zip.js';
import { use, blobUrl, saveBlob, saveData, blobLink, limits, signedOut, account, claudeTags, shares, askReview, google } from './platform.js';

export { account, claudeTags, shares, google };
export const hosted = true;
export const ART_MAX = limits.art;
export const LIMIT_NOTE = limits.left !== undefined ? limits.note : `${limits.note} Larger videos are turned into a smaller review copy as they upload, up to about ${Math.floor((limits.target * 8) / 364_000 / 60)} minutes each.`;

// Links inside the page look like #p-abc123-f-def456
export const toHref = (path) => '#' + path.slice(1).replaceAll('/', '-');
export const currentPath = () => '/' + location.hash.slice(1).replaceAll('-', '/');
export const navEvent = 'hashchange';
export const navigate = (path, replace) => { if (replace) location.replace(toHref(path)); else location.hash = toHref(path); };

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => 'abcdefghijkmnpqrstuvwxyz23456789'[n % 32]).join('');
const oops = (message, status = 400) => Object.assign(new Error(message), { status });
const SAY = {
  quota_exceeded: 'Storage for this vault is full. Empty the trash to make room.',
  quota_or_state: 'Storage for this vault is full. Empty the trash to make room.',
  rate_limited: 'Too many uploads at once. Wait a minute, then press Resume.',
  resource_exhausted: 'Too much at once. Wait a moment and try again.',
  invalid_argument: "You don't have permission to change that.",
  revoked: 'Your access changed. Refresh the page.',
  upstream_auth: 'Your sign-in ran out. Refresh the page.',
  unsupported_type: null, too_large: null,
  store_unavailable: 'The connection dropped. Press Resume to try again.',
};
const explain = (e) => (e?.code ? oops(SAY[e.code] ?? (e.code in SAY ? e.message : "Couldn't save that. Check your connection and try again.")) : e);

// ---- start-up: connect, then keep a live copy of every list in memory
const NAMES = ['projects', 'folders', 'files', 'decisions', 'comments', ...(shares ? ['shares', 'visits'] : [])];
const mem = { projects: new Map(), folders: new Map(), files: new Map(), decisions: new Map(), comments: new Map(), mine: new Map(), shares: new Map(), visits: new Map() };
let db, assets, user, uid = null, can = { edit: false, write: false }, usage = null, broken = null;

let told = false;
const tell = () => { if (!told) { told = true; setTimeout(() => { told = false; dispatchEvent(new Event('data')); }, 60); } };

let ready = null;
const connect = async () => {
  [db, assets, user] = await Promise.all([use('db'), use('assets'), use('user')]);
  if (!db) throw oops(signedOut, account ? 401 : 400);
  uid = (await user?.id?.().catch(() => null)) ?? null;
  can.edit = (await user?.canEdit?.().catch(() => null)) ?? !!assets;
  can.write = can.edit || ((await user?.can?.('data.write').catch(() => null)) ?? true) !== false;
  const listen = (name, ref) => new Promise((ok, no) => {
    const late = setTimeout(() => no(oops("Can't reach your files right now. Check your connection, then refresh.")), 12_000);
    ref.onSnapshot((snap) => {
      mem[name] = new Map(snap.docs.map((d) => [d.id, { ...d.data(), id: d.id }]));
      tell();
      if (!snap.metadata.fromCache) { clearTimeout(late); ok(); }
    }, (e) => { clearTimeout(late); broken = explain(e); no(broken); tell(); });
  });
  await Promise.all([...NAMES.map((n) => listen(n, db.collection(n).limit(1000))), ...(uid ? [listen('mine', db.collection(`data/users/${uid}`).limit(1000))] : [])]);
  measure();
  setTimeout(sweep, 20_000);
  if (account && can.edit && !navigator.connection?.saveData) setTimeout(warm, 3000);
};
// A failed start is tried again on the next call, such as after logging in.
const start = () => (ready ??= connect().catch((e) => { ready = null; throw e; }));
const measure = async () => { try { usage = (await assets?.list())?.usage ?? null; tell(); } catch { /* the meter is optional */ } };

const refOf = (name, id) => db.doc(name === 'mine' ? `data/users/${uid}/${id}` : `${name}/${id}`);
async function save(name, row) {
  const { id, ...data } = row;
  try { await refOf(name, id).set(data); } catch (e) { throw explain(e); }
  mem[name].set(id, row);
  return row;
}
const patch = (name, id, cols) => save(name, { ...need(name, id), ...cols });
async function drop(name, id) { try { await refOf(name, id).delete(); } catch (e) { throw explain(e); } mem[name].delete(id); }

// ---- rules
const GONE = { projects: 'That project no longer exists.', folders: 'That folder no longer exists.', files: 'That file no longer exists.', comments: 'That comment was already deleted.', shares: 'That link was already deleted.' };
function need(name, id) { const x = mem[name].get(id); if (!x) throw oops(GONE[name] ?? 'Not found', 404); return x; }
const all = (name, test) => [...mem[name].values()].filter(test);
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const chain = (id) => { const out = []; while (id && out.length < 50) { const f = mem.folders.get(id); if (!f) break; out.push(f); id = f.parent_id; } return out; };
const alive = (x, up) => !x.deleted_at && !mem.projects.get(x.project_id)?.deleted_at && mem.projects.has(x.project_id) && !chain(up).some((f) => f.deleted_at);
const project = (id) => { const p = need('projects', id); if (p.deleted_at) throw oops(GONE.projects, 404); return p; };
const folder = (id) => { const f = need('folders', id); if (!alive(f, f.parent_id)) throw oops(GONE.folders, 404); return f; };
const file = (id) => { const f = need('files', id); if (!alive(f, f.folder_id)) throw oops(GONE.files, 404); return f; };
const title = (v, label) => { const s = String(v ?? '').trim(); if (!s) throw oops(`${label} can't be empty.`); if (s.length > 200) throw oops(`${label} is too long (200 characters at most).`); return s; };
const editor = () => { if (!can.edit) throw oops('Only an editor of this vault can do that.', 403); };
const latest = (f) => f.versions[f.versions.length - 1];
// One status per file. Clients can only set the first two, and those lapse when a newer version arrives.
const VERDICTS = ['approved', 'changes'], STATUSES = ['none', 'pending', 'progress', 'review', ...VERDICTS, 'done', 'hold', 'overdue'];
const status = (f) => { const d = mem.decisions.get(f.id); return !d ? 'none' : VERDICTS.includes(d.status) && d.version !== latest(f).id ? 'review' : d.status; };
const notes = (versionId) => [...all('comments', (c) => c.version_id === versionId), ...all('mine', (c) => c.version_id === versionId).map((c) => ({ ...c, internal: true }))];

const versionJson = (v) => ({ ...v, proc: 'done' });
const card = (f) => ({
  id: f.id, name: f.name, status: status(f), folder_id: f.folder_id, project_id: f.project_id, updated_at: f.updated_at, version: versionJson(latest(f)),
  comments: notes(latest(f).id).filter((c) => !c.resolved && !c.parent_id).length,
});
const withProject = (f) => ({ ...card(f), project: mem.projects.get(f.project_id).name });
const crumbs = (id) => chain(id).reverse().map(({ id: i, name }) => ({ id: i, name }));
const inside = (projectId, folderId) => all('files', (f) => f.project_id === projectId && (f.folder_id ?? null) === folderId && !f.deleted_at).sort(byName);
// The stored file itself: the original, or the one full-quality file of older videos. A video that is still uploading may not
// have one yet. Videos uploaded now also have `proxies`: lighter copies for watching, the largest first.
const blobOf = (v) => v.blob ?? (v.copy ? null : v.id);
const best = (v) => blobOf(v) ?? v.proxies?.[0]?.id ?? null;
// Copies share the stored file with the original, so they take no extra room. A stored file may only be
// deleted once nothing else uses it.
const stored = (v) => [v.copy ? null : v.id, v.blob, v.thumb, v.clip, ...(v.proxies || []).map((p) => p.id)].filter(Boolean);
const inUse = (blob, besides) => [...mem.files.values()].some((f) => !besides.has(f.id) && f.versions.some((v) => stored(v).includes(blob)));
// What shows on a folder: how much is in it, and up to three things to picture it by.
const under = (id) => [id, ...all('folders', (x) => x.parent_id === id && !x.deleted_at).flatMap((x) => under(x.id))];
function folderCard(f) {
  const files = inside(f.project_id, f.id), subs = all('folders', (x) => x.parent_id === f.id && !x.deleted_at), deep = new Set(under(f.id)), whole = all('files', (x) => deep.has(x.folder_id) && !x.deleted_at);
  const faces = [...files].sort((a, b) => !!latest(b).thumb - !!latest(a).thumb || b.updated_at - a.updated_at).map((x) => ({ kind: latest(x).kind, version: versionJson(latest(x)) }));
  return { id: f.id, name: f.name, parent_id: f.parent_id, updated_at: Math.max(f.created_at, ...whole.map((x) => x.updated_at)), items: files.length + subs.length, bytes: whole.reduce((n, x) => n + size(x), 0), peek: [...faces, ...subs.map(() => ({ kind: 'folder' }))].slice(0, 3) };
}
const size = (f) => f.versions.reduce((s, v) => s + v.size + (v.thumb_size || 0) + (v.clip_size || 0) + (v.quick_size || 0) + (v.proxies || []).reduce((n, p) => n + p.size, 0), 0);

async function people(ids) {
  const ps = await user?.profiles?.([...new Set(ids.filter(Boolean))]).catch(() => null);
  return (id) => (id && id === uid ? ps?.[id]?.name || 'You' : ps?.[id]?.name || 'Someone');
}
// What Project settings can change. Anything not sent stays as it is.
function projectFields(b) {
  const o = {};
  if (b.name !== undefined) o.name = title(b.name, 'The project name');
  for (const k of ['pinned', 'muted', 'inactive', 'restricted']) if (b[k] !== undefined) o[k] = !!b[k];
  if (b.look !== undefined) o.look = /^(picture|art|glass|photos|play|silk)$/.test(b.look) ? b.look : null;
  if (b.art !== undefined) { if (b.art && (b.art.length > limits.art || !/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(b.art))) throw oops("That picture can't be used as a cover."); o.art = b.art || null; }
  if (o.look !== undefined && o.look !== 'art') o.art = null; // a picture that is no longer the cover isn't kept
  return o;
}
const projectInfo = (p) => ({ id: p.id, name: p.name, restricted: !!p.restricted });
const place = (projectId, folderId) => { project(projectId); if (!folderId) return null; if (folder(folderId).project_id !== projectId) throw oops('That folder belongs to another project.'); return folderId; };
const addFolder = (project_id, parent_id, name) => save('folders', { id: newId(), project_id, parent_id, name: title(name, 'The folder name'), created_at: Date.now(), deleted_at: null });

// ---- copies
async function copyFile(f, project_id, folder_id) {
  const now = Date.now(), id = newId();
  return save('files', {
    id, project_id, folder_id, name: freeName(f.name, inside(project_id, folder_id).map((x) => x.name), true), created_at: now, updated_at: now, deleted_at: null,
    versions: f.versions.map(({ swapped, ...v }) => ({ ...v, id: newId(), copy: true, blob: blobOf(v), quick_size: 0, ...(v.draft && { from: v.from ?? v.id }) })),
  });
}
async function copyFolder(f, project_id, parent_id) {
  const read = (x) => ({ name: x.name, files: inside(x.project_id, x.id), folders: all('folders', (k) => k.parent_id === x.id && !k.deleted_at).map(read) });
  const make = async (x, up, name) => {
    const made = await addFolder(project_id, up, name);
    for (const one of x.files) await copyFile(one, project_id, made.id);
    for (const k of x.folders) await make(k, made.id, k.name);
    return made;
  };
  const whole = read(f); // read before anything is made, so a folder can be copied into itself
  return make(whole, parent_id, freeName(f.name, all('folders', (x) => x.project_id === project_id && (x.parent_id ?? null) === parent_id && !x.deleted_at).map((x) => x.name)));
}
// What goes into a ZIP. One folder on its own is packed without a folder around it.
function gather(folderIds, fileIds) {
  const out = [], add = (f, path) => out.push({ path, name: f.name, filename: latest(f).filename, saved_ext: latest(f).saved_ext, size: latest(f).size, date: latest(f).created_at, blob: best(latest(f)), ...(!blobOf(latest(f)) && { saved_ext: 'mp4', size: latest(f).proxies[0].size }) });
  const walk = (f, path) => { inside(f.project_id, f.id).forEach((x) => add(x, path)); all('folders', (k) => k.parent_id === f.id && !k.deleted_at).sort(byName).forEach((k) => walk(k, [...path, k.name])); };
  const folders = folderIds.map(folder);
  folders.forEach((f) => walk(f, folders.length + fileIds.length > 1 ? [f.name] : []));
  fileIds.map(file).forEach((f) => add(f, []));
  return out;
}

// Files leave storage first, then the records, so nothing invisible keeps using space.
async function purge(type, id) {
  try { await db.newest?.(); } catch (e) { throw explain(e); } // a copy made on another device must be known before a stored file goes
  const folders = [], files = [];
  const walk = (f) => { folders.push(f); all('folders', (x) => x.parent_id === f).forEach((x) => walk(x.id)); };
  if (type === 'folder') walk(id);
  if (type === 'project') { folders.push(...all('folders', (f) => f.project_id === id).map((f) => f.id)); files.push(...all('files', (f) => f.project_id === id)); }
  if (type === 'asset') files.push(need('files', id));
  if (type === 'folder') files.push(...all('files', (f) => folders.includes(f.folder_id)));
  const going = new Set(files.map((f) => f.id)), wiped = new Set();
  for (const f of files) underway.get(f.id)?.(); // no use preparing it any further
  for (const f of files) {
    for (const v of f.versions) {
      for (const blob of stored(v)) if (!wiped.has(blob) && !inUse(blob, going)) { wiped.add(blob); try { await assets.delete(blob); } catch (e) { throw explain(e); } }
      for (const c of all('comments', (x) => x.version_id === v.id)) await drop('comments', c.id);
      for (const c of all('mine', (x) => x.version_id === v.id)) await drop('mine', c.id);
    }
    if (mem.decisions.has(f.id)) await drop('decisions', f.id);
    await drop('files', f.id);
  }
  const lost = all('shares', (s) => s.project_id === id || folders.includes(s.folder_id) || files.some((f) => f.id === s.asset_id));
  for (const s of lost) { await drop('shares', s.id); if (mem.visits.has(s.id)) await drop('visits', s.id); }
  for (const f of folders.reverse()) await drop('folders', f);
  if (type === 'project') await drop('projects', id);
  measure();
}

function events() {
  const seen = mem.mine.get('seen')?.at ?? 0, out = [];
  for (const f of mem.files.values()) {
    if (!alive(f, f.folder_id)) continue;
    const add = (type, by, at, detail, author) => { if (by !== uid) out.push({ type, by, author, asset_id: f.id, asset: f.name, version: versionJson(latest(f)), project: mem.projects.get(f.project_id).name, detail, created_at: at, unseen: at > seen && !mem.projects.get(f.project_id).muted }); };
    const ids = f.versions.map((v) => v.id);
    for (const c of mem.comments.values()) if (ids.includes(c.version_id)) add('comment', c.by, c.created_at, c.body.slice(0, 200), c.author);
    const d = mem.decisions.get(f.id);
    if (d && VERDICTS.includes(d.status)) add(d.status, d.by, d.at, null, d.author);
  }
  return out.sort((a, b) => b.created_at - a.created_at).slice(0, 60);
}

// ---- review links
const shareJson = ({ pw, ...s }) => ({ ...s, has_password: !!pw, url: `${location.origin}${location.pathname}#s-${s.token}`, views: mem.visits.get(s.id)?.views ?? 0, last_viewed_at: mem.visits.get(s.id)?.last ?? null, people: Object.entries(mem.visits.get(s.id)?.people ?? {}).map(([email, p]) => ({ email, ...p })).sort((a, b) => b.last - a.last) });
async function shareFields(b) {
  const o = {};
  if ('title' in b) o.title = title(b.title, 'The link title');
  if ('password' in b) o.pw = b.password ? await hashPassword(title(b.password, 'The password')) : null;
  if ('expires_at' in b) o.expires_at = Number.isSafeInteger(b.expires_at) ? b.expires_at : null;
  for (const k of ['allow_download', 'allow_comments', 'allow_approve', 'signin', 'watermark']) if (k in b) o[k] = !!b[k];
  return o;
}
async function hashPassword(pw) {
  const hex = (b) => Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, '0')).join('');
  const salt = crypto.getRandomValues(new Uint8Array(16)), rounds = 210_000;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return `${hex(salt)}:${rounds}:${hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256))}`;
}

// ---- how client pages look, and what new share links start with
const LINKS = ['allow_comments', 'allow_approve', 'allow_download', 'watermark', 'password'];
function brandFields(b) {
  const o = {}, picture = (v, most) => { if (v && (v.length > most || !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v))) throw oops("That picture can't be used here."); return v || null; };
  if ('logo' in b) o.logo = picture(b.logo, 45_000);
  if ('header' in b) o.header = picture(b.header, 130_000);
  if ('accent' in b) o.accent = /^#[0-9a-f]{6}$/i.test(b.accent) ? b.accent.toLowerCase() : null;
  if ('links' in b) o.links = { ...Object.fromEntries(LINKS.map((k) => [k, !!b.links?.[k]])), days: [7, 14, 30, 90].includes(b.links?.days) ? b.links.days : null };
  return o;
}
function usageNow() {
  const live = all('files', (f) => alive(f, f.folder_id)), gone = [...mem.files.values()].filter((f) => !live.includes(f)), kinds = {}, projects = new Map();
  for (const f of live) {
    const k = latest(f).kind, b = size(f); (kinds[k] ??= { files: 0, bytes: 0 }).files++; kinds[k].bytes += b;
    const p = projects.get(f.project_id) ?? { id: f.project_id, name: mem.projects.get(f.project_id).name, files: 0, bytes: 0 }; p.files++; p.bytes += b; projects.set(p.id, p);
  }
  return {
    kinds, projects: [...projects.values()].sort((a, b) => b.bytes - a.bytes), trash: { files: gone.length, bytes: gone.reduce((n, f) => n + size(f), 0) },
    biggest: live.map((f) => ({ id: f.id, name: f.name, bytes: size(f), project: mem.projects.get(f.project_id).name })).sort((a, b) => b.bytes - a.bytes).slice(0, 6),
    counts: { projects: all('projects', (p) => !p.deleted_at).length, folders: all('folders', (f) => alive(f, f.parent_id)).length, files: live.length, seconds: live.reduce((n, f) => n + (latest(f).duration || 0), 0), comments: mem.comments.size, links: mem.shares.size, views: [...mem.visits.values()].reduce((n, v) => n + (v.views || 0), 0), approved: live.filter((f) => status(f) === 'approved').length },
  };
}

// Who else is in this vault, for the version that has accounts.
async function team() {
  const a = await account?.about?.().catch(() => null);
  return a ? { role: a.role, plan: a.plan, vault: a.vault, vaults: a.vaults, invites: a.invites } : { role: 'owner' };
}
const head = async () => { if ((await team()).role !== 'owner') throw oops('Only the owner of this vault can do that.', 403); };

// ---- the same addresses the server answers
const TYPES = { project: 'projects', folder: 'folders', asset: 'files' };
const routes = [
  ['GET /me', async () => ({ ...can, ...(await team()), name: uid ? (await people([uid]))(uid) : '', email: await account?.email(), used: usage?.bytes ?? [...mem.files.values()].reduce((s, f) => s + size(f), 0), max: usage?.maxBytes, files: mem.files.size, unseen: events().filter((e) => e.unseen).length })],
  ['GET /activity', async () => { const list = events(), name = await people(list.map((e) => e.by)); return { events: list.map((e) => ({ ...e, actor: e.author || name(e.by) })) }; }],
  ['POST /activity/seen', async () => { if (uid && events().some((e) => e.unseen)) await save('mine', { id: 'seen', at: Date.now() }); }],
  ['PATCH /settings', async (_, b) => { await account.setName(title(b.name, 'Your name')); tell(); }],
  ['GET /brand', () => { const { id: _, ...b } = mem.mine.get('brand') ?? {}; return b; }],
  ['PATCH /brand', async (_, b) => { editor(); await head(); if (!uid) throw oops('Sign in to change this.'); await save('mine', { ...mem.mine.get('brand'), ...brandFields(b), id: 'brand' }); }],
  ['GET /usage', usageNow],
  ['POST /room', measure], // the plan changed, so the meter does too
  ['GET /recent', () => ({ assets: all('files', (f) => alive(f, f.folder_id)).sort((a, b) => b.updated_at - a.updated_at).slice(0, 10).map(withProject) })],
  ['GET /search', async (_, __, q) => {
    const want = (q.get('q') || '').trim().toLowerCase(), has = (s) => s.toLowerCase().includes(want);
    if (!want) return { projects: [], folders: [], assets: [], comments: [] };
    const live = all('files', (f) => alive(f, f.folder_id)), owner = new Map(live.flatMap((f) => f.versions.map((v) => [v.id, f])));
    const said = [...mem.comments.values(), ...mem.mine.values()].filter((c) => c.body && has(c.body) && owner.has(c.version_id)).sort((a, b) => b.created_at - a.created_at).slice(0, 6);
    const name = await people(said.map((c) => c.by ?? uid));
    return {
      projects: all('projects', (p) => !p.deleted_at && has(p.name)).sort(byName).slice(0, 6).map((p) => ({ id: p.id, name: p.name, files: live.filter((f) => f.project_id === p.id).length })),
      folders: all('folders', (f) => alive(f, f.parent_id) && has(f.name)).sort(byName).slice(0, 6).map((f) => ({ id: f.id, name: f.name, project_id: f.project_id, project: mem.projects.get(f.project_id).name })),
      assets: live.filter((f) => has(f.name)).sort(byName).slice(0, 12).map(withProject),
      comments: said.map((c) => ({ asset_id: owner.get(c.version_id).id, asset: owner.get(c.version_id).name, body: c.body.slice(0, 140), author: c.author || name(c.by ?? uid) })),
    };
  }],
  ['GET /projects', () => ({ projects: all('projects', (p) => !p.deleted_at).sort((a, b) => b.created_at - a.created_at).map((p) => {
    const fs = all('files', (f) => f.project_id === p.id && alive(f, f.folder_id)).sort((a, b) => b.updated_at - a.updated_at);
    return { ...projectInfo(p), created_at: p.created_at, pinned: !!p.pinned, muted: !!p.muted, inactive: !!p.inactive, look: p.look ?? null, art: p.art ?? null, live: all('shares', (s) => s.project_id === p.id && !(s.expires_at && s.expires_at < Date.now())).length, updated_at: Math.max(p.created_at, ...fs.map((f) => f.updated_at)), files: fs.length, bytes: fs.reduce((s, f) => s + size(f), 0), cover: fs.map(latest).find((v) => v.thumb)?.thumb ?? null };
  }) })],
  ['POST /projects', (_, b) => { editor(); return save('projects', { id: newId(), name: title(b.name, 'The project name'), created_at: Date.now(), deleted_at: null }); }],
  ['PATCH /projects/:', ([id], b) => { editor(); project(id); return patch('projects', id, projectFields(b)); }],
  // A copy starts with the same folders and settings, and no files.
  ['POST /projects/:/copy', async ([id]) => {
    editor();
    const { id: _, ...p } = project(id), made = await save('projects', { ...p, id: newId(), name: `${p.name} copy`.slice(0, 200), pinned: false, inactive: false, created_at: Date.now(), deleted_at: null });
    const copy = async (from, to) => { for (const f of all('folders', (x) => x.project_id === id && (x.parent_id ?? null) === from && !x.deleted_at)) await copy(f.id, (await addFolder(made.id, to, f.name)).id); };
    await copy(null, null);
    return { id: made.id, name: made.name };
  }],
  ['GET /projects/:/contents', ([id], _, q) => {
    const p = project(id), at = q.get('folder') || null;
    if (at && folder(at).project_id !== id) throw oops('Not found', 404);
    return {
      project: projectInfo(p), crumbs: crumbs(at),
      folders: all('folders', (f) => f.project_id === id && (f.parent_id ?? null) === at && !f.deleted_at).sort(byName).map(folderCard),
      // With deep=1, everything in the folders below as well, each saying where it is.
      assets: (q.get('deep') ? all('files', (f) => f.project_id === id && !f.deleted_at && alive(f, f.folder_id) && (!at || chain(f.folder_id).some((x) => x.id === at))).sort(byName) : inside(id, at)).map((f) => ({ ...card(f), bytes: size(f), where: (f.folder_id ?? null) === at ? null : chain(f.folder_id)[0].name })),
    };
  }],
  ['GET /projects/:/tree', ([id]) => {
    const files = all('files', (f) => f.project_id === id && alive(f, f.folder_id)), kinds = {};
    for (const f of files) kinds[latest(f).kind] = (kinds[latest(f).kind] || 0) + 1;
    return { folders: all('folders', (f) => f.project_id === id && alive(f, f.parent_id)).sort(byName).map((f) => ({ id: f.id, parent_id: f.parent_id ?? null, name: f.name, files: files.filter((x) => x.folder_id === f.id).length })), files: files.length, kinds };
  }],
  ['POST /folders', (_, b) => { editor(); return addFolder(b.project_id, place(b.project_id, b.parent_id), b.name); }],
  ['POST /folders/ensure', async (_, b) => {
    editor();
    let at = place(b.project_id, b.parent_id);
    for (const name of b.path) at = (all('folders', (f) => f.project_id === b.project_id && (f.parent_id ?? null) === at && f.name === name.trim() && !f.deleted_at)[0] ?? await addFolder(b.project_id, at, name)).id;
    return { id: at };
  }],
  ['PATCH /folders/:', async ([id], b) => {
    editor();
    const f = folder(id), cols = {};
    if ('name' in b) cols.name = title(b.name, 'The folder name');
    if ('parent_id' in b) { cols.parent_id = place(f.project_id, b.parent_id); if (chain(cols.parent_id).some((x) => x.id === id)) throw oops("A folder can't be moved inside itself."); }
    return patch('folders', id, cols);
  }],
  ['GET /assets/:', ([id]) => {
    const f = file(id);
    return { ...card(f), project: projectInfo(project(f.project_id)), crumbs: crumbs(f.folder_id), versions: [...f.versions].reverse().map(versionJson), siblings: inside(f.project_id, f.folder_id ?? null).map((x) => x.id) };
  }],
  ['PATCH /assets/:', async ([id], b) => {
    const f = file(id);
    if ('status' in b) await decide(f, b.status);
    const cols = {};
    if ('name' in b) cols.name = title(b.name, 'The file name');
    if ('folder_id' in b) cols.folder_id = place(f.project_id, b.folder_id);
    if (Object.keys(cols).length) { editor(); await patch('files', id, cols); }
  }],
  // Copies go next to the original, or to the project and folder that are given.
  ['POST /copy/:/:', async ([type, id], b) => {
    editor();
    const x = type === 'folder' ? folder(id) : file(id), to = b.project_id ?? x.project_id, at = place(to, 'folder_id' in b ? b.folder_id : type === 'folder' ? x.parent_id : x.folder_id);
    const made = await (type === 'folder' ? copyFolder : copyFile)(x, to, at);
    return { id: made.id, name: made.name };
  }],
  ['POST /assets/:/decision', ([id], b) => decide(file(id), b.status)],
  ['GET /versions/:/comments', async ([id]) => {
    const list = notes(id).sort((a, b) => a.created_at - b.created_at), name = await people(list.map((c) => c.by ?? uid));
    return { comments: list.map((c) => { const mine = c.internal || (!!uid && c.by === uid); return { ...c, author: c.author || (c.by && c.by !== uid && c.name) || name(c.by ?? uid), is_owner: mine || (!!c.by && !!account), mine, drawing: c.drawing ? JSON.parse(c.drawing) : null }; }) };
  }],
  ['POST /versions/:/comments', async ([id], b) => {
    const body = String(b.body ?? '').trim();
    if (!body) throw oops("The comment can't be empty.");
    if (body.length > 5000) throw oops('The comment is too long (5000 characters at most).');
    const parent = b.parent_id && notes(id).find((c) => c.id === b.parent_id);
    if (b.parent_id && !parent) throw oops('That comment is no longer there to reply to.');
    const secret = parent ? parent.internal : b.internal;
    if (secret && !uid) throw oops('Private notes need you to be signed in.');
    const drawing = !parent && b.drawing?.length ? JSON.stringify(b.drawing.map((s) => s.map((p) => p.map((n) => Math.round(n * 1e4) / 1e4)))) : null;
    if (drawing?.length > 150_000) throw oops('That drawing is too detailed to save. Try fewer strokes.');
    const cid = newId();
    await save(secret ? 'mine' : 'comments', { id: cid, version_id: id, parent_id: parent?.id ?? null, by: uid, ...(account?.about && !secret && { name: (await people([uid]))(uid) }), body, t: parent ? null : b.t ?? null, drawing, resolved: false, created_at: Date.now() });
    // Tell a client their comment was answered, if they left an email address.
    const at = [...mem.files.values()].find((f) => f.versions.some((v) => v.id === id));
    if (parent && !secret && account?.mail && !mem.projects.get(at?.project_id)?.restricted && notes(id).some((c) => c.email && (c.id === parent.id || c.parent_id === parent.id))) {
      account.mail('reply', { comment: cid }).then((r) => { if (r.sent) dispatchEvent(new CustomEvent('say', { detail: `${parent.author || 'Your client'} was emailed about your reply` })); }, () => {});
    }
  }],
  ['PATCH /comments/:', ([id], b) => patch(mem.mine.has(id) ? 'mine' : 'comments', id, { resolved: !!b.resolved })],
  ['DELETE /comments/:', async ([id]) => {
    const name = mem.mine.has(id) ? 'mine' : 'comments', c = need(name, id), kids = all(name, (x) => x.parent_id === id);
    if (name === 'comments' && !can.edit) {
      if (c.by !== uid) throw oops('You can only delete your own comments.', 403);
      if (kids.length) throw oops("This comment has replies, so it can't be deleted.");
    }
    for (const k of kids) await drop(name, k.id);
    await drop(name, id);
  }],
  ['GET /shares', () => ({ shares: all('shares', (s) => mem.projects.has(s.project_id) && !mem.projects.get(s.project_id).deleted_at).sort((a, b) => b.created_at - a.created_at).map((s) => ({ ...shareJson(s), project: mem.projects.get(s.project_id).name, paused: !!mem.projects.get(s.project_id).restricted })) })],
  ['POST /shares', async (_, b) => {
    editor();
    const a = b.asset_id ? file(b.asset_id) : null, f = !a && b.folder_id ? folder(b.folder_id) : null, p = project(a?.project_id ?? f?.project_id ?? b.project_id);
    if (!a && !f) throw oops("A whole project can't be shared. Share a folder or a file inside it.");
    if (p.restricted) throw oops('This project is locked. Unlock it in Project settings to share from it.');
    // The plain link to something, for people with an account. There is one for each thing, made the first time it is copied.
    if (b.member) {
      const had = all('shares', (s) => s.member && (a ? s.asset_id === a.id : s.folder_id === f.id && !s.asset_id))[0], usual = mem.mine.get('brand')?.links ?? {};
      return shareJson(had ?? await save('shares', { id: newId(), token: newId() + newId(), member: true, title: (a ?? f).name, project_id: p.id, folder_id: f?.id ?? null, asset_id: a?.id ?? null, pw: null, expires_at: null, allow_download: !!usual.allow_download, allow_comments: usual.allow_comments ?? true, allow_approve: usual.allow_approve ?? true, watermark: !!usual.watermark, created_at: Date.now() }));
    }
    return shareJson(await save('shares', {
      id: newId(), token: newId() + newId(), title: (a ?? f).name, project_id: p.id, folder_id: f?.id ?? null, asset_id: a?.id ?? null,
      pw: null, expires_at: null, allow_download: false, allow_comments: true, allow_approve: true, watermark: false, created_at: Date.now(), ...(await shareFields(b)),
    }));
  }],
  ['PATCH /shares/:', async ([id], b) => { editor(); need('shares', id); return shareJson(await patch('shares', id, await shareFields(b))); }],
  ['DELETE /shares/:', async ([id]) => { editor(); need('shares', id); await drop('shares', id); if (mem.visits.has(id)) await drop('visits', id); }],
  ['GET /trash', () => ({ days: 0, items: Object.entries(TYPES).flatMap(([type, name]) => all(name, (x) => x.deleted_at).map((x) => ({
    type, id: x.id, name: x.name, deleted_at: x.deleted_at, project: type === 'project' ? null : mem.projects.get(x.project_id)?.name, bytes: type === 'asset' ? size(x) : null,
  }))).sort((a, b) => b.deleted_at - a.deleted_at) })],
  ['POST /trash/:/:', ([type, id]) => { editor(); return patch(TYPES[type], id, { deleted_at: Date.now() }); }],
  ['POST /trash/:/:/restore', ([type, id]) => {
    editor();
    const x = need(TYPES[type], id);
    if (type !== 'project') {
      const p = mem.projects.get(x.project_id), blocked = p?.deleted_at ? p : chain(type === 'asset' ? x.folder_id : x.parent_id).find((f) => f.deleted_at);
      if (blocked) throw oops(`Restore “${blocked.name}” first. This was inside it.`);
    }
    return patch(TYPES[type], id, { deleted_at: null });
  }],
  ['DELETE /trash/:/:', async ([type, id]) => { editor(); await head(); if (!need(TYPES[type], id).deleted_at) throw oops('That is not in the trash.', 404); return purge(type, id); }],
].map(([k, run]) => { const [method, path] = k.split(' '); return { method, re: new RegExp(`^${path.replaceAll(':', '([^/]+)')}$`), run }; });

// A decision belongs to the version it was made on, so a new version goes back to "Needs review".
function decide(f, s) {
  if (!STATUSES.includes(s)) throw oops('Unknown status.');
  return save('decisions', { id: f.id, status: s, version: latest(f).id, by: uid, at: Date.now() });
}

export async function api(url, { method = 'GET', body = {} } = {}) {
  if (askReview && url.startsWith('/s/')) return askReview(url, method, body); // someone using a review link
  await start();
  if (broken) throw broken;
  const [path, q] = url.split('?');
  for (const r of routes) {
    const m = r.method === method && path.match(r.re);
    if (m) return (await r.run(m.slice(1), body, new URLSearchParams(q))) ?? {};
  }
  throw oops('Not found', 404);
}

// ---- files
export const fileUrl = (_base, kind, v) => blobUrl(kind === 'media' ? blobOf(v) : v[kind]);
// The address of one of a video's copies.
export const playUrl = (id) => blobUrl(id);
// `short` asks for one of the copies, such as 720. Without it, the original comes down exactly as it was uploaded.
export async function download(base, v, short) {
  if (base && askReview) { location.assign((await askReview(`${base}/download/${v.id}${short ? `?short=${short}` : ''}`, 'GET')).url); return; }
  const copy = short ? v.proxies.find((p) => p.short === short) : !blobOf(v) && v.proxies?.[0], ext = copy ? 'mp4' : v.saved_ext, plain = v.filename.replace(/\.[^.]+$/, '');
  await saveBlob(copy ? copy.id : blobOf(v), ext ? `${plain}${copy ? ` ${copy.short}p` : ''}.${ext}` : v.filename);
}

// Makes a smaller MP4 of a video, here in the browser, and downloads that.
export async function downloadSmaller(base, v, size, tell, going = () => true) {
  const url = base && askReview ? (await askReview(`${base}/download/${v.id}`, 'GET')).url : await blobLink(blobOf(v)), r = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) throw oops("Couldn't fetch that video. Check your connection and try again.");
  const parts = [], reader = r.body.getReader(); let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; if (!going()) { reader.cancel(); return false; } parts.push(value); got += value.length; tell(0.2 * Math.min(1, got / v.size)); }
  const job = { get state() { return going() ? 'uploading' : 'cancelled'; } };
  const made = await smaller(new File(parts, v.filename, { type: 'video/mp4' }), { ...size, item: job, onProgress: (p) => { if (going()) tell(0.2 + 0.8 * p); else job.stop?.(); } }).catch((e) => { if (!going()) return false; throw e; });
  if (made === false || !going()) return false;
  if (!made) throw oops("This browser can't make that size. Try Chrome or Edge on a computer, or download the full quality.");
  await saveData(made.blob, `${safeName(v.filename.replace(/\.[^.]+$/, ''))} ${size.short}p.${made.ext}`);
  return true;
}
// Packs folders and files into one ZIP, here in the browser. `tell` hears how far it is.
export async function downloadZip(base, { folders = [], assets: files = [], name }, tell, going = () => true) {
  let list;
  if (base && askReview) list = (await askReview(`${base}/zip${folders.length ? `?folder=${folders[0]}` : ''}`, 'GET')).files;
  else { await start(); list = gather(folders, files); }
  if (!list.length) throw oops('There are no files in here to download yet.');
  const todo = arrange(list), whole = todo.reduce((n, f) => n + f.size, 0), got = todo.map(() => 0), blobs = [];
  const say = () => tell?.({ files: todo.length, part: whole ? Math.min(1, got.reduce((a, b) => a + b, 0) / whole) : 0 });
  if (whole > 3.8e9) throw oops('That is too much for one ZIP. Download the folders inside it one at a time.');
  const fetchOne = async (f, i) => {
    for (let tries = 0; ; tries++) {
      try {
        const r = await fetch(f.url ?? await blobLink(f.blob), { cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status));
        const parts = [], reader = r.body.getReader(); let crc = 0;
        got[i] = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; if (!going()) { reader.cancel(); return; } crc = crc32(value, crc); parts.push(value); got[i] += value.length; say(); }
        blobs[i] = { blob: new Blob(parts), crc }; return;
      } catch (e) { if (!going()) return; if (tries >= 2) throw oops(`Couldn't fetch “${f.name}”. Check your connection and try again.`); await new Promise((ok) => setTimeout(ok, 1200)); }
    }
  };
  say();
  let next = 0;
  await Promise.all([1, 2, 3, 4].map(async () => { while (next < todo.length && going()) { const i = next++; await fetchOne(todo[i], i); } }));
  if (!going()) return false;
  const zip = zipper(), parts = [];
  todo.forEach((f, i) => { const { blob, crc } = blobs[i]; parts.push(zip.open({ name: f.to, date: f.date, size: blob.size, crc }), blob); zip.close(); });
  parts.push(zip.end());
  await saveData(new Blob(parts, { type: 'application/zip' }), `${safeName(name)}.zip`);
  return true;
}

// Uploading a video happens in two steps when it is big: a light copy goes up first, so it can be
// watched and shared within seconds, then the full-quality file takes its place.
const QUICK = { short: 540, bitrate: 850_000, sound: true }, WORTH_IT = 9e6;

const sizeText = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(n / 1e6))} MB`);
export async function sendFile(item, changed) {
  await start();
  editor();
  if (!assets) throw oops("Uploads aren't available in this view.");
  const stops = (item.stops = new Set());
  const alive = () => { if (item.state !== 'uploading') throw oops('Cancelled'); };
  // What the converter sees of this upload: whether it is still wanted, and how to be stopped.
  const handle = { get state() { return item.state; }, set stop(f) { stops.add(f); }, show: (t) => { item.preview ??= URL.createObjectURL(t); changed(); } };
  // text: what is happening. part: 0 to 1 of the whole job. left: what still has to be sent or made.
  const stage = (text, part, left) => { alive(); item.stage = text; item.done = item.size * part; item.left = left; changed(); };
  const put = async (blob, type, onPart) => {
    const before = item.wire ?? 0;
    for (let tries = 0; ; tries++) {
      try {
        return await assets.upload(blob, { type, ...(account && { progress: (p) => { item.wire = before + p * blob.size; if (item.state === 'uploading') onPart?.(p); }, started: (stop) => { stops.add(stop); } }) });
      } catch (e) {
        alive();
        if (e.code !== 'store_unavailable' || tries >= 3) throw explain(e);
        await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
      }
    }
  };
  const extra = (blob, type, first) => (blob ? assets.upload(blob, { type, first }).catch(() => null) : Promise.resolve(null)); // nice to have, never worth failing for
  const { where, file: src } = item;
  const wipe = (...list) => list.forEach((x) => x && assets.delete(x.id).catch(() => {}));

  const record = async (made, main, thumb, clip, more) => {
    const now = Date.now(), old = where.asset_id && mem.files.get(where.asset_id);
    const v = {
      id: main.id, n: (old ? latest(old).n : 0) + 1, filename: src.name, size: main.sizeBytes, kind: made.kind, thumb: thumb?.id ?? null, thumb_size: thumb?.sizeBytes ?? 0, clip: clip?.id ?? null, clip_size: clip?.sizeBytes ?? 0,
      duration: made.duration ?? null, width: made.width ?? null, height: made.height ?? null, fps: made.fps ?? null, playable: !['file', 'pdf'].includes(made.kind) && !made.blind,
      source_size: made.copy ? src.size : null, saved_short: made.short ?? null, saved_ext: made.ext ?? null, silent: !!made.silent, created_at: now, ...more,
    };
    let id = old?.id;
    try {
      if (old) await patch('files', old.id, { versions: [...old.versions, v], updated_at: now });
      else { id = newId(); await save('files', { id, project_id: where.project_id, folder_id: place(where.project_id, where.folder_id), name: src.name, versions: [v], created_at: now, updated_at: now, deleted_at: null }); }
    } catch (e) { wipe(main, thumb, clip); throw e; }
    return { file: id, version: v.id };
  };

  // Where there is room for it, a video is kept exactly as it is, and lighter copies for watching are made beside it.
  if (assets.open) {
    stage('Reading the file', 0);
    const about = await look(src); alive();
    if (about) return keepWhole(item, about, { handle, stops, stage, explain, alive, changed, extra });
  }

  // Step one, for big videos only.
  if (assets.open === undefined && account) await assets.list().catch(() => {}); // not known yet how much room there is
  if (limits.quick && !item.saved && !assets.open) {
    stage('Reading the file', 0);
    const about = await sizeUp(src, limits).catch(() => null);
    if (about && about.full > WORTH_IT && about.duration > 4) {
      const light = (QUICK.bitrate + 100_000) * about.duration / 8, t0 = Date.now();
      const quick = await lighter(src, { ...QUICK, item: handle, onProgress: (p) => { if (item.state === 'uploading') stage('Preparing', 0.08 * p, { making: p, since: t0, bytes: light }); } });
      alive();
      if (quick && quick.blob.size < about.full * 0.6) {
        if (quick.thumb) handle.show(quick.thumb);
        const clip = preview(quick.blob, quick.duration)?.then((c) => extra(c?.blob, c?.type), () => null) ?? null;
        const small = extra(quick.thumb, 'image/jpeg');
        const main = await put(quick.blob, quick.type, (p) => stage('Uploading', 0.08 + 0.17 * p, { bytes: quick.blob.size * (1 - p) }));
        const [thumb, moving] = await Promise.all([small, clip]);
        if (item.state !== 'uploading') { wipe(main, thumb, moving); throw oops('Cancelled'); }
        item.saved = await record({ ...quick, copy: true }, main, thumb, moving, { draft: true, quick_size: 0 });
        item.quickBytes = main.sizeBytes; item.ready = true; changed(); dispatchEvent(new Event('uploads'));
      }
    }
  }

  // Step two: the file itself.
  const base = item.saved ? 0.25 : 0, t1 = Date.now();
  let made;
  try {
    made = await prepare(src, (text, part = 0) => stage(text.replace(/, \d+%$/, ''), base + (1 - base) * part * 0.5, part ? { making: part / 0.7, since: t1, bytes: src.size * 0.4 } : null), handle, limits);
  } catch (e) { if (e instanceof Refused) e.final = true; throw explain(e); }
  if (made.blob.size > (limits.left ?? Infinity)) throw Object.assign(oops(`There isn't enough space for this file. It needs ${sizeText(made.blob.size)} and you have ${sizeText(limits.left)} left.`), { final: true });
  if (made.thumb) handle.show(made.thumb);
  const from = base + (1 - base) * (made.copy ? 0.35 : 0);
  const small = item.saved ? null : extra(made.thumb, 'image/jpeg');
  const clip = !item.saved && limits.quick && made.kind === 'video' && !made.blind ? preview(made.blob, made.duration)?.then((c) => extra(c?.blob, c?.type), () => null) : null;
  stage('Uploading', from, { bytes: made.blob.size });
  const main = await put(made.blob, made.type, (p) => stage('Uploading', from + (1 - from) * p, { bytes: made.blob.size * (1 - p) }));
  if (item.saved) {
    // Swap it in. The quick copy stays for a few hours, for anyone in the middle of watching it.
    const f = mem.files.get(item.saved.file);
    if (!f) { wipe(main); return; }
    const full = { blob: main.id, size: main.sizeBytes, saved_ext: made.ext ?? null, source_size: made.copy ? src.size : null, saved_short: made.short ?? null, silent: !!made.silent, draft: false }, quick = item.saved.version;
    await patch('files', f.id, { versions: f.versions.map((v) => (v.id !== quick ? v : { ...v, ...full, quick_size: item.quickBytes ?? 0, swapped: Date.now() })) });
    // Copies made in the meantime get the full quality too.
    for (const c of all('files', (x) => x.versions.some((v) => v.copy && v.blob === quick))) await patch('files', c.id, { versions: c.versions.map((v) => (v.copy && v.blob === quick ? { ...v, ...full } : v)) });
  } else {
    const [thumb, moving] = await Promise.all([small, clip]);
    if (item.state !== 'uploading') { wipe(main, thumb, moving); throw oops('Cancelled'); }
    await record(made, main, thumb, moving);
  }
  measure();
}
// Sends the original at once, while the copies are being made and sent beside it. The video can be watched as soon as the
// first of them has arrived. `item.kept` remembers what is done, so pressing Resume only does the rest.
const underway = new Map(); // files still being prepared here, and how to stop that
async function keepWhole(item, about, { handle, stops, stage, alive, changed, extra }) {
  const { where, file: src } = item, left = limits.left ?? Infinity, kept = (item.kept ??= { raw: null, proxies: [], thumb: null, clip: null, id: newId(), file: null });
  if (!kept.raw && src.size > left) throw Object.assign(oops(`There isn't enough space for this file. It needs ${sizeText(src.size)} and you have ${sizeText(left)} left.`), { final: true });
  const todo = copiesFor(about, src.size, left - (kept.raw ? 0 : src.size)).filter((x) => !kept.proxies.some((p) => p.short === x.short));
  const wire = new Map(); let over = false;
  // What people see is the original going up. Everything that happens beside it, or after it, is just "Preparing".
  const tell = () => {
    if (over || item.state !== 'uploading') return;
    let sent = 0; for (const n of wire.values()) sent += n; item.wire = sent;
    const raw = kept.raw ? src.size : wire.get('raw') ?? 0;
    item.prep = raw >= src.size;
    stage(raw < src.size ? 'Uploading' : 'Preparing', Math.min(1, raw / (src.size || 1)), { bytes: Math.max(0, src.size - raw) });
  };
  const way = (k) => ({ progress: (n) => { wire.set(k, n); tell(); }, started: (f) => { stops.add(f); } });
  // One change to the record at a time, in order.
  let turn = Promise.resolve();
  const write = () => (turn = turn.then(async () => {
    if (item.state !== 'uploading') return;
    const playable = kept.proxies.length > 0 || (about.raw && !!kept.raw); if (!playable && !kept.raw) return;
    const now = Date.now(), old = where.asset_id && mem.files.get(where.asset_id), had = kept.file && mem.files.get(kept.file);
    const v = {
      id: kept.id, copy: true, blob: kept.raw?.id ?? null, n: 1, filename: src.name, size: src.size, kind: 'video', raw: about.raw, draft: !kept.raw, proxies: [...kept.proxies].sort((a, b) => b.short - a.short),
      thumb: kept.thumb?.id ?? null, thumb_size: kept.thumb?.sizeBytes ?? 0, clip: kept.clip?.id ?? null, clip_size: kept.clip?.sizeBytes ?? 0, duration: about.duration, width: about.width, height: about.height, fps: about.fps, playable, silent: about.silent, created_at: now, ...(!kept.ready && { prep: now }),
    };
    if (had) await patch('files', had.id, { versions: had.versions.map((x) => (x.id === v.id ? { ...v, n: x.n, created_at: x.created_at } : x)) });
    else if (kept.file) { item.state = 'cancelled'; cancelFile(item); throw oops('Cancelled'); } // deleted meanwhile, so the rest isn't wanted either
    else if (old) { await patch('files', old.id, { versions: [...old.versions, { ...v, n: latest(old).n + 1 }], updated_at: now }); kept.file = old.id; }
    else { const id = newId(); await save('files', { id, project_id: where.project_id, folder_id: place(where.project_id, where.folder_id), name: src.name, versions: [v], created_at: now, updated_at: now, deleted_at: null }); kept.file = id; }
    // Copies somebody made of it meanwhile get the rest as well.
    for (const c of all('files', (x) => x.versions.some((y) => y.from === v.id))) await patch('files', c.id, { versions: c.versions.map((y) => (y.from === v.id ? { ...y, blob: v.blob, draft: v.draft, proxies: v.proxies, thumb: v.thumb, clip: v.clip, playable, ...(!v.draft && { from: undefined }) } : y)) });
    item.fileId = kept.file; underway.set(kept.file, () => { item.state = 'cancelled'; cancelFile(item); });
    if (playable && !item.ready) { item.ready = true; changed(); dispatchEvent(new Event('uploads')); }
  }));
  const original = async () => {
    if (kept.raw) return;
    for (let tries = 0; ; tries++) {
      try { kept.raw = await assets.upload(src, { type: about.type, ...way('raw'), progress: (p) => { wire.set('raw', p * src.size); tell(); } }); break; } catch (e) { alive(); if (e.code !== 'store_unavailable' || tries >= 3) throw explain(e); await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1))); }
    }
    tell(); await write();
  };
  const face = async () => { if (!kept.thumb) { const pic = await still(src, about.duration).catch(() => null); if (pic) { handle.show(pic); kept.thumb = await extra(pic, 'image/jpeg', true); if (kept.file) await write(); } } };
  const lighterOnes = async () => {
    await face().catch(() => {});
    if (!kept.clip && about.decodes && about.duration > 4) { const c = await preview(src, about.duration).catch(() => null); alive(); kept.clip = c?.blob ? await extra(c.blob, c.type, true) : null; }
    if (!todo.length) return;
    const open = (type, weight) => { const k = Symbol(); return assets.open(type, { ...way(k), first: true, weight }); };
    const each = async (x, made) => { const k = Symbol(), done = made.sent ?? await assets.upload(made.blob, { type: made.type, first: true, ...way(k), progress: (p) => { wire.set(k, p * made.blob.size); tell(); } }); if (kept.gone) { assets.delete(done.id).catch(() => {}); return; } kept.proxies.push({ short: x.short, id: done.id, size: done.sizeBytes }); await write(); };
    // Without copies the original is still safe and, for most videos, plays by itself. So trouble here is never shown, only tried again.
    for (let tries = 0; ; tries++) {
      const rest = todo.filter((x) => !kept.proxies.some((p) => p.short === x.short));
      if (!rest.length) return;
      try { return await copies(src, rest, { item: handle, open, each }); } catch (e) { alive(); console.warn('copies:', e?.message); if (e?.code !== 'store_unavailable' || tries >= 3) return; await new Promise((ok) => setTimeout(ok, 3000 * (tries + 1))); }
    }
  };
  const both = [original(), lighterOnes()];
  try {
    await Promise.all(both); kept.ready = true; await write(); await turn; underway.delete(kept.file);
  } catch (e) {
    underway.delete(kept.file);
    over = true;
    for (const f of stops) { try { f(); } catch { /* already finished */ } }
    await turn.catch(() => {});
    if (item.state === 'cancelled') undo(both, kept);
    item.prep = false;
    throw e;
  }
  over = true; measure();
}
// Nothing of a cancelled upload stays, not even a small picture that was just arriving.
async function undo(running, kept) {
  kept.gone = true; // what still arrives after this is thrown away at the door
  await Promise.allSettled(running);
  const f = kept.file && mem.files.get(kept.file);
  if (f) await (f.versions.length > 1 ? patch('files', f.id, { versions: f.versions.filter((v) => v.id !== kept.id) }) : drop('files', f.id)).catch(() => {});
  for (const x of [kept.raw, kept.thumb, kept.clip, ...kept.proxies]) if (x) assets.delete(x.id).catch(() => {});
  measure();
}
export const cancelFile = (item) => {
  // One that stopped by itself stays when it can already be watched. Otherwise what had arrived is cleared away.
  if (item.kept && !item.kept.file && item.error) undo([], item.kept);
  item.stops?.forEach((f) => { try { f(); } catch { /* already finished */ } }); };

// Clears away quick copies that were replaced a while ago.
async function sweep() {
  if (!can.edit || !assets) return;
  for (const p of [...mem.projects.values()]) if (p.art && p.look !== 'art') await patch('projects', p.id, { art: null }).catch(() => {}); // a cover picture nobody uses
  for (const f of [...mem.files.values()]) {
    const old = f.versions.filter((v) => v.blob && v.quick_size && Date.now() - v.swapped > 4 * 3600_000);
    if (!old.length) continue;
    try {
      for (const v of old) if (!inUse(v.id, new Set([f.id]))) await assets.delete(v.id);
      await patch('files', f.id, { versions: need('files', f.id).versions.map((v) => (old.some((o) => o.id === v.id) ? { ...v, quick_size: 0 } : v)) });
    } catch { return; } // next time
  }
}
