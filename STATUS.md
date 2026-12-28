# STATUS

**Phase 2, das Rennen.** Der Streckenplan ist mit fünf Änderungen freigegeben (28.12.2026). Fertig ist die Phase erst, wenn der Laptop 60 fps erreicht.

## Offen, braucht Livius

- **Leistungstest auf beiden Rechnern wiederholen:** https://liviusgrob.github.io/dirtline/?bench=1
- **Modelle von Sketchfab in `assets/raw/`:** Delta, E30, Kiefern und Birken fehlen noch, Livius legt sie einzeln ab. Der Renault 5 ist da und geprüft: Räder und Karosserie sind ein verschweisstes Netz, kein Innenraum, Scheiben nur aufgemalt, nur eine Farbtextur. So ist er als Rennauto unbrauchbar. Ersetzt wird er erst nach Rücksprache.

## Leistung

Messung von Livius am 28.12.2026 vor dem Umbau (AMD Radeon 860M, `medium`, 1920 × 1009, ein Auto): 42 bis 44 fps, langsamstes Bild 133 ms, 1 % low 12 fps, 755 bis 1116 Draw Calls, 2,2 bis 4,7 Mio. Dreiecke.

Nach dem Umbau mit **acht** Autos auf `medium`, Schatten und Nachbearbeitung mitgezählt, je 15 Zeitpunkte über 25 s (`npm run check:budget`, Grenze 400 Draw Calls und 1,5 Mio. Dreiecke):

| Kamera | Draw Calls höchstens | Dreiecke höchstens |
|---|---|---|
| Verfolger | 198 | 1,27 Mio. |
| Strecke | 190 | 1,30 Mio. |
| Motorhaube | 198 | 1,30 Mio. |
| Cockpit | 200 | 1,23 Mio. |

Messungen von Livius am 28.12.2026 mit acht Autos, vor dem Startfilter und der Einsparung am Boden:

| Rechner | Schnitt | 1 % low | Langsamstes Bild | GPU im Schnitt |
|---|---|---|---|---|
| AMD Radeon 860M, 1920 × 998 | 56,6 und 57,2 fps | 30 fps | 85 und 66 ms (Streckenkamera) | 13,8 und 13,4 ms |
| RTX 4060, 958 × 944, erster Start | – | – | 10229 ms (Verfolger) | – |
| RTX 4060, zweiter Start | 156 fps | – | 594 ms (Verfolger) | – |

- **Start:** Rennen und Test beginnen erst, wenn der Ladebildschirm weg ist und 30 Bilder hintereinander unter 25 ms lagen, spätestens nach 20 s (`src/render/gate.ts`). Der späte Shader entstand, weil sich alle Schattenwerfer ein Material teilten. Geprüft mit leerem Browserprofil ohne Shader-Cache: Während der Fahrt entsteht nichts mehr. Die Übersetzung durch den Windows-Treiber selbst ist hier nicht prüfbar.
- **Boden:** Der Bodenshader brauchte an der Streckenkamera 43 % der Bildzeit. Er liest jetzt nur Schichten, die man sieht, und das Sonnenlicht wird einmal statt dreimal gerechnet. Mit Software-Rendering kostet der Boden 42 % weniger, das ganze Bild etwa 30 % weniger. Was davon auf der Grafikkarte ankommt, zeigt erst die Messung.
- Alle Autos sind Instanzen gemeinsamer Meshes mit drei Detailstufen. Bäume, Gras, Büsche, Steine, Reifen und Betonelemente liegen in `src/render/field.ts`: zellenweise aussortiert, mit LOD und eigenen groben Schattenkörpern pro Kaskade. Gras wirft keinen Schatten.
- `npm run check:hitches` fährt den Test mit acht Autos im Browser und bricht ab, wenn nach dem Ladebildschirm noch ein Shader, eine Textur oder ein Puffer entsteht. Stand: keiner. Ausnahme ist die Stufe `auto`: Ein Wechsel der Auflösung legt die Bildspeicher neu an.
- `auto` ist Standard: Bild wie `medium`, Auflösung 55 bis 100 %. Der Leistungstest läuft auf festem `medium`, damit Werte vergleichbar bleiben. Andere Stufe: `?bench=1&q=auto`.
- Die Bildrate selbst ist hier nicht prüfbar.

## Streckenplan Rallycross

- `npm run plan` rechnet den Plan neu. Der autonome Fahrer fährt die Runde mit der echten Fahrphysik: 57 s fliegend, 58,4 s stehend, Sprünge 0,63 s und 0,52 s, mindestens 2,1 m Abstand zum Rand.
- Sprung 2 lag zuerst zu nah an T4, der Fahrer kam dort 16 m von der Strecke ab. Er wurde um 46 m nach vorne verlegt.
- Die Joker Lap ist erst als Linie gerechnet, nicht mit der Fahrphysik gefahren.

## Geprüft in Phase 1

- Standbilder aller vier Kameras angeschaut (`npm run shots`, Software-Rendering).
- Freie Sicht der Motorhauben- und Cockpitkamera: je 105 von 105 Strahlen (`npm run check:view`). Bei jedem neuen Auto wiederholen.
- Der autonome Fahrer bleibt mit jeder Kombination der Fahrhilfen und bei Grip 0,68 bis 1,05 auf der Strecke, mindestens 2,7 m vom Rand (Test in `tests/physics.test.ts` mit 0,74 bis 0,98).
- Tasten, Menüs, Pause und Fahrwerte-Menü im laufenden Spiel bedient, ohne Fehler.
- Nicht geprüft: Bewegungsgefühl, Gamepad und Vibration.

## Bekannte Schwächen

- Das Auto ist ein flacher Sportwagen und kein Rallycross-Auto.
- Der Wald besteht aus wenigen Baumformen und wirkt aus der Nähe wie Karten.
- Am Streckenrand fehlen Menschen, Zelte und Fahrzeuge, dadurch wirkt es leer.
- Im Pulk verdeckt der Staub die hinteren Autos teilweise stark.

## Entscheidungen

- **Umzug nach Phase 2** (Livius, 28.12.2026): Danach geht es auf seinem Windows-PC mit RTX 4060 weiter. Dort entsteht eine PC-Version nur für Windows, mit mehr Grafik und zum Verkauf. Die Web-Version bleibt als begrenzte Demo. Für die PC-Version wird jetzt noch nichts gebaut. Texturgrösse, Objektdichte und Schattenqualität hängen an den Qualitätsstufen, damit später 4K-Texturen dazukommen können.
- **Entwicklungsautos** (Livius, 28.12.2026): Lancia und BMW werden vor dem Verkauf durch eigene, erfundene Autos ersetzt. Modell, Radpositionen, Kameras und Lackierungen stehen pro Auto in einer Konfigurationsdatei.
- **Namen:** Im Spiel stehen nur erfundene Namen. Auf der Credits-Seite bleiben die Originalnamen der Modelle.
- **Übergabe:** Die sechs Punkte dafür stehen in `CLAUDE.md` am Ende von Phase 2 und beginnen erst nach der Abnahme.
- **Fahrgefühl freigegeben** von Livius am 28.12.2026. Die Fahrwerte in `src/sim/tuning.ts` bleiben, wie sie sind. Der autonome Fahrer wird nur über seine Fahrweise schneller.
- **Bewegungsunschärfe:** Der Alphakanal des Bildes trägt die Nummer des Autos. Jedes Material, das über Autos liegt, muss ihn mit `keepId` stehen lassen, sonst verwischt das Bild falsch.
- **Website:** https://liviusgrob.github.io/dirtline/ zeigt immer den Stand von `main`. Arbeitszweige werden nur getestet und gebaut, weil die Umgebung `github-pages` nur `main` zulässt.
- **Pull Requests:** Claude führt sie pro Phase selbständig zusammen (Wunsch vom 28.12.2026). Streckenpläne gibt Livius weiterhin vor dem Bau frei.
- **Platzhalter-Auto:** «Car Concept» von Khronos (Darmstadt Graphics Group, CC BY 4.0), ohne Logos. Es ist ein moderner Sportwagen und kein Rallycross-Auto. Es wird ersetzt, sobald die Sketchfab-Dateien da sind.
- **Fahrphysik:** Rapiers `DynamicRayCastVehicleController` trägt Federung und Bodenkontakt. Reifen, Antrieb und Lenkung rechnet `src/sim/car.ts` selbst, weil Rapiers Reifenmodell auf losem Boden nicht driftet, sondern klebt oder rutscht.
- Alle Fahrwerte stehen in `src/sim/tuning.ts`.
- Auto-Modelle nur von Urhebern, die sie nachweislich selbst gebaut haben. Viele «CC BY»-Autos auf Sketchfab stammen aus anderen Spielen (Assetto Corsa, BeamNG, NFS, Asphalt) und scheiden aus, weil der Hochlader die Lizenz gar nicht vergeben darf.
- Markenlogos und echte Sponsoren werden von allen Autos entfernt. Die Lackierungen sind erfunden.
- Bäume von Poly Haven haben 1,5 bis 17 Millionen Dreiecke. Deshalb Kiefern und Birken von Sketchfab mit fertigen LODs.
- ambientCG scheidet aus: Der Downloadserver ist gesperrt, und Poly Haven deckt alles ab.
- three.js bleibt auf 0.187, bis `postprocessing` 0.188 unterstützt.
