# Material- und Bauteilkatalog (M7)

Quelle: `src/content/materials/index.ts`. Werte in SI, gerundete Modellwerte. Seit M2 sind Dichte, Bewegung, Wärmekapazität c und Wärmeleitfähigkeit λ wirksam. Elektrisch wirkt seit M3 nur der Tag `conductor` (ideale Leitung); ρₑ ist hinterlegt, wird aber noch nicht genutzt.

| ID | Schlüssel | Name | Phase | Dichte kg/m³ | c J/(kg·K) | λ W/(m·K) | ρₑ Ω·m | Thermik |
|---|---|---|---|---|---|---|---|---|
| 0 | `air` | Luft | Gas (passiv) | 1,204 | 1005 | 0,026 | 1e16 | Oxidationsmittel, Umgebungsmedium |
| 1 | `sand` | Sand | granular | 1600 (Schütt) | 830 | 0,25 | 1e12 | |
| 2 | `earth` | Erde | granular | 1300 | 1200 | 0,5 | 1e3 | |
| 3 | `ash` | Asche | granular | 600 | 840 | 0,1 | 1e10 | Abbrandprodukt |
| 4 | `water` | Wasser | flüssig | 1000 | 4186 | 0,6 | 50 | < 0 °C → Eis (334 kJ/kg), > 100 °C → Dampf (2257 kJ/kg) |
| 5 | `oil` | Öl | flüssig | 900 | 1970 | 0,15 | 1e12 | brennbar: Zündung 257 °C, Flamme 1027 °C, 42 MJ/kg, 90 Ticks → Rauch |
| 6 | `lava` | Lava | flüssig | 2600 | 1000 | 1,5 | 10 | gezeichnet 1177 °C; < 1027 °C → Stein (400 kJ/kg) |
| 7 | `steam` | Dampf | Gas | 0,6 (Bewegung) | 2010 | 20 (effektiv) | 1e14 | gezeichnet 120 °C mit Masse wie Wasser; < 100 °C → Wasser (unter Druck höher); im geschlossenen Raum rund 20 Zellvolumen |
| 8 | `smoke` | Rauch | Gas | 0,9 (Modell) | 1050 | 0,025 | 1e14 | Verbrennungsprodukt |
| 9 | `stone` | Stein | fest | 2600 | 790 | 2,5 | 1e9 | > 1027 °C → Lava (400 kJ/kg) |
| 10 | `wood` | Holz | fest | 600 | 1700 | 0,15 | 1e14 | brennbar: Zündung 300 °C, Flamme 927 °C, 16 MJ/kg, 300 Ticks → Asche 35 % / Rauch 65 % |
| 11 | `glass` | Glas | fest | 2500 | 840 | 1,0 | 1e12 | |
| 12 | `metal` | Metall | fest | 7850 | 490 | 50 | 1,7e-7 | generischer Stahl, schmilzt noch nicht; **elektrischer Leiter** |
| 13 | `ice` | Eis | fest | 917 | 2100 | 2,2 | 1e7 | gezeichnet −15 °C; > 0 °C → Wasser (334 kJ/kg) |
| 14 | `copper` | Kupfer | fest | 8960 | 385 | 400 | 1,7e-8 | **elektrischer Leiter** (massiv: Stromschiene, Kühlkörper) |
| 15 | `insulator` | Isolierstoff | fest | 1400 | 1000 | 0,2 | 1e14 | trennt Leitungen |
| 16 | `housing` | Bauteilgehäuse | fest | 1500 | 900 | 1,0 | 1e14 | nicht in der Palette; Zellen eines Bauteils, nehmen dessen Verlustwärme auf |
| 17 | `cable` | Kabel | fest | 415 | 800 | 6 | 1,7e-8 | **elektrischer Leiter**; gemittelte Zelle aus Kupferader 1,5 mm² + Mantel, leitet kaum Wärme; Standard des Werkzeugs „Verbinden“ |
| 18 | `shaft` | Welle | fest | 7900 | 500 | 15 | 7e-7 | Edelstahl Ø 1 cm; überträgt Drehung (Tag `shaft`), gilt nicht als elektrischer Leiter |
| 19 | `pipe` | Rohr | fest | 1340 | 385 | 60 | – | Rohrwand über die Zelle gemittelt (Tag `pipe`); der Inhalt liegt im Raster `content` |

Alle anderen Stoffe werden mit 20 °C gezeichnet. Phasenübergänge sind beidseitig gespiegelt hinterlegt (`transitions.above`/`below`); die Registry prüft Übereinstimmung von Temperatur, Ziel und latenter Wärme.

## Bauteile (M3)

Quelle: `src/content/components/index.ts`. Länge 3 Zellen; Port A links, Port B rechts (Drehung 0). Quellen und Voltmeter: B = Pluspol. Parameter im Inspektor änderbar (Bereich in Klammern).

| Schlüssel | Name | Modell | Parameter (Standard) | zerstört ab |
|---|---|---|---|---|
| `supply` | Netzteil | ideale Spannungsquelle mit Strombegrenzung (CV/CC) | U 12 V (0–1000), I_max 10 A (0,01–1000) | 127 °C |
| `battery` | Batterie | U₀ + Rᵢ, Ladung als Energiespeicher | U₀ 12 V, Rᵢ 0,05 Ω, 1 Wh | 147 °C |
| `resistor` | Widerstand | R | 6 Ω (1 mΩ–1 GΩ) | 327 °C |
| `lamp` | Lampe | R = Uₙ²/Pₙ, Helligkeit P/Pₙ | 12 V, 10 W | 527 °C |
| `heater` | Heizelement | R = Uₙ²/Pₙ | 12 V, 100 W | 827 °C |
| `switch` | Schalter | offen / 1 mΩ | – | 127 °C |
| `fuse` | Sicherung | 10 mΩ, löst nach 3 Ticks über I_n aus | I_n 5 A | 327 °C |
| `voltmeter` | Voltmeter | ideal, misst V(B) − V(A) | – | 127 °C |
| `ammeter` | Amperemeter | 1 mΩ, misst I von A nach B | – | 127 °C |
| `ground` | Masse | 1×1, Bezug 0 V, verbindet in alle 4 Richtungen | – | 1727 °C |

### Rohre (M5, M6)

Port A links, Port B rechts (Drehung 0), Anschlüsse rautenförmig.

| Schlüssel | Name | Parameter (Standard) | zerstört ab |
|---|---|---|---|
| `pump` | Pumpe (Wellenanschluss quer zur Mitte) | 1 cm³/U, 100 kPa bei 1500 U/min, J 0,001 kg·m² | 147 °C |
| `valve` | Ventil | Öffnung 100 % | 427 °C |
| `checkvalve` | Rückschlagventil | – | 427 °C |
| `relief` | Überdruckventil | 50 kPa | 427 °C |
| `tank` | Druckbehälter | 300 cm³ | 427 °C |
| `pipegauge` | Druck-/Durchflussmesser | – | 227 °C |
| `turbine` | Turbine (Wellenanschluss quer zur Mitte) | Düse 1 l/min Wasser bei 1 bar, Leerlauf 3000 U/min, η 0,7, J 0,002 kg·m² | 627 °C |
| `exchanger` | Wärmetauscher (Kreis 2: beide Anschlüsse oben) | 50 W/K je Anschluss | 627 °C |
| `cooler` | Kühler (Rohr und Strom) | 60 W/K, Lüfter 12 V / 20 W | 627 °C |

### Steuerung (M7)

| Schlüssel | Name | Vorgabe | Zerstört ab |
|---|---|---|---|
| `tempsensor` | Temperaturfühler | – | 3027 °C |
| `pressuresensor` | Drucksensor | – | 1227 °C |
| `levelsensor` | Füllstandssensor | – | 1227 °C |
| `threshold` | Schwellwertschalter | ein 1, aus 2 | 127 °C |
| `pi` | Regler | Sollwert 1, Abweichung 1, Nachstellzeit 20 s | 127 °C |
| `logic` | Verknüpfung | UND | 127 °C |
| `latch` | Speicher | – | 127 °C |
| `timer` | Zeitglied | 5 s, später einschalten | 127 °C |
| `counter` | Zähler | – | 127 °C |
| `handswitch` | Handsignal | – | 127 °C |

Der Antrieb (`drive`) hat zusätzlich „ausgeschaltet: läuft frei aus / bremst ab“.

Die mechanischen Bauteile (M4) stehen in `src/content/components/index.ts`.

## Neues Material hinzufügen

1. Eintrag in `MATERIALS` ergänzen (Reihenfolge = ID; neue Einträge **hinten** anfügen, `air` bleibt ID 0). Spielstände speichern Schlüssel, daher sind Umnummerierungen verträglich.
2. Pflichtwerte positiv und endlich; feste Stoffe ohne `motion`.
3. Phasenwechsel immer auf beiden Seiten eintragen. Brennbare Stoffe brauchen `chemicalEnergy` und `combustion` mit Flammentemperatur > Zündtemperatur.
4. Kontaktregeln (`CONTACT_RULES`) nur für Effekte, die nicht aus Wärme folgen.
5. Tests ergänzen (positiver Fall + Grenzfall) und diese Tabelle aktualisieren.

Neue Bauteile: Eintrag in `COMPONENTS` mit vorhandenem `model`; ein neues physikalisches Modell braucht eine Stempelung in `src/engine/electric/network.ts` und Tests.
