// Railway: a straight line across the western plain (rails, sleepers, ballast), a station with platform,
// canopy, ticket office, benches and signs, a level crossing where the line crosses the main road,
// a depot at each end and a train that shuttles between the depots, stopping at the station both ways.
// Everything is built in code (no free CC0 train or station model was found). Passengers can board
// on foot with E while the train is stopped at the station, ride with a window view, and get off at the station.
import * as THREE from 'three';
import { groundY } from './track.js';
import { makeTemplate, spawn, play, PEOPLE_FILES, addSeatedPassengers } from './people.js';

const HEAD = -2.57; // line direction, same convention as the road headings (x = sin, z = cos)
// u runs along the line, v across it (the main road runs along v at the crossing)
export const RAIL = { cx: -697, cz: 80, ux: Math.cos(HEAD), uz: -Math.sin(HEAD), vx: Math.sin(HEAD), vz: Math.cos(HEAD) };
const D0 = -470; // west depot (the line runs inside the depots beyond the rails)
const D1 = 470; // east depot
const CAR = 17; // metres from one car's centre to the next
const CARS = 5; // locomotive plus four coaches
// Seats inside a coach (metres, car space; z is the direction of travel). The car floor top is at 0.5.
// Three seats hold passengers; the one at the window on the left is kept free for the player.
const TRAIN_FLOOR = 0.5;
const TRAIN_SEATS = [{ x: 0.85, z: -3 }, { x: -0.85, z: -3 }, { x: 0.85, z: 3 }];
const RIDE_SEAT = { x: -0.85, z: 3 };
const VMAX = 13; // m/s
const PLAT = { d0: 90, d1: 210, e0: 2.5, e1: 6.5 };
const STOPS = { E: 200, W: 100 }; // the head of the train stops here going east / west
const LEGS = [
  { to: STOPS.E, dwell: 16, stop: 'E' },
  { to: D1, dwell: 12, hide: true }, // into the east depot
  { to: STOPS.W, dwell: 16, stop: 'W' },
  { to: D0, dwell: 12, hide: true }, // into the west depot
];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Point at d metres along the line and e metres across it
export function P(d, e) {
  return { x: RAIL.cx + RAIL.ux * d + RAIL.vx * e, z: RAIL.cz + RAIL.uz * d + RAIL.vz * e };
}

// Props and other scenery keep out of the line, the station and the crossing
export function inRailCorridor(x, z) {
  const dx = x - RAIL.cx;
  const dz = z - RAIL.cz;
  return Math.abs(dx * RAIL.ux + dz * RAIL.uz) < 490 && Math.abs(dx * RAIL.vx + dz * RAIL.vz) < 11;
}

const yawU = Math.atan2(RAIL.ux, RAIL.uz); // a box's long (z) axis along the line
const yawV = Math.atan2(RAIL.vx, RAIL.vz); // a box's long (z) axis across the line

function signTexture(lines, bg, fg) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = fg;
  g.font = 'bold 54px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((t, i) => g.fillText(t, 256, (i + 0.5) * (128 / lines.length)));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Which side of the car (local +x or -x) faces the platform (across the line, +v)
function platformSide(car) {
  const a = car.localToWorld(new THREE.Vector3(0, 0, 0));
  const b = car.localToWorld(new THREE.Vector3(1, 0, 0));
  return (b.x - a.x) * RAIL.vx + (b.z - a.z) * RAIL.vz >= 0 ? 1 : -1;
}

export function buildRailway(scene, assets) {
  const root = new THREE.Group();
  scene.add(root);
  const N = D1 - D0 + 1;
  // Track height along the line: the highest ground under the track, plus the ballast
  const TY = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const d = D0 + i;
    let m = -1e9;
    for (let k = -6; k <= 6; k += 3) {
      const p = P(d + k, 0);
      m = Math.max(m, groundY(p.x, p.z));
    }
    TY[i] = m + 0.3;
  }
  const trackY = (d) => {
    const f = clamp(d - D0, 0, N - 1.001);
    const i = Math.floor(f);
    const t = f - i;
    return TY[i] * (1 - t) + TY[i + 1] * t;
  };
  const gAt = (d, e) => {
    const p = P(d, e);
    return groundY(p.x, p.z);
  };

  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.05, ...o });
  const M = {
    rail: std(0x9aa0a8, { metalness: 0.6, roughness: 0.35 }),
    sleeper: std(0x6b4f35),
    ballast: std(0xa39a88),
    concrete: std(0xc9c3b4),
    platform: std(0xb8b2a2),
    steel: std(0x44515e, { metalness: 0.4 }),
    red: std(0xa8382c),
    cream: std(0xe9e1c9),
    blue: std(0x2f649a),
    dark: std(0x22262c),
    roof: std(0x6f7a84),
    glass: new THREE.MeshStandardMaterial({ color: 0xa8dcef, roughness: 0.15, transparent: true, opacity: 0.32, depthWrite: false }),
    seat: std(0x3d5a80, { roughness: 0.85 }),
    lampOff: std(0x5a1a14),
    lampOn: new THREE.MeshStandardMaterial({ color: 0xff3324, emissive: 0xff2a14, emissiveIntensity: 2.2 }),
    white: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 1.5 }),
  };
  const box = (w, h, d, m, x, y, z, parent, yaw = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const sign = (lines, bg, fg, w, h, x, y, z, normalYaw, parent) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: signTexture(lines, bg, fg), roughness: 0.6, side: THREE.DoubleSide })
    );
    m.position.set(x, y, z);
    m.rotation.y = normalYaw;
    parent.add(m);
    return m;
  };

  // ---- Track: rails, sleepers and ballast, all instanced ----
  const segN = Math.floor((D1 - D0) / 4);
  const railI = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 0.16, 4.1), M.rail, segN * 2);
  const sleepN = Math.floor((D1 - D0) / 0.6);
  const sleepI = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.16, 2.6), M.sleeper, sleepN);
  const ballI = new THREE.InstancedMesh(new THREE.BoxGeometry(4.4, 1, 4.0), M.ballast, segN);
  const dm = new THREE.Object3D();
  let ri = 0;
  let bi = 0;
  for (let s = 0; s < segN; s++) {
    const d = D0 + s * 4 + 2;
    const ty = trackY(d);
    for (const e of [-0.72, 0.72]) {
      const p = P(d, e);
      dm.position.set(p.x, ty + 0.08, p.z);
      dm.rotation.set(0, yawU, 0);
      dm.scale.set(1, 1, 1);
      dm.updateMatrix();
      railI.setMatrixAt(ri++, dm.matrix);
    }
    const p = P(d, 0);
    const top = ty - 0.1;
    const hmin = Math.min(gAt(d, -2.2), gAt(d, 2.2), gAt(d, 0));
    const h = Math.max(0.2, top - hmin + 0.3);
    dm.position.set(p.x, top - h / 2, p.z);
    dm.rotation.set(0, yawU, 0);
    dm.scale.set(1, h, 1);
    dm.updateMatrix();
    ballI.setMatrixAt(bi++, dm.matrix);
  }
  let si = 0;
  for (let d = D0 + 0.3; d < D1 && si < sleepN; d += 0.6) {
    const p = P(d, 0);
    dm.position.set(p.x, trackY(d) - 0.02, p.z);
    dm.rotation.set(0, yawV, 0);
    dm.scale.set(1, 1, 1);
    dm.updateMatrix();
    sleepI.setMatrixAt(si++, dm.matrix);
  }
  for (const im of [railI, sleepI, ballI]) {
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = true;
    im.receiveShadow = true;
    root.add(im);
  }

  // ---- Platform, canopy, benches, ticket office ----
  let gmax = -1e9;
  let gmin = 1e9;
  for (let d = PLAT.d0; d <= PLAT.d1; d += 10) {
    for (let e = PLAT.e0; e <= PLAT.e1; e += 1) {
      const g = gAt(d, e);
      gmax = Math.max(gmax, g);
      gmin = Math.min(gmin, g);
    }
  }
  const platTop = Math.max(trackY((PLAT.d0 + PLAT.d1) / 2) + 0.5, gmax + 0.25);
  const pmid = P((PLAT.d0 + PLAT.d1) / 2, (PLAT.e0 + PLAT.e1) / 2);
  const ph = platTop - (gmin - 0.6);
  box(PLAT.e1 - PLAT.e0, ph, PLAT.d1 - PLAT.d0, M.platform, pmid.x, platTop - ph / 2, pmid.z, root, yawU);
  const roofY = platTop + 3.6;
  const cmid = P((PLAT.d0 + PLAT.d1) / 2, 4.5);
  box(6.4, 0.3, PLAT.d1 - PLAT.d0, M.roof, cmid.x, roofY, cmid.z, root, yawU);
  for (let k = 0; k < 5; k++) {
    for (const e of [2.6, 6.4]) {
      const p = P(PLAT.d0 + 5 + k * 27.5, e);
      box(0.2, roofY - platTop, 0.2, M.steel, p.x, platTop + (roofY - platTop) / 2, p.z, root);
    }
  }
  for (const d of [120, 140, 170, 190]) {
    const p = P(d, 5.7);
    box(0.5, 0.08, 1.6, M.dark, p.x, platTop + 0.45, p.z, root, yawU);
    const b = P(d, 6.25);
    box(0.08, 0.5, 1.6, M.dark, b.x, platTop + 0.75, b.z, root, yawU);
  }
  const sp = P(PLAT.d0 + 6, 2.0); // platform name board, read from the platform
  sign(['PLATFORM 1'], '#1f3b5c', '#ffffff', 2.4, 0.6, sp.x, platTop + 2.4, sp.z, Math.atan2(RAIL.vx, RAIL.vz), root);
  const ticket = P(40, 12);
  const tg = gAt(40, 12);
  box(10, 4, 6, M.cream, ticket.x, tg + 2, ticket.z, root, yawU);
  box(10.2, 0.3, 6.4, M.roof, ticket.x, tg + 4.15, ticket.z, root, yawU);
  const tf = P(40, 8.9);
  sign(['GAON STATION', 'Tikat / Ticket'], '#f4efe2', '#1b2b3a', 4.6, 1.2, tf.x, tg + 3.0, tf.z, Math.atan2(-RAIL.vx, -RAIL.vz), root);

  // ---- Depots at both ends (open towards the line) ----
  for (const [a, b] of [[428, 485], [-485, -428]]) {
    const mid = (a + b) / 2;
    const base = gAt(mid, 0);
    const len = Math.abs(b - a);
    const c = P(mid, 0);
    box(11, 7, 0.4, M.concrete, P(b, 0).x, base + 3.5, P(b, 0).z, root, yawU);
    for (const e of [-5.5, 5.5]) {
      const q = P(mid, e);
      box(0.4, 7, len, M.concrete, q.x, base + 3.5, q.z, root, yawU);
    }
    box(11.6, 0.4, len, M.roof, c.x, base + 7.2, c.z, root, yawU);
  }

  // ---- Level crossing: barrier arms across the road on both sides, warning lights ----
  const arms = [];
  const lamps = [];
  for (const s of [-8, 8]) {
    const pv = P(-3.5, s);
    const y = gAt(-3.5, s);
    const outer = new THREE.Group();
    outer.position.set(pv.x, y + 1.1, pv.z);
    outer.rotation.y = yawU;
    root.add(outer);
    box(0.25, 1.2, 0.25, M.steel, 0, -0.6, 0, outer);
    const inner = new THREE.Group();
    outer.add(inner);
    box(0.14, 0.14, 7.6, M.cream, 0, 0, 3.8, inner);
    box(0.16, 0.16, 1.2, M.red, 0, 0, 1.4, inner);
    inner.rotation.x = -1.35; // open: raised
    arms.push(inner);
    const lp = P(-5.0, s * 1.2);
    const ly = gAt(-5.0, s * 1.2);
    box(0.14, 3.2, 0.14, M.steel, lp.x, ly + 1.6, lp.z, root);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), M.lampOff);
    lamp.position.set(lp.x, ly + 3.35, lp.z);
    root.add(lamp);
    lamps.push(lamp);
  }

  // ---- Passengers waiting on the platform (the same CC0 characters as the rest of the game) ----
  const names = PEOPLE_FILES.filter((n) => assets.people && assets.people[n]).slice(0, 2);
  const tpls = names.map((n) => {
    const src = assets.people[n];
    return makeTemplate({ scene: src.scene.clone(true), animations: src.animations });
  });
  const rigs = [];
  const facing = Math.atan2(-RAIL.vx, -RAIL.vz); // towards the line
  if (tpls.length) {
    for (let i = 0; i < 6; i++) {
      const tpl = tpls[i % tpls.length];
      const p = P(112 + i * 16, 4.4);
      const rig = spawn(tpl, tpl.clips, p.x, platTop, p.z, facing + (i % 2 ? 0.3 : -0.2));
      root.add(rig.inst);
      play(rig, 'idle');
      rigs.push(rig);
    }
  }

  // ---- Train: a locomotive and coaches, built along local +z (the direction of travel) ----
  function buildCar(loco) {
    const g = new THREE.Group();
    const body = loco ? M.red : M.cream;
    const trim = loco ? M.dark : M.blue;
    box(2.9, 0.12, 16, M.dark, 0, 0.44, 0, g);
    for (const s of [-1, 1]) {
      const x = s * 1.45;
      box(0.1, 0.8, 16, body, x, 0.9, 0, g);
      box(0.1, 0.6, 16, body, x, 3.0, 0, g);
      box(0.06, 0.12, 16, trim, s * 1.5, 1.35, 0, g);
      for (const z of [-8, -4, 0, 4, 8]) box(0.14, 1.4, 0.26, body, x, 2.0, z, g);
      for (const z of [-6, -2, 2, 6]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.4, 3.6), M.glass);
        w.position.set(x, 2.0, z);
        g.add(w);
      }
    }
    box(3.1, 0.22, 16.2, M.roof, 0, 3.4, 0, g);
    box(2.9, 2.8, 0.1, body, 0, 1.9, 8, g);
    box(2.9, 2.8, 0.1, body, 0, 1.9, -8, g);
    for (const z of [-5.5, 5.5]) box(2.2, 0.5, 1.2, M.dark, 0, 0.15, z, g);
    if (!loco) {
      // Bench seats, the same proportions as the bus: cushion at the floor plus 0.4, back behind the sitter.
      for (const s of [...TRAIN_SEATS, RIDE_SEAT]) {
        box(0.42, 0.1, 0.42, M.seat, s.x, TRAIN_FLOOR + 0.4, s.z, g);
        box(0.42, 0.7, 0.08, M.seat, s.x, TRAIN_FLOOR + 0.75, s.z - 0.2, g);
      }
    }
    if (loco) {
      box(2.6, 1.3, 3.0, M.dark, 0, 0.95, 9.5, g);
      const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 1.4, 8), M.dark);
      ch.position.set(0, 4.1, 5);
      g.add(ch);
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), M.white);
      hl.position.set(0, 1.9, 11.0);
      g.add(hl);
    }
    return g;
  }
  const cars = [];
  for (let k = 0; k < CARS; k++) {
    const c = buildCar(k === 0);
    if (k > 0) addSeatedPassengers(c, 'train' + k, TRAIN_SEATS, TRAIN_FLOOR); // the locomotive has a cab, no seats
    root.add(c);
    cars.push(c);
  }

  // ---- The schedule state ----
  const st = {
    head: D0,
    dir: 1,
    speed: 0,
    leg: 0,
    phase: 'dwell',
    timer: 4,
    hidden: true,
    atStop: null,
    riding: false,
    rideCar: 0,
  };
  const events = [];

  const rw = {
    events,
    get riding() {
      return st.riding;
    },
    // Advance the train, the barrier and the passengers. Returns the events of this frame.
    update(dt, t) {
      events.length = 0;
      if (st.phase === 'dwell') {
        st.timer -= dt;
        if (st.timer <= 0) {
          st.dir = Math.sign(LEGS[st.leg].to - st.head) || 1;
          st.phase = 'move';
          st.hidden = false;
          st.atStop = null;
        }
      } else {
        const L = LEGS[st.leg];
        const dist = Math.abs(L.to - st.head);
        const want = Math.min(VMAX, 0.45 * dist + 0.8);
        const acc = want > st.speed ? 1.2 : 2.5;
        st.speed += clamp(want - st.speed, -acc * dt, acc * dt);
        const step = Math.min(dist, st.speed * dt);
        st.head += st.dir * step;
        if (Math.abs(L.to - st.head) < 0.01) {
          st.head = L.to;
          st.speed = 0;
          st.phase = 'dwell';
          st.timer = L.dwell;
          if (L.stop) {
            st.atStop = L.stop;
            events.push({ type: 'stop', stop: L.stop });
          }
          if (L.hide) {
            st.hidden = true;
            if (st.riding) {
              // The depot is no place to ride: the passenger gets off beside it
              st.riding = false;
              const q = P(st.dir > 0 ? 440 : -440, 8);
              events.push({ type: 'dismount', x: q.x, y: groundY(q.x, q.z), z: q.z });
            }
          }
          st.leg = (st.leg + 1) % LEGS.length;
        }
      }
      // Barrier: down while the train is within 150 m of the crossing
      const near = !st.hidden && Math.abs(st.head) < 150;
      for (const a of arms) a.rotation.x += ((near ? 0 : -1.35) - a.rotation.x) * (1 - Math.exp(-4 * dt));
      const on = near && Math.floor(t * 2) % 2 === 0;
      for (const l of lamps) l.material = on ? M.lampOn : M.lampOff;
      // Cars follow the head (the locomotive) and sit on the track height
      for (let k = 0; k < CARS; k++) {
        const dc = st.head - st.dir * (CAR * k + 8);
        const p = P(dc, 0);
        const c = cars[k];
        c.position.set(p.x, trackY(dc) - 0.22, p.z);
        c.rotation.y = Math.atan2(st.dir * RAIL.ux, st.dir * RAIL.uz);
        c.visible = !st.hidden;
        c.updateMatrixWorld(true);
      }
      for (const r of rigs) r.mixer.update(dt);
      return events;
    },
    // Where the ground is a platform: its top height, else null (the character stands on the ground)
    floorAt(x, z) {
      const dx = x - RAIL.cx;
      const dz = z - RAIL.cz;
      const d = dx * RAIL.ux + dz * RAIL.uz;
      const e = dx * RAIL.vx + dz * RAIL.vz;
      return d >= PLAT.d0 && d <= PLAT.d1 && e >= PLAT.e0 && e <= PLAT.e1 ? platTop : null;
    },
    // A passenger can board when the train is stopped at the station and the character is close to a door
    doorNear(x, z) {
      if (!st.atStop || st.hidden || st.phase !== 'dwell') return null;
      for (let k = 0; k < CARS; k++) {
        const c = cars[k];
        const sgn = platformSide(c);
        const door = c.localToWorld(new THREE.Vector3(sgn * 1.45, 0.5, 0));
        const spot = { x: door.x + RAIL.vx * 2.6, z: door.z + RAIL.vz * 2.6 };
        if (Math.hypot(spot.x - x, spot.z - z) < 3.2) return { car: k, x: spot.x, z: spot.z };
      }
      return null;
    },
    info() {
      return { head: +st.head.toFixed(1), dir: st.dir, phase: st.phase, hidden: st.hidden, atStop: st.atStop, riding: st.riding, leg: st.leg, speed: +st.speed.toFixed(2) };
    },
    carNode(k) { return cars[k]; }, // the car's group, for the QA shots
    // Where a passenger stands beside car k's platform-side door
    doorSpot(k) {
      const c = cars[k];
      const door = c.localToWorld(new THREE.Vector3(platformSide(c) * 1.45, 0.5, 0));
      return { x: door.x + RAIL.vx * 2.6, z: door.z + RAIL.vz * 2.6, y: platTop };
    },
    canExit() {
      return st.riding && !!st.atStop && st.phase === 'dwell' && !st.hidden;
    },
    // Board car k. Returns the yaw of the window view (the camera turns from here).
    board(k) {
      st.riding = true;
      st.rideCar = k;
      return this.windowYaw();
    },
    windowYaw() {
      const c = cars[st.rideCar];
      const a = c.localToWorld(new THREE.Vector3(0, 0, 0));
      const b = c.localToWorld(new THREE.Vector3(1, 0, 0));
      return Math.atan2(b.x - a.x, b.z - a.z);
    },
    // Get off at the platform: the place to stand, or null if the train is moving
    exitRide() {
      if (!this.canExit()) return null;
      const c = cars[st.rideCar];
      const sgn = platformSide(c);
      const door = c.localToWorld(new THREE.Vector3(sgn * 1.45, 0.5, 0));
      st.riding = false;
      const x = door.x + RAIL.vx * 2.6;
      const z = door.z + RAIL.vz * 2.6;
      return { x, y: platTop, z };
    },
    // Keep the character inside the car while riding
    syncRider(foot) {
      const c = cars[st.rideCar];
      const p = c.localToWorld(new THREE.Vector3(RIDE_SEAT.x, TRAIN_FLOOR, RIDE_SEAT.z));
      foot.x = p.x;
      foot.y = p.y;
      foot.z = p.z;
      foot.fixedY = p.y;
      foot.vy = 0;
      foot.grounded = true;
      foot.speed = 0;
      foot.heading = c.rotation.y; // facing the way the train goes
      foot.state = 'drive'; // seated (the same seated pose as a driver in a car)
    },
    // Window view: the camera sits in the car and looks out of the side window, turned by the drag
    placeCamera(camera, footYaw) {
      const c = cars[st.rideCar];
      const eye = c.localToWorld(new THREE.Vector3(0, 2.0, 0));
      const side = c.localToWorld(new THREE.Vector3(1, 2.0, 0));
      const base = Math.atan2(side.x - eye.x, side.z - eye.z);
      const yaw = base + clamp(wrap(footYaw - base), -1.3, 1.3);
      camera.position.copy(eye);
      camera.lookAt(eye.x + Math.sin(yaw) * 20, eye.y - 0.4, eye.z + Math.cos(yaw) * 20);
      camera.fov = 66;
      camera.updateProjectionMatrix();
    },
    // Is (x, z) inside a car of the moving train (on the track, between the car ends)?
    hitAt(x, z) {
      if (st.hidden) return false;
      const dx = x - RAIL.cx;
      const dz = z - RAIL.cz;
      const d = dx * RAIL.ux + dz * RAIL.uz;
      const e = dx * RAIL.vx + dz * RAIL.vz;
      if (Math.abs(e) > 1.9) return false;
      for (let k = 0; k < CARS; k++) {
        const dc = st.head - st.dir * (CAR * k + 8);
        if (Math.abs(d - dc) < 8.3) return true;
      }
      return false;
    },
    // The nearest car centre to (x, z) on the line, to push a person away from
    centerNear(x, z) {
      const dx = x - RAIL.cx;
      const dz = z - RAIL.cz;
      const d = dx * RAIL.ux + dz * RAIL.uz;
      let best = null;
      for (let k = 0; k < CARS; k++) {
        const dc = st.head - st.dir * (CAR * k + 8);
        if (!best || Math.abs(d - dc) < Math.abs(d - best)) best = dc;
      }
      return P(best, 0);
    },
    // Stop riding (used when a new round starts)
    stopRide() {
      st.riding = false;
    },
    // A short line for the on-screen prompt
    stateText() {
      if (st.riding) return st.atStop && st.phase === 'dwell' ? 'Press E to get off' : 'Gaadi chal rahi hai';
      if (st.atStop && st.phase === 'dwell' && !st.hidden) return 'Press E to board train';
      return '';
    },
  };
  return rw;
}
