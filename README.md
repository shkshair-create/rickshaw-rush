# Rickshaw Rush

A browser driving game. Drive an auto rickshaw across a fixed-seed open world of about 3 km by 3 km: a village, a forest, a mountain pass, a market town and a lake. Pick up parcels and drop them at the marked points before the 120-second timer runs out. Collect coins, drive through checkpoint gates and use boost pads on the way. The minimap shows the roads, the regions and the next target.

Play it at https://shkshair-create.github.io/rickshaw-rush/

## Controls

- Keyboard: Arrow keys or WASD to drive, Space for boost, H for horn, R to restart, P or Esc to pause, M to mute.
- Phone: on-screen buttons at the bottom (left, right, gas, brake, boost, horn).

## Play rules

- Parcels come in four kinds: normal, fragile (loses value on every bump), express (drop it within 50 seconds for a tip) and passenger (a fixed fare on drop, no parcel).
- Traffic cars drive on the main loop, on both sides of the road. A touch costs 3 seconds and 10 coins, and shakes the screen.
- Coins are kept in the browser (localStorage). Spend them in the garage on the title or game-over screen: speed, boost (longer and cheaper) and handling, up to level 3 each.

## Vehicles

Pick a vehicle in the garage on the title screen, or change it on the pause screen or after a round. Each one has its own speed, boost, handling and weight. Vehicles can be bought with coins and are kept in the browser:

- Auto rickshaw (free): the starting vehicle.
- Luxury sedan (200 coins), supercar (700 coins) and SUV (400 coins): faster, stylised car models with chrome hubs, lamps and paint set in code. They are not real brand models and carry no logos.
- Pickup truck (300 coins): heavier and slower to turn.
- Cargo truck (600 coins) and bus (800 coins): heavy. They accelerate and turn slowly, and when they clip traffic the other car is pushed aside. A touch costs less time and fewer coins.

The car and truck wheels turn, and the front wheels steer. Upgrades (speed, boost, handling) still apply to every vehicle.

The world is built in streamed chunks. Terrain, roads, trees, rocks, bushes and town props are generated from fixed seeds, so every visit gives the same map. The driver sits in the rickshaw, and pedestrians walk or stand in the village and the market. Customers wait at each delivery point under a floating marker. The characters and traffic cars are stylised low-poly models. Delivery points are on the road and count down by distance; a drop adds time.

Graphics: the ground blends grass, mud and bare rock by slope and place in the terrain shader. The lake has moving ripples, the sky has slow drifting clouds, the boost throws up a bigger dust burst, and the headlights have a soft glow. Phones render at a lower pixel ratio (1.5 at most) to keep the frame rate up.

## Running locally

The game is static files in `docs/`. Serve that folder with any static server, for example:

    cd docs && python3 -m http.server 8080

Then open http://localhost:8080.

## Checks

`tools/qa.mjs` starts a local server, plays a short round in headless Chromium and writes screenshots. It needs puppeteer-core and a Chromium binary (set `CHROME_PATH` if it is not at /usr/bin/chromium).

    node tools/qa.mjs /path/to/output-folder

## Credits

See `docs/CREDITS.md`.
