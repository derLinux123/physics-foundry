# Meilensteine

Gemäß Product Bible §13. Ein Meilenstein beginnt erst, wenn der vorherige abgenommen ist.

| Meilenstein | Status | Abnahme |
|---|---|---|
| M0 – Fundament | ✅ umgesetzt, wartet auf Abnahme | Zeichnen und Pausieren auf mobilem Viewport |
| M1 – Materialwelt | ✅ umgesetzt, wartet auf Abnahme | Freies Zeichnen, Bewegung, reproduzierbare Interaktion |
| M2 – Thermodynamik | ⏳ offen | Wärmefluss, reversible Phasenwechsel |
| M3 – Elektrik DC | ⏳ offen | prüfbare Serien-/Parallelschaltungen |
| M4 – Mechanik | ⏳ offen | Laständerung wirkt auf Antrieb, Energie bilanziert |
| M5 – Fluidnetz | ⏳ offen | Druckverlust, Flussrichtung, geschlossene Netze |
| M6 – Integrierte Anlagen | ⏳ offen | eigenes Modellkraftwerk baubar |
| M7 – Automation | ⏳ offen | Regelkreise reagieren auf berechnete Zustände |
| M8 – Ausbau | ⏳ offen | neue Komponenten fügen sich in bestehende Gesetze |
| M9 – Polish | ⏳ offen | Langzeittest, iPhone-Test, Offline-Start |

## M0 – Fundament (umgesetzt)

- Vite 8, TypeScript 5.9 strict, Vitest, Playwright
- PWA: Manifest, eigene Icons, versionierter Service Worker, Offline-Start (im Chromium-Test geprüft)
- Zellraster mit Typed Arrays, Kamera mit Pan/Zoom, Canvas-2D-Renderer
- Pointer-Eingabe für Touch und Maus, Zwei-Finger-Geste, Safe Areas, dynamische Viewporthöhe, Hoch-/Querformat
- Fester Zeitschritt, Pause, Einzelschritt, Geschwindigkeit, getrennte FPS/TPS-Anzeige

## M1 – Materialwelt (umgesetzt)

- Datengetriebene Materialregistry (13 Stoffe) und Reaktionsregeln
- Bewegung: Granulat, Flüssigkeit, Gas mit Dichteverhalten, geschlossene Ränder
- Qualitative Reaktionen: Abschrecken von Lava, Löschen, Brennen/Abbrand
- Werkzeuge: Pinsel, Radierer, Linie, Rechteck, Kreis, Füllen, Zünden, Pipette/Inspektor, Hand
- Undo/Redo (30 Schritte), Leeren, neue Welt mit Größe und Seed
- Materialbilanz mit Anzeige
- Speichern: versioniertes Format, IndexedDB (mehrere Welten, Autosave), Export/Import mit Validierung (Grundlage laut §13: „Save/Load gehört zu M1/M2“)

Offen aus §3.2 (bewusst verschoben): Auswahl/Kopieren/Einfügen/Drehen/Spiegeln, Raster-Einrasten, Port-Markierungen – sinnvoll erst mit Bauteilen.

## Nächster Meilenstein: M2 – Thermodynamik (Vorschlag)

1. Enthalpiebasiertes Wärmefeld auf dem Raster, begrenzter Transfer je Schritt (kein Überschwingen), Umgebung als definierte Senke.
2. Eis/Wasser/Dampf mit latenter Wärme (Phasenanteil), Lava erstarrt bei Abkühlung.
3. Reaktionen an Wärme koppeln (Verbrennung setzt `chemicalEnergy` frei, Löschen verbraucht Verdampfungswärme).
4. Heiz-/Kühlwerkzeug als bilanzierter externer Eingriff.
5. Temperatur-Messansicht und Inspektorwerte; Energiebilanz (T03, T04, T19).
6. Profiling auf echtem iPhone; ggf. Simulation in Web Worker.
