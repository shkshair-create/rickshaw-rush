// Headless check for fighting on foot. Serves docs/ on localhost.
// Usage: node tools/qa-fight.mjs [outDir]
// Checks: leave the rickshaw with E, a street fighter stands 1.2 m in front, F punches it (health goes down),
// G kicks it (health goes down again), the fighter hits back (the character loses health), the knock-out and
// the get-up at the last safe spot (no game over), the keys panel K toggle, the touch fight buttons on a
// 390 px phone (taps reach the game, no overlap), and E still gets back in the rickshaw with no console errors.
// The headless renderer runs at about one frame a second, so each check polls for the state to change.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/workspace/agent/anime-world-studio-2026-12-28/package.json');
const puppeteer = require('puppeteer-core');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = process.argv[2] || '/workspace/agent/rr-fight';
mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_PATH || '/usr/bin/chromium';
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.hdr': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.txt': 'text/plain', '.md': 'text/markdown', '.bin': 'application/octet-stream',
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
const T0 = Date.now();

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
  await sleep(500);
  return page;
}
const fighterState = (page) => page.evaluate(() => __rr.brawl().debugState());
// Real on-foot steps (1/30 s each), run back to back: the same code the frame loop calls
const stepUntil = (page, cond, max) => page.evaluate((cond, max) => {
  for (let i = 0; i < max; i++) {
    __rr.footStep(1 / 30);
    if (eval(cond)) return i + 1;
  }
  return -1;
}, cond, max);

// ---- Desktop: punch, kick, get hit back, get knocked out and up again ----
const page = await openPage({ width: 1280, height: 720 });
await page.click('#start-btn');
await page.waitForFunction(() => __rr.state === 'play', { timeout: 10000 });
await page.evaluate(() => { __rr.vehicle.speed = 0; __rr.vehicle.fwd = 0; __rr.game.time = 400; });
await sleep(400);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });
await page.waitForFunction(() => __rr.footRig().inst.visible === true, { timeout: 60000, polling: 200 });
await sleep(2000); // one frame for the HUD to show the panels
C.keysPanelShown = await page.evaluate(() => !document.getElementById('keys-panel').classList.contains('hidden'));
C.hpBarShown = await page.evaluate(() => !document.getElementById('hp-wrap').classList.contains('hidden'));

// K hides and shows the keys panel
await page.keyboard.press('KeyK');
await sleep(300);
C.keysPanelAfterK = await page.evaluate(() => document.getElementById('keys-panel').classList.contains('hidden'));
await page.keyboard.press('KeyK');

// A street fighter 1.2 m in front of the character
C.fighterPlaced = await page.evaluate(() => __rr.brawl().debugFighterInFront(__rr.foot));
await page.waitForFunction(() => __rr.brawl().debugState().fighters.some((f) => f.mode === 'walk'), { timeout: 30000, polling: 200 });
C.before = await fighterState(page);
await page.keyboard.press('KeyF');
await page.waitForFunction(() => {
  const f = __rr.brawl().debugState().fighters[0];
  return f && f.hp < 60;
}, { timeout: 60000, polling: 200 }).catch(() => {});
C.afterPunch = await fighterState(page);
await page.screenshot({ path: join(outDir, 'fight-punch.png') });

// Kick: fighter is already hit, so it should drop further
await page.keyboard.press('KeyG');
await page.waitForFunction(() => {
  const f = __rr.brawl().debugState().fighters[0];
  return f && f.hp < 40;
}, { timeout: 60000, polling: 200 }).catch(() => {});
C.afterKick = await fighterState(page);
C.punchHit = C.afterPunch.fighters[0].hp < C.before.fighters[0].hp;
C.kickHit = C.afterKick.fighters[0].hp < C.afterPunch.fighters[0].hp;

// The fighter should hit back (character loses health), without the fighter being knocked out
C.hitBackSteps = await stepUntil(page, "__rr.brawl().debugState().hp < 100", 400);
C.hitBack = await fighterState(page);
await page.screenshot({ path: join(outDir, 'fight-hurt.png') });

// Health bar follows the character's health
C.hpFill = await page.evaluate(() => document.getElementById('hp-fill').style.width);

// Knock out: health to zero, then lie down and get up at the last safe spot (no game over)
await page.evaluate(() => { __rr.brawl().hp = 0; });
C.downSteps = await stepUntil(page, "__rr.brawl().debugState().downT > 0", 10);
C.down = await fighterState(page);
C.upSteps = await stepUntil(page, "__rr.brawl().debugState().downT === 0 && __rr.brawl().debugState().hp > 90", 400);
C.up = { ...(await fighterState(page)), onFoot: await page.evaluate(() => __rr.onFoot()), state: await page.evaluate(() => __rr.state) };

// Walk on a while, then E gets back in the rickshaw
await page.keyboard.press('KeyE');
await page.waitForFunction(() => !__rr.onFoot(), { timeout: 60000, polling: 200 }).catch(() => {});
await sleep(2500); // one frame for the HUD and the pedestrians to follow the car
C.backInCar = await page.evaluate(() => ({ onFoot: __rr.onFoot(), state: __rr.state, hpHidden: document.getElementById('hp-wrap').classList.contains('hidden') }));
C.fightersHiddenInCar = await page.evaluate(() => __rr.brawl().pool.every((n) => !n.sp.inst.visible));
await page.close();

// ---- Phone: 390 px wide, the fight buttons are tapped (pointer events) ----
const phone = await openPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
await phone.click('#start-btn');
await phone.waitForFunction(() => __rr.state === 'play', { timeout: 10000 });
await phone.evaluate(() => { __rr.vehicle.speed = 0; __rr.vehicle.fwd = 0; __rr.game.time = 400; });
await sleep(400);
await phone.click('#use-btn');
await phone.waitForFunction(() => __rr.onFoot(), { timeout: 60000, polling: 200 });
C.phoneKeysHidden = await phone.evaluate(() => document.getElementById('keys-panel').classList.contains('hidden'));
C.phoneFight = await phone.evaluate(() => {
  const r = [...document.querySelectorAll('#touch .ctl, #touch .stick')].filter((el) => getComputedStyle(el).display !== 'none' && !el.closest('.hidden'))
    .map((el) => { const b = el.getBoundingClientRect(); return { t: (el.textContent.trim() || el.className), l: Math.round(b.left), r: Math.round(b.right), tp: Math.round(b.top), b: Math.round(b.bottom) }; });
  const overflow = r.filter((q) => q.l < 0 || q.r > window.innerWidth || q.b > window.innerHeight).map((q) => q.t);
  const overlaps = [];
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const a = r[i]; const b = r[j];
    if (a.l < b.r && b.l < a.r && a.tp < b.b && b.tp < a.b) overlaps.push(a.t + ' x ' + b.t);
  }
  const names = ['punch', 'kick', 'block'].map((n) => { const el = document.querySelector('[data-ctl=' + n + ']'); return { n, shown: !!el && getComputedStyle(el).display !== 'none' }; });
  return { buttons: r.length, overflow, overlaps, names };
});
await phone.evaluate(() => { __rr.brawl().debugFighterInFront(__rr.foot); });
await sleep(1500);
await phone.evaluate(() => { document.querySelector('[data-ctl=punch]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
await phone.waitForFunction(() => __rr.brawl().debugState().fighters[0].hp < 60, { timeout: 60000, polling: 200 }).catch(() => {});
C.phonePunch = await fighterState(phone);
await phone.screenshot({ path: join(outDir, 'phone-fight.png') });
await phone.close();

report.errors = [...new Set(report.errors)];
report.seconds = Math.round((Date.now() - T0) / 1000);
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
