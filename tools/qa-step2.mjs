// Headless check for step 2: long drive (tour) mode with the bus station, the water station and the
// guide notes, the day and dusk switch, photo mode (P hides the HUD), and Esc for pause.
// Usage: node tools/qa-step2.mjs [outDir]
// The headless renderer runs at about one frame a second, so the car is moved to each spot with a direct
// call and the spot check runs in the normal frame loop. Screenshots: tour-bus.png, tour-water.png,
// dusk.png, photo.png.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-step2';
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
});
const report = { errors: [], checks: {} };
const C = report.checks;
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', (e) => report.errors.push('page error: ' + String(e.message || e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') report.errors.push('console: ' + m.text().slice(0, 300)); });
page.on('requestfailed', (q) => report.errors.push('request failed: ' + new URL(q.url()).pathname));
page.on('response', (r) => { if (r.status() >= 400) report.errors.push('http ' + r.status() + ' ' + new URL(r.url()).pathname); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.goto(base, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 300000, polling: 300 });
C.loaded = true;
C.titleButtons = await page.evaluate(() => ({
  tour: document.querySelectorAll('.tour-btn').length,
  light: document.querySelectorAll('.light-btn').length,
}));

// 1. Start the long drive from the title screen
await page.evaluate(() => document.querySelector('#title .tour-btn').click());
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 60000, polling: 200 });
C.tourStart = await page.evaluate(() => {
  const g = window.__rr.gameState();
  return {
    tour: g.tour,
    bodyTour: document.body.classList.contains('tour'),
    timeLabel: document.getElementById('time-label').textContent,
    timeValue: document.getElementById('hud-time').textContent,
    scoreHidden: getComputedStyle(document.getElementById('hud-score').parentElement).display === 'none',
  };
});
C.spots = await page.evaluate(() => {
  const L = window.__rr.landmarks();
  return { count: L.spots.length, names: L.spots.map((s) => s.name), busParts: L.bus.children.length, waterParts: L.water.children.length };
});

// 2. Drive to the bus station: the guide note shows and the spot is marked seen
const spotPos = (name) => page.evaluate((n) => {
  const s = window.__rr.landmarks().spots.find((q) => q.name === n);
  return { x: s.x, z: s.z, y: s.group.position.y };
}, name);
const goTo = async (name) => {
  const p = await spotPos(name);
  const before = await page.evaluate(() => window.__rr.landmarks().seen);
  await page.evaluate((q) => {
    const v = window.__rr.vehicle;
    v.reset(q.x - 6, q.z + 6, 0);
    v.y = q.y + 0.02;
  }, p);
  await page.waitForFunction((b) => window.__rr.landmarks().seen > b, { timeout: 120000, polling: 300 }, before);
  return page.evaluate(() => ({ msg: document.getElementById('msg').textContent, seen: window.__rr.landmarks().seen }));
};
C.busArrive = await goTo('Bus Adda');
await wait(2500);
C.busCompass = await page.evaluate(() => ({
  target: document.getElementById('target-label').textContent,
  timeValue: document.getElementById('hud-time').textContent,
  timeLabel: document.getElementById('time-label').textContent,
  gameTime: window.__rr.gameState().time,
}));
await page.screenshot({ path: join(outDir, 'tour-bus.png') });

// 3. Water station
C.waterArrive = await goTo('Pani Tanki');
await wait(2500);
await page.screenshot({ path: join(outDir, 'tour-water.png') });

// 4. Dusk on: the light values change (sun and exposure), and the title button text follows
C.dayLight = await page.evaluate(() => window.__rr.lightNow());
await page.evaluate(() => window.__rr.toggleDusk(true));
await wait(1500);
C.duskLight = await page.evaluate(() => ({ ...window.__rr.lightNow(), on: window.__rr.isDusk(), label: document.querySelector('.light-btn').textContent }));
await page.screenshot({ path: join(outDir, 'dusk.png') });

// 5. Photo mode with P: the HUD goes away, the exit button shows, and P again brings it back
await page.keyboard.press('KeyP');
await page.waitForFunction(() => document.body.classList.contains('photo'), { timeout: 60000, polling: 200 });
await wait(1200);
C.photo = await page.evaluate(() => ({
  hudDisplay: getComputedStyle(document.getElementById('hud')).display,
  exitDisplay: getComputedStyle(document.getElementById('photo-exit')).display,
  state: window.__rr.state,
}));
await page.screenshot({ path: join(outDir, 'photo.png') });
await page.keyboard.press('KeyP');
await page.waitForFunction(() => !document.body.classList.contains('photo'), { timeout: 60000, polling: 200 });

// 6. Esc pauses (and the tour carries on from the pause screen with the same settings)
await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__rr.state === 'paused', { timeout: 60000, polling: 200 });
C.escPause = true;
await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 60000, polling: 200 });
C.gameTimeKeptInTour = await page.evaluate(() => window.__rr.gameState().time);

// 7. Restart keeps the long drive mode
await page.evaluate(() => window.__rr.startGame(window.__rr.gameState().tour));
C.restartKeepsTour = await page.evaluate(() => window.__rr.gameState().tour);

report.errors = report.errors.filter((e) => !/favicon/.test(e));
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
process.exit(report.errors.length ? 1 : 0);
