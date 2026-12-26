// In-game multiplayer. Every phone simulates its own soldier (and the host also all the AI);
// everything else is a puppet replayed from the network. Whoever fires decides what was hit and tells the owner.
import * as THREE from 'three';
import { Actor } from './actors.js';
import { CHAR, has } from './models.js';
import { WEAPONS } from './weapons.js';
import { settings } from './settings.js';
import { breakPane } from './interiors.js';
import { RNG, damp, dampAngle } from './util.js';

const V = THREE.Vector3;
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
const vec = p => [r2(p.x), r2(p.y), r2(p.z)];
const TICK = 1 / 12, COOP_RESPAWN = 8, VS_RESPAWN = 4;
export const GOALS = { ffa: 10, tdm: 20 }, VS_TIME = 600;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- another player's soldier ----------
export class RemotePlayer extends Actor {
  constructor(game, info, pos, foe) {
    const m = CHAR.squad[(info.id - 1) % CHAR.squad.length];
    super(game, { role: 'soldier', seed: 500 + info.id, nameTag: info.name, model: settings.glbChars !== false && has(m) ? m : null }, pos, foe ? 'enemy' : 'idf');
    this.isRemote = true; this.netId = info.id; this.name = info.name; this.downed = false; this.shotAt = -99;
    this.tp = pos.clone(); this.tv = new V(); this.tyaw = 0; this.at = 0; this.wid = null; this.arm('m4');
  }
  arm(id) { if (id !== this.wid && WEAPONS[id]) { this.wid = id; this.giveWeapon(id); } }
  apply(s, time) {
    const [x, y, z, yaw, pitch, f, wid, hp] = s; const el = Math.max(0.05, time - this.at); this.at = time;
    this.tv.set((x - this.tp.x) / el, 0, (z - this.tp.z) / el); if (this.tv.length() > 12) this.tv.set(0, 0, 0);
    this.tp.set(x, y, z); this.tyaw = yaw; this.aimPitch = pitch; this.hp = hp; this.arm(wid);
    this.crouch = !!(f & 1); this.aiming = !!(f & 2); this.firingPose = !!(f & 4); this.sprinting = !!(f & 8); this.ready = true;
    const alive = !!(f & 16); this.riding = !!(f & 32); this.hidden = this.riding; this.h.root.visible = !this.riding;
    if (this.alive && !alive) this.die(this.hitDir, this.hitPart, 80);
    else if (!this.alive && alive) { this.alive = true; this.deadT = 0; this.knock = null; this.fallDir = null; this.deathDir = undefined; this.pos.copy(this.tp); }
  }
  update(dt) {
    if (!this.alive) { this.deadStep(dt); return; }
    if (this.game.time - this.at > 0.4) this.tv.set(0, 0, 0);
    const k = 1 - Math.exp(-dt * 12);
    if (this.pos.distanceTo(this.tp) > 5) this.pos.copy(this.tp); else this.pos.lerp(this.tp, k);
    this.st.vel.x = damp(this.st.vel.x, this.tv.x, 10, dt); this.st.vel.z = damp(this.st.vel.z, this.tv.z, 10, dt);
    this.yaw = dampAngle(this.yaw, this.tyaw, 14, dt);
    const net = this.game.net;
    if (net && net.isHost && !net.versus && !this.crouch) { const sp = Math.hypot(this.st.vel.x, this.st.vel.z); this.stepT = (this.stepT || 0) - dt * sp; if (this.stepT <= 0 && sp > 0.5) { this.stepT = 2; this.game.footNoise(this); } }
    this.syncVisual(dt);
  }
  // only what my own weapons (or, on the host, the enemy) do to him counts; his phone applies it
  damage(amt, src, part, dir) {
    if (!this.alive) return; const G = this.game, net = G.net;
    const mine = src === G.player || src === 'player-grenade', ai = net.isHost && src?.team === 'enemy' && !src.isRemote;
    if (!(ai || (mine && this.team === 'enemy'))) return;
    this.hitFlash = true; if (dir) this.hitDir = dir.clone(); this.hitPart = part;
    net.ev.push(['hit', this.netId, Math.round(amt), part, dir ? vec(dir) : null]);
  }
}

// ---------- AI bodies on a guest's phone ----------
function puppetUpdate(dt) {
  if (!this.alive) { this.deadStep(dt); return; }
  const n = this.pup; if (this.game.time - n.at > 0.6) n.tv.set(0, 0, 0);
  if (this.pos.distanceTo(n.tp) > 5) this.pos.copy(n.tp); else this.pos.lerp(n.tp, 1 - Math.exp(-dt * 9));
  this.st.vel.x = damp(this.st.vel.x, n.tv.x, 8, dt); this.st.vel.z = damp(this.st.vel.z, n.tv.z, 8, dt);
  this.yaw = dampAngle(this.yaw, n.yaw, 10, dt);
  this.syncVisual(dt, n.extra);
}
function move(a, x, y, z, yaw, time) {
  const n = a.pup; const el = Math.max(0.1, time - n.at); n.at = time;
  n.tv.set((x - n.tp.x) / el, 0, (z - n.tp.z) / el); if (n.tv.length() > 12) n.tv.set(0, 0, 0);
  n.tp.set(x, y, z); n.yaw = yaw;
}

export class NetGame {
  constructor(session, { mode, players }) {
    this.s = session; this.mode = mode; this.id = session.net.id; this.info = new Map(players.map(p => [p.id, p]));
    this.G = null; this.ev = []; this.acc = 0; this.n = 0; this.avatars = new Map(); this.score = new Map(); this.mSent = {};
    this.lastHitBy = 0; this.deadAt = -1; this.netMarker = null; this.spawns = null; this.offset = 0; this.lastWorld = 0; this.stepT = new Map();
  }
  get hostId() { return this.s.net?.host; }
  get isHost() { return this.id === this.hostId; }
  get isGuest() { return !this.isHost; }
  get versus() { return this.mode !== 'coop'; }
  get list() { return [...this.avatars.values()]; }
  team(id) { return this.info.get(id)?.team || 'A'; }
  foe(id) { return this.mode === 'ffa' || (this.mode === 'tdm' && this.team(id) !== this.team(this.id)); }
  name(id) { return this.info.get(id)?.name || 'שחקן'; }

  // called once the level and everyone in it exist
  attach(G) {
    this.G = G;
    if (this.versus) { this.spawns = spawnPoints(G); this.place(G.player, this.id); for (const id of this.info.keys()) if (!this.score.has(id)) this.score.set(id, { k: 0, d: 0 }); }
    else if (this.isGuest) { const P = G.player, q = G.world.nearestWalkable(P.pos.x + (this.id - 2) * 1.3, P.pos.z - 1.2, 4); if (q) P.pos.set(q[0], G.world.support(q[0], q[1], P.pos.y + 1), q[1]); G.camPos.set(P.pos.x, P.pos.y + 2, P.pos.z - 3); }
    for (const p of this.info.values()) if (p.id !== this.id) this.addAvatar(p);
    if (!this.versus) { if (this.isHost) this.hookHost(); else this.puppetAll(); }
    this.ui = document.createElement('div'); this.ui.id = 'netUI'; this.ui.innerHTML = '<div id="netScore"></div><div id="netBanner"></div>';
    document.getElementById('hud').appendChild(this.ui); document.body.classList.toggle('versus', this.versus); this.showScore();
    if (!this.s.inGame) G.after(0.5, () => { G.done = true; G.finish(!!this.s.final?.success); });   // the match ended while this phone was still loading
  }
  detach() {
    const G = this.G; if (!G) return;
    G.hud.onToast = null; G.audio.onSayNet = null; if (G.fx) G.fx.onSmoke = null;
    this.ui?.remove(); document.body.classList.remove('versus'); for (const a of this.avatars.values()) a.tag_?.remove(); this.G = null;
  }
  addAvatar(p) {
    const G = this.G; if (!G || this.avatars.has(p.id) || p.id === this.id) return;
    this.info.set(p.id, p); if (this.versus && !this.score.has(p.id)) this.score.set(p.id, { k: 0, d: 0 });
    const a = new RemotePlayer(G, p, G.player.pos.clone().add(new V((p.id % 2 ? 1 : -1) * 1.5, 0, -1)), this.foe(p.id));
    if (this.spawns) this.place(a, p.id);
    a.tp.copy(a.pos); G.actors.push(a); this.avatars.set(p.id, a);
    const t = document.createElement('div'); t.className = 'nettag ' + (a.team === 'idf' ? 'ally' : 'foe'); t.textContent = p.name; document.body.appendChild(t); a.tag_ = t;
    this.mSent = {};   // the newcomer needs the full mission memory again
  }
  removeAvatar(id) {
    const a = this.avatars.get(id); if (!a) return; const G = this.G;
    G.hud.toast(`${a.name} יצא מהמשחק`); a.tag_?.remove(); a.remove(); G.actors.splice(G.actors.indexOf(a), 1); this.avatars.delete(id); this.info.delete(id); this.score.delete(id); this.showScore();
  }
  // host: what everyone should see and hear is copied to the guests
  hookHost() {
    const G = this.G;
    G.hud.onToast = (msg, kind) => { if (['obj', 'done', 'fail', 'warn'].includes(kind)) this.ev.push(['toast', msg, kind]); };
    G.audio.onSayNet = (id, opt) => { if (!String(id).startsWith('h_')) this.ev.push(['say', id, opt || {}]); };
    const t = G.town; if (t) { const radio = t.radio.bind(t); t.radio = (name, opt) => { this.ev.push(['radio', name, opt || null]); radio(name, opt); }; }
    G.fx.onSmoke = (s) => this.ev.push(['smoke', { x: r1(s.x), y: r1(s.y), z: r1(s.z), s: s.s, dark: s.dark, column: s.column }]);
  }
  puppet(a, type, i) {
    const G = this.G; a.pup = { tp: a.pos.clone(), tv: new V(), yaw: a.yaw, at: 0, extra: {} };
    a.update = puppetUpdate; a.alert = a.scare = a.stun = () => { };
    a.damage = type === 's' ? () => { } : (amt, src, part, dir) => {
      if (!a.alive || !(src === G.player || src === 'player-grenade')) return;
      a.hitFlash = true; if (dir) a.hitDir = dir.clone(); a.hitPart = part;
      this.ev.push(['eh', type, i, Math.round(amt), part, dir ? vec(dir) : null]);
    };
  }
  puppetAll() {
    const G = this.G;
    G.enemies.forEach((a, i) => this.puppet(a, 'e', i)); G.civilians.forEach((a, i) => this.puppet(a, 'c', i));
    G.squad.forEach((a, i) => this.puppet(a, 's', i)); G.hostages.forEach((a, i) => this.puppet(a, 'h', i));
    if (G.suspect) this.puppet(G.suspect, 'u', 0);
    for (const o of G.objectives) o.marker = () => this.netMarker;
    if (G.town?.flags) Object.assign(G.town.flags, { contact: true, civs: true });
    G.interactables = G.interactables.filter(it => !it.hostOnly);
    this.ev.push(['ready']);
  }

  // ---------- outgoing ----------
  onShot(shooter, o, d) {
    const G = this.G; if (!G) return; let ref = null;
    if (shooter === G.player) ref = ['p', this.id];
    else if (this.isHost && !shooter.isRemote) { let i = G.enemies.indexOf(shooter); if (i >= 0) ref = ['e', i]; else if ((i = G.squad.indexOf(shooter)) >= 0) ref = ['s', i]; }
    if (ref && this.ev.length < 80) this.ev.push(['sh', ...ref, vec(o), [+d.x.toFixed(3), +d.y.toFixed(3), +d.z.toFixed(3)]]);
  }
  onGrenade(type, from, vel, owner) { if (this.G && !owner?.visual && (owner === this.G.player || this.isHost)) this.ev.push(['gr', type, vec(from), vec(vel)]); }
  onRocket(from, vel, owner) { if (this.G && this.isHost && !owner?.visual) this.ev.push(['rk', vec(from), vec(vel)]); }
  onBlast(pos, radius) { if (this.G && this.isHost) this.ev.push(['bm', vec(pos), radius]); }
  use(it) { this.ev.push(['use', it.k, it.label]); }

  update(dt) {
    const G = this.G; if (!G) return;
    this.labels();
    if (this.isGuest) for (const v of G.vehicles) if (v.netAt) { v.pos.lerp(v.netAt, 1 - Math.exp(-dt * 7)); v.group.position.copy(v.pos); v.group.rotation.y = dampAngle(v.group.rotation.y, v.netYaw, 8, dt); }
    if (this.deadAt >= 0) {
      const left = Math.ceil(this.respawnAt - G.time);
      if (left <= 0) this.respawn(); else this.banner(`נפגעת! חוזר ללחימה בעוד ${left}`);
    }
    if (this.versus) { this.showScore(); if (this.isHost && G.time + this.offset > VS_TIME) this.decide(true); }
    else if (this.isHost && !G.player.alive && this.list.every(a => !a.alive) && !G.failed && !G.done) G.fail('כל הצוות נפל. המשימה נכשלה.', 'r_fail');
    if (this.isGuest && !this.versus && this.deadAt < 0) this.banner(G.time - this.lastWorld > 3 ? 'ממתין למארח...' : '');
    this.acc += dt; if (this.acc >= TICK) { this.acc = 0; this.flush(); }
  }
  flush() {
    const G = this.G, P = G.player;
    const f = (P.crouch ? 1 : 0) | (P.aiming ? 2 : 0) | (P.firingPoseT > 0 ? 4 : 0) | (P.sprinting ? 8 : 0) | (P.alive ? 16 : 0) | (G.mode === 'drive' || G.mode === 'ride' ? 32 : 0);
    const m = { k: 't', p: [...vec(P.pos), r2(P.yaw), r2(P.camPitch), f, P.W.id, Math.ceil(P.hp)], ev: this.ev };
    if (!this.versus && this.isHost && (++this.n % 2 === 0)) m.w = this.world();
    this.ev = []; this.s.net?.send(m);
  }
  world() {
    const G = this.G, o = G.obj, mk = o?.marker?.();
    const w = {
      o: G.objIdx, t: o?.text || '', s: (o?.progress ? o.progress() : o?.sub) || '', mk: mk ? vec(mk) : null,
      e: G.enemies.map(e => [...vec(e.pos), r2(e.yaw), r2(e.aimPitch || 0), Math.ceil(e.hp),
        (e.alive ? 1 : 0) | (e.hidden ? 2 : 0) | (e.crouch ? 4 : 0) | (e.aiming ? 8 : 0) | (e.firingPose ? 16 : 0) | (e.sprinting ? 32 : 0) | (e.state === 'combat' || e.spotted ? 64 : 0) | (e.reloadT >= 0 ? 128 : 0),
        e.tag || '', (e.isRPG ? 1 : 0) | (e.onRoof ? 2 : 0), e.killer || (e.lastAttacker === G.player ? this.id : 0)]),
      c: G.civilians.map(c => [...vec(c.pos), r2(c.yaw), (c.alive ? 1 : 0) | (c.hidden ? 2 : 0), c.state[0]]),
      q: G.squad.map(s => [...vec(s.pos), r2(s.yaw), r2(s.aimPitch || 0), Math.ceil(s.hp), (s.downed ? 1 : 0) | (s.crouch ? 2 : 0) | (s.aiming ? 4 : 0) | (s.firingPose ? 8 : 0) | (s.sprinting ? 16 : 0), s.mode]),
      h: G.hostages.map(h => [...vec(h.pos), r2(h.yaw), (h.alive ? 1 : 0) | (h.freed ? 2 : 0) | (h.extracted ? 4 : 0), h.state]),
      u: G.suspect ? [...vec(G.suspect.pos), r2(G.suspect.yaw), (G.suspect.alive ? 1 : 0) | (G.suspect.surrendered ? 2 : 0) | (G.suspect.arrested ? 4 : 0), G.suspect.state] : null,
      v: G.vehicles.map(v => [v.idx, +v.t.toFixed(4), r1(v.speed), r1(v.hp), r2(v.group.rotation.y), v.manual || v.hostile ? vec(v.pos) : 0]),
      x: [(G.level.doors || []).map(d => (d.open ? (d.blast ? 2 : 1) : 0)), (G.town?.doors || []).map(d => (d.open ? 1 : 0)), G.town?.info?.cover?.open ? 1 : 0,
        [...G.gone], (G.world.panes || []).reduce((a, c, i) => { if (c.pane?.broken) a.push(i); return a; }, [])],
    };
    const m = {}; let any = false;
    for (const [k, get] of G.persisters) { const v = get(), j = JSON.stringify(v); if (this.mSent[k] !== j) { this.mSent[k] = j; m[k] = v; any = true; } }
    if (any) w.m = m;
    return w;
  }

  // ---------- incoming ----------
  receive(from, m) {
    const G = this.G; if (!G || m.k !== 't' || !G.running) return;
    this.avatars.get(from)?.apply(m.p, G.time);
    for (const e of m.ev) this.event(from, e);
    if (m.w && this.isGuest && from === this.hostId) this.applyWorld(m.w);
  }
  ghost(from) { return { team: this.foe(from) ? 'enemy' : 'idf', visual: true }; }
  event(from, [k, ...a]) {
    const G = this.G, host = from === this.hostId;
    if (k === 'hit') { if (a[0] === this.id && G.player.alive) { const src = this.avatars.get(from); this.lastHitBy = src?.team === 'enemy' ? from : 0; G.player.damage(a[1], src || null, a[2], a[3] ? new V(...a[3]) : null); } }
    else if (k === 'sh') {
      const [type, i, o, d] = a; const s = type === 'p' ? this.avatars.get(i) : type === 'e' ? G.enemies[i] : G.squad[i]; if (!s) return;
      const O = new V(...o); s._fired = true; s.shotAt = G.time; G.fireBullet(s, O, new V(...d).normalize(), 0, { visual: true });
      if (this.isHost && type === 'p' && !this.versus) G.noise(O, s.wstats?.suppressed ? 14 : 70, s);
    }
    else if (k === 'gr') G.spawnGrenade(a[0], new V(...a[1]), new V(...a[2]), this.ghost(from));
    else if (k === 'rk') G.spawnRocket(new V(...a[0]), new V(...a[1]), this.ghost(from));
    else if (k === 'bm') G.explode(new V(...a[0]), a[1], 0, null, { visual: true });
    else if (k === 'eh' && this.isHost) {
      const [type, i, amt, part, dir] = a; const t = type === 'u' ? G.suspect : { e: G.enemies, c: G.civilians, h: G.hostages }[type]?.[i]; const av = this.avatars.get(from);
      if (!t?.alive || !av) return; t.damage(Math.min(400, amt), av, part, dir ? new V(...dir) : null); if (!t.alive) t.killer = from;
    }
    else if (k === 'use' && (this.isHost || this.versus)) { const it = G.interactables.find(x => x.k === a[0] && x.label === a[1]); if (it && !it.hostOnly && (!it.cond || it.cond())) it.onDone(); }
    else if (k === 'rev' && this.isHost) { const s = G.squad[a[0]]; if (s?.downed) s.reviveIt?.onDone(); }
    else if (k === 'died') this.died(from, a[0]);
    else if (k === 'toast' && host) G.hud.toast(a[0], a[1]);
    else if (k === 'say' && host) G.audio.say(a[0], a[1]);
    else if (k === 'radio' && host) G.town?.radio(a[0], a[1] || undefined);
    else if (k === 'ready' && this.isHost) this.mSent = {};
    else if (k === 'smoke' && host) G.fx.addSmokeColumn(a[0]);
  }
  applyWorld(w) {
    const G = this.G, time = G.time;
    if (w.o !== G.objIdx && w.o >= 0) G.objIdx = Math.min(w.o, G.objectives.length - 1);
    if (w.t) G.hud.objective(w.t, w.s);
    this.netMarker = w.mk ? new V(...w.mk) : null;
    const first = !this.synced; this.synced = true; this.lastWorld = time;
    const gone = a => { a.alive = false; a.hp = 0; a.deadT = 99; a.hidden = true; a.h.root.visible = false; };
    const fall = a => (first ? gone(a) : a.die(a.hitDir, a.hitPart, 80));
    w.e.forEach((d, i) => {
      const [x, y, z, yaw, pitch, hp, f, tag, kind, killer] = d; let e = G.enemies[i];
      if (!e) { e = G.spawnEnemy({ x, y, z, rpg: !!(kind & 1), roof: !!(kind & 2) }, { tag: tag || null }); this.puppet(e, 'e', i); e.pos.set(x, y, z); e.pup.tp.copy(e.pos); if (!(f & 1)) gone(e); }
      if (e.alive && !(f & 1)) { e.lastAttacker = killer === this.id ? G.player : this.avatars.get(killer) || null; if (f & 2) gone(e); else fall(e); return; }
      if (!e.alive) return;
      move(e, x, y, z, yaw, time); e.hp = hp; e.aimPitch = pitch; const hidden = !!(f & 2); if (hidden !== e.hidden) { e.hidden = hidden; e.h.root.visible = !hidden; }
      e.crouch = !!(f & 4); e.aiming = !!(f & 8); e.firingPose = !!(f & 16); e.sprinting = !!(f & 32); e.state = f & 64 ? 'combat' : 'idle'; e.spotted = !!(f & 64); e.ready = !!(f & 64); e.reloadT = f & 128 ? (e.wstats?.reload || 2) / 2 : -1;
    });
    w.c.forEach(([x, y, z, yaw, f, st], i) => {
      const c = G.civilians[i]; if (!c) return; if (c.alive && !(f & 1)) { fall(c); return; } if (!c.alive) return;
      move(c, x, y, z, yaw, time); const hidden = !!(f & 2); c.hidden = hidden; c.h.root.visible = !hidden; c.state = { i: 'idle', f: 'flee', h: 'hide' }[st] || 'idle'; c.sprinting = c.pup.tv.length() > 4;
      c.pup.extra = st === 'h' ? { crouch: true, cover: true, anim: 'cower' } : st === 'i' && c.pup.tv.length() < 0.3 && c.h.isGlb ? { anim: c.chatty ? 'chat' : 'idle' } : {};
    });
    w.q.forEach(([x, y, z, yaw, pitch, hp, f, mode], i) => {
      const s = G.squad[i]; if (!s) return; move(s, x, y, z, yaw, time); s.hp = hp; s.aimPitch = pitch; s.mode = mode;
      const down = !!(f & 1); s.downed = down; s.crouch = !!(f & 2); s.aiming = !!(f & 4); s.firingPose = !!(f & 8); s.sprinting = !!(f & 16); s.ready = true; s.pup.extra = down ? { sit: true, cover: true } : {};
      if (down && !s.reviveIt) s.reviveIt = G.addInteract({ pos: () => s.pos, r: 2.2, label: `טיפול ב${s.spec.nameTag}`, time: 2.5, local: true, onDone: () => { this.ev.push(['rev', i]); G.removeInteract(s.reviveIt); s.reviveIt = null; } });
      else if (!down && s.reviveIt) { G.removeInteract(s.reviveIt); s.reviveIt = null; }
    });
    w.h.forEach(([x, y, z, yaw, f, st], i) => {
      const h = G.hostages[i]; if (!h) return; if (h.alive && !(f & 1)) { fall(h); return; } if (!h.alive) return;
      move(h, x, y, z, yaw, time); h.state = st; h.freed = !!(f & 2); h.extracted = !!(f & 4); h.h.root.visible = !h.extracted; h.pup.extra = st === 'tied' ? { sit: true, tied: true } : st === 'cower' ? { crouch: true, cover: true, anim: 'cower' } : {};
    });
    if (w.u && G.suspect) {
      const [x, y, z, yaw, f, st] = w.u, q = G.suspect;
      if (q.alive && !(f & 1)) fall(q);
      else if (q.alive) { move(q, x, y, z, yaw, time); q.surrendered = !!(f & 2); q.arrested = !!(f & 4); q.state = st; q.crouch = st === 'hide'; q.sprinting = st === 'flee' && !q.surrendered; q.pup.extra = q.arrested ? { tied: true } : q.surrendered ? { handsUp: true } : st === 'hide' ? { cover: true } : {}; }
    }
    w.v.forEach(([idx, t, speed, hp, ry, at], i) => { const v = G.vehicles[i]; if (!v) return; if (at) { v.manual = true; v.speed = speed; v.hp = hp; (v.netAt || (v.netAt = new V())).set(...at); v.netYaw = ry; if (v.netAt.distanceTo(v.pos) > 12) v.pos.copy(v.netAt); return; } v.idx = idx; v.t = t; v.speed = speed; v.hp = hp; v.group.rotation.y = ry; });
    const [doors, townDoors, shaft, used, panes] = w.x;
    (G.level.doors || []).forEach((d, i) => { if (doors[i] && !d.open) G.level.openDoor(d, doors[i] === 2); });
    (G.town?.doors || []).forEach((d, i) => { if (townDoors[i] && !d.open) G.town.openDoor(d); });
    if (shaft && G.town?.info?.cover && !G.town.info.cover.open) G.town.revealShaft();
    const out = used.filter(k => !G.gone.has(k)); if (out.length) { G.interactables = G.interactables.filter(it => !out.includes(it.k)); for (const k of out) G.gone.add(k); }
    const P = G.world.panes || []; for (const i of panes) if (P[i] && !P[i].pane.broken) breakPane(G, P[i], null);
    if (w.m) for (const [k, , put] of G.persisters) if (k in w.m) put(w.m[k]);
  }

  // ---------- death, respawn, score ----------
  localDead() {
    if (this.deadAt >= 0) return; const G = this.G; this.deadAt = G.time; this.respawnAt = G.time + (this.versus ? VS_RESPAWN : COOP_RESPAWN);
    this.ev.push(['died', this.lastHitBy]); this.died(this.id, this.lastHitBy);
  }
  died(victim, by) {
    const G = this.G;
    if (!this.versus) { if (victim !== this.id) G.hud.toast(`${this.name(victim)} נפגע`); return; }
    const v = this.score.get(victim); if (v) v.d++; const k = by && by !== victim ? this.score.get(by) : null; if (k) k.k++;
    G.hud.feed(by && by !== victim ? `${this.name(by)} ← ${this.name(victim)}` : `${this.name(victim)} נפל`);
    if (by === this.id && victim !== this.id) { G.hud.hitmarker(true); G.audio.play('kill', { vol: 0.5 }); G.stats.kills++; }
    this.showScore(); if (this.isHost) this.decide(false);
  }
  teamScore(t) { let n = 0; for (const [id, s] of this.score) if (this.team(id) === t) n += s.k; return n; }
  board() { return [...this.score].map(([id, s]) => ({ id, name: this.name(id), team: this.team(id), k: s.k, d: s.d })).sort((a, b) => b.k - a.k || a.d - b.d); }
  decide(timeUp) {
    const G = this.G; if (G.done || this.winner) return; let win = null;
    if (this.mode === 'tdm') { const a = this.teamScore('A'), b = this.teamScore('B'); if (a >= GOALS.tdm || b >= GOALS.tdm || timeUp) win = a === b ? 'תיקו' : a > b ? 'הקבוצה הכחולה ניצחה' : 'הקבוצה האדומה ניצחה'; }
    else { const top = this.board(); if (top[0] && (top[0].k >= GOALS.ffa || timeUp)) win = top[1] && top[1].k === top[0].k ? 'תיקו' : `${top[0].name} ניצח`; }
    if (!win) return; this.winner = win; G.done = true; G.hud.toast(win, 'obj'); G.after(2, () => G.finish(true));
  }
  place(a, seed) {
    const S = this.spawns; if (!S?.length) return;
    const G = this.G, mine = a === G.player;
    let pool = S;
    if (this.mode === 'tdm') { const half = Math.ceil(S.length / 2), t = this.team(mine ? this.id : a.netId); pool = t === 'A' ? S.slice(0, half) : S.slice(S.length - half); }
    const foes = this.list.filter(o => o !== a && o.alive && (this.mode === 'ffa' || this.foe(o.netId)));
    let p = pool[(seed * 5) % pool.length];
    if (mine && foes.length) { let best = -1; for (const c of pool) { const d = Math.min(...foes.map(f => f.pos.distanceTo(c))) + Math.random() * 6; if (d > best) { best = d; p = c; } } }
    a.pos.copy(p); const c = S[(seed * 3 + 1) % S.length]; a.yaw = Math.atan2(c.x - p.x, c.z - p.z); if (mine) a.camYaw = a.yaw; a.h.root.position.copy(a.pos);
  }
  respawn() {
    const G = this.G, P = G.player;
    P.alive = true; P.hp = P.maxHp; P.deadT = 0; P.knock = null; P.fallDir = null; P.deathDir = undefined; P.st.vel.set(0, 0, 0); P.lastHurt = 99; P.reloadT = -1;
    for (const w of P.weapons) { w.mag = w.s.mag; w.reserve = w.s.reserve; }
    P.grenades = { frag: P.lo.frag ?? 2, smoke: P.lo.smoke ?? 1, flash: P.lo.flash ?? 2 };
    if (this.versus) this.place(P, this.id + Math.floor(G.time));
    else {
      const mate = this.list.find(a => a.alive) || G.squad.find(s => !s.downed);
      if (mate) { const q = G.world.nearestWalkable(mate.pos.x + 1.6, mate.pos.z + 1.6, 4); if (q) P.pos.set(q[0], G.world.support(q[0], q[1], mate.pos.y + 1), q[1]); }
    }
    G.camPos.set(P.pos.x - Math.sin(P.camYaw) * 3, P.pos.y + 2, P.pos.z - Math.cos(P.camYaw) * 3);
    this.lastHitBy = 0; this.deadAt = -1; this.banner(''); G.hud.grenades(P);
  }

  // ---------- on screen ----------
  banner(t) { const b = this.ui?.lastChild; if (b && b.textContent !== t) b.textContent = t; }
  showScore() {
    const el = this.ui?.firstChild; if (!el || !this.versus) return; const G = this.G;
    const left = Math.max(0, Math.ceil(VS_TIME - G.time - this.offset)), clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    let h;
    if (this.mode === 'tdm') { const mine = this.team(this.id), a = this.teamScore('A'), b = this.teamScore('B'); h = `<span class="blue">כחולים ${a}${mine === 'A' ? ' (אתה)' : ''}</span><span class="red">אדומים ${b}${mine === 'B' ? ' (אתה)' : ''}</span>`; }
    else h = this.board().map(s => `<span class="${s.id === this.id ? 'blue' : ''}">${esc(s.name)} ${s.k}</span>`).join('');
    h += `<em>${clock}</em>`; if (h !== this._h) { el.innerHTML = h; this._h = h; }
  }
  labels() {
    const G = this.G, cam = G.camera, v = this._v || (this._v = new V());
    for (const a of this.avatars.values()) {
      const t = a.tag_; if (!t) continue; let show = a.alive && G.running && !G.paused;
      v.set(a.pos.x, a.pos.y + (a.crouch ? 1.55 : 2.05), a.pos.z);
      if (show && a.team === 'enemy') show = v.distanceTo(cam.position) < 45 && G.world.los(cam.position.x, cam.position.y, cam.position.z, a.pos.x, a.pos.y + 1.4, a.pos.z);
      if (show) { v.project(cam); show = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; }
      t.style.display = show ? 'block' : 'none';
      if (show) { t.style.left = ((v.x + 1) * 50) + '%'; t.style.top = ((1 - v.y) * 50) + '%'; }
    }
  }
}

// fighting positions for player-against-player, spread around the map and all reachable on foot
export function spawnPoints(G) {
  const W = G.world, L = G.level, start = L.poi.start, raw = [];
  const add = p => { if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) raw.push(p); };
  for (const v of Object.values(L.poi)) { if (Array.isArray(v)) v.forEach(add); else add(v); }
  (L.civSpots || []).forEach(add);
  const rng = new RNG(99); for (let i = 0; i < 120; i++) add({ x: start.x + rng.range(-60, 60), z: start.z + rng.range(-60, 60) });
  const out = [start.clone()];
  for (const q of raw) {
    if (out.length >= 14) break;
    if (Math.hypot(q.x - start.x, q.z - start.z) > 75) continue;
    const p = W.nearestWalkable(q.x, q.z, 3); if (!p || out.some(o => Math.hypot(o.x - p[0], o.z - p[1]) < 11)) continue;
    const y = W.support(p[0], p[1], W.h(p[0], p[1]) + 1.2); if (Math.abs(y - start.y) > 9 || !W.findPath(start.x, start.z, p[0], p[1])) continue;
    out.push(new V(p[0], y, p[1]));
  }
  return out.sort((a, b) => a.distanceTo(start) - b.distanceTo(start));
}
