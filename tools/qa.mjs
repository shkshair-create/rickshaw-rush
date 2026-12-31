// Headless check for Rickshaw Rush. Serves docs/ on localhost, starts a round,
// drives the rickshaw with keyboard input, records errors, FPS and screenshots.
// Usage: node tools/qa.mjs [outDir]
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-shots';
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

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 720 },
  // Screenshots and evaluations on a slow machine can run past the 180 s default protocol timeout.
  protocolTimeout: 600000,
});

const report = { errors: [], warnings: [], checks: {} };
const page = await browser.newPage();
// Slow machines can take well over the 30 s default to reload the page (the mobile view below reloads it).
page.setDefaultNavigationTimeout(600000);
page.on('pageerror', (e) => report.errors.push('page error: ' + String(e.message || e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error') report.errors.push('console: ' + m.text().slice(0, 300));
  if (m.type() === 'warning') report.warnings.push(m.text().slice(0, 200));
});
page.on('response', (r) => { if (r.status() >= 400) report.errors.push('http ' + r.status() + ' ' + new URL(r.url()).pathname); });
page.on('requestfailed', (q) => report.errors.push('request failed: ' + new URL(q.url()).pathname));

const t0 = Date.now();
await page.goto(base, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 600000, polling: 300 });
report.checks.loadSeconds = Math.round((Date.now() - t0) / 1000);
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: join(outDir, 'title.png') });

report.checks.carSize = await page.evaluate(() => window.__carSize);
await page.evaluate(() => { document.querySelectorAll('.overlay,.touch').forEach((el) => el.classList.add('hidden')); });
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: join(outDir, 'car-only.png') });
await page.evaluate(() => { document.getElementById('title').classList.remove('hidden'); });

// Start a round
await page.click('#start-btn');
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 10000 });
const start = await page.evaluate(() => ({ x: __rr.vehicle.x, z: __rr.vehicle.z }));
await page.keyboard.down('KeyW');
await new Promise((r) => setTimeout(r, 4000));
const mid = await page.evaluate(() => ({ x: __rr.vehicle.x, z: __rr.vehicle.z, speed: __rr.vehicle.speed, fps: window.__fps, state: __rr.state }));
await page.screenshot({ path: join(outDir, 'drive.png') });
// Steer and boost
await page.keyboard.down('Space');
await new Promise((r) => setTimeout(r, 1200));
await page.keyboard.down('KeyA');
await new Promise((r) => setTimeout(r, 1500));
const boostState = await page.evaluate(() => ({ speed: __rr.vehicle.speed, boost: __rr.game.boost, fps: window.__fps }));
await page.screenshot({ path: join(outDir, 'boost.png') });
await page.keyboard.up('KeyA');
await page.keyboard.up('Space');
await page.keyboard.up('KeyW');
const end = await page.evaluate(() => ({ x: __rr.vehicle.x, z: __rr.vehicle.z, score: __rr.game.score, time: __rr.game.time, fps: window.__fps, state: __rr.state }));
report.checks.start = start;
report.checks.afterDrive = mid;
report.checks.afterBoost = boostState;
report.checks.end = end;
report.checks.gl = await page.evaluate(() => ({ calls: __rr.gl.render.calls, triangles: __rr.gl.render.triangles }));
report.checks.distanceMoved = Math.round(Math.hypot(end.x - start.x, end.z - start.z));

// Traffic: every car should stay on the asphalt, and a touch should cost time and coins
report.checks.traffic = await page.evaluate(async () => {
  const { nearest } = await import('./js/track.js');
  const list = __rr.traffic.list;
  let off = 0;
  let maxOff = 0;
  for (const c of list) {
    const n = nearest(c.x, c.z);
    if (n.d > 3.5) off++;
    maxOff = Math.max(maxOff, n.d);
  }
  return { cars: list.length, offRoad: off, maxOffRoadDist: Math.round(maxOff * 10) / 10, visible: list.filter((c) => c.root.visible).length };
});
// Run the car into a traffic car to check the crash
await page.evaluate(() => {
  const c = __rr.traffic.list[0];
  __rr.vehicle.x = c.x;
  __rr.vehicle.z = c.z;
  __rr.vehicle.speed = 0;
  __rr.game.time = 100;
  window.__preCoins = __rr.wallet;
});
await new Promise((r) => setTimeout(r, 2500));
report.checks.crash = await page.evaluate(() => ({ time: __rr.game.time, coinsBefore: window.__preCoins, coinsAfter: __rr.wallet, shake: __rr.shake, flash: __rr.hitFlash, state: __rr.state }));
// Upgrades: give coins and buy one level
await page.evaluate(() => { __rr.addWallet(200); __rr.buyUpg('speed'); });
report.checks.upgrade = await page.evaluate(() => ({ speedLevel: __rr.upg.speed, top: __rr.vehicle.stats.top, saved: localStorage.getItem('rr-upg') }));
// Screenshot next to a traffic car ahead
await page.evaluate(() => {
  const c = __rr.traffic.list[1];
  __rr.vehicle.x = c.x - Math.sin(c.root.rotation.y) * 9;
  __rr.vehicle.z = c.z - Math.cos(c.root.rotation.y) * 9;
  __rr.vehicle.heading = c.root.rotation.y;
  __rr.vehicle.speed = 0;
  __rr.snap();
});
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: join(outDir, 'traffic.png') });

// Pause menu
await page.evaluate(() => __rr.setPaused());
await new Promise((r) => setTimeout(r, 800));
await page.screenshot({ path: join(outDir, 'pause.png') });
await page.evaluate(() => __rr.setPaused());

// Every vehicle: unlock it with coins, drive it for a few seconds, check its model, wheels and movement
report.checks.vehicles = {};
const vehicleList = await page.evaluate(() => __rr.VEHICLES.map((v) => ({ id: v.id, price: v.price })));
for (const def of vehicleList) {
  const info = await page.evaluate((id, price) => {
    __rr.addWallet(price);
    __rr.buyVehicle(id);
    __rr.selectVehicle(id);
    __rr.startGame();
    return { veh: __rr.veh, box: __rr.vehBox, heavy: __rr.heavy, owned: __rr.owned.includes(id) };
  }, def.id, def.price);
  const a = await page.evaluate(() => ({ x: __rr.vehicle.x, z: __rr.vehicle.z }));
  // Headless frames are slow (the sim step is capped per frame), so wait until the car has picked up speed
  await page.keyboard.down('KeyW');
  let b = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    await new Promise((r) => setTimeout(r, 500));
    b = await page.evaluate(() => ({ x: __rr.vehicle.x, z: __rr.vehicle.z, speed: Math.round(__rr.vehicle.speed * 10) / 10, state: __rr.state }));
    if (b.speed > 1.5) break;
  }
  await page.keyboard.up('KeyW');
  b.secs = Math.round((Date.now() - t0) / 100) / 10;
  await page.screenshot({ path: join(outDir, 'veh-' + def.id + '.png') });
  report.checks.vehicles[def.id] = { ...info, moved: Math.round(Math.hypot(b.x - a.x, b.z - a.z) * 10) / 10, speed: b.speed, secs: b.secs, state: b.state };
}
// Step 2: jump off a ramp, drift round a bend, get chased by the police, check the mission list
await page.evaluate(() => { __rr.selectVehicle('rickshaw'); __rr.startGame(); });
report.checks.ramps = await page.evaluate(() => __rr.ramps.length);
await page.evaluate(() => __rr.forceJump());
let maxH = 0;
let shotJump = false;
const tJ = Date.now();
while (Date.now() - tJ < 90000) {
  await new Promise((r) => setTimeout(r, 300));
  const h = await page.evaluate(() => __rr.air.h);
  maxH = Math.max(maxH, h);
  if (!shotJump && h > 0.5) {
    shotJump = true;
    await page.screenshot({ path: join(outDir, 'jump.png') });
  }
  if (maxH > 0.3 && h <= 0) break;
}
report.checks.jump = await page.evaluate((m) => ({ maxH: Math.round(m * 100) / 100, jumps: __rr.game.jumps, airOn: __rr.air.on, stunts: __rr.game.stunts, score: Math.floor(__rr.game.score) }), maxH);

// Drift: hold Space and steer left at speed
await page.evaluate(() => { __rr.selectVehicle('rickshaw'); __rr.startGame(); __rr.vehicle.speed = 0; __rr.vehicle.vx = Math.sin(__rr.vehicle.heading) * 16; __rr.vehicle.vz = Math.cos(__rr.vehicle.heading) * 16; });
await page.keyboard.down('Space');
await page.keyboard.down('ArrowLeft');
let maxLat = 0;
let driftOn = false;
const tD = Date.now();
while (Date.now() - tD < 40000) {
  await new Promise((r) => setTimeout(r, 400));
  const d = await page.evaluate(() => ({ lat: Math.abs(__rr.vehicle.lat), drifting: __rr.vehicle.drifting, pts: __rr.game.driftScore }));
  maxLat = Math.max(maxLat, d.lat);
  if (d.drifting) { driftOn = true; if (d.pts > 3) break; }
}
await page.screenshot({ path: join(outDir, 'drift.png') });
await page.keyboard.up('ArrowLeft');
await page.keyboard.up('Space');
report.checks.drift = await page.evaluate((m, on) => ({ maxLat: Math.round(m * 10) / 10, drifting: on, driftScore: Math.round(__rr.game.driftScore) }), maxLat, driftOn);

// Police chase: they appear behind, the chase text shows
await page.evaluate(() => { __rr.selectVehicle('rickshaw'); __rr.startGame(); __rr.forceChase(); });
await new Promise((r) => setTimeout(r, 1500));
report.checks.chase = await page.evaluate(() => ({ on: __rr.chase.on, group: !!__rr.chase.x, hudShown: !document.getElementById('chase').classList.contains('hidden') }));
await page.screenshot({ path: join(outDir, 'chase.png') });
report.checks.missions = await page.evaluate(() => document.getElementById('missions').textContent.slice(0, 160));

// Put the rickshaw back in place for the mobile check
await page.evaluate(() => { __rr.selectVehicle('rickshaw'); __rr.startGame(); });
await new Promise((r) => setTimeout(r, 800));

// Mobile-sized view
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await new Promise((r) => setTimeout(r, 1200));
await page.screenshot({ path: join(outDir, 'mobile.png') });

report.checks.blankCheck = await page.evaluate(() => {
  const c = document.querySelector('#scene canvas');
  return c ? { w: c.width, h: c.height } : null;
});
await browser.close();
server.close();
console.log(JSON.stringify(report, null, 2));
