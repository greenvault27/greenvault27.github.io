import { html, api, useState, useEffect, useRef, useLoad, Icon, Link, Loading, Menu, Dialog, NameDialog, Confirm, Tile, Art, scenes, coverOf, setPref, STATUS, statusItems, bytes, ago, plural, fail, toast, go, hosted, download, Logo, Wordmark, prefs, account, shares, google, copyText, claudeTags, lang } from './ui.js';
import { addFiles, addTree, uploadDone, UploadTray, busyUploading } from './upload.js';
import { Viewer } from './viewer.js';
import { ProjectSettings, pictureOf } from './project.js';
import { Library, PlaceDialog, GROUPS } from './library.js';
import { Pane } from './pane.js';
import { ShareDialog } from './share.js';
import { post, patch, del, each, trash, useDrop, copyLink, copyItems } from './actions.js';
import { Sidebar, Search, Notifications, WhereTo } from './sidebar.js';
import { Settings, SettingsList } from './settings.js';
import { Invites } from './billing.js';

uploadDone.add(() => dispatchEvent(new Event('data')));

export function Login({ onDone }) {
  const [pw, set] = useState(''), [err, setErr] = useState('');
  return html`<main class="gate"><form onSubmit=${async (e) => { e.preventDefault(); try { await post('/login', { password: pw }); onDone(); } catch (x) { setErr(x.message); } }}>
    <${Logo} size="48" /><h1><${Wordmark} /></h1>
    <label class="field">Password<input type="password" autocomplete="current-password" autofocus value=${pw} onInput=${(e) => set(e.target.value)} /></label>
    ${err && html`<p class="error" role="alert">${err}</p>`}<button class="btn primary" disabled=${!pw}>Sign in</button></form></main>`;
}

const narrow = matchMedia('(max-width: 860px)');
export function Owner({ path, me, reloadMe }) {
  const [dialog, setDialog] = useState(null), [, redraw] = useState(0), files = useRef(), tree = useRef();
  const close = () => setDialog(null);
  const [kind, id, part, last] = path, folder = part === 'f' ? last : null, group = part === 'k' && GROUPS[last] ? last : null;
  // The side area of a project. On a small screen it slides in over the page and leaves again once you choose something.
  const [drawer, setDrawer] = useState(false), slim = narrow.matches, listed = kind === 'p' && id && (slim ? drawer : prefs().pane !== false), tuning = kind === 'settings' && !slim, page2 = kind === 'settings' && (id || (slim ? null : 'branding'));
  const signOut = account ? () => account.signOut() : hosted ? null : () => api('/logout', { method: 'POST' }).then(() => location.assign('/'), fail);
  useEffect(() => { setDrawer(false); }, [path.join('/')]);
  useEffect(() => { const f = () => redraw((n) => n + 1); narrow.addEventListener('change', f); return () => narrow.removeEventListener('change', f); }, []);
  const search = () => setDialog(html`<${Search} onClose=${close} />`);
  const newProject = () => setDialog(html`<${NameDialog} title="New project" label="Project name" action="Create project" onClose=${close} onSave=${async (name) => { const p = await post('/projects', { name }); go(`/p/${p.id}`); }} />`);
  useEffect(() => {
    const pref = () => redraw((n) => n + 1);
    const key = (e) => {
      const slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey, k = e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey);
      if ((slash && !e.target.closest('input, textarea')) || k) { if (document.querySelector('dialog[open]')) return; e.preventDefault(); search(); }
    };
    const news = () => { if (document.hidden && !busyUploading()) location.reload(); else toast('A new version of Green Vault is ready', { label: 'Refresh', run: () => location.reload() }); };
    const say = (e) => toast(e.detail);
    addEventListener('new-version', news); addEventListener('say', say); addEventListener('prefs', pref); addEventListener('keydown', key);
    return () => { removeEventListener('new-version', news); removeEventListener('say', say); removeEventListener('prefs', pref); removeEventListener('keydown', key); };
  }, []);
  // Inside a project, files go right there. Anywhere else, you're asked which project.
  const upload = (list) => {
    if (!list.length) return;
    if (kind === 'p' && id) addTree(list, id, folder || null).then(() => dispatchEvent(new Event('data')), fail);
    else setDialog(html`<${WhereTo} list=${list} onClose=${close} />`);
  };
  const chosen = (e, deep) => {
    const list = [...e.target.files].map((file) => ({ file, path: deep ? file.webkitRelativePath.split('/').slice(0, -1) : [] })).filter((x) => !x.file.name.startsWith('.'));
    e.target.value = ''; upload(list);
  };
  const pick = (deep) => (deep ? tree : files).current.click();
  const openSettings = (project) => setDialog(html`<${ProjectSettings} id=${project} onClose=${close} />`);
  const openShare = (project, target, name) => setDialog(html`<${ShareDialog} me=${{ ...me, name: me.vaults?.find((v) => v.id === me.vault)?.name ?? me.name }} name=${name} project=${project} settings=${() => openSettings(project.id)} target=${target} onClose=${close} />`);
  const ctx = { openSettings, openShare, setDialog, close, reloadMe, me, newProject, upload, pick, search };
  let page;
  if (!kind || ['signup', 'join'].includes(kind)) page = html`<${Home} ...${ctx} />`;
  else if (kind === 'p' && id) page = html`<${Library} key=${id} id=${id} folder=${folder || null} group=${group} pane=${{ open: !!listed, toggle: () => (slim ? setDrawer(!drawer) : setPref('pane', !listed)) }} ...${ctx} />`;
  else if (kind === 'a' && id) page = html`<${Asset} id=${id} ...${ctx} />`;
  else if (kind === 'notifications') page = html`<${Notifications} reloadMe=${reloadMe} />`;
  else if (kind === 'settings') page = html`<${Settings} page=${page2 === 'branding' && claudeTags ? 'people' : page2} slim=${slim} signOut=${signOut} ...${ctx} />`;
  else if (kind === 'links' && shares) page = html`<${Links} ...${ctx} />`;
  else if (kind === 'trash' && me.edit) page = html`<${Trash} ...${ctx} />`;
  else page = html`<div class="state"><p>That page doesn't exist.</p><${Link} href="/" class="btn">Go home<//></div>`;
  return html`<div class="shell ${kind === 'a' ? 'viewing' : ''} ${prefs().rail ? 'rail' : ''}">
    <${Sidebar} ...${{ path, me, newProject, search, pick, signOut }} /><div class="content ${listed || tuning ? 'with-pane' : ''}">${tuning && html`<${SettingsList} me=${me} page=${page2} />`}${listed && html`<${Pane} key=${id} id=${id} folder=${folder} group=${group} shut=${() => (slim ? setDrawer(false) : setPref('pane', false))} slim=${slim} ...${ctx} />`}<div class="view" key=${path.join('/') || 'home'}>${page}</div></div>
    <input ref=${files} class="pick" type="file" multiple hidden onChange=${(e) => chosen(e)} /><input ref=${tree} type="file" webkitdirectory hidden onChange=${(e) => chosen(e, true)} />
    <${UploadTray} />${dialog}</div>`;
}

const SORTS = { updated: 'Last updated', name: 'Name', newest: 'Newest' };
const ORDER = { updated: (a, b) => b.updated_at - a.updated_at, name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }), newest: (a, b) => b.created_at - a.created_at };

const SHOW = { active: 'Active', inactive: 'Inactive', all: 'All projects' };

function Home({ openSettings, setDialog, close, me, newProject, upload, search }) {
  const { data, error, refresh } = useLoad(() => api('/projects'), []);
  const [over, zone] = useDrop(me.edit, upload);
  if (!data) return html`<${Loading} error=${error} />`;
  const first = (me.name || '').split(' ')[0], hour = new Date().getHours();
  const hello = `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}`;
  const sort = SORTS[prefs().sort] ? prefs().sort : 'updated', list = !!prefs().list, some = data.projects.some((p) => p.inactive), show = some && SHOW[prefs().show] ? prefs().show : 'active', projects = data.projects.filter((p) => show === 'all' || !p.inactive === (show === 'active')).sort((a, b) => b.pinned - a.pinned || ORDER[sort](a, b)), autos = scenes(data.projects), looks = new Map(projects.map((p) => [p.id, coverOf(p.look) ?? autos.get(p.id)]));
  const change = (p, body) => patch(`/projects/${p.id}`, body).catch(fail);
  const activate = (p) => patch(`/projects/${p.id}`, { inactive: !p.inactive }).then(() => toast(`“${p.name}” is now ${p.inactive ? 'active' : 'inactive'}`, { label: 'Undo', run: () => change(p, { inactive: p.inactive }) }), fail);
  const menu = (p) => me.edit && html`<${Menu} label=${`Options for ${p.name}`} head="Project" items=${[
    shares && { icon: 'bell', label: 'Notifications', flip: true, on: !p.muted, run: () => change(p, { muted: !p.muted }) },
    { icon: 'pin', label: p.pinned ? 'Unpin' : 'Pin to top', run: () => change(p, { pinned: !p.pinned }) },
    { icon: 'copy', label: 'Duplicate', run: () => post(`/projects/${p.id}/copy`).then((made) => toast(`“${made.name}” made, with the same folders and no files`), fail) },
    { icon: 'archive', label: p.inactive ? 'Mark active' : 'Mark inactive', run: () => activate(p) },
    { icon: 'gear', label: 'Project settings', run: () => openSettings(p.id) },
    { icon: 'trash', label: 'Move to trash', danger: true, line: true, run: () => trash('project', p, refresh) }]} />`;
  const chips = (p) => [p.pinned && ['pin', 'Pinned to the top'], p.restricted && ['lock', 'Locked. Only you can open it'], p.muted && ['mute', 'Notifications are off'], p.inactive && ['archive', 'Inactive']].filter(Boolean);
  return html`<main class="page home" ...${zone}>
    <${Invites} me=${me} />
    <div class="hello"><div><h1>${hello}${first && !['You', 'Owner', 'Someone'].includes(first) ? html`, <span translate="no">${first}</span>` : ''}</h1>${data.projects.length > 0 && html`<p>${[plural(projects.length, 'project'), plural(projects.reduce((n, p) => n + p.files, 0), 'file'), me.unseen > 0 && `${me.unseen} new from clients`].filter(Boolean).join(' · ')}</p>`}</div>
      ${data.projects.length > 0 && html`<button class="finder" onClick=${search}><${Icon} i="search" size="15" />Search your vault<kbd>/</kbd></button>${me.edit && html`<button class="btn primary" onClick=${newProject}><${Icon} i="plus" size="16" />New project</button>`}`}</div>
    ${!data.projects.length ? !me.edit ? html`<div class="blank"><h2>Nothing here yet</h2><p>Projects will show up here once they're added.</p></div>` : html`<div class="blank drop"><${Logo} size="44" /><h2>Drop your first video here</h2><p>Or start with an empty project. A project holds the footage, cuts and files for one job.</p><button class="btn primary" onClick=${newProject}>New project</button></div>`
    : html`<section><div class="sub"><h2>Projects</h2><span class="grow"></span>
        ${some && html`<${Menu} label="Which projects to show" cls="sorter" items=${Object.entries(SHOW).map(([k, label]) => ({ label, on: k === show, run: () => setPref('show', k) }))}><${Icon} i="archive" size="15" /><span>${SHOW[show]}</span><//>`}
        <${Menu} label="Sort projects" cls="sorter" items=${Object.entries(SORTS).map(([k, label]) => ({ label, on: k === sort, run: () => setPref('sort', k) }))}><${Icon} i="sort" size="15" /><span>${SORTS[sort]}</span><//>
        <div class="choice mini-choice" role="group" aria-label="View">${[[false, 'grid', 'Grid'], [true, 'list', 'List']].map(([v, i, t]) => html`<button aria-pressed=${list === v} aria-label=${t} title=${t} onClick=${() => setPref('list', v)}><${Icon} i=${i} size="15" /></button>`)}</div></div>
      ${!projects.length ? html`<div class="blank"><h2>${show === 'active' ? 'No active projects' : 'No inactive projects'}</h2><p>${show === 'active' ? 'Your finished ones are under Inactive.' : ''}</p></div>` : list ? html`<ul class="lines projects">${projects.map((p) => html`<li key=${p.id}><${Link} href="/p/${p.id}" class="card-link" aria-label=${p.name} /><span class="mini-art">${pictureOf(p) ? html`<img class="cover-pic" src=${pictureOf(p)} alt="" />` : html`<${Art} still look=${looks.get(p.id)} />`}</span><b>${chips(p).map(([i, t]) => html`<span title=${t}><${Icon} i=${i} size="14" /></span>`)}<span translate="no" class="line-name">${p.name}</span></b><small>${plural(p.files, 'file')}</small><small>${bytes(p.bytes)}</small><small>${ago(p.updated_at)}</small>${menu(p)}</li>`)}</ul>`
      : html`<div class="grid tiles projects">${projects.map((p) => html`<${Tile} key=${p.id} id=${p.id} look=${looks.get(p.id)} picture=${pictureOf(p)} name=${p.name} sub=${p.files ? `${plural(p.files, 'file')} · ${bytes(p.bytes)}` : 'Empty'} cls=${p.inactive ? 'faded' : ''} foot=${`Updated ${ago(p.updated_at)}`} href="/p/${p.id}" chips=${chips(p)} menu=${menu(p)} />`)}</div>`}</section>`}
    ${over && html`<div class="overlay">Drop to upload</div>`}</main>`;
}

function Links({ setDialog, close, me }) {
  const { data, error, refresh } = useLoad(() => api('/shares'), []);
  if (!data) return html`<${Loading} error=${error} />`;
  return html`<main class="page"><div class="page-head"><h1>Share links</h1></div>${!data.shares.length ? html`<div class="blank"><h2>No share links yet</h2><p>Open the menu on a folder or a file and choose Create share link to make one for a client.</p><${Link} href="/" class="btn">Go to projects<//></div>`
    : html`<ul class="rows">${data.shares.map((s) => { const dead = s.paused || (s.expires_at && s.expires_at < Date.now()), whole = !s.folder_id && !s.asset_id; return html`<li key=${s.id} class=${dead ? 'dead' : ''}><div class="row-main"><b translate="no">${s.title}</b><small>${s.views ? `Opened ${plural(s.views, 'time')} · last ${ago(s.last_viewed_at)}` : 'Not opened yet'}${s.title !== s.project ? ` · ${s.project}` : ''}</small></div>
      <small class="row-info">${[google && (s.signin ? 'Project link' : 'Personal link'), s.has_password && 'Password', s.allow_download && 'Downloads on', s.watermark && 'Watermark', s.member && 'Needs an account', whole && 'Whole project', s.paused ? 'Off, project is locked' : dead ? 'Expired' : s.expires_at && `Until ${new Date(s.expires_at).toLocaleDateString(lang())}`].filter(Boolean).join(' · ')}</small>
      <button class="btn small" onClick=${() => copyText(s.url, 'Share link copied')}>Copy link</button>
      <${Menu} label=${`Options for ${s.title}`} items=${[s.people?.length > 0 && { label: 'See who opened it', run: () => setDialog(html`<${Dialog} title="Who opened this link" onClose=${close}><ul class="seen">${s.people.map((p) => html`<li><b>${p.name}</b><small>${p.email}</small><time>${ago(p.last)}</time></li>`)}</ul><//>`) }, { label: 'Open as a client', run: () => open(s.url, '_blank', 'noopener') }, { label: 'Edit', run: () => setDialog(html`<${ShareDialog} me=${me} share=${s} onChange=${refresh} onClose=${close} />`) },
        { label: 'Turn off link', danger: true, run: () => setDialog(html`<${Confirm} title="Turn off this link?" action="Turn off link" onClose=${close} onYes=${() => del(`/shares/${s.id}`).then(refresh)}>Anyone who has it will lose access right away. Their comments stay on your files.<//>`) }]} /></li>`; })}</ul>`}</main>`;
}

function Trash({ setDialog, close, reloadMe, me }) {
  const { data, error, refresh } = useLoad(() => api('/trash'), []);
  if (!data) return html`<${Loading} error=${error} />`;
  const what = { project: 'Project', folder: 'Folder', asset: 'File' };
  return html`<main class="page"><div class="page-head"><h1>Trash</h1></div><p class="muted">${data.days > 0 ? `Items are deleted forever after ${data.days} days. ` : ''}Trash still counts toward your storage.</p>
    ${!data.items.length ? html`<div class="blank"><h2>Trash is empty</h2></div>` : html`<ul class="rows">${data.items.map((x) => html`<li key=${x.id}><div class="row-main"><b translate="no">${x.name}</b><small>${what[x.type]} · deleted ${ago(x.deleted_at)}${x.project ? ` · ${x.project}` : ''}</small></div>
      <small class="row-info">${x.bytes ? bytes(x.bytes) : ''}</small><button class="btn small" onClick=${() => post(`/trash/${x.type}/${x.id}/restore`).then(() => { refresh(); toast(`“${x.name}” restored`); }, fail)}>Restore</button>
      ${me.role !== 'member' && html`<button class="btn small danger" onClick=${() => setDialog(html`<${Confirm} title="Delete forever?" action="Delete forever" onClose=${close} onYes=${() => del(`/trash/${x.type}/${x.id}`).then(() => { refresh(); reloadMe(); })}>“${x.name}”${x.type === 'asset' ? ', all its versions and comments' : ' and everything inside it'} will be gone. This can't be undone.<//>`)}>Delete forever</button>`}</li>`)}</ul>`}</main>`;
}

function Asset({ id, setDialog, close, me, openShare }) {
  const [back, setBack] = useState({ href: '/', label: 'projects' }), pick = useRef(), target = useRef();
  const owner = ({ a, v, refresh }) => {
    target.current = a;
    const f = a.crumbs.at(-1), href = f ? `/p/${a.project.id}/f/${f.id}` : `/p/${a.project.id}`;
    const trail = [{ href: '/', name: 'Projects' }, { href: `/p/${a.project.id}`, own: true, name: a.project.name }, ...a.crumbs.map((c) => ({ href: `/p/${a.project.id}/f/${c.id}`, own: true, name: c.name }))];
    if (back.href !== href || back.trail?.length !== trail.length) queueMicrotask(() => setBack({ href, label: f?.name ?? a.project.name, trail }));
    const x = { type: 'asset', ...a }, share = () => openShare(a.project, { asset_id: a.id }, a.name);
    return html`<${Menu} label="Status" cls=${`stat label s-${a.status}`} items=${statusItems(a.status, (k) => patch(`/assets/${a.id}`, { status: k }).then(refresh, fail))}><span>${a.status === 'none' ? 'Set status' : STATUS[a.status]}</span><${Icon} i="fold" size="13" /><//>
      ${shares && html`<button class="btn small primary" onClick=${share}><${Icon} i="link" size="17" />Share</button>`}
      <${Menu} label="More" items=${[shares && { icon: 'send', label: 'Create share link', run: share }, shares && { icon: 'link', label: 'Copy link', run: () => copyLink(x) },
        { icon: 'copy', label: 'Duplicate', line: true, run: () => copyItems([x]) },
        { icon: 'move', label: 'Move', run: () => setDialog(html`<${PlaceDialog} projectId=${a.project.id} root=${a.project.name} list=${[x]} onPick=${(to) => each([x], () => api(`/assets/${a.id}`, { method: 'PATCH', body: { folder_id: to.folder_id } }), `Moved to ${to.name}`)} onClose=${close} />`) },
        { icon: 'copyto', label: 'Copy to', run: () => setDialog(html`<${PlaceDialog} copying projectId=${a.project.id} root=${a.project.name} list=${[x]} onPick=${(to) => copyItems([x], to)} onClose=${close} />`) },
        { icon: 'up', label: 'Upload new version', line: true, run: () => pick.current.click() },
        { icon: 'pen', label: 'Rename', run: () => setDialog(html`<${NameDialog} title="Rename" label="Name" value=${a.name} action="Rename" onClose=${close} onSave=${(name) => patch(`/assets/${a.id}`, { name }).then(refresh)} />`) },
        { icon: 'file', label: 'File details', run: () => setDialog(html`<${Dialog} title="File details" onClose=${close}><dl>${[['Original name', v.filename], ['Size', bytes(v.size)], v.width && ['Picture', `${v.width} × ${v.height}`], v.fps && ['Frame rate', `${v.fps} fps`], ['Uploaded', new Date(v.created_at).toLocaleString(lang())], v.proxies?.length && ['Copies for watching', `${v.proxies.map((p) => `${p.short}p`).join(', ')} (${bytes(v.proxies.reduce((n, p) => n + p.size, 0))})`], v.source_size && ['Saved as', `A smaller review copy. The original was ${bytes(v.source_size)} and stays on your computer.`], !hosted && v.kind === 'video' && ['Browser copy', v.proxy ? '1080p, made automatically' : 'Not needed or not ready']].filter(Boolean).map(([k, x]) => html`<dt>${k}</dt><dd>${x}</dd>`)}</dl><//>`) },
        { icon: 'trash', label: 'Move to trash', danger: true, line: true, run: () => trash('asset', a, null, () => go(href)) }]} />`;
  };
  return html`<${Viewer} id=${id} base="" perms=${{ owner: me.edit, known: true, private: me.write, comments: me.write, approve: me.write, download: true }} hrefFor=${(x) => `/a/${x}`} back=${back} owner=${me.edit && owner} />
    <input ref=${pick} class="new-version" type="file" hidden onChange=${(e) => { const a = target.current; if (e.target.files[0]) addFiles([e.target.files[0]], { project_id: a.project.id, folder_id: a.folder_id, asset_id: a.id }); e.target.value = ''; }} />`;
}
