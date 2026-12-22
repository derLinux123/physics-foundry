# Architektur

Stand M1. Ziel: ein DOM-freier Simulationskern, an den ab M2 Wärmefeld, Netze (Fluid, Elektrik, Wellen) und Signallogik als weitere Stufen angekoppelt werden.

## Schichten

```
src/
  main.ts                 Einstieg
  app/                    App-Zustand, Schleife, Speicherung, PWA
    app.ts                Verdrahtung UI ↔ Simulation, Werkzeuglogik, Menüs
    loop.ts               fester Zeitschritt, getrennte FPS/TPS-Messung
    storage.ts            IndexedDB (mehrere Welten + Autosave)
    pwa.ts, sw-template.js  Service Worker (beim Build versioniert)
  ui/                     Werkzeugdefinitionen, Icons
  input/                  Kamera (Pan/Zoom), Pointer-Gesten
  render/                 Canvas-2D-Renderer
  engine/                 ← Simulationskern, kein DOM
    core/                 Simulation, Befehle, Undo-Historie, RNG, Einheiten
    grid/                 Zellraster (Typed Arrays), Formen, Bewegung
    materials/            Typen, Registry, Reaktionen
    telemetry/            Materialbilanz
    serialization/        versioniertes Speicherformat
  content/materials/      datengetriebener Materialkatalog und Reaktionsregeln
```

Abhängigkeiten zeigen nur nach innen: `app → ui/input/render → engine ← content`. `engine` importiert nichts aus `app`, `ui`, `input` oder `render`.

## Zellzustand (Structure of Arrays)

`WorldGrid` (`src/engine/grid/world.ts`), Index `i = y·width + x`, y nach unten:

| Feld | Typ | Bedeutung | gespeichert |
|---|---|---|---|
| `material` | Uint8 | Material-ID (0 = Luft) | ja |
| `temperature` | Float32 | Kelvin; in M1 konstant Umgebung, ab M2 simuliert | ja |
| `flags` | Uint8 | Bit 0: brennt | ja |
| `aux` | Uint16 | verbleibende Brenndauer in Ticks | ja |
| `variant` | Uint8 | kosmetische Farbvariation, wandert mit | ja |
| `moveStamp`, `reactStamp` | Uint32 | „in diesem Tick schon bewegt/reagiert“ | nein (abgeleitet) |

Seit M2: `temperature` (Float64, K), `latent` (Float64, J auf dem Phasenplateau) und `mass` (Float64, kg) je Zelle; alle werden bei Bewegung mitgetauscht, in Undo-Snapshots und Spielständen gespeichert. Abgeleitete Stofftabellen (Wärmekapazität, Leitwerttabelle Material × Material, Enthalpie-Offsets, Übergänge) baut die Registry beim Start.

## Simulationsschritt

`Simulation.step()` (`src/engine/core/simulation.ts`) – Bezug zu Bible §4.4:

1. Ausstehende `WorldCommand`s anwenden (Malen, Füllen, Heizen/Kühlen, Einstellungen, Undo …) – §4.4/1
2. Rasterbewegung: Schwerkraft, Dichte, Ränder – §4.4/2
3. Kontaktreaktionen (datengetrieben, enthalpieerhaltend) – §4.4/3
4. Verbrennung (`materials/combustion.ts`): Zünden, Freisetzung, Erlöschen, Ausbrennen – §4.4/3+6
5. Elektrisches Netz und Wellen (`electric/network.ts`): Topologie bei Bedarf, gemeinsame MNA-Lösung, Buchung von Joulescher Wärme, Batterieladung und Netzteilenergie – §4.4/5+6
6. Wärmeleitung und Phasenwechsel (`thermal/conduction.ts`, `thermal/energy.ts`), optional Randaustausch – §4.4/6+7
7. Bestand, Masse, Energie zählen; Bilanz fortschreiben – §4.4/8

Stufe 4 der Bible (Signale) folgt mit M7.

## Elektrik (M3)

- `src/content/components`: Bauteildefinitionen (Daten). `engine/electric/types.ts`: Instanzen, Geometrie (Footprint, Ports). `catalog.ts`: Validierung. `network.ts`: Topologie und Lösung. `linear.ts`: dichter Löser mit Singularitätserkennung.
- Bauteilinstanzen leben in `Simulation.components` (sortiert nach ID); ihre Zellen sind im Raster Material `housing`, `grid.comp` hält die Bauteil-ID je Zelle. Damit liegen Wärme und Masse eines Bauteils im Raster (Single Source of Truth); das Netz hält nur abgeleitete Größen (Knoten, Potentiale, Ströme).
- `grid.comp` und die Bauteilliste sind Teil der Undo-Schnappschüsse (`WorldSnapshot`) und der Spielstände.
- Die Topologie (`cellNode`, Portknoten) wird nur bei `electric.dirty` neu aufgebaut: Malen/Löschen von Leitern, Platzieren/Entfernen von Bauteilen, Undo/Laden. Leiter dürfen sich nicht bewegen oder umwandeln (Registry prüft das).
- `wires.ts`: Leitungssegmente (für „Segment entfernen“) und Leitungsströme per Knotenregel auf baumförmigen Leiterstücken (nur Anzeige, NaN = unbestimmt). `Simulation.planMove()` plant Verschieben/Drehen inkl. nachzuziehender Leitungen; dieselbe Planung speist Vorschau und Befehl.
- Darstellung: `render/symbols.ts` enthält die Schaltzeichen als SVG-Pfade (Canvas via `Path2D`, Palette als Inline-SVG). Ab `DETAIL_ZOOM` zeichnet der Renderer Leiter als Linien und Bauteile als Schaltzeichen.
- Messwerte nach Eingriffen im Pausenzustand: `flushCommands()` löst das Netz ohne Zeitfortschritt und ohne Buchung neu.

## Mechanik (M4)

Wellen (Material-Tag `shaft`) und mechanische Ports (`PortKind = 'mech'`) bilden Wellenknoten in `ElectricNetwork.shafts`. Sie werden bewusst nicht als eigenes Netz mit Kopplungsiteration gelöst, sondern im selben Gleichungssystem wie die Elektrik: So ist die Rückwirkung exakt und die Energiebilanz geschlossen. Der Zustand (ω) liegt in `Simulation.shaftOmega` (je Zelle) und `ComponentInstance.omega` (je Bauteilseite), damit er Umbauten, Undo und Speichern übersteht; nach jedem Neuaufbau gleicht `settleShafts` verbundene Teile an.

## Externe Eingriffe

Eingaben erzeugen `WorldCommand`-Objekte mit Material-*Schlüsseln* statt IDs. Sie werden am Tickbeginn bzw. im Pausenzustand sofort in Reihenfolge angewendet. Dadurch ist ein Lauf aus (Seed, Befehlsfolge mit Tick) vollständig reproduzierbar. Jede Zelländerung durch Werkzeuge wird in `ledger.external` gebucht; Undo/Redo als Bestandsdifferenz.

## Determinismus

Ein einziger `Rng` (xorshift128) im Kern; sein Zustand wird gespeichert. Kosmetik (Farbvariation, Flackern) nutzt einen zustandslosen Hash und verbraucht keinen RNG. Zeilenrichtung der Bewegung wird pro Zeile zufällig (deterministisch) gewählt, um Seitenbias zu vermeiden.

## Rendering und Schleife

- Renderer schreibt 1 Pixel je Zelle in ein `ImageData` (Farbtabelle Material × Variante; Glühen ab 750 K; Temperaturansicht über Farbtabelle je Kelvin) und skaliert es ohne Glättung in den Canvas (DPR-korrekt). Overlay für Formvorschau.
- `FixedStepLoop`: Akkumulator mit `MODEL.dtS = 1/30 s`. Geschwindigkeit 0,25×–4× ändert die Anzahl Ticks je Sekunde, nie die Schrittweite. Höchstens 8 Ticks pro Frame; Rückstand wird verworfen (Anzeige „überlastet“). Nach Tabwechsel kein Nachsimulieren.
- Simulation läuft in M1 im Hauptthread (gemessen: < 5 ms/Tick bei 192×128 dicht gefüllt, Node/x86). Der Kern ist DOM-frei und damit ohne Umbau in einen Web Worker verschiebbar; das ist für nach M2 vorgesehen, falls Profiling auf dem iPhone es erfordert.

## Eingabe

`PointerController`: ein Pointer → Werkzeug; zweiter Pointer → Werkzeugabbruch + Pinch/Pan. Ein Strich, der beim Hinzukommen des zweiten Fingers jünger als 300 ms ist, wird per `revert` rückgängig gemacht (verhindert ungewolltes Zeichnen, T18). Nach einer Mehrfingergeste wird erst nach Loslassen aller Finger wieder gezeichnet.

## Speicherung

`SaveFileV4` (v1–v3 werden gelesen; v4 ergänzt Drehzahlen) (JSON): Größe, Seed, Tick, RNG-Zustand, Einstellungen (Randaustausch), Materialschlüsseltabelle (erlaubt Umnummerierung), Zellfelder als Base64 (Temperatur, latente Wärme, Masse als Float64), Bestands-, Massen- und Energiebilanz sowie Zähler, ab v3 Bauteile (Schlüssel, Lage, Drehung, Parameter, Zustand, Ladung). Bauteile werden beim Laden gegen das Raster geprüft (Gehäusezellen, keine Überlappung, Parameterbereiche). Import validiert Format, Version (zukünftige werden abgelehnt), Größen, IDs, Temperatur > 0, latente Wärme endlich, Masse > 0, Bilanzwerte endlich (inkonsistente Bilanzen werden neu aufgesetzt) und Dateigröße (≤ 64 MiB Zeichen). v1-Spielstände werden migriert: Masse und Temperatur aus den Zeichenwerten der Materialien, Bilanzen ab Ladezeitpunkt. Undo-Historie wird nicht gespeichert.

IndexedDB-Store `worlds` hält benannte Spielstände und den Autosave (alle 30 s bei Änderungen, beim Verstecken der Seite). Einstellungen (Werkzeug, Material, Größe, Tempo, Ansicht, Randaustausch für neue Welten) in `localStorage`.

## PWA

Manifest, eigene Pixel-Icons (`scripts/make-icons.mjs`), Service Worker aus `src/app/sw-template.js`: beim Build wird die Liste aller ausgelieferten Dateien eingesetzt und der Cache-Name aus einem Hash über Inhalt + Vorlage gebildet. Strategie cache-first, Navigationen fallen offline auf die App-Shell zurück, alte Caches werden beim Aktivieren entfernt.

## Erweiterungspunkte für M2+

- Turbinen und Pumpen (M5/M6): als weitere Zweige zwischen Fluid- und Wellenknoten im gemeinsamen System.
- Neue Stufen in `Simulation.step()` zwischen Reaktionen und Telemetrie.
- Bauteile mit Ports (`PortKind`) als eigener Zustandsspeicher außerhalb des Rasters; Kopplung über eine zentrale Buchungsstufe (Bible §15 „Modulgrenzen“).
