// Straßenkarte von OpenStreetMap unter den Punkten. Geladen wird nur, was gerade zu sehen ist
// (https://operations.osmfoundation.org/policies/tiles/). Fehlt das Netz, bleibt der Länderumriss stehen.
const URL_ = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', AB = 6, MAX = 19, KEEP = 250;
const tiles = new Map();

function get(z, x, y, load, redraw) {
  const k = `${z}/${x}/${y}`;
  let t = tiles.get(k);
  if (t) { tiles.delete(k); tiles.set(k, t); } // zuletzt gebrauchte bleiben am längsten
  else if (load) {
    t = new Image();
    t.referrerPolicy = 'origin'; // OpenStreetMap verlangt die Adresse der App, mehr wird nicht verraten
    t.onload = redraw;
    t.onerror = () => setTimeout(() => tiles.delete(k), 15000); // später noch einmal versuchen
    t.src = URL_.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    tiles.set(k, t);
    if (tiles.size > KEEP) tiles.delete(tiles.keys().next().value);
  }
  return t?.complete && t.naturalWidth ? t : null;
}

/** Zeichnet die Kacheln. world: Breite der ganzen Welt in Punkten, cx/cy: Lage von 0°/0°, load: neue Kacheln holen? */
export function drawStreets(ctx, W, H, world, cx, cy, load, redraw) {
  const zoom = Math.log2(world / 256);
  if (zoom < AB) return false;
  const z = Math.min(MAX, Math.ceil(zoom - 0.3)), n = 2 ** z, s = world / n, x0 = cx - world / 2, y0 = cy - world / 2;
  for (let y = Math.max(0, Math.floor(-y0 / s)); y < n && y0 + y * s < H; y++) {
    for (let x = Math.floor(-x0 / s); x0 + x * s < W; x++) {
      const tx = ((x % n) + n) % n, px = x0 + x * s, py = y0 + y * s;
      let t = get(z, tx, y, load, redraw), d = 0;
      // Bis die Kachel da ist, den passenden Ausschnitt einer gröberen zeigen
      while (!t && ++d <= 5 && z - d >= 0) t = get(z - d, tx >> d, y >> d, false);
      if (!t) continue;
      const p = 256 / 2 ** d;
      ctx.drawImage(t, (tx % 2 ** d) * p, (y % 2 ** d) * p, p, p, px, py, s + 0.5, s + 0.5);
    }
  }
  return true;
}
