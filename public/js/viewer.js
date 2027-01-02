// The review screen, used by both the owner and clients. `base` is the API prefix.
import { html, api, useState, useEffect, useRef, useLoad, Icon, Link, Loading, Menu, Status, STATUS, Mark, clock, timecode, ago, bytes, fail, toast, go, fileUrl, playUrl, download, prefs, setPref, getting } from './ui.js';
import { qualities, choose } from './sizes.js';
import { downloadChoices } from './actions.js';
import { Looks } from './sidebar.js';

const saved = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch { /* private mode */ } return ''; };

export function Viewer({ id, base, perms, hrefFor, back, owner }) {
  const { data: a, error, refresh } = useLoad(() => api(`${base}/assets/${id}`), [id, base]);
  const [vid, setVid] = useState(null);
  useEffect(() => setVid(null), [id]);
  const v = a && (a.versions.find((x) => x.id === vid) || a.versions[0]);
  const pending = v && ['queued', 'running'].includes(v.proc);
  useEffect(() => { if (pending) { const t = setInterval(refresh, 4000); return () => clearInterval(t); } }, [pending, v?.id]);
  if (!a) return html`<${Loading} error=${error} />`;
  return html`<${Room} key=${v.id} ...${{ a, v, base, perms, hrefFor, back, owner, refresh, setVid, pending }} />`;
}

function Room({ a, v, base, perms, hrefFor, back, owner, refresh, setVid, pending }) {
  const c = useLoad(() => api(`${base}/versions/${v.id}/comments`), []);
  const comments = c.data?.comments || [];
  // Now and then, check whether a newer version has replaced the one on screen.
  useEffect(() => { if (owner) return; const t = setInterval(() => { if (!document.hidden) refresh(); }, 60_000); return () => clearInterval(t); }, []);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) c.refresh(); }, 10_000); return () => clearInterval(t); }, []);
  const [time, setTime] = useState(0), [active, setActive] = useState(null), [drawing, setDrawing] = useState(false), [strokes, setStrokes] = useState([]);
  const media = useRef(), box = useRef(), input = useRef();
  const timed = ['video', 'audio'].includes(v.kind);
  // Which copy is playing. "Auto" picks one that suits the screen and the connection, and steps down if it keeps stopping.
  const list = v.kind === 'video' ? qualities(v) : [], [want, setWant] = useState(prefs().quality ?? 'auto'), [lower, setLower] = useState(0), [tall, setTall] = useState(0);
  const quality = list.length && tall ? choose(list, want, tall, v.duration, lower) : null;
  const at = a.siblings.indexOf(a.id), prev = a.siblings[at - 1], next = a.siblings[at + 1];

  const seek = (t) => { if (media.current) { media.current.currentTime = Math.min(Math.max(0, t), media.current.duration || t); setTime(media.current.currentTime); } };
  const toggle = () => { const m = media.current; if (!m) return; if (m.paused) { setActive(null); m.play().catch(() => {}); } else m.pause(); };
  const pick = (x) => {
    setDrawing(false); setStrokes([]);
    if (timed && x.t !== null) { media.current?.pause(); seek(x.t); }
    setActive(x);
  };
  useEffect(() => {
    const key = (e) => {
      if (e.target.closest('input, textarea, select, dialog, .menu') || e.metaKey || e.ctrlKey || e.altKey) return;
      const m = media.current, frame = 1 / (v.fps || 25);
      const act = {
        ' ': toggle, k: () => m?.pause(), l: () => { if (m) { m.playbackRate = m.paused ? 1 : Math.min(4, m.playbackRate * 2); m.play().catch(() => {}); } },
        j: () => seek((m?.currentTime || 0) - 5), ArrowLeft: () => { m?.pause(); seek((m?.currentTime || 0) - (e.shiftKey ? 1 : frame)); },
        ArrowRight: () => { m?.pause(); seek((m?.currentTime || 0) + (e.shiftKey ? 1 : frame)); },
        m: () => { if (m) m.muted = !m.muted; }, f: () => full(), c: () => input.current?.focus(),
      }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (act && !(e.key === ' ' && e.target.closest('button, a'))) { e.preventDefault(); act(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.current.requestFullscreen) box.current.requestFullscreen();
    else if (perms.mark) box.current.classList.toggle('filled'); // an iPhone's own full screen would leave the watermark out
    else media.current?.webkitEnterFullscreen?.();
  };
  const shown = drawing ? strokes : active?.drawing || [];

  return html`<div class="room">
    <header class="room-bar">
      <${Link} href=${back.href} class="icon-btn" aria-label=${`Back to ${back.label}`}><${Icon} i="back" /><//>
      ${back.trail && html`<nav class="trail in-room" aria-label="Where you are">${back.trail.slice(back.trail.length > 4 ? -3 : 0).map((t) => html`<${Link} key=${t.href} href=${t.href} class="step" title=${t.name} translate=${t.own ? 'no' : undefined}>${t.name}<//><span class="slash">/</span>`)}</nav>`}
      <h1 title=${a.name} translate="no">${a.name}</h1>
      ${a.versions.length > 1 && html`<${Menu} label="Choose version" cls="btn small" items=${a.versions.map((x) => ({ label: `Version ${x.n}, ${ago(x.created_at)}`, on: x.id === v.id, run: () => setVid(x.id) }))}>Version ${v.n}<//>`}
      <nav class="step" aria-label="Files">
        <button class="icon-btn" aria-label="Previous file" disabled=${!prev} onClick=${() => go(hrefFor(prev))}><${Icon} i="left" size="18" /></button>
        <button class="icon-btn" aria-label="Next file" disabled=${!next} onClick=${() => go(hrefFor(next))}><${Icon} i="right" size="18" /></button></nav>
      <span class="grow"></span>
      ${perms.download && (downloadChoices(v, base) ? html`<${Menu} label="Download" icon="down" cls="icon-btn down-btn" items=${downloadChoices(v, base)} />` : html`<button class="icon-btn" aria-label="Download" title=${`Download, ${bytes(v.size)}`} onClick=${() => download(base, v).catch(fail)}><${Icon} i="down" /></button>`)}
      ${owner ? owner({ a, v, refresh }) : html`<${Decision} ...${{ a, base, perms, refresh }} /><${Looks} />`}
    </header>
    <div class="stage" ref=${box}>
      <${Screen} ...${{ quality, many: list.length > 0, onTall: setTall, onSlow: () => want === 'auto' && setLower((n) => Math.min(n + 1, list.length - 1)), mark: perms.mark, v, base, media, shown, drawing, setStrokes, strokes, toggle, pending, setTime }} />
      ${timed && v.playable && html`<${Controls} ...${{ v, media, time, setTime, seek, toggle, full, comments, active, pick, list, quality, want, setWant: (q) => { setPref('quality', q); setLower(0); setWant(q); } }} />`}
      ${v.draft && v.proxies && html`<p class="note">The original has not finished uploading yet. You can already watch and share this video.</p>`}
      ${v.draft && !v.proxies && html`<p class="note">This is a quick copy. The full-quality video takes its place as soon as it has uploaded.</p>`}
      ${v.silent && html`<p class="note">The sound in this file is in a format browsers can't play, so it is silent here.</p>`}
      ${pending && v.playable && v.kind === 'video' && html`<p class="note">Still processing this file. You can watch the original meanwhile.</p>`}
    </div>
    <aside class="talk" aria-label="Comments">
      <${Comments} ...${{ comments, v, base, perms, active, pick, timed, reload: c.refresh }} />
      ${perms.comments && html`<${Composer} ...${{ v, base, perms, timed, time, media, input, drawing, setDrawing, strokes, setStrokes, clear: () => setActive(null), done: () => { c.refresh(); refresh(); } }} />`}
    </aside>
  </div>`;
}

function Screen({ quality, many, onTall, onSlow, v, base, mark, media, shown, drawing, setStrokes, strokes, toggle, pending, setTime }) {
  const wrap = useRef(), canvas = useRef(), tried = useRef(false);
  const [size, setSize] = useState(null), [natural, setNatural] = useState(v.width ? v.width / v.height : 16 / 9), [broken, setBroken] = useState(false);
  const visual = v.kind === 'video' || v.kind === 'image';
  // Fit the picture exactly, so drawings line up with it on any screen.
  useEffect(() => {
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = wrap.current;
      setSize(w / h > natural ? { w: h * natural, h } : { w, h: w / natural });
    };
    const ro = new ResizeObserver(fit); ro.observe(wrap.current); fit();
    return () => ro.disconnect();
  }, [natural]);
  useEffect(() => { if (size) onTall((was) => (Math.min(size.w, size.h) > was * 1.3 ? Math.min(size.w, size.h) : was)); }, [size]); // only ever sharper, when it gets larger
  useEffect(() => {
    const cv = canvas.current; if (!cv || !size) return;
    const d = devicePixelRatio || 1; cv.width = size.w * d; cv.height = size.h * d;
    const g = cv.getContext('2d'); g.scale(d, d); g.lineCap = g.lineJoin = 'round';
    for (const [col, w] of [['rgba(0,0,0,.45)', 6], ['#ffcf33', 3.5]]) {
      g.strokeStyle = col; g.lineWidth = w;
      for (const s of shown) { g.beginPath(); s.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * size.w, y * size.h)); if (s.length === 1) g.lineTo(s[0][0] * size.w + 0.1, s[0][1] * size.h); g.stroke(); }
    }
  }, [shown, size]);
  const pt = (e) => { const r = canvas.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map((n) => Math.min(1, Math.max(0, n))); };
  const pen = drawing ? {
    onPointerDown: (e) => { e.preventDefault(); canvas.current.setPointerCapture(e.pointerId); setStrokes([...strokes, [pt(e)]]); },
    onPointerMove: (e) => { if (e.buttons && canvas.current.hasPointerCapture(e.pointerId)) { const p = pt(e); setStrokes((s) => [...s.slice(0, -1), [...s[s.length - 1], p]]); } },
  } : { onClick: v.kind === 'video' ? toggle : undefined };
  // Until the link to a new file has arrived, keep playing the one on screen.
  const newest = many ? (quality ? playUrl(quality.id) : '') : fileUrl(base, 'media', v), kept = useRef(''), src = newest || kept.current, place = useRef(null), shownSrc = useRef(src);
  if (newest) kept.current = newest;
  // When the full-quality file replaces the quick copy, carry on from the same moment.
  if (src && shownSrc.current && src !== shownSrc.current && media.current?.currentTime) place.current = { t: media.current.currentTime, play: !media.current.paused };
  shownSrc.current = src;
  // A video that keeps stopping to load gets a lighter copy.
  const stalls = useRef(0), wait = useRef(0);
  const onWaiting = (e) => { const m = e.target; if (m.seeking || m.currentTime < 0.3) return; clearTimeout(wait.current); wait.current = setTimeout(() => { if (m.readyState < 3 && !m.paused && ++stalls.current >= 2) { stalls.current = 0; onSlow(); } }, 900); };
  useEffect(() => () => clearTimeout(wait.current), []);
  // Signed links run out after a few hours; ask for a new one once and carry on from the same spot.
  const onError = (e) => {
    if (tried.current || !e.target.currentTime) return setBroken(true);
    tried.current = true;
    const t = e.target.currentTime; e.target.src = `${src}${src.includes('?') ? '&' : '?'}r=1`; e.target.currentTime = t;
  };
  const none = !v.playable || broken;
  return html`<div class="screen ${v.kind}" ref=${wrap}>
    ${none ? html`<div class="state"><${Icon} i=${v.kind === 'audio' ? 'audio' : 'file'} size="40" />
        <p>${pending ? 'Preparing a preview. This can take a while for long or high-resolution files.' : getting(v) ? 'Preparing. This video will play here in a moment.' : v.proc === 'failed' ? "A preview couldn't be made for this file." : 'No preview for this type of file.'}</p></div>`
    : !src ? html`<div class="state"><span class="spin" aria-label="Loading"></span></div>`
    : v.kind === 'pdf' ? html`<iframe src=${src} title=${v.filename}></iframe>`
    : v.kind === 'audio' ? html`<div class="state"><${Icon} i="audio" size="64" /></div><audio ref=${media} src=${src} preload="metadata" onError=${onError}></audio>`
    : size && html`<div class="frame" style=${{ width: size.w + 'px', height: size.h + 'px' }}>
        ${v.kind === 'video' ? html`<video ref=${media} src=${src} loop=${!!prefs().loop} playsinline preload="auto" poster=${v.thumb && fileUrl(base, 'thumb', v) || undefined} onError=${onError} onWaiting=${onWaiting}
            onLoadedMetadata=${(e) => { const p = place.current; if (p) { place.current = null; e.target.currentTime = p.t; if (p.play) e.target.play().catch(() => {}); } if (e.target.videoWidth) setNatural(e.target.videoWidth / e.target.videoHeight); setTime(e.target.currentTime); }}></video>`
          : html`<img src=${src} alt=${v.filename} onError=${() => setBroken(true)} onLoad=${(e) => setNatural(e.target.naturalWidth / e.target.naturalHeight)} />`}
        ${mark && html`<${Mark} name=${mark} />`}${visual && html`<canvas ref=${canvas} class=${drawing ? 'pen' : ''} ...${pen}></canvas>`}
      </div>`}
  </div>`;
}

const nameOf = (q) => (q.key === 'raw' ? 'Original' : `${q.short}p`);
function Controls({ v, media, time, setTime, seek, toggle, full, comments, active, pick, list, quality, want, setWant }) {
  const [playing, setPlaying] = useState(false), [rate, setRate] = useState(1), [muted, setMuted] = useState(false), [dur, setDur] = useState(v.duration || 0);
  const bar = useRef();
  useEffect(() => {
    let m, raf, off = () => {};
    const attach = () => {
      m = media.current; if (!m) { raf = requestAnimationFrame(attach); return; }
      const tick = () => { setTime(m.currentTime); if (!m.paused) raf = requestAnimationFrame(tick); };
      const on = {
        play: () => { setPlaying(true); tick(); }, pause: () => { setPlaying(false); setTime(m.currentTime); }, seeked: () => setTime(m.currentTime),
        ratechange: () => setRate(m.playbackRate), volumechange: () => setMuted(m.muted), durationchange: () => { if (Number.isFinite(m.duration)) setDur(m.duration); },
      };
      for (const k in on) m.addEventListener(k, on[k]);
      on.durationchange();
      off = () => { for (const k in on) m.removeEventListener(k, on[k]); };
    };
    attach();
    return () => { cancelAnimationFrame(raf); off(); };
  }, []);
  const scrub = (e) => { const r = bar.current.getBoundingClientRect(); seek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dur); };
  const pct = (t) => `${dur ? Math.min(100, (t / dur) * 100) : 0}%`;
  return html`<div class="controls">
    <div class="marks">${comments.filter((c) => c.t !== null && !c.parent_id).map((c) => html`<button key=${c.id} class="mark ${c.is_owner ? 'me' : ''} ${c.resolved ? 'done' : ''} ${active?.id === c.id ? 'on' : ''}"
      style=${{ left: pct(c.t) }} aria-label=${`${c.author} at ${clock(c.t)}: ${c.body}`} title=${`${c.author}: ${c.body.slice(0, 90)}`} onClick=${() => pick(c)}></button>`)}</div>
    <div class="bar" ref=${bar} role="slider" tabindex="0" aria-label="Position" aria-valuemin="0" aria-valuemax=${Math.round(dur)} aria-valuenow=${Math.round(time)} aria-valuetext=${clock(time)}
      onPointerDown=${(e) => { bar.current.setPointerCapture(e.pointerId); scrub(e); }} onPointerMove=${(e) => { if (bar.current.hasPointerCapture(e.pointerId)) scrub(e); }}>
      <i style=${{ width: pct(time) }}></i></div>
    <div class="buttons">
      <button class="icon-btn" aria-label=${playing ? 'Pause' : 'Play'} onClick=${toggle}><${Icon} i=${playing ? 'pause' : 'play'} size="24" /></button>
      <button class="icon-btn" aria-label=${muted ? 'Unmute' : 'Mute'} onClick=${() => { media.current.muted = !media.current.muted; }}><${Icon} i=${muted ? 'mute' : 'sound'} /></button>
      <span class="tc"><b>${timecode(time, v.fps)}</b> / ${timecode(dur, v.fps)}</span><span class="grow"></span>
      ${list.length > 1 && quality && html`<${Menu} label="Quality" cls="btn small quiet" items=${[{ label: 'Auto', note: want === 'auto' ? nameOf(quality) : '', on: !list.some((q) => q.key === want), run: () => setWant('auto') }, ...list.map((q) => ({ label: nameOf(q), note: bytes(q.size), on: q.key === want, run: () => setWant(q.key) }))]}>${list.some((q) => q.key === want) ? nameOf(quality) : 'Auto'}<//>`}
      <${Menu} label="Speed" cls="btn small quiet" items=${[0.5, 1, 1.25, 1.5, 2].map((x) => ({ label: `${x}×`, on: x === rate, run: () => { media.current.playbackRate = x; } }))}>${rate}×<//>
      ${v.kind === 'video' && html`<button class="icon-btn" aria-label="Full screen" onClick=${full}><${Icon} i="full" /></button>`}
    </div></div>`;
}

function Comments({ comments, v, base, perms, active, pick, timed, reload }) {
  const [show, setShow] = useState(!!prefs().resolved), [replyTo, setReply] = useState(null);
  const tops = comments.filter((c) => !c.parent_id).sort((x, y) => (x.t ?? -1) - (y.t ?? -1) || x.created_at - y.created_at);
  const open = tops.filter((c) => !c.resolved), done = tops.length - open.length;
  const list = show ? tops : open;
  const act = (fn) => async () => { try { await fn(); reload(); } catch (e) { fail(e); } };
  const line = (c, reply) => html`<div class="who"><b title=${c.email || undefined} translate="no">${c.author}</b>${c.internal && !reply && html`<span class="private"><${Icon} i="lock" size="13" />Only you</span>`}<time>${ago(c.created_at)}</time>
    ${(perms.owner || (c.mine && perms.comments)) && html`<${Menu} label="Comment options" items=${[c.email && { label: `Copy ${c.email}`, run: () => navigator.clipboard.writeText(c.email).then(() => toast('Email copied'), () => toast(c.email)) }, { label: 'Delete comment', danger: true, run: act(() => api(`${perms.owner ? '' : base}/comments/${c.id}`, { method: 'DELETE' })) }]} />`}</div>`;
  return html`<header><h2>Comments</h2>${done > 0 && html`<button class="text" onClick=${() => setShow(!show)}>${show ? 'Hide' : 'Show'} ${done} resolved</button>`}</header>
    <ul class="list">${!list.length && html`<li class="empty">${done ? 'Everything here is resolved.' : perms.comments ? (timed ? 'No comments yet. Pause on a moment and write what you see.' : 'No comments yet.') : 'No comments yet.'}</li>`}
    ${list.map((c) => html`<li key=${c.id} class="comment ${active?.id === c.id ? 'on' : ''} ${c.resolved ? 'done' : ''}">
      ${line(c)}
      <button class="say" onClick=${() => pick(c)}>${c.t !== null && html`<span class="at">${timecode(c.t, v.fps)}</span>`}${c.drawing && html`<span class="at"><${Icon} i="pen" size="13" /></span>`}<span translate="no">${c.body}</span></button>
      ${comments.filter((r) => r.parent_id === c.id).map((r) => html`<div class="reply" key=${r.id}>${line(r, true)}<p translate="no">${r.body}</p></div>`)}
      <div class="acts">${perms.comments && html`<button class="text" onClick=${() => setReply(replyTo === c.id ? null : c.id)}>Reply</button>`}
        ${perms.owner && html`<button class="text" onClick=${act(() => api(`/comments/${c.id}`, { method: 'PATCH', body: { resolved: !c.resolved } }))}>${c.resolved ? 'Reopen' : 'Resolve'}</button>`}</div>
      ${replyTo === c.id && html`<${Reply} ...${{ base, v, c, perms, done: () => { setReply(null); reload(); } }} />`}
    </li>`)}</ul>`;
}

// Clients say who they are once. The email is optional and only used to tell them about replies.
function Who({ email, setEmail, name, setName, perms }) {
  return html`<${NameField} ...${{ name, setName }} />${perms.askEmail && html`<label class="mail"><input type="email" value=${email} maxlength="254" placeholder="Email (optional)" aria-label="Email, optional" autocomplete="email" onInput=${(e) => { setEmail(e.target.value); saved('email', e.target.value); }} /><small>${perms.mail ? 'Get an email when someone replies to you' : `So ${perms.from} can get back to you`}</small></label>`}`;
}
const NameField = ({ name, setName }) => html`<input class="name" value=${name} maxlength="60" placeholder="Your name" aria-label="Your name" autocomplete="name" onInput=${(e) => { setName(e.target.value); saved('name', e.target.value); }} />`;

function Reply({ base, v, c, perms, done }) {
  const [body, set] = useState(''), [email, setEmail] = useState(saved('email')), [name, setName] = useState(saved('name')), [asked] = useState(!perms.known && !saved('name')), ref = useRef();
  useEffect(() => ref.current.focus(), []);
  const send = async (e) => { e.preventDefault(); try { await api(`${base}/versions/${v.id}/comments`, { method: 'POST', body: { parent_id: c.id, body, name, email: email.trim() } }); done(); } catch (x) { fail(x); } };
  return html`<form class="composer inline" onSubmit=${send}>${asked && !perms.known && html`<${Who} ...${{ email, setEmail, name, setName, perms }} />`}
    <textarea ref=${ref} rows="2" aria-label="Reply" placeholder=${`Reply to ${c.author}`} value=${body} onInput=${(e) => set(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e); }}></textarea>
    <div><span class="grow"></span><button class="btn small primary" disabled=${!body.trim() || (!perms.known && !name.trim())}>Reply</button></div></form>`;
}

function Composer({ v, base, perms, timed, time, media, input, drawing, setDrawing, strokes, setStrokes, clear, done }) {
  const [body, setBody] = useState(saved(`draft:${v.id}`)), [email, setEmail] = useState(saved('email')), [name, setName] = useState(saved('name')), [internal, setInternal] = useState(false), [pin, setPin] = useState(true), [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(!perms.known && !saved('name'));
  const visual = ['video', 'image'].includes(v.kind) && v.playable;
  const set = (x) => { setBody(x); saved(`draft:${v.id}`, x); }; // a half-written comment survives a reload
  const send = async (e) => {
    e.preventDefault(); if (busy || !body.trim()) return;
    setBusy(true);
    try {
      await api(`${base}/versions/${v.id}/comments`, { method: 'POST', body: { body, name, email: email.trim(), internal, t: timed && (pin || strokes.length) ? time : null, drawing: strokes } });
      set(''); setStrokes([]); setDrawing(false); if (name) setAsked(false); done();
    } catch (x) { fail(x); }
    setBusy(false);
  };
  return html`<form class="composer" onSubmit=${send}>
    ${asked && !perms.known ? html`<${Who} ...${{ email, setEmail, name, setName, perms }} />` : perms.viewer ? html`<p class="as" title=${perms.viewer.email}>Commenting as <b translate="no">${perms.viewer.name}</b>${perms.leave && html`<button type="button" class="text" onClick=${perms.leave}>Not you?</button>`}</p>` : !perms.known && html`<p class="as">Commenting as <b translate="no">${name}</b><button type="button" class="text" onClick=${() => setAsked(true)}>Edit</button></p>`}
    <textarea ref=${input} rows="3" aria-label="Comment" placeholder="Leave a comment" value=${body} onFocus=${() => media.current?.pause()} onInput=${(e) => set(e.target.value)}
      onKeyDown=${(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e); if (e.key === 'Escape') e.target.blur(); }}></textarea>
    <div>${timed && v.playable && html`<label class="chip"><input type="checkbox" checked=${pin || strokes.length > 0} onChange=${(e) => setPin(e.target.checked)} />${timecode(time, v.fps)}</label>`}
      ${visual && html`<button type="button" class="chip ${drawing ? 'on' : ''}" aria-pressed=${drawing} onClick=${() => { media.current?.pause?.(); clear(); if (drawing) setStrokes([]); setDrawing(!drawing); }}><${Icon} i="pen" size="15" />${drawing ? 'Discard' : 'Draw'}</button>`}
      ${drawing && strokes.length > 0 && html`<button type="button" class="chip" aria-label="Undo last stroke" onClick=${() => setStrokes(strokes.slice(0, -1))}><${Icon} i="undo" size="15" /></button>`}
      ${perms.private && html`<label class="chip" title="Nobody else will see this comment"><input type="checkbox" checked=${internal} onChange=${(e) => setInternal(e.target.checked)} />Only me</label>`}
      <span class="grow"></span><button class="btn small primary" disabled=${busy || !body.trim() || (!perms.known && !name.trim())}>Comment</button></div></form>`;
}

function Decision({ a, base, perms, refresh }) {
  const [ask, setAsk] = useState(null), [name, setName] = useState(saved('name'));
  const verdict = ['approved', 'changes'].includes(a.status);
  if (!perms.approve) return verdict && html`<${Status} s=${a.status} />`;
  const decide = async (status) => {
    const who = name.trim() || saved('name') || (perms.known && 'me'); // they may have given it in the comment box since
    if (!who) return setAsk(status);
    try { await api(`${base}/assets/${a.id}/decision`, { method: 'POST', body: { status, name: who } }); setAsk(null); refresh(); toast(status === 'approved' ? 'Approved' : 'Changes requested'); } catch (e) { fail(e); }
  };
  if (ask) return html`<form class="ask" onSubmit=${(e) => { e.preventDefault(); decide(ask); }}><${NameField} ...${{ name, setName }} /><button class="btn small primary" disabled=${!name.trim()}>${ask === 'approved' ? 'Approve' : 'Request changes'}</button></form>`;
  return html`${verdict && html`<${Status} s=${a.status} />`}
    ${a.status !== 'changes' && html`<button class="btn small" onClick=${() => decide('changes')}>Request changes</button>`}
    ${a.status !== 'approved' && html`<button class="btn small primary" onClick=${() => decide('approved')}><${Icon} i="check" size="17" />Approve</button>`}`;
}
export { STATUS };
