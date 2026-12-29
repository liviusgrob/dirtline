# Streckenplan Rally School

**Stand:** 29.12.2026, wartet auf die Freigabe von Livius. Bis dahin steht nur dieser Plan (`TRAINING` in `src/sim/training.ts`), gebaut ist nichts.

![Plan von oben mit Höhenprofil und Tempo](plans/training.png)

«Falkenried» ist ein alter Flugplatz: offen, flach, weite Sicht. Er kommt nur in der Rally School vor. Eigenes Layout, erfundener Name. Alle Masse in Metern.

| | |
|---|---|
| Länge | 1208 m Rundkurs, damit eine Lektion an die nächste anschliesst |
| Breite | 14 bis 20 m, bei den Toren und beim Gegenlenken am breitesten |
| Belag | 64 % Asphalt, 36 % Schotter |
| Höhenunterschied | 2,4 m, fast alles davon ist die Sprungrampe |
| Auslauf | rundum mindestens 24 m flache Wiese, keine Mauern aus Beton |
| Runde am Stück | 43,6 s, autonomer Fahrer mit der echten Fahrphysik |
| Schule | etwa 2 Minuten, danach das Schlussrennen auf Lindenhof |

## Abschnitte

| | Lektion | Lage | Dafür gebaut |
|---|---|---|---|
| 1 | Gas geben | 8 bis 152 m | gerade Landebahn, 18 m breit |
| 2 | Lenken | 204 bis 338 m | drei Tore, abwechselnd links und rechts, 20 m breit |
| 3 | Bremsen | 360 bis 516 m | lange Anfahrt, dann 90° rechts mit 24 m Radius |
| 4 | Gas wegnehmen | 523 bis 666 m | schneller Knick, 50° links mit 48 m Radius |
| 5 | Drift | 672 bis 794 m | Schotterkehre, 140° rechts mit 27 m Radius |
| 6 | Gegenlenken | 798 bis 892 m | gerader Schotterplatz, 20 m breit |
| 7 | Sprung | 868 bis 992 m | Rampe mit 2 m Höhe, flache Landung |
| 8 | Joker Lap | 1038 bis 1196 m | Schotterschlaufe links aussen um die letzte Kurve |

## Umgebung

- **In der Mitte:** Hangar, Fahrerlager mit Zelten und Transportern, kleiner Tower, Windsack.
- **An der Strecke:** Traversentore mit Nummer, bemalte Reifenstapel, Pylonen, Fahnen, Absperrungen, Schilder mit Kurvenpfeilen.
- **Ringsum:** trockene Wiese, einzelne Birken, Wald erst am Horizont. Lindenhof ist dagegen eine Strecke im Wald.
- **Licht:** dieselbe tiefe Sonne wie auf Lindenhof. Sie steht in den ersten Lektionen seitlich hinter dem Auto.

Neu berechnen: `npm run plan:school`.
