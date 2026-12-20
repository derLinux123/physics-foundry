# PHYSICS FOUNDRY
## Product Bible v1.0 — Freie Physik- und Engineering-Sandbox

**Status:** Entwicklungsgrundlage für Claude Code  
**Arbeitstitel:** Physics Foundry (frei änderbar)  
**Zielplattform:** iPhone 16 Pro und neuere Smartphones, iPad, Desktop-Browser  
**Produktform:** installierbare, offline nutzbare Progressive Web App (PWA)  
**Stand:** 20. Dezember 2026  
**Dokumentsprache:** Deutsch; Quellcode, APIs und technische Bezeichner Englisch

---

# 1. Vision

Physics Foundry ist ein zweidimensionales, pixelbasiertes virtuelles Physiklabor. Der Spieler erschafft eigene Systeme aus Materialien, Energiequellen, mechanischen Körpern und technischen Bauteilen. Die Simulation bestimmt, was passiert.

Es gibt kein vorgeschriebenes Experiment, keinen notwendigen Lösungsweg und keine fest vorprogrammierten Kraftwerke. Der Spieler soll aus universellen Bausteinen eine Vorrichtung bauen können, die der Entwickler selbst nie vorausgesehen hat.

Der langfristige Anspruch ist eine Verbindung aus Falling-Sand-Sandbox, Thermodynamik, Elektrotechnik, Mechanik und Automatisierung. Das Spielprinzip ist eine freie, visuelle Sandbox. Erscheinungsbild, Benutzeroberfläche, Texte, Assets, Materialrezepte und Mechanikdesign werden eigenständig entwickelt.

**Die zentrale Frage:** Kann der Spieler eine funktionierende Maschine entwickeln, nur indem er versteht, wie die simulierte Welt funktioniert?

## 1.1 Kernversprechen

- Jedes eigene Experiment beginnt auf einer leeren oder selbst gestalteten Fläche.
- Materialeigenschaften und lokale Wechselwirkungen bestimmen die Ergebnisse.
- Technische Anlagen werden aus Komponenten konstruiert, nicht aus fertigen Anlagen-Templates.
- Energie muss erzeugt, übertragen, gespeichert, umgewandelt und abgeführt werden.
- Ein vorhandener Generator funktioniert nur mit einem mechanischen Antrieb.
- Eine Dampfmaschine funktioniert nur mit geeignetem Druckgefälle und Energiezufuhr.
- Eine Wärmepumpe bzw. ein Kühlsystem benötigt Arbeit, um Wärme gegen ein Temperaturgefälle zu transportieren.
- Eine elektronische Steuerung muss auf Sensoren und gültige Signalwege reagieren.
- Experimente sind nachvollziehbar: Messwerte, Zeitverläufe und verschiedene Ansichtsmodi erklären das Verhalten.
- Fehler sind Teil des Spiels: Überlast, Überhitzung, Leckage, blockierte Wellen, Kurzschlüsse und Druckverluste sollen aus dem Modell entstehen.

## 1.2 Nicht-Ziele

- Keine Kopie eines bestehenden Spiels, keine übernommenen Level oder Assets.
- Kein Storyzwang, keine Pflichtmissionen, kein Freischaltbaum.
- Kein künstlicher Ressourcen-Grind, keine Wartezeiten oder Werbung als Spielmechanik.
- Kein professionelles CFD-, FEM-, SPICE- oder Kraftwerksauslegungswerkzeug. Physikalische Größen sind modellhaft; die Ergebnisse sind nicht für reale Sicherheitsnachweise oder technische Dimensionierung gedacht.
- Kein Anspruch, alle physikalischen und chemischen Prozesse der realen Welt exakt abzubilden.
- Kein Multiplayer, kein Serverzwang und keine Benutzerkonten im MVP.
- Keine 3D-Engine.

# 2. Spielphilosophie: Emergenz statt Skripte

## 2.1 Die drei Ebenen des Spiels

1. **Materialwelt:** Sand, Flüssigkeiten, Gase, feste Stoffe, Wärme und Materialumwandlungen.
2. **Technische Systeme:** elektrische Netze, Leitungen, Druckkörper, mechanische Antriebe, Maschinen und Energieumwandler.
3. **Steuerung:** Sensoren, Schalter, Logik, Sollwerte und Rückkopplungen.

Alle drei Ebenen teilen eine Welt und können sich gegenseitig beeinflussen.

Beispiel: Ein Spieler zeichnet einen Wasserbehälter, erhitzt ihn, baut einen Dampfpfad zu einer Turbine, koppelt diese an einen Generator und verbindet ihn mit einem elektrischen Verbraucher. Der Verbraucher wandelt einen Teil der Elektrizität in Wärme um. Über Sensoren reguliert der Spieler die Kühlung oder den Durchfluss.

Das Kraftwerk ist keine Sonderfunktion. Es entsteht aus der Kombination generischer Systeme.

## 2.2 Regeln für jede neue Funktion

Eine Funktion ist als allgemeines Material, Werkzeug, Bauteil oder physikalisches Gesetz zu implementieren. Sie darf nicht nur für einen einzelnen Versuchsaufbau existieren.

**Unzulässig:** Eine Prüfung, ob Wasser, Turbine und Generator in einer vorgegebenen Anordnung stehen, um anschließend pauschal Strom zu liefern.

**Zulässig:** Eine Turbine nimmt anhand ihrer Anschlüsse einen Fluidstrom und ein Druckgefälle auf, liefert begrenzte Wellenleistung und koppelt diese an eine Welle. Ein Generator liefert abhängig von seiner Drehzahl, seinem elektrischen Zustand und der Last Leistung. Ein Aufbau mit falscher Flussrichtung, unzureichendem Druck oder fehlender Kopplung liefert kein sinnvolles Ergebnis.

## 2.3 Freiheit und Grenzen

Nicht jede physikalische Wirkung muss aus einzelnen Pixeln auf atomarer Ebene hervorgehen. Komplexe Komponenten wie eine Pumpe oder ein Generator dürfen als allgemeine makroskopische Bauteile modelliert werden. Entscheidend ist, dass ihre Schnittstellen und Eigenschaften unabhängig und kombinierbar sind.

Versuchsbeispiele in dieser Bible sind interne Abnahmetests. Sie werden nicht als vorgeschriebene Spiellevel implementiert. Spätere freiwillige Lernhilfen können auf einzelne Regeln hinweisen, ohne den Aufbau vorzuschreiben.

# 3. Benutzeroberfläche und Bedienung

## 3.1 Designrichtung

Eigenständiges, aufgeräumtes technisches Labor. Dunkle neutrale Oberfläche, zurückhaltende kontrastreiche Farben, scharfe Pixelwelt, klare Symbole und gut lesbare technische Beschriftungen. Die Welt ist der Hauptinhalt, nicht die Menüstruktur.

### Hauptansicht

- Zeichenfläche füllt möglichst viel Bildschirm.
- Kompakte Leiste: Play/Pause, Einzelschritt, Geschwindigkeit, Undo, Messansicht.
- Material- und Bauteilpalette nach Kategorien; einklappbar.
- Kontextinspektor für das gewählte Element oder Bauteil.
- Messwerte in einer optionalen Leiste oder einem verschiebbaren Messfenster.
- Keine dauerhaft geöffneten großen Statistikpanels auf Smartphones.

## 3.2 Mobile Interaktion

- Ein Finger zeichnet, platziert oder wählt abhängig vom aktiven Werkzeug.
- Zwei Finger verschieben und zoomen die Welt; Beginn einer Mehrfingergeste beendet einen laufenden Pinselstrich.
- Explizites Hand-Werkzeug zum Verschieben mit einem Finger.
- Pinseldurchmesser einstellbar; Linie, Rechteck, Kreis, Füllwerkzeug.
- Radierer, Materialpipette, Auswahl, Kopieren, Einfügen, Drehen und Spiegeln.
- Bauteile rasten optional am Zellraster ein.
- Optionale Port-Markierungen und Verbindungsvorschau.
- Simulation kann beim Aufbau pausiert werden; Editieren funktioniert auch im laufenden Betrieb.
- CSS safe-area-inset, dynamische Viewport-Höhe, Orientierung und Device Pixel Ratio korrekt behandeln.
- Hochformat und Querformat ohne abgeschnittene Menüs; keine erzwungene Orientierung.
- Touch-Ziele mindestens ca. 44 CSS-Pixel, soweit sinnvoll.

## 3.3 Inspektionsmodi

| Ansicht | Inhalt |
|---|---|
| Material | Normale Pixelwelt |
| Temperatur | Farbskala plus numerischer Messwert |
| Druck | Überdruck/Absolutdruck, sofern modelliert |
| Strömung | Pfeile der Flussrichtung und Stärke |
| Elektrik | Spannungen relativ zum Bezugsknoten, Stromrichtung, Leistung |
| Mechanik | Drehzahlen, Drehrichtungen, Drehmomente |
| Logik | Digitale Zustände und analoge Signalwerte |
| Energiebilanz | Quellen, Verluste, Speicher, Verbraucher |

Messansichten werden erst eingebaut, wenn das zugehörige Subsystem tatsächlich existiert. Keine animierten Platzhalter, die Messungen vortäuschen.

# 4. Architektur der Simulation

## 4.1 Technische Grundentscheidungen

- TypeScript mit strict mode.
- Vite-basierte PWA; Canvas 2D als erste Rendering-Lösung, später optional WebGL2 nach Profiling.
- Simulationskern unabhängig von DOM, Rendering und Benutzeroberfläche.
- Simulation vorzugsweise im Web Worker nach einer lauffähigen ersten Version; Hauptthread bleibt für Eingaben und Anzeige frei.
- Typed Arrays für Zellzustände; keine JavaScript-Objekte pro Pixel.
- Rasterauflösung unabhängig von Bildschirmauflösung und Kamera.
- Startprofil z. B. 192 × 128 Zellen, später 256 × 192 und höhere Profile nach Gerätetest.
- Fester Zeitschritt, initial 1/30 s Modellzeit; optionale physikalische Substeps.
- Rendering kann separat mit bis zu 60 FPS erfolgen.
- Random Seed und reproduzierbare Testläufe. Zufallsabhängige Materialbewegung darf keinen unkontrollierten Unterschied zwischen identischen Läufen verursachen.
- Keine Abhängigkeit von einer Backend-API für die Simulation.

## 4.2 Hybrides Modell

Eine Falling-Sand-Zellenengine allein reicht für Kraftwerke nicht aus. Deshalb werden verschiedene Modelle verbunden.

| Modell | Zuständigkeit |
|---|---|
| Materialraster | Sichtbare Materie, Bewegung, lokale Wärme, Phasen |
| Fluid-/Drucknetz | Rohre, Tankvolumen, kompressibler Dampf, definierte Anschlüsse |
| Elektrisches Netz | Knoten, Leitungen, Bauteile, Schaltungsanalyse |
| Mechanisches Wellennetz | Drehzahl, Drehmoment, Massenträgheit, Kopplung |
| Signallogik | Digitale Zustände, analoge Messwerte, Regler |

Das Raster bleibt die sichtbare Welt. Technische Bauteile besitzen definierte Ports, über die Netzgrößen übertragen werden. Ventile, Pumpen, Turbinen und Rohröffnungen bilden Übergänge zwischen Netz und Raster. Nicht jede Wasserzelle benötigt eine vollständige Navier-Stokes-Berechnung.

Einige Objekte werden als Bauteile mit Volumen und Anschlüssen behandelt, statt Fluid- oder Energiedaten gleichzeitig in zwei getrennten Modellen zu speichern.

**Single source of truth:** Materie oder Energie darf nie gleichzeitig als Inventar eines Rohrs und als gleicher Rasterinhalt gezählt werden. Beim Transfer wird die Quelle belastet und der Empfänger entsprechend gutgeschrieben.

## 4.3 Kern-Datenmodelle

```ts
type MaterialId = number;
type PortKind = 'fluid' | 'electric' | 'shaft' | 'signal' | 'thermal';

interface MaterialDefinition {
  id: MaterialId;
  key: string;
  phase: 'solid' | 'granular' | 'liquid' | 'gas';
  density: number;
  heatCapacity: number;
  thermalConductivity: number;
  electricalResistivity: number;
  viscosity?: number;
  meltingPointK?: number;
  boilingPointK?: number;
  latentHeatFusion?: number;
  latentHeatVaporization?: number;
  chemicalEnergy?: number;
  tags: readonly string[];
}

interface Port {
  id: string;
  kind: PortKind;
  localX: number;
  localY: number;
  direction: 'in' | 'out' | 'bidirectional';
}

interface ComponentDefinition {
  key: string;
  footprint: { width: number; height: number };
  ports: readonly Port[];
  parameterSchema: Record<string, ParameterSpec>;
  solverModel: string;
}
```

ParameterSpec und Solver-Interfaces werden in der Implementierung ergänzt. Definitionen liegen getrennt vom Laufzeitzustand. Zellzustände enthalten initial Material-ID, Temperatur bzw. enthalpiebasierten Wärmeinhalt, Masse und notwendige Flags; Zusatzfelder werden nur bei Bedarf ergänzt.

Interne Einheiten SI: Kelvin, kg, Pa, J, W, V, A, Ω, rad/s, N·m und m³. Modellmaßstab pro Zelle und Zeiteinheit werden dokumentiert und konfiguriert. Für UI Celsius, bar, rpm und kW umrechnen. Im frühen MVP ohne kalibrierte Stoffmengen werden Größen ausdrücklich als Modellwerte gekennzeichnet.

## 4.4 Simulationsschritt

1. Benutzereingaben und Änderungen an Welt und Topologie anwenden.
2. Materialbewegung unter Schwerkraft, Dichteverhalten und Begrenzungen berechnen.
3. Lokale Reaktionen, Stoffaustausch und Wärmeleitung vorschlagen und innerhalb verfügbarer Mengen begrenzen.
4. Signale und Aktorzustände aus dem letzten gültigen Messstand bestimmen.
5. Fluidnetz, Wellen und elektrische Netze miteinander koppeln; Lastfälle über begrenzte Iterationen oder stabile Substeps lösen.
6. Gültige Flüsse, Arbeit, elektrische Energie, Verluste und Stoffänderungen genau einmal verbuchen.
7. Phasenwechsel, Grenzwerte und Störungen auswerten.
8. Messwerte und Render-Snapshot veröffentlichen.

Interne Solver dürfen Zustände vorschlagen, aber Energie beim Iterieren nicht mehrfach verbuchen. Konvergenzkriterien, Iterationsbudget und Behandlung instabiler Fälle gehören zu den Tests. Bei Nichtkonvergenz ist ein Warnstatus besser als erzeugte Phantomenergie.

## 4.5 Grenzen und Erhaltung

- Standardmäßig geschlossene Weltgrenzen; offene Randbedingungen müssen explizit aktiviert sein.
- Schwerkraft ist ein vorgegebenes Feld; Änderung während des Laufs ist ein externer Eingriff.
- Die Umgebung darf als definierte Wärmesenke modelliert werden, aber nicht heimlich Energie erzeugen oder vernichten.
- Kreativwerkzeuge dürfen Materie und Energie einbringen/entfernen. Diese Vorgänge erscheinen in einer separaten Bilanz.
- Reaktionen mit Masse- oder Energiedaten müssen Stoffmengen und Umwandlungsverluste konsistent bilanzieren.
- Kein drehender Leerlauf ohne Anfangsenergie, Antrieb oder externe Arbeit; Reibung kann ihn abbremsen.
- Bilanzen sind für geschlossene kontrollierte Testfälle zu prüfen. Näherungen und numerische Fehler werden dokumentiert.
- Unbekannte oder nicht implementierte Wechselwirkungen werden nicht durch frei erfundene Resultate ersetzt.

# 5. Material- und Thermodynamiksystem

## 5.1 Erste Materialien

| Gruppe | Startumfang | Später |
|---|---|---|
| Umgebung | Luft/Leervolumen mit klar definierter Semantik | verschiedene Gase |
| Granulate | Sand, Erde | Erz, Salz, Pulver |
| Flüssigkeiten | Wasser, Öl, Lava als vereinfachte Schmelze | Kühlmittel, geschmolzene Metalle |
| Gase | Dampf, Rauch | Sauerstoff, CO₂, weitere Stoffe |
| Feststoffe | Stein, Holz, Glas, Metall, Isolator, Eis | Kupfer, Stahl, Keramik, Dämmstoffe |
| Reaktive Zustände | Feuer/Verbrennung, Glut | differenzierte Reaktionsmodelle |

Feuer ist ein Reaktionszustand bzw. ein vereinfachtes Reaktionsfeld, keine Materiequelle. Leere Rasterzellen und Luft müssen als zwei verschiedene Konzepte behandelt werden, sobald ein Gasmodell eingeführt wird.

## 5.2 Bewegung und Reaktionen

- Granulate fallen und rutschen; Schüttwinkel vereinfacht modellierbar.
- Flüssigkeiten fließen und tauschen mit weniger dichten, beweglichen Materialien Plätze.
- Gase verteilen sich bzw. steigen abhängig von der Modellierung auf.
- Baukörper bleiben ortsfest, bis eine mechanische Erweiterung Bewegung oder Bruch unterstützt.
- Verbrennung nutzt eine modellierte Brennstoffmenge und setzt Wärme und Reaktionsprodukte frei.
- Reaktionsregeln sind datengetrieben, lokal, priorisiert und testbar.

Es ist nicht erforderlich, alle Elemente des Periodensystems einzubauen. 25 gut modellierte Stoffe sind wertvoller als 300 rein kosmetische Einträge.

## 5.3 Wärme und Phasenwechsel

Wärme fließt zwischen benachbarten Materialien anhand Temperaturdifferenz und Leitfähigkeit. Der Transfer wird pro Schritt begrenzt, damit unphysikalisches Überschwingen vermieden wird.

Grundbeziehungen:

- Sensible Wärme: Q = m · c · ΔT
- Phasenwechsel: Q = m · L
- Wärmeleistung: P = Q / Δt

Enthalpie oder ein Phasenanteil erfasst latente Wärme, damit Wasser nicht bei jedem Tick augenblicklich verdampft und sofort wieder kondensiert.

Wasser siedet im späteren Druckmodell abhängig vom Druck; im ersten Rastermodell gelten dokumentierte Näherungen bei Umgebungsdruck. Für Dampfprozesse ist eine vereinfachte und konsistente Stoffwertfunktion gegenüber einer unrealistischen universellen Siedetemperatur vorzusehen.

Temperaturbedingte Effekte: Leitfähigkeitsänderung, Materialschaden, Schmelzen, Erstarren und Verbrennungszustand. Beim Löschen oder Malen wird Wärme als externer Eingriff erfasst.

# 6. Fluide, Druck und Rohrleitungen

## 6.1 Grundsystem

Das sichtbare Materialraster liefert frei fließende Flüssigkeiten und Gase. Für technische Anlagen kommt ein Netzknotenmodell hinzu:

- Volumen mit Materialinventar, Temperatur/Enthalpie, Masse und Druck.
- Verbindungen mit Strömungswiderstand, Querschnitt und maximal modelliertem Durchfluss.
- Rohre, T-Stücke, Sammelschienen für Fluide und Anschlüsse.
- Geschlossene Tanks und offene Reservoirs (definierter Referenzdruck).
- Ventile mit einstellbarem Öffnungsgrad, Rückschlagventile und Druckentlastung als allgemeine Spielkomponenten.
- Pumpen, Verdichter, Wärmetauscher, Turbinen und Tank-/Rohröffnungen.

Das Fluidnetz soll beliebige Verzweigungen und geschlossene Kreisläufe unterstützen. Rohrsysteme können unterschiedliche Medien enthalten; unbeabsichtigtes Vermischen wird im Modell klar gehandhabt.

## 6.2 Vereinfachte Modellierung

Für inkompressible Fluide dienen Volumen, Höhe und Druckverlust als Hauptgrößen; für Gase/Dampf sind auch Masse und Temperatur relevant. Druckbedingter Fluss kann initial durch eine Widerstandskennlinie angenähert werden. Keine doppelte Flüssigkeitsmenge im Raster und im Netz.

- Fluidleistung bei vereinfachtem inkompressiblem Modell: P = Δp · Volumenstrom.
- Gas-/Dampfmaschine: Leistung aus modelliertem Massenstrom und nutzbarem Enthalpiegefälle.
- Pumpen benötigen Wellen- oder elektrische Energie und besitzen begrenzten Förderstrom und Förderdruck.
- Verluste erscheinen als Wärme oder dokumentierte dissipation.
- Ein geschlossener Kreislauf ohne Antrieb liefert keine dauerhafte Nettoenergie.

Die Engine bildet modellhafte Druckgrenzen und Leckage ab. Diese Werte dienen dem Spiel, nicht dem Bau oder der Auslegung realer Druckanlagen.

# 7. Mechanik

## 7.1 Erste mechanische Bauteile

- Wellen und Kupplungen
- Drehlager mit Reibung
- Schwungräder mit Trägheitsmoment
- Zahnräder / Übersetzungen
- Turbinen und Wasserräder
- Elektromotoren
- Generatoren
- Lasten und Bremsen
- Später: frei bewegliche Starrkörper, Gelenke, Federn, Kolben, Riemen

Ein Wellennetz ist zunächst leichter beherrschbar als beliebig deformierbare mechanische Pixel. Bauteile dürfen optisch an Rasterkoordinaten montiert sein. Drehrichtung, Drehzahl und Drehmoment werden physikalisch modelliert, die Grafik zeigt den tatsächlich gelösten Zustand.

## 7.2 Mechanische Grundbeziehungen

- P = M · ω
- M = J · dω/dt
- E_rot = ½ · J · ω²

Die Last eines Generators wirkt als Gegenmoment auf die Welle zurück. Getriebe ändern Drehzahl und Drehmoment passend zur Übersetzung unter Berücksichtigung von Verlusten. Ein blockierter Antrieb erhitzt sich gegebenenfalls oder nimmt je nach Modell weiterhin elektrische Leistung auf.

Reversible Komponenten und Drehrichtung werden ausdrücklich getestet; Stillstand darf nicht zu Division durch null führen.

# 8. Elektrik

## 8.1 Komponenten

- Leitfähige und isolierende Materialien
- Kabel / Leitungen mit elektrischen Anschlussknoten
- Bezugsknoten / Masse
- Gleichspannungsquelle (externe Versorgung)
- Batterie mit Ladestand und Innenwiderstand
- Widerstand, Last, Lampe, Heizelement
- Schalter, Taster, Relais, Schütz als abstraktes Bauteil
- Sicherung / Überstromschutz als Modellkomponente
- Motor, Generator
- Voltmeter, Amperemeter, Leistungsmesser
- Später: Kondensatoren, Induktivitäten, Dioden, Transistoren, Wechselstromquellen, Transformatoren, Umrichter

Benachbarte leitende Zellen können zu leitfähigen Abschnitten gruppiert und mit dem Schaltungsnetz verbunden werden. Für reale Lastverteilung wird ein Netzsolver verwendet, nicht ausschließlich ein booleaner Strom-an/Strom-aus-Floodfill.

## 8.2 Solver

MVP-Elektrik: Gleichstromnetz mit Knotenpotenzialen und Widerständen; Modified Nodal Analysis (MNA) oder gleichwertiger Ansatz erlaubt später ideale Quellen und dynamische Bauteile.

- U = R · I
- P = U · I
- P_verlust = I² · R
- Kirchhoffsche Knoten- und Maschenregeln
- Netzinseln separat lösen; isolierte Netze und schwebende Knoten sicher behandeln.
- Ideale Kurzschlüsse und widersprüchliche Quellen erkennen; Innenwiderstände und Limits konsistent modellieren.
- Schaltkreise erst bei Topologieänderung neu aufbauen, danach Werte aktualisieren.
- Wärmeverluste an Materialien oder die Umgebung zurückgeben.

Dynamische Elektronik und AC stehen nach DC und Maschinenkopplung auf der Roadmap. Ein Transformator darf nicht fälschlich im reinen DC-Modell Energie übertragen. AC wird entweder als dokumentiertes RMS-Modell oder Zeitbereichsmodell implementiert; diese Entscheidung erfolgt mit eigenem Review.

## 8.3 Generator und Motor als Schlüsselkomponenten

Ein allgemeiner DC-Generator kann zunächst über eine drehzahlabhängige Quellenspannung, einen Innenwiderstand und die Kopplung zwischen Strom und Drehmoment beschrieben werden.

- Leerlaufspannung hängt von Drehzahl ab.
- Strom hängt vom angeschlossenen Netz ab.
- Mechanischer Leistungsbedarf reagiert auf die Abgabe elektrischer Leistung.
- Widerstands- und mechanische Verluste führen zu modellierter Wärme.
- Ein stillstehender Generator liefert keine dauerhafte Energie.
- Negativer Leistungsfluss wird entweder als Motorbetrieb physikalisch berücksichtigt oder durch ein ausdrücklich modelliertes Bauteil verhindert.

Eine abstrakte Wellenleistung ist KEIN Item, das erzeugt oder verbraucht wird. Sie ist eine abgeleitete Messgröße innerhalb des Energieflusses.

# 9. Kraftwerke und Anlagenbau

Das Ziel ist die freie Kombination von Energieumwandlungen über allgemeine Schnittstellen.

## 9.1 Mögliche Spielerprojekte (keine vorgegebenen Experimente)

| Projekt | Entstehender Energiepfad |
|---|---|
| Dampfkraftwerk | Wärmequelle → Fluid/Dampf → Turbine → Welle → Generator → Verbraucher |
| Wasserkraftwerk | Höhen-/Druckenergie → Fluidstrom → Wasserrad/Turbine → Generator |
| Windkraftanlage | definierter Luftstrom → Rotor → Generator |
| Solarkraftwerk | externes Strahlungsfeld → PV-Komponente → DC-Netz |
| Solarthermie-Anlage | Strahlung → Wärme → Fluidkreislauf → Verbraucher oder Turbine |
| Pumpspeicheranlage | elektrische Energie → Pumpe → potenzielle Energie → Turbine → Generator |
| Verbrennungskraftmaschine (später) | chemische Energie → Wärme/Druck → Bewegung → Welle |
| Kühl-/Wärmepumpensystem (später) | elektrische Arbeit → Wärmetransport gegen Temperaturgefälle |
| Abwärmenutzung | Verlustwärme → Wärmetauscher → geeigneter Verbraucher |
| Energieverbund | mehrere Quellen → elektrische Verteilung → Lasten, Speicher und Steuerung |

Jeder Pfad setzt die jeweiligen Subsysteme voraus. Die früheste funktionsfähige Kraftwerksversion kann sich auf ein geschlossenes Wasser-/Dampfnetz mit abstrakten Anschlussteilen beschränken; sie soll dennoch echte wechselseitige Lastkopplung besitzen.

Weitere Energiequellen sind modular ergänzbar. Es gibt keine Sondertaste, die ein funktionierendes Kraftwerk auf die Karte setzt.

## 9.2 Anlagenverhalten

- Bei größerer elektrischer Last steigt der mechanische Leistungsbedarf.
- Unzureichende Antriebsleistung kann die Drehzahl und Spannung senken.
- Unzureichende Wärmezufuhr reduziert den verfügbaren Dampf-/Fluidstrom.
- Ein Kondensator gibt Wärme ab; eine Kühlung braucht eine definierte Senke.
- Pumpen benötigen Leistung, die ihre Quelle wirklich bereitstellen muss.
- Bei Laständerungen dürfen sich Betriebszustände, Speicherstände und Verlustwärme verändern.
- Eine Anlage kann mit externer Energie gestartet werden und anschließend, soweit die Bilanz es erlaubt, Hilfsverbraucher selbst versorgen.

Ein geschlossenes System ohne Energiequelle kann nicht unbegrenzt Leistung abgeben. Ein Generator, der über einen eigenen Motor nur sich selbst antreibt, läuft wegen Verlusten aus beziehungsweise liefert keine Nettoenergie.

# 10. Messtechnik, Automatisierung und Regelung

## 10.1 Instrumente

Temperaturfühler, Drucksensor, Durchflussmesser, Drehzahlgeber, Drehmomentmessung, Strom-/Spannungsmessung, Energiezähler, Füllstandsmessung.

Messgeräte greifen auf den berechneten Zustand zu. Sie dürfen kein statisches Dekorationsobjekt sein. Virtuelle Sensoren werden im ersten Modell idealisiert; mögliche Messfehler sind eine spätere Erweiterung.

Mehrkanalige Diagramme mit Zeitachse, Einheit, aktueller Anzeige, Min/Max und optionaler CSV-Ausgabe. Messpuffer begrenzen, damit lange Spielsessions stabil bleiben.

## 10.2 Logik

- Sensoren stellen Signalwerte bereit.
- Comparator, AND, OR, NOT, XOR, Flip-Flop, Timer, Zähler.
- Signalverbindungen getrennt von Energieversorgung darstellen.
- Relais, Schaltkontakt, Stellventil, Motorsollwert als Aktoren.
- Regler mit Sollwert, Hysterese; später PI/PID mit Sättigung, Anti-Windup und definiertem Abtastintervall.
- Digitale Schleifen dürfen keinen unendlichen Berechnungszyklus auslösen; Signalfortschaltung mit festen Takten.

Beispiele: Temperaturregler für einen Heizkreislauf; Druckregelung einer Pumpe; automatische Umschaltung auf einen zweiten Energiewandler; Abschaltung bei Überlast. Keine vordefinierten Automatisierungsprogramme erforderlich.

# 11. Spielwelt, Kreativmodus und Daten

- Leere Welt starten; Weltgröße, Schwerkraft und Randbedingungen wählen.
- Materialien und Komponenten sind grundsätzlich verfügbar, sobald das jeweilige Feature implementiert ist.
- Kein Inventarzwang. Unbegrenztes Zeichnen ist als externer Stoff-/Energieeingriff modelliert.
- Simulationszeit pausieren, einzeln schalten und beschleunigen, ohne die physikalischen Integrationsschritte beliebig zu vergrößern.
- Zustand speichern und exakt weiterführen: Raster, Materialzustand, Netzverbindungen, Bauteilzustände, Signalzustände, Zeit, Seed, Einstellungen und Messpunkte.
- IndexedDB mit versioniertem Save-Schema, Autosave und mehreren lokalen Welten.
- Export/Import als versionierte Datei; Import validieren, Größen begrenzen, unbekannte zukünftige Versionen sicher ablehnen.
- Undo/Redo für Bau- und Zeichenoperationen. Kein Versprechen, jeden Physiktick rückwärts berechnen zu können; Timeline und Checkpoints wären ein separates späteres Feature.
- Optionaler Blaupausen-Export für selbst gebaute Komponentenverbünde; Import transformierbar und editierbar, keine versteckten Sonderregeln.
- Reset zu einem vorherigen selbst gespeicherten Zustand.

## 11.1 Offline und PWA

Manifest, Icons in eigenständigem Stil, Service Worker und versionierte Cache-Strategie. Für Produktion HTTPS voraussetzen. Nach erfolgreichem Erstladen sollen Start, Simulation, lokale Welten und Speichern ohne Internet funktionieren. iOS kann lokale Web-App-Daten unter Umständen entfernen; Datei-Export ist daher als Backup-Funktion wichtig.

# 12. Performance und Stabilität

- MVP-Ziel: bedienbares Zeichnen und flüssige Simulation auf dem iPhone 16 Pro bei mittlerer Rastergröße; Zielwert 30 Simulationsschritte/s und bis zu 60 FPS Anzeige als Messziel, nicht als vorab garantierte Leistung.
- Wenn zu langsam: aktive Regionen, Dirty Tiles, Schlafzustände, geringeres Rasterprofil, Worker und optional effizientere Rendering-Pipeline.
- Kein vollständiger Welt-Scan zur elektrischen Topologie in jedem Frame.
- Separate Messwerte für Rendering-FPS und Simulationsticks pro Sekunde.
- Inaktive Tabs nicht unbegrenzt nachsimulieren. Beim Wiederaufnehmen Zustand sauber fortsetzen.
- Alle Zahlen auf NaN/Infinity prüfen; Temperaturen, Massen, Drücke und Drehzahlen außerhalb sinnvoller Modellbereiche behandeln.
- Simulationsschritte gegen negative Stoffmengen und unzulässige Zustände absichern.
- Benchmarks: leere Welt, halb gefüllte Welt, dichtes Partikelfeld, Fluidkreislauf, kombiniertes Energienetz.
- Regressionstests im CI; mobile Viewports einschließlich Hoch-/Querformat im Browser prüfen. Zusätzlich echtes iPhone testen, insbesondere Touch, Speicher und Offlinebetrieb.

# 13. Entwicklungsfahrplan für Claude Code

Der Fahrplan ist eine Folge eigenständig spielbarer Versionen. Kein Meilenstein wird begonnen, solange der vorherige Kern instabil ist. Funktionen dürfen aufgrund technischer Abhängigkeiten neu priorisiert werden.

| Meilenstein | Ergebnis | Abnahme |
|---|---|---|
| M0 — Fundament | Repo, Vite, TypeScript, Tests, PWA-Grundlagen, Raster und Eingabe | Zeichnen und Pausieren auf mobilem Viewport |
| M1 — Materialwelt | Wasser, Sand, Stein, Öl, Holz, Luft, einfache Reaktionen, Pinsel | Freies Zeichnen, Bewegung, reproduzierbare Interaktion |
| M2 — Thermodynamik | Wärmefeld, Eis/Wasser/Dampf, Heizung, Kühlung, Messansicht | Wärmefluss und reversible Phasenwechsel im definierten Modell |
| M3 — Elektrik DC | Leitungen, Quellen, Lasten, Schalter, Messgeräte | Rechnerisch prüfbare Serien-/Parallelschaltungen |
| M4 — Mechanik | Wellen, Trägheit, Last, Motor, Generator | Laständerungen beeinflussen Antrieb; Energie bilanziert |
| M5 — Fluidnetz | Tanks, Rohre, Ventile, Pumpen, Fluidstrom, Druck | Druckverlust, Flussrichtung, geschlossene Netze |
| M6 — Integrierte Anlagen | Wärme-/Fluid-/Wellen-/Elektrikkopplung, Turbine, Wärmetauscher | Spieler kann ein eigenes funktionsfähiges Modellkraftwerk bauen |
| M7 — Automation | Sensoren, Relais, Logik, Regler, Diagramme | Eigene Regelkreise reagieren auf berechnete Zustandsänderungen |
| M8 — Ausbau | Wasser-/Wind-/Solarenergie, erweiterte Mechanik, Elektronik, Speicher | Neue Komponenten fügen sich in bestehende Gesetze ein |
| M9 — Polish | Mobile Optimierung, robustes Save/Load, Backup, Barrierearmut, Dokumentation | Langzeittest, echter iPhone-Test, Offline-Start |

Grundlegendes Save/Load gehört bereits zu M1/M2; M9 härtet es ab. Messwerte der Subsysteme werden im jeweiligen Meilenstein ergänzt.

## 13.1 Zeitplanung (grobe Arbeitsschätzung, keine Zusage)

- Einfacher Material-Sandbox-Prototyp: etwa ein Abend mit KI-Unterstützung.
- Erste brauchbare eigene elektrische und thermische Experimente: mehrere Arbeitsabende.
- Gekoppelte Generator-/Motor-/Fluid-Systeme: eher mehrere Tage bis einige Wochen iterative Entwicklung.
- Stabiles physikalisches Kraftwerkslabor mit Reglern, iPhone-Optimierung und verlässlicher Bilanzierung: eher mehrere Wochen, abhängig von gewünschter Modelltreue und Zeitbudget.

Die Zeit hängt insbesondere vom Debugging gekoppelter Solver und mobilen Tests ab. Ein visuell eindrucksvoller Prototyp ist deutlich schneller gebaut als eine belastbare Simulation.

# 14. Abnahmetests (interne Entwickler-Fixtures, keine Spielmissionen)

Alle Tests entstehen als isolierte, programmgesteuerte Szenen und/oder manuelle Testaufbauten. Sie validieren universelle Mechanik, nicht bestimmte Level.

| ID | Test | Erwartung |
|---|---|---|
| T01 | Sand über stabilem Untergrund | Fällt, bildet Haufen, durchdringt feste Wand nicht |
| T02 | Wasser/Öl im modellierten Dichtefeld | Schichtung entsprechend Stoffeigenschaften |
| T03 | Zwei isolierte Körper mit Temperaturdifferenz | Nettowärme von warm nach kalt; geschlossene Wärmebilanz |
| T04 | Eis mit bekannter Wärmezufuhr | Schmelzen mit latenter Wärme; keine negative Masse |
| T05 | 12-V-Quelle, 6-Ω-Last idealisiert | 2 A, 24 W; bei Innenwiderstand entsprechend dessen Modellwerten |
| T06 | Zwei 6-Ω-Lasten in Serie bei idealisiert 12 V | 1 A, je 6 W |
| T07 | Zwei 6-Ω-Lasten parallel bei idealisiert 12 V | Gesamtstrom 4 A, Gesamtleistung 48 W |
| T08 | Unterbrochener Stromkreis | Kein Laststrom; Potenzial nur relativ zu definiertem Bezug |
| T09 | Angetriebener Generator, Last wird erhöht | Gegenmoment steigt; endlicher Antrieb reagiert |
| T10 | Motor-Generator-Schleife ohne externe Energie | Keine dauerhafte positive Nettoleistung |
| T11 | Pumpe bei blockiertem Auslass | Kein unbeschränkter Durchfluss; Modellgrenzen und Status greifen |
| T12 | Zwei Fluidvolumen über einen Widerstand | Fluss entsprechend treibendem Druckgefälle, Massenerhaltung |
| T13 | Gekoppelte Dampf-/Turbinen-/Generatoranlage | Elektrische Abgabe aus zugeführter Energie; Wärme-/Wellen-/Stoffbilanz erklärbar |
| T14 | Externe Energiequelle abschalten | System nutzt nur vorhandene Speicher und fällt entsprechend ab |
| T15 | Temperatur mit Hysterese regeln | Sensor steuert Aktor ohne unnötiges Hochfrequenzschalten |
| T16 | Speichern, Laden und weitere Schritte | Reproduzierbares Ergebnis für identischen vollständigen Zustand |
| T17 | iPhone Hoch-/Querformat | Komplette Oberfläche erreichbar; Touch korrekt abgebildet |
| T18 | Zwei-Finger-Geste | Kein ungewolltes Zeichnen |
| T19 | Geschlossene Bilanztests | Keine systematischen Quellen/Senken ohne Modellursache |
| T20 | Offline-Start nach Initialisierung | Welt bearbeiten, speichern und exportieren ohne Netz |

T01–T20 werden entsprechend ihrer Meilensteine aktiviert. Für numerische Tests sind die absoluten/relativen Toleranzen und die Testdauer je Solver zu dokumentieren. Zum Beispiel einfache geschlossene Energie-/Massentests mit anfänglichem Zielwert unter 1 % Bilanzabweichung über definierte Testzeit; Abweichung untersuchen statt Toleranzen nachträglich beliebig zu erhöhen. Pixelbewegung ist keine kalibrierte Fluidanalyse.

# 15. Vorgeschlagene Repository-Struktur

```text
physics-foundry/
  AGENTS.md
  README.md
  docs/
    PRODUCT_BIBLE.md
    ARCHITECTURE.md
    SIMULATION_RULES.md
    MODEL_LIMITATIONS.md
    MATERIAL_CATALOG.md
    COMPONENT_API.md
    MILESTONES.md
    TEST_MATRIX.md
    CHANGELOG.md
  src/
    app/
    ui/
    input/
    render/
    engine/
      core/
      grid/
      materials/
      thermal/
      fluid/
      electrical/
      mechanical/
      logic/
      coupling/
      telemetry/
      serialization/
    worker/
    content/
      materials/
      components/
  tests/
    unit/
    integration/
    conservation/
    e2e/
    fixtures/
  public/
  package.json
```

Modulgrenzen: Subsysteme kommunizieren über typisierte Zustände, Ports und Energie-/Stofftransfers. Elektrik soll nicht beliebig in UI oder Fluid-Arrays schreiben. Die zentrale Kopplung löst Datenabhängigkeiten und Buchungsvorgänge.

## 15.1 Definition of Done

- Funktionalität implementiert und tatsächlich simulierbar.
- Mindestens ein positiver Test und ein Fehler-/Grenzfalltest.
- Keine relevanten TypeScript-, Build- oder Testfehler.
- Handhabung von Modellgrenzen dokumentiert.
- Mobile Bedienung und Darstellung für das Feature geprüft.
- Keine temporären Mock-Messwerte oder als fertig deklarierte Platzhalter.
- README/MILESTONES und CHANGELOG aktualisiert, bekanntes Rest-Risiko dokumentiert.
- Git-Checkpoint am Ende jedes abgenommenen Meilensteins; kein destruktives Zurücksetzen ohne Rückfrage.

# 16. Startauftrag für Claude Code

Kopiere den folgenden Auftrag zusammen mit dieser Bible in Claude Code. Lege die Bible im Projekt unter docs/PRODUCT_BIBLE.md ab.

---

Du bist Lead Engineer für das eigenständige Projekt Physics Foundry. Lies zunächst die vollständige Product Bible. Deine Aufgabe ist eine mobile, pixelbasierte Physik- und Engineering-Sandbox, deren Ergebnisse aus allgemeinen Simulationsregeln entstehen.

Unverhandelbar: Der Nutzer konstruiert sämtliche Experimente frei. Generatoren und Kraftwerke sind wichtige emergente Systeme, keine vorprogrammierten Level oder fertigen Kraftwerksobjekte. Keine fremden Spielassets oder kopierten Interfaces verwenden.

1. Inspiziere das Repository, bevor du Änderungen vornimmst.
2. Erstelle eine kurze AGENTS.md mit den nicht verhandelbaren Regeln und verweise auf die Product Bible.
3. Erstelle MILESTONES.md, ARCHITECTURE.md und eine Testmatrix. Erfasse technische Entscheidungen und ausdrücklich vereinfachte Modellannahmen.
4. Implementiere ausschließlich M0 und anschließend M1, jeweils vollständig testbar. Die Benutzeroberfläche soll funktional, eigenständig und für Touch ausgelegt sein.
5. Nutze feste Simulationsschritte, Typed Arrays, unabhängige Engine-Module und eine datengetriebene Materialregistrierung. Beginne mit einem einfachen, robusten Renderer.
6. Stelle sicher, dass Malen, Radieren, Materialwechsel, Pause, Einzelschritt und leere Welt aktiv funktionieren.
7. Teste Kernregeln automatisch und die mobile Darstellung bei mehreren Viewportgrößen. Berichte, was auf realer Hardware noch nicht geprüft wurde.
8. Führe die Tests und den Produktionsbuild aus. Behebe Fehler vor Abschluss.
9. Speichere einen Git-Checkpoint, sofern das Repository und seine Regeln dies erlauben. Dokumentiere Startbefehl, Ergebnis, Tests, Einschränkungen und nächsten Meilenstein.
10. Stoppe nach M1 zur Nutzerabnahme. Ändere die Vision nicht stillschweigend; bei grundsätzlichen Architekturkonflikten zuerst nachfragen.

Kein unnötiger Overengineering-Aufwand im MVP. Dennoch müssen die Datenmodelle so aufgebaut werden, dass Thermodynamik, elektrische Netze, Wellen, Fluidnetze und Regelung später sauber gekoppelt werden können. Physikalische Genauigkeit soll schrittweise verbessert werden. Nicht implementierte Systeme dürfen nicht als fertig ausgegeben werden.

---

**Leitsatz:** Baue keine Experimente. Baue eine Welt, deren Gesetze Experimente ermöglichen.
