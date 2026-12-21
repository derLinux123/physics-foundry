# Meilensteine

Gemäß Product Bible §13. Ein Meilenstein beginnt erst, wenn der vorherige abgenommen ist.

| Meilenstein | Status | Abnahme |
|---|---|---|
| M0 – Fundament | ✅ abgenommen | Zeichnen und Pausieren auf mobilem Viewport |
| M1 – Materialwelt | ✅ abgenommen | Freies Zeichnen, Bewegung, reproduzierbare Interaktion |
| M2 – Thermodynamik | ✅ abgenommen | Wärmefluss, reversible Phasenwechsel |
| M3 – Elektrik DC | ✅ umgesetzt, wartet auf Abnahme | prüfbare Serien-/Parallelschaltungen |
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

## M2 – Thermodynamik (umgesetzt)

- Enthalpie je Zelle (Temperatur + latente Wärme auf dem Plateau) und Massenfeld je Zelle (Float64).
- Wärmeleitung zwischen orthogonalen Nachbarn mit paarweisem Leitwert, Begrenzung je Paar (kein Überschwingen, Maximumprinzip getestet), Modellbeschleunigung ×200.
- Weltgrenzen wahlweise adiabat (Standard) oder mit 20 °C Umgebung gekoppelt, separat bilanziert.
- Datengetriebene, beidseitig gespiegelte Phasenwechsel mit latenter Wärme: Eis ↔ Wasser ↔ Dampf, Stein ↔ Lava. Energieerhaltend über Enthalpie-Offsets.
- Verbrennung thermisch: Zündtemperatur + Kontakt zu Oxidationsmittel (Luft), Freisetzung von `chemicalEnergy` bis zur Flammentemperatur, Rest als Abgasverlust protokolliert; Ersticken und Auskühlen löschen.
- Abschrecken von Lava, Löschen von Bränden und Entzünden durch Lava entstehen ohne Sonderregeln aus Wärme (M1-Kontaktregeln entfernt).
- Neues Material Eis. Werkzeuge Heizen/Kühlen (gedrückt halten, ±300 K/s, als externe Energie gebucht); Zünden-Werkzeug entfällt.
- Temperaturansicht mit Legende (Taste T), Glühen heißer Stoffe in der Materialansicht, Inspektor mit Temperatur, Phasenwechsel-Fortschritt, Masse und Stoffwerten.
- Bilanzblatt: Energie (Start + Werkzeuge + Verbrennung + Grenzen, Abweichung), Masse, Zellbestand, Zähler.
- Speicherformat v2 mit Migration von v1.

Offen aus dem M2-Vorschlag: Profiling auf echtem iPhone (👤), ggf. Web Worker.

## M3 – Elektrik DC (umgesetzt)

- Leitermaterialien Kupfer und Metall (Tag `conductor`), Isolierstoff; zusammenhängende Leiterzellen bilden je einen Netzknoten.
- Datengetriebener Bauteilkatalog (`src/content/components`): Netzteil (ideal, mit Strombegrenzung), Batterie (Leerlaufspannung, Innenwiderstand, Kapazität), Widerstand, Lampe, Heizelement, Schalter, Sicherung, Voltmeter, Amperemeter, Masse. Bauteile belegen Rasterzellen (Gehäuse) und haben Ports an den Enden; Drehen in 90°-Schritten.
- Netzaufbau nur nach Topologieänderung; Modifizierte Knotenanalyse je Netzinsel und Tick; Warnstatus statt Werten bei singulären Systemen (kurzgeschlossene ideale Quelle, parallele ideale Quellen).
- Verlustwärme I²R geht als Energie in die Gehäusezellen und weiter über das Wärmefeld; Bauteile werden bei Übertemperatur dauerhaft offen. Batterieladung ist Teil der Energiebilanz, Netzteilenergie wird als extern gebucht.
- Werkzeug „Bauteil“ mit Vorschau und Port-Markierungen, Inspektor mit Messwerten, Parametern, Schalten, Rücksetzen, Entfernen; Elektrikansicht (Potential gegen Masse); Bilanzblatt mit elektrischen Leistungen.
- Speicherformat v3 mit Bauteilen; v1/v2 werden weiter gelesen.

## Nächster Meilenstein: M4 – Mechanik (Vorschlag)

1. Wellennetz: Wellen-/Achsbauteile mit Trägheitsmoment, Drehzahl, Reibung; gekoppelte Wellen als ein Knoten.
2. DC-Motor und DC-Generator als gemeinsames Maschinenmodell (Quellenspannung ∝ Drehzahl, Drehmoment ∝ Strom, Innenwiderstand) – koppelt Elektrik und Mechanik in der Energiebilanz.
3. Antrieb (z. B. Handkurbel/externer Antrieb mit begrenzter Leistung), Bremse/Last, Schwungrad.
4. Mechanik-Messansicht (Drehzahl, Drehmoment, Richtung).
5. Tests T09 (Last erhöht Gegenmoment) und T10 (Motor-Generator-Schleife ohne Netto-Energiegewinn).
