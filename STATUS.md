# STATUS

**Phase 2: Das Rennen.** Der Streckenplan liegt zur Freigabe bereit: [docs/plans/rallycross.png](docs/plans/rallycross.png). Phase 1 ist gebaut und zusammengeführt. Bildrate und Fahrgefühl prüft Livius.

## Offen, braucht Livius

- Bildrate auf dem Laptop messen: Taste F, Standardeinstellung `medium`, 1080p.
- Fahrgefühl beurteilen, Fahrwerte mit Taste T verstellen und exportieren.
- Asset-Liste freigeben: [docs/ASSETS.md](docs/ASSETS.md), Autos und Bäume von Sketchfab in `assets/raw/` laden. Bis dahin fährt ein Platzhalter.
- Plan der Rallycross-Strecke freigeben, bevor sie gebaut wird.

## Streckenplan Rallycross

- `npm run plan` rechnet den Plan neu. Der autonome Fahrer fährt die Runde mit der echten Fahrphysik: 57 s fliegend, 58,4 s stehend, Sprünge 0,63 s und 0,52 s, mindestens 2,1 m Abstand zum Rand.
- Sprung 2 lag zuerst zu nah an T4, der Fahrer kam dort 16 m von der Strecke ab. Er wurde um 46 m nach vorne verlegt.
- Die Joker Lap ist erst als Linie gerechnet, nicht mit der Fahrphysik gefahren.

## Geprüft in Phase 1

- Standbilder aller vier Kameras angeschaut (`npm run shots`, Software-Rendering).
- Freie Sicht der Motorhauben- und Cockpitkamera: je 105 von 105 Strahlen (`npm run check:view`). Bei jedem neuen Auto wiederholen.
- Der autonome Fahrer bleibt mit jeder Kombination der Fahrhilfen und bei Grip 0,68 bis 1,05 auf der Strecke, mindestens 2,7 m vom Rand (Test in `tests/physics.test.ts` mit 0,74 bis 0,98).
- Tasten, Menüs, Pause und Fahrwerte-Menü im laufenden Spiel bedient, ohne Fehler.
- Nicht geprüft: Bildrate, Bewegungsgefühl, Gamepad und Vibration.

## Bekannte Schwächen

- Das Auto ist ein flacher Sportwagen und kein Rallycross-Auto.
- Der Wald besteht aus wenigen Baumformen und wirkt aus der Nähe wie Karten.
- Am Streckenrand fehlen Menschen, Zelte und Fahrzeuge, dadurch wirkt es leer.

## Entscheidungen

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
