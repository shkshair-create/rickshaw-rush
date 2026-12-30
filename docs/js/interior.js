// Walk-in house interiors. E at a village house door takes the player into a separate room
// (a living room, a kitchen and a bedroom). The room is built on the way in in an empty pocket
// far from the village, and it is removed again on the way out, so only one is ever in memory.
// Walls, furniture and the door are solid for the on-foot character. Furniture is procedural.
import * as THREE from 'three';

export const POCKET = { x: 3000, z: 3000 }; // where interiors are built (far from the village)
export const DOOR_REACH = 2.2; // metres from a house door at which E takes you in

// Three room layouts. Walls and floors use the Poly Haven house textures.
const TYPES = [
  { name: 'Chhota ghar', W: 7, D: 8, H: 2.7, wall: 'plaster', wallTint: 0xf5efe2, floor: 'floor_plank', floorTint: 0xffffff, partZ: -0.6, splitX: 0.6, fabric: 0x7a3b2e, rug: 0xc96b4a, sheet: 0x6f9fc2, wood: 0x8b5e3c },
  { name: 'Eent wala ghar', W: 8, D: 9, H: 2.8, wall: 'brick', wallTint: 0xffffff, floor: 'floor_tile', floorTint: 0xffffff, partZ: 0.4, splitX: -0.8, fabric: 0x3d5a80, rug: 0xe0c9a6, sheet: 0xd8c3a5, wood: 0x5c4033 },
  { name: 'Neela ghar', W: 6.5, D: 7.5, H: 2.6, wall: 'wall_beige', wallTint: 0xffffff, floor: 'floor_plank', floorTint: 0xd9c2a0, partZ: -1.0, splitX: 0.4, fabric: 0x2f6f4f, rug: 0xb8562f, sheet: 0xe8e1d0, wood: 0x9a7b5b },
];

const cache = new Map();
function cached(key, make) {
  let m = cache.get(key);
  if (!m) {
    m = make();
    cache.set(key, m);
  }
  return m;
}
function plain(color, rough = 0.75, extra = {}) {
  return cached('p' + color + rough + JSON.stringify(extra), () => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra }));
}
function surface(tex, name, tint) {
  return cached('s' + name + tint, () => {
    const t = tex[name];
    for (const x of [t.color, t.normal, t.rough]) {
      x.wrapS = THREE.RepeatWrapping;
      x.wrapT = THREE.RepeatWrapping;
    }
    return new THREE.MeshStandardMaterial({ map: t.color, normalMap: t.normal, roughnessMap: t.rough, color: tint, roughness: 1, metalness: 0 });
  });
}

// Box UVs in metres, so the textures keep their real scale on walls and floors
function tiled(geo, tile) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    let u;
    let v;
    if (ax >= ay && ax >= az) {
      u = p.getZ(i);
      v = p.getY(i);
    } else if (ay >= az) {
      u = p.getX(i);
      v = p.getZ(i);
    } else {
      u = p.getX(i);
      v = p.getY(i);
    }
    uv.setXY(i, u / tile, v / tile);
  }
  uv.needsUpdate = true;
  return geo;
}

export function buildInterior(typeIdx, tex) {
  const T = TYPES[((typeIdx % TYPES.length) + TYPES.length) % TYPES.length];
  const { W, D, H, partZ, splitX } = T;
  const g = new THREE.Group();
  g.position.set(POCKET.x, 0, POCKET.z);
  const obs = [];
  const solid = (x, z, hx, hz, rot = 0) => obs.push({ box: true, x: POCKET.x + x, z: POCKET.z + z, rot, hx, hz });
  const add = (parent, m, x, y, z, w, h, d, tile = 2.4) => {
    const mesh = new THREE.Mesh(tiled(new THREE.BoxGeometry(w, h, d), tile), m);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };
  const piece = (cx, cz, ry) => {
    const p = new THREE.Group();
    p.position.set(cx, 0, cz);
    p.rotation.y = ry;
    g.add(p);
    return p;
  };
  const wallMat = surface(tex, T.wall, T.wallTint);
  const T_ = 0.2;

  // Wall runs with doorways cut out (each doorway 1 m wide, lintel above 2.1 m)
  const wallRun = (axis, a0, a1, f, doors = []) => {
    const cuts = doors.map((d) => [d - 0.5, d + 0.5]).sort((p, q) => p[0] - q[0]);
    let s = a0;
    const segs = [];
    for (const [c0, c1] of cuts) {
      segs.push([s, c0]);
      s = c1;
    }
    segs.push([s, a1]);
    for (const [s0, s1] of segs) {
      if (s1 - s0 < 0.02) continue;
      const mid = (s0 + s1) / 2;
      const len = s1 - s0;
      if (axis === 'x') {
        add(g, wallMat, mid, H / 2, f, len, H, T_);
        solid(mid, f, len / 2, T_ / 2);
      } else {
        add(g, wallMat, f, H / 2, mid, T_, H, len);
        solid(f, mid, T_ / 2, len / 2);
      }
    }
    for (const d of doors) {
      if (axis === 'x') add(g, wallMat, d, (2.1 + H) / 2, f, 1.0, H - 2.1, T_);
      else add(g, wallMat, f, (2.1 + H) / 2, d, T_, H - 2.1, 1.0);
    }
  };

  // Shell: floor, ceiling, outer walls and the wall between the living room and the back rooms
  const floorMat = surface(tex, T.floor, T.floorTint);
  add(g, floorMat, 0, -0.05, 0, W, 0.1, D, 1.2);
  add(g, surface(tex, 'plaster', 0xfaf8f2), 0, H + 0.07, 0, W, 0.14, D, 2.4);
  wallRun('x', -W / 2, W / 2, D / 2, [0]); // front wall with the open doorway at x = 0
  wallRun('x', -W / 2, W / 2, -D / 2);
  wallRun('z', -D / 2, D / 2, -W / 2);
  wallRun('z', -D / 2, D / 2, W / 2);
  const xK = (-W / 2 + splitX) / 2; // kitchen centre x
  const xB = (splitX + W / 2) / 2; // bedroom centre x
  const zK = (-D / 2 + partZ) / 2; // back rooms centre z
  const zL = (partZ + D / 2) / 2; // living room centre z
  wallRun('x', -W / 2, W / 2, partZ, [xK, xB]);
  wallRun('z', -D / 2, partZ, splitX);

  // Front doorway: the door leaf is open, swung back against the inside of the wall
  const wood = T.wood;
  add(g, plain(wood, 0.6), -0.52, 1.05, D / 2 - 0.55, 0.05, 2.1, 0.9, 1);
  add(g, plain(0xd4b25a, 0.3, { metalness: 0.6 }), -0.5, 1.0, D / 2 - 1.0, 0.07, 0.07, 0.04, 1);
  const win = (x, y, z, ry, w, h) => {
    const p = piece(x, z, ry);
    const glass = plain(0xbfe3f0, 0.05, { transparent: true, opacity: 0.32, side: THREE.DoubleSide });
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass);
    pane.position.set(0, y, -0.03);
    p.add(pane);
    const fr = plain(0xf4f1ea, 0.5);
    add(p, fr, 0, y + h / 2, -0.06, w + 0.1, 0.08, 0.06, 1);
    add(p, fr, 0, y - h / 2, -0.06, w + 0.1, 0.08, 0.06, 1);
    add(p, fr, -w / 2 - 0.02, y, -0.06, 0.08, h, 0.06, 1);
    add(p, fr, w / 2 + 0.02, y, -0.06, 0.08, h, 0.06, 1);
    add(p, fr, 0, y, -0.06, 0.04, h, 0.05, 1);
  };
  win(-W / 4, 1.35, D / 2 - 0.1, Math.PI, 1.0, 1.0);
  win(W / 4, 1.35, D / 2 - 0.1, Math.PI, 1.0, 1.0);
  win(-W / 2 + 0.1, 1.45, zL + 0.6, Math.PI / 2, 1.1, 1.0);

  // Furniture. Each piece faces +z in its own frame and is turned by ry around the Y axis.
  const fab = plain(T.fabric, 0.9);
  const cush = plain(0xefe6d6, 0.95);
  const white = plain(0xf2f2ee, 0.6);
  const steel = plain(0xb8bcc2, 0.35, { metalness: 0.7 });
  const black = plain(0x151515, 0.25);
  const stone = plain(0xe3ddd0, 0.4);
  const sofa = (cx, cz, ry, len = 2.0) => {
    const p = piece(cx, cz, ry);
    add(p, fab, 0, 0.22, 0, len, 0.44, 0.9);
    add(p, fab, 0, 0.62, -0.37, len, 0.42, 0.16);
    for (const s of [-1, 1]) add(p, fab, s * (len / 2 - 0.08), 0.4, 0, 0.16, 0.32, 0.9);
    add(p, cush, 0, 0.5, 0.05, len - 0.4, 0.1, 0.7);
    solid(cx, cz, len / 2, 0.46, ry);
  };
  const bed = (cx, cz, ry) => {
    const p = piece(cx, cz, ry);
    add(p, plain(wood, 0.6), 0, 0.18, 0, 1.6, 0.36, 2.05);
    add(p, white, 0, 0.44, 0, 1.5, 0.18, 1.95);
    add(p, plain(T.sheet, 0.9), 0, 0.55, 0.35, 1.52, 0.05, 1.2);
    add(p, white, -0.35, 0.6, -0.75, 0.55, 0.12, 0.38);
    add(p, white, 0.35, 0.6, -0.75, 0.55, 0.12, 0.38);
    add(p, plain(wood, 0.6), 0, 0.7, -1.05, 1.7, 0.95, 0.1);
    solid(cx, cz, 0.85, 1.05, ry);
  };
  const table = (cx, cz, ry, w, d, h) => {
    const p = piece(cx, cz, ry);
    add(p, plain(wood, 0.55), 0, h, 0, w, 0.05, d);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(p, plain(wood, 0.55), sx * (w / 2 - 0.06), h / 2, sz * (d / 2 - 0.06), 0.06, h, 0.06);
    solid(cx, cz, w / 2, d / 2, ry);
  };
  const chair = (cx, cz, ry) => {
    const p = piece(cx, cz, ry);
    add(p, plain(wood, 0.55), 0, 0.45, 0, 0.45, 0.05, 0.45);
    add(p, plain(wood, 0.55), 0, 0.72, -0.2, 0.45, 0.5, 0.05);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(p, plain(wood, 0.55), sx * 0.19, 0.225, sz * 0.19, 0.04, 0.45, 0.04);
    solid(cx, cz, 0.23, 0.23, ry);
  };
  const tvUnit = (cx, cz, ry) => {
    const p = piece(cx, cz, ry);
    add(p, plain(wood, 0.55), 0, 0.25, 0, 1.8, 0.5, 0.42);
    add(p, black, 0, 0.95, 0.12, 1.4, 0.8, 0.05);
    solid(cx, cz, 0.9, 0.21, ry);
  };
  const counter = (cx, cz, ry, len) => {
    const p = piece(cx, cz, ry);
    add(p, plain(wood, 0.6), 0, 0.43, 0, len, 0.86, 0.6);
    add(p, stone, 0, 0.89, 0, len + 0.04, 0.04, 0.64);
    add(p, black, len * 0.25, 0.92, 0.05, 0.56, 0.01, 0.45);
    solid(cx, cz, len / 2, 0.32, ry);
  };
  const fridge = (cx, cz, ry) => {
    const p = piece(cx, cz, ry);
    add(p, white, 0, 0.9, 0, 0.7, 1.8, 0.68);
    add(p, steel, 0.27, 1.25, 0.36, 0.04, 0.5, 0.03);
    solid(cx, cz, 0.35, 0.34, ry);
  };
  const cabinets = (cx, cz, ry, len) => {
    const p = piece(cx, cz, ry);
    add(p, plain(0xf6f2e8, 0.6), 0, 1.6, 0, len, 0.7, 0.34);
  };
  const lamp = (x, z) => {
    const p = piece(x, z, 0);
    add(p, steel, 0, 0.75, 0, 0.03, 1.5, 0.03, 1);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 12), plain(0xfff0cc, 0.8, { emissive: 0xffc878, emissiveIntensity: 0.6 }));
    shade.position.set(0, 1.5, 0);
    p.add(shade);
  };
  const rug = (cx, cz, w, d, col) => add(g, plain(col, 0.95), cx, 0.01, cz, w, 0.02, d, 1.5);
  const ceilingLight = (x, z) => {
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 14), plain(0xfff4d6, 0.4, { emissive: 0xffe2a8, emissiveIntensity: 1.2 }));
    bulb.position.set(x, H - 0.2, z);
    g.add(bulb);
    const light = new THREE.PointLight(0xffd9a0, 26, 12, 2);
    light.position.set(x, H - 0.4, z);
    g.add(light);
    return light;
  };

  // Living room: sofa on the left wall, TV on the right, coffee table, rug and a floor lamp
  const lights = [ceilingLight(0, zL), ceilingLight(xK, zK), ceilingLight(xB, zK)];
  rug(0, zL, 2.4, 1.8, T.rug);
  table(0, zL, 0, 1.0, 0.6, 0.42);
  sofa(-W / 2 + 0.55, zL, Math.PI / 2);
  tvUnit(W / 2 - 0.5, zL, -Math.PI / 2);
  lamp(-W / 2 + 0.35, partZ + 0.45);

  // Kitchen: counter with cabinets above, fridge in the corner, small table with two chairs
  const kLen = splitX - (-W / 2 + 0.85) - 0.1;
  const kx = (-W / 2 + 0.85 + splitX - 0.1) / 2;
  counter(kx, -D / 2 + 0.4, 0, kLen);
  cabinets(kx, -D / 2 + 0.27, 0, kLen);
  fridge(-W / 2 + 0.5, -D / 2 + 0.5, 0);
  // The table sits off the line from the kitchen doorway, so the way to the counter stays open
  const xT = -W / 2 + 0.55;
  table(xT, zK + 0.65, 0, 1.0, 0.7, 0.75);
  chair(xT, zK - 0.1, 0);
  chair(xT, zK + 1.3, Math.PI);

  // Bedroom: bed against the back wall, wardrobe on the right wall, bedside table
  // The bed lies along the back wall with its head to the side wall, so there is a clear strip to the doorway
  bed(splitX + 1.25, -D / 2 + 0.95, Math.PI / 2);
  table(W / 2 - 0.35, -D / 2 + 0.6, 0, 0.5, 0.45, 0.5);
  // Every piece casts shadows, so the ceiling and walls keep the sun out of the room
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return {
    group: g,
    obstacles: obs,
    name: T.name,
    // Points the walk test uses: the two back-room doorways, and a spot in each back room
    points: {
      kitchenDoor: { x: POCKET.x + xK, z: POCKET.z + partZ },
      bedroomDoor: { x: POCKET.x + xB, z: POCKET.z + partZ },
      kitchen: { x: POCKET.x + xK, z: POCKET.z + zK - 0.65 },
      bedroom: { x: POCKET.x + splitX + 2.2, z: POCKET.z + zK + 0.3 },
    },
    bounds: { x0: POCKET.x - W / 2, x1: POCKET.x + W / 2, z0: POCKET.z - D / 2, z1: POCKET.z + D / 2 },
    // Where the player stands when they come in, facing into the room
    spawn: { x: POCKET.x + 1.6, z: POCKET.z + D / 2 - 2.4, h: Math.PI },
    // The door the player leaves by (E within DOOR_REACH of this point)
    doorX: POCKET.x,
    doorZ: POCKET.z + D / 2 - 0.3,
  };
}

// Frees the geometry of a room that is no longer shown (materials are shared and kept)
export function disposeInterior(inter) {
  inter.group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
  });
  inter.group.removeFromParent();
}
