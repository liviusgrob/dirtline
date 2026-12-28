# STATUS

**Phase 1: Ein Auto, ein Streckenabschnitt.** Gebaut und spielbar. Bildrate und Fahrgefühl prüft Livius.

## Offen, braucht Livius

- GitHub Pages einschalten (Settings → Pages → Source: GitHub Actions).
- Bildrate auf dem Laptop messen: Taste F, Standardeinstellung `medium`, 1080p.
- Fahrgefühl beurteilen, Fahrwerte mit Taste T verstellen und exportieren.
- Asset-Liste freigeben: [docs/ASSETS.md](docs/ASSETS.md), Autos und Bäume von Sketchfab in `assets/raw/` laden. Bis dahin fährt ein Platzhalter.
- Plan der Rallycross-Strecke freigeben, bevor sie gebaut wird.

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

- **Pull Requests:** Claude führt sie pro Phase selbständig zusammen (Wunsch vom 28.12.2026). Streckenpläne gibt Livius weiterhin vor dem Bau frei.
- **Platzhalter-Auto:** «Car Concept» von Khronos (Darmstadt Graphics Group, CC BY 4.0), ohne Logos. Es ist ein moderner Sportwagen und kein Rallycross-Auto. Es wird ersetzt, sobald die Sketchfab-Dateien da sind.
- **Fahrphysik:** Rapiers `DynamicRayCastVehicleController` trägt Federung und Bodenkontakt. Reifen, Antrieb und Lenkung rechnet `src/sim/car.ts` selbst, weil Rapiers Reifenmodell auf losem Boden nicht driftet, sondern klebt oder rutscht.
- Alle Fahrwerte stehen in `src/sim/tuning.ts`.
- Auto-Modelle nur von Urhebern, die sie nachweislich selbst gebaut haben. Viele «CC BY»-Autos auf Sketchfab stammen aus anderen Spielen (Assetto Corsa, BeamNG, NFS, Asphalt) und scheiden aus, weil der Hochlader die Lizenz gar nicht vergeben darf.
- Markenlogos und echte Sponsoren werden von allen Autos entfernt. Die Lackierungen sind erfunden.
- Bäume von Poly Haven haben 1,5 bis 17 Millionen Dreiecke. Deshalb Kiefern und Birken von Sketchfab mit fertigen LODs.
- ambientCG scheidet aus: Der Downloadserver ist gesperrt, und Poly Haven deckt alles ab.
- three.js bleibt auf 0.187, bis `postprocessing` 0.188 unterstützt.
