// Headless check for the two new districts: Neon Gali (Tokyo-inspired) and the Avenue (American-inspired).
// Usage: node tools/qa-districts.mjs [outDir]
// The page is opened with ?zone=tokyo, so the car starts in Neon Gali. The car is then moved to the Avenue
// and onto the bridge with direct calls. Screenshots: district-tokyo.png, district-avenue.png, district-bridge.png.
// The headless renderer runs at about one frame a second, so the checks are short.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-districts';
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

await page.goto(base + '?zone=tokyo', { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__rr && window.__rr.state === 'title', { timeout: 240000, polling: 300 });
C.loaded = true;

C.districtsBuilt = await page.evaluate(() => {
  const d = window.__rr.districts();
  return d ? { obstacles: d.obstacles.length, zones: Object.keys(d.zones) } : null;
});
C.spots = await page.evaluate(() => window.__rr.landmarks().spots.map((s) => s.name));

await page.evaluate(() => window.__rr.startGame(false));
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 120000, polling: 300 });
await wait(4000);
C.tokyoStart = await page.evaluate(() => {
  const v = window.__rr.vehicle;
  const d = window.__rr.districts();
  return { x: +(v.x || 0).toFixed(1), z: +(v.z || 0).toFixed(1), tokyoVisible: d.group.children[0].visible };
});
await page.screenshot({ path: join(outDir, 'district-tokyo.png') });

await page.evaluate(() => {
  const v = window.__rr.vehicle;
  v.reset(-880, 600, Math.PI / 2);
  window.__rr.snap();
});
await wait(5000);
C.avenueStart = await page.evaluate(() => {
  const d = window.__rr.districts();
  return { avenueVisible: d.group.children[1].visible, tokyoVisible: d.group.children[0].visible };
});
await page.screenshot({ path: join(outDir, 'district-avenue.png') });

await page.evaluate(() => {
  const v = window.__rr.vehicle;
  v.reset(-742, 600, Math.PI / 2);
  window.__rr.snap();
});
await wait(4000);
await page.screenshot({ path: join(outDir, 'district-bridge.png') });

C.finalState = await page.evaluate(() => window.__rr.state);
await browser.close();
server.close();
const seen = new Set();
report.errors = report.errors.filter((e) => (seen.has(e) ? false : (seen.add(e), true)));
console.log(JSON.stringify(report, null, 2));
process.exit(report.errors.length ? 1 : 0);
