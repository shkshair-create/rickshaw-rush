// Scene content: terrain, road, villages, props (instanced, chunked), coins, boost pads, checkpoints, dust.
import * as THREE from 'three';
import { N, L, sx, sy, sz, tx, tz, sd, nearest, groundY, at, indexAt, ROAD_HALF } from './track.js';

export const STOP_FRACS = [0.05, 0.22, 0.42, 0.58, 0.76, 0.9];
export const CHECK_COUNT = 8;
const PAD_COUNT = 14;
const CHUNK = 160;
const TREE_LIMIT = 1500;
const BUSH_LIMIT = 500;
const ROCK_LIMIT = 260;
const GRASS_LIMIT = 1100;

function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Teal leaf/grass materials from the Kenney nature pack, replaced with plain greens.
const NATURE_GREENS = { leafsGreen: 0x4f9e3a, leafsDark: 0x2f7a35, grass: 0x5fa23c };

// Pulls every mesh out of a glTF scene, baked to the model root.
function partsOf(gltf) {
  const out = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o.isMesh) {
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      let mat = o.material;
      // The Kenney nature models ship fully metallic (metalness 1), which reads as cyan/teal
      // under the HDRI. Make them matte and push the leaf colour toward a true green.
      if (mat && mat.isMeshStandardMaterial) {
        mat = mat.clone();
        mat.metalness = 0;
        mat.roughness = 0.9;
        const green = NATURE_GREENS[mat.name];
        if (green !== undefined) mat.color.set(green);
      }
      out.push({ geo: g, mat });
    }
  });
  return out;
}

function makeTex(src, repeat) {
  const t = src;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

function ribbonGeometry(offset, halfW, yAdd, uvScale = 1 / 12) {
  // Ribbon along the loop, lateral offset from the centre line (positive = left of travel).
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const k = i % N;
    const nx = -tz[k];
    const nz = tx[k];
    // The last vertex closes the loop: use the full length, not 0, so the texture does not
    // run backwards across the closing quad (that quad sits under the start point).
    const s = (i === N ? L : sd[k]) * uvScale;
    const a = offset - halfW;
    const b = offset + halfW;
    const ax = sx[k] + nx * a;
    const az = sz[k] + nz * a;
    const bx = sx[k] + nx * b;
    const bz = sz[k] + nz * b;
    pos.push(ax, groundYRoad(k) + yAdd, az, bx, groundYRoad(k) + yAdd, bz);
    uv.push(0, s, 1, s);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function groundYRoad(k) {
  return sy[k];
}

export function buildWorld(scene, assets) {
  const world = {
    stops: [],
    checks: [],
    pads: [],
    coins: [],
    coinMesh: null,
    chunks: [],
    collidables: new Map(),
    dust: null,
  };
  const { tex, models } = assets;
  const rand = rng32(20261230);

  // ---- Terrain ----
  const SIZE = 1040;
  const SEG = 260;
  const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const tp = tg.attributes.position;
  for (let v = 0; v < tp.count; v++) {
    tp.setY(v, groundY(tp.getX(v), tp.getZ(v)));
  }
  tg.computeVertexNormals();
  const grassMat = new THREE.MeshStandardMaterial({
    map: makeTex(tex.grass.map, 190),
    normalMap: makeTex(tex.grass.normal, 190),
    roughness: 1,
    color: new THREE.Color(0.95, 1.0, 0.9),
  });
  const terrain = new THREE.Mesh(tg, grassMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // ---- Road ----
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: makeTex(tex.asphalt.map, 1),
    normalMap: makeTex(tex.asphalt.normal, 1),
    roughnessMap: makeTex(tex.asphalt.rough, 1),
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const road = new THREE.Mesh(ribbonGeometry(0, ROAD_HALF, 0.12), asphaltMat);
  road.receiveShadow = true;
  scene.add(road);

  const lineMat = new THREE.MeshStandardMaterial({ color: 0xefe7d4, roughness: 0.7, side: THREE.DoubleSide });
  const edgeL = new THREE.Mesh(ribbonGeometry(ROAD_HALF - 0.45, 0.18, 0.15), lineMat);
  const edgeR = new THREE.Mesh(ribbonGeometry(-(ROAD_HALF - 0.45), 0.18, 0.15), lineMat);
  scene.add(edgeL, edgeR);

  const mudMat = new THREE.MeshStandardMaterial({
    map: makeTex(tex.mud.map, 1),
    normalMap: makeTex(tex.mud.normal, 1),
    roughnessMap: makeTex(tex.mud.rough, 1),
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const shoulderL = new THREE.Mesh(ribbonGeometry(ROAD_HALF + 1.4, 1.4, 0.12, 1 / 6), mudMat);
  const shoulderR = new THREE.Mesh(ribbonGeometry(-(ROAD_HALF + 1.4), 1.4, 0.12, 1 / 6), mudMat);
  scene.add(shoulderL, shoulderR);
  // Shoulder strips follow the ground height, not the road, so rebuild their Y per vertex.
  for (const m of [shoulderL, shoulderR]) {
    const p = m.geometry.attributes.position;
    for (let v = 0; v < p.count; v++) p.setY(v, groundY(p.getX(v), p.getZ(v)) + 0.1);
    p.needsUpdate = true;
    m.geometry.computeVertexNormals();
  }

  // ---- Villages at stops (pickup on even stops, drop on odd) ----
  const houseColors = [0xf2e3c6, 0xe8b07a, 0xc8dbe0, 0xf0d27a, 0xd98c6b, 0xbfd7a8];
  const houseGeo = new THREE.BoxGeometry(4.6, 3.2, 4.2);
  houseGeo.translate(0, 1.6, 0);
  const roofGeo = new THREE.ConeGeometry(3.8, 2.2, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.translate(0, 4.2, 0);
  const houseMat = new THREE.MeshStandardMaterial({ roughness: 0.85, color: 0xffffff });
  const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.6, color: 0x9a4a32 });
  const houseItems = [];
  const stopCenters = [];
  STOP_FRACS.forEach((frac, k) => {
    const idx = indexAt(frac);
    const p = at(idx);
    const side = k % 2 === 0 ? -1 : 1;
    const nx = -p.tz;
    const nz = p.tx;
    const cx = p.x + nx * side * (ROAD_HALF + 14);
    const cz = p.z + nz * side * (ROAD_HALF + 14);
    const type = k % 2 === 0 ? 'pickup' : 'drop';
    const stop = { k, type, idx, x: p.x, y: p.y, z: p.z, cx, cz, beam: null, ring: null, disc: null, heading: p.heading };
    world.stops.push(stop);
    stopCenters.push({ x: cx, z: cz });
    // Mud yard next to the road
    const disc = new THREE.Mesh(new THREE.CircleGeometry(12, 32), mudMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(cx, groundY(cx, cz) + 0.12, cz);
    disc.receiveShadow = true;
    scene.add(disc);
    stop.disc = disc;
    for (let j = 0; j < 4; j++) {
      const off = (j - 1.5) * 7.2;
      const hx = cx + p.tx * off + nx * side * (rand() * 2 - 1) * 1.5;
      const hz = cz + p.tz * off + nz * side * (rand() * 2 - 1) * 1.5;
      if (Math.hypot(hx - cx, hz - cz) > 20) continue;
      houseItems.push({ x: hx, z: hz, y: groundY(hx, hz) - 0.05, rot: p.heading + (rand() - 0.5) * 0.4, color: houseColors[(k * 4 + j) % houseColors.length], scale: 0.9 + rand() * 0.25 });
    }
    // Pickup/drop beacon on the road
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 60, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: type === 'pickup' ? 0x7dff9a : 0xffa24a,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    beam.position.set(p.x, p.y + 30, p.z);
    scene.add(beam);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(9, 10.2, 64),
      new THREE.MeshBasicMaterial({ color: type === 'pickup' ? 0x7dff9a : 0xffa24a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, p.y + 0.25, p.z);
    scene.add(ring);
    stop.beam = beam;
    stop.ring = ring;
  });

  if (houseItems.length) {
    const hMesh = new THREE.InstancedMesh(houseGeo, houseMat, houseItems.length);
    const rMesh = new THREE.InstancedMesh(roofGeo, roofMat, houseItems.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    houseItems.forEach((h, i) => {
      q.setFromEuler(new THREE.Euler(0, h.rot, 0));
      s.set(h.scale, h.scale, h.scale);
      m4.compose(new THREE.Vector3(h.x, h.y, h.z), q, s);
      hMesh.setMatrixAt(i, m4);
      rMesh.setMatrixAt(i, m4);
      c.setHex(h.color);
      hMesh.setColorAt(i, c);
    });
    hMesh.castShadow = true;
    hMesh.receiveShadow = true;
    rMesh.castShadow = true;
    scene.add(hMesh, rMesh);
    world.houseMeshes = [hMesh, rMesh];
  }

  // ---- Checkpoints (timed gates) ----
  for (let k = 0; k < CHECK_COUNT; k++) {
    const idx = indexAt((k + 0.5) / CHECK_COUNT);
    const p = at(idx);
    const g = new THREE.Group();
    const postGeo = new THREE.BoxGeometry(0.5, 6.5, 0.5);
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x3ad6ff, emissive: 0x1a7fa0, emissiveIntensity: 0.8, roughness: 0.4 });
    const postL = new THREE.Mesh(postGeo, gateMat);
    const postR = new THREE.Mesh(postGeo, gateMat);
    postL.position.set(ROAD_HALF + 0.4, 3.25, 0);
    postR.position.set(-ROAD_HALF - 0.4, 3.25, 0);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * ROAD_HALF + 1.3, 0.5, 0.5), gateMat);
    bar.position.set(0, 6.4, 0);
    g.add(postL, postR, bar);
    g.position.set(p.x, p.y, p.z);
    // Local X is across the road, so the bar spans the lane.
    g.rotation.y = p.heading;
    g.children.forEach((c) => {
      c.castShadow = true;
    });
    scene.add(g);
    world.checks.push({ i: idx, x: p.x, z: p.z, group: g, passed: false });
  }

  // ---- Boost pads ----
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 256;
  const cx2 = cv.getContext('2d');
  cx2.clearRect(0, 0, 128, 256);
  for (let j = 0; j < 3; j++) {
    cx2.fillStyle = 'rgba(255,190,80,' + (0.45 + j * 0.2) + ')';
    cx2.beginPath();
    const y0 = 40 + j * 70;
    cx2.moveTo(10, y0 + 40);
    cx2.lineTo(64, y0);
    cx2.lineTo(118, y0 + 40);
    cx2.lineTo(118, y0 + 64);
    cx2.lineTo(64, y0 + 24);
    cx2.lineTo(10, y0 + 64);
    cx2.closePath();
    cx2.fill();
  }
  const padTex = new THREE.CanvasTexture(cv);
  padTex.colorSpace = THREE.SRGBColorSpace;
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, transparent: true, depthWrite: false, color: new THREE.Color(1.5, 1.2, 1.0) });
  const padGeo = new THREE.PlaneGeometry(4.2, 7);
  padGeo.rotateX(-Math.PI / 2);
  for (let k = 0; k < PAD_COUNT; k++) {
    const idx = indexAt((k + 0.37) / PAD_COUNT);
    const p = at(idx);
    const g = new THREE.Group();
    const m = new THREE.Mesh(padGeo, padMat);
    m.position.y = 0.16;
    g.add(m);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.heading;
    scene.add(g);
    world.pads.push({ i: idx, x: p.x, z: p.z, group: g, cool: 0 });
  }

  // ---- Coins ----
  const coinGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.12, 20);
  coinGeo.rotateX(Math.PI / 2);
  const coinMat = new THREE.MeshStandardMaterial({ color: 0xffcc33, metalness: 1, roughness: 0.25, emissive: 0x7a4a00, emissiveIntensity: 0.5 });
  const coinPositions = [];
  for (let i = 0; i < N; i += 9) {
    if (rand() < 0.12) continue;
    const lat = (rand() - 0.5) * 4.2;
    const nx = -tz[i];
    const nz = tx[i];
    const x = sx[i] + nx * lat;
    const z = sz[i] + nz * lat;
    coinPositions.push({ x, y: sy[i] + 1.1, z, taken: false, ph: rand() * 6 });
  }
  const coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, coinPositions.length);
  coinMesh.castShadow = false;
  scene.add(coinMesh);
  world.coins = coinPositions;
  world.coinMesh = coinMesh;

  // ---- Props: scatter, chunk, instance ----
  const kinds = {
    tree: { names: ['tree_default', 'tree_oak', 'tree_pineRoundA', 'tree_pineTallA', 'tree_fat', 'tree_pineSmallA'], scale: [2.0, 3.0], limit: TREE_LIMIT, layer: 'main', dy: 0.0, rad: 1.3 },
    bush: { names: ['plant_bushLarge'], scale: [1.1, 1.5], limit: BUSH_LIMIT, layer: 'main', dy: 0, rad: 0 },
    rock: { names: ['rock_largeA', 'rock_tallA'], scale: [0.7, 1.6], limit: ROCK_LIMIT, layer: 'main', dy: -0.2, rad: 1.2 },
    grass: { names: ['grass_leafsLarge'], scale: [1.2, 1.8], limit: GRASS_LIMIT, layer: 'grass', dy: 0, rad: 0 },
  };
  const counts = { tree: 0, bush: 0, rock: 0, grass: 0 };
  const placed = {};
  for (const k in kinds) placed[k] = [];
  let tries = 0;
  while (tries < 26000) {
    tries++;
    const x = (rand() * 2 - 1) * 500;
    const z = (rand() * 2 - 1) * 500;
    const n = nearest(x, z);
    if (n.d < 13) continue;
    let nearStop = false;
    for (const c of stopCenters) {
      if (Math.hypot(c.x - x, c.z - z) < 24) {
        nearStop = true;
        break;
      }
    }
    if (nearStop) continue;
    const r = rand();
    let kind = null;
    if (r < 0.42) kind = 'tree';
    else if (r < 0.52) kind = 'bush';
    else if (r < 0.6) kind = 'rock';
    else kind = 'grass';
    if (counts[kind] >= kinds[kind].limit) continue;
    counts[kind]++;
    const [smin, smax] = kinds[kind].scale;
    const s = smin + rand() * (smax - smin);
    const y = groundY(x, z) + kinds[kind].dy;
    const name = kinds[kind].names[Math.floor(rand() * kinds[kind].names.length)];
    placed[kind].push({ x, y, z, s, rot: rand() * Math.PI * 2, name });
    if (kinds[kind].rad > 0) world.collidables.set(world.collidables.size, { x, z, r: kinds[kind].rad * s * 0.45 });
  }
  // Collision grid for trees and rocks
  world.collideGrid = new Map();
  for (const [key, c] of world.collidables) {
    const gk = Math.floor(c.x / 20) + ',' + Math.floor(c.z / 20);
    if (!world.collideGrid.has(gk)) world.collideGrid.set(gk, []);
    world.collideGrid.get(gk).push(c);
  }

  // Build chunked instanced meshes
  const chunkMap = new Map();
  const cache = {};
  const getPartsOf = (name) => {
    if (!cache[name]) cache[name] = partsOf(models.nature[name]);
    return cache[name];
  };
  for (const kind in placed) {
    for (const it of placed[kind]) {
      const ck = Math.floor(it.x / CHUNK) + ',' + Math.floor(it.z / CHUNK);
      if (!chunkMap.has(ck)) chunkMap.set(ck, { cx: Math.floor(it.x / CHUNK), cz: Math.floor(it.z / CHUNK), main: [], grass: [] });
      const ch = chunkMap.get(ck);
      const layer = kinds[kind].layer === 'grass' ? ch.grass : ch.main;
      layer.push({ kind, ...it });
    }
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pv = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const ch of chunkMap.values()) {
    for (const layerName of ['main', 'grass']) {
      const items = ch[layerName];
      if (!items.length) continue;
      const group = new THREE.Group();
      group.visible = false;
      // group items by model name
      const byName = new Map();
      for (const it of items) {
        if (!byName.has(it.name)) byName.set(it.name, []);
        byName.get(it.name).push(it);
      }
      for (const [name, list] of byName) {
        for (const part of getPartsOf(name)) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
          im.castShadow = false;
          im.receiveShadow = layerName === 'main';
          list.forEach((it, i) => {
            q.setFromAxisAngle(yAxis, it.rot);
            sc.set(it.s, it.s, it.s);
            pv.set(it.x, it.y, it.z);
            m4.compose(pv, q, sc);
            im.setMatrixAt(i, m4);
          });
          im.instanceMatrix.needsUpdate = true;
          group.add(im);
        }
      }
      scene.add(group);
      ch.groups = ch.groups || {};
      ch.groups[layerName] = group;
      ch.center = new THREE.Vector3((ch.cx + 0.5) * CHUNK, 0, (ch.cz + 0.5) * CHUNK);
    }
    world.chunks.push(ch);
  }

  // ---- Dust particles ----
  const DUST = 260;
  const dGeo = new THREE.BufferGeometry();
  const dPos = new Float32Array(DUST * 3);
  dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dMat = new THREE.PointsMaterial({ color: 0xe9c79a, size: 1.1, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true });
  const dust = new THREE.Points(dGeo, dMat);
  dust.frustumCulled = false;
  scene.add(dust);
  world.dust = { points: dust, pos: dPos, vel: new Float32Array(DUST * 3), life: new Float32Array(DUST), next: 0, n: DUST };

  // Stops and checkpoints reset helpers
  world.resetCoins = () => {
    for (const c of world.coins) c.taken = false;
  };
  world.resetFlags = () => {
    for (const c of world.checks) c.passed = false;
    for (const p of world.pads) p.cool = 0;
  };

  // Push a point out of trees and rocks. Returns the corrected point.
  world.collide = (x, z, radius) => {
    let px = x;
    let pz = z;
    const gx = Math.floor(px / 20);
    const gz = Math.floor(pz / 20);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const list = world.collideGrid.get(gx + ox + ',' + (gz + oz));
        if (!list) continue;
        for (const c of list) {
          const dx = px - c.x;
          const dz = pz - c.z;
          const min = c.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 < min * min && d2 > 1e-6) {
            const d = Math.sqrt(d2);
            px = c.x + (dx / d) * min;
            pz = c.z + (dz / d) * min;
          }
        }
      }
    }
    return [px, pz];
  };

  // Animate and cull per frame.
  world.update = (t, dt, carX, carZ) => {
    // coins
    const m4c = new THREE.Matrix4();
    const qc = new THREE.Quaternion();
    const sC = new THREE.Vector3();
    const pC = new THREE.Vector3();
    world.coins.forEach((c, i) => {
      qc.setFromAxisAngle(yAxis, t * 2.6 + c.ph);
      sC.setScalar(c.taken ? 0.0001 : 1);
      pC.set(c.x, c.y + Math.sin(t * 2 + c.ph) * 0.15, c.z);
      m4c.compose(pC, qc, sC);
      coinMesh.setMatrixAt(i, m4c);
    });
    coinMesh.instanceMatrix.needsUpdate = true;
    // markers pulse
    for (const s of world.stops) {
      s.ring.material.opacity = 0.45 + 0.35 * Math.sin(t * 4 + s.k);
      s.ring.scale.setScalar(1 + 0.06 * Math.sin(t * 3));
    }
    // chunk LOD and culling by distance
    for (const ch of world.chunks) {
      const d = Math.hypot(ch.center.x - carX, ch.center.z - carZ);
      if (ch.groups.main) ch.groups.main.visible = d < 340;
      if (ch.groups.grass) ch.groups.grass.visible = d < 150;
    }
  };

  return world;
}

export function emitDust(world, x, y, z, speed) {
  const d = world.dust;
  if (!d) return;
  const i = d.next;
  d.next = (d.next + 1) % d.n;
  d.pos[i * 3] = x;
  d.pos[i * 3 + 1] = y + 0.2;
  d.pos[i * 3 + 2] = z;
  d.vel[i * 3] = (Math.random() - 0.5) * 1.5;
  d.vel[i * 3 + 1] = 0.6 + Math.random() * 0.8;
  d.vel[i * 3 + 2] = (Math.random() - 0.5) * 1.5 - speed * 0.05;
  d.life[i] = 0.9 + Math.random() * 0.6;
}

export function updateDust(world, dt) {
  const d = world.dust;
  if (!d) return;
  for (let i = 0; i < d.n; i++) {
    if (d.life[i] <= 0) {
      d.pos[i * 3 + 1] = -999;
      continue;
    }
    d.life[i] -= dt;
    d.pos[i * 3] += d.vel[i * 3] * dt;
    d.pos[i * 3 + 1] += d.vel[i * 3 + 1] * dt;
    d.pos[i * 3 + 2] += d.vel[i * 3 + 2] * dt;
    d.vel[i * 3 + 1] -= 0.5 * dt;
  }
  d.points.geometry.attributes.position.needsUpdate = true;
  d.points.material.opacity = 0.55;
}

export { L };
