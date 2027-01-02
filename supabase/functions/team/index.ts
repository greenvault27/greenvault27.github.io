// Inviting people into a vault: the owner names an address, that person gets an email, and says yes after logging in with
// that address. How many people fit depends on the owner's plan, which the database checks.
import { isEmail, mailReady, sendMail, SITE } from '../_shared/mail.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const URL_ = Deno.env.get('SUPABASE_URL')!;
const SECRET = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function rpc(name: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${name} answered ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const isId = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s);
const WRONG: Record<string, string> = { plan: 'Inviting people comes with the Pro and Max plans.', full: 'Your plan has no more places. Remove someone, or choose a larger plan.', self: 'That is your own address.', there: 'They are already in your vault.' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return say(405, { error: 'Not allowed' });
  try {
    const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: req.headers.get('authorization') || '' } });
    if (!who.ok) return say(401, { error: 'Please log in again.' });
    const me = await who.json(), b = await req.json().catch(() => ({})), email = String(b.email ?? '').trim().toLowerCase();
    const allow = (key: string, most: number, seconds: number) => rpc('review_allow', { key, most, seconds });
    if (b.action === 'list') return say(200, await rpc('team_list', { vault: me.id }));
    if (b.action === 'invite') {
      if (!isEmail(email)) return say(400, { error: 'Enter a valid email address.' });
      if (!(await allow(`team:${me.id}`, 15, 86_400)) || !(await allow(`mail:to:${email}`, 12, 86_400))) return say(429, { error: 'That is a lot of invitations for one day. Try again tomorrow.' });
      const is = await rpc('team_invite', { vault: me.id, address: email });
      if (WRONG[is]) return say(is === 'there' || is === 'self' ? 400 : 402, { error: WRONG[is] });
      const name = String(me.user_metadata?.name || me.email.split('@')[0]).replace(/\s+/g, ' ').trim().slice(0, 60);
      // The invitation counts without the email too: it waits for them on their home page.
      let sent = mailReady() && await allow('mail:other', 150, 86_400);
      if (sent) try {
        await sendMail({ to: email, subject: `${name} invited you to their Green Vault`, heading: `${name} invited you to their vault`, quote: '', text: `You'll be able to see, upload and comment on everything in it. ${is === 'known' ? 'Log in' : 'Create a free account'} with this email address (${email}) and press Join.`, button: is === 'known' ? 'Open the invitation' : 'Create your account', href: `${SITE}${is === 'known' ? '#join' : '#signup'}`, foot: `${me.email} sent you this. If you don't know them, you can ignore this email.` });
      } catch (e) { sent = false; console.error('invite mail:', (e as Error).message); }
      return say(200, { sent });
    }
    if (b.action === 'remove') return say(200, { ok: await rpc('team_leave', { vault: me.id, address: email }) });
    if (!isId(b.vault)) return say(400, { error: 'Unknown vault.' });
    if (b.action === 'join') return (await rpc('team_join', { person: me.id, vault: b.vault })) ? say(200, { ok: true }) : say(409, { error: 'This invitation no longer works. Ask for a new one.' });
    if (b.action === 'leave') return say(200, { ok: await rpc('team_leave', { vault: b.vault, person: me.id }) });
    return say(400, { error: 'Unknown request.' });
  } catch (e) {
    console.error('team:', (e as Error).message);
    return say(500, { error: 'Something went wrong. Try again.' });
  }
});
