// Email jobs the signed-in owner asks for: is mail set up, send me a test, tell a client I replied.
// deno-lint-ignore-file no-explicit-any
import { isEmail, mailReady, sendMail, SITE } from '../_shared/mail.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const URL_ = Deno.env.get('SUPABASE_URL')!;
const SECRET = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
// Only addresses that came in through a review link get email: the "review" function sealed them.
const enc = new TextEncoder();
async function sealed(owner: string, c: any) {
  const k = await crypto.subtle.importKey('raw', enc.encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const mark = /^[a-f0-9]{64}$/.test(c.sealed) ? Uint8Array.from(c.sealed.match(/../g)!, (h: string) => parseInt(h, 16)) : new Uint8Array(32);
  return crypto.subtle.verify('HMAC', k, mark, enc.encode(`mail|${owner}|${c.id}|${c.email}`));
}
async function call(path: string, init: RequestInit = {}) {
  const r = await fetch(URL_ + path, { ...init, headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (!r.ok) throw new Error(`${path.split('?')[0]} answered ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return say(405, { error: 'Not allowed' });
  try {
    const auth = req.headers.get('authorization') || '';
    const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: auth } });
    if (!who.ok) return say(401, { error: 'Please log in again.' });
    const me = await who.json(), b = await req.json().catch(() => ({}));
    // People invited into a vault answer its clients too.
    const vault = /^[0-9a-f-]{36}$/.test(String(b.vault ?? '')) ? String(b.vault) : me.id;
    if (vault !== me.id && !(await call('/rest/v1/rpc/vault_may_open', { method: 'POST', body: JSON.stringify({ person: me.id, vault }) }))) return say(403, { error: 'You no longer have access to this vault.' });
    if (b.action === 'status') return say(200, { ready: mailReady() });
    if (!mailReady()) return say(b.action === 'test' ? 400 : 200, { sent: 0, error: 'Email is not set up yet.' });
    const allow = (key: string, most: number, seconds = 3600) => call('/rest/v1/rpc/review_allow', { method: 'POST', body: JSON.stringify({ key, most, seconds }) });

    if (b.action === 'test') {
      if (!(await allow(`mail:test:${me.id}`, 5)) || !(await allow('mail:other', 150, 86_400))) return say(429, { error: 'That is enough tests for now. Try again in an hour.' });
      try {
        await sendMail({ to: me.email, subject: 'Green Vault email is working', heading: 'Email alerts are on', text: "You'll get a message like this when a client comments, approves a file or asks for changes.", button: 'Open Green Vault', href: SITE, quote: '', foot: 'You asked for this test from Settings.' });
      } catch (e) { console.error('test mail:', (e as Error).message); return say(502, { error: 'The mailbox refused to send. Check the address and app password.' }); }
      return say(200, { sent: 1 });
    }

    if (b.action === 'reply') {
      if (!/^[\w-]{1,64}$/.test(String(b.comment))) return say(400, { error: 'Unknown comment.' });
      const mine = `/rest/v1/items?owner=eq.${vault}`;
      const get = async (kind: string, filter: string): Promise<any[]> => (await call(`${mine}&kind=eq.${kind}&select=id,data&${filter}`)).map((r: any) => ({ ...r.data, id: r.id }));
      const [reply] = await get('comments', `id=eq.${b.comment}`);
      if (!reply?.parent_id || reply.by !== me.id || reply.mailed) return say(200, { sent: 0 });
      const thread = [...await get('comments', `id=eq.${reply.parent_id}`), ...await get('comments', `data->>parent_id=eq.${reply.parent_id}`)];
      const people = new Map<string, any>();
      for (const c of thread) if (isEmail(c.email) && c.share_id && !people.has(c.email.toLowerCase()) && await sealed(vault, c)) people.set(c.email.toLowerCase(), c);
      if (!people.size) return say(200, { sent: 0 });
      // Marked first, so asking twice can never send twice.
      const { id, ...data } = reply;
      await call(`${mine}&kind=eq.comments&id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ data: { ...data, mailed: Date.now() } }) });
      const file = (await get('files', `data->>project_id=not.is.null`)).find((f) => f.versions.some((v: any) => v.id === reply.version_id));
      const name = String(me.user_metadata?.name || 'The owner').slice(0, 60);
      let sent = 0;
      for (const [to, c] of [...people].slice(0, 5)) {
        const [share] = await get('shares', `id=eq.${c.share_id}`);
        if (!share || (share.expires_at && share.expires_at < Date.now()) || !(await allow(`mail:reply:${me.id}`, 40, 86_400)) || !(await allow(`mail:to:${to}`, 12, 86_400)) || !(await allow('mail:other', 150, 86_400))) continue;
        try {
          await sendMail({
            to, subject: `${name} replied to your comment${file ? ` on ${file.name}` : ''}`, heading: `${name} replied to you${file ? ` on ${file.name}` : ''}`, quote: String(reply.body).slice(0, 1500),
            text: `You wrote: ${String(thread[0].body).slice(0, 300)}${share.pw ? '\nThe link will ask for the same password as before.' : ''}`,
            button: 'Open the review', href: `${SITE}#s-${share.token}${share.asset_id || !file ? '' : `-a-${file.id}`}`, foot: 'You got this because your email was entered with a comment on this review. If that was not you, you can ignore it.',
          });
          sent++;
        } catch (e) { console.error('reply mail:', (e as Error).message); }
      }
      return say(200, { sent });
    }
    return say(400, { error: 'Unknown request.' });
  } catch (e) {
    console.error((e as Error).message);
    return say(500, { error: 'Something went wrong. Try again.' });
  }
});
