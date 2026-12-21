# Materialkatalog (M2)

Quelle: `src/content/materials/index.ts`. Werte in SI, gerundete Modellwerte. Seit M2 sind Dichte, Bewegung, Wärmekapazität c und Wärmeleitfähigkeit λ wirksam; ρₑ (elektrisch) folgt mit M3.

| ID | Schlüssel | Name | Phase | Dichte kg/m³ | c J/(kg·K) | λ W/(m·K) | ρₑ Ω·m | Thermik |
|---|---|---|---|---|---|---|---|---|
| 0 | `air` | Luft | Gas (passiv) | 1,204 | 1005 | 0,026 | 1e16 | Oxidationsmittel, Umgebungsmedium |
| 1 | `sand` | Sand | granular | 1600 (Schütt) | 830 | 0,25 | 1e12 | |
| 2 | `earth` | Erde | granular | 1300 | 1200 | 0,5 | 1e3 | |
| 3 | `ash` | Asche | granular | 600 | 840 | 0,1 | 1e10 | Abbrandprodukt |
| 4 | `water` | Wasser | flüssig | 1000 | 4186 | 0,6 | 50 | < 0 °C → Eis (334 kJ/kg), > 100 °C → Dampf (2257 kJ/kg) |
| 5 | `oil` | Öl | flüssig | 900 | 1970 | 0,15 | 1e12 | brennbar: Zündung 257 °C, Flamme 1027 °C, 42 MJ/kg, 90 Ticks → Rauch |
| 6 | `lava` | Lava | flüssig | 2600 | 1000 | 1,5 | 10 | gezeichnet 1177 °C; < 1027 °C → Stein (400 kJ/kg) |
| 7 | `steam` | Dampf | Gas | 0,6 (Bewegung) | 2010 | 20 (effektiv) | 1e14 | gezeichnet 120 °C mit Masse wie Wasser; < 100 °C → Wasser |
| 8 | `smoke` | Rauch | Gas | 0,9 (Modell) | 1050 | 0,025 | 1e14 | Verbrennungsprodukt |
| 9 | `stone` | Stein | fest | 2600 | 790 | 2,5 | 1e9 | > 1027 °C → Lava (400 kJ/kg) |
| 10 | `wood` | Holz | fest | 600 | 1700 | 0,15 | 1e14 | brennbar: Zündung 300 °C, Flamme 927 °C, 16 MJ/kg, 300 Ticks → Asche 35 % / Rauch 65 % |
| 11 | `glass` | Glas | fest | 2500 | 840 | 1,0 | 1e12 | |
| 12 | `metal` | Metall | fest | 7850 | 490 | 50 | 1,7e-7 | generischer Stahl, schmilzt noch nicht |
| 13 | `ice` | Eis | fest | 917 | 2100 | 2,2 | 1e7 | gezeichnet −15 °C; > 0 °C → Wasser (334 kJ/kg) |

Alle anderen Stoffe werden mit 20 °C gezeichnet. Phasenübergänge sind beidseitig gespiegelt hinterlegt (`transitions.above`/`below`); die Registry prüft Übereinstimmung von Temperatur, Ziel und latenter Wärme.

„Isolator“ folgt mit M3 (Elektrik).

## Neues Material hinzufügen

1. Eintrag in `MATERIALS` ergänzen (Reihenfolge = ID; neue Einträge **hinten** anfügen, `air` bleibt ID 0). Spielstände speichern Schlüssel, daher sind Umnummerierungen verträglich.
2. Pflichtwerte positiv und endlich; feste Stoffe ohne `motion`.
3. Phasenwechsel immer auf beiden Seiten eintragen. Brennbare Stoffe brauchen `chemicalEnergy` und `combustion` mit Flammentemperatur > Zündtemperatur.
4. Kontaktregeln (`CONTACT_RULES`) nur für Effekte, die nicht aus Wärme folgen.
5. Tests ergänzen (positiver Fall + Grenzfall) und diese Tabelle aktualisieren.
