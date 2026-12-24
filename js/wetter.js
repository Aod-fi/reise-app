// Vorhersage von Open-Meteo, ohne Schlüssel. Abgefragt wird der Ort der Reise auf etwa einen Kilometer genau, nie der eigene Standort.
const HOUR = 36e5;
let key = '', at = 0, days = null, busy = false;

const kind = (c) => (c === 0 ? 'Sonne' : c <= 2 ? 'Heiter' : c === 3 ? 'Wolken' : c <= 48 ? 'Nebel' : c >= 95 ? 'Gewitter' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'Schnee' : 'Regen');

/** Gibt sofort zurück, was da ist, und ruft done(), sobald Neues geladen wurde. */
export function weather(lat, lng, done) {
  const k = lat.toFixed(2) + ',' + lng.toFixed(2);
  if (k !== key) { key = k; at = 0; days = null; busy = false; }
  if (!busy && Date.now() - at > HOUR) {
    busy = true;
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lng.toFixed(2)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=16`, { signal: AbortSignal.timeout(15000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then(({ daily: d }) => {
        if (k !== key) return;
        days = d.time.map((t, i) => ({ t: String(t), kind: kind(d.weather_code[i]), max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]), rain: Math.round(d.precipitation_probability_max[i]) }))
          .filter((x) => Number.isFinite(x.max) && Number.isFinite(x.min));
        at = Date.now(); busy = false; done();
      })
      .catch(() => { if (k === key) { at = Date.now() - HOUR + 5 * 6e4; busy = false; } }); // in fünf Minuten wieder
  }
  // Nach einem halben Tag ohne Netz lieber nichts als Veraltetes zeigen
  return Date.now() - at < 12 * HOUR ? days : null;
}
