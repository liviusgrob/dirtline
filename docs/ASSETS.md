# DIRTLINE: Look und Assets

Die Zeilen mit ✔ schlage ich vor, die übrigen sind Reserve. Dreiecke und Lizenzen stammen aus den Schnittstellen der Anbieter, bei Poly Haven habe ich die Dreiecke in den Dateien gezählt.

## Look

### A. Goldwand

<img src="https://dirtfish-editorial.s3-accelerate.amazonaws.com/2020/05/00_Title_07CAN15cm284A.jpg" width="640" alt="A. Goldwand">

Foto: McKlein, Titelbild der Galerie, [Quelle](https://dirtfish.com/rallycross/world-rx/mcklein-gallery-the-best-world-rx-photos/). Nur Referenz, wird nicht im Spiel verwendet.

Kamera gegen die Sonne. Fünf Autos nebeneinander als dunkle Formen, Dächer und Kanten mit hellem Saum. Der Staub dahinter leuchtet wie eine Wand aus Gold, die Schatten laufen auf die Kamera zu.

**Umsetzung:** Zielkamera und erste Kurve stehen so, dass die Sonne hinter dem Feld liegt. Staub streut Licht nach vorne, Belichtung auf die Lichter.

### B. Trockener Nachmittag

<img src="https://dirtfish-editorial.s3-accelerate.amazonaws.com/2020/05/05_BEL17_Newsletter_130T.jpg" width="640" alt="B. Trockener Nachmittag">

Foto: Tom Banks / McKlein, Mettet 2017, [Quelle](https://dirtfish.com/rallycross/world-rx/mcklein-gallery-the-best-world-rx-photos/). Nur Referenz, wird nicht im Spiel verwendet.

Der Normalfall einer Übertragung. Sonne von der Seite, Lack satt, Staub ocker bis braun und halb durchsichtig. Trockene Felder, Waldrand, Reifenstapel. Langes Teleobjektiv staucht die Tiefe.

**Umsetzung:** Grundeinstellung für etwa 80 Prozent aller Bilder. Neutraler Weissabgleich, Brennweiten von 100 bis 300 mm an der Strecke.

### C. Letztes Licht

<img src="https://dirtfish-editorial.s3-accelerate.amazonaws.com/2020/05/09_Newsletter09FRA17cm344.Tpsd_.jpg" width="640" alt="C. Letztes Licht">

Foto: Colin McMaster / McKlein, Lohéac 2017, [Quelle](https://dirtfish.com/rallycross/world-rx/mcklein-gallery-the-best-world-rx-photos/). Nur Referenz, wird nicht im Spiel verwendet.

Mitzieher bei fast untergegangener Sonne. Auto scharf, Hintergrund zu orangen Streifen verwischt, Linsenreflexe im Bild.

**Umsetzung:** Nur für Wiederholungen und Zielbilder. Bewegungsunschärfe und dezenter Linsenreflex, kein Dauerzustand.

## Im Spiel verwendet (Stand 28.12.2026)

Die vier Sketchfab-Dateien stammen von Livius, geprüft und umgebaut von `tools/build-cars.mjs` und `tools/build-trees.mjs`. Alle vier sind brauchbar. Von den Autos kommt keine einzige Originaltextur ins Spiel, weil darauf Marken und Sponsoren stehen.

| Datei | Original | Im Spiel | Geändert |
|---|---|---|---|
| `car-delta/scene.gltf`, [FREE Lancia Delta HF Integrale evo 2](https://sketchfab.com/3d-models/free-lancia-delta-hf-integrale-evo-2-85614131e0dc4613a948472aaa935fc7), TARANTULA, CC BY 4.0 | 149'561 Dreiecke, 36 Texturen, 3,93 m lang | 63'800 / 12'900 / 2'300 Dreiecke mit Rädern, 0,7 MB | Schriftzüge, Embleme, Sponsoren, Kennzeichen, Würfel am Spiegel und Lenkrad entfernt. Hintere Felgen getrennt. |
| `car-e30.glb`, [[FREE] BMW M3 E30](https://sketchfab.com/3d-models/free-bmw-m3-e30-ac3c7013434e403e8faff87948caf422), Martin Trafas, CC BY 4.0 | 117'261 Dreiecke, 18 Texturen, 4,36 m lang | 60'800 / 12'700 / 2'200 Dreiecke mit Rädern, 0,5 MB | Embleme und Lenkrad entfernt. Vorderräder standen 28,7° eingeschlagen und sind jetzt gerade. |
| `trees-pine/scene.gltf`, [Pine trees pack](https://sketchfab.com/3d-models/pine-trees-pack-lowpoly-game-ready-lods-e1e9c07b8e2e445c943fec660beefba2), LOLIPOP, CC BY 4.0 | 15 Kiefern mit LODs | 6 Kiefern mit drei Stufen | Bodenplatte und Checker-Textur weggelassen, eigene Bilder für die Ferne. |
| `trees-birch/scene.gltf`, [Five Birch trees pack](https://sketchfab.com/3d-models/five-birch-trees-pack-lowpoly-lods-08fe5117138e4fdaa7ca440ef1201e07), LOLIPOP, CC BY 4.0 | 5 Birken mit LODs | 2 Birken mit drei Stufen | Bilder für die Ferne hatte das Paket nicht, sie sind neu gerechnet. |

Nicht verwendet: `concept_renault_5_turbo.glb`. Räder und Karosserie sind ein einziges Netz. Er kommt höchstens als Dekoration ins Fahrerlager, sobald es eines gibt.

## Autos

| | Vorschau | Name | Lizenz | Dreiecke | Texturen | Einsatz | Bemerkung |
|---|---|---|---|---|---|---|---|
| ✔ | <img src="https://media.sketchfab.com/models/85614131e0dc4613a948472aaa935fc7/thumbnails/351e75d612794677b5d554519cf0d968/90be5d78fec144a692137883e62c5d64.jpeg" width="200" alt=""> | [FREE Lancia Delta HF Integrale evo 2](https://sketchfab.com/3d-models/85614131e0dc4613a948472aaa935fc7)<br>TARANTULA | CC BY 4.0 | 149'561 | 46 Texturen, Auflösung nach Download prüfen | Hauptauto | Selbst modelliert, kommerzielle Nutzung ausdrücklich erlaubt. Karosserie 95k + vier Räder. Wird auf etwa 80k reduziert. Lancia- und Martini-Logos entferne ich. |
| ✔ | <img src="https://media.sketchfab.com/models/ac3c7013434e403e8faff87948caf422/thumbnails/6b70554c8b284da0b8a10fd36f810c75/110682aa362946699814a2f8fb268954.jpeg" width="200" alt=""> | [[FREE] BMW M3 E30](https://sketchfab.com/3d-models/ac3c7013434e403e8faff87948caf422)<br>Martin Trafas | CC BY 4.0 | 117'261 | 25 Texturen, Auflösung nach Download prüfen | Zweites Auto | Gleiche Epoche und Machart wie der Delta. Der Urheber bietet auch die Blender-Datei an. Wird auf etwa 80k reduziert, BMW-Logos kommen weg. |
| ✔ | <img src="https://media.sketchfab.com/models/f11905f9ac5c446b92ca37601689c050/thumbnails/387e3292ce204e4b977db7adb268bc29/08a6c389ffb14120971ff3641c40e6d5.jpeg" width="200" alt=""> | [Concept Renault 5 Turbo](https://sketchfab.com/3d-models/f11905f9ac5c446b92ca37601689c050)<br>yugengen | CC BY 4.0 | 41'464 | 2 Texturen, Auflösung nach Download prüfen | Drittes Auto | Breiter Rallye-Umbau mit Zusatzscheinwerfern, genau im Dreiecksbudget. Nur 2 Materialien: Ob sich Räder und Lack trennen lassen, sehe ich erst nach dem Download. |
|  | <img src="https://media.sketchfab.com/models/d78bdfc34e024ac7926853f9ae863190/thumbnails/d471fc9a120c4e2cb431e99f68f7c075/74e08d1391d645b5b97358c7a51245c5.jpeg" width="200" alt=""> | [Placeholder MV6 '83 - Low poly model](https://sketchfab.com/3d-models/d78bdfc34e024ac7926853f9ae863190)<br>Daniel Zhabotinsky | CC BY 4.0 | 13'162 | 16 Texturen, Auflösung nach Download prüfen | Reserve für Auto 3 | Fiktives Gruppe-B-Auto ohne Markenrechte. Liegt mit 13k unter deiner Vorgabe von 30k. |
|  | <img src="https://media.sketchfab.com/models/b9ccdd8ddc154ee99ab153794042fd07/thumbnails/901ff9272a2d4d8a8bb460b0c5599b6e/04e9443e9f444b779878a26e0021ecf7.jpeg" width="200" alt=""> | [1980 Audi Ur Quattro](https://sketchfab.com/3d-models/b9ccdd8ddc154ee99ab153794042fd07)<br>Robert Doman | CC BY 4.0 | 148'994 | 74 Texturen, Auflösung nach Download prüfen | Reserve | Schönes Rallyeauto, aber laut Urheber nur aussen modelliert. Für Cockpit- und Onboard-Kamera deshalb heikel. |

## Streckenobjekte

| | Vorschau | Name | Lizenz | Dreiecke | Texturen | Einsatz | Bemerkung |
|---|---|---|---|---|---|---|---|
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/old_tyre.png?width=400&height=260" width="200" alt=""> | [Old Tyre](https://polyhaven.com/a/old_tyre)<br>MP | CC0 | 2'880 | bis 4K, geplant 1K–2K | Reifenstapel (hundertfach instanziert) |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/concrete_road_barrier.png?width=400&height=260" width="200" alt=""> | [Concrete Road Barrier](https://polyhaven.com/a/concrete_road_barrier)<br>Amal Kumar | CC0 | 60'928 | bis 8K, geplant 1K–2K | Betonelemente an Start und Joker-Lap | Wird auf 3k reduziert. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/concrete_road_barrier_02.png?width=400&height=260" width="200" alt=""> | [Concrete Road Barrier 02](https://polyhaven.com/a/concrete_road_barrier_02)<br>Amal Kumar | CC0 | 23'822 | bis 8K, geplant 1K–2K | Betonelemente, zweite Sorte | Wird auf 3k reduziert. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/modular_chainlink_fence.png?width=400&height=260" width="200" alt=""> | [Modular Chainlink Fence](https://polyhaven.com/a/modular_chainlink_fence)<br>James Ray Cock, Amal Kumar | CC0 | 89'232 | bis 8K, geplant 1K–2K | Fangzaun vor Zuschauern | Baukasten mit 20 Teilen, gebraucht werden 3–4. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/flood_lights.png?width=400&height=260" width="200" alt=""> | [Flood Lights](https://polyhaven.com/a/flood_lights)<br>James Ray Cock | CC0 | 76'868 | bis 8K, geplant 1K–2K | Lichtmasten im Fahrerlager, später Nachtrennen | Baukasten. |
|  | <img src="https://cdn.polyhaven.com/asset_img/thumbs/portable_generator.png?width=400&height=260" width="200" alt=""> | [Portable Generator](https://polyhaven.com/a/portable_generator)<br>James Ray Cock | CC0 | 26'419 | bis 8K, geplant 1K–2K | Fahrerlager |  |
| ✔ | <img src="https://media.sketchfab.com/models/3843be0d065847bc8e0b2b2002e7e46f/thumbnails/20cf98c8df5c48bfa67cfa2a8734e617/6c71e932b9cf477da27599204b1cd798.jpeg" width="200" alt=""> | [Metal Barrier / Game Ready / 4K](https://sketchfab.com/3d-models/3843be0d065847bc8e0b2b2002e7e46f)<br>bralunit | CC BY 4.0 | 2'204 | 5 Texturen, Auflösung 4K | Absperrgitter vor Zuschauern |  |
| ✔ | <img src="https://media.sketchfab.com/models/d6e087f9a2a9416c94918f0503943c17/thumbnails/26f97c268c0e4c98a0cd96c8a144853f/3c22440b72d14d2d99f8b3d671343f67.jpeg" width="200" alt=""> | [Hay bales](https://sketchfab.com/3d-models/d6e087f9a2a9416c94918f0503943c17)<br>Zbrojmistrz | CC BY 4.0 | 3'060 | 3 Texturen, Auflösung nach Download prüfen | Strohballen in Auslaufzonen |  |
|  | <img src="https://media.sketchfab.com/models/be953ba983844586895ef8caf303e3f4/thumbnails/69facf6df92e4e13bf4dc0e82c7f02c5/6b0ed6b0108a4b44b931beb5330e6c1d.jpeg" width="200" alt=""> | [20 NPC Characters Pack - Lowpoly](https://sketchfab.com/3d-models/be953ba983844586895ef8caf303e3f4)<br>ANTISEMITIC | CC BY 4.0 | 215'419 | 20 Texturen, Auflösung nach Download prüfen | Zuschauer | Alle stehen mit ausgestreckten Armen da und brauchen neue Posen. Herkunft nicht belegt, deshalb nur nach deiner Zustimmung. Erst ab Phase 2 nötig. |
| ✔ | <img src="https://media.sketchfab.com/models/b92c1426837e47778db2487f2c2d7121/thumbnails/c83c7528074a4f0aa81a17c85ec89542/feb2ab7b811f411783c6c61e95a1d81e.jpeg" width="200" alt=""> | [Racing helmet](https://sketchfab.com/3d-models/b92c1426837e47778db2487f2c2d7121)<br>MizuCorp | CC BY 4.0 | 38'039 | keine Texturen, Auflösung nach Download prüfen | Fahrerhelm für Cockpit und Podium |  |

## Vegetation

| | Vorschau | Name | Lizenz | Dreiecke | Texturen | Einsatz | Bemerkung |
|---|---|---|---|---|---|---|---|
| ✔ | <img src="https://media.sketchfab.com/models/e1e9c07b8e2e445c943fec660beefba2/thumbnails/7d5e89357c0b446bb3b748f10161af50/6110fab4486b4e0599a517824b5061a5.jpeg" width="200" alt=""> | [Pine trees pack (lowpoly, game ready, LODs)](https://sketchfab.com/3d-models/e1e9c07b8e2e445c943fec660beefba2)<br>LOLIPOP | CC BY 4.0 | 127'813 | 72 Texturen, Auflösung 2K | Kiefern: Hauptwald | 15 Bäume mit je 3 LODs und Billboard, dazu Karten für durchscheinende Nadeln. Passt genau zur geplanten Technik. |
| ✔ | <img src="https://media.sketchfab.com/models/08fe5117138e4fdaa7ca440ef1201e07/thumbnails/2fec99a882dd4092b91f0f9f60324c76/8f26e247977d406e809e5a708efc101f.jpeg" width="200" alt=""> | [Five Birch trees pack (lowpoly, LODs)](https://sketchfab.com/3d-models/08fe5117138e4fdaa7ca440ef1201e07)<br>LOLIPOP | CC BY 4.0 | 136'008 | 5 Texturen, Auflösung 4K | Birken: Auflockerung im Gegenlicht | 5 Bäume mit 3 LODs, Karte für Durchscheinen. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/grass_medium_01.png?width=400&height=260" width="200" alt=""> | [Grass Medium 01](https://polyhaven.com/a/grass_medium_01)<br>Rob Tuytel, Rico Cilliers | CC0 | 24'730 | bis 8K, geplant 1K–2K | Gras am Streckenrand | 17 Büschel, instanziert. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/grass_medium_02.png?width=400&height=260" width="200" alt=""> | [Grass Medium 02](https://polyhaven.com/a/grass_medium_02)<br>Rico Cilliers | CC0 | 7'842 | bis 4K, geplant 1K–2K | Trockenes Gras | 5 Büschel. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/grass_bermuda_01.png?width=400&height=260" width="200" alt=""> | [Grass Bermuda 01](https://polyhaven.com/a/grass_bermuda_01)<br>Rico Cilliers | CC0 | 941 | bis 8K, geplant 1K–2K | Kurzes Gras in der Fläche | 21 sehr leichte Büschel. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/shrub_03.png?width=400&height=260" width="200" alt=""> | [Shrub 03](https://polyhaven.com/a/shrub_03)<br>Rico Cilliers | CC0 | 8'287 | bis 4K, geplant 1K–2K | Büsche | 4 Varianten. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/weed_plant_02.png?width=400&height=260" width="200" alt=""> | [Weed Plant 02](https://polyhaven.com/a/weed_plant_02)<br>Rob Tuytel, Rico Cilliers | CC0 | 11'116 | bis 8K, geplant 1K–2K | Unkraut am Rand | 5 Varianten. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/dry_branches_medium_01.png?width=400&height=260" width="200" alt=""> | [Dry Branches Medium 01](https://polyhaven.com/a/dry_branches_medium_01)<br>Rico Cilliers | CC0 | 16'803 | bis 8K, geplant 1K–2K | Äste am Waldrand |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/rock_moss_set_01.png?width=400&height=260" width="200" alt=""> | [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01)<br>Kless Gyzen | CC0 | 63'127 | bis 8K, geplant 1K–2K | Felsen im Gelände | 6 Steine, werden reduziert. |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/namaqualand_stones_01.png?width=400&height=260" width="200" alt=""> | [Namaqualand Stones 01](https://polyhaven.com/a/namaqualand_stones_01)<br>Greg Zaal, Jenelle van Heerden | CC0 | 70'124 | bis 8K, geplant 1K–2K | Vorlage für lose Steine und Steinschlag | 5 Steine, werden auf je 100 bis 300 reduziert. |

## Texturen

| | Vorschau | Name | Lizenz | Dreiecke | Texturen | Einsatz | Bemerkung |
|---|---|---|---|---|---|---|---|
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/gravelly_sand.png?width=400&height=260" width="200" alt=""> | [Gravelly Sand](https://polyhaven.com/a/gravelly_sand)<br>Dario Barresi | CC0 | – | 2.5 × 2.5 m, bis 16K, geplant 2K | Fahrbahn: fester Schotter |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/dry_ground_rocks.png?width=400&height=260" width="200" alt=""> | [Dry Ground Rocks](https://polyhaven.com/a/dry_ground_rocks)<br>Rob Tuytel | CC0 | – | 4.0 × 4.0 m, bis 8K, geplant 2K | Fahrbahnrand: lose Steine |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/brown_mud_dry.png?width=400&height=260" width="200" alt=""> | [Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry)<br>Rob Tuytel | CC0 | – | 1.3 × 1.3 m, bis 8K, geplant 2K | Spurrillen und aufgeworfene Erde |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/grass_path_2.png?width=400&height=260" width="200" alt=""> | [Grass Path 2](https://polyhaven.com/a/grass_path_2)<br>Rob Tuytel | CC0 | – | 1.0 × 1.0 m, bis 8K, geplant 2K | Übergang vom Schotter ins Gras |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/withered_grass.png?width=400&height=260" width="200" alt=""> | [Withered Grass](https://polyhaven.com/a/withered_grass)<br>Charlotte Baglioni | CC0 | – | 2.0 × 2.0 m, bis 8K, geplant 2K | Trockene Wiese |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/sparse_grass.png?width=400&height=260" width="200" alt=""> | [Sparse Grass](https://polyhaven.com/a/sparse_grass)<br>Amal Kumar | CC0 | – | 2.0 × 2.0 m, bis 8K, geplant 2K | Grüne Wiese |  |
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/asphalt_track.png?width=400&height=260" width="200" alt=""> | [Asphalt Track](https://polyhaven.com/a/asphalt_track)<br>Dimitrios Savva | CC0 | – | 2.0 × 2.0 m, bis 8K, geplant 2K | Asphaltstück am Start |  |
|  | <img src="https://cdn.polyhaven.com/asset_img/thumbs/forest_ground_04.png?width=400&height=260" width="200" alt=""> | [Forest Ground 04](https://polyhaven.com/a/forest_ground_04)<br>Rob Tuytel, Rico Cilliers | CC0 | – | 3.2 × 3.2 m, bis 8K, geplant 2K | Böschungen und Waldboden |  |

## HDRI

| | Vorschau | Name | Lizenz | Dreiecke | Texturen | Einsatz | Bemerkung |
|---|---|---|---|---|---|---|---|
| ✔ | <img src="https://cdn.polyhaven.com/asset_img/thumbs/spaichingen_hill.png?width=400&height=260" width="200" alt=""> | [Spaichingen Hill](https://polyhaven.com/a/spaichingen_hill)<br>Andreas Mischok | CC0 | – | bis 19K, geplant 2K (6 MB) | Empfehlung | Sonne 12,8° hoch (nachgemessen): lange Schatten, aber die Strecke liegt nicht ganz im Waldschatten. Mitteleuropäische Hügel. |
|  | <img src="https://cdn.polyhaven.com/asset_img/thumbs/rolling_hills.png?width=400&height=260" width="200" alt=""> | [Rolling Hills](https://polyhaven.com/a/rolling_hills)<br>Dimitrios Savva, Jarod Guest | CC0 | – | bis 24K, geplant 2K (6 MB) | Alternative, trockener | Sonne 9,0° hoch. Goldenes Gras, wirkt eher südafrikanisch. |
|  | <img src="https://cdn.polyhaven.com/asset_img/thumbs/ehingen_hillside.png?width=400&height=260" width="200" alt=""> | [Ehingen Hillside](https://polyhaven.com/a/ehingen_hillside)<br>Andreas Mischok | CC0 | – | bis 21K, geplant 2K (6 MB) | Alternative, dramatischer | Sonne 5,1° hoch. Schönstes Licht, aber ein 10 m hoher Baum wirft über 110 m Schatten. |

## Sounds

| | Name | Lizenz | Einsatz | Bemerkung |
|---|---|---|---|---|
| ✔ | [WRX - Exhaust sounds](https://freesound.org/people/ulose2piranha/sounds/273334/)<br>ulose2piranha | CC0 | Motor: Leerlauf und Gasstösse, Turbopfeifen | Subaru-Boxer, 35 s. Grundlage für die Drehzahlstufen. |
| ✔ | [Interior Rally Racing Car](https://freesound.org/people/efksound/sounds/193679/)<br>efksound | CC BY 3.0 | Cockpit-Kamera: echtes Rallyeauto von innen | 205 s. |
| ✔ | [Rally Car Pulls away comes back](https://freesound.org/people/luminadii/sounds/336797/)<br>luminadii | CC BY 4.0 | Vorbeifahrt, Anfahren | 59 s. |
| ✔ | [Car race, Nordschleife, several cars passing by](https://freesound.org/people/Dominik_W/sounds/350677/)<br>Dominik_W | CC0 | Feld fährt vorbei, Reifenquietschen | 109 s. |
| ✔ | [Driving on a Gravel Road](https://freesound.org/people/tim.kahn/sounds/848759/)<br>tim.kahn | CC BY 4.0 | Reifen auf Schotter | 320 s, Mikrofon direkt am Reifen. |
| ✔ | [Honda CRV Interior Gravel Road 03](https://freesound.org/people/loganzsound/sounds/784177/)<br>loganzsound | CC0 | Steinschlag am Unterboden | 164 s. |
| ✔ | [car stop brake skid gravel short](https://freesound.org/people/kyles/sounds/637161/)<br>kyles | CC0 | Bremsen auf Schotter | 1 s. |
| ✔ | [screeching tyres / tires](https://freesound.org/people/johnnydekk/sounds/614627/)<br>johnnydekk | CC0 | Reifen auf Asphalt | 86 s, nachgestellt. |
| ✔ | [Metal foley for car crash; much crunching](https://freesound.org/people/craigsmith/sounds/675475/)<br>craigsmith | CC0 | Aufprall: Blech | 18 s. |
| ✔ | [Car Crash](https://freesound.org/people/squareal/sounds/237375/)<br>squareal | CC0 | Aufprall: Schicht mit Glas | 4 s. |
| ✔ | [Crowd Cheer](https://freesound.org/people/FoolBoyMedia/sounds/397434/)<br>FoolBoyMedia | CC0 | Publikum: Jubel | 20 s. |
|  | [Motocross ambience NL](https://freesound.org/people/klankbeeld/sounds/346199/)<br>klankbeeld | CC BY 4.0 | Publikum und Platzlautsprecher | 3058 s, wird geschnitten. Töffmotoren hörbar. |
| ✔ | [UH-60 Black Hawk Hover Loop 1](https://freesound.org/people/qubodup/sounds/854493/)<br>qubodup | CC0 | Helikopter-Kamera | 2,6 s, Schleife. |

