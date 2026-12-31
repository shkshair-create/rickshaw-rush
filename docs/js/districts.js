// Two city districts. "Neon Gali" is a narrow, rain-wet back street of neon signs and vending machines,
// inspired by the night lanes of a big Japanese city (invented names and original buildings only).
// "Avenue" is a wide American-style boulevard with yellow cabs, diners, street signs, hydrants, a cluster
// of skyscrapers and a bridge over the gorge. Everything is built once at boot from merged geometry,
// instanced meshes and small canvas textures. Each district is hidden when the car is far away.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REGIONS, GORGE, groundY, ROAD_HALF } from './track.js';
import { makeCarTemplate } from './traffic.js';

const TK = REGIONS.tokyo; // Neon Gali centre (the main street runs along z = TK.z)
const AV = REGIONS.avenue; // Avenue centre (the boulevard runs along z = AV.z)
const TILE = 4; // metres per window tile on building faces
const CULL_TK = 430; // the Neon Gali group is hidden beyond this distance from the player
const CULL_AV = 520;
const RAIN_R = 220; // rain only falls near Neon Gali
const RAIN_N = 420;
const RAIN_BOX = 40; // metres around the player where the rain falls
const RAIN_H = 26;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A sign with a dark board and bright lettering that glows (used with a basic, unlit material).
function signTex(text, glow, board = '#0b0b12') {
  return canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = board;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = glow;
    g.lineWidth = 8;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = glow;
    g.shadowColor = glow;
    g.shadowBlur = 22;
    g.font = 'bold 74px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
  });
}

// Facade textures: a grey tile with a window grid (multiplied by the building colour), and the lit windows.
function facadeTexs(seed) {
  const r = rng(seed);
  const cell = 64;
  const map = canvasTex(256, 256, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        const x = i * cell + 14;
        const y = j * cell + 12;
        // Glass: a blue-grey pane, lighter at the top, with a sheen and a pale frame round it
        const gr = g.createLinearGradient(0, y, 0, y + 42);
        gr.addColorStop(0, '#7f9fb3');
        gr.addColorStop(1, '#2f3f4c');
        g.fillStyle = gr;
        g.fillRect(x, y, 36, 42);
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.beginPath();
        g.moveTo(x + 4, y + 30);
        g.lineTo(x + 18, y + 4);
        g.lineTo(x + 24, y + 4);
        g.lineTo(x + 8, y + 34);
        g.closePath();
        g.fill();
        g.strokeStyle = '#d9dde1';
        g.lineWidth = 3;
        g.strokeRect(x + 1, y + 1, 34, 40);
        g.fillStyle = '#d9dde1';
        g.fillRect(x + 17, y, 2, 42); // mullion
      }
    }
  });
  const emissiveMap = canvasTex(256, 256, (g) => {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, 256, 256);
    const cols = ['#ffd9a0', '#9fe8ff', '#ff8fd0', '#fff2c8', '#c8b6ff'];
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        if (r() < 0.55) continue;
        g.fillStyle = pick(r, cols);
        g.fillRect(i * cell + 14, j * cell + 12, 36, 42);
      }
    }
  });
  for (const t of [map, emissiveMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  return { map, emissiveMap };
}

// A box in world space with its own colour. UVs are in metres so the window grid keeps its size.
function boxGeo(w, h, d, x, y, z, rotY, col) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv;
  const cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i);
    const py = p.getY(i);
    const pz = p.getZ(i);
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    let u;
    let v;
    if (ay > 0.5) {
      u = px;
      v = pz;
    } else if (ax >= az) {
      u = pz;
      v = py;
    } else {
      u = px;
      v = py;
    }
    uv.setXY(i, u / TILE, v / TILE);
    cols[i * 3] = col.r;
    cols[i * 3 + 1] = col.g;
    cols[i * 3 + 2] = col.b;
  }
  uv.needsUpdate = true;
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z));
  return g;
}

// A solid block standing on the ground under its footprint (foundation down to the lowest corner minus 1 m).
// rot turns the footprint about the y axis. Returns the box obstacle for the on-foot character.
function block(list, obst, x, z, w, d, rot, h, col) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hx = w / 2;
  const hz = d / 2;
  let gmin = Infinity;
  for (const [ox, oz] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]]) {
    gmin = Math.min(gmin, groundY(x + ox * c + oz * s, z - ox * s + oz * c));
  }
  const y0 = gmin - 1;
  const y1 = gmin + h;
  list.push(boxGeo(w, y1 - y0, d, x, (y0 + y1) / 2, z, rot, col));
  obst.push({ box: true, x, z, rot, hx, hz });
}

// Ground level for things that stand on a sidewalk slab (the slab top is the highest point under it plus 0.2 m).
function walkY(x, z) {
  return Math.max(groundY(x - 4, z), groundY(x, z), groundY(x + 4, z)) + 0.2;
}

// Long row of slabs along a street, one per 8 m, each sitting on the highest ground under it.
function slabRow(parent, mat, x0, x1, zc, width, skip) {
  const pts = [];
  for (let x = x0; x < x1; x += 8) {
    const xc = x + 4;
    if (skip && skip(xc)) continue;
    pts.push(xc);
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(8, 0.4, width), mat, pts.length);
  const m = new THREE.Matrix4();
  pts.forEach((xc, i) => {
    const y = Math.max(groundY(xc - 4, zc), groundY(xc, zc), groundY(xc + 4, zc)) + 0.02;
    m.makeTranslation(xc, y, zc);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  parent.add(mesh);
  return mesh;
}

// Instanced planes for signs: groups of [x, y, z, rotY] per texture.
function instancedPlanes(parent, geo, mats, groups) {
  groups.forEach((list, k) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mats[k], list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    list.forEach((e, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), e[3]);
      sc.set(e[4] || 1, e[5] || 1, 1);
      m.compose(new THREE.Vector3(e[0], e[1], e[2]), q, sc);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    parent.add(mesh);
  });
}

// ---------------------------------------------------------------- Neon Gali

const TK_SIGNS = [
  ['Sora Ramen', '#ff3b5c'],
  ['Hoshi Karaoke', '#ff7ad9'],
  ['Kuro Coffee', '#44e6ff'],
  ['Midori Arcade', '#7dff6a'],
  ['Tsuki Bar', '#ffd23f'],
  ['Nagi Sushi', '#ff6a3d'],
  ['Yume Hotel', '#8ab4ff'],
  ['Ichi Game', '#ff4fa3'],
];
const TK_COLS = ['#2c3446', '#3a2e3f', '#23313a', '#4a4036', '#2f3b33', '#40384a', '#5a4b43', '#273040'];
const VEND_COLS = ['#d6403a', '#2d6fb5', '#f2f2ea', '#3aa27a'];

function buildNeonGali(scene, obst, rand) {
  const g = new THREE.Group();
  const cy = (x, z) => groundY(x, z);
  const { map, emissiveMap } = facadeTexs(7001);
  const bMat = new THREE.MeshStandardMaterial({
    vertexColors: true, map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.55, metalness: 0.15,
  });
  const geos = [];
  const fronts = [];
  for (const s of [-1, 1]) {
    for (let row = 0; row < 2; row++) {
      let x = TK.x - 126;
      while (x < TK.x + 126) {
        const w = 6 + rand() * 6;
        const d = 8 + rand() * 4;
        const xc = x + w / 2;
        x += w + (rand() < 0.45 ? 4 : 0.6); // alleys of 4 m, or a tight gap
        const off = row === 0 ? 9 + d / 2 : 25 + d / 2; // row 0 faces the street, row 1 stands behind it
        const zc = TK.z + s * off;
        const dx = xc - TK.x;
        const dz = zc - TK.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 128 || dist < 16) continue;
        let h = row === 0 ? 10 + rand() * 18 : 14 + rand() * 20;
        if (dist < 60 && rand() < 0.6) h = 45 + rand() * 25; // the tall blocks near the centre
        const col = new THREE.Color(pick(rand, TK_COLS));
        const k = 0.8 + rand() * 0.45;
        col.multiplyScalar(k);
        block(geos, obst, xc, zc, w, d, 0, h, col);
        if (row === 0) fronts.push({ x: xc, z: TK.z + s * 9, s, w });
      }
    }
  }
  if (geos.length) {
    const merged = mergeGeometries(geos);
    const mesh = new THREE.Mesh(merged, bMat);
    g.add(mesh);
  }

  // Neon signs on the street fronts, one instanced mesh per sign.
  const signGeo = new THREE.PlaneGeometry(3.2, 1.0);
  const signMats = TK_SIGNS.map(([t, c]) => new THREE.MeshBasicMaterial({ map: signTex(t, c), toneMapped: false, side: THREE.DoubleSide }));
  const signLists = TK_SIGNS.map(() => []);
  for (const f of fronts) {
    if (rand() > 0.42) continue;
    const k = Math.floor(rand() * TK_SIGNS.length);
    const y = cy(f.x, f.z) + 4 + rand() * 3.5;
    const z = f.z - f.s * 0.14;
    signLists[k].push([f.x + (rand() - 0.5) * 1.5, y, z, f.s > 0 ? Math.PI : 0, 0.85 + rand() * 0.3, 0.9 + rand() * 0.2]);
  }
  instancedPlanes(g, signGeo, signMats, signLists);
  // Flicker: each sign's board brightness wobbles a little (updated per frame in tick).
  const flickers = signMats;

  // Vending machines on the pavement at the street edge, facing the street.
  const vendN = 16;
  const vendBody = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 1.8, 0.7), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 }), vendN);
  const vendPanel = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.72, 1.1), new THREE.MeshBasicMaterial({ toneMapped: false }), vendN);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  for (let i = 0; i < vendN; i++) {
    const s = rand() < 0.5 ? -1 : 1;
    const x = TK.x - 120 + rand() * 240;
    const z = TK.z + s * 6.2;
    const y = Math.max(cy(x - 1, z), cy(x, z), cy(x + 1, z)) + 0.2 + 0.9;
    const rotY = s > 0 ? Math.PI : 0; // panel faces the street
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
    vendBody.setMatrixAt(i, m);
    vendBody.setColorAt(i, col.set(pick(rand, VEND_COLS)));
    const fz = z - s * 0.36;
    m.compose(new THREE.Vector3(x, y + 0.1, fz), q, new THREE.Vector3(1, 1, 1));
    vendPanel.setMatrixAt(i, m);
    const lit = new THREE.Color(0.25 + rand() * 0.6, 0.5 + rand() * 0.5, 1.0).multiplyScalar(1.6);
    vendPanel.setColorAt(i, lit);
  }
  vendBody.instanceMatrix.needsUpdate = true;
  vendPanel.instanceMatrix.needsUpdate = true;
  vendBody.instanceColor.needsUpdate = true;
  vendPanel.instanceColor.needsUpdate = true;
  g.add(vendBody, vendPanel);

  // Lamp posts along both pavements, with warm heads.
  const lampN = 2 * 12;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.08, 6.5, 6), new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.6 }), lampN);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.16, 0.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.4, 0.8), toneMapped: false }), lampN);
  let li = 0;
  for (const s of [-1, 1]) {
    for (let k = 0; k < 12; k++) {
      const x = TK.x - 121 + k * 22;
      const z = TK.z + s * 7.8;
      const y = walkY(x, z);
      m.makeTranslation(x, y + 3.25, z);
      poles.setMatrixAt(li, m);
      m.makeTranslation(x, y + 6.5, z - s * 0.2);
      heads.setMatrixAt(li, m);
      li++;
    }
  }
  poles.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  g.add(poles, heads);

  // Pavements on both sides of the street (the sidewalk slabs).
  const pave = new THREE.MeshStandardMaterial({ color: 0x3a3d46, roughness: 0.35, metalness: 0.05 });
  slabRow(g, pave, TK.x - 126, TK.x + 126, TK.z - 6.2, 5.4, (x) => Math.hypot(x - TK.x, 6.2) > 125);
  slabRow(g, pave, TK.x - 126, TK.x + 126, TK.z + 6.2, 5.4, (x) => Math.hypot(x - TK.x, 6.2) > 125);

  // Zebra crossing across the street, just west of the centre.
  const zebraN = 8;
  const zebra = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.04, 6.6), new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.7 }), zebraN);
  for (let i = 0; i < zebraN; i++) {
    const x = TK.x - 50 + i * 2.6;
    m.makeTranslation(x, cy(x, TK.z) + 0.16, TK.z);
    zebra.setMatrixAt(i, m);
  }
  zebra.instanceMatrix.needsUpdate = true;
  g.add(zebra);

  // Wet patches on the street that catch the neon.
  const puddleN = 9;
  const puddles = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 16),
    new THREE.MeshStandardMaterial({ color: 0x15203a, roughness: 0.06, metalness: 0.7, transparent: true, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }),
    puddleN
  );
  for (let i = 0; i < puddleN; i++) {
    const x = TK.x - 110 + rand() * 220;
    const z = TK.z + (rand() - 0.5) * 4.4;
    const r = 1.6 + rand() * 2.2;
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    m.compose(new THREE.Vector3(x, cy(x, z) + 0.13, z), q, new THREE.Vector3(r, r * (0.6 + rand() * 0.4), 1));
    puddles.setMatrixAt(i, m);
  }
  puddles.instanceMatrix.needsUpdate = true;
  g.add(puddles);

  // Rain: thin streaks around the player, animated in tick.
  const rainPos = new Float32Array(RAIN_N * 6);
  const drops = [];
  for (let i = 0; i < RAIN_N; i++) {
    drops.push({ x: (rand() - 0.5) * RAIN_BOX * 2, y: rand() * RAIN_H, z: (rand() - 0.5) * RAIN_BOX * 2, v: 16 + rand() * 8 });
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xa8d8ff, transparent: true, opacity: 0.32, depthWrite: false }));
  rain.frustumCulled = false;
  g.add(rain);

  // The spot marker sits on the street centre, so keep a little light there (a warm glow pool).
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xff7a5a, transparent: true, opacity: 0.12, depthWrite: false });
  const glow = new THREE.Mesh(new THREE.CircleGeometry(16, 32), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(TK.x, cy(TK.x, TK.z) + 0.2, TK.z);
  g.add(glow);

  const rainTick = (t, dt, px, pz) => {
    const base = cy(px, pz);
    rain.visible = Math.hypot(px - TK.x, pz - TK.z) < RAIN_R;
    if (!rain.visible) return;
    const wind = 1.4;
    for (let i = 0; i < RAIN_N; i++) {
      const d = drops[i];
      d.y -= d.v * dt;
      if (d.y < 0) d.y += RAIN_H;
      const x = px + d.x;
      const z = pz + d.z;
      const y = base + d.y;
      rainPos[i * 6] = x + wind * 0.1;
      rainPos[i * 6 + 1] = y + 1.1;
      rainPos[i * 6 + 2] = z;
      rainPos[i * 6 + 3] = x;
      rainPos[i * 6 + 4] = y;
      rainPos[i * 6 + 5] = z;
    }
    rainGeo.attributes.position.needsUpdate = true;
  };
  const flickerTick = (t) => {
    flickers.forEach((mat, i) => {
      const on = Math.sin(t * 2.3 + i * 1.7) > -0.92 ? 1 : 0.35;
      mat.color.setScalar(on * (0.9 + 0.1 * Math.sin(t * 5 + i)));
    });
  };
  return { group: g, rainTick, flickerTick };
}

// ---------------------------------------------------------------- Avenue

const AV_SIGNS = [
  ['Diner', '#ff5a4a'],
  ['Open 24 Hours', '#ffe04a'],
  ['Burger Stop', '#ff9b3d'],
  ['Route Cafe', '#6affd0'],
];
const DINER_COLS = [0xe9dfc8, 0xd9d2c0, 0xf0e6d2];
const TOWER_COLS = [0x5d6e80, 0x6f7c8c, 0x4e5a6b, 0x7a8796, 0x3f4d5e];

function buildAvenue(scene, obst, rand, cabTemplate) {
  const g = new THREE.Group();
  const cy = (x, z) => groundY(x, z);
  const zS = AV.z + (ROAD_HALF + 10.5); // south row starts here, facing the road
  const { map, emissiveMap } = facadeTexs(7002);
  const bMat = new THREE.MeshStandardMaterial({
    vertexColors: true, map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.5, metalness: 0.2,
  });
  const geos = [];
  const bObs = [];

  // Four diners: a cream box with a red roof band and a glass front, facing the boulevard.
  const dinerSpots = [
    { x: -950, z: AV.z - 14, s: -1, sign: 0 },
    { x: -872, z: AV.z + 14, s: 1, sign: 1 },
    { x: -640, z: AV.z - 14, s: -1, sign: 2 },
    { x: -598, z: AV.z + 14, s: 1, sign: 3 },
  ];
  const dinerSigns = dinerSpots.map(() => []);
  for (const d of dinerSpots) {
    const body = new THREE.Color(pick(rand, DINER_COLS));
    block(geos, bObs, d.x, d.z, 12, 7, 0, 5.2, body);
    geos.push(boxGeo(12.4, 0.5, 7.4, d.x, cy(d.x, d.z) + 5.45, d.z, 0, new THREE.Color(0xc2382e)));
    geos.push(boxGeo(9.2, 2.3, 0.14, d.x, cy(d.x, d.z) + 1.9, d.z - d.s * 3.55, 0, new THREE.Color(0x9fd6ee)));
    dinerSigns[d.sign] = [d.x, cy(d.x, d.z) + 4.3, d.z - d.s * 3.62, d.s > 0 ? Math.PI : 0];
    bObs.push({ box: true, x: d.x, z: d.z, rot: 0, hx: 6.2, hz: 3.6 });
  }

  // A cluster of skyscrapers on the south side, clear of the gorge.
  const towers = [];
  const tr = rng(4417);
  let guard = 0;
  while (towers.length < 6 && guard++ < 200) {
    const x = -905 + tr() * 96;
    const z = zS + 26 + tr() * 70;
    if (towers.some((t) => Math.hypot(t.x - x, t.z - z) < 30)) continue;
    towers.push({ x, z, w: 14 + tr() * 8, d: 14 + tr() * 8, h: 60 + tr() * 80 });
  }
  const lightPos = [];
  for (const t of towers) {
    const col = new THREE.Color(pick(tr, TOWER_COLS));
    block(geos, bObs, t.x, t.z, t.w, t.d, 0, t.h, col);
    lightPos.push([t.x, cy(t.x, t.z) + t.h + 0.5, t.z]);
  }

  // Bridge over the gorge: four pylons (two on each side of the deck), cables and rails.
  const towerTop = 0.5 + 22; // deck top is about 0.5 m, towers rise 22 m above it
  for (const dx of [-24, 24]) {
    for (const side of [-1, 1]) {
      const x = GORGE.x + dx;
      const z = AV.z + side * 6.5;
      let gmin = Infinity;
      for (const [ox, oz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) gmin = Math.min(gmin, groundY(x + ox, z + oz));
      const y0 = gmin - 1;
      geos.push(boxGeo(1.6, towerTop - y0, 1.6, x, (y0 + towerTop) / 2, z, 0, new THREE.Color(0x6e7680)));
      bObs.push({ box: true, x, z, rot: 0, hx: 0.8, hz: 0.8 });
    }
  }
  const bridgeRailMat = new THREE.MeshStandardMaterial({ color: 0x8c949e, roughness: 0.5, metalness: 0.4 });
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(32, 0.9, 0.12), bridgeRailMat, 2);
  const m = new THREE.Matrix4();
  [-1, 1].forEach((side, i) => {
    m.makeTranslation(GORGE.x, groundY(GORGE.x, AV.z) + 0.45, AV.z + side * 4.1);
    rails.setMatrixAt(i, m);
  });
  rails.instanceMatrix.needsUpdate = true;
  g.add(rails);
  const cablePts = [];
  for (const side of [-1, 1]) {
    for (let x = GORGE.x - 46; x <= GORGE.x + 46; x += 4) {
      const tx = x < GORGE.x ? GORGE.x - 24 : GORGE.x + 24;
      const tz = AV.z + side * 6.5;
      const dz = AV.z + side * 3.5;
      cablePts.push(tx, towerTop, tz, x, groundY(x, dz) + 0.4, dz);
    }
  }
  const cableGeo = new THREE.BufferGeometry();
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cablePts, 3));
  g.add(new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: 0x20262e })));

  if (geos.length) g.add(new THREE.Mesh(mergeGeometries(geos), bMat));

  // Sidewalks on both sides of the boulevard (none over the gorge).
  const pave = new THREE.MeshStandardMaterial({ color: 0xbdb7a8, roughness: 0.8 });
  const skipGorge = (x) => Math.abs(x - GORGE.x) < 18;
  slabRow(g, pave, AV.x - 230, AV.x + 230, AV.z - (ROAD_HALF + 3.6), 6.4, skipGorge);
  slabRow(g, pave, AV.x - 230, AV.x + 230, AV.z + (ROAD_HALF + 3.6), 6.4, skipGorge);

  // Signs on the diners (neon boards facing the road), one instanced mesh per sign.
  const dsGeo = new THREE.PlaneGeometry(3.2, 1.0);
  const dsMats = AV_SIGNS.map(([t, c]) => new THREE.MeshBasicMaterial({ map: signTex(t, c, '#16110d'), toneMapped: false, side: THREE.DoubleSide }));
  const dsLists = AV_SIGNS.map(() => []);
  dinerSpots.forEach((d) => {
    const e = dinerSigns[d.sign];
    dsLists[d.sign].push(e);
  });
  instancedPlanes(g, dsGeo, dsMats, dsLists);

  // Yellow cabs, parked along the kerb on both sides (the existing taxi model).
  const cabSpots = [[-996, -1], [-930, 1], [-690, -1], [-655, 1], [-560, -1]];
  for (const [x, s] of cabSpots) {
    const cab = cabTemplate.clone(true);
    const z = AV.z + s * (ROAD_HALF + 1.0);
    cab.position.set(x, cy(x, z), z);
    cab.rotation.y = Math.PI / 2 + (s > 0 ? Math.PI : 0);
    g.add(cab);
    obst.push({ box: true, x, z, rot: 0, hx: 2.2, hz: 0.95 });
  }

  // Street-sign poles with green plates, fire hydrants and tall lamps along the sidewalks.
  const poleN = 10;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6), new THREE.MeshStandardMaterial({ color: 0x8e96a0, metalness: 0.5, roughness: 0.4 }), poleN);
  const plateTexs = [
    canvasTex(256, 96, (c, w, h) => {
      c.fillStyle = '#1e6b3f';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#f4f4ef';
      c.font = 'bold 44px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('GRAND AVE', w / 2, h / 2 + 2);
    }),
    canvasTex(256, 96, (c, w, h) => {
      c.fillStyle = '#1e6b3f';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#f4f4ef';
      c.font = 'bold 44px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('FOURTH ST', w / 2, h / 2 + 2);
    }),
  ];
  const plateMats = plateTexs.map((t) => new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide, toneMapped: false }));
  const plateLists = [[], []];
  const hydN = 14;
  const hyd = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.2, 0.75, 8), new THREE.MeshStandardMaterial({ color: 0xc8342a, roughness: 0.5 }), hydN);
  const lampN = 30;
  const lampPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.1, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.5 }), lampN);
  const lampHeads = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 0.2, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.6, 1.2), toneMapped: false }), lampN);
  let pi = 0;
  let hi = 0;
  let li = 0;
  for (const s of [-1, 1]) {
    for (let x = AV.x - 214; x < AV.x + 214; x += 96) {
      if (skipGorge(x)) continue;
      const z = AV.z + s * 9.6;
      const y = walkY(x, z);
      if (pi < poleN) {
        m.makeTranslation(x, y + 1.7, z);
        poles.setMatrixAt(pi, m);
        const plate = Math.floor(rand() * 2);
        plateLists[plate].push([x, y + 3.0, z, s > 0 ? Math.PI : 0]);
        pi++;
      }
    }
    for (let x = AV.x - 210; x < AV.x + 214; x += 40) {
      if (skipGorge(x) || hi >= hydN) continue;
      const z = AV.z + s * 9.2;
      m.makeTranslation(x + 3, walkY(x + 3, z) + 0.37, z);
      hyd.setMatrixAt(hi++, m);
    }
    for (let x = AV.x - 214; x < AV.x + 214; x += 24) {
      if (skipGorge(x) || li >= lampN) continue;
      const z = AV.z + s * 9.6;
      const y = walkY(x, z);
      m.makeTranslation(x, y + 4, z);
      lampPoles.setMatrixAt(li, m);
      m.makeTranslation(x, y + 8, z - s * 0.2);
      lampHeads.setMatrixAt(li, m);
      li++;
    }
  }
  poles.count = pi;
  hyd.count = hi;
  lampPoles.count = li;
  lampHeads.count = li;
  for (const mesh of [poles, hyd, lampPoles, lampHeads]) mesh.instanceMatrix.needsUpdate = true;
  g.add(poles, hyd, lampPoles, lampHeads);
  instancedPlanes(g, new THREE.PlaneGeometry(1.4, 0.45), plateMats, plateLists);

  // Red lights on the top of the towers.
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.2, 0.15), toneMapped: false }), lightPos.length);
  lightPos.forEach((p, i) => {
    m.makeTranslation(p[0], p[1], p[2]);
    lights.setMatrixAt(i, m);
  });
  lights.instanceMatrix.needsUpdate = true;
  g.add(lights);

  return { group: g, bObs };
}

// Builds both districts. cabs come from the traffic car models (trafficGLTFs.taxi).
export function buildDistricts(scene, { trafficGLTFs }) {
  const root = new THREE.Group();
  scene.add(root);
  const obstacles = [];
  const rand = rng(20261231);
  const tokyo = buildNeonGali(root, obstacles, rand);
  const cabTemplate = makeCarTemplate(trafficGLTFs.taxi);
  const avenue = buildAvenue(root, obstacles, rand, cabTemplate);
  for (const o of avenue.bObs) obstacles.push(o);
  tokyo.group.visible = true;
  avenue.group.visible = true;
  root.add(tokyo.group, avenue.group);

  const tick = (t, dt, px, pz) => {
    const dT = Math.hypot(px - TK.x, pz - TK.z);
    const dA = Math.hypot(px - AV.x, pz - AV.z);
    tokyo.group.visible = dT < CULL_TK;
    avenue.group.visible = dA < CULL_AV;
    if (tokyo.group.visible) {
      tokyo.flickerTick(t);
      tokyo.rainTick(t, dt, px, pz);
    }
  };
  return { group: root, obstacles, tick, zones: { tokyo: TK, avenue: AV } };
}
