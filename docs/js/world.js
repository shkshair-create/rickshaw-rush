// Scene content: streamed terrain chunks with roads, instanced props by region, village houses,
// the town market (Kenney Racing Kit props), the lake, delivery stops, checkpoints, pads, coins, dust and the minimap.
import * as THREE from 'three';
import { buildPeople, updatePeople } from './people.js';
import {
  ROAD_HALF, WATER_Y, LAKE, REGIONS, SUMMIT, TOWN, MAP_CX, MAP_CZ, MAP_HALF,
  MAIN_COUNT, net, groundY, nearest, at, loopIndexAt, regionAt, fbm, nextSample,
} from './track.js';

export const CHUNK = 160; // metres per terrain chunk
const RES = 5; // metres between terrain vertices
const CELLS = CHUNK / RES;
const TERRAIN_R = 3; // chunks of terrain kept around the car
const PROP_R = 2; // chunks that get props
const TEX_M = 8; // metres per grass/asphalt texture repeat
const PROP_CANDIDATES = 420;
const COIN_STEP = 3; // road samples between coins
const PAD_COUNT = 14;
export const CHECK_COUNT = 8;
const CHECK_RADIUS = 22;

// Delivery stops in travel order: pickup, drop, pickup... Each one is snapped to the nearest road.
const STOP_SPOTS = [
  { x: 770, z: 0, type: 'pickup' }, // village, near the start
  { x: -1290, z: 290, type: 'drop' }, // forest clearing
  { x: -1200, z: -30, type: 'pickup' }, // forest farm
  { x: 150, z: -1100, type: 'drop' }, // mountain summit road
  { x: -330, z: -480, type: 'pickup' }, // north pass on the main loop
  { x: 1080, z: -210, type: 'drop' }, // town ring road
  { x: 600, z: -285, type: 'pickup' }, // town road junction
  { x: 400, z: 800, type: 'drop' }, // lake shore
];
export const STOP_COUNT = STOP_SPOTS.length;

const NATURE_GREENS = { leafsGreen: 0x4f9e3a, leafsDark: 0x2f7a35, grass: 0x5fa23c };
const TREE_NAMES = ['tree_default', 'tree_oak', 'tree_pineRoundA', 'tree_pineTallA', 'tree_fat', 'tree_pineSmallA'];
const KIND_NAMES = {
  tree: ['tree_pineRoundA', 'tree_pineTallA', 'tree_default', 'tree_oak'],
  bush: ['plant_bushLarge'],
  rock: ['rock_largeA', 'rock_tallA'],
  grass: ['grass_leafsLarge'],
};
const KIND_SCALE = { tree: [2.0, 3.0], bush: [1.1, 1.5], rock: [0.7, 1.6], grass: [1.2, 1.8] };
const KIND_DY = { tree: 0, bush: 0, rock: -0.2, grass: 0 };
// Racing kit props: target height in metres for each model.
const RACING_HEIGHT = {
  tent: 4.2, tentLong: 4.2, billboard: 6, flagCheckers: 4.5, flagRed: 4.5, flagGreen: 4.5,
  grandStand: 6, lightColored: 6.5, overheadLights: 5,
};
export const RACING_NAMES = Object.keys(RACING_HEIGHT);
// Props and table of probabilities per region: tree, bush, rock, grass.
const MIX = {
  forest: [0.5, 0.15, 0.05, 0.25],
  village: [0.16, 0.18, 0.02, 0.44],
  plains: [0.2, 0.18, 0.05, 0.4],
  lake: [0.05, 0.25, 0.2, 0.3],
  town: [0.05, 0.05, 0.0, 0.3],
};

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

function smooth01(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Pulls every mesh out of a glTF scene, baked to the model root.
function partsOf(gltf, greens) {
  const out = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o.isMesh) {
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      let mat = o.material;
      if (mat && mat.isMeshStandardMaterial) {
        mat = mat.clone();
        if (greens) {
          // The Kenney nature models ship fully metallic, which reads as cyan under the HDRI.
          mat.metalness = 0;
          mat.roughness = 0.9;
          const green = NATURE_GREENS[mat.name];
          if (green !== undefined) mat.color.set(green);
        }
      }
      out.push({ geo: g, mat });
    }
  });
  return out;
}

// Scales a racing kit model so its height matches the target, and stands it on the ground.
function normaliseRacing(gltf, height) {
  const root = gltf.scene;
  root.position.set(0, 0, 0);
  root.scale.setScalar(1);
  root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(root);
  const k = height / Math.max(0.01, b.max.y - b.min.y);
  root.scale.setScalar(k);
  root.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(root);
  root.position.set(0, -b2.min.y, 0);
}

function chunkKey(cx, cz) {
  return cx + ',' + cz;
}

export function buildWorld(scene, assets) {
  const { tex, models } = assets;
  const { SX, SZ, SY, TX, TZ, SD, roads } = net;
  const world = {
    stops: [],
    checks: [],
    pads: [],
    coins: [],
    coinMesh: null,
    chunks: new Map(),
    dust: null,
    minimap: null,
  };
  const rand = rng32(20261230);

  // ---- Shared materials ----
  const terrainMat = new THREE.MeshStandardMaterial({
    map: tex.grass.map,
    normalMap: tex.grass.normal,
    vertexColors: true,
    roughness: 1,
  });
  // Splat blend: grass base, mud patches (noise and lake shore), and bare rock on steep slopes.
  // Done in the shader so one draw call per chunk still works and no extra geometry is needed.
  terrainMat.customProgramCacheKey = () => 'rr-terrain-splat-1';
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.mudMap = { value: tex.mud.map };
    shader.uniforms.rockMap = { value: tex.asphalt.map };
    shader.uniforms.lakeC = { value: new THREE.Vector3(LAKE.x, LAKE.r, LAKE.z) };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWPos;\nvarying float vWNy;'
      )
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNy = normalize(mat3(modelMatrix) * normal).y;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
varying float vWNy;
uniform sampler2D mudMap;
uniform sampler2D rockMap;
uniform vec3 lakeC;
float rrHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rrNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = rrHash(i);
  float b = rrHash(i + vec2(1.0, 0.0));
  float c = rrHash(i + vec2(0.0, 1.0));
  float d = rrHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 rrGrass = texture2D(map, vMapUv);
  vec4 rrMud = texture2D(mudMap, vWPos.xz / 9.0);
  vec4 rrRock = texture2D(rockMap, vWPos.xz / 6.0);
  float rrMudN = rrNoise(vWPos.xz * 0.02) * 0.6 + rrNoise(vWPos.xz * 0.07) * 0.4;
  float rrMudMask = smoothstep(0.55, 0.7, rrMudN) * 0.8;
  float rrDl = distance(vWPos.xz, lakeC.xz);
  rrMudMask = max(rrMudMask, (1.0 - smoothstep(lakeC.y + 2.0, lakeC.y + 16.0, rrDl)) * 0.75);
  float rrRockMask = 1.0 - smoothstep(0.24, 0.42, vWNy);
  vec4 rrBase = mix(rrGrass, rrMud, rrMudMask);
  rrBase = mix(rrBase, rrRock, rrRockMask);
  diffuseColor *= rrBase;
#endif`
      );
  };
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: tex.asphalt.map,
    normalMap: tex.asphalt.normal,
    roughnessMap: tex.asphalt.rough,
    roughness: 1,
    side: THREE.DoubleSide,
  });
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xefe7d4, roughness: 0.7, side: THREE.DoubleSide });
  for (const t of [tex.grass.map, tex.grass.normal, tex.asphalt.map, tex.asphalt.normal, tex.asphalt.rough, tex.mud.map]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }

  // ---- Lake ----
  const lakeGeo = new THREE.CircleGeometry(LAKE.r, 48);
  lakeGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2e7f9c, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.92, envMapIntensity: 0.35 });
  // Moving ripples: two drifting noise layers modulate the colour and add a few light glints. Lit and fogged as before.
  const waterU = { uTime: { value: 0 } };
  waterMat.customProgramCacheKey = () => 'rr-water-1';
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterU.uTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWp;
uniform float uTime;
float rwHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rwNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rwHash(i), rwHash(i + vec2(1.0, 0.0)), f.x), mix(rwHash(i + vec2(0.0, 1.0)), rwHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float rwA = rwNoise(vWp.xz * 0.35 + vec2(uTime * 0.6, uTime * 0.4));
  float rwB = rwNoise(vWp.xz * 0.9 + vec2(-uTime * 0.5, uTime * 0.7));
  float rw = rwA * 0.55 + rwB * 0.45;
  diffuseColor.rgb *= 0.88 + 0.24 * rw;
  diffuseColor.rgb += vec3(0.05, 0.08, 0.08) * smoothstep(0.62, 0.9, rw);`);
  };
  const lake = new THREE.Mesh(lakeGeo, waterMat);
  world.waterU = waterU;
  lake.position.set(LAKE.x, WATER_Y, LAKE.z);
  scene.add(lake);

  // ---- Terrain and road chunks ----
  // Road segments grouped by the chunk their midpoint falls in.
  const segByChunk = new Map();
  for (const r of roads) {
    const count = r.closed ? r.n : r.n - 1;
    for (let k = 0; k < count; k++) {
      const i = r.start + k;
      const j = r.closed ? r.start + ((k + 1) % r.n) : i + 1;
      const mx = (SX[i] + SX[j]) / 2;
      const mz = (SZ[i] + SZ[j]) / 2;
      const key = chunkKey(Math.floor(mx / CHUNK), Math.floor(mz / CHUNK));
      if (!segByChunk.has(key)) segByChunk.set(key, []);
      segByChunk.get(key).push(i, j);
    }
  }

  function tintAt(x, y, z, ny) {
    const n = nearest(x, z);
    const roadW = 1 - smooth01(ROAD_HALF + 0.8, 9, n.d);
    const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
    const rock = Math.max(smooth01(0.28, 0.5, 1 - ny), smooth01(55, 85, y) * 0.8) * (1 - roadW);
    const sand = smooth01(LAKE.r + 60, LAKE.r + 10, dl) * smooth01(4, 1, y);
    const noise = 0.9 + 0.2 * fbm(x / 60, z / 60, 21);
    let r = noise;
    let g = noise;
    let b = noise;
    const mix = (c, w) => {
      r += (c[0] - r) * w;
      g += (c[1] - g) * w;
      b += (c[2] - b) * w;
    };
    mix([0.62, 0.5, 0.36], roadW * 0.85);
    mix([0.55, 0.53, 0.5], rock);
    mix([0.92, 0.84, 0.62], sand);
    return [r, g, b];
  }

  function buildTerrain(cx, cz) {
    const V = CELLS + 1;
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    const pos = new Float32Array(V * V * 3);
    const nor = new Float32Array(V * V * 3);
    const col = new Float32Array(V * V * 3);
    const uv = new Float32Array(V * V * 2);
    const e = 1.2;
    for (let j = 0; j < V; j++) {
      for (let i = 0; i < V; i++) {
        const x = x0 + i * RES;
        const z = z0 + j * RES;
        const v = j * V + i;
        const y = groundY(x, z);
        const dhx = (groundY(x + e, z) - groundY(x - e, z)) / (2 * e);
        const dhz = (groundY(x, z + e) - groundY(x, z - e)) / (2 * e);
        const il = 1 / Math.hypot(dhx, 1, dhz);
        const nx = -dhx * il;
        const ny = il;
        const nz = -dhz * il;
        pos.set([x, y, z], v * 3);
        nor.set([nx, ny, nz], v * 3);
        col.set(tintAt(x, y, z, ny), v * 3);
        uv[v * 2] = x / TEX_M;
        uv[v * 2 + 1] = z / TEX_M;
      }
    }
    const idx = new Uint16Array(CELLS * CELLS * 6);
    let p = 0;
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        const a = j * V + i;
        const b = a + 1;
        const c = a + V;
        const d = c + 1;
        idx[p++] = a;
        idx[p++] = c;
        idx[p++] = b;
        idx[p++] = b;
        idx[p++] = c;
        idx[p++] = d;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }

  // Adds one quad strip between two road samples, offset across the road.
  function addStrip(acc, i, j, offA, offB, yAdd, vi, vj) {
    const base = acc.pos.length / 3;
    const pts = [[i, offA, vi], [i, offB, vi], [j, offA, vj], [j, offB, vj]];
    for (const [s, off, v] of pts) {
      const nx = -TZ[s];
      const nz = TX[s];
      acc.pos.push(SX[s] + nx * off, SY[s] + yAdd, SZ[s] + nz * off);
      acc.uv.push(off === offB ? 1 : 0, v);
    }
    // Winding gives an upward normal: p0 = (i, offA), p1 = (i, offB), p2 = (j, offA), p3 = (j, offB)
    acc.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  function roadMeshes(cx, cz) {
    const segs = segByChunk.get(chunkKey(cx, cz));
    if (!segs) return null;
    const asph = { pos: [], uv: [], idx: [] };
    const edge = { pos: [], uv: [], idx: [] };
    for (let q = 0; q < segs.length; q += 2) {
      const i = segs[q];
      const j = segs[q + 1];
      const segLen = Math.hypot(SX[j] - SX[i], SZ[j] - SZ[i]);
      const vi = SD[i] / 12;
      const vj = (SD[i] + segLen) / 12;
      addStrip(asph, i, j, -ROAD_HALF, ROAD_HALF, 0.1, vi, vj);
      addStrip(edge, i, j, ROAD_HALF - 0.5, ROAD_HALF - 0.3, 0.14, vi, vj);
      addStrip(edge, i, j, -(ROAD_HALF - 0.3), -(ROAD_HALF - 0.5), 0.14, vi, vj);
    }
    const make = (a) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
      g.setIndex(a.idx);
      g.computeVertexNormals();
      return g;
    };
    return { asphalt: make(asph), edges: make(edge) };
  }

  // Village houses (instanced, built once near the start).
  const houseColors = [0xf2e3c6, 0xe8b07a, 0xc8dbe0, 0xf0d27a, 0xd98c6b, 0xbfd7a8];
  const houses = [];
  for (let k = -5; k <= 5; k++) {
    for (const side of [-1, 1]) {
      if (rand() < 0.3) continue;
      const i = (((k * 6) % MAIN_COUNT) + MAIN_COUNT) % MAIN_COUNT;
      const nx = -TZ[i];
      const nz = TX[i];
      const off = side * (ROAD_HALF + 9 + rand() * 3);
      const x = SX[i] + nx * off;
      const z = SZ[i] + nz * off;
      houses.push({ x, z, y: groundY(x, z) - 0.05, rot: Math.atan2(TX[i], TZ[i]) + (rand() - 0.5) * 0.3, color: houseColors[houses.length % houseColors.length], s: 0.9 + rand() * 0.25 });
    }
  }
  world.houses = houses;
  if (houses.length) {
    const houseGeo = new THREE.BoxGeometry(4.6, 3.2, 4.2);
    houseGeo.translate(0, 1.6, 0);
    const roofGeo = new THREE.ConeGeometry(3.8, 2.2, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.translate(0, 4.2, 0);
    const hMesh = new THREE.InstancedMesh(houseGeo, new THREE.MeshStandardMaterial({ roughness: 0.85, color: 0xffffff }), houses.length);
    const rMesh = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.6, color: 0x9a4a32 }), houses.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    houses.forEach((h, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.rot);
      s.setScalar(h.s);
      m4.compose(new THREE.Vector3(h.x, h.y, h.z), q, s);
      hMesh.setMatrixAt(i, m4);
      rMesh.setMatrixAt(i, m4);
      c.setHex(h.color);
      hMesh.setColorAt(i, c);
    });
    hMesh.castShadow = true;
    hMesh.receiveShadow = true;
    rMesh.castShadow = true;
    hMesh.frustumCulled = false;
    rMesh.frustumCulled = false;
    scene.add(hMesh, rMesh);
  }

  // ---- Props by chunk (instanced, shared part geometry) ----
  const partCache = {};
  const partsFor = (name, racing) => {
    if (!partCache[name]) {
      if (racing) {
        normaliseRacing(models.racing[name], RACING_HEIGHT[name]);
        partCache[name] = partsOf(models.racing[name], false);
      } else {
        partCache[name] = partsOf(models.nature[name], true);
      }
    }
    return partCache[name];
  };
  const kindOf = (name) => {
    for (const k in KIND_NAMES) if (KIND_NAMES[k].includes(name)) return k;
    return 'grass';
  };
  const yAxis = new THREE.Vector3(0, 1, 0);

  function buildProps(cx, cz) {
    const rnd = rng32(((cx * 73856093) ^ (cz * 19349663) ^ 20261230) >>> 0);
    const items = {};
    const solids = []; // trunks and rocks the on-foot character bumps into (circles)
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    for (let c = 0; c < PROP_CANDIDATES; c++) {
      const x = x0 + rnd() * CHUNK;
      const z = z0 + rnd() * CHUNK;
      const n = nearest(x, z);
      if (n.d < 9) continue;
      if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 8) continue;
      const tc = Math.hypot(x - TOWN.x, z - TOWN.z);
      if (tc < TOWN.ring + 30) continue;
      let nearHouse = false;
      for (const h of houses) {
        if (Math.abs(h.x - x) < 9 && Math.abs(h.z - z) < 9) {
          nearHouse = true;
          break;
        }
      }
      if (nearHouse) continue;
      const y = groundY(x, z);
      // Only the lake bed is wet. Low valleys elsewhere are dry land.
      if (y < WATER_Y + 0.6 && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 40) continue;
      const reg = regionAt(x, z).name;
      let mix = MIX[reg] || MIX.plains;
      if (reg === 'mountain') {
        // Rocks up high, pines on the lower slopes
        mix = y > 42 ? [0, 0, 0.9, 0.05] : [0.25, 0.15, 0.2, 0.3];
      }
      const r = rnd();
      let kind = 'grass';
      let acc = 0;
      const keys = ['tree', 'bush', 'rock', 'grass'];
      for (let k = 0; k < 4; k++) {
        acc += mix[k];
        if (r < acc) {
          kind = keys[k];
          break;
        }
      }
      if (reg === 'lake' && dl(x, z) > LAKE.r + 60 && kind === 'rock') kind = 'grass';
      const [smin, smax] = KIND_SCALE[kind];
      const list = KIND_NAMES[kind];
      const name = list[Math.floor(rnd() * list.length)];
      if (!items[name]) items[name] = [];
      const sc1 = smin + rnd() * (smax - smin);
      items[name].push({ x, y: y + KIND_DY[kind], z, s: sc1, rot: rnd() * Math.PI * 2 });
      if (kind === 'tree') solids.push({ x, z, r: 0.45 * sc1 });
      if (kind === 'rock') solids.push({ x, z, r: 0.75 * sc1 });
    }
    const group = new THREE.Group();
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const pv = new THREE.Vector3();
    for (const name in items) {
      const list = items[name];
      for (const part of partsFor(name, false)) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
        list.forEach((it, i) => {
          q.setFromAxisAngle(yAxis, it.rot);
          sc.setScalar(it.s);
          pv.set(it.x, it.y, it.z);
          m4.compose(pv, q, sc);
          im.setMatrixAt(i, m4);
        });
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = true;
        im.frustumCulled = false;
        group.add(im);
      }
    }
    group.userData.solids = solids;
    return group;
  }
  function dl(x, z) {
    return Math.hypot(x - LAKE.x, z - LAKE.z);
  }

  function makeChunk(cx, cz) {
    const group = new THREE.Group();
    const terrainGeo = buildTerrain(cx, cz);
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    group.add(terrain);
    const rm = roadMeshes(cx, cz);
    const parts = [terrainGeo];
    if (rm) {
      const a = new THREE.Mesh(rm.asphalt, asphaltMat);
      a.receiveShadow = true;
      const e = new THREE.Mesh(rm.edges, lineMat);
      group.add(a, e);
      parts.push(rm.asphalt, rm.edges);
    }
    scene.add(group);
    return { cx, cz, group, props: null, parts };
  }

  function removeChunk(ch) {
    scene.remove(ch.group);
    for (const g of ch.parts) g.dispose();
    if (ch.props) {
      scene.remove(ch.props);
      ch.props.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
      });
    }
  }

  // Keeps terrain around the car. budget limits how many chunks are built this call.
  function streamChunks(carX, carZ, budget) {
    const ccx = Math.floor(carX / CHUNK);
    const ccz = Math.floor(carZ / CHUNK);
    const want = [];
    for (let dz = -TERRAIN_R; dz <= TERRAIN_R; dz++) {
      for (let dx = -TERRAIN_R; dx <= TERRAIN_R; dx++) {
        want.push([ccx + dx, ccz + dz, Math.max(Math.abs(dx), Math.abs(dz))]);
      }
    }
    want.sort((a, b) => a[2] - b[2]);
    let built = 0;
    for (const [cx, cz, ring] of want) {
      const key = chunkKey(cx, cz);
      let ch = world.chunks.get(key);
      if (!ch) {
        if (built >= budget) continue;
        ch = makeChunk(cx, cz);
        world.chunks.set(key, ch);
        built++;
      }
      if (ring <= PROP_R && !ch.props) {
        if (built >= budget) continue;
        ch.props = buildProps(cx, cz);
        ch.solids = ch.props.userData.solids;
        scene.add(ch.props);
        built++;
      }
    }
    for (const [key, ch] of world.chunks) {
      if (Math.max(Math.abs(ch.cx - ccx), Math.abs(ch.cz - ccz)) > TERRAIN_R + 1) {
        removeChunk(ch);
        world.chunks.delete(key);
      }
    }
  }

  // ---- Water-side and road-side landmarks ----
  // Village houses are placed above. Town market: tents, flags, billboards, lamps and a stand.
  const racingPlace = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    racingPlace.push({ name: k % 2 ? 'tentLong' : 'tent', x: TOWN.x + Math.cos(a) * 62, z: TOWN.z + Math.sin(a) * 62, rot: a + Math.PI / 2 });
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    racingPlace.push({ name: k % 2 ? 'flagRed' : 'flagCheckers', x: TOWN.x + Math.cos(a) * 26, z: TOWN.z + Math.sin(a) * 26, rot: 0 });
    racingPlace.push({ name: 'billboard', x: TOWN.x + Math.cos(a) * 158, z: TOWN.z + Math.sin(a) * 158, rot: a + Math.PI / 2 });
  }
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    racingPlace.push({ name: 'lightColored', x: TOWN.x + Math.cos(a) * 104, z: TOWN.z + Math.sin(a) * 104, rot: a });
  }
  racingPlace.push({ name: 'grandStand', x: TOWN.x, z: TOWN.z + 185, rot: Math.PI });
  racingPlace.push({ name: 'overheadLights', x: SUMMIT.x + 18, z: SUMMIT.z + 10, rot: 0.5 });
  racingPlace.push({ name: 'flagGreen', x: SUMMIT.x - 14, z: SUMMIT.z - 6, rot: 0 });
  racingPlace.push({ name: 'flagGreen', x: -1250, z: 250, rot: 0.3 });
  const racingByName = {};
  for (const p of racingPlace) {
    if (!racingByName[p.name]) racingByName[p.name] = [];
    racingByName[p.name].push(p);
  }
  {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3(1, 1, 1);
    const pv = new THREE.Vector3();
    for (const name in racingByName) {
      const list = racingByName[name];
      for (const part of partsFor(name, true)) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
        list.forEach((it, i) => {
          q.setFromAxisAngle(yAxis, it.rot);
          pv.set(it.x, groundY(it.x, it.z), it.z);
          m4.compose(pv, q, sc);
          im.setMatrixAt(i, m4);
        });
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = true;
        im.frustumCulled = false;
        scene.add(im);
      }
    }
  }

  // ---- Delivery stops ----
  STOP_SPOTS.forEach((spot, k) => {
    const n = nearest(spot.x, spot.z);
    const p = at(n.i);
    const type = spot.type;
    const side = k % 2 === 0 ? -1 : 1;
    const nx = -p.tz;
    const nz = p.tx;
    const cx = p.x + nx * side * (ROAD_HALF + 10);
    const cz = p.z + nz * side * (ROAD_HALF + 10);
    const stop = { k, type, i: n.i, x: p.x, y: p.y, z: p.z, cx, cz, beam: null, ring: null, disc: null, heading: p.heading };
    world.stops.push(stop);
    const col = type === 'pickup' ? 0x7dff9a : 0xffa24a;
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(11, 32),
      new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 1 })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(cx, groundY(cx, cz) + 0.12, cz);
    disc.receiveShadow = true;
    scene.add(disc);
    stop.disc = disc;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 60, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    beam.position.set(cx, groundY(cx, cz) + 30, cz);
    scene.add(beam);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(9, 10.2, 64),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(cx, groundY(cx, cz) + 0.25, cz);
    scene.add(ring);
    stop.beam = beam;
    stop.ring = ring;
  });
  world.people = buildPeople(scene, assets.people, world);

  // ---- Checkpoints (timed gates across the main loop) ----
  for (let k = 0; k < CHECK_COUNT; k++) {
    const idx = loopIndexAt((k + 0.5) / CHECK_COUNT);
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
    g.rotation.y = p.heading;
    g.children.forEach((c) => {
      c.castShadow = true;
    });
    scene.add(g);
    world.checks.push({ x: p.x, z: p.z, group: g, passed: false });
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
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: new THREE.Color(1.5, 1.2, 1.0) });
  const padGeo = new THREE.PlaneGeometry(4.2, 7);
  padGeo.rotateX(Math.PI / 2); // canvas top (the arrow tip) points along the car's forward direction
  for (let k = 0; k < PAD_COUNT; k++) {
    const idx = loopIndexAt((k + 0.37) / PAD_COUNT);
    const p = at(idx);
    const g = new THREE.Group();
    const m = new THREE.Mesh(padGeo, padMat);
    m.position.y = 0.16;
    g.add(m);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = p.heading;
    scene.add(g);
    world.pads.push({ x: p.x, z: p.z, group: g, cool: 0 });
  }

  // ---- Coins along every road ----
  const coinGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.12, 20);
  coinGeo.rotateX(Math.PI / 2);
  const coinMat = new THREE.MeshStandardMaterial({ color: 0xffcc33, metalness: 1, roughness: 0.25, emissive: 0x7a4a00, emissiveIntensity: 0.5 });
  const coinPositions = [];
  for (const r of roads) {
    const count = r.closed ? r.n : r.n - 1;
    for (let k = 0; k < count; k += COIN_STEP) {
      if (rand() < 0.12) continue;
      const i = r.start + k;
      const lat = (rand() - 0.5) * 4.2;
      const x = SX[i] - TZ[i] * lat;
      const z = SZ[i] + TX[i] * lat;
      coinPositions.push({ x, y: SY[i] + 1.1, z, taken: false, ph: rand() * 6 });
    }
  }
  const coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, coinPositions.length);
  coinMesh.frustumCulled = false;
  scene.add(coinMesh);
  world.coins = coinPositions;
  world.coinMesh = coinMesh;

  // ---- Dust particles ----
  const DUST = 260;
  const dGeo = new THREE.BufferGeometry();
  const dPos = new Float32Array(DUST * 3);
  dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dMat = new THREE.PointsMaterial({ color: 0xd8c6a6, size: 0.5, transparent: true, opacity: 0.32, depthWrite: false, sizeAttenuation: true });
  const dust = new THREE.Points(dGeo, dMat);
  dust.frustumCulled = false;
  scene.add(dust);
  world.dust = { points: dust, pos: dPos, vel: new Float32Array(DUST * 3), life: new Float32Array(DUST), next: 0, n: DUST };

  world.resetCoins = () => {
    for (const c of world.coins) c.taken = false;
  };
  world.resetFlags = () => {
    for (const c of world.checks) c.passed = false;
    for (const p of world.pads) p.cool = 0;
  };

  // ---- Minimap base (drawn once) ----
  const MM = 320;
  const mmCanvas = document.createElement('canvas');
  mmCanvas.width = MM;
  mmCanvas.height = MM;
  const mc = mmCanvas.getContext('2d');
  const S = MM / (2 * MAP_HALF);
  const mx = (x) => (x - MAP_CX + MAP_HALF) * S;
  const mz = (z) => (z - MAP_CZ + MAP_HALF) * S;
  mc.fillStyle = '#8fa86a';
  mc.fillRect(0, 0, MM, MM);
  const disk = (cx, cz, r, color) => {
    mc.fillStyle = color;
    mc.beginPath();
    mc.arc(mx(cx), mz(cz), r * S, 0, Math.PI * 2);
    mc.fill();
  };
  disk(REGIONS.forest.x, REGIONS.forest.z, REGIONS.forest.r, '#5a7f45');
  disk(REGIONS.mountain.x, REGIONS.mountain.z, REGIONS.mountain.r, '#a8977c');
  disk(REGIONS.village.x, REGIONS.village.z, REGIONS.village.r * 0.6, '#d9bf8c');
  disk(REGIONS.town.x, REGIONS.town.z, REGIONS.town.r * 0.7, '#cfb07a');
  disk(LAKE.x, LAKE.z, LAKE.r, '#4a8fb0');
  mc.strokeStyle = '#3a3026';
  mc.lineCap = 'round';
  mc.lineJoin = 'round';
  for (const r of roads) {
    mc.lineWidth = r.kind === 'main' ? 3.2 : 2;
    mc.beginPath();
    for (let k = 0; k < r.n; k++) {
      const i = r.start + k;
      if (k === 0) mc.moveTo(mx(SX[i]), mz(SZ[i]));
      else mc.lineTo(mx(SX[i]), mz(SZ[i]));
    }
    if (r.closed) mc.closePath();
    mc.stroke();
  }
  mc.fillStyle = '#2b2118';
  mc.font = 'bold 13px sans-serif';
  mc.textAlign = 'center';
  for (const k in REGIONS) {
    const r = REGIONS[k];
    mc.fillText(r.name, mx(r.x), mz(r.z) - r.r * 0.55 * S);
  }
  world.minimap = { canvas: mmCanvas, S, MM };

  // Draws the minimap with the car (arrow) and the current target. North is up.
  world.drawMinimap = (ctx, carX, carZ, heading, tgtX, tgtZ, pulse) => {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.drawImage(mmCanvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
    const k = ctx.canvas.width / MM;
    const px = mx(carX) * k;
    const py = mz(carZ) * k;
    const tx = mx(tgtX) * k;
    const ty = mz(tgtZ) * k;
    ctx.fillStyle = 'rgba(255,255,255,' + (0.5 + 0.4 * Math.sin(pulse * 4)).toFixed(2) + ')';
    ctx.beginPath();
    ctx.arc(tx, ty, 7 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffb24a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx, ty, 7 * k, 0, Math.PI * 2);
    ctx.stroke();
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.PI - heading);
    ctx.fillStyle = '#e8402a';
    ctx.strokeStyle = '#1c1409';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -9 * k);
    ctx.lineTo(6 * k, 6 * k);
    ctx.lineTo(0, 3 * k);
    ctx.lineTo(-6 * k, 6 * k);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  // First chunks are built right away so the game starts on solid ground.
  const start = at(0);
  streamChunks(start.x, start.z, Infinity);
  world.lastChunk = '';

  // Animate and stream per frame.
  // Obstacles near a point for the on-foot character: circles (trees, rocks) and
  // oriented boxes (village houses). Looks at the 3x3 chunks around the point.
  world.obstaclesNear = (x, z) => {
    const out = [];
    const ccx = Math.floor(x / CHUNK);
    const ccz = Math.floor(z / CHUNK);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ch = world.chunks.get(chunkKey(ccx + dx, ccz + dz));
        if (ch && ch.solids) for (const c of ch.solids) out.push(c);
      }
    }
    for (const h of world.houses) {
      if (Math.abs(h.x - x) > 12 || Math.abs(h.z - z) > 12) continue;
      out.push({ box: true, x: h.x, z: h.z, rot: h.rot, hx: 2.3 * h.s, hz: 2.1 * h.s });
    }
    return out;
  };

  world.update = (t, dt, carX, carZ) => {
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
    for (const s of world.stops) {
      s.ring.material.opacity = 0.45 + 0.35 * Math.sin(t * 4 + s.k);
      s.ring.scale.setScalar(1 + 0.06 * Math.sin(t * 3));
    }
    waterU.uTime.value = t;
    updatePeople(world.people, t, dt, carX, carZ);
    // At most two chunks are built per frame, so driving never stalls on loading.
    streamChunks(carX, carZ, 2);
  };

  world.ready = true;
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
  d.vel[i * 3] = (Math.random() - 0.5) * 0.6;
  d.vel[i * 3 + 1] = 0.25 + Math.random() * 0.35;
  d.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.6 - speed * 0.02;
  d.life[i] = 0.35 + Math.random() * 0.3; // short-lived: a puff, not a cloud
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
  d.points.material.opacity = 0.32;
}
