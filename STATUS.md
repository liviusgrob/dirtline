# STATUS

**Block 1, der Einstieg: gebaut, geprüft und veröffentlicht. Der Test von Livius steht aus.** Phase 2 ist seit dem 29.12.2026 abgenommen. Block 1b und Block 2 sind nicht begonnen.

## Offen, braucht Livius

1. **Tutorial spielen** und sagen, ob eine Lektion unklar oder zu streng ist. Es startet beim ersten Besuch von selbst und steht im Menü unter «How to drive». Mit `?guest=1` startet das Spiel wie beim allerersten Besuch.
2. **Fahrhilfen beurteilen:** ob sie weich genug eingreifen, ob das Fahrgefühl mit «Off» gleich geblieben ist.
3. **Schwierigkeit:** ob das erste Rennen auf Platz 3 bis 5 endet und nach einigen Rennen ein Sieg gelingt.
4. **Leistung** nochmals mit `?bench=1` messen. Neu ist nur die Ideallinie dazugekommen, sie läuft im Leistungstest aber nicht mit. Deshalb zusätzlich mit Taste F im Rennen ablesen.
5. **Vor dem Umstellen des Repositories auf privat:** GitHub Pages braucht dann einen bezahlten Plan, und mit dem neuen Namen ändert sich die Adresse der Seite.

## Fertig in Block 1

- **Tutorial:** acht Lektionen und ein Schlussrennen über eine Runde gegen drei langsame Gegner. Eine Anweisung mit Tastensymbol und Balken, ein Satz bei einem Fehler, sofort zurück an dieselbe Stelle, nach drei Fehlversuchen mehr Hilfe. Im entscheidenden Moment bleibt die Zeit fast stehen, bis die richtige Taste kommt, höchstens knapp vier Sekunden. Tasten für WASD, Pfeile und Gamepad.
- **Fahrhilfen in fünf Stufen** (`src/sim/aids.ts`): Ideallinie, Bremshilfe, Lenkhilfe, Stabilität, begrenztes Durchdrehen, automatische Rückkehr. Grün, Gelb und Rot haben auch verschiedene Formen. Mit Hilfe steht die Verfolgerkamera 75 cm höher, damit man die Linie vor dem Auto sieht.
- **Automatische Schwierigkeit** (`src/sim/skill.ts`): Fahrerwert 0 bis 100, geändert nur nach einem Rennen und dort offen angezeigt. «Driving help»: Auto, Full, Light, Off.
- **Übungsmodus:** «Practice this bend» im Pausenmenü. Das Rennen wartet unverändert und geht danach weiter.
- **Profil** (`src/profile.ts`): Version 1, übernimmt die alte Einstellung der Schwierigkeit, verträgt beschädigte Einträge und lässt unbekannte Teile stehen.
- Nebenbei behoben: verwischte Schlieren im Himmelsbild hinter dem Wald.

## Messwerte

### Simulierter Anfänger (`npm run sim:novice`, 29.12.2026)

Er reagiert spät, drückt Tasten nur ganz und bremst in jeder zweiten Kurve zu spät. Je 100 Runden:

| | Full | Off |
|---|---|---|
| Runde ohne Abflug, Dreher oder Reifenstapel | **100 %** (Ziel 90 %) | 0 % |
| Abflüge pro Runde | 0,00 | 6,08 |
| Dreher pro Runde | 0,00 | 5,12 |
| Mittlere Rundenzeit | 55,9 s | 82,6 s |

### Die ersten acht Rennen mit «Auto» (`npm run sim:season`, 29.12.2026)

Je 16 simulierte Personen. Sie lernen nicht dazu, echte Spieler schon.

| | Anfänger | Gelegenheitsspieler |
|---|---|---|
| Erstes Rennen auf Platz 3 bis 5 | 15 von 16 | 14 von 16 |
| Mindestens ein Sieg in acht Rennen | 15 von 16 | 14 von 16 |
| Erster Sieg meistens in Rennen | 2 bis 5 | 2 bis 4 |

Ganze Ausgaben in `docs/results/`.

### Tutorial in Chrome (`npm run shots:lessons`)

Ein simulierter Schüler spielt es mit echten Tastendrücken durch, dazu Fehler, Überspringen, ein Rennen und den Übungsmodus. Fehlerfrei mit Tastatur und mit nachgestelltem Gamepad. Dauer ohne Fehlversuch 2:19 min. Wie lange echte Anfänger brauchen, zeigt erst der Test.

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

Ideallinie und Tore kosten einen bis zwei Draw Calls. Beim Fahren entstehen keine Shader, Texturen oder Puffer, auch nicht in Tutorial, Rennen und Übungsmodus.

### Sicht

- Motorhauben- und Cockpitkamera: bei beiden Autos je 105 von 105 Strahlen frei (`npm run check:view`).
- Staub: Über 32 s im Feld war nie ein Auto verdeckt. Am schlechtesten sichtbar war eines mit 26 % im Cockpit und 32 % in der Verfolgerkamera (`npm run check:dust`).

## Bekannte Schwächen und Fehler

1. **Gegen die Sonne ist das eigene Auto fast schwarz**, auf diesen Abschnitten sieht man vom Heck wenig.
2. **Die Ideallinie ist im Staub und auf hellem Schotter blass**, und im Cockpit sieht man nur das ferne Stück.
3. **Die Strecke ist leer:** keine Zuschauer, kein Fahrerlager. Das kommt in Block 3, wie Ton und TV-Regie.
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
