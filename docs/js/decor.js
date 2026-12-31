// Village and town decor: houses with pitched tiled roofs, framed windows, doors, porches,
// chimneys, fences and garden trees; shops with signs and awnings around the town ring; street
// lamps; bus shelters on the verge; and the river with the road bridges over it.
// Pieces are built in house-local metres, moved into place, given world-metre box UVs and merged
// per material, so the whole decor is a few dozen draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ROAD_HALF, WATER_Y, LAKE, TOWN, RIVER, RIVER_HALF, riverDist, MAIN_COUNT, net, groundY, nearest,
} from './track.js';

const { SX, SZ, SY, TX, TZ } = net;
const KEYS = ['wall_plaster', 'wall_brick', 'wall_beige', 'roof_clay', 'roof_grey', 'wood', 'plain', 'glass', 'foliage', 'lamp'];
// Metres per texture repeat for each material.
const TILE = { wall_plaster: 2.4, wall_brick: 2.0, wall_beige: 2.4, roof_clay: 1.2, roof_grey: 1.2, wood: 1.0 };
const FACE_ANG = { front: 0, back: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 };
const PLASTER = [0xffffff, 0xf6e7c8, 0xd9ecef, 0xf3d9a4, 0xe9c2a6, 0xcfe3c0];
const BRICK = [0xffffff, 0xe0b89c, 0xf2c9b0];
const BEIGE = [0xffffff, 0xf0d9b5, 0xe8cfa8];
const ROOF_TINT = [0xffffff, 0xd9a58c, 0xbfc5c8];
const FRAME = [0xffffff, 0xffffff, 0x5a4632, 0x3a3a3a];
const FOLIAGE = [0x3f7d34, 0x4d8c3c, 0x2f6b2c, 0x5a9440];
const SHOPS = [
  ['Chai Point', '#b83a2e'], ['Kirana Store', '#2e7d32'], ['Sabzi Mandi', '#c77800'], ['Medical Store', '#1565c0'],
  ['Bakery', '#7a4a1e'], ['Mobile Repair', '#6a1b9a'], ['Tailor', '#00797a'],
];

function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d).toNonIndexed();
const pick = (arr, r) => arr[Math.floor(r * arr.length) % arr.length];

// Flat polygon (3 or 4 points, in order) as non-indexed triangles. The normal is the
// right-hand normal of the points; the optional `out` hint flips the triangles to face that way.
function polyG(pts, out) {
  const idx = pts.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
  const p = [];
  const nrm = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = pts[idx[t]];
    let b = pts[idx[t + 1]];
    let c = pts[idx[t + 2]];
    let n = cross(sub(b, a), sub(c, a));
    if (out && dot(n, out) < 0) {
      [b, c] = [c, b];
      n = cross(sub(b, a), sub(c, a));
    }
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const q of [a, b, c]) {
      p.push(q[0], q[1], q[2]);
      nrm.push(n[0] / l, n[1] / l, n[2] / l);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Moves a local piece into place, sets world-metre box UVs and the tint, and files it under a material key.
function xform(geo, M, hex, key, bk) {
  geo.applyMatrix4(M);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const n = pos.count;
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  const T = TILE[key] || 1;
  const c = new THREE.Color(hex);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u;
    let v;
    if (ay >= ax && ay >= az) { u = x; v = z; } else if (ax >= az) { u = z; v = y; } else { u = x; v = y; }
    uv[2 * i] = u / T;
    uv[2 * i + 1] = v / T;
    col[3 * i] = c.r;
    col[3 * i + 1] = c.g;
    col[3 * i + 2] = c.b;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  bk[key].push(geo);
}

// A piece on a face of a box. u is across the face, y is height, dist is the outward distance from the centre.
function fp(geo, face, u, y, dist) {
  geo.translate(u, y, dist);
  geo.rotateY(FACE_ANG[face]);
  return geo;
}

function placement(cx, y, cz, rot) {
  return new THREE.Matrix4().makeTranslation(cx, y, cz).multiply(new THREE.Matrix4().makeRotationY(rot));
}

// Local house point to world position.
function toWorld(H, lx, ly, lz) {
  const c = Math.cos(H.rot);
  const s = Math.sin(H.rot);
  return [H.cx + lx * c + lz * s, H.yg + ly, H.cz - lx * s + lz * c];
}

function windowAt(bk, M, face, u, y, ww, hh, dist, frame) {
  xform(fp(new THREE.PlaneGeometry(ww, hh).toNonIndexed(), face, u, y, dist + 0.01), M, 0xffffff, 'glass', bk);
  const t = 0.08;
  xform(fp(boxG(ww + 0.16, t, 0.1), face, u, y + hh / 2 + t / 2, dist), M, frame, 'plain', bk);
  xform(fp(boxG(ww + 0.16, t, 0.1), face, u, y - hh / 2 - t / 2, dist), M, frame, 'plain', bk);
  xform(fp(boxG(t, hh, 0.1), face, u - ww / 2 - t / 2, y, dist), M, frame, 'plain', bk);
  xform(fp(boxG(t, hh, 0.1), face, u + ww / 2 + t / 2, y, dist), M, frame, 'plain', bk);
  xform(fp(boxG(0.04, hh, 0.06), face, u, y, dist), M, frame, 'plain', bk);
}

// Walls with a gable roof (ridge along the house's length), chimney and the plinth.
// Local origin is the centre of the house at ground level, +z is the front (towards the road).
function buildBody(bk, H, M) {
  const { w, d, wallH, roofH, wall, roof, tint, roofTint } = H;
  const ez = d / 2 + 0.5;
  const hx = w / 2 + 0.4;
  const yE = wallH;
  const yR = wallH + roofH;
  const yG = yE + roofH * (1 - (d / 2) / ez); // roof height at the front and back walls
  const bottom = H.bottom;
  xform(boxG(w, yG - bottom, d).translate(0, (yG + bottom) / 2, 0), M, tint, wall, bk);
  xform(polyG([[-hx, yE, ez], [hx, yE, ez], [hx, yR, 0], [-hx, yR, 0]], [0, ez, roofH]), M, roofTint, roof, bk);
  xform(polyG([[-hx, yE, -ez], [-hx, yR, 0], [hx, yR, 0], [hx, yE, -ez]], [0, ez, -roofH]), M, roofTint, roof, bk);
  for (const sx of [-1, 1]) {
    const gx = sx * (w / 2 + 0.03);
    xform(polyG([[gx, yG, -d / 2], [gx, yG, d / 2], [gx, yR, 0]], [sx, 0, 0]), M, tint, wall, bk);
  }
  if (H.chimney) {
    const zc = -ez * 0.5;
    const top = yE + roofH * (1 - Math.abs(zc) / ez) + 1.1;
    const base = yE + 0.2;
    xform(boxG(0.8, top - base, 0.8).translate(w * 0.25, (top + base) / 2, zc), M, 0xffffff, 'wall_brick', bk);
  }
}

function buildHouse(bk, H, rnd) {
  const { w, d } = H;
  const M = placement(H.cx, H.yg, H.cz, H.rot);
  buildBody(bk, H, M);
  const wy = H.wallH;
  // Front: door in the middle, two windows. Back: two windows. Sides: one window each.
  xform(fp(boxG(1.0, 2.1, 0.12), 'front', 0, 1.05, d / 2 + 0.04), M, H.doorTint, 'wood', bk);
  for (const u of [-w / 4, w / 4]) {
    windowAt(bk, M, 'front', u, 1.7, 1.0, 1.1, d / 2, H.frame);
    windowAt(bk, M, 'back', u, 1.7, 1.0, 1.1, d / 2, H.frame);
  }
  windowAt(bk, M, 'right', 0, 1.7, 1.0, 1.1, w / 2, H.frame);
  windowAt(bk, M, 'left', 0, 1.7, 1.0, 1.1, w / 2, H.frame);
  if (H.porch) {
    xform(fp(boxG(3.0, 0.12, 2.0), 'front', 0, 2.5, d / 2 + 1.0), M, 0x8a6a4a, 'plain', bk);
    for (const u of [-1.3, 1.3]) xform(fp(boxG(0.14, 2.5, 0.14), 'front', u, 1.25, d / 2 + 2.0), M, 0xf3eee4, 'plain', bk);
    xform(fp(boxG(1.4, 0.2, 0.6), 'front', 0, 0.1, d / 2 + 2.3), M, 0x9a9489, 'plain', bk);
  }
  // Front garden: low picket fence with a gap at the door, and two shrubs.
  if (H.fence) {
    const F = d / 2 + 2.3;
    const span = w / 2 + 1.6;
    const xs = [];
    for (let x = -span; x <= span + 0.01; x += 1.0) xs.push(x);
    const rel = (lx) => {
      const [wx, , wz] = toWorld(H, lx, 0, F);
      return groundY(wx, wz) - H.yg;
    };
    for (const x of xs) {
      if (Math.abs(x) < 0.9) continue;
      xform(boxG(0.09, 1.0, 0.09).translate(x, rel(x) + 0.5, F), M, 0xf3eee4, 'plain', bk);
    }
    for (let i = 0; i < xs.length - 1; i++) {
      const a = xs[i];
      const b = xs[i + 1];
      if (Math.abs(a) < 0.9 || Math.abs(b) < 0.9) continue;
      const mid = (a + b) / 2;
      for (const yy of [0.45, 0.85]) {
        xform(boxG(1.0, 0.07, 0.07).translate(mid, rel(mid) + yy, F), M, 0xf3eee4, 'plain', bk);
      }
    }
  }
  for (const sx of [-1, 1]) {
    const lx = sx * (w / 2 - 0.5);
    const lz = d / 2 + 1.0;
    xform(new THREE.IcosahedronGeometry(0.6, 1).toNonIndexed().translate(lx, 0.5, lz), M, pick(FOLIAGE, rnd()), 'foliage', bk);
  }
  for (let t = 0; t < H.trees; t++) {
    const side = t === 0 ? 1 : -1;
    const lx = side * (w / 2 + 1.8 + rnd() * 0.8);
    const lz = -d / 2 + 0.5 + rnd() * (d - 1);
    const r = 1.5 + rnd() * 0.6;
    xform(new THREE.CylinderGeometry(0.15, 0.2, 2.2, 6).toNonIndexed().translate(lx, 1.1, lz), M, 0x6b4a2b, 'plain', bk);
    xform(new THREE.IcosahedronGeometry(r, 1).toNonIndexed().translate(lx, 3.0, lz), M, pick(FOLIAGE, rnd()), 'foliage', bk);
    H.trunks.push(toWorld(H, lx, 0, lz));
  }
}

function buildShop(bk, H) {
  const { w, d } = H;
  const M = placement(H.cx, H.yg, H.cz, H.rot);
  buildBody(bk, H, M);
  xform(fp(boxG(1.0, 2.1, 0.12), 'front', -2.2, 1.05, d / 2 + 0.04), M, 0x8a6a4a, 'wood', bk);
  windowAt(bk, M, 'front', 1.0, 1.3, 3.0, 1.9, d / 2, 0x4a3b2a);
  // Awning over the shop window, sign board above it.
  xform(fp(boxG(w - 0.6, 0.06, 1.0), 'front', 0, 2.6, d / 2 + 0.5), M, H.awning, 'plain', bk);
}

function signTexture(text, bg, fg, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = `bold ${Math.round(h * 0.56)}px Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Shelter on the verge: open towards the road, glass at the back and sides, bench, sign pole and board.
function buildBusStop(bk, H, signMat, scene) {
  const M = placement(H.cx, H.yg, H.cz, H.rot);
  const metal = 0x5f7a86;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    xform(boxG(0.1, 2.4, 0.1).translate(sx * 1.2, 1.2, sz * 0.6), M, metal, 'plain', bk);
  }
  xform(boxG(2.9, 0.1, 1.7).translate(0, 2.45, 0), M, metal, 'plain', bk);
  xform(fp(new THREE.PlaneGeometry(2.4, 1.9).toNonIndexed(), 'back', 0, 1.25, 0.8 + 0.02), M, 0xffffff, 'glass', bk);
  xform(fp(new THREE.PlaneGeometry(1.5, 1.9).toNonIndexed(), 'left', 0, 1.25, 1.2 + 0.02), M, 0xffffff, 'glass', bk);
  xform(fp(new THREE.PlaneGeometry(1.5, 1.9).toNonIndexed(), 'right', 0, 1.25, 1.2 + 0.02), M, 0xffffff, 'glass', bk);
  xform(boxG(2.0, 0.08, 0.45).translate(0, 0.5, -0.2), M, 0x7a5a3a, 'plain', bk);
  for (const sx of [-0.85, 0.85]) xform(boxG(0.08, 0.5, 0.4).translate(sx, 0.25, -0.2), M, metal, 'plain', bk);
  xform(boxG(0.07, 2.6, 0.07).translate(1.45, 1.3, 0.55), M, metal, 'plain', bk);
  const [bx, by, bz] = toWorld(H, 1.45, 2.85, 0.6);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.06), signMat);
  board.position.set(bx, by, bz);
  board.rotation.y = H.rot;
  board.castShadow = true;
  scene.add(board);
}

// Ribbon of water along the river centre line, plus one bridge per road crossing.
function riverWater(scene) {
  const P = RIVER;
  const n = P.length;
  const L = [];
  const R = [];
  for (let j = 0; j < n; j++) {
    const a = P[Math.max(0, j - 1)];
    const b = P[Math.min(n - 1, j + 1)];
    let tx = b[0] - a[0];
    let tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    const px = -tz * RIVER_HALF;
    const pz = tx * RIVER_HALF;
    L.push([P[j][0] + px, P[j][1] + pz]);
    R.push([P[j][0] - px, P[j][1] - pz]);
  }
  const y = WATER_Y + 0.03;
  const pos = [];
  const nrm = [];
  const tri = (a, b, c) => {
    const A = [a[0], y, a[1]];
    let B = [b[0], y, b[1]];
    let C = [c[0], y, c[1]];
    if (cross(sub(B, A), sub(C, A))[1] < 0) [B, C] = [C, B];
    for (const q of [A, B, C]) {
      pos.push(q[0], q[1], q[2]);
      nrm.push(0, 1, 0);
    }
  };
  for (let j = 0; j < n - 1; j++) {
    tri(L[j], R[j], R[j + 1]);
    tri(L[j], R[j + 1], L[j + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    color: 0x245b74, roughness: 0.3, metalness: 0, transparent: true, opacity: 0.88, depthWrite: false,
  }));
  m.receiveShadow = true;
  scene.add(m);
}

// Road samples near the river form runs. Each run gets a deck, parapets and piers in the water.
function bridges(bk, obstacles) {
  const sx = SX;
  const sz = SZ;
  const sy = SY;
  const NS = sx.length;
  const hot = [];
  for (let i = 0; i < NS; i++) if (riverDist(sx[i], sz[i]) < 14) hot.push(i);
  const groups = [];
  for (const i of hot) {
    const g = groups[groups.length - 1];
    if (g && i === g[g.length - 1] + 1 && Math.hypot(sx[i] - sx[i - 1], sz[i] - sz[i - 1]) < 6) g.push(i);
    else groups.push([i]);
  }
  const spots = [];
  for (const g of groups) {
    if (g.length < 2) continue;
    // Only runs that actually pass over the water are bridges; roads that just run along a bank are not.
    let minD = 999;
    for (const j of g) minD = Math.min(minD, riverDist(sx[j], sz[j]));
    if (minD > RIVER_HALF + 1.5) continue;
    spots.push([sx[g[g.length >> 1]], sz[g[g.length >> 1]], Math.atan2(sx[g[g.length - 1]] - sx[g[0]], sz[g[g.length - 1]] - sz[g[0]])]);
    const a = Math.max(0, g[0] - 2);
    const b = Math.min(NS - 1, g[g.length - 1] + 2);
    const W = ROAD_HALF * 2 + 2.2;
    for (let j = a; j < b; j++) {
      const dx = sx[j + 1] - sx[j];
      const dz = sz[j + 1] - sz[j];
      const len = Math.hypot(dx, dz);
      if (len > 6 || len < 0.01) continue;
      const top = (sy[j] + sy[j + 1]) / 2 - 0.03;
      const M = placement((sx[j] + sx[j + 1]) / 2, top, (sz[j] + sz[j + 1]) / 2, Math.atan2(dx, dz));
      const deckC = 0xc9c4b8;
      xform(boxG(W, 0.6, len + 0.3).translate(0, -0.3, 0), M, deckC, 'plain', bk);
      for (const s of [-1, 1]) {
        xform(boxG(0.3, 0.7, len + 0.3).translate(s * (W / 2 - 0.15), 0.35, 0), M, deckC, 'plain', bk);
      }
    }
    for (let j = a; j <= b; j += 4) {
      if (riverDist(sx[j], sz[j]) > RIVER_HALF + 5) continue;
      const deckBottom = sy[j] - 0.03 - 0.6;
      const bed = WATER_Y - 2.2;
      const M = placement(sx[j], 0, sz[j], 0);
      xform(boxG(1.4, deckBottom - bed, 1.4).translate(0, (deckBottom + bed) / 2, 0), M, 0xb9b4a8, 'plain', bk);
    }
  }
  return spots;
}

function lamp(bk, x, y, z, rot, bkLamp) {
  void rot;
  const M = placement(x, y, z, 0);
  xform(new THREE.CylinderGeometry(0.07, 0.09, 5.0, 6).toNonIndexed().translate(0, 2.5, 0), M, 0x6d6d70, 'plain', bk);
  xform(boxG(0.45, 0.18, 0.4).translate(0, 5.05, 0), M, 0xffffff, bkLamp, bk);
}

export function buildDecor(scene, tex) {
  const rnd = mulberry(7731);
  const bk = {};
  for (const k of KEYS) bk[k] = [];
  const obstacles = [];
  const houses = [];

  // Materials: PBR walls, roofs and wood from the house texture set, plus flat colour materials.
  const mats = {};
  const pbr = (t, rough) => {
    for (const x of [t.color, t.normal, t.rough]) {
      if (x) { x.wrapS = THREE.RepeatWrapping; x.wrapT = THREE.RepeatWrapping; }
    }
    return {
      map: t.color, normalMap: t.normal, roughnessMap: t.rough, roughness: rough, metalness: 0, vertexColors: true, side: THREE.DoubleSide,
    };
  };
  mats.wall_plaster = new THREE.MeshStandardMaterial(pbr(tex.plaster_amb, 1));
  mats.wall_brick = new THREE.MeshStandardMaterial(pbr(tex.brick_amb, 1));
  mats.wall_beige = new THREE.MeshStandardMaterial(pbr(tex.wall_beige, 1));
  mats.roof_clay = new THREE.MeshStandardMaterial(pbr(tex.roof_tile_amb, 1));
  mats.roof_grey = new THREE.MeshStandardMaterial(pbr(tex.roof_grey, 1));
  mats.wood = new THREE.MeshStandardMaterial(pbr(tex.wood_blue, 1));
  mats.plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
  mats.glass = new THREE.MeshStandardMaterial({
    vertexColors: true, color: 0x9ccbe0, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide,
  });
  mats.foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  mats.lamp = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffd27a, emissiveIntensity: 0.9, roughness: 0.4 });

  // Village houses along the main loop, both sides, each set back behind its front garden.
  const placed = [];
  for (let k = -12; k <= 12; k++) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.25) continue;
      const i = ((k * 5 % MAIN_COUNT) + MAIN_COUNT) % MAIN_COUNT;
      const nx = -TZ[i];
      const nz = TX[i];
      const w = 6 + rnd() * 3;
      const d = 5 + rnd() * 2;
      const o = side * (ROAD_HALF + 8 + d / 2 + rnd() * 2);
      const cx = SX[i] + nx * o;
      const cz = SZ[i] + nz * o;
      if (riverDist(cx, cz) < 26) continue;
      if (Math.hypot(cx - LAKE.x, cz - LAKE.z) < LAKE.r + 50) continue;
      if (Math.hypot(cx - TOWN.x, cz - TOWN.z) < TOWN.ring + 60) continue;
      if (placed.some((p) => Math.hypot(p[0] - cx, p[1] - cz) < 13)) continue;
      const rot = Math.atan2(-side * nx, -side * nz);
      const probe = [[0, 0], [w / 2 + 1, d / 2 + 1], [-w / 2 - 1, d / 2 + 1], [w / 2 + 1, -d / 2 - 1], [-w / 2 - 1, -d / 2 - 1]];
      let ok = true;
      for (const [lx, lz] of probe) {
        const px = cx + lx * Math.cos(rot) + lz * Math.sin(rot);
        const pz = cz - lx * Math.sin(rot) + lz * Math.cos(rot);
        if (nearest(px, pz).d < ROAD_HALF + 2.5) { ok = false; break; }
      }
      if (!ok) continue;
      placed.push([cx, cz]);
      const wallKind = pick(['wall_plaster', 'wall_plaster', 'wall_brick', 'wall_beige'], rnd());
      const tints = wallKind === 'wall_brick' ? BRICK : wallKind === 'wall_beige' ? BEIGE : PLASTER;
      const yg = groundY(cx, cz);
      const H = {
        cx, cz, rot, yg, w, d,
        wallH: 3.2 + rnd() * 0.4,
        roofH: (d / 2 + 0.5) * (0.6 + rnd() * 0.12),
        wall: wallKind,
        tint: pick(tints, rnd()),
        roof: rnd() < 0.6 ? 'roof_clay' : 'roof_grey',
        roofTint: pick(ROOF_TINT, rnd()),
        doorTint: pick([0xffffff, 0xd8ecf2, 0xf2d6a8], rnd()),
        frame: pick(FRAME, rnd()),
        porch: rnd() < 0.5,
        chimney: rnd() < 0.6,
        fence: rnd() < 0.7,
        trees: 1 + Math.floor(rnd() * 2),
        trunks: [],
      };
      H.bottom = 0;
      const lows = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => {
        const [wx, , wz] = toWorld(H, sx * w / 2, 0, sz * d / 2);
        return groundY(wx, wz) - yg;
      });
      H.bottom = Math.min(...lows) - 0.4;
      buildHouse(bk, H, rnd);
      const door = toWorld(H, 0, 0, d / 2 + 0.8);
      houses.push({ x: cx, z: cz, rot, w, d, doorX: door[0], doorZ: door[2], kind: 'house' });
      obstacles.push({ box: true, x: cx, z: cz, rot, hx: w / 2 + 0.25, hz: d / 2 + 0.25 });
      for (const t of H.trunks) obstacles.push({ x: t[0], z: t[2], r: 0.35 });
    }
  }

  // Shops around the town ring, facing the road. Entrance side (west) is left open.
  const signMats = [];
  let shopIdx = 0;
  for (let k = 0; k < 8; k++) {
    const th = k * Math.PI / 4 + Math.PI / 8;
    if (Math.abs(((th - Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) < 0.5) continue;
    const R = TOWN.ring + ROAD_HALF + 3 + 3;
    const cx = TOWN.x + R * Math.cos(th);
    const cz = TOWN.z + R * Math.sin(th);
    const rot = Math.atan2(-Math.cos(th), -Math.sin(th));
    const [name, bg] = SHOPS[shopIdx % SHOPS.length];
    shopIdx++;
    const tint = pick([0xfff4e0, 0xf6e0c0, 0xe6f2ea, 0xf3e3f0], rnd());
    const H = {
      cx, cz, rot, yg: groundY(cx, cz), w: 7, d: 6, wallH: 3.8, roofH: 1.3, wall: 'wall_plaster', tint,
      roof: 'roof_grey', roofTint: 0xbfc5c8, awning: bg, trunks: [], bottom: 0,
    };
    const lows = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => {
      const [wx, , wz] = toWorld(H, sx * 3.5, 0, sz * 3);
      return groundY(wx, wz) - H.yg;
    });
    H.bottom = Math.min(...lows) - 0.4;
    buildShop(bk, H);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.7, 0.12), new THREE.MeshStandardMaterial({
      map: signTexture(name, bg, '#ffffff', 1024, 128), roughness: 0.5,
    }));
    const [px, py, pz] = toWorld(H, 0, 3.55, 3 + 0.1);
    sign.position.set(px, py, pz);
    sign.rotation.y = rot;
    sign.castShadow = true;
    scene.add(sign);
    signMats.push(sign);
    houses.push({ x: cx, z: cz, rot, w: 7, d: 6, doorX: cx, doorZ: cz, kind: 'shop' });
    obstacles.push({ box: true, x: cx, z: cz, rot, hx: 3.7, hz: 3.2 });
  }
  // Street lamps around the town ring between the shops, and along the village road.
  for (let k = 0; k < 8; k++) {
    const th = k * Math.PI / 4;
    if (Math.abs(((th - Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) < 0.5) continue;
    const R = TOWN.ring + ROAD_HALF + 1.6;
    const x = TOWN.x + R * Math.cos(th);
    const z = TOWN.z + R * Math.sin(th);
    lamp(bk, x, groundY(x, z), z, 0, 'lamp');
    obstacles.push({ x, z, r: 0.2 });
  }
  for (let k = -12; k <= 12; k++) {
    const i = ((k * 10 % MAIN_COUNT) + MAIN_COUNT) % MAIN_COUNT;
    const x = SX[i] - TZ[i] * (ROAD_HALF + 1.6);
    const z = SZ[i] + TX[i] * (ROAD_HALF + 1.6);
    if (riverDist(x, z) < 20) continue;
    lamp(bk, x, groundY(x, z), z, 0, 'lamp');
  }

  // Bus shelters on the verge at three points of the loop, away from the river.
  const busSpots = [];
  const busMat = new THREE.MeshStandardMaterial({ map: signTexture('BUS STOP', '#1f5fa8', '#ffffff', 512, 256), roughness: 0.5 });
  for (const f of [0.27, 0.58, 0.86]) {
    const i = Math.round(f * MAIN_COUNT) % MAIN_COUNT;
    const side = f < 0.5 ? 1 : -1;
    const nx = -TZ[i];
    const nz = TX[i];
    const cx = SX[i] + nx * side * (ROAD_HALF + 2.2);
    const cz = SZ[i] + nz * side * (ROAD_HALF + 2.2);
    if (riverDist(cx, cz) < 25) continue;
    const H = { cx, cz, rot: Math.atan2(-side * nx, -side * nz), yg: groundY(cx, cz) };
    H.trunks = [];
    buildBusStop(bk, H, busMat, scene);
    busSpots.push([cx, cz, H.rot]);
    obstacles.push({ box: true, x: cx, z: cz, rot: H.rot, hx: 1.5, hz: 0.9 });
  }

  // Trees and bushes in the open country next to the village road are left to the existing props.
  const bridgeSpots = bridges(bk, obstacles);
  riverWater(scene);

  // Merge each material into one mesh.
  for (const k of KEYS) {
    if (!bk[k].length) continue;
    const g = mergeGeometries(bk[k], false);
    const mesh = new THREE.Mesh(g, mats[k]);
    mesh.castShadow = k !== 'glass' && k !== 'lamp';
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  void signMats;
  return { houses, obstacles, bridges: bridgeSpots, busStops: busSpots };
}
