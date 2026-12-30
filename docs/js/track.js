// Track layout, height field and fast "nearest point on road" lookup.
// The road is a closed loop of about 1.7 km through rolling hills.
import * as THREE from 'three';

export const N = 1200; // road samples around the loop
export const ROAD_HALF = 3.5; // half width of the asphalt in metres
const GRID_ORIGIN = -600;
const GRID_CELL = 8;
const GRID_N = 150;
const STAMP = 24; // samples are registered in every cell within this many metres

export function hills(x, z) {
  return (
    14 * Math.sin(0.006 * x + 0.4) * Math.cos(0.007 * z - 0.6) +
    7 * Math.sin(0.017 * x - 0.011 * z + 1.1) +
    3 * Math.sin(0.045 * z + 0.3) * Math.cos(0.031 * x)
  );
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Closed centripetal spline through hand-placed points (wobbly ellipse).
const ctrl = [];
const CP = 16;
for (let i = 0; i < CP; i++) {
  const a = (i / CP) * Math.PI * 2;
  const r = 270 + 55 * Math.sin(3 * a + 0.7) + 28 * Math.cos(5 * a + 0.2);
  ctrl.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r * 0.82));
}
const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
const pts = curve.getSpacedPoints(N);
export const L = curve.getLength();

export const sx = new Float32Array(N);
export const sz = new Float32Array(N);
export const sy = new Float32Array(N);
export const tx = new Float32Array(N);
export const tz = new Float32Array(N);
export const sd = new Float32Array(N); // distance along the road from sample 0

for (let i = 0; i < N; i++) {
  sx[i] = pts[i].x;
  sz[i] = pts[i].z;
}
for (let i = 0; i < N; i++) {
  const j = (i + 1) % N;
  const k = (i - 1 + N) % N;
  const dx = sx[j] - sx[k];
  const dz = sz[j] - sz[k];
  const len = Math.hypot(dx, dz) || 1;
  tx[i] = dx / len;
  tz[i] = dz / len;
  sy[i] = hills(sx[i], sz[i]);
  sd[i] = (i / N) * L;
}

// Grid of sample indices so nearest() is cheap.
const grid = Array.from({ length: GRID_N * GRID_N }, () => []);
for (let i = 0; i < N; i++) {
  const x0 = Math.floor((sx[i] - STAMP - GRID_ORIGIN) / GRID_CELL);
  const x1 = Math.floor((sx[i] + STAMP - GRID_ORIGIN) / GRID_CELL);
  const z0 = Math.floor((sz[i] - STAMP - GRID_ORIGIN) / GRID_CELL);
  const z1 = Math.floor((sz[i] + STAMP - GRID_ORIGIN) / GRID_CELL);
  for (let cz = Math.max(0, z0); cz <= Math.min(GRID_N - 1, z1); cz++) {
    for (let cx = Math.max(0, x0); cx <= Math.min(GRID_N - 1, x1); cx++) {
      grid[cz * GRID_N + cx].push(i);
    }
  }
}

// Returns the nearest road sample index and distance (d = 999 when far away).
export function nearest(x, z) {
  const cx = Math.min(GRID_N - 1, Math.max(0, Math.floor((x - GRID_ORIGIN) / GRID_CELL)));
  const cz = Math.min(GRID_N - 1, Math.max(0, Math.floor((z - GRID_ORIGIN) / GRID_CELL)));
  const list = grid[cz * GRID_N + cx];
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

// Ground height: road level on the asphalt, blends into the hills off the road.
export function groundY(x, z) {
  const n = nearest(x, z);
  const h = hills(x, z);
  if (n.i < 0) return h;
  const w = smooth(ROAD_HALF + 0.1, 13, n.d);
  return sy[n.i] * (1 - w) + h * w;
}

// Point, tangent and heading at a sample index (wraps around the loop).
export function at(i) {
  const k = ((i % N) + N) % N;
  return {
    i: k,
    x: sx[k],
    y: sy[k],
    z: sz[k],
    tx: tx[k],
    tz: tz[k],
    heading: Math.atan2(tx[k], tz[k]),
    s: sd[k],
  };
}

// Index of the sample closest to a fraction (0..1) of the loop.
export function indexAt(frac) {
  return Math.round(((frac % 1) + 1) % 1 * N) % N;
}

// Circular distance in samples between two indices.
export function idxGap(a, b) {
  const d = Math.abs(a - b) % N;
  return Math.min(d, N - d);
}
