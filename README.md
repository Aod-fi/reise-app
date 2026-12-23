# Reise-App

Private Übersicht über Reisen und Tipps als Web-App für iPhone und Laptop. Hier liegt nur der Programmcode. Die Daten liegen in einem privaten Repo und werden erst nach Eingabe eines Zugangsschlüssels geladen.

- App: https://aod-fi.github.io/reise-app/ (in Safari öffnen, „Teilen“, „Zum Home-Bildschirm“)
- `js/app.js`: Ansichten, Karte, Formulare
- Threads öffnen über `claude://code/<session>` direkt die Claude-App ([Anleitung](https://support.claude.com/en/articles/14898120-open-the-claude-mobile-app-with-a-link)), abschaltbar in den Einstellungen
- `js/store.js`: lokaler Speicher und Abgleich mit GitHub
- `sw.js`: Offline-Speicher. Bei jeder Änderung `VERSION` erhöhen, sonst sehen Geräte die alte Fassung.

Der eigene Standort („In meiner Nähe“) bleibt im Arbeitsspeicher und wird weder gespeichert noch verschickt.

Keine Reisedaten, Buchungen oder Schlüssel in dieses Repo schreiben, auch nicht als Beispiel.

Lokal starten: `python3 -m http.server 8000`

Enthalten: D3 (ISC), TopoJSON (ISC), Schrift Overpass (OFL), Länderumrisse aus world-atlas / Natural Earth.
