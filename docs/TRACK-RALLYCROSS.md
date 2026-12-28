# Streckenplan Rallycross

**Stand:** Entwurf, wartet auf Freigabe. Gebaut wird erst, wenn der Leistungstest (`?bench=1`) auf dem Laptop 60 fps erreicht und Livius den Plan freigibt.

![Plan von oben mit Höhenprofil und Tempo](plans/rallycross.png)

Eigenes Layout, keiner echten Strecke nachgebaut. Alle Masse in Metern, 1 Einheit = 1 Meter. Vektorfassung: [plans/rallycross.svg](plans/rallycross.svg).

## Eckdaten

| | |
|---|---|
| Länge | 1200 m |
| Breite | 14 m |
| Belag | 60 % Schotter, 40 % Asphalt |
| Kurven | 7 |
| Sprünge | 2 |
| Höhenunterschied | 7,6 m, steilste Stelle 14 % |
| Joker Lap | 49 m länger, kostet etwa 7 s |
| Rennen | 6 Runden, etwa 5:54 min |
| Runde | etwa 57 s fliegend, 58,4 s mit stehendem Start |
| Spitze | etwa 124 km/h |

## Kurven

Gezählt ab dem Anfang der Startgeraden. Die Startlinie liegt bei 50 m.

| Kurve | Richtung | Radius | Gerade davor | Beginn bei | Belag am Eingang |
|---|---|---|---|---|---|
| T1 | 114° rechts | 24 m | 165 m | 165 m | Asphalt |
| T2 | 80° links | 33 m | 178 m | 391 m | Schotter |
| T3 | 176° rechts | 20 m | 68 m | 505 m | Schotter |
| T4 | 71° links | 44 m | 140 m | 706 m | Schotter |
| T5 | 130° rechts | 20 m | 67 m | 828 m | Asphalt |
| T6 | 55° rechts | 51 m | 185 m | 1058 m | Schotter |
| T7 | 36° rechts | 35 m | 71 m | 1178 m | Asphalt |

## Sprünge

| Sprung | Lage | Tempo | Flugzeit |
|---|---|---|---|
| 1 | 286 m, zwischen T1 und T2 | 97 km/h | 0,63 s |
| 2 | 622 m, zwischen T3 und T4 | 91 km/h | 0,52 s |

## Joker Lap

Die Zusatzschlaufe führt auf Schotter aussen um T5 herum. Jeder Fahrer muss sie einmal pro Rennen fahren.

## Wie die Zahlen entstanden sind

- Rundenzeit, Tempo und Flugzeiten: Der autonome Fahrer fährt die Runde mit der echten Fahrphysik des Spiels. Er bleibt dabei mindestens 2,1 m vom Rand entfernt.
- Die Zeit der Joker Lap ist nur gerechnet, noch nicht mit der Fahrphysik gefahren.
- Die Renndauer gilt für ein Auto allein, ohne Zweikämpfe.
- Zwei Streckenteile kommen sich nie näher als 42 m. Dort ist Platz für Auslaufzonen, Zuschauer und Kameras.

Neu rechnen: `npm run plan`.
