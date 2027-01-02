// Plans, payments and the people invited into a vault. Cards are typed on the payment company's own page, never here.
import { html, api, useState, useEffect, useRef, Icon, Link, Loading, Confirm, bytes, fail, toast, go, account, lang } from './ui.js';

const PLANS = [['standard', 'Standard', 100e9, 0], ['pro', 'Pro', 500e9, 1], ['max', 'Max', 1e12, 2]], nameOf = (k) => PLANS.find(([x]) => x === k)?.[1], rank = (k) => PLANS.findIndex(([x]) => x === k);
const WITH = { standard: ['For working on your own'], pro: ['Invite 1 person into your vault'], max: ['Invite 2 people into your vault'] };
const money = (cents) => `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`, day = (t) => new Date(t).toLocaleDateString(lang() === 'en' ? undefined : lang(), { day: 'numeric', month: 'long', year: 'numeric' });
const Yes = ({ children }) => html`<li><${Icon} i="check" size="15" /><span>${children}</span></li>`;

export function Billing({ me, reloadMe, setDialog, close }) {
  const [s, set] = useState(null), [err, setErr] = useState(null), [period, setPeriod] = useState('month'), [busy, setBusy] = useState(''), [paying, setPaying] = useState(account.justPaid);
  const fresh = async (x) => { set(x); if (x.period) setPeriod(x.period); await api('/room', { method: 'POST' }).catch(() => {}); reloadMe(); };
  useEffect(() => {
    let on = true;
    (async () => {
      let x = await account.billing('status');
      if (!account.justPaid) { if (on) { set(x); if (x.period) setPeriod(x.period); } return; }
      account.justPaid = false;
      // The payment page is quicker than its paperwork, so look a few times.
      for (let i = 0; on && i < 15; i++) { x = await account.billing('sync').catch(() => x); if (x.plan) break; await new Promise((ok) => setTimeout(ok, 2000)); }
      if (!on) return;
      setPaying(false); await fresh(x);
      if (x.plan) toast(`Thank you. You now have the ${nameOf(x.plan)} plan`);
    })().catch((e) => on && setErr(e));
    return () => { on = false; };
  }, []);
  const run = (key, job) => async () => { if (busy) return; setBusy(key); try { await job(); } catch (e) { fail(e); } setBusy(''); };
  if (!s) return html`<${Loading} error=${err} />`;
  const buy = (plan) => run(plan, async () => { location.assign((await account.billing('checkout', { plan, period })).url); await new Promise((ok) => setTimeout(ok, 8000)); });
  const portal = run('portal', async () => { location.assign((await account.billing('portal')).url); await new Promise((ok) => setTimeout(ok, 8000)); });
  const resume = run('resume', async () => { await fresh(await account.billing('resume')); toast('Your plan carries on'); });
  const change = (plan) => {
    const now = s.plan ?? s.chosen, up = rank(plan) > rank(now), back = plan === now, [, name, size, seats] = PLANS[rank(plan)];
    setDialog(html`<${Confirm} title=${`Change to ${name}?`} action=${`Change to ${name}`} plain onClose=${close} onYes=${async () => { await fresh(await account.billing('change', { plan })); toast(up || back ? `You now have the ${name} plan` : `${name} starts when your current plan runs out`); }}>
${[back && `You keep ${name} until ${day(s.later ?? s.until)}.`, back && 'There is nothing to pay now.', up && 'It starts now. Your card is charged only the difference for the time that is left.', !up && !back && `You keep ${nameOf(now)} until ${day(s.later ?? s.until)}.`, `After that you pay ${money(s.prices[plan][s.period])} ${s.period === 'month' ? 'a month' : 'a year'}.`,
        !up && !back && me.used > size && `You use ${bytes(me.used)}, so you'll need to make room before you can upload again.`, seats < PLANS[rank(now)][3] && 'People who no longer fit lose access, and nothing of theirs is deleted.'].filter(Boolean).map((t, i) => html`<span class="line" key=${i}>${t}</span>`)}<//>`);
  };
  const cancel = () => setDialog(html`<${Confirm} title="Cancel your plan?" action="Cancel plan" no="Keep it" onClose=${close} onYes=${async () => { await fresh(await account.billing('cancel')); toast('Your plan was cancelled'); }}>${[`You won't be charged again. Everything keeps working until ${day(s.until)}.`, "After that your vault goes back to the free size: your files stay, but you can't upload until they fit."].map((t, i) => html`<span class="line" key=${i}>${t}</span>`)}<//>`);
  const chosen = s.chosen && PLANS[rank(s.chosen)], stopping = s.status === 'scheduled_cancel', failing = ['past_due', 'unpaid', 'paused'].includes(s.status);
  return html`<div class="billing">
    ${paying && html`<p class="banner"><span class="spin"></span>Confirming your payment…</p>`}
    ${s.test && html`<p class="banner warn"><${Icon} i="shield" size="17" />Test mode: no real money moves, and only you can see these buttons working.</p>`}
    <section class="now-plan"><div><small>Your plan</small><b>${s.plan ? nameOf(s.plan) : chosen ? chosen[1] : 'Free'}</b><span>${failing ? 'Your last payment failed. Update your card to keep your plan.' : !chosen ? (s.ended ? 'Your plan has ended, so you have the free space now' : 'Free for as long as you like') : stopping ? `Ends on ${day(s.until)}` : s.later ? `${chosen[1]} starts on ${day(s.later)}` : `Renews on ${day(s.until)} for ${money(s.prices[s.chosen][s.period])}`}</span></div>
      <div class="room-now"><div class="space-bar"><i style=${{ width: `${me.max ? Math.min(100, (me.used / me.max) * 100) : 0}%` }}></i></div><small>${bytes(me.used)} of ${bytes(me.max)} used</small></div>
      ${chosen && html`<div class="now-acts">${stopping ? html`<button class="btn primary" disabled=${!!busy} onClick=${resume}>Keep my plan</button>` : ''}<button class=${`btn ${failing ? 'primary' : ''}`} disabled=${!!busy} onClick=${portal}>${busy === 'portal' ? 'Opening…' : failing ? 'Update card' : 'Card and invoices'}</button>${!stopping && html`<button class="btn quiet" disabled=${!!busy} onClick=${cancel}>Cancel plan</button>`}</div>`}</section>
    ${!chosen && html`<div class="period choice" role="group" aria-label="How often you pay">${[['month', 'Monthly'], ['year', 'Yearly']].map(([k, t]) => html`<button aria-pressed=${period === k} onClick=${() => setPeriod(k)}>${t}</button>`)}</div>`}
    <div class="plans">${PLANS.map(([k, name, size]) => {
      const on = s.chosen === k, p = s.prices[k], save = p.month * 12 - p.year;
      return html`<article key=${k} class="plan ${k === 'pro' && !chosen ? 'best' : ''} ${on ? 'on' : ''}"><header><h3>${name}</h3>${on ? html`<em>${s.later ? 'Starts later' : 'Your plan'}</em>` : k === 'pro' && !chosen && html`<em>Recommended</em>`}</header>
        <p class="price"><b>${money(p[period])}</b><span>${period === 'month' ? 'a month' : 'a year'}</span></p><small class="save">${period === 'year' ? `You save ${money(save)}` : 'Cancel any time'}</small>
        <p class="size"><b>${bytes(size)}</b> of storage</p><ul>${WITH[k].map((t) => html`<${Yes} key=${t}>${t}<//>`)}</ul>
        ${on ? html`<span class="btn flat">${s.later ? day(s.later) : 'Your plan'}</span>` : html`<button class="btn ${k === 'pro' || chosen ? 'primary' : ''}" disabled=${!s.open || !!busy || paying || stopping || failing} onClick=${chosen ? () => change(k) : buy(k)}>${busy === k ? 'Opening…' : !s.open ? 'Opening soon' : chosen ? `Change to ${name}` : `Choose ${name}`}</button>`}</article>`; })}</div>
    <section class="all-plans"><h3>Every plan has</h3><ul><${Yes}>Originals kept exactly as you upload them<//><${Yes}>Lighter copies in several qualities<//><${Yes}>Videos of any length<//><${Yes}>Share links with passwords and watermarks<//><${Yes}>Comments and approvals from clients, who need no account<//><${Yes}>Your own branding on client pages<//></ul></section>
    <p class="pay-note"><${Icon} i="lock" size="15" /><span>Pay by bank card. Creem, our payment partner, handles it on its own secure page, so your card number never reaches Green Vault. <a href="terms.html" target="_blank">Terms</a> <a href="privacy.html" target="_blank">Privacy</a></span></p></div>`;
}

// ---- people
export function Members({ me, setDialog, close, reloadMe }) {
  const [t, set] = useState(null), [err, setErr] = useState(null), [email, setEmail] = useState(''), [busy, setBusy] = useState(false), input = useRef();
  const load = () => account.team('list').then(set, setErr), guest = me.role === 'member';
  useEffect(() => { if (!guest) load(); }, []);
  if (guest) return html`<${Joined} ...${{ me, setDialog, close }} />`;
  if (!t) return html`<${Loading} error=${err} />`;
  const left = t.seats - t.people.length, invite = async (e, again) => {
    e?.preventDefault(); if (busy) return; setBusy(true); const to = again ?? email.trim();
    try { const r = await account.team('invite', { email: to }); setEmail(''); toast(r.sent ? `Invitation sent to ${to}` : `${to} is invited. Ask them to log in with that address`); await load(); } catch (x) { fail(x); } setBusy(false);
  };
  const remove = (p) => setDialog(html`<${Confirm} title=${p.joined ? `Remove ${p.name || p.email}?` : 'Take back this invitation?'} action=${p.joined ? 'Remove' : 'Take it back'} onClose=${close} onYes=${async () => { await account.team('remove', { email: p.email }); await load(); reloadMe(); }}>${p.joined ? 'They lose access to your vault straight away. What they uploaded and wrote stays.' : `${p.email} won't be able to join with it.`}<//>`);
  return html`<div class="members">
    ${!t.seats ? html`<div class="invite-none"><span class="faces" aria-hidden="true"><i></i><i></i></span><h2>Work on your videos together</h2><p>Invite someone into your vault. They use their own login, and can upload, organise, comment and share with you.</p><p class="muted">Pro has room for 1 person, Max for 2.</p><${Link} href="/settings/billing" class="btn primary">See plans<//></div>`
      : html`<section class="part"><h2>Invite someone</h2><p class="muted">They join with their own login. They can see, upload, organise, comment and share, but not delete things for good, or see your billing.</p>
        ${left > 0 ? html`<form class="invite-box" onSubmit=${invite}><input ref=${input} type="email" required maxlength="254" autocomplete="off" aria-label="Email address" placeholder="name@example.com" value=${email} onInput=${(e) => setEmail(e.target.value)} /><button class="btn primary" disabled=${busy || !email.trim()}>${busy ? 'Sending…' : 'Send invitation'}</button></form>` : html`<p class="banner">${t.seats > 1 ? 'Both places in your plan are taken.' : 'The place in your plan is taken.'}${t.plan === 'pro' && html` <${Link} href="/settings/billing" class="text">Get one more with Max<//>`}</p>`}</section>`}
    <${Vaults} me=${me} />${(t.seats > 0 || t.people.length > 0) && html`<section class="part"><h2>People</h2><section class="panel"><div class="set"><span class="who-am"><${Face} name=${me.name || 'You'} /><span><b translate="no">${me.name || 'You'}</b><small translate="no">${me.email}</small></span></span><span class="role">Owner</span></div>
      ${t.people.map((p) => html`<div class="set" key=${p.email}><span class="who-am"><${Face} name=${p.name || p.email} /><span><b translate="no">${p.name && p.joined ? p.name : p.email}</b><small>${p.joined ? (p.active ? html`<span translate="no">${p.email}</span>` : 'No access: your plan has no place for them') : `Invited, waiting for an answer`}</small></span></span>
        <span class="row">${!p.joined && left >= 0 && html`<button class="btn small quiet" disabled=${busy} onClick=${() => invite(null, p.email)}>Send again</button>`}<button class="btn small" onClick=${() => remove(p)}>${p.joined ? 'Remove' : 'Take back'}</button></span></div>`)}</section></section>`}</div>`;
}
const Face = ({ name }) => html`<span class="badge round" aria-hidden="true">${([...name.trim()][0] || '?').toUpperCase()}</span>`;
function Joined({ me, setDialog, close }) {
  const v = me.vaults.find((x) => x.id === me.vault), leave = () => setDialog(html`<${Confirm} title="Leave this vault?" action="Leave" onClose=${close} onYes=${async () => { await account.team('leave', { vault: me.vault }); await account.openVault(null); }}>You'll need a new invitation to come back. What you uploaded stays there.<//>`);
  return html`<section class="part"><section class="panel"><div class="set"><span class="who-am"><${Face} name=${v?.name || 'V'} /><span><b><span translate="no">${v?.name}</span></b><small>Owner of this vault. You were invited into it</small></span></span><button class="btn" onClick=${leave}>Leave</button></div></section></section><${Vaults} me=${me} />`;
}
// Every vault this person can open, for when they have more than one.
const Vaults = ({ me }) => me.vaults?.length > 1 && html`<section class="part"><h2>Your vaults</h2><section class="panel">${me.vaults.map((v, i) => html`<div class="set" key=${v.id}><span class="who-am"><${Face} name=${v.name} /><b translate=${i ? 'no' : undefined}>${i ? v.name : 'My vault'}</b></span>${v.id === me.vault ? html`<span class="role">Open now</span>` : html`<button class="btn small" onClick=${() => account.openVault(v.id)}>Open</button>`}</div>`)}</section></section>`;
// Shown on the home page to whoever was invited.
export function Invites({ me }) {
  const [busy, setBusy] = useState(false);
  if (!me.invites?.length) return null;
  const answer = (x, yes) => async () => { setBusy(true); try { await account.team(yes ? 'join' : 'leave', { vault: x.id }); if (yes) return await account.openVault(x.id); dispatchEvent(new Event('data')); } catch (e) { fail(e); } setBusy(false); };
  return me.invites.map((x) => html`<section class="invited" key=${x.id}><${Face} name=${x.name} /><div><b><span translate="no">${x.name}</span> invited you to their vault</b><small translate="no">${x.email}</small></div><span class="row"><button class="btn" disabled=${busy} onClick=${answer(x, false)}>No thanks</button><button class="btn primary" disabled=${busy} onClick=${answer(x, true)}>Join</button></span></section>`);
}
