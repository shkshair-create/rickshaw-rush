// People in the world: the driver seated in the rickshaw, pedestrians in the village and the market,
// and waiting customers at the delivery stops with a floating marker.
// Two kinds of characters:
// - Realistic adults (cit_*, CC0, from abhayraj-ai/ai-agent-city-game): no animation clips in the files,
//   so their walk and stance are posed in code by turning a few leg and arm bones each frame.
// - Stylised low-poly characters (Kenney Mini Characters 2.0, CC0): used for the driver and the player,
//   with their own idle, walk and drive clips.
// Every copy shares the same geometry and materials; only the nearby ones are posed or animated,
// and far ones are hidden.
import * as THREE from 'three';
import { at, regionAt, groundY, MAIN_COUNT, ROAD_HALF } from './track.js';

export const PEOPLE_FILES = [
  'character-male-a',
  'character-female-c',
  'character-worker',
  'character-male-c',
  'character-female-d',
  'character-male-e',
];
export const CITIZEN_FILES = ['cit_009', 'cit_021', 'cit_022', 'cit_026'];
export const DRIVER_FILE = 'character-male-a';
const CLIP_NAMES = ['idle', 'walk', 'drive', 'sprint', 'jump', 'fall'];
const TARGET_H = 1.7; // metres, stylised adult height
const CIT_H = 1.72; // metres, realistic adult height
const CIT_FOOT = 0.09; // the bones sit a little above the soles, so the feet are lowered by this much
const CIT_MAX = 28; // realistic characters are heavier (7 meshes each), so only this many exist
const GAIT_K = 2.6; // leg swing phase per metre walked, so the steps keep pace with the walk
const DRAW_R = 230; // pedestrians beyond this are hidden
const ANIM_R = 80; // only pedestrians inside this radius animate
const PEOPLE_MAX = 64;
const WALK_W = 0.25; // pacing speed factor for walkers
const TOWN_NAMES = ['village', 'town']; // village and market regions (see regionAt)

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Scale a loaded character to TARGET_H, feet on the ground and centred on its origin.
// Returns a template group that is cloned for every copy.
export function makeTemplate(gltf) {
  const holder = new THREE.Group();
  holder.add(gltf.scene);
  holder.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(holder);
  const k = TARGET_H / Math.max(0.01, b.max.y - b.min.y);
  holder.scale.setScalar(k);
  holder.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(holder);
  const c = b2.getCenter(new THREE.Vector3());
  holder.position.set(-c.x, -b2.min.y, -c.z);
  holder.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });
  const clips = {};
  for (const n of CLIP_NAMES) clips[n] = THREE.AnimationClip.findByName(gltf.animations, n);
  return { holder, clips };
}

// A realistic adult. The mesh bounds of these skinned files are not reliable, so the height and
// centre come from the skeleton bones. The rest pose of every bone is kept for the posing in code.
export function makeCitizen(gltf) {
  const holder = new THREE.Group();
  holder.add(gltf.scene);
  holder.updateMatrixWorld(true);
  let ymin = Infinity;
  let ymax = -Infinity;
  let sx = 0;
  let sz = 0;
  let n = 0;
  const v = new THREE.Vector3();
  holder.traverse((o) => {
    if (!o.isBone) return;
    o.getWorldPosition(v);
    ymin = Math.min(ymin, v.y);
    ymax = Math.max(ymax, v.y);
    sx += v.x;
    sz += v.z;
    n++;
  });
  const k = CIT_H / Math.max(0.01, ymax - ymin + 0.18);
  holder.scale.setScalar(k);
  holder.position.set(-(sx / Math.max(1, n)) * k, -(ymin - CIT_FOOT) * k, -(sz / Math.max(1, n)) * k);
  const rest = {};
  holder.traverse((o) => {
    if (o.isBone) rest[o.name] = o.quaternion.clone();
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });
  return { holder, clips: {}, rest, citizen: true };
}

// Copy a skinned character and rebind its skeleton to the copy's own bones (the bones are shared otherwise).
function cloneRig(template) {
  const copy = template.clone(true);
  const bonesByName = {};
  copy.traverse((o) => {
    if (o.isBone) bonesByName[o.name] = o;
  });
  copy.traverse((o) => {
    if (o.isSkinnedMesh) {
      const bones = o.skeleton.bones.map((b) => bonesByName[b.name] || b);
      o.bind(new THREE.Skeleton(bones, o.skeleton.boneInverses), o.bindMatrix);
    }
  });
  return copy;
}

export function spawn(template, clips, x, y, z, yaw) {
  const inst = new THREE.Group();
  const body = cloneRig(template.holder);
  inst.add(body);
  const mixer = new THREE.AnimationMixer(body);
  const actions = {};
  for (const n of CLIP_NAMES) if (clips[n]) actions[n] = mixer.clipAction(clips[n]);
  inst.position.set(x, y, z);
  inst.rotation.y = yaw;
  return { inst, mixer, actions, cur: null };
}

// Spawn a realistic adult with its own bone table, standing in the rest pose.
function spawnCitizen(template, x, y, z, yaw) {
  const sp = spawn(template, {}, x, y, z, yaw);
  sp.cit = true;
  sp.rest = template.rest;
  sp.bones = {};
  sp.inst.traverse((o) => {
    if (o.isBone) sp.bones[o.name] = o;
  });
  posePed(sp, 0, 0);
  return sp;
}

const _qd = new THREE.Quaternion();
const _eu = new THREE.Euler();
function setBone(p, name, x, y, z) {
  const b = p.bones[name];
  if (!b) return;
  _eu.set(x, y, z);
  _qd.setFromEuler(_eu);
  b.quaternion.copy(p.rest[name]).multiply(_qd);
}

// Pose a realistic adult. gait is the leg phase, amt the stride size (0 = standing).
// The arms hang down by the sides and swing a little with the stride.
function posePed(p, gait, amt) {
  const s = Math.sin(gait) * amt;
  setBone(p, 'thigh_l', s * 0.5, 0, 0);
  setBone(p, 'thigh_r', -s * 0.5, 0, 0);
  setBone(p, 'upperarm_l', 0, 0, -1.0 + s * 0.12);
  setBone(p, 'upperarm_r', 0, 0, 1.0 - s * 0.12);
}

export function play(p, name, offset = 0) {
  const a = p.actions[name];
  if (!a || p.cur === name) return;
  const prev = p.actions[p.cur];
  a.reset();
  a.time = offset;
  a.play();
  if (prev) a.crossFadeFrom(prev, 0.3, false);
  p.cur = name;
}

// The driver, seated in the rickshaw. Returns the instance and its mixer (updated every frame).
export function makeDriver(gltf, parent) {
  const { holder, clips } = makeTemplate(gltf);
  const p = spawn({ holder }, clips, 0, 0, 0, 0);
  play(p, 'drive');
  parent.add(p.inst);
  return p;
}

// Pedestrians along the village and market streets, plus customers at the delivery stops.
export function buildPeople(scene, gltfs, world) {
  const tpl = {};
  for (const name of PEOPLE_FILES) tpl[name] = makeTemplate(gltfs[name]);
  for (const name of CITIZEN_FILES) tpl[name] = makeCitizen(gltfs[name]);
  const names = PEOPLE_FILES;
  const rand = rng(20261230);
  const list = [];
  const customers = [];
  let cit = 0;
  for (let i = 0; i < MAIN_COUNT && list.length < PEOPLE_MAX; i += 2) {
    const p = at(i);
    const reg = regionAt(p.x, p.z);
    if (!reg || !TOWN_NAMES.includes(reg.name)) continue;
    const chance = reg.name === 'town' ? 0.4 : 0.3;
    if (rand() > chance) continue;
    const nx = -p.tz;
    const nz = p.tx;
    const side = rand() < 0.5 ? -1 : 1;
    const off = ROAD_HALF + 1.6 + rand() * 2.4;
    const x = p.x + nx * side * off;
    const z = p.z + nz * side * off;
    const useCit = rand() < 0.7 && cit < CIT_MAX;
    const walker = rand() < 0.35;
    const ph = rand() * Math.PI * 2;
    const amp = 3 + rand() * 4;
    const yaw = walker ? p.heading : p.heading + (rand() < 0.5 ? 0 : Math.PI);
    let sp;
    if (useCit) {
      const name = CITIZEN_FILES[Math.floor(rand() * CITIZEN_FILES.length)];
      sp = spawnCitizen(tpl[name], x, groundY(x, z), z, yaw);
      cit++;
    } else {
      const name = names[Math.floor(rand() * names.length)];
      sp = spawn(tpl[name], tpl[name].clips, x, groundY(x, z), z, yaw);
      play(sp, walker ? 'walk' : 'idle', rand() * 2);
      sp.mixer.update(0);
    }
    scene.add(sp.inst);
    sp.walker = walker;
    sp.bx = x;
    sp.bz = z;
    sp.tx = p.tx;
    sp.tz = p.tz;
    sp.ph = ph;
    sp.amp = amp;
    sp.anim = rand();
    list.push(sp);
  }
  // Customers waiting at the delivery stops, each with a floating marker.
  for (const s of world.stops) {
    const dx = s.x - s.cx;
    const dz = s.z - s.cz;
    const cy = groundY(s.cx, s.cz);
    let c;
    if (cit < CIT_MAX) {
      c = spawnCitizen(tpl[CITIZEN_FILES[s.k % CITIZEN_FILES.length]], s.cx, cy, s.cz, Math.atan2(dx, dz));
      cit++;
    } else {
      const name = names[s.k % names.length];
      c = spawn(tpl[name], tpl[name].clips, s.cx, cy, s.cz, Math.atan2(dx, dz));
      play(c, 'idle', rand() * 2);
      c.mixer.update(0);
    }
    scene.add(c.inst);
    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.34, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.2), depthWrite: false })
    );
    marker.position.set(s.cx, cy + 2.5, s.cz);
    scene.add(marker);
    customers.push({ c, marker, cy, ph: rand() * 6, s });
  }
  return { list, customers, tpl, drawR2: DRAW_R * DRAW_R, animR2: ANIM_R * ANIM_R };
}

// Called every frame from the world update.
export function updatePeople(people, t, dt, carX, carZ) {
  if (!people) return;
  const { list, customers, drawR2, animR2 } = people;
  for (const p of list) {
    const dx = p.bx - carX;
    const dz = p.bz - carZ;
    const d2 = dx * dx + dz * dz;
    p.inst.visible = d2 < drawR2;
    if (!p.inst.visible) continue;
    let s = 0;
    if (p.walker) {
      s = Math.sin(t * WALK_W + p.ph) * p.amp;
      const ds = Math.cos(t * WALK_W + p.ph);
      const x = p.bx + p.tx * s;
      const z = p.bz + p.tz * s;
      p.inst.position.set(x, groundY(x, z), z);
      p.inst.rotation.y = Math.atan2(p.tx * ds, p.tz * ds);
    }
    if (d2 >= animR2) continue;
    if (p.cit) {
      posePed(p, p.walker ? s * GAIT_K + p.ph : 0, p.walker ? 1 : 0);
    } else {
      if (p.walker) play(p, 'walk');
      else play(p, 'idle', p.anim * 2);
      p.mixer.update(dt);
    }
  }
  for (const cu of customers) {
    const dx = cu.c.inst.position.x - carX;
    const dz = cu.c.inst.position.z - carZ;
    const d2 = dx * dx + dz * dz;
    cu.marker.visible = d2 < 500 * 500;
    cu.marker.rotation.y = t * 1.6 + cu.ph;
    cu.marker.position.y = cu.cy + 2.5 + Math.sin(t * 2.4 + cu.ph) * 0.14;
    if (d2 < animR2 && !cu.c.cit) cu.c.mixer.update(dt);
  }
}
