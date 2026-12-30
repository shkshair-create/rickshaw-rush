// Landmarks for the long-drive tour: a bus station, a water station, and eight tour spots with a guide note each.
// Everything is built in code (boxes, cylinders, canvas signs). The bus station and water station use the
// same palette as the rest of the world. Spots are checked by distance on the ground (metres, x and z only).
import * as THREE from 'three';
import { groundY, nearest, at, SUMMIT, TOWN, REGIONS } from './track.js';
import { buildVehicle, VEHICLE_BY_ID } from './vehicles.js';
import { P as railPoint } from './railway.js';

export const BUS = { x: -240, z: -580 }; // bus station centre (about 24 m off the nearest road)
export const WATER = { x: 160, z: 560 }; // water station centre (river about 30 m away)
const SEE_DIST = 25; // a spot counts as seen when the car or the character comes this close

const mat = (color, rough = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05, ...extra });

function box(parent, w, h, d, color, x, y, z, extra) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, 0.8, extra));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function cyl(parent, r0, r1, h, color, x, y, z, seg = 14, extra) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat(color, 0.6, extra));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// A straight pipe between two points
function pipe(parent, a, b, r, color) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat(color, 0.5, { metalness: 0.4 }));
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  parent.add(m);
  return m;
}

// A canvas with text, used for signs and name tags
function textTexture(lines, bg, fg, w = 512, h = 128) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = 'bold ' + Math.round(h / (lines.length + 0.6)) + 'px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((t, i) => g.fillText(t, w / 2, (i + 0.5) * (h / lines.length)));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function signPlane(parent, w, h, tex, x, y, z, rotY) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  parent.add(m);
  return m;
}

function buildBusStation(scene, vehGLTFs, glowTex) {
  const g = new THREE.Group();
  const base = groundY(BUS.x, BUS.z);
  g.position.set(BUS.x, base, BUS.z);
  scene.add(g);
  // Concrete apron, top 0.25 m above the centre ground (the slab sinks into the slope at the edges)
  box(g, 60, 1, 30, 0x8e8a84, 0, -0.25, 0);
  // Bay lines painted on the apron, running along the x axis
  for (const z of [-3, -13]) box(g, 56, 0.02, 0.25, 0xf4f1e6, 0, 0.27, z, { polygonOffset: true });
  // Two parked buses (long axis along x), built in code by the vehicle module
  if (vehGLTFs) {
    for (const ox of [-12, 6]) {
      const b = buildVehicle(VEHICLE_BY_ID.bus, vehGLTFs, glowTex);
      b.group.position.set(ox, 0.25, -8);
      b.group.rotation.y = Math.PI / 2;
      g.add(b.group);
    }
  }
  // Two shelters on the kerb side: roof, posts, a glass back and a bench
  for (const sx of [-14, 10]) {
    box(g, 6.2, 0.2, 2.8, 0x5e6670, sx, 3.0, 7);
    for (const px of [-2.9, 2.9]) for (const pz of [5.8, 8.2]) cyl(g, 0.07, 0.07, 3, 0x5e6670, sx + px, 1.5, pz, 6);
    box(g, 6, 1.6, 0.05, 0x9fd3e0, sx, 1.7, 5.7, { transparent: true, opacity: 0.35, roughness: 0.2 });
    box(g, 3, 0.12, 0.6, 0x7a4a2a, sx, 0.5, 7.5);
  }
  // Timetable board: route names only, no times (so nothing on it can be wrong)
  box(g, 0.15, 2.6, 0.15, 0x5e6670, -3, 1.3, 13);
  signPlane(g, 3.4, 1.6, textTexture(['BUS ADDA', 'Gaon - Jangal - Pahad', 'Bazaar - Jheel'], '#1f4e79', '#ffffff'), -3, 2.9, 12.9, Math.PI);
  // Lamp posts
  for (const [lx, lz] of [[-26, -12], [26, -12], [26, 12]]) {
    cyl(g, 0.1, 0.1, 6, 0x4a4f55, lx, 3, lz, 6);
    box(g, 0.8, 0.2, 0.4, 0x4a4f55, lx, 6.1, lz);
  }
  return g;
}

function buildWaterStation(scene) {
  const g = new THREE.Group();
  const base = groundY(WATER.x, WATER.z);
  g.position.set(WATER.x, base, WATER.z);
  scene.add(g);
  // Concrete pad, top 0.4 m above the centre ground
  box(g, 14, 1.2, 10, 0x9a9690, 0, -0.2, 0);
  // Tank on four legs, with a cone roof and a PANI sign on the front
  const tx = 1;
  const tz = -2;
  for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) box(g, 0.25, 3, 0.25, 0x5e6670, tx + lx, 1.5, tz + lz);
  cyl(g, 2.2, 2.2, 4.5, 0xc9ced4, tx, 5.25, tz, 24, { metalness: 0.3 });
  cyl(g, 0.01, 2.4, 1.2, 0xb4bac2, tx, 8.1, tz, 24, { metalness: 0.3 });
  signPlane(g, 2.4, 0.8, textTexture(['PANI'], '#1d3f6e', '#ffffff', 512, 170), tx, 5.4, tz - 2.22, Math.PI);
  // Pump house with a roof and a door
  const px = -7;
  const pz = 2;
  box(g, 4, 3, 3, 0xd9c9a3, px, 1.5, pz);
  box(g, 4.4, 0.3, 3.4, 0x7a4a3a, px, 3.15, pz);
  box(g, 0.9, 2, 0.08, 0x3e5a7a, px, 1, pz + 1.54);
  // Pipes: pump house to tank, and from the tank to the tap stand
  pipe(g, new THREE.Vector3(px + 2, 2.2, pz), new THREE.Vector3(tx - 1.6, 0.9, tz + 0.8), 0.2, 0x3b4a58);
  pipe(g, new THREE.Vector3(tx + 1.6, 0.9, tz + 0.8), new THREE.Vector3(tx + 1.6, 3.4, tz + 0.8), 0.18, 0x3b4a58);
  // Tap stand: a post, a tray and a tap
  box(g, 0.2, 1, 0.2, 0x5e6670, 6, 0.5, 3);
  box(g, 1.2, 0.1, 0.8, 0x9a9690, 6.2, 0.9, 3.4);
  cyl(g, 0.07, 0.07, 0.5, 0x3b4a58, 6.2, 1.15, 3.2, 8);
  return g;
}

// Eight spots on the map. Each one has a gold pole, a ring on the ground and a name tag.
function makeSpot(scene, name, x, z, guide) {
  const g = new THREE.Group();
  const base = groundY(x, z);
  g.position.set(x, base, z);
  scene.add(g);
  cyl(g, 0.12, 0.12, 7, 0xffc24a, 0, 3.5, 0, 8);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc24a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(4.6, 5.4, 36), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.15;
  g.add(ring);
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture([name], 'rgba(18,10,6,0.75)', '#ffe2b8', 512, 96), fog: false, depthWrite: false }));
  tag.position.y = 8.2;
  tag.scale.set(6, 1.13, 1);
  g.add(tag);
  return { name, x, z, guide, seen: false, ring, ringMat, group: g };
}

// Build everything once at boot. Returns the tour state used by main.js.
export function buildLandmarks(scene, vehGLTFs, glowTex) {
  const bus = buildBusStation(scene, vehGLTFs, glowTex);
  const water = buildWaterStation(scene);
  const lake = at(nearest(381, 772).i);
  const spots = [
    makeSpot(scene, 'Jheel', lake.x, lake.z, 'Jheel aa gaya. Paani ke kinare ruko, shaam ki hawa lo.'),
    makeSpot(scene, 'Pani Tanki', WATER.x, WATER.z, 'Pani ki tanki aur pump ghar. Yahan se paani ka pipe chalta hai.'),
    makeSpot(scene, 'Station', railPoint(150, 4.5).x, railPoint(150, 4.5).z, 'Railway station. Yahan se gaadi chalti hai, platform par ruk kar dekho.'),
    makeSpot(scene, 'Bus Adda', BUS.x, BUS.z, 'Bus adda. Yahan bus ruk ti hai, shelter ke neeche baith sakte ho.'),
    makeSpot(scene, 'Pahad', SUMMIT.x, SUMMIT.z, 'Pahad ki choti. Neeche ki wadiyan aur raasta dekho.'),
    makeSpot(scene, 'Bazaar', TOWN.x, TOWN.z, 'Bazaar aa gaya. Dukanon aur roshniyon ka mela dekho.'),
    makeSpot(scene, 'Neon Gali', REGIONS.tokyo.x, REGIONS.tokyo.z, 'Neon Gali aa gaya. Ye Tokyo se inspired ek sankri gali hai, jahan neon boards aur vending machines hain. Baarish mein roshni aur bhi chamakti hai.'),
    makeSpot(scene, 'Avenue', REGIONS.avenue.x, REGIONS.avenue.z, 'Avenue aa gaya. Chaudi sadak, peele taxi, diners aur ye pul. Neeche gehri khai hai.'),
  ];
  let count = 0;
  return {
    bus, water, spots,
    get seen() { return count; },
    reset() {
      count = 0;
      for (const s of spots) {
        s.seen = false;
        s.ringMat.color.set(0xffc24a);
      }
    },
    // The spot the player has just reached (once per spot), or null
    check(x, z) {
      for (const s of spots) {
        if (s.seen) continue;
        if (Math.hypot(s.x - x, s.z - z) < SEE_DIST) {
          s.seen = true;
          s.ringMat.color.set(0x8a7a60);
          count++;
          return s;
        }
      }
      return null;
    },
    // The nearest spot not yet seen, for the compass (null when all are seen)
    nextFrom(x, z) {
      let best = null;
      let bd = Infinity;
      for (const s of spots) {
        if (s.seen) continue;
        const d = Math.hypot(s.x - x, s.z - z);
        if (d < bd) { bd = d; best = s; }
      }
      return best;
    },
  };
}
