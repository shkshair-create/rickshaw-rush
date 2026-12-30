// Headless check for entering vehicles on foot: parked cars around the village, a parked bus,
// a stopped traffic car (taken off the road), and a moving traffic car that is flagged down first.
// Serves docs/ on localhost. Usage: node tools/qa-cars.mjs [outDir]
// The headless renderer runs at about one frame a second, so movement uses fixed-step calls to the
// on-foot physics (1/30 s per step). Key presses are checked by waiting for the state to change.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-cars';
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
  await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 180000, polling: 300 });
  await sleep(800);
  return page;
}

// Puts the foot `lateral` metres beside a parked spot (by vehicle name), on the side away from the road.
const placeBeside = async (name, lateral) => {
  const { nearest, at, groundY } = await import('./js/track.js');
  const sp = __rr.spots.find((s) => s.name === name);
  if (!sp) return { error: 'no spot ' + name };
  const a = at(nearest(sp.x, sp.z).i);
  const nx = -a.tz, nz = a.tx;
  const side = Math.sign((sp.x - a.x) * nx + (sp.z - a.z) * nz) || 1;
  const f = __rr.foot;
  f.x = sp.x + nx * side * lateral; f.z = sp.z + nz * side * lateral; f.y = groundY(f.x, f.z); f.speed = 0;
  return { x: +f.x.toFixed(1), z: +f.z.toFixed(1), kind: __rr.enterKind() };
};

// Walks the foot straight at a parked spot from 2.6 m beside it. Returns the closest the foot got to the car's centre line.
const walkAt = async (name, steps) => {
  const { nearest, at, groundY } = await import('./js/track.js');
  const sp = __rr.spots.find((s) => s.name === name);
  if (!sp) return { error: 'no spot ' + name };
  const a = at(nearest(sp.x, sp.z).i);
  const nx = -a.tz, nz = a.tx;
  const side = Math.sign((sp.x - a.x) * nx + (sp.z - a.z) * nz) || 1;
  const f = __rr.foot;
  f.x = sp.x + nx * side * 2.6; f.z = sp.z + nz * side * 2.6; f.y = groundY(f.x, f.z); f.speed = 0;
  const dx = -nx * side, dz = -nz * side;
  const yaw = Math.atan2(dx, dz);
  let minLat = 99;
  for (let i = 0; i < steps; i++) {
    const obs = __rr.footObs(f.x, f.z);
    f.update(1 / 30, 0, 1, yaw, false, false, obs);
    const lat = Math.abs((f.x - sp.x) * nx + (f.z - sp.z) * nz);
    minLat = Math.min(minLat, lat);
  }
  return { minLatFromCentre: +minLat.toFixed(2), endLatFromCentre: +Math.abs((f.x - sp.x) * nx + (f.z - sp.z) * nz).toFixed(2), speed: +f.speed.toFixed(2) };
};

// ---- Desktop ----
const page = await openPage({ width: 1280, height: 720 });
await page.click('#start-btn');
await page.waitForFunction(() => __rr.state === 'play', { timeout: 10000 });
await page.evaluate(() => { __rr.vehicle.speed = 0; __rr.vehicle.fwd = 0; __rr.game.time = 200; });
await sleep(600);

C.spots = await page.evaluate(() => __rr.spots.map((s) => s.name + ' @' + s.x + ',' + s.z));
C.parkedAtStart = await page.evaluate(() => __rr.parked.map((p) => p.name));
C.spotCountOk = C.spots.length >= 4 && C.parkedAtStart.length === C.spots.length;

// Get out of the rickshaw, then move it well away from the parked cars
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });
await page.evaluate(async () => {
  const { at } = await import('./js/track.js');
  const p = at(Math.floor(__rr.mainCount / 2));
  __rr.vehicle.reset(p.x, p.z, p.heading);
  __rr.vehicle.y = p.y;
});

// a) walk at the sedan spot: it must stop short of the car
C.walkAtSedan = await page.evaluate(walkAt, 'Luxury sedan', 90);
await sleep(200);

// b) enter the parked sedan from beside it
C.besideSedan = await page.evaluate(placeBeside, 'Luxury sedan', 2.6);
await page.waitForFunction(() => document.getElementById('prompt').textContent.includes('enter'), { timeout: 60000, polling: 200 })
  .then(() => { C.promptSedan = 'shown'; }, () => { C.promptSedan = 'not shown'; });
C.promptSedanText = await page.evaluate(() => document.getElementById('prompt').textContent.trim());
await page.screenshot({ path: join(outDir, 'spot-sedan-prompt.png') });
await page.keyboard.press('KeyE');
await page.waitForFunction(() => !__rr.onFoot(), { timeout: 60000, polling: 200 })
  .then(() => { C.enterSedan = 'in car'; }, () => { C.enterSedan = 'still on foot'; });
C.afterSedan = await page.evaluate(() => ({ veh: __rr.veh, parked: __rr.parked.length, pending: __rr.pending, wallet: __rr.wallet }));
await sleep(500);
C.cabinSedan = await page.evaluate(() => __rr.cabin());
await page.evaluate(() => { __rr.vehicle.steerAmt = 1; });
await sleep(2500);
C.cabinSteered = await page.evaluate(() => __rr.cabin());
await page.screenshot({ path: join(outDir, 'in-sedan.png') });

// c) leave, then the bus spot
await page.evaluate(() => { __rr.vehicle.speed = 0; });
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 })
  .then(() => { C.leftSedan = 'on foot'; }, () => { C.leftSedan = 'still in car'; });
C.besideBus = await page.evaluate(placeBeside, 'City bus', 2.6);
await page.waitForFunction(() => document.getElementById('prompt').textContent.includes('enter'), { timeout: 60000, polling: 200 })
  .then(() => { C.promptBus = 'shown'; }, () => { C.promptBus = 'not shown'; });
await page.screenshot({ path: join(outDir, 'spot-bus-prompt.png') });
await page.keyboard.press('KeyE');
await page.waitForFunction(() => !__rr.onFoot(), { timeout: 60000, polling: 200 })
  .then(() => { C.enterBus = 'in bus'; }, () => { C.enterBus = 'still on foot'; });
C.afterBus = await page.evaluate(() => ({ veh: __rr.veh, parked: __rr.parked.map((p) => p.name) }));
await sleep(500);
C.cabinBusOn = await page.evaluate(() => __rr.cabin());
await page.screenshot({ path: join(outDir, 'in-bus.png') });

// d) traffic car that is stopped: taken off the road
await page.evaluate(() => { __rr.vehicle.speed = 0; });
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });
C.trafficBefore = await page.evaluate(() => __rr.traffic.list.length);
await page.evaluate(() => {
  const c = __rr.traffic.list[0];
  c.cruise = 0; c.v = 0;
  const f = __rr.foot;
  f.x = c.x + c.nx * 2.6; f.z = c.z + c.nz * 2.6; f.speed = 0;
});
await sleep(300);
C.trafficKind = await page.evaluate(() => __rr.enterKind());
await page.waitForFunction(() => document.getElementById('prompt').textContent.includes('enter'), { timeout: 60000, polling: 200 })
  .then(() => { C.promptTraffic = 'shown'; }, () => { C.promptTraffic = 'not shown'; });
C.promptTrafficText = await page.evaluate(() => document.getElementById('prompt').textContent.trim());
await page.keyboard.press('KeyE');
await page.waitForFunction(() => !__rr.onFoot(), { timeout: 60000, polling: 200 })
  .then(() => { C.enterTraffic = 'in car'; }, () => { C.enterTraffic = 'still on foot'; });
C.afterTraffic = await page.evaluate(() => ({ veh: __rr.veh, trafficCount: __rr.traffic.list.length }));
await sleep(500);
await page.screenshot({ path: join(outDir, 'in-taken-traffic-car.png') });

// e) moving traffic car: flagged down, then the player gets in once it has stopped
await page.evaluate(() => { __rr.vehicle.speed = 0; });
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });
await page.evaluate(() => {
  const c = __rr.traffic.list[0];
  c.cruise = 9; c.v = 9;
  const f = __rr.foot;
  f.x = c.x + c.nx * 2.6; f.z = c.z + c.nz * 2.6; f.speed = 0;
});
await sleep(300);
C.movingKind = await page.evaluate(() => __rr.enterKind());
await page.waitForFunction(() => document.getElementById('prompt').textContent.includes('enter'), { timeout: 60000, polling: 200 })
  .then(() => { C.promptMoving = 'shown'; }, () => { C.promptMoving = 'not shown'; });
C.promptMovingText = await page.evaluate(() => document.getElementById('prompt').textContent.trim());
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.pending !== null, { timeout: 60000, polling: 200 })
  .then(() => { C.pendingSet = true; }, () => { C.pendingSet = false; });
C.pullState = await page.evaluate(() => ({ pending: __rr.pending, toast: document.getElementById('toast') ? document.getElementById('toast').textContent.trim() : null }));
await page.screenshot({ path: join(outDir, 'pull-over.png') });
await page.waitForFunction(() => !__rr.onFoot(), { timeout: 300000, polling: 500 })
  .then(() => { C.movingEnter = 'in car'; }, () => { C.movingEnter = 'still on foot'; });
C.afterMoving = await page.evaluate(() => ({ veh: __rr.veh, pending: __rr.pending, trafficCount: __rr.traffic.list.length }));
await sleep(500);
await page.screenshot({ path: join(outDir, 'in-pulled-car.png') });
await page.close();

report.errors = [...new Set(report.errors)];
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
