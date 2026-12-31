// Vehicles you can drive or unlock: auto rickshaw, luxury sedan, supercar, luxury SUV, pickup, cargo truck and city bus.
// Car bodies come from the Kenney Car Kit (CC0) GLB files. The sedan, supercar and SUV get a glossy clear-coat paint,
// dark tyres with chrome hubs, glowing lamps and (supercar) a coloured underglow. The cargo truck and the bus are built
// here from boxes and cylinders. Every vehicle has wheels that spin and steer. Forward is +z.
import * as THREE from 'three';
import { addSeatedPassengers } from './people.js';

export const VEHICLE_FILES = ['sedan-sports', 'suv-luxury', 'race-future', 'truck-flat', 'police', 'mountain-bike'];

// stats: top / boostTop in m/s, accel and boostAccel in m/s^2, turn in rad/s at full lock, drain = boost use per second,
// mass drives the weight effects (slower turning, traffic ploughing). Upgrades add on top of these.
export const VEHICLES = [
  {
    id: 'rickshaw', name: 'Auto rickshaw', price: 0, kind: 'rickshaw', len: 2.8, wheelR: 0.3, camBack: 7.2, camUp: 3.1,
    stats: { top: 32, boostTop: 50, accel: 10.5, boostAccel: 19, turn: 1.85, drain: 24, mass: 1.0 },
    desc: 'Halki gaadi. Gali mein aasaani se mudti hai.',
  },
  {
    id: 'sedan', name: 'Luxury sedan', price: 200, kind: 'kenney', model: 'sedan-sports', len: 4.6, wheelR: 0.3,
    paint: 0xf2efe6, glow: 0xbfe9ff, camBack: 8.2, camUp: 3.0,
    stats: { top: 40, boostTop: 56, accel: 13, boostAccel: 22, turn: 1.9, drain: 24, mass: 1.5 },
    desc: 'Safed chamakdaar sedan, chrome pahiye aur roshni wali headlights.',
  },
  {
    id: 'supercar', name: 'Supercar', price: 700, kind: 'kenney', model: 'race-future', len: 4.4, wheelR: 0.3,
    paint: 0xe0202c, glow: 0x6ff0ff, under: 0x2fd6ff, camBack: 8.0, camUp: 2.6,
    stats: { top: 50, boostTop: 70, accel: 17, boostAccel: 25, turn: 2.0, drain: 26, mass: 1.7 },
    desc: 'Sabse tez. Neeche neon roshni, boost bhi zyada.',
  },
  {
    id: 'suv', name: 'Luxury SUV', price: 400, kind: 'kenney', model: 'suv-luxury', len: 5.0, wheelR: 0.3,
    paint: 0x2a3446, glow: 0xffe2b0, camBack: 8.6, camUp: 3.6,
    stats: { top: 34, boostTop: 48, accel: 11, boostAccel: 17, turn: 1.6, drain: 24, mass: 2.3 },
    desc: 'Bada aur shaan wala. Mod par thoda dheere mudta hai.',
  },
  {
    id: 'pickup', name: 'Pickup truck', price: 300, kind: 'kenney', model: 'truck-flat', len: 5.2, wheelR: 0.3,
    paint: 0xe8a13a, glow: 0xffe2b0, camBack: 8.6, camUp: 3.6,
    stats: { top: 32, boostTop: 46, accel: 9, boostAccel: 15, turn: 1.5, drain: 24, mass: 2.4 },
    desc: 'Pickup. Saman dhoh leti hai, kachche raaste par achhi chalti hai.',
  },
  {
    id: 'truck', name: 'Cargo truck', price: 600, kind: 'truck', len: 10, wheelR: 0.55, camBack: 12, camUp: 4.8,
    stats: { top: 24, boostTop: 33, accel: 5.5, boostAccel: 8, turn: 1.2, drain: 22, mass: 5.0 },
    desc: 'Bhaari truck. Dhire chalti hai, par gaadiyon ko dhakka dekar hata deti hai.',
  },
  {
    id: 'bus', name: 'City bus', price: 800, kind: 'bus', len: 11, wheelR: 0.5, camBack: 13, camUp: 5.0,
    stats: { top: 22, boostTop: 31, accel: 4.8, boostAccel: 7, turn: 1.2, drain: 22, mass: 5.5 },
    desc: 'Sabse bhari. Traffic ko seedha cheerti hai, mod dheere lene padte hain.',
  },
];
export const VEHICLE_BY_ID = Object.fromEntries(VEHICLES.map((v) => [v.id, v]));
// A bike you can ride but not buy in the garage: it stands beside the village road (see main.js). CC0 mountain bike model from Mint.gg.
export const BIKE = {
  id: 'bike', name: 'Mountain bike', price: 0, kind: 'bike', model: 'mountain-bike', len: 1.9, wheelR: 0.33, camBack: 5.2, camUp: 2.4,
  stats: { top: 30, boostTop: 42, accel: 11, boostAccel: 16, turn: 2.3, drain: 24, mass: 0.7 },
  desc: 'Pahadi cycle. Halki hai aur tez mudti hai.',
};
VEHICLE_BY_ID.bike = BIKE;

const RUBBER = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.85, metalness: 0 });
const CHROME = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.16, metalness: 1 });
const HEAD_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.2) });
const TAIL_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.22, 0.14) });
const LAMP_GEO = new THREE.SphereGeometry(0.16, 12, 8);
const HUB_GEO = new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12);
const GLASS = new THREE.MeshPhysicalMaterial({ color: 0x141c26, metalness: 0.2, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.5 });
const STRIPE = new THREE.MeshPhysicalMaterial({ color: 0x2456c4, metalness: 0.2, roughness: 0.3, clearcoat: 1 });

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Glossy clear-coat paint. src is the original material (its palette map is kept), or null for a plain colour.
function paint(src, color, metalness = 0.35, roughness = 0.3) {
  return new THREE.MeshPhysicalMaterial({
    map: src && src.map ? src.map : null,
    color: new THREE.Color(color),
    metalness,
    roughness,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.25,
  });
}

function inWheel(o) {
  for (let p = o; p; p = p.parent) if (p.name && p.name.startsWith('wheel-')) return true;
  return false;
}

// Scale the content so its longest side (x or z) is len metres, stand it on the ground and centre it on x and z.
// Returns the holder (unscaled) with the content inside it, plus the box of the result in holder space.
function fit(inner, len) {
  const holder = new THREE.Group();
  holder.add(inner);
  holder.updateMatrixWorld(true);
  const s0 = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3());
  const k = len / Math.max(s0.x, s0.z);
  inner.scale.setScalar(k);
  inner.position.set(0, 0, 0);
  inner.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(inner);
  const c = b.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -b.min.y, -c.z);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  return { holder, box };
}

// Lamps, tail lamps and an optional underglow, placed from the box of the finished model.
function addLights(holder, box, def) {
  const size = box.getSize(new THREE.Vector3());
  const hw = size.x * 0.34;
  const lampY = Math.min(1.5, Math.max(0.3, size.y * 0.42));
  const lampK = Math.min(2.2, Math.max(0.75, size.x / 1.6));
  const glowK = Math.min(2.6, Math.max(1.0, size.x / 1.1));
  const glowTex = def.glowTex;
  const lamps = { head: [], tail: [] };
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(LAMP_GEO, HEAD_MAT);
    h.scale.setScalar(lampK);
    h.position.set(sx * hw, lampY, box.max.z - 0.05);
    holder.add(h);
    const g = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: def.glow || 0xffd9a0, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    g.position.set(sx * hw, lampY, box.max.z + 0.05);
    g.scale.setScalar(1.3 * glowK);
    holder.add(g);
    lamps.head.push(h, g);
    const t = new THREE.Mesh(LAMP_GEO, TAIL_MAT);
    t.scale.setScalar(lampK * 0.8);
    t.position.set(sx * hw, lampY, box.min.z + 0.05);
    holder.add(t);
    const tg = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xff3a24, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    tg.position.set(sx * hw, lampY, box.min.z - 0.05);
    tg.scale.setScalar(1.1 * glowK);
    holder.add(tg);
    lamps.tail.push(t, tg);
  }
  let under = null;
  if (def.under) {
    under = new THREE.Mesh(
      new THREE.PlaneGeometry(size.x * 1.6, size.z * 0.95),
      new THREE.MeshBasicMaterial({
        map: glowTex, color: def.under, transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      })
    );
    under.rotation.x = -Math.PI / 2;
    under.position.y = 0.05;
    holder.add(under);
  }
  return { lamps, under };
}

// One wheel: a pivot (steering, front wheels only) holding the spinning part. Axle along x.
function procWheel(parent, x, y, z, r, width) {
  const spin = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 16), RUBBER);
  tyre.rotation.z = Math.PI / 2;
  tyre.castShadow = true;
  spin.add(tyre);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, width + 0.04, 12), CHROME);
  hub.rotation.z = Math.PI / 2;
  spin.add(hub);
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  pivot.add(spin);
  parent.add(pivot);
  return { pivot, spin, front: z > 0 };
}

function box(w, h, l, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function kenneyVehicle(def, gltf) {
  const inner = gltf.scene.clone(true);
  const wheelNodes = [];
  inner.traverse((o) => {
    if (o.name && o.name.startsWith('wheel-')) wheelNodes.push(o);
  });
  const bodies = [];
  inner.traverse((o) => {
    if (o.isMesh && !inWheel(o)) bodies.push(o);
  });
  for (const m of bodies) {
    m.material = paint(m.material, def.paint, def.id === 'supercar' ? 0.45 : 0.35, def.id === 'suv' ? 0.4 : 0.28);
    m.castShadow = true;
  }
  const wheels = [];
  for (const w of wheelNodes) {
    const pos = w.position.clone();
    const parent = w.parent;
    w.position.set(0, 0, 0);
    const pivot = new THREE.Group();
    pivot.position.copy(pos);
    parent.add(pivot);
    pivot.add(w);
    w.traverse((o) => {
      if (o.isMesh) {
        o.material = RUBBER;
        o.castShadow = true;
      }
    });
    const hub = new THREE.Mesh(HUB_GEO, CHROME);
    hub.rotation.z = Math.PI / 2;
    hub.position.x = pos.x > 0 ? 0.17 : -0.17;
    w.add(hub);
    wheels.push({ pivot, spin: w, base: w.rotation.x, front: pos.z > 0 });
  }
  return { inner, wheels };
}

function truckVehicle(def) {
  const inner = new THREE.Group();
  const white = paint(null, 0xeceef2, 0.1, 0.35);
  const orange = paint(null, 0xe0602a, 0.2, 0.4);
  const dark = paint(null, 0x2a2e36, 0.3, 0.6);
  const cabColor = paint(null, 0x2456c4, 0.3, 0.3);
  // Chassis, cab and the long container
  inner.add(box(2.2, 0.35, 9.4, dark, 0, 0.85, -0.3));
  inner.add(box(2.4, 2.0, 2.0, cabColor, 0, 2.0, 3.7));
  inner.add(box(2.2, 0.8, 1.2, cabColor, 0, 1.35, 5.0));
  inner.add(box(2.1, 0.9, 0.06, GLASS, 0, 2.5, 4.72));
  inner.add(box(2.6, 3.0, 6.4, white, 0, 2.6, -1.6));
  inner.add(box(2.62, 0.45, 6.4, orange, 0, 1.55, -1.6));
  inner.add(box(2.2, 0.2, 0.2, dark, 0, 0.6, 5.8));
  const wheels = [
    procWheel(inner, -1.12, 0.55, 3.3, 0.55, 0.4),
    procWheel(inner, 1.12, 0.55, 3.3, 0.55, 0.4),
    procWheel(inner, -1.12, 0.55, -2.8, 0.55, 0.4),
    procWheel(inner, 1.12, 0.55, -2.8, 0.55, 0.4),
    procWheel(inner, -1.12, 0.55, -4.1, 0.55, 0.4),
    procWheel(inner, 1.12, 0.55, -4.1, 0.55, 0.4),
  ];
  return { inner, wheels };
}

// City bus, built in metres (11 m long, front at +z): a hollow body with see-through side windows, a front door,
// a raised floor, rows of seats (instanced) and six seated passengers added by people.js once the adults are loaded.
const BUS_HALF_W = 1.25;
const BUS_FLOOR = 0.7; // interior floor height; cabin.js puts the bus driver's feet here too
const BUS_ROW_Z = (i) => -4.2 + i * 0.85; // nine rows of seats, from the back to the middle
const BUS_SEAT_X = [-0.98, -0.52, 0.52, 0.98]; // four seats a row, aisle in the middle
const BUS_RIDERS = [1, 6, 10, 15, 22, 29]; // seat indices with a passenger
const BUS_GLASS_MAT = new THREE.MeshStandardMaterial({ color: 0x1a2430, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false });
const BUS_SEAT_MAT = new THREE.MeshStandardMaterial({ color: 0x2b4f8c, roughness: 0.85, metalness: 0 });
const BUS_DARK = new THREE.MeshStandardMaterial({ color: 0x2a2e36, roughness: 0.6, metalness: 0.2 });

function busVehicle(def) {
  const inner = new THREE.Group();
  const yellow = paint(null, 0xf2b11c, 0.2, 0.32);
  const white = paint(null, 0xf4f4f0, 0.1, 0.35);
  const L = 11;
  const H = BUS_HALF_W;
  // Side walls: a skirt, a row of windows between yellow pillars, a yellow band above the windows, a blue stripe
  for (const s of [-1, 1]) {
    const x = s * H;
    inner.add(box(0.05, 0.45, L - 0.1, yellow, x, 0.775, 0));
    inner.add(box(0.05, 0.45, L - 0.1, yellow, x, 3.075, 0));
    inner.add(box(0.06, 0.12, L - 0.2, STRIPE, s * (H + 0.005), 0.95, 0));
    const zFrom = -4.9;
    const zTo = 3.3;
    const bays = 7;
    const bay = (zTo - zFrom) / bays;
    for (let i = 0; i < bays; i++) {
      const z = zFrom + bay * (i + 0.5);
      inner.add(box(0.02, 1.85, bay - 0.12, BUS_GLASS_MAT, s * (H + 0.012), 1.925, z));
    }
    for (let i = 0; i <= bays; i++) {
      inner.add(box(0.08, 1.9, 0.1, yellow, x, 1.925, zFrom + bay * i));
    }
    // Front door on the -x side: a dark frame with two glass panes
    if (s < 0) {
      inner.add(box(0.06, 2.25, 1.6, BUS_DARK, -H - 0.03, 1.8, 4.15));
      inner.add(box(0.02, 1.9, 0.66, BUS_GLASS_MAT, -H - 0.06, 1.7, 3.75));
      inner.add(box(0.02, 1.9, 0.66, BUS_GLASS_MAT, -H - 0.06, 1.7, 4.55));
    }
  }
  // Roof, back wall, front (windscreen, bumper, headlights, tail lamps)
  inner.add(box(2.5, 0.14, L, white, 0, 3.38, 0));
  inner.add(box(2.5, 2.75, 0.06, yellow, 0, 1.925, -5.47));
  inner.add(box(2.5, 0.45, 0.08, yellow, 0, 3.075, 5.46));
  inner.add(box(2.42, 0.55, 0.08, yellow, 0, 0.8, 5.46));
  inner.add(box(2.3, 1.85, 0.03, BUS_GLASS_MAT, 0, 1.925, 5.5));
  inner.add(box(2.4, 0.18, 0.1, BUS_DARK, 0, 0.5, 5.42));
  inner.add(box(0.3, 0.14, 0.05, HEAD_MAT, -0.9, 0.9, 5.52));
  inner.add(box(0.3, 0.14, 0.05, HEAD_MAT, 0.9, 0.9, 5.52));
  inner.add(box(0.3, 0.2, 0.05, TAIL_MAT, -0.9, 1.6, -5.52));
  inner.add(box(0.3, 0.2, 0.05, TAIL_MAT, 0.9, 1.6, -5.52));
  // Interior floor and seats (instanced: one mesh for the cushions, one for the backs)
  inner.add(box(2.44, 0.06, L - 0.12, BUS_DARK, 0, BUS_FLOOR - 0.03, 0));
  const seats = [];
  for (let r = 0; r < 9; r++) for (const x of BUS_SEAT_X) seats.push({ x, z: BUS_ROW_Z(r) });
  seats.push({ x: -0.52, z: 3.7 }); // the bus driver's seat (the cabin puts the driver here)
  const cushions = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.1, 0.42), BUS_SEAT_MAT, seats.length);
  const backs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.7, 0.08), BUS_SEAT_MAT, seats.length);
  const m = new THREE.Matrix4();
  seats.forEach((s, i) => {
    cushions.setMatrixAt(i, m.makeTranslation(s.x, BUS_FLOOR + 0.4, s.z));
    backs.setMatrixAt(i, m.makeTranslation(s.x, BUS_FLOOR + 0.75, s.z - 0.2));
  });
  cushions.castShadow = true;
  backs.castShadow = true;
  inner.add(cushions, backs);
  const wheels = [
    procWheel(inner, -1.12, 0.5, 3.5, 0.5, 0.35),
    procWheel(inner, 1.12, 0.5, 3.5, 0.5, 0.35),
    procWheel(inner, -1.12, 0.5, -3.2, 0.5, 0.35),
    procWheel(inner, 1.12, 0.5, -3.2, 0.5, 0.35),
    procWheel(inner, -1.12, 0.5, -4.3, 0.5, 0.35),
    procWheel(inner, 1.12, 0.5, -4.3, 0.5, 0.35),
  ];
  const riders = BUS_RIDERS.map((i) => seats[i]).filter(Boolean);
  return { inner, wheels, riders, floorY: BUS_FLOOR };
}

// Build one vehicle. gltfs: the loaded Kenney models by name. Returns { def, group, wheels, box, lamps, under }.
export function buildVehicle(def, gltfs, glowTex) {
  let built;
  if (def.kind === 'kenney') built = kenneyVehicle(def, gltfs[def.model]);
  else if (def.kind === 'truck') built = truckVehicle(def);
  else if (def.kind === 'bus') built = busVehicle(def);
  else if (def.kind === 'bike') built = { inner: gltfs[def.model].scene.clone(true), wheels: [] };
  else throw new Error('unknown vehicle kind ' + def.kind);
  const { holder, box: bb } = fit(built.inner, def.len);
  if (built.riders) addSeatedPassengers(built.inner, def.id, built.riders, built.floorY); // seated, in the bus's own metres
  const info = addLights(holder, bb, { ...def, glowTex });
  return { def, group: holder, wheels: built.wheels, box: bb, lamps: info.lamps, under: info.under };
}

// Police car for the chase: the Kenney police model with a roof light bar that flashes red and blue.
export function buildPolice(gltfs, glowTex) {
  const def = { id: 'police', len: 4.6, kind: 'kenney', glow: 0xffe2b0, glowTex };
  const inner = gltfs.police.scene.clone(true);
  const wheels = [];
  const wheelNodes = [];
  inner.traverse((o) => { if (o.name && o.name.startsWith('wheel-')) wheelNodes.push(o); });
  for (const w of wheelNodes) {
    const pos = w.position.clone();
    const parent = w.parent;
    w.position.set(0, 0, 0);
    const pivot = new THREE.Group();
    pivot.position.copy(pos);
    parent.add(pivot);
    pivot.add(w);
    w.traverse((o) => { if (o.isMesh) o.material = RUBBER; });
    wheels.push({ pivot, spin: w, front: pos.z > 0 });
  }
  const { holder, box: bb } = fit(inner, def.len);
  const info = addLights(holder, bb, def);
  const size = bb.getSize(new THREE.Vector3());
  const redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.2) });
  const blueMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.5, 3) });
  const bars = [];
  for (const [x, mat] of [[-0.3, redMat], [0.3, blueMat]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.22), mat);
    m.position.set(x, size.y + 0.1, 0);
    holder.add(m);
    bars.push({ mesh: m, mat });
  }
  return { def, group: holder, wheels, box: bb, lamps: info.lamps, under: null, bars, redMat, blueMat };
}
