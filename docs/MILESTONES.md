# Meilensteine

Gemäß Product Bible §13. Ein Meilenstein beginnt erst, wenn der vorherige abgenommen ist.

| Meilenstein | Status | Abnahme |
|---|---|---|
| M0 – Fundament | ✅ abgenommen | Zeichnen und Pausieren auf mobilem Viewport |
| M1 – Materialwelt | ✅ abgenommen | Freies Zeichnen, Bewegung, reproduzierbare Interaktion |
| M2 – Thermodynamik | ✅ abgenommen | Wärmefluss, reversible Phasenwechsel |
| M3 – Elektrik DC | ✅ abgenommen | prüfbare Serien-/Parallelschaltungen |
| M3.1 – Bauen und Lesbarkeit | ✅ abgenommen (mit Oberflächenkühlung 0.3.2) | Stromkreise auf dem Handy sauber bauen und lesen |
| M4 – Mechanik | ✅ abgenommen | Laständerung wirkt auf Antrieb, Energie bilanziert |
| M5 – Fluidnetz (mit Technik-Ebenen) | ✅ abgenommen | Druckverlust, Flussrichtung, geschlossene Netze |
| M6 – Integrierte Anlagen | ✅ abgenommen | eigenes Modellkraftwerk baubar |
| M7 – Automation | ✅ abgenommen | Regelkreise reagieren auf berechnete Zustände |
| M8 – Ausbau | 🔎 Teil 1 (Stoffe) ✅, Teil 2 (Sonne, Wind, Wasser) wartet auf Abnahme, Teil 3 offen | neue Komponenten fügen sich in bestehende Gesetze |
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

## M3.1 – Bauen und Lesbarkeit (umgesetzt)

Zwischenrunde nach Nutzerrückmeldung zu M3 („Pixelbrei“, Bauteile kaum unterscheidbar, Inspektor verdeckt die Welt). Physik unverändert; dieselbe Bedienung dient später Wellen (M4) und Rohren (M5).

1. **Draht-Werkzeug:** Ziehen erzeugt eine rechtwinklige Leitung, genau 1 Zelle breit (L-Führung, Knick nach Portachse bzw. Zugrichtung, weicht automatisch auf die andere Knickrichtung aus, wenn ein Bauteil im Weg ist). Enden rasten an Bauteilanschlüssen und vorhandenen Leitungen ein; Vorschau mit grün/orange markierten Enden. Modus „Entfernen“ löscht ein Segment bis zur nächsten Abzweigung (Befehl `erase-segment`). Material: gewählter Leiter, sonst Kupfer.
2. **Lesbarkeit:** eigene Schaltzeichen-Piktogramme je Bauteil (Canvas und Palette aus denselben Pfaddaten, `src/render/symbols.ts`), Schalterstellung und ausgelöste Sicherung sichtbar, Lampe leuchtet, Heizwendel glüht. Leiter werden ab 5 px/Zelle als saubere Linien mit Abzweigpunkten gezeichnet. Elektrikansicht: laufende Punkte für Ströme in Bauteilen und – wo eindeutig bestimmbar – in Leitungen (Knotenregel, `engine/electric/wires.ts`).
3. **Arbeitsmaßstab:** Wahl von Draht oder Bauteil zoomt bei Bedarf auf 14 px/Zelle; der Knopf oben rechts wechselt Übersicht ↔ Arbeitsansicht.
4. **Bauteile bearbeiten:** Bauteil mit dem Bauteil-Werkzeug ziehen verschiebt es, „Drehen“ im Inspektor (oder R) dreht es an Ort und Stelle. Angeschlossene Leitungen werden rechtwinklig nachgezogen (Befehl `move-component`); das Gehäuse nimmt seine Temperatur mit.
5. **Inspektor:** auf Telefonen ein Blatt zwischen Welt und Werkzeugleiste – die Welt wird kleiner statt verdeckt, das geöffnete Bauteil bleibt sichtbar. Auf breiten Bildschirmen schwebend wie bisher.

## M4 – Mechanik (umgesetzt)

1. **Wellen:** Material „Welle“, gezogen mit dem Werkzeug „Verbinden“ (früher „Draht“). Beginnt der Zug an einem eckigen Anschluss, entsteht eine Welle, an einem runden eine Leitung.
2. **Bauteile:** Motor, Generator, Antrieb, Schwungrad, Getriebe, Kupplung, Bremse, Lager, Arbeitslast. Motor und Generator sind dasselbe Maschinenmodell mit anderen Vorgabewerten.
3. **Kopplung:** Elektrik und Wellen in einem Gleichungssystem; Last wirkt im selben Tick zurück. Alle Verluste werden Wärme, Drehenergie steht in der Bilanz.
4. **Anzeige:** Mechanikansicht mit Drehzahlen, drehende Wellen in Zeitlupe, Inspektor mit Drehzahl, Moment, Leistung.
5. **Abnahme:** T09 und T10 automatisiert. Turbinen und Wasserräder (Bible §7.1) folgen mit Fluidnetz und Kopplung (M5/M6).

## M5 – Fluidnetz und Technik-Ebenen (umgesetzt)

Die Ebenen kamen auf Nutzerwunsch dazu: Leitungen ersetzten bisher die Pixel, durch die sie liefen.

1. **Ebenen:** Vorn das Material, dahinter Elektrik sowie Wellen und Rohre; Bauteile belegen beide Technik-Ebenen. Kein Umschalten nötig: Jedes Material kennt seine Ebene.
2. **Erkennbarkeit:** Technik schimmert durch Flüssigkeiten, schwach durch feste Stoffe, beim Bauen deutlich. Anschlüsse und Messwerte liegen immer oben.
3. **Rohre:** Jede Rohrzelle enthält genau ein Stoffpaket; Phasenwechsel im Rohr folgen den normalen Wärmeregeln (gefrorenes Wasser verstopft).
4. **Bauteile:** Pumpe, Ventil, Rückschlagventil, Überdruckventil, Druckbehälter, Druck-/Durchflussmesser.
5. **Abnahme:** T11 und T12 automatisiert, dazu geschlossener Kreislauf, Druckverlust, Flussrichtung und 25 Zufallsnetze mit geschlossener Bilanz.

Nachtrag 0.5.1 auf Nutzerwunsch: Palette mit Reitern statt Scrollen, Hand öffnet Technik.

## M6 – Integrierte Anlagen (abgenommen)

1. **Räume:** Jeder dicht umschlossene Raum hat einen gemeinsamen Gasdruck; der Siedepunkt folgt dem Druck.
2. **Turbine:** Dampf, Wasser oder Luft unter Druck treibt eine Welle.
3. **Wärmetauscher:** zwei getrennte Kreise; damit kondensiert Dampf und der Kreislauf lässt sich schließen.
4. **Sicherheit:** Warnung ab 10 bar Überdruck, Überdruckventile begrenzen den Kesseldruck. Kessel platzen nicht.
5. **Abnahme:** T13 und T14 automatisiert. Gemessen: 1,5 kW Heizleistung ergeben im Kreislauf rund 45 W an der Lampe.

Offen: Weitere Stoffe mit eigener Funktion (z. B. Brennstoffe, Metalle mit Schmelzpunkt, weitere Flüssigkeiten und Gase) auf Nutzerwunsch in M8.

## M7 – Automation (abgenommen)

1. **Signale:** Sensoren, Schwellwertschalter, Regler, Verknüpfung, Speicher, Zeitglied, Zähler und Handsignal; Verbindung direkt von Bauteil zu Bauteil.
2. **Regelkreise** arbeiten nur mit berechneten Zuständen. Ohne gültiges Signal schaltet das gesteuerte Bauteil ab.
3. **Aufzeichnung:** Diagramm und CSV für bis zu 6 Messwerte.
4. **Auf Nutzerwunsch dazu:** Kühler mit Lüfter, Klartext-Hinweise im Inspektor, Dampfmenge in g/s.
5. **Abnahme:** T15 automatisiert. Ein geregelter Kreislauf (3 kW Heizung, Kühler, kleines Becken) läuft 8500 Ticks ohne Eingriff: Füllstand 6,3–9,2 cm, höchstens 3,0 bar, im Mittel 76 W an der Lampe.

## M8 – Ausbau

### Teil 1: Stoffe (abgenommen)

Auf Nutzerwunsch vorgezogen, damit sich mehr als Dampfkraftwerke bauen lässt.

1. **Brennstoffe:** Kohle, Brenngas, Wasserstoff, Alkohol (es brennt der Dampf); Sauerstoff als starkes Oxidationsmittel.
2. **Metalle:** Eisen, Aluminium und Blei schmelzen und lassen sich gießen. Eisen schmilzt über Kohle nur mit Sauerstoff; das folgt allein aus den Flammentemperaturen.
3. **Kältemittel:** eigene Siedekurve je Stoff, Verdichtungsarbeit in der Pumpe. Gemessen: Kammer im Mittel −14 °C bei 67 W Verdichterleistung und 238 W Abwärme.
4. **Abzug:** Rauch und Abgas verlassen die Welt am oberen Rand (abschaltbar, bilanziert).
5. **Tests:** `tests/integration/substances.test.ts`.

### Teil 2: Sonne, Wind, Wasser (umgesetzt, wartet auf Abnahme)

1. **Solarzelle:** Kennlinie mit Kurzschlussstrom und Leerlaufspannung, Licht von oben, Schatten aus dem Raster, Tag und Nacht.
2. **Windrad:** Leistung mit der dritten Potenz des Windes, Windschatten, Luftbremse bei Flaute.
3. **Wasserrad:** nutzt nur das Gewicht tatsächlich fallender Zellen; Drehsinn folgt der Seite. Dazu Kleingenerator und Leuchtdiode.
4. **Diode:** sperrt Rückstrom.
5. **Kühlkreis zugänglicher** (Rückmeldung zu Teil 1): Verdichter, Expansionsventil, Anleitung. Gemessen mit Standardwerten: Wasserbecken an der Kammer fällt von 20 °C auf 6 bis 10 °C.
6. **Tests:** `tests/integration/nature.test.ts`, `tests/e2e/nature.spec.ts`.

### Teil 3: Elektronik, Speicher, erweiterte Mechanik (offen, laut Bible)

Vorgemerkt auf Nutzerwunsch: Beim Kühler Lüfterleistung und Kühlleistung koppeln. Mehr Lüfterleistung kühlt stärker, mit abnehmendem Nutzen; mit den Startwerten bleibt das Verhalten wie bisher. Heute ist die Lüfterleistung nur Stromverbrauch.
