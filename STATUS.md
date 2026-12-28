# STATUS

**Phase 1: Ein Auto, ein Streckenabschnitt.** In Arbeit. Planänderung vom Dezember 2026: DIRTLINE ist jetzt ein spielbares Rennspiel, der Zuschauermodus bleibt als zweiter Modus.

## Offen, braucht Livius

- Asset-Liste freigeben: [docs/ASSETS.md](docs/ASSETS.md). Phase 0 ist formal noch nicht freigegeben, Phase 1 läuft auf ausdrücklichen Wunsch schon.
- Autos und Bäume von Sketchfab in `assets/raw/` laden. Bis dahin fährt ein Platzhalter.
- GitHub Pages einschalten (Settings → Pages → Source: GitHub Actions).
- Bildrate auf dem Laptop messen (Taste F) und Fahrgefühl freigeben.

## Vor Phase 2 zu erledigen

- Der autonome Fahrer kommt ohne Stabilitätshilfe von der Strecke ab (`npm run sim`).
- Plan der Rallycross-Strecke von oben zeigen und OK abwarten.

## Entscheidungen

- **Platzhalter-Auto:** «Car Concept» von Khronos (Darmstadt Graphics Group, CC BY 4.0), ohne Logos. Es ist ein moderner Sportwagen und kein Rallycross-Auto. Es wird ersetzt, sobald die Sketchfab-Dateien da sind.
- **Fahrphysik:** Rapiers `DynamicRayCastVehicleController` trägt Federung und Bodenkontakt. Reifen, Antrieb und Lenkung rechnet `src/sim/car.ts` selbst, weil Rapiers Reifenmodell auf losem Boden nicht driftet, sondern klebt oder rutscht.
- Alle Fahrwerte stehen in `src/sim/tuning.ts`.
- Auto-Modelle nur von Urhebern, die sie nachweislich selbst gebaut haben. Viele «CC BY»-Autos auf Sketchfab stammen aus anderen Spielen (Assetto Corsa, BeamNG, NFS, Asphalt) und scheiden aus, weil der Hochlader die Lizenz gar nicht vergeben darf.
- Markenlogos und echte Sponsoren werden von allen Autos entfernt. Die Lackierungen sind erfunden.
- Bäume von Poly Haven haben 1,5 bis 17 Millionen Dreiecke. Deshalb Kiefern und Birken von Sketchfab mit fertigen LODs.
- ambientCG scheidet aus: Der Downloadserver ist gesperrt, und Poly Haven deckt alles ab.
- three.js bleibt auf 0.187, bis `postprocessing` 0.188 unterstützt.
