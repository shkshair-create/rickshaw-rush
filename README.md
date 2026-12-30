# Rickshaw Rush

A browser driving game. Drive an auto rickshaw through hills and villages, pick up parcels, deliver them before the timer runs out, and collect coins and boost pads on the way.

Play it at https://shkshair-create.github.io/rickshaw-rush/

## Controls

- Keyboard: Arrow keys or WASD to drive, Space for boost, R to restart, P or Esc to pause, M to mute.
- Phone: on-screen buttons at the bottom (left, right, gas, brake, boost).

## Running locally

The game is static files in `docs/`. Serve that folder with any static server, for example:

    cd docs && python3 -m http.server 8080

Then open http://localhost:8080.

## Checks

`tools/qa.mjs` starts a local server, plays a short round in headless Chromium and writes screenshots. It needs puppeteer-core and a Chromium binary (set `CHROME_PATH` if it is not at /usr/bin/chromium).

    node tools/qa.mjs /path/to/output-folder

## Credits

See `docs/CREDITS.md`.
