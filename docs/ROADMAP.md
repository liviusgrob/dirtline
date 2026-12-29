# ROADMAP

Reihenfolge von Livius, 29.12.2026. Sie ersetzt die Phasen 3 bis 5 des ursprünglichen Auftrags. Phase 0 bis 2 sind abgenommen.

| Block | Inhalt | Stand |
|---|---|---|
| 1. Einstieg | Tutorial, Fahrhilfen, automatische Schwierigkeit, Übungsmodus, Profil | veröffentlicht, von Livius getestet |
| 1. Überarbeitung | Fehler aus dem Test, Startbildschirm, Rally School, Hauptmenü, Pause und Settings | gebaut, wartet auf den Test von Livius |
| 1b. Demo und Vollversion | aus einem Code zwei Ausgaben: «demo» und «full» | offen |
| 2. Garage | Hauptmenü mit drehbarem 3D-Auto, Autowahl, Profil, Coins, Shop, Trophy Road, Werbung für eigene Spiele in der Demo | offen |
| 3. Atmosphäre | Ton, Zuschauer und Leben am Streckenrand, TV-Regie, Trailer | offen |
| 4. Karriere | fünf Kapitel, bis zu drei Sterne pro Event | offen |
| 5. Multiplayer | echte Spieler im Race-Modus, Watch zeigt laufende Rennen live | offen |
| 6. Neue Strecken | andere Naturumgebungen | offen |
| 7. PC-Version | nur Windows | offen |

Immer nur ein Block. Der nächste beginnt erst, wenn Livius ihn freigibt.

## Regeln für alle Blöcke

- Coins gibt es nur durch Spielen, nie für Geld.
- Kein Teil macht ein Auto rundum besser. Reifen haben Vor- und Nachteile.
- Gegner bekommen keinen Tempobonus.
- Alle Texte im Spiel sind Englisch.
- Die Tests und das Leistungsbudget aus Phase 1 und 2 gelten weiter: 60 fps auf dem Laptop, höchstens 400 Draw Calls und 1,5 Mio. Dreiecke auf `medium`.

## Block 1: Einstieg

Problem: Für Anfänger ist das Spiel zu schwer, vor allem Driften und Kurven.

**A. Tutorial.** Dauert etwa drei Minuten und ist jederzeit mit Esc überspringbar. Wo man es startet, steht unter «Überarbeitung von Block 1».

- Immer nur eine kurze Anweisung mit Tastensymbol und Fortschrittsbalken, während man fährt. Weiter geht es erst, wenn der Spieler es geschafft hat.
- Bei einem Fehler ein Satz, was falsch war, dann sofort zurück vor dieselbe Stelle. Nach drei Fehlversuchen hilft das Spiel stärker mit.
- Lektionen: Gas, Lenken, vor der Kurve bremsen, Gas wegnehmen zum Eindrehen, Drift mit der Handbremse, Gegenlenken, Sprung, Joker Lap. Zum Schluss ein kurzes Rennen gegen drei langsame Gegner.
- Tastensymbole passen sich an Tastatur oder Gamepad an.

**B. Fahrhilfen in fünf Stufen**, von voller Hilfe bis keine.

- Ideallinie am Boden: grün für Gas, gelb für Lupfen, rot für Bremsen.
- Bremshilfe, Lenkhilfe zur Linie, stärkere Stabilitätshilfe gegen Dreher, begrenztes Durchdrehen der Räder.
- Nach einem Abflug oder wenn man feststeckt, schnell und ohne Tastendruck zurück auf die Strecke.
- Die Hilfen sind weich und nehmen einem nie das Steuer weg. Ohne Hilfe bleibt das Fahrgefühl aus Phase 1 genau gleich.

**C. Automatische Schwierigkeit.** Ein Fahrerwert aus Platzierung, Abflügen, Drehern und Rundenzeit bestimmt Tempo der Gegner und Stufe der Hilfe. Angepasst wird nur zwischen den Rennen. Ziel für neue Spieler: im ersten Rennen Platz 3 bis 5, nach einigen Rennen ein Sieg. Einstellung «Driving help»: Auto, Full, Light, Off.

**D. Übungsmodus.** Im Pausenmenü übt «Practice this bend» die letzte Kurve allein, beliebig oft.

**E. Profil.** Fahrerwert und Fortschritt liegen lokal in einem versionierten Profil, das später Coins, Trophäen, Freischaltungen und ein Online-Konto aufnehmen kann.

**Fertig, wenn** ein simulierter Anfänger (späte Reaktion, nur volle Tastendrücke, bremst oft zu spät) mit voller Hilfe in mindestens 90 % von 100 Versuchen eine Runde ohne Abflug oder Dreher schafft, der Vergleich mit «Off» vorliegt und Livius getestet hat.

## Überarbeitung von Block 1

Auftrag von Livius nach seinem Test, 29.12.2026, mit einem Bild als Vorlage. Kommt vor Block 1b. Wo sie dem Text von Block 1 widerspricht, gilt die Überarbeitung.

**Grundsatz:** Steuerung und Fahrgefühl bleiben unverändert, Anfänger bekommen mehr Halt. Tastatur ist Standard, die Maus bedient die Menüs, ein Controller funktioniert zusätzlich. Controller-Symbole erscheinen erst nach einem echten Druck auf eine Controller-Taste.

1. **Fehler aus dem Test.** Der Hinweis beim Lenken rechnet Fahrtrichtung und Drehung ein. Wer nur die aufleuchtenden Tasten mit 250 ms Verzögerung drückt, besteht jede Lektion in höchstens 5 Versuchen. Nach 3 Fehlversuchen mehr Hilfe, nach 5 zusätzlich der Knopf «Next lesson». Volle Fahrhilfe fährt nicht mehr selbst: Nur W ergibt keine saubere Runde, der simulierte Anfänger schafft weiterhin mindestens 90 von 100. Das eigene Auto ist im Gegenlicht heller, die Ideallinie besser sichtbar.
2. **Startbildschirm** über der echten 3D-Szene, auch beim ersten Besuch. Nichts startet mehr von selbst.
3. **Rally School** (früher «How to drive») unter Settings › Game, auf der eigenen Übungsstrecke «Falkenried» (Plan in `docs/TRACK-TRAINING.md`) mit Toren, Pylonen und einer Anzeige ohne dunklen Kasten.
4. **Hauptmenü** mit dem gewählten Auto mitten im Sprung, Autowahl und Lackierungen unten rechts.
5. **Pause und Settings:** fünf Einträge in der Pause, ein gemeinsames Fenster für Einstellungen.

**Gestaltung:** Barlow Condensed ExtraBold Italic für Titel und Menü, Barlow für Text. Dunkel `#0B171C`, Hell `#F6F2E8`, Orange `#D94A0B` für die Auswahl, Gelb `#FFC247` für aktive Taste, Trophäen und Coins. Gilt auch für HUD, Ladebildschirm und Rangliste.

**Fertig, wenn** jeder Bildschirm in 1920 × 1080 und 1280 × 720 mit der Vorlage verglichen ist, das Leistungsbudget auch in den Menüs und auf der Übungsstrecke hält und Livius getestet hat.

## Block 1b: Demo und Vollversion

Ergänzung von Livius, 29.12.2026. Kommt direkt nach Block 1 und vor Block 2.

- Aus einem Code entstehen zwei Ausgaben: **«demo»** (öffentlich, Web) und **«full»** (privat, später die PC-Version zum Verkauf).
- Gesperrte Inhalte werden beim Bauen der Demo weggelassen, nicht nur versteckt.
- Die Demo enthält Tutorial, eine Strecke, zwei Autos, Karriere-Kapitel 1 und den Anfang der Trophy Road.
- Der Fortschritt lässt sich später in die Vollversion übernehmen.
- Nach Block 1 wird dieses Repository in `dirtline-game` umbenannt und privat. Im Code stehen deshalb keine festen Links auf den Repository-Namen.

**Vor dem Umstellen auf privat zu klären:** GitHub Pages läuft bei privaten Repositories nur mit einem bezahlten GitHub-Plan, und die Adresse der Seite enthält den Repository-Namen. Die öffentliche Demo braucht also einen Ort, an dem sie erreichbar bleibt.

**Werbung in der Demo** (gebaut mit Block 2, Trailer mit der TV-Regie in Block 3):

- Nur für eigene Spiele, aus einer Konfigurationsliste, mit Trailern aus echten Spielszenen.
- Höchstens nach jedem zweiten Rennen, nach 5 Sekunden überspringbar, nie im Tutorial oder beim Fahren.
- Solange es nichts zu kaufen gibt, steht dort «Coming soon».

## Block 2: Garage

Das Hauptmenü aus der Überarbeitung bekommt Garage mit drehbarem 3D-Auto, Profil, Coins, Shop und Trophy Road. Dazu aus dem ursprünglichen Auftrag: Streckenwahl, Ergebnisbildschirm und sofortiger Neustart. Keine Dashboard-Seitenleiste, keine Karten. In der Demo kommt die Werbung nach den Regeln aus Block 1b dazu.

## Block 3: Atmosphäre

**Ton:** Motor pro Auto passend zu Drehzahl und Last, Schotter, Reifen, Aufprall, Publikum, Doppler-Effekt bei Vorbeifahrten. Start stumm mit gut sichtbarem Ton-Knopf.

**Leben am Streckenrand:** Zuschauer, Fahrerlager, Zelte, Fahrzeuge.

**TV-Regie** im Watch-Modus und in der Wiederholung nach dem Rennen. Beim Fahren gibt es keine automatischen Schnitte.

- Kameras: fest montierte Streckenkameras mit Zoom und Schwenk, Verfolger, Onboard, Helikopter, tiefe Kurvenkamera, Zielkamera.
- Die Regie erkennt Zweikämpfe und schneidet **vor** dem Überholmanöver hin, nicht danach.
- Eine Einstellung dauert mindestens 3 Sekunden. Kein Schnitt über die Achse, damit die Fahrtrichtung klar bleibt.
- Kamera mit Trägheit und leichtem Wackeln bei Tempo. Sie fährt nie durch Boden oder Objekte.
- Zeitlupen-Wiederholung nach grossen Szenen, kurz mit «REPLAY» markiert.
- Ablauf: Startaufstellung mit Kamerafahrt, Ampel, Rennen, Zieldurchfahrt, Podium.
- Einblendungen wie im Fernsehen: schmaler Turm mit den Positionen, Runde, Zweikampf-Abstand. Kein Dauer-Popup bei jedem Kontakt.

**Trailer** für die Werbung in der Demo entstehen mit der TV-Regie aus echten Spielszenen.

**Fertig, wenn** ein Protokoll über 20 Rennen zeigt, dass jeder Führungswechsel im Bild war, zu fünf davon Standbilder geprüft sind und Livius ein ganzes Rennen angeschaut hat.

## Block 4: Karriere

Fünf Kapitel mit Rennen, Time Attack, Drift-Zonen, Checkpoint Rush, Elimination, Sprung-Challenge und Bossduellen. Bis zu drei Sterne pro Event.

## Block 5: Multiplayer

Echte Spieler im Race-Modus, die KI füllt leere Plätze. Watch zeigt laufende Rennen live.

## Block 6: Neue Strecken

Eine nach der anderen, in anderen Naturumgebungen: Wüste, Küste mit GT-Autos, Nachtrennen. Längen und Vorgaben stehen in `CLAUDE.md` unter «Strecken». Jede bekommt eigenes Licht, eigene Umgebung und eigene Fahrzeugklasse. Auf Asphalt gibt es Reifenrauch statt Schotterstaub. Den Plan jeder Strecke gibt Livius vor dem Bau frei.

Naturumgebungen, je ein Karriere-Kapitel (Livius, 29.12.2026):

| Umgebung | Stand |
|---|---|
| Wald | steht, das ist Lindenhof |
| Wüste | offen |
| Regenwald | offen |
| Küste | offen |
| Schnee | offen |

Weitere Ideen, noch ohne Entscheid: Vulkan, Canyon bei Nacht, Steinbruch, Savanne. Vor Block 6 wird nichts davon gebaut. «Falkenried» gehört nur zur Rally School und ist kein Kapitel.

## Block 7: PC-Version

Nur Windows, mit mehr Grafik und zum Verkauf. Lancia und BMW werden vorher durch eigene, erfundene Autos ersetzt. Sie entsteht aus der Ausgabe «full», die Web-Version bleibt als «demo».

## Noch ohne Platz

Die neue Reihenfolge nennt diese Punkte aus dem ursprünglichen Auftrag nicht. Livius entscheidet, wohin sie kommen.

- **Handy:** Touch-Steuerung, bedienbar im Hoch- und Querformat, geprüft bei 390 × 844 und 844 × 390.
- **Wechsel auf den Windows-PC:** war nach Phase 2 geplant, die PC-Version steht jetzt am Schluss.
