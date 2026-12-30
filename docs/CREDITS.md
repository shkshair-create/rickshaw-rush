# Credits and licences

Rickshaw Rush uses only assets that are CC0 1.0 (public domain dedication) or public domain, plus three.js (MIT). Credit is not required by these licences, but it is listed here for transparency.

## 3D models

| Asset | Files in this project | Source | Licence | Notes |
|---|---|---|---|---|
| Auto rickshaw | `docs/assets/models/rickshaw.glb` | Mint, free 3D model library: https://mint.gg/free-3d-models/auto-rickshaw | CC0 1.0 (per the Mint page, checked 2026-12-30) | Used as the player vehicle. |
| Nature Kit 2.1 (trees, bushes, rocks, grass) | `docs/assets/models/nature/*.glb`, `docs/assets/models/nature/KENNEY_LICENSE.txt` | Kenney, Nature Kit 2.1: https://kenney.nl (also listed on OpenGameArt: https://opengameart.org/content/nature-kit) | CC0 1.0 (licence text in KENNEY_LICENSE.txt) | Used for roadside trees, bushes, rocks and grass. Leaf and grass colours are set in code (`docs/js/world.js`). |

## Textures

| Asset | Files in this project | Source | Licence |
|---|---|---|---|
| Grass004 | `docs/assets/textures/grass/` | ambientCG: https://ambientcg.com/view?id=Grass004 | CC0 1.0 (https://docs.ambientcg.com/license/) |
| Asphalt010 | `docs/assets/textures/asphalt/` | ambientCG: https://ambientcg.com/view?id=Asphalt010 | CC0 1.0 (https://docs.ambientcg.com/license/) |
| brown_mud_dry | `docs/assets/textures/mud/` | Poly Haven: https://polyhaven.com/a/brown_mud_dry | CC0 1.0 (https://polyhaven.com/license) |

## HDRI (sky lighting and reflections)

| Asset | File in this project | Source | Licence |
|---|---|---|---|
| evening_road_01_puresky_1k | `docs/assets/hdri/sky.hdr` | Poly Haven: https://polyhaven.com/a/evening_road_01_puresky | CC0 1.0 (https://polyhaven.com/license) |

## Audio

| Asset | File in this project | Source | Licence |
|---|---|---|---|
| Forest Ambience (uploader: TinyWorlds) | `docs/assets/audio/forest.mp3` | OpenGameArt: https://opengameart.org/content/forest-ambience | CC0 1.0 |

Engine sound, coin, checkpoint and delivery sounds are generated live in the browser with the Web Audio API. They are not sampled files.

## Code

| Component | Files in this project | Source | Licence |
|---|---|---|---|
| three.js r160 (core, GLTFLoader, RGBELoader, EffectComposer, UnrealBloomPass, OutputPass and related helpers) | `docs/vendor/three/` | https://github.com/mrdoob/three.js | MIT (licence copy in `docs/vendor/three/LICENSE`) |

## Not used

Some packs were checked during asset selection but are not included in the game (for example a Kenney car kit, a Quaternius pack and a Poly Haven/ambientCG rock set). Nothing from them ships with this project.
