// Plans and payments. What someone has paid for is always asked from Creem itself, never taken from the browser, and not
// even from the news Creem sends: that only says when to look again.
// deno-lint-ignore-file no-explicit-any
import { ask, genuine, hasKey, isPlan, mark, type Period, type Place, type Plan, PLANS, Refused, setUp } from '../_shared/creem.ts';


const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const URL_ = Deno.env.get('SUPABASE_URL')!;
const SECRET = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
const SITE = Deno.env.get('SITE_URL') || 'https://greenvault27.github.io/';
const NEWS = `${Deno.env.get('NEWS_URL') || URL_}/functions/v1/billing`;
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function rpc(name: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${name} answered ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const allow = (key: string, most: number, seconds: number) => rpc('review_allow', { key, most, seconds });
let place: Place | null = null;
async function ready(): Promise<Place | null> {
  if (!hasKey()) return null;
  if (place) return place;
  const p = await rpc('billing_place', {});
  if (p?.key === await mark()) return place = p;
  if (!(await allow('billing:setup', 20, 3600))) return null;
  try { const made = await setUp(NEWS); await rpc('billing_place', { spot: made }); return place = made; } catch (e) { console.error('billing, setting up:', (e as Error).message); return null; }
}
const idOf = (x: any): string => (typeof x === 'string' ? x : x?.id ?? '');
const order = Object.keys(PLANS);

// Looks a subscription up at Creem and saves what it says. Gives the person it belongs to, or nothing.
async function follow(at: Place, sub: string, checkout?: string, person?: string): Promise<string | null> {
  const s = await ask(at.base, 'GET', `/v1/subscriptions?subscription_id=${encodeURIComponent(sub)}`), [plan, period] = (at.products[idOf(s.product)] ?? '').split('/');
  const who = person ?? await rpc('plan_owner', { subscription: sub, checkout: checkout ?? null }) ?? (/^[0-9a-f-]{36}$/.test(String(s.metadata?.owner)) ? s.metadata.owner : null);
  if (!who || !isPlan(plan)) return null;
  await rpc('plan_set', { person: who, new_plan: plan, new_period: period, new_status: s.status, new_until: s.current_period_end_date ?? null, subscription: s.id, buyer: idOf(s.customer) || null });
  return who;
}
// After paying, someone comes back faster than the news does.
async function catchUp(at: Place, me: string, has: any) {
  if (has.row && Date.now() - Date.parse(has.row.updated) < 20_000) return;
  if (has.checkout) {
    const c = await ask(at.base, 'GET', `/v1/checkouts?checkout_id=${encodeURIComponent(has.checkout)}`);
    if (c?.status === 'completed' && c.subscription && idOf(c.subscription) !== has.row?.sub) { await follow(at, idOf(c.subscription), has.checkout, me); return; }
  }
  if (has.row) await follow(at, has.row.sub, undefined, me);
}
const state = (has: any, at: Place | null) => {
  const r = has.row, alive = !!r && ['active', 'trialing', 'scheduled_cancel', 'past_due', 'unpaid', 'paused'].includes(r.status);
  return {
    open: !!at && (!at.test || has.founder), test: !!at?.test, prices: Object.fromEntries(Object.entries(PLANS).map(([k, p]) => [k, { month: p.month, year: p.year }])),
    plan: has.now, chosen: alive ? r.plan : null, period: alive ? r.period : null, status: alive ? r.status : null, until: r?.until ?? null, later: r?.held_until && Date.parse(r.held_until) > Date.now() ? r.held_until : null, ended: !!r && !has.now,
  };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return say(405, { error: 'Not allowed' });
  try {
    const raw = await req.text(), at = await ready();
    // ---- news from Creem
    const sign = req.headers.get('creem-signature');
    if (sign !== null) {
      if (!at) return say(503, { error: 'Not ready' });
      if (!(await genuine(at, raw, sign))) return say(401, { error: 'Not genuine' });
      const { eventType, object: o } = JSON.parse(raw), sub = o?.object === 'subscription' ? idOf(o) : idOf(o?.subscription);
      if (!sub) return say(200, { ok: true });
      const who = await follow(at, sub, o?.object === 'checkout' ? o.id : idOf(o?.checkout) || undefined);
      if (!who) console.error('billing: nobody knows', eventType, sub);
      return say(200, { ok: true });
    }
    // ---- someone who is logged in
    const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: SECRET, Authorization: req.headers.get('authorization') || '' } });
    if (!u.ok) return say(401, { error: 'Please log in again.' });
    const me = await u.json(), b = raw ? JSON.parse(raw) : {}, get = () => rpc('plan_get', { person: me.id });
    let has = await get();
    if (b.action === 'status') return say(200, state(has, at));
    if (!at) return say(503, { error: "Payments aren't open yet. Please come back soon." });
    if (at.test && !has.founder) return say(503, { error: "Payments aren't open yet. Please come back soon." });
    if (!(await allow(`billing:${me.id}`, 60, 600))) return say(429, { error: 'Too much at once. Wait a moment and try again.' });
    if (b.action === 'sync') { await catchUp(at, me.id, has); return say(200, state(await get(), at)); }
    const now = state(has, at);
    if (b.action === 'checkout') {
      const plan = b.plan as Plan, period: Period = b.period === 'year' ? 'year' : 'month';
      if (!isPlan(plan)) return say(400, { error: 'Unknown plan.' });
      await catchUp(at, me.id, has); has = await get(); // never sells a second plan to someone who just paid
      if (state(has, at).chosen) return say(409, { error: 'You already have a plan. Refresh the page to see it.' });
      const product = Object.keys(at.products).find((id) => at.products[id] === `${plan}/${period}`);
      const c = await ask(at.base, 'POST', '/v1/checkouts', { product_id: product, request_id: crypto.randomUUID(), customer: { email: me.email }, success_url: `${SITE}?paid=1`, metadata: { owner: me.id } });
      if (!/^https:\/\//.test(c.checkout_url ?? '') && !Deno.env.get('CREEM_API')) throw new Error('no checkout page');
      await rpc('plan_checkout', { person: me.id, checkout: c.id });
      return say(200, { url: c.checkout_url });
    }
    if (!now.chosen) return say(409, { error: "You don't have a plan yet." });
    const r = has.row, path = `/v1/subscriptions/${encodeURIComponent(r.sub)}`;
    if (b.action === 'portal') return say(200, { url: (await ask(at.base, 'POST', '/v1/customers/billing', { customer_id: r.customer })).customer_portal_link });
    if (b.action === 'cancel') { await ask(at.base, 'POST', `${path}/cancel`, { mode: 'scheduled', onExecute: 'cancel' }); await follow(at, r.sub, undefined, me.id); return say(200, state(await get(), at)); }
    if (b.action === 'resume') { await ask(at.base, 'POST', `${path}/resume`, {}); await follow(at, r.sub, undefined, me.id); return say(200, state(await get(), at)); }
    if (b.action === 'change') {
      if (!isPlan(b.plan) || b.plan === r.plan) return say(400, { error: 'Unknown plan.' });
      if (r.status !== 'active') return say(409, { error: r.status === 'scheduled_cancel' ? 'Keep your plan first, then change it.' : 'Your last payment failed. Update your card first.' });
      const up = order.indexOf(b.plan) > order.indexOf(has.now ?? r.plan), product = Object.keys(at.products).find((id) => at.products[id] === `${b.plan}/${r.period}`);
      // A plan larger than what is already paid for starts now and costs the difference now. A smaller one starts when that has run out.
      await ask(at.base, 'POST', `${path}/upgrade`, { product_id: product, update_behavior: up ? 'proration-charge-immediately' : 'proration-none' });
      await follow(at, r.sub, undefined, me.id);
      return say(200, state(await get(), at));
    }
    return say(400, { error: 'Unknown request.' });
  } catch (e) {
    console.error('billing:', (e as Error).message);
    return e instanceof Refused ? say(502, { error: "The payment company couldn't do that right now. Try again in a minute." }) : say(500, { error: 'Something went wrong. Try again.' });
  }
});
