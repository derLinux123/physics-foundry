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
| L11 | ~~Elektrische Stoffwerte ungenutzt~~ | – | ✅ M3 (siehe E-Tabelle; nur Leiter-Tag wirkt) |
| L12 | Zellbasierter Scan kann leichte Musterartefakte erzeugen. | rein visuell | – |

## M2 – Thermodynamik

| # | Vereinfachung | Folge |
|---|---|---|
| T1 | **Wärmeleitung ×200 beschleunigt** (`MODEL.thermalAcceleration`). Bei 1 cm-Zellen wäre echte Leitung im Spiel kaum sichtbar. | Zeitskalen von Erwärmen/Abkühlen sind Modellzeit, nicht real. Energiebeträge sind trotzdem korrekt bilanziert. |
| T2 | **Begrenzter Paarfluss** (≤ 25 % des paarweisen Ausgleichs je Tick), explizites Verfahren. | Kein Überschwingen, aber sehr leitfähige Paare (Metall) gleichen langsamer aus als nach Fourier. |
| T3 | **Keine Strahlung zwischen Zellen, keine Konvektion als Luftströmung.** Abstrahlung und Luftkühlung nach außen nur vereinfacht über die Oberflächenkühlung (T12). | Glühende Lava heizt Nachbarn nur über direkten Kontakt (auch über Luft, die als Leiter wirkt). |
| T4 | **Dampf mit effektiver Leitfähigkeit 20 W/(m·K)** statt 0,025, als Ersatz für Konvektion/Kondensation an Wänden. | Dampf kondensiert an kalten Flächen in sichtbarer Zeit. |
| T5 | **Phasenwechsel bei festen Temperaturen**, druckunabhängig (Sieden immer bei 100 °C). Keine Verdunstung unterhalb des Siedepunkts, keine Unterkühlung. | Wasser bei 99 °C bleibt flüssig; Pfützen trocknen nicht. |
| T6 | **Eine Dampfzelle trägt die Masse einer Wasserzelle** (keine Volumenausdehnung um ×1600). Gezeichneter Dampf hat daher die Masse von Wasser (Modellwert `paintDensity`). | Massenerhalt beim Verdampfen/Kondensieren exakt; Dampfvolumen unrealistisch klein. |
| T7 | **Stein schmilzt bei 1300 K zu Lava** (ein Schmelzpunkt für ein Gesteinsgemisch, kein Erstarrungsbereich). Glas und Metall schmelzen noch nicht. | Metall bleibt bei jeder Temperatur fest. |
| T8 | **Verbrennung vereinfacht:** feste Brenndauer je Zelle, Energiefreisetzung gleichmäßig pro Tick; die Zelle nimmt höchstens bis zur Flammentemperatur auf, der Rest gilt als **Abgasverlust** (verlässt das Modell, protokolliert). Brennstoff bleibt beim Erlöschen erhalten (Wiederzündung möglich). Erlöschen mit 50 K Hysterese unter der Zündtemperatur. | Brennwerte (Holz 16 MJ/kg, Öl 42 MJ/kg) sind Modellwerte; Flammen sind kein eigenes Gas. |
| T9 | **Weltgrenzen standardmäßig adiabat.** Optional Wärmeaustausch mit einer Umgebung von 20 °C über die Randzellen (als „Weltgrenzen“ gebucht). | Ohne Rand kühlt eine Welt nie ab; mit Rand kühlt sie nur über die Ränder. |
| T10 | **Temperaturgrenzen 5 K … 5000 K** für Werkzeuge (Heizen/Kühlen kappt dort, gebucht wird nur die tatsächlich zugeführte Energie). | Keine Plasma-/Tieftemperaturphysik. |
| T12 | **Oberflächenkühlung (Standard in neuen Welten):** Jede nicht gasförmige Zelle gibt über Vorder- und Rückseite der 1 cm dicken Weltscheibe linear Wärme an 20 °C ab, q = 2·A·h·(T − 20 °C) mit h = 200 W/(m²·K) (Modellwert; real 5–25, erhöht als Ausgleich zur ×200 beschleunigten Wärmeleitung). Keine T⁴-Abstrahlung, kein Materialeinfluss. Gase sind ausgenommen, damit warmes Gas nur über Wände abkühlt. Als „Oberflächen“ gebucht, abschaltbar im Weltmenü. | Dauerverbraucher (Lampe, Heizelement) pendeln sich bei einer festen Temperatur ein. Gemessen mit Kabel nach 15 min Modellzeit: Heizelement 100 W frei in Luft ≈ 200 °C; im 19×8-Wasserbecken erwärmen 100 W auf ≈ 36 °C, 300 W auf ≈ 68 °C; 1 kW erzeugt Dampf, das Heizelement überhitzt dabei aber nach einigen Minuten. |
| T13 | **Kabel** ist eine über die Zelle gemittelte Kupferader 1,5 mm² mit Mantel (λ = 6 W/(m·K), isotrop). Massives Kupfer (λ = 400) bleibt für Stromschienen und Kühlkörper. | Wärme läuft entlang von Kabeln trotzdem schneller als real (×200), aber kaum noch von Bauteil zu Bauteil. |
| T11 | **Glühfarbe und Temperaturansicht** sind Darstellung (Farbskala), keine Strahlungsberechnung. | – |
| T14 | Undo stellt auch das Wärmefeld wieder her; die Differenz wird als externer Eingriff gebucht. | – |

## M3 – Elektrik (Gleichstrom)

| # | Vereinfachung | Folge |
|---|---|---|
| E1 | **Leitungen sind ideal.** Zusammenhängende Kupfer-/Metallzellen bilden einen Knoten ohne Widerstand; der spezifische Widerstand im Katalog wird nicht verwendet. | Kein Spannungsabfall und keine Erwärmung in Leitungen; ein Kurzschluss über Draht belastet nur Quellen und Bauteile. |
| E2 | **Nur Materialien mit Tag `conductor` leiten** (Kupfer, Metall). Wasser, Erde, Lava usw. sind elektrisch isolierend. | Kein Strom durch Wasser, kein Stromschlag. |
| E3 | **Bauteile sind feste 3×1-Körper** (Masse 1×1) mit Ports an den Enden, die nur in Achsrichtung verbinden. Bauteile bewegen sich nicht, schmelzen nicht und werden von Werkzeugen nicht übermalt; der Radierer entfernt sie ganz. | Kein Fallen oder Mitreißen von Bauteilen. |
| E4 | **Konstante Kennlinien:** Lampe und Heizelement sind konstante Widerstände R = Uₙ²/Pₙ (kein Kaltwiderstand der Glühwendel). Licht wird vollständig im Lampengehäuse zu Wärme (und über die Oberflächenkühlung abgegeben). | Lampenhelligkeit ist P/Pₙ, keine Strahlung. |
| E5 | **Batterie:** konstante Leerlaufspannung bis leer, fester Innenwiderstand, keine Selbstentladung, keine Temperaturabhängigkeit. Laden über Vollladung hinaus wird im Gehäuse zu Wärme. Eine Restladung kleiner als die Entnahme eines Ticks bleibt ungenutzt. | Spannung bricht am Ende abrupt ein. |
| E6 | **Netzteil ideal** (kein Innenwiderstand) mit Konstantstrom-Betrieb oberhalb der Strombegrenzung. Kurzgeschlossene oder parallel geschaltete ideale Quellen ergeben ein singuläres Gleichungssystem → Warnstatus, keine Werte, keine Energie. | Parallele Netzteile gleicher Spannung sind nicht erlaubt; Batterien (mit Innenwiderstand) schon. |
| E7 | **Modellwiderstände:** geschlossener Schalter 1 mΩ, intakte Sicherung 10 mΩ, Amperemeter 1 mΩ; Voltmeter ideal (unendlicher Innenwiderstand). | Minimale Abweichung von idealisierten Lehrbuchwerten (z. B. 12 V / 6,001 Ω). |
| E8 | **Sicherung** löst nach 3 Ticks (0,1 s) über Auslösestrom aus (keine I²t-Kennlinie). | – |
| E9 | **Übertemperatur** (Gehäuse über Grenzwert, z. B. Netzteil 127 °C, Widerstand 327 °C) zerstört ein Bauteil dauerhaft (offen). Sehr große Leistungen können eine Gehäusezelle in einem Tick weit über 5000 K erhitzen, bevor das Bauteil öffnet. | Energie bleibt korrekt gebucht; Temperaturen sind dann unrealistisch. |
| E10 | **Alle Massepunkte sind verbunden** (gemeinsamer Bezug). Potentiale werden nur in Netzinseln mit Masse angezeigt; Spannungen an Bauteilen gelten immer. | – |
| E12 | **Ströme in Leitungen** sind nur anzeigbar, wo sie eindeutig aus den Bauteilströmen folgen (baumförmiges Leitungsstück, höchstens eine Masse daran). In Maschen ist die Aufteilung bei idealen Leitern unbestimmt; dort werden keine Strompunkte gezeigt. Das Tempo der Punkte ist logarithmisch und nur qualitativ. | Anzeige, keine Physik. |
| E13 | **Verschieben/Drehen** ist ein externer Eingriff: alte Gehäusezellen werden Luft, neue Zellen werden ersetzt (Material dort geht wie beim Malen verloren), die Gehäusetemperatur wird mitgenommen. Nachgezogene Leitungen sind einfache L-Wege und können andere Leitungen berühren (Vorschau zeigt sie). | Alles als „Werkzeuge“ gebucht. |
| E11 | **Quasistatisch:** Das Netz wird jeden Tick als Gleichstromnetz gelöst; keine Kapazitäten, Induktivitäten, Ein-/Ausschaltvorgänge, kein Wechselstrom. | Schaltvorgänge wirken sofort. |

## M4 – Mechanik

| # | Vereinfachung | Folge |
|---|---|---|
| W1 | **Wellen sind starr, masselos gelagert und unzerbrechlich.** Zusammenhängende Wellenzellen haben eine gemeinsame Drehzahl. | Keine Torsion, kein Wellenbruch, keine Höchstdrehzahl; das übertragene Moment entlang einer Welle wird nicht angezeigt. |
| W2 | **Knicke und Abzweigungen** wirken wie verlustfreie Winkelgetriebe 1:1, der Drehsinn wird dabei durchgereicht. | Wellen lassen sich wie Leitungen verlegen; Drehsinn um Ecken ist Vereinbarung. |
| W3 | **Reibung ist konstantes Moment** (Lager, Maschinen, Bremse, Kupplung). Unter 0,01 rad/s Schlupf wächst es linear (regularisierte Haftreibung). | Eine haltende Bremse kriecht mit höchstens 0,1 U/min. Keine Losbrechmomente. |
| W4 | **Implizites Euler-Verfahren** (Δt = 1/30 s), stabil für jede Trägheit. Es entzieht der Drehung je Tick ½·J·(Δω)²; dieser Betrag wird als Wärme in Welle und Gehäuse gebucht. | Anlauf und Abbremsen haben kleine zusätzliche Verluste (bei 1 s Anlaufzeit rund 1–2 %); die Energiebilanz bleibt exakt. |
| W5 | **Motor = Generator:** Gleichstrommaschine mit konstanter Erregung, i = (U − k·ω)/R, M = k·i. Keine Induktivität, keine Eisenverluste, kein Kommutator. | Anlaufstrom springt sofort auf U/R. |
| W6 | **Antrieb** ist eine externe Quelle mit Solldrehzahl und Momentgrenze, bis Turbinen existieren (M6). Seine Arbeit wird als „Antriebe“ gebucht. | – |
| W7 | **Getriebe** drehen auf beiden Seiten im gleichen Sinn; Verlust = (1 − η) der übertragenen Leistung, kein Leerlaufverlust. Widersprüchliche parallele Getriebe blockieren. | – |
| W8 | **Verbinden verschieden schneller Wellen** ist ein unelastischer Stoß: Drehimpuls bleibt erhalten, die Energiedifferenz wird Wärme. | – |
| W9 | Ist das gekoppelte Netz unlösbar (z. B. kurzgeschlossene ideale Quelle an derselben Maschine), behält die Welle ihre Drehzahl. | Warnstatus, keine erfundenen Werte. |
| W10 | **Darstellung in Zeitlupe:** Rillen und Drehmarken laufen logarithmisch zur Drehzahl um. | Die echte Drehzahl steht in Inspektor und Mechanikansicht. |

## Bedienung / Plattform

- Undo stellt den Weltzustand *vor* der Operation wieder her, inklusive der seither gelaufenen Simulation (kein Rückwärtsrechnen von Physikticks). Max. 30 Schritte; nicht gespeichert.
- Zwei-Finger-Geste: Striche jünger als 300 ms werden verworfen, ältere bleiben erhalten.
- Auswahl, Kopieren, Einfügen, Drehen, Spiegeln, Raster-Einrasten und Port-Markierungen (Bible §3.2) sind noch nicht umgesetzt; sie werden mit den Bauteilen (ab M3/M4) sinnvoll.
- Simulation läuft im Hauptthread (siehe ARCHITECTURE.md).
- iOS kann IndexedDB-Daten entfernen → Export als Backup nutzen.
