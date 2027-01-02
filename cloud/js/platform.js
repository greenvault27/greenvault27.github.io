// What the page gets from Supabase when it runs as its own website: accounts, saved data and files.
// It offers the same small set of tools claude.ai gives the hosted version, so the rest is shared.
import { SUPABASE_URL, SUPABASE_KEY, GOOGLE_CLIENT_ID, REGION } from '../config.js';

// Shown inside another site, the page could be used to trick people into clicking things, so it stays empty there.
if (window.top !== window.self) { document.documentElement.replaceChildren(); throw new Error('Green Vault only opens in its own window.'); }

export const claudeTags = false;
export const limits = {
  // With the big storage a file may be as large as the room that is left. Without it, 50 MB is the most.
  get file() { return big ? 5e12 : 50 * 1024 ** 2; }, get left() { return big ? room.left : Infinity; }, target: 44e6, art: 130_000, any: true, quick: true, note: 'Any type of file and any length of video, as long as you have space.', get keep() { try { return !!JSON.parse(localStorage.getItem('prefs'))?.keep; } catch { return false; } } };
export const signedOut = 'Please log in.';
const DAY = 2 * 86_400;
let room = { used: 0, max: 1e9, left: 1e9 }; // this account's share of the storage
// Supabase's direct address for files, which is quicker for large uploads. If it can't be reached, the usual one is used.
let STORAGE = SUPABASE_URL.replace(/^https:\/\/([a-z0-9]+)\.supabase\.co$/, 'https://$1.storage.supabase.co');

// The link from a "choose a new password" email. It leaves the address bar at once, so it isn't kept in the history.
let secret = /^#reset-([a-f0-9]{64})$/.exec(location.hash)?.[1] ?? null;
if (secret) history.replaceState(null, '', location.pathname);
addEventListener('hashchange', () => { if (/^#reset-[a-f0-9]{64}$/.test(location.hash)) location.reload(); });
// Back from the payment page.
const paid = /[?&]paid=1/.test(location.search);
if (paid) history.replaceState(null, '', `${location.pathname}#settings-billing`);
const sb = globalThis.supabase.createClient(SUPABASE_URL || 'https://not-set-up.invalid', SUPABASE_KEY || 'none', { auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const work = (name) => `${SUPABASE_URL}/functions/v1/${name}${REGION ? `?forceFunctionRegion=${REGION}` : ''}`;
const session = async () => (await sb.auth.getSession()).data.session;
const say = (m, status) => Object.assign(new Error(m), { status });
const OFFLINE = "Can't reach your vault. Check your connection and try again.";
const lost = (e) => /fetch|network|load failed/i.test(e?.message || '') || e?.status === 0;

sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') { forget().finally(() => { location.hash = ''; location.reload(); }); } });

// ---- accounts
export const account = {
  get resetting() { return !!secret; },
  holding: !!secret, // still choosing a password, so the vault stays shut
  async isNew() { const { data, error } = await sb.rpc('vault_is_open'); if (error) throw say(OFFLINE); return data; },
  async door(body, sorry, token) {
    const r = await fetch(work('signup'), { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) }).catch(() => { throw say(OFFLINE); });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw say(b.error || sorry, r.status);
    return b;
  },
  // Sends a code by email. The password only goes along when this is the first account of a vault without a mailbox.
  sendCode: ({ action, name, email, password, first }) => account.door({ action, name, email, ...(action === 'start' && first && { password }) }, "The code couldn't be sent. Try again in a moment."),
  async confirm({ email, code, what }) {
    const wrong = "That code isn't right, or it is too old. Check it, or ask for a new one.", { token, type } = await account.door({ action: 'confirm', email, code, what }, wrong);
    account.holding = true; account.done = false;
    const { error } = await sb.auth.verifyOtp({ token_hash: token, type });
    if (error) throw say(lost(error) ? OFFLINE : wrong);
  },
  async logIn({ email, password }) {
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw say(lost(error) ? OFFLINE : error.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : 'That email and password don\'t match.');
  },
  // Long enough, and not one of the passwords thieves try first. Only the first 5 characters of its fingerprint are sent to
  // the list of leaked passwords, so nobody learns the password. If the list can't be reached, that part is skipped.
  async strong(password) {
    if (password.length < 10) throw say('Use at least 10 characters for your password.');
    const mark = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password))), (n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    const list = await fetch(`https://api.pwnedpasswords.com/range/${mark.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' }, referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? r.text() : ''), () => '');
    if (list.split('\n').some((l) => { const [rest, n] = l.trim().split(':'); return rest === mark.slice(5) && Number(n) > 0; })) throw say('This password is known from data leaks. Choose another one.');
  },
  // Things only someone who is logged in can ask for.
  async mine(body) { return account.door(body, 'Something went wrong. Try again.', (await session())?.access_token); },
  async changePassword({ current, password }) { await account.strong(password); await account.mine({ action: 'change', current, password }); await account.logIn({ email: await account.email(), password }); }, // the change ended every login, this one too
  sendLink: () => account.mine({ action: 'link' }),
  logOutOthers: () => account.mine({ action: 'others' }),
  async reset(password) { const { email } = await account.door({ action: 'reset', secret, password }, 'Something went wrong. Try again.'); secret = null; await account.logIn({ email, password }); },
  forgetLink() { secret = null; },
  async setPassword(password) {
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw say(error.code === 'same_password' ? 'Choose a password you haven\'t used here before.' : /proof of who/i.test(error.message) || error.code === 'unexpected_failure' ? 'That took too long. Ask for a new code.' : lost(error) ? OFFLINE : error.message);
  },
  // Wakes the sender up while someone is still typing.
  wake: () => { account.door({ action: 'status' }, '').catch(() => {}); },
  async finish({ name, password }) { const { error } = await sb.auth.updateUser({ password, data: { name } }); if (error) throw say(error.code === 'weak_password' ? error.message : lost(error) ? OFFLINE : error.message); },
  async setName(name) { const { error } = await sb.auth.updateUser({ data: { name } }); if (error) throw say(OFFLINE); },
  async email() { return (await session())?.user.email; },
  // Google's own button. What it hands back only works together with a secret this page made up.
  google: GOOGLE_CLIENT_ID ? async (place, light, done, fail) => {
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('');
    const nonce = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))), (n) => n.toString(16).padStart(2, '0')).join('');
    const id = await loadGoogle();
    id.initialize({ client_id: GOOGLE_CLIENT_ID, nonce, context: 'signin', use_fedcm_for_button: true, callback: async ({ credential }) => {
      try {
        const { token, type, name } = await account.door({ action: 'google', credential, secret }, "Google sign-in didn't work. Try again.");
        const { error } = await sb.auth.verifyOtp({ token_hash: token, type });
        if (error) throw say(lost(error) ? OFFLINE : "Google sign-in didn't work. Try again.");
        if (name) await sb.auth.updateUser({ data: { name } });
        await done();
      } catch (e) { fail(e); }
    } });
    id.renderButton(place, { theme: light ? 'outline' : 'filled_black', size: 'large', text: 'continue_with', logo_alignment: 'center', width: Math.min(400, Math.round(place.clientWidth)) });
  } : null,
  signOut: () => sb.auth.signOut({ scope: 'local' }),
  // Email alerts. "ready" means the vault has a mailbox to send from.
  mail: (action, extra = {}) => asked('notify', { action, ...(vid !== uid && { vault: vid }), ...extra }, "Couldn't send the email. Try again."),
  // Plans and payments, and the people invited into your vault.
  justPaid: paid,
  async billing(action, extra = {}) { const b = await asked('billing', { action, ...extra }); if (b.prices) about(true).catch(() => {}); return b; },
  async team(action, extra = {}) { const b = await asked('team', { action, ...extra }); if (action !== 'list') await about(true).catch(() => {}); return b; },
  // Which vaults you can open, who is in them, and invitations waiting for an answer.
  about: () => about(), get vault() { return vid; },
  async openVault(id) { try { if (id && id !== uid) localStorage.setItem(`vault:${uid}`, id); else localStorage.removeItem(`vault:${uid}`); } catch { /* storage is off */ } await forget().catch(() => {}); location.hash = ''; location.reload(); },
  async mailOn() { return !(await session())?.user.user_metadata.mail_off; },
  async setMail(on) { const { error } = await sb.auth.updateUser({ data: { mail_off: !on } }); if (error) throw say(OFFLINE); },
};

// ---- saved data: every list is loaded once, then kept up to date across your devices
const LISTS = ['projects', 'folders', 'files', 'decisions', 'comments', 'mine', 'shares', 'visits'];
const store = Object.fromEntries(LISTS.map((k) => [k, new Map()])), hear = Object.fromEntries(LISTS.map((k) => [k, new Set()]));
let uid = null, vid = null, loading = null, lastLoad = 0; // vid: the vault that is open, which is your own or one you were invited to
const own = () => vid === uid;
// Your private notes stay in your own vault, whichever one you are working in. Each vault remembers separately what you have seen.
const home = (kind) => (kind === 'mine' ? uid : vid), idIn = (kind, id) => (kind === 'mine' && id === 'seen' && !own() ? `seen-${vid}` : id);
function keepRow(into, r) {
  if (own()) { into[r.kind]?.set(r.id, r.data); return; }
  if (r.kind !== 'mine') { if (r.owner === vid) into[r.kind]?.set(r.id, r.data); return; }
  if (r.owner === vid ? r.id === 'brand' : r.id !== 'brand' && !r.id.startsWith('seen')) into.mine.set(r.id, r.data);
  if (r.owner === uid && r.id === `seen-${vid}`) into.mine.set('seen', r.data);
}
const snap = (kind) => ({ docs: [...store[kind]].map(([id, data]) => ({ id, exists: true, data: () => data })), metadata: { fromCache: false, hasPendingWrites: false } });
// Lists are shown at once; links to pictures and videos are filled in a moment later if they are missing.
function tell(kind) {
  hear[kind].forEach((f) => f(snap(kind)));
  remember();
  if (kind === 'files') sign().then((n) => { if (n) hear.files.forEach((f) => f(snap('files'))); }).catch(() => {});
}

// A copy of your lists stays in this browser until you log out, so the vault opens immediately next time.
const shelf = new Promise((ok) => { try { const r = indexedDB.open('green-vault', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch { ok(null); } });
const kv = async (mode, run) => { const d = await shelf; return d && new Promise((ok) => { const r = run(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); };
let writing = 0;
function remember() {
  if (!fresh.done) return;
  clearTimeout(writing);
  writing = setTimeout(() => kv('readwrite', (s) => s.put({ uid, vid, store, links: [...links] }, 'vault')).catch(() => {}), 800);
}
const forget = () => { clearTimeout(writing); fresh.done = false; return kv('readwrite', (s) => s.clear()); };
async function recall() {
  const c = await kv('readonly', (s) => s.get('vault'));
  if (c?.uid !== uid || (c.vid ?? uid) !== vid) return false;
  for (const k of LISTS) if (c.store[k]) store[k] = c.store[k];
  for (const [id, l] of c.links) if (l.until > Date.now() + 3600_000) links.set(id, l);
  return true;
}
// Changes wait for the newest lists, so an old copy can never overwrite something newer.
const fresh = { done: false }; fresh.ready = new Promise((ok, no) => { fresh.ok = ok; fresh.no = no; }); fresh.ready.catch(() => {});
const code = (c, m) => Object.assign(new Error(m || c), { code: c });
const fault = (e) => (lost(e) ? code('unavailable') : /jwt|token/i.test(e.message || '') || e.status === 401 ? code('upstream_auth') : code('invalid_argument', e.message));

const going = new Map();
async function load() {
  const next = Object.fromEntries(LISTS.map((k) => [k, new Map()]));
  for (let from = 0; ; from += 1000) {
    const all = sb.from('items').select('owner,kind,id,data'), { data, error } = await (own() ? all.eq('owner', uid) : all.or(`owner.eq.${vid},and(owner.eq.${uid},kind.eq.mine)`)).order('owner').order('kind').order('id').range(from, from + 999);
    if (error) throw fault(error);
    for (const r of data) keepRow(next, r);
    if (data.length < 1000) break;
  }
  for (const [mark, data] of going) { const [kind, id] = mark.split('/'); next[kind].set(id, data); } // still on its way to the server
  Object.assign(store, next); lastLoad = Date.now();
  fresh.done = true; fresh.ok();
  LISTS.forEach(tell);
}
async function open() {
  const newest = load();
  if (await Promise.race([recall(), newest.then(() => false)])) { newest.catch(() => setTimeout(() => load().catch(() => {}), 4000)); return; }
  await newest;
}
function live() {
  sb.channel('items').on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, ({ eventType, new: now, old }) => {
    const r = eventType === 'DELETE' ? old : now;
    if (!store[r.kind] || (r.owner !== vid && (r.owner !== uid || r.kind !== 'mine'))) return;
    if (eventType === 'DELETE') { if (r.owner === home(r.kind)) store[r.kind].delete(r.id); } else if (now.data) keepRow(store, now); else return void load().catch(() => {});
    tell(r.kind);
  }).subscribe();
  // Phones pause pages in the background, so catch up when you come back.
  const back = () => { if (!document.hidden && Date.now() - lastLoad > 15_000) load().catch(() => {}); };
  document.addEventListener('visibilitychange', back); addEventListener('online', back);
  setInterval(() => { if (!document.hidden) sign(true).catch(() => {}); }, 600_000);
}
const parse = (path) => (path.startsWith('data/users/') ? ['mine', path.split('/')[3]] : path.split('/'));
const db = {
  newest: () => load(),
  collection: (path) => { const [kind] = parse(path); const c = { limit: () => c, onSnapshot(next, fail) { hear[kind].add(next); (loading ??= open().catch((e) => { loading = null; throw e; })).then(() => next(snap(kind)), fail); } }; return c; },
  doc: (path) => {
    const [kind, id] = parse(path);
    return {
      // Shown straight away, then saved; put back as it was if saving fails.
      async set(data) {
        // Something new can't overwrite anything, so it doesn't wait for the newest lists.
        if (store[kind].has(id)) await fresh.ready;
        const had = store[kind].get(id), mark = `${kind}/${id}`;
        store[kind].set(id, data); going.set(mark, data); tell(kind);
        const { error } = await sb.from('items').upsert({ owner: home(kind), kind, id: idIn(kind, id), data, updated_at: new Date().toISOString() }, { onConflict: 'owner,kind,id' });
        if (going.get(mark) === data) going.delete(mark);
        if (error) { if (store[kind].get(id) === data) { if (had) store[kind].set(id, had); else store[kind].delete(id); tell(kind); } throw fault(error); }
      },
      async delete() { await fresh.ready; const { error } = await sb.from('items').delete().eq('owner', home(kind)).eq('kind', kind).eq('id', idIn(kind, id)); if (error) throw fault(error); store[kind].delete(id); tell(kind); },
    };
  },
};

// ---- files: private, shown through links that stop working after a day
// New files go to the big storage once the vault has one; older ones stay where they are. The id says which.
const isBig = (id) => id.startsWith('r-');
let big = null; // whether there is a big storage, asked once
async function files(body, again = true) {
  const s = await session(); if (!s) throw code('upstream_auth');
  if (!own() && !body.vault) body = { ...body, vault: vid };
  const r = await fetch(work('files'), { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!r || r.status >= 500 && r.status !== 507) { if (again) return files(body, false); throw code(r ? 'upstream_error' : 'store_unavailable'); }
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw code({ 401: 'upstream_auth', 403: 'invalid_argument', 409: 'store_unavailable', 413: 'too_large', 429: 'rate_limited', 507: 'quota_or_state' }[r.status] ?? 'upstream_error', b.error);
  return b;
}
async function measure() {
  const b = await files({ action: 'room' }).catch((e) => { if (big) throw e; return { ready: null }; }); // not known yet: asked again before the next upload
  big = b.ready;
  if (!big) { const { data, error } = await sb.rpc('vault_room'); if (error) throw fault(error); room = data; } else room = { used: b.used, max: b.max, left: b.left };
}
// ---- large files go up in parts, several at once. A part that fails is sent again by itself, so a dropped connection
// costs seconds instead of the whole upload.
const LANES = 6; let busy = 0; const waiting = [];
const lane = async (first) => { if (busy >= LANES) await new Promise((ok) => (first ? waiting.unshift(ok) : waiting.push(ok))); else busy++; };
const leave = () => { const next = waiting.shift(); if (next) next(); else busy--; };
const online = () => (navigator.onLine ? Promise.resolve() : new Promise((ok) => addEventListener('online', ok, { once: true })));
function sender(type, size, { progress, started, first } = {}) {
  const tags = new Map(), live = new Map(), jobs = new Set(), stops = new Set();
  let id = null, sent = 0, error = null, asked = [], timer = 0;
  const begun = files({ action: 'begin', type, size }).then((b) => { id = b.id; if (error) drop(); });
  const tell = () => { let n = sent; for (const x of live.values()) n += x; progress?.(n); };
  function fail(e) { if (error) return; error = e; for (const s of stops) s(); if (id) drop(); }
  const drop = () => { files({ action: 'delete', id }).catch(() => {}); };
  started?.(() => fail(code('cancelled')));
  begun.catch(fail);
  // Addresses are asked for in groups, so many parts cost one trip.
  const flush = async () => {
    const list = asked.splice(0, 50); timer = asked.length ? setTimeout(flush, 0) : 0;
    try { await begun; const got = new Map((await files({ action: 'parts', id, parts: list.map((x) => [x.n, x.bytes]) })).urls); for (const x of list) x.ok(got.get(x.n)); } catch (e) { for (const x of list) x.no(e); }
  };
  const address = (n, bytes) => new Promise((ok, no) => { asked.push({ n, bytes, ok, no }); timer ||= setTimeout(flush, 5); });
  async function one(n, data) {
    let url = null;
    for (let tries = 0; ; tries++) {
      if (error) throw error;
      let x = null, stop = null;
      try {
        url ??= await address(n, data.size);
        x = await send('PUT', url, {}, data, { progress: (p) => { live.set(n, p * data.size); tell(); }, started: (f) => { stop = f; stops.add(f); } });
      } catch (e) { if (!['store_unavailable', 'upstream_error'].includes(e.code) || tries >= 8) throw e; } finally { stops.delete(stop); live.delete(n); }
      if (error) throw error;
      const tag = x?.status === 200 && x.getResponseHeader('etag');
      if (tag) { tags.set(n, tag); sent += data.size; tell(); return; }
      if (tries >= 8) throw code(x?.status ? 'upstream_error' : 'store_unavailable', 'The file was refused.');
      if (x?.status) url = null; // an address can run out while a computer sleeps
      await online(); await new Promise((ok) => setTimeout(ok, Math.min(12_000, 600 * 2 ** tries)));
    }
  }
  return {
    get error() { return error; }, fail,
    // Resolves as soon as the part has a place in line, so whatever makes the parts can slow down when the line is full.
    async add(n, data) { await lane(first); if (error) { leave(); throw error; } const job = one(n, data).catch(fail).finally(() => { leave(); jobs.delete(job); }); jobs.add(job); },
    async end() {
      await begun.catch(() => {}); while (jobs.size && !error) await Promise.race(jobs);
      if (error) throw error;
      try {
        const { size: whole } = await files({ action: 'finish', id, tags: [...tags] });
        room.used += whole; room.left -= whole;
        return { id, sizeBytes: whole, contentType: type };
      } catch (e) { fail(e); throw e; }
    },
  };
}
async function inParts(blob, type, { progress, started, first }) {
  const line = sender(type, blob.size, { first, progress: (n) => progress?.(n / blob.size), started }), step = Math.max((blob.size > 400e6 ? 16 : 8) * 1024 ** 2, Math.ceil(blob.size / 9000));
  for (let at = 0, n = 1; at < blob.size; at += step, n++) await line.add(n, blob.slice(at, at + step));
  return line.end();
}
// The first part is kept until the end, because a video's size is written there last.
const EARLY = 8 * 1024 ** 2, LATER = 32 * 1024 ** 2, edge = (i) => (i <= 200 ? i * EARLY : 200 * EARLY + (i - 200) * LATER), partAt = (p) => (p < 200 * EARLY ? Math.floor(p / EARLY) : 200 + Math.floor((p - 200 * EARLY) / LATER));
function whileMaking(type, how) {
  const line = sender(type, 0, how), parts = new Map(); let end = 0, gone = 1; // gone: parts from 1 up to here have been sent
  const part = (i) => { if (i && i < gone) throw line.fail(code('upstream_error', 'The video was written out of order.')) ?? line.error; if (!parts.has(i)) parts.set(i, new Uint8Array(edge(i + 1) - edge(i))); return parts.get(i); };
  const writable = new WritableStream({
    async write({ data, position }) {
      if (line.error) throw line.error;
      for (let at = 0; at < data.length;) { const p = position + at, i = partAt(p), room = edge(i + 1) - p, bit = data.subarray(at, at + room); part(i).set(bit, p - edge(i)); at += bit.length; }
      end = Math.max(end, position + data.length);
      while (end >= edge(gone + 1)) { const i = gone++, whole = parts.get(i); parts.delete(i); await line.add(i + 1, new Blob([whole])); }
    },
  });
  return {
    writable, get error() { return line.error; }, drop: () => line.fail(code('cancelled')),
    async done() { for (const i of [...parts.keys()].sort((a, b) => a - b)) { const size = Math.min(edge(i + 1), end) - edge(i); if (size > 0) await line.add(i + 1, new Blob([parts.get(i).subarray(0, size)])); parts.delete(i); } return line.end(); },
  };
}
// Sends a file to an address and says how far it is.
const send = (method, url, headers, blob, { progress, started }) => new Promise((ok) => {
  const x = new XMLHttpRequest();
  x.open(method, url);
  for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
  x.upload.onprogress = (e) => progress?.(e.loaded / e.total);
  x.onloadend = () => ok(x);
  started?.(() => x.abort());
  x.send(blob);
});
const links = new Map(), path = (id) => `${vid}/${id}`;
async function sign(soon) {
  await fresh.ready.catch(() => {});
  const want = [...store.files.values()].flatMap((f) => f.versions.flatMap((v) => [v.blob ?? (v.copy ? null : v.id), v.thumb, v.clip, ...(v.proxies || []).map((p) => p.id)])).filter((id) => id && (!links.has(id) || (soon && links.get(id).until < Date.now() + 6 * 3600_000)));
  const parts = []; for (let i = 0; i < want.length; i += 100) parts.push(signSome(want.slice(i, i + 100)));
  await Promise.all(parts);
  if (want.length) remember();
  return want.length;
}
async function signSome(all) {
  const ids = all.filter((id) => !isBig(id)), more = all.filter(isBig);
  await Promise.all([ids.length && signOld(ids), more.length && files({ action: 'links', ids: more }).then((b) => { for (const [id, url] of b.urls || []) links.set(id, { url, until: Date.now() + b.seconds * 1000 }); })]);
}
async function signOld(ids) {
  const { data, error } = await sb.storage.from('vault').createSignedUrls(ids.map(path), DAY);
  if (error) throw fault(error);
  data.forEach((d, i) => { if (d.signedUrl) links.set(ids[i], { url: d.signedUrl, until: Date.now() + DAY * 1000 }); });
}
export const blobUrl = (id) => links.get(id)?.url ?? ''; // empty until the link arrives
export async function saveBlob(id, filename) {
  if (isBig(id)) { const b = await files({ action: 'download', id, name: filename }).catch(() => null); if (!b?.url) throw say("Couldn't fetch that file. Refresh and try again."); return location.assign(b.url); }
  const { data, error } = await sb.storage.from('vault').createSignedUrl(path(id), 300, { download: filename });
  if (error) throw say(lost(error) ? OFFLINE : "Couldn't fetch that file. Refresh and try again.");
  location.assign(data.signedUrl);
}
export async function blobLink(id) {
  if (links.get(id)?.until > Date.now() + 600_000) return links.get(id).url;
  await signSome([id]);
  return links.get(id)?.url;
}
export async function saveData(blob, filename) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 600_000);
}
const assets = {
  async upload(blob, { type, ...how } = {}) {
    if (big === null) await measure();
    if (blob.size > limits.file) throw code('too_large', 'This file is over 50 MB.');
    if (blob.size > room.left) throw code('quota_or_state');
    if (big && blob.size > 12e6) return inParts(blob, type, how);
    if (big) {
      const { id, url, headers } = await files({ action: 'put', size: blob.size, type });
      const x = await send('PUT', url, headers, blob, how);
      if (x.status !== 200) { files({ action: 'delete', id }).catch(() => {}); throw code(x.status ? 'upstream_error' : 'store_unavailable', 'The file was refused.'); }
      await files({ action: 'done', id });
      room.used += blob.size; room.left -= blob.size;
      return { id, sizeBytes: blob.size, contentType: type };
    }
    const id = crypto.randomUUID().replaceAll('-', ''), s = await session();
    if (!s) throw code('upstream_auth');
    const x = await send('POST', `${STORAGE}/storage/v1/object/vault/${path(id)}`, { apikey: SUPABASE_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': type || 'application/octet-stream', 'Cache-Control': 'max-age=31536000' }, blob, how);
    if (!x.status && STORAGE !== SUPABASE_URL) STORAGE = SUPABASE_URL;
    if (x.status < 200 || x.status >= 300) throw code(!x.status ? 'store_unavailable' : x.status === 401 ? 'upstream_auth' : x.status === 413 ? 'too_large' : /row-level|policy/i.test(x.responseText) ? 'quota_or_state' : 'upstream_error', 'The file was refused.');
    room.used += blob.size; room.left -= blob.size;
    return { id, sizeBytes: blob.size, contentType: type };
  },
  // For a video that is still being made: takes it piece by piece.
  get open() { return big ? whileMaking : undefined; },
  async list() { await measure(); return { usage: { bytes: room.used, maxBytes: room.max } }; },
  async delete(id) { if (isBig(id)) { await files({ action: 'delete', id }); links.delete(id); return { deleted: true }; } const { error } = await sb.storage.from('vault').remove([path(id)]); if (error) throw fault(error); links.delete(id); return { deleted: true }; },
};

// Asks one of the functions something, as the person who is logged in.
async function asked(name, body, sorry = 'Something went wrong. Try again.') {
  const s = await session();
  const r = await fetch(work(name), { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${s?.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { throw say(OFFLINE); });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw say(b.error || sorry, r.status);
  return b;
}
let known = null;
function about(anew) {
  if (known && !anew && Date.now() - known.at < 60_000) return known.ask;
  const me = { at: Date.now() };
  me.ask = sb.rpc('my_vaults').then(({ data, error }) => {
    if (error) { if (known === me) known = null; throw fault(error); }
    // No longer invited, or the plan that made room for you ended: back to your own vault.
    if (!own() && !data.vaults.some((v) => v.id === vid)) { account.openVault(null); return new Promise(() => {}); }
    return { ...data, vault: vid, role: own() ? 'owner' : 'member' };
  });
  return (known = me).ask;
}
const user = {
  id: async () => uid, canEdit: async () => true, can: async () => true,
  profiles: async (ids) => {
    const others = ids.filter((id) => id !== uid), people = others.length ? (await about().catch(() => null))?.people ?? {} : {};
    return { ...Object.fromEntries(others.filter((id) => people[id]).map((id) => [id, { name: people[id] }])), [uid]: { name: (await session())?.user.user_metadata.name || '' } };
  },
};
export async function use(name) {
  const s = await session();
  if (!s || (account.holding && !account.done)) return null;
  if (!uid) {
    uid = s.user.id; vid = uid; try { const v = localStorage.getItem(`vault:${uid}`); if (/^[0-9a-f-]{36}$/.test(v)) vid = v; } catch { /* storage is off */ }
    live(); about().catch(() => {});
  }
  return { db, assets, user }[name] ?? null;
}

// ---- review links: clients have no account, so the "review" function answers for them
export const shares = true;
const keep = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch { /* storage is off */ } return v ?? ''; };
let guest = keep('guest');
if (!guest) { guest = Array.from(crypto.getRandomValues(new Uint8Array(20)), (n) => n.toString(16).padStart(2, '0')).join(''); keep('guest', guest); }
const grants = new Map();
const ahead = new Map(); // the first answer already holds what the page asks for next
export async function askReview(url, method, body) {
  if (method === 'GET' && ahead.has(url)) { const b = ahead.get(url); ahead.delete(url); return b; }
  const [, token, rest] = /^\/s\/([^/?]+)(.*)$/.exec(url), pass = `review:${token}`;
  const r = await fetch(work('review'), {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, client: guest, grant: grants.get(token) || keep(pass), pass: keep('pass'), account: (await session())?.access_token, method, path: rest || '/', body }),
  }).catch(() => { throw say("Can't reach this review. Check your connection and try again."); });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw say(b.error || 'Something went wrong. Try again.', r.status);
  if (b.pass) { keep('pass', b.pass); ahead.clear(); }
  if (b.grant) { grants.set(token, b.grant); keep(pass, b.grant); }
  const full = (u) => (u.startsWith('/') ? SUPABASE_URL + u : u);
  // A video keeps the address it started with for two hours, so it isn't reloaded while someone watches.
  const until = Date.now() + 2 * 3600_000, add = (id, u) => { if (id && u && !(links.get(id)?.until > Date.now())) links.set(id, { url: full(u), until }); };
  const seen = (v) => { add(v.blob ?? v.id, v.url); add(v.thumb, v.thumb_url); add(v.clip, v.clip_url); for (const p of v.proxies || []) add(p.id, p.url); };
  for (const a of [...(b.assets || []), ...(b.folders || []).flatMap((f) => f.peek || []).filter((x) => x.version), ...(b.version ? [b] : [])]) seen(a.version);
  for (const [p, x] of Object.entries(b.ahead || {})) {
    for (const a of [...(x.assets || []), ...(x.folders || []).flatMap((f) => f.peek || []).filter((y) => y.version), ...(x.version ? [x] : [])]) seen(a.version);
    ahead.set(`/s/${token}${p}`, x); setTimeout(() => ahead.delete(`/s/${token}${p}`), 8000);
  }
  if (rest.startsWith('/download/')) b.url = full(b.url);
  if (rest.startsWith('/zip')) for (const f of b.files) f.url = full(f.url);
  return b;
}

// ---- Google sign-in for clients: one tap, no account to create
let gsi = null;
const loadGoogle = () => (gsi ??= new Promise((ok, no) => {
  const s = Object.assign(document.createElement('script'), { src: 'https://accounts.google.com/gsi/client', async: true, onload: ok, onerror: () => { gsi = null; no(say("Google sign-in couldn't load. Check your connection or ad blocker.")); } });
  document.head.append(s);
}).then(() => globalThis.google.accounts.id));
export const google = GOOGLE_CLIENT_ID ? {
  // Shows Google's own "Continue as..." bubble, and its button when there is a place for one.
  async offer(done, button) {
    const id = await loadGoogle();
    id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => done(r.credential), auto_select: true, itp_support: true, use_fedcm_for_prompt: true, cancel_on_tap_outside: false, context: 'use' });
    if (button) id.renderButton(button, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 300 });
    id.prompt();
  },
  hide() { globalThis.google?.accounts.id.cancel(); },
  forget() { keep('pass', ''); globalThis.google?.accounts.id.disableAutoSelect(); },
} : null;

// ---- lets phones and computers install the site like an app
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  // Left until the page is up, so it never competes with what you are waiting for.
  setTimeout(() => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}), had ? 1500 : 6000);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) dispatchEvent(new Event('new-version')); });
}
let prompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; dispatchEvent(new Event('prefs')); });
addEventListener('appinstalled', () => { prompt = null; dispatchEvent(new Event('prefs')); });
export const install = {
  get done() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  get ask() { return prompt && (() => prompt.prompt()); },
  get apple() { return /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); },
};
account.install = install;
