// Daten der App: lokal auf dem Gerät, abgeglichen mit einer JSON-Datei in einem privaten GitHub-Repo.
// Änderungen werden als Liste einzelner Schritte gemerkt und beim Abgleich auf den neuesten Stand
// von GitHub angewendet. So gehen Einträge, die andere inzwischen gemacht haben, nicht verloren.
const REPO = 'Aod-fi/reise-daten', FILE = 'data/reisen.json', BRANCH = 'main';
const API = `https://api.github.com/repos/${REPO}/contents/${FILE}`;
const K = { token: 'reise.token', data: 'reise.data', ops: 'reise.ops', time: 'reise.time' };

const read = (k, f) => { try { const v = localStorage.getItem(k); return v === null ? f : JSON.parse(v); } catch { return f; } };
const put = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let token = read(K.token, ''), remote = read(K.data, null), ops = read(K.ops, []), lastSync = read(K.time, 0);
let state = 'idle', message = '';
const subs = new Set();
const emit = () => subs.forEach((f) => f());

/* ---------- Schritte anwenden ---------- */
const clone = (x) => JSON.parse(JSON.stringify(x));
const empty = (v) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);
// Reihenfolge der Felder ist egal
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([m], [n]) => (m < n ? -1 : 1))) : v));
const same = (a, b) => (empty(a) && empty(b)) || canon(a) === canon(b);

export function apply(data, op) {
  const [coll, id] = op.path.split('/');
  const c = (data[coll] ??= {});
  if (op.kind === 'delete') delete c[id];
  else if (op.kind === 'add') c[id] = op.data;
  else if (op.kind === 'task') {
    const t = (c[id]?.aufgaben || []).find((x) => x.t === op.t);
    if (t) t.done = op.done;
  } else if (c[id]) Object.assign(c[id], op.data); // inzwischen gelöschte Einträge nicht wiederbeleben
  return data;
}
const current = () => ops.reduce(apply, clone(remote || {}));

function push(op) {
  const next = [...ops, { ...op, n: crypto.randomUUID() }];
  put(K.ops, next); // wirft, wenn der Speicher voll ist: dann gilt die Änderung als nicht gespeichert
  ops = next;
  emit();
  sync();
}
const slug = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'eintrag';

export const add = (coll, data) => push({ kind: 'add', path: `${coll}/${slug(data.titel || data.name)}-${crypto.randomUUID().slice(0, 4)}`, data });
export const remove = (path) => push({ kind: 'delete', path });
export const setTask = (id, t, done) => push({ kind: 'task', path: 'reisen/' + id, t, done });
export function update(path, data, before = {}) { // nur geänderte Felder merken
  const d = Object.fromEntries(Object.entries(data).filter(([k, v]) => !same(v, before[k])));
  if (Object.keys(d).length) push({ kind: 'update', path, data: d });
}

/* ---------- GitHub ---------- */
const enc = (s) => { let b = ''; for (const x of new TextEncoder().encode(s)) b += String.fromCharCode(x); return btoa(b); };
const dec = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

async function call(url, init = {}, tok = token) {
  let r;
  try {
    r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000), ...init, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + tok, ...init.headers } });
  } catch { throw Object.assign(new Error('Gerade keine Verbindung. Deine Änderungen bleiben auf dem Gerät.'), { net: true }); }
  if (r.ok) return r;
  if (init.method === 'PUT' && (r.status === 409 || r.status === 422)) throw Object.assign(new Error('Gleichzeitige Änderung'), { conflict: true });
  throw new Error(r.status === 401 ? 'Der Zugangsschlüssel ist ungültig oder abgelaufen.'
    : r.status === 404 ? 'Kein Zugriff auf die Daten. Gilt der Schlüssel für reise-daten?'
      : r.status === 403 ? 'Der Schlüssel darf das nicht. Er braucht „Contents: Read and write“.'
        : 'GitHub antwortet gerade nicht richtig (Fehler ' + r.status + ').');
}
async function load(tok) {
  const j = await (await call(API + '?ref=' + BRANCH, {}, tok)).json();
  // Über 1 MB liefert GitHub den Inhalt nur als Rohdaten
  const text = j.content ? dec(j.content) : await (await call(API + '?ref=' + BRANCH, { headers: { Accept: 'application/vnd.github.raw+json' } }, tok)).text();
  const data = JSON.parse(text);
  if (!data || typeof data.reisen !== 'object' || typeof data.orte !== 'object') throw new Error('Die Datendatei ist beschädigt. Bitte sag Claude Bescheid.');
  return { data, sha: j.sha };
}

let running = null, again = false;
export function sync() {
  if (!token) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await once(); } while (again && state === 'ok');
  })().finally(() => { running = null; });
  return running;
}
async function once() {
  state = 'busy'; message = 'Wird abgeglichen …'; emit();
  try {
    for (let i = 0; ; i++) {
      const { data, sha } = await load();
      const sent = ops, before = JSON.stringify(data), next = sent.reduce(apply, data);
      if (JSON.stringify(next) !== before) {
        try {
          await call(API, { method: 'PUT', body: JSON.stringify({ message: 'Änderung aus der App', branch: BRANCH, sha, content: enc(JSON.stringify(next, null, 1) + '\n') }) });
        } catch (e) { if (e.conflict && i < 3) continue; throw e; }
      }
      remote = next;
      ops = ops.filter((o) => !sent.some((s) => s.n === o.n));
      put(K.data, remote); put(K.ops, ops);
      break;
    }
    lastSync = Date.now(); put(K.time, lastSync);
    state = 'ok'; message = '';
  } catch (e) { state = e.net ? 'offline' : 'error'; message = e.message; }
  emit();
}

/* ---------- Anmeldung ---------- */
export async function connect(t) {
  t = t.trim();
  const { data } = await load(t);
  token = t; remote = data;
  put(K.token, token); put(K.data, remote);
  navigator.storage?.persist?.();
  await sync();
}
export function disconnect() {
  Object.values(K).forEach((k) => localStorage.removeItem(k));
  token = ''; remote = null; ops = []; lastSync = 0; state = 'idle'; message = '';
  emit();
}

/* ---------- Für die Ansicht ---------- */
const list = (o) => Object.entries(o || {}).map(([id, d]) => ({ ...d, id }));
export function snapshot() {
  const d = current();
  return { ready: !!remote, reisen: list(d.reisen), orte: list(d.orte), chat: d.einstellungen?.projekt?.chat || '' };
}
export const status = () => ({ state, message, lastSync, open: ops.length, token: !!token });
export const onChange = (f) => subs.add(f);

addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
