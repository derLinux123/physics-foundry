# Changelog

## [0.9.1] – 2026-12-26

### Hinzugefügt
- Anleitung „Dampf wieder zu Wasser machen“ mit Schaltbild: Kältekammer auf der Dampfkammer, mit gemessenen Einstellungen.

## [0.9.0] – 2026-12-26 – M8 Teil 2: Sonne, Wind, Wasser (zur Abnahme)

### Hinzugefügt
- Solarzelle, Windrad, Wasserrad, Kleingenerator, Diode und Leuchtdiode.
- Umwelt je Welt: Sonne, Tag und Nacht, Wind (Weltmenü). Schatten und Windschatten entstehen aus dem, was gebaut ist.
- Verdichter und Expansionsventil: Pumpe und Überdruckventil mit Startwerten für den Kühlkreis.
- Bauanleitungen mit Schaltbild im Weltmenü („So geht’s“).
- Hinweise im Inspektor: Schatten, Nacht, Flaute, Windschatten, Verdichter saugt Flüssigkeit oder Luft an, Leuchtdiode durchgebrannt.
- Speicherformat v9 (v1–v8 werden weiter gelesen; ältere Welten haben keine Sonne und keinen Wind).

## [0.8.0] – 2026-12-26 – M8 Teil 1: Stoffe (abgenommen)

### Hinzugefügt
- Neue Stoffe: Kohle, Brenngas, Wasserstoff, Sauerstoff, Alkohol, Kältemittel, Eisen, Aluminium und Blei; dazu ihre Dämpfe, Schmelzen und Abgas, die durch Erwärmen oder Verbrennen entstehen.
- Jeder siedende Stoff hat eine eigene Siedekurve. Mit Pumpe, Kühler und Überdruckventil lässt sich ein Kühlkreis bauen.
- Sauerstoff lässt Feuer dreimal so schnell und rund 30 % heißer brennen.
- Kohleglut und Gasflammen heizen ihre direkten Nachbarn.
- Weltmenü: Rauch und Abgas ziehen am oberen Rand ab (in neuen Welten an).
- Reiter „Fest“ für Baustoffe; der bisherige Reiter „Material“ heißt „Stoffe“.
- Speicherformat v8 (v1–v7 werden weiter gelesen).

### Geändert
- Pumpen brauchen zum Verdichten von Gas und Dampf jetzt die passende Arbeit; das Gas wird dabei warm. Vorher ging das fast umsonst.
- „Metall“ heißt „Stahl“. Eigenschaften unverändert.
- Der Inspektor nennt im geschlossenen Raum den Siedepunkt jedes enthaltenen Stoffs.

## [0.7.0] – 2026-12-24 – M7 Automation (abgenommen)

### Hinzugefügt
- Reiter „Steuerung“ mit Temperaturfühler, Drucksensor, Füllstandssensor, Schwellwertschalter, Regler (PI), Verknüpfung, Speicher, Zeitglied, Zähler und Handsignal.
- Signalleitung: Quelle auf Ziel ziehen oder nacheinander antippen. Schalter, Ventil, Kupplung, Antrieb und Netzteil lassen sich so steuern; auch Messgeräte, Lampen, Wellen und Behälter liefern Messwerte.
- Steuerungsansicht mit Signalwegen, Messwerten und Schaltzuständen.
- Diagramm für bis zu 6 Messwerte über höchstens 5 Minuten, mit CSV-Export.
- Kühler mit Lüfter: gibt Wärme des Rohrinhalts an die Umgebungsluft ab.
- Hinweise im Inspektor, zum Beispiel wenn eine Pumpe gegen den Druck nicht ankommt oder eine Turbine mehr Last braucht.
- Antrieb: wählbar, ob er ausgeschaltet frei ausläuft oder abbremst.
- Speicherformat v7 (v1–v6 werden weiter gelesen).

### Geändert
- Dampf und Luft in Rohren werden in g/s angezeigt, zusätzlich zu l/min.

### Behoben
- Fast leere Rohrzellen wurden durch Reibung millionenfach überhitzt. Diese Wärme geht jetzt in die Rohrwand.
- Rohrenden im Kessel saugten statt Dampf auch fast leere Luftzellen an. Das löste Durchflussspitzen aus, die den Kesseldruck einbrechen ließen.
- Auf Touchgeräten konnte das Antippen eines Bauteils sofort einen Knopf im aufklappenden Inspektor auslösen.

## [0.6.1] – 2026-12-24 – Wärmetauscher korrigiert

### Behoben
- Der Wärmetauscher übertrug bei Dampf nur einen Bruchteil der eingestellten Leistung, weil die Überschwing-Grenze zuerst griff. Er rechnet jetzt in 32 Teilschritten je Tick und kondensiert den Abdampf einer Turbine zum größten Teil.

## [0.6.0] – 2026-12-24 – M6 Integrierte Anlagen (abgenommen)

### Hinzugefügt
- Druck in geschlossenen Räumen: ein gemeinsamer Druck je Raum aus Gasmenge, Temperatur und Gasvolumen. Offene Räume und alles, was den Weltrand berührt, stehen unter Umgebungsdruck.
- Der Siedepunkt steigt mit dem Druck; heißes Druckwasser verdampft beim Entlasten teilweise.
- Turbine: Druckgefälle und Durchfluss treiben eine Welle, mit Dampf, Wasser oder Luft. Dampf und Luft kühlen dabei um genau die abgegebene Arbeit ab.
- Wärmetauscher mit zwei getrennten Rohrkreisen.
- Warnung ab 10 bar Überdruck in einem Raum. Kessel platzen nicht.
- Inspektor zeigt Raumdruck und Siedepunkt, die Rohransicht färbt und beschriftet geschlossene Räume.
- Speicherformat v6 (v1–v5 werden weiter gelesen).

### Geändert
- Pumpen saugen höchstens bis 0,05 bar absolut (vorher unbegrenzt).
- Dampf hat in Rohren einen höheren Widerstand, weil ein Dampfpaket real ein viel größeres Volumen hat.
- In geschlossenen Räumen strömt an Rohrenden keine Umgebungsluft mehr nach; die vorhandene Luft dehnt sich aus oder wird verdichtet.

## [0.5.1] – 2026-12-23 – Bedienung

### Hinzugefügt
- Hand: Antippen öffnet Bauteile mit Messwerten und Einstellungen; Leitungen, Wellen und Rohre zeigen ihre Werte. Ziehen verschiebt weiterhin die Ansicht.
- Leitungen zeigen Potential und Strom im Inspektor (Strom nur, wo er eindeutig ist).
- Das geöffnete Bauteil ist umrandet; der Inspektor verdeckt es nicht.

### Geändert
- Palette mit vier Reitern (Material, Elektrik, Mechanik, Rohre). Alle Werkzeuge und Teile sind ohne seitliches Scrollen sichtbar.
- Auf Telefonen im Hochformat ersetzt der Inspektor die Palette, solange er offen ist.

### Behoben
- Mit der Maus waren Teile außerhalb des sichtbaren Bereichs der Palette nicht erreichbar.

## [0.5.0] – 2026-12-22 – M5 Fluidnetz und Technik-Ebenen (zur Abnahme)

### Hinzugefügt
- Zwei Technik-Ebenen hinter dem Material: Elektrik (Leitungen, Bauteilgehäuse) sowie Wellen und Rohre. Technik ersetzt keine Pixel mehr und tauscht Wärme mit dem Material davor.
- Fluidnetz: Rohre mit Inhalt, Druck, Durchfluss, Höhendruck und Strömungsverlusten; offene Enden tauschen Stoff mit dem Vordergrund.
- Bauteile Pumpe, Ventil, Rückschlagventil, Überdruckventil, Druckbehälter, Druck-/Durchflussmesser. Pumpen sind mit den Wellen gekoppelt und laufen auch als Hydromotor.
- Ansicht „Rohre“ mit Druckfarben und Durchflusspunkten; Inspektor zeigt auch die Technik hinter einer Zelle.
- Radierer mit Umschalter Material/Technik.
- Bilanzzeilen „Umgebungsluft an Rohrenden“ und „Schwerkraft und Wasserstand in Rohren“.
- Speicherformat v5. Ältere Welten werden umgewandelt: Technik zieht in die Ebenen um, davor steht Luft; ihre Bilanzen beginnen neu.

### Geändert
- Kupfer und Metall im Vordergrund leiten nur noch Wärme. Strom fließt ausschließlich in der Elektrik-Ebene.
- Wasser und Öl lassen Technik flimmernd durchscheinen, feste Stoffe schwach, beim Bauen deutlich.
- Kabel, Wellen und Rohre werden immer eine Zelle breit gezeichnet.
- Auf schmalen Telefonen passt die Kopfleiste; der Größenregler erscheint nur, wenn das Werkzeug ihn nutzt.

## [0.4.0] – 2026-12-22 – M4 Mechanik (zur Abnahme)

### Hinzugefügt
- Wellen, Motor, Generator, Antrieb, Schwungrad, Getriebe, Kupplung, Bremse, Lager, Arbeitslast; mit der Elektrik gemeinsam gelöst.
- Mechanikansicht mit Drehzahlen, animierte Wellen, Mechanikwerte in Inspektor und Bilanz.
- Speicherformat v4 mit Drehzahlen (v1–v3 werden weiter gelesen).

### Geändert
- Werkzeug „Draht“ heißt „Verbinden“ und zieht je nach Anschluss Leitung oder Welle. Kabel und Welle in der Palette wählen es direkt.
- Gesperrte Leitungen werden beim Verschieben nicht mehr teilweise gezogen.

### Behoben
- Über das Weltmenü erstellte Welten hatten keine Oberflächenkühlung, obwohl sie eingestellt war.
- Im Querformat verdeckte der Inspektor den Ansichtsknopf.
- Doku: Messwerte zur Kühlung korrigiert (Heizelement 100 W ≈ 200 °C statt 115 °C).

## [0.3.2] – 2026-12-22 – Oberflächenkühlung und Kabel (zur Abnahme mit M3/M3.1)

### Hinzugefügt
- Oberflächenkühlung: nicht gasförmige Zellen geben Wärme an eine 20-°C-Umgebung ab (vereinfachte Luftkühlung/Abstrahlung), eigene Bilanzzeile „Oberflächen“, Schalter im Weltmenü, in neuen Welten an.
- Material „Kabel“ (isolierte Kupferader, leitet kaum Wärme); Standard des Draht-Werkzeugs.

### Behoben
- Bauteile wurden ohne eigenen Strom immer wärmer: Die Lampenwärme verteilte sich über massive Kupferleitungen und konnte die wärmedichte Welt nicht verlassen.

## [0.3.1] – 2026-12-21 – M3.1 Bauen und Lesbarkeit (zur Abnahme)

### Hinzugefügt
- Werkzeug „Draht“: rechtwinklige 1-Zellen-Leitungen mit Einrasten an Anschlüssen, Vorschau mit Verbindungsstatus, Segment entfernen.
- Bauteile verschieben (ziehen) und drehen (Inspektor, Taste R) mit automatisch nachgezogenen Anschlussleitungen.
- Schaltzeichen-Piktogramme für alle Bauteile in Welt, Palette und Inspektor.
- Leitungen als Linien mit Abzweigpunkten; Strompunkte in der Elektrikansicht (in Leitungen nur, wo die Verteilung eindeutig ist).
- Arbeitsansicht: automatischer Zoom beim Bauen, Umschalter Übersicht ↔ Arbeitsansicht.

### Geändert
- Inspektor auf Telefonen als Blatt unterhalb der Welt statt darüber.
- Antippen eines Bauteils mit Draht- oder Bauteil-Werkzeug hat einen Fangbereich.

## [0.3.0] – 2026-12-21 – M3 Elektrik DC (zur Abnahme)

### Hinzugefügt
- Leitermaterial Kupfer, Isolierstoff; Metall leitet jetzt Strom.
- Bauteile: Netzteil (mit Strombegrenzung), Batterie, Widerstand, Lampe, Heizelement, Schalter, Sicherung, Voltmeter, Amperemeter, Masse – datengetrieben, drehbar, mit Port-Markierungen.
- Gleichstromnetz: Knotenbildung aus dem Raster, Modifizierte Knotenanalyse je Netzinsel, Warnstatus bei Kurzschluss idealer Quellen.
- Joulesche Wärme fließt ins Wärmefeld; Übertemperatur zerstört Bauteile; Batterieladung und Netzteilenergie in der Energiebilanz.
- Werkzeug „Bauteil“, Bauteil-Inspektor (Messwerte, Parameter, Ein/Aus, Rücksetzen, Entfernen), Elektrikansicht mit Potentiallegende.
- Speicherformat v3 mit Bauteilen.

### Geändert
- Ansichtsknopf schaltet Material → Temperatur → Elektrik.
- Undo/Redo umfasst Bauteile.


## [0.2.0] – 2026-12-21 – M2 Thermodynamik (zur Abnahme)

### Hinzugefügt
- Wärmefeld: Enthalpie und Masse je Zelle, Wärmeleitung mit Überschwingschutz, adiabate oder offene Weltgrenzen.
- Phasenwechsel mit latenter Wärme: Eis ↔ Wasser ↔ Dampf, Stein ↔ Lava. Neues Material Eis.
- Thermische Verbrennung mit Zündtemperatur, Oxidationsmittel, Flammentemperatur und Abgasverlust.
- Werkzeuge Heizen und Kühlen (externe Energie), Temperaturansicht mit Legende, Glühen heißer Stoffe.
- Inspektor: Temperatur, Phasenwechsel-Fortschritt, Masse, Stoffwerte.
- Energie- und Massenbilanz im Bilanzblatt.
- Speicherformat v2 (Temperatur, latente Wärme, Masse, Einstellungen, Energiebilanz) mit v1-Migration.

### Geändert
- Abschrecken, Löschen und Entzünden sind keine Kontaktregeln mehr, sondern folgen aus Wärme.
- Werkzeug „Zünden“ ersetzt durch „Heizen“; Spalte „Reaktionen“ heißt „Umwandlung“.


## [0.1.0] – 2026-12-20 – M0 + M1 (zur Abnahme)

### Hinzugefügt
- Projektgrundlage: Vite, TypeScript strict, Vitest, Playwright, Dokumentation (AGENTS.md, Architektur, Regeln, Modellgrenzen, Katalog, Meilensteine, Testmatrix).
- PWA: Manifest, eigene Icons, versionierter Service Worker mit Offline-Start.
- Simulationskern ohne DOM: Typed-Array-Raster, fester Zeitschritt, deterministischer RNG, Befehlswarteschlange für externe Eingriffe.
- 13 Materialien (Luft, Sand, Erde, Asche, Wasser, Öl, Lava, Dampf, Rauch, Stein, Holz, Glas, Metall) mit datengetriebener Registry.
- Bewegung nach Phase und Dichte, geschlossene Ränder, leckdichte Diagonalen.
- Qualitative Kontaktreaktionen und Brennen als Zellzustand.
- Materialbilanz (Start + Werkzeuge + Reaktionen) mit Anzeige.
- Touch-/Maus-Bedienung, Pinch-Zoom, Werkzeuge, Palette nach Kategorien, Inspektor, Undo/Redo.
- Speichern/Laden (IndexedDB, Autosave), Export/Import mit Validierung.
- Eigener Bestätigungsdialog statt nativer `confirm()`-Dialoge (funktioniert auch in eingebetteten Ansichten).

### Bekannte Einschränkungen
- Siehe `docs/MODEL_LIMITATIONS.md` (u. a. keine Wärme/Energie, Reaktionen qualitativ).
- Nicht auf echtem iPhone/iPad/Safari geprüft.
