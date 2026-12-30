# Rickshaw Rush

A browser driving game. Drive an auto rickshaw across a fixed-seed open world of about 3 km by 3 km: a village, a forest, a mountain pass, a market town, a lake, a rain-wet neon back street (Neon Gali, Tokyo-inspired) and a wide Avenue with diners, yellow cabs and a bridge over a gorge. Pick up parcels and drop them at the marked points before the 120-second timer runs out. Collect coins, drive through checkpoint gates and use boost pads on the way. The minimap shows the roads, the regions and the next target.

Play it at https://shkshair-create.github.io/rickshaw-rush/

## Controls

- Keyboard: Arrow keys or WASD to drive, Space or Shift to drift (hold while turning to slide round corners), B for nitro boost, H for horn, R to restart, Esc to pause, P for photo mode (hides the HUD and the touch buttons; press P or the "Photo band karo" button to come back), M to mute.
- In the air after a ramp: Up (gas) tips the nose up, Down (brake) tips it down, Left and Right roll the body. Flips and rolls score points.
- Phone: on-screen buttons at the bottom (left, right, gas, brake, drift, boost, horn).

## On foot

Press E (phone: the Utaro / Baitho button) to get out of the rickshaw. Your character appears beside it. You can only get out when the rickshaw has stopped and no police chase or jump is on. Press E again near the rickshaw to get back in (a "Press E to enter" prompt shows when you are close enough).

- Walk: WASD or the arrow keys (the direction is relative to the camera). Hold Shift to run. Space to jump.
- Camera: drag the mouse (or a finger on the screen) to turn the camera around the character.
- Phone: the joystick at the bottom left walks, Run and Jump are at the bottom right.
- Trees, rocks, houses and the lake block the way. Traffic cars knock you back and cost a little time, but there are no deliveries or checkpoints on foot: get back in the rickshaw to deliver.
- The character uses the stylised Kenney idle, walk, sprint, jump and fall animations.
- Houses, shops, bus shelters, lamps and the river's bridges block the way on foot. Interiors are in the village houses (walk through the door).
- Railway: a single line runs across the western plain, with a level crossing on the main road, a station with a platform, canopy and ticket office, and a depot at each end. The train runs back and forth and stops at the station in both directions for about 16 seconds. While it is stopped at the platform, stand by a carriage door and press E to board (phone: the Baitho button). Drag to look out of the window. Press E again to get off on the platform. Do not stand on the line when a carriage comes past.
- Rough spots on the railway: the level-crossing barrier is for show and does not stop road traffic; the train is built in code (no free train model), so it is blocky; the carriage floor sits a little below the platform edge.
- Bus station: on the western side of the map, with a concrete apron, two bus bays, two parked buses, two glass shelters with benches, a timetable board (route names only, no times) and lamp posts. It sits about 24 m off the nearest road. The buses are the built-in bus model, so they are blocky.
- Water station: beside the river, away from the village. A concrete pad, a water tank on legs with pipes to a pump house, and a tap stand. It is built in code, so it is simple boxes and cylinders.
- Rough spots: the camera can clip into house walls when you stand very close to them, and ramps are not solid on foot.

## Districts

Neon Gali is a narrow street of neon signs, vending machines, a zebra crossing and tall blocks, with rain near the centre. It is hidden when you are far away. The Avenue is a wide boulevard with diners, street signs, hydrants, yellow cabs, a skyscraper cluster and a bridge over the gorge. For a quick look, the page can be opened with `?zone=tokyo` or `?zone=avenue` to start the car in that district.

## Long drive (tour)

Press the "Lambi drive (tour)" button on the title or pause screen. In the tour there is no timer, no score and no deliveries, so you can drive around and enjoy the map. The top bar shows the distance driven (km) and the compass points to the next place you have not visited.

- Eight spots have a gold pole, a ring on the ground and a name tag: Jheel (the lake), Pani Tanki (water station), Station (railway), Bus Adda (bus station), Pahad (the mountain top), Bazaar (the market town), Neon Gali (the neon back street) and Avenue (the bridge over the gorge).
- When the car or your character comes within about 25 m of a spot, a short guide note in Hinglish shows once. After all eight, a note says you have seen everything, and you can keep driving.
- Traffic bumps in the tour cost no time or coins; they only shake the screen a little. Police chases and checkpoints are off in the tour.
- Rough spots: the guide notes are short text, not spoken; the spots are marked only by a ring and a name tag; the Pahad spot is a long drive up the mountain road.

## Day and dusk

The "Shaam ka rang" button (title and pause screens) switches between the day light and a dusk light: a warmer low sun, a darker blue-orange sky, a pinker fog, a lower exposure and stronger headlight glows. The choice is kept in the browser (localStorage). This is a colour and light change on the same sky, not a new sky model; the sky picture stays the same.

## Play rules

- Parcels come in four kinds: normal, fragile (loses value on every bump), express (drop it within 50 seconds for a tip) and passenger (a fixed fare on drop, no parcel).
- Traffic cars drive on the main loop, on both sides of the road. A touch costs 3 seconds and 10 coins, and shakes the screen. Flying over a car in the air is not a touch.
- Coins are kept in the browser (localStorage). Spend them in the garage on the title or game-over screen: speed, boost (longer and cheaper) and handling, up to level 3 each.

## Stunts and missions

- Drift: hold Space or Shift while turning. Sideways slide scores points and refills the boost meter.
- Ramps: six orange kicker ramps sit along the main road. Hit one at speed to jump. A flip (a full turn of the nose) and a barrel roll each score points. Landing level gives a clean-landing bonus; landing on the nose or side breaks your chain.
- Chain: stunts, drifts and close calls build a score multiplier (up to x5). It drops if you go too long without one.
- Close calls: pass a traffic car closely without touching it for points and boost.
- Police chase: after the first minute or so, a police car starts behind you. Get 120 metres ahead to lose it (coins and score). If it catches you, you lose time and coins. It gives up after 45 seconds.
- Missions: a goal chain on the left of the screen (first delivery, a jump, a drift, two stunts, three close calls, a police escape, three deliveries). Each one pays coins.
- Tour (long drive): no timer, no score and no missions. See the Long drive section.

## Vehicles

Pick a vehicle in the garage on the title screen, or change it on the pause screen or after a round. Each one has its own speed, boost, handling and weight. Vehicles can be bought with coins and are kept in the browser:

- Auto rickshaw (free): the starting vehicle. Top speed about 32 m/s, about 50 m/s with boost.
- Luxury sedan (200 coins), supercar (700 coins) and SUV (400 coins): faster, stylised car models with chrome hubs, lamps and paint set in code. They are not real brand models and carry no logos.
- Pickup truck (300 coins): heavier and slower to turn.
- Cargo truck (600 coins) and bus (800 coins): heavy. They accelerate and turn slowly, and when they clip traffic the other car is pushed aside. A touch costs less time and fewer coins.

The car and truck wheels turn, and the front wheels steer. Upgrades (speed, boost, handling) still apply to every vehicle.

The world is built in streamed chunks. Terrain, roads, trees, rocks, bushes and town props are generated from fixed seeds, so every visit gives the same map. The driver sits in the rickshaw, and pedestrians walk or stand in the village and the market. Customers wait at each delivery point under a floating marker. The characters and traffic cars are stylised low-poly models. Delivery points are on the road and count down by distance; a drop adds time.

Village and town: houses have pitched roofs, doors, windows, chimneys, porches, fences and gardens, built from PBR wall and roof textures. The town centre has shops with signs, street lamps and bus shelters on the verge. A river runs from the inland plains into the lake, with road bridges over it. Cars can still drive into the river bed; there is no barrier yet.

Graphics: the ground blends grass, mud and bare rock by slope and place in the terrain shader. The lake has moving ripples, the sky has slow drifting clouds, the boost gives a short dust puff, and the headlights have a soft glow. The rickshaw kicks up only a small, faint dust puff on the road at speed; it fades within about half a second and there is no exhaust smoke. At high speed the field of view widens and the camera shakes a little, and the boost widens it further. Phones render at a lower pixel ratio (1.5 at most) to keep the frame rate up.

## Running locally

The game is static files in `docs/`. Serve that folder with any static server, for example:

    cd docs && python3 -m http.server 8080

Then open http://localhost:8080.

## Checks

`tools/qa.mjs` starts a local server, plays a short round in headless Chromium and writes screenshots. It needs puppeteer-core and a Chromium binary (set `CHROME_PATH` if it is not at /usr/bin/chromium).

    node tools/qa.mjs /path/to/output-folder

## Credits

See `docs/CREDITS.md`.
