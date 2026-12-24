// Teilen-Link: Die ausgewählten Tipps stehen gepackt im Link selbst, hinter dem #. Es gibt keinen Server.
// Hier steht als feste Liste, was mitkommt. Neue Felder der Datendatei werden dadurch nie versehentlich geteilt.
const FELDER = ['name', 'art', 'ort', 'land', 'info', 'lat', 'lng', 'quelleUrl'];
const MAX = 1e6; // entpackt, schützt vor absichtlich aufgeblähten Links

/* ---------- Pläne erkennen ---------- */
const MONAT = 'januar|februar|märz|april|juni|juli|august|september|oktober|november|dezember|january|february|march|june|july|october|december|jan|feb|mär|mar|apr|mai|jun|jul|aug|sept?|okt|oct|nov|dez|dec';
const DATUM = new RegExp(`\\b20[2-4]\\d\\b|\\b\\d{1,2}\\.\\s?\\d{1,2}\\.|\\d\\s*(?:st|nd|rd|th)?\\s*may\\b|\\bmay\\s*\\d|(?<![a-zäöüß])(?:${MONAT})(?![a-zäöüß])`, 'i');
const PLAN = /gebucht|buchung|reserviert|unterkunft|anreise|abreise|check-?(?:in|out)|\bbooked|booking|\bunser|\bwir\b|\buns\b|\bour\b|\bwe\b/i;
const KEINE_NAMEN = new Set(['Personen', 'Person', 'Golden', 'Retriever', 'Hund', 'Leute']);
/** Namen aus „Wer kommt mit?“. Ortsnamen darin („bei Freunden in Rom“) sind keine Mitreisenden. */
export const people = (who, places = []) => {
  const orte = new Set(places.flatMap((p) => p.match(/\p{L}+/gu) || []));
  return [...new Set(who.flatMap((w) => w.match(/\p{Lu}\p{L}{2,}/gu) || []))].filter((n) => !orte.has(n) && !KEINE_NAMEN.has(n));
};
const found = (t, who) => PLAN.test(t) || (t.match(/\p{L}+/gu) || []).some((w) => who.includes(w) || who.includes(w.replace(/s$/, '')));

/** Sätze mit Datum, Buchung oder Mitreisenden weglassen. who: Namen aus people() */
export const clean = (text, who = []) => text.split('\n')
  .map((l) => l.split(/(?<=[^\d\s][.!?])\s+/).filter((s) => !DATUM.test(s) && !found(s, who)).join(' '))
  .filter((l) => l.trim()).join('\n');
/** Verrät der Tipp selbst etwas, zum Beispiel die gebuchte Unterkunft? */
export const tellsPlans = (p, who = []) => DATUM.test(p.name) || found(p.name + ' ' + p.info, who);
/** „Rom Mai 2030“ wird „Rom“ */
export const plainTitle = (t) => t.replace(new RegExp(`\\b20\\d\\d\\b|(?<![a-zäöüß])(?:${MONAT})(?![a-zäöüß])\\.?`, 'gi'), '').replace(/\s+/g, ' ').trim();

/* ---------- Packen ---------- */
const through = (bytes, stream) => new Blob([bytes]).stream().pipeThrough(stream).getReader();
async function collect(reader, max = Infinity) {
  const parts = [];
  for (let n = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
    if ((n += value.length) > max) { reader.cancel(); throw new Error('zu groß'); }
    parts.push(value);
  }
}
const short = (v) => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v || 0);

export async function pack({ titel, orte }) {
  const json = JSON.stringify([1, titel, orte.map((p) => FELDER.map((k) => short(p[k])))]);
  let b = '';
  for (const x of await collect(through(new TextEncoder().encode(json), new CompressionStream('deflate-raw')))) b += String.fromCharCode(x);
  // Das x am Ende zeigt, dass der Link vollständig ist, und schützt ein - oder _ vor Apps, die es abschneiden
  return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + 'x';
}
export async function unpack(code) {
  const m = /^([\w-]+)x$/.exec(code);
  if (!m) throw new Error('unvollständig');
  const bytes = Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const [v, titel, orte] = JSON.parse(new TextDecoder().decode(await collect(through(bytes, new DecompressionStream('deflate-raw')), MAX)));
  if (v !== 1 || typeof titel !== 'string' || !Array.isArray(orte)) throw new Error('unbekannt');
  return {
    titel: titel.slice(0, 80),
    orte: orte.slice(0, 1000).filter(Array.isArray).map((o) => {
      const p = Object.fromEntries(FELDER.map((k, i) => [k, o[i] === 0 && k !== 'lat' && k !== 'lng' ? '' : o[i]]));
      // Fehlt der Kartenpunkt, stehen beide Werte auf 0
      if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180) || (!p.lat && !p.lng)) p.lat = p.lng = null;
      return { ...p, status: 'gemerkt', quelle: p.quelleUrl ? 'Link' : '' };
    }),
  };
}
