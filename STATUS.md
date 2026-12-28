# STATUS

**Phase 2, das Rennen: bereit zum Test.** Alle Ziele, die sich ohne Livius prüfen lassen, sind erfüllt. Abgenommen ist die Phase erst, wenn der Laptop 60 fps erreicht. Phase 3 ist nicht begonnen.

## Offen, braucht Livius

1. **Leistungstest auf dem Laptop:** https://liviusgrob.github.io/dirtline/?bench=1, Ziel 60 fps auf `medium`. Letzter Wert vor den neuen Autos: 57,2 fps. Danach dasselbe auf dem PC mit RTX 4060.
2. **Fahrgefühl mit den neuen Autos:** Die Fahrwerte sind unverändert. Die Autos sind aber kürzer und schmaler als der Platzhalter, mit dem das Fahrgefühl freigegeben wurde.
3. **Ein Rennen gegen die KI** und **ein Rennen im Watch-Modus** anschauen.
4. **Entscheide der Nacht** bestätigen oder ändern, siehe unten.

## Fertig in Phase 2

- Strecke Lindenhof: 1,2 km, zwei Sprünge, Joker Lap, nach dem freigegebenen Plan.
- Acht Fahrer mit eigenem Charakter, sechs Runden, drei Schwierigkeitsgrade, Zeitmessung, Bestzeit und Geist der besten Runde.
- Windschatten, spätes Bremsen, Fahrfehler, Dreher, Ausfälle, sichtbare Schäden mit Wirkung auf das Fahren.
- Zwei Autos mit acht erfundenen Lackierungen, je drei Detailstufen, Räder und Lenkrad beweglich, Innenraum mit Fahrer.
- Kiefern und Birken von Sketchfab statt der alten Baumkarten.

## Messwerte

### 200 Rennen nur mit KI (`npm run sim`, Stufe `hard`, 28.12.2026)

Der Watch-Modus fährt immer auf `hard`. Keine Anpassung war nötig. Ganze Ausgabe: `docs/results/sim-200-hard-2026-12-28.txt`.

| Ziel | Wert | |
|---|---|---|
| Kein Fahrer gewinnt mehr als 30 % | 20 % | erfüllt |
| Jeder gewinnt mindestens einmal | mindestens 7 Siege | erfüllt |
| Mindestens 2 Führungswechsel pro Rennen | 3,3 | erfüllt |
| Höchstens 8 Kontakte pro Rennen | 2,7 | erfüllt |
| Davon höchstens 2 schwere | 0,65 | erfüllt |
| Ausfall in mindestens 30 % der Rennen | 49 % | erfüllt |
| Platz 1 und 2 meistens unter 2 s auseinander | in 59 % der Rennen, Median 1,70 s | erfüllt |

Kontakte sind Mittelwerte: In 6 % der Rennen gab es mehr als zwei schwere, höchstens fünf.

Die Stufen `easy` und `medium` gelten nur, wenn Livius mitfährt. Sie sind nicht auf diese Ziele abgestimmt, die Messung läuft noch.

### Runde und Fahrer

| | Lancia (Ravik R4) | BMW (Solvar C2) |
|---|---|---|
| Fliegende Runde | 49,9 s | 50,0 s |
| Mit Joker Lap | 53,4 s | 53,4 s |

Sprünge 0,63 s und 0,57 s in der Luft. Ohne Stabilitätshilfe bleibt der autonome Fahrer mit beiden Autos und bei wechselndem Grip mit allen Rädern auf der Strecke (Test in `tests/physics.test.ts`).

### Leistung

Acht Autos, Stufe `medium`, je 15 Zeitpunkte über 51 s (`npm run check:budget`). Grenze: 400 Draw Calls und 1,5 Mio. Dreiecke.

| Kamera | Draw Calls höchstens | Dreiecke höchstens |
|---|---|---|
| Verfolger | 278 | 0,98 Mio. |
| Strecke | 259 | 1,40 Mio. |
| Motorhaube | 276 | 0,91 Mio. |
| Cockpit | 281 | 0,91 Mio. |

- Während der Fahrt entstehen keine Shader, Texturen oder Puffer mehr, geprüft auf `low`, `medium`, `high` und im Leistungstest (`npm run check:hitches`).
- **Die Bildrate ist hier nicht prüfbar.** Messungen von Livius vor den neuen Autos und Bäumen:

| Rechner | Schnitt | 1 % low | Langsamstes Bild | GPU im Schnitt |
|---|---|---|---|---|
| AMD Radeon 860M, 1920 × 998 | 56,6 und 57,2 fps | 30 fps | 85 und 66 ms | 13,8 und 13,4 ms |
| RTX 4060, 958 × 944, erster Start | – | – | 10229 ms | – |
| RTX 4060, zweiter Start | 156 fps | – | 594 ms | – |

### Sicht

- Motorhauben- und Cockpitkamera: bei beiden Autos je 105 von 105 Strahlen frei (`npm run check:view`).
- Staub: Über 32 s im Feld war nie ein Auto verdeckt. Am schlechtesten sichtbar war eines mit 26 % im Cockpit und 32 % in der Verfolgerkamera (`npm run check:dust`).

### Im laufenden Spiel bedient

Im gebauten Spiel mit Chrome: Menü, Autowahl, Rennen gegen die KI vom Start bis zur Rangliste, Bestzeit, Rekord, Geist, «Race again», Pause, «Leave race», Watch bis zur Rangliste und nächstes Rennen. Keine Fehlermeldung. Für den Fahrer sass dabei der autonome Fahrer am Steuer, und die Zeit lief schneller als echt.

## Entscheide der Nacht, leicht rückgängig zu machen

| Entscheid | Wo ändern |
|---|---|
| Autos heissen «Ravik R4» (Lancia) und «Solvar C2» (BMW) | `src/cars/delta.ts`, `src/cars/e30.ts` |
| Sponsor «BRISK» heisst neu «HELMRA», weil BRISK ein echter Hersteller von Zündkerzen ist | `src/cars/teams.ts`, `src/render/props.ts` |
| Test «bleibt auf der Strecke» misst alle Räder statt eines festen Abstands der Automitte | `tests/physics.test.ts` |
| Bei langer Brennweite zeigen ferne Bäume und Steine etwas früher die gröbere Stufe, sonst lag die Streckenkamera mit 1,81 Mio. Dreiecken über dem Budget | `nearness` in `src/render/field.ts` |
| Im Startmenü sind Positionsturm und Ampel ausgeblendet | letzte Zeilen in `src/ui/style.css` |
| Die Meldung «New record» verschwindet, sobald die Rangliste erscheint | letzte Zeilen in `src/ui/style.css` |
| Der Renault steht nirgends im Spiel, weil es noch kein Fahrerlager gibt | – |

## Bekannte Schwächen und Fehler

1. **Die Strecke ist leer:** keine Zuschauer, kein Fahrerlager, keine Zelte und Fahrzeuge am Rand.
2. **Streckenkameras sind einfach:** Sie folgen einem Auto und zeigen zeitweise ein leeres Stück Strecke. Die TV-Regie kommt in Phase 3.
3. **Der Waldboden wirkt kahl** und der Wald im Hintergrund gleichförmig.
- Kein Ton (Phase 4). Auf dem Handy nicht spielbar, die Touch-Steuerung kommt in Phase 4.
- Hände und Handschuhe im Cockpit sind einfach gebaut.
- `npm run sim` rechnet ohne Bäume als Hindernis, das Spiel mit. Die Bäume stehen mehr als 12 m neben der Strecke.
- Nicht geprüft: Bewegungsgefühl, Gamepad, Vibration, Windows.

## Übergabe (Teil D)

Vorbereitet, gilt aber erst nach der Abnahme von Phase 2.

| Punkt | Stand | Hängt noch vom Test ab |
|---|---|---|
| `main` baut fehlerfrei | bei jedem Merge auf GitHub geprüft | Korrekturen nach dem Test |
| [docs/LICENSES.md](docs/LICENSES.md) | fertig | nein |
| [docs/SETUP-WINDOWS.md](docs/SETUP-WINDOWS.md) | Entwurf | ja, unter Windows ist noch nichts gelaufen |
| `STATUS.md` | dieser Stand | ja, Bildrate und Fahrgefühl fehlen |
| Was nur in der Cloud liegt | unten | nein |
| [docs/HANDOVER.md](docs/HANDOVER.md), Zusammenfassung zum Weitergeben | Entwurf | ja, die markierten Zeilen |

### Was nur in der Cloud-Umgebung liegt

| Was | Folge |
|---|---|
| `.cache`: Rohdateien von Poly Haven, rund 214 MB | mit `node tools/fetch-assets.mjs` und `node tools/build-trees.mjs` wieder herstellbar. Zum Spielen nicht nötig |
| `.shots`: Prüfbilder | mit `npm run shots` neu machbar |
| Chromium und Playwright | unter Windows nachinstallieren, siehe `docs/SETUP-WINDOWS.md` |
| Hilfsskripte und Messprotokolle im Arbeitsordner der Sitzung | verfallen, nichts davon braucht das Projekt |
| Gesprächsverlauf | alle Entscheidungen daraus stehen in `CLAUDE.md` und hier |

Alles andere liegt im Repository.

## Entscheidungen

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
