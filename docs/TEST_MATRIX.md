# Testmatrix

Abnahmetests der Bible §14 und weitere Kerntests. Status: ✅ automatisiert und grün · 🟡 teilweise · ⏳ späterer Meilenstein · 👤 manuell auf echter Hardware nötig.

## Bible-Abnahmetests

| ID | Test | Meilenstein | Status | Umsetzung |
|---|---|---|---|---|
| T01 | Sand über stabilem Untergrund | M1 | ✅ | `tests/integration/movement.test.ts` (Haufen, kein Durchdringen, diagonale Wand dicht) |
| T02 | Wasser/Öl im Dichtefeld | M1 | ✅ | `movement.test.ts` (Schichtung aus invertierter Startlage) |
| T03 | Wärmeaustausch zweier Körper | M2 | ✅ | `tests/integration/thermal.test.ts` (Netto-Fluss warm→kalt, kein Überschwingen, Energie erhalten; Maximumprinzip) |
| T04 | Eis mit Wärmezufuhr | M2 | ✅ | `thermal.test.ts` (erst sensible, dann latente Wärme; Masse erhalten; Eis in warmem Wasser) |
| T05 | 12-V-Quelle an 6 Ω | M3 | ✅ | `tests/integration/electric.test.ts` (2 A, 24 W ideal; Batterie mit Innenwiderstand) |
| T06 | Zwei 6 Ω in Reihe | M3 | ✅ | `electric.test.ts` (1 A, je 6 W) |
| T07 | Zwei 6 Ω parallel | M3 | ✅ | `electric.test.ts` (4 A, 48 W) |
| T08 | Unterbrochener Stromkreis | M3 | ✅ | `electric.test.ts` (offener Schalter: 0 A, Spannung am Schalter; Potentiale nur mit Masse) |
| T09 | Angetriebener Generator, Last wird erhöht | M4 | ✅ | `tests/integration/mechanics.test.ts` (Gegenmoment steigt; Antrieb an der Momentgrenze verliert Drehzahl und Spannung) |
| T10 | Motor-Generator-Schleife ohne externe Energie | M4 | ✅ | `mechanics.test.ts` (Rotationsenergie fällt in jedem Tick bis zum Stillstand) |
| T11 | Pumpe gegen verschlossenen Auslass | M5 | ✅ | `fluid.test.ts` (Höchstdruck, kein Durchfluss, Leistung wird Wärme) |
| T12 | Zwei Volumen über Widerstand | M5 | ✅ | `fluid.test.ts` (Becken gleichen sich aus, Drosselventil, Bestand unverändert) |
| T13 | Gekoppelte Dampf-/Turbinen-/Generatoranlage | M6 | ✅ | `tests/integration/plant.test.ts` (geschlossener Kreislauf Kessel → Turbine → Wärmetauscher → Pumpe, Lampe leuchtet, Wassermenge konstant, Energie und Masse bilanziert) |
| T14 | Wärmequelle abschalten | M6 | ✅ | `plant.test.ts` (läuft aus gespeichertem Dampf weiter und kommt zum Stillstand) |
| T15 | Hystereseregelung | M7 | ✅ | `tests/integration/signal.test.ts` (Temperatur, Druck, Füllstand), `tests/integration/automation.test.ts` (geregelter Kreislauf) |
| T16 | Speichern, Laden, weiterrechnen | M1 | ✅ | `tests/integration/determinism.test.ts` (bitgleich zu ununterbrochenem Lauf); mit Bauteilen in `electric.test.ts` |
| T17 | iPhone Hoch-/Querformat | M0 | 🟡 ✅ emuliert, 👤 echtes Gerät offen | `tests/e2e/layout.spec.ts` (402×874, 874×402, 360×640, iPad, Desktop) |
| T18 | Zwei-Finger-Geste | M0 | 🟡 ✅ emuliert (CDP-Touch), 👤 echtes Gerät offen | `tests/e2e/gesture.spec.ts` |
| T19 | Geschlossene Bilanz | M1–M3 | ✅ Bestand, Masse und Energie (inkl. Batterien, Netzteile, Joulewärme) | `tests/conservation/balance.test.ts` (jeden Tick: Bestand exakt 0, Masse und Energie relativ < 1e-9, mit Verbrennung, Phasenwechseln, offenem Rand, Heizen/Kühlen, Undo) |
| T20 | Offline-Start | M0 | 🟡 ✅ Chromium, 👤 iOS-Home-Bildschirm offen | `tests/e2e/offline.spec.ts` |

## Weitere Tests

| Bereich | Datei | Inhalt |
|---|---|---|
| RNG | `tests/unit/rng.test.ts` | Determinismus, Zustandsrundreise, Wertebereich, Nullzustand abgelehnt |
| Registry | `tests/unit/registry.test.ts` | Katalog valide, Fehlerfälle (Duplikat, Luft nicht ID 0, NaN, ungültige Produkte/Regeln), Enthalpie stetig über Phasenwechsel, Übergänge gespiegelt, Verbrennung braucht chemische Energie |
| Formen | `tests/unit/shapes.test.ts` | Scheibe, Linie lückenlos, Rechteck, Kreis, Flutfüllung begrenzt |
| Speichern | `tests/unit/serialization.test.ts` | Rundreise (v2, Energie gleich), zukünftige Version, kaputtes JSON, falsche Größen, unbekannte Materialien, NaN/negative Masse, ungültige Bilanz, Migration v1→v2, Einstellungen |
| Eingriffe | `tests/unit/serialization.test.ts` | Undo/Redo, Revert, Leeren/Füllen/Radieren gebucht, Eingriffe außerhalb ignoriert |
| Bewegung | `tests/integration/movement.test.ts` | Feststoffe ortsfest, Erde steiler als Sand, Sand sinkt in Wasser, Wasser verteilt sich, Dampf steigt, Ränder geschlossen |
| Kühlung | `tests/integration/cooling.test.ts` | Stein kühlt Richtung 20 °C mit Bilanz, Gase ohne Oberflächenverlust, Lampe/Schalter pendeln sich ein (ohne Kühlung weiter steigend), Kabel leitet Wärme < 10 % von Kupfer, Einstellung gespeichert und Altstände laden mit Kühlung |
| Thermik | `tests/integration/thermal.test.ts` | Wasser↔Dampf reversibel, kein Flackern am Siedepunkt, Lava↔Stein, Kondensation am kalten Rand, adiabat vs. offen, Kühl-Untergrenze |
| Verbrennung | `tests/integration/reactions.test.ts` | Lava in Wasser erstarrt (ohne Sonderregel), Holz zündet über Zündtemperatur und brennt ab, keine Selbstentzündung bei Raumtemperatur, kein Brand ohne Luft, Flammentemperatur begrenzt, Wasser erstickt/kühlt, Lava zündet über Wärmeleitung, brennendes Öl fließt |
| Determinismus | `tests/integration/determinism.test.ts` | gleicher Seed → bitgleich; anderer Seed → anders |
| E2E | `tests/e2e/interaction.spec.ts` | Malen, Pause hält Ticks an, Einzelschritt = +1 Tick, Radieren, Undo, Materialwechsel, Laufen mit Bilanz 0, neue Welt, Speichern/Laden |
| Elektrik | `tests/integration/electric.test.ts` | Amperemeter/Voltmeter, Kurzschluss idealer Quelle und parallele Quellen → Warnung ohne Energie, Strombegrenzung, Batterie-Kurzschluss endlich, Sicherung löst aus und wird zurückgesetzt, Batterie leer ohne negative Ladung, Heizelement erwärmt Wasser, Übertemperatur öffnet Kreis, Topologieänderungen, Ports Stoß an Stoß, Malen/Radieren/Undo, Platzieren abgelehnt |
| Elektrik-Einheiten | `tests/unit/electric.test.ts` | Löser regulär/singulär/schlecht konditioniert, Bauteilkatalog, Leiter-Validierung, Speicherformat v3 (Rundreise, ungültige Bauteile, v2 ohne Bauteile) |
| Leitungen/Bearbeiten | `tests/integration/wires.test.ts` | L-Führung, Segment endet an Abzweigung, Leitungsströme aus Knotenregel (Reihenkreis, Masse als Einspeisung), Masche → unbestimmt (NaN), Verschieben mit Nachziehen (Bilanz, Temperatur, Ladung, Undo), Drehen an Ort, Ziel belegt/außerhalb abgelehnt |
| E2E Elektrik | `tests/e2e/electric.spec.ts` | Kreis mit Draht-Werkzeug bauen (Einrasten, 1 Zelle breit, Ausweichen um Bauteile), automatische Arbeitsansicht, Schalter per Antippen/Inspektor, Inspektor verdeckt Bauteil nicht, Leitungsstrom, Drehen, Verschieben durch Ziehen, Segment entfernen + Undo, Bilanz nach Laufen, Elektrikansicht |
| Mechanik | `tests/integration/mechanics.test.ts` | Motorhochlauf, Umpolen, Last, Blockade mit Überhitzung, Leerlaufspannung, Schwungrad/Bremse, Getriebe beide Richtungen, parallele und widersprüchliche Getriebe, Kupplung, Port-Arten getrennt, Drehimpuls beim Verbinden, Undo/Verschieben/Leeren, 25 zufällige Maschinenketten (endlich, passiv, bilanziert), Speichern bitgleich |
| Fluidnetz | `tests/integration/fluid.test.ts` | dünn besetzter Löser gegen Zufallsnetze, Steigrohr, freier Auslauf ohne Aufstauen, versperrte und gefrorene Rohre, Pumpe über Drehzahl, defekte Pumpe, Hydromotor, geschlossener Kreislauf, Rückschlag- und Überdruckventil, Druckbehälter (Füllen, Halten, Abgeben, Entfernen, Undo), ruhende Säule = ρ·g·h, Speichern bitgleich, 25 Zufallsnetze bilanziert |
| Räume | `tests/integration/rooms.test.ts` | Raumsuche gegen Flutfüllung (60 Zufallswelten), Siedekurve, Kessel zu/offen, Nachverdampfung beim Öffnen, Lampe im Raum, Luftverdichtung durch Pumpe zwischen isotherm und adiabat |
| Turbine | `tests/integration/turbine.test.ts` | ohne Druck und falsch herum wirkungslos, Wasserkraft ≤ q·Δp, Heißluft gegen Dampf, Wärmetauscher, Überdruckventil |
| Signale | `tests/integration/signal.test.ts` | Hysterese, Logik, Zeitglied, PI-Regler, abgelehnte Verbindungen, fehlendes Signal, Kühler mit und ohne Lüfter, Speichern/Laden |
| Geregelter Kreislauf | `tests/integration/automation.test.ts` | Druck, Füllstand und Lampe bleiben im Rahmen, keine überhitzten Rohrzellen, Bilanz geschlossen |
| Stoffe | `tests/integration/substances.test.ts` | Kohlebett, Schmelzen mit und ohne Sauerstoff, Verpuffung im dichten Raum, Alkoholdampf und Brennstoffrest, Siedekurven, Kühlkreis unter dem Carnot-Limit, Verdichtungsarbeit, Abgasabzug, Zufallswelten mit allen Stoffen |
| Sonne, Wind, Wasser | `tests/integration/nature.test.ts`, `tests/e2e/nature.spec.ts` | Lichtleistung, Schatten, Nacht, Parallelschaltung, Diode, Leuchtdiode, Windschatten, Betz-Grenze, Wasserrad gegen Fallenergie, bitgleiches Laden, Zufallsnetze, Bedienung |
| E2E Steuerung | `tests/e2e/signal.spec.ts` | Signalleitung ziehen und antippen, ungeeignete Verbindung abgelehnt, Diagramm |
| E2E Anlagen | `tests/e2e/plant.spec.ts` | Kessel zeichnen, Raum und Druck im Inspektor, Fluidansicht, Turbine und Wärmetauscher platzieren und öffnen |
| Ebenen | `tests/integration/layers.test.ts` | Kabel durch Kesselwand, Strom nur in der Technik, Radierer je Ebene, unpassende Ebenen, Heizelement hinter Wasser, Rohrinhalt erwärmt Wasser, Umwandlung v4 → v5, ungültige v5-Dateien |
| E2E Bedienung | `tests/e2e/controls.spec.ts` | alle Werkzeuge und Kacheln ohne Scrollen sichtbar und unbeschnitten, Welt springt beim Reiterwechsel nicht, Hand öffnet Bauteil und Leitung, Ziehen öffnet nichts, Mausrad scrollt Menü und Dock |
| E2E Rohre | `tests/e2e/fluid.spec.ts` | Rohr durch Steinwand ziehen, Ventil schalten, Fluidansicht, Radierer-Umschalter |
| E2E Mechanik | `tests/e2e/mechanic.spec.ts` | Antrieb → gezogene Welle → Generator → Lampe, Mechanikansicht, Welle durchtrennen |
| E2E Thermik | `tests/e2e/thermal.spec.ts` | Heizen/Kühlen per Gedrückthalten (Maus und Touch), externe Energie gebucht, Energieabweichung nach Laufen, Temperaturansicht mit Legende, Bilanzblatt, Umgebungsoption, neue Welt übernimmt Oberflächenkühlung |

## Toleranzen

Zellbilanzen sind exakt (ganzzahlig, Abweichung 0). Energie und Masse sind Gleitkommasummen; geprüft wird relativ < 1e-9 (beobachtet 1e-13 bis 1e-15). Bewegungs-/Reaktionstests verwenden feste Seeds und Laufzeiten von 60–5000 Ticks; sie prüfen qualitative Endzustände (Pixelbewegung ist keine kalibrierte Fluidanalyse, Bible §14).

## Benchmarks (`npm run bench`, Node 22, x86, 4 Kerne – nicht das iPhone)

| Welt | leer | halb gefüllt | dicht |
|---|---|---|---|
| 192 × 128 | 1,2 ms/Tick | 3,5 ms/Tick | 5,7 ms/Tick |
| 256 × 192 | 3,4 ms/Tick | 8,6 ms/Tick | 10,4 ms/Tick |

Stand M6; M5 auf demselben Rechner: 0,9 / 2,7 / 5,2 und 2,7 / 6,4 / 9,4 (Messrauschen ±30 %, Container-CPU). Fluidnetz: 256 × 192 mit 1446 Rohrzellen ≈ 2 ms/Tick zusätzlich. Budget bei 30 Ticks/s: 33 ms.
