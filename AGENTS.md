# AGENTS.md – Regeln für alle Agenten und Mitwirkenden

Verbindliche Grundlage: [docs/PRODUCT_BIBLE.md](docs/PRODUCT_BIBLE.md). Bei Konflikten gilt die Bible.

## Nicht verhandelbar

1. **Emergenz statt Skripte.** Jede Funktion ist ein allgemeines Material, Werkzeug, Bauteil oder Gesetz. Keine Prüfungen auf bestimmte Anordnungen, keine fertigen Kraftwerke, keine Level, keine Pflichtmissionen.
2. **Keine Phantomenergie, keine Phantommaterie.** Bewegung tauscht Zellen; Umwandlungen werden bilanziert; Werkzeuge buchen als externe Eingriffe. Bei Nichtkonvergenz Warnstatus statt erfundener Werte.
3. **Keine Fake-Messwerte.** Messansichten und Anzeigen erst, wenn das Subsystem existiert. Nicht implementierte Systeme nie als fertig ausgeben.
4. **Single source of truth.** Materie/Energie nie doppelt in Raster und Netz zählen.
5. **Eigenständiges Produkt.** Keine fremden Spielassets, Level, Texte oder kopierten Interfaces.
6. **Vision nicht stillschweigend ändern.** Bei grundsätzlichen Architekturkonflikten zuerst den Nutzer fragen.

## Technische Leitplanken

- TypeScript strict; Simulationskern (`src/engine`) ohne DOM-Zugriff.
- Typed Arrays für Zellzustände, keine Objekte pro Zelle.
- Fester Zeitschritt (`MODEL.dtS`), deterministischer RNG (`src/engine/core/rng.ts`), kein `Math.random` im Kern.
- Materialien und Reaktionen datengetrieben in `src/content/`.
- Externe Eingriffe nur über `WorldCommand` (`src/engine/core/commands.ts`).
- Interne Einheiten SI; Anzeige in °C, bar, rpm, kW. Modellwerte als solche kennzeichnen.

## Befehle

```bash
npm install
npm run dev          # Entwicklungsserver
npm test             # Unit-, Integrations- und Bilanztests (Vitest)
npm run build        # Typprüfung + Produktionsbuild (inkl. Service Worker)
npm run test:e2e     # Browsertests gegen den Build (vorher npm run build)
npm run check        # alles in Reihenfolge
npm run bench        # Schrittzeiten
```

## Definition of Done (Kurzfassung, Bible §15.1)

Simulierbar · positiver Test + Grenzfalltest · keine TS-/Build-/Testfehler · Modellgrenzen in `docs/MODEL_LIMITATIONS.md` · mobil geprüft · keine Mock-Messwerte · `docs/MILESTONES.md`, `docs/CHANGELOG.md`, `docs/TEST_MATRIX.md` aktualisiert · Git-Checkpoint je Meilenstein · kein destruktives Zurücksetzen ohne Rückfrage.

## Arbeitsweise

Meilensteine nacheinander (`docs/MILESTONES.md`). Nach jedem abgenommenen Meilenstein stoppen und Nutzerabnahme einholen.
