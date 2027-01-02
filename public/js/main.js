import { html, render, api, useState, useEffect, Toasts, Loading, APP, currentPath, navEvent, account } from './ui.js';
import { Auth } from './auth.js';
import { speak, lang } from './lang.js';

// Someone at the door gets the door first. The rest of the house is fetched right behind it, so it is there once they are in.
const later = (load, name) => {
  let Part = null, got = null; const fetch_ = () => (got ??= load().then((m) => { Part = m[name]; }, (e) => { got = null; throw e; }));
  const Room = (props) => { const [error, set] = useState(null), [, draw] = useState(0); useEffect(() => { if (!Part) fetch_().then(() => draw(1), () => set(new Error("Can't load this page. Check your connection and refresh."))); }, []); return Part ? html`<${Part} ...${props} />` : html`<${Loading} error=${error} />`; };
  Room.ahead = () => fetch_().catch(() => {});
  return Room;
};
const house = () => import('./owner.js'), Owner = later(house, 'Owner'), Login = later(house, 'Login'), Client = later(() => import('./client.js'), 'Client');
const parts = () => currentPath().split('/').filter(Boolean);
function App() {
  const [path, setPath] = useState(parts()), [me, setMe] = useState(undefined), [error, setError] = useState(null), [turn, again] = useState(0);
  const client = path[0] === 's' && path[1];
  const loadMe = () => api('/me').then((m) => { setMe(m); setError(null); }, (e) => (e.status === 401 ? setMe(null) : setError(e)));
  useEffect(() => {
    const on = () => { setPath(parts()); if (parts()[0] !== 's') document.title = APP; };
    const out = () => setMe(null);
    const redraw = () => again((n) => n + 1); addEventListener('language', redraw); if (client) addEventListener('prefs', redraw);
    addEventListener(navEvent, on); addEventListener('route', on); addEventListener('signed-out', out); addEventListener('data', () => { if (!client) loadMe(); });
    (client ? Client : Owner).ahead();
    if (!client) { loadMe(); addEventListener('online', loadMe); }
    const t = setInterval(() => { if (!client && !document.hidden) api('/me').then(setMe, () => {}); }, 60_000);
    return () => clearInterval(t);
  }, []);
  return html`<${Fragment} key=${lang()}>${client ? html`<${Client} token=${path[1]} path=${path.slice(2)} />` : me === undefined ? html`<${Loading} error=${error} />` : me === null ? html`<${account ? Auth : Login} onDone=${loadMe} note=${path[0] === 'join' ? 'Log in to see your invitation. Use the email address it was sent to.' : undefined} />` : html`<${Owner} path=${path} me=${me} reloadMe=${loadMe} />`}<//><${Toasts} />`;
}
const Fragment = ({ children }) => children;
if (lang() !== 'en') await speak(lang()).catch(() => { document.documentElement.dir = 'ltr'; document.documentElement.lang = 'en'; }); // English is always there
render(html`<${App} />`, document.getElementById('app'));
