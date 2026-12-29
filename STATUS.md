# STATUS

**Überarbeitung von Block 1: gebaut.** Die Rally School hat jetzt ihr eigenes Gelände, den alten Flugplatz Falkenried. Es fehlt der Test von Livius. Block 1b ist nicht begonnen.

## Offen, braucht Livius

1. **Block 1b freigeben**, wenn der Test gut war.
2. **Testen:** Rally School auf Falkenried, Übergang ins Schlussrennen, Startbildschirm, Menüs, Fahrhilfe «Full». Mit `?guest=1` startet das Spiel wie beim allerersten Besuch.
3. **Leistung** mit `?bench=1` und Taste F messen, auch im Hauptmenü und in der Rally School.
4. **Controller:** Menüs und Rally School mit einem echten Gerät ausprobieren. Hier ist nur ein nachgestelltes geprüft.
5. **Vor dem Umstellen des Repositories auf privat:** GitHub Pages braucht dann einen bezahlten Plan, und mit dem neuen Namen ändert sich die Adresse der Seite.

## Fertig in der Überarbeitung

- **Fehler aus dem Test:** Die Hinweise schauen voraus und rechnen Fahrtrichtung und Drehung ein. Nach 3 Fehlversuchen hilft das Spiel stärker, nach 5 kommt «Next lesson». Volle Hilfe lenkt in Kurven nur mit, wenn der Spieler einlenkt. Auto im Gegenlicht aufgehellt, Ideallinie breiter und dunkel hinterlegt. Controller-Symbole erst nach einer echten Taste.
- **Startbildschirm** über der echten Szene mit fahrendem Auto. Nichts startet mehr von selbst.
- **Falkenried** (`src/sim/training.ts`, `src/render/airfield.ts`): Landebahn mit Rissen, verblassten Markierungen und Gras in den Fugen, Hangar, Tower, Fahrerlager, offener Himmel. Jede Lektion hat ihren Abschnitt und ihr Schild. Die Sonne ist dieselbe wie auf Lindenhof.
- **Zwei Orte im Speicher:** `src/render/stage.ts` baut beide Strecken beim Laden. Der Wechsel ins Schlussrennen läuft hinter dem Übergang.
- **Schatten aufgehellt:** Reifen, Schilder und Boden bekommen im Schatten zusätzliches Himmelslicht (`shadeFill` in `src/render/look.ts`). In der Sonne ändert sich nichts.
- **Rally School:** Tore mit Nummer und Pfeilen (`src/render/gates.ts`), Pylonen, die umfallen, Anzeige ohne Kasten, Übergang zwischen den Lektionen, Abschlussbild. Zu finden unter Settings › Game.
- **Hauptmenü:** Auto mitten im Sprung, Wechsel von Auto und Lackierung sofort sichtbar.
- **Pause und Settings:** fünf Einträge, kurzer Countdown beim Weiterfahren, ein Fenster mit vier Reitern. «Sound» fehlt, bis es Ton gibt.
- **Gestaltung:** Barlow und Barlow Condensed lokal, neue Farben auch in HUD, Rangliste, Ergebnis und Ladebildschirm.

## Fertig in Block 1

- **Lektionen:** acht Aufgaben und ein Schlussrennen über eine Runde gegen drei langsame Gegner. Im entscheidenden Moment bleibt die Zeit fast stehen, bis die richtige Taste kommt.
- **Fahrhilfen in fünf Stufen** (`src/sim/aids.ts`): Ideallinie, Bremshilfe, Lenkhilfe, Stabilität, begrenztes Durchdrehen, automatische Rückkehr.
- **Automatische Schwierigkeit** (`src/sim/skill.ts`): Fahrerwert 0 bis 100, geändert nur nach einem Rennen und dort offen angezeigt.
- **Übungsmodus:** «Practice this bend» im Pausenmenü. Das Rennen wartet unverändert.
- **Profil** (`src/profile.ts`): Version 1, verträgt beschädigte Einträge und lässt unbekannte Teile stehen.

## Messwerte

### Simulierter Anfänger (`npm run sim:novice`, 29.12.2026)

Er reagiert spät, drückt Tasten nur ganz und bremst in jeder zweiten Kurve zu spät. Je 100 Runden:

| | Full | Off |
|---|---|---|
| Runde ohne Abflug, Dreher oder Reifenstapel | **100 %** (Ziel 90 %) | 0 % |
| Abflüge pro Runde | 0,00 | 6,08 |
| Dreher pro Runde | 0,00 | 5,12 |
| Mittlere Rundenzeit | 56,5 s | 82,6 s |

### Die ersten acht Rennen mit «Auto» (`npm run sim:season`, 29.12.2026)

Je 16 simulierte Personen. Sie lernen nicht dazu, echte Spieler schon.

| | Anfänger | Gelegenheitsspieler |
|---|---|---|
| Erstes Rennen auf Platz 3 bis 5 | 14 von 16 | 11 von 16 |
| Mindestens ein Sieg in acht Rennen | 15 von 16 | 15 von 16 |
| Erster Sieg meistens in Rennen | 2 bis 5 | 2 bis 4 |

Ganze Ausgaben in `docs/results/`.

### Rally School in Chrome (`npm run shots:lessons`)

Ein simulierter Schüler drückt mit echten Tasten nur, was aufleuchtet, 250 ms verzögert. Er besteht alle Lektionen, 1:48 min für die Lektionen und 2:55 min mit Schlussrennen. Wer im Rennen nur W hält, fliegt in jeder Kurve ab, schafft keine Runde und liegt nach 27 s auf Platz 7 oder 8.

### 200 Rennen nur mit KI (`npm run sim`, 28.12.2026)

Alle Ziele sind auf jeder Stufe erfüllt, keine Anpassung war nötig. Der Watch-Modus fährt immer auf `hard`. Ganze Ausgaben in `docs/results/`.

| Ziel | `hard` | `medium` | `easy` |
|---|---|---|---|
| Kein Fahrer gewinnt mehr als 30 % | 20 % | 18,5 % | 20,5 % |
| Jeder gewinnt mindestens einmal, wenigste Siege | 7 | 4 | 4 |
| Mindestens 2 Führungswechsel pro Rennen | 3,3 | 3,2 | 3,5 |
| Höchstens 8 Kontakte pro Rennen | 2,7 | 2,9 | 2,7 |
| Davon höchstens 2 schwere | 0,65 | 0,78 | 0,59 |
| Ausfall in mindestens 30 % der Rennen | 49 % | 49 % | 38 % |
| Platz 1 und 2 unter 2 s auseinander | 59 % der Rennen | 56 % | 52 % |

Kontakte sind Mittelwerte: Auf `hard` gab es in 6 % der Rennen mehr als zwei schwere, höchstens fünf.

### Runde und Fahrer

| | Lancia (Ravik R4) | BMW (Solvar C2) |
|---|---|---|
| Fliegende Runde | 49,9 s | 50,0 s |
| Mit Joker Lap | 53,4 s | 53,4 s |

Sprünge 0,63 s und 0,57 s in der Luft. Ohne Stabilitätshilfe bleibt der autonome Fahrer mit beiden Autos und bei wechselndem Grip mit allen Rädern auf der Strecke (Test in `tests/physics.test.ts`).

### Leistung

**Laptop von Livius** (Radeon 860M, `medium`, 1920 × 1009, acht Autos, Phase 2): 59,5 fps, 1 % low 59 fps, langsamstes Bild 33,4 ms. Die Dreiecke lagen mit 1,53 Mio. knapp über dem Budget.

Seither, `npm run check:budget` mit dichterer Stichprobe, Grenze 400 Draw Calls und 1,5 Mio. Dreiecke:

| Kamera | Draw Calls höchstens | Dreiecke höchstens |
|---|---|---|
| Verfolger | 285 | 0,99 Mio. |
| Strecke | 249 | 1,38 Mio. |
| Motorhaube | 295 | 0,96 Mio. |
| Cockpit | 304 | 0,95 Mio. |

Ideallinie und Tore kosten einen bis zwei Draw Calls. In den Menüs sind es höchstens 245 Draw Calls und 0,81 Mio. Dreiecke, auf Falkenried mit acht Autos 321 und 1,16 Mio. (`npm run check:budget -- --school 1`), in der Schule fährt nur eines. Nach dem Laden entstehen keine Shader, Texturen oder Puffer mehr, geprüft vom Startbildschirm über Rally School, Schlussrennen auf Lindenhof, Autowechsel und Rennen bis zum Übungsmodus (`npm run check:hitches`). Echte Bildzeiten kann nur Livius messen.

### Sicht

- Motorhauben- und Cockpitkamera: bei beiden Autos je 105 von 105 Strahlen frei (`npm run check:view`).
- Staub: Über 32 s im Feld war nie ein Auto verdeckt. Am schlechtesten sichtbar war eines mit 26 % im Cockpit und 32 % in der Verfolgerkamera (`npm run check:dust`).

## Bekannte Schwächen und Fehler

1. **Der Waldrand auf Falkenried ist eine gleichmässige Reihe** und wirkt aus der Nähe flach.
2. **Transporter, Zelte und Tower sind einfach gebaut.** Aus dem Auto passt das, beim Blick aus wenigen Metern nicht.
3. **Die Strecke ist leer:** keine Zuschauer, kein Fahrerlager. Das kommt in Block 3, wie Ton und TV-Regie.
- **Laden dauert länger:** hier ohne Grafikkarte 7,6 statt 5,7 s, weil beide Strecken vorbereitet werden.
- Bilder der Lektionen vor Falkenried sind zu dunkel: Das Aufnahme-Werkzeug zeichnete das Himmelslicht nicht. Im Spiel selbst war es immer da.
- Der Fahrerwert zählt nur beendete Rennen. Wer jedes Mal abbricht, behält seine Stufe.
- Die Lenkhilfe ist auf einen simulierten Anfänger abgestimmt, nicht auf Menschen.
- Hände und Handschuhe im Cockpit sind einfach gebaut. Auf dem Handy nicht spielbar.
- `npm run sim` rechnet ohne Bäume als Hindernis, das Spiel mit. Die Bäume stehen mehr als 12 m neben der Strecke.
- Nicht geprüft: Bewegungsgefühl, echtes Gamepad, Vibration, Windows.

## Was nur in der Cloud-Umgebung liegt

| Was | Folge |
|---|---|
| `.cache`: Rohdateien von Poly Haven, rund 214 MB | mit `node tools/fetch-assets.mjs` und `node tools/build-trees.mjs` wieder herstellbar. Zum Spielen nicht nötig |
| `.shots`: Prüfbilder | mit `npm run shots` neu machbar |
| Chromium und Playwright | unter Windows nachinstallieren, siehe `docs/SETUP-WINDOWS.md` |
| Hilfsskripte und Messprotokolle im Arbeitsordner der Sitzung | verfallen, nichts davon braucht das Projekt |
| Gesprächsverlauf | alle Entscheidungen daraus stehen in `CLAUDE.md` und hier |

Alles andere liegt im Repository.

## Entscheidungen

- **Überarbeitung vor Block 1b** (Livius, 29.12.2026) mit einem Bild als Vorlage, siehe `docs/ROADMAP.md`. Sie ersetzt den Selbststart des Tutorials und die alten Menüs.
- **Reihenfolge in sieben Blöcken** und Phase 2 abgenommen (Livius, 29.12.2026), siehe `docs/ROADMAP.md`.
- **Vorbild «How to ski»** auf theline-ski.vercel.app: übernommen ist nur das Prinzip (eine Aufgabe, warten im entscheidenden Moment, zurück an dieselbe Stelle), kein Code, Text oder Gestaltung. Livius hat dafür zwei Adressen in der Umgebung freigegeben.
- **Schaden mit Fahrhilfe:** Je mehr Hilfe, desto weniger Schaden nimmt das eigene Auto. Sonst schied der Anfänger meistens aus. Die Gegner bleiben unverändert.
- **Erstes Rennen:** Start auf Platz 6, damit jemand vorne und jemand hinten ist.
- «Steering help» und «Stability help» heissen neu «Countersteer assist» und «Stability assist», damit sie nicht mit «Driving help» verwechselt werden.
- **Umzug nach Phase 2** (Livius, 28.12.2026): Danach geht es auf seinem Windows-PC mit RTX 4060 weiter. Dort entsteht eine PC-Version nur für Windows, mit mehr Grafik und zum Verkauf. Die Web-Version bleibt als begrenzte Demo. Für die PC-Version wird jetzt noch nichts gebaut. Texturgrösse, Objektdichte und Schattenqualität hängen an den Qualitätsstufen, damit später 4K-Texturen dazukommen können.
- **Entwicklungsautos** (Livius, 28.12.2026): Lancia und BMW werden vor dem Verkauf durch eigene, erfundene Autos ersetzt. Modell, Radpositionen, Kameras und Lackierungen stehen pro Auto in einer Konfigurationsdatei in `src/cars/`.
- **Namen:** Im Spiel stehen nur erfundene Namen. Auf der Credits-Seite bleiben die Originalnamen der Modelle.
- **Fahrgefühl freigegeben** von Livius am 28.12.2026, damals mit dem Platzhalter-Auto. Die Fahrwerte in `src/sim/tuning.ts` bleiben, wie sie sind. Der autonome Fahrer wurde nur über seine Fahrweise schneller.
- **Pull Requests:** Claude führt sie pro Phase selbständig zusammen (Wunsch vom 28.12.2026). Streckenpläne gibt Livius weiterhin vor dem Bau frei.
- **Website:** https://liviusgrob.github.io/dirtline/ zeigt immer den Stand von `main`. Arbeitszweige werden nur getestet und gebaut, weil die Umgebung `github-pages` nur `main` zulässt.
- **Start:** Rennen und Test beginnen erst, wenn der Ladebildschirm weg ist und 30 Bilder hintereinander unter 25 ms lagen, spätestens nach 20 s (`src/render/gate.ts`).
- **Qualität:** `auto` ist Standard: Bild wie `medium`, Auflösung 55 bis 100 %. Der Leistungstest läuft auf festem `medium`, damit Werte vergleichbar bleiben. Andere Stufe: `?bench=1&q=auto`.
- **Bewegungsunschärfe:** Der Alphakanal des Bildes trägt die Nummer des Autos. Jedes Material, das über Autos liegt, muss ihn mit `keepId` stehen lassen, sonst verwischt das Bild falsch.
- **Fahrphysik:** Rapiers `DynamicRayCastVehicleController` trägt Federung und Bodenkontakt. Reifen, Antrieb und Lenkung rechnet `src/sim/car.ts` selbst, weil Rapiers Reifenmodell auf losem Boden nicht driftet, sondern klebt oder rutscht.
- Auto-Modelle nur von Urhebern, die sie nachweislich selbst gebaut haben. Viele «CC BY»-Autos auf Sketchfab stammen aus anderen Spielen und scheiden aus, weil der Hochlader die Lizenz gar nicht vergeben darf.
- Markenlogos und echte Sponsoren werden von allen Autos entfernt.
- **Renault 5** geprüft und als Rennauto unbrauchbar: Räder und Karosserie sind ein verschweisstes Netz, kein Innenraum, Scheiben nur aufgemalt.
- Bäume von Poly Haven haben 1,5 bis 17 Millionen Dreiecke. Deshalb Kiefern und Birken von Sketchfab.
- ambientCG scheidet aus: Poly Haven deckt alles ab.
- three.js bleibt auf 0.187, bis `postprocessing` 0.188 unterstützt.
