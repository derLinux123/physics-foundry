# Changelog

## [0.2.0] – 2026-12-21 – M2 Thermodynamik (zur Abnahme)

### Hinzugefügt
- Wärmefeld: Enthalpie und Masse je Zelle, Wärmeleitung mit Überschwingschutz, adiabate oder offene Weltgrenzen.
- Phasenwechsel mit latenter Wärme: Eis ↔ Wasser ↔ Dampf, Stein ↔ Lava. Neues Material Eis.
- Thermische Verbrennung mit Zündtemperatur, Oxidationsmittel, Flammentemperatur und Abgasverlust.
- Werkzeuge Heizen und Kühlen (externe Energie), Temperaturansicht mit Legende, Glühen heißer Stoffe.
- Inspektor: Temperatur, Phasenwechsel-Fortschritt, Masse, Stoffwerte.
- Energie- und Massenbilanz im Bilanzblatt.
- Speicherformat v2 (Temperatur, latente Wärme, Masse, Einstellungen, Energiebilanz) mit v1-Migration.

### Geändert
- Abschrecken, Löschen und Entzünden sind keine Kontaktregeln mehr, sondern folgen aus Wärme.
- Werkzeug „Zünden“ ersetzt durch „Heizen“; Spalte „Reaktionen“ heißt „Umwandlung“.


## [0.1.0] – 2026-12-20 – M0 + M1 (zur Abnahme)

### Hinzugefügt
- Projektgrundlage: Vite, TypeScript strict, Vitest, Playwright, Dokumentation (AGENTS.md, Architektur, Regeln, Modellgrenzen, Katalog, Meilensteine, Testmatrix).
- PWA: Manifest, eigene Icons, versionierter Service Worker mit Offline-Start.
- Simulationskern ohne DOM: Typed-Array-Raster, fester Zeitschritt, deterministischer RNG, Befehlswarteschlange für externe Eingriffe.
- 13 Materialien (Luft, Sand, Erde, Asche, Wasser, Öl, Lava, Dampf, Rauch, Stein, Holz, Glas, Metall) mit datengetriebener Registry.
- Bewegung nach Phase und Dichte, geschlossene Ränder, leckdichte Diagonalen.
- Qualitative Kontaktreaktionen und Brennen als Zellzustand.
- Materialbilanz (Start + Werkzeuge + Reaktionen) mit Anzeige.
- Touch-/Maus-Bedienung, Pinch-Zoom, Werkzeuge, Palette nach Kategorien, Inspektor, Undo/Redo.
- Speichern/Laden (IndexedDB, Autosave), Export/Import mit Validierung.
- Eigener Bestätigungsdialog statt nativer `confirm()`-Dialoge (funktioniert auch in eingebetteten Ansichten).

### Bekannte Einschränkungen
- Siehe `docs/MODEL_LIMITATIONS.md` (u. a. keine Wärme/Energie, Reaktionen qualitativ).
- Nicht auf echtem iPhone/iPad/Safari geprüft.
