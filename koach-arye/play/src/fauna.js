// Ambient animals for EVERY mission (except m1, where the Khan Yunis Town system already places its own):
// dogs, cats and hens everywhere; donkeys in the missions that take place in Arab neighbourhoods / villages.
// Re-uses the Meshy-animal classes from town.js; animals bolt from gunfire and the dogs / hens / donkeys react by sound.
import * as THREE from 'three';
import { loadModels } from './models.js';
import { settings } from './settings.js';
import { RNG, smoothstep } from './util.js';
import { TownAudio, SND, Critter, Hen } from './town.js';
import { MESHY_BUILDING_MODELS } from './levels.js';

const V = THREE.Vector3;
const AT = 'arab-town/';
const ARAB_THEMES = new Set(['gaza', 'village', 'oldtown', 'camp', 'quarter']);
const mobile = () => settings.preset === 'mobile';
export const FAUNA_MODELS = [AT + 'animal-stray-dog', AT + 'animal-stray-cat', AT + 'animal-hen-brown', AT + 'animal-hen-white'];
const DONKEY = AT + 'animal-donkey';

export const wantsFauna = (mission) => mission.assets !== 'town';
export const wantsDonkey = (mission) => ARAB_THEMES.has(mission.theme);

export const VEHICLE_MODELS = ['vehicles/parked-old-sedan', 'vehicles/parked-taxi', 'vehicles/civilian-delivery-van', 'vehicles/burnt-car-sedan', 'vehicles/burnt-pickup',
  'vehicles/fictional-liaison-vehicle', 'vehicles/fictional-medical-vehicle', 'vehicles/fictional-supply-truck'];
// every mission: the Meshy vehicles (the only vehicles in the game) + the ambient animals
export async function loadFauna(hud, mission) {
  const list = [...VEHICLE_MODELS]; if (mission.theme === 'gaza' || mission.theme === 'camp' || mission.theme === 'quarter') list.push(...MESHY_BUILDING_MODELS); if (mission.theme === 'village') list.push('arab-town/arab-house-walled', 'arab-town/arab-shop-row', 'arab-town/arab-unfinished-block'); if (wantsFauna(mission)) list.push(...FAUNA_MODELS); if (wantsFauna(mission) && wantsDonkey(mission)) list.push(DONKEY);
  if (hud) hud.loading(true, 'טוען רכבים וחיות...');
  await loadModels(list);
}

// how many of each, per place type and device
function plan(mission) {
  const m = mobile(); const t = mission.theme;
  if (ARAB_THEMES.has(t)) return m ? { donkey: 1, dog: 2, cat: 1, hen: 3 } : { donkey: 2, dog: 3, cat: 3, hen: 5 };
  if (t === 'community') return m ? { donkey: 0, dog: 2, cat: 2, hen: 2 } : { donkey: 0, dog: 3, cat: 3, hen: 4 };
  return m ? { donkey: 0, dog: 1, cat: 1, hen: 2 } : { donkey: 0, dog: 2, cat: 2, hen: 3 };   // mountain roads / desert wadis
}

export class Fauna {
  constructor(game, mission) {
    this.G = game; this.mission = mission; this.critters = []; this.hens = []; this.centers = []; this.t = 0; this.react = -99;
    this.A = new TownAudio(game.audio);
    this.A.preload([SND.dog, SND.donkey, SND.henpanic, SND.hens]).then(() => { if (!this.dead && this.hens.length) this.lh = this.A.loop(SND.hens, 0); });
    try { this.spawn(); } catch (e) { console.warn('[fauna]', e); }
  }
  // spots where life plausibly is: civilian spots, points of interest, the start area — outdoors, on the ground, walkable
  _candidates(rng) {
    const G = this.G, L = G.level, P = L.poi || {}, W = G.world; const anchors = [];
    const addA = (v) => { if (v && v.isVector3) anchors.push([v.x, v.z]); else if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number') anchors.push([v[0], v[1]]); };
    for (const s of L.civSpots || []) addA(s);
    for (const k of Object.keys(P)) { const v = P[k]; if (!v || typeof v !== 'object') continue; if (Array.isArray(v) && !(v.length === 2 && typeof v[0] === 'number')) { for (let i = 0; i < v.length && i < 40; i++) addA(v[i]); } else addA(v); }
    if (P.start) addA(P.start);
    const raw = []; for (const [ax, az] of anchors) { const n = 2; for (let i = 0; i < n; i++) { const a = rng.range(0, 6.283), R = rng.range(6, 18); raw.push([ax + Math.cos(a) * R, az + Math.sin(a) * R]); } }
    const s0 = P.start; if (s0) for (let i = 0; i < 14; i++) { const a = rng.range(0, 6.283), R = rng.range(16, 70); raw.push([s0.x + Math.cos(a) * R, s0.z + Math.sin(a) * R]); }
    for (let i = raw.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [raw[i], raw[j]] = [raw[j], raw[i]]; }
    const out = [];
    for (const [x, z] of raw) {
      const w = W.nearestWalkable(x, z, 3); if (!w) continue; const gy = W.h(w[0], w[1]); const sy = W.support(w[0], w[1], gy + 3);
      if (sy - gy > 0.5) continue;                                              // rooftops / platforms
      if (W.raycast(w[0], sy + 0.6, w[1], 0, 1, 0, 5, { noTerrain: true })) continue;   // indoors / under a roof
      if (P.start && Math.hypot(w[0] - P.start.x, w[1] - P.start.z) < 9) continue;
      if (G.enemies.some(e => e.alive && Math.hypot(e.pos.x - w[0], e.pos.z - w[1]) < 9)) continue;
      out.push([w[0], w[1]]);
    }
    return out;
  }
  spawn() {
    const G = this.G; const pl = plan(this.mission); const rng = new RNG((this.mission.seed || 100) * 7 + 3);
    const cand = this._candidates(rng); if (!cand.length) return;
    const used = []; const take = (minSep = 9) => { for (let i = 0; i < cand.length; i++) { const c = cand[i]; if (used.every(u => Math.hypot(u[0] - c[0], u[1] - c[1]) >= minSep)) { used.push(c); cand.splice(i, 1); return c; } } return null; };
    const add = (k, c) => { if (!c) return; const cr = new Critter(this, k, c[0], c[1], rng.range(0, 6.28)); if (cr.ok) this.critters.push(cr); };
    for (let i = 0; i < pl.donkey; i++) add('donkey', take(14));
    for (let i = 0; i < pl.dog; i++) add('dog', take());
    for (let i = 0; i < pl.cat; i++) add('cat', take());
    const hc = take(10);
    if (hc && pl.hen > 0) {
      for (let i = 0; i < pl.hen; i++) {
        const w = G.world.nearestWalkable(hc[0] + rng.range(-1.8, 1.8), hc[1] + rng.range(-1.8, 1.8), 2) || hc;
        const h = new Hen(this, w[0], w[1], i % 2 === 0); if (h.ok) this.hens.push(h);
      }
      this.centers.push(new V(hc[0], 0, hc[1]));
    }
  }
  onNoise(pos, r) {
    const near = Math.min(r, 45); const G = this.G;
    for (const c of this.critters) if (c.ok && c.pos.distanceTo(pos) < near) c.scare(pos);
    for (const h of this.hens) if (h.ok && h.pos.distanceTo(pos) < Math.min(r, 38)) h.scare(pos);
    if (this.t - this.react < 3.2) return; const cam = G.camera.position; if (pos.distanceTo(cam) > 70) return; this.react = this.t;
    for (const c of this.critters) if (c.ok && c.kind === 'dog' && c.pos.distanceTo(cam) < 70) this.A.play(SND.dog, { vol: 0.9, pos: c.pos, ref: 6, delay: 0.3 + Math.random() * 0.5 });
    const hn = this.hens.find(h => h.ok && h.pos.distanceTo(cam) < 60); if (hn) this.A.play(SND.henpanic, { vol: 0.9, pos: hn.pos, ref: 5, delay: 0.2, vary: 0 });
    const dk = this.critters.find(c => c.ok && c.kind === 'donkey' && c.pos.distanceTo(cam) < 70); if (dk) this.A.play(SND.donkey, { vol: 0.9, pos: dk.pos, ref: 8, delay: 1.2, vary: 0 });
  }
  update(dt) {
    this.t += dt;
    for (const c of this.critters) c.update(dt); for (const h of this.hens) h.update(dt);
    if (this.lh && this.centers.length) { const P = this.G.player.pos; let d = 1e9; for (const c of this.centers) d = Math.min(d, P.distanceTo(c)); const k = 1 - Math.exp(-2.5 * dt); this.lh.g.gain.value += (0.5 * (1 - smoothstep(4, 26, d)) - this.lh.g.gain.value) * k; }
  }
  dispose() { this.dead = true; this.A.stopLoops(); for (const c of this.critters) c.dispose(); for (const h of this.hens) h.dispose(); this.critters = []; this.hens = []; }
}
