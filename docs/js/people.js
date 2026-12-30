// People in the world: the driver seated in the rickshaw, pedestrians in the village and the market,
// and waiting customers at the delivery stops with a floating marker. Stylised low-poly characters
// (Kenney Mini Characters 2.0, CC0). Every copy shares the same geometry and materials; only the
// nearby ones run an AnimationMixer, and far ones are hidden.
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
export const DRIVER_FILE = 'character-male-a';
const CLIP_NAMES = ['idle', 'walk', 'drive', 'sprint', 'jump', 'fall'];
const TARGET_H = 1.7; // metres, stylised adult height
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
  const names = PEOPLE_FILES;
  const rand = rng(20261230);
  const list = [];
  const customers = [];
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
    const name = names[Math.floor(rand() * names.length)];
    const walker = rand() < 0.35;
    const ph = rand() * Math.PI * 2;
    const amp = 3 + rand() * 4;
    const yaw = walker ? p.heading : p.heading + (rand() < 0.5 ? 0 : Math.PI);
    const sp = spawn(tpl[name], tpl[name].clips, x, groundY(x, z), z, yaw);
    scene.add(sp.inst);
    sp.walker = walker;
    sp.bx = x;
    sp.bz = z;
    sp.tx = p.tx;
    sp.tz = p.tz;
    sp.ph = ph;
    sp.amp = amp;
    sp.anim = rand();
    // Pose the copy once now, so far-away copies do not stand in the bind (T) pose
    play(sp, walker ? 'walk' : 'idle', sp.anim * 2);
    sp.mixer.update(0);
    list.push(sp);
  }
  // Customers waiting at the delivery stops, each with a floating marker.
  for (const s of world.stops) {
    const name = names[s.k % names.length];
    const dx = s.x - s.cx;
    const dz = s.z - s.cz;
    const cy = groundY(s.cx, s.cz);
    const c = spawn(tpl[name], tpl[name].clips, s.cx, cy, s.cz, Math.atan2(dx, dz));
    scene.add(c.inst);
    play(c, 'idle', rand() * 2);
    c.mixer.update(0);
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
    if (p.walker) {
      const s = Math.sin(t * WALK_W + p.ph) * p.amp;
      const ds = Math.cos(t * WALK_W + p.ph);
      const x = p.bx + p.tx * s;
      const z = p.bz + p.tz * s;
      p.inst.position.set(x, groundY(x, z), z);
      p.inst.rotation.y = Math.atan2(p.tx * ds, p.tz * ds);
    }
    if (d2 < animR2) {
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
    if (d2 < animR2) cu.c.mixer.update(dt);
  }
}
