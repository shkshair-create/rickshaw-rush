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
});

const report = { errors: [], warnings: [], checks: {} };
const page = await browser.newPage();
page.on('pageerror', (e) => report.errors.push('page error: ' + String(e.message || e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error') report.errors.push('console: ' + m.text().slice(0, 300));
  if (m.type() === 'warning') report.warnings.push(m.text().slice(0, 200));
});
page.on('response', (r) => { if (r.status() >= 400) report.errors.push('http ' + r.status() + ' ' + new URL(r.url()).pathname); });
page.on('requestfailed', (q) => report.errors.push('request failed: ' + new URL(q.url()).pathname));

const t0 = Date.now();
await page.goto(base, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 180000, polling: 300 });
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
