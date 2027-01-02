// Sign up, log in and forgotten passwords, for the version that runs as its own website.
import { html, useState, useEffect, useRef, account, prefs, Logo, Wordmark } from './ui.js';
import { Looks } from './sidebar.js';

const SAY = {
  signup: ['Create your vault', 'One private place for your footage, on every device you use.', 'Create account'],
  login: ['Welcome back', 'Log in to open your vault.', 'Log in'],
  forgot: ['Reset your password', "Enter your email and we'll send you a code.", 'Send code'],
  code: ['Check your email', '', 'Confirm'],
  fresh: ['Choose a new password', 'Use at least 10 characters.', 'Save password'],
};
const AGAIN = 25; // seconds before another code can be asked for

// `note` says why someone has to log in, when they followed a link.
export function Auth({ onDone, note: why }) {
  const [mode, setMode] = useState(account.resetting ? 'fresh' : location.hash === '#signup' ? 'signup' : 'login'), [what, forWhat] = useState('start');
  const [f, set] = useState({ name: '', email: '', password: '', code: '' }), [err, setErr] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [see, setSee] = useState(false), [wait, setWait] = useState(0), [going, setGoing] = useState(false), first = useRef(false);
  // A brand new vault starts with its first account; everyone after that is asked to log in or sign up.
  const check = async () => { setErr(''); try { first.current = await account.isNew(); if (first.current) setMode((m) => (m === 'login' ? 'signup' : m)); } catch (e) { setErr(e.message); } };
  useEffect(() => { check(); }, []);
  useEffect(() => { if (['signup', 'forgot'].includes(mode)) account.wake(); }, [mode]);
  useEffect(() => { if (wait > 0) { const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); } }, [wait]);
  const to = (m) => { setMode(m); setErr(''); setNote(''); set((x) => ({ ...x, code: '' })); };
  const field = (k, label, type, auto, hint) => html`<label class="field" for=${`auth-${k}`}>${label}<span class="with"><input id=${`auth-${k}`} type=${k === 'password' && see ? 'text' : type} autocomplete=${auto} required value=${f[k]} maxlength=${k === 'password' ? 72 : 254} autocapitalize=${k === 'name' ? 'words' : 'none'} onInput=${(e) => set({ ...f, [k]: e.target.value })} />
    ${k === 'password' && html`<button type="button" class="text" onClick=${() => setSee(!see)}>${see ? 'Hide' : 'Show'}</button>`}</span>${hint && html`<small>${hint}</small>`}</label>`;
  // The next page opens at once, while the code is on its way. If it can't be sent, you come back and are told why.
  const sendCode = async (kind) => {
    const back = mode === 'code' ? 'code' : kind === 'forgot' ? 'forgot' : 'signup', alone = kind === 'start' && first.current;
    if (!alone) { forWhat(kind); setWait(AGAIN); to('code'); setBusy(false); }
    setGoing(true);
    try { const r = await account.sendCode({ action: kind, name: f.name, email: f.email, password: f.password, first: alone }); if (r.ready) return true; if (alone) { forWhat(kind); setWait(AGAIN); to('code'); } return false; } catch (x) { if (back !== 'code') to(back); setWait(0); throw x; } finally { setGoing(false); }
  };
  const confirm = async (code) => {
    if (busy) return;
    setBusy(true); setErr(''); setNote('');
    try {
      await account.confirm({ email: f.email, code, what });
      if (what === 'forgot') { set((x) => ({ ...x, password: '' })); to('fresh'); setBusy(false); return; }
      // The address is theirs, so now the password they typed becomes the password of the account.
      try { await account.finish({ name: f.name.trim(), password: f.password }); } catch (x) { set((y) => ({ ...y, password: '' })); to('fresh'); setErr(x.message); setBusy(false); return; }
      await finish(); return;
    } catch (x) { setErr(x.message); set((y) => ({ ...y, code: '' })); }
    setBusy(false);
  };
  const finish = async () => { account.done = true; if (['#signup', '#join'].includes(location.hash)) history.replaceState(null, '', location.pathname); await onDone(); };
  const send = async (e) => {
    e.preventDefault(); setErr(''); setNote('');
    if (mode === 'code') return confirm(f.code);
    setBusy(true);
    try {
      if (['signup', 'fresh'].includes(mode)) await account.strong(f.password);
      if (mode === 'forgot') await sendCode('forgot');
      else {
        if (mode === 'signup' && !(await sendCode('start'))) { setBusy(false); return; }
        if (mode === 'signup' || mode === 'login') await account.logIn(f);
        if (mode === 'fresh') await (account.resetting ? account.reset(f.password) : account.setPassword(f.password));
        await finish(); return;
      }
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const again = async () => { setErr(''); setNote(''); try { await sendCode(what); setNote('A new code is on its way.'); } catch (x) { setErr(x.message); } };
  // Google's button, on the pages where it makes sense. If it can't load, the page simply goes without.
  const spot = useRef(), quick = !!account.google && ['signup', 'login'].includes(mode), [shown, setShown] = useState(true);
  useEffect(() => { if (quick && spot.current) account.google(spot.current, prefs().theme === 'light', finish, (x) => setErr(x.message)).catch(() => setShown(false)); }, [mode]);
  const [title, sub, action] = SAY[mode] || ['Green Vault', err ? '' : 'Opening…', ''];
  return html`<main class="auth"><section class="auth-art" aria-hidden="true"><${Dial} /><p>Your footage, locked away safely and ready to review.</p></section>
    <section class="auth-form"><div class="brand"><${Logo} size="34" /><${Wordmark} /><span class="grow"></span><${Looks} /></div>
      <form onSubmit=${send} key=${mode}><div><h1>${title}</h1>${mode === 'code' ? html`<p class="muted">${going ? 'Sending a code to' : 'We sent a code to'} <b translate="no">${f.email.trim()}</b></p>` : html`<p class="muted">${why && mode === 'login' ? why : sub}</p>`}</div>
        ${quick && shown && html`<div class="google" ref=${spot}></div><p class="or"><span>or</span></p>`}
        ${mode === 'signup' && field('name', 'Your name', 'text', 'name')}
        ${mode && !['fresh', 'code'].includes(mode) && field('email', 'Email', 'email', 'email')}
        ${['signup', 'login', 'fresh'].includes(mode) && field('password', mode === 'fresh' ? 'New password' : 'Password', 'password', mode === 'login' ? 'current-password' : 'new-password', mode === 'signup' && 'At least 10 characters')}
        ${mode === 'code' && html`<label class="field" for="auth-code">Code<input id="auth-code" class="code-in" type="text" inputmode="numeric" autocomplete="one-time-code" autofocus required maxlength="12" value=${f.code} onInput=${(e) => { const code = e.target.value.replace(/\D/g, '').slice(0, 6); set({ ...f, code }); if (code.length === 6 && f.code.length < 6) confirm(code); }} /><small>The code works for 5 minutes. Check your spam folder too.</small></label>`}
        ${err && html`<p class="error" role="alert">${err}</p>`}${note && html`<p class="good" role="status">${note}</p>`}
        ${mode ? html`<button class="btn primary" disabled=${busy || (mode === 'code' && f.code.length < 6)}>${busy ? 'One moment…' : action}</button>` : err && html`<button type="button" class="btn" onClick=${check}>Try again</button>`}
        ${mode === 'code' && html`<div class="code-more"><button type="button" class="text" disabled=${wait > 0 || busy} onClick=${again}>${wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}</button><button type="button" class="text" onClick=${() => to(what === 'forgot' ? 'forgot' : 'signup')}>Change email</button></div>`}
        ${mode === 'login' && html`<button type="button" class="text" onClick=${() => to('forgot')}>Forgot your password?</button>`}
        ${mode === 'fresh' && err && html`<button type="button" class="text" onClick=${() => { account.forgetLink(); to('forgot'); }}>Send a new code</button>`}
        ${mode === 'forgot' && html`<button type="button" class="text" onClick=${() => to('login')}>Back to log in</button>`}
        ${mode === 'login' && html`<p class="swap">New here? <button type="button" onClick=${() => to('signup')}>Create an account</button></p>`}
        ${mode === 'signup' && html`<p class="swap">Already have an account? <button type="button" onClick=${() => to('login')}>Log in</button></p>`}</form><p class="auth-foot"><a href="pricing.html">Plans and prices</a><a href="terms.html">Terms</a><a href="privacy.html">Privacy</a></p></section></main>`;
}

// A vault door, drawn large.
const Dial = () => { const spin = (n, f) => Array.from({ length: n }, (_, i) => f((i * 360) / n, i)); return html`<svg viewBox="-200 -200 400 400"><circle r="192" fill="#0f5a37" /><circle r="172" fill="#13693f" />
  ${spin(12, (a) => html`<circle cx="0" cy="-182" r="4.5" fill="#0b3d26" transform=${`rotate(${a})`} />`)}<circle r="128" fill="#0f5a37" /><circle r="118" fill="#0b2e1e" />
  ${spin(60, (a, i) => html`<path d=${`M0-112V${i % 5 ? -104 : -96}`} stroke="#4fd691" stroke-width=${i % 5 ? 1.5 : 3} transform=${`rotate(${a})`} />`)}
  <g class="wheel" fill="none" stroke="#2fc87a" stroke-width="13" stroke-linecap="round"><circle r="58" />${spin(3, (a) => html`<path d="M0-14V-78" transform=${`rotate(${a})`} />`)}<circle r="13" fill="#2fc87a" /></g></svg>`; };
