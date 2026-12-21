# Modellgrenzen und bewusste Vereinfachungen

Physics Foundry ist ein Spielmodell. Größen sind Modellwerte und nicht für reale Sicherheitsnachweise oder Auslegung geeignet (Bible §1.2).

## Stand nach M2

| # | Vereinfachung | Folge | Status / geplante Auflösung |
|---|---|---|---|
| L1 | ~~Keine Thermodynamik~~ | – | ✅ gelöst in M2 (Wärmefeld) |
| L2 | ~~Reaktionen qualitativ~~ | – | ✅ M2: Abschrecken, Löschen, Entzünden entstehen aus Wärme; Verbrennung setzt `chemicalEnergy` frei |
| L3 | **Umwandlungen erben die Masse der Zelle.** 1 Holzzelle (0,6 g) wird zu 1 Rauch- oder Aschezelle mit 0,6 g. Die Bewegung nutzt die Materialdichte, nicht die Zellmasse. | Masse ist exakt erhalten, aber eine Rauchzelle trägt mehr Masse, als ihre Dichte nahelegt. | Gas-/Stoffmengenmodell (M8) |
| L4 | **Sauerstoff wird nicht verbraucht.** Verbrennung braucht Kontakt zu einem Oxidationsmittel (Luft); ohne Luftkontakt erstickt sie. Die Luft selbst bleibt unverändert. | Ein geschlossener Behälter mit viel Luft brennt beliebig lange; Brand in Luftblase wird nicht durch O₂-Mangel begrenzt. | Gasmodell (M8) |
| L5 | **Luft ist passiv und unbegrenzt verdrängbar**, kein Druck, kein Vakuum. | Kein Unterdruck, keine Strömung durch Luftbewegung. | Gas-/Druckmodell (M5/M8) |
| L6 | **Bewegung ohne Trägheit**, höchstens eine Zelle pro Tick. | Fallen wirkt gleichförmig langsam. | evtl. Geschwindigkeitsfeld |
| L7 | **Flüssigkeitsausbreitung** ohne Druckausgleich. | Kein U-Rohr-Ausgleich. | Fluidnetz M5 |
| L8 | **Rauch bleibt dauerhaft.** Dampf kondensiert jetzt unter 100 °C. | Rauch sammelt sich an der Decke. | offene Ränder/Abzug später |
| L9 | **Auftrieb unabhängig von der Temperatur.** Gase steigen nach fester Materialdichte (Rauch 0,9, Dampf 0,6 kg/m³); heiße Luft steigt nicht. | Keine Konvektion als Wärmetransport; Wärme über Flammen breitet sich nur durch Leitung aus. | Temperaturabhängige Dichte/Konvektion nach Profiling |
| L10 | **Feste Körper sind starr und ortsfest**, inkl. Eis (schwimmt nicht). | – | Mechanik-Erweiterungen (M8) |
| L11 | Elektrische Stoffwerte hinterlegt, aber ungenutzt. | – | M3 |
| L12 | Zellbasierter Scan kann leichte Musterartefakte erzeugen. | rein visuell | – |

## M2 – Thermodynamik

| # | Vereinfachung | Folge |
|---|---|---|
| T1 | **Wärmeleitung ×200 beschleunigt** (`MODEL.thermalAcceleration`). Bei 1 cm-Zellen wäre echte Leitung im Spiel kaum sichtbar. | Zeitskalen von Erwärmen/Abkühlen sind Modellzeit, nicht real. Energiebeträge sind trotzdem korrekt bilanziert. |
| T2 | **Begrenzter Paarfluss** (≤ 25 % des paarweisen Ausgleichs je Tick), explizites Verfahren. | Kein Überschwingen, aber sehr leitfähige Paare (Metall) gleichen langsamer aus als nach Fourier. |
| T3 | **Keine Wärmestrahlung, keine Konvektion.** | Glühende Lava heizt nur über direkten Kontakt (auch über Luft, die als Leiter wirkt). |
| T4 | **Dampf mit effektiver Leitfähigkeit 20 W/(m·K)** statt 0,025, als Ersatz für Konvektion/Kondensation an Wänden. | Dampf kondensiert an kalten Flächen in sichtbarer Zeit. |
| T5 | **Phasenwechsel bei festen Temperaturen**, druckunabhängig (Sieden immer bei 100 °C). Keine Verdunstung unterhalb des Siedepunkts, keine Unterkühlung. | Wasser bei 99 °C bleibt flüssig; Pfützen trocknen nicht. |
| T6 | **Eine Dampfzelle trägt die Masse einer Wasserzelle** (keine Volumenausdehnung um ×1600). Gezeichneter Dampf hat daher die Masse von Wasser (Modellwert `paintDensity`). | Massenerhalt beim Verdampfen/Kondensieren exakt; Dampfvolumen unrealistisch klein. |
| T7 | **Stein schmilzt bei 1300 K zu Lava** (ein Schmelzpunkt für ein Gesteinsgemisch, kein Erstarrungsbereich). Glas und Metall schmelzen noch nicht. | Metall bleibt bei jeder Temperatur fest. |
| T8 | **Verbrennung vereinfacht:** feste Brenndauer je Zelle, Energiefreisetzung gleichmäßig pro Tick; die Zelle nimmt höchstens bis zur Flammentemperatur auf, der Rest gilt als **Abgasverlust** (verlässt das Modell, protokolliert). Brennstoff bleibt beim Erlöschen erhalten (Wiederzündung möglich). Erlöschen mit 50 K Hysterese unter der Zündtemperatur. | Brennwerte (Holz 16 MJ/kg, Öl 42 MJ/kg) sind Modellwerte; Flammen sind kein eigenes Gas. |
| T9 | **Weltgrenzen standardmäßig adiabat.** Optional Wärmeaustausch mit einer Umgebung von 20 °C über die Randzellen (als „Weltgrenzen“ gebucht). | Ohne Rand kühlt eine Welt nie ab; mit Rand kühlt sie nur über die Ränder. |
| T10 | **Temperaturgrenzen 5 K … 5000 K** für Werkzeuge (Heizen/Kühlen kappt dort, gebucht wird nur die tatsächlich zugeführte Energie). | Keine Plasma-/Tieftemperaturphysik. |
| T11 | **Glühfarbe und Temperaturansicht** sind Darstellung (Farbskala), keine Strahlungsberechnung. | – |
| T12 | Undo stellt auch das Wärmefeld wieder her; die Differenz wird als externer Eingriff gebucht. | – |

## Bedienung / Plattform

- Undo stellt den Weltzustand *vor* der Operation wieder her, inklusive der seither gelaufenen Simulation (kein Rückwärtsrechnen von Physikticks). Max. 30 Schritte; nicht gespeichert.
- Zwei-Finger-Geste: Striche jünger als 300 ms werden verworfen, ältere bleiben erhalten.
- Auswahl, Kopieren, Einfügen, Drehen, Spiegeln, Raster-Einrasten und Port-Markierungen (Bible §3.2) sind noch nicht umgesetzt; sie werden mit den Bauteilen (ab M3/M4) sinnvoll.
- Simulation läuft im Hauptthread (siehe ARCHITECTURE.md).
- iOS kann IndexedDB-Daten entfernen → Export als Backup nutzen.
