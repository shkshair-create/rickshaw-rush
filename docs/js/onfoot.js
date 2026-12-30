// On-foot character: walking, running, jumping, bumping into trees, rocks, houses and water,
// and standing on the terrain height. The camera and the animation live in main.js.
import { groundY, WATER_Y, LAKE } from './track.js';

const WALK = 3.2; // metres per second
const RUN = 6.8;
const JUMP_V = 5.2; // jump speed, gives about 0.9 m of height
const GRAVITY = 14;
const RADIUS = 0.4; // body is a circle on the ground
const ACCEL = 9; // how fast the speed follows the keys
const TURN = 10; // how fast the body turns toward the way it walks

const wrap = (a) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

// Is a body of radius RADIUS at (x, z) inside an obstacle? Obstacles are circles {x, z, r}
// or oriented boxes {box: true, x, z, rot, hx, hz} (village houses, Y rotation).
function hitsObstacle(x, z, o) {
  if (!o.box) {
    const dx = x - o.x;
    const dz = z - o.z;
    return dx * dx + dz * dz < (RADIUS + o.r) * (RADIUS + o.r);
  }
  const dx = x - o.x;
  const dz = z - o.z;
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const qx = dx * c - dz * s; // into the box's own frame
  const qz = dx * s + dz * c;
  const cx = Math.max(-o.hx, Math.min(o.hx, qx));
  const cz = Math.max(-o.hz, Math.min(o.hz, qz));
  const ex = qx - cx;
  const ez = qz - cz;
  return ex * ex + ez * ez < RADIUS * RADIUS;
}

function blocked(x, z, obs) {
  // The lake is a disc (LAKE) with its surface at WATER_Y; low ground outside it is dry
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r && groundY(x, z) < WATER_Y + 0.25) return true;
  for (const o of obs) if (hitsObstacle(x, z, o)) return true;
  return false;
}

export class OnFoot {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.heading = 0;
    this.speed = 0;
    this.vy = 0;
    this.grounded = true;
    this.state = 'idle'; // idle | walk | sprint | jump | fall
    this.fixedY = null; // floor height inside a room (null: the terrain)
  }

  place(x, z, heading) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.y = groundY(x, z);
    this.vy = 0;
    this.grounded = true;
    this.speed = 0;
    this.state = 'idle';
  }

  // mx: -1..1 right, my: -1..1 forward, both relative to the camera yaw camYaw.
  // obs: obstacles near the character (see world.obstaclesNear).
  update(dt, mx, my, camYaw, run, jump, obs) {
    const len = Math.min(1, Math.hypot(mx, my));
    let want = this.heading;
    let align = 1;
    if (len > 0.05) {
      // Camera-relative direction: forward is (sin yaw, cos yaw), right is (cos yaw, -sin yaw)
      const dx = Math.sin(camYaw) * my + Math.cos(camYaw) * mx;
      const dz = Math.cos(camYaw) * my - Math.sin(camYaw) * mx;
      want = Math.atan2(dx, dz);
      align = 0.4 + 0.6 * Math.max(0, Math.cos(wrap(want - this.heading)));
    }
    const top = len > 0.05 ? (run ? RUN : WALK) * len * align : 0;
    this.speed += (top - this.speed) * (1 - Math.exp(-ACCEL * dt));
    if (len > 0.05) this.heading += wrap(want - this.heading) * (1 - Math.exp(-TURN * dt));

    // Walk along the heading; if the way is blocked, slide along the wall on one axis
    const step = this.speed * dt;
    const nx = this.x + Math.sin(this.heading) * step;
    const nz = this.z + Math.cos(this.heading) * step;
    if (step > 0) {
      if (!blocked(nx, nz, obs)) {
        this.x = nx;
        this.z = nz;
      } else if (!blocked(nx, this.z, obs)) {
        this.x = nx;
      } else if (!blocked(this.x, nz, obs)) {
        this.z = nz;
      } else {
        this.speed = 0;
      }
    }

    // Jump and gravity; on the ground the body follows the terrain height
    if (jump && this.grounded) {
      this.vy = JUMP_V;
      this.grounded = false;
    }
    const g = this.fixedY ?? groundY(this.x, this.z);
    if (this.grounded) {
      this.y = g;
      this.vy = 0;
    } else {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= g && this.vy <= 0) {
        this.y = g;
        this.vy = 0;
        this.grounded = true;
      }
    }

    if (!this.grounded) this.state = this.vy > 0 ? 'jump' : 'fall';
    else if (this.speed > 4.6) this.state = 'sprint';
    else if (this.speed > 0.25) this.state = 'walk';
    else this.state = 'idle';
  }

  // Pushed back by a hit from (fx, fz), by up to dist metres, never into an obstacle
  knock(fx, fz, dist, obs) {
    let dx = this.x - fx;
    let dz = this.z - fz;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    for (let i = 0; i < 8; i++) {
      const nx = this.x + dx * dist * (1 - i / 8);
      const nz = this.z + dz * dist * (1 - i / 8);
      if (!blocked(nx, nz, obs)) {
        this.x = nx;
        this.z = nz;
        break;
      }
    }
    this.speed = 0;
    this.vy = 2.5;
    this.grounded = false;
  }
}

// Can a body stand at (x, z), given the obstacles around it?
export function freeAt(x, z, obs) {
  return !blocked(x, z, obs);
}
