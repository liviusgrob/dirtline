# DIRTLINE, Zusammenfassung zum Weitergeben

Stand 29.12.2026, nach Block 1. Zeilen mit ⏳ hängen noch vom Test von Livius ab.

**Was es ist:** ein Rallycross-Rennspiel für den Browser. Man fährt gegen sieben KI-Fahrer oder schaut acht KI-Fahrern zu. Spielbar unter https://liviusgrob.github.io/dirtline/.

**Was fertig ist:** Phase 0 (Assets), Phase 1 (Fahren und Look), Phase 2 (das Rennen) und Block 1 (Tutorial, Fahrhilfen, automatische Schwierigkeit) sind gebaut. Eine Strecke von 1,2 km mit Joker Lap, sechs Runden, zwei Autos, acht Fahrer mit eigenem Charakter, automatische Schwierigkeit, Bestzeit und Geist. In 200 Testrennen ohne Grafik sind alle Ziele für spannende Rennen erfüllt.

- Phase 2 ist abgenommen, der Laptop erreicht 59,5 fps mit acht Autos auf `medium`
- ⏳ Tutorial, Fahrhilfen und Schwierigkeit mit echten Spielern
- ⏳ Einrichtung unter Windows, noch nie ausprobiert

**Was fehlt:** Trennung in Demo und Vollversion, Garage, Ton und TV-Regie, Karriere, Multiplayer, neue Strecken und die PC-Version, in dieser Reihenfolge nach `docs/ROADMAP.md`.

**Wie es weitergeht:** Das Projekt zieht auf den Windows-PC von Livius um. Dort entsteht eine PC-Version zum Verkauf, die Web-Version bleibt als Demo.

**Vor dem Verkauf zwingend:** Die beiden Autos ersetzen, denn Form und Marke gehören Lancia und BMW. Namen auf Markenrechte prüfen. Alles Weitere steht in [LICENSES.md](LICENSES.md).

**Technik in einem Satz:** TypeScript, Three.js und Rapier, gebaut mit Vite, Simulation und Darstellung getrennt, jeder Stand auf `main` wird automatisch getestet und veröffentlicht.

**Wo man anfängt:**

1. [CLAUDE.md](../CLAUDE.md): der Auftrag mit allen Regeln und Phasen
2. [STATUS.md](../STATUS.md): Stand, Messwerte, offene Punkte, Entscheidungen
3. [SETUP-WINDOWS.md](SETUP-WINDOWS.md): vom Klonen bis zum Start
4. [LICENSES.md](LICENSES.md): was verkauft werden darf
