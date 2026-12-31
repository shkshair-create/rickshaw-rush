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
export function spawnCitizen(template, x, y, z, yaw) {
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

// ---- Seated poses for realistic adults ----
// The bones are aimed rather than turned by fixed angles: each bone is turned so that it points at a
// target direction (in the character's own space, before it is placed). This works whatever the rig's
// axes are. Call these on a fresh copy (the instance at the origin, unrotated), then place it with seatAt.
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);
const _tmpV = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpQ = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion();
const _tmpQ3 = new THREE.Quaternion();

// Turn bone `name` so that the line to its child bone `child` points along dir (character space).
function aimBone(p, name, child, dir) {
  const b = p.bones[name];
  const c = p.bones[child];
  if (!b || !c) return;
  const inst = p.inst;
  inst.updateWorldMatrix(true, false);
  const pa = inst.worldToLocal(b.getWorldPosition(_tmpV));
  const pc = inst.worldToLocal(c.getWorldPosition(_tmpV2));
  const cur = pc.sub(pa).normalize();
  const want = dir.clone().normalize();
  if (cur.lengthSq() < 1e-8) return;
  const dq = _tmpQ.setFromUnitVectors(cur, want);
  inst.getWorldQuaternion(_tmpQ2);
  const qi = _tmpQ2.clone();
  const worldDelta = qi.clone().multiply(dq).multiply(qi.clone().invert());
  const bw = b.getWorldQuaternion(_tmpQ3.clone());
  const pw = b.parent.getWorldQuaternion(new THREE.Quaternion());
  b.quaternion.copy(pw.invert().multiply(worldDelta.multiply(bw)));
  b.updateWorldMatrix(false, true);
}

// Point the bone's child joint at a target position (character space).
function aimAt(p, name, child, target) {
  const b = p.bones[name];
  if (!b) return;
  p.inst.updateWorldMatrix(true, false);
  const pa = p.inst.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  aimBone(p, name, child, target.clone().sub(pa));
}

// Forward of the character (horizontal), from the heel to the ball of the foot.
function forwardOf(p) {
  const inst = p.inst;
  inst.updateWorldMatrix(true, false);
  const heel = inst.worldToLocal(p.bones.foot_l.getWorldPosition(new THREE.Vector3()));
  const toe = inst.worldToLocal(p.bones.ball_l.getWorldPosition(new THREE.Vector3()));
  const f = toe.sub(heel);
  f.y = 0;
  return f.lengthSq() > 1e-8 ? f.normalize() : new THREE.Vector3(0, 0, 1);
}

// Sit the adult on an invisible seat: back upright, thighs forward, feet flat on the floor.
// hands: 'lap' rests them on the thighs; 'wheel' puts them on the points wheelL / wheelR (character space).
export function sitPose(p, hands = 'lap', wheelL = null, wheelR = null) {
  const f = forwardOf(p);
  p.fwd = f.clone();
  aimBone(p, 'pelvis', 'spine_01', _up);
  aimBone(p, 'spine_01', 'spine_02', _up.clone().addScaledVector(f, -0.04).normalize());
  aimBone(p, 'spine_02', 'spine_03', _up);
  aimBone(p, 'spine_03', 'neck_01', _up);
  aimBone(p, 'neck_01', 'head', _up);
  for (const s of ['l', 'r']) {
    aimBone(p, 'thigh_' + s, 'calf_' + s, f.clone().addScaledVector(_down, 0.06));
    aimBone(p, 'calf_' + s, 'foot_' + s, _down);
    aimBone(p, 'foot_' + s, 'ball_' + s, f);
  }
  if (hands === 'wheel' && wheelL && wheelR) {
    handsOn(p, wheelL, wheelR);
  } else {
    for (const s of ['l', 'r']) {
      aimBone(p, 'upperarm_' + s, 'lowerarm_' + s, _down.clone().addScaledVector(f, 0.35));
      aimBone(p, 'lowerarm_' + s, 'hand_' + s, f.clone().addScaledVector(_down, 0.2));
    }
  }
}

// Put both hands on two points (character space). Called every frame by the steering wheel.
export function handsOn(p, wheelL, wheelR) {
  aimAt(p, 'upperarm_l', 'lowerarm_l', wheelL);
  aimAt(p, 'lowerarm_l', 'hand_l', wheelL);
  aimAt(p, 'upperarm_r', 'lowerarm_r', wheelR);
  aimAt(p, 'lowerarm_r', 'hand_r', wheelR);
}

// Place a sitting adult: the seat's centre (x, z) in the parent's space, the floor at floorY, facing yaw.
// Returns the instance's position; the pose must already be set.
export function seatAt(p, x, floorY, z, yaw) {
  const inst = p.inst;
  inst.position.set(0, 0, 0);
  inst.rotation.set(0, yaw, 0);
  inst.updateWorldMatrix(true, false);
  const pelvis = inst.worldToLocal(p.bones.pelvis.getWorldPosition(new THREE.Vector3()));
  const rotated = pelvis.clone().applyAxisAngle(_up, yaw);
  let low = Infinity;
  for (const n of ['foot_l', 'foot_r', 'ball_l', 'ball_r']) {
    const q = inst.worldToLocal(p.bones[n].getWorldPosition(new THREE.Vector3()));
    low = Math.min(low, q.y);
  }
  inst.position.set(x - rotated.x, floorY - low + CIT_FOOT * 0.5, z - rotated.z);
  inst.updateWorldMatrix(true, true);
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

// Seated passengers for a vehicle or carriage: one realistic adult on each seat (x, z in the parent's own metres,
// the floor at floorY), all facing the parent's +z. The adults load in buildPeople, which can come after the parent is
// built, so the request waits until then. key makes each passenger's look stable.
const seatJobs = [];
export function addSeatedPassengers(parent, key, seats, floorY) {
  seatJobs.push({ parent, key, seats, floorY });
  flushSeatJobs();
}
function flushSeatJobs() {
  if (!Object.keys(adults).length) return;
  while (seatJobs.length) {
    const j = seatJobs.shift();
    j.seats.forEach((s, i) => {
      const rig = spawnCitizen(adultTemplate(j.key + i), 0, 0, 0, 0);
      sitPose(rig, 'lap');
      seatAt(rig, s.x, j.floorY, s.z, 0);
      rig.inst.traverse((o) => { if (o.isMesh) o.userData.noCut = true; });
      j.parent.add(rig.inst);
    });
  }
}

// The realistic adult templates, filled by buildPeople. Cabins, the train and the buses take their passengers from here.
export const adults = {};
// A template for a passenger or driver: the same adult for the same key (a vehicle id, say), so the cars differ.
export function adultTemplate(key = '') {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return adults[CITIZEN_FILES[h % CITIZEN_FILES.length]];
}

// Pedestrians along the village and market streets, plus customers at the delivery stops.
export function buildPeople(scene, gltfs, world) {
  const tpl = {};
  for (const name of PEOPLE_FILES) tpl[name] = makeTemplate(gltfs[name]);
  for (const name of CITIZEN_FILES) {
    tpl[name] = makeCitizen(gltfs[name]);
    adults[name] = tpl[name];
  }
  flushSeatJobs(); // vehicles and carriages built before the adults were loaded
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
