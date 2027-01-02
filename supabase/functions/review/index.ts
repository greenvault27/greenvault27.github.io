// Answers for people who open a review link. They have no account, so every request is checked here:
// is the link still on, is the password right, and is the thing asked for inside what was shared?
// deno-lint-ignore-file no-explicit-any
import { download, isBig, watch } from '../_shared/files.ts';
import { isEmail, mailReady, sendMail, SITE } from '../_shared/mail.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const URL_ = Deno.env.get('SUPABASE_URL')!;
const SECRET = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
const HOURS = 3; // how long a link to a video keeps working after the page was loaded

class Stop extends Error { constructor(public status: number, message: string) { super(message); } }
const gone = () => new Stop(404, 'This is no longer part of the review. Refresh the page.');
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function call(path: string, init: RequestInit = {}) {
  const r = await fetch(URL_ + path, { ...init, headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`${path.split('?')[0]} answered ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const rpc = (name: string, args: unknown) => call(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
const row = (r: any) => ({ ...r.data, id: r.id });
async function list(owner: string, kind: string, filter = '') {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await call(`/rest/v1/items?select=id,data&owner=eq.${owner}&kind=eq.${kind}${filter}&order=id&limit=1000&offset=${from}`);
    out.push(...page.map(row));
    if (page.length < 1000) return out;
  }
}
const one = async (owner: string, kind: string, id: string) => (/^[\w-]{1,64}$/.test(id) ? (await list(owner, kind, `&id=eq.${id}`))[0] : undefined);
const save = (owner: string, kind: string, id: string, data: unknown) => call('/rest/v1/items?on_conflict=owner,kind,id', {
  method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ owner, kind, id, data, updated_at: new Date().toISOString() }),
});

// Links to stored files, by id. Files are in one of two places, and the id says which. What an account wrote in its own
// records is never trusted: anything that isn't a plain id could point into someone else's folder.
const plain = (id: unknown): id is string => isBig(id) || (typeof id === 'string' && /^[a-f0-9]{32}$/.test(id));
async function links(owner: string, all: string[], seconds: number) {
  const ids = all.filter(plain);
  const out = new Map<string, string>(), old = ids.filter((id) => !isBig(id)), jobs: Promise<unknown>[] = ids.filter(isBig).map(async (id) => out.set(id, await watch(`${owner}/${id}`, seconds)));
  for (let i = 0; i < old.length; i += 200) jobs.push((async () => {
    const part = old.slice(i, i + 200), r = await call('/storage/v1/object/sign/vault', { method: 'POST', body: JSON.stringify({ expiresIn: seconds, paths: part.map((x) => `${owner}/${x}`) }) });
    r.forEach((x: any, n: number) => x.signedURL && out.set(part[n], `/storage/v1${x.signedURL}`));
  })());
  await Promise.all(jobs);
  return out;
}

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function sign(s: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(s)));
}
const same = async (a: string, b: string) => (await sha(a)) === (await sha(b)); // comparing hashes gives nothing away through timing
// ---- who is watching, from their Google account
const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const parse = (s: string) => JSON.parse(new TextDecoder().decode(b64(s)));
let keys: { at: number; list: any[] } = { at: 0, list: [] }, googleId: { at: number; id: string | null } = { at: 0, id: null };
async function clientId() {
  if (Date.now() - googleId.at > 60_000) googleId = { at: Date.now(), id: await rpc('review_setting', { name: 'google_client_id' }) };
  return googleId.id;
}
// Checks that Google really signed this, for this site, just now.
async function fromGoogle(jwt: string) {
  const no = new Stop(401, "Google sign-in didn't work. Try again."), [h, p, s] = jwt.split('.'), id = await clientId();
  if (!id || !s || jwt.length > 6000) throw no;
  let head: any, body: any;
  try { head = parse(h); body = parse(p); } catch { throw no; }
  if (Date.now() - keys.at > 3_600_000 || !keys.list.some((k) => k.kid === head.kid)) {
    if (Date.now() - keys.at < 10_000) throw no;
    keys = { at: Date.now(), list: (await (await fetch(Deno.env.get('GOOGLE_CERTS') || 'https://www.googleapis.com/oauth2/v3/certs')).json()).keys };
  }
  const jwk = keys.list.find((k) => k.kid === head.kid);
  if (head.alg !== 'RS256' || !jwk) throw no;
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const now = Date.now() / 1000;
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(s), enc.encode(`${h}.${p}`))) || body.aud !== id || !['https://accounts.google.com', 'accounts.google.com'].includes(body.iss) || body.exp < now - 30 || body.iat > now + 300 || body.email_verified !== true || !isEmail(body.email)) throw no;
  return { email: body.email.toLowerCase(), name: String(body.name || body.email.split('@')[0]).trim().slice(0, 60) };
}
// A pass this browser keeps, so people are only asked once. It can't be made or changed without the secret.
const DAYS = 90;
async function makePass(who: { email: string; name: string }) {
  const body = btoa(String.fromCharCode(...enc.encode(JSON.stringify({ ...who, until: Date.now() + DAYS * 86_400_000 }))));
  return `${body}.${await sign(`pass|${body}`)}`;
}
async function readPass(pass: unknown) {
  const [body, mark] = String(pass || '').slice(0, 2000).split('.');
  if (!mark || !(await same(mark, await sign(`pass|${body}`)))) return null;
  const who = parse(body);
  return who.until > Date.now() ? { email: who.email as string, name: who.name as string } : null;
}
async function passwordOk(pw: string, stored: string) {
  const [salt, rounds, want] = stored.split(':');
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const got = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(salt.match(/../g)!, (h) => parseInt(h, 16)), iterations: Number(rounds) }, k, 256);
  return same(hex(got), want);
}
const words = (v: unknown, label: string, max: number) => {
  const s = String(v ?? '').trim();
  if (!s) throw new Stop(400, `${label} can't be empty.`);
  if (s.length > max) throw new Stop(400, `${label} is too long (${max} characters at most).`);
  return s;
};
function drawing(d: unknown) {
  if (!Array.isArray(d) || !d.length) return null;
  const n = (x: unknown) => Math.round(Math.min(1, Math.max(0, Number(x) || 0)) * 1e4) / 1e4;
  const json = JSON.stringify(d.slice(0, 100).map((s) => (Array.isArray(s) ? s.slice(0, 2000).map((p) => [n(p?.[0]), n(p?.[1])]) : [])).filter((s) => s.length));
  if (json.length > 150_000) throw new Stop(400, 'That drawing is too detailed to save. Try fewer strokes.');
  return json === '[]' ? null : json;
}
// Work that can finish after the answer has gone out, so clients never wait for it.
const later = (p: Promise<unknown>) => { const q = p.catch((e) => console.error('later:', e.message)); (globalThis as any).EdgeRuntime?.waitUntil?.(q); };
const people = new Map<string, { at: number; who: any }>();
async function ownerOf(id: string) {
  const c = people.get(id);
  if (c && Date.now() - c.at < 300_000) return c.who;
  const who = await call(`/auth/v1/admin/users/${id}`).catch(() => null);
  if (who) people.set(id, { at: Date.now(), who });
  return who;
}
// Someone with an account, checked with the token their browser got when they logged in.
const members = new Map<string, { at: number; who: any }>();
async function memberOf(token: unknown) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 4000) return null;
  const mark = await sha(token), c = members.get(mark);
  if (c && Date.now() - c.at < 60_000) return c.who;
  const r = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: `Bearer ${token}` } });
  const u = r.ok ? await r.json() : null, who = u?.email_confirmed_at ? { id: u.id, email: String(u.email).toLowerCase(), name: String(u.user_metadata?.name || u.email.split('@')[0]).trim().slice(0, 60) } : null;
  if (members.size > 500) members.clear();
  if (who) members.set(mark, { at: Date.now(), who });
  return who;
}
async function tellOwner(owner: string, muted: boolean, file: any, name: string, did: string, quote: string) {
  if (muted || !mailReady()) return;
  const who = await call(`/auth/v1/admin/users/${owner}`); // read fresh, so turning alerts off works at once
  if (!who?.email || who.user_metadata?.mail_off || !(await rpc('review_allow', { key: `mail:owner:${owner}`, most: 40, seconds: 3600 })) || !(await rpc('review_allow', { key: 'mail:other', most: 150, seconds: 86_400 }))) return; // codes always have room left
  await sendMail({
    to: who.email, subject: `${name} ${did} ${file.name}`, heading: `${name} ${did} ${file.name}`, quote, text: '', button: 'Open in Green Vault', href: `${SITE}#a-${file.id}`,
    foot: 'You can turn these emails off in Settings.',
  });
}
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => 'abcdefghijkmnpqrstuvwxyz23456789'[n % 32]).join('');
const byName = (a: any, b: any) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

async function answer(req: any, ip: string) {
  const token = String(req.token || ''), method = String(req.method || 'GET'), [path, query] = String(req.path || '/').split('?'), body = req.body || {};
  if (!/^[a-z0-9]{20,40}$/.test(token)) throw new Stop(404, 'This review link is not complete. Copy the whole link and try again.');
  const found = (await call(`/rest/v1/items?select=owner,id,data&kind=eq.shares&data->>token=eq.${token}`))[0];
  const off = new Stop(404, 'This review link has expired or been turned off. Ask the person who sent it for a new one.');
  if (!found) throw off;
  const owner = found.owner as string, share = row(found);
  if (share.expires_at && share.expires_at < Date.now()) throw off;

  const grant = share.pw ? await sign(`${share.id}|${share.pw}`) : '';
  if (method === 'POST' && path === '/unlock') {
    if (!(await rpc('review_allow', { key: `pw:${share.id}:${ip}`, most: 10, seconds: 900 })) || !(await rpc('review_allow', { key: `pw:${share.id}`, most: 100, seconds: 900 }))) throw new Stop(429, 'Too many tries. Wait 15 minutes, then try again.');
    if (share.pw && !(await passwordOk(String(body.password ?? '').slice(0, 200), share.pw))) throw new Stop(401, 'That password is not right.');
    return { ok: true, grant };
  }
  if (share.pw && !(await same(String(req.grant || ''), grant))) {
    if (method === 'GET' && path === '/') return { locked: true };
    throw new Stop(401, 'This link needs a password.');
  }

  const member = share.member ? await memberOf(req.account) : null;
  if (share.member && !member) {
    if (method === 'GET' && path === '/') return { member: true, from: (await ownerOf(owner))?.user_metadata?.name || 'Someone' };
    throw new Stop(401, 'Log in to open this link.');
  }
  if (member?.id === owner && method === 'GET' && path === '/') return { yours: share.asset_id ? `/a/${share.asset_id}` : `/p/${share.project_id}/f/${share.folder_id}` };
  const viewer = member ? { email: member.email as string, name: member.name as string } : await readPass(req.pass);
  if (method === 'POST' && path === '/signin') {
    if (!(await rpc('review_allow', { key: `in:${share.id}:${ip}`, most: 30, seconds: 900 }))) throw new Stop(429, 'Too many tries. Wait 15 minutes, then try again.');
    const who = await fromGoogle(String(body.credential || ''));
    return { pass: await makePass(who), ...who };
  }
  if (share.signin && !viewer) {
    if (method === 'GET' && path === '/') return { signin: true, from: (await ownerOf(owner))?.user_metadata?.name || 'The owner' };
    throw new Stop(401, 'Sign in to open this link.');
  }

  // What the link reaches: one file, one folder with everything in it, or the whole project.
  const inProject = `&data->>project_id=eq.${share.project_id}`;
  const [project, folderRows, fileRows] = await Promise.all([one(owner, 'projects', share.project_id), list(owner, 'folders', inProject), share.asset_id ? list(owner, 'files', `&id=eq.${share.asset_id}`) : list(owner, 'files', inProject)]);
  if (!project || project.deleted_at) throw off;
  if (project.restricted) throw new Stop(404, 'This review is paused for now. Ask the person who sent it.');
  const folders = new Map(folderRows.map((f) => [f.id, f]));
  const chain = (id: any) => { const out: any[] = []; while (id && out.length < 60) { const f = folders.get(id); if (!f) break; out.push(f); id = f.parent_id; } return out; };
  const reach = (up: any) => { const c = chain(up); return !c.some((f) => f.deleted_at) && (!up || c[0]?.id === up) && (!share.folder_id || c.some((f) => f.id === share.folder_id)); };
  const files = new Map(fileRows.filter((f) => !f.deleted_at && f.project_id === project.id && (share.asset_id ? !chain(f.folder_id).some((x) => x.deleted_at) : reach(f.folder_id))).map((f) => [f.id, f]));
  if (share.asset_id ? !files.size : share.folder_id && !reach(share.folder_id)) throw off;
  // A video has its original, and lighter copies for watching (`proxies`, the largest first). The original
  // itself is for links that allow downloads, or when no copy is as sharp.
  const last = (f: any) => f.versions[f.versions.length - 1], blobOf = (v: any) => v.blob ?? (v.copy ? null : v.id);
  const lighter = (v: any): any[] => (Array.isArray(v.proxies) ? v.proxies.filter((p: any) => plain(p?.id)) : []);
  const sharp = (v: any) => lighter(v).some((p) => p.short >= Math.min(1080, v.width, v.height) * 0.95);
  const shown = (v: any) => (blobOf(v) && (share.allow_download || !lighter(v).length || (v.raw && !sharp(v))) ? blobOf(v) : lighter(v)[0]?.id ?? null);
  const file = (id: string) => files.get(id) ?? (() => { throw gone(); })();
  const byVersion = (id: string) => [...files.values()].find((f) => last(f).id === id) ?? (() => { throw new Stop(404, 'A newer version of this has been uploaded. Refresh the page to see it.'); })();

  const me = req.client && /^[a-z0-9]{20,64}$/.test(req.client) ? await sha(`${share.id}|${req.client}`) : null;
  const meToo = viewer ? await sha(`${owner}|${viewer.email}`) : null; // the same person on another device or link
  const isMine = (c: any) => (!!me && c.guest === me) || (!!meToo && c.account === meToo);
  const inside = (folder: any) => [...files.values()].filter((f) => (f.folder_id ?? null) === folder).sort(byName);

  async function cards(fs: any[]) {
    if (!fs.length) return [];
    const ids = fs.flatMap((f) => [shown(last(f)), last(f).thumb, last(f).clip, ...lighter(last(f)).map((p) => p.id)]).filter(Boolean); let url = new Map<string, string>();
    const wanted = fs.map((f) => last(f).id), counts = new Map<string, number>(), jobs: Promise<unknown>[] = [];
    jobs.push(links(owner, ids, HOURS * 3600).then((x) => { url = x; }));
    for (let i = 0; i < wanted.length; i += 100) jobs.push((async () => {
      for (const c of await list(owner, 'comments', `&data->>version_id=in.(${wanted.slice(i, i + 100).join(',')})`)) if (!c.resolved && !c.parent_id) counts.set(c.version_id, (counts.get(c.version_id) ?? 0) + 1);
    })());
    const decisions = new Map((await list(owner, 'decisions')).map((d) => [d.id, d]));
    await Promise.all(jobs);
    return fs.map((f) => {
      const v = last(f), d = decisions.get(f.id);
      return {
        id: f.id, name: f.name, folder_id: f.folder_id, project_id: f.project_id, updated_at: f.updated_at, status: d && d.version === v.id && ['approved', 'changes'].includes(d.status) ? d.status : 'review', comments: counts.get(v.id) ?? 0,
        version: { id: v.id, n: v.n, filename: v.filename, size: v.size, kind: v.kind, thumb: v.thumb, duration: v.duration, width: v.width, height: v.height, fps: v.fps, playable: v.playable, silent: v.silent, blob: shown(v), copy: v.copy, raw: !!v.raw && shown(v) === blobOf(v), clip: v.clip, draft: v.draft, prep: v.prep, saved_ext: v.saved_ext, created_at: v.created_at, proc: 'done', url: url.get(shown(v)),
          ...(v.proxies && { proxies: lighter(v).map((p) => ({ short: p.short, id: p.id, size: p.size, url: url.get(p.id) })) }), thumb_url: v.thumb && url.get(v.thumb), clip_url: v.clip && url.get(v.clip) },
      };
    });
  }

  // Everything in what was shared, or in one folder of it, to be packed into a ZIP by the browser.
  const pack = async (at: any) => {
    if (at && (!folders.has(at) || !reach(at))) throw gone();
    const out: any[] = [], kids = (id: any) => folderRows.filter((f) => (f.parent_id ?? null) === id && !f.deleted_at).sort(byName);
    const add = (f: any, path: string[]) => { const v = last(f); out.push({ path, name: f.name, filename: v.filename, saved_ext: v.saved_ext, size: v.size, date: v.created_at, blob: blobOf(v), ...(!blobOf(v) && lighter(v)[0] && { blob: lighter(v)[0].id, size: lighter(v)[0].size, saved_ext: 'mp4' }) }); };
    const walk = (id: any, path: string[], deep: number) => { inside(id).forEach((f) => add(f, path)); if (deep < 60) kids(id).forEach((k) => walk(k.id, [...path, k.name], deep + 1)); };
    if (share.asset_id) files.forEach((f) => add(f, [])); else walk(at, [], 0);
    const url = await links(owner, out.map((f) => f.blob), 3600);
    for (const f of out) { f.url = url.get(f.blob); if (!f.url) throw new Stop(404, `“${f.name}” can't be downloaded right now. Try again.`); delete f.blob; }
    return { files: out };
  };
  // Up to three things to picture a folder by, all of them inside what was shared.
  const folderCard = async (f: any) => {
    const mine = inside(f.id), subs = folderRows.filter((x) => x.parent_id === f.id && !x.deleted_at).length;
    const faces = [...mine].sort((a, b) => Number(!!last(b).thumb) - Number(!!last(a).thumb) || b.updated_at - a.updated_at).slice(0, 3).map(last), pics = faces.map((v) => v.thumb).filter(Boolean);
    const url = await links(owner, pics, HOURS * 3600);
    return { id: f.id, name: f.name, parent_id: f.parent_id, items: mine.length + subs, peek: [...faces.map((v) => ({ kind: v.kind, version: { id: v.id, thumb: v.thumb, thumb_url: v.thumb && url.get(v.thumb) } })), ...Array(subs).fill({ kind: 'folder' })].slice(0, 3) };
  };
  const contents = async (at: any) => {
    if (share.asset_id) return { crumbs: [], folders: [], assets: await cards([...files.values()]) };
    if (at && (!folders.has(at) || !reach(at))) throw gone();
    const up = chain(at).reverse(), crumbs = up.slice(share.folder_id ? up.findIndex((f) => f.id === share.folder_id) + 1 : 0);
    return {
      crumbs: crumbs.map((f) => ({ id: f.id, name: f.name })), assets: await cards(inside(at)),
      folders: await Promise.all(folderRows.filter((f) => (f.parent_id ?? null) === at && !f.deleted_at).sort(byName).map(folderCard)),
    };
  };
  const detail = async (f: any) => { const [card] = await cards([f]); return { ...card, versions: [card.version], siblings: share.asset_id ? [f.id] : inside(f.folder_id ?? null).map((x) => x.id) }; };
  const talk = async (versionId: string) => {
    const [all, who] = await Promise.all([list(owner, 'comments', `&data->>version_id=eq.${versionId}`), ownerOf(owner)]);
    return { comments: all.sort((a, b) => a.created_at - b.created_at).map((c) => ({
      id: c.id, parent_id: c.parent_id, author: c.by ? (c.by !== owner && String(c.name || '').slice(0, 60)) || who?.user_metadata?.name || 'The owner' : c.author, is_owner: !!c.by, internal: false, body: c.body, t: c.t,
      drawing: c.drawing ? JSON.parse(c.drawing) : null, resolved: !!c.resolved, created_at: c.created_at, mine: isMine(c),
    })) };
  };

  let m: RegExpMatchArray | null;
  if (method === 'GET' && path === '/') {
    later(rpc('review_visit', { share_owner: owner, share_id: share.id, ...(viewer && { viewer_email: viewer.email, viewer_name: viewer.name }) }));
    // Send along what the page will ask for next, so it opens after one trip instead of three.
    const only = share.asset_id ? [...files.values()][0] : null;
    const [brand, who, first, said] = await Promise.all([one(owner, 'mine', 'brand'), ownerOf(owner), only ? detail(only) : contents(share.folder_id || null), only ? talk(last(only).id) : null]);
    return {
      title: share.title, from: who?.user_metadata?.name || 'The owner', asset_id: share.asset_id, root: share.folder_id, mail: mailReady(), viewer, member: !!share.member,
      allow_download: share.allow_download, allow_comments: share.allow_comments, allow_approve: share.allow_approve, watermark: !!share.watermark, brand: { logo: brand?.logo, header: brand?.header, accent: brand?.accent },
      ahead: only ? { [`/assets/${only.id}`]: first, [`/versions/${last(only).id}/comments`]: said } : { '/contents': first },
    };
  }
  if (method === 'GET' && path === '/contents') return contents(new URLSearchParams(query).get('folder') || share.folder_id || null);
  if (method === 'GET' && (m = path.match(/^\/assets\/([\w-]+)$/))) return detail(file(m[1]));
  if (method === 'POST' && (m = path.match(/^\/assets\/([\w-]+)\/decision$/))) {
    const f = file(m[1]), name = viewer?.name ?? words(body.name, 'Your name', 60);
    if (!share.allow_approve) throw new Stop(403, "This link doesn't allow approvals.");
    if (!['approved', 'changes'].includes(body.status)) throw new Stop(400, 'Unknown decision.');
    if (!(await rpc('review_allow', { key: `do:${share.id}`, most: 200, seconds: 3600 }))) throw new Stop(429, 'Too many changes at once. Try again later.');
    const now = await one(owner, 'decisions', f.id);
    if (!now || now.version !== last(f).id || now.status !== body.status) {
      await save(owner, 'decisions', f.id, { status: body.status, version: last(f).id, by: null, author: name, at: Date.now() });
      later(tellOwner(owner, !!project.muted, f, name, body.status === 'approved' ? 'approved' : 'asked for changes to', ''));
    }
    return { ok: true };
  }
  if (method === 'GET' && (m = path.match(/^\/download\/([\w-]+)$/))) {
    if (!share.allow_download) throw new Stop(403, "This link doesn't allow downloads.");
    const v = last(byVersion(m[1]));
    const short = Number(new URLSearchParams(query).get('short')), copy = short ? lighter(v).find((p) => p.short === short) : !blobOf(v) ? lighter(v)[0] : null, id = copy?.id ?? blobOf(v), ext = copy ? 'mp4' : v.saved_ext;
    const name = ext ? `${v.filename.replace(/\.[^.]+$/, '')}${copy ? ` ${copy.short}p` : ''}.${ext}` : v.filename;
    if (!plain(id) || (short && !copy)) throw gone();
    if (isBig(id)) return { url: await download(`${owner}/${id}`, name) };
    const r = await call(`/storage/v1/object/sign/vault/${owner}/${id}`, { method: 'POST', body: JSON.stringify({ expiresIn: 300 }) });
    return { url: `/storage/v1${r.signedURL}&download=${encodeURIComponent(name)}` };
  }
  if (method === 'GET' && path === '/zip') {
    if (!share.allow_download) throw new Stop(403, "This link doesn't allow downloads.");
    if (!(await rpc('review_allow', { key: `zip:${share.id}:${ip}`, most: 60, seconds: 3600 }))) throw new Stop(429, 'That is a lot of downloads at once. Try again later.');
    return pack(new URLSearchParams(query).get('folder') || share.folder_id || null);
  }
  if ((m = path.match(/^\/versions\/([\w-]+)\/comments$/))) {
    const f = byVersion(m[1]), v = last(f);
    if (method === 'GET') return talk(v.id);
    if (method === 'POST') {
      if (!share.allow_comments) throw new Stop(403, "This link doesn't allow comments.");
      if (!me && !viewer) throw new Stop(400, 'Refresh the page and try again.');
      const name = viewer?.name ?? words(body.name, 'Your name', 60), text = words(body.body, 'The comment', 5000);
      const all = body.parent_id ? await list(owner, 'comments', `&data->>version_id=eq.${v.id}`) : [];
      const email = viewer?.email ?? String(body.email ?? '').trim();
      if (email && !isEmail(email)) throw new Stop(400, "That email address doesn't look right. Fix it or leave it empty.");
      const parent = body.parent_id ? all.find((c) => c.id === body.parent_id && !c.parent_id) : null;
      if (body.parent_id && !parent) throw new Stop(400, 'That comment is no longer there to reply to.');
      if (!(await rpc('review_allow', { key: `say:${share.id}:${ip}`, most: 60, seconds: 300 })) || !(await rpc('review_allow', { key: `say:${share.id}`, most: 500, seconds: 3600 }))) throw new Stop(429, 'That is a lot of comments at once. Wait a few minutes.');
      const drawn = parent ? null : drawing(body.drawing), id = newId();
      if (drawn && drawn.length > 20_000 && !(await rpc('review_allow', { key: `draw:${share.id}`, most: 100, seconds: 86_400 }))) throw new Stop(429, 'That is a lot of large drawings for one day. Try fewer strokes.');
      await save(owner, 'comments', id, {
        version_id: v.id, parent_id: parent?.id ?? null, by: null, guest: me, ...(meToo && { account: meToo }), share_id: share.id, author: name, ...(email && { email, sealed: await sign(`mail|${owner}|${id}|${email}`) }), body: text,
        t: !parent && Number.isFinite(body.t) && body.t >= 0 ? body.t : null, drawing: drawn, resolved: false, created_at: Date.now(),
      });
      later(tellOwner(owner, !!project.muted, f, name, parent ? 'replied on' : 'commented on', text.slice(0, 1500)));
      return { ok: true };
    }
  }
  if (method === 'DELETE' && (m = path.match(/^\/comments\/([\w-]+)$/))) {
    const c = await one(owner, 'comments', m[1]);
    if (!c || !isMine(c)) throw gone();
    byVersion(c.version_id);
    if ((await list(owner, 'comments', `&data->>parent_id=eq.${c.id}`)).length) throw new Stop(400, "This comment has replies, so it can't be deleted.");
    await call(`/rest/v1/items?owner=eq.${owner}&kind=eq.comments&id=eq.${c.id}`, { method: 'DELETE' });
    return { ok: true };
  }
  throw gone();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return say(405, { error: 'Not allowed' });
  try {
    const raw = await req.text();
    if (raw.length > 400_000) return say(413, { error: 'That is too large to send.' });
    return say(200, await answer(JSON.parse(raw), (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim()));
  } catch (e) {
    if (e instanceof Stop) return say(e.status, { error: e.message });
    console.error((e as Error).message);
    return say(500, { error: 'Something went wrong. Try again.' });
  }
});
