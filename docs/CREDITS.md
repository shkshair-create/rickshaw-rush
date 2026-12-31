# Credits and licences

Rickshaw Rush uses only assets that are CC0 1.0 (public domain dedication) or public domain, plus three.js (MIT). Credit is not required by these licences, but it is listed here for transparency.

## 3D models

| Asset | Files in this project | Source | Licence | Notes |
|---|---|---|---|---|
| Auto rickshaw | `docs/assets/models/rickshaw.glb` | Mint, free 3D model library: https://mint.gg/free-3d-models/auto-rickshaw | CC0 1.0 (per the Mint page, checked 2026-12-30) | Used as the player vehicle. |
| Nature Kit 2.1 (trees, bushes, rocks, grass) | `docs/assets/models/nature/*.glb`, `docs/assets/models/nature/KENNEY_LICENSE.txt` | Kenney, Nature Kit 2.1: https://kenney.nl (also listed on OpenGameArt: https://opengameart.org/content/nature-kit) | CC0 1.0 (licence text in KENNEY_LICENSE.txt) | Used for roadside and village trees, bushes, rocks and grass. Leaf and grass colours are set in code (`docs/js/world.js`). |
| Mini Characters 2.0 (driver, pedestrians, customers; stylised low-poly, not realistic) | `docs/assets/models/characters/*.glb`, `docs/assets/models/characters/Textures/colormap.png`, `docs/assets/models/characters/LICENSE-kenney.txt` | Kenney, Mini Characters: https://kenney.nl/assets/mini-characters | CC0 1.0 (licence text in LICENSE-kenney.txt) | Six character models. The driver uses the Kenney `drive` clip (in the rickshaw, and seated in the cars, buses, trucks and bike you drive); on foot the player character uses `idle`, `walk`, `sprint`, `jump` and `fall`; pedestrians use `idle` and `walk`, customers use `idle`. Heights are scaled in code to about 1.7 m. |
| Realistic adult characters, four models (cit_009, cit_021, cit_022, cit_026; rigged, skinned, no animation clips in the files) | `docs/assets/models/citizens/cit_009.glb`, `cit_021.glb`, `cit_022.glb`, `cit_026.glb` | abhayraj-ai/ai-agent-city-game, pinned commit 9d80faee7a17de64f29574f7ff6529a6017394ca: https://github.com/abhayraj-ai/ai-agent-city-game/tree/9d80faee7a17de64f29574f7ff6529a6017394ca/frontend/public/characters (its `CREDITS.md` says the character art files remain CC0; its `manifest.json` has no per-file licence field) | CC0 1.0 for the art, as stated in the upstream `CREDITS.md`. Built from MakeHuman Community base assets, which are CC0: https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html (checked 2026-12-31). The MPFB authoring tool (GPL) was used only to export them and is not in this repo. No code from that repo is used. | Used for pedestrians and the customers at the stops. Their walk and standing pose are set in code (`docs/js/people.js`), since the files have no clips. Height is set from the skeleton to about 1.72 m. Files are meshopt-compressed; the decoder is vendored below. The other upstream residents (cit_038 to cit_047, and the lko_* set) are not used: the project's licence rule excludes them. |
| Meshopt decoder (decompresses the realistic character files) | `docs/vendor/three/examples/jsm/libs/meshopt_decoder.module.js` | three.js r160 examples (https://github.com/mrdoob/three.js) | MIT (copyright notice in the file header; the licence copy is in `docs/vendor/three/LICENSE`) | Loaded by `docs/js/main.js`. |
| Car Kit 3.1 (traffic cars: sedan, taxi, van, SUV, hatchback sports, delivery van; stylised low-poly) | `docs/assets/models/traffic/*.glb`, `docs/assets/models/traffic/Textures/colormap.png`, `docs/assets/models/traffic/LICENSE-kenney.txt` | Kenney, Car Kit: https://kenney.nl/assets/car-kit | CC0 1.0 (licence text in LICENSE-kenney.txt) | Used for the oncoming and same-way traffic on the main loop, and for the yellow cabs parked on the Avenue (`docs/js/districts.js`). Scaled in code to about 4.2 m long. |
| Car Kit 3.1 (drivable luxury car, SUV, pickup and police car; restyled in code, not realistic) | `docs/assets/models/vehicles/*.glb` (`sedan-sports.glb`, `suv-luxury.glb`, `race-future.glb`, `truck-flat.glb`, `police.glb`), `docs/assets/models/vehicles/Textures/colormap.png`, `docs/assets/models/vehicles/LICENSE-kenney.txt` | Kenney, Car Kit: https://kenney.nl/assets/car-kit | CC0 1.0 (licence text in LICENSE-kenney.txt) | Selectable in the garage. The luxury sedan, SUV and supercar are these Kenney models with paint, chrome hubs, lamps and underglow set in code (`docs/js/vehicles.js`); they carry no real-world brand logos. The pickup uses `truck-flat.glb`. The police car is used for the police chase (the car is driven along the road in code, with flashing lights made in code). The bus and the big cargo truck are not from any asset file: they are built in code from boxes and wheels (`docs/js/vehicles.js`). |
| Red Mountain Bike (rideable, parked in the village) | `docs/assets/models/vehicles/mountain-bike.glb`, `docs/assets/models/vehicles/LICENSE-mint-mountain-bike.txt` | Mint, free 3D model library: https://mint.gg/free-3d-models/red-mountain-bike | CC0 1.0 (per the Mint page, checked 2026-12-30; no attribution asked for) | Ridden with E like the cars. Not in the garage list. |
| Racing Kit 1.2 (market tents, flags, billboards, grandstand, lights) | `docs/assets/models/racing/*.gltf`, `*.bin`, `*.png`, `docs/assets/models/racing/KENNEY_LICENSE.txt` | Kenney, Racing Kit: https://kenney.nl/assets/racing-kit | CC0 1.0 (licence text in KENNEY_LICENSE.txt) | Used for the market town and roadside landmarks. Scaled in code to fixed heights. |

## Textures

| Asset | Files in this project | Source | Licence |
|---|---|---|---|
| Grass004 | `docs/assets/textures/grass/` | ambientCG: https://ambientcg.com/view?id=Grass004 | CC0 1.0 (https://docs.ambientcg.com/license/) |
| Asphalt010 | `docs/assets/textures/asphalt/` | ambientCG: https://ambientcg.com/view?id=Asphalt010 | CC0 1.0 (https://docs.ambientcg.com/license/) |
| brown_mud_dry | `docs/assets/textures/mud/` | Poly Haven: https://polyhaven.com/a/brown_mud_dry | CC0 1.0 (https://polyhaven.com/license) |
| Bricks075A, Plaster003, RoofingTiles013A, Concrete034, PavingStones138 (brick walls, plaster walls, roof tiles, concrete kerbs, pavers) | `docs/assets/textures/pbr/` (`brick_amb`, `plaster_amb`, `roof_tile_amb`, `concrete_amb`, `pavers_amb`; colour, OpenGL normal and roughness maps, resized to 512 px) | ambientCG: https://ambientcg.com/view?id=Bricks075A, https://ambientcg.com/view?id=Plaster003, https://ambientcg.com/view?id=RoofingTiles013A, https://ambientcg.com/view?id=Concrete034, https://ambientcg.com/view?id=PavingStones138 | CC0 1.0 (https://docs.ambientcg.com/license/) |
| House and town textures: white_rough_plaster, red_bricks_04, beige_wall_002, clay_roof_tiles_02, grey_roof_01, blue_painted_planks, floor_tiles_04, plank_flooring_04 | `docs/assets/textures/house/` (`plaster`, `brick`, `wall_beige`, `roof_clay`, `roof_grey`, `wood_blue`, `floor_tile`, `floor_plank`; each with colour, normal and roughness maps, resized to 512 px) | Poly Haven: https://polyhaven.com/a/white_rough_plaster, https://polyhaven.com/a/red_bricks_04, https://polyhaven.com/a/beige_wall_002, https://polyhaven.com/a/clay_roof_tiles_02, https://polyhaven.com/a/grey_roof_01, https://polyhaven.com/a/blue_painted_planks, https://polyhaven.com/a/floor_tiles_04, https://polyhaven.com/a/plank_flooring_04 | CC0 1.0 (https://polyhaven.com/license) |

Railway parts are built in code and are not from any asset file (`docs/js/railway.js`): the train (locomotive and carriages), the station platform, canopy, ticket office and benches, the depots, the level-crossing barriers and warning lamp, the rails, sleepers and ballast, and the station signs. No CC0 train, rail or station model was found in the checked packs, so these are boxes and cylinders with signs drawn on a canvas. The passengers on the platform use the Kenney characters above.

The bus station, the water station and the eight tour spots (gold poles, ring markers, name tags, the bus timetable board and the water tank with its pipes) are built in code and are not from any asset file (`docs/js/landmarks.js`). They use boxes, cylinders and canvas text only. The two parked buses at the bus station use the code-built bus in `docs/js/vehicles.js`. The Neon Gali and the Avenue (`docs/js/districts.js`) are also built in code: boxes, instanced cylinders, the bridge, rain lines and canvas signs with invented names (no real shop, brand or place is copied). Their only asset is the Car Kit taxi above. The day and dusk light is a set of colour and light values in `docs/js/main.js`.

The grass, asphalt and mud textures are blended on the ground in the terrain shader (`docs/js/world.js`): mud patches and lake shore use the mud texture, steep slopes use the asphalt texture as bare rock.

## HDRI (sky lighting and reflections)

| Asset | File in this project | Source | Licence |
|---|---|---|---|
| evening_road_01_puresky_1k | `docs/assets/hdri/sky.hdr` | Poly Haven: https://polyhaven.com/a/evening_road_01_puresky | CC0 1.0 (https://polyhaven.com/license) |

## Audio

| Asset | File in this project | Source | Licence |
|---|---|---|---|
| Forest Ambience (uploader: TinyWorlds) | `docs/assets/audio/forest.mp3` | OpenGameArt: https://opengameart.org/content/forest-ambience | CC0 1.0 |

The water ripples, drifting clouds and headlight glow are procedural shader code written for this project (`docs/js/world.js`, `docs/js/main.js`), not asset files.

Engine sound, horn, crash thump, coin, checkpoint, delivery sounds, the wind, market murmur, lake water and bird layers are generated live in the browser with the Web Audio API (noise and oscillators). They are not sampled files.

## Code

| Component | Files in this project | Source | Licence |
|---|---|---|---|
| three.js r160 (core, GLTFLoader, RGBELoader, EffectComposer, UnrealBloomPass, OutputPass and related helpers) | `docs/vendor/three/` | https://github.com/mrdoob/three.js | MIT (licence copy in `docs/vendor/three/LICENSE`) |

## Not used

Some packs were checked during asset selection but are not in the game yet: KayKit Adventurers and Quaternius character packs, and a Poly Haven/ambientCG rock set. Nothing from them ships with this project. Packs with non-commercial licences are excluded.
