# Testmatrix

Abnahmetests der Bible §14 und weitere Kerntests. Status: ✅ automatisiert und grün · 🟡 teilweise · ⏳ späterer Meilenstein · 👤 manuell auf echter Hardware nötig.

## Bible-Abnahmetests

| ID | Test | Meilenstein | Status | Umsetzung |
|---|---|---|---|---|
| T01 | Sand über stabilem Untergrund | M1 | ✅ | `tests/integration/movement.test.ts` (Haufen, kein Durchdringen, diagonale Wand dicht) |
| T02 | Wasser/Öl im Dichtefeld | M1 | ✅ | `movement.test.ts` (Schichtung aus invertierter Startlage) |
| T03 | Wärmeaustausch zweier Körper | M2 | ⏳ | |
| T04 | Eis mit Wärmezufuhr | M2 | ⏳ | |
| T05–T08 | DC-Schaltungen | M3 | ⏳ | |
| T09–T10 | Generator/Motor | M4 | ⏳ | |
| T11–T12 | Pumpe, Fluidvolumen | M5 | ⏳ | |
| T13–T14 | Gekoppelte Anlage | M6 | ⏳ | |
| T15 | Hystereseregelung | M7 | ⏳ | |
| T16 | Speichern, Laden, weiterrechnen | M1 | ✅ | `tests/integration/determinism.test.ts` (bitgleich zu ununterbrochenem Lauf) |
| T17 | iPhone Hoch-/Querformat | M0 | 🟡 ✅ emuliert, 👤 echtes Gerät offen | `tests/e2e/layout.spec.ts` (402×874, 874×402, 360×640, iPad, Desktop) |
| T18 | Zwei-Finger-Geste | M0 | 🟡 ✅ emuliert (CDP-Touch), 👤 echtes Gerät offen | `tests/e2e/gesture.spec.ts` |
| T19 | Geschlossene Bilanz | M1 (Zellen) | ✅ für Materiebestand; Energie ⏳ M2 | `tests/conservation/balance.test.ts` (jeden Tick Abweichung = 0) |
| T20 | Offline-Start | M0 | 🟡 ✅ Chromium, 👤 iOS-Home-Bildschirm offen | `tests/e2e/offline.spec.ts` |

## Weitere Tests

| Bereich | Datei | Inhalt |
|---|---|---|
| RNG | `tests/unit/rng.test.ts` | Determinismus, Zustandsrundreise, Wertebereich, Nullzustand abgelehnt |
| Registry | `tests/unit/registry.test.ts` | Katalog valide, Fehlerfälle (Duplikat, Luft nicht ID 0, NaN, ungültige Produkte/Regeln) |
| Formen | `tests/unit/shapes.test.ts` | Scheibe, Linie lückenlos, Rechteck, Kreis, Flutfüllung begrenzt |
| Speichern | `tests/unit/serialization.test.ts` | Rundreise, zukünftige Version, kaputtes JSON, falsche Größen, unbekannte Materialien, NaN, Umnummerierung |
| Eingriffe | `tests/unit/serialization.test.ts` | Undo/Redo, Revert, Leeren/Füllen/Radieren gebucht, Eingriffe außerhalb ignoriert |
| Bewegung | `tests/integration/movement.test.ts` | Feststoffe ortsfest, Erde steiler als Sand, Sand sinkt in Wasser, Wasser verteilt sich, Dampf steigt, Ränder geschlossen |
| Reaktionen | `tests/integration/reactions.test.ts` | Lava+Wasser, Abbrand vollständig, keine Selbstentzündung, Stein unbrennbar, Löschen, Lava zündet, brennendes Öl fließt |
| Determinismus | `tests/integration/determinism.test.ts` | gleicher Seed → bitgleich; anderer Seed → anders |
| E2E | `tests/e2e/interaction.spec.ts` | Malen, Pause hält Ticks an, Einzelschritt = +1 Tick, Radieren, Undo, Materialwechsel, Laufen mit Bilanz 0, neue Welt, Speichern/Laden |

## Toleranzen

Alle M1-Tests sind exakt (ganzzahlige Zellbilanz, Abweichung 0). Bewegungs-/Reaktionstests verwenden feste Seeds und Laufzeiten von 60–5000 Ticks; sie prüfen qualitative Endzustände (Pixelbewegung ist keine kalibrierte Fluidanalyse, Bible §14).

## Benchmarks (`npm run bench`, Node 22, x86, 4 Kerne – nicht das iPhone)

| Welt | leer | halb gefüllt | dicht |
|---|---|---|---|
| 192 × 128 | 0,32 ms/Tick | 2,2 ms/Tick | 4,0 ms/Tick |
| 256 × 192 | 0,72 ms/Tick | 4,3 ms/Tick | 7,8 ms/Tick |

Budget bei 30 Ticks/s: 33 ms. Fluidkreislauf und kombiniertes Energienetz folgen mit M5/M6.
