# Physics Foundry

Freie, pixelbasierte Physik- und Engineering-Sandbox als installierbare, offline nutzbare PWA für iPhone, iPad und Desktop.
Grundlage: [Product Bible](docs/PRODUCT_BIBLE.md) · Regeln: [AGENTS.md](AGENTS.md)

> **Leitsatz:** Baue keine Experimente. Baue eine Welt, deren Gesetze Experimente ermöglichen.

## Stand: M8 – Ausbau, Teil 2: Sonne, Wind, Wasser (wartet auf Abnahme)

| Bereich | Stand |
|---|---|
| M0 Fundament | ✅ Vite + TypeScript strict, Tests, PWA (Manifest, Icons, Service Worker), Raster, Touch-/Maus-Eingabe |
| M1 Materialwelt | ✅ abgenommen: Materialien, Schwerkraft/Dichte, Werkzeuge, Undo/Redo, Speichern/Laden/Export |
| M2 Thermodynamik | ✅ abgenommen: Wärmeleitung, Phasenwechsel mit latenter Wärme (Eis/Wasser/Dampf, Stein/Lava), thermische Verbrennung, Heizen/Kühlen, Temperaturansicht, Energie- und Massenbilanz |
| M3 Elektrik DC | ✅ abgenommen: Leitungen, Netzteil, Batterie, Lasten, Schalter, Sicherung, Messgeräte, Masse; Knotenanalyse; Verlustwärme ins Wärmefeld |
| M4 Mechanik | ✅ abgenommen: Wellen, Motor, Generator, Antrieb, Schwungrad, Getriebe, Kupplung, Bremse, Lager, Last; mit der Elektrik gekoppelt |
| M5 Fluidnetz | ✅ abgenommen: Rohre mit Druck und Durchfluss, Pumpe, Ventile, Druckbehälter, Messgerät; Leitungen, Wellen, Rohre und Bauteile liegen in eigenen Ebenen hinter dem Material |
| M6 Integrierte Anlagen | ✅ abgenommen: Druck in geschlossenen Räumen, Turbine, Wärmetauscher |
| M7 Automation | ✅ abgenommen: Sensoren, Schaltlogik, Regler, Diagramm, Kühler mit Lüfter |
| M8 Ausbau | 🔎 Teil 1 ✅ Stoffe. Teil 2 wartet auf Abnahme: Solarzelle, Windrad, Wasserrad, Diode, Kühlkreis-Bauteile. Teil 3 (Elektronik, Speicher, Mechanik) offen |
| M9 | ⏳ nicht begonnen |

Nicht implementierte Systeme werden in der App nicht angezeigt. Details: [docs/MILESTONES.md](docs/MILESTONES.md).

## Starten

Voraussetzung: Node.js ≥ 20.

```bash
npm install
npm run dev            # http://localhost:5173 (im LAN: npm run dev -- --host)
```

Produktionsbuild und lokale Vorschau (mit Service Worker/Offline):

```bash
npm run build
npm run preview        # http://localhost:4173
```

Für die Installation auf dem iPhone muss der Build über **HTTPS** ausgeliefert werden (beliebiger statischer Host; alle Pfade sind relativ). In Safari: Teilen → „Zum Home-Bildschirm“.

## Bedienung

| Aktion | Touch | Maus/Tastatur |
|---|---|---|
| Zeichnen/Werkzeug | ein Finger | linke Taste |
| Verschieben | zwei Finger oder Hand-Werkzeug | rechte/mittlere Taste ziehen |
| Bauteil, Leitung, Welle, Rohr öffnen | Hand-Werkzeug, antippen | Hand-Werkzeug, klicken |
| Zoomen | zwei Finger spreizen | Mausrad |
| Start/Pause | ⏯ | Leertaste |
| Einzelschritt | ⏭ | `.` |
| Undo/Redo | ↶ ↷ | Strg/⌘+Z, Strg/⌘+Umschalt+Z |
| Ansicht Material/Temperatur/Elektrik/Mechanik/Rohre | Knopf unten links | `T` |
| Bauteil drehen | „Drehen“ | `R` |

Werkzeuge: Pinsel, Radierer, Linie, Rechteck, Kreis (jeweils Kontur oder gefüllt), Füllen, Verbinden (zieht je nach Anschluss Kabel, Welle oder Rohr), Bauteil (Palette „Elektrik“, „Mechanik“ und „Rohre“; Tippen setzt, Tippen auf ein Bauteil öffnet es), Heizen und Kühlen (gedrückt halten, ±300 K/s), Pipette (prüft Zelle und übernimmt Material), Hand.
Technik liegt immer hinter dem Material: Ein Kabel durch eine Wand ersetzt keine Pixel. Beim Bauen wird das Material davor durchscheinend. Der Radierer hat einen Umschalter Material/Technik.
Weltmenü (☰): neue leere Welt (Größe, Seed), Wärmeaustausch der Weltgrenzen, mehrere lokale Spielstände, Autosave, Export/Import als `.pfworld.json`.
Bilanz (▥): Energie (Start, Werkzeuge, Verbrennung, Weltgrenzen, Abweichung), Masse, Bestand je Material mit Umwandlungen.

## Tests

```bash
npm test               # 148 Unit-/Integrations-/Bilanztests (Vitest)
npm run build && npm run test:e2e   # Browsertests (Playwright, Chromium) in 5 Viewports
npm run bench          # Schrittzeiten
```

Übersicht: [docs/TEST_MATRIX.md](docs/TEST_MATRIX.md).

## Noch nicht auf echter Hardware geprüft

Alle mobilen Tests liefen in emuliertem Chromium (iPhone-16-Pro-Viewport, Touch über CDP). **Nicht geprüft** sind: Safari/WebKit auf echtem iPhone/iPad, reale Multi-Touch-Gesten, Safe-Area-Ränder mit Notch/Dynamic Island, Home-Bildschirm-Installation, Offline-Start als installierte App unter iOS, Datei-Export unter iOS, Speicherbereinigung durch iOS, tatsächliche Leistung auf dem Gerät.

## Dokumentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) – Aufbau, Module, Datenfluss
- [SIMULATION_RULES.md](docs/SIMULATION_RULES.md) – exakte Regeln von Bewegung und Reaktionen
- [MODEL_LIMITATIONS.md](docs/MODEL_LIMITATIONS.md) – bewusste Vereinfachungen
- [MATERIAL_CATALOG.md](docs/MATERIAL_CATALOG.md) – Stoffe und Modellwerte
- [MILESTONES.md](docs/MILESTONES.md) · [TEST_MATRIX.md](docs/TEST_MATRIX.md) · [CHANGELOG.md](docs/CHANGELOG.md)
