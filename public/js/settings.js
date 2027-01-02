// Settings: a list at the side, one page for each subject.
import { html, api, useState, useEffect, useRef, useLoad, Icon, Link, Loading, Menu, Dialog, Mark, Logo, Wordmark, bytes, plural, fail, toast, go, prefs, setPref, setTheme, setLang, lang, LANGS, tr, account, shares, claudeTags, hosted, clock, brandLook } from './ui.js';
import { Badge, Choice, Switch } from './sidebar.js';
import { shrunk } from './project.js';
import { Billing, Members } from './billing.js';

const pages = (me) => [
  ['Account', [!claudeTags && ['branding', 'brand', 'Branding'], claudeTags && ['people', 'person', 'People'], account && me.role !== 'member' && ['billing', 'card', 'Plan and billing'], account && ['members', 'people', 'Members'], me.edit && ['usage', 'chart', 'Usage'], me.edit && ['storage', 'disk', 'Storage']]],
  ['Preferences', [['appearance', 'theme', 'Appearance'], ['playback', 'film', 'Playback and uploads'], account && ['alerts', 'mail', 'Email alerts'], account && ['app', 'phone', 'Phone and computer'], ['shortcuts', 'keys', 'Keyboard shortcuts']]],
  ['Manage', [me.edit && ['projects', 'archive', 'Projects'], shares && ['links', 'link', 'Share links', '/links']]],
  ['Security', [!claudeTags && ['login', 'lock', 'Login'], shares && me.role !== 'member' && ['rules', 'shield', 'New share links']]],
].map(([t, l]) => [t, l.filter(Boolean)]).filter(([, l]) => l.length);

export function SettingsList({ me, page, whole }) {
  const row = ([key, icon, name, href]) => html`<div class="twig ${page === key ? 'on' : ''}" key=${key} style=${{ '--deep': 0 }}><${Link} href=${href ?? `/settings/${key}`} class="card-link" aria-label=${name} aria-current=${page === key ? 'page' : undefined} /><${Icon} i=${icon} size="17" /><span class="name">${name}</span>${whole && html`<${Icon} i="right" size="15" />`}</div>`;
  return html`<aside class=${whole ? 'settings-list' : 'pane'} aria-label="Settings"><header><div class="pane-head"><${Badge} name=${me.name || 'You'} id="me" /><span class="pane-name"><b translate="no">${me.name || 'You'}</b><small>Settings</small></span></div></header>
    <div class="pane-body">${pages(me).map(([title, list]) => html`<section key=${title}><h2>${title}</h2>${list.map(row)}</section>`)}</div></aside>`;
}

export function Settings({ page, me, reloadMe, signOut, openSettings, slim, setDialog, close }) {
  if (!page) return html`<main class="page"><${SettingsList} me=${me} whole /></main>`;
  const [, , title] = pages(me).flatMap(([, l]) => l).find(([k]) => k === page) || [], Page = PAGES[page];
  if (!title) return html`<div class="state"><p>That page doesn't exist.</p><${Link} href="/settings" class="btn">Go to settings<//></div>`;
  return html`<main class="page settings"><div class="page-head">${slim && html`<${Link} href="/settings" class="icon-btn" aria-label="Back to settings"><${Icon} i="back" /><//>`}<h1>${title}</h1></div><${Page} ...${{ me, reloadMe, signOut, openSettings, setDialog, close }} /></main>`;
}
const Part = ({ title, note, children, cls = '' }) => html`<section class="part ${cls}">${title && html`<h2>${title}</h2>`}${note && html`<p class="muted">${note}</p>`}${children}</section>`;

// ---- account
const ACCENTS = ['#2fc87a', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#14b8a6', '#64748b'];
function Branding({ me, reloadMe }) {
  const { data, error, refresh } = useLoad(() => api('/brand'), []), [name, setName] = useState(me.name || '');
  const save = async (e) => { e.preventDefault(); try { await api('/settings', { method: 'PATCH', body: { name } }); reloadMe(); toast('Name saved'); } catch (x) { fail(x); } };
  return html`<${Part} title="You" note="Clients see this name, and its first letter is your watermark.">
      <form class="name-card" onSubmit=${save}><span class="name-tile" translate="no">${([...(name.trim() || 'G')][0]).toUpperCase()}</span><label class="field" for="my-name">Your name<input id="my-name" value=${name} maxlength="60" onInput=${(e) => setName(e.target.value)} /></label><button class="btn primary" disabled=${!name.trim() || name.trim() === me.name}>Save</button></form><//>
    ${shares && me.role !== 'member' && html`<${Part} title="Share pages" note="What clients see when they open one of your share links. It changes on the links you already sent too.">${data ? html`<${SharePages} key=${JSON.stringify([data.logo?.length, data.header?.length, data.accent])} saved=${data} me=${me} refresh=${refresh} />` : html`<${Loading} error=${error} />`}<//>`}`;
}
function SharePages({ saved, me, refresh }) {
  const start = { logo: saved.logo ?? null, header: saved.header ?? null, accent: saved.accent ?? null }, [o, put] = useState(start), [busy, setBusy] = useState(false), [view, setView] = useState('folder'), logo = useRef(), header = useRef();
  const set = (x) => put((was) => ({ ...was, ...x })), same = JSON.stringify(o) === JSON.stringify(start), plain = !o.logo && !o.header && !o.accent;
  const pick = (k, w, h, most) => async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) try { set({ [k]: await shrunk(f, w, h, most, k === 'logo') }); } catch (x) { fail(x); } };
  const save = async () => { setBusy(true); try { await api('/brand', { method: 'PATCH', body: o }); await refresh(); toast('Branding saved'); } catch (x) { fail(x); } setBusy(false); };
  const accent = o.accent || ACCENTS[0], remove = (k, what) => o[k] && html`<button class="drop-pic" aria-label=${what} title=${what} onClick=${() => set({ [k]: null })}><${Icon} i="x" size="11" /></button>`;
  return html`<div class="brand-box"><div class="brand-set">
      <div><h3>Logo</h3><span class="own-pic"><button class="logo-pick" aria-label="Choose a logo" onClick=${() => logo.current.click()}>${o.logo ? html`<img src=${o.logo} alt="" />` : html`<${Icon} i="plus" size="20" />`}</button>${remove('logo', 'Remove the logo')}</span><input ref=${logo} class="logo-file" type="file" accept="image/*" hidden onChange=${pick('logo', 256, 256, 45_000)} /></div>
      <div><h3>Header image</h3><span class="own-pic wide"><button class="header-pick" aria-label="Choose a header image" onClick=${() => header.current.click()}>${o.header ? html`<img src=${o.header} alt="" />` : html`<${Icon} i="image" size="20" />`}</button>${remove('header', 'Remove the header image')}</span><input ref=${header} class="header-file" type="file" accept="image/*" hidden onChange=${pick('header', 1440, 480, 130_000)} /></div>
      <div><h3>Colour</h3><div class="dots" role="group" aria-label="Colour">${ACCENTS.map((c, i) => html`<button key=${c} style=${{ background: c }} aria-label=${i ? c : 'Green Vault green'} aria-pressed=${accent === c} onClick=${() => set({ accent: i ? c : null })}></button>`)}<label class="own-dot" title="Any colour" style=${{ '--pick-now': ACCENTS.includes(accent) ? 'transparent' : accent }}><input type="color" aria-label="Any colour" value=${accent} onInput=${(e) => set({ accent: e.target.value })} /></label></div></div>
      <footer><button class="btn" disabled=${plain} onClick=${() => set({ logo: null, header: null, accent: null })}>Reset</button><button class="btn primary" disabled=${same || busy} onClick=${save}>Save</button></footer></div>
    <div class="brand-look"><${Choice} label="Preview" value=${view} onPick=${setView} options=${[['folder', 'Folder'], ['video', 'Video']]} />
      <div class="mini-page" style=${brandLook(o.accent)} aria-hidden="true"><div class="mini-bar">${o.logo ? html`<img src=${o.logo} alt="" />` : html`<${Logo} size="17" /><${Wordmark} />`}<span class="grow"></span><i class="mini-btn">${view === 'folder' ? 'Download all' : 'Approve'}</i></div>
        ${view === 'folder' ? html`<div class="mini-head ${o.header ? 'photo' : ''}" style=${o.header ? { backgroundImage: `url(${o.header})` } : undefined}><b>Your title</b></div><div class="mini-cards">${[1, 2, 3, 4].map((n) => html`<i key=${n} class=${n === 1 ? 'hot' : ''}><b></b><s></s></i>`)}</div>`
          : html`<div class="mini-video"><div><${Mark} name=${me.name || 'G'} /><${Icon} i="play" size="26" /><u></u></div><aside><b>Comments</b><s></s><s></s><s></s><i class="mini-btn">Comment</i></aside></div>`}</div></div></div>`;
}

const KINDS = [['video', 'Videos'], ['image', 'Pictures'], ['audio', 'Sound'], ['file', 'Documents']];
function kindsOf(data) { const out = {}; for (const [k, x] of Object.entries(data.kinds)) { const to = KINDS.some(([y]) => y === k) ? k : 'file'; (out[to] ??= { files: 0, bytes: 0 }).files += x.files; out[to].bytes += x.bytes; } return KINDS.filter(([k]) => out[k]).map(([k, name]) => ({ k, name, ...out[k] })); }
function Usage() {
  const { data, error } = useLoad(() => api('/usage'), []);
  if (!data) return html`<${Loading} error=${error} />`;
  const c = data.counts, tile = (n, label, href) => html`<div class="stat-tile" key=${label}><b>${n}</b><span>${label}</span>${href && html`<${Link} href=${href} class="card-link" aria-label=${label} />`}</div>`;
  return html`<${Part} title="In your vault"><div class="stat-tiles">${tile(c.projects, 'Projects', '/')}${tile(c.folders, 'Folders')}${tile(c.files, 'Files')}${tile(clock(c.seconds), 'Length of all videos')}</div><//>
    <${Part} title="With clients"><div class="stat-tiles">${shares && tile(c.links, 'Share links', '/links')}${shares && tile(c.views, 'Times opened', '/links')}${tile(c.comments, 'Comments', '/notifications')}${tile(c.approved, 'Files approved')}</div><//>`;
}
function Storage({ me }) {
  const { data, error } = useLoad(() => api('/usage'), []);
  if (!data) return html`<${Loading} error=${error} />`;
  const kinds = kindsOf(data), all = kinds.reduce((n, x) => n + x.bytes, 0) + data.trash.bytes, full = me.max ? Math.min(100, (me.used / me.max) * 100) : 0, most = data.projects[0]?.bytes || 1;
  return html`<${Part}><div class="space"><p><b>${bytes(me.used)}</b> <span>${me.max ? `of ${bytes(me.max)} used` : 'used'}</span></p>
      ${me.max ? html`<div class="space-bar" role="img" aria-label=${`${Math.round(full)}% full`}><i style=${{ width: `${full}%` }}></i></div>` : ''}
      ${me.max && html`<small>${`${bytes(Math.max(0, me.max - me.used))} left`}</small>`}</div><//>
    ${all > 0 && html`<${Part} title="By type"><div class="split" role="img" aria-label="By type">${kinds.map((x) => html`<i key=${x.k} class="k-${x.k}" style=${{ flex: x.bytes }} title=${`${tr(x.name)}: ${bytes(x.bytes)}`}></i>`)}${data.trash.bytes > 0 && html`<i class="k-trash" style=${{ flex: data.trash.bytes }} title=${`${tr('Trash')}: ${bytes(data.trash.bytes)}`}></i>`}</div>
      <ul class="legend">${kinds.map((x) => html`<li key=${x.k}><i class="k-${x.k}"></i><span>${x.name}</span><small>${plural(x.files, 'file')}</small><b>${bytes(x.bytes)}</b></li>`)}<li><i class="k-trash"></i><span>Trash</span>${data.trash.files ? html`<${Link} href="/trash" class="text">Open trash<//>` : html`<small>Empty</small>`}<b>${bytes(data.trash.bytes)}</b></li></ul><//>`}
    ${data.projects.length > 0 && html`<${Part} title="By project"><ul class="bars">${data.projects.map((p) => html`<li key=${p.id}><${Link} href="/p/${p.id}" class="card-link" aria-label=${p.name} /><span translate="no">${p.name}</span><i><u style=${{ width: `${Math.max(1, (p.bytes / most) * 100)}%` }}></u></i><b>${bytes(p.bytes)}</b></li>`)}</ul><//>
    <${Part} title="Largest files"><ul class="bars plain">${data.biggest.map((f) => html`<li key=${f.id}><${Link} href="/a/${f.id}" class="card-link" aria-label=${f.name} /><span translate="no">${f.name}</span><small translate="no">${f.project}</small><b>${bytes(f.bytes)}</b></li>`)}</ul><//>`}`;
}
const People = ({ me }) => html`<${Part}><section class="panel"><div class="set"><span class="who-am"><${Badge} name=${me.name || 'You'} round /><span><b translate="no">${me.name || 'You'}</b><small>${me.edit ? 'You manage this vault' : me.write ? 'You can comment and approve' : 'You can view this vault'}</small></span></span></div>
  <div class="set"><span><b>Share this vault</b><small>Everyone you add can see every project in it</small></span><claude-share hidden><button class="btn">Share vault</button></claude-share></div></section><//>`;

// ---- preferences
function Appearance() {
  const now = prefs().theme === 'light' ? 'light' : 'dark';
  return html`<${Part} title="Theme"><div class="theme-picks" role="radiogroup" aria-label="Theme">${[['dark', 'Dark'], ['light', 'Light']].map(([k, t]) => html`<button key=${k} role="radio" aria-checked=${now === k} class="theme-pick ${k}" onClick=${() => setTheme(k)}><span><i></i><b></b><b></b><b></b><s></s></span>${t}</button>`)}</div><//>
    <${Part} title="Language" note="Changes the wording everywhere. Names of your files, folders and comments stay as they are."><div class="lang-picks" role="radiogroup" aria-label="Language">${LANGS.map(([k, name]) => html`<button key=${k} role="radio" aria-checked=${lang() === k} lang=${k} translate="no" onClick=${() => setLang(k)}>${name}${lang() === k && html`<${Icon} i="check" size="16" />`}</button>`)}</div><//>
    <${Part} title="Layout"><section class="panel"><${Switch} k="rail" label="Narrow sidebar" note="Show icons only" /><label class="set"><span><b>Folder list in projects</b><small>Opens beside your files</small></span><input type="checkbox" role="switch" class="switch" id="set-pane" checked=${prefs().pane !== false} onChange=${(e) => setPref('pane', e.target.checked)} /></label></section><p class="muted foot">These are remembered in this browser.</p><//>`;
}
const Playback = () => html`<${Part}><section class="panel"><${Switch} k="loop" label="Repeat videos" note="Start again when a video ends" /><${Switch} k="resolved" label="Show resolved comments" note="Keep finished comments in the list" /></section>${account && html`<p class="muted foot">Originals are always kept exactly as you upload them. Lighter copies are made beside them, so videos play smoothly.</p>`}<p class="muted foot">These are remembered in this browser.</p><//>`;
const KEYS = [['Search', ['/']], ['Play or pause', ['Space']], ['One frame back or forward', ['←', '→']], ['One second back or forward', ['Shift', '← →']], ['Back 5 seconds, pause, play faster', ['J', 'K', 'L']], ['Mute', ['M']], ['Full screen', ['F']], ['Write a comment', ['C']], ['Send a comment', ['Ctrl or ⌘', 'Enter']], ['Select everything', ['Ctrl or ⌘', 'A']]];
const Shortcuts = () => html`<${Part}><section class="panel keys">${KEYS.map(([what, k]) => html`<div class="set" key=${what}><span>${what}</span><span>${k.map((x) => html`<kbd>${x}</kbd>`)}</span></div>`)}</section><//>`;

// Email alerts for client feedback, and for clients when they get a reply.
function Alerts({ me: { email } }) {
  const [on, setOn] = useState(true), [ready, setReady] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => { account.mailOn().then(setOn); account.mail('status').then((r) => setReady(r.ready), () => setReady(false)); }, []);
  const flip = async (e) => { const v = e.target.checked; setOn(v); try { await account.setMail(v); } catch (x) { setOn(!v); fail(x); } };
  const test = async () => { setBusy(true); try { await account.mail('test'); toast(`Test email sent to ${email}`); } catch (x) { fail(x); } setBusy(false); };
  return html`<${Part}><section class="panel"><label class="set"><span><b>Email me about client feedback</b><small>${ready === false ? 'Waiting for a mailbox to send from' : `Sent to ${email}`}</small></span><input type="checkbox" role="switch" class="switch" checked=${on} disabled=${ready === false} onChange=${flip} /></label>
    <div class="set"><span><b>Clients hear back too</b><small>If they leave an email, they're told when you reply</small></span>${ready && html`<button class="btn" disabled=${busy} onClick=${test}>${busy ? 'Sending…' : 'Send a test'}</button>`}</div></section><//>`;
}
function App() {
  const { done, ask, apple } = account.install;
  return html`<${Part}><section class="panel"><div class="set"><span><b>${done ? 'Green Vault is installed here' : 'Install Green Vault as an app'}</b><small>${done ? 'You are using the app right now' : ask ? 'Adds an icon and opens in its own window'
    : apple ? 'In Safari, tap Share, then Add to Home Screen' : "In your browser's menu, choose Install app or Add to Home screen"}</small></span>${!done && ask && html`<button class="btn primary" onClick=${ask}>Install</button>`}</div></section><//>`;
}

// ---- manage
function Projects({ openSettings }) {
  const { data, error } = useLoad(() => api('/projects'), []);
  if (!data) return html`<${Loading} error=${error} />`;
  return html`<${Part} note="Names, covers and locks for every project in one place."><section class="panel">${!data.projects.length && html`<p class="muted">No projects yet</p>`}${data.projects.map((p) => html`<div class="set" key=${p.id}><span class="who-am"><${Badge} name=${p.name} id=${p.id} /><span><b translate="no">${p.name}</b><small>${[p.files ? plural(p.files, 'file') : 'Empty', p.files > 0 && bytes(p.bytes), p.restricted && 'Locked', p.muted && 'Notifications are off', p.inactive && 'Inactive'].filter(Boolean).join(' · ')}</small></span></span><${Link} href="/p/${p.id}" class="btn small">Open<//><button class="btn small" onClick=${() => openSettings(p.id)}>Edit</button></div>`)}</section><//>`;
}

// ---- security
function Rules() {
  const { data, error, refresh } = useLoad(() => api('/brand'), []);
  if (!data) return html`<${Loading} error=${error} />`;
  const o = { allow_comments: true, allow_approve: true, allow_download: false, watermark: false, password: false, days: null, ...data.links };
  const set = async (x) => { try { await api('/brand', { method: 'PATCH', body: { links: { ...o, ...x } } }); refresh(); } catch (e) { fail(e); } };
  const row = (k, label, note) => html`<label class="set" key=${k}><span><b>${label}</b><small>${note}</small></span><input type="checkbox" role="switch" class="switch" id=${`rule-${k}`} checked=${o[k]} onChange=${(e) => set({ [k]: e.target.checked })} /></label>`;
  return html`<${Part} title="What clients may do" note="Every new share link starts like this. You can still change each link before you send it."><section class="panel">${row('allow_comments', 'Comments', 'They can write on your videos')}${row('allow_approve', 'Approvals', 'They can approve or ask for changes')}${row('allow_download', 'Downloads', 'They can save the files')}</section><//>
    <${Part} title="Protection"><section class="panel">${row('watermark', 'Watermark', 'Your initial, in the top right corner.')}${row('password', 'Ask for a password', "You're asked to choose one for each link")}
      <div class="set"><span><b>Links stop working after</b><small>Old links close by themselves</small></span><select aria-label="Links stop working after" value=${o.days ?? ''} onChange=${(e) => set({ days: Number(e.target.value) || null })}>${[[null, 'Never'], ...[7, 14, 30, 90].map((d) => [d, `${d} days`])].map(([v, t]) => html`<option key=${t} value=${v ?? ''} selected=${v === o.days}>${t}</option>`)}</select></div></section><//>
    <${Part} title="Links you already sent"><section class="panel"><div class="set"><span><b>Share links</b><small>See, edit or turn off links you sent to clients</small></span><${Link} href="/links" class="btn">Open links<//></div></section><//>`;
}
function Login({ me, signOut }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  if (!account) return html`<${Part}><section class="panel"><div class="set"><span><b>Sign out</b><small>You'll need your password to come back</small></span><button class="btn" onClick=${signOut}>Sign out</button></div></section><//>`;
  const others = async () => { setBusy(true); try { await account.logOutOthers(); toast('Your other devices were logged out'); } catch (x) { fail(x); } setBusy(false); };
  return html`<${Part}><section class="panel"><div class="set"><span><b translate="no">${me.email}</b><small>The email you log in with</small></span><button class="btn" onClick=${signOut}>Log out</button></div>
    <div class="set"><span><b>Password</b><small>You'll be asked for the one you have now</small></span><button class="btn" onClick=${() => setOpen(true)}>Change password</button></div>
    <div class="set"><span><b>Other devices</b><small>Log out everywhere except here</small></span><button class="btn" disabled=${busy} onClick=${others}>Log out others</button></div></section>${open && html`<${ChangePassword} email=${me.email} onClose=${() => setOpen(false)} />`}<//>`;
}
// The current password first. Someone who forgot it gets a link by email instead.
function ChangePassword({ email, onClose }) {
  const [f, set] = useState({ current: '', password: '' }), [see, setSee] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [sent, setSent] = useState(false), first = useRef();
  useEffect(() => { first.current?.focus(); }, []);
  const run = (job) => async (e) => { e.preventDefault(); if (busy) return; setBusy(true); setErr(''); try { await job(); } catch (x) { setErr(x.message); } setBusy(false); };
  const save = run(async () => { await account.changePassword(f); toast('Password changed. Your other devices were logged out.'); onClose(); }), link = run(async () => { await account.sendLink(); setSent(true); });
  const field = (k, label, auto, hint) => html`<label class="field" for=${`pw-${k}`}>${label}<span class="with"><input id=${`pw-${k}`} ref=${k === 'current' ? first : undefined} type=${see ? 'text' : 'password'} autocomplete=${auto} maxlength="72" value=${f[k]} onInput=${(e) => set({ ...f, [k]: e.target.value })} />${k === 'password' && html`<button type="button" class="text" onClick=${() => setSee(!see)}>${see ? 'Hide' : 'Show'}</button>`}</span>${hint && html`<small>${hint}</small>`}</label>`;
  if (sent) return html`<${Dialog} title="Check your email" onClose=${onClose}><p>We sent a link to <b translate="no">${email}</b></p><p class="muted">Open it to choose a new password. It works once, for 5 minutes. Check your spam folder too.</p>${err && html`<p class="error" role="alert">${err}</p>`}
    <footer><button type="button" class="btn" disabled=${busy} onClick=${link}>Send it again</button><button type="button" class="btn primary" onClick=${onClose}>Done</button></footer><//>`;
  return html`<${Dialog} title="Change password" onClose=${onClose} hold><form class="new-pass" onSubmit=${save}><input class="sr" type="text" autocomplete="username" value=${email} readonly tabindex="-1" aria-hidden="true" />
    ${field('current', 'Current password', 'current-password')}<button type="button" class="text" disabled=${busy} onClick=${link}>Forgot your current password?</button>${field('password', 'New password', 'new-password', 'At least 10 characters')}
    ${err && html`<p class="error" role="alert">${err}</p>`}<footer><button type="button" class="btn" onClick=${onClose}>Cancel</button><button class="btn primary" disabled=${busy || !f.current || !f.password}>${busy ? 'One moment…' : 'Save password'}</button></footer></form><//>`;
}
const PAGES = { billing: Billing, members: Members, branding: Branding, people: People, usage: Usage, storage: Storage, appearance: Appearance, playback: Playback, alerts: Alerts, app: App, shortcuts: Shortcuts, projects: Projects, rules: Rules, login: Login };
