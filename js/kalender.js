// Termine und Fristen als Kalenderdatei (iCalendar, RFC 5545). Uhrzeiten stehen ohne Zeitzone darin und gelten damit am Ort, an dem man gerade ist.
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const plain = (d) => d.replace(/-/g, '');
const next = (d) => { const [y, m, t] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, t + 1)).toISOString().slice(0, 10); };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0).toString(36); };
// Zeilen dürfen höchstens 75 Bytes lang sein
function fold(line) {
  const out = ['']; let n = 0;
  for (const c of line) {
    const b = new TextEncoder().encode(c).length;
    if (n + b > 74) { out.push(' '); n = 1; }
    out[out.length - 1] += c; n += b;
  }
  return out.join('\r\n');
}
const alarm = (when, text) => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(text), 'TRIGGER:' + when, 'END:VALARM'];

/** items: { id, titel, info, von, bis, zeit, erinnern } */
export function ics(items) {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Reise-App//DE', 'CALSCALE:GREGORIAN', ...items.flatMap((x) => {
    const timed = /^([01]\d|2[0-3]):[0-5]\d$/.test(x.zeit || '');
    return ['BEGIN:VEVENT', `UID:${hash(x.id)}-${hash(x.id + '#')}@reise-app`, 'DTSTAMP:' + stamp,
      ...(timed ? [`DTSTART:${plain(x.von)}T${x.zeit.replace(':', '')}00`, 'DURATION:PT1H']
        : ['DTSTART;VALUE=DATE:' + plain(x.von), 'DTEND;VALUE=DATE:' + plain(next(x.bis || x.von)), 'TRANSP:TRANSPARENT']),
      'SUMMARY:' + esc(x.titel), ...(x.info ? ['DESCRIPTION:' + esc(x.info)] : []),
      // Mit Uhrzeit: einen Tag und drei Stunden vorher. Ganztägig: am Vortag um 9 Uhr.
      ...(!x.erinnern ? [] : timed ? [...alarm('-P1D', x.titel), ...alarm('-PT3H', x.titel)] : alarm('-PT15H', x.titel)),
      'END:VEVENT'];
  }), 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
