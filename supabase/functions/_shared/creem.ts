// Creem, the company that takes the payments. Cards are only ever typed on its own pages. Needs one secret, CREEM_KEY.
// The plans and the address for its news are made here, the first time someone opens the billing page.
const KEY = (Deno.env.get('CREEM_KEY') || '').trim();
const HOSTS = Deno.env.get('CREEM_API') ? [Deno.env.get('CREEM_API')!] : /^creem_test_/.test(KEY) ? ['https://test-api.creem.io', 'https://api.creem.io'] : ['https://api.creem.io', 'https://test-api.creem.io'];
export const hasKey = () => !!KEY;
// What is for sale, in cents. Sizes and places are in the database (plan_size, plan_seats).
export const PLANS = {
  standard: { name: 'Standard', about: '100 GB of storage for your videos', month: 200, year: 2000 },
  pro: { name: 'Pro', about: '500 GB of storage, and one person you invite', month: 500, year: 5500 },
  max: { name: 'Max', about: '1 TB of storage, and two people you invite', month: 900, year: 10000 },
} as const;
export type Plan = keyof typeof PLANS;
export type Period = 'month' | 'year';
export const isPlan = (s: unknown): s is Plan => typeof s === 'string' && Object.hasOwn(PLANS, s);
export type Place = { key: string; base: string; test: boolean; secret: string; products: Record<string, string> };
const NEWS = ['checkout.completed', 'subscription.active', 'subscription.trialing', 'subscription.paid', 'subscription.update', 'subscription.scheduled_cancel', 'subscription.past_due', 'subscription.unpaid', 'subscription.paused', 'subscription.canceled', 'subscription.expired', 'refund.created', 'dispute.created'];

const enc = new TextEncoder(), hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, '0')).join('');
// A new key, or a new price, means setting up again.
export const mark = async () => hex(await crypto.subtle.digest('SHA-256', enc.encode(`${KEY}|${JSON.stringify(PLANS)}`)));
export class Refused extends Error { constructor(public status: number, message: string) { super(message); } }
// deno-lint-ignore no-explicit-any
export async function ask(base: string, method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(base + path, { method, headers: { 'x-api-key': KEY, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) }), t = await r.text();
  if (!r.ok) throw new Refused(r.status, `${method} ${path.split('?')[0]} answered ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}
export async function setUp(news: string): Promise<Place> {
  let base = '', why: unknown = null;
  for (const h of HOSTS) try { await ask(h, 'GET', '/v1/products/search?page_number=1&page_size=1'); base = h; break; } catch (e) { why = e; if (!(e instanceof Refused) || ![401, 403].includes(e.status)) break; }
  if (!base) throw why;
  const products: Record<string, string> = {}; let test = false;
  for (const [plan, p] of Object.entries(PLANS)) for (const period of ['month', 'year'] as const) {
    // The same external_id always means the same product, so doing this twice changes nothing.
    const made = await ask(base, 'POST', '/v1/products', { external_id: `green-vault-${plan}-${period}-${p[period]}`, name: `Green Vault ${p.name}`, description: `${p.about}. Renews every ${period}, cancel any time.`, price: p[period], currency: 'USD', billing_type: 'recurring', billing_period: period === 'month' ? 'every-month' : 'every-year', tax_mode: 'inclusive', tax_category: 'saas' });
    products[made.id] = `${plan}/${period}`; test = made.mode !== 'prod';
  }
  const had = ((await ask(base, 'GET', '/v1/webhooks')).items ?? []).find((w: { url: string }) => w.url === news);
  const hook = had ?? await ask(base, 'POST', '/v1/webhooks', { url: news, name: 'Green Vault', events: NEWS });
  const secret = hook.secret ?? (await ask(base, 'GET', `/v1/webhooks/${hook.id}/secret`)).secret;
  if (!secret) throw new Error('no secret for the news');
  return { key: await mark(), base, test, secret, products };
}
export async function genuine(place: Place, raw: string, sign: string) {
  if (!/^[a-f0-9]{64}$/i.test(sign)) return false;
  const k = await crypto.subtle.importKey('raw', enc.encode(place.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', k, Uint8Array.from(sign.match(/../g)!, (h) => parseInt(h, 16)), enc.encode(raw));
}
