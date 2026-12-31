// Headless check for walking into village houses. Serves docs/ on localhost.
// Usage: node tools/qa-interior.mjs [outDir]
// Checks: stand at a house door on foot, press E, land inside on the floor, walk to the kitchen and
// bedroom doorways and into each back room with fixed-step physics (no body overlap with walls or
// furniture, floor height held), walk out through the doorway (automatic exit), and leave with E
// from a second house. Screenshots show up to three different rooms.
// The headless renderer runs at about one frame a second, so the walking numbers come from
// fixed-step calls to the on-foot physics (1/30 s per step). Key presses are checked by waiting
// for the state to change.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-interior';
mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.txt': 'text/plain', '.md': 'text/markdown',
};
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  const file = join(docs, p);
  if (!file.startsWith(docs) || !existsSync(file) || statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Screenshots show a normal clock, not the test's long one
let page0 = null;
const snap = (path) => page0.evaluate(() => { __rr.game.time = 150; }).then(() => page0.screenshot({ path }));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 720 },
});
const report = { errors: [], checks: {} };
const C = report.checks;

async function openPage(vp) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on('pageerror', (e) => report.errors.push('page error: ' + String(e.message || e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push('console: ' + m.text().slice(0, 300)); });
  page.on('requestfailed', (q) => report.errors.push('request failed: ' + new URL(q.url()).pathname));
  page.on('response', (r) => { if (r.status() >= 400) report.errors.push('http ' + r.status() + ' ' + new URL(r.url()).pathname); });
  await page.goto(base, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 600000, polling: 300 });
  await sleep(800);
  return page;
}

// Walk toward (tx, tz) with fixed steps. Stops when reached, or when the player has left the house.
// Camera yaw 0: the input vector is in world x and z directly.
function walkTo(page, tx, tz, max = 400, tol = 0.35) {
  return page.evaluate(async (a) => {
    const { freeAt } = await import('./js/onfoot.js');
    const f = __rr.foot;
    __rr.setFootYaw(0);
    const out = { reached: false, steps: 0, overlapSteps: 0, outBounds: 0, maxYErr: 0, exited: false };
    for (let i = 0; i < a.max; i++) {
      const dx = a.tx - f.x; const dz = a.tz - f.z; const d = Math.hypot(dx, dz);
      if (d < a.tol) { out.reached = true; break; }
      __rr.input.stick.x = dx / d; __rr.input.stick.y = dz / d; // the joystick slot, read by the walk
      const obs = __rr.footObs(f.x, f.z);
      __rr.footStep(1 / 30); // the game's own step: walking, the room's exit rule, and the rest
      out.steps++;
      if (__rr.inside() === null) { out.exited = true; break; }
      if (!freeAt(f.x, f.z, obs)) out.overlapSteps++;
      const b = __rr.roomBounds();
      if (b && (f.x < b.x0 || f.x > b.x1 || f.z < b.z0 || f.z > b.z1)) out.outBounds++;
      out.maxYErr = Math.max(out.maxYErr, Math.abs(f.y));
    }
    __rr.input.stick.x = 0; __rr.input.stick.y = 0;
    out.maxYErr = +out.maxYErr.toFixed(3);
    out.end = [+f.x.toFixed(2), +f.z.toFixed(2)];
    out.y = +f.y.toFixed(3);
    return out;
  }, { tx, tz, max, tol });
}

// Nearest free spot to (tx, tz) inside the room, found by a grid search with the same body test the walk uses.
function pickFree(page, tx, tz) {
  return page.evaluate(async (a) => {
    const { freeAt } = await import('./js/onfoot.js');
    const b = __rr.roomBounds();
    const obs = __rr.footObs(0, 0);
    let best = null; let bestD = Infinity;
    for (let x = b.x0 + 0.5; x <= b.x1 - 0.5; x += 0.1) {
      for (let z = b.z0 + 0.5; z <= b.z1 - 0.5; z += 0.1) {
        const d = Math.hypot(x - a.tx, z - a.tz);
        if (d < bestD && freeAt(x, z, obs)) { bestD = d; best = [+x.toFixed(2), +z.toFixed(2)]; }
      }
    }
    return best;
  }, { tx, tz });
}

// ---- Desktop ----
const page = await openPage({ width: 1280, height: 720 });
page0 = page;
await page.click('#start-btn');
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 10000 });
await page.evaluate(() => { __rr.vehicle.speed = 0; __rr.vehicle.fwd = 0; __rr.game.time = 200; });
await sleep(600);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });

const houses = await page.evaluate(() => __rr.houses());
C.houseCount = houses.length;
const roomsSeen = [];
const tests = [];
let shot = 0;

for (const h of houses) {
  if (roomsSeen.length >= 3 || tests.length >= 14) break;
  await page.evaluate(() => { __rr.game.time = 1e6; }); // the clock runs down on foot too; keep the test clear of it
  // Stand on the doorstep outside, then press E
  await page.evaluate((h) => {
    const f = __rr.foot; f.x = h.doorX; f.z = h.doorZ; f.y = 0; f.speed = 0;
  }, h);
  await sleep(1500); // let the streaming load the village around the door
  const prompt = await page.evaluate(() => document.getElementById('prompt').textContent);
  await page.keyboard.press('KeyE');
  const entered = await page.waitForFunction(() => __rr.inside(), { timeout: 30000, polling: 200 })
    .then(() => true, () => false);
  if (!entered) { tests.push({ door: [h.doorX, h.doorZ], entered: false, prompt }); continue; }
  const info = await page.evaluate(() => __rr.inside());
  const t = { door: [h.doorX, h.doorZ], entered: true, room: info.name, spawnY: info.y, prompt };
  await sleep(1500);

  if (roomsSeen.includes(info.name)) {
    // Same room layout as one already tested: walk out through the doorway and go on
    t.repeat = true;
    const d2 = await page.evaluate(() => __rr.roomDoor());
    if (d2) t.walkOut = await walkTo(page, d2.x, d2.z + 1.6);
    t.exitedByWalking = t.walkOut ? t.walkOut.exited : null;
    tests.push(t);
    continue;
  }
  roomsSeen.push(info.name);
  await snap(join(outDir, `interior-${roomsSeen.length}-${shot++}-spawn.png`));

  const pts = await page.evaluate(() => __rr.roomPoints());
  const b = await page.evaluate(() => __rr.roomBounds());
  const midZ = pts.kitchenDoor.z + 1.6; // the front room, just in front of the partition
  const front = await pickFree(page, pts.kitchenDoor.x, midZ);
  const kitchen = await pickFree(page, pts.kitchen.x, pts.kitchen.z);
  const bedroom = await pickFree(page, pts.bedroom.x, pts.bedroom.z);
  t.picks = { front, kitchen, bedroom };
  // Route: front room, kitchen doorway, kitchen, back to the front room, bedroom doorway, bedroom
  t.toKitchenDoor = await walkTo(page, pts.kitchenDoor.x, pts.kitchenDoor.z);
  t.toKitchen = await walkTo(page, kitchen[0], kitchen[1]);
  await page.evaluate(() => __rr.setFootYaw(Math.PI)); // face the back of the house, so the room shows
  if (roomsSeen.length <= 2) await snap(join(outDir, `interior-${roomsSeen.length}-${shot++}-kitchen.png`));
  t.backKitchenDoor = await walkTo(page, pts.kitchenDoor.x, pts.kitchenDoor.z); // back through the doorway first
  t.pastKitchenDoor = await walkTo(page, pts.kitchenDoor.x, pts.kitchenDoor.z + 1.6); // straight out through the doorway
  t.toFront1 = await walkTo(page, front[0], front[1]);
  t.toBedroomDoor = await walkTo(page, pts.bedroomDoor.x, pts.bedroomDoor.z);
  t.toBedroom = await walkTo(page, bedroom[0], bedroom[1]);
  await page.evaluate(() => __rr.setFootYaw(Math.PI));
  if (roomsSeen.length === 1) await snap(join(outDir, `interior-1-${shot++}-bedroom.png`));

  const door = await page.evaluate(() => __rr.roomDoor());
  if (roomsSeen.length === 1) {
    // First house: walk back to the front room, then out through the doorway (automatic exit)
    t.backBedroomDoor = await walkTo(page, pts.bedroomDoor.x, pts.bedroomDoor.z);
    t.pastBedroomDoor = await walkTo(page, pts.bedroomDoor.x, pts.bedroomDoor.z + 0.8); // short step out, clear of the coffee table
    t.toFront2 = await walkTo(page, front[0], front[1]);
    t.walkOut = await walkTo(page, door.x, door.z + 1.6);
    t.exitedByWalking = t.walkOut.exited;
  } else {
    // Second house: back to the front room, to the doorway, then E to leave
    t.backBedroomDoor = await walkTo(page, pts.bedroomDoor.x, pts.bedroomDoor.z);
    t.pastBedroomDoor = await walkTo(page, pts.bedroomDoor.x, pts.bedroomDoor.z + 0.8); // short step out, clear of the coffee table
    t.toFront2 = await walkTo(page, front[0], front[1]);
    t.toDoor = await walkTo(page, door.x, door.z, 400, 0.6);
    await page.keyboard.press('KeyE');
    t.exitedByE = await page.waitForFunction(() => __rr.inside() === null, { timeout: 30000, polling: 200 })
      .then(() => true, () => false);
  }
  t.outside = await page.evaluate(() => ({ onFoot: __rr.onFoot(), inside: __rr.inside(), pos: [+__rr.foot.x.toFixed(2), +__rr.foot.z.toFixed(2)], y: +__rr.foot.y.toFixed(3) }));
  tests.push(t);
  if (roomsSeen.length === 2 && t.exitedByE !== true) break;
}
C.tests = tests;
C.roomsSeen = roomsSeen;

// After the last exit: on foot, outside, on the ground
C.afterExit = await page.evaluate(() => ({ onFoot: __rr.onFoot(), inside: __rr.inside(), state: __rr.state, y: +__rr.foot.y.toFixed(3) }));
await snap(join(outDir, 'interior-after-exit.png'));
await page.close();

report.errors = [...new Set(report.errors)];
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
