// "Meshy" asset pack integration: market street, breach house (voxel colliders + 9 doors), documents case, tunnel shaft,
// ruined quarter, living animals / hens, ambience zones, gunfire reactions and Hebrew radio.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { MODELS, has, loadModels, instance } from './models.js';
import { makeEnterable, interiorSpec } from './interiors.js';
import { CIV_FILES } from './glbbody.js';
import { settings, geoPreset } from './settings.js';
import { clamp, damp, dampAngle, RNG, smoothstep } from './util.js';

const V = THREE.Vector3;
const AT = 'arab-town/', AP = 'arab-town-props/', VH = 'vehicles/';
const mobile = () => geoPreset() === 'mobile';

export const TOWN_MODELS = [
  AT + 'arab-shop-row', AT + 'arab-shop-row-damaged', AT + 'arab-house-walled', AT + 'arab-house-walled-damaged', AT + 'arab-unfinished-block', AT + 'arab-unfinished-block-damaged',
  AT + 'corner-grocery-v2', AT + 'neighborhood-mosque', AT + 'arab-apartment-block', AT + 'arab-apartment-block-damaged', AT + 'breach-house', AT + 'breach-door', AT + 'breach-door-metal', AT + 'documents-case', AT + 'documents-pile',
  AT + 'tunnel-shaft', AT + 'tunnel-shaft-cover', AT + 'tunnel-shaft-winch', AT + 'donkey-cart', AT + 'animal-donkey', AT + 'animal-stray-dog', AT + 'animal-stray-cat',
  AP + 'market-stall-vegetables', AP + 'market-stall-spices', AP + 'market-stall-clothes', AP + 'market-falafel-stand', AP + 'market-coffee-cart', AP + 'market-handcart',
  AP + 'delivery-crate', AP + 'utility-pole', AP + 'utility-pole-transformer', AP + 'cable-span-20m', AP + 'diesel-generator', AP + 'dumpster-green', AP + 'rubbish-pile',
  VH + 'parked-old-sedan', VH + 'parked-taxi', VH + 'parked-scooter', VH + 'civilian-delivery-van', VH + 'burnt-car-sedan', VH + 'burnt-pickup',
];
const HEN_MODELS = [AT + 'animal-hen-brown', AT + 'animal-hen-white'];
export const SND = {
  market: 'ambience-market-loop.wav', ruins: 'ambience-ruins-loop.wav', gunfire: 'gunfire-burst.mp3', boom: 'explosion-distant.mp3', panic: 'civilians-panic.mp3',
  siren: 'siren-alert.mp3', squelch: 'radio-squelch.mp3', donkey: 'animal-donkey-bray.mp3', dog: 'animal-dog-bark.mp3', hens: 'animal-hens-cluck-loop.wav', henpanic: 'animal-hens-panic.mp3',
};
export const RADIO = ['barak-01-move-out', 'barak-02-civilians', 'barak-03-suspect-east', 'barak-04-objective-done', 'barak-05-medevac', 'barak-06-fence-breach', 'daniel-01-entering', 'alon-01-contact', 'noam-01-building-clear', 'ido-01-civilians-hold-fire'];

let COLL = null;   // breach-house voxel colliders
export async function loadTownAssets(hud) {
  const models = [...TOWN_MODELS, ...HEN_MODELS];
  if (hud) hud.loading(true, 'טוען את השכונה (בניינים, שוק, חיות)...');
  const [, coll] = await Promise.all([loadModels(models), COLL ? COLL : fetch('models/arab-town/breach-house-colliders.json').then(r => r.json()).catch(() => null)]);
  if (coll) COLL = coll;
}
export const townReady = () => !!COLL && has(AT + 'breach-house') && has(AT + 'arab-shop-row');

// ---- layout (Khan Yunis map, metres) ----
export const TOWN_LOTS = [[-40, 50, 40, 88], [12, 28, 47, 53], [10, -66, 47, -28]];
export const TOWN_HOLES = [[36, 39, 39, 42]];            // tunnel shaft pit (aligned to the 3 m terrain grid)
const HOUSE = { x: 27, z: 39, y: 0.16, yaw: -Math.PI / 2 };
const SHAFT = { x: 37.5, z: 40.5 };
const MARKET = new V(0, 0, 68);
const RUINS = new V(30, 0, -47);

const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

// plain (origin-preserving) static copy of a model
function raw(L, name, x, y, z, yaw = 0, parent = null) {
  const g = MODELS[name]; if (!g) return null; const o = g.scene.clone(true); o.position.set(x, y, z); o.rotation.y = yaw; (parent || L.extra).add(o); return o;
}
// model centred on its footprint, with a collider
function put(L, name, x, z, yaw = 0, o = {}) {
  if (!has(name)) return null;
  if (o.col !== false && !o.props && interiorSpec(name)) {      // houses and shops you can walk into
    const g = L.prop(name, x, o.y ?? 0.03, z, { scale: 1 }, yaw, null); if (g) { g.userData.batch = true; makeEnterable(L, g.children[0], name); } return g;
  }
  const p = L.prop(name, x, o.y ?? 0.03, z, { scale: 1 }, yaw, o.col === false ? null : (o.props || { building: true }), o.colH); if (p) p.userData.batch = true; return p;
}
const stall = (L, name, x, z, yaw) => put(L, name, x, z, yaw, { y: 0.03, props: { cover: true, thin: true }, colH: 1.15 });

export function buildTown(L, r, mission) {
  const W = L.world; const info = { house: HOUSE, shaft: new V(SHAFT.x, 0.38, SHAFT.z), market: MARKET, ruins: RUINS, doors: [] };
  const nearGround = (x, z) => W.h(x, z);

  // ======= market street (z 64..72 between two shop rows) =======
  for (const [x, z, yaw, mdl] of [[-17, 57.6, 0, 'arab-shop-row'], [17, 57.6, 0, 'arab-shop-row'], [-17, 78.4, Math.PI, 'arab-shop-row'], [17, 78.4, Math.PI, 'arab-shop-row']]) put(L, AT + mdl, x, z, yaw, { y: 0.16 });
  put(L, AT + 'corner-grocery-v2', -31, 58.2, 0, { y: 0.16 }); put(L, AT + 'arab-unfinished-block', 33, 79, Math.PI, { y: 0.16 }); put(L, AT + 'arab-house-walled', -34, 80, Math.PI, { y: 0.16 });
  put(L, AT + 'neighborhood-mosque', 4, 99, Math.PI, { y: 0.16 });
  put(L, AT + 'arab-apartment-block', -26, 99, Math.PI, { y: 0.16 });   // apartment block (pharmacy + hardware store) behind the market, front towards the avenue
  // stalls (front = +z), south side faces north, north side faces south
  stall(L, AP + 'market-stall-vegetables', -12.5, 65.5, 0); stall(L, AP + 'market-stall-clothes', -21, 65.5, 0); stall(L, AP + 'market-stall-spices', 12.5, 65.5, 0); stall(L, AP + 'market-stall-vegetables', 21, 65.5, 0);
  stall(L, AP + 'market-falafel-stand', -12, 70.2, Math.PI); stall(L, AP + 'market-coffee-cart', 12.5, 70.4, Math.PI); stall(L, AP + 'market-stall-clothes', 21.5, 70.5, Math.PI); stall(L, AP + 'market-stall-spices', -21, 70.5, Math.PI);
  put(L, AP + 'market-handcart', -27, 67.6, Math.PI / 2 + 0.2, { props: { cover: true, thin: true }, colH: 0.9 }); put(L, AP + 'market-handcart', 27.5, 68.4, -Math.PI / 2 + 0.1, { props: { cover: true, thin: true }, colH: 0.9 });
  for (const [x, z, s] of [[-10.2, 63.1, 1], [-14.8, 63.2, 1], [13.8, 63.1, 1], [10.9, 63.3, 1], [-9.8, 72.8, 1], [14.2, 72.9, 1], [-23.5, 72.5, 1]]) { const c = L.prop(AP + 'delivery-crate', x, 0.03, z, { scale: 1.1 }, hash(x, z) * 6.28, { cover: true, thin: true }, 0.35); if (c) c.userData.batch = true; if (c && hash(z, x) > 0.5) L.prop(AP + 'delivery-crate', x + 0.05, 0.36, z, { scale: 1.0 }, hash(x, x) * 6.28, null); }
  // parked life along the kerbs
  put(L, VH + 'parked-taxi', -34, 66, Math.PI / 2, { props: { cover: true }, colH: 1.5 }); put(L, VH + 'parked-old-sedan', 33, 70, Math.PI / 2 + 0.04, { props: { cover: true }, colH: 1.4 });
  put(L, VH + 'civilian-delivery-van', -25.5, 63.1, Math.PI / 2, { props: { cover: true }, colH: 1.8 }); put(L, VH + 'parked-scooter', 24.5, 63.3, Math.PI / 2 - 0.4, { props: { cover: true }, colH: 0.9 });
  put(L, AT + 'donkey-cart', -29.5, 71.5, Math.PI / 2 - 0.2, { props: { cover: true, thin: true }, colH: 0.9 });
  put(L, VH + 'parked-old-sedan', 9.4, 12, 0.03, { y: 0.05, props: { cover: true }, colH: 1.4 }); put(L, VH + 'parked-taxi', -9.5, 30, -0.04, { y: 0.05, props: { cover: true }, colH: 1.5 });
  put(L, AP + 'dumpster-green', 24, 74.6, Math.PI, { y: 0.16, props: { cover: true }, colH: 1.6 }); put(L, AP + 'rubbish-pile', 25.8, 75.6, 0.4, { y: 0.16, col: false });
  put(L, AP + 'diesel-generator', -37, 70.5, Math.PI / 2, { y: 0.16, props: { cover: true }, colH: 1.8 });
  // power poles + cables along the south kerb (a 40 m span crosses the avenue)
  for (const [x, tr] of [[-40, true], [-20, false], [20, false], [40, true]]) { const pole = raw(L, AP + (tr ? 'utility-pole-transformer' : 'utility-pole'), x, 0.16, 62.8, 0); if (pole) pole.userData.batch = true; W.addBox(x - 0.25, 0.16, 62.55, x + 0.25, 9, 63.05, { cover: true }); }
  const cab = (x0, sx) => { const c = raw(L, AP + 'cable-span-20m', x0, 0.16, 62.8, 0); if (c) c.scale.x = sx; };
  cab(-40, 1); cab(20, 1); cab(-20, 2);
  W.addBox(0, 0, 0, 0, 0, 0, { noNav: false });

  // ======= ruined quarter east of the avenue (z -66..-28) =======
  put(L, AT + 'arab-shop-row-damaged', 24, -45, -Math.PI / 2, { y: 0.16 }); put(L, AT + 'arab-house-walled-damaged', 28, -62, -Math.PI / 2, { y: 0.16 });
  put(L, AT + 'arab-unfinished-block-damaged', 38, -41, -Math.PI / 2, { y: 0.16 }); put(L, AT + 'arab-unfinished-block-damaged', 40, -57, Math.PI, { y: 0.16 });
  for (const [x, z, a, mdl] of [[5.8, -57, 0.35, 'burnt-pickup'], [-4.6, -36, -0.25, 'burnt-car-sedan'], [11.2, -35, 1.4, 'burnt-car-sedan'], [14.5, -63.5, 0.2, 'burnt-pickup']]) put(L, VH + mdl, x, z, a, { y: 0.05, props: { cover: true }, colH: 1.4 });
  for (const [x, z] of [[11, -48], [17, -39.5], [19, -66], [10.5, -58], [-8.8, -50]]) { L.rubble(x, 0.16, z, 3 + hash(x, z) * 2); if (hash(z, x) > 0.4) put(L, AP + 'rubbish-pile', x + 2, z + 1.5, hash(x, z) * 6, { y: 0.16, col: false }); }
  for (const [x, z] of [[20, -36], [30, -52], [34, -34], [16, -55]]) L.smokes.push({ x, y: 1, z, s: 1.4 + hash(x, z), dark: true, column: true });
  put(L, AP + 'dumpster-green', 12.5, -31, 0, { y: 0.16, props: { cover: true }, colH: 1.6 });
  put(L, AT + 'arab-apartment-block-damaged', -27, -46, Math.PI / 2, { y: 0.1 });   // the big wrecked block west of the avenue

  // ======= breach house: voxel colliders + doors =======
  const hs = Math.sin(HOUSE.yaw), hc = Math.cos(HOUSE.yaw);
  const toW = (lx, lz) => [HOUSE.x + lx * hc + lz * hs, HOUSE.z - lx * hs + lz * hc];
  info.toWorld = (lx, ly, lz) => { const [x, z] = toW(lx, lz); return new V(x, HOUSE.y + ly, z); };
  raw(L, AT + 'breach-house', HOUSE.x, HOUSE.y, HOUSE.z, HOUSE.yaw);
  const addLocalBox = (b, props) => { const [ax, az] = toW(b[0], b[2]), [bx, bz] = toW(b[3], b[5]); return W.addBox(Math.min(ax, bx), HOUSE.y + b[1], Math.min(az, bz), Math.max(ax, bx), HOUSE.y + b[4], Math.max(az, bz), props); };
  for (const b of COLL.struct) { const thin = b[4] - b[1] <= 0.21 && b[3] - b[0] > 0.5 && b[5] - b[2] > 0.5; addLocalBox(b, thin ? { floor: true } : { building: true }); }
  for (const b of COLL.furn) addLocalBox(b, { cover: true, thin: true });
  // doors from the pack's JSON (hinge in house coordinates, yaw about the hinge, leaf along local +x)
  const DOORS = [['L1_L_front', 'breach-door', -1.5, 0.37, 2.5, -1.5708, 0.9], ['L1_L_back', 'breach-door', -1.5, 0.37, -4.6, -1.5708, 0.9], ['L1_R_front', 'breach-door', 1.5, 0.37, 2.5, -1.5708, 0.9], ['L1_R_back', 'breach-door', 1.5, 0.37, -4.6, -1.5708, 0.9],
    ['L2_L_front', 'breach-door', -1.5, 3.42, 2.5, -1.5708, 0.9], ['L2_L_back', 'breach-door', -1.5, 3.42, -4.6, -1.5708, 0.9], ['L2_R_front', 'breach-door', 1.5, 3.42, 2.5, -1.5708, 0.9], ['L2_R_back', 'breach-door', 1.5, 3.42, -4.6, -1.5708, 0.9],
    ['L1_front_entrance', 'breach-door-metal', -0.5, 0.37, 4.88, 0, 1.0]];
  for (const [id, mdl, hx, hy, hz, yaw, w] of DOORS) {
    const [wx, wz] = toW(hx, hz); const wy = HOUSE.y + hy; const pivot = new THREE.Group(); pivot.position.set(wx, wy, wz); pivot.rotation.y = HOUSE.yaw + yaw; L.extra.add(pivot);
    const mesh = raw(L, AT + mdl, 0, 0, 0, 0, pivot);
    // closed leaf in local coords: along +x from the hinge (yaw 0) or +z (yaw -pi/2)
    const ex = Math.abs(yaw) > 1 ? 0 : w, ez = Math.abs(yaw) > 1 ? w : 0; const [ax, az] = toW(hx - (ex ? 0 : 0.12), hz - (ez ? 0 : 0.12)), [bx, bz] = toW(hx + ex + (ex ? 0 : 0.12), hz + ez + (ez ? 0 : 0.12));
    const box = W.addBox(Math.min(ax, bx) - 0.03, wy, Math.min(az, bz) - 0.03, Math.max(ax, bx) + 0.03, wy + 2.1, Math.max(az, bz) + 0.03, { door: true, thin: true });
    const dir = id.includes('entrance') ? 1 : id.includes('_L_') ? -1 : 1;
    info.doors.push({ id, pivot, mesh, box, dir, open: false, t: 0, pos: new V(wx + (bx - ax) * 0.5, wy, wz + (bz - az) * 0.5), metal: mdl.includes('metal'), floor: hy > 2 ? 2 : 1 });
  }
  // furniture dressing: documents case on the TV stand (living room, front left), pile on the kitchen counter
  info.casePos = info.toWorld(-3.0, 0.99, 1.2); const cs = raw(L, AT + 'documents-case', info.casePos.x, info.casePos.y, info.casePos.z, 0.5); info.caseMesh = cs;
  { const p = info.toWorld(4.2, 1.31, 2.3); raw(L, AT + 'documents-pile', p.x, p.y, p.z, HOUSE.yaw + 0.3); }
  info.front = info.toWorld(0, 0, 9.5); info.frontDoor = info.doors[8];
  info.spots = { L1: COLL.spots.L1.map(s => info.toWorld(s[0], s[1] + 0.05, s[2])), L2: COLL.spots.L2.map(s => info.toWorld(s[0], s[1] + 0.05, s[2])) };
  for (const ly of mobile() ? [2.6] : [1.9, 5.1]) { const p = info.toWorld(0, ly, 0.5); const pl = new THREE.PointLight(0xffe2b8, mobile() ? 8 : 7, 13, 1.6); pl.position.copy(p); L.extra.add(pl); }   // interior light (the house is dark inside otherwise)
  // yard: a generator behind, crates, a parked sedan out front
  put(L, AP + 'diesel-generator', 33.5, 47.5, -Math.PI / 2, { y: 0.16, props: { cover: true }, colH: 1.8 });
  put(L, VH + 'parked-old-sedan', 17, 33.5, 0.2, { y: 0.16, props: { cover: true }, colH: 1.4 }); put(L, AP + 'rubbish-pile', 16, 44, 1.1, { y: 0.16, col: false });
  put(L, AP + 'dumpster-green', 14, 40, Math.PI / 2, { y: 0.16, props: { cover: true }, colH: 1.6 });

  // ======= tunnel shaft in the back yard (terrain + slab are cut open under it) =======
  { const sx = SHAFT.x, sz = SHAFT.z; const mat = 'concrete|#8d877c|5';
    for (const [dx, dz, w, d] of [[-1.85, 0, 1.3, 5], [1.85, 0, 1.3, 5], [0, -1.85, 2.4, 1.3], [0, 1.85, 2.4, 1.3]]) W.box(sx + dx, 0.19, sz + dz, w, 0.38, d, mat, { uv: 2, collide: true });
    info.shaftRaw = raw(L, AT + 'tunnel-shaft', sx, 0, sz, 0); raw(L, AT + 'tunnel-shaft-winch', sx, 0.38, sz, 0.5);
    const cover = raw(L, AT + 'tunnel-shaft-cover', sx, 0.38, sz, 0);
    info.cover = { mesh: cover, box: W.addBox(sx - 0.55, 0.38, sz - 0.55, sx + 0.55, 0.45, sz + 0.55, { cover: true }), x0: sx, open: false, t: 0 };
    info.ring = [[-0.62, 0, 0.1, 1.3], [0.62, 0, 0.1, 1.3], [0, -0.62, 1.3, 0.1], [0, 0.62, 1.3, 0.1]].map(([dx, dz, w, d]) => ({ minX: sx + dx - w / 2, maxX: sx + dx + w / 2, minZ: sz + dz - d / 2, maxZ: sz + dz + d / 2 }));
    for (let i = 0; i < 3; i++) put(L, AP + 'delivery-crate', sx + 2.6 + i * 0.5, sz - 2.2 + (i % 2) * 0.4, hash(i, 3) * 6, { y: 0.16, props: { cover: true, thin: true }, colH: 0.35 }); }
  L.poi.town = info;
  return info;
}

// ========================= audio =========================
export class TownAudio {
  constructor(audio) { this.a = audio; this.buf = {}; this.pending = {}; this.rq = []; this.rbusy = false; this.loops = []; }
  get(file) {
    if (this.buf[file]) return Promise.resolve(this.buf[file]); if (this.pending[file]) return this.pending[file];
    const ctx = this.a.ctx; if (!ctx) return Promise.resolve(null);
    return (this.pending[file] = fetch('audio/' + file).then(r => r.arrayBuffer()).then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej))).then(buf => (this.buf[file] = buf)).catch(e => { console.warn('[town audio]', file, e?.message); return null; }));
  }
  preload(files) { return Promise.all(files.map(f => this.get(f))); }
  play(file, o = {}) { const b = this.buf[file]; if (!b || !this.a.ready) return null; const key = '__t_' + file; this.a.buffers[key] = b; return this.a.play(key, o); }
  loop(file, vol = 0) { const h = this.play(file, { loop: true, vol, vary: 0 }); if (h) this.loops.push({ h, file, vol: 0 }); return h; }
  stopLoops() { for (const l of this.loops) try { l.h.src.stop(); } catch (e) { } this.loops = []; }
  // Hebrew radio: band-passed, saturated, with squelch clicks (the Tzeva Adom alert stays clean)
  radio(name, opt = {}) { this.rq.push({ name, ...opt }); if (!this.rbusy) this._next(); }
  async _next() {
    const it = this.rq.shift(); if (!it) { this.rbusy = false; return; } this.rbusy = true;
    const ctx = this.a.ctx; const plain = it.plain || it.name.startsWith('alert');
    const [vb, sq] = await Promise.all([this.get('radio/' + it.name + '.mp3'), this.get(SND.squelch)]);
    if (!vb || !ctx || !this.a.ready) { this._next(); return; }
    if (!plain && sq) this.play(SND.squelch, { vol: 0.55, vary: 0 });
    const src = ctx.createBufferSource(); src.buffer = vb; const g = ctx.createGain(); g.gain.value = it.vol ?? 1; src.connect(g); g.connect(plain ? this.a.voice : this.a.radioIn);
    src.start(ctx.currentTime + (plain ? 0 : 0.28));
    src.onended = () => { if (!plain && sq) this.play(SND.squelch, { vol: 0.45, vary: 0 }); setTimeout(() => this._next(), 650); };
  }
}

// ========================= living things =========================
export class Critter {
  constructor(town, kind, x, z, yaw = 0) {
    const G = town.G; this.town = town; this.G = G; this.kind = kind; this.alive = true;
    const name = AT + ({ donkey: 'animal-donkey', dog: 'animal-stray-dog', cat: 'animal-stray-cat' }[kind]); const gl = MODELS[name]; this.ok = !!gl; if (!gl) return;
    this.root = new THREE.Group(); this.model = SkeletonUtils.clone(gl.scene); this.root.add(this.model);
    this.model.scale.setScalar(0.01); this.model.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(this.model, true); const h0 = bb.max.y - bb.min.y; const tgt = { donkey: 1.5, dog: 0.62, cat: 0.3 }[kind];
    if (h0 < 0.05 || h0 > 10) { this.model.scale.setScalar(1); this.model.updateMatrixWorld(true); bb = new THREE.Box3().setFromObject(this.model, true); }
    const k = tgt / Math.max(1e-3, (bb.max.y - bb.min.y)); this.model.scale.multiplyScalar(k); this.model.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(this.model, true); this.model.position.y -= bb.min.y; this.size = bb.getSize(new V());
    this.model.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; } });
    this.mixer = new THREE.AnimationMixer(this.model); this.acts = {};
    for (const a of gl.animations) this.acts[a.name.toLowerCase().replace(/^(horse|dog|cat)_/, '').replace(/^dog_/, '')] = this.mixer.clipAction(a);
    this.cur = null; this.curName = '';
    this.pos = new V(x, 0, z); this.pos.y = G.world.support(x, z, 4); this.yaw = yaw; this.home = this.pos.clone(); this.st = { vel: new V(), onGround: true };
    this.state = 'idle'; this.t = 1 + Math.random() * 4; this.path = null; this.fear = 0;
    this.radius = Math.max(0.2, this.size.z * 0.3); this.speeds = { donkey: [0.7, 0], dog: [1.3, 6.2], cat: [0.9, 4.8] }[kind];
    G.scene.add(this.root); this.play('idle'); this.mixer.update(Math.random() * 2); this.sync();
  }
  play(n, fade = 0.25) {
    const alias = { idle: ['idle'], idle1: ['idle1', 'idle'], walk: ['walk'], run: ['run', 'walk'], squat: ['squat', 'dog_squat', 'idle'], sleep: ['sleep', 'idle'] };
    let a = null; for (const k of alias[n] || [n]) { if (this.acts[k]) { a = this.acts[k]; break; } } if (!a || a === this.cur) return;
    if (this.cur) this.cur.fadeOut(fade); a.reset().fadeIn(fade).play(); this.cur = a; this.curName = n;
  }
  scare(from) {
    if (this.kind === 'donkey') { this.state = 'startle'; this.t = 3.5; this.play('idle1'); this.face = Math.atan2(from.x - this.pos.x, from.z - this.pos.z); return; }
    if (this.state === 'flee') { this.fear = 9; return; }
    this.state = 'flee'; this.fear = 8 + Math.random() * 3; const G = this.G;
    for (let i = 0; i < 10; i++) { const a = Math.atan2(this.pos.z - from.z, this.pos.x - from.x) + (Math.random() - 0.5) * 1.6; const R = 16 + Math.random() * 12; const p = G.world.nearestWalkable(this.pos.x + Math.cos(a) * R, this.pos.z + Math.sin(a) * R, 3); if (p) { this.goal = p; break; } }
    if (!this.goal) this.goal = [this.pos.x + (this.pos.x - from.x), this.pos.z + (this.pos.z - from.z)];
    this.path = this.G.world.findPath(this.pos.x, this.pos.z, this.goal[0], this.goal[1]) || [this.goal]; this.play('run', 0.12);
  }
  follow(speed, dt) {
    const wp = this.path?.[0]; if (!wp) { this.st.vel.x = damp(this.st.vel.x, 0, 8, dt); this.st.vel.z = damp(this.st.vel.z, 0, 8, dt); return true; }
    const dx = wp[0] - this.pos.x, dz = wp[1] - this.pos.z; const L = Math.hypot(dx, dz);
    if (L < 0.7) { this.path.shift(); return !this.path.length; }
    this.st.vel.x = damp(this.st.vel.x, dx / L * speed, 8, dt); this.st.vel.z = damp(this.st.vel.z, dz / L * speed, 8, dt); this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 9, dt); return false;
  }
  update(dt) {
    if (!this.ok) return; const G = this.G; this.t -= dt;
    const [wspd, rspd] = this.speeds;
    if (this.state === 'idle') {
      this.st.vel.x = damp(this.st.vel.x, 0, 8, dt); this.st.vel.z = damp(this.st.vel.z, 0, 8, dt);
      if (this.t <= 0) {
        if (this.kind === 'donkey') { this.t = 6 + Math.random() * 6; this.play(Math.random() < 0.4 ? 'idle1' : 'idle'); }
        else if (Math.random() < 0.65) { const p = G.world.nearestWalkable(this.home.x + (Math.random() - 0.5) * 12, this.home.z + (Math.random() - 0.5) * 12, 3); if (p) { this.path = G.world.findPath(this.pos.x, this.pos.z, p[0], p[1]) || [p]; this.state = 'walk'; this.play('walk'); } this.t = 3; }
        else { this.t = 3 + Math.random() * 5; this.play(this.kind === 'cat' && Math.random() < 0.4 ? 'sleep' : 'idle'); }
      }
    } else if (this.state === 'walk') { if (this.follow(wspd, dt) || this.t < -12) { this.state = 'idle'; this.t = 2 + Math.random() * 4; this.play('idle'); } }
    else if (this.state === 'flee') { this.fear -= dt; if (this.follow(rspd, dt) && this.fear < 4 || this.fear <= 0) { this.state = 'idle'; this.t = 3; this.play(this.kind === 'dog' ? 'squat' : 'idle'); this.goal = null; this.path = null; } }
    else if (this.state === 'startle') { this.yaw = dampAngle(this.yaw, this.face || 0, 3, dt); if (this.t <= 0) { this.state = 'idle'; this.t = 4; this.play('idle'); } }
    G.world.moveChar(this.pos, this.st, dt, this.radius, 0.8, 0.45); this.sync();
    const cp = G.camera.position; const d2 = (cp.x - this.pos.x) ** 2 + (cp.z - this.pos.z) ** 2;
    this.root.visible = d2 < 120 * 120; if (this.root.visible && (d2 < 70 * 70 || this.state === 'flee')) this.mixer.update(dt);
  }
  sync() { this.root.position.copy(this.pos); this.root.rotation.y = this.yaw; }
  dispose() { if (!this.ok) return; this.mixer.stopAllAction(); this.G.scene.remove(this.root); this.model.traverse(o => { if (o.isSkinnedMesh) o.skeleton?.dispose(); }); }
}

export class Hen {
  constructor(town, x, z, white) {
    const G = town.G; this.G = G; this.town = town; const name = AT + (white ? 'animal-hen-white' : 'animal-hen-brown'); this.obj = instance(name, { height: 0.46 }, 0); this.ok = !!this.obj; if (!this.obj) return;
    this.inner = this.obj.children[0]; this.pos = new V(x, 0, z); this.pos.y = G.world.support(x, z, 3); this.yaw = Math.random() * 6.28; this.home = this.pos.clone(); this.st = { vel: new V(), onGround: true };
    this.state = 'peck'; this.t = Math.random() * 3; this.ph = Math.random() * 10; this.fear = 0; G.scene.add(this.obj); this.sync();
  }
  scare(from) { if (!this.ok) return; this.state = 'flee'; this.fear = 5 + Math.random() * 2; this.fdir = Math.atan2(this.pos.x - from.x, this.pos.z - from.z) + (Math.random() - 0.5) * 1.2; }
  update(dt) {
    if (!this.ok) return; const G = this.G; this.ph += dt; this.t -= dt; let sp = 0; let pitch = 0, roll = 0, hop = 0;
    if (this.state === 'peck') { pitch = -0.55 * Math.max(0, Math.sin(this.ph * 9)) ** 2; if (this.t <= 0) { this.t = 1 + Math.random() * 2.5; if (Math.random() < 0.5) { this.state = 'walk'; this.tgt = this.home.clone().add(new V((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6)); this.t = 2 + Math.random() * 2; } } }
    else if (this.state === 'walk') { const dx = this.tgt.x - this.pos.x, dz = this.tgt.z - this.pos.z, L = Math.hypot(dx, dz); this.yaw = dampAngle(this.yaw, Math.atan2(dx, dz), 8, dt); sp = 0.55; hop = 0.012 * Math.abs(Math.sin(this.ph * 11)); pitch = 0.08 * Math.sin(this.ph * 11); if (L < 0.3 || this.t <= 0) { this.state = 'peck'; this.t = 1.5 + Math.random() * 2; } }
    else { this.fear -= dt; sp = 3.2; this.yaw = dampAngle(this.yaw, this.fdir, 12, dt); roll = 0.35 * Math.sin(this.ph * 26); hop = 0.07 * Math.abs(Math.sin(this.ph * 13)); if (this.fear <= 0) { this.state = 'peck'; this.t = 2; } }
    this.st.vel.x = damp(this.st.vel.x, Math.sin(this.yaw) * sp, 9, dt); this.st.vel.z = damp(this.st.vel.z, Math.cos(this.yaw) * sp, 9, dt);
    G.world.moveChar(this.pos, this.st, dt, 0.12, 0.4, 0.3);
    this.inner.rotation.x = pitch; this.inner.rotation.z = roll; this.obj.position.y = this.pos.y + hop; this.sync();
    const cp = G.camera.position; this.obj.visible = (cp.x - this.pos.x) ** 2 + (cp.z - this.pos.z) ** 2 < 70 * 70;
  }
  sync() { this.obj.position.x = this.pos.x; this.obj.position.z = this.pos.z; this.obj.rotation.y = this.yaw; }
  dispose() { if (this.ok) this.G.scene.remove(this.obj); }
}

// ========================= runtime system =========================
export class Town {
  constructor(game, info) {
    this.G = game; this.info = info; this.critters = []; this.hens = []; this.A = new TownAudio(game.audio); this.react = { t: -99 }; this.flags = {}; this.q = [];
    this.A.preload([SND.market, SND.ruins, SND.squelch, SND.panic, SND.dog, SND.donkey, SND.henpanic, SND.hens, SND.boom, SND.gunfire, SND.siren]).then(() => this._startAmbience());
    this.A.preload(RADIO.map(n => 'radio/' + n + '.mp3').concat(['radio/alert-tzeva-adom.mp3']));
    this.doors = info.doors; this.t = 0;
  }
  _startAmbience() {
    if (this.dead) return; this.lm = this.A.loop(SND.market, 0); this.lr = this.A.loop(SND.ruins, 0); this.lh = this.A.loop(SND.hens, 0);
  }
  // ---- population ----
  spawnLife() {
    const G = this.G; const m = mobile(); const rng = new RNG(31);
    // vendors stay at their stalls; shoppers wander the market street; a few people chat near the grocery
    const V3 = (x, z) => new V(x, 0.05, z);
    G.spawnCivilians([V3(-12, 72.4)], 1, { kind: 'falafel-vendor', stay: true }); G.spawnCivilians([V3(-31, 61.6)], 1, { kind: 'grocer', stay: true });
    G.spawnCivilians([V3(-12.5, 63.2), V3(12.5, 63.3), V3(21, 63.3)], 3, { stay: true, kind: 'worker' }); G.spawnCivilians([V3(12.6, 72.5)], 1, { stay: true, kind: 'grocer' });
    const shoppers = []; for (let i = 0; i < 18; i++) shoppers.push(V3(rng.range(-26, 26), rng.range(65.5, 70.5)));
    G.spawnCivilians(shoppers, m ? 6 : 12, {}); G.spawnCivilians([V3(-8, 60), V3(8, 56), V3(-6, 45), V3(7, 38), V3(-5, 20)], m ? 2 : 4, {});
    // animals
    const add = (k, x, z, yaw) => { const c = new Critter(this, k, x, z, yaw); if (c.ok) this.critters.push(c); };
    add('donkey', -29.5, 69.5, 1.3); add('dog', -18, 67.5, 0.4); add('dog', 17, 61.5, 2.6); add('cat', -22, 63, 1); if (!m) { add('cat', 25, 73.5, 4); add('dog', 6, 40, 1); }
    const hc = m ? 2 : 5; for (let i = 0; i < hc; i++) { const h = new Hen(this, -4 + i * 1.4 + rng.range(-0.5, 0.5), 74.2 + rng.range(-0.8, 0.8), i % 2 === 0); if (h.ok) this.hens.push(h); }
    this.henCenter = new V(-3, 0.3, 74.2);
  }
  // ---- doors / objectives ----
  openDoor(d) {
    if (d.open) return; d.open = true; this.G.world.removeBox(d.box); this.houseAlert = true;
    this.A.play(SND.boom, { vol: 0.0, vary: 0 });   // (no-op placeholder: keeps buffers warm)
    this.G.audio.play(d.metal ? 'impact' : 'beep', { vol: 0.35, pos: d.pos });
  }
  addDoorInteracts() {
    const G = this.G;
    for (const d of this.doors) {
      const it = G.addInteract({ pos: () => d.pos, r: 1.9, label: d.metal ? 'פריצת הדלת' : 'פתיחת דלת', time: d.metal ? 1.4 : 0.5, cond: () => !d.open, onDone: () => { this.openDoor(d); G.removeInteract(it); if (d.metal) this.radio('daniel-01-entering'); } });
    }
  }
  revealShaft() { const c = this.info.cover; if (c.open) return; c.open = true; this.G.world.removeBox(c.box); this.G.audio.play('beep', { vol: 0.3 });
    for (const r of this.info.ring) this.G.world.addBox(r.minX, 0.38, r.minZ, r.maxX, 1.4, r.maxZ, { cover: true, noNav: false }); }
  radio(name, opt) { this.A.radio(name, opt); }
  // ---- noise (every shot / blast): animals bolt, the street panics ----
  onNoise(pos, r, src) {
    const G = this.G; const near = Math.min(r, 45);
    for (const c of this.critters) if (c.ok && c.pos.distanceTo(pos) < near) c.scare(pos);
    for (const h of this.hens) if (h.ok && h.pos.distanceTo(pos) < Math.min(r, 38)) h.scare(pos);
    // the house wakes up when shots / blasts are close to it
    if (this.info.front && pos.distanceTo(this.info.front) < 28) this.houseAlert = true;
    const friendly = src === G.player || src?.team === 'idf';
    if (friendly && src === G.player && this.t - (this.holdT || -99) > 45 && G.civilians.some(c => c.alive && !c.hidden && c.pos.distanceTo(G.player.pos) < 22)) { this.holdT = this.t; this.radio('ido-01-civilians-hold-fire'); }
    if (!friendly || this.t - this.react.t < 3.2) return;
    const cam = G.camera.position; if (pos.distanceTo(cam) > 70) return; this.react.t = this.t;
    const civNear = G.civilians.some(c => c.alive && !c.hidden && c.pos.distanceTo(cam) < 55);
    if (civNear) this.A.play(SND.panic, { vol: 0.8, delay: 0.45, vary: 0, ref: 12, pos: this._nearestCiv() });
    for (const c of this.critters) if (c.ok && c.kind === 'dog' && c.pos.distanceTo(cam) < 70) this.A.play(SND.dog, { vol: 0.9, pos: c.pos, ref: 6, delay: 0.3 + Math.random() * 0.5 });
    const hn = this.hens.find(h => h.ok && h.pos.distanceTo(cam) < 60); if (hn) this.A.play(SND.henpanic, { vol: 0.9, pos: hn.pos, ref: 5, delay: 0.2, vary: 0 });
    const dk = this.critters.find(c => c.ok && c.kind === 'donkey' && c.pos.distanceTo(cam) < 70); if (dk) this.A.play(SND.donkey, { vol: 0.9, pos: dk.pos, ref: 8, delay: 1.2, vary: 0 });
    if (Math.random() < 0.18 && this.t - (this.lastBoom || -99) > 25) { this.lastBoom = this.t; const a = Math.random() * 6.28; this.A.play(SND.boom, { vol: 0.7, delay: 2.5, vary: 0, pos: new V(cam.x + Math.cos(a) * 140, 20, cam.z + Math.sin(a) * 140), ref: 40 }); }
  }
  _nearestCiv() { const cam = this.G.camera.position; let b = null, bd = 1e9; for (const c of this.G.civilians) { if (!c.alive || c.hidden) continue; const d = c.pos.distanceToSquared(cam); if (d < bd) { bd = d; b = c.pos; } } return b || cam; }
  update(dt) {
    this.t += dt; const G = this.G; const P = G.player.pos;
    for (const c of this.critters) c.update(dt); for (const h of this.hens) h.update(dt);
    // doors swing; the shaft cover slides away
    for (const d of this.doors) if (d.open && d.t < 1) { d.t = Math.min(1, d.t + dt * 2.2); const e = 1 - (1 - d.t) ** 3; d.pivot.rotation.y = this.info.house.yaw + (d.id.includes('entrance') ? 0 : -1.5708) + d.dir * 1.6 * e * (d.id.includes('entrance') ? 1 : 1); }
    const cv = this.info.cover; if (cv.open && cv.t < 1) { cv.t = Math.min(1, cv.t + dt * 0.7); const e = cv.t * cv.t * (3 - 2 * cv.t); cv.mesh.position.x = cv.x0 + e * 1.35; cv.mesh.rotation.y = e * 0.15; }
    if (!this.houseAlert && this.info.front && P.distanceTo(this.info.front) < 6) this.houseAlert = true;
    // automatic radio traffic
    const F = this.flags;
    if (!F.contact && G.inCombat) { F.contact = true; this.radio('alon-01-contact'); }
    if (!F.civs && Math.hypot(P.x - MARKET.x, P.z - MARKET.z) < 42) { F.civs = true; this.radio('barak-02-civilians'); }
    // ambience zones
    const k = 1 - Math.exp(-2.5 * dt);
    const zone = (h, vol) => { if (h) h.g.gain.value += (vol - h.g.gain.value) * k; };
    const dm = Math.hypot(P.x - MARKET.x, P.z - MARKET.z), dr = Math.hypot(P.x - RUINS.x, P.z - RUINS.z);
    zone(this.lm, 0.55 * (1 - smoothstep(18, 60, dm))); zone(this.lr, 0.7 * (1 - smoothstep(14, 46, dr)));
    if (this.lh && this.henCenter) zone(this.lh, 0.5 * (1 - smoothstep(4, 26, P.distanceTo(this.henCenter))));
  }
  dispose() { this.dead = true; this.A.stopLoops(); for (const c of this.critters) c.dispose(); for (const h of this.hens) h.dispose(); this.critters = []; this.hens = []; }
}
