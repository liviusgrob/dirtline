# Einrichten unter Windows

Stand 28.12.2026, Entwurf für die Übergabe. Geschrieben und geprüft unter Linux. **Auf einem Windows-PC ist noch kein einziger dieser Schritte gelaufen**, siehe unten.

## Programme

| Programm | Version | Wofür |
|---|---|---|
| Windows | 10 oder 11, 64 Bit | |
| [Git für Windows](https://git-scm.com/download/win) | aktuelle Version | Projekt holen und sichern |
| [Node.js](https://nodejs.org) | 24 LTS, mindestens 22.18 | Bauen, Tests, Rennen im Terminal. Ältere Versionen starten die `.ts`-Skripte nicht direkt. |
| Chrome oder Edge | aktuelle Version | Spielen |
| Grafiktreiber | aktuell von NVIDIA oder AMD | |

In der Cloud lief alles mit Node 22.24.0 und npm 10.9.9, auf GitHub mit Node 24. Einen Editor wie Visual Studio Code braucht es nicht zwingend. Python, Blender und Visual Studio werden nicht gebraucht.

## Vom Klonen bis zum Start

In PowerShell, Zeile für Zeile. Der Ordner sollte nicht in OneDrive liegen, weil `node_modules` Zehntausende kleine Dateien enthält.

```powershell
git clone https://github.com/liviusgrob/dirtline.git
```

```powershell
cd dirtline
```

```powershell
npm ci
```

```powershell
npm run dev
```

Danach die Adresse öffnen, die im Fenster steht, meistens http://localhost:5173. Mit Strg+C beenden.

Meldet PowerShell, dass das Ausführen von Skripts deaktiviert ist, `npm.cmd` statt `npm` schreiben.

## Prüfen und bauen

| Befehl | Was er macht |
|---|---|
| `npm test` | Tests von Physik, Rennen und Startablauf |
| `npm run build` | baut das Spiel nach `dist` |
| `npm run preview` | zeigt das gebaute Spiel auf http://localhost:4173 |
| `npm run sim` | 200 Rennen ohne Grafik mit den Zielen von Phase 2. In der Cloud mit 4 Kernen 9 Minuten |
| `npm run sim -- --races 20 --level easy` | kürzere Probe, Stufe wählbar |
| `npm run plan` | rechnet den Streckenplan neu |
| `npm run notices` | sammelt die Lizenztexte der Bibliotheken |

## Prüfungen mit Bildern

`shots`, `check:view`, `check:budget`, `check:dust` und `check:hitches` steuern Chrome über Playwright. Es steht absichtlich nicht in der `package.json`, weil es in der Cloud schon installiert ist. Unter Windows einmal nachholen:

```powershell
npm install --no-save playwright
```

```powershell
npx playwright install chromium
```

Danach jeweils zuerst `npm run build`, dann zum Beispiel `npm run check:budget`. `npm ci` entfernt Playwright wieder. Die Prüfungen rechnen absichtlich ohne Grafikkarte, damit die Bilder überall gleich aussehen. Über die Bildrate sagen sie nichts, dafür gibt es `?bench=1` im Browser.

## Assets neu erzeugen

Zum Spielen und Programmieren nicht nötig, alle fertigen Dateien liegen in `public/assets`.

| Befehl | Quelle |
|---|---|
| `node tools/build-cars.mjs` | `assets/raw`, liegt im Repository |
| `node tools/build-trees.mjs`, dann `node tools/build-textures.mjs trees` | `assets/raw`, braucht Playwright |
| `node tools/fetch-assets.mjs`, dann `node tools/build-textures.mjs` und `node tools/build-models.mjs` | lädt gut 200 MB von Poly Haven nach `.cache` |

## Was unter Windows nicht oder anders läuft

- **Kein Skript ist bekannt, das unter Windows nicht laufen kann.** Es gibt keine Shell-Skripte, alles ist Node.
- Neun Skripte (`shots`, `check-*`, `build-*`, `fetch-assets`) bauten ihre Pfade so zusammen, dass sie unter Windows gescheitert wären (`C:\C:\…`). Das ist behoben, aber nur unter Linux nachgeprüft.
- Die fünf Prüfungen mit Bildern und `build-trees` brauchen Playwright, siehe oben.
- Rennen im Terminal sind auf demselben Rechner bei gleichem Seed gleich. Ob sie auf Windows Zahl für Zahl dieselben sind wie in der Cloud, ist nicht geprüft. Die Ziele von `npm run sim` müssen trotzdem erfüllt sein.

## Beim ersten Mal auf dem PC prüfen

1. `npm ci`, `npm test` und `npm run build` laufen ohne Fehler durch.
2. `npm run dev` zeigt das Spiel.
3. `npm run sim -- --races 8` läuft durch.
4. Nach dem Nachholen von Playwright: `npm run build`, dann `npm run check:view`.
