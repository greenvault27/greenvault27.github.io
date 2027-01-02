// The sidebar and the places it leads to: search, notifications, settings and upload.
import { html, api, useState, useEffect, useRef, useLoad, Icon, Link, Loading, Menu, Dialog, NameDialog, Status, Tip, bytes, ago, clock, plural, fail, toast, go, hosted, fileUrl, Logo, Wordmark, prefs, setPref, setTheme, setLang, lang, LANGS, claudeTags, shares, account } from './ui.js';
import { addTree } from './upload.js';

const TINTS = ['#2fc87a', '#5aa9f8', '#f2a65a', '#c792ea', '#f2788f', '#4fc7c7', '#d9c24f'];
const tint = (s) => TINTS[[...s].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 7) % TINTS.length];
export const Badge = ({ name, id, round }) => html`<span class="badge ${round ? 'round' : ''}" style=${{ '--tint': tint(id || name) }} aria-hidden="true">${([...name.trim()][0] || '?').toUpperCase()}</span>`;

// Opens from your picture at the bottom: where settings, language and theme are.
export const themes = () => [['dark', 'Dark', 'moon'], ['light', 'Light', 'sun']].map(([k, label, icon]) => ({ icon, label, on: (prefs().theme === 'light' ? 'light' : 'dark') === k, run: () => setTheme(k) }));
export const languages = () => LANGS.map(([k, name]) => ({ label: name, own: true, on: k === lang(), run: () => setLang(k) }));
// The same two choices for clients, who have no settings.
export const Looks = () => html`<${Menu} label="Language and theme" icon="globe" items=${[{ icon: 'globe', label: 'Language', note: LANGS.find(([k]) => k === lang())[1], into: languages() }, { icon: 'theme', label: 'Theme', note: prefs().theme === 'light' ? 'Light' : 'Dark', into: themes() }]} />`;
function AccountMenu({ me, signOut }) {
  const name = me.name || 'You', now = LANGS.find(([k]) => k === lang())[1];
  const head = html`<span class="me-head"><${Badge} name=${name} id="me" round /><span><b translate="no">${name}</b><small translate="no">${me.email || ''}</small></span></span>`;
  return html`<div class="me-menu"><${Menu} label="Your account" cls="side-item me" head=${head} items=${[
    { icon: 'gear', label: 'Settings', run: () => go('/settings/branding') }, account && me.role !== 'member' && { icon: 'card', label: 'Plan and billing', note: { standard: 'Standard', pro: 'Pro', max: 'Max' }[me.plan] ?? 'Free', run: () => go('/settings/billing') }, account && { icon: 'people', label: 'Members', run: () => go('/settings/members') },
    { icon: 'globe', label: 'Language', note: now, into: languages() }, { icon: 'theme', label: 'Theme', note: prefs().theme === 'light' ? 'Light' : 'Dark', into: themes() },
    signOut && { icon: 'out', label: 'Log out', danger: true, line: true, run: signOut }]}><${Badge} name=${name} id="me" /><span translate="no">${name}</span><${Icon} i="fold" size="15" /><${Tip}><i translate="no">${name}</i><//><//></div>`;
}

export function Sidebar({ path, me, newProject, search, pick, signOut }) {
  const [kind, id] = path;
  const { data } = useLoad(() => api('/projects'), []);
  const item = (href, icon, label, on, extra) => html`<${Link} href=${href} class="side-item" aria-label=${label} aria-current=${on ? 'page' : undefined}><${Icon} i=${icon} /><span>${label}</span>${extra}<${Tip}>${label}<//><//>`;
  const vault = me.vaults?.find((v) => v.id === me.vault) ?? { name: 'V' }, grow = account && me.role !== 'member' && !me.plan;
  const full = me.max ? Math.min(100, (me.used / me.max) * 100) : 0;
  return html`<aside class="side" aria-label="Main menu">
    <div class="side-head"><${Link} href="/" class="brand" aria-label="Green Vault home"><${Logo} /><${Wordmark} /><//>
      <button class="icon-btn fold" aria-label=${prefs().rail ? 'Widen the sidebar' : 'Narrow the sidebar'} onClick=${() => setPref('rail', !prefs().rail)}><${Icon} i="panel" /><${Tip}>Show names<//></button></div>
    ${me.vaults?.length > 1 && html`<div class="vault-pick"><${Menu} label="Choose a vault" cls="side-item" items=${me.vaults.map((v, i) => ({ label: i ? v.name : 'My vault', own: !!i, on: v.id === me.vault, run: () => v.id !== me.vault && account.openVault(v.id) }))}><${Badge} name=${vault.name} id=${me.role === 'member' ? vault.id : 'me'} /><span translate=${me.role === 'member' ? 'no' : undefined}>${me.role === 'member' ? vault.name : 'My vault'}</span><${Icon} i="fold" size="15" /><${Tip}>Choose a vault<//><//></div>`}
    ${me.edit && html`<${Menu} label="Upload" cls="btn primary side-up" items=${[{ label: 'Files', run: () => pick(false) }, { label: 'A whole folder', run: () => pick(true) }]}><${Icon} i="up" size="18" /><span>Upload</span><${Tip}>Upload<//><//>`}
    <nav class="side-main">
      ${item('/', 'home', 'Home', !kind)}
      <button class="side-item find" aria-label="Search" onClick=${search}><${Icon} i="search" /><span>Search</span><kbd>/</kbd><${Tip} k="/">Search<//></button>
      ${item('/notifications', 'bell', 'Notifications', kind === 'notifications', me.unseen > 0 && html`<b class="pill" aria-label=${`${me.unseen} new`}>${Math.min(99, me.unseen)}</b>`)}
      ${shares && item('/links', 'link', 'Share links', kind === 'links')}
      ${item('/settings', 'gear', 'Settings', kind === 'settings')}
    </nav>
    <div class="side-projects"><header><h2>Projects</h2>${me.edit && html`<button class="icon-btn" aria-label="New project" onClick=${newProject}><${Icon} i="plus" size="18" /></button>`}</header>
      <nav>${data?.projects.filter((p) => !p.inactive).map((p) => html`<${Link} key=${p.id} href="/p/${p.id}" class="side-item" title=${p.name} translate="no" aria-current=${kind === 'p' && id === p.id ? 'page' : undefined}><${Badge} name=${p.name} id=${p.id} /><span translate="no">${p.name}</span><//>`)}
        ${data && !data.projects.length && html`<p class="muted">No projects yet</p>`}</nav></div>
    <div class="side-foot">
      ${me.edit && item('/trash', 'trash', 'Trash', kind === 'trash')}
      <${AccountMenu} me=${me} signOut=${signOut} />
      ${me.edit && html`<${Link} href=${grow ? '/settings/billing' : '/settings/storage'} class="meter" title="Storage">${me.max ? html`<i><b style=${{ width: `${full}%` }}></b></i>` : ''}<small>${bytes(me.used)} ${me.max ? `of ${bytes(me.max)} used` : 'stored'}</small>${grow && html`<em>Get more space</em>`}<//>`}
      ${claudeTags && html`<div class="side-people"><claude-people></claude-people><claude-share hidden><button class="btn small"><${Icon} i="link" size="17" /><span>Share vault</span></button></claude-share></div>`}
    </div></aside>`;
}

// ---- search
export function Search({ onClose }) {
  const [q, setQ] = useState(''), [res, setRes] = useState(null), [at, setAt] = useState(0), [err, setErr] = useState('');
  const ref = useRef(), input = useRef(), turn = useRef(0);
  useEffect(() => { ref.current.showModal(); input.current.focus(); }, []);
  useEffect(() => {
    const me = ++turn.current;
    const t = setTimeout(async () => {
      try {
        const r = q.trim() ? await api(`/search?q=${encodeURIComponent(q.trim())}`) : { projects: [], folders: [], comments: [], assets: (await api('/recent')).assets };
        if (me === turn.current) { setRes({ ...r, q: q.trim() }); setAt(0); setErr(''); }
      } catch (e) { if (me === turn.current) setErr(e.message); }
    }, q ? 140 : 0);
    return () => clearTimeout(t);
  }, [q]);
  const groups = !res ? [] : [
    ['Projects', res.projects.map((p) => ({ href: `/p/${p.id}`, art: html`<${Badge} name=${p.name} id=${p.id} />`, name: p.name, note: plural(p.files, 'file') }))],
    ['Folders', res.folders.map((f) => ({ href: `/p/${f.project_id}/f/${f.id}`, art: html`<${Icon} i="folder" />`, name: f.name, note: f.project }))],
    [res.q ? 'Files' : 'Recent files', res.assets.map((a) => ({ href: `/a/${a.id}`, art: html`<${Mini} v=${a.version} />`, name: a.name, note: [a.project, a.version.duration && clock(a.version.duration)].filter(Boolean).join(', ') }))],
    ['Comments', res.comments.map((c) => ({ href: `/a/${c.asset_id}`, art: html`<${Icon} i="comment" />`, name: c.body, note: `${c.author} on ${c.asset}` }))],
  ].filter(([, list]) => list.length);
  const flat = groups.flatMap(([, list]) => list);
  const open = (x) => { onClose(); go(x.href); };
  const key = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) { const n = (at + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length; setAt(n); ref.current.querySelectorAll('.hit')[n]?.scrollIntoView({ block: 'nearest' }); } }
    if (e.key === 'Enter' && flat[at]) { e.preventDefault(); open(flat[at]); }
  };
  let n = -1;
  return html`<dialog ref=${ref} class="dialog search" aria-label="Search" onCancel=${(e) => { e.preventDefault(); onClose(); }} onMouseDown=${(e) => { if (e.target === ref.current) onClose(); }}>
    <div class="search-box"><${Icon} i="search" /><input ref=${input} id="search" type="search" autocomplete="off" placeholder="Search projects, files and comments" aria-label="Search" value=${q} onInput=${(e) => setQ(e.target.value)} onKeyDown=${key} /><button class="btn small" onClick=${onClose}>Close</button></div>
    <div class="hits">${err ? html`<p class="error">${err}</p>` : res && !flat.length ? html`<p class="muted">${res.q ? `Nothing found for “${res.q}”.` : 'Your newest files will show up here.'}</p>` : ''}
      ${groups.map(([title, list]) => html`<section key=${title}><h3>${title}</h3>${list.map((x) => { const i = ++n; return html`<button class="hit ${i === at ? 'on' : ''}" onMouseMove=${() => i !== at && setAt(i)} onClick=${() => open(x)}><span class="art">${x.art}</span><span class="what"><b>${x.name}</b><small>${x.note}</small></span></button>`; })}</section>`)}</div></dialog>`;
}
const Mini = ({ v }) => (v?.thumb && fileUrl('', 'thumb', v) ? html`<img class="mini" src=${fileUrl('', 'thumb', v)} alt="" loading="lazy" />` : html`<${Icon} i=${v?.kind === 'audio' ? 'audio' : 'file'} />`);

// ---- notifications
export function Notifications({ reloadMe }) {
  const fresh = useRef(new Set()), [show, setShow] = useState('all');
  const keyOf = (e) => `${e.type}${e.asset_id}${e.created_at}`;
  const { data, error } = useLoad(async () => {
    const d = await api('/activity');
    const news = d.events.filter((e) => e.unseen);
    news.forEach((e) => fresh.current.add(keyOf(e)));
    if (news.length) { await api('/activity/seen', { method: 'POST' }); reloadMe(); }
    return d;
  }, []);
  if (!data) return html`<${Loading} error=${error} />`;
  const verb = { comment: 'commented on', approved: 'approved', changes: 'requested changes to' };
  const list = data.events.filter((e) => show === 'all' || (show === 'comments') === (e.type === 'comment'));
  const today = new Date().toDateString();
  const groups = [['Today', list.filter((e) => new Date(e.created_at).toDateString() === today)], ['Earlier', list.filter((e) => new Date(e.created_at).toDateString() !== today)]].filter(([, l]) => l.length);
  return html`<main class="page slim"><div class="page-head"><h1>Notifications</h1></div>
    ${!data.events.length ? html`<div class="blank"><${Icon} i="bell" size="36" /><h2>You're all caught up</h2><p>When someone comments, approves a file or asks for changes, you'll see it here.</p></div>` : html`
      <${Choice} label="Show" value=${show} onPick=${setShow} options=${[['all', 'All'], ['comments', 'Comments'], ['decisions', 'Approvals']]} />
      ${!list.length && html`<p class="muted gap">Nothing of this kind yet.</p>`}
      ${groups.map(([title, l]) => html`<section class="news" key=${title}><h2>${title}</h2>${l.map((e) => html`<${Link} key=${keyOf(e)} href="/a/${e.asset_id}" class=${fresh.current.has(keyOf(e)) ? 'new' : ''}><${Badge} name=${e.actor} round />
        <span class="what"><span><b translate="no">${e.actor}</b> ${verb[e.type]} <b translate="no">${e.asset}</b></span>${e.detail && html`<q translate="no">${e.detail}</q>`}<small>${ago(e.created_at)} · ${e.project}</small></span><${Mini} v=${e.version} /><//>`)}</section>`)}`}</main>`;
}

export const Choice = ({ label, value, options, onPick }) => html`<div class="choice" role="group" aria-label=${label}>${options.map(([k, text]) => html`<button aria-pressed=${value === k} onClick=${() => onPick(k)}>${text}</button>`)}</div>`;
export const Switch = ({ k, label, note }) => html`<label class="set"><span><b>${label}</b>${note && html`<small>${note}</small>`}</span><input type="checkbox" role="switch" class="switch" id=${`set-${k}`} checked=${!!prefs()[k]} onChange=${(e) => setPref(k, e.target.checked)} /></label>`;

// ---- upload from anywhere: files are chosen first, then where they go
export function WhereTo({ list, onClose }) {
  const { data, error } = useLoad(() => api('/projects'), []);
  const [making, setMaking] = useState(false);
  const send = async (project) => { onClose(); try { go(`/p/${project.id}`); await addTree(list, project.id, null); dispatchEvent(new Event('data')); } catch (e) { fail(e); } };
  if (making || (data && !data.projects.length)) return html`<${NameDialog} title="New project for these files" label="Project name" action="Create and upload" onClose=${() => {}} onSave=${async (name) => { const p = await api('/projects', { method: 'POST', body: { name } }); dispatchEvent(new Event('data')); await send(p); }} cancel=${onClose} />`;
  return html`<${Dialog} title=${`Upload ${plural(list.length, 'file')} to`} onClose=${onClose}>${!data ? html`<${Loading} error=${error} />` : html`<div class="tree">${data.projects.map((p) => html`<button onClick=${() => send(p)}><${Badge} name=${p.name} id=${p.id} />${p.name}</button>`)}<button onClick=${() => setMaking(true)}><span class="badge plus"><${Icon} i="plus" size="16" /></span>New project</button></div>`}<//>`;
}
