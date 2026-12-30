// Traffic cars on the main loop, two-way: forward cars on the left lane, oncoming cars on the other side.
// Cars are Kenney Car Kit 3.1 models (CC0), scaled to a fixed length. They slow down behind slower cars
// and behind the rickshaw when it is ahead in their lane, and report a hit when they touch the rickshaw.
import * as THREE from 'three';
import { at, nearest, groundY, MAIN_COUNT, MAIN_LEN } from './track.js';

export const TRAFFIC_FILES = ['sedan', 'taxi', 'van', 'suv', 'hatchback-sports', 'delivery'];
// Driving stats for a traffic car once the rickshaw player gets into it (same shape as the garage vehicles).
export const TOWN_DEFS = {
  sedan: { id: 'town-sedan', name: 'Sedan', kind: 'traffic', len: 4.2, wheelR: 0.3, camBack: 7.6, camUp: 3.0, stats: { top: 38, boostTop: 52, accel: 12, boostAccel: 20, turn: 1.9, drain: 24, mass: 1.4 } },
  taxi: { id: 'town-taxi', name: 'Taxi', kind: 'traffic', len: 4.2, wheelR: 0.3, camBack: 7.6, camUp: 3.0, stats: { top: 36, boostTop: 50, accel: 11.5, boostAccel: 19, turn: 1.85, drain: 24, mass: 1.5 } },
  van: { id: 'town-van', name: 'Van', kind: 'traffic', len: 4.2, wheelR: 0.3, camBack: 8.0, camUp: 3.4, stats: { top: 30, boostTop: 42, accel: 9, boostAccel: 15, turn: 1.6, drain: 24, mass: 2.0 } },
  suv: { id: 'town-suv', name: 'SUV', kind: 'traffic', len: 4.2, wheelR: 0.3, camBack: 8.0, camUp: 3.4, stats: { top: 34, boostTop: 48, accel: 10.5, boostAccel: 17, turn: 1.65, drain: 24, mass: 2.0 } },
  'hatchback-sports': { id: 'town-hatch', name: 'Sports hatchback', kind: 'traffic', len: 4.2, wheelR: 0.3, camBack: 7.4, camUp: 2.8, stats: { top: 44, boostTop: 58, accel: 14, boostAccel: 22, turn: 2.0, drain: 25, mass: 1.2 } },
  delivery: { id: 'town-delivery', name: 'Delivery van', kind: 'traffic', len: 4.2, wheelR: 0.3, camBack: 8.0, camUp: 3.4, stats: { top: 30, boostTop: 42, accel: 9, boostAccel: 15, turn: 1.55, drain: 24, mass: 2.1 } },
};
const CAR_LEN = 4.2; // metres, longest side after scaling
const COUNT = 12; // cars on the loop
const LANE_OFF = 2.0; // metres from the road centre line (inside the asphalt, ROAD_HALF is 3.5)
const DRAW_R2 = 200 * 200; // farther cars are hidden
const HIT_R = 2.5; // centre distance that counts as a touch
const CRUISE = [7.5, 9.5, 11]; // m/s
const STEP = MAIN_LEN / MAIN_COUNT; // metres between loop samples
const FRONT_YAW = 0; // extra turn if a model faces backwards

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A car model scaled to CAR_LEN, with its longest side along z and its wheels on the ground.
export function makeCarTemplate(gltf) {
  const holder = new THREE.Group();
  holder.add(gltf.scene);
  holder.updateMatrixWorld(true);
  const s0 = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
  holder.rotation.y = s0.x > s0.z ? Math.PI / 2 : 0;
  holder.updateMatrixWorld(true);
  const s1 = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
  holder.scale.setScalar(CAR_LEN / Math.max(s1.x, s1.z));
  holder.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(holder);
  const c = b.getCenter(new THREE.Vector3());
  holder.position.set(-c.x, -b.min.y, -c.z);
  holder.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
    }
  });
  return holder;
}

// Position and tangent on the loop at a distance s (metres), wrapped to the loop length.
function sample(s) {
  let f = s / STEP;
  f = ((f % MAIN_COUNT) + MAIN_COUNT) % MAIN_COUNT;
  const k = Math.floor(f);
  const fr = f - k;
  const a = at(k);
  const b = at((k + 1) % MAIN_COUNT);
  return { x: a.x + (b.x - a.x) * fr, z: a.z + (b.z - a.z) * fr, tx: a.tx, tz: a.tz };
}

// Metres from a to b going in direction dir (0..MAIN_LEN).
function aheadGap(from, to, dir) {
  const g = (to - from) * dir;
  return ((g % MAIN_LEN) + MAIN_LEN) % MAIN_LEN;
}

export function buildTraffic(scene, gltfs) {
  const templates = {};
  for (const name of TRAFFIC_FILES) templates[name] = makeCarTemplate(gltfs[name]);
  const rand = rng(7331);
  const list = [];
  const gone = []; // cars taken by the player this round, back on the road at the next reset
  for (let i = 0; i < COUNT; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const name = TRAFFIC_FILES[i % TRAFFIC_FILES.length];
    const root = new THREE.Group();
    root.add(templates[name].clone(true));
    scene.add(root);
    const k = Math.floor(i / 2);
    list.push({
      root,
      dir,
      s: MAIN_LEN * (0.1 + 0.8 * (k / (COUNT / 2))) + rand() * 30,
      v: 0,
      cruise: CRUISE[Math.floor(rand() * CRUISE.length)],
      cool: 0,
      off: 0, // sideways push from a heavy vehicle, metres
      kick: 0, // sideways speed of that push, m/s
      pull: 0, // seconds left of a pull-over (the car slows to a stop)
      name,
      x: 0,
      z: 0,
    });
  }
  const tr = { list, reset, update, place, take, pull };

  // The player flags a car down: it brakes to a stop for a few seconds
  function pull(c, secs) {
    c.pull = Math.max(c.pull, secs);
  }

  // The player gets into a car: it leaves the traffic and a fresh copy of its model is returned.
  function take(c) {
    const i = list.indexOf(c);
    if (i < 0) return null;
    list.splice(i, 1);
    gone.push(c);
    scene.remove(c.root);
    c.root.visible = false;
    return templates[c.name].clone(true);
  }

  function place(c) {
    const p = sample(c.s);
    const fx = c.dir * p.tx;
    const fz = c.dir * p.tz;
    // left-hand normal of the track tangent; the oncoming lane sits on the other side
    const lane = LANE_OFF + c.off;
    c.nx = -p.tz * c.dir; // unit normal of the lane, for the sideways push
    c.nz = p.tx * c.dir;
    c.x = p.x + c.nx * lane;
    c.z = p.z + c.nz * lane;
    c.root.position.set(c.x, groundY(c.x, c.z), c.z);
    c.root.rotation.y = Math.atan2(fx, fz) + FRONT_YAW;
  }

  function reset() {
    while (gone.length) {
      const c = gone.pop();
      c.root.visible = true;
      scene.add(c.root);
      list.push(c);
    }
    for (const c of list) {
      c.pull = 0;
      c.v = c.cruise * 0.6;
      c.cool = 0;
      place(c);
    }
  }

  // Advance the cars and return the list of hits with the rickshaw this frame.
  // heavy: the rickshaw is a truck or bus, so a touch pushes the car sideways instead of only stopping it.
  function update(dt, px, pz, pSpeed, heavy = false) {
    const hits = [];
    const near = nearest(px, pz);
    const onLoop = near.i >= 0 && near.i < MAIN_COUNT && near.d < 6;
    let pS = 0;
    let pLane = 0;
    if (onLoop) {
      const a = at(near.i);
      pS = near.i * STEP;
      const lat = (px - a.x) * -a.tz + (pz - a.z) * a.tx;
      pLane = lat >= 0 ? 1 : -1;
    }
    for (const c of list) {
      let target = c.cruise;
      if (c.pull > 0) {
        c.pull -= dt;
        target = 0;
      }
      for (const o of list) {
        if (o === c || o.dir !== c.dir) continue;
        const gap = aheadGap(c.s, o.s, c.dir);
        if (gap < 10) target = Math.min(target, o.v);
        if (gap < 4) target = 0;
      }
      if (onLoop && pLane === c.dir) {
        const gap = aheadGap(c.s, pS, c.dir);
        if (gap < 14) target = Math.min(target, Math.max(0, pSpeed - 1));
        if (gap < 6) target = 0;
      }
      const rate = target < c.v ? 4 : 1.5;
      c.v += (target - c.v) * Math.min(1, dt * rate);
      c.s += c.dir * c.v * dt;
      c.cool = Math.max(0, c.cool - dt);
      // Pushed car drifts out of the way, then settles back into its lane
      if (Math.abs(c.kick) > 0.01) {
        c.off += c.kick * dt;
        c.kick *= Math.exp(-5 * dt);
      } else {
        c.off *= Math.exp(-1.5 * dt);
      }
      c.off = Math.max(-4, Math.min(4, c.off));
      place(c);
      const dx = c.x - px;
      const dz = c.z - pz;
      const d2 = dx * dx + dz * dz;
      c.root.visible = d2 < DRAW_R2;
      if (d2 < HIT_R * HIT_R && c.cool <= 0) {
        c.cool = 1.6;
        hits.push({ x: c.x, z: c.z, dir: c.dir });
        if (heavy) {
          // Push the car to the side of its lane it is already on, away from the big vehicle
          const side = (c.x - px) * c.nx + (c.z - pz) * c.nz >= 0 ? 1 : -1;
          c.kick = side * 3.2;
          c.cool = 2.5;
        }
      }
    }
    return hits;
  }

  reset();
  return tr;
}

