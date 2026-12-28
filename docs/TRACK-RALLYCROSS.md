# Streckenplan Rallycross

**Stand:** freigegeben am 28.12.2026 mit fünf Änderungen, sie sind eingearbeitet. Die Strecke steht als `RALLYCROSS` in `src/sim/track.ts`.

![Plan von oben mit Höhenprofil und Tempo](plans/rallycross.png)

Eigenes Layout, keiner echten Strecke nachgebaut. Alle Masse in Metern, 1 Einheit = 1 Meter. Vektorfassung: [plans/rallycross.svg](plans/rallycross.svg).

## Eckdaten

| | vorher | jetzt |
|---|---|---|
| Länge | 1200 m | 1200 m |
| Radius T3 | 20 m | 28 m |
| Runde, fliegend | 57,2 s (gerechnet) | 49,9 s (gefahren) |
| Runde mit stehendem Start | 58,4 s | 51,5 s |
| Joker Lap, länger um | 49 m | 41 m |
| Joker Lap, Zeitverlust | 7 s (gerechnet) | 3,4 s (gefahren) |
| Sechs Runden | 5:54 min | 5:05 min |
| Spitze | 124 km/h | 140 km/h |

Unverändert: 14 m breit, 60 % Schotter und 40 % Asphalt, 7 Kurven, 2 Sprünge, 7,6 m Höhenunterschied, steilste Stelle 14 %.

## Kurven

Gezählt ab dem Anfang der Startgeraden. Die Startlinie liegt bei 50 m.

| Kurve | Richtung | Radius | Gerade davor | Beginn bei | Belag am Eingang | Langsamste Stelle | Querkraft |
|---|---|---|---|---|---|---|---|
| T1 | 114° rechts | 24 m | 165 m | 165 m | Asphalt | 52 km/h | 0,95 g |
| T2 | 80° links | 33 m | 158 m | 371 m | Schotter | 55 km/h | 0,72 g |
| T3 | 176° rechts | 28 m | 68 m | 485 m | Schotter | 44 km/h | 0,74 g |
| T4 | 71° links | 44 m | 140 m | 711 m | Schotter | 63 km/h | 0,72 g |
| T5 | 130° rechts | 20 m | 67 m | 833 m | Asphalt | 44 km/h | 0,98 g |
| T6 | 55° rechts | 51 m | 180 m | 1058 m | Schotter | 88 km/h | 0,72 g |
| T7 | 36° rechts | 35 m | 71 m | 1178 m | Asphalt | 106 km/h | 0,91 g |

## Sprünge

| Sprung | Lage | Tempo | Flugzeit |
|---|---|---|---|
| 1 | 286 m, zwischen T1 und T2 | 103 km/h | 0,63 s |
| 2 | 622 m, zwischen T3 und T4 | 95 km/h | 0,57 s |

## Joker Lap

Schotterschlaufe aussen um T5, 9 m breit, von 793 m bis 923 m. Jeder Fahrer nimmt sie einmal pro Rennen.

## Warum der Fahrer vorher nur 0,36 bis 0,40 g fuhr

Auf der Kreisbahn hält das Auto 0,77 bis 0,83 g auf Schotter und 0,96 bis 1,06 g auf Asphalt. Der Fehler lag allein beim Fahrer:

1. Das Verfahren für die Ideallinie war nicht fertig gerechnet, die Kurven blieben eng. Es arbeitet jetzt von grob nach fein.
2. Er bremste erst, wenn er schon zu schnell war, dann mitten in der Kurve. Das Heck brach aus. Jetzt bremst er nach Plan und lässt die Bremse mit dem Einlenken los.
3. Nach dem Rutscher war er bis zu 5 m neben der Linie und fiel weit unter das mögliche Tempo. Die Lenkung rechnet jetzt mit dem Schräglaufwinkel der Reifen und mit der Lenkhilfe des Autos.

Grip und Leistung sind für Spieler und KI gleich, die Fahrwerte in `src/sim/tuning.ts` blieben unverändert.

## Wie die Zahlen entstanden sind

- Der autonome Fahrer fährt drei Runden mit der echten Fahrphysik: stehender Start, fliegend, Joker Lap. Gerechnet mit dem Hauptauto (Lancia-Masse), das zweite Auto ist auf 0,1 s gleich schnell. Der Fahrer bleibt mindestens 1,0 m vom Rand entfernt.
- Die Renndauer gilt für ein Auto allein, ohne Zweikämpfe.
- Zwei Streckenteile kommen sich nie näher als 52 m.

Neu rechnen: `npm run plan`.
