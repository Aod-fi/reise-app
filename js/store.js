// Daten der App: lokal auf dem Gerät, abgeglichen mit einer JSON-Datei in einem privaten GitHub-Repo.
// Änderungen werden als Liste einzelner Schritte gemerkt und beim Abgleich auf den neuesten Stand
// von GitHub angewendet. So gehen Einträge, die andere inzwischen gemacht haben, nicht verloren.
import { tx } from './sprache.js';

const REPO = 'Aod-fi/reise-daten', FILE = 'data/reisen.json', BRANCH = 'main';
const REST = `https://api.github.com/repos/${REPO}/contents/`, API = REST + FILE;
const K = { token: 'reise.token', data: 'reise.data', ops: 'reise.ops', time: 'reise.time', until: 'reise.until', app: 'reise.app', drop: 'reise.drop', net: 'reise.net' };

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

// Listen zeilenweise zusammenführen: Hat inzwischen jemand anderes dieselbe Liste geändert, gilt von hier nur,
// was im Formular wirklich ergänzt, geändert oder entfernt wurde.
const LINE = { aufgaben: (x) => x.t, gebucht: (x) => [x.datum, x.zeit, x.t].join('|'), links: (x) => x.u };
function merge(field, now, was, next) {
  now = rows(now);
  if (same(now, was)) return next;
  const key = LINE[field] || canon, map = (l) => new Map(l.map((x) => [key(x), x]));
  const w = map(was), n = map(next), have = new Set(now.map(key));
  return now.filter((x) => !w.has(key(x)) || n.has(key(x)))
    .map((x) => { const k = key(x); return n.has(k) && !same(n.get(k), w.get(k)) ? n.get(k) : x; })
    .concat(next.filter((x) => !have.has(key(x)) && !w.has(key(x))));
}

// Dinge, die auf jede Packliste gehören
const always = (d) => { const l = d?.einstellungen?.packen?.immer; return [...new Set(Array.isArray(l) ? l.filter((t) => typeof t === 'string' && t) : [])]; };

export function apply(data, op) {
  const [coll, id] = op.path.split('/');
  const c = (data[coll] ??= {});
  if (op.kind === 'delete') delete c[id];
  else if (op.kind === 'add') c[id] = op.data;
  else if (op.kind === 'task') { // ohne Feldname: Aufgaben
    const t = rows(c[id]?.[op.f || 'aufgaben']).find((x) => x.t === op.t);
    if (t) t.done = op.done;
  } else if (op.kind === 'seen') { // ausgelesene Tipps als angesehen markieren
    for (const i of op.ids) if (data.orte?.[i]) data.orte[i].pruefen = false;
  } else if (op.kind === 'unshot') { // Screenshots bei allen Tipps austragen, denn mehrere können dasselbe Bild haben
    for (const o of Object.values(obj(data.orte))) if (Array.isArray(o?.bilder)) o.bilder = o.bilder.filter((b) => !op.paths.includes(b));
  } else if (op.kind === 'row') { // eine Aufgabe oder Buchung ergänzen, ändern (key: bisherige Zeile) oder entfernen (row: null)
    if (c[id]) {
      const l = c[id][op.f] = rows(c[id][op.f]), key = LINE[op.f], i = op.key ? l.findIndex((x) => key(x) === op.key) : -1;
      if (!op.key) { if (!l.some((x) => key(x) === key(op.row))) l.push(op.row); }
      else if (i >= 0) l.splice(i, 1, ...(op.row ? [{ ...l[i], ...op.row }] : []));
    }
  } else if (op.kind === 'pack') { // Packliste: Dinge ergänzen, Doppeltes auslassen
    if (c[id]) for (const t of op.items) if (!(c[id].packliste = rows(c[id].packliste)).some((x) => x.t === t)) c[id].packliste.push({ t, done: false });
  } else if (op.kind === 'packset') { // ein Teil als eingepackt, nachkaufen oder weggelassen merken. „Immer dabei“ steht erst dann an der Reise, wenn etwas abweicht
    if (c[id]) {
      const l = c[id].packliste = rows(c[id].packliste);
      let x = l.find((y) => y.t === op.t);
      if (!x && (op.neu || always(data).includes(op.t))) l.push(x = { t: op.t, done: false });
      if (x) { Object.assign(x, op.set); for (const k of ['kaufen', 'weg']) if (!x[k]) delete x[k]; }
    }
  } else if (op.kind === 'always') { // Grundliste, die auf jede Reise kommt
    const l = always(data).filter((t) => op.on || !op.items.includes(t));
    (c[id] ??= {}).immer = op.on ? [...new Set([...l, ...op.items])] : l;
  } else if (op.kind === 'unpack') {
    if (c[id]) c[id].packliste = rows(c[id].packliste).filter((x) => x.t !== op.t);
  } else if (c[id]) { // inzwischen gelöschte Einträge nicht wiederbeleben
    const lists = Object.fromEntries(Object.entries(op.was || {}).map(([k, was]) => [k, merge(k, c[id][k], was, op.data[k])]));
    Object.assign(c[id], op.data, lists);
  }
  return data;
}
const current = () => ops.reduce(apply, clone(remote || {}));

function push(op) {
  // Frisch lesen: Ein zweites offenes Fenster kann inzwischen eigene Schritte gemerkt haben
  const next = [...read(K.ops, []), { ...op, n: crypto.randomUUID() }];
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
export const packSet = (id, t, set, neu) => push({ kind: 'packset', path: 'reisen/' + id, t, set, ...(neu && { neu }) });
export const setAlways = (items, on) => push({ kind: 'always', path: 'einstellungen/packen', items, on });
export const addPack = (id, items) => push({ kind: 'pack', path: 'reisen/' + id, items });
export const removePack = (id, t) => push({ kind: 'unpack', path: 'reisen/' + id, t });
export const lineKey = (f, row) => LINE[f](row);
export const setRow = (id, f, old, row) => push({ kind: 'row', path: 'reisen/' + id, f, key: old && LINE[f](old), row });
export const setSeen = (ids) => push({ kind: 'seen', path: 'orte/', ids });
export function dropImages(paths) {
  put(K.drop, [...new Set([...read(K.drop, []), ...paths])]);
  push({ kind: 'unshot', path: 'orte/', paths });
}
export function removeUpload(id) { // Upload verwerfen, bevor er ausgelesen ist
  put(K.drop, [...new Set([...read(K.drop, []), ...pics(current().eingang?.[id]?.bilder, 'eingang')])]);
  remove('eingang/' + id);
}
export function update(path, data, before = {}) { // nur geänderte Felder merken
  const d = Object.fromEntries(Object.entries(data).filter(([k, v]) => !same(v, before[k])));
  const was = Object.fromEntries(Object.keys(d).filter((k) => Array.isArray(d[k])).map((k) => [k, before[k] || []]));
  if (Object.keys(d).length) push({ kind: 'update', path, data: d, ...(Object.keys(was).length && { was }) });
}

/* ---------- GitHub ---------- */
const enc = (s) => { let b = ''; for (const x of new TextEncoder().encode(s)) b += String.fromCharCode(x); return btoa(b); };
const dec = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

async function call(url, init = {}, tok = token) {
  let r;
  try {
    r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(20000), ...init, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + tok, ...init.headers } });
  } catch { throw Object.assign(new Error(tx('Gerade keine Verbindung. Deine Änderungen bleiben auf dem Gerät.')), { net: true }); }
  if (r.ok) return r;
  if (init.method === 'PUT' && (r.status === 409 || r.status === 422)) throw Object.assign(new Error(tx('Gleichzeitige Änderung')), { conflict: true, status: r.status });
  throw Object.assign(new Error(r.status === 401 ? tx('Der Zugangsschlüssel ist ungültig oder abgelaufen.')
    : r.status === 404 ? tx('Kein Zugriff auf die Daten. Gilt der Schlüssel für reise-daten?')
      : r.status === 403 ? tx('Der Schlüssel darf das nicht. Er braucht „Contents: Read and write“.')
        : tx('GitHub antwortet gerade nicht richtig (Fehler {n}).', { n: r.status })), { status: r.status });
}
async function load(tok) {
  const j = await (await call(API + '?ref=' + BRANCH, {}, tok)).json();
  // Über 1 MB liefert GitHub den Inhalt nur als Rohdaten
  const text = j.content ? dec(j.content) : await (await call(API + '?ref=' + BRANCH, { headers: { Accept: 'application/vnd.github.raw+json' } }, tok)).text();
  const data = JSON.parse(text);
  if (!data || typeof data.reisen !== 'object' || typeof data.orte !== 'object' || !data.reisen || !data.orte) throw new Error(tx('Die Datendatei ist beschädigt. Bitte sag Claude Bescheid.'));
  return { data, sha: j.sha };
}

let running = null, again = false;
export function sync() {
  if (!token) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await once(); if (state === 'ok') await sendShots(); if (state === 'ok') await dropFiles(); } while (again);
  })().finally(() => { running = null; });
  return running;
}
let session = 0; // steigt beim Entfernen, damit ein laufender Abgleich danach nichts mehr speichert
async function once() {
  const mine = session;
  state = 'busy'; message = tx('Wird abgeglichen …'); emit();
  try {
    for (let i = 0; ; i++) {
      const { data, sha } = await load();
      if (mine !== session) return;
      const sent = read(K.ops, []), before = JSON.stringify(data), next = sent.reduce(apply, data);
      if (JSON.stringify(next) !== before) {
        try {
          await call(API, { method: 'PUT', body: JSON.stringify({ message: 'Änderung aus der App', branch: BRANCH, sha, content: enc(JSON.stringify(next, null, 1) + '\n') }) });
        } catch (e) { if (e.conflict && i < 3) continue; throw e; }
      }
      if (mine !== session) return;
      remote = next;
      ops = read(K.ops, []).filter((o) => !sent.some((s) => s.n === o.n));
      put(K.data, remote); put(K.ops, ops);
      break;
    }
    lastSync = Date.now(); put(K.time, lastSync);
    state = 'ok'; message = '';
  } catch (e) { if (mine !== session) return; state = e.net ? 'offline' : 'error'; message = e.message; }
  emit();
}

/* ---------- Screenshots ---------- */
// Bilder warten in IndexedDB, bis sie als Dateien in eingang/ liegen. Erst danach kommt der Auftrag in die
// Datendatei, damit Claude nie einen Auftrag ohne Bilder findet.
const db = () => new Promise((ok, no) => {
  const r = indexedDB.open('reise', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('bilder', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function shots(mode, f) {
  const d = await db();
  try {
    return await new Promise((ok, no) => {
      const t = d.transaction('bilder', mode), q = f(t.objectStore('bilder'));
      t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { d.close(); }
}
let waiting = 0; // Uploads, die noch auf diesem Gerät liegen
const countShots = async () => { try { waiting = await shots('readonly', (s) => s.count()); } catch { waiting = 0; } emit(); };
export async function addShots(images, data) { // images: JPEG als Base64
  await shots('readwrite', (s) => s.put({ id: 'bild-' + crypto.randomUUID().slice(0, 13), images, data }));
  await countShots();
  sync();
}
async function sendShots() {
  const mine = session;
  let all = [];
  try { all = await shots('readonly', (s) => s.getAll()); } catch { return; }
  if (!all.length) return;
  try {
    for (const b of all) {
      const bilder = b.images.map((x, i) => `eingang/${b.id}-${i + 1}.jpg`);
      for (let i = 0; i < bilder.length; i++) {
        for (let n = 0; ; n++) {
          try {
            await call(REST + bilder[i], { method: 'PUT', signal: AbortSignal.timeout(90000), body: JSON.stringify({ message: 'Screenshot aus der App', branch: BRANCH, content: b.images[i] }) });
            break;
          } catch (e) {
            if (e.status === 422) break; // liegt schon dort, der letzte Versuch wurde unterbrochen
            if (!e.conflict || n > 3) throw e;
          }
        }
        if (mine !== session) return;
      }
      push({ kind: 'add', path: 'eingang/' + b.id, data: { ...b.data, bilder } });
      await shots('readwrite', (s) => s.delete(b.id));
    }
  } catch (e) { if (mine !== session) return; state = e.net ? 'offline' : 'error'; message = e.message; }
  await countShots();
}
// Zum Löschen vorgemerkte Dateien entfernen. Klappt es nicht, bleibt der Vormerk für den nächsten Abgleich.
async function dropFiles() {
  const mine = session;
  for (const path of read(K.drop, [])) {
    try {
      for (let n = 0; ; n++) {
        try {
          const { sha } = await (await call(`${REST}${path}?ref=${BRANCH}`)).json();
          await call(REST + path, { method: 'DELETE', body: JSON.stringify({ message: 'Screenshot gelöscht', branch: BRANCH, sha }) });
          break;
        } catch (e) {
          if (e.status === 404) break; // schon weg
          if ((e.status !== 409 && e.status !== 422) || n > 3) throw e;
        }
      }
    } catch (e) { if (mine === session) { state = e.net ? 'offline' : 'error'; message = e.message; emit(); } return; }
    if (mine !== session) return;
    put(K.drop, read(K.drop, []).filter((x) => x !== path));
  }
}
export async function image(path) { // gespeicherten Screenshot laden
  return URL.createObjectURL(new Blob([await (await call(`${REST}${path}?ref=${BRANCH}`, { headers: { Accept: 'application/vnd.github.raw+json' } })).arrayBuffer()], { type: 'image/jpeg' }));
}

/* ---------- Anmeldung ---------- */
export async function connect(t, until = '') {
  t = t.trim();
  // Klassische Schlüssel (ghp_) öffnen alle Repos auf einmal, deshalb nicht annehmen
  if (!t.startsWith('github_pat_')) throw new Error(tx('Das ist nicht der richtige Schlüssel. Er muss mit github_pat_ beginnen.'));
  const { data } = await load(t);
  token = t; remote = data;
  put(K.token, token); put(K.data, remote); setUntil(until);
  navigator.storage?.persist?.();
  await sync();
}
export const inApp = (f) => read(K.app, f) === true;
export const setInApp = (v) => put(K.app, v);
export const online = () => read(K.net, true) !== false; // Straßenkarte und Wetter
export const setOnline = (v) => put(K.net, v);
export const setUntil = (d) => { put(K.until, d); emit(); };
export function disconnect() {
  session++;
  Object.values(K).forEach((k) => localStorage.removeItem(k));
  indexedDB.deleteDatabase('reise'); waiting = 0;
  token = ''; remote = null; ops = []; lastSync = 0; state = 'idle'; message = '';
  emit();
}

/* ---------- Für die Ansicht ---------- */
// Nur saubere Werte an die Ansicht geben. Ein fehlerhafter Eintrag darf die App nicht lahmlegen.
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const txt = (x) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');
const date = (x) => (/^\d{4}-\d\d-\d\d$/.test(x) ? x : '');
const rows = (x) => (Array.isArray(x) ? x : []).filter((y) => y && typeof y === 'object');
const num = (x) => (Number.isFinite(x) ? x : null);
const STATUS = ['idee', 'planung', 'gebucht', 'vorbei'];
const trip = (id, d) => ({
  id, titel: txt(d.titel) || tx('Ohne Titel'), land: txt(d.land), von: date(d.von), bis: date(d.bis), status: STATUS.includes(d.status) ? d.status : 'idee',
  mit: txt(d.mit), kurz: txt(d.kurz), chat: txt(d.chat), fremd: d.fremd === true, radius: num(d.radius) || 40,
  aufgaben: rows(d.aufgaben).map((t) => ({ t: txt(t.t), done: t.done === true, bis: date(t.bis), zeit: txt(t.zeit) })),
  packliste: rows(d.packliste).map((t) => ({ t: txt(t.t), done: t.done === true, kaufen: t.kaufen === true, weg: t.weg === true })),
  gebucht: rows(d.gebucht).map((g) => ({ datum: date(g.datum), zeit: txt(g.zeit), t: txt(g.t), info: txt(g.info) })),
  // Ablauf nach Tagen und Rückblick: was gut war, was nicht wieder, was im Gepäck fehlte (ein Teil pro Zeile), Regeln nur für diese Reise
  ablauf: rows(d.ablauf).map((x) => ({ datum: date(x.datum), zeit: txt(x.zeit), t: txt(x.t), info: txt(x.info) })), ablaufInfo: txt(d.ablaufInfo),
  gut: txt(d.gut), nicht: txt(d.nicht), fehlte: txt(d.fehlte), regeln: txt(d.regeln),
  links: rows(d.links).map((l) => ({ t: txt(l.t), u: txt(l.u) })),
  punkte: rows(d.punkte).map((q) => (Array.isArray(q) ? { lat: q[0], lng: q[1] } : { lat: q.lat, lng: q.lng })).filter((q) => num(q.lat) !== null && num(q.lng) !== null),
});
// Nur eigene Bildpfade, nie etwas anderes aus dem Repo laden oder löschen
const pics = (x, dir) => (Array.isArray(x) ? x : []).filter((b) => typeof b === 'string' && b.startsWith(dir + '/') && /^\w+\/[\w-]+\.jpg$/.test(b));
const upload = (id, d) => ({ id, name: txt(d.name), notiz: txt(d.notiz), erfasst: date(d.erfasst), bilder: pics(d.bilder, 'eingang') });
const spot = (id, d) => ({
  id, ...Object.fromEntries(['art', 'ort', 'land', 'info', 'notiz', 'quelle', 'quelleUrl', 'maps', 'reise', 'status'].map((k) => [k, txt(d[k])])),
  name: txt(d.name) || tx('Ohne Namen'), erfasst: date(d.erfasst), fav: d.fav === true, ergaenzen: d.ergaenzen === true, pruefen: d.pruefen === true, bilder: pics(d.bilder, 'bilder'), lat: num(d.lat), lng: num(d.lng),
});
const list = (o, f) => Object.entries(obj(o)).filter(([, d]) => d && typeof d === 'object').map(([id, d]) => f(id, d));
// Tipps aus einem geteilten Link sind fremde Daten und laufen durch dieselbe Prüfung
export const guestSpots = (a) => rows(a).map((d, i) => spot('gast-' + i, d));
export function snapshot() {
  const d = current();
  return { ready: !!remote, reisen: list(d.reisen, trip), orte: list(d.orte, spot), eingang: list(d.eingang, upload), chat: txt(d.einstellungen?.projekt?.chat), appChat: txt(d.einstellungen?.app?.chat), immer: always(d), gesichert: date(d.einstellungen?.sicherung?.am) };
}
export const raw = current; // unveränderter Datenbestand, damit eine Sicherung wieder eingespielt werden kann
export const status = () => ({ state, message, lastSync, open: ops.length + waiting, shots: waiting, token: !!token, until: read(K.until, '') });
export const onChange = (f) => subs.add(f);

countShots();
addEventListener('online', sync);
addEventListener('storage', (e) => { // Änderungen aus einem zweiten Fenster übernehmen
  if (e.key === K.token && !e.newValue) location.reload();
  if (e.key === K.ops) { ops = read(K.ops, []); emit(); }
  if (e.key === K.data) { remote = read(K.data, null); emit(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
