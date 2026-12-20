# Simulationsregeln (M1)

Exakte Beschreibung des implementierten Verhaltens. Quellcode: `src/engine/grid/movement.ts`, `src/engine/materials/reactions.ts`.

## Welt

- Raster `width × height`, Standard 192 × 128, wählbar 128 × 96 / 256 × 192. Zulässig 16…1024 je Achse.
- Schwerkraft zeigt nach +y (unten). Weltränder sind geschlossen (wirken wie feste Wände).
- Fester Zeitschritt Δt = 1/30 s Modellzeit. 1 Zelle = 1 cm Kantenlänge (Modellannahme, in M1 ohne Einfluss).
- Luft (ID 0) ist ein passives, verdrängbares Medium und wird selbst nicht bewegt.

## Bewegung

Jede Bewegung ist ein **Tausch** zweier Zellen inklusive aller Zustandsfelder (Material, Temperatur, Flags, Brenndauer, Farbvariante). Dadurch bleibt der Bestand jedes Materials durch Bewegung exakt erhalten.

Reihenfolge: Zeilen von unten nach oben; innerhalb einer Zeile zufällig (deterministisch) links→rechts oder rechts→links. Jede Zelle bewegt sich höchstens einmal pro Tick; bereits bewegte Zellen können in diesem Tick auch nicht verdrängt werden.

Vor jedem Bewegungsversuch: Mit Wahrscheinlichkeit `1 − mobility` bleibt die Zelle in diesem Tick liegen (Zähigkeit).

**Sinken** (Mover m in Zielzelle t): t ist flüssig oder gasförmig **und** `density(m) > density(t)`.
**Steigen** (Gas leichter als Luft): t ist nicht fest **und** `density(m) < density(t)`.
**Diagonale Schritte** nur, wenn die seitliche Nachbarzelle (x ± 1, y) nicht fest ist → keine Leckage durch diagonale Einpixelwände.

| Phase | Ablauf pro Tick |
|---|---|
| fest | keine Bewegung |
| granular | 1. senkrecht sinken; 2. mit Wahrscheinlichkeit `slide` diagonal nach unten (zufällige Seite zuerst) |
| flüssig | 1. senkrecht sinken; 2. diagonal nach unten; 3. seitlich bis zu `dispersion` Zellen, nur durch Gaszellen geringerer Dichte, zur weitesten erreichbaren Zelle |
| gasförmig | Richtung: leichter als Luft → steigen, sonst sinken. 1. senkrecht; 2. diagonal; 3. mit 50 % seitlich bis `dispersion` Zellen in andere Gase |

Granulate verdrängen Flüssigkeiten/Gase, aber keine Granulate (Haufen tragen). Flüssigkeiten schichten sich nach Dichte (Öl 900 über Wasser 1000). Seitlich tauschen Flüssigkeiten nicht mit anderen Flüssigkeiten (verhindert Durchmischen ohne Dichteursache).

## Reaktionen

### Kontaktregeln

Datengetrieben in `src/content/materials/reactions.ts`. Geprüft wird jedes ungeordnete Paar orthogonaler Nachbarn einmal pro Tick (rechts, unten). Regeln nach Priorität sortiert; die **erste passende** Regel (in beiden Rollenzuordnungen) wird mit ihrer Wahrscheinlichkeit ausgeführt, sonst passiert für dieses Paar nichts. Jede Zelle reagiert höchstens einmal pro Tick. Materialien, die an keiner Regel teilnehmen können, werden übersprungen.

| Regel | Prio | Paar | p/Tick | Wirkung |
|---|---|---|---|---|
| `lava-water-quench` | 30 | Lava + Wasser | 0,2 | Lava → Stein, Wasser → Dampf |
| `water-extinguish` | 20 | brennend + Wasser | 0,6 | Brand gelöscht, Wasser → Dampf |
| `fire-spread` | 10 | brennend + brennbar (nicht brennend) | 1 × Entzündbarkeit | Nachbar entzündet |
| `lava-ignite` | 10 | Lava + brennbar (nicht brennend) | 1 × Entzündbarkeit | Nachbar entzündet |

### Brennen

Brennen ist ein **Zustand** (Flag) einer brennbaren Zelle, keine Materie. Beim Entzünden erhält die Zelle eine Brenndauer `burnTicks ± burnTicksJitter/2`. Pro Tick −1; bei 0 wird die Zelle gemäß gewichteter Produktliste umgewandelt (Holz → 35 % Asche / 65 % Rauch, Öl → Rauch). Brennendes Öl fließt mit seinem Zustand weiter.

Das Werkzeug „Zünden“ entzündet nur brennbare Zellen und wird als externer Eingriff gezählt.

## Bilanz

`MaterialLedger`: für jedes Material gilt jederzeit `Bestand = Start + Werkzeuge + Reaktionen`. Reaktionen ersetzen Zellen 1:1 (Summe der Reaktionsdeltas = 0). Die Bilanzanzeige zeigt die Abweichung; sie muss 0 sein und wird in Tests jeden Tick geprüft.
