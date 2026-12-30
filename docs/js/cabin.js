// The inside of a car, bus or truck that the player is driving: a seated driver with both hands on a steering wheel,
// and the wheel turns with the steering. While you are inside, the roof of the body is cut away (a clipping plane)
// so the driver can be seen from the chase camera. The cut is removed when you get out.
import * as THREE from 'three';
import { spawn as spawnRig, play as playClip } from './people.js';

const UP = new THREE.Vector3(0, 1, 0);
const WHEEL_MAT = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.55, metalness: 0.1 });
const RIM_R = 0.19; // steering wheel radius, metres
const STEER_TURN = 1.6; // radians the wheel turns at full lock

// Bounding box of a group in its own local space (its own position, rotation and scale left out).
function localBox(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const box = new THREE.Box3();
  const m = new THREE.Matrix4();
  group.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    m.multiplyMatrices(inv, o.matrixWorld);
    box.union(o.geometry.boundingBox.clone().applyMatrix4(m));
  });
  return box;
}

// Forward direction (unit, in the group's local space) from the wheel positions: front wheels are ahead of the back ones.
function forwardOf(group) {
  const front = new THREE.Vector3();
  const back = new THREE.Vector3();
  let nf = 0;
  let nb = 0;
  const p = new THREE.Vector3();
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  group.traverse((o) => {
    if (!o.name || !o.name.startsWith('wheel-')) return;
    p.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
    if (o.name.includes('front')) { front.add(p); nf++; } else if (o.name.includes('back')) { back.add(p); nb++; }
  });
  const f = new THREE.Vector3(0, 0, 1);
  if (nf && nb) {
    front.divideScalar(nf);
    back.divideScalar(nb);
    f.subVectors(front, back);
    f.y = 0;
    if (f.lengthSq() > 1e-6) f.normalize();
    else f.set(0, 0, 1);
  }
  return f;
}

// Build the cabin for a car body. group: the fitted model (the car's own space). driverTpl: the character template
// ({ holder, clips }) used for the on-foot character. Returns { setActive, update, rig, wheel }.
export function makeCabin(group, driverTpl, kind = 'car') {
  const bike = kind === 'bike'; // a rider on a bike: no wheel and no roof
  const box = localBox(group);
  const size = box.getSize(new THREE.Vector3());
  const fwd = forwardOf(group);
  const right = new THREE.Vector3().crossVectors(fwd, UP).normalize(); // driver sits on the right, as in left-hand traffic
  const width = Math.min(size.x, size.z);
  const H = size.y;
  const isBig = size.x * size.z > 14; // bus or truck: the driver sits near the front, further across
  const c = box.getCenter(new THREE.Vector3());
  // Front of the body along the forward direction
  const frontDist = Math.max(...[box.min, box.max].flatMap((q) => [q.x * fwd.x + q.z * fwd.z]));
  const along = bike ? 0 : frontDist - (isBig ? 1.8 : 1.6);
  const across = bike ? 0 : Math.min(0.5, width * 0.22);
  const seatY = bike ? box.min.y + H * 0.6 : box.min.y + H * 0.36;

  const root = new THREE.Group();
  root.name = 'cabin';
  root.visible = false;
  group.add(root);

  // Seated driver
  const rig = spawnRig(driverTpl, driverTpl.clips, 0, 0, 0, 0);
  rig.inst.position.set(c.x + fwd.x * along + right.x * across, seatY, c.z + fwd.z * along + right.z * across);
  rig.inst.rotation.y = Math.atan2(fwd.x, fwd.z);
  root.add(rig.inst);
  playClip(rig, 'drive');

  // Steering wheel: in front of the driver, tilted back toward the driver. Its own +z points at the driver.
  const wheel = new THREE.Group(); // the spin (turns with the steering)
  const spin = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(RIM_R, 0.018, 8, 24), WHEEL_MAT);
  spin.add(rim);
  for (let k = 0; k < 3; k++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(RIM_R * 2 - 0.04, 0.03, 0.02), WHEEL_MAT);
    spoke.rotation.z = (k * Math.PI) / 3;
    spin.add(spoke);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 10), WHEEL_MAT);
  hub.rotation.x = Math.PI / 2;
  spin.add(hub);
  wheel.add(spin);
  const toDriver = new THREE.Vector3().copy(fwd).multiplyScalar(-0.85).add(new THREE.Vector3(0, 0.5, 0)).normalize();
  wheel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), toDriver);
  const rimCentre = new THREE.Vector3(
    rig.inst.position.x + fwd.x * 0.42,
    seatY + 0.45,
    rig.inst.position.z + fwd.z * 0.42,
  );
  wheel.position.copy(rimCentre);
  if (!bike) root.add(wheel);

  // Roof cut: keep everything below a plane at the top of the cabin (local space)
  const cutY = box.min.y + H * (isBig ? 0.9 : 0.72);
  const bodyMeshes = [];
  if (!bike) {
    group.traverse((o) => {
      if (o.isMesh && !isInside(o, root)) bodyMeshes.push(o);
    });
  }
  const plane = new THREE.Plane();
  const pt = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  let cut = false;

  function setCut(on) {
    if (on === cut) return;
    cut = on;
    for (const m of bodyMeshes) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        mat.clippingPlanes = on ? [plane] : null;
        mat.side = on ? THREE.DoubleSide : THREE.FrontSide;
        mat.needsUpdate = true;
      }
    }
  }

  function setActive(on) {
    root.visible = on;
    setCut(on);
    if (on) rig.mixer.update(0);
  }

  // Each frame: the steering turns the wheel, the driver's animation plays, the cut plane follows the car.
  function update(dt, steer) {
    if (!root.visible) return;
    rig.mixer.update(dt);
    spin.rotation.z = steer * STEER_TURN;
    if (cut) {
      pt.set(0, cutY, 0).applyMatrix4(group.matrixWorld);
      nrm.set(0, -1, 0).transformDirection(group.matrixWorld);
      plane.setFromNormalAndCoplanarPoint(nrm, pt);
    }
  }

  return { setActive, update, rig, wheel: spin, root };
}

function isInside(o, root) {
  for (let p = o.parent; p; p = p.parent) if (p === root) return true;
  return false;
}
