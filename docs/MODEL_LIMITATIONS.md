# Modellgrenzen und bewusste Vereinfachungen

Physics Foundry ist ein Spielmodell. Größen sind Modellwerte und nicht für reale Sicherheitsnachweise oder Auslegung geeignet (Bible §1.2).

## M1 – Materialwelt

| # | Vereinfachung | Folge | Geplante Auflösung |
|---|---|---|---|
| L1 | **Keine Thermodynamik.** `temperature` existiert, bleibt aber konstant 20 °C und wird nicht angezeigt. | Lava kühlt nicht ab, Dampf kondensiert nicht, Wasser gefriert/verdampft nicht durch Temperatur. | M2 Wärmefeld |
| L2 | **Reaktionen sind qualitativ.** Lava+Wasser→Stein+Dampf, Löschen (Wasser→Dampf), Abbrand verbrauchen bzw. setzen keine Energie frei. | Keine Energiebilanz; nur Zellbilanz. Hinweis in der Bilanzanzeige. | M2: Reaktionen über Enthalpie an das Wärmefeld koppeln |
| L3 | **Bilanzgröße ist die Zellanzahl**, nicht Masse. 1 Holzzelle → 1 Asche- oder Rauchzelle trotz verschiedener Dichten. | Masse ist bei Reaktionen nicht erhalten. | M2: Masse/Stoffmenge pro Zelle, wo nötig |
| L4 | **Verbrennung ohne Sauerstoff.** Brennbares brennt auch in geschlossenen Behältern ab. | Ersticken von Bränden nicht möglich. | späteres Gasmodell (M8) |
| L5 | **Luft ist passiv und unbegrenzt verdrängbar**, kein Druck, kein Vakuum. Leere Zellen und Luft sind in M1 dasselbe. | Kein Unterdruck, keine Strömung durch Luftbewegung. | Gas-/Druckmodell (M5/M8) |
| L6 | **Bewegung ohne Trägheit.** Höchstens eine Zelle pro Tick (≈ 0,3 m/s bei 1 cm/Zelle und 30 Ticks/s), keine Beschleunigung. | Fallen wirkt gleichförmig langsam. | evtl. Geschwindigkeitsfeld nach Profiling |
| L7 | **Flüssigkeitsausbreitung** ist ein seitlicher Zufallsschritt (`dispersion`), kein Druckausgleich. Kommunizierende Gefäße gleichen sich nur über Rieseln aus, nicht über Druck. | Wasser „steigt“ nicht im zweiten Schenkel eines U-Rohrs. | Fluidnetz M5; Rasterdruck evtl. später |
| L8 | **Rauch/Dampf bleiben dauerhaft** (keine Kondensation, kein Zerfall), um Materie nicht verschwinden zu lassen. | Gase sammeln sich an der Decke. | M2 (Kondensation); offene Ränder optional |
| L9 | **Rauchdichte 0,9 kg/m³** ist ein Modellwert für warmes Rauchgas, damit Rauch steigt, obwohl es kein Temperaturmodell gibt. | — | M2: Auftrieb aus Temperatur |
| L10 | **Feste Körper sind starr und ortsfest**; kein Bruch, keine Statik. Holz schwimmt nicht. | — | Mechanik-Erweiterungen (M8) |
| L11 | Thermische und elektrische Stoffwerte im Katalog sind hinterlegt, aber **ungenutzt**. | — | M2/M3 |
| L12 | Bewegungsreihenfolge (Scan) ist zellbasiert; trotz zufälliger Zeilenrichtung kann es leichte Musterartefakte geben. | rein visuell | — |

## Bedienung / Plattform

- Undo stellt den Weltzustand *vor* der Operation wieder her, inklusive der seither gelaufenen Simulation (kein Rückwärtsrechnen von Physikticks). Max. 30 Schritte; nicht gespeichert.
- Zwei-Finger-Geste: Striche jünger als 300 ms werden verworfen, ältere bleiben erhalten.
- Auswahl, Kopieren, Einfügen, Drehen, Spiegeln, Raster-Einrasten und Port-Markierungen (Bible §3.2) sind noch nicht umgesetzt; sie werden mit den Bauteilen (ab M3/M4) sinnvoll.
- Simulation läuft im Hauptthread (siehe ARCHITECTURE.md).
- iOS kann IndexedDB-Daten entfernen → Export als Backup nutzen.
