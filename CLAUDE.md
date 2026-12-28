# Auftrag: DIRTLINE neu aufbauen

Baue ein spielbares Rallycross-Rennspiel für den Browser mit zwei Modi. Die Texte im Spiel sind auf Englisch, mit mir schreibst du auf Deutsch.

- **Race:** Ich fahre gegen sieben KI-Fahrer.
- **Watch:** Acht KI-Fahrer mit TV-Regie, gezeigt wie eine echte TV-Übertragung. Der Zuschauer darf Kamera, Fahrer und Strecke per Knopf wählen.

In keinem Modus gibt es eine Maussteuerung.

**Ziel:** Wer die Seite öffnet, soll in den ersten 10 Sekunden denken, er schaue eine Rallycross-Übertragung, und das Rennen zu Ende schauen wollen.

Die bisherige Version ist nur Referenz für Idee und Name: https://break-the-scroll-livius.liviusgrob.chatgpt.site
Übernimm ihren Code nicht.

## Web-Demo und PC-Version

- Nach Phase 2 zieht das Projekt auf den Windows-PC von Livius mit RTX 4060 um. Dort entsteht eine PC-Version nur für Windows, mit mehr Grafik und zum Verkauf. Die Web-Version bleibt als begrenzte Demo.
- Für die PC-Version wird jetzt noch nichts gebaut. Texturgrösse, Objektdichte und Schattenqualität bleiben über Qualitätsstufen einstellbar, damit später 4K-Texturen dazukommen können.
- Lancia und BMW sind nur Entwicklungsautos und werden vor dem Verkauf durch eigene, erfundene Autos ersetzt. Modell, Radpositionen, Kameras und Lackierungen stehen deshalb pro Auto in einer Konfigurationsdatei.
- Im Spiel stehen nur erfundene Namen. Auf der Credits-Seite bleiben die Originalnamen der Modelle.

## So arbeitest du

1. Arbeite in Phasen. Führe den Pull Request jeder Phase selbständig auf GitHub zusammen und mach mit der nächsten weiter, bis das vollständige Spiel auf der GitHub-Website spielbar und anschaubar ist. Ein «weiter» von mir ist dafür nicht nötig. Was nur ich messen oder beurteilen kann, bleibt in `STATUS.md` offen, bis ich es gemeldet habe. Den Plan jeder Strecke gebe ich weiterhin vor dem Bau frei.
2. «Technisch getestet» zählt nicht. Öffne das Spiel am Ende jeder Phase in Chrome, mach von jeder Kamera auf jeder vorhandenen Strecke einen Screenshot und schau ihn dir an. Zeig mir die Screenshots und nenne die drei grössten Schwächen, bevor ich sie finde.
3. Kannst du etwas nicht prüfen oder beschaffen, sag es sofort und frag mich. Ersetze nichts stillschweigend.
4. Eine Strecke in sehr guter Qualität ist mehr wert als vier mittelmässige.
5. Mach nach jeder erfüllten Phase einen Git-Commit und push ihn.

## Du arbeitest in der Cloud

- Rechne damit, dass deine Umgebung keine Grafikkarte hat. Nutze das installierte Chrome mit Software-Rendering (SwiftShader) für Standbilder. Baue dafür einen Fotomodus: `?shot=1&seed=…&t=…&cam=…` spult die Simulation vor und rendert genau ein Bild.
- Bildrate und Bewegungsgefühl kannst du so nicht beurteilen. Behaupte dazu nichts. Ich teste das auf meinem Laptop.
- Baue dafür eine Anzeige ein, die mit der Taste F die mittlere Bildrate, das langsamste Bild und die Qualitätsstufe zeigt. Ich schicke dir die Werte.
- Richte in Phase 0 eine automatische Veröffentlichung auf GitHub Pages ein, damit ich jeden Stand über einen Link öffnen kann. Sag mir genau, was ich dafür auf GitHub anklicken muss.
- Ist eine Webseite blockiert, nenne mir die Domain. Dann gebe ich sie frei oder lade die Datei selbst ins Repository.
- Halte Dateien unter 50 MB.

## Technik

- Vite, TypeScript und Three.js mit WebGLRenderer. Kein selbst geschriebener Renderer.
- Rapier für die Fahrphysik (`DynamicRayCastVehicleController`): Federung, Reifengrip pro Untergrund, Gewichtsverlagerung, echte Kollisionen.
- Physik mit festem Zeitschritt von 60 Hz. Positionen werden für die Anzeige interpoliert.
- Simulation und Darstellung sind getrennt, damit Rennen ohne Grafik im Terminal laufen können (`npm run sim`).
- Modelle als GLB mit Meshopt, Texturen als KTX2, dazu LODs und Instancing für Vegetation.
- Gleicher Seed ergibt das gleiche Rennen.

## Steuerung

- Tastatur: WASD oder Pfeiltasten, Leertaste für Handbremse, C für Kamera, R für Zurücksetzen, Esc für Pause
- Gamepad: analoges Lenken, Gas und Bremse, Vibration bei Aufprall
- Handy: Touch-Steuerung, erst in Phase 4
- Taste F: Bildraten-Anzeige. Taste T: Fahrwerte-Menü.

## Fahrgefühl

- Zugänglich, aber mit echtem Gewicht: Driften auf Schotter, Handbremse für enge Kurven, spürbare Sprünge
- Lenkhilfe und Stabilitätshilfe sind abschaltbar
- Spieler und KI nutzen dieselbe Fahrphysik. Die KI bekommt keinen heimlichen Tempobonus.
- Alle Fahrwerte liegen in einer Datei. Mit Taste T öffnet sich ein Menü, in dem ich sie live verstellen und exportieren kann.
- Das Fahrgefühl kannst du selbst nicht beurteilen. Gib mir dafür den Link zum aktuellen Stand und höchstens fünf konkrete Fragen, auf die ich beim Testen achten soll.

## Strecken

Alle Längen in echtem Massstab, 1 Einheit = 1 Meter. Phase 1 bleibt beim 330-m-Teststück.

| Strecke | Phase | Länge | Rennen |
|---|---|---|---|
| Rallycross | 2 | 1,2 km plus Joker Lap, die 30 bis 60 m länger ist | 6 Runden |
| Wüste | 5 | 6 bis 8 km | 2 bis 3 Runden |
| Küste mit GT-Autos | 5 | 5 bis 6 km | 3 Runden |
| Nachtrennen | 5 | etwa 5 km | 3 Runden |

Rallycross im Detail: etwa 60 % Schotter und 40 % Asphalt, Startgerade, 6 bis 8 Kurven, zwei Sprünge, 12 bis 16 m breit.

- Eigene Layouts, inspiriert von echten Strecken, aber keine Kopien und keine echten Namen.
- Kurvenradien, Höhenunterschiede, Auslaufzonen und Fahrzeuggrössen sind realistisch.
- Zeig mir vor dem Bau jeder Strecke einen Plan von oben mit Länge, Kurven, Höhenprofil und erwarteter Rundenzeit. Baue erst nach meinem OK.
- Teile lange Strecken in Abschnitte mit LOD und lade sie nach, damit die Bildrate stabil bleibt.

## Phase 0: Assets und Look

Noch kein Spielcode. Liefere mir:

- drei Beschreibungen mit Links zu Referenzbildern für den Look: Rallycross am späten Nachmittag, tiefe Sonne, Staub im Gegenlicht
- eine Tabelle mit Vorschlägen für Autos, Streckenobjekte, Vegetation, Texturen, HDRI und Sounds: Link, Lizenz, Dreiecke, Texturgrösse, Vorschaubild

Regeln für Assets:

- Nur CC0 oder CC BY. Bei CC BY kommen Autor und Link auf die Credits-Seite.
- Keine Modelle, deren Lizenz verbietet, dass Dritte die Datei herunterladen können. In einem Webspiel sind GLB-Dateien abrufbar.
- Autos: realistische Proportionen, PBR-Texturen, getrennte Räder, etwa 30'000 bis 80'000 Dreiecke. Keine Low-Poly-Spielzeugautos.
- Alle Autos einer Strecke passen im Stil zusammen. Zwei bis drei Modelle mit acht verschiedenen Lackierungen genügen.
- Für Sketchfab logge ich mich selbst ein. Gib mir die Liste, und ich lade die Dateien in `assets/raw/`.

**Fertig, wenn:** ich die Asset-Liste freigegeben habe.

## Phase 1: Ein Auto, ein Streckenabschnitt

Ein Auto auf etwa 300 Metern Schotterstrecke mit einer Kurve und einer Kuppe. Ich kann es selbst fahren, und es fährt auch autonom. Hier entsteht die Qualität, die später überall gilt.

- Licht: HDRI, tiefe Sonne, weiche Schatten in Kaskaden, passende Belichtung, ACES
- Strecke: Spurrillen, lose Steine am Rand, weicher Übergang ins Gelände, keine sichtbare Kachelung
- Auto: Lack mit Clearcoat und Reflexionen, Schmutz, Federung sichtbar in Bewegung, Räder lenken und drehen passend zum Tempo
- Effekte: Staub, der im Gegenlicht leuchtet, Steinchen, Reifenspuren, Bewegungsunschärfe

**Fertig, wenn:**
- Screenshots aus Verfolger-, Onboard- und Streckenkamera nebeneinander wie Standbilder aus demselben Spiel aussehen
- die Onboard-Kamera bei jedem Automodell freie Sicht hat und nie in der Karosserie steckt
- es auf meinem Laptop (AMD Radeon 860M, 1080p) in der Standardeinstellung mit 60 fps läuft, von mir gemessen
- ich das Fahrgefühl freigegeben habe

## Phase 2: Das Rennen

Vorher behoben: Ohne Stabilitätshilfe kommt der autonome Fahrer nicht mehr von der Strecke ab.

Acht Fahrer, eine ganze Strecke, sechs Runden. Ich fahre gegen die KI mit drei Schwierigkeitsgraden, dazu Zeitmessung, Bestzeit und Geist der besten Runde.

- Jeder Fahrer hat eine Ideallinie, Bremspunkte und einen erkennbaren Charakter: aggressiv, sauber, fehleranfällig, stark am Start.
- Überholen entsteht durch Windschatten, spätes Bremsen und Fehler, nicht durch seitliches Verschieben.
- Fahrer verbremsen sich, driften, drehen sich und können ausfallen. Schäden sind am Auto sichtbar und beeinflussen das Fahren.
- Rallycross-Regel «Joker Lap»: Jeder fährt einmal pro Rennen eine längere Zusatzschlaufe. Das schafft Strategie und Positionswechsel.

**Fertig, wenn** `npm run sim` über 200 reine KI-Rennen zeigt:
- kein Fahrer gewinnt mehr als 30 Prozent, jeder gewinnt mindestens einmal
- im Schnitt mindestens zwei Führungswechsel pro Rennen
- höchstens acht Kontakte pro Rennen, davon höchstens zwei schwere
- in mindestens 30 Prozent der Rennen fällt jemand aus
- der Abstand zwischen Platz 1 und 2 im Ziel liegt meistens unter zwei Sekunden

### Übergabe, wenn Phase 2 abgenommen ist

1. Alles zusammenführen und prüfen, dass `main` fehlerfrei baut.
2. `docs/LICENSES.md`: jedes Asset, jeder Sound und jede Bibliothek mit Lizenz. Markieren, was für ein verkauftes Spiel nicht erlaubt oder unklar ist.
3. `docs/SETUP-WINDOWS.md`: benötigte Programme mit Versionen, alle Befehle vom Klonen bis zum Start und Skripte, die unter Windows nicht laufen.
4. `STATUS.md`: was fertig ist, bekannte Fehler, offene Punkte, letzte Messwerte.
5. Auflisten, was nur in der Cloud-Umgebung liegt.
6. Livius eine kurze Zusammenfassung zum Weitergeben schreiben.

## Phase 3: Kameras und TV-Regie

Beim Fahren gibt es Verfolger-, Motorhauben- und Cockpitkamera ohne automatische Schnitte. Die TV-Regie läuft im Watch-Modus und in der Wiederholung nach dem Rennen.

- Kameras: fest montierte Streckenkameras mit Zoom und Schwenk, Verfolger, Onboard, Helikopter, tiefe Kurvenkamera, Zielkamera
- Die Regie erkennt Zweikämpfe und schneidet **vor** dem Überholmanöver hin, nicht danach.
- Eine Einstellung dauert mindestens 3 Sekunden. Kein Schnitt über die Achse, damit die Fahrtrichtung klar bleibt.
- Kamera mit Trägheit und leichtem Wackeln bei Tempo. Sie fährt nie durch Boden oder Objekte.
- Zeitlupen-Wiederholung nach grossen Szenen, kurz mit «REPLAY» markiert
- Ablauf: Startaufstellung mit Kamerafahrt, Ampel, Rennen, Zieldurchfahrt, Podium

**Fertig, wenn:** ein Protokoll über 20 Rennen zeigt, dass jeder Führungswechsel im Bild war, du zu fünf davon Standbilder geprüft hast und ich ein ganzes Rennen angeschaut habe.

## Phase 4: Ton und Oberfläche

- Hauptmenü, Auto- und Streckenwahl, Ergebnisbildschirm und sofortiger Neustart
- Motor pro Auto passend zu Drehzahl und Last, Schotter, Reifen, Aufprall, Publikum, Doppler-Effekt bei Vorbeifahrten. Start stumm mit gut sichtbarem Ton-Knopf.
- Das Rennen füllt den ganzen Bildschirm. Einblendungen wie im Fernsehen: schmaler Turm mit den Positionen, Runde, Zweikampf-Abstand.
- Keine Dashboard-Seitenleiste, keine Karten, kein Dauer-Popup bei jedem Kontakt.
- Auf dem Handy im Hoch- und Querformat bedienbar, mit Touch-Steuerung zum Fahren.

**Fertig, wenn:** Screenshots bei 1920 × 1080, 390 × 844 und 844 × 390 nichts Wichtiges verdecken.

## Phase 5: Weitere Strecken

Erst jetzt, eine nach der anderen: Wüste, Küste mit GT-Autos, Nachtrennen (Längen und Vorgaben unter «Strecken»). Jede bekommt eigenes Licht, eigene Umgebung und eigene Fahrzeugklasse und muss alle Kriterien der Phasen 1 bis 4 erfüllen. Auf Asphalt gibt es Reifenrauch statt Schotterstaub.

Dazu kommt eine kleine Meisterschaft über alle Strecken mit Punkten. Neue Autos werden durch Erfolge freigeschaltet.

## Rendering-Techniken: wo sie hingehören

| Technik | Einsatz |
|---|---|
| Procedural noise | Gelände, Schmutz, Kachelung aufbrechen |
| Normal und Roughness Maps | alle Oberflächen, nasse Stellen |
| Ambient Occlusion | unter Autos, in Spurrillen, in der Vegetation |
| Soft directional shadows | Sonne, in Kaskaden |
| Subsurface Scattering | nur Blätter und Gras im Gegenlicht |
| Planar Reflection, Water Caustics | nur bei Pfützen oder Wasser direkt an der Strecke |
| Fresnel | Autolack und Scheiben |
| Volumetric Fog | Staub und Morgendunst in der Sonne |
| Emissive Bloom | Scheinwerfer, Bremslichter, Nachtstrecke |
| ACES Tone Mapping | gesamtes Bild |

Eine Technik kommt nur hinein, wenn man sie im Screenshot sieht und sie das Bild verbessert.

## Pflege

Führe neben diesem Auftrag `STATUS.md` mit aktueller Phase, offenen Punkten und Entscheidungen. Stand dieses Auftrags: Entscheid «Web-Demo und PC-Version», 28. Dezember 2026. Der ursprüngliche Wortlaut steht im ersten Commit.
