# Modellgrenzen und bewusste Vereinfachungen

Physics Foundry ist ein Spielmodell. Größen sind Modellwerte und nicht für reale Sicherheitsnachweise oder Auslegung geeignet (Bible §1.2).

## Stand nach M2

| # | Vereinfachung | Folge | Status / geplante Auflösung |
|---|---|---|---|
| L1 | ~~Keine Thermodynamik~~ | – | ✅ gelöst in M2 (Wärmefeld) |
| L2 | ~~Reaktionen qualitativ~~ | – | ✅ M2: Abschrecken, Löschen, Entzünden entstehen aus Wärme; Verbrennung setzt `chemicalEnergy` frei |
| L3 | **Umwandlungen erben die Masse der Zelle.** 1 Holzzelle (0,6 g) wird zu 1 Rauch- oder Aschezelle mit 0,6 g. Die Bewegung nutzt die Materialdichte, nicht die Zellmasse. | Masse ist exakt erhalten, aber eine Rauchzelle trägt mehr Masse, als ihre Dichte nahelegt. | Gas-/Stoffmengenmodell (M8) |
| L4 | **Sauerstoff wird nicht verbraucht.** Verbrennung braucht Kontakt zu einem Oxidationsmittel (Luft); ohne Luftkontakt erstickt sie. Die Luft selbst bleibt unverändert. | Ein geschlossener Behälter mit viel Luft brennt beliebig lange; Brand in Luftblase wird nicht durch O₂-Mangel begrenzt. | Gasmodell (M8) |
| L5 | **Ein Druck je geschlossenem Raum** (R-Tabelle), keine Luftströmung und keine Druckwellen im Raster. Im Freien ist Luft passiv und unbegrenzt verdrängbar. | Kein Wind, keine Explosion beim Öffnen; ein Loch entlastet sofort. | – |
| L6 | **Bewegung ohne Trägheit**, höchstens eine Zelle pro Tick. | Fallen wirkt gleichförmig langsam. | evtl. Geschwindigkeitsfeld |
| L7 | **Flüssigkeitsausbreitung** im Raster ohne Druckausgleich. | Ein gemaltes U-Rohr gleicht sich nicht aus; über Rohre verbundene Becken schon. | Rohre ✅ M5 |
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
| T5 | **Sieden bei einer festen Temperatur je Druck** (100 °C bei Umgebungsdruck, darüber nach Clausius-Clapeyron mit konstanter Verdampfungswärme). Keine Verdunstung unterhalb des Siedepunkts; Dampf richtet sich nach dem Gesamtdruck, nicht nach seinem Teildruck. | Wasser bei 99 °C bleibt im Freien flüssig; Pfützen trocknen nicht. |
| T6 | **Eine Dampfzelle trägt die Masse einer Wasserzelle** (statt des 1600-fachen Volumens; Druckwirkung siehe R2). Gezeichneter Dampf hat daher die Masse von Wasser (Modellwert `paintDensity`). | Massenerhalt beim Verdampfen/Kondensieren exakt; Dampfvolumen unrealistisch klein. |
| T7 | **Stein schmilzt bei 1300 K zu Lava** (ein Schmelzpunkt für ein Gesteinsgemisch, kein Erstarrungsbereich). Glas, Stahl und Kupfer schmelzen noch nicht. | Metall bleibt bei jeder Temperatur fest. |
| T8 | **Verbrennung vereinfacht:** feste Brenndauer je Zelle, Energiefreisetzung gleichmäßig pro Tick; die Zelle nimmt höchstens bis zur Flammentemperatur auf, der Rest gilt als **Abgasverlust** (verlässt das Modell, protokolliert). Brennstoff bleibt beim Erlöschen erhalten (Wiederzündung möglich). Erlöschen mit 50 K Hysterese unter der Zündtemperatur. | Brennwerte (Holz 16 MJ/kg, Öl 42 MJ/kg) sind Modellwerte; Flammen sind kein eigenes Gas. |
| T9 | **Weltgrenzen standardmäßig adiabat.** Optional Wärmeaustausch mit einer Umgebung von 20 °C über die Randzellen (als „Weltgrenzen“ gebucht). | Ohne Rand kühlt eine Welt nie ab; mit Rand kühlt sie nur über die Ränder. |
| T10 | **Temperaturgrenzen 5 K … 5000 K** für Werkzeuge (Heizen/Kühlen kappt dort, gebucht wird nur die tatsächlich zugeführte Energie). | Keine Plasma-/Tieftemperaturphysik. |
| T12 | **Oberflächenkühlung (Standard in neuen Welten):** Jede nicht gasförmige Zelle gibt über Vorder- und Rückseite der 1 cm dicken Weltscheibe linear Wärme an 20 °C ab, q = 2·A·h·(T − 20 °C) mit h = 200 W/(m²·K) (Modellwert; real 5–25, erhöht als Ausgleich zur ×200 beschleunigten Wärmeleitung). Keine T⁴-Abstrahlung, kein Materialeinfluss. Gase sind ausgenommen, damit warmes Gas nur über Wände abkühlt. Als „Oberflächen“ gebucht, abschaltbar im Weltmenü. | Dauerverbraucher (Lampe, Heizelement) pendeln sich bei einer festen Temperatur ein. Gemessen (0.5.0, Kabel, 15 min Modellzeit): Heizelement 100 W frei in Luft ≈ 200 °C; im 19×8-Wasserbecken erwärmen 100 W das Wasser im Mittel auf ≈ 33 °C, 300 W auf ≈ 56 °C; mit 1 kW verdampft es großenteils, danach überhitzt das Heizelement (nach ≈ 6 min). |
| T15 | **Technik und Material** tauschen Wärme über 4 Zellflächen (`MODEL.contactFaces`): Technik gilt als umschlossen. Vor Luft gibt sie zusätzlich Oberflächenwärme ab. | Heizstäbe im Wasser werden gut gekühlt. |
| T13 | **Kabel** ist eine über die Zelle gemittelte Kupferader 1,5 mm² mit Mantel (λ = 6 W/(m·K), isotrop). Massives Kupfer (λ = 400) bleibt für Stromschienen und Kühlkörper. | Wärme läuft entlang von Kabeln trotzdem schneller als real (×200), aber kaum noch von Bauteil zu Bauteil. |
| T11 | **Glühfarbe und Temperaturansicht** sind Darstellung (Farbskala), keine Strahlungsberechnung. | – |
| T14 | Undo stellt auch das Wärmefeld wieder her; die Differenz wird als externer Eingriff gebucht. | – |

## M3 – Elektrik (Gleichstrom)

| # | Vereinfachung | Folge |
|---|---|---|
| E1 | **Leitungen sind ideal.** Zusammenhängende Leiterzellen der Elektrik-Ebene bilden einen Knoten ohne Widerstand; der spezifische Widerstand im Katalog wird nicht verwendet. | Kein Spannungsabfall und keine Erwärmung in Leitungen; ein Kurzschluss über Draht belastet nur Quellen und Bauteile. |
| E2 | **Strom fließt nur in der Elektrik-Ebene** (Kabel, Kupfer, Metall). Kupfer oder Metall im Vordergrund leitet nur Wärme. Wasser, Erde, Lava usw. sind elektrisch isolierend. | Kein Strom durch Wasser, kein Stromschlag. |
| E3 | **Bauteile sind feste 3×1-Körper** (Masse 1×1) mit Ports an den Enden, die nur in Achsrichtung verbinden. Bauteile bewegen sich nicht, schmelzen nicht und liegen hinter dem Material; der Radierer in Stellung „Technik“ entfernt sie ganz. | Kein Fallen oder Mitreißen von Bauteilen; Wasser und Sand fallen an ihnen vorbei. |
| E4 | **Konstante Kennlinien:** Lampe und Heizelement sind konstante Widerstände R = Uₙ²/Pₙ (kein Kaltwiderstand der Glühwendel). Licht wird vollständig im Lampengehäuse zu Wärme (und über die Oberflächenkühlung abgegeben). | Lampenhelligkeit ist P/Pₙ, keine Strahlung. |
| E5 | **Batterie:** konstante Leerlaufspannung bis leer, fester Innenwiderstand, keine Selbstentladung, keine Temperaturabhängigkeit. Laden über Vollladung hinaus wird im Gehäuse zu Wärme. Eine Restladung kleiner als die Entnahme eines Ticks bleibt ungenutzt. | Spannung bricht am Ende abrupt ein. |
| E6 | **Netzteil ideal** (kein Innenwiderstand) mit Konstantstrom-Betrieb oberhalb der Strombegrenzung. Kurzgeschlossene oder parallel geschaltete ideale Quellen ergeben ein singuläres Gleichungssystem → Warnstatus, keine Werte, keine Energie. | Parallele Netzteile gleicher Spannung sind nicht erlaubt; Batterien (mit Innenwiderstand) schon. |
| E7 | **Modellwiderstände:** geschlossener Schalter 1 mΩ, intakte Sicherung 10 mΩ, Amperemeter 1 mΩ; Voltmeter ideal (unendlicher Innenwiderstand). | Minimale Abweichung von idealisierten Lehrbuchwerten (z. B. 12 V / 6,001 Ω). |
| E8 | **Sicherung** löst nach 3 Ticks (0,1 s) über Auslösestrom aus (keine I²t-Kennlinie). | – |
| E9 | **Übertemperatur** (Gehäuse über Grenzwert, z. B. Netzteil 127 °C, Widerstand 327 °C) zerstört ein Bauteil dauerhaft (offen). Sehr große Leistungen können eine Gehäusezelle in einem Tick weit über 5000 K erhitzen, bevor das Bauteil öffnet. | Energie bleibt korrekt gebucht; Temperaturen sind dann unrealistisch. |
| E10 | **Alle Massepunkte sind verbunden** (gemeinsamer Bezug). Potentiale werden nur in Netzinseln mit Masse angezeigt; Spannungen an Bauteilen gelten immer. | – |
| E12 | **Ströme in Leitungen** sind nur anzeigbar, wo sie eindeutig aus den Bauteilströmen folgen (baumförmiges Leitungsstück, höchstens eine Masse daran). In Maschen ist die Aufteilung bei idealen Leitern unbestimmt; dort werden keine Strompunkte gezeigt. Das Tempo der Punkte ist logarithmisch und nur qualitativ. | Anzeige, keine Physik. |
| E13 | **Verschieben/Drehen** ist ein externer Eingriff: Gehäusezellen werden versetzt, das Material davor bleibt, die Gehäusetemperatur wird mitgenommen. Nachgezogene Leitungen sind einfache L-Wege und können andere Leitungen berühren (Vorschau zeigt sie). | Alles als „Werkzeuge“ gebucht. |
| E11 | **Quasistatisch:** Das Netz wird jeden Tick als Gleichstromnetz gelöst; keine Kapazitäten, Induktivitäten, Ein-/Ausschaltvorgänge, kein Wechselstrom. | Schaltvorgänge wirken sofort. |

## M4 – Mechanik

| # | Vereinfachung | Folge |
|---|---|---|
| W1 | **Wellen sind starr, masselos gelagert und unzerbrechlich.** Zusammenhängende Wellenzellen haben eine gemeinsame Drehzahl. | Keine Torsion, kein Wellenbruch, keine Höchstdrehzahl; das übertragene Moment entlang einer Welle wird nicht angezeigt. |
| W2 | **Knicke und Abzweigungen** wirken wie verlustfreie Winkelgetriebe 1:1, der Drehsinn wird dabei durchgereicht. | Wellen lassen sich wie Leitungen verlegen; Drehsinn um Ecken ist Vereinbarung. |
| W3 | **Reibung ist konstantes Moment** (Lager, Maschinen, Bremse, Kupplung). Unter 0,01 rad/s Schlupf wächst es linear (regularisierte Haftreibung). | Eine haltende Bremse kriecht mit höchstens 0,1 U/min. Keine Losbrechmomente. |
| W4 | **Implizites Euler-Verfahren** (Δt = 1/30 s), stabil für jede Trägheit. Es entzieht der Drehung je Tick ½·J·(Δω)²; dieser Betrag wird als Wärme in Welle und Gehäuse gebucht. | Anlauf und Abbremsen haben kleine zusätzliche Verluste (bei 1 s Anlaufzeit rund 1–2 %); die Energiebilanz bleibt exakt. |
| W5 | **Motor = Generator:** Gleichstrommaschine mit konstanter Erregung, i = (U − k·ω)/R, M = k·i. Keine Induktivität, keine Eisenverluste, kein Kommutator. | Anlaufstrom springt sofort auf U/R. |
| W6 | **Antrieb** ist eine externe Quelle mit Solldrehzahl und Momentgrenze, keine Turbine. Seine Arbeit wird als „Antriebe“ gebucht. | – |
| W7 | **Getriebe** drehen auf beiden Seiten im gleichen Sinn; Verlust = (1 − η) der übertragenen Leistung, kein Leerlaufverlust. Widersprüchliche parallele Getriebe blockieren. | – |
| W8 | **Verbinden verschieden schneller Wellen** ist ein unelastischer Stoß: Drehimpuls bleibt erhalten, die Energiedifferenz wird Wärme. | – |
| W9 | Ist das gekoppelte Netz unlösbar (z. B. kurzgeschlossene ideale Quelle an derselben Maschine), behält die Welle ihre Drehzahl. | Warnstatus, keine erfundenen Werte. |
| W10 | **Darstellung in Zeitlupe:** Rillen und Drehmarken laufen logarithmisch zur Drehzahl um. | Die echte Drehzahl steht in Inspektor und Mechanikansicht. |

## M5 – Fluidnetz und Ebenen

| # | Vereinfachung | Folge |
|---|---|---|
| F1 | **Rohrinhalt ist inkompressibel**, auch Gas und Dampf. Elastisch sind nur Druckbehälter. | Keine Druckstöße; Dampf dehnt sich nur rechnerisch in der Turbine aus (R5). |
| F2 | **Ein Paket je Rohrzelle** (1 cm³). Flüsse werden angesammelt, bis ein ganzes Paket weiterrückt; an Abzweigungen nimmt es den Weg mit dem größten Anteil. | Stoffe mischen sich im Rohr nicht; kleine Flüsse sind ruckweise sichtbar. |
| F3 | **Strömungswiderstand ist ein Modellwert:** R = 1e6 Pa·s/m³ je Zelle · Zähigkeit · (1 + q/1,8 l/min). Gemeinsam für alle Rohre, kein Durchmesser. | Druckverlust steigt mit Länge und überproportional mit dem Durchfluss, ist aber nicht zur Auslegung geeignet. |
| F4 | **Rohrenden im Freien** sehen nur das Gewicht der Flüssigkeit darüber, in geschlossenen Räumen zusätzlich den Raumdruck. Im Freien strömt Umgebungsluft nach oder weicht aus („Umgebungsluft“). Findet ausströmender Stoff keinen Platz, sperrt die Öffnung. | – |
| F5 | **Unterdruck ist nur für Pumpen begrenzt:** Am Saugende sinkt der Druck nicht unter 0,05 bar absolut, die Pumpe fördert dann weniger. Dampfblasen in saugenden Rohren entstehen nicht. | – |
| F6 | **Rohre und Behälter platzen nicht.** Überdruckventile begrenzen Druck, sind aber nicht nötig. | – |
| F7 | **Keine Lageenergie im Raster.** Arbeit der Schwerkraft am Rohrinhalt steht als eigene Bilanzzeile. | Bilanz bleibt geschlossen, Fallhöhe im Raster liefert keine Energie. |
| F8 | **Kein Auftrieb durch Temperatur** (Dichte je Stoff konstant). | Kein Thermosiphon; Kreisläufe brauchen eine Pumpe. |
| F9 | **Pumpe:** Verdrängerpumpe mit Leckage proportional zum Druck, Lagerreibung 0,002 N·m. Max. Druck bezieht sich auf 1500 U/min. | Strömungsleistungen sind im Zentimetermaßstab klein (oft unter 5 W). |
| F10 | **Druckbehälter:** isothermes Gaspolster, Vordruck = Umgebung, Inhalt wärmegedämmt; der schwerste Stoff fließt zuerst ab. | Gespeicherter Inhalt behält seine Temperatur. |
| F11 | **Durchführungen sind dicht.** Kabel, Wellen und Rohre gehen durch Wände, ohne ein Loch zu machen. Leitungen kreuzen Rohre und Wellen frei; Wellen und Rohre teilen sich eine Ebene und kreuzen einander nicht. | – |
| F12 | **Druck ohne Bezug:** In einem geschlossenen Kreis ohne Öffnung oder Druckbehälter ist nur die Druckdifferenz bestimmt; die Anzeige zeigt „—“. | Keine erfundenen Werte. |
| F13 | **Flächig gezeichnete Rohrblöcke** (nur über Dateien möglich, die Oberfläche zeichnet eine Zelle breit) kosten viel Rechenzeit: 40 × 40 Zellen ≈ 27 ms/Tick. | Übliche Netze: 1400 Rohrzellen ≈ 2 ms/Tick. |

## M6 – Räume, Turbine, Wärmetauscher

| # | Vereinfachung | Folge |
|---|---|---|
| R1 | **Geschlossen** ist ein Raum, wenn feste Zellen ihn lückenlos umgeben und er den Weltrand nicht berührt. Sand und Flüssigkeit dichten nicht ab. | Ein Kasten, der den Weltrand als Wand benutzt, gilt als offen; ein Siphon hält keinen Druck. |
| R2 | **Dampf wirkt wie rund 20 Zellvolumen je Dampfzelle** (Modellwert `gasVolume`), real wären es etwa 1700. | Druck baut sich langsamer auf, und ein Kessel speichert etwa 80-mal so viel Dampf wie ein echter gleicher Größe. |
| R3 | **Druck wirkt nur auf Rohrenden und den Siedepunkt.** Er bewegt weder Wasser noch Wände im Raster. | Kessel platzen nicht; ab 10 bar Überdruck erscheint nur eine Warnung. Das Modell endet bei 100 bar. |
| R4 | **Gasgemisch vereinfacht:** An einem Rohrende im Gasraum strömt Dampf, sobald er mindestens die Hälfte des Drucks trägt, sonst die Zelle davor. | Zuerst wird meist die Luft aus dem Kessel gedrückt; Reste davon laufen im Kreis mit. |
| R5 | **Turbine:** Düse mit linearem Durchlass, Moment fällt linear bis zur einstellbaren Leerlaufdrehzahl. Nutzbare Arbeit bei Gas: m·c·T·(1 − (p₂/p₁)^(R/c)) mal Wirkungsgrad; der Gegendruck ist mindestens der Dampfdruck des Inhalts hinter der Turbine. | Der Wirkungsgrad bleibt damit nahe der Carnot-Grenze der jeweiligen Temperaturen: bei 1–2 bar nur wenige Prozent. |
| R6 | **Wasserkraft bleibt klein:** 1 m Fallhöhe und 1 l/min sind 0,16 W; der Rohrwiderstand begrenzt den Durchfluss. | Für Wasserkraft braucht es eine weite Düse, niedrige Drehzahl und einen leichtgängigen Generator. |
| R7 | **Wärmetauscher** überträgt nur an den Rohrzellen direkt an seinen Anschlüssen. Sitzt dort ein Bauteil statt eines Rohrs, überträgt dieser Anschluss nichts. | Bei schnellem Durchfluss kondensiert Dampf nur teilweise. |
| R9 | **Wärme verlässt die Welt nur über Oberflächen** (T12), je Zelle 0,04 W/K. Das Kühlwasser erwärmt sich deshalb im Dauerbetrieb. | Mehrere kW Abwärme brauchen ein großes Becken oder einen Kühler (S5). |
| R10 | **In einem geschlossenen Rohrkreis fließt überall gleich viel** (F1). Eine Speisepumpe direkt hinter der Turbine bestimmt daher auch deren Durchfluss. | Ein offenes Sammelbecken dazwischen entkoppelt beide. |
| R8 | **Rauch** zählt im Raumdruck als eine Zelle Gas, unabhängig von seiner Masse. Verbrennung verbraucht weiterhin keinen Sauerstoff. | Ein Feuer im geschlossenen Raum geht nicht aus. |

## M7 – Steuerung, Kühler

| # | Vereinfachung | Folge |
|---|---|---|
| S1 | **Signale sind ideal:** Signalleitungen haben keinen Widerstand, brauchen keinen Strom und keinen Platz im Raster. | Steuerung fällt nicht aus, solange die Bauteile heil sind. |
| S2 | **Eine Logikstufe je Tick** (1/30 s). | Lange Ketten reagieren leicht verzögert, Rückkopplungen sind eindeutig. |
| S3 | **Messwerte sind mit 0,5 s geglättet.** | Sehr kurze Spitzen erscheinen in Sensoren und Diagramm abgeflacht. |
| S4 | **Der Füllstandssensor zählt Flüssigkeitszellen senkrecht über sich.** Dampfblasen zählen nicht mit. | Beim Sieden schwankt der Wert um etwa 1 cm. |
| S5 | **Der Kühler gibt Wärme direkt an 20 °C warme Umgebungsluft außerhalb der Welt ab;** die Luft im Raster bewegt oder erwärmt er nicht. Er wirkt nur auf die Rohrzellen an seinen Anschlüssen. | Die Wärme wird unter „Oberflächen“ gebucht. Unter 20 °C kühlt er nie. |
| S6 | **Kesseldruck im Regelbetrieb schwankt.** Restluft und gemeinsamer Raumdruck (R4) wirken stoßweise. | Im Test zeitweise Einbrüche von 2,5 auf rund 0,5 bar über mehrere Minuten; die Anlage fängt sich selbst wieder. |
| S7 | **Aufzeichnungen** umfassen höchstens 5 Minuten; gespeichert wird nur, welche Messwerte aufgezeichnet werden. | Für längere Reihen CSV exportieren. |

## M8 – Stoffe

| # | Vereinfachung | Folge |
|---|---|---|
| X1 | **Gaszellen enthalten 20 Zellvolumen Gas** (Brenngas, Wasserstoff, Sauerstoff, Abgas). Im Freien dehnen sie sich nicht aus. | Eine gefüllte dichte Kammer steht unter rund 19 bar. |
| X2 | **Sauerstoff wird nicht verbraucht** (wie Luft, L4). Er wirkt nur auf Zellen, die er direkt berührt. | Eine Sauerstoffzelle hilft einem Feuer beliebig lange. |
| X3 | **Glut und Gasflammen heizen nur die vier Nachbarzellen,** höchstens bis zur Flammentemperatur. Der Rest ist Abgasverlust. | Brenner müssen nah am Kessel sitzen. |
| X4 | **Produkte haben nur die Masse des Brennstoffs** (L3), der Sauerstoff aus der Luft fehlt darin. | Abgas trägt weniger Wärme als in Wirklichkeit. |
| X5 | **Wasser im Abgas kondensiert nicht.** | Wasserstoff verbrennt zu Abgas, nicht zu Wasser. |
| X6 | **Flüssigkeiten mischen sich nicht;** jeder Stoff siedet für sich beim Gesamtdruck des Raums, nicht bei seinem Teildruck. | Alkohol und Wasser schichten sich, Destillieren gelingt trotzdem über den Siedepunkt. |
| X7 | **Nur Eisen, Aluminium und Blei schmelzen.** Stahl, Kupfer und Glas bleiben fest, Legierungen gibt es nicht. | Stahl ist der Werkstoff für heiße Kessel und Tiegel. |
| X8 | **Rückströmendes Gas in einer Pumpe** kostet keine Verdichtungsarbeit; der Wirkungsgrad der Verdichtung ist 1. | Kühlkreise sind etwas zu sparsam, bleiben aber unter dem Carnot-Limit. |

## M8 – Sonne, Wind, Wasser

| # | Vereinfachung | Folge |
|---|---|---|
| N1 | **Fläche von Solarzelle und Rotor ist ein Parameter** (Standard 0,1 und 0,3 m²), nicht die gezeichnete Größe. | Die Welt ist nur 1 cm tief; maßstäblich gäbe es Milliwatt. |
| N2 | **Sonne erwärmt nichts,** auch nicht die Solarzelle. Nicht genutztes Licht wird nicht gebucht. | Keine Solarthermie, keine Tageswärme. |
| N3 | **Licht fällt immer senkrecht,** ohne Streuung und Spiegelung. | Schatten liegt genau unter dem Hindernis. |
| N4 | **Wind bewegt keine Stoffe** und wirkt nur auf Windräder. Windschatten reicht 20 Zellen und endet dann abrupt. | Rauch weht nicht weg. |
| N5 | **Das Wasserrad bremst das Wasser nicht.** Es entnimmt höchstens die Fallenergie im Bereich 5 × 5 Zellen; jede Zelle zählt nur für ein Rad. | Leistung im Milliwattbereich. Das Raster kennt keine Lageenergie (F7), deshalb steht der Betrag unter „Schwerkraft“. |
| N6 | **Solarkennlinie stückweise linear,** ohne Temperatureinfluss, mit eingebauter Sperrdiode. | Bestpunkt genau bei Nennspannung. |
| N7 | **Diode mit fester Flussspannung,** ohne Durchbruch in Sperrrichtung. | Zenerdioden gibt es nicht. |

## Bedienung / Plattform

- Undo stellt den Weltzustand *vor* der Operation wieder her, inklusive der seither gelaufenen Simulation (kein Rückwärtsrechnen von Physikticks). Max. 30 Schritte; nicht gespeichert.
- Zwei-Finger-Geste: Striche jünger als 300 ms werden verworfen, ältere bleiben erhalten.
- Auswahl, Kopieren, Einfügen, Drehen, Spiegeln, Raster-Einrasten und Port-Markierungen (Bible §3.2) sind noch nicht umgesetzt; sie werden mit den Bauteilen (ab M3/M4) sinnvoll.
- Simulation läuft im Hauptthread (siehe ARCHITECTURE.md).
- iOS kann IndexedDB-Daten entfernen → Export als Backup nutzen.
