# Reise-App

Private Übersicht über Reisen und Tipps als Web-App für iPhone und Laptop. Hier liegt nur der Programmcode. Die Daten liegen in einem privaten Repo und werden erst nach Eingabe eines Zugangsschlüssels geladen.

- App: https://aod-fi.github.io/reise-app/ (in Safari öffnen, „Teilen“, „Zum Home-Bildschirm“)
- `js/app.js`: Ansichten, Karte, Formulare
- Threads öffnen über `claude://code/<session>` direkt die Claude-App ([Anleitung](https://support.claude.com/en/articles/14898120-open-the-claude-mobile-app-with-a-link)), abschaltbar in den Einstellungen
- „Diese App verbessern“ führt in den Thread aus `einstellungen.app.chat` der Datendatei. Die Adresse nie hier eintragen.
- `js/sprache.js`: Texte auf Englisch. Jeder sichtbare Text steht im Programm als `tx('Deutsch')` und braucht dort eine Übersetzung.
- `js/info.js`: Anleitung hinter dem Info-Button, auf Deutsch und Englisch
- `js/teilen.js`: Teilen-Link. Die Tipps stehen im Link hinter dem `#`, ohne Server. `FELDER` legt fest, was mitkommt: nie Zeiträume, Buchungen, Notizen oder Reisen.
- `js/strassen.js`: Kacheln von OpenStreetMap, ab Zoomstufe 6, nur der sichtbare Ausschnitt
- `js/wetter.js`: Vorhersage von Open-Meteo für den Reiseort
- `js/kalender.js`: Kalenderdatei mit den ausgewählten Terminen
- Packliste: „Immer dabei“ steht einmal in `einstellungen.packen.immer` der Datendatei und erscheint auf jeder kommenden eigenen Reise. An der Reise steht nur, was abweicht.
- Reise: `ablauf` und `ablaufInfo` füllen den Teil „Ablauf“. `gut`, `nicht`, `fehlte` sind der Rückblick und erscheinen bei der nächsten Reise ins selbe Land unter „Aus früheren Reisen“, `regeln` bleiben bei der eigenen Reise.
- `js/store.js`: lokaler Speicher und Abgleich mit GitHub
- `sw.js`: Offline-Speicher. Bei jeder Änderung `VERSION` erhöhen, sonst sehen Geräte die alte Fassung.

Der eigene Standort („In meiner Nähe“) bleibt im Arbeitsspeicher und wird weder gespeichert noch verschickt.

Keine Reisedaten, Buchungen oder Schlüssel in dieses Repo schreiben, auch nicht als Beispiel.

Lokal starten: `python3 -m http.server 8000`

Enthalten: D3 (ISC), TopoJSON (ISC), Schrift Overpass (OFL), Länderumrisse aus world-atlas / Natural Earth.
