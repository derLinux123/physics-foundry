# Materialkatalog (M1)

Quelle: `src/content/materials/index.ts`. Werte in SI, gerundete Modellwerte. „genutzt“ = in M1 wirksam.

| ID | Schlüssel | Name | Phase | Dichte kg/m³ (genutzt) | Bewegung (genutzt) | c J/(kg·K) | λ W/(m·K) | ρₑ Ω·m | Besonderheiten |
|---|---|---|---|---|---|---|---|---|---|
| 0 | `air` | Luft | Gas | 1,204 | passiv | 1005 | 0,026 | 1e16 | Umgebungsmedium |
| 1 | `sand` | Sand | granular | 1600 (Schütt) | mobility 1, slide 0,9 | 830 | 0,25 | 1e12 | flacher Haufen |
| 2 | `earth` | Erde | granular | 1300 | mobility 1, slide 0,3 | 1200 | 0,5 | 1e3 | steiler Haufen |
| 3 | `ash` | Asche | granular | 600 | mobility 1, slide 0,6 | 840 | 0,1 | 1e10 | Abbrandprodukt |
| 4 | `water` | Wasser | flüssig | 1000 | mobility 1, dispersion 5 | 4186 | 0,6 | 50 | löscht; Lᶠ 334 kJ/kg, Lᵛ 2257 kJ/kg (ab M2) |
| 5 | `oil` | Öl | flüssig | 900 | mobility 0,85, dispersion 3 | 1970 | 0,15 | 1e12 | brennbar (Entz. 0,14, 90±30 Ticks → Rauch) |
| 6 | `lava` | Lava | flüssig | 2600 | mobility 0,25, dispersion 1 | 1000 | 1,5 | 10 | entzündet; mit Wasser → Stein |
| 7 | `steam` | Dampf | Gas | 0,6 | mobility 0,9, dispersion 3 | 2010 | 0,025 | 1e14 | steigt |
| 8 | `smoke` | Rauch | Gas | 0,9 (Modell) | mobility 0,7, dispersion 2 | 1050 | 0,025 | 1e14 | steigt |
| 9 | `stone` | Stein | fest | 2600 | – | 790 | 2,5 | 1e9 | |
| 10 | `wood` | Holz | fest | 600 | – | 1700 | 0,15 | 1e14 | brennbar (Entz. 0,035, 300±100 Ticks → Asche 35 % / Rauch 65 %) |
| 11 | `glass` | Glas | fest | 2500 | – | 840 | 1,0 | 1e12 | |
| 12 | `metal` | Metall | fest | 7850 | – | 490 | 50 | 1,7e-7 | generischer Stahl |

Bible §5.1 nennt Eis bereits für die Startgruppe. Eis wird bewusst erst mit dem Wärmefeld (M2) aufgenommen, weil Eis ohne Schmelzen ein irreführender Stoff wäre. „Isolator“ folgt mit M3 (Elektrik).

## Neues Material hinzufügen

1. Eintrag in `MATERIALS` ergänzen (Reihenfolge = ID; neue Einträge **hinten** anfügen, `air` bleibt ID 0). Spielstände speichern Schlüssel, daher sind Umnummerierungen verträglich.
2. Pflichtwerte positiv und endlich; feste Stoffe ohne `motion`.
3. Reaktionen in `CONTACT_RULES` über Material oder Tag referenzieren.
4. Tests ergänzen (positiver Fall + Grenzfall) und diese Tabelle aktualisieren.
