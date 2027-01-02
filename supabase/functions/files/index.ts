// Hands signed-in people links to their own files in the big storage, and keeps count so nobody uses more than their share.
import { abandon, begin, bigReady, download, finish, hasKeys, isBig, link, part, remove, setUp, sizeOf, watch } from '../_shared/files.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const URL_ = Deno.env.get('SUPABASE_URL')!;
const SECRET = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
const MOST = 50 * 1024 ** 2, PART = 100e6, DAYS = 2 * 86_400;
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function rpc(name: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${name} answered ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
// Uploads that were started but never finished give their space back.
async function sweep() {
  for (const { owner, id, upload } of await rpc('blob_stale', {})) { if (upload) await abandon(`${owner}/${id}`, upload); await remove(`${owner}/${id}`); await rpc('blob_drop', { who: owner, blob: id }); }
}
// deno-lint-ignore no-explicit-any
const later = (p: Promise<unknown>) => { const q = p.catch((e) => console.error('files:', e.message)); (globalThis as any).EdgeRuntime?.waitUntil(q); };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return say(405, { error: 'Not allowed' });
  try {
    const b = await req.json().catch(() => ({}));
    if (!(await bigReady())) {
      // Freshly added keys are tried out once somebody asks. Until they work, files keep going where they went before.
      if (!hasKeys() || !(await rpc('review_allow', { key: 'files:setup', most: 20, seconds: 3600 }))) return say(200, { ready: false });
      const tried = await setUp();
      if (!tried.works) return say(200, { ready: false, step: tried.step });
    }
    if (b.action === 'status') return say(200, { ready: true });
    const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: req.headers.get('authorization') || '' } });
    if (!who.ok) return say(401, { error: 'Please log in again.' });
    const person = (await who.json()).id;
    // Someone else's vault only opens for the people invited into it. `me` is the vault everything below stays inside.
    const me = /^[0-9a-f-]{36}$/.test(String(b.vault ?? '')) ? String(b.vault) : person, at = (id: string) => `${me}/${id}`;
    if (me !== person && !(await rpc('vault_may_open', { person, vault: me }))) return say(403, { error: 'You no longer have access to this vault.' });
    if (b.action === 'room') return say(200, { ready: true, ...await rpc('blob_space', { who: me }) });
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(String(b.type)) ? String(b.type) : 'application/octet-stream';
    // A large file, or one whose size isn't known yet (0) because it is still being made.
    if (b.action === 'begin') {
      const size = Number(b.size) || 0;
      if (!Number.isSafeInteger(size) || size < 0) return say(400, { error: 'Unknown size.' });
      if (!(await rpc('review_allow', { key: `put:${person}`, most: 1500, seconds: 3600 }))) return say(429, { error: 'Too many uploads at once.' });
      const id = `r-${crypto.randomUUID().replaceAll('-', '')}`;
      if (!(await rpc('blob_reserve', { who: me, blob: id, bytes: size, maker: person }))) return say(507, { error: 'There is no room left.' });
      later(sweep());
      await rpc('blob_begin', { who: me, blob: id, upload_id: await begin(at(id), type) });
      return say(200, { id });
    }
    if (b.action === 'put') {
      const size = Number(b.size);
      if (!Number.isSafeInteger(size) || size < 0) return say(400, { error: 'Unknown size.' });
      if (size > MOST) return say(413, { error: 'This file is over 50 MB.' });
      if (!(await rpc('review_allow', { key: `put:${person}`, most: 1500, seconds: 3600 }))) return say(429, { error: 'Too many uploads at once.' });
      const id = `r-${crypto.randomUUID().replaceAll('-', '')}`;
      if (!(await rpc('blob_reserve', { who: me, blob: id, bytes: size, maker: person }))) return say(507, { error: 'There is no room left.' });
      later(sweep());
      const headers = { 'content-type': type, 'cache-control': 'private, max-age=31536000' };
      return say(200, { id, headers, url: await link('PUT', at(id), 600, { headers: { ...headers, 'content-length': String(size) } }) });
    }
    if (b.action === 'links') {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter(isBig).slice(0, 200);
      return say(200, { seconds: DAYS, urls: await Promise.all(ids.map(async (id: string) => [id, await watch(at(id), DAYS)])) });
    }
    if (!isBig(b.id)) return say(400, { error: 'Unknown file.' });
    if (b.action === 'parts') {
      const want: [number, number][] = (Array.isArray(b.parts) ? b.parts : []).slice(0, 60).map((p: unknown[]) => [Number(p?.[0]), Number(p?.[1])]);
      if (!want.length || want.some(([n, size]) => !Number.isInteger(n) || n < 1 || n > 10_000 || !Number.isInteger(size) || size < 1 || size > PART)) return say(400, { error: 'Unknown part.' });
      const upload = await rpc('blob_parts', { who: me, blob: b.id, adds: Object.fromEntries(want) });
      if (!upload) return say(507, { error: 'There is no room left.' });
      return say(200, { urls: await Promise.all(want.map(async ([n, size]) => [n, await part(at(b.id), upload, n, size)])) });
    }
    if (b.action === 'finish') {
      const tags: [number, string][] = (Array.isArray(b.tags) ? b.tags : []).slice(0, 10_000).map((t: unknown[]) => [Number(t?.[0]), String(t?.[1]).replaceAll('"', '')]);
      if (!tags.length || tags.some(([n, tag]) => !Number.isInteger(n) || !/^[\w-]{8,100}$/.test(tag))) return say(400, { error: 'Unknown part.' });
      const upload = await rpc('blob_upload', { who: me, blob: b.id });
      if (upload) await finish(at(b.id), upload, tags.sort((x, y) => x[0] - y[0]));
      const size = await sizeOf(at(b.id));
      if (size !== null && (!upload || await rpc('blob_done', { who: me, blob: b.id, bytes: size }))) return say(200, { size }); // asked twice is fine
      await remove(at(b.id)); await rpc('blob_drop', { who: me, blob: b.id });
      return say(409, { error: "The file didn't arrive in one piece." });
    }
    if (b.action === 'done') {
      const size = await sizeOf(at(b.id));
      if (size === null) return say(409, { error: "The file didn't arrive." });
      if (await rpc('blob_keep', { who: me, blob: b.id, bytes: size })) return say(200, { size });
      await remove(at(b.id)); await rpc('blob_drop', { who: me, blob: b.id });
      return say(409, { error: "The file didn't arrive in one piece." });
    }
    if (b.action === 'download') return say(200, { url: await download(at(b.id), String(b.name || 'file').slice(0, 200)) });
    if (b.action === 'delete' && !(await rpc('blob_may_drop', { person, who: me, blob: b.id }))) return say(403, { error: 'Only the owner of this vault can delete that for good.' });
    if (b.action === 'delete') { const upload = await rpc('blob_upload', { who: me, blob: b.id }); if (upload) await abandon(at(b.id), upload); await remove(at(b.id)); await rpc('blob_drop', { who: me, blob: b.id }); return say(200, { deleted: true }); }
    return say(400, { error: 'Unknown request.' });
  } catch (e) {
    console.error('files:', (e as Error).message);
    return say(500, { error: 'Something went wrong. Try again.' });
  }
});
