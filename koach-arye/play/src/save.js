// Save / resume: a mission snapshot (exact point) plus a checkpoint taken at the start of every stage
import * as THREE from 'three';
import { safeStorage } from './util.js';
import { breakPane } from './interiors.js';

const V = THREE.Vector3;
const KEYS = { save: 'koach-arye-save-v1', cp: 'koach-arye-checkpoint-v1' };
const r2 = v => Math.round(v * 100) / 100;
const vec = p => [r2(p.x), r2(p.y), r2(p.z)];

export function readSave(kind) {
  const st = safeStorage(); if (!st) return null;
  try { const s = JSON.parse(st.getItem(KEYS[kind])); return s && s.v === 1 ? s : null; } catch (e) { return null; }
}
export function writeSave(kind, data) { const st = safeStorage(); if (!st) return false; try { st.setItem(KEYS[kind], JSON.stringify(data)); return true; } catch (e) { return false; } }
export function clearSave(kind) { const st = safeStorage(); if (!st) return; try { if (kind) st.removeItem(KEYS[kind]); else { st.removeItem(KEYS.save); st.removeItem(KEYS.cp); } } catch (e) { } }

export function snapshot(G) {
  const P = G.player;
  return {
    v: 1, at: Date.now(), mission: G.mission.id, loadout: { ...G.loadout }, time: r2(G.time), objIdx: G.objIdx, stats: { ...G.stats },
    player: { p: vec(P.pos), yaw: r2(P.yaw), cy: r2(P.camYaw), cp: r2(P.camPitch), hp: Math.max(1, Math.ceil(P.hp)), w: P.weapons.map(w => [w.mag, w.reserve]), wi: P.wIdx, g: { ...P.grenades }, gt: P.gType, cr: !!P.crouch, nvg: !!P.nvgOn, aim: !!P.aimToggle, sh: P.shoulder },
    squad: G.squad.map(s => ({ p: vec(s.pos), yaw: r2(s.yaw), hp: Math.ceil(s.hp), down: s.downed, mode: s.mode, hold: s.holdPos ? vec(s.holdPos) : null })),
    enemies: G.enemies.map(e => ({
      tag: e.tag || '', p: vec(e.pos), yaw: r2(e.yaw), hp: Math.ceil(e.hp), alive: e.alive, hid: !!e.hidden, state: e.state, mag: e.mag, nades: e.nades, inT: r2(e.inT || 0), spotted: !!e.spotted,
      spec: { rpg: e.isRPG, roof: e.onRoof, stationary: e.stationary, mode: e.mode, goal: e.goalPos ? vec(e.goalPos) : null, hp: e.maxHp },
    })),
    hostages: G.hostages.map(h => ({ p: vec(h.pos), yaw: r2(h.yaw), alive: h.alive, hp: h.hp, state: h.state, freed: !!h.freed, out: !!h.extracted })),
    suspect: G.suspect ? { p: vec(G.suspect.pos), yaw: r2(G.suspect.yaw), hp: G.suspect.hp, state: G.suspect.state, sur: !!G.suspect.surrendered, arr: !!G.suspect.arrested, fleeT: r2(G.suspect.fleeT), exit: G.suspect.exit ? G.suspect.exits.indexOf(G.suspect.exit) : -1 } : null,
    vehicles: G.vehicles.map(v => ({ idx: v.idx, t: v.t, speed: r2(v.speed), hp: r2(v.hp), free: v.manual ? [...vec(v.pos), r2(v.group.rotation.y)] : null })),
    gone: [...G.gone],
    doors: (G.level.doors || []).map(d => (d.open ? (d.blast ? 2 : 1) : 0)),
    townDoors: (G.town?.doors || []).map(d => !!d.open), shaft: !!G.town?.info?.cover?.open, townFlags: G.town?.info?.cover ? { ...G.town.flags } : null,
    panes: (G.world.panes || []).reduce((a, c, i) => { if (c.pane?.broken) a.push(i); return a; }, []),
    jobs: G.timers.filter(t => t.key).map(t => [t.key, r2(Math.max(0, t.t - G.time))]),
    m: Object.fromEntries(G.persisters.map(([k, get]) => [k, get()])),
  };
}

// put a freshly set-up mission back exactly where the snapshot left it
export function restore(G, s, fromCheckpoint = false) {
  const set = (a, p, yaw) => { a.pos.set(p[0], p[1], p[2]); a.st.vel.set(0, 0, 0); if (yaw !== undefined) a.yaw = yaw; a.h.root.position.copy(a.pos); a.path = null; };
  G.time = s.time; G.objIdx = Math.min(s.objIdx, G.objectives.length - 1);
  // interactions already used up, doors, shaft, broken windows
  G.interactables = G.interactables.filter(it => !s.gone.includes(it.k)); for (const k of s.gone) G.gone.add(k);
  (G.level.doors || []).forEach((d, i) => { if (s.doors[i]) G.level.openDoor(d, s.doors[i] === 2); });
  if (G.town) {
    (G.town.doors || []).forEach((d, i) => { if (s.townDoors[i] && !d.open) { d.open = true; G.world.removeBox(d.box); } });
    if (s.shaft) G.town.revealShaft();
    if (s.townFlags) Object.assign(G.town.flags, s.townFlags);
  }
  const panes = G.world.panes || []; for (const i of s.panes) if (panes[i]) breakPane(G, panes[i], null, true);
  // enemies: match the ones the mission set up (by tag and order), spawn the later ones again
  const byTag = {}; for (const e of G.enemies) (byTag[e.tag || ''] || (byTag[e.tag || ''] = [])).push(e);
  const used = new Set(), seen = {};
  for (const d of s.enemies) {
    const k = seen[d.tag] = (seen[d.tag] ?? -1) + 1; let e = byTag[d.tag]?.[k];
    if (!e) e = G.spawnEnemy({ x: d.p[0], y: d.p[1], z: d.p[2], roof: d.spec.roof, rpg: d.spec.rpg }, { tag: d.tag || null, stationary: d.spec.stationary, mode: d.spec.mode, goal: d.spec.goal ? new V(...d.spec.goal) : null, hp: d.spec.hp });
    used.add(e);
    if (!d.alive) { removeBody(e); continue; }
    set(e, d.p, d.yaw); e.hp = d.hp; e.mag = d.mag; e.nades = d.nades; e.inT = d.inT; e.spotted = d.spotted; e.hidden = d.hid;
    if (d.state !== 'idle' && d.state !== 'patrol') { e.state = 'alert'; e.alertT = 8; e.lastSeen = new V(...s.player.p); e.reactT = 1.2; }
    e.syncVisual(0);
  }
  for (const e of G.enemies) if (!used.has(e)) removeBody(e);
  G.hostages.forEach((h, i) => { const d = s.hostages[i]; if (!d) return; set(h, d.p, d.yaw); h.hp = d.hp; h.state = d.state; h.freed = d.freed; h.extracted = d.out; });
  if (G.suspect && s.suspect) { const q = G.suspect, d = s.suspect; set(q, d.p, d.yaw); q.hp = d.hp; q.state = d.state; q.surrendered = d.sur; q.arrested = d.arr; q.fleeT = d.fleeT; q.exit = d.exit >= 0 ? q.exits[d.exit] : null; q.crouch = d.state === 'hide'; }
  G.vehicles.forEach((v, i) => { const d = s.vehicles[i]; if (!d) return; v.speed = d.speed; v.hp = d.hp; if (d.free && v.manual) { v.pos.set(d.free[0], d.free[1], d.free[2]); v.yaw = d.free[3]; v.group.position.copy(v.pos); v.group.rotation.y = v.yaw; v.place(); return; } v.idx = Math.min(d.idx, v.road.length - 2); v.t = d.t; v.group.rotation.y = v.point()[2]; v.place(); });
  // squad
  G.squad.forEach((q, i) => {
    const d = s.squad[i]; if (!d) return; set(q, d.p, d.yaw); q.mode = d.mode; q.holdPos = d.hold ? new V(...d.hold) : null;
    q.hp = fromCheckpoint ? q.maxHp : d.hp; if (d.down && !fromCheckpoint) { q.downed = true; G.addRevive(q); }
  });
  // player
  const P = G.player, d = s.player; set(P, d.p, d.yaw); P.camYaw = d.cy; P.camPitch = d.cp; P.crouch = d.cr; P.aimToggle = d.aim; P.shoulder = d.sh;
  P.hp = Math.min(P.maxHp, fromCheckpoint ? Math.max(d.hp, P.maxHp * 0.8) : d.hp); P.grenades = { ...d.g }; P.gType = d.gt;
  P.weapons.forEach((w, i) => { if (d.w[i]) { w.mag = d.w[i][0]; w.reserve = d.w[i][1]; } }); P.equip(d.wi, true);
  P.nvgOn = d.nvg; G.gfx.setNVG(d.nvg);
  G.stats = { ...G.stats, ...s.stats };
  // mission memory, then the delayed events that were still on their way
  for (const [k, , put] of G.persisters) if (k in s.m) put(s.m[k]);
  G.timers = G.timers.filter(t => !t.key); for (const [k, left] of s.jobs) G.later(left, k);
  G.camPos.set(P.pos.x - Math.sin(P.camYaw) * 3, P.pos.y + 2, P.pos.z - Math.cos(P.camYaw) * 3);
}

function removeBody(e) { e.alive = false; e.hp = 0; e.deadT = 99; e.hidden = true; e.h.root.visible = false; }
