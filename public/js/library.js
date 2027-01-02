// Inside a project: folders and files, laid out like a computer's, with ways to look at, sort and pick them.
import { html, api, useState, useEffect, useRef, useLoad, Icon, Link, Loading, Menu, Dialog, NameDialog, AssetCard, FolderCard, Tick, Picture, Status, STATUS, STAGES, statusItems, factsOf, bytes, clock, plural, LIMIT_NOTE, prefs, setPref, shares, place, go } from './ui.js';
import { Arriving, uploading, preparing, useUploads } from './upload.js';
import { post, patch, each, trash, trashAll, useDrop, copyLink, copyItems, downloadItems, downloadChoices } from './actions.js';

// ---- how the page looks, remembered in this browser
const VIEW = { layout: 'grid', size: 3, shape: 'square', fill: false, status: true, info: true, play: true, full: false, deep: false };
const LAYOUTS = [['grid', 'Grid', 'grid'], ['list', 'List', 'list'], ['board', 'Board', 'board']], SHAPES = [['wide', 'Wide'], ['square', 'Square'], ['tall', 'Tall']], SIZES = [128, 164, 204, 256, 330];
const SHOW = [['status', 'Status'], ['info', 'Date and size'], ['full', 'Full names'], ['fill', 'Fill the frame'], ['play', 'Play on hover']];
const SORTS = { name: 'Name', newest: 'Newest', oldest: 'Oldest', biggest: 'Largest', longest: 'Longest', status: 'Status' };
const RANK = Object.keys(STATUS), alpha = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const ORDER = {
  name: alpha, newest: (a, b) => b.version.created_at - a.version.created_at, oldest: (a, b) => a.version.created_at - b.version.created_at,
  biggest: (a, b) => b.bytes - a.bytes, longest: (a, b) => (b.version.duration || 0) - (a.version.duration || 0), status: (a, b) => RANK.indexOf(a.status) - RANK.indexOf(b.status) || alpha(a, b),
};

function ViewPanel({ view, set }) {
  const [open, show] = useState(false), ref = useRef();
  useEffect(() => {
    if (!open) return;
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) show(false); };
    addEventListener('mousedown', off); addEventListener('keydown', off);
    return () => { removeEventListener('mousedown', off); removeEventListener('keydown', off); };
  }, [open]);
  const board = view.layout === 'board', list = view.layout === 'list';
  return html`<div class="menu" ref=${ref}><button class="tool" aria-expanded=${open} onClick=${() => show(!open)}><${Icon} i="view" size="17" />View</button>
    ${open && html`<div class="menu-list view-panel" ref=${place} role="dialog" aria-label="View">
      <div class="looks" role="group" aria-label="Layout">${LAYOUTS.map(([k, t, i]) => html`<button key=${k} aria-pressed=${view.layout === k} onClick=${() => set({ layout: k })}><${Icon} i=${i} size="22" />${t}</button>`)}</div>
      <div class=${`dials ${list ? 'off' : ''}`}><label class="slide"><${Icon} i="image" size="13" /><input type="range" min="1" max="5" step="1" value=${view.size} aria-label="Card size" onInput=${(e) => set({ size: Number(e.target.value) })} /><${Icon} i="image" size="20" /></label>
        <div class="shapes" role="group" aria-label="Card shape">${SHAPES.map(([k, t]) => html`<button key=${k} title=${t} aria-label=${t} aria-pressed=${view.shape === k} onClick=${() => set({ shape: k })}><i class=${k}></i></button>`)}</div></div>
      <p class="menu-head">On each card</p>
      <div class="chips-row">${SHOW.filter(([k]) => !(board && k === 'status')).map(([k, t]) => html`<button key=${k} aria-pressed=${view[k]} onClick=${() => set({ [k]: !view[k] })}>${t}</button>`)}</div>
      <hr /><button role="switch" aria-checked=${view.deep} onClick=${() => set({ deep: !view.deep })}><${Icon} i="folder" size="17" /><span>Open up every folder</span><i class="flip"></i></button>
      <button onClick=${() => set(VIEW)}><${Icon} i="undo" size="17" /><span>Reset view</span></button></div>`}</div>`;
}

// Where you are. Every step can be clicked, and files can be dropped on one to move them there.
function Crumbs({ steps, here, items, drop }) {
  const hidden = steps.length > 4 ? steps.slice(2, -1) : [], shown = steps.filter((s) => !hidden.includes(s));
  return html`<nav class="trail" aria-label="Where you are">${shown.map((s, i) => html`${i === 2 && hidden.length > 0 && html`<${Menu} label="Folders in between" cls="step" items=${hidden.map((h) => ({ icon: 'folder', label: h.name, run: () => h.go() }))}>…<//><span class="slash">/</span>`}
      <${Link} key=${s.href} href=${s.href} class="step" title=${s.name} translate=${s.own ? 'no' : undefined} ...${s.to !== undefined && drop(s.to)}>${s.name}<//><span class="slash">/</span>`)}
    ${items ? html`<${Menu} label=${`Options for ${here}`} cls="step now" items=${items}><h1 title=${here} translate="no">${here}</h1><${Icon} i="fold" size="16" /><//>` : html`<h1 class="step now">${here}</h1>`}</nav>`;
}

// Where to move or copy things. Moving stays inside the project; a copy can go to any of them.
export function PlaceDialog({ projectId, root, list, copying, onPick, onClose }) {
  const [at, setAt] = useState(projectId), what = list.length === 1 ? `“${list[0].name}”` : plural(list.length, 'item');
  const all = useLoad(() => (copying ? api('/projects') : Promise.resolve({ projects: [] })), []), { data, error } = useLoad(() => api(`/projects/${at}/tree`), [at]);
  const places = new Set(list.map((x) => (x.type === 'asset' ? x.folder_id : x.parent_id) ?? null)), here = places.size === 1 ? [...places][0] : undefined, same = at === projectId;
  const name = same ? root : all.data?.projects.find((p) => p.id === at)?.name ?? '', rows = [{ id: null, name, d: 0 }], skip = new Set(list.filter((x) => x.type === 'folder').map((x) => x.id));
  const walk = (parent, d) => data?.folders.filter((f) => (f.parent_id ?? null) === parent && !skip.has(f.id)).forEach((f) => { rows.push({ ...f, d }); walk(f.id, d + 1); });
  walk(null, 1);
  return html`<${Dialog} title=${`${copying ? 'Copy' : 'Move'} ${what} to`} onClose=${onClose}>
    ${copying && all.data?.projects.length > 1 && html`<label class="field">Project<select value=${at} onChange=${(e) => setAt(e.target.value)}>${all.data.projects.map((p) => html`<option key=${p.id} value=${p.id} selected=${p.id === at}>${p.name}</option>`)}</select></label>`}
    ${!data ? html`<${Loading} error=${error} />` : html`<div class="tree">${rows.map((r) => { const now = same && r.id === here; return html`<button key=${r.id} disabled=${now && !copying} style=${{ paddingLeft: `${12 + r.d * 20}px` }} onClick=${() => { onPick({ project_id: at, folder_id: r.id, name: `“${r.name}”` }); onClose(); }}><${Icon} i="folder" size="18" />${r.name}${now && html`<small>${copying ? 'It is here now' : 'Current'}</small>`}</button>`; })}</div>`}<//>`;
}

const Stat = ({ a, set }) => html`<${Menu} label=${`Status of ${a.name}`} cls=${`stat label s-${a.status}`} items=${statusItems(a.status, set)}><span>${a.status === 'none' ? 'Set status' : STATUS[a.status]}</span><${Icon} i="fold" size="13" /><//>`;

// What can be done to files and folders of a project, from their cards and from the side area alike.
export function toolsFor({ project, me, setDialog, close, openShare, after = () => {} }) {
  const move = (list, to) => each(list.filter((x) => x.id !== to), (x) => api(`/${x.type === 'asset' ? 'assets' : 'folders'}/${x.id}`, { method: 'PATCH', body: { [x.type === 'asset' ? 'folder_id' : 'parent_id']: to } }), list.length > 1 && `${plural(list.length, 'item')} moved`).then(after);
  const taking = (run) => ({
    onDragOver: (e) => { if ([...e.dataTransfer.types].includes('text/x-item')) { e.preventDefault(); e.currentTarget.classList.add('target'); } }, onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('target'); },
    onDrop: (e) => { const d = e.dataTransfer.getData('text/x-item'); if (!d) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove('target'); run(JSON.parse(d)); },
  });
  const dropTo = (to) => (me.edit ? taking((list) => move(list, to)) : {});
  const moveTo = (list) => setDialog(html`<${PlaceDialog} projectId=${project.id} root=${project.name} list=${list} onPick=${(to) => move(list, to.folder_id)} onClose=${close} />`);
  const copyTo = (list) => setDialog(html`<${PlaceDialog} copying projectId=${project.id} root=${project.name} list=${list} onPick=${(to) => copyItems(list, to)} onClose=${close} />`);
  const rename = (type, x) => setDialog(html`<${NameDialog} title="Rename" label="Name" value=${x.name} action="Rename" onClose=${close} onSave=${(name) => patch(`/${type === 'asset' ? 'assets' : 'folders'}/${x.id}`, { name })} />`);
  const newFolder = (parent) => setDialog(html`<${NameDialog} title="New folder" label="Folder name" action="Create folder" onClose=${close} onSave=${(name) => post('/folders', { project_id: project.id, parent_id: parent, name })} />`);
  const share = (x) => openShare(project, { [`${x.type}_id`]: x.id, project_id: project.id }, x.name);
  // The same for a file, a folder, and the folder you are in.
  const sending = (x) => [shares && { icon: 'send', label: 'Create share link', run: () => share(x) }, shares && { icon: 'link', label: 'Copy link', run: () => copyLink({ project_id: project.id, ...x }) }];
  const placing = (x) => [{ icon: 'copy', label: 'Duplicate', line: true, run: () => copyItems([x]) }, { icon: 'move', label: 'Move', run: () => moveTo([x]) }, { icon: 'copyto', label: 'Copy to', run: () => copyTo([x]) }];
  const saving = (x) => { const into = x.type === 'asset' && downloadChoices(x.version); return { icon: 'down', label: x.type === 'folder' ? 'Download as ZIP' : 'Download', ...(into ? { into } : { run: () => downloadItems([x]) }) }; };
  const items = (x, gone) => [...sending(x), ...placing(x), { icon: 'pen', label: 'Rename', line: true, run: () => rename(x.type, x) }, saving(x), { icon: 'trash', label: 'Move to trash', danger: true, line: true, run: () => trash(x.type, { project_id: project.id, ...x }, null, gone) }];
  return { move, taking, dropTo, moveTo, copyTo, newFolder, share, items };
}

// Everything of one type in a project, wherever it is kept.
export const GROUPS = { video: ['Videos', 'film'], image: ['Pictures', 'image'], audio: ['Sound', 'audio'], file: ['Documents', 'file'] };
export const groupOf = (kind) => (GROUPS[kind] ? kind : 'file');

export function Library({ id, folder, group, pane,  setDialog, close, me, upload, pick, openShare, openSettings }) {
  const view = { ...VIEW, ...prefs().view, ...(group && { deep: true }) }, setView = (x) => setPref('view', { ...VIEW, ...prefs().view, ...x }), sort = SORTS[prefs().fileSort] ? prefs().fileSort : 'name', shut = prefs().shut || {};
  const query = [folder && `folder=${folder}`, view.deep && 'deep=1'].filter(Boolean).join('&');
  const { data: fresh, error, refresh } = useLoad(() => api(`/projects/${id}/contents${query && `?${query}`}`), [id, folder, view.deep]);
  // While the same place loads another way, what is there stays on screen.
  const kept = useRef({}), spot = `${id}/${folder}`;
  if (fresh) kept.current = { at: spot, data: fresh };
  const data = fresh ?? (kept.current.at === spot ? kept.current.data : null);
  const [over, zone] = useDrop(me.edit, upload), latest = useRef(), from = useRef(null);
  const [picked, pickSet] = useState(new Set()), [find, setFind] = useState(''), [only, setOnly] = useState(null), [, look] = useState(0);
  latest.current = refresh;
  useEffect(() => { const f = () => look((n) => n + 1); addEventListener('uploads', f); return () => removeEventListener('uploads', f); }, []);
  useEffect(() => { pickSet(new Set()); setFind(''); setOnly(null); from.current = null; }, [id, folder, group]);
  const pending = data?.assets.some((a) => ['queued', 'running'].includes(a.version.proc));
  useEffect(() => { if (pending) { const t = setInterval(() => latest.current(), 4000); return () => clearInterval(t); } }, [pending]);

  const want = find.trim().toLowerCase(), named = (x) => x.name.toLowerCase().includes(want);
  const folders = !data || view.deep || only ? [] : data.folders.filter(named), assets = !data ? [] : data.assets.filter((a) => named(a) && (!group || groupOf(a.version.kind) === group) && (!only || a.status === only)).sort(ORDER[sort]);
  const every = [...folders.map((f) => ({ type: 'folder', ...f })), ...assets.map((a) => ({ type: 'asset', ...a }))], key = (x) => `${x.type}:${x.id}`;
  const chosen = every.filter((x) => picked.has(key(x))), clear = () => pickSet(new Set());
  const keys = useRef(); keys.current = { all: () => pickSet(new Set(every.map(key))), clear, some: chosen.length > 0 };
  useEffect(() => {
    const on = (e) => {
      if (!me.edit || e.target.closest?.('input:not([type=checkbox]), textarea, dialog') || document.querySelector('dialog[open], .menu-list')) return;
      if (e.key === 'Escape' && keys.current.some) keys.current.clear();
      if (e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); keys.current.all(); }
    };
    addEventListener('keydown', on); return () => removeEventListener('keydown', on);
  }, []);
  if (!data) return html`<${Loading} error=${error} />`;

  const at = (f) => (f ? `/p/${id}/f/${f}` : `/p/${id}`), here = group ? GROUPS[group][0] : data.crumbs.at(-1)?.name ?? data.project.name;
  // ---- picking. Holding shift takes everything between the last one and this one.
  const toggle = (x, on, range) => {
    const next = new Set(picked), i = every.findIndex((y) => key(y) === key(x)), j = every.findIndex((y) => key(y) === from.current);
    for (const y of range && j >= 0 ? every.slice(Math.min(i, j), Math.max(i, j) + 1) : [x]) if (on) next.add(key(y)); else next.delete(key(y));
    from.current = key(x); pickSet(next);
  };
  const tickOf = (x) => me.edit && ({ on: picked.has(key(x)), label: `Select ${x.name}`, set: (on, range) => toggle(x, on, range) });
  const all = (list) => { const on = !list.every((x) => picked.has(key(x))), next = new Set(picked); list.forEach((x) => (on ? next.add(key(x)) : next.delete(key(x)))); pickSet(next); };
  // While something is picked, a click on a card picks it too. A right click opens its menu.
  const handle = (x) => (!me.edit ? {} : {
    onClickCapture: (e) => { if (chosen.length && !e.target.closest('.menu, .tick')) { e.preventDefault(); e.stopPropagation(); toggle(x, !picked.has(key(x)), e.shiftKey); } },
    onContextMenu: (e) => { const b = e.currentTarget.querySelector('.menu > .icon-btn'); if (b && !e.target.closest('.menu-list')) { e.preventDefault(); if (b.getAttribute('aria-expanded') !== 'true') b.click(); } },
    draggable: true, onDragStart: (e) => e.dataTransfer.setData('text/x-item', JSON.stringify((picked.has(key(x)) ? chosen : [x]).map((y) => ({ type: y.type, id: y.id })))),
  });
  // ---- changing
  const tools = toolsFor({ project: data.project, me, setDialog, close, openShare, after: clear }), { move, taking, dropTo, moveTo, copyTo, share } = tools, newFolder = () => tools.newFolder(folder);
  const setStatus = (list, s) => each(list.filter((x) => x.type !== 'folder'), (x) => api(`/assets/${x.id}`, { method: 'PATCH', body: { status: s } }), list.length > 1 && `${plural(list.length, 'file')} set to “${STATUS[s]}”`);
  const items = (x) => [{ icon: 'tag', label: 'Select', run: () => toggle(x, true) }, ...tools.items(x)];
  const more = (x) => me.edit && html`<${Menu} label=${`Options for ${x.name}`} items=${items(x)} />`;
  const self = folder && { type: 'folder', id: folder, name: here, parent_id: data.crumbs.at(-2)?.id ?? null };
  const hereItems = me.edit && !group && (folder ? tools.items(self, () => go(at(self.parent_id))) : [{ icon: 'gear', label: 'Project settings', run: () => openSettings(id) }, { icon: 'addfolder', label: 'New folder', run: newFolder }]);
  // ---- drawing
  const used = data.assets.reduce((m, a) => ({ ...m, [a.status]: (m[a.status] || 0) + 1 }), {}), total = (list) => bytes(list.reduce((n, x) => n + (x.bytes || 0), 0));
  const fileCard = (a) => { const x = { type: 'asset', ...a }; return html`<${AssetCard} key=${a.id} a=${a} base="" href="/a/${a.id}" view=${view} prep=${preparing(a.id)} tick=${tickOf(x)} drag=${handle(x)} menu=${more(x)} stat=${view.status && view.layout !== 'board' ? (me.write ? html`<${Stat} a=${a} set=${(s) => setStatus([x], s)} />` : a.status !== 'none' && html`<${Status} s=${a.status} />`) : ' '} />`; };
  const section = (name, title, list, body, extra) => html`<section class="shelf"><header>${me.edit && html`<${Tick} on=${list.length > 0 && list.every((x) => picked.has(key(x)))} set=${() => all(list)} label=${`Select all ${title.toLowerCase()}`} />`}
      <button class="shelf-name" aria-expanded=${!shut[name]} onClick=${() => setPref('shut', { ...shut, [name]: !shut[name] })}><${Icon} i="fold" size="16" /><h2>${title}</h2><small>${list.length} · ${total(list)}</small></button>${extra}</header>${!shut[name] && body}</section>`;
  const bar = data.assets.length > 0 && Object.keys(used).some((k) => k !== 'none') && html`<div class="mixbar" title=${Object.entries(used).map(([k, n]) => `${STATUS[k]}: ${n}`).join('\n')}>${RANK.filter((k) => used[k]).map((k) => html`<i class="s-${k}" style=${{ flex: used[k] }}></i>`)}</div>`;
  const rows = html`<ul class="files">${assets.map((a) => { const x = { type: 'asset', ...a }, v = a.version; return html`<li key=${a.id} class="card asset ${picked.has(key(x)) ? 'picked' : ''}" ...${handle(x)}><${Link} href="/a/${a.id}" class="card-link" aria-label=${a.name} />${me.edit && html`<${Tick} ...${tickOf(x)} />`}
      <${Picture} v=${v} base="" size="18" /><div class="files-name"><h3 title=${a.name} translate="no">${a.name}</h3><small>${factsOf(a)}</small></div><small class="files-len">${v.duration ? clock(v.duration) : ''}</small>${me.write ? html`<${Stat} a=${a} set=${(s) => setStatus([x], s)} />` : html`<${Status} s=${a.status} />`}${more(x)}</li>`; })}</ul>`;
  const stages = [...(used.none ? ['none'] : []), ...RANK.filter((k) => k !== 'none' && (STAGES[k] || used[k]))];
  const board = html`<div class="board">${stages.map((k) => { const mine = assets.filter((a) => a.status === k); return html`<div class="lane s-${k}" key=${k} ...${me.write && taking((list) => setStatus(list, k))}><header><${Status} s=${k} /><small>${mine.length}</small></header>${mine.map(fileCard)}${!mine.length && html`<p>Drag files here</p>`}</div>`; })}</div>`;
  const arriving = !group && uploading(id, folder), empty = !data.folders.length && !data.assets.length && !arriving, none = !empty && !folders.length && !assets.length && !arriving;
  const steps = [{ name: 'Projects', href: '/' }, ...(folder || group ? [{ name: data.project.name, own: true, href: at(), to: null }, ...data.crumbs.slice(0, -1).map((c) => ({ name: c.name, own: true, href: at(c.id), to: c.id }))] : [])].map((s) => ({ ...s, go: () => go(s.href) }));

  return html`<main class="page library ${over ? 'over' : ''} ${chosen.length ? 'picking' : ''} shape-${view.shape} ${view.fill ? 'fill' : ''} ${view.full ? 'full-names' : ''}" style=${{ '--card': `${SIZES[view.size - 1]}px` }} ...${zone}>
    <header class="lib-bar">${pane && html`<button class="icon-btn pane-btn" aria-label=${pane.open ? 'Hide the folder list' : 'Show the folder list'} title=${pane.open ? 'Hide the folder list' : 'Show the folder list'} aria-pressed=${pane.open} onClick=${pane.toggle}><${Icon} i="tree" /></button>`}<${Crumbs} steps=${steps} here=${here} items=${hereItems} drop=${dropTo} />${data.project.restricted && html`<span class="tag" title="Only you can open this project"><${Icon} i="lock" size="14" />Locked</span>`}<span class="grow"></span>
      ${me.edit && html`${folder && shares && html`<button class="btn" onClick=${() => share(self)}><${Icon} i="link" size="17" /><span>Share folder</span></button>`}
        <${Menu} label="Add" cls="btn primary add-btn" items=${[{ icon: 'addfolder', label: 'New folder', run: newFolder }, { icon: 'up', label: 'Upload files', line: true, run: () => pick(false) }, { icon: 'folder', label: 'Upload a folder', run: () => pick(true) }]}><${Icon} i="plus" size="18" /><span>Add</span><//>`}</header>
    ${!empty && html`<div class="lib-tools"><${ViewPanel} view=${view} set=${setView} />
      <${Menu} label="Sort files" cls="tool" items=${Object.entries(SORTS).map(([k, label]) => ({ label, on: k === sort, run: () => setPref('fileSort', k) }))}><${Icon} i="sort" size="16" /><span>${SORTS[sort]}</span><//>
      <${Menu} label="Show only one status" cls="tool" items=${[...RANK.filter((k) => used[k]).map((k) => ({ pill: k, label: STATUS[k], count: used[k], on: only === k, run: () => setOnly(k) })), only && { clear: true, label: 'Show all files', run: () => setOnly(null) }]}>${only ? html`<${Status} s=${only} />` : html`<${Icon} i="tag" size="17" /><span>All files</span>`}<//>
      <label class="finder in-here"><${Icon} i="search" size="15" /><input type="search" placeholder="Find in here" aria-label="Find in here" value=${find} onInput=${(e) => setFind(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Escape') { setFind(''); e.target.blur(); } }} /></label></div>`}
    ${empty && !me.edit ? html`<div class="blank"><h2>Nothing here yet</h2></div>` : empty ? html`<div class="blank drop"><h2>Drop files or folders here</h2><p>${LIMIT_NOTE}</p><div class="blank-go"><button class="btn primary" onClick=${() => pick(false)}>Choose files</button><button class="btn" onClick=${newFolder}>New folder</button></div></div>` : ''}
    ${none && html`<div class="blank"><h2>Nothing matches</h2><button class="btn" onClick=${() => { setFind(''); setOnly(null); if (group) go(at()); }}>Show everything</button></div>`}
    ${folders.length > 0 && section('folders', 'Folders', folders.map((f) => ({ type: 'folder', ...f })), html`<div class="grid folders">${folders.map((f) => { const x = { type: 'folder', ...f }; return html`<${FolderCard} key=${f.id} f=${f} href=${at(f.id)} tick=${tickOf(x)} drop=${{ ...handle(x), ...dropTo(f.id) }} menu=${more(x)} />`; })}</div>`)}
    ${(assets.length > 0 || arriving) && section('files', group ? here : view.deep ? 'All files' : 'Files', assets.map((a) => ({ type: 'asset', ...a })), html`${view.layout !== 'grid' && arriving && html`<div class="grid cards"><${Arriving} project=${id} folder=${folder} /></div>`}${view.layout === 'list' ? rows : view.layout === 'board' ? board : html`<div class="grid cards"><${Arriving} project=${id} folder=${folder} />${assets.map(fileCard)}</div>`}`, bar)}
    ${chosen.length > 0 && html`<div class="pickbar" role="toolbar" aria-label="Selected items"><button class="icon-btn" aria-label="Clear selection" onClick=${clear}><${Icon} i="x" size="18" /></button><b>${chosen.length} selected</b><small>${total(chosen)}</small><span class="rule"></span>
      ${me.write && chosen.some((x) => x.type === 'asset') && html`<${Menu} label="Set status" cls="btn small" items=${statusItems(null, (s) => setStatus(chosen, s))}><${Icon} i="tag" size="17" /><span>Status</span><//>`}
      <button class="btn small" onClick=${() => moveTo(chosen)}><${Icon} i="move" size="17" /><span>Move</span></button>
      <${Menu} label="Copy" cls="btn small" items=${[{ icon: 'copy', label: 'Duplicate', run: () => copyItems(chosen).then(clear) }, { icon: 'copyto', label: 'Copy to', run: () => copyTo(chosen) }]}><${Icon} i="copy" size="17" /><span>Copy</span><//>
      <button class="btn small" title=${chosen.length > 1 || chosen[0].type === 'folder' ? 'Download as one ZIP' : 'Download'} onClick=${() => downloadItems(chosen, '', chosen.length > 1 ? here : undefined)}><${Icon} i="down" size="17" /><span>Download</span></button>
      <button class="btn small danger" onClick=${() => { trashAll(chosen.map(({ type, id: i }) => ({ type, id: i }))); clear(); }}><${Icon} i="trash" size="17" /><span>Trash</span></button></div>`}
    ${over && html`<div class="overlay">Drop to upload to ${here}</div>`}</main>`;
}
