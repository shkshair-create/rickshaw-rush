// Headless check for the on-foot mode and the phone layout. Serves docs/ on localhost.
// Usage: node tools/qa-foot.mjs [outDir]
// Checks: leave the rickshaw with E, walk, run, jump, terrain height, bump into a tree,
// get back in with E, and the 390 px phone layout (no overflow, no overlapping buttons).
// The headless renderer runs at about one frame a second, so the movement numbers come from
// fixed-step calls to the on-foot physics (1/30 s per step). Key presses are checked by waiting
// for the state to change, and the screenshots show the poses.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-foot';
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

// n fixed steps of 1/30 s on the on-foot physics. Camera yaw 0: my = 1 walks along +z, mx = 1 along +x.
// yaw sets the camera direction. Obstacles are the scenery plus the parked rickshaw (radius 1.8).
function stepFoot(page, a) {
  return page.evaluate(async (a) => {
    const { groundY } = await import('./js/track.js');
    const f = __rr.foot;
    const out = { moved: 0, maxRise: 0, minGapAir: 0 };
    for (let i = 0; i < a.n; i++) {
      const obs = __rr.world.obstaclesNear(f.x, f.z);
      obs.push({ x: __rr.vehicle.x, z: __rr.vehicle.z, r: 1.8 });
      const x0 = f.x; const z0 = f.z;
      f.update(1 / 30, a.mx || 0, a.my || 0, a.yaw || 0, !!a.run, !!(a.jump && i === 0), obs);
      out.moved += Math.hypot(f.x - x0, f.z - z0);
      if (!f.grounded) out.maxRise = Math.max(out.maxRise, f.y - groundY(f.x, f.z));
    }
    out.moved = +out.moved.toFixed(2);
    out.maxRise = +out.maxRise.toFixed(2);
    out.speed = +f.speed.toFixed(2);
    out.state = f.state;
    out.grounded = f.grounded;
    out.gapToGround = +Math.abs(f.y - groundY(f.x, f.z)).toFixed(3);
    out.pos = [+f.x.toFixed(2), +f.z.toFixed(2)];
    return out;
  }, a);
}

// ---- Desktop: on-foot behaviour ----
const page = await openPage({ width: 1280, height: 720 });
await page.click('#start-btn');
await page.waitForFunction(() => window.__rr.state === 'play', { timeout: 10000 });
await page.evaluate(() => { __rr.vehicle.speed = 0; __rr.vehicle.fwd = 0; __rr.game.time = 200; });
await sleep(600);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });
C.leftCar = await stepFoot(page, { n: 3, mx: 0, my: 0 });
C.leftCar.onFoot = await page.evaluate(() => __rr.onFoot());
await page.waitForFunction(() => __rr.footRig().inst.visible === true, { timeout: 60000, polling: 200 });
await page.screenshot({ path: join(outDir, 'foot-idle.png') });

// Fixed-step tests
C.walkFixed = await stepFoot(page, { n: 90, my: 1, run: false });
C.runFixed = await stepFoot(page, { n: 60, my: 1, run: true });
C.jumpFixed = await stepFoot(page, { n: 45, my: 0, jump: true });
C.terrainFixed = await stepFoot(page, { n: 60, my: 1, run: false });
// Stop, then the body must be on the ground
C.settle = await stepFoot(page, { n: 30, my: 0 });

// Walk into a tree: stand 1.5 m west of it, face +x (yaw PI/2), walk +x into it
C.treeSetup = await page.evaluate(() => {
  const f = __rr.foot;
  const obs = __rr.world.obstaclesNear(f.x, f.z).filter((o) => !o.box);
  if (!obs.length) return 'no tree near';
  const o = obs[0];
  window.__qaTree = { x: o.x, z: o.z, r: o.r };
  f.x = o.x - (o.r + 0.4 + 1.5);
  f.z = o.z;
  f.speed = 0;
  return { treeAt: [Math.round(o.x), Math.round(o.z)], r: +o.r.toFixed(2) };
});
C.treeBump = await stepFoot(page, { n: 90, my: 1, yaw: Math.PI / 2 });
C.treeBump.distToTreeEdge = await page.evaluate(() => {
  const t = window.__qaTree;
  return t ? +(Math.hypot(__rr.foot.x - t.x, __rr.foot.z - t.z) - t.r - 0.4).toFixed(3) : null;
});

// Key presses, checked by state changes (the time to change depends on the frame rate)
await page.evaluate(() => { __rr.foot.x = __rr.vehicle.x + 2.6 * Math.cos(__rr.vehicle.heading); __rr.foot.z = __rr.vehicle.z - 2.6 * Math.sin(__rr.vehicle.heading); __rr.foot.y = 0; });
await page.keyboard.down('KeyW');
await page.waitForFunction(() => __rr.foot.speed > 0.3, { timeout: 60000, polling: 200 });
C.keyWalk = await page.evaluate(() => ({ speed: +__rr.foot.speed.toFixed(2), state: __rr.foot.state }));
await page.screenshot({ path: join(outDir, 'foot-walk.png') });
await page.keyboard.up('KeyW');
await sleep(300);
await page.keyboard.down('ShiftLeft');
await page.keyboard.down('KeyW');
await page.waitForFunction(() => __rr.foot.state === 'sprint', { timeout: 120000, polling: 200 });
C.keyRun = await page.evaluate(() => ({ speed: +__rr.foot.speed.toFixed(2), state: __rr.foot.state }));
await page.screenshot({ path: join(outDir, 'foot-run.png') });
await page.keyboard.up('KeyW');
await page.keyboard.up('ShiftLeft');
await sleep(300);
await page.keyboard.press('Space');
await page.waitForFunction(() => !__rr.foot.grounded, { timeout: 60000, polling: 100 });
C.keyJump = await page.evaluate(() => ({ state: __rr.foot.state }));
await page.screenshot({ path: join(outDir, 'foot-jump.png') });
await page.waitForFunction(() => __rr.foot.grounded, { timeout: 60000, polling: 200 });

// Prompt next to the rickshaw
await page.evaluate(() => {
  __rr.foot.x = __rr.vehicle.x + 2.6 * Math.cos(__rr.vehicle.heading);
  __rr.foot.z = __rr.vehicle.z - 2.6 * Math.sin(__rr.vehicle.heading);
  __rr.foot.y = 0;
});
await page.waitForFunction(() => document.getElementById('prompt').textContent.includes('enter'), { timeout: 60000, polling: 200 })
  .then(() => { C.promptNear = 'shown'; }, () => { C.promptNear = 'not shown'; });
await page.keyboard.press('KeyE');
await page.waitForFunction(() => !__rr.onFoot(), { timeout: 60000, polling: 200 })
  .then(() => { C.backIn = 'in the rickshaw'; }, () => { C.backIn = 'still on foot'; });
await page.screenshot({ path: join(outDir, 'back-in.png') });
await page.close();

// ---- Phone: 390 px wide, touch controls ----
const phone = await openPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
await phone.click('#start-btn');
await phone.waitForFunction(() => window.__rr.state === 'play', { timeout: 10000 });
await sleep(600);
const layout = () => phone.evaluate(() => {
  const r = [...document.querySelectorAll('#touch .ctl, #touch .stick')].filter((el) => getComputedStyle(el).display !== 'none' && !el.closest('.hidden'))
    .map((el) => { const b = el.getBoundingClientRect(); return { t: el.textContent.trim() || el.className, l: Math.round(b.left), r: Math.round(b.right), tp: Math.round(b.top), b: Math.round(b.bottom) }; });
  const overflow = r.filter((q) => q.l < 0 || q.r > window.innerWidth || q.b > window.innerHeight);
  const overlaps = [];
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const a = r[i]; const b = r[j];
    if (a.l < b.r && b.l < a.r && a.tp < b.b && b.tp < a.b) overlaps.push(a.t + ' x ' + b.t);
  }
  return { buttons: r.length, overflow: overflow.map((q) => q.t), overlaps };
});
C.phoneCar = await layout();
await phone.screenshot({ path: join(outDir, 'phone-car.png') });
await phone.evaluate(() => { __rr.vehicle.speed = 0; });
await phone.click('#use-btn');
await phone.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });
C.phoneOnFoot = await phone.evaluate(() => ({ onFoot: __rr.onFoot(), useLabel: document.getElementById('use-btn').textContent }));
C.phoneFoot = await layout();
await phone.screenshot({ path: join(outDir, 'phone-foot.png') });
await phone.close();

report.errors = [...new Set(report.errors)];
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
