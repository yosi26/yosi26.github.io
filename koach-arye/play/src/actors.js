// Actors: player, squad, enemies, civilians, hostages, wanted suspect, convoy vehicles
import * as THREE from 'three';
import { Humanoid, buildWeapon } from './humanoid.js';
import { GlbBody, pickKind, civReady, CIV_KINDS } from './glbbody.js';
import { CHAR, has, instance, footprint } from './models.js';
import { WEAPONS, weaponStats } from './weapons.js';
import { settings, DIFFICULTY } from './settings.js';
import { clamp, damp, dampAngle, wrapAngle, RNG, lerp } from './util.js';

import { towerNav } from './tower.js';
import { places, standFree, clearLine } from './civlife.js';
const V = THREE.Vector3;
let uid = 1;
let rng = new RNG(777);
// multiplayer: start every phone from the same seed so the same person looks the same to everyone
export function resetActorRng() { rng = new RNG(777); }

// ---------- ray helpers ----------
export function raySphere(o, d, c, r) { const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z; const b = ox * d.x + oy * d.y + oz * d.z; const cc = ox * ox + oy * oy + oz * oz - r * r; const h = b * b - cc; if (h < 0) return -1; const t = -b - Math.sqrt(h); return t >= 0 ? t : -1; }
export function rayCapsule(o, d, a, b, r) { // segment a-b
  const ba = new V().subVectors(b, a), oa = new V().subVectors(o, a);
  const baba = ba.dot(ba), bard = ba.dot(d), baoa = ba.dot(oa), rdoa = d.dot(oa), oaoa = oa.dot(oa);
  const A = baba - bard * bard, B = baba * rdoa - baoa * bard, C = baba * oaoa - baoa * baoa - r * r * baba; const h = B * B - A * C;
  if (h >= 0) { const t = (-B - Math.sqrt(h)) / A; const y = baoa + t * bard; if (y > 0 && y < baba && t >= 0) return t; const oc = y <= 0 ? oa : new V().subVectors(o, b); const bb = d.dot(oc), c2 = oc.dot(oc) - r * r; const h2 = bb * bb - c2; if (h2 > 0) { const t2 = -bb - Math.sqrt(h2); if (t2 >= 0) return t2; } }
  return -1;
}

// ---------- base actor ----------
export class Actor {
  constructor(game, spec, pos, team) {
    this.game = game; this.id = uid++; this.team = team; this.spec = spec;
    this.h = spec.makeBody ? spec.makeBody(spec) : new Humanoid(spec); game.scene.add(this.h.root);
    this.pos = pos.clone(); this.yaw = spec.yaw || 0; this.st = { vel: new V(), onGround: true };
    this.hp = this.maxHp = spec.hp || 100; this.alive = true; this.radius = 0.33; this.height = 1.8;
    this.anim = { speed: 0, f: 1, s: 0, crouch: false, aim: false, pitch: 0 }; this.crouch = false;
    this.deadT = 0; this.path = null; this.pathT = 0; this.visible = true; this.tag = spec.tag || null;
    this.h.root.position.copy(this.pos);
  }
  get eyeH() { return this.crouch ? 1.12 : 1.6; }
  eye(out = new V()) { return out.set(this.pos.x, this.pos.y + this.eyeH, this.pos.z); }
  center(out = new V()) { return out.set(this.pos.x, this.pos.y + (this.crouch ? 0.75 : 1.05), this.pos.z); }
  forward(out = new V()) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  giveWeapon(id, lo = {}) { this.wstats = weaponStats(id, lo); this.winfo = buildWeapon(WEAPONS[id].model, { optic: this.wstats.optic, suppressor: lo.suppressor, laser: lo.laser, grip: lo.grip }); this.h.setWeapon(this.winfo); this.mag = this.wstats.mag; this.fireT = 0; this.reloadT = -1; }
  // ray test against this actor's body. returns {t, part}
  rayHit(o, d, maxT) {
    if (!this.alive && this.deadT > 1.2) return null;
    const c = this.center(); const dx = c.x - o.x, dy = c.y - o.y, dz = c.z - o.z; const tc = dx * d.x + dy * d.y + dz * d.z;
    if (tc < -1 || tc > maxT + 1) return null;
    const px = o.x + d.x * tc - c.x, py = o.y + d.y * tc - c.y, pz = o.z + d.z * tc - c.z; if (px * px + py * py + pz * pz > 2.0) return null;
    this.h.root.updateMatrixWorld(true);
    const hv = this.h.hitVolumes();
    let best = -1, part = null;
    const th = raySphere(o, d, hv.head, hv.headR); if (th >= 0) { best = th; part = 'head'; }
    if (this.alive) {
      const neck = hv.head.clone(); neck.y -= 0.2;
      const tt = rayCapsule(o, d, hv.pelvis, neck, hv.torsoR); if (tt >= 0 && (best < 0 || tt < best)) { best = tt; part = 'torso'; }
      const feet = this.pos.clone(); feet.y += 0.15; const tl = rayCapsule(o, d, hv.pelvis, feet, 0.17); if (tl >= 0 && (best < 0 || tl < best)) { best = tl; part = 'legs'; }
    } else { // lying body: test a capsule along the ground
      const fd = this.fallDir ? new V(this.fallDir.x, 0, this.fallDir.z) : this.forward().multiplyScalar(-(this.h.pose.deathDir || 1)); const a = this.pos.clone().add(new V(0, 0.25, 0)); const b = a.clone().addScaledVector(fd, 1.6);
      const tt = rayCapsule(o, d, a, b, 0.25); if (tt >= 0 && (best < 0 || tt < best)) { best = tt; part = 'torso'; }
    }
    if (best < 0 || best > maxT) return null; return { t: best, part };
  }
  damage(amt, src, part, dir) { if (!this.alive) return; this.hp -= amt; this.hitFlash = true; this.lastAttacker = src; this.hitPart = part || 'torso'; if (dir) this.hitDir = dir.clone(); if (this.hp <= 0) this.die(dir, part, amt); }
  // death is physical: the body is thrown / folds depending on where and how hard it was hit, and falls away from the shooter
  die(dir, part, amt = 100) {
    this.alive = false; this.hp = 0; this.deadT = 0;
    const f = this.forward(); this.deathDir = dir ? (f.x * dir.x + f.z * dir.z > 0 ? -1 : 1) : 1;
    let fx = dir ? dir.x : -f.x * this.deathDir, fz = dir ? dir.z : -f.z * this.deathDir; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    this.fallDir = { x: fx, z: fz };
    const blast = !!dir && dir.y > 0.3; this.deathKind = blast ? 'blast' : part === 'head' ? 'head' : part === 'legs' ? 'legs' : 'torso';
    const power = clamp(amt / 160, 0.15, 1.6); let kv = this.deathKind === 'head' ? 0.8 : this.deathKind === 'legs' ? 0.5 : 1.3 + 2.6 * power;
    if (blast) kv = 4 + 4 * clamp(amt / 220, 0, 1);
    this.knock = new V(fx * kv, 0, fz * kv); if (blast) this.st.vel.y = 3.5 + 2.5 * clamp(amt / 220, 0, 1); this.st.onGround = !blast && this.st.onGround;
    if (this === this.game.player) this.knock.set(0, 0, 0);
    this.onDeath?.();
  }
  deadStep(dt) {
    this.deadT += dt; const k = this.knock; if (k) { this.st.vel.x = k.x; this.st.vel.z = k.z; k.multiplyScalar(Math.exp(-dt * (this.st.onGround ? 5 : 0.8))); } else { this.st.vel.x = 0; this.st.vel.z = 0; }
    this.physics(dt); this.syncVisual(dt);
  }
  // follow a path toward goal (x,z). returns true when arrived
  navTo(gx, gz, speed, dt, arriveR = 0.8, gy) {
    const W = this.game.world;
    if (this.game.level.towers) { const r = towerNav(this, gx, gz, gy, speed, dt, arriveR); if (r !== undefined) return r; }
    this.pathT -= dt;
    const goalMoved = !this.goal || Math.hypot(this.goal[0] - gx, this.goal[1] - gz) > 2;
    if (!this.path || this.pathT <= 0 || goalMoved) {
      this.goal = [gx, gz]; this.pathT = 1.2 + Math.random() * 0.6;
      if (W.gridLos(this.pos.x, this.pos.z, gx, gz)) this.path = [[gx, gz]];
      else this.path = W.findPath(this.pos.x, this.pos.z, gx, gz) || [[gx, gz]];
    }
    let wp = this.path[0];
    while (wp && Math.hypot(wp[0] - this.pos.x, wp[1] - this.pos.z) < (this.path.length > 1 ? 0.9 : arriveR)) { this.path.shift(); wp = this.path[0]; }
    if (!wp) { this.desiredVel(0, 0, dt); return true; }
    const dx = wp[0] - this.pos.x, dz = wp[1] - this.pos.z; const L = Math.hypot(dx, dz) || 1;
    this.desiredVel(dx / L * speed, dz / L * speed, dt);
    return false;
  }
  // a live frag lying close by (anyone's): the soldier notices it after a short reaction time and sprints away
  grenadeThreat(dt, react) {
    let near = null, nd = 7.5;
    for (const g of this.game.grenadesLive) { if (g.type !== 'frag' || g.dead) continue; const d = Math.hypot(g.pos.x - this.pos.x, g.pos.z - this.pos.z); if (d < nd && Math.abs(g.pos.y - this.pos.y) < 3) { nd = d; near = g; } }
    if (!near) { this.threat = null; return null; }
    if (near !== this.threat) { this.threat = near; this.threatT = react * (0.7 + Math.random() * 0.6); this.escape = null; }
    this.threatT -= dt; if (this.threatT > 0) return null;
    const room = this.roomAt?.();
    if (!this.escape && room) { const xs = [room.x0 + 0.8, room.x1 - 0.8], zs = [room.z0 + 0.8, room.z1 - 0.8]; let bd = -1; for (const x of xs) for (const z of zs) { const d = Math.hypot(x - near.pos.x, z - near.pos.z); if (d > bd) { bd = d; this.escape = [x, z]; } } }
    if (!this.escape) {
      const W = this.game.world; const base = Math.atan2(this.pos.z - near.pos.z, this.pos.x - near.pos.x);
      for (const off of [0, 0.7, -0.7, 1.4, -1.4]) { const p = W.nearestWalkable(this.pos.x + Math.cos(base + off) * 8, this.pos.z + Math.sin(base + off) * 8, 2); if (p) { this.escape = p; this.path = null; break; } }
    }
    return this.escape ? near : null;
  }
  runFromGrenade(dt) {
    this.crouch = false; this.sprinting = true; this.firingPose = false; this.aiming = false;
    if (this.roomAt?.()) { const dx = this.escape[0] - this.pos.x, dz = this.escape[1] - this.pos.z, d = Math.hypot(dx, dz); if (d > 0.4) this.desiredVel(dx / d * 4, dz / d * 4, dt, 14); else this.desiredVel(0, 0, dt); }
    else this.navTo(this.escape[0], this.escape[1], 4.8, dt, 0.8);
    this.yaw = dampAngle(this.yaw, Math.atan2(this.st.vel.x, this.st.vel.z), 10, dt);
    this.physics(dt); this.syncVisual(dt);
  }
  desiredVel(vx, vz, dt, accel = 10) { this.st.vel.x = damp(this.st.vel.x, vx, accel, dt); this.st.vel.z = damp(this.st.vel.z, vz, accel, dt); }
  physics(dt) {
    const blocked = this.game.world.moveChar(this.pos, this.st, dt, this.radius, this.height, 0.5);
    // separation from other actors
    for (const o of this.game.actors) {
      if (o === this || !o.alive || !this.alive || o.extracted || o.aboard || o.riding || o.safe) continue; const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z; const d2 = dx * dx + dz * dz;
      if (d2 < 0.45 && d2 > 1e-6 && Math.abs(this.pos.y - o.pos.y) < 1.5) { const d = Math.sqrt(d2); const p = (0.67 - d) * 0.5; this.pos.x += dx / d * p; this.pos.z += dz / d * p; }
    }
    return blocked;
  }
  syncVisual(dt, extra = {}) {
    const sp = Math.hypot(this.st.vel.x, this.st.vel.z);
    const f = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const fwd = sp > 0.1 ? (this.st.vel.x * f + this.st.vel.z * c) / sp : 1; const side = sp > 0.1 ? (this.st.vel.x * c - this.st.vel.z * f) / sp : 0;
    this.h.root.position.copy(this.pos); this.h.root.rotation.y = this.yaw;
    const fired = this._fired; this._fired = false; const hit = this.hitFlash; this.hitFlash = false;
    let fallX = 0, fallZ = 1, hitSide = 0; if (this.fallDir) { fallX = f * 0 + c * this.fallDir.x - f * this.fallDir.z; fallZ = f * this.fallDir.x + c * this.fallDir.z; }
    if (hit && this.hitDir) hitSide = Math.sign(c * this.hitDir.x - f * this.hitDir.z) || 0;
    this.h.update(dt, { speed: sp, f: fwd, s: -side, crouch: this.crouch, aim: this.aiming, ready: this.ready, pitch: this.aimPitch || 0, fired, hit, firing: this.firingPose, reload: this.reloadT >= 0 ? 1 - this.reloadT / (this.wstats?.reload || 1) : -1, dead: !this.alive, deathDir: this.deathDir, deathKind: this.deathKind, fallX, fallZ, hitPart: this.hitPart, hitSide, sprint: this.sprinting, ...extra });
  }
  muzzleWorld(out = new V()) {
    const j = this.h.joints.muzzle; if (!j) return this.eye(out);
    this.h.root.updateMatrixWorld(true); return out.copy(j).applyMatrix4(this.h.body.matrixWorld);
  }
  remove() { this.game.scene.remove(this.h.root); this.h.dispose(); }
}

// ---------- player ----------
export class Player extends Actor {
  constructor(game, pos, loadout) {
    super(game, { role: 'soldier', seed: 4242, nameTag: 'אריה', hero: true, beard: 0, eyepro: false, skin: '#bd7f63', vest: '#5a5a3c', model: settings.glbChars !== false && has(CHAR.hero) ? CHAR.hero : null, modelHeight: 1.8 }, pos, 'idf');
    const diff = DIFFICULTY[settings.difficulty]; this.hp = this.maxHp = diff.hp;
    this.lo = loadout;
    this.weapons = [this.makeW(loadout.primary, loadout), this.makeW(loadout.secondary, {})];
    this.wIdx = 0; this.equip(0, true);
    this.grenades = { frag: loadout.frag ?? 2, smoke: loadout.smoke ?? 1, flash: loadout.flash ?? 2 }; this.gType = 'frag';
    this.camYaw = this.yaw; this.camPitch = 0; this.recoilP = 0; this.recoilY = 0; this.spreadKick = 0; this.lastHurt = 99; this.shoulder = settings.shoulder === 'left' ? -1 : 1;
    this.sprinting = false; this.adsT = 0; this.interact = null; this.interactT = 0; this.nvgOn = false;
    this.stepT = 0; this.stance = 0;
  }
  makeW(id, lo) { const s = weaponStats(id, lo); const info = buildWeapon(WEAPONS[id].model, { optic: s.optic, suppressor: lo.suppressor, laser: lo.laser, grip: lo.grip, near: true }); return { id, s, info, mag: s.mag, reserve: s.reserve, fireT: 0 }; }
  get W() { return this.weapons[this.wIdx]; }
  equip(i, instant = false) { if (i === this.wIdx && !instant) return; this.wIdx = i; this.h.setWeapon(this.W.info); this.wstats = this.W.s; this.winfo = this.W.info; this.reloadT = -1; this.swapT = instant ? 0 : 0.45; if (!instant) this.game.audio.play('bolt', { vol: 0.3, rate: 1.15 }); }
  reload() {
    const W = this.W; if (this.reloadT >= 0 || W.mag >= W.s.mag || W.reserve <= 0) return; this.reloadT = W.s.reload; if (Math.random() < 0.5) this.game.audio.say('h_reload');
    // staged foley: magazine out, fresh magazine in, and the bolt only when the chamber is empty
    const G = this.game, T = W.s.reload, idx = this.wIdx, seq = this._relSeq = (this._relSeq || 0) + 1, dry = W.mag === 0;
    const still = () => this._relSeq === seq && this.wIdx === idx && this.reloadT >= 0 && this.alive;
    G.audio.play('mag_out', { vol: 0.7, rate: 1.0 });
    G.after(Math.max(0.15, T * 0.52), () => { if (still()) G.audio.play('mag', { vol: 0.75 }); });
    if (dry) G.after(Math.max(0.3, T * 0.82), () => { if (still()) G.audio.play('bolt', { vol: 0.7 }); });
  }
  damage(amt, src, part, dir) {
    if (!this.alive || this.game.godMode) return; super.damage(amt, src, part, dir); this.lastHurt = 0;
    this.game.gfx.fx.damage = Math.min(1.2, this.game.gfx.fx.damage + amt / 45); this.game.shake(0.25);
    if (dir) this.game.hud.damageDir(Math.atan2(-dir.x, -dir.z) - this.camYaw);
    if (this.alive && Math.random() < 0.15) this.game.audio.say('h_hit');
  }
}

// ---------- AI soldier (squad) ----------
export class Squadmate extends Actor {
  constructor(game, pos, spec, weapon, voice) {
    super(game, { role: 'soldier', ...spec }, pos, 'idf'); this.giveWeapon(weapon.id, weapon); this.voice = voice; this.hp = this.maxHp = 140;
    this.downed = false; this.reviveT = 0; this.thinkT = Math.random() * 0.3; this.target = null; this.burst = 0; this.burstT = 0; this.mode = 'follow'; this.slot = spec.slot || 0;
    this.holdPos = null; this.callT = 0;
  }
  damage(amt, src, part, dir) { if (this.downed || this.game.godSquad) return; this.hp -= amt * 0.6; this.hitFlash = true; if (this.hp <= 0) { this.hp = 0; this.downed = true; this.game.onSquadDown(this); this.game.audio.say(this.voice === 'dan' ? 'd_hit' : 'a_hit', { priority: 2 }); } }
  update(dt) {
    const G = this.game, P = G.leader();
    if (this.aboard) { const v = this.aboard; this.pos.copy(v.pos); this.st.vel.set(0, 0, 0); this.h.root.position.copy(v.pos); this.h.root.visible = false; return; }
    if (this.downed) { this.st.vel.set(0, this.st.vel.y, 0); this.physics(dt); this.syncVisual(dt, { sit: true, cover: true }); this.firingPose = false; return; }
    this.callT -= dt; this.thinkT -= dt;
    if (this.grenadeThreat(dt, 0.4)) { this.runFromGrenade(dt); return; }
    if (this.thinkT <= 0) {
      this.thinkT = 0.25 + Math.random() * 0.15;
      // find target
      const eye = this.eye(); let best = null, bd = this.eyeRange || 85; const mute = this.holdFire || (G.holdFire && !G.inCombat);
      for (const e of G.enemies) { if (!e.alive || e.hidden || mute) continue; const d = e.pos.distanceTo(this.pos); if (d > bd) continue; const c = e.center(); if (G.world.los(eye.x, eye.y, eye.z, c.x, c.y, c.z) && !G.fx.smokeBlocks(eye.x, eye.z, c.x, c.z)) { best = e; bd = d; } }
      if (best && !this.target && this.callT <= 0) { if (this.voice !== 'mute') G.audio.say(this.voice === 'dan' ? (Math.random() < 0.5 ? 'd_contact' : 'd_right') : (best.onRoof ? 'a_contact' : 'a_left')); this.callT = 8; }
      this.target = best;
      if (G.civiliansNear(this.pos, 25) && this.callT <= 0 && best) { if (this.voice !== 'mute') G.audio.say(this.voice === 'dan' ? 'd_civ' : 'a_hold'); this.callT = 15; }
    }
    // movement
    let gx, gz; const fy = P.camYaw ?? P.yaw; const side = this.slot % 2 === 0 ? -1 : 1;
    let gy = P.pos.y; const TW = G.level.towers, lead = this.mode !== 'hold' && TW && TW.at(P.pos), me = TW && (lead || TW.at(this.pos));
    if (this.mode === 'hold' && this.holdPos) { gx = this.holdPos.x; gz = this.holdPos.z; gy = this.holdPos.y; }
    else if (lead) { gx = P.pos.x; gz = P.pos.z; }
    else { const back = 2.4 + Math.floor(this.slot / 2) * 1.7; gx = P.pos.x - Math.sin(fy) * back + Math.cos(fy) * 1.6 * side; gz = P.pos.z - Math.cos(fy) * back - Math.sin(fy) * 1.6 * side; }
    let dist = Math.hypot(gx - this.pos.x, gz - this.pos.z); const pd = this.pos.distanceTo(P.pos);
    if (me && Math.abs(gy - this.pos.y) > 1.3) dist = Math.max(dist, 8); else if (lead) dist = Math.max(0, dist - 0.4 - (this.slot || 0) * 0.8);
    if (pd > 60 && this.mode !== 'hold') { // teleport catch-up when far and unseen
      const p = G.world.nearestWalkable(gx, gz, 4); if (p) { this.pos.set(p[0], G.world.support(p[0], p[1], P.pos.y + 3), p[1]); }
    }
    const engaged = !!this.target;
    const speed = dist > 7 ? 5.6 : dist > 2.5 ? (engaged ? 2.2 : 3.4) : 0;
    this.sprinting = speed > 5;
    if (speed > 0) this.navTo(gx, gz, speed, dt, 1.2, gy); else this.desiredVel(0, 0, dt);
    this.crouch = (engaged && speed < 3) || (P.crouch && speed < 3);
    // aim/shoot
    this.firingPose = false; this.ready = true; this.aiming = false;
    this.fireT -= dt;
    if (this.reloadT >= 0) { this.reloadT -= dt; if (this.reloadT < 0) this.mag = this.wstats.mag; }
    if (this.target && this.target.alive) {
      const c = this.target.center(); const e = this.eye(); const dx = c.x - e.x, dy = c.y - e.y, dz = c.z - e.z;
      this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 10, dt); this.aimPitch = Math.atan2(dy, Math.hypot(dx, dz)); this.aiming = true; this.firingPose = true;
      if (this.mag <= 0 && this.reloadT < 0) { this.reloadT = this.wstats.reload; if (Math.random() < 0.4 && this.voice !== 'mute') G.audio.say(this.voice === 'dan' ? 'd_reload' : 'a_reload'); }
      this.burstT -= dt;
      if (this.reloadT < 0 && this.fireT <= 0 && Math.abs(wrapAngle(Math.atan2(dx, dz) - this.yaw)) < 0.25) {
        if (this.burst <= 0 && this.burstT <= 0) { this.burst = this.voice === 'dan' ? 6 + (Math.random() * 6 | 0) : 3; this.burstT = 0.6 + Math.random() * 0.8; }
        if (this.burst > 0) {
          this.burst--; this.fireT = 60 / this.wstats.rpm * (this.voice === 'alon' ? 2.5 : 1); this.mag--;
          const acc = 0.022 + Math.hypot(dx, dz) * 0.0004; const m = this.muzzleWorld();
          G.fireBullet(this, m, new V(dx + (Math.random() - 0.5) * acc * 40, dy + (Math.random() - 0.5) * acc * 30, dz + (Math.random() - 0.5) * acc * 40).normalize(), this.wstats.dmg * 0.55, { ignoreCiv: true });
          this._fired = true;
        }
      }
    } else if (speed > 0.5) { this.yaw = dampAngle(this.yaw, Math.atan2(this.st.vel.x, this.st.vel.z), 6, dt); this.aimPitch = 0; }
    else { this.yaw = dampAngle(this.yaw, P.camYaw, 3, dt); }
    this.physics(dt); this.syncVisual(dt);
  }
}

// can the target see a crouched man standing here? (then the position is no longer cover)
const W_open = (G, pos, tgt) => G.world.los(pos.x, pos.y + 0.95, pos.z, tgt.pos.x, tgt.pos.y + 1.45, tgt.pos.z);

// ---------- enemy ----------
export class Enemy extends Actor {
  constructor(game, pos, opts = {}) {
    const em = settings.glbChars === false ? null : opts.rpg ? 'enemy2' : (opts.roof && rng.chance(0.45)) ? 'enemy4' : rng.chance(0.4) ? 'enemy3' : 'enemy1';
    super(game, { role: 'enemy', seed: rng.int(1, 99999), band: opts.band || '#2f8a3a', yaw: opts.yaw ?? rng.range(0, 6.28), tag: opts.tag, model: em && has(em) ? em : null, modelHeight: rng.range(1.76, 1.86) }, pos, 'enemy');
    this.giveWeapon(opts.rpg ? 'rpg' : 'ak'); this.isRPG = !!opts.rpg; this.hp = this.maxHp = opts.hp || 100;
    this.state = opts.state || 'idle'; this.home = pos.clone(); this.onRoof = !!opts.roof; this.stationary = !!opts.roof || !!opts.stationary;
    this.alertT = 0; this.reactT = 0; this.target = null; this.lastSeen = null; this.thinkT = Math.random() * 0.4; this.burst = 0; this.burstT = 1 + Math.random();
    this.moveT = 2 + Math.random() * 3; this.coverGoal = null; this.goalPos = opts.goal || null; this.mode = opts.mode || 'defend';
    this.viewRange = game.mission.night ? 34 : 95; this.ambushR = opts.ambushR || 0; this.hidden = !!opts.hiddenUntil; this.hiddenUntil = opts.hiddenUntil || null;
    this.patrol = opts.patrol ? [pos.clone(), pos.clone().add(new V(rng.range(-12, 12), 0, rng.range(-12, 12)))] : null; this.pIdx = 1;
    this.stunT = 0; this.diff = DIFFICULTY[settings.difficulty]; this.breachT = 0;
    // tactical state: suppression (rounds passing close), grenades, flanking timer, one-off retreat when badly hurt
    this.suppress = 0; this.nades = (this.isRPG || settings.difficulty === 'easy') ? 0 : (rng.chance(0.5) ? 1 : 2); this.nadeT = 8 + rng.range(0, 10); this.flankT = 10 + rng.range(0, 10);
    this.retreatT = 0; this.retreated = false; this.scanT = 0;
    if (opts.crouch) this.crouch = true;
    this.cover = null; this.peeking = false; this.flanking = 0; this.searchT = 0; this.suppressFire = false;
  }
  // ---- houses: the nav grid keeps out of rooms, so they are entered and left through a doorway on a fixed route ----
  roomAt() { const p = this.pos; for (const q of this.game.level.interiors || []) if (!q.walk && p.x > q.x0 - 0.15 && p.x < q.x1 + 0.15 && p.z > q.z0 - 0.15 && p.z < q.z1 + 0.15 && p.y < q.y1 - 0.5) return q; return null; }
  doorsOf(q) { return q.doors || (q.doors = (this.game.level.doorways || []).filter(d => { const x = d.x + d.nx, z = d.z + d.nz; return x > q.x0 - 0.4 && x < q.x1 + 0.4 && z > q.z0 - 0.4 && z < q.z1 + 0.4; })); }
  nearDoor(q) { let best = null, bd = 1e9; for (const d of this.doorsOf(q)) { const dd = Math.hypot(d.x - this.pos.x, d.z - this.pos.z); if (dd < bd) { bd = dd; best = d; } } return best; }
  routeIn(d, spot) { const W = this.game.world; const o = W.nearestWalkable(d.x - d.nx * 1.5, d.z - d.nz * 1.5, 3); if (!o) return false; this.route = [{ p: o, nav: true }, { p: [d.x - d.nx * 0.9, d.z - d.nz * 0.9] }, { p: [d.x + d.nx * 0.9, d.z + d.nz * 0.9] }, { p: spot }]; this.routeT = 0; return true; }
  routeOut(q) { const d = this.nearDoor(q); if (!d) return false; this.route = [{ p: [d.x + d.nx * 0.9, d.z + d.nz * 0.9] }, { p: [d.x - d.nx * 1.2, d.z - d.nz * 1.2] }]; this.routeT = 0; this.cover = null; this.coverGoal = null; return true; }
  followRoute(speed, dt) { // true when finished (or given up)
    const leg = this.route && this.route[0]; if (!leg) return true;
    const dx = leg.p[0] - this.pos.x, dz = leg.p[1] - this.pos.z, d = Math.hypot(dx, dz); this.routeT += dt;
    if (d < (leg.nav ? 0.9 : 0.4)) { this.route.shift(); return !this.route.length; }
    if (this.routeT > 14) return true;
    if (leg.nav) this.navTo(leg.p[0], leg.p[1], speed, dt, 0.6); else this.desiredVel(dx / d * speed, dz / d * speed, dt, 14);
    return false;
  }
  // is there room for a man to stand on this spot (furniture, walls)?
  clearAt(x, y, z) { for (const b of this.game.world.query(x - 0.4, z - 0.4, x + 0.4, z + 0.4)) if (b.solid && b.maxY > y + 0.45 && b.minY < y + 1.7 && x > b.minX - 0.34 && x < b.maxX + 0.34 && z > b.minZ - 0.34 && z < b.maxZ + 0.34) return false; return true; }
  // pick a fighting position: hidden when crouched but able to shoot when standing is best; windows and doorways of
  // nearby houses are candidates too. Cheap enough because it only runs every few seconds per man.
  findCover(tgt, radius = 10) {
    const G = this.game, W = G.world; const tx = tgt.pos.x, tz = tgt.pos.z, te = tgt.pos.y + 1.45;
    const cand = [];
    for (let i = 0; i < 14; i++) { const a = Math.random() * 6.283, r = 1.5 + Math.random() * radius; cand.push([this.pos.x + Math.cos(a) * r, this.pos.z + Math.sin(a) * r, 0]); }
    const here = this.roomAt(); if (here) cand.length = 0; // already in a house: only move between its windows
    const near = here ? [here] : (G.level.interiors || []).filter(q => Math.abs((q.x0 + q.x1) / 2 - this.pos.x) < 28 && Math.abs((q.z0 + q.z1) / 2 - this.pos.z) < 28)
      .sort((a, b) => Math.hypot((a.x0 + a.x1) / 2 - this.pos.x, (a.z0 + a.z1) / 2 - this.pos.z) - Math.hypot((b.x0 + b.x1) / 2 - this.pos.x, (b.z0 + b.z1) / 2 - this.pos.z)).slice(0, 3);
    for (const q of near) {
      const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2; if (!here && (Math.hypot(cx - this.pos.x, cz - this.pos.z) > 28 || Math.abs(q.y0 - this.pos.y) > 1.2 || this.mode === 'infiltrate')) continue;
      let door = null;
      if (!q.walk) {
        if (!here) { door = this.nearDoor(q); if (!door) continue; let held = 0; for (const o of G.enemies) if (o !== this && o.alive && o.cover?.q === q) held++; if (held >= 2) continue; }
      }
      if (!q.walk) for (const d of this.doorsOf(q)) cand.push([d.x + d.nx * 0.7, d.z + d.nz * 0.7, 1, q, here ? null : d]); // the doorway itself
      const alongX = Math.abs(tz - cz) > Math.abs(tx - cx); // the wall that faces the target
      for (const k of [0.15, 0.3, 0.5, 0.7, 0.85]) for (const inset of [0.55, 0.9]) cand.push(alongX ? [q.x0 + (q.x1 - q.x0) * k, tz > cz ? q.z1 - inset : q.z0 + inset, 1, q, door] : [tx > cx ? q.x1 - inset : q.x0 + inset, q.z0 + (q.z1 - q.z0) * k, 1, q, door]);
    }
    let best = null, bs = 1.5;
    for (const [x, z, inside, q, door] of cand) {
      const closed = q && !q.walk; // a room the nav grid does not cover
      if (closed ? !this.clearAt(x, q.y0, z) : !W.walkable(x, z)) continue;
      if (Math.hypot(x - this.home.x, z - this.home.z) > (inside ? 34 : 24)) continue;
      const dt = Math.hypot(tx - x, tz - z); if (dt < (inside ? 4 : 8) || dt > 55) continue;
      let crowd = 0; for (const o of G.enemies) if (o !== this && o.alive && (Math.hypot(o.pos.x - x, o.pos.z - z) < 2.2 || (o.cover && Math.hypot(o.cover.p[0] - x, o.cover.p[1] - z) < 2.2))) crowd++;
      const travel = door ? Math.hypot(door.x - this.pos.x, door.z - this.pos.z) * 0.7 : Math.hypot(x - this.pos.x, z - this.pos.z);
      const y = closed ? q.y0 : W.support(x, z, this.pos.y + 0.9); if (Math.abs(y - this.pos.y) > 2.5) continue;
      const hidden = !W.los(x, y + 0.95, z, tx, te, tz); const sees = W.los(x, y + 1.6, z, tx, te - 0.2, tz);
      if (!hidden && !inside) continue;
      if (inside && !sees) continue; // no point hiding in a house with nothing to shoot at
      const score = (hidden ? 2.5 : 0) + (sees ? 2.5 : 0) + (inside ? 1.8 : 0) - travel * 0.11 - Math.max(0, Math.abs(dt - 24) - 8) * 0.05 - crowd * 2 + Math.random() * 0.6;
      if (score > bs) { bs = score; best = { p: [x, z], peek: hidden && sees, hidden: hidden && !sees, q: closed ? q : null, door }; }
    }
    return best;
  }
  alert(pos, level = 1) {
    if (!this.alive || this.state === 'surrender') return;
    if (this.state === 'idle' || this.state === 'patrol') { this.state = 'alert'; this.reactT = (0.5 + Math.random() * 0.5) * this.diff.react; }
    if (pos) this.lastSeen = pos.clone(); this.alertT = 12;
  }
  damage(amt, src, part, dir) { super.damage(amt, src, part, dir); if (this.alive) { this.alert(src?.pos); this.target = src; this.reactT = 0; } }
  onDeath() { this.game.onEnemyDeath(this); }
  update(dt) {
    const G = this.game;
    if (!this.alive) { this.deadStep(dt); return; }
    if (this.hiddenUntil && this.hidden) { if (this.hiddenUntil()) { this.hidden = false; this.state = 'alert'; this.reactT = 0.4; } else { this.syncVisual(dt, { crouch: true }); this.crouch = true; return; } }
    if (this.stunT > 0) { this.stunT -= dt; this.desiredVel(0, 0, dt); this.physics(dt); this.syncVisual(dt, { cover: true }); return; }
    this.thinkT -= dt; this.fireT -= dt; this.alertT -= dt; this.suppress = Math.max(0, this.suppress - dt * 0.5); this.nadeT -= dt; this.flankT -= dt; this.retreatT = Math.max(0, this.retreatT - dt);
    if (this.reloadT >= 0) { this.reloadT -= dt; if (this.reloadT < 0) this.mag = this.wstats.mag; }
    // perception
    if (this.thinkT <= 0) {
      this.thinkT = 0.2 + Math.random() * 0.15;
      const eye = this.eye(); let best = null, bd = 1e9; const fwd = this.forward();
      for (const t of G.idfUnits()) {
        if (!t.alive || t.downed || t.aboard) continue; const c = t.center(); const dx = c.x - eye.x, dz = c.z - eye.z; const d = Math.hypot(dx, dz);
        let range = this.viewRange * (t.crouch ? 0.8 : 1) * (t === G.player && G.player.stealthy ? 0.7 : 1);
        if (this.state === 'combat' || this.state === 'alert') range *= 1.5; else range *= 0.5;
        if (d > range) continue;
        const ang = (dx * fwd.x + dz * fwd.z) / (d || 1);
        if (this.state !== 'combat' && ang < -0.1 && d > 6) continue;
        if (!G.world.los(eye.x, eye.y, eye.z, c.x, c.y + 0.3, c.z)) continue;
        if (G.fx.smokeBlocks(eye.x, eye.z, c.x, c.z)) continue;
        if (d < bd) { bd = d; best = t; }
      }
      if (best) {
        if (this.state !== 'combat') { this.reactT = (this.state === 'alert' ? 0.35 : 0.8 + Math.random() * 0.5) * this.diff.react; G.alertNearby(this, best.pos, 22); if (Math.random() < 0.3 && best === G.player) G.audio.say(this.onRoof ? 'h_roof' : 'h_contact'); }
        this.state = 'combat'; this.target = best; this.lastSeen = best.pos.clone(); this.seeT = 0; this.alertT = 14;
      } else if (this.state === 'combat') { this.seeT = (this.seeT || 0) + 0.25; if (this.seeT > 4) { this.state = 'alert'; } }
      else if (this.state === 'alert' && this.alertT <= 0 && !this.roomAt()) this.state = this.patrol ? 'patrol' : 'idle';
    }
    this.firingPose = false; this.aiming = false; this.ready = this.state !== 'idle';
    if (!this.stationary && this.grenadeThreat(dt, settings.difficulty === 'easy' ? 0.9 : 0.45)) { this.cover = null; this.coverGoal = null; this.route = null; this.runFromGrenade(dt); return; }
    let speed = 0; let gx = this.pos.x, gz = this.pos.z;
    if (this.state === 'idle' || this.state === 'patrol') {
      if (this.mode === 'infiltrate' && this.goalPos) { speed = 2.6; gx = this.goalPos.x; gz = this.goalPos.z; this.crouch = false; }
      else if (this.patrol) { const p = this.patrol[this.pIdx]; speed = 1.3; gx = p.x; gz = p.z; if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 1) this.pIdx = 1 - this.pIdx; }
      if (speed > 0) { this.navTo(gx, gz, speed, dt, 1, this.mode === 'infiltrate' ? this.goalPos.y : undefined); this.yaw = dampAngle(this.yaw, Math.atan2(this.st.vel.x, this.st.vel.z), 5, dt); } else this.desiredVel(0, 0, dt);
    } else if (this.state === 'alert') {
      if (this.lastSeen && !this.stationary) {
        const d = Math.hypot(this.lastSeen.x - this.pos.x, this.lastSeen.z - this.pos.z); this.searchT -= dt;
        const room = this.roomAt(), tw = G.level.towers && G.level.towers.at(this.pos);
        if (this.route) { speed = 2.2; if (this.followRoute(speed, dt)) this.route = null; }
        else if (tw) { if (d > 2.5 || Math.abs(this.lastSeen.y - this.pos.y) > 1.5) { speed = 2.6; this.navTo(this.lastSeen.x, this.lastSeen.z, speed, dt, 1.6, this.lastSeen.y); } else this.desiredVel(0, 0, dt); }
        else if (room) { if (d > 14 && this.alertT < 6 && this.routeOut(room)) speed = 2.2; else this.desiredVel(0, 0, dt); }
        else if (this.coverGoal) { speed = 1.9; if (this.navTo(this.coverGoal[0], this.coverGoal[1], speed, dt, 0.8)) { this.coverGoal = null; this.searchT = 2.5 + Math.random() * 2; } }
        else if (d > 9) { speed = 2.8; this.navTo(this.lastSeen.x, this.lastSeen.z, speed, dt, 4); }
        else { this.desiredVel(0, 0, dt); if (this.searchT <= 0) { this.searchT = 6; const a = Math.random() * 6.283; this.coverGoal = G.world.nearestWalkable(this.lastSeen.x + Math.cos(a) * 6, this.lastSeen.z + Math.sin(a) * 6, 3); } }
      }
      else if (this.mode === 'infiltrate' && this.goalPos) { speed = 3; this.navTo(this.goalPos.x, this.goalPos.z, speed, dt, 1.5, this.goalPos.y); }
      else this.desiredVel(0, 0, dt);
      if (this.lastSeen) { const base = Math.atan2(this.lastSeen.x - this.pos.x, this.lastSeen.z - this.pos.z); if (speed === 0) { this.scanT += dt; this.yaw = dampAngle(this.yaw, base + Math.sin(this.scanT * 0.7) * 1.3, 3, dt); } else this.yaw = dampAngle(this.yaw, base, 4, dt); } // arrived: look around instead of freezing
      this.crouch = false;
    } else if (this.state === 'combat' && this.target) {
      const tgt = this.target; const c = tgt.center(); const e = this.eye(); const dx = c.x - e.x, dy = c.y - e.y, dz = c.z - e.z; const dist = Math.hypot(dx, dz);
      this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 7, dt); this.aimPitch = Math.atan2(dy, dist); this.aiming = true; this.firingPose = true;
      // badly hurt: fall back once, away from the threat, and stay low for a few seconds
      const tw = G.level.towers && G.level.towers.at(this.pos); const room = this.roomAt() || tw;
      if (!this.retreated && !this.stationary && !this.isRPG && !room && !this.route && this.hp < this.maxHp * 0.35) {
        this.retreated = true; this.retreatT = 4 + Math.random() * 2; const L0 = Math.hypot(dx, dz) || 1;
        const p = G.world.nearestWalkable(this.pos.x - dx / L0 * 11, this.pos.z - dz / L0 * 11, 4); if (p) { this.coverGoal = p; this.moveT = 6; }
      }
      // flanking: now and then circle round to the side of the target instead of trading fire from the same spot
      this.flanking = Math.max(0, this.flanking - dt);
      let partners = 0, flankers = 0; for (const o of G.enemies) if (o !== this && o.alive && o.state === 'combat' && o.target === tgt) { partners++; if (o.flanking > 0) flankers++; }
      if (!this.stationary && !this.isRPG && !room && !this.route && this.flankT <= 0 && this.retreatT <= 0 && this.suppress < 0.5) {
        this.flankT = 10 + Math.random() * 8;
        if (settings.difficulty !== 'easy' && dist > 12 && partners >= 1 && flankers === 0 && Math.random() < 0.7) {
          const sg = Math.random() < 0.5 ? 1 : -1; const px = -dz / (dist || 1) * sg, pz = dx / (dist || 1) * sg;
          const p = G.world.nearestWalkable(tgt.pos.x + px * 17 - dx / (dist || 1) * 6, tgt.pos.z + pz * 17 - dz / (dist || 1) * 6, 4);
          if (p && Math.hypot(p[0] - this.home.x, p[1] - this.home.z) < 32) { this.coverGoal = p; this.cover = null; this.moveT = 9; this.flanking = 9; }
        }
      }
      // lost sight of the target for a moment: lob a grenade at where it was last seen
      if (!this.isRPG && this.nades > 0 && this.nadeT <= 0 && this.lastSeen && (this.seeT || 0) > 1.5 && this.retreatT <= 0) {
        if (G.enemyGrenade(this, this.lastSeen)) { this.nades--; this.nadeT = 14 + Math.random() * 8; } else this.nadeT = 3;
      }
      // reposition
      this.moveT -= dt;
      if (tw && !this.stationary && this.moveT <= 0) { this.moveT = 3 + Math.random() * 4; this.cover = null; this.coverGoal = G.level.towers.pick(this, tgt); }
      else if (!tw && !this.stationary && this.moveT <= 0 && this.retreatT <= 0 && this.flanking <= 0 && !this.route) {
        this.moveT = 4 + Math.random() * 4;
        if (this.mode === 'infiltrate' && this.goalPos && Math.random() < 0.5) { this.coverGoal = [this.goalPos.x, this.goalPos.z]; this.cover = null; }
        else {
          // stay in a position that still works, otherwise look for a better one
          const still = this.cover && !W_open(G, this.pos, tgt);
          if (!still || Math.random() < (room ? 0.4 : 0.25)) {
            const c = this.findCover(tgt);
            if (c && c.q && !room) { if (this.routeIn(c.door, c.p)) { this.cover = c; this.coverGoal = null; this.moveT = 12; } }
            else if (c && room) { this.cover = c; this.coverGoal = null; this.route = [{ p: c.p }]; this.routeT = 0; }
            else if (c) { this.cover = c; this.coverGoal = c.p; this.moveT = 7 + Math.random() * 4; }
            else if (room) { if (dist > 30 || this.seeT > 2) this.routeOut(room); }
            else { this.cover = null; const a = Math.random() * 6.28, r = 3 + Math.random() * 5; const p = G.world.nearestWalkable(this.pos.x + Math.cos(a) * r, this.pos.z + Math.sin(a) * r, 3); this.coverGoal = p && Math.hypot(p[0] - this.home.x, p[1] - this.home.z) < 22 ? p : null; }
          }
        }
      }
      if (this.suppress > 0.7 && this.retreatT <= 0 && (!this.cover || this.cover.p !== this.coverGoal)) this.coverGoal = null; // pinned down: stay put unless running into cover
      if (this.route) { speed = 3.3; if (this.followRoute(speed, dt)) this.route = null; }
      else if (this.coverGoal) { speed = this.retreatT > 0 || this.flanking > 0 ? 3.9 : 3.2; if (this.navTo(this.coverGoal[0], this.coverGoal[1], speed, dt, 0.8)) { this.coverGoal = null; this.flanking = 0; } }
      else this.desiredVel(0, 0, dt);
      // shoot: the burst clock runs all the time so a man behind cover rises just before he fires
      this.reactT -= dt; if (this.reloadT < 0) this.burstT -= dt;
      const atCover = !this.coverGoal && !this.route && this.cover && this.cover.peek && Math.hypot(this.cover.p[0] - this.pos.x, this.cover.p[1] - this.pos.z) < 1.3;
      if (this.onRoof || this.coverGoal || this.route) this.crouch = false;
      else if (atCover) this.crouch = this.reloadT >= 0 || this.suppress > 0.85 || !(this.burst > 0 || this.burstT <= 0.55);
      else this.crouch = this.reloadT >= 0 || this.suppress > 0.4 || this.retreatT > 0 || Math.sin(G.time * 0.7 + this.id) > 0.4;
      const facing = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.yaw)) < 0.3;
      // lost him behind something: sometimes put a few rounds on the spot where he was, to keep his head down
      if (!this.isRPG && this.burst <= 0 && this.burstT <= 0 && this.seeT >= 0.5 && this.seeT < 3 && this.lastSeen && this.reloadT < 0 && facing) {
        this.burstT = 1.2 + Math.random();
        if (flankers > 0 || Math.random() < 0.35) {
          const m = this.muzzleWorld(); const d = new V(this.lastSeen.x - m.x, this.lastSeen.y + 0.9 - m.y, this.lastSeen.z - m.z); const L = d.length(); d.divideScalar(L || 1);
          const wall = G.world.raycast(m.x, m.y, m.z, d.x, d.y, d.z, L, { ignoreGlass: true });
          if (!wall || wall.t > L - 2.5) { this.suppressFire = true; this.burst = 2 + (Math.random() * 3 | 0); }
        }
      }
      if (this.suppressFire && this.seeT < 0.5) this.suppressFire = false;
      if (this.suppressFire && this.burst > 0 && this.fireT <= 0 && this.reloadT < 0 && this.lastSeen) {
        this.burst--; this.fireT = 60 / this.wstats.rpm * 1.3; this.mag--; if (this.mag <= 0) this.reloadT = this.wstats.reload;
        const m = this.muzzleWorld(); const dd = new V(this.lastSeen.x - m.x, this.lastSeen.y + 0.9 - m.y, this.lastSeen.z - m.z).normalize();
        dd.x += (Math.random() - 0.5) * 0.14; dd.y += (Math.random() - 0.5) * 0.08; dd.z += (Math.random() - 0.5) * 0.14; dd.normalize();
        G.fireBullet(this, m, dd, this.wstats.dmg * this.diff.enemyDmg, { ignoreCiv: true }); this._fired = true; this.firingPose = true;
        if (this.burst <= 0) this.suppressFire = false;
      }
      else if (this.reactT <= 0 && this.seeT < 0.5 && this.reloadT < 0 && (this.retreatT <= 0 || this.suppress < 0.3) && facing) {
        if (this.isRPG) {
          if (this.fireT <= 0 && dist > 12) { this.fireT = 7 + Math.random() * 3; G.fireRocket(this, this.muzzleWorld(), c); this._fired = true; G.audio.say('a_rpg', { priority: 2 }); }
        } else {
          if (this.burst <= 0 && this.burstT <= 0) { this.burst = 2 + (Math.random() * 5 | 0); this.burstT = ((0.8 + Math.random() * 1.4) / this.diff.enemyAcc + (this.suppress > 0.7 ? 0.8 : 0)) * (flankers > 0 ? 0.7 : 1); }
          if (this.burst > 0 && this.fireT <= 0) {
            this.burst--; this.fireT = 60 / this.wstats.rpm; this.mag--; if (this.mag <= 0) this.reloadT = this.wstats.reload;
            const tv = tgt.st.vel; const moving = Math.hypot(tv.x, tv.z);
            const spread = (0.035 + dist * 0.0009 + moving * 0.012 + (tgt.crouch ? 0.012 : 0)) / this.diff.enemyAcc * (this.state === 'combat' ? 1 : 1.5) * (1 + this.suppress * 1.8);
            const m = this.muzzleWorld(); const dd = new V(c.x - m.x, c.y - m.y, c.z - m.z).normalize();
            dd.x += (Math.random() - 0.5) * spread * 2; dd.y += (Math.random() - 0.5) * spread * 1.4; dd.z += (Math.random() - 0.5) * spread * 2; dd.normalize();
            G.fireBullet(this, m, dd, this.wstats.dmg * this.diff.enemyDmg, { ignoreCiv: true });
            this._fired = true;
          }
        }
      }
      if (!tgt.alive || tgt.downed) { this.state = 'alert'; this.target = null; }
    } else this.desiredVel(0, 0, dt);
    this.sprinting = speed > 4;
    if (this.stationary && this.onRoof) { this.st.vel.x = 0; this.st.vel.z = 0; }
    this.physics(dt); this.syncVisual(dt);
  }
}

// ---------- civilian ----------
// Everyday life: walks around, visits houses, stops to talk. When there is shooting: runs into the nearest open house
// (or behind a building when there is none), stays low there, and comes out again once it has been quiet for a while.
// state is one of idle / flee / hide (sent to the other players as its first letter); act says what is being done in it.
export class Civilian extends Actor {
  constructor(game, pos, opts = {}) {
    const female = opts.female ?? rng.chance(0.5);
    // the Meshy GLB civilians replace the old procedural ones everywhere (procedural body only as a fallback if the models are missing)
    const kind = civReady() ? pickKind(rng, { theme: game.mission?.theme, female: opts.female, kind: opts.kind, role: opts.role }) : null;
    const seed = rng.int(1, 99999);
    super(game, { role: 'civilian', female: kind ? !!CIV_KINDS[kind].female : female, seed, scarfChance: opts.scarfChance ?? 0.45, yaw: rng.range(0, 6.28), makeBody: kind ? (sp) => new GlbBody({ kind, seed, hVar: 1 + (CIV_KINDS[kind].kid ? 0 : rng.range(-0.03, 0.03)) }) : null }, pos, 'civ');
    this.kind = kind; this.home = pos.clone(); this.state = 'idle'; this.wanderT = rng.range(0.2, 2.5); this.fearT = 0; this.goal = null; this.hp = this.maxHp = 60; this.shelter = opts.shelter || null;
    this.idleAnim = rng.chance(0.3); this.flinchT = 0; this.stay = !!opts.stay; this.chatty = rng.chance(0.28) || !!opts.stay;
    this.fleeSpeed = this.h.fleeSpeed || 4.6; this.walkSpeed = this.h.walkSpeed || 1.2;
    this.dest = null; this.house = null; this.inHouse = false; this.route = null; this.act = 'stand'; this.actT = this.wanderT; this.restless = 0;
    if (this.h.isGlb) { this.radius = this.h.kid ? 0.26 : 0.31; this.height = this.h.H + 0.05; }
  }
  // ---- fear ----
  scare(from) {
    if (!this.alive || this.safe) return; const now = this.game.time; const at = from ? from.clone() : null;
    this.fearT = 13 + Math.random() * 8;
    if (this.state === 'flee') { if (this.shelter && !this.toShelter && !this.inHouse) { this.planned = false; this.route = null; } return; }
    if (this.state === 'hide') {
      // caught in the open again: run on. Inside a house, or after a run a moment ago: stay down
      if (this.shelter && !this.inHouse) { this.state = 'idle'; } else if (this.inHouse || this.indoor || !at || now < (this.runAgain || 0) || at.distanceTo(this.pos) > 26 || !this.game.world.los(at.x, at.y + 1.3, at.z, this.pos.x, this.pos.y + 0.8, this.pos.z)) return;
    }
    const again = this.state === 'hide'; this.state = 'flee'; this.walkTo = null; this.fleeFrom = at || this.pos.clone(); this.fleeT = 0; this.act = 'stand';
    // startle: a short flinch (longer for the elderly) before running
    if (this.h.isGlb && !again) { this.flinchT = 0.1 + Math.random() * 0.35 + (this.h.old ? 0.2 : 0); if (from) this.yaw = Math.atan2(from.x - this.pos.x, from.z - this.pos.z); }
    this.dest = null; this.planned = false;
  }
  release() { if (this.house) { if (this.house.spot.who === this) this.house.spot.who = null; this.house = null; } }
  planFlee() {
    this.planned = true; this.path = null; this.route = null; const pl = places(this.game);
    if (this.indoor) { this.corner(); return; }
    if (this.shelter) { this.toShelter = true; this.release(); this.dest = [this.shelter.x, this.shelter.z]; return; }
    if (this.inHouse && this.house) {      // already in (or in the doorway of) a house: down on the floor, away from the door
      const { h, spot } = this.house; if ((this.pos.x - h.x) * h.nx + (this.pos.z - h.z) * h.nz < 0.3) this.enter(); else if (Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z) > 0.5) { this.routeT = 0; this.route = [{ x: spot.x, z: spot.z }]; } else this.state = 'hide';
      return;
    }
    this.release(); this.house = this.house || pl.shelter(this, this.fleeFrom, this.near ?? 48);
    this.dest = this.house ? this.house.h.out : this.near ? null : pl.cover(this, this.fleeFrom);
    if (!this.dest) this.state = 'hide';
  }
  // someone in a flat: to the corner of the room that is farthest from the noise
  corner() {
    const W = this.game.world; let best = null, bs = -1e9; const y = this.pos.y;
    if (!this.game.level.towers?.at(this.pos)) { this.near = 14; this.indoor = false; this.planFlee(); this.indoor = true; return; }
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283; for (const r of [1.2, 2.2, 3.2]) { const x = this.home.x + Math.cos(a) * r, z = this.home.z + Math.sin(a) * r; if (!standFree(W, x, z, y) || Math.abs(W.support(x, z, y + 0.5, 0.15) - y) > 0.3 || !clearLine(W, this.pos.x, this.pos.z, x, z, y)) continue; const s = Math.hypot(x - this.fleeFrom.x, z - this.fleeFrom.z) + Math.random() * 1.5; if (s > bs) { bs = s; best = { x, z }; } } }
    if (best) this.route = [best]; else this.state = 'hide';
  }
  // ---- moving through a doorway: a straight line over fixed points, the walking grid does not reach into the rooms ----
  followRoute(speed, dt) {
    const q = this.route[0]; const dx = q.x - this.pos.x, dz = q.z - this.pos.z, L = Math.hypot(dx, dz);
    if (L < 0.28) { this.route.shift(); this.routeT = 0; if (!this.route.length) { this.route = null; return true; } return false; }
    const v = Math.min(speed, 2.8, 0.7 + L * 3); this.desiredVel(dx / L * v, dz / L * v, dt, 14); this.routeT = (this.routeT || 0) + dt;
    if (this.routeT > 4) { this.route = null; this.routeT = 0; return null; }      // wedged: give up
    return false;
  }
  enter() { const { h, spot } = this.house; this.routeT = 0; this.route = [{ x: h.x - h.nx * 0.5, z: h.z - h.nz * 0.5 }, { x: h.x + h.nx * 0.45, z: h.z + h.nz * 0.45 }, { x: spot.x, z: spot.z }]; this.inHouse = true; }
  leave() { const { h } = this.house; this.routeT = 0; this.route = [{ x: h.x + h.nx * 0.45, z: h.z + h.nz * 0.45 }, { x: h.x - h.nx * 0.5, z: h.z - h.nz * 0.5 }, { x: h.out[0], z: h.out[1] }]; this.act = 'exit'; }
  // walking somewhere over the grid without getting anywhere = blocked
  stuck(dt, limit = 1.6) { const l = this._lp || (this._lp = this.pos.clone()); this._lt = (this._lt || 0) + dt; if (l.distanceTo(this.pos) > 0.45) { l.copy(this.pos); this._lt = 0; } if (this._lt > limit) { this._lt = 0; l.copy(this.pos); return true; } return false; }
  damage(amt, src, part, dir) { if (!this.alive) return; this.release(); super.damage(amt, src, part, dir); this.game.onCivilianHit(this, src); }

  // ---- everyday life ----
  nextAct() {
    const G = this.game, W = G.world, R = Math.random; this._lt = 0; this.restless++; this.path = null;
    if (this.inHouse && this.house) { this.leave(); return; }
    // two or three legs of walking, then a stop
    if (this.restless % 3 === 0 && R() < 0.8) { this.act = 'stand'; this.actT = 1.5 + R() * (this.chatty ? 4 : 2.2); this.show = this.pickShow(); return; }
    if ((this.stay || this.indoor) && Math.hypot(this.home.x - this.pos.x, this.home.z - this.pos.z) > 2.4) { this.act = 'walk'; this.dest = [this.home.x, this.home.z]; return; }      // back after a scare
    if (this.stay || this.indoor) {      // vendors, families at home: a few steps around their place
      const y = this.pos.y; for (let i = 0; i < 10; i++) { const a = R() * 6.283, r = 0.5 + R() * (this.indoor ? 1.6 : 1.1), x = this.home.x + Math.cos(a) * r, z = this.home.z + Math.sin(a) * r; if (Math.hypot(x - this.pos.x, z - this.pos.z) > 0.5 && standFree(W, x, z, y) && Math.abs(W.support(x, z, y + 0.4, 0.15) - y) < 0.3 && clearLine(W, this.pos.x, this.pos.z, x, z, y)) { this.act = 'step'; this.route = [{ x, z }]; this.routeT = 0; return; } }
      this.act = 'stand'; this.actT = 1.5 + R() * 2; this.show = this.pickShow(); return;
    }
    const pl = places(G);
    if (R() < 0.3) { const h = pl.shelter(this, null, 30, true); if (h) { this.release(); this.house = h; h.spot.who = this; this.act = 'visit'; this.dest = h.h.out; return; } }
    const lab = pl.region(this.pos); for (let i = 0; i < 6; i++) { const a = R() * 6.283, r = 5 + R() * 10; const p = pl.walk(this.home.x + Math.cos(a) * r, this.home.z + Math.sin(a) * r, 3, lab); if (p && Math.hypot(p[0] - this.pos.x, p[1] - this.pos.z) > 3.5 && !pl.hostileNear(p[0], p[1], 5)) { this.act = 'walk'; this.dest = p; return; } }
    this.act = 'stand'; this.actT = 1 + R() * 1.5; this.show = this.pickShow();
  }
  pickShow() { const c = this.h.clips; if (!c) return null; const l = ['idle', 'chat', 'chat']; if (c.wave) l.push('wave'); if (c.pick && this.stay) l.push('pick', 'pick'); return l[Math.floor(Math.random() * l.length)]; }
  // turn to whoever is close, so that a stop looks like a conversation
  faceSomeone(dt) { this.lookT = (this.lookT || 0) - dt; if (this.lookT <= 0) { this.lookT = 1; this.look = null; let bd = 16; for (const c of this.game.civilians) { if (c === this || !c.alive || c.hidden) continue; const d = c.pos.distanceToSquared(this.pos); if (d < bd && Math.abs(c.pos.y - this.pos.y) < 1) { bd = d; this.look = c; } } } if (this.look) this.yaw = dampAngle(this.yaw, Math.atan2(this.look.pos.x - this.pos.x, this.look.pos.z - this.pos.z), 3, dt); }

  update(dt) {
    if (!this.alive) { this.deadStep(dt); return; }
    let speed = 0; let anim = null;
    if (this.state === 'idle') {
      if (this.walkTo) { const q = this.walkTo; speed = 1.4; if (this.navTo(q.x, q.z, speed, dt, 0.5, q.y)) { this.walkTo = null; this.home.copy(this.pos); this.act = 'stand'; this.actT = 2; } }
      else if (this.act === 'walk' || this.act === 'visit') {
        speed = this.walkSpeed; const done = this.navTo(this.dest[0], this.dest[1], speed, dt, this.act === 'visit' ? 0.45 : 0.6);
        if (done && this.act === 'visit') { this.enter(); this.act = 'entering'; } else if (done) this.nextAct(); else if (this.stuck(dt)) { if (this.house) this.house.h.bad = this.game.time + 60; this.release(); this.nextAct(); }
      } else if (this.act === 'entering' || this.act === 'exit' || this.act === 'step') {
        speed = this.walkSpeed; const r = this.route ? this.followRoute(speed, dt) : true;
        if (r !== false) {
          if (this.act === 'entering' && r) { this.act = 'stand'; this.actT = 4 + Math.random() * 6; this.show = this.pickShow(); }
          else if (this.act === 'entering') { this.leave(); }
          else if (this.act === 'exit') { this.inHouse = false; this.release(); this.nextAct(); }
          else { this.act = 'stand'; this.actT = 1.2 + Math.random() * 2.6; this.show = this.pickShow(); }
        }
      } else { this.desiredVel(0, 0, dt); this.actT -= dt; this.faceSomeone(dt); if (this.actT <= 0) this.nextAct(); }
      if (speed < 0.3 && this.h.isGlb) anim = this.show || (this.chatty ? 'chat' : 'idle');
    } else if (this.state === 'flee') {
      this.fleeT += dt;
      if (this.flinchT > 0) { this.flinchT -= dt; this.desiredVel(0, 0, dt, 30); anim = 'flinch'; }
      else {
        if (!this.planned) {
          // still inside a doorway but not hiding there (evacuation): step out first
          if (this.inHouse && this.house && this.shelter) { this.leave(); this.planned = true; this.dest = null; } else this.planFlee();
        }
        speed = this.fleeSpeed; if (this.h.old) anim = 'walk';
        if (this.route) {
          const r = this.followRoute(speed, dt);
          if (r !== false) { if (this.act === 'exit') { this.act = 'stand'; this.inHouse = false; this.release(); this.planned = false; } else { this.state = 'hide'; if (r === null) this.fearT = Math.min(this.fearT, 3); } }
        } else if (this.dest) {
          if (this.navTo(this.dest[0], this.dest[1], speed, dt, this.shelter ? 2.6 : this.house ? 0.5 : 1)) {
            if (this.shelter) { this.safe = true; this.state = 'hide'; } else if (this.house) this.enter(); else { this.state = 'hide'; this.runAgain = this.game.time + 2.5; }
          } else if (this.stuck(dt, 1.3)) { if (this.house) this.house.h.bad = this.game.time + 45; this.release(); this.path = null; if (!this.shelter) this.planned = false; }
          else if (this.fleeT > 25 && !this.shelter) { this.release(); this.state = 'hide'; }
        }
      }
    } else if (this.state === 'hide') {
      this.desiredVel(0, 0, dt); this.fearT -= dt; anim = 'cower';
      if (this.fearT <= 0 && !this.shelter) { this.state = 'idle'; this.act = 'stand'; this.actT = 0.5 + Math.random() * 2; this.show = 'idle'; this.restless = 0; }
    }
    if (speed > 0.3 && this.st.vel.x ** 2 + this.st.vel.z ** 2 > 0.04) this.yaw = dampAngle(this.yaw, Math.atan2(this.st.vel.x, this.st.vel.z), 9, dt);
    this.sprinting = speed > 4;
    const R0 = this.radius; if (this.inHouse || this.route) this.radius = 0.22; this.physics(dt); this.radius = R0;
    if (this.safe) { this.h.root.visible = false; this.hidden = true; }
    this.syncVisual(dt, { crouch: this.state === 'hide', cover: this.state === 'hide' || (this.state === 'flee' && Math.sin(this.id) > 0.3 && !this.h.isGlb), anim });
  }
}

// ---------- hostage ----------
export class Hostage extends Civilian {
  constructor(game, pos, opts = {}) { super(game, pos, { female: opts.female, scarfChance: 0.2 }); this.team = 'hostage'; this.freed = false; this.state = 'tied'; this.safeZone = null; this.extracted = false; this.hp = this.maxHp = 80; }
  damage(amt, src, part, dir) { if (!this.alive) return; Actor.prototype.damage.call(this, amt, src, part, dir); this.game.onHostageHit(this, src); }
  update(dt) {
    if (!this.alive) { this.deadStep(dt); return; }
    if (this.extracted) { this.h.root.visible = false; return; }
    const P = this.game.nearest(this.pos);
    if (this.state === 'tied') { this.desiredVel(0, 0, dt); this.physics(dt); this.syncVisual(dt, { sit: true, tied: true }); return; }
    if (this.state === 'cower') { this.desiredVel(0, 0, dt); this.physics(dt); this.syncVisual(dt, { crouch: true, cover: true, anim: 'cower' }); return; }
    const idx = this.game.hostages.indexOf(this); const fy = P.camYaw ?? P.yaw; const back = 2.2 + idx * 1.1;
    const TW = this.game.level.towers, inT = TW && TW.at(P.pos);
    const gx = inT ? P.pos.x : P.pos.x - Math.sin(fy) * back + (idx % 2 ? 0.9 : -0.9), gz = inT ? P.pos.z : P.pos.z - Math.cos(fy) * back;
    let d = Math.hypot(gx - this.pos.x, gz - this.pos.z); if (TW && Math.abs(P.pos.y - this.pos.y) > 1.3) d = Math.max(d, 7); else if (inT) d = Math.max(0, d - 0.8 - idx * 0.6); let speed = d > 6 ? 5 : d > 1.5 ? 3 : 0;
    if (P.pos.distanceTo(this.pos) > 45) { const p = this.game.world.nearestWalkable(gx, gz, 4); if (p) this.pos.set(p[0], this.game.world.support(p[0], p[1], P.pos.y + 3), p[1]); }
    if (speed) this.navTo(gx, gz, speed, dt, 1, P.pos.y); else this.desiredVel(0, 0, dt);
    if (speed) this.yaw = dampAngle(this.yaw, Math.atan2(this.st.vel.x, this.st.vel.z), 7, dt);
    this.sprinting = speed > 4; this.physics(dt); this.syncVisual(dt, { crouch: P.crouch, cover: this.game.inCombat });
  }
}

// ---------- wanted suspect (arrest target) ----------
export class Suspect extends Actor {
  constructor(game, pos, opts = {}) {
    super(game, { role: 'civilian', seed: 9191, beard: 0.9, skin: '#b98a66', hair: '#15110d' }, pos, 'target');
    this.hp = this.maxHp = 100; this.state = 'hide'; this.exits = opts.exits || []; this.arrested = false; this.surrendered = false; this.home = pos.clone(); this.fleeT = 0;
  }
  damage(amt, src, part, dir) { if (!this.alive) return; if (src === this.game.player || src?.team === 'idf') { super.damage(amt, src, part, dir); if (!this.alive) this.game.onSuspectKilled(this); } }
  update(dt) {
    if (!this.alive) { this.deadStep(dt); return; }
    if (this.aboard) return;
    const G = this.game, P = G.nearest(this.pos);
    const d = this.pos.distanceTo(P.pos);
    if (this.arrested) { // follow player
      const fy = P.camYaw ?? P.yaw; const TW = G.level.towers, inT = TW && TW.at(P.pos); const gx = inT ? P.pos.x : P.pos.x - Math.sin(fy) * 2, gz = inT ? P.pos.z : P.pos.z - Math.cos(fy) * 2; let dd = Math.hypot(gx - this.pos.x, gz - this.pos.z); if (TW && Math.abs(P.pos.y - this.pos.y) > 1.3) dd = Math.max(dd, 6); else if (inT) dd -= 0.6;
      if (dd > 1.4) { this.navTo(gx, gz, dd > 5 ? 5 : 3, dt, 1, P.pos.y); this.yaw = dampAngle(this.yaw, Math.atan2(this.st.vel.x, this.st.vel.z), 7, dt); } else this.desiredVel(0, 0, dt);
      if (P.pos.distanceTo(this.pos) > 40) { const p = G.world.nearestWalkable(gx, gz, 4); if (p) this.pos.set(p[0], G.world.support(p[0], p[1], P.pos.y + 3), p[1]); }
      this.physics(dt); this.syncVisual(dt, { tied: true }); return;
    }
    if (this.surrendered) { this.desiredVel(0, 0, dt); this.physics(dt); this.syncVisual(dt, { handsUp: true, crouch: false }); return; }
    const e = this.eye(); const pc = P.center(); const sees = d < 22 && G.world.los(e.x, e.y, e.z, pc.x, pc.y, pc.z);
    if (this.state === 'hide') { this.desiredVel(0, 0, dt); this.crouch = true; if (sees && d < 14) { this.state = 'flee'; this.fleeT = 0; this.crouch = false; this.exit = this.exits.length ? this.exits[Math.floor(Math.random() * this.exits.length)] : null; } }
    else if (this.state === 'flee') {
      this.fleeT += dt;
      if (this.exit) { this.navTo(this.exit.x, this.exit.z, 4.2, dt, 1.5, this.exit.y); this.yaw = dampAngle(this.yaw, Math.atan2(this.st.vel.x, this.st.vel.z), 7, dt); }
      // surrender when cornered: player very close and aiming, or exhausted
      if ((d < 4.5 && P.aiming) || this.fleeT > 22 || d < 2.2) { this.surrendered = true; G.audio.say('h_arrest', { priority: 2 }); G.hud.toast('המבוקש נכנע! החזק F כדי לעצור אותו'); }
    }
    this.sprinting = this.state === 'flee'; this.physics(dt); this.syncVisual(dt, { cover: this.state === 'hide' });
  }
  stun() { if (this.alive && !this.arrested) { this.surrendered = true; this.game.hud.toast('המבוקש המום — החזק F כדי לעצור'); } }
}

// ---------- convoy vehicle ----------
export class Vehicle {
  constructor(game, kind, road, startIdx) {
    this.game = game; this.kind = kind; this.road = road; this.idx = startIdx; this.t = 0; this.speed = 0; this.hp = 100; this.alive = true;
    const g = this.group = new THREE.Group(); game.scene.add(g);
    const MZ = { jeep: ['vehicles/fictional-liaison-vehicle', 4.4], hummer: ['vehicles/fictional-liaison-vehicle', 4.6], truck: ['vehicles/fictional-supply-truck', 7.2], bus: ['vehicles/civilian-delivery-van', 5.8], sedan: ['vehicles/parked-old-sedan', 4.4] }[kind];
    if (MZ && has(MZ[0])) {
      // Meshy-made vehicles (they face +z, the same way the convoy drives)
      const inst = instance(MZ[0], { length: MZ[1] }, 0);
      inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); g.add(inst);
      const fp = footprint(inst); this.L = fp.hz * 2; this.Wd = fp.hx * 2; this.H = fp.h;
    } else {
      const col = { jeep: '#4b5132', bus: '#e6e1d4', truck: '#c9c2ae' }[kind] || '#4b5132';
      const L = kind === 'jeep' || kind === 'hummer' ? 4.6 : kind === 'bus' ? 11 : 8, Wd = kind === 'jeep' || kind === 'hummer' ? 2 : 2.5, H = kind === 'jeep' || kind === 'hummer' ? 1.7 : kind === 'bus' ? 3 : 2.8;
      this.L = L; this.Wd = Wd; this.H = H;
      const body = new THREE.Mesh(new THREE.BoxGeometry(Wd, H - 0.6, L), new THREE.MeshStandardMaterial({ color: col, roughness: 0.5, metalness: 0.3 })); body.position.y = 0.6 + (H - 0.6) / 2; body.castShadow = true; g.add(body);
      const win = new THREE.Mesh(new THREE.BoxGeometry(Wd + 0.02, 0.7, L * (kind === 'truck' ? 0.25 : 0.85)), new THREE.MeshStandardMaterial({ color: 0x1b2530, roughness: 0.1, metalness: 0.8 })); win.position.set(0, H - 0.6, kind === 'truck' ? L / 2 - L * 0.15 : 0); g.add(win);
      if (kind === 'bus') { const stripe = new THREE.Mesh(new THREE.BoxGeometry(Wd + 0.03, 0.25, L), new THREE.MeshStandardMaterial({ color: 0x1d5f8f })); stripe.position.y = 1.2; g.add(stripe); }
      for (let i = 0; i < (kind === 'jeep' || kind === 'hummer' ? 2 : 3); i++) for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 14).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.9 })); w.position.set(s * Wd / 2, 0.45, -L / 2 + 1 + i * (L - 2) / Math.max(1, (kind === 'jeep' || kind === 'hummer' ? 1 : 2))); g.add(w); }
      const lightM = new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffcc, emissiveIntensity: 2 });
      for (const s of [-1, 1]) { const hl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 0.05), lightM); hl.position.set(s * (Wd / 2 - 0.3), 1.0, L / 2 + 0.01); g.add(hl); }
    }
    this.box = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0, solid: true, vehicle: this }; game.world.dyn.push(this.box);
    this.place();
  }
  point() { const r = this.road; const i = Math.min(r.length - 2, this.idx); const a = r[i], b = r[i + 1]; return [lerp(a[0], b[0], this.t), lerp(a[1], b[1], this.t), Math.atan2(b[0] - a[0], b[1] - a[1])]; }
  // place() normally advances along the fixed road polyline (AI convoy vehicles). When `manual` is set
  // (a player is physically driving this vehicle via Game.driveVehicle), the caller already wrote the
  // live pos/rotation each frame — place() then just re-syncs the collision box from that.
  place() {
    let yaw;
    if (this.manual) { yaw = this.group.rotation.y; }
    else {
      const [x, z, y2] = this.point(); yaw = y2; const y = this.game.world.h(x, z); this.pos = new V(x, y, z);
      this.group.position.set(x, y, z); this.group.rotation.y = dampAngle(this.group.rotation.y, yaw, 4, 0.016);
    }
    const { x, y, z } = this.pos;
    const ex = Math.max(Math.abs(Math.sin(yaw)) * this.L, Math.abs(Math.cos(yaw)) * this.Wd) / 2, ez = Math.max(Math.abs(Math.cos(yaw)) * this.L, Math.abs(Math.sin(yaw)) * this.Wd) / 2;
    Object.assign(this.box, { minX: x - ex, maxX: x + ex, minY: y, maxY: y + this.H, minZ: z - ez, maxZ: z + ez });
  }
  advance(dist) { // move along road
    let rem = dist;
    while (rem > 0 && this.idx < this.road.length - 1) {
      const a = this.road[this.idx], b = this.road[this.idx + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const left = (1 - this.t) * L; if (rem < left) { this.t += rem / L; rem = 0; } else { rem -= left; this.idx++; this.t = 0; }
    }
    this.place();
  }
  progress() { return (this.idx + this.t) / (this.road.length - 1); }
  rayHit(o, d, maxT) { // simple box hit
    const b = this.box; let t1 = (b.minX - o.x) / d.x, t2 = (b.maxX - o.x) / d.x; let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
    t1 = (b.minY - o.y) / d.y; t2 = (b.maxY - o.y) / d.y; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    t1 = (b.minZ - o.z) / d.z; t2 = (b.maxZ - o.z) / d.z; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax >= Math.max(0, tmin) && tmin < maxT) return { t: tmin }; return null;
  }
  remove() { this.game.scene.remove(this.group); const i = this.game.world.dyn.indexOf(this.box); if (i >= 0) this.game.world.dyn.splice(i, 1); }
}
