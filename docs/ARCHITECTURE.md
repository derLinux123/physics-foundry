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

Masse wird in M1 nicht pro Zelle gespeichert; die Bilanzgröße ist die Zellanzahl. Ein Massenfeld kommt, sobald Phasenwechsel/Wärme es erfordern (M2).

## Simulationsschritt

`Simulation.step()` (`src/engine/core/simulation.ts`) – Bezug zu Bible §4.4:

1. Ausstehende `WorldCommand`s anwenden (Malen, Füllen, Zünden, Undo …) – §4.4/1
2. Rasterbewegung: Schwerkraft, Dichte, Ränder – §4.4/2
3. Kontaktreaktionen und Abbrand – §4.4/3 (qualitativ, ohne Energie)
4. Bestand zählen, Bilanz fortschreiben – §4.4/8

Stufen 4–7 der Bible (Signale, Netzkopplung, Energiebuchung, Phasenwechsel) folgen mit M2–M7.

## Externe Eingriffe

Eingaben erzeugen `WorldCommand`-Objekte mit Material-*Schlüsseln* statt IDs. Sie werden am Tickbeginn bzw. im Pausenzustand sofort in Reihenfolge angewendet. Dadurch ist ein Lauf aus (Seed, Befehlsfolge mit Tick) vollständig reproduzierbar. Jede Zelländerung durch Werkzeuge wird in `ledger.external` gebucht; Undo/Redo als Bestandsdifferenz.

## Determinismus

Ein einziger `Rng` (xorshift128) im Kern; sein Zustand wird gespeichert. Kosmetik (Farbvariation, Flackern) nutzt einen zustandslosen Hash und verbraucht keinen RNG. Zeilenrichtung der Bewegung wird pro Zeile zufällig (deterministisch) gewählt, um Seitenbias zu vermeiden.

## Rendering und Schleife

- Renderer schreibt 1 Pixel je Zelle in ein `ImageData` (Farbtabelle Material × Variante) und skaliert es ohne Glättung in den Canvas (DPR-korrekt). Overlay für Formvorschau.
- `FixedStepLoop`: Akkumulator mit `MODEL.dtS = 1/30 s`. Geschwindigkeit 0,25×–4× ändert die Anzahl Ticks je Sekunde, nie die Schrittweite. Höchstens 8 Ticks pro Frame; Rückstand wird verworfen (Anzeige „überlastet“). Nach Tabwechsel kein Nachsimulieren.
- Simulation läuft in M1 im Hauptthread (gemessen: < 5 ms/Tick bei 192×128 dicht gefüllt, Node/x86). Der Kern ist DOM-frei und damit ohne Umbau in einen Web Worker verschiebbar; das ist für nach M2 vorgesehen, falls Profiling auf dem iPhone es erfordert.

## Eingabe

`PointerController`: ein Pointer → Werkzeug; zweiter Pointer → Werkzeugabbruch + Pinch/Pan. Ein Strich, der beim Hinzukommen des zweiten Fingers jünger als 300 ms ist, wird per `revert` rückgängig gemacht (verhindert ungewolltes Zeichnen, T18). Nach einer Mehrfingergeste wird erst nach Loslassen aller Finger wieder gezeichnet.

## Speicherung

`SaveFileV1` (JSON): Größe, Seed, Tick, RNG-Zustand, Materialschlüsseltabelle (erlaubt Umnummerierung), Zellfelder als Base64, Bilanz und Reaktionsstatistik. Import validiert Format, Version (zukünftige werden abgelehnt), Größen, IDs, Temperaturen (endlich, ≥ 0) und Dateigröße (≤ 32 MiB Zeichen). Undo-Historie wird nicht gespeichert.

IndexedDB-Store `worlds` hält benannte Spielstände und den Autosave (alle 30 s bei Änderungen, beim Verstecken der Seite). Einstellungen (Werkzeug, Material, Größe, Tempo) in `localStorage`.

## PWA

Manifest, eigene Pixel-Icons (`scripts/make-icons.mjs`), Service Worker aus `src/app/sw-template.js`: beim Build wird die Liste aller ausgelieferten Dateien eingesetzt und der Cache-Name aus einem Hash über Inhalt + Vorlage gebildet. Strategie cache-first, Navigationen fallen offline auf die App-Shell zurück, alte Caches werden beim Aktivieren entfernt.

## Erweiterungspunkte für M2+

- Wärmefeld: `temperature` ist bereits Teil des Zellzustands, wird mitbewegt und gespeichert.
- Neue Stufen in `Simulation.step()` zwischen Reaktionen und Telemetrie.
- Bauteile mit Ports (`PortKind`) als eigener Zustandsspeicher außerhalb des Rasters; Kopplung über eine zentrale Buchungsstufe (Bible §15 „Modulgrenzen“).
