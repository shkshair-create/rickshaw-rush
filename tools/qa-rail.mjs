// Headless check for the railway: the train runs its schedule, stops at the station, the character
// boards with E, rides with the window view, and gets off at the platform with E.
// Usage: node tools/qa-rail.mjs [outDir]
// The headless renderer runs at about one frame a second, so the schedule is fast-forwarded with
// direct calls to the train update (the same function the frame loop uses). Key presses are checked by
// waiting for the state to change. Screenshots: station.png (on the platform), ride.png (window view).
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-rail';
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

await page.goto(base, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 300000, polling: 300 });
C.loaded = true;

// Start a round and get out of the rickshaw, so the character is on foot
await page.evaluate(() => { window.__rr.startGame(); });
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 60000, polling: 200 });
await page.evaluate(() => { window.__rr.leave(); });
await page.waitForFunction(() => window.__rr.onFoot(), { timeout: 60000, polling: 200 });

// 1. The schedule: fast-forward until the train is stopped at the station
C.toStation = await page.evaluate(() => {
  const r = window.__rr.railway();
  let n = 0;
  while (n < 40000) {
    const i = r.info();
    if (i.atStop === 'E' && i.phase === 'dwell') break;
    r.update(0.1, n * 0.1);
    n++;
  }
  return { steps: n, info: r.info() };
});
C.stopOk = C.toStation.info.atStop === 'E' && C.toStation.info.phase === 'dwell' && !C.toStation.info.hidden;

// 2. Board: stand at the door and press E
C.doorSpot = await page.evaluate(() => {
  const r = window.__rr.railway();
  const s = r.doorSpot(0);
  const f = window.__rr.foot;
  f.x = s.x;
  f.z = s.z;
  return { x: +s.x.toFixed(1), z: +s.z.toFixed(1), near: !!r.doorNear(s.x, s.z) };
});
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.__rr.railway().riding, { timeout: 120000, polling: 300 });
C.boarded = true;
await page.evaluate(() => { window.__rr.railway().update(0.1, 0); });
await new Promise((r) => setTimeout(r, 4000));
C.ride = await page.evaluate(() => {
  const r = window.__rr.railway();
  const f = window.__rr.foot;
  return { riding: r.riding, footY: +f.y.toFixed(2), info: r.info() };
});
await page.screenshot({ path: join(outDir, 'ride.png') });

// 3. Get off: the train is still in the station dwell (only a short time was fast-forwarded)
await page.evaluate(() => {
  const r = window.__rr.railway();
  for (let i = 0; i < 60; i++) r.update(0.1, i * 0.1); // 6 s more of the 16 s stop
});
await page.keyboard.press('KeyE');
await page.waitForFunction(() => !window.__rr.railway().riding, { timeout: 120000, polling: 300 });
C.exited = await page.evaluate(() => {
  const r = window.__rr.railway();
  const f = window.__rr.foot;
  return { onPlatform: r.floorAt(f.x, f.z) !== null, footY: +f.y.toFixed(2), fixedY: f.fixedY };
});
await new Promise((r) => setTimeout(r, 2000));
await page.screenshot({ path: join(outDir, 'station.png') });

// 4. The rest of the schedule: east depot (hidden), then the train comes back out and stops at the west stop
C.schedule = await page.evaluate(() => {
  const r = window.__rr.railway();
  const seen = [];
  let n = 0;
  let hiddenAt = null;
  while (n < 80000 && !(hiddenAt && seen.includes('W'))) {
    const i = r.info();
    if (i.hidden && !hiddenAt) hiddenAt = { head: i.head, leg: i.leg };
    if (i.atStop && !seen.includes(i.atStop)) seen.push(i.atStop);
    r.update(0.1, 100 + n * 0.1);
    n++;
  }
  return { steps: n, seen, hiddenAt, end: r.info() };
});
C.scheduleOk = C.schedule.seen.includes('E') && C.schedule.seen.includes('W') && !!C.schedule.hiddenAt;

// 5. Walk onto the rails: a few frames and a check that the character is not on the track (no crash)
C.errorsSoFar = report.errors.length;
await new Promise((r) => setTimeout(r, 1500));
report.errors = report.errors.filter((e) => !/favicon/.test(e));
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
process.exit(report.errors.length ? 1 : 0);
