# Architektur

Stand M8. DOM-freier Simulationskern mit Wärmefeld und Netzen (Elektrik, Wellen, Fluid) und Signallogik.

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
    grid/                 Zellraster (Typed Arrays), Formen, Bewegung, geschlossene Räume
    materials/            Typen, Registry, Reaktionen
    electric/             Bauteile, Elektrik und Wellen (MNA), Leitungssegmente
    fluid/                Fluidnetz: dünn besetzter Löser, Druck/Durchfluss, Pakettransport
    thermal/              Enthalpie, Wärmeleitung über alle Ebenen
    signal/               Verbindungen, Logik, Messwerte
    telemetry/            Bilanzen, Aufzeichnung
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

## Ebenen (M5)

Vier gleich große `WorldGrid`s in `Simulation`: `grid` (Vordergrund, immer voll belegt), `el` (Leitungen, Bauteilgehäuse mit Masse und Temperatur), `mech` (Wellen, Rohrwände) und `content` (Rohrinhalt, genau dort belegt, wo `mech` Rohr ist). In den Technik-Rastern bedeutet Masse 0 „leer“. `comp` ist in `el` und `mech` gesetzt, die Energie eines Gehäuses liegt nur in `el`. Bewegung und Reaktionen betreffen nur `grid`; Wärmeleitung koppelt alle Raster.

`Material.layer` bestimmt die Heimatebene; Befehle können sie mit `layer` überschreiben (Kupfer als Leitung) und mit `'tech'` radieren.

## Simulationsschritt

`Simulation.step()` (`src/engine/core/simulation.ts`) – Bezug zu Bible §4.4:

1. Ausstehende `WorldCommand`s anwenden (Malen, Füllen, Heizen/Kühlen, Einstellungen, Undo …) – §4.4/1
2. Rasterbewegung: Schwerkraft, Dichte, Ränder – §4.4/2
3. Kontaktreaktionen (datengetrieben, enthalpieerhaltend) – §4.4/3
4. Verbrennung (`materials/combustion.ts`): Zünden, Freisetzung, Erlöschen, Ausbrennen – §4.4/3+6
5. Geschlossene Räume (`grid/rooms.ts`): Raumsuche, Luftausgleich, Druck, Siedegleichgewicht
6. Netze: `fluid.prepare` (Ventilzustände, Pumpenkennlinien) → `electric.solve` (`electric/network.ts`: Elektrik, Wellen und Pumpenmomente in einer MNA-Lösung) → `fluid.finish` (Drücke, Flüsse) → `fluid.step` (Inhalt bewegen); Buchung von Joulescher Wärme, Batterieladung und Netzteilenergie – §4.4/5+6
7. Wärmeleitung und Phasenwechsel (`thermal/conduction.ts`, `thermal/energy.ts`), optional Randaustausch – §4.4/6+7
8. Bestand, Masse, Energie zählen; Bilanz fortschreiben – §4.4/8

Stufe 4 der Bible (Signale): `stepSignals` (`signal/network.ts`) läuft direkt nach den Befehlen, `sampleSignals` und `recorder.sample` am Tickende.

## Elektrik (M3)

- `src/content/components`: Bauteildefinitionen (Daten). `engine/electric/types.ts`: Instanzen, Geometrie (Footprint, Ports). `catalog.ts`: Validierung. `network.ts`: Topologie und Lösung. `linear.ts`: dichter Löser mit Singularitätserkennung.
- Bauteilinstanzen leben in `Simulation.components` (sortiert nach ID); ihre Zellen sind in der Ebene `el` Material `housing`, `el.comp` hält die Bauteil-ID je Zelle. Damit liegen Wärme und Masse eines Bauteils im Raster (Single Source of Truth); das Netz hält nur abgeleitete Größen (Knoten, Potentiale, Ströme).
- `comp` und die Bauteilliste sind Teil der Undo-Schnappschüsse (`WorldSnapshot`) und der Spielstände.
- Die Topologie (`cellNode`, Portknoten) wird nur bei `electric.dirty` neu aufgebaut: Malen/Löschen von Leitern, Platzieren/Entfernen von Bauteilen, Undo/Laden. Leiter dürfen sich nicht bewegen oder umwandeln (Registry prüft das).
- `wires.ts`: Leitungssegmente (für „Segment entfernen“) und Leitungsströme per Knotenregel auf baumförmigen Leiterstücken (nur Anzeige, NaN = unbestimmt). `Simulation.planMove()` plant Verschieben/Drehen inkl. nachzuziehender Leitungen; dieselbe Planung speist Vorschau und Befehl.
- Darstellung: `render/symbols.ts` enthält die Schaltzeichen als SVG-Pfade (Canvas via `Path2D`, Palette als Inline-SVG). Ab `DETAIL_ZOOM` zeichnet der Renderer Leiter als Linien und Bauteile als Schaltzeichen.
- Messwerte nach Eingriffen im Pausenzustand: `flushCommands()` löst das Netz ohne Zeitfortschritt und ohne Buchung neu.

## Mechanik (M4)

Wellen (Material-Tag `shaft`) und mechanische Ports (`PortKind = 'mech'`) bilden Wellenknoten in `ElectricNetwork.shafts`. Sie werden bewusst nicht als eigenes Netz mit Kopplungsiteration gelöst, sondern im selben Gleichungssystem wie die Elektrik: So ist die Rückwirkung exakt und die Energiebilanz geschlossen. Der Zustand (ω) liegt in `Simulation.shaftOmega` (je Zelle) und `ComponentInstance.omega` (je Bauteilseite), damit er Umbauten, Undo und Speichern übersteht; nach jedem Neuaufbau gleicht `settleShafts` verbundene Teile an.

## Fluidnetz (M5)

`fluid/network.ts`: Knoten sind Rohrzellen, Kanten Rohrverbindungen und Bauteile. Je Tick wird ein lineares Widerstandsnetz gelöst (`sparse.ts`, LDLᵀ mit einmalig bestimmter Reihenfolge), Ventile, Öffnungen und leere Behälter als Dioden iteriert. Pumpen liefern dem Wellensystem ihr Moment als lineare Funktion aller Pumpendrehzahlen (`PumpCoupling`); dadurch stimmen Wellen- und Strömungsleistung exakt überein.

Stoff existiert nur in `content`, in den Paketen der Druckbehälter und im Vordergrund. Das Netz hält nur Drücke, Flüsse und Paketbruchteile; Bruchteile und letzter Durchfluss werden mitgespeichert, damit ein geladener Stand bitgleich weiterläuft.

## Räume und Turbinen (M6)

`Rooms` leitet Räume und Drücke jeden Tick aus den Zellen ab (Union-Find über das Raster, ≈ 0,5–1 ms bei 256 × 192). Nichts davon wird gespeichert: Luftmasse, Temperatur und latente Wärme je Zelle genügen, deshalb läuft ein geladener Stand bitgleich weiter. Das Fluidnetz liest den Raumdruck an seinen Öffnungen und bucht die Arbeit am Raumgas; Doppelzählung ist ausgeschlossen, weil der Druck kein eigener Energiespeicher ist.

Turbinen gehen wie Pumpen über `PumpCoupling` in das gemeinsame Gleichungssystem ein (Moment als lineare Funktion der eigenen Drehzahl).

## Signale (M7)

Verbindungen liegen als `inputs` im Zielbauteil, Ausgänge als `signals`, interne Zustände als `mem`. Alles davon wird gespeichert, damit ein geladener Stand bitgleich weiterläuft. Signale transportieren keine Energie und greifen nur über `control` in die Netze ein. Der `Recorder` ist reine Anzeige: Gespeichert wird nur die Auswahl der Messwerte, nicht der Verlauf.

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

`SaveFileV9` (v1–v8 werden gelesen; v9 ergänzt Sonne, Tageslänge und Wind, v8 ergänzt die Einstellung für den Abgasabzug, v7 ergänzt Signalverbindungen und -zustände, v6 führt Turbine und Wärmetauscher ein, das Format ist sonst wie v5; v4 ergänzte Drehzahlen, v5 Technik-Ebenen als Zellenlisten, Strömungszustand und Behälterinhalt) (JSON): Größe, Seed, Tick, RNG-Zustand, Einstellungen (Randaustausch), Materialschlüsseltabelle (erlaubt Umnummerierung), Zellfelder als Base64 (Temperatur, latente Wärme, Masse als Float64), Bestands-, Massen- und Energiebilanz sowie Zähler, ab v3 Bauteile (Schlüssel, Lage, Drehung, Parameter, Zustand, Ladung). Bauteile werden beim Laden gegen das Raster geprüft (Gehäusezellen, keine Überlappung, Parameterbereiche). Import validiert Format, Version (zukünftige werden abgelehnt), Größen, IDs, Temperatur > 0, latente Wärme endlich, Masse > 0, Bilanzwerte endlich (inkonsistente Bilanzen werden neu aufgesetzt) und Dateigröße (≤ 64 MiB Zeichen). v1-Spielstände werden migriert: Masse und Temperatur aus den Zeichenwerten der Materialien, Bilanzen ab Ladezeitpunkt. Undo-Historie wird nicht gespeichert.

IndexedDB-Store `worlds` hält benannte Spielstände und den Autosave (alle 30 s bei Änderungen, beim Verstecken der Seite). Einstellungen (Werkzeug, Material, Größe, Tempo, Ansicht, Randaustausch für neue Welten) in `localStorage`.

## PWA

Manifest, eigene Pixel-Icons (`scripts/make-icons.mjs`), Service Worker aus `src/app/sw-template.js`: beim Build wird die Liste aller ausgelieferten Dateien eingesetzt und der Cache-Name aus einem Hash über Inhalt + Vorlage gebildet. Strategie cache-first, Navigationen fallen offline auf die App-Shell zurück, alte Caches werden beim Aktivieren entfernt.

## Darstellung der Ebenen

Der Renderer zeichnet zuerst den Vordergrund deckend, darüber die Technik und zuletzt einen „Schleier“: die Vordergrundfarbe halbdurchsichtig, nur über Technikzellen. Anschlüsse, Warnungen und Messwerte folgen obenauf.

## Erweiterungspunkte

- Neue Stufen in `Simulation.step()` zwischen Reaktionen und Telemetrie.
- Bauteile mit Ports (`PortKind`) als eigener Zustandsspeicher außerhalb des Rasters; Kopplung über eine zentrale Buchungsstufe (Bible §15 „Modulgrenzen“).

## Umwelt (M8)

`src/engine/environment/nature.ts` berechnet je Bauteil, was Sonne, Wind und fallendes Material anbieten (`Simulation.nature`). Das Netz löst damit Solarzelle, Windrad und Wasserrad zusammen mit allen anderen Bauteilen. Bauanleitungen liegen als Text in `src/app/guides.ts`.
