# Changelog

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
