// Settlement asset pack (israeli-locality): perimeter fence + open gate, guard booth, watchtowers, houses, kindergarten,
// community centre, synagogue, protected bus stop, public shelters; Tzeva Adom siren + Hebrew radio; residents run to the shelters.
import * as THREE from 'three';
import { MODELS, has, loadModels } from './models.js';
import { settings, geoPreset } from './settings.js';
import { RNG, smoothstep } from './util.js';
import { TownAudio, SND, RADIO } from './town.js';
import { makeEnterable } from './interiors.js';

const V = THREE.Vector3;
const IL = 'israeli-locality/';
const mobile = () => geoPreset() === 'mobile';

export const SETTLE_MODELS = ['perimeter-fence-10m', 'perimeter-gate', 'guard-booth', 'watchtower', 'house-tiled-roof', 'house-two-storey', 'kindergarten', 'community-center', 'synagogue', 'protected-bus-stop', 'public-shelter'].map(n => IL + n);
export async function loadSettlementAssets(hud) {
  if (hud) hud.loading(true, 'טוען את היישוב (גדר, שער, בתים, מקלטים)...');
  await loadModels(SETTLE_MODELS);
}
export const settlementReady = () => ['perimeter-fence-10m', 'perimeter-gate', 'house-tiled-roof', 'house-two-storey', 'public-shelter'].every(n => has(IL + n));

const FW = 10.08;                 // one fence panel (model x 0..10.08)
const HS = 0.85;                  // houses / big buildings are scaled to fit the 12 m grid

// =============================================================== level geometry ===============================================================
export function buildSettlement(L, r, lot = null) {
  const W = L.world; const mob = mobile();
  const info = { houses: [], shelters: [], kids: [], gate: null, towers: [], bus: null };
  const base = (x, z, hx = 3, hz = 3) => Math.min(W.h(x, z), W.h(x - hx, z - hz), W.h(x + hx, z - hz), W.h(x - hx, z + hz), W.h(x + hx, z + hz)) - 0.03;
  // model placed with its own origin at (x, y, z)
  const put = (name, x, z, yaw = 0, s = 1, y = null) => {
    const g = MODELS[IL + name]; if (!g) return null;
    const o = new THREE.Group(); o.add(g.scene.clone(true)); o.position.set(x, y ?? base(x, z), z); o.rotation.y = yaw; o.scale.setScalar(s); L.extra.add(o);
    o.userData.p = { x, y: o.position.y, z, yaw }; o.userData.batch = true; return o;
  };
  // local -> world helpers (rotation about y like three: x' = x cos + z sin, z' = -x sin + z cos)
  const pt = (o, lx, lz) => { const { x, z, yaw } = o.userData.p; const c = Math.cos(yaw), n = Math.sin(yaw); return [x + lx * o.scale.x * c + lz * o.scale.z * n, z - lx * o.scale.x * n + lz * o.scale.z * c]; };
  const box = (o, b, props) => {
    if (!o) return null; const { y } = o.userData.p; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const lx of [b[0], b[3]]) for (const lz of [b[2], b[5]]) { const [wx, wz] = pt(o, lx, lz); x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz); }
    return W.addBox(x0, y + b[1] * o.scale.y, z0, x1, y + b[4] * o.scale.y, z1, props);
  };
  const V3 = (x, z) => new V(x, W.h(x, z), z);
  // walk-in building: real walls, doors and glass; the old solid box becomes the upper part (fallback: the box itself)
  const house = (o, name, b) => { if (o && !makeEnterable(L, o.children[0], IL + name, { roof: b[4], upper: [b[0], b[2], b[3], b[5]] })) box(o, b, { building: true }); };

  // ---------- perimeter fence (10 m panels, scaled to the run) ----------
  const run = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0); const n = Math.max(1, Math.round(len / FW)); const seg = len / n; const dx = (x1 - x0) / len, dz = (z1 - z0) / len; const yaw = Math.atan2(-dz, dx);
    for (let i = 0; i < n; i++) {
      const ax = x0 + dx * seg * i, az = z0 + dz * seg * i, bx = ax + dx * seg, bz = az + dz * seg;
      const y = Math.min(W.h(ax, az), W.h((ax + bx) / 2, (az + bz) / 2), W.h(bx, bz)) - 0.3;
      const o = put('perimeter-fence-10m', ax, az, yaw, 1, y); if (!o) continue; o.scale.set(seg / FW, 1, 1);
      box(o, [-0.05, -0.5, -0.2, FW, 3.9, 0.45], { fence: true, glass: true, thin: true });
    }
  };
  run(-56, -50, 56, -50); run(56, -50, 56, 50); if (lot?.gap) { run(56, 50, lot.gap[1], 50); run(lot.gap[0], 50, -56, 50); const e0 = L.extra.children.length, b0 = W.boxes.length; L.fence(lot.gap[0], 50, lot.gap[1], 50, 3.4); L.poi.fenceGap = { x0: lot.gap[0], x1: lot.gap[1], z: 50, meshes: L.extra.children.slice(e0), boxes: W.boxes.slice(b0) }; }
  else run(56, 50, -56, 50);
  run(-56, 50, -56, 4.05); run(-56, -3.5, -56, -50);

  // ---------- west gate: the sliding leaf is rolled open (that is how the squad finds it) ----------
  { const gate = put('perimeter-gate', -56, 0, -Math.PI / 2, 1, W.h(-56, 0) - 0.05);
    if (gate) {
      const leaf = ['perimeter-gate__yellow_gate', 'perimeter-gate__white', 'perimeter-gate__sign_0', 'perimeter-gate__sign_1', 'perimeter-gate__razor']; const moved = new Set();
      gate.traverse(o => { if (leaf.includes(o.name) && !moved.has(o.parent)) { o.position.x += 6.35; o.position.z += 0.85; moved.add(o); } });
      box(gate, [-3.55, 0, -0.4, -2.85, 3.85, 0.5], { building: true }); box(gate, [2.85, 0, -0.4, 3.55, 3.85, 0.5], { building: true }); box(gate, [3.55, 0, -0.4, 4.05, 0.7, 0.2], { cover: true });
      info.gate = V3(-56, 0);
    } }
  // guard booth with the lowered barrier arm inside the gate, sandbag-style Hesco positions and a parked patrol vehicle
  { const booth = put('guard-booth', -52.2, -5.2, -Math.PI / 2);
    if (booth) { box(booth, [-1.25, 0, -1.25, 1.3, 2.8, 1.3], { building: true }); box(booth, [-4.5, 0, 0.9, -1.9, 0.8, 1.5], { cover: true }); L.guard(-50.4, -3.6, -Math.PI / 2, 0); } }
  L.hesco(-50.4, 8.2, 3, Math.PI / 2); L.hesco(-49.6, -11.2, 3, Math.PI / 2);
  L.vehicleProp('hummer', -47.5, 11.5, 0, 4.6);

  // ---------- watchtowers at the corners (guard in the cabin) ----------
  for (const [x, z] of mob ? [[50, -44], [-50, 44]] : [[50, -44], [-50, 44], [-50, -44], [50, 44]]) {
    const t = put('watchtower', x, z, 0); if (!t) continue; box(t, [-1.6, 0, -1.6, 1.6, 6.2, 1.6], { building: true });
    L.prop('team4', x, t.userData.p.y + 6.15, z, { height: 1.8 }, Math.atan2(-x, -z), null); info.towers.push(V3(x, z));
  }

  // ---------- houses on the street grid ----------
  const rows = [
    { z: -40.4, yaw: 0, xs: [-44, -32, -20, -8, 8, 20, 32, 44] },
    { z: -11, yaw: 0, xs: [-37, -8, 8, 44] },
    { z: 10.8, yaw: Math.PI, xs: [-44, -9, 9, 21, 33, 44] },
    { z: 40.1, yaw: Math.PI, xs: [-44, -32, -20, -8, 8, 20, 32, 44] },
  ];
  rows.forEach((row, ri) => row.xs.forEach((x, i) => {
    if (mob && (i + ri) % 2 === 1) return; if (lot && Math.abs(x - lot.x) < 10 && Math.abs(row.z - lot.z) < 10) return;
    const two = (Math.floor(i / 2) + ri) % 2 === 0; const name = two ? 'house-two-storey' : 'house-tiled-roof'; const o = put(name, x, row.z, row.yaw, HS); if (!o) return;
    house(o, name, two ? [-4.5, 0, -4.1, 4.7, 7.5, 4.7] : [-4.9, 0, -4.2, 4.9, 5.1, 3.9]);
    const [fx, fz] = pt(o, 0, two ? 7.2 : 6.6); info.houses.push({ x: fx, z: fz }); L.civSpots.push(V3(fx + r.range(-2, 2), fz + r.range(-1, 1)));
  }));

  // ---------- landmarks ----------
  { const cc = put('community-center', 26, -16.1, Math.PI, HS); house(cc, 'community-center', [-10, 0, -4.8, 10, 5.2, 5.4]); if (cc) { const [px, pz] = pt(cc, 0, 9); L.civSpots.push(V3(px, pz), V3(px + 4, pz), V3(px - 5, pz)); } }
  { const sy = put('synagogue', -24, -20.6, Math.PI, 0.9); house(sy, 'synagogue', [-5.9, 0, -4.9, 6.1, 8, 6.2]); }
  { const kg = put('kindergarten', -30, 16.4, Math.PI, HS);
    if (kg) {
      house(kg, 'kindergarten', [-6.2, 0, -4.2, 6.2, 5.2, 4.2]);
      for (const b of [[-7.25, 0, 4.1, -6.85, 1.2, 15.1], [6.85, 0, 4.1, 7.25, 1.2, 15.1], [-7.1, 0, 14.85, -1.3, 1.2, 15.2], [1.3, 0, 14.85, 7.1, 1.2, 15.2]]) box(kg, b, { cover: true, thin: true });
      for (const [lx, lz] of [[-3.5, 8.5], [3.2, 9.5], [-1.5, 12], [4.5, 12.5], [0, 7]]) { const [x, z] = pt(kg, lx, lz); info.kids.push(V3(x, z)); }
    } }
  { const bs = put('protected-bus-stop', -46.5, -5.4, 0); if (bs) { box(bs, [-2.5, 0, -1.05, 2.5, 2.8, -0.5], { building: true }); info.bus = V3(-46.5, -3); L.civSpots.push(V3(-46.5, -3.4), V3(-45, -3.2)); } }
  for (const [x, z] of [[-8, -21.5], [10, 24], [-46, 22], [40, -21.5], [-12, 24]]) {
    const o = put('public-shelter', x, z, Math.PI); if (!o) continue;
    box(o, [-3.1, 0, -2.3, 3.1, 2.7, 2.4], { building: true }); box(o, [-1.8, 0, 2.3, 1.8, 2.4, 4.6], { building: true });
    const spots = [[0, 6.3], [-1.8, 6.9], [1.8, 6.9], [-0.9, 7.9], [0.9, 7.9]].map(([lx, lz]) => { const [sx, sz] = pt(o, lx, lz); return V3(sx, sz); });
    info.shelters.push({ door: V3(...pt(o, 0, 5.3)), spots });
  }
  L.vehicleProp('ambulance', 22, -7.5, 0, 5.8);
  // the neighbourhood grocery
  { const x = -45, z = -23.5, w = 8, d = 7; const g = L.smallHouse(x, z, w, d, { y: base(x, z, 4, 3.5) + 0.1, floors: 1, kind: 'modern', color: '#e9e1cf', shop: 'e', prefer: ['e'] });
    L.shopSign(x + w / 2 + 0.08, g.y + 3.35, z, 4.2, 'e', 'מכולת היישוב', '#1d5f8a'); info.houses.push({ x: x + w / 2 + 2, z }); L.civSpots.push(V3(x + w / 2 + 2, z + 1)); }

  // ---------- street furniture: lamps in the gaps between houses, cypress trees behind ----------
  for (const gx of [-38, -26, -14, 14, 26, 38]) {
    L.lamp(gx, W.h(gx, -33.6), -33.6, 5.5, [0, 1]); L.lamp(gx, W.h(gx, 33.6), 33.6, 5.5, [0, -1]);
    if (!mob || Math.abs(gx) < 20) { L.cypress(gx + 1, W.h(gx + 1, -43), -43, r.range(0.7, 1)); L.cypress(gx - 1, W.h(gx - 1, 43), 43, r.range(0.7, 1)); }
  }
  L.poi.houses = info.houses; L.poi.shelters = info.shelters.map(s => s.door); L.poi.settle = info;
  return info;
}

// =============================================================== runtime ===============================================================
export class Settlement {
  constructor(game, info) {
    this.G = game; this.info = info; this.A = new TownAudio(game.audio); this.flags = {}; this.t = 0; this.react = { t: -99 }; this.dead = false;
    this.A.preload([SND.siren, SND.squelch, SND.panic, SND.boom, SND.gunfire]);
    this.A.preload(RADIO.map(n => 'radio/' + n + '.mp3').concat(['radio/alert-tzeva-adom.mp3']));
    this.civs = []; this.occ = info.shelters.map(() => 0);
  }
  spawnLife() {
    const G = this.G; const m = mobile();
    G.spawnCivilians(G.level.civSpots, m ? 8 : 13, { scarfChance: 0 });
    G.spawnCivilians(this.info.kids.length ? this.info.kids : G.level.civSpots, m ? 2 : 4, { kind: 'child', scarfChance: 0 });
    this.civs = G.civilians.slice();
  }
  // nearest shelter with room (5 places each)
  assign(c) {
    let best = -1, bd = 1e9; this.info.shelters.forEach((s, i) => { const d = s.door.distanceTo(c.pos) + this.occ[i] * 9; if (d < bd) { bd = d; best = i; } });
    if (best < 0) return; const s = this.info.shelters[best]; c.shelter = s.spots[this.occ[best] % s.spots.length]; this.occ[best]++;
  }
  // Tzeva Adom: clean alert voice + siren + red pulse; the residents head for the shelters
  alert() {
    if (this.flags.alert) return; this.flags.alert = true; this.alertT = this.t;
    this.A.radio('alert-tzeva-adom', { plain: true, vol: 1 });
    this.A.get(SND.siren).then(b => { if (b && !this.dead && this.flags.alert && this.t - this.alertT < 17) { this.siren = this.A.play(SND.siren, { loop: true, vol: 0, vary: 0 }); this.sirenT = this.t; } });
    this._overlay();
    const rng = new RNG(19);
    this.civs.forEach((c) => { if (!c.alive) return; this.G.after(rng.range(0.4, 3.2), () => { if (!c.alive) return; this.assign(c); c.scare(null); }); });
  }
  _overlay() {
    try {
      if (!document.getElementById('tzeva-css')) { const st = document.createElement('style'); st.id = 'tzeva-css'; st.textContent = '@keyframes tzevaPulse{0%,100%{opacity:.05}50%{opacity:.34}}@keyframes tzevaTxt{0%,100%{opacity:.35}50%{opacity:1}}#tzeva{position:fixed;inset:0;pointer-events:none;z-index:4;background:radial-gradient(ellipse at center,rgba(255,0,0,0) 38%,rgba(230,20,20,.85) 100%);animation:tzevaPulse 1.1s ease-in-out infinite}#tzevaTxt{position:fixed;top:92px;left:50%;transform:translateX(-50%);z-index:5;pointer-events:none;color:#ff4a4a;font:900 26px/1 system-ui,sans-serif;letter-spacing:2px;text-shadow:0 0 12px rgba(255,0,0,.8),0 2px 0 #000;animation:tzevaTxt 1.1s ease-in-out infinite}'; document.head.appendChild(st); }
      this.ov = document.createElement('div'); this.ov.id = 'tzeva'; document.body.appendChild(this.ov);
      this.ovT = document.createElement('div'); this.ovT.id = 'tzevaTxt'; this.ovT.textContent = 'צבע אדום'; document.body.appendChild(this.ovT);
    } catch (e) { }
  }
  _clearOverlay() { try { this.ov?.remove(); this.ovT?.remove(); } catch (e) { } this.ov = this.ovT = null; }
  // the gate is forced: a blast outside, smoke and the radio call
  fenceBreach() {
    if (this.flags.breach) return; this.flags.breach = true; const g = this.info.gate; if (!g) return;
    this.A.play(SND.boom, { vol: 1, vary: 0, pos: new V(g.x - 12, g.y + 2, g.z - 8), ref: 30 });
    try { this.G.fx.addSmokeColumn({ x: g.x - 7, y: g.y, z: g.z - 9, s: 1.7, dark: true, column: true }); } catch (e) { }
    this.G.hud.toast('פריצה בשער היישוב!', 'warn'); this.radio('barak-06-fence-breach');
  }
  radio(name, opt) { this.A.radio(name, opt); }
  get safeCount() { return this.civs.filter(c => c.alive && c.safe).length; }
  get civTotal() { return this.civs.filter(c => c.alive).length; }
  onNoise(pos, r, src) {
    const G = this.G; const friendly = src === G.player || src?.team === 'idf';
    if (src === G.player && this.t - (this.holdT || -99) > 45 && G.civilians.some(c => c.alive && c.pos.distanceTo(G.player.pos) < 22)) { this.holdT = this.t; this.radio('ido-01-civilians-hold-fire'); }
    if (this.t - this.react.t < 3.2) return; const cam = G.camera.position; if (pos.distanceTo(cam) > 70) return; this.react.t = this.t;
    if (G.civilians.some(c => c.alive && c.pos.distanceTo(cam) < 55)) { let b = null, bd = 1e9; for (const c of G.civilians) { if (!c.alive) continue; const d = c.pos.distanceToSquared(cam); if (d < bd) { bd = d; b = c.pos; } } this.A.play(SND.panic, { vol: 0.8, delay: 0.45, vary: 0, ref: 12, pos: b || cam }); }
    void friendly;
  }
  update(dt) {
    this.t += dt; const G = this.G;
    if (this.flags.alert) { const a = this.t - this.alertT;
      if (this.siren) { const v = 0.5 * Math.min(1, (this.t - this.sirenT) / 1.5) * (1 - smoothstep(15, 19, a)); this.siren.g.gain.value = v; if (a > 19.5) { try { this.siren.src.stop(); } catch (e) { } this.siren = null; } }
      if (a > 19.5 && this.ov) this._clearOverlay(); }
    if (!this.flags.contact && G.inCombat) { this.flags.contact = true; this.radio('alon-01-contact'); }
  }
  dispose() { this.dead = true; this.A.stopLoops(); try { this.siren?.src.stop(); } catch (e) { } this._clearOverlay(); }
}
