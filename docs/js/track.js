// Map heights and the road network. Everything comes from fixed seeds, so every visit
// rebuilds the same world. Roads are polylines (one main loop plus branches and a town ring)
// sampled every 4 m. nearest() finds the closest sample through a grid.
import * as THREE from 'three';

export const ROAD_HALF = 3.5; // half width of the asphalt in metres
export const WATER_Y = -1.0; // lake surface height
export const SPACING = 4; // metres between road samples
export const MAP_CX = -100; // minimap centre in world metres
export const MAP_CZ = -100;
export const MAP_HALF = 1450; // minimap half extent in metres

// Regions: a soft circle each. The name is shown on the minimap.
export const REGIONS = {
  village: { x: 760, z: 40, r: 280, name: 'Gaon' },
  forest: { x: -1150, z: 120, r: 430, name: 'Jangal' },
  mountain: { x: 150, z: -950, r: 380, name: 'Pahad' },
  town: { x: 1080, z: -330, r: 250, name: 'Bazaar' },
  lake: { x: 430, z: 1000, r: 230, name: 'Jheel' },
  tokyo: { x: 700, z: -560, r: 150, name: 'Neon Gali' }, // Tokyo-style dense district (see districts.js)
  avenue: { x: -760, z: 600, r: 220, name: 'Avenue' }, // American-style boulevard with a bridge
};
// The two city districts sit on flat pads at the height of their centre.
const CITY_KEYS = ['tokyo', 'avenue'];
// Dry gorge under the avenue bridge: a ravine running north-south through the avenue's middle.
export const GORGE = { x: -760, z: 600, deck: 2.5 };
export const LAKE = { x: 430, z: 1000, r: 205 };
export const SUMMIT = { x: 150, z: -1010 };
export const TOWN = { x: 1080, z: -330, ring: 120 };

// River: a winding stream from the inland plains into the lake. Its bed is cut into the terrain,
// and roads that cross it are lifted onto bridge decks.
export const RIVER_HALF = 9.5; // half width of the water surface
const RIVER_CTRL = [[-160, -160], [-60, 80], [40, 300], [110, 470], [140, 600], [200, 760], [250, 930]];
export const RIVER = (() => {
  const c = new THREE.CatmullRomCurve3(RIVER_CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  return c.getSpacedPoints(Math.round(c.getLength() / 10)).map((p) => [p.x, p.z]);
})();
const RIVER_BOX = [
  Math.min(...RIVER.map((p) => p[0])) - 30,
  Math.min(...RIVER.map((p) => p[1])) - 30,
  Math.max(...RIVER.map((p) => p[0])) + 30,
  Math.max(...RIVER.map((p) => p[1])) + 30,
];
// Distance to the river centre line. 999 outside the river's box (it is only used within 30 m).
export function riverDist(x, z) {
  if (x < RIVER_BOX[0] || z < RIVER_BOX[1] || x > RIVER_BOX[2] || z > RIVER_BOX[3]) return 999;
  let best = Infinity;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const ax = RIVER[i][0];
    const az = RIVER[i][1];
    const vx = RIVER[i + 1][0] - ax;
    const vz = RIVER[i + 1][1] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
    const dx = ax + vx * t - x;
    const dz = az + vz * t - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

function smooth01(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Seeded value noise, returns 0..1.
function hash(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z, seed) {
  return 0.55 * vnoise(x, z, seed) + 0.3 * vnoise(x * 2.03, z * 2.03, seed + 7) + 0.15 * vnoise(x * 4.1, z * 4.1, seed + 13);
}
function gauss(x, z, cx, cz, s) {
  const dx = x - cx;
  const dz = z - cz;
  return Math.exp(-(dx * dx + dz * dz) / (2 * s * s));
}

// Terrain height at the centre of a city district (cached; the pad is flat at this height).
const padCache = {};
function padHeight(k) {
  if (padCache[k] === undefined) padCache[k] = terrainHeight(REGIONS[k].x, REGIONS[k].z);
  return padCache[k];
}
export function cityPad(k) {
  return padHeight(k);
}

// Height before the city pads and the gorge are cut in. Rolling land, a mountain in the north and a lake bowl in the south.
function terrainHeight(x, z) {
  let h = 10 * (fbm(x / 240, z / 240, 3) - 0.5) + 3 * Math.sin(x / 170) * Math.cos(z / 210);
  const m = gauss(x, z, SUMMIT.x, SUMMIT.z, 190);
  h += 118 * m + 30 * (fbm(x / 70, z / 70, 11) - 0.5) * smooth01(0.05, 0.4, m);
  const rd = riverDist(x, z);
  if (rd < 16) {
    const c = 1 - smooth01(7, 16, rd); // 1 in the channel
    h = h * (1 - c) + (WATER_Y - 1.4) * c;
  }
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  const bowl = smooth01(240, 175, dl);
  const bowlH = -4 - 1.5 * (1 - smooth01(0, LAKE.r, dl));
  h = h * (1 - bowl) + bowlH * bowl;
  return h;
}

// Terrain height with the city pads flattened and the gorge carved in.
export function baseHeight(x, z) {
  let h = terrainHeight(x, z);
  for (const k of CITY_KEYS) {
    const c = REGIONS[k];
    const w = 1 - smooth01(c.r * 0.8, c.r * 1.25, Math.hypot(x - c.x, z - c.z));
    if (w > 0) h = h * (1 - w) + padHeight(k) * w;
  }
  const gz = Math.abs(z - GORGE.z);
  const gx = Math.abs(x - GORGE.x);
  if (gz < 70 && gx < 16) h -= 3.5 * (1 - smooth01(10, 16, gx)) * (1 - smooth01(40, 70, gz));
  return h;
}

// ---- Road network ----
const SX = [];
const SZ = [];
const SR = []; // road id per sample
const SD = []; // distance along the road from its first sample
const roads = []; // { name, kind, closed, start, n, len }

function addRoad(name, kind, pts, closed) {
  const vecs = pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vecs, closed, 'centripetal');
  const len = curve.getLength();
  const count = Math.max(8, Math.round(len / SPACING));
  const sp = curve.getSpacedPoints(count);
  const n = closed ? count : count + 1;
  const start = SX.length;
  const id = roads.length;
  for (let k = 0; k < n; k++) {
    SX.push(sp[k].x);
    SZ.push(sp[k].z);
    SR.push(id);
    SD.push((k * len) / count);
  }
  roads.push({ name, kind, closed, start, n, len });
}

// Main loop: wobbly ellipse around the origin. Sample 0 is the start, on the east side (village).
const LOOP = [];
for (let i = 0; i < 18; i++) {
  const a = (i / 18) * Math.PI * 2;
  const r = 640 + 70 * Math.sin(2 * a + 0.6) + 45 * Math.cos(3 * a + 1.1);
  LOOP.push([Math.cos(a) * r * 1.12, Math.sin(a) * r * 0.92]);
}
addRoad('loop', 'main', LOOP, true);
addRoad('forest', 'branch', [[-738, 0], [-950, 60], [-1200, -40], [-1380, 120], [-1290, 300]], false);
addRoad('mountain', 'branch', [[0, -515], [-40, -640], [60, -820], [130, -950], [170, -1040], [150, -1120]], false);
addRoad('town-in', 'branch', [[630, -299], [800, -330], [960, -330]], false);
const ring = [];
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2;
  ring.push([TOWN.x + Math.cos(a) * TOWN.ring, TOWN.z + Math.sin(a) * TOWN.ring]);
}
addRoad('town', 'ring', ring, true);
addRoad('lake', 'branch', [[0, 589], [120, 650], [260, 710], [380, 770], [400, 800]], false);
// City districts: a spur from the main loop into each one (appended, so earlier indices stay the same).
addRoad('tokyo-spur', 'branch', [[527, -363], [580, -430], [590, -560], [700, -560], [830, -560]], false);
addRoad('avenue', 'branch', [[-1000, 600], [-880, 600], [-760, 600], [-640, 600], [-540, 600]], false);
addRoad('avenue-spur', 'branch', [[-485, 334], [-500, 470], [-540, 600]], false);

export const MAIN_COUNT = roads[0].n; // samples on the main loop (indices 0..MAIN_COUNT-1)
export const MAIN_LEN = roads[0].len;

const NS = SX.length;
export const net = {
  SX: Float32Array.from(SX),
  SZ: Float32Array.from(SZ),
  SY: new Float32Array(NS),
  TX: new Float32Array(NS),
  TZ: new Float32Array(NS),
  SR: Int32Array.from(SR),
  SD: Float32Array.from(SD),
  roads,
};
const { SY, TX, TZ } = net;
const sx = net.SX;
const sz = net.SZ;

// Tangents and smoothed heights (a box filter along each road keeps grades gentle).
const W = 12;
for (const r of roads) {
  const raw = new Float32Array(r.n);
  for (let k = 0; k < r.n; k++) {
    const i = r.start + k;
    const nx = r.closed ? r.start + ((k + 1) % r.n) : r.start + Math.min(k + 1, r.n - 1);
    const pv = r.closed ? r.start + ((k - 1 + r.n) % r.n) : r.start + Math.max(k - 1, 0);
    const dx = sx[nx] - sx[pv];
    const dz = sz[nx] - sz[pv];
    const len = Math.hypot(dx, dz) || 1;
    TX[i] = dx / len;
    TZ[i] = dz / len;
    raw[k] = baseHeight(sx[i], sz[i]);
  }
  for (let k = 0; k < r.n; k++) {
    let sum = 0;
    let cnt = 0;
    for (let o = -W; o <= W; o++) {
      let q = k + o;
      if (r.closed) q = ((q % r.n) + r.n) % r.n;
      else if (q < 0 || q >= r.n) continue;
      sum += raw[q];
      cnt++;
    }
    SY[r.start + k] = sum / cnt;
  }
}

// Roads near the river are lifted onto a deck, so cars cross the water (the lifting fades out over 30 m).
for (let i = 0; i < NS; i++) {
  const rd = riverDist(sx[i], sz[i]);
  if (rd >= 30) continue;
  const deck = WATER_Y + 1.6;
  const w = 1 - smooth01(12, 30, rd);
  if (SY[i] < deck) SY[i] += (deck - SY[i]) * w;
}
// City streets are levelled to their pad, so the streets inside a district sit at the pad height.
// On the avenue, the road rides on a deck over the gorge and ramps down on both sides of it.
for (const k of CITY_KEYS) {
  const c = REGIONS[k];
  const pad = padHeight(k);
  for (let i = 0; i < NS; i++) {
    const w = 1 - smooth01(c.r * 0.85, c.r * 1.1, Math.hypot(sx[i] - c.x, sz[i] - c.z));
    if (w <= 0) continue;
    let target = pad;
    if (k === 'avenue' && Math.abs(sz[i] - GORGE.z) < 60) {
      target += GORGE.deck * (1 - smooth01(16, 40, Math.abs(sx[i] - GORGE.x)));
    }
    SY[i] = SY[i] * (1 - w) + target * w;
  }
}

// Grid of sample indices so nearest() is cheap.
const GRID_ORIGIN = -2200;
const GRID_CELL = 16;
const GRID_N = 275;
const STAMP = 12;
const grid = new Array(GRID_N * GRID_N);
for (let i = 0; i < NS; i++) {
  const x0 = Math.floor((sx[i] - STAMP - GRID_ORIGIN) / GRID_CELL);
  const x1 = Math.floor((sx[i] + STAMP - GRID_ORIGIN) / GRID_CELL);
  const z0 = Math.floor((sz[i] - STAMP - GRID_ORIGIN) / GRID_CELL);
  const z1 = Math.floor((sz[i] + STAMP - GRID_ORIGIN) / GRID_CELL);
  for (let cz = Math.max(0, z0); cz <= Math.min(GRID_N - 1, z1); cz++) {
    for (let cx = Math.max(0, x0); cx <= Math.min(GRID_N - 1, x1); cx++) {
      const k = cz * GRID_N + cx;
      (grid[k] || (grid[k] = [])).push(i);
    }
  }
}

// Nearest road sample index and distance. d = 999 and i = -1 when nothing is registered nearby.
export function nearest(x, z) {
  const cx = Math.min(GRID_N - 1, Math.max(0, Math.floor((x - GRID_ORIGIN) / GRID_CELL)));
  const cz = Math.min(GRID_N - 1, Math.max(0, Math.floor((z - GRID_ORIGIN) / GRID_CELL)));
  const list = grid[cz * GRID_N + cx];
  if (!list) return { i: -1, d: 999 };
  let best = Infinity;
  let bi = -1;
  for (let k = 0; k < list.length; k++) {
    const i = list[k];
    const dx = sx[i] - x;
    const dz = sz[i] - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) {
      best = d2;
      bi = i;
    }
  }
  if (bi < 0) return { i: -1, d: 999 };
  return { i: bi, d: Math.sqrt(best) };
}

function nextIdx(i) {
  const r = roads[SR[i]];
  const k = i - r.start;
  if (r.closed) return r.start + ((k + 1) % r.n);
  return k + 1 < r.n ? i + 1 : i;
}
function prevIdx(i) {
  const r = roads[SR[i]];
  const k = i - r.start;
  if (r.closed) return r.start + ((k - 1 + r.n) % r.n);
  return k > 0 ? i - 1 : i;
}

// Road height at a point, interpolated along the segment that the point projects onto.
function roadYAt(i, x, z) {
  const t = (x - sx[i]) * TX[i] + (z - sz[i]) * TZ[i];
  const j = t >= 0 ? nextIdx(i) : prevIdx(i);
  if (j === i) return SY[i];
  const seg = Math.hypot(sx[j] - sx[i], sz[j] - sz[i]) || 1;
  const f = Math.min(1, Math.abs(t) / seg);
  return SY[i] + (SY[j] - SY[i]) * f;
}

// Ground height: road level on the asphalt, blends into the terrain off the road.
export function groundY(x, z) {
  const h = baseHeight(x, z);
  const n = nearest(x, z);
  if (n.i < 0) return h;
  const w = smooth01(ROAD_HALF + 0.5, 11, n.d);
  if (w >= 1) return h;
  return roadYAt(n.i, x, z) * (1 - w) + h * w;
}

// Point, tangent and heading at a sample index.
export function at(i) {
  return {
    i,
    x: sx[i],
    y: SY[i],
    z: sz[i],
    tx: TX[i],
    tz: TZ[i],
    heading: Math.atan2(TX[i], TZ[i]),
    s: SD[i],
  };
}

// Index of a main loop sample at a fraction (0..1) of the loop.
export function loopIndexAt(frac) {
  return Math.round((((frac % 1) + 1) % 1) * MAIN_COUNT) % MAIN_COUNT;
}

// The region a point belongs to. v below 1 means inside the region's circle.
export function regionAt(x, z) {
  let best = 'plains';
  let bv = Infinity;
  for (const k in REGIONS) {
    const r = REGIONS[k];
    const v = Math.hypot(x - r.x, z - r.z) / r.r;
    if (v < bv) {
      bv = v;
      best = k;
    }
  }
  return { name: bv < 1 ? best : 'plains', v: bv };
}

export function nextSample(i) {
  return nextIdx(i);
}
export function prevSample(i) {
  return prevIdx(i);
}
