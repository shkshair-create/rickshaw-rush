// Fighting on foot. Pedestrians pace the streets near the character. A few of them are street fighters,
// who only hit back after they have been hit. Hits tip the figure over (a tilt of the rig, no blood).
// Nobody ends the game: the character gets up again at the last safe spot, and pedestrians get up or go away.
import * as THREE from 'three';
import { at, nearest, groundY, ROAD_HALF } from './track.js';
import { makeTemplate, spawn, play, PEOPLE_FILES } from './people.js';
import { freeAt } from './onfoot.js';

const POOL = 14; // pedestrians near the character
const FIGHTERS = 4; // how many of them are street fighters
const SHOW_R = 110; // farther than this they are hidden
const FAR_R = 150; // a walker farther than this moves to a new spot
const GIVE_UP_R = 40; // a street fighter stops chasing beyond this
const BAR_R = 60; // street fighters show their health bar inside this radius
const PLAYER_HP = 100;
const NPC_HP = 30;
const FIGHTER_HP = 60;
const PUNCH = { range: 1.9, dmg: 10, cd: 0.32 };
const KICK = { range: 2.2, dmg: 18, cd: 0.6 };
const FACING = 0.3; // a hit lands within about 70 degrees of the way the character faces
const FIGHTER = { reach: 1.7, dmg: 8, cd: 1.1, speed: 2.8 };
const BLOCK_DMG = 2;
const FALL_T = 0.45; // time to tip over
const UP_T = 0.4; // time to get up again
const PLAYER_DOWN_T = 2.5;
const HEAL_AFTER = 6; // seconds without a hit before health comes back
const HEAL_RATE = 6; // health per second once it comes back
const WALK_W = 0.45; // pacing speed of walkers (radians per second)
const ACT_R = 60; // the animation mixer runs only inside this radius
const AMP = [1.2, 2.2]; // pacing distance either side of the spot, metres

export class Brawl {
  constructor(scene, gltfs, rig, camera) {
    this.scene = scene;
    this.rig = rig; // the character on foot (main.js footRig)
    this.camera = camera;
    this.tpl = {};
    for (const name of PEOPLE_FILES) this.tpl[name] = makeTemplate(gltfs[name]);
    this.pool = [];
    for (let i = 0; i < POOL; i++) this.pool.push(this.makeNpc(i < FIGHTERS));
    rig.inst.rotation.order = 'YXZ'; // tilt first, then turn: the figure falls over its own front or back
    this.t = 0;
    this.reset();
  }

  makeNpc(fighter) {
    const name = PEOPLE_FILES[Math.floor(Math.random() * PEOPLE_FILES.length)];
    const tp = this.tpl[name];
    const sp = spawn(tp, tp.clips, 0, 0, 0, 0);
    sp.inst.rotation.order = 'YXZ';
    sp.inst.visible = false;
    this.scene.add(sp.inst);
    const hp = fighter ? FIGHTER_HP : NPC_HP;
    return {
      sp, fighter, hp, maxHp: hp,
      mode: 'gone', // gone | walk | chase | fall | down | rise
      mt: 0, lay: 0, dir: 1, holdT: 0, ko: false, aggro: false,
      x: 0, z: 0, yaw: 0, ax: 0, az: 0, tx: 1, tz: 0, amp: 1.5, ph: 0,
      atk: 0, posT: 0, hurtT: 0,
      bar: this.makeBar(fighter),
    };
  }

  makeBar(fighter) {
    const g = new THREE.Group();
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x1a1410, transparent: true, opacity: 0.75, depthWrite: false })
    );
    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 0.1),
      new THREE.MeshBasicMaterial({ color: fighter ? 0xe0553a : 0x7bd16b, depthWrite: false })
    );
    fill.position.z = 0.002;
    g.add(bg, fill);
    g.visible = false;
    this.scene.add(g);
    return { g, fill };
  }

  get isDown() {
    return this.downT > 0;
  }

  // Back to the start: full health, everyone away, so they appear again near the character.
  reset() {
    this.hp = PLAYER_HP;
    this.downT = 0;
    this.plays = 0; // 0 standing, 1 lying
    this.pdir = 1;
    this.quietT = 0;
    this.safe = null;
    this.safeT = 0;
    this.anyChase = false;
    this.cool = { punch: 0, kick: 0 };
    this.rig.inst.rotation.x = 0;
    for (const n of this.pool) this.sendAway(n, 0);
  }

  sendAway(n, wait) {
    n.mode = 'gone';
    n.mt = wait;
    n.aggro = false;
    n.ko = false;
    n.lay = 0;
    n.hp = n.maxHp;
    n.sp.inst.visible = false;
    n.bar.g.visible = false;
  }

  // One step. p is the character: { x, z, heading }. o: { active, punch, kick, block }.
  // Returns events for main.js: hit, hurt, aggro, down, respawn.
  update(dt, p, obsFn, o) {
    this.t += dt;
    if (!o.active) {
      for (const n of this.pool) {
        n.sp.inst.visible = false;
        n.bar.g.visible = false;
      }
      return [];
    }
    const ev = [];
    this.quietT += dt;
    if (this.quietT > HEAL_AFTER && this.hp > 0 && this.hp < PLAYER_HP) {
      this.hp = Math.min(PLAYER_HP, this.hp + HEAL_RATE * dt);
    }
    for (const k in this.cool) this.cool[k] = Math.max(0, this.cool[k] - dt);

    // Knocked out: lie down, then get up at the last safe spot
    if (this.downT <= 0 && this.hp <= 0) {
      this.downT = PLAYER_DOWN_T;
      this.plays = 0;
      ev.push({ type: 'down' });
    }
    if (this.downT > 0) {
      this.plays = Math.min(1, this.plays + dt / FALL_T);
      this.downT -= dt;
      if (this.downT <= 0) {
        this.downT = 0;
        this.hp = PLAYER_HP;
        this.plays = 0;
        this.quietT = 0;
        const s = this.safe || { x: p.x, z: p.z, h: p.heading };
        ev.push({ type: 'respawn', x: s.x, z: s.z, h: s.h });
      }
    } else {
      // Remember a quiet spot every few seconds, for the respawn
      this.safeT -= dt;
      if (this.safeT <= 0 && !this.anyChase) {
        this.safe = { x: p.x, z: p.z, h: p.heading };
        this.safeT = 3;
      }
      if (o.kick) ev.push(...this.strike('kick', p));
      else if (o.punch) ev.push(...this.strike('punch', p));
    }
    this.rig.inst.rotation.x = this.pdir * (Math.PI / 2) * this.plays;

    for (const n of this.pool) this.tickNpc(n, dt, p, obsFn, ev, o.block && this.downT <= 0);
    this.anyChase = this.pool.some((n) => n.mode === 'chase');
    return ev;
  }

  // A punch or kick from the character. Hits the nearest pedestrian in front, if any.
  strike(kind, p) {
    const K = kind === 'kick' ? KICK : PUNCH;
    if (this.cool[kind] > 0) return [];
    this.cool[kind] = K.cd;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    let best = null;
    let bd = Infinity;
    for (const n of this.pool) {
      if (!n.sp.inst.visible || n.mode === 'gone' || n.mode === 'fall' || n.mode === 'down') continue;
      const dx = n.x - p.x;
      const dz = n.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > K.range || d < 1e-3) continue;
      if ((fx * dx + fz * dz) / d < FACING) continue;
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    if (!best) return []; // a miss
    const n = best;
    n.hp -= K.dmg;
    n.hurtT = 4;
    // Hit from behind: the figure tips forward; hit from the front: it tips back
    const fdot = Math.sin(n.yaw) * (n.x - p.x) + Math.cos(n.yaw) * (n.z - p.z);
    const dir = fdot > 0 ? 1 : -1;
    const ev = [{ type: 'hit', kind }];
    if (n.hp <= 0) {
      n.hp = 0;
      this.startFall(n, dir, 2.2, true);
      ev.push({ type: 'ko' });
    } else {
      if (kind === 'kick') this.startFall(n, dir, n.fighter ? 0.5 : 1.2, false);
      if (n.fighter && !n.aggro) {
        n.aggro = true;
        ev.push({ type: 'aggro' });
      }
    }
    return ev;
  }

  startFall(n, dir, holdT, ko) {
    n.mode = 'fall';
    n.lay = 0;
    n.dir = dir;
    n.holdT = holdT;
    n.ko = ko;
    n.mt = 0;
  }

  // Walkers pace around a spot. Keep the walk formula in step with the current position, so no jump happens.
  rebase(n) {
    const s = n.amp * Math.sin(n.ph + this.t * WALK_W);
    n.ax = n.x - n.tx * s;
    n.az = n.z - n.tz * s;
  }

  // A new spot on a sidewalk 40 to 90 m from the character, out of sight and clear of buildings.
  place(n, p, obsFn) {
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = 40 + Math.random() * 50;
      const r = nearest(p.x + Math.sin(a) * d, p.z + Math.cos(a) * d);
      if (r.i < 0) continue;
      const q = at(r.i);
      const side = Math.random() < 0.5 ? -1 : 1;
      const off = ROAD_HALF + 1.8 + Math.random() * 2;
      const x = q.x - q.tz * side * off;
      const z = q.z + q.tx * side * off;
      if (!freeAt(x, z, obsFn(x, z))) continue;
      n.x = x;
      n.z = z;
      n.tx = q.tx;
      n.tz = q.tz;
      n.amp = AMP[0] + Math.random() * (AMP[1] - AMP[0]);
      n.ph = Math.random() * Math.PI * 2;
      this.rebase(n);
      n.mode = 'walk';
      n.hp = n.maxHp;
      n.aggro = false;
      n.ko = false;
      n.lay = 0;
      n.atk = 0;
      n.posT = 0;
      return true;
    }
    return false;
  }

  tickNpc(n, dt, p, obsFn, ev, block) {
    n.hurtT = Math.max(0, n.hurtT - dt);
    if (n.mode === 'gone') {
      n.mt -= dt;
      if (n.mt <= 0 && !this.place(n, p, obsFn)) n.mt = 0.5;
      if (n.mode !== 'walk') return;
    }
    const d0 = Math.hypot(n.x - p.x, n.z - p.z);
    if (d0 > FAR_R && n.mode === 'walk') this.place(n, p, obsFn);

    if (n.mode === 'fall') {
      n.lay = Math.min(1, n.lay + dt / FALL_T);
      if (n.lay >= 1) {
        n.mode = 'down';
        n.mt = 0;
      }
    } else if (n.mode === 'down') {
      n.mt += dt;
      if (n.mt >= n.holdT) {
        if (n.ko) {
          this.sendAway(n, 1.5); // knocked out: gone for a moment, then back somewhere else
          return;
        }
        n.mode = 'rise';
        n.mt = 0;
      }
    } else if (n.mode === 'rise') {
      n.lay = Math.max(0, n.lay - dt / UP_T);
      if (n.lay <= 0) {
        this.rebase(n);
        n.mode = n.aggro ? 'chase' : 'walk';
      }
    } else if (n.mode === 'walk') {
      const s = n.amp * Math.sin(n.ph + this.t * WALK_W);
      const ds = Math.cos(n.ph + this.t * WALK_W);
      n.x = n.ax + n.tx * s;
      n.z = n.az + n.tz * s;
      n.yaw = Math.atan2(n.tx * ds, n.tz * ds);
    } else if (n.mode === 'chase') {
      const dx = p.x - n.x;
      const dz = p.z - n.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > GIVE_UP_R || this.downT > 0) {
        n.aggro = false;
        this.rebase(n);
        n.mode = 'walk';
      } else {
        n.yaw = Math.atan2(dx, dz);
        if (d > FIGHTER.reach - 0.2) {
          const nx = n.x + (dx / d) * FIGHTER.speed * dt;
          const nz = n.z + (dz / d) * FIGHTER.speed * dt;
          if (freeAt(nx, nz, obsFn(nx, nz))) {
            n.x = nx;
            n.z = nz;
          }
        }
        n.atk -= dt;
        n.posT -= dt;
        if (d <= FIGHTER.reach && n.atk <= 0) {
          n.atk = FIGHTER.cd;
          n.posT = 0.35;
          // A block only helps against a fighter in front of the character
          const inFront = (Math.sin(p.heading) * dx + Math.cos(p.heading) * dz) * -1 > 0;
          const dmg = block && inFront ? BLOCK_DMG : FIGHTER.dmg;
          this.hp = Math.max(0, this.hp - dmg);
          this.quietT = 0;
          this.pdir = inFront ? -1 : 1; // a hit from the front knocks the character back
          ev.push({ type: 'hurt', dmg, blocked: dmg === BLOCK_DMG });
        }
      }
    }

    // Show, pose and place the figure
    const d = Math.hypot(n.x - p.x, n.z - p.z);
    const vis = d < SHOW_R;
    n.sp.inst.visible = vis;
    n.bar.g.visible = false;
    if (!vis) return;
    const gy = groundY(n.x, n.z);
    n.sp.inst.position.set(n.x, gy, n.z);
    n.sp.inst.rotation.y = n.yaw;
    n.sp.inst.rotation.x = n.dir * (Math.PI / 2) * n.lay;
    let want = 'walk';
    if (n.mode === 'fall') want = 'fall';
    else if (n.mode === 'down' || n.mode === 'rise') want = 'idle';
    else if (n.mode === 'chase') want = n.posT > 0 ? 'jump' : 'walk';
    play(n.sp, want);
    n.sp.mixer.update(d < ACT_R ? dt : 0);
    const showBar = n.hurtT > 0 || (n.fighter && d < BAR_R);
    if (showBar) {
      n.bar.g.visible = true;
      n.bar.g.position.set(n.x, gy + 2.25, n.z);
      n.bar.g.quaternion.copy(this.camera.quaternion);
      const f = Math.max(0.001, n.hp / n.maxHp);
      n.bar.fill.scale.x = 1.1 * f;
      n.bar.fill.position.x = -0.55 + 0.55 * f;
    }
  }

  // Test helper for the QA run: a street fighter stands 1.2 m in front of the character.
  debugFighterInFront(p) {
    const n = this.pool.find((q) => q.fighter);
    n.x = p.x + Math.sin(p.heading) * 1.2;
    n.z = p.z + Math.cos(p.heading) * 1.2;
    n.tx = 1;
    n.tz = 0;
    n.amp = 0.0001;
    n.ph = 0;
    this.rebase(n);
    n.mode = 'walk';
    n.hp = n.maxHp;
    n.aggro = false;
    n.sp.inst.visible = true;
    return { x: n.x, z: n.z };
  }

  debugState() {
    return {
      hp: Math.round(this.hp),
      downT: +this.downT.toFixed(2),
      fighters: this.pool.filter((n) => n.fighter).map((n) => ({ mode: n.mode, hp: Math.round(n.hp), aggro: n.aggro })),
    };
  }
}
