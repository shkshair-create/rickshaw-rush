// Arcade rickshaw physics: throttle, brake, steering with grip, off-road drag, boost.
export class Vehicle {
  constructor() {
    this.x = 0;
    this.z = 0;
    this.heading = 0;
    this.vx = 0;
    this.vz = 0;
    this.fwd = 0; // forward speed, m/s (negative = reversing)
    this.lat = 0; // sideways speed, m/s
    this.steerAmt = 0; // -1..1 for body roll
    this.drifting = false;
    // Tuning, changed by the upgrades in main.js
    this.stats = { top: 22, boostTop: 34, accel: 8.5, boostAccel: 15, turn: 1.85, drain: 24 };
  }

  // A hit from a traffic car: slow down and move the rickshaw a little away from the car.
  // k scales the push: heavy vehicles move less.
  bump(fromX, fromZ, k = 1) {
    let dx = this.x - fromX;
    let dz = this.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    this.x += dx * 1.2 * k;
    this.z += dz * 1.2 * k;
    this.vx *= 0.3;
    this.vz *= 0.3;
  }

  reset(x, z, heading) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.vx = 0;
    this.vz = 0;
    this.fwd = 0;
    this.lat = 0;
    this.steerAmt = 0;
  }

  // input: {steer(-1..1, +1 = left), gas, brake, boost}; onRoad: bool; boostOk: bool
  update(dt, input, onRoad, boostOk) {
    const h = this.heading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const rx = Math.cos(h);
    const rz = -Math.sin(h);
    let fwd = this.vx * fx + this.vz * fz;
    let lat = this.vx * rx + this.vz * rz;

    const boosting = input.boost && input.gas && boostOk;
    const st = this.stats;
    const maxF = (boosting ? st.boostTop : st.top) * (onRoad ? 1 : 0.62);
    const accel = boosting ? st.boostAccel : st.accel;

    if (input.gas && fwd < maxF) {
      fwd += accel * dt * (1 - Math.max(0, fwd) / (maxF + 4));
    }
    if (input.brake) {
      if (fwd > 0.5) fwd -= 18 * dt;
      else fwd = Math.max(-7, fwd - 6 * dt);
    }
    if (!input.gas && !input.brake) {
      fwd *= Math.exp(-0.22 * dt);
    }
    if (!onRoad) fwd *= Math.exp(-0.5 * dt);

    // Grip: sideways speed bleeds off quickly on road, slowly on dirt (drift feel).
    // Holding the drift key (handbrake) cuts the grip so the rickshaw slides round corners.
    const sliding = input.drift && this.speed > 6;
    const grip = sliding ? 2.2 : onRoad ? 7 : 2.6;
    lat *= Math.exp(-grip * dt);
    this.drifting = sliding && Math.abs(lat) > 2;

    // Steering works best when moving; reversing flips it like a real vehicle
    const speedFactor = Math.min(1, Math.abs(fwd) / 5);
    const dir = fwd >= -0.2 ? 1 : -1;
    const turn = input.steer * st.turn * speedFactor * dir * (sliding ? 1.35 : 1);
    // While sliding, the body turns faster than the velocity follows, so sideways speed builds up
    if (sliding) lat -= fwd * turn * 0.35 * dt;
    this.heading += turn * dt;
    this.steerAmt += (input.steer - this.steerAmt) * Math.min(1, dt * 8);

    // Recompose velocity in the new heading frame
    const nfx = Math.sin(this.heading);
    const nfz = Math.cos(this.heading);
    const nrx = Math.cos(this.heading);
    const nrz = -Math.sin(this.heading);
    this.vx = nfx * fwd + nrx * lat;
    this.vz = nfz * fwd + nrz * lat;
    this.fwd = fwd;
    this.lat = lat;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    return boosting;
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }
}
