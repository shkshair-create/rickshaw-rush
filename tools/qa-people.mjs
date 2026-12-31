// Headless check for the realistic citizens (cit_*): they load without errors, the walkers' leg bones
// change over time, and a few close views are saved as screenshots (fixed camera, HUD hidden).
// Usage: node tools/qa-people.mjs [outDir]
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-shots-people';
mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.txt': 'text/plain', '.md': 'text/markdown', '.webp': 'image/webp',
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
const page = await browser.newPage();
page.on('pageerror', (e) => report.errors.push('page error: ' + String(e.message || e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error') report.errors.push('console: ' + m.text().slice(0, 300));
});
page.on('response', (r) => { if (r.status() >= 400) report.errors.push('http ' + r.status() + ' ' + new URL(r.url()).pathname); });
page.on('requestfailed', (q) => report.errors.push('request failed: ' + new URL(q.url()).pathname));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
await page.goto(base, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 240000, polling: 300 });
report.checks.loadSeconds = Math.round((Date.now() - t0) / 1000);
await page.click('#start-btn');
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 20000 });

// Pick realistic adults, a few metres apart, and frame each one with the fixed camera
const peds = await page.evaluate(() => __rr.ped());
report.checks.citizensListed = peds.length;
report.checks.walkersListed = peds.filter((p) => p.walker).length;
const targets = [];
// Walkers first (their legs must move), then standing citizens; keep each one's index in the list
const ordered = peds.map((p, i) => ({ ...p, idx: i })).sort((a, b) => (b.walker ? 1 : 0) - (a.walker ? 1 : 0));
for (const p of ordered) {
  if (targets.length >= 3) break;
  if (targets.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 30)) continue;
  targets.push(p);
}
report.checks.views = [];
const sides = [[1.4, 3.4], [-3.0, 1.2], [2.2, -2.6]];
await page.evaluate(() => __rr.togglePhoto(true));
for (let i = 0; i < targets.length; i++) {
  const tg = targets[i];
  const [dx, dz] = sides[i % sides.length];
  // Park the rickshaw nearby so the citizens within reach animate; the fixed camera does the framing
  await page.evaluate((x, z) => {
    __rr.vehicle.x = x - 6;
    __rr.vehicle.z = z;
    __rr.vehicle.heading = Math.PI / 2;
    __rr.vehicle.speed = 0;
    if ('vx' in __rr.vehicle) { __rr.vehicle.vx = 0; __rr.vehicle.vz = 0; }
    __rr.snap();
  }, tg.x, tg.z);
  await page.evaluate((c) => __rr.shot(c), {
    pos: [tg.x + dx, tg.y + 1.5, tg.z + dz],
    look: [tg.x, tg.y + 1.0, tg.z],
  });
  await wait(2500);
  const a = await page.evaluate(() => __rr.ped().map((p) => p.leg));
  await wait(1500);
  const b = await page.evaluate(() => __rr.ped().map((p) => p.leg));
  const idx = tg.idx;
  report.checks.views.push({ walker: tg.walker, legChanged: a[idx] !== b[idx], legA: a[idx], legB: b[idx] });
  await page.screenshot({ path: join(outDir, 'citizen-' + (i + 1) + '.png') });
  console.log('view', i + 1, JSON.stringify(report.checks.views[i]));
}
await page.evaluate(() => { __rr.shot(null); __rr.togglePhoto(false); });
report.checks.gl = await page.evaluate(() => ({ calls: __rr.gl.render.calls, triangles: __rr.gl.render.triangles }));
await browser.close();
server.close();
console.log(JSON.stringify(report, null, 2));
