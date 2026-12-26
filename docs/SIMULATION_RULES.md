# Simulationsregeln (M8)

Exakte Beschreibung des implementierten Verhaltens. Quellcode: `src/engine/grid/movement.ts`, `src/engine/thermal/`, `src/engine/materials/combustion.ts`, `src/engine/materials/reactions.ts`.

## Welt

- Raster `width × height`, Standard 192 × 128, wählbar 128 × 96 / 256 × 192. Zulässig 16…1024 je Achse.
- Schwerkraft zeigt nach +y (unten). Weltränder sind geschlossen (wirken wie feste Wände).
- Fester Zeitschritt Δt = 1/30 s Modellzeit. 1 Zelle = 1 cm Kantenlänge, Zellvolumen 1 cm³ (für Masse und Wärmeleitung).
- Luft (ID 0) ist ein passives, verdrängbares Medium und wird selbst nicht bewegt.

## Bewegung

Jede Bewegung ist ein **Tausch** zweier Zellen inklusive aller Zustandsfelder (Material, Temperatur, latente Wärme, Masse, Flags, Brennstoff, Farbvariante). Dadurch bleibt der Bestand jedes Materials durch Bewegung exakt erhalten.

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

## Schrittreihenfolge

1. Befehle (Werkzeuge, Bauteile, Undo …), dann Signale auswerten und Aktoren stellen · 2. Bewegung · 3. Kontaktregeln (derzeit keine) · 4. Verbrennung · 5. Geschlossene Räume: Druck, Luftausgleich, Siedegleichgewicht · 6. Elektrisches Netz, Wellen und Fluidnetz (gekoppelt), Rohrinhalt bewegen · 7. Wärmeleitung inkl. Phasenwechsel · 8. Bestand/Bilanz, danach Messwerte abtasten und aufzeichnen.

## Wärme

**Zustand.** Jede Zelle hat Temperatur T (K), latente Wärme q (J, Fortschritt auf einem Phasenwechsel-Plateau) und Masse m (kg). Gezeichnete Zellen erhalten m = Dichte × 1 cm³ (Dampf: `paintDensity`) und die Zeichentemperatur des Materials.

**Enthalpie.** E = m · (h₀ + c · T) + q. Der Offset h₀ je Material wird so berechnet, dass E an jedem Phasenübergang stetig ist (Wasser bei 100 °C + L = Dampf bei 100 °C). Die Bilanz summiert E über alle Zellen.

**Energie zuführen** (`addEnergy`). Unterhalb eines Übergangs steigt T mit ΔT = ΔE/(m·c). Erreicht T die Übergangstemperatur, füllt sich q bei konstanter Temperatur; ist q ≥ m · L, wandelt die Zelle in das Zielmaterial um (gleiche Masse, gleiche Enthalpie) und überschüssige Energie erwärmt weiter. Abkühlen verläuft spiegelbildlich (q leert sich zuerst). Dadurch kein Flackern am Siedepunkt.

**Leitung.** Für jedes Paar orthogonaler Nachbarn a, b: Leitwert G = K · d · 2λₐλ_b/(λₐ+λ_b) mit K = 200 (Modellbeschleunigung) und d = 1 cm. Fluss P = G · (Tₐ − T_b) · Δt, begrenzt auf 25 % der Energie, die beide Zellen auf ihre gemeinsame Mischtemperatur bringen würde. Alle Flüsse werden aus den Temperaturen zu Tickbeginn berechnet und dann gemeinsam gebucht (reihenfolgeunabhängig, kein Überschwingen).

**Ebenen.** Eine Technikzelle und das Material davor bilden ein Paar mit 4-facher Fläche (`MODEL.contactFaces`), ebenso Rohrwand und Rohrinhalt. Innerhalb einer Ebene gilt die normale Leitung; Wellen und Rohre neben einem Bauteil leiten in dessen Gehäuse. Oberflächenkühlung wirkt auf Technik nur, wo Gas davor steht.

**Oberflächenkühlung.** In neuen Welten an (Weltmenü): jede nicht gasförmige Zelle verliert je Tick q = 2·d²·h·(T − T_U)·Δt mit h = MODEL.surfaceHeatTransfer = 200 W/(m²·K), T_U = 20 °C, begrenzt wie ein Paarfluss (Überschwingschutz). Gase: kein Oberflächenverlust. Summe als „Oberflächen“ gebucht. Ältere Spielstände ohne Angabe laden mit Kühlung.

**Weltgrenzen.** Standard: adiabat. Optional (Weltmenü) tauschen Randzellen mit einer Umgebung von 20 °C, Leitwert 2·K·d·λ je freier Seite; die Summe wird als „Weltgrenzen“ gebucht.

**Werkzeuge Heizen/Kühlen.** Solange gedrückt: ΔT = ±300 K/s × Echtzeit je betroffener Zelle (jede Zelle einmal je Ereignis), ΔE = m·c·ΔT, Temperatur begrenzt auf 5 K … 5000 K. Die tatsächliche Enthalpieänderung wird als externe Energie gebucht; ausgelöste Phasenwechsel als externe Umwandlung.

## Verbrennung

Brennbare Stoffe haben Zündtemperatur, Flammentemperatur, Brenndauer (`burnTicks`) und `chemicalEnergy` (J/kg).

- **Zünden:** nicht brennend, T ≥ Zündtemperatur und mindestens ein orthogonaler Nachbar mit Tag `oxidizer` (Luft). Der Brennstoffvorrat `aux` wird beim ersten Zünden auf `burnTicks` gesetzt.
- **Brennen:** je Tick wird m · chemicalEnergy / burnTicks freigesetzt. Die Zelle nimmt davon höchstens so viel auf, wie sie bis zur Flammentemperatur braucht; der Rest ist Abgasverlust (protokolliert, nicht im Raster). `aux` sinkt um 1.
- **Stärke:** Reiner Sauerstoff am Rand verdreifacht den Abbrand je Tick und hebt die Flammentemperatur um 30 %. Die gesamte Energie bleibt gleich.
- **Glut und Gasflammen** (`heatsNeighbors`): Der Überschuss geht zu gleichen Teilen an die Nachbarn, höchstens bis zur Flammentemperatur.
- **Phasenwechsel** erhalten den Brennstoffrest `aux`.
- **Abzug** (`ventExhaust`): Rauch und Abgas in der obersten Zeile werden durch Umgebungsluft ersetzt und als Austausch mit der Umgebung gebucht.
- **Erlöschen:** kein Oxidationsmittel am Rand (erstickt, z. B. von Wasser umschlossen) oder T < Zündtemperatur − 50 K. Restbrennstoff bleibt erhalten.
- **Ausbrennen:** `aux` = 0 → Umwandlung gemäß gewichteter Produktliste (Holz → 35 % Asche / 65 % Rauch, Öl → Rauch) bei gleicher Temperatur und Masse; die Enthalpiedifferenz zählt zur Verbrennungswärme.

Abschrecken von Lava (Wasser verdampft, Lava erstarrt), Löschen (Wasser entzieht Wärme und erstickt) und Entzünden durch Lava entstehen allein aus diesen Regeln.

## Elektrik (Gleichstrom)

**Topologie** (`ElectricNetwork.rebuild`, nur nach Änderungen an Leitern oder Bauteilen):
- Zusammenhängende Zellen der Elektrik-Ebene mit Tag `conductor` (4er-Nachbarschaft, ohne Bauteilzellen) bilden je einen Knoten.
- Ein zweipoliges Bauteil hat Port A an der ersten und Port B an der letzten Zelle. Ein Port verbindet sich mit der Außenzelle in Achsrichtung: ist sie Leiter, mit dessen Knoten; ist sie ein Port eines anderen Bauteils, der auf diesen Port zeigt, mit diesem Port (Bauteile Stoß an Stoß).
- Masse (1×1) verbindet sich in alle vier Richtungen. Alle Massepunkte bilden gemeinsam den Bezugsknoten.

**Zweige je Bauteil:** Widerstand, Lampe, Heizelement: Leitwert 1/R. Schalter geschlossen 1 mΩ, offen kein Zweig. Sicherung intakt 10 mΩ, ausgelöst kein Zweig. Amperemeter 1 mΩ. Voltmeter und Masse: kein Zweig. Batterie: Norton-Ersatz (Leitwert 1/Rᵢ und Stromquelle U₀/Rᵢ); Verlust wird als I²·Rᵢ berechnet. Netzteil: ideale Spannungsquelle (eigene Stromunbekannte) oder im Konstantstrombetrieb Stromquelle ±I_max. Zerstörte Bauteile: kein Zweig.

**Lösung** (jeden Tick und sofort nach Eingriffen): Netzinseln = über Zweige verbundene Knoten. Je Insel Modifizierte Knotenanalyse mit Bezug Masse (falls in der Insel) sonst einem beliebigen Knoten; Gauß-Elimination mit Pivotsuche und Probe. Singulär → alle Bauteile der Insel „Warnung“, keine Werte, keine Energieflüsse. Danach Betriebsart-Iteration (max. 8): Netzteil über I_max → Konstantstrom; im Konstantstrom über U_soll → Konstantspannung; Batterie, deren Entnahme in diesem Tick ihre Ladung überstiege → für diesen Tick leer (U₀ = 0).

**Buchung je Tick:** Verlustleistung · Δt geht gleichmäßig verteilt als Energie in die Gehäusezellen (`addEnergy`). Batterie: Ladung −= U₀·I·Δt (Laden erhöht sie bis zur Kapazität, Überschuss → Wärme). Netzteil: abgegebene Energie U·I·Δt wird als extern gebucht. Sicherung: 3 Ticks in Folge |I| > I_n → ausgelöst. Vor dem Lösen: Gehäusezelle über der Grenztemperatur → Bauteil dauerhaft zerstört (offen).

**Vorzeichen:** U = V(B) − V(A); I = Strom durch das Bauteil von A nach B; P = aufgenommene Leistung (negativ = Abgabe).

**Eingriffe:** Platzieren belegt drei Zellen beider Technik-Ebenen (dort liegende Leitungen, Wellen und Rohre werden ersetzt, das Material davor bleibt) und ist auf nicht von Bauteilen belegten Zellen innerhalb der Welt möglich. Der Radierer entfernt in Stellung „Technik“ ein berührtes Bauteil vollständig. Eine geladene Batterie bringt ihre Ladung als externe Energie mit bzw. nimmt sie beim Entfernen mit.

## Mechanik

Wellen werden im selben linearen Gleichungssystem wie die Elektrik gelöst (ω ≙ Spannung gegen das Gestell, Drehmoment ≙ Strom, Trägheit ≙ Kapazität):

- Welle: J·(ω − ω₀)/Δt = Σ M, J = Zellen · 1e-7 kg·m² + Bauteile.
- Maschine (Motor/Generator): k = U_N/ω_N, i = (V_A − V_B + k·ω)/R, Moment −k·i. Elektrische und mechanische Leistung unterscheiden sich genau um i²·R.
- Reibschluss (Lager, Maschinenreibung, Bremse, Kupplung, Antrieb): M = clamp(M_max · s/0,01, ±M_max) mit Schlupf s in rad/s. Zustände (haftend/gleitend) werden je Tick iteriert.
- Arbeitslast: M = −P_N/ω_N² · ω. Getriebe: ω_A = i·ω_B, M_B = i·η·M_A (bei Rückspeisung i/η).
- Alle Verluste (Reibung, Schlupf, Getriebe, Last, ½·J·Δω² des Verfahrens) werden Wärme in den Zellen.
- Entfernen, Verschieben und Undo buchen Rotationsenergie als externen Eingriff.

## Fluidnetz

**Topologie.** Rohrzellen verbinden sich mit benachbarten Rohrzellen und mit Rohranschlüssen von Bauteilen. Eine Rohrzelle mit höchstens einer Verbindung ist ein offenes Ende zur Vordergrundzelle an derselben Stelle.

**Kante** a → b: q = G·(p_a − p_b + ρ̄·g·(y_b − y_a)), G = 1/(R·(1 + |q|/q_t)) mit R = 1e6 Pa·s/m³ · relative Zähigkeit und q_t = 3e-5 m³/s. Fester oder granularer Inhalt sperrt.

**Offenes Ende.** Außendruck = ρ·g·h der Flüssigkeit in und über der Zelle (Gasblasen bis 3 Zellen werden übersprungen, unter Decken wird bis 64 Zellen seitlich gesucht). Fester oder granularer Stoff davor sperrt. Angesaugt wird die Zelle davor oder Flüssigkeit bis 2 Zellen daneben oder darüber; an ihre Stelle tritt Umgebungsluft. Ausströmender Stoff schiebt den Inhalt bis zur nächsten Luftzelle weiter; gibt es keine, ist das Ende nur zum Ansaugen offen.

**Bauteile.** Ventil: R/Öffnung². Rückschlagventil: nur A → B. Überdruckventil: ab p_A − p_B > Einstelldruck. Pumpe: q = D·ω − G_i·X (X = Förderhöhe in Pa, D = Fördervolumen/2π, G_i so, dass bei 1500 U/min der Höchstdruck erreicht wird), Wellenmoment −D·X; sinkt der Druck am Saugende auf 0,05 bar absolut, fördert sie entsprechend weniger. Druckbehälter: p = p₀·v/(V − v).

**Transport.** q·Δt/1 cm³ sammelt sich je Kante als Bruchteil. Ab einem ganzen Paket rückt der Inhalt entlang des stärksten Wegs von der Quelle zur Senke um eine Zelle vor; Kreisläufe werden als Ring gedreht. Höchstens 4000 Pakete je Tick.

**Energie.** Strömungsverluste erwärmen den Rohrinhalt bzw. das Bauteil. Σ q·ρ·g·Δh und Σ q·(Flüssigkeitssäule vor den Öffnungen) werden als „Schwerkraft und Wasserstand“ gebucht; die Arbeit des Raumdrucks leistet das Gas selbst.

## Geschlossene Räume

**Raum.** Zusammenhängender Bereich (4 Nachbarn) nicht fester Vordergrundzellen, der den Weltrand nicht berührt. Alles andere steht unter Umgebungsdruck p₀.

**Druck.** p = p₀ · Σ nᵢ / N mit N = Zahl der Gaszellen. Luft: n = m/m₀ · T/T₀. Dampf und teilweise verdampftes Wasser: n = 16 · Dampfanteil · T/T₀ (rund 20 bei 100 °C). Andere Dämpfe entsprechend mit ihrem `gasVolume`. Rauch: n = T/T₀; Brenngas, Wasserstoff, Sauerstoff und Abgas: n = 20 · T/T₀. Höchstens 100 bar.

**Luft.** Im Raum bleibt ihre Masse erhalten und verteilt sich gleichmäßig auf die Luftzellen. Im Freien hat jede Luftzelle die Normalmasse, der Unterschied wird als Umgebungsluft gebucht. Eine leergesaugte Zelle behält 1 Millionstel der Normalmasse.

**Siedepunkt.** Je Stoff 1/T_s = 1/T₀ − (R/L)·ln(p/p₀) mit T₀ = Siedepunkt bei Umgebungsdruck (Wasser 373,15 K). Die Verdampfungswärme folgt aus den Wärmekapazitäten, damit die Enthalpie stetig bleibt. Zellen auf dem Siedeplateau nähern sich T_s je Tick um höchstens die Hälfte des Abstands, verkleinert um die Rückwirkung auf den Druck. In Rohren gilt T_s beim örtlichen Druck.

**Arbeit.** Ausströmendes Volumen kostet das Gas im Raum q·p·Δt, einströmendes verdichtet und erwärmt es. An einer Öffnung wirkt der Raum als Feder mit der Steifigkeit p/N je Zelle.

**Turbine.** q = k·Δp. k ist für Wasser einstellbar und wächst mit √(ρ₀·ρ)/ρ_Zelle für andere Stoffe. Nutzbare Leistung P: Wasser q·Δp; Gas (q/1 cm³)·m·x·c·T·(1 − (p₂/p₁)^(R/c)) mit Dampfanteil x. Wellenmoment 4·η·P/ω_L·(1 − ω/ω_L), nur bei Strömung von A nach B. Die Wellenarbeit wird bei Wasser vom Druckverlust, bei Gas von der Enthalpie des Pakets vor der Turbine abgezogen.

**Verdichten.** Pumpen leisten an Gas und nassem Dampf je geförderter Zelle m·x·c·T·((p₂/p₁)^(R/c) − 1); die Arbeit bremst die Welle und erwärmt das Paket am Saugende. Bei verschlossenem Auslass fließt nichts, also auch keine Verdichtungsarbeit.

**Sonne.** Einstrahlung E·max(0, sin(2πt/Tag)) mal Lichtdurchlass aller Zellen darüber. P = E·Fläche·η. Kennlinie: I = P/Uₙ bis Uₙ, dann linear auf 0 bei 1,15·Uₙ.

**Windrad.** P = ½·1,204·A·v³·0,4·freier Anteil. Moment d·(ω_L − ω), ω_L proportional zu v; die Leistung P gibt es bei ω_L/2. Dreht der Rotor schneller, bremst ihn die Luft.

**Wasserrad.** P = η·|Σ Δm|·g·1 cm/Δt über alle Zellen, die im Tick im Radbereich um eine Zeile sinken, rechts positiv, links negativ. Moment wie beim Windrad.

**Diode.** I = (U − U_F)/R in Pfeilrichtung, sonst 1 nS Restleitwert. Umschalten im selben Durchlauf wie Strombegrenzung und Reibung; ohne eindeutigen Zustand sperren alle Dioden für diesen Tick.

**Wärmetauscher.** Je Anschluss P = G·(T_Rohrinhalt − T_Gehäuse), gerechnet in 32 Teilschritten je Tick, jeder begrenzt wie ein Paarfluss.

## Steuerung

**Signale.** Ein Messwert ist eine Zahl, ein Schaltsignal 0 oder 1, ein Stellsignal 0…1. Verbindungen stehen im Ziel (Quelle, Ausgang, Eingang). Alle Logikbauteile lesen die Ausgänge des vorigen Ticks: eine Stufe je Tick, unabhängig von der Reihenfolge.

**Messung.** Nach jedem Tick werden Messwerte aus dem berechneten Zustand gelesen und mit τ = 0,5 s geglättet. Ist ein Wert unbestimmt, ist das Signal ungültig; Aktoren ohne gültiges Signal sind aus.

**Schwellwertschalter.** Ein < Aus: schaltet unter „Ein“ ein und über „Aus“ aus. Ein > Aus: umgekehrt. Dazwischen bleibt der Zustand.

**Regler.** Stellwert = e/Band + Integral(e/Band)/Nachstellzeit, begrenzt auf 0…1; das Integral läuft an der Grenze nicht weiter.

**Aktoren.** Schalter, Kupplung und Bremse: ein/aus. Ventil: Öffnung × Signal. Antrieb: Solldrehzahl × Signal. Netzteil: Spannung × Signal, bei 0 getrennt. Messwerte können Aktoren nicht direkt steuern.

**Kühler.** Er tauscht mit den Rohrzellen an beiden Anschlüssen (200 W/K) und gibt (2 + Kühlleistung · min(1,5; U/U_Nenn)) W/K · (T − 20 °C) an die Umgebung ab, nie unter 20 °C. Der Lüfter ist elektrisch ein Widerstand; seine Leistung wird Wärme im Gehäuse.

## Kontaktregeln

Datengetrieben in `src/content/materials/reactions.ts`, derzeit leer. Mechanik unverändert aus M1: jedes ungeordnete Nachbarpaar einmal je Tick, erste passende Regel nach Priorität, Umwandlung enthalpieerhaltend.

## Bilanz

`MaterialLedger`:

- Bestand je Material: `Bestand = Start + Werkzeuge + Umwandlung + Umgebungsluft` (exakt, ganzzahlig).
- Masse: `M = M₀ + M_Werkzeuge + M_Umgebungsluft` (Bewegung, Phasenwechsel und Umwandlungen erhalten Masse).
- Energie (alle Ebenen + Batteriespeicher + Rotation + Druckbehälter): `E = E₀ + E_Werkzeuge + E_Verbrennung + E_Grenzen + E_Oberflächen + E_Netzteile + E_Antriebe + E_Umgebungsluft + E_Schwerkraft` (Gleitkomma, relative Abweichung typ. < 1e-12).

Das Bilanzblatt zeigt alle Terme und die Abweichungen; Tests prüfen sie jeden Tick.
