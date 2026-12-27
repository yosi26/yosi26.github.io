// Game session: loop, player control, third-person camera, combat, grenades, objectives
import * as THREE from 'three';
import { BUILDERS } from './levels.js';
import './levels2.js';
import { FX, surfaceOf } from './fx.js';
import { Player, Squadmate, Enemy, Civilian, Hostage, Suspect, Vehicle, resetActorRng } from './actors.js';
import { settings, DIFFICULTY, geo, geoPreset, npcDensity } from './settings.js';
import { clamp, damp, dampAngle, wrapAngle, lerp, RNG, noise2 } from './util.js';
import { clearMatCache } from './world.js';
import { clearTextureCache } from './textures.js';
import { ViewModel } from './viewmodel.js';
import { scatterLitter } from './litter.js';
import { scoreFor } from './scores.js';
import { restore } from './save.js';

const V = THREE.Vector3;
export const ENVS = {
  dawn:   { sunElev: 8, sunAzim: 100, sunColor: '#ffae70', sunI: 2.6, hemiSky: '#ffd0a0', hemiGround: '#7d654c', hemiI: 1.25, fog: '#d6ad86', fogD: 0.0048, exposure: 1.16, turbidity: 10, rayleigh: 2.6, mie: 0.012, grade: { sat: 1.02, contrast: 1.08, lift: [0.025, 0.012, 0], gain: [1.06, 1.0, 0.9] } },
  noon:   { sunElev: 60, sunAzim: 200, sunColor: '#fff0d4', sunI: 3.3, hemiSky: '#dfe8f2', hemiGround: '#94795a', hemiI: 1.0, fog: '#d8c5a2', fogD: 0.0034, exposure: 0.92, turbidity: 12, rayleigh: 1.2, mie: 0.01, grade: { sat: 1.0, contrast: 1.07, lift: [0.02, 0.015, 0.005], gain: [1.04, 1.0, 0.94] } },
  dusk:   { sunElev: 4, sunAzim: 285, sunColor: '#ff8448', sunI: 2.1, hemiSky: '#f0a888', hemiGround: '#5f4a3e', hemiI: 1.15, fog: '#b98466', fogD: 0.0042, exposure: 1.25, turbidity: 8, rayleigh: 3.2, mie: 0.015, night: false, lights: true, grade: { sat: 1.04, contrast: 1.1, lift: [0.02, 0.0, 0.02], gain: [1.08, 0.96, 0.9] } },
  night:  { sunElev: 38, sunAzim: 140, sunColor: '#9cb3ff', sunI: 0.32, hemiSky: '#34466a', hemiGround: '#161a20', hemiI: 0.42, fog: '#0b111d', fogD: 0.0085, exposure: 1.6, night: true, lights: true, skyNight: 0x060a12, envI: 0.18, grade: { sat: 0.85, contrast: 1.12, lift: [0.0, 0.01, 0.03], gain: [0.95, 1.0, 1.1] } },
  morning:{ sunElev: 24, sunAzim: 120, sunColor: '#ffe0b8', sunI: 3.1, hemiSky: '#cfe3ff', hemiGround: '#86704f', hemiI: 1.0, fog: '#c8c4b6', fogD: 0.0024, exposure: 1.0, turbidity: 6, rayleigh: 1.6, grade: { sat: 1.06, contrast: 1.06, lift: [0.01, 0.01, 0.01], gain: [1.03, 1.0, 0.96] } },
  desert: { sunElev: 42, sunAzim: 235, sunColor: '#ffe0a8', sunI: 3.6, hemiSky: '#cfe0ff', hemiGround: '#a88a64', hemiI: 0.95, fog: '#e2cba0', fogD: 0.0026, exposure: 0.92, turbidity: 9, rayleigh: 1.1, grade: { sat: 1.03, contrast: 1.08, lift: [0.02, 0.012, 0], gain: [1.05, 1.0, 0.9] } },
};

// how far a round can punch through a surface [max thickness m, remaining energy]
const PENETRATION = { wood: [0.45, 0.55], plaster: [0.28, 0.5], glass: [0.3, 0.85], metal: [0.06, 0.35], concrete: [0.14, 0.4] };
import { loadModels, CHAR, ALL_MODELS, instance, has, MODELS } from './models.js';
import { WEAPONS } from './weapons.js';
import { glbFileOf } from './humanoid.js';
import { civFile, CIV_KINDS } from './glbbody.js';
import { Town, loadTownAssets } from './town.js';
import { loadSettlementAssets } from './settlement.js';
import { loadInteriors, breakPane } from './interiors.js';
import { Pigeons, skyline } from './scenery.js';
import { Fauna, loadFauna, wantsFauna } from './fauna.js';
export class Game {
  constructor(gfx, audio, hud, input) {
    this.gfx = gfx; this.audio = audio; this.hud = hud; this.input = input; this.scene = gfx.scene; this.camera = gfx.camera;
    this.running = false; this.paused = false; this.time = 0; this.trauma = 0; this.rng = new RNG(5); this.timers = [];
    this.things = []; this.persisters = []; this.jobs = {}; this.gone = new Set(); this.nIt = 0; this.saveT = 0;
  }
  async start(mission, loadout, onEnd, resume = null, net = null) {
    this.mission = mission; this.onEnd = onEnd; this.loadout = loadout; this.net = net;
    geo.force = net ? 'mobile' : null; if (net) resetActorRng();
    this.hud.loading(true, 'בונה את זירת המבצע...');
    await new Promise(r => setTimeout(r, 30));
    if (!this._modelsLoaded) { this.hud.loading(true, 'טוען דמויות, נשקים ורכבים...'); await loadModels(ALL_MODELS); this._modelsLoaded = true; }
    // the equipped weapons' 3D models are fetched on demand (the armory holds many — loading all of them every time would be wasteful)
    const wm = [loadout?.primary, loadout?.secondary, 'ak', 'svd', ...(mission.extraWeapons || [])].map(id => WEAPONS[id] && glbFileOf(WEAPONS[id].model)).filter(Boolean);
    if (wm.some(n => !has(n))) { this.hud.loading(true, 'טוען את הנשק שנבחר...'); await loadModels(wm); }
    // Meshy civilians (every mission) + the mission's asset pack district
    { const kinds = Object.keys(CIV_KINDS).filter(k => mission.assets === 'town' || (!['falafel-vendor', 'grocer'].includes(k) && !(mission.theme === 'community' && k === 'elderly-woman-headscarf')));
      const files = kinds.map(civFile).filter(f => !(f in MODELS)); if (files.length) { this.hud.loading(true, 'טוען אזרחים...'); await loadModels(files); } }
    if (mission.assets === 'town') { await loadTownAssets(this.hud); }
    if (mission.assets === 'settlement') { await loadSettlementAssets(this.hud); }
    try { await loadFauna(this.hud, mission); } catch (e) { console.warn('[fauna load]', e); }
    await loadInteriors();
    const env = ENVS[mission.env]; const T0 = performance.now(); const lap = (n) => { if (window.__debug) console.log('[load]', n, Math.round(performance.now() - T0)); };
    this.level = BUILDERS[mission.theme](this.scene, mission.seed || 100, mission); lap('level');
    this.world = this.level.world;
    this.hud.loading(true, 'מציב כוחות...'); await new Promise(r => setTimeout(r, 10));
    this.gfx.setEnvironment(env); this.env = env; this.gfx.reflect(this.scene); lap('env');
    this.fx = new FX(this.scene, this.camera);
    try { this.litter = scatterLitter(this.scene, this.world, mission.seed || 100, { mobile: 420, low: 600, medium: 1000 }[settings.preset] ?? 1500); } catch (e) { console.warn('litter', e); this.litter = null; }
    for (const s of this.level.smokes) this.fx.addSmokeColumn(s);
    // night lighting
    this.lampLights = [];
    if (env.lights || env.night) {
      const n = settings.preset === 'mobile' ? 2 : 6;
      for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xffc98a, 0, 22, 1.6); this.scene.add(l); this.lampLights.push(l); }
      this.world.root.traverse(o => { if (o.material?.userData?.facade) o.material.emissiveIntensity = 1.3; });
    }
    for (const s of this.level.signs) if (env.lights || env.night) s.material.emissiveIntensity = 0.6;
    // one warm light that lives in the room next to the player (walk-in houses are dark otherwise)
    this.roomLight = null;
    if (this.level.interiors?.length) { this.roomLight = new THREE.PointLight(0xffe2b8, 0, 13, 1.4); this.level.extra.add(this.roomLight); }
    // actors
    this.actors = []; this.enemies = []; this.squad = []; this.civilians = []; this.hostages = []; this.vehicles = []; this.projectiles = []; this.bullets = []; this.grenadesLive = []; this.interactables = []; this.markers = [];
    const P = this.level.poi;
    this.player = new Player(this, P.start.clone(), loadout); this.player.yaw = this.player.camYaw = P.startYaw || 0; this.actors.push(this.player);
    if (net?.versus) this.player.hp = this.player.maxHp = 100;
    const glb = settings.glbChars !== false;
    const team = net?.versus ? [] : [
      [{ seed: 77, slot: 0, nameTag: 'דניאל', beard: 0.6, model: glb ? CHAR.squad[0] : null }, { id: 'negev', grip: false }, 'dan'],
      [{ seed: 88, slot: 1, nameTag: 'אלון', eyepro: true, model: glb ? CHAR.squad[1] : null }, { id: 'm4', optic: 'x3', grip: true }, 'alon'],
      [{ seed: 99, slot: 2, nameTag: 'נועם', medic: true, model: glb ? CHAR.squad[2] : null }, { id: 'm4', optic: 'holo', grip: true }, 'mute'],
      [{ seed: 111, slot: 3, nameTag: 'עידו', model: glb ? CHAR.squad[3] : null }, { id: 'mtar', optic: 'reflex', suppressor: true }, 'mute'],
    ].slice(0, geoPreset() === 'mobile' ? 3 : 4);
    team.forEach(([spec, w, voice], k) => { const off = new V((k % 2 ? 1.8 : -1.8), 0, -2 - Math.floor(k / 2) * 1.6); const sq = new Squadmate(this, P.start.clone().add(off), spec, w, voice); this.squad.push(sq); this.actors.push(sq); });
    if (mission.nvg) for (const s of [this.player, ...this.squad]) s.h.setNVG(true);
    this.stats = { kills: 0, shots: 0, hits: 0, heads: 0, squadDowns: 0, time: 0 };
    this.objIdx = -1; this.failed = null; this.done = false; this.inCombat = false; this.combatT = 0;
    this.mode = 'foot'; this.drivingVehicle = null; this.drone = null;
    lap('actors'); this.resuming = !!resume || !!(net && !net.versus && net.isGuest); this.script = mission.setup(this, P); lap('setup');
    this.fauna = null; if (wantsFauna(mission)) { try { this.fauna = new Fauna(this, mission); } catch (e) { console.warn('[fauna]', e); } } lap('fauna');
    try { skyline(this.level, mission.theme); } catch (e) { console.warn('[skyline]', e); }
    this.pigeons = null; try { this.pigeons = new Pigeons(this); } catch (e) { console.warn('[pigeons]', e); }
    this.objectives = this.script.objectives;
    this.time = 0; this.running = true; this.paused = false; this.setupIts = this.nIt;
    this.hud.buildMinimap(this.world, this.level); lap('minimap');
    this.camPos = this.player.pos.clone().add(new V(0, 2, -3));
    if (resume) { try { restore(this, resume.data, resume.checkpoint); } catch (e) { console.error('[restore]', e); this.objIdx = -1; } }
    net?.attach(this);
    this.hud.loading(false);
    if (this.guest) { this.objIdx = 0; this.hud.objective(this.obj.text, ''); this.hud.toast('מצטרפים לצוות...', 'obj'); }
    else if (this.objIdx < 0) this.nextObjective(); else { const o = this.obj; this.hud.objective(o.text, o.sub || ''); this.hud.toast('ממשיכים מאיפה שעצרת', 'obj'); this.hud.grenades(this.player); }
    this.audio.startAmbience(mission.night ? 'night' : mission.ambience || 'war', mission.theme);
    this.audio.playScore(scoreFor(mission)).then(ok => { if (!ok && this.running !== false) this.audio.startMusic('tense'); }).catch(() => this.audio.startMusic('tense'));
    if (mission.nvg && !resume) { this.player.nvgOn = true; this.gfx.setNVG(true); }
    this.hud.show(true);
    this.vm = new ViewModel(this.gfx); this.gfx.setViewModel(this.vm); this.vm.setWeapon(this.player.W.id, this.player.wIdx === 0 ? loadout : {});
    this.after(0.6, () => this.audio.say('h_ack'));
  }
  after(sec, fn) { this.timers.push({ t: this.time + sec, fn }); }
  // delayed game events that must survive save / resume: registered by name during mission setup
  job(key, fn) { this.jobs[key] = fn; }
  later(sec, key) { const fn = this.jobs[key]; if (fn) this.timers.push({ t: this.time + sec, fn, key }); }
  persist(key, get, put) { this.persisters.push([key, get, put]); }
  // ---------- spawning helpers ----------
  spawnEnemy(spot, opts = {}) {
    const pos = new V(spot.x, spot.y ?? this.world.h(spot.x, spot.z), spot.z);
    // a street spot that happens to fall inside a closed room is moved out to the nearest open ground
    const boxedIn = !spot.roof && (this.level.interiors || []).some(q => !q.walk && pos.x > q.x0 - 0.4 && pos.x < q.x1 + 0.4 && pos.z > q.z0 - 0.4 && pos.z < q.z1 + 0.4 && pos.y < q.y1);
    if (!spot.roof && !spot.exact) { const p = this.world.nearestWalkable(pos.x, pos.z, boxedIn ? 14 : 3); if (p) { pos.x = p[0]; pos.z = p[1]; pos.y = this.world.support(p[0], p[1], pos.y + 2); } }
    const e = new Enemy(this, pos, { roof: spot.roof, rpg: spot.rpg, patrol: spot.patrol, band: this.mission.band, yaw: spot.face, ...opts });
    this.enemies.push(e); this.actors.push(e); return e;
  }
  spawnCivilians(points, n, opts = {}) {
    const k = Math.round(n * npcDensity());
    for (let i = 0; i < k && points.length; i++) { const p = points[i % points.length].clone(); const w = this.world.nearestWalkable(p.x + this.rng.range(-2, 2), p.z + this.rng.range(-2, 2), 4); if (!w) continue; p.set(w[0], this.world.support(w[0], w[1], 50), w[1]); const c = new Civilian(this, p, opts); this.civilians.push(c); this.actors.push(c); }
  }
  spawnHostage(pos, female) { const h = new Hostage(this, pos, { female }); this.hostages.push(h); this.actors.push(h); return h; }
  spawnSuspect(pos, exits) { const s = new Suspect(this, pos, { exits }); this.suspect = s; this.actors.push(s); return s; }
  // ---------- multiplayer helpers ----------
  get guest() { return !!this.net && !this.net.versus && this.net.isGuest; }   // co-op, and somebody else runs the world
  humans() { return this.net && !this.net.versus ? [this.player, ...this.net.list] : [this.player]; }
  // the living team-mate closest to a point (in single player: you)
  nearest(pos) { let best = this.player, bd = this.player.alive ? this.player.pos.distanceTo(pos) : 1e9; if (this.net) for (const a of this.humans()) { if (!a.alive) continue; const d = a.pos.distanceTo(pos); if (d < bd) { bd = d; best = a; } } return best; }
  near(pos, r) { const a = this.nearest(pos); return a.alive && a.pos.distanceTo(pos) < r; }
  leader() { return this.player.alive || !this.net ? this.player : this.humans().find(a => a.alive) || this.player; }
  idfUnits() { return this.net && !this.net.versus ? [this.player, ...this.squad, ...this.net.list] : [this.player, ...this.squad]; }
  aliveEnemies(tag) { return this.enemies.filter(e => e.alive && (!tag || e.tag === tag)); }
  civiliansNear(p, r) { return this.civilians.some(c => c.alive && !c.hidden && c.pos.distanceTo(p) < r); }

  // ---------- objectives ----------
  nextObjective() {
    this.objIdx++;
    const o = this.objectives[this.objIdx];
    if (!o) { this.complete(); return; }
    o.onStart?.(); this.hud.objective(o.text, o.sub || ''); this.hud.toast('יעד חדש: ' + o.text, 'obj'); this.audio.play('beep', { vol: 0.5 });
    this.onStage?.();
  }
  get obj() { return this.objectives[this.objIdx]; }
  addInteract(it) { if (it.k === undefined) it.k = this.nIt++; this.interactables.push(it); return it; }
  removeInteract(it) { const i = this.interactables.indexOf(it); if (i >= 0) this.interactables.splice(i, 1); if (it.k < (this.setupIts ?? 0)) this.gone.add(it.k); }

  // ---------- events ----------
  onEnemyDeath(e) {
    this.stats.kills++;
    if (e.lastAttacker === this.player) { this.hud.hitmarker(true); this.audio.play('kill', { vol: 0.5 }); if (Math.random() < 0.3) this.audio.say('h_kill'); this.hud.feed('מחבל נוטרל'); }
    else if (e.lastAttacker?.isRemote) this.hud.feed(`${e.lastAttacker.name} נטרל מחבל`);
    else if (e.lastAttacker && this.squad.includes(e.lastAttacker)) { if (Math.random() < 0.4 && e.lastAttacker.voice !== 'mute') this.audio.say(e.lastAttacker.voice === 'dan' ? 'd_kill' : 'a_kill'); this.hud.feed(`${e.lastAttacker.spec.nameTag} נטרל מחבל`); }
    // drop loot: ammo
    this.ammoDrops = this.ammoDrops || []; this.ammoDrops.push({ pos: e.pos.clone(), t: 60 });
  }
  onCivilianHit(c, src) { if (src === this.player || src === 'player-grenade' || src?.isRemote) this.fail('נפגע אזרח. המשימה בוטלה.', 'r_civ'); }
  onHostageHit(h, src) { if (src === this.player || src === 'player-grenade' || src?.isRemote) this.fail('בן ערובה נפגע. המשימה נכשלה.', 'r_hostlost'); }
  onSuspectKilled() { this.fail('המבוקש נהרג — היה צריך לעצור אותו חי.', 'r_fail'); }
  onSquadDown(s) { this.stats.squadDowns++; if (this.town && !this.town.flags.medevac) { this.town.flags.medevac = true; this.town.radio('barak-05-medevac'); } this.hud.toast(`${s.spec.nameTag} פצוע! החזק F לידו כדי לטפל בו`, 'warn');
    this.addRevive(s); }
  addRevive(s) {
    const it = this.addInteract({ pos: () => s.pos, r: 2.2, label: `טיפול ב${s.spec.nameTag}`, time: 2.5, onDone: () => { s.downed = false; s.hp = s.maxHp * 0.6; this.removeInteract(it); s.reviveIt = null; this.hud.toast(`${s.spec.nameTag} חזר ללחימה`); } }); s.reviveIt = it; }
  alertNearby(src, pos, r) { for (const e of this.enemies) if (e !== src && e.alive && e.pos.distanceTo(src.pos) < r) e.alert(pos); }
  noise(pos, r, src) {
    for (const e of this.enemies) {
      if (!e.alive) continue; const d = e.pos.distanceTo(pos); if (d >= r) continue;
      // a wall / building in between muffles the sound: it effectively travels only ~60% as far
      if (d > 8 && d * 1.7 >= r && !this.world.los(pos.x, pos.y + 1.2, pos.z, e.pos.x, e.pos.y + 1.4, e.pos.z)) continue;
      e.alert(src?.pos || pos);
    }
    // a gunshot carries much farther than the range in which it gives a position away: everybody within 60 m runs, whoever fired it (a suppressed one only close by)
    const fear = r < 16 ? r : 60; for (const c of this.civilians) if (c.alive && c.pos.distanceTo(pos) < fear) c.scare(pos);
    this.town?.onNoise(pos, r, src); this.fauna?.onNoise(pos, r); if (r > 30 && pos.distanceToSquared(this.player.pos) < 6400) this.pigeons?.startle(pos);
  }
  fail(reason, voice) { if (this.failed || this.done || this.guest) return; this.failed = reason; if (voice) this.audio.say(voice, { priority: 3, force: true }); this.hud.toast(reason, 'fail'); this.after(2.6, () => this.finish(false)); }
  complete() { if (this.done || this.failed || this.guest) return; this.done = true; this.audio.say('r_done', { priority: 3, force: true }); this.after(3.5, () => this.audio.say('h_victory', { priority: 2, force: true })); this.after(5.2, () => this.finish(true)); this.hud.toast('המשימה הושלמה!', 'obj'); }
  finish(success) {
    if (!this.running) return; this.running = false; this.input.unlock();
    this.stats.time = this.time; this.stats.success = success; this.stats.reason = this.failed;
    this.onEnd?.(this.stats);
  }
  dispose() {
    this.net?.detach(); geo.force = null;
    this.running = false; this.town?.dispose(); this.town = null; this.fauna?.dispose(); this.fauna = null; this.pigeons?.dispose(); this.pigeons = null; this.audio.stopAmbience(); this.audio.stopMusic(); this.gfx.setNVG(false); this.gfx.setViewModel(null);
    if (this.drone) { this.scene.remove(this.drone.obj); this.drone = null; }
    for (const a of this.actors || []) a.remove(); for (const v of this.vehicles || []) v.remove();
    for (const g of this.grenadesLive || []) this.scene.remove(g.mesh); for (const p of this.projectiles || []) this.scene.remove(p.mesh);
    this.fx?.dispose(); this.litter?.dispose(); this.litter = null; for (const l of this.lampLights || []) this.scene.remove(l);
    if (this.level) { this.world.dispose(); this.scene.remove(this.level.extra); this.level.extra.traverse(o => { o.geometry?.dispose(); }); }
    for (const m of this.markersObj || []) this.scene.remove(m);
    clearMatCache(); clearTextureCache();
    this.hud.show(false);
  }
  shake(a) { this.trauma = Math.min(1, this.trauma + a * settings.cameraShake); }

  // ---------- combat ----------
  // muzzle velocity (m/s) per weapon class and the range a weapon is zeroed at: beyond it the round drops
  ballistics(shooter) {
    const w = shooter.wstats || {};
    const v = w.v || ({ sniper: 900, lmg: 840, ak: 715, pistol: 380, rifle: 880 }[w.sound] || 800);
    const zero = w.zero || (((w.zoom || 1) >= 2.5 || w.sound === 'sniper') ? 300 : 150);
    return { v, zero };
  }
  bulletAt(b, s) {
    const p = new V().copy(b.o).addScaledVector(b.d, s);
    p.y += Math.min(0, 0.5 * 9.8 * (b.zero * s - s * s) / (b.v * b.v));
    return p;
  }
  fireBullet(shooter, origin, dir, dmg, opts = {}) {
    const ws = shooter.wstats || {}; const isP = shooter === this.player;
    if (!opts.visual) this.net?.onShot(shooter, origin, dir);
    // sound: a distant shot arrives late (speed of sound) and a wall in between muffles it
    const snd = ws.suppressed ? 'suppressed' : ws.sound || 'rifle';
    const now = this.time; shooter._lastSnd = shooter._lastSnd || 0;
    if (isP || now - shooter._lastSnd > 0.05) {
      shooter._lastSnd = now;
      const cam = this.camera.position; const dist = origin.distanceTo(cam); let occl = false;
      if (!isP && dist > 6) { if (now - (shooter._occT || -9) > 0.35) { shooter._occT = now; shooter._occ = !this.world.los(cam.x, cam.y, cam.z, origin.x, origin.y, origin.z); } occl = shooter._occ; }
      const delay = isP ? 0 : Math.min(0.6, Math.max(0, dist - 12) / 343);
      if (!isP && dist > 75 && !ws.suppressed) this.audio.play('distant', { pos: origin, vol: 0.85, ref: 40, roll: 0.7, delay, occl });
      else this.audio.play(snd, { pos: origin, vol: isP ? 0.8 : 0.75, ref: isP ? 6 : 8, delay, occl });
      if (isP && now - (this._casT || -9) > 0.16) { this._casT = now; this.audio.play('casing', { vol: 0.16, delay: 0.42 + Math.random() * 0.1, vary: 0.2 }); }
    }
    if (!opts.noFlash) { this.fx.muzzle(origin, dir, snd === 'shotgun' ? 1.6 : snd === 'lmg' || snd === 'sniper' ? 1.25 : snd === 'pistol' ? 0.7 : 1, ws.suppressed); if (!ws.suppressed) this.fx.shell(origin, dir, shooter.pos.y); } else if (!ws.suppressed) this.fx.lightFlash(origin, 4, 0.05);
    if (opts.visual) { /* another phone's shot, replayed for eyes and ears only */ }
    else if (shooter === this.player || shooter.team === 'idf') this.noise(origin, ws.suppressed ? 14 : (this.mission.night ? 85 : 70), shooter);
    else this.noise(origin, 20, shooter);
    this.inCombat = true; this.combatT = 6;
    const maxT = opts.range || 400;
    // long shots by the player become real projectiles: travel time + bullet drop, so a moving target has to be led
    if (isP && this.aimPoint) {
      const { v, zero } = this.ballistics(shooter); const aimD = origin.distanceTo(this.aimPoint);
      if (aimD > zero * 1.1 && maxT > zero) { this.bullets.push({ shooter, o: origin.clone(), d: dir.clone(), s: 0, v, zero, dmg, range: maxT, opts: { ...opts, tracerFrom: null, noTracer: true } }); return { end: origin.clone().addScaledVector(dir, aimD), victim: null }; }
    }
    return this._trace(shooter, origin, dir, dmg, opts, 0, maxT);
  }
  // one straight bullet segment: world / actors / vehicles, damage + impact, and punching through thin cover
  _trace(shooter, origin, dir, dmg, opts, depth, maxT) {
    const W = this.world; const isP = shooter === this.player;
    const hit = W.raycast(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxT, { ignoreGlass: false });
    let tBest = hit ? hit.t : maxT; let victim = null, part = null, veh = null;
    for (const a of this.actors) {
      if (a === shooter || (!a.alive && a.deadT > 1.2) || a.hidden) continue;
      if (opts.ignoreCiv && (a.team === 'civ' || a.team === 'hostage' || a.team === 'target')) continue;
      if (shooter.team === 'idf' && a.team === 'idf' && shooter !== this.player) continue; // squad doesn't hit friends
      if (shooter.team === 'enemy' && a.team === 'enemy') continue;
      const r = a.rayHit(origin, dir, tBest); if (r && r.t < tBest) { tBest = r.t; victim = a; part = r.part; }
    }
    for (const v of this.vehicles) { const r = v.rayHit(origin, dir, tBest); if (r && r.t < tBest) { tBest = r.t; victim = null; veh = v; } }
    const end = new V().copy(origin).addScaledVector(dir, tBest);
    if (!opts.noTracer && depth === 0 && Math.random() < (isP ? 0.35 : 0.5)) this.fx.tracer(opts.tracerFrom || origin.clone().addScaledVector(dir, 1.5), end);
    if (depth === 0) this.nearMiss(shooter, origin, dir, tBest, victim);
    if (victim) {
      let mult = part === 'head' ? 3.2 : part === 'legs' ? 0.7 : 1;
      if (victim.team === 'civ' || victim.team === 'hostage') mult = 1;
      if (!opts.visual) victim.damage(dmg * mult, shooter, part, dir);
      this.fx.impact(end, new V(-dir.x, 0.2, -dir.z), 'flesh', part === 'head'); this.impactSound(end, 'flesh');
      if (isP) { this.stats.hits++; if (part === 'head') { this.stats.heads++; this.audio.play('headshot', { vol: 0.55 }); } if (victim.alive) { this.hud.hitmarker(false); this.audio.play('hit', { vol: 0.4 }); } }
    } else if (veh) {
      if (shooter.team === 'enemy' && !opts.visual) veh.hp -= 0.6; this.fx.impact(end, new V(-dir.x, 0, -dir.z), 'metal'); this.impactSound(end, 'metal');
    } else if (hit) {
      const kind = surfaceOf(hit); const n = new V(hit.nx, hit.ny, hit.nz);
      this.fx.impact(end, n, kind); this.impactSound(end, kind);
      if (hit.box?.pane) breakPane(this, hit.box, end);
      if (kind !== 'metal' && Math.random() < 0.08) this.audio.play('ric', { pos: end, vol: 0.25 });
      // thin cover: the round goes through a wall / door / window with less energy
      const pen = !hit.terrain && hit.box && !hit.box.vehicle ? PENETRATION[kind] : null;
      if (pen && depth < 2) {
        const thick = (hit.tOut || 0) - hit.t;
        if (thick > 0 && thick <= pen[0] && dmg * pen[1] > 5) {
          const ex = end.clone().addScaledVector(dir, thick + 0.03); this.fx.impact(ex, dir, kind === 'glass' ? 'glass' : 'dust');
          this._trace(shooter, ex, dir, dmg * pen[1], { ...opts, noTracer: true, tracerFrom: null }, depth + 1, Math.max(1, maxT - tBest - thick));
        }
      }
    }
    return { end, victim, hit: !!(victim || veh || hit) };
  }
  // near misses: the player hears the supersonic crack + whiz and gets suppressed; enemies duck when our rounds pass close
  nearMiss(shooter, o, d, tBest, victim) {
    if (shooter.team === 'enemy' && victim !== this.player) {
      const pe = this.player.eye(); const t = new V().subVectors(pe, o).dot(d);
      if (t > 4 && t < tBest) {
        const cl = o.clone().addScaledVector(d, t); const dist = cl.distanceTo(pe);
        if (dist < 2.2) { this.audio.play('whiz', { vol: 0.7 }); this.audio.play('crack', { pos: cl, vol: 0.8, ref: 3 }); this.gfx.fx.suppress = Math.min(1, this.gfx.fx.suppress + 0.3); }
        else if (dist < 9) { this.audio.play('crack', { pos: cl, vol: 0.15 + 0.55 * (1 - dist / 9), ref: 3, vary: 0.2 }); this.gfx.fx.suppress = Math.min(1, this.gfx.fx.suppress + 0.06); }
      }
    } else if (shooter.team === 'idf') {
      for (const e of this.enemies) {
        if (!e.alive || e.hidden || e === victim) continue; const c = e.center(); const t = new V().subVectors(c, o).dot(d); if (t < 2 || t > tBest + 2) continue;
        const cl = o.clone().addScaledVector(d, t); if (cl.distanceTo(c) < 2.6) e.suppress = Math.min(1, (e.suppress || 0) + (shooter === this.player ? 0.32 : 0.2));
      }
    }
  }
  impactSound(pos, kind) {
    const cam = this.camera.position; const d = pos.distanceTo(cam); if (d > 90) return;
    const name = { flesh: 'imp_flesh', metal: 'imp_metal', stone: 'imp_stone', concrete: 'imp_stone', plaster: 'imp_stone', wood: 'imp_wood', glass: 'imp_glass', sand: 'imp_dirt', dust: 'imp_dirt' }[kind]; if (!name) return;
    this._impT = this._impT || {}; if (this.time - (this._impT[name] || -9) < 0.06) return; this._impT[name] = this.time;
    this.audio.play(name, { pos, vol: name === 'imp_metal' ? 0.42 : 0.55, ref: 5, roll: 1.1, delay: Math.min(0.5, Math.max(0, d - 10) / 343) });
    if (kind === 'metal' && Math.random() < 0.35) this.audio.play('ric', { pos, vol: 0.25, delay: 0.03 });
  }
  fireRocket(shooter, from, target) {
    const dir = new V().subVectors(target, from).normalize(); dir.x += (Math.random() - 0.5) * 0.06; dir.y += (Math.random() - 0.5) * 0.03 + 0.01; dir.normalize();
    this.spawnRocket(from, dir.multiplyScalar(55), shooter);
  }
  spawnRocket(from, vel, owner) {
    this.net?.onRocket(from, vel, owner);
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.4, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a4a2a, emissive: 0xff7a20, emissiveIntensity: 0.4 }));
    mesh.position.copy(from); this.scene.add(mesh);
    this.projectiles.push({ mesh, pos: from.clone(), vel: vel.clone(), owner, t: 0 });
    this.audio.play('explosion', { pos: from, vol: 0.4, rate: 2.2 }); this.fx.muzzle(from, vel.clone().normalize(), 2);
  }
  explode(pos, radius, dmg, src, opts = {}) {
    if (!opts.visual && !opts.projectile) this.net?.onBlast(pos, radius);
    this.town?.onNoise(pos, 60, null); this.fauna?.onNoise(pos, 60);
    this.fx.explosion(pos, radius / 6, this.world.support(pos.x, pos.z, pos.y + 0.3)); this.audio.play('explosion', { pos, vol: 1, ref: 12, roll: 0.6 });
    const d = this.player.pos.distanceTo(pos); this.shake(clamp(1.2 - d / 40, 0, 1)); if (d < 8) this.gfx.fx.flash = 0.4;
    // a close blast: ringing + muffled hearing (worse indoors) and a shock-wave blur
    if (d < 26) { this.audio.deafen(Math.pow(clamp(1 - d / 26, 0, 1), 1.2) * (this.audio.indoor > 0.4 ? 1.15 : 0.85)); this.gfx.fx.shock = Math.max(this.gfx.fx.shock || 0, clamp(1 - d / 20, 0, 1)); }
    for (const a of opts.visual ? [] : this.actors) {
      if (!a.alive || a.hidden) continue; if (opts.only && a.team !== opts.only) continue; if (opts.exclude && a.team === opts.exclude) continue; const c = a.center(); const dd = c.distanceTo(pos); if (dd > radius) continue;
      if (!this.world.los(pos.x, pos.y + 0.4, pos.z, c.x, c.y, c.z)) continue;
      if (a.team === 'idf' && src?.team === 'idf' && a !== this.player && a !== src) continue;
      const dirv = new V().subVectors(c, pos).normalize(); dirv.y = Math.max(dirv.y, 0) + 0.45; dirv.normalize(); // blast throws bodies up and away
      const fall = 1 - dd / radius; a.damage(dmg * fall * fall + 10 * fall, opts.playerGrenade && (a.team === 'civ' || a.team === 'hostage') ? 'player-grenade' : src, 'torso', dirv);
    }
    for (const v of opts.visual ? [] : this.vehicles) { const dd = v.pos.distanceTo(pos); if (dd < radius + 3) v.hp -= (1 - dd / (radius + 3)) * (opts.vehicleDmg || 40); }
    for (const b of this.world.panes || []) if (b.solid && Math.hypot((b.minX + b.maxX) / 2 - pos.x, (b.minY + b.maxY) / 2 - pos.y, (b.minZ + b.maxZ) / 2 - pos.z) < radius * 1.8) breakPane(this, b);
    this.noise(pos, 90, src); this.inCombat = true; this.combatT = 6;
  }
  spawnGrenade(type, from, vel, owner) {
    this.net?.onGrenade(type, from, vel, owner);
    const mesh = (type === 'frag' && instance('grenade1', { height: 0.11 })) || new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6).scale(1, 1.4, 1), new THREE.MeshStandardMaterial({ color: type === 'frag' ? 0x3a4a2a : type === 'smoke' ? 0x8a8a8a : 0x2a2a2a, roughness: 0.6 }));
    mesh.position.copy(from); mesh.castShadow = true; this.scene.add(mesh);
    this.grenadesLive.push({ type, pos: from.clone(), vel, fuse: type === 'smoke' ? 1.6 : type === 'flash' ? 1.6 : 2.8, mesh, owner });
  }
  throwGrenade() {
    const P = this.player; const type = P.gType; if (P.grenades[type] <= 0) { this.hud.toast('אין רימונים מסוג זה'); return; }
    P.grenades[type]--; this.audio.play('pin', { vol: 0.6 }); if (type === 'frag') this.audio.say('h_grenade');
    const f = this.camFwd.clone(); const from = P.eye().add(new V(0, 0.1, 0)).addScaledVector(f, 0.6);
    const vel = f.clone().multiplyScalar(17).add(new V(0, 4.5, 0)).add(P.st.vel.clone().multiplyScalar(0.5));
    this.spawnGrenade(type, from, vel, P);
    this.hud.grenades(P);
  }
  // an enemy lobs a frag at where it last saw the player (arc solved for the distance, a little scatter)
  enemyGrenade(owner, target) {
    const from = owner.eye().add(new V(0, 0.15, 0)); const dx = target.x - from.x, dz = target.z - from.z; const dist = Math.hypot(dx, dz);
    if (dist < 6 || dist > 30) return false;
    const dh = new V(dx / dist, 0, dz / dist); if (this.world.raycast(from.x, from.y, from.z, dh.x, 0, dh.z, 1.4)) return false;
    const th = 0.8, g = 18; const v = Math.sqrt(g * (dist + 0.4) / Math.sin(2 * th)) * (0.97 + Math.random() * 0.06);
    const vel = dh.clone().multiplyScalar(v * Math.cos(th)); vel.y = v * Math.sin(th); vel.x += (Math.random() - 0.5) * 1.2; vel.z += (Math.random() - 0.5) * 1.2;
    this.audio.play('pin', { pos: from, vol: 0.7 }); this.spawnGrenade('frag', from, vel, owner);
    this.audio.say('d_grenade', { priority: 2, force: true }); this.hud.toast('רימון!', 'warn');
    return true;
  }
  detonate(g) {
    this.scene.remove(g.mesh);
    if (g.type === 'frag') this.explode(g.pos, 7.5, 230, g.owner, { playerGrenade: g.owner === this.player, exclude: g.owner?.team === 'enemy' ? 'enemy' : undefined, visual: !!g.owner?.visual, projectile: true });
    else if (g.type === 'smoke') { this.fx.smokeGrenade(g.pos); this.audio.play('squelch', { pos: g.pos, vol: 0.8, rate: 0.4 }); }
    else if (g.type === 'flash') {
      this.fx.lightFlash(g.pos, 80, 0.3, 0xffffff, 30); this.audio.play('explosion', { pos: g.pos, vol: 0.7, rate: 1.8 });
      for (const e of this.enemies) { if (!e.alive) continue; const d = e.pos.distanceTo(g.pos); if (d < 13 && this.world.los(g.pos.x, g.pos.y + 0.3, g.pos.z, e.pos.x, e.pos.y + 1.5, e.pos.z)) { e.stunT = 4.5 * (1 - d / 16); e.alert(this.player.pos); } }
      if (this.suspect && this.suspect.pos.distanceTo(g.pos) < 12) this.suspect.stun();
      for (const c of this.civilians) if (c.pos.distanceTo(g.pos) < 20) c.scare(g.pos);
      this.town?.onNoise(g.pos, 40, null); this.fauna?.onNoise(g.pos, 40);
      const pe = this.player.eye(); const d = pe.distanceTo(g.pos); const to = new V().subVectors(g.pos, pe).normalize();
      if (d < 18 && this.world.los(g.pos.x, g.pos.y + 0.3, g.pos.z, pe.x, pe.y, pe.z)) { const facing = Math.max(0, to.dot(this.camFwd)); this.gfx.fx.blind = clamp((1 - d / 18) * (0.4 + facing * 0.9), 0, 1.3); this.audio.deafen(clamp(this.gfx.fx.blind * 0.8, 0, 0.9)); }
      this.noise(g.pos, 40, this.player);
    }
  }
  // the player's own footsteps can be heard by a guard standing close (sneaking / crouching is silent)
  footNoise(P) {
    const r = P.sprinting ? 10 : 5;
    for (const e of this.enemies) {
      if (!e.alive || e.hidden || (e.state !== 'idle' && e.state !== 'patrol')) continue;
      if (e.pos.distanceTo(P.pos) < r) e.alert(new V(P.pos.x + (Math.random() - 0.5) * 6, P.pos.y, P.pos.z + (Math.random() - 0.5) * 6));
    }
  }
  // indoors = something solid overhead and/or close walls around the camera -> reverb + muffled wind
  updateIndoor(dt) {
    this._indT = (this._indT || 0) - dt; if (this._indT > 0 || !this.audio.ready) return; this._indT = 0.3;
    const c = this.camera.position, W = this.world; const solid = (b) => b && !b.thin && !b.cover && !b.fence && !b.glass && !b.greenhouse;
    const up = W.raycast(c.x, c.y, c.z, 0.0001, 1, 0.0001, 6, { noTerrain: true }); const ovr = up && solid(up.box) ? 1 : 0;
    let side = 0; for (const [dx, dz] of [[1, 0.0001], [-1, 0.0001], [0.0001, 1], [0.0001, -1]]) { const r = W.raycast(c.x, c.y, c.z, dx, 0.0001, dz, 7, { noTerrain: true }); if (r && solid(r.box)) side++; }
    this.audio.setIndoor(clamp(ovr * 0.65 + side * 0.12 + (ovr && side >= 2 ? 0.15 : 0), 0, 1));
  }

  updateRoomLight(dt) {
    if ((this._cullT = (this._cullT || 0) - dt) <= 0) { this._cullT = 0.25; this.world.cull(this.camera.position.x, this.camera.position.z); }
    const l = this.roomLight; if (!l) return; const p = this.player.pos; let best = null, bd = 7;
    for (const q of this.level.interiors) { const d = Math.hypot(Math.max(q.x0 - p.x, 0, p.x - q.x1), Math.max(q.z0 - p.z, 0, p.z - q.z1)) + (q.tower && (p.y < q.y0 - 1 || p.y > q.y1) ? 9 : 0); if (d < bd) { bd = d; best = q; } }
    if (best) { const mx = Math.min(2, (best.x1 - best.x0) / 2), mz = Math.min(2, (best.z1 - best.z0) / 2); l.position.set(clamp(p.x, best.x0 + mx, best.x1 - mx), best.y1 - 0.55, clamp(p.z, best.z0 + mz, best.z1 - mz)); }
    l.intensity = damp(l.intensity, best ? (this.player.nvgOn ? (best.tower ? 0.45 : 1.2) : this.env?.night ? 7 : 12) * (1 - bd / 10) : 0, 6, dt);
  }

  // ---------- main update ----------
  update(dt) {
    if (!this.running || this.paused) return;
    dt = Math.min(dt, 0.05); this.time += dt; const P = this.player; const I = this.input;
    if (this.timers.length) { const due = this.timers.filter(t => t.t <= this.time); if (due.length) { this.timers = this.timers.filter(t => t.t > this.time); for (const t of due) t.fn(); } }
    this.controlPlayer(dt);
    // AI
    for (const a of this.actors) if (a !== P) a.update(dt);
    // vehicles
    const guest = this.guest;
    if (!guest) this.script.update?.(dt);
    for (const t of this.things) t.update(dt);
    this.level.update?.(dt);
    for (const v of this.vehicles) v.place();
    // grenades
    for (const g of this.grenadesLive) {
      g.fuse -= dt; g.vel.y -= 18 * dt; const step = g.vel.clone().multiplyScalar(dt); const L = step.length();
      if (L > 1e-4) { const d = step.clone().divideScalar(L); const hit = this.world.raycast(g.pos.x, g.pos.y, g.pos.z, d.x, d.y, d.z, L + 0.06);
        if (hit && hit.box?.pane) { breakPane(this, hit.box, g.pos); g.vel.multiplyScalar(0.6); g.pos.add(step); }
        else if (hit) { const n = new V(hit.nx, hit.ny, hit.nz); g.pos.set(hit.x, hit.y, hit.z).addScaledVector(n, 0.07); const vn = g.vel.dot(n); g.vel.addScaledVector(n, -1.6 * vn).multiplyScalar(0.45); if (Math.abs(vn) > 2) this.audio.play('click', { pos: g.pos, vol: 0.4, rate: 0.5 }); }
        else g.pos.add(step); }
      g.mesh.position.copy(g.pos); g.mesh.rotation.x += dt * 8;
      if (g.fuse <= 0) { this.detonate(g); g.dead = true; }
    }
    this.grenadesLive = this.grenadesLive.filter(g => !g.dead);
    // rockets
    for (const p of this.projectiles) {
      p.t += dt; p.vel.y -= 2 * dt; const step = p.vel.clone().multiplyScalar(dt); const L = step.length(); const d = step.clone().divideScalar(L);
      let hit = this.world.raycast(p.pos.x, p.pos.y, p.pos.z, d.x, d.y, d.z, L); let hitT = hit ? hit.t : L;
      for (const a of this.idfUnits()) { const r = a.rayHit(p.pos, d, hitT); if (r) { hitT = r.t; hit = true; } }
      for (const v of this.vehicles) { const r = v.rayHit(p.pos, d, hitT); if (r) { hitT = r.t; hit = true; } }
      if (hit || p.t > 6) { const at = p.pos.clone().addScaledVector(d, hitT); this.scene.remove(p.mesh); p.dead = true; this.explode(at, 5.5, 140, p.owner, { vehicleDmg: 45, visual: !!p.owner?.visual, projectile: true }); continue; }
      p.pos.add(step); p.mesh.position.copy(p.pos); p.mesh.lookAt(p.pos.clone().add(d));
      this.fx.smoke.spawn({ x: p.pos.x, y: p.pos.y, z: p.pos.z, s0: 0.3, s1: 1.4, max: 1.6, drag: 1, r: 0.8, gc: 0.78, b: 0.75, a: 0.5 });
      this.fx.add.spawn({ x: p.pos.x, y: p.pos.y, z: p.pos.z, s0: 0.4, s1: 0.1, max: 0.08, r: 1, gc: 0.6, b: 0.2, a: 1 });
    }
    this.projectiles = this.projectiles.filter(p => !p.dead);
    // long-range player bullets: real travel time + drop, stepped in <=60 m segments
    if (this.bullets.length) {
      for (const b of this.bullets) {
        const s0 = b.s; b.s += b.v * dt; const s1 = Math.min(b.s, b.range);
        let cur = s0;
        while (cur < s1 && !b.dead) {
          const nx = Math.min(cur + 60, s1); const pA = this.bulletAt(b, cur), pB = this.bulletAt(b, nx);
          const seg = new V().subVectors(pB, pA); const L = seg.length(); if (L < 1e-4) break; seg.divideScalar(L);
          const r = this._trace(b.shooter, pA, seg, b.dmg, { ...b.opts, noTracer: true }, 0, L);
          if (r.hit) { b.dead = true; break; }
          cur = nx;
        }
        if (b.s >= b.range) b.dead = true;
        if (!b.dead && Math.random() < 0.5) { const pt = this.bulletAt(b, Math.min(b.s, b.range)); this.fx.add.spawn({ x: pt.x, y: pt.y, z: pt.z, s0: 0.12, s1: 0.04, max: 0.07, r: 1, gc: 0.85, b: 0.5, a: 0.8 }); }
      }
      this.bullets = this.bullets.filter(b => !b.dead);
    }
    // ammo pickups
    if (this.ammoDrops) for (const a of this.ammoDrops) { a.t -= dt; if (a.t > 0 && a.pos.distanceTo(P.pos) < 1.6) { a.t = 0; const W = P.weapons[0]; const add = Math.round(W.s.mag * 0.7); W.reserve = Math.min(W.s.reserve * 1.5, W.reserve + add); P.weapons[1].reserve += 8; this.hud.toast(`+${add} תחמושת`); this.audio.play('mag', { vol: 0.5 }); } }
    // objective
    const o = this.obj;
    if (o && !this.failed && !this.done && !guest) {
      const f = o.fail?.(); if (f) this.fail(f, 'r_fail');
      else if (o.check(dt)) { o.onDone?.(); this.hud.toast('✔ ' + o.text, 'done'); this.nextObjective(); }
      else if (o.progress) this.hud.objective(o.text, o.progress());
    }
    if (!P.alive && !this.failed) { if (this.net) this.net.localDead(); else this.fail('נפגעת קשה. המשימה נכשלה.', 'r_fail'); }
    // combat intensity
    this.combatT -= dt; if (this.combatT <= 0) this.inCombat = false;
    this.audio.intensity = damp(this.audio.intensity, this.inCombat ? 1 : 0.15, 0.8, dt);
    this.town?.update(dt); this.fauna?.update(dt); this.pigeons?.update(dt); this.updateLamps(dt); this.updateIndoor(dt);
    if ((this.saveT += dt) >= 4) { this.saveT = 0; this.onAutosave?.(); }
    this.updateCamera(dt);
    this.updateRoomLight(dt);
    this._shT = (this._shT || 0) - dt; if (this._shT <= 0) { this._shT = 0.4; const cp = this.camera.position; for (const a of this.actors) a.h.setShadow(a === P || a.pos.distanceToSquared(cp) < 1600); }
    // manual frustum culling for skinned characters
    this._fr = this._fr || new THREE.Frustum(); this._pm = this._pm || new THREE.Matrix4(); this._sp = this._sp || new THREE.Sphere();
    this.camera.updateMatrixWorld(); this._pm.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse); this._fr.setFromProjectionMatrix(this._pm);
    for (const a of this.actors) { this._sp.center.set(a.pos.x, a.pos.y + 0.9, a.pos.z); this._sp.radius = 1.6; const near = a.pos.distanceToSquared(this.camera.position) < 150; a.h.body.visible = near || this._fr.intersectsSphere(this._sp); }
    this.fx.update(dt, this.camera.position); this.fx.blobs(this.actors, this.camera.position);
    this.audio.setListener(this.camera.position, this.camFwd); this.audio.tick(dt);
    this.hud.update(this, dt);
    this.net?.update(dt);
    I.endFrame();
  }
  updateLamps(dt) {
    this._lampT = (this._lampT || 0) - dt; if (!this.lampLights.length || this._lampT > 0) return; this._lampT = 0.4;
    const p = this.player.pos; const lamps = this.level.lamps.slice().sort((a, b) => a.distanceToSquared(p) - b.distanceToSquared(p));
    this.lampLights.forEach((l, i) => { const lp = lamps[i]; if (lp) { l.position.copy(lp); l.intensity = this.env.night ? 18 : 8; } else l.intensity = 0; });
  }
  // ---------- player-driven vehicle ----------
  enterVehicle(v) {
    if (this.mode !== 'foot' || !v || !v.alive) return;
    const P = this.player;
    this.mode = 'drive'; this.drivingVehicle = v; v.manual = true; if (v.yaw === undefined) v.yaw = v.group.rotation.y;
    for (const s of this.squad) if (!s.downed && !s.team2) s.aboard = v;
    P.h.root.visible = false; P.hidden = true; P.interact = null; P.interactT = 0;
    this.hud.toast('אתה נוהג! W/S (או ⬆/⬇ במסך) גז ובלם, הגה בג׳ויסטיק/A-D, החזק F/✋ לרדת', 'obj');
    this.audio.play('mag', { vol: 0.4 });
  }
  exitVehicle() {
    const v = this.drivingVehicle; if (!v) return;
    const P = this.player;
    const right = new V(-Math.cos(v.yaw), 0, Math.sin(v.yaw));
    const p = v.pos.clone().addScaledVector(right, (v.Wd || 2) / 2 + 1.5);
    p.y = this.world.support(p.x, p.z, v.pos.y + 3);
    P.pos.copy(p); P.yaw = v.yaw; P.camYaw = v.yaw; P.camPitch = 0;
    P.h.root.visible = true; P.hidden = false; P.interact = null; P.interactT = 0;
    v.speed = 0; this.mode = 'foot'; this.drivingVehicle = null;
    this.squad.forEach((s, i) => { if (s.aboard !== v) return; s.aboard = null; s.h.root.visible = true; const a = v.yaw + Math.PI + (i - 1) * 0.7, w = this.world.nearestWalkable(v.pos.x + Math.sin(a) * 3.6, v.pos.z + Math.cos(a) * 3.6, 4); if (w) s.pos.set(w[0], this.world.support(w[0], w[1], v.pos.y + 3), w[1]); s.path = null; });
    this.hud.toast('ירדת מהרכב', 'obj');
  }
  // sit in a vehicle somebody else drives (multiplayer)
  rideVehicle(v) {
    if (this.mode !== 'foot' || !v) return; const P = this.player; this.mode = 'ride'; this.rideV = v; P.h.root.visible = false; P.hidden = true; P.interact = null; P.interactT = 0; this.hud.toast('אתה נוסע ברכב. החזק F לירידה', 'obj');
  }
  leaveRide() {
    const v = this.rideV, P = this.player; if (!v) return; const yaw = v.group.rotation.y; const q = v.pos.clone().add(new V(-Math.cos(yaw), 0, Math.sin(yaw)).multiplyScalar(-(v.Wd || 2) / 2 - 1.3)); q.y = this.world.support(q.x, q.z, v.pos.y + 3); P.pos.copy(q); P.camYaw = P.yaw = yaw;
    P.h.root.visible = true; P.hidden = false; P.interact = null; P.interactT = 0; this.mode = 'foot'; this.rideV = null;
  }
  rideAlong(dt) {
    const P = this.player, I = this.input, v = this.rideV; if (!v || !v.alive || !P.alive) { this.leaveRide(); return; }
    P.pos.copy(v.pos); P.yaw = P.camYaw = v.group.rotation.y; P.st.vel.set(0, 0, 0); v.yaw = v.group.rotation.y; P.interact = { label: 'ירידה מהרכב', time: 0.5 };
    if (I.down('KeyF') || I.down('use')) { P.interactT += dt; if (P.interactT >= 0.5) { P.interactT = 0; this.leaveRide(); } } else P.interactT = Math.max(0, P.interactT - dt * 2);
  }
  // hand over hand up (or down) a ladder
  climbLadder(from, to, yaw) { const P = this.player; if (P.climb || !P.alive) return; P.climb = { a: from.clone(), b: to.clone(), t: 0, T: Math.max(1.6, Math.abs(to.y - from.y) / 2.1), yaw, s: 0 }; P.interact = null; P.crouch = false; }
  climbStep(dt) {
    const P = this.player, c = P.climb, lk = this.input.look(); if (!P.alive) { P.climb = null; return; } P.camYaw -= lk.dx; P.camPitch = clamp(P.camPitch - lk.dy, -1.2, 1.25);
    c.t = Math.min(1, c.t + dt / c.T); const up = c.b.y > c.a.y; const v = up ? Math.min(1, c.t / 0.88) : Math.max(0, (c.t - 0.12) / 0.88), h = up ? Math.max(0, (c.t - 0.88) / 0.12) : Math.min(1, c.t / 0.12);
    P.pos.set(lerp(c.a.x, c.b.x, h), lerp(c.a.y, c.b.y, v) + Math.sin(h * Math.PI) * 0.8, lerp(c.a.z, c.b.z, h)); P.yaw = c.yaw; P.st.vel.set(0, 0, 0); P.st.onGround = true;
    if ((c.s += dt) > 0.42) { c.s = 0; this.audio.play('step', { vol: 0.3, rate: 1.4, vary: 0.2 }); this.footNoise(P); }
    P.aimPitch = 0; P.ready = false; P.syncVisual(dt, { speed: 1.2 }); if (c.t >= 1) { P.climb = null; P._fallV = 0; }
  }
  driveVehicle(dt) {
    const P = this.player, I = this.input, v = this.drivingVehicle;
    if (!v || !v.alive) { this.mode = 'foot'; this.drivingVehicle = null; return; }
    const ax = I.axis();
    // touch has no separate gas/brake pedals, so the gas/brake prompt reuses the jump/crouch
    // buttons (the two round ones already sitting right under the exit prompt) as a direct
    // forward/reverse override, in addition to the stick — pressing them now actually moves
    // the vehicle instead of doing nothing, which is what was reported
    if (I.down('jump')) ax.y = Math.max(ax.y, 1); else if (I.down('crouch')) ax.y = Math.min(ax.y, -1);
    const sprint = I.down('ShiftLeft') || I.down('ShiftRight');
    const MAXF = sprint ? 17 : 13, MAXR = -5.5, ACC = 7.5, BRAKE = 16, DRAG = 3.5, TURN = 1.5;
    if (ax.y > 0.05) v.speed = Math.min(MAXF, v.speed + ACC * dt);
    else if (ax.y < -0.05) v.speed = v.speed > 0.25 ? Math.max(0, v.speed - BRAKE * dt) : Math.max(MAXR, v.speed - ACC * dt);
    else v.speed = v.speed > 0 ? Math.max(0, v.speed - DRAG * dt) : Math.min(0, v.speed + DRAG * dt);
    const turnFactor = clamp(Math.abs(v.speed) / 3.5, 0.15, 1);
    v.yaw = wrapAngle((v.yaw || 0) - ax.x * TURN * turnFactor * dt);
    const before = v.pos.clone();
    v.pos.x += Math.sin(v.yaw) * v.speed * dt; v.pos.z += Math.cos(v.yaw) * v.speed * dt;
    // soft guardrail: straying far off the mapped road and into the raw, rock/tree-scattered
    // mountainside is gently discouraged instead of left to fight dense roadside collision at speed
    if (!v.free && v.road && v.road.length > 1) {
      let bd = Infinity, bx = v.pos.x, bz = v.pos.z;
      for (let i = 0; i < v.road.length - 1; i++) {
        const ax2 = v.road[i][0], az2 = v.road[i][1], bx2 = v.road[i + 1][0], bz2 = v.road[i + 1][1];
        const dxr = bx2 - ax2, dzr = bz2 - az2; const L2 = dxr * dxr + dzr * dzr || 1;
        const t = clamp(((v.pos.x - ax2) * dxr + (v.pos.z - az2) * dzr) / L2, 0, 1);
        const px = ax2 + dxr * t, pz = az2 + dzr * t; const d = Math.hypot(v.pos.x - px, v.pos.z - pz);
        if (d < bd) { bd = d; bx = px; bz = pz; }
      }
      if (bd > 15) {
        const pull = clamp((bd - 15) / 20, 0, 1) * Math.min(1, dt * 1.2);
        v.pos.x += (bx - v.pos.x) * pull; v.pos.z += (bz - v.pos.z) * pull;
        v.speed = damp(v.speed, Math.min(v.speed, 5), 2.5, dt);
      }
    }
    const cr = Math.max(1.1, (v.Wd || 2.2) / 2 + 0.2);
    v.box.solid = false; const blocked = this.world.resolveXZ(v.pos, cr, Math.min(v.H || 2, 1.7), 0.5); v.box.solid = true;   // its own collision box must not hold it back
    if (blocked) {
      // blend toward the collision-corrected position instead of snapping to it instantly —
      // a hard rock/tree clip then reads as a bump, not a sudden camera jolt
      v.pos.x = lerp(before.x, v.pos.x, 0.4); v.pos.z = lerp(before.z, v.pos.z, 0.4);
      v.speed *= 0.82;
      // no camera-shake trauma here: pressing against an obstacle (e.g. holding the gas into a
      // rock) fires this every single frame, and continuous shake() calls saturate trauma to
      // its max and never let it decay — exactly a continuous "screen trembles" symptom
    }
    v.pos.y = damp(v.pos.y, this.world.h(v.pos.x, v.pos.z), 7, dt);
    v.group.position.copy(v.pos); v.group.rotation.y = v.yaw;
    v.place();
    P.pos.copy(v.pos); P.yaw = v.yaw; P.camYaw = v.yaw;
    // exit prompt reuses the standard interact UI
    P.interact = { label: 'ירידה מהרכב', time: 0.6 };
    if (I.down('KeyF') || I.down('use')) { P.interactT += dt; if (P.interactT >= 0.6) { P.interactT = 0; this.exitVehicle(); return; } }
    else P.interactT = Math.max(0, (P.interactT || 0) - dt * 2);
  }
  // ---------- player-piloted drone ----------
  launchDrone(opts = {}) {
    if (this.mode !== 'foot') return;
    const P = this.player;
    const basePos = opts.at ? opts.at.clone() : P.pos.clone();
    let obj = instance('drone', { length: 0.9 }, 0);
    if (!obj) { // procedural fallback quadcopter so the mechanic always works even without the GLB asset
      obj = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6, metalness: 0.3 })); obj.add(body);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6), new THREE.MeshStandardMaterial({ color: 0x2a2a2a })); arm.rotation.z = Math.PI / 2; arm.position.set(sx * 0.32, 0, sz * 0.32); obj.add(arm);
        const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.02, 10), new THREE.MeshStandardMaterial({ color: 0x111111, transparent: true, opacity: 0.5 })); rotor.position.set(sx * 0.32, 0.08, sz * 0.32); obj.add(rotor);
      }
    }
    obj.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const y = this.world.h(basePos.x, basePos.z) + 3.2;
    obj.position.set(basePos.x, y, basePos.z); this.scene.add(obj);
    this.mode = 'drone';
    this.drone = { obj, pos: new V(basePos.x, y, basePos.z), origin: new V(basePos.x, 0, basePos.z), yaw: P.camYaw, pitch: -0.15, vel: new V() };
    P.h.root.visible = false; P.hidden = true; P.interact = null; P.interactT = 0;
    for (const s of this.squad) if (!s.team2) { s.mode = 'hold'; s.holdPos = s.pos.clone(); }
    this.hud.toast('רחפן באוויר — WASD לתנועה, Space/Ctrl לגובה, החזק F לנחיתה', 'obj');
    this.audio.play('beep', { vol: 0.5 });
  }
  landDrone() {
    const d = this.drone; if (!d) return;
    this.scene.remove(d.obj); this.drone = null; this.mode = 'foot';
    const P = this.player; P.h.root.visible = true; P.hidden = false; P.interact = null; P.interactT = 0;
    for (const s of this.squad) if (!s.team2) s.mode = 'follow';
    this.hud.toast('נחתת עם הרחפן', 'obj');
  }
  flyDrone(dt) {
    const P = this.player, I = this.input, d = this.drone;
    if (!d) { this.mode = 'foot'; return; }
    const lk = I.look();
    d.yaw -= lk.dx * 1.0; d.pitch = clamp(d.pitch - lk.dy * 1.0, -1.25, 1.1);
    const ax = I.axis();
    const cp = Math.cos(d.yaw), sp = Math.sin(d.yaw);
    const fwd = new V(sp, 0, cp), right = new V(-cp, 0, sp);
    const boost = (I.down('ShiftLeft') || I.down('ShiftRight')) ? 1.6 : 1;
    const speed = 9 * boost;
    const dvx = (fwd.x * ax.y + right.x * ax.x) * speed, dvz = (fwd.z * ax.y + right.z * ax.x) * speed;
    let dvy = 0; if (I.down('Space') || I.down('jump')) dvy = 6; else if (I.down('KeyC') || I.down('ControlLeft') || I.down('crouch')) dvy = -6;
    d.vel.x = damp(d.vel.x, dvx, 6, dt); d.vel.z = damp(d.vel.z, dvz, 6, dt); d.vel.y = damp(d.vel.y, dvy, 6, dt);
    d.pos.addScaledVector(d.vel, dt);
    // leash: a gentle inward pull back toward flight range instead of an instant snap to the
    // boundary (the player is meant to hover right at the edge of it near the mission's target)
    const fx = d.pos.x - d.origin.x, fz = d.pos.z - d.origin.z; const dist = Math.hypot(fx, fz);
    if (dist > 75) {
      const over = dist - 75, pull = Math.min(1, over * 0.15) * Math.min(1, dt * 3);
      d.pos.x -= fx / dist * over * pull; d.pos.z -= fz / dist * over * pull;
      d.vel.x *= 0.85; d.vel.z *= 0.85;
    }
    // altitude bounds relative to terrain — floor is smoothed so passing over a roof edge or a
    // dip in the ground doesn't yank the drone's height around; no collision box against the
    // drone itself (it's small and camera-mounted — a light clip through a roof corner is far
    // less jarring than rubber-banding away from the exact rooftop the mission needs it to hover over)
    const gy = this.world.h(d.pos.x, d.pos.z);
    d._floorY = d._floorY === undefined ? gy : damp(d._floorY, gy, 3, dt);
    d.pos.y = clamp(d.pos.y, d._floorY + 2.2, d._floorY + 42);
    d.obj.position.copy(d.pos); d.obj.rotation.y = d.yaw;
    // land prompt reuses the standard interact UI
    P.interact = { label: 'נחיתת הרחפן', time: 0.6 };
    if (I.down('KeyF') || I.down('use')) { P.interactT += dt; if (P.interactT >= 0.6) { P.interactT = 0; this.landDrone(); return; } }
    else P.interactT = Math.max(0, (P.interactT || 0) - dt * 2);
  }
  controlPlayer(dt) {
    if (this.mode === 'drive') { this.driveVehicle(dt); return; }
    if (this.mode === 'drone') { this.flyDrone(dt); return; }
    const P = this.player, I = this.input; const W = P.W;
    if (this.mode === 'ride') { this.rideAlong(dt); return; }
    if (P.climb) { this.climbStep(dt); return; }
    if (!P.alive) { P.st.vel.x = damp(P.st.vel.x, 0, 5, dt); P.st.vel.z = damp(P.st.vel.z, 0, 5, dt); P.physics(dt); P.syncVisual(dt); return; }
    // look
    const mm = W.s.moveMul || 1; // weapon weight: heavy guns turn slower and accelerate slower
    const lk = I.look(); this._lk = lk; const adsMul = (P.aiming ? settings.adsSens / Math.max(1, (W.s.zoom || 1) * 0.6) : 1) * clamp(0.55 + 0.45 * mm, 0.7, 1.05);
    P.camYaw -= lk.dx * adsMul; P.camPitch = clamp(P.camPitch - lk.dy * adsMul, -1.2, 1.25);
    // scoped breathing sway (hold Shift to hold your breath ~4.5 s, then you're winded and it gets worse)
    { const zoomed = P.aiming && (W.s.zoom || 1) >= 2.5; const shift = I.down('ShiftLeft') || I.down('ShiftRight');
      if (P.breath === undefined) P.breath = 1;
      const hold = zoomed && shift && P.breath > 0 && !P.winded;
      if (hold) { P.breath = Math.max(0, P.breath - dt / 4.5); if (P.breath <= 0) P.winded = true; } else { P.breath = Math.min(1, P.breath + dt / (P.winded ? 3 : 6)); if (P.winded && P.breath > 0.4) P.winded = false; }
      let amp = zoomed ? 0.0011 * (P.crouch ? 0.55 : 1) * (I.touch ? 0.6 : 1) * (hold ? 0.12 : 1) * (P.winded ? 1.7 : 1) * Math.min(1, (W.s.zoom || 1) / 4) : 0;
      const t = this.time; const sx = (Math.sin(t * 1.1) * 0.6 + Math.sin(t * 2.7 + 1.3) * 0.4) * amp, sy = (Math.sin(t * 0.8 + 0.7) * 0.5 + Math.sin(t * 2.1) * 0.5) * amp * 1.3;
      P.camYaw += sx - (P._swY || 0); P.camPitch += sy - (P._swP || 0); P._swY = sx; P._swP = sy; this.holdingBreath = hold; this.winded = !!P.winded; }
    // recoil recovery
    const rec = P.recoilP * Math.min(1, dt * 7); P.recoilP -= rec; P.camPitch -= rec * 0.55;
    // stance
    if (settings.toggleCrouch) { if (I.hit('KeyC') || I.hit('ControlLeft') || I.hit('crouch')) P.crouch = !P.crouch; } else P.crouch = I.down('KeyC') || I.down('ControlLeft');
    const ax = I.axis(); const moving = Math.hypot(ax.x, ax.y) > 0.1;
    // aim
    let aimHeld = I.aim; if (settings.toggleAim) { if (I.aimPressed) P.aimToggle = !P.aimToggle; aimHeld = P.aimToggle; }
    P.sprinting = (I.down('ShiftLeft') || I.down('ShiftRight')) && ax.y > 0.3 && !aimHeld && !I.fire;
    if (P.sprinting && P.crouch) P.crouch = false;
    P.aiming = aimHeld && P.reloadT < 0 && !P.sprinting;
    P.adsT = damp(P.adsT, P.aiming ? 1 : 0, 1 / Math.max(0.05, W.s.adsTime) * 0.9, dt);
    // movement
    const spd = (P.sprinting ? 6.4 : P.crouch ? 2.0 : P.aiming ? 2.5 : 3.9) * (W.s.moveMul || 1);
    const fy = P.camYaw; const fx = Math.sin(fy), fz = Math.cos(fy); const rx = -Math.cos(fy), rz = Math.sin(fy);
    const vx = (fx * ax.y + rx * ax.x) * spd, vz = (fz * ax.y + rz * ax.x) * spd;
    P.desiredVel(vx, vz, dt, P.st.onGround ? 12 * (0.25 + 0.75 * mm) : 2);
    if ((I.hit('Space') || I.hit('jump')) && P.st.onGround) { P.st.vel.y = 6.2; P.st.onGround = false; }
    const wasAir = P._wasAir; if (!P.st.onGround) P._fallV = Math.max(P._fallV || 0, -P.st.vel.y);
    P.physics(dt);
    if (P.st.onGround && wasAir) { const fv = P._fallV || 0; if (fv > 3.5) { this.landDip = clamp(fv / 16, 0.04, 0.3); this.audio.play('step', { vol: 0.3 + 0.4 * clamp(fv / 14, 0, 1), rate: 0.7, vary: 0.1 }); this.shake(clamp(fv / 30, 0.02, 0.3)); } P._fallV = 0; }
    P._wasAir = !P.st.onGround;
    // after a sprint the weapon needs a moment to come up before it can fire
    if (P._wasSprint && !P.sprinting) P.readyT = 0.2 / Math.max(0.7, mm); P._wasSprint = P.sprinting; P.readyT = Math.max(0, (P.readyT || 0) - dt);
    // body yaw
    if (moving || P.aiming || I.fire || P.firingPoseT > 0) P.yaw = dampAngle(P.yaw, P.camYaw, P.aiming ? 25 : 12, dt);
    else if (Math.abs(wrapAngle(P.camYaw - P.yaw)) > 1.2) P.yaw = dampAngle(P.yaw, P.camYaw, 4, dt);
    // footsteps
    const hs = Math.hypot(P.st.vel.x, P.st.vel.z); P.stepT -= dt * hs; if (P.stepT <= 0 && P.st.onGround && hs > 0.5) { P.stepT = P.sprinting ? 2.4 : 1.9; this.audio.play('step', { vol: P.crouch ? 0.15 : 0.35, vary: 0.25 }); if (!P.crouch) this.footNoise(P); }
    P.stealthy = P.crouch && W.s.suppressed;
    // weapon switch
    if (I.hit('Digit1')) P.equip(0); if (I.hit('Digit2')) P.equip(1); if (I.mouse.wheel || I.hit('swap')) P.equip(1 - P.wIdx);
    if (I.hit('KeyQ') || I.hit('shoulder')) P.shoulder *= -1;
    if (I.hit('KeyH') || I.hit('view')) { settings.view = settings.view === 'fps' ? 'tps' : 'fps'; this.hud.toast(settings.view === 'fps' ? 'מצלמה: גוף ראשון' : 'מצלמה: גוף שלישי'); }
    if (I.hit('KeyT')) { const order = ['frag', 'flash', 'smoke']; P.gType = order[(order.indexOf(P.gType) + 1) % 3]; this.hud.grenades(P); this.audio.play('ui', { vol: 0.4 }); }
    if (I.hit('KeyG') || I.hit('grenade')) this.throwGrenade();
    if ((I.hit('KeyV') || I.hit('nvg')) && this.mission.night) { P.nvgOn = !P.nvgOn; this.gfx.setNVG(P.nvgOn); this.audio.play('click', { vol: 0.5, rate: 0.6 }); }
    if (I.hit('KeyE') || I.hit('squad')) { const hold = this.squad[0].mode === 'follow'; for (const s of this.squad) if (!s.team2 && !s.posted) { s.mode = hold ? 'hold' : 'follow'; s.holdPos = s.pos.clone(); } this.audio.say(hold ? 'h_hold' : 'h_move', { force: true }); this.hud.toast(hold ? 'פקודה: להחזיק עמדה' : 'פקודה: אחריי'); }
    // reload
    P.swapT = Math.max(0, (P.swapT || 0) - dt);
    if (I.hit('KeyR') || I.hit('reload')) P.reload();
    if (P.reloadT >= 0) { P.reloadT -= dt; if (P.reloadT < 0) { const cap = W.s.mag + (W.mag > 0 && W.s.rpm >= 250 && W.s.mag >= 8 ? 1 : 0); const need = cap - W.mag; const take = Math.min(need, W.reserve); W.mag += take; W.reserve -= take; } }
    // fire
    W.fireT -= dt; P.firingPoseT = Math.max(0, (P.firingPoseT || 0) - dt);
    const wantFire = W.s.auto ? I.fire : I.firePressed;
    if (wantFire && !P.sprinting && P.reloadT < 0 && P.swapT <= 0 && W.fireT <= 0 && (P.readyT || 0) <= 0) {
      if (W.mag > 0) {
        W.fireT = 60 / W.s.rpm; W.mag--; this.stats.shots++; P.firingPoseT = 0.6; P._fired = true;
        const aimPt = this.aimPoint; const fps = settings.view === 'fps'; const m = fps ? this.camera.position.clone().addScaledVector(this.camFwd, 0.25) : P.muzzleWorld(); const e = P.eye();
        let origin = m; if (!fps && !this.world.los(e.x, e.y, e.z, m.x, m.y, m.z)) origin = e;
        // the first-person weapon model (and its own muzzle flash) is only actually rendered when not fully
        // scoped — once scoped, fall back to the full world-space muzzle flash/shell so firing is still visible
        const vmOn = fps && !this.scoped;
        if (vmOn) this.vm.fire();
        const dir = new V().subVectors(aimPt, origin).normalize();
        const moveSpread = Math.min(1, Math.hypot(P.st.vel.x, P.st.vel.z) / 4) * 0.025;
        const base = lerp(W.s.spread, W.s.ads, P.adsT) * (P.crouch ? 0.7 : 1) + moveSpread * (1 - P.adsT * 0.6) + P.spreadKick;
        dir.x += (Math.random() - 0.5) * base * 2; dir.y += (Math.random() - 0.5) * base * 2; dir.z += (Math.random() - 0.5) * base * 2; dir.normalize();
        this.fireBullet(P, origin, dir, W.s.dmg, { range: W.s.range, noFlash: vmOn, tracerFrom: vmOn ? this.vm.muzzleWorld() : null });
        const kick = W.s.recoil * (P.crouch ? 0.75 : 1) * (P.aiming ? 0.8 : 1);
        const burst = this.time - (P._shotT ?? -9) < Math.max(0.18, 60 / W.s.rpm * 1.8) ? P._burst + 1 : 0; P._burst = burst; P._shotT = this.time;
        const climb = burst === 0 ? 1.35 : burst < 8 ? 1 : 0.8;
        P.recoilP += kick * climb; P.camPitch += kick * 0.6 * climb; P.camYaw += (Math.sin(burst * 0.55) * 0.3 + (Math.random() - 0.5) * 0.65) * kick; this.fovKick = Math.min(2.8, (this.fovKick || 0) + kick * 55); P.spreadKick = Math.min(0.03, P.spreadKick + W.s.recoil * 0.25);
        this.shake(0.04 + kick); if (W.s.rpm < 100) this.shake(0.15);
        if (W.mag === 0 && settings.autoReload) this.after(0.2, () => P.reload());
        if (W.mag === 0 && W.reserve === 0 && P.wIdx === 0) this.audio.say('h_low');
      } else if (I.firePressed) { this.audio.play('click', { vol: 0.5 }); if (W.reserve > 0) P.reload(); }
    }
    P.spreadKick = Math.max(0, P.spreadKick - dt * 0.08);
    // health regen
    P.lastHurt += dt; const diff = DIFFICULTY[this.net?.versus ? 'normal' : settings.difficulty];
    if (P.lastHurt > 4.5 && P.hp < P.maxHp) P.hp = Math.min(P.maxHp, P.hp + diff.regen * dt * 3);
    // interact
    let best = null, bd = 1e9;
    for (const it of this.interactables) { if (it.cond && !it.cond()) continue; const p = it.pos(); const d = Math.hypot(p.x - P.pos.x, p.z - P.pos.z); if (d < it.r && Math.abs(p.y - P.pos.y) < 2.5 && d - (it.prio || 0) < bd) { bd = d - (it.prio || 0); best = it; } }
    if (best !== P.interact) { P.interact = best; P.interactT = 0; }
    if (best && (I.down('KeyF') || I.down('use'))) { P.interactT += dt; P.crouch = best.crouch !== false ? true : P.crouch; if (P.interactT >= best.time) { P.interactT = 0; this.useInteract(best); P.interact = null; this.audio.play('beep', { vol: 0.5 }); } }
    else if (P.interact) P.interactT = Math.max(0, P.interactT - dt * 2);
    // pose pitch
    P.aimPitch = P.camPitch + 0.06;
    P.ready = true;
    P.syncVisual(dt);
  }
  // in multiplayer, whoever runs the world carries the action out; doors in player-against-player open for everybody
  useInteract(it) {
    const n = this.net; if (!n || it.local) { it.onDone(); return; }
    if (n.versus) { n.use(it); it.onDone(); } else if (n.isGuest) n.use(it); else it.onDone();
  }
  updateDriveCamera(dt, v) {
    const cam = this.camera;
    // rigidly locked to the vehicle's own heading (no player free-look while driving) — on a
    // winding, steep mountain road this is far more robust than letting the camera swing to
    // arbitrary angles chosen by look input: a fixed angle behind the vehicle can only ever clip
    // the same small set of nearby obstacles the vehicle itself just drove past (and already
    // didn't collide with), instead of potentially swinging out over open-air cliff drops or
    // straight into the hillside depending on where the player happened to be looking
    const yaw = v.yaw;
    const fwd = new V(Math.sin(yaw), 0, Math.cos(yaw));
    const pivot = v.pos.clone().add(new V(0, 1.5, 0));
    const desired = v.pos.clone().addScaledVector(fwd, -6.5).add(new V(0, 3, 0));
    // on a mountain incline the ground behind the vehicle can rise above the naive chase-cam
    // height — float the camera up over the slope rather than let it dip into it
    const groundAtCam = this.world.h(desired.x, desired.z);
    if (desired.y < groundAtCam + 1.2) desired.y = groundAtCam + 1.2;
    // separately, pull the camera in front of an actual solid obstacle (rock/wall/tree) it would
    // otherwise land inside. Deliberately ignores a plain terrain hit (hit.box === null) — the
    // ground-height step above already handles bare sloped terrain, and treating the rising
    // mountainside itself as a "wall" was yanking the camera in tight on every incline, which is
    // what made driving on this road look stuck/broken instead of merely clipping occasionally.
    const dir = new V().subVectors(desired, pivot); const L = dir.length(); let hit = null;
    if (L > 0.01) {
      dir.divideScalar(L);
      const h = this.world.raycast(pivot.x, pivot.y, pivot.z, dir.x, dir.y, dir.z, L + 0.3);
      if (h && h.box) { hit = h; desired.copy(pivot).addScaledVector(dir, Math.max(2.5, hit.t - 0.3)); }
    }
    const prevCamPos = this.camPos.clone();
    this.camPos.lerp(desired, hit ? 1 - Math.exp(-dt * 20) : 1 - Math.exp(-dt * 4.5));
    // hard safety net: whatever the cause, never let the chase camera itself cut/snap in one frame
    const maxStep = 60 * dt, moved = this.camPos.distanceTo(prevCamPos);
    if (moved > maxStep && moved > 1e-6) this.camPos.copy(prevCamPos).lerp(this.camPos, maxStep / moved);
    cam.position.copy(this.camPos);
    const look = v.pos.clone().add(new V(0, 1.3, 0)).addScaledVector(fwd, 5);
    cam.up.set(0, 1, 0); cam.lookAt(look);
    const fov = settings.fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.camFwd = new V(Math.sin(v.yaw), 0, Math.cos(v.yaw));
    this.aimPoint = look; this.aimTarget = null; this.scoped = false; this.fps = false;
    if (this.vm) this.gfx.vmPass && (this.gfx.vmPass.enabled = false);
    this.gfx.followShadow(v.pos);
  }
  updateDroneCamera(dt) {
    void dt; const d = this.drone, cam = this.camera;
    const cp = Math.cos(d.pitch), sp = Math.sin(d.pitch);
    const fwd = new V(Math.sin(d.yaw) * cp, sp, Math.cos(d.yaw) * cp);
    cam.position.copy(d.pos);
    cam.up.set(0, 1, 0); cam.lookAt(d.pos.clone().add(fwd));
    const fov = settings.fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.camFwd = fwd; this.aimPoint = d.pos.clone().addScaledVector(fwd, 50); this.aimTarget = null; this.scoped = false; this.fps = false;
    if (this.vm) this.gfx.vmPass && (this.gfx.vmPass.enabled = false);
    this.gfx.followShadow(d.pos);
  }
  updateCamera(dt) {
    if (this.mode === 'drive' && this.drivingVehicle) { this.updateDriveCamera(dt, this.drivingVehicle); return; }
    if (this.mode === 'ride' && this.rideV) { this.updateDriveCamera(dt, this.rideV); return; }
    if (this.mode === 'drone' && this.drone) { this.updateDroneCamera(dt); return; }
    const P = this.player; const cam = this.camera; const ads = P.adsT; const W = P.W;
    const fps = settings.view === 'fps' && P.alive;
    // every optic shows the full scope-vignette overlay once aimed in first person (not just high-zoom scopes);
    // true telescopic optics (x3/scope) keep forcing it even in third person, as before
    const scoped = ads > 0.85 && ((W.s.zoom || 1) >= 2.5 || fps);
    const pivot = new V(P.pos.x, P.pos.y + (P.crouch ? 1.1 : 1.48), P.pos.z);
    const cp = Math.cos(P.camPitch), sp = Math.sin(P.camPitch);
    const fwd = new V(Math.sin(P.camYaw) * cp, sp, Math.cos(P.camYaw) * cp);
    const right = new V(-Math.cos(P.camYaw), 0, Math.sin(P.camYaw));
    // inside a room the third-person camera comes closer to the shoulder
    const indoors = (this.level.interiors || []).some(q => P.pos.x > q.x0 - 0.3 && P.pos.x < q.x1 + 0.3 && P.pos.z > q.z0 - 0.3 && P.pos.z < q.z1 + 0.3 && P.pos.y < q.y1 - 0.5 && P.pos.y > q.y0 - 4);
    this.inT = damp(this.inT || 0, indoors ? 1 : 0, 6, dt);
    const dist = lerp(lerp(P.sprinting ? 3.4 : 3.0, 1.7, this.inT), 1.35, ads * 0.9); const side = lerp(lerp(0.78, 0.5, this.inT), 0.5, ads) * P.shoulder; const up = lerp(lerp(0.34, 0.22, this.inT), 0.2, ads);
    let desired = pivot.clone().addScaledVector(fwd, -dist).addScaledVector(right, side).add(new V(0, up, 0));
    if (scoped) desired = P.eye().addScaledVector(right, 0.02).addScaledVector(fwd, 0.25);
    else if (fps) { desired = P.eye().addScaledVector(fwd, 0.12); if (settings.headBob) { const hs = Math.hypot(P.st.vel.x, P.st.vel.z); desired.y += Math.sin(this.time * hs * 2.6) * 0.012 * Math.min(1, hs / 4); } }
    this.landDip = damp(this.landDip || 0, 0, 7, dt); desired.y -= this.landDip * ((scoped || fps) ? 1 : 0.5);
    // collision
    const dir = new V().subVectors(desired, pivot); const L = dir.length(); dir.divideScalar(L);
    const hit = this.world.raycast(pivot.x, pivot.y, pivot.z, dir.x, dir.y, dir.z, L + 0.25);
    if (hit && !scoped && !fps) desired.copy(pivot).addScaledVector(dir, Math.max(0.25, hit.t - 0.25));
    this.camPos.lerp(desired, (scoped || fps) ? 1 : 1 - Math.exp(-dt * 30));
    cam.position.copy(this.camPos);
    // shake
    this.trauma = Math.max(0, this.trauma - dt * 1.6); const sh = this.trauma * this.trauma; const t = this.time * 25;
    cam.position.x += noise2(t, 1) * sh * 0.25; cam.position.y += noise2(t, 7) * sh * 0.25;
    const look = cam.position.clone().add(fwd);
    cam.up.set(0, 1, 0); cam.lookAt(look);
    cam.rotateZ(noise2(t, 13) * sh * 0.06);
    this.fovKick = damp(this.fovKick || 0, 0, 14, dt);
    const fov = settings.fov / (1 + (Math.max(1, W.s.zoom || 1) - 1) * ads) * (P.sprinting ? 1.06 : 1) + this.fovKick * (1 - ads * 0.6) * settings.cameraShake;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    P.h.root.visible = !scoped && !fps && this.camPos.distanceTo(pivot) > 0.85; // hide body when the camera is squeezed against a wall
    this.scoped = scoped; this.fps = fps;
    this.gfx.fx.edge = scoped ? 0 : clamp(ads * 0.8 + (P.sprinting ? 0.55 : 0), 0, 1);
    if (this.vm) {
      this.gfx.vmPass && (this.gfx.vmPass.enabled = fps && !scoped);
      if (fps && !scoped) { const Wd = P.W; this.vm.setWeapon(Wd.id, P.wIdx === 0 ? P.lo : {}); this.vm.update(dt, { ads: P.aiming, adsTime: Wd.s.adsTime, sprint: P.sprinting, speed: Math.hypot(P.st.vel.x, P.st.vel.z), lookDX: this._lk?.dx || 0, lookDY: this._lk?.dy || 0, reload: P.reloadT >= 0 ? 1 - P.reloadT / Wd.s.reload : -1, crouch: P.crouch, suppressed: Wd.s.suppressed, winded: !!P.winded }); }
    }
    this.camFwd = fwd;
    // aim point: ray from camera beyond the player
    const tStart = Math.max(0, new V().subVectors(pivot, cam.position).dot(fwd));
    const o = cam.position.clone().addScaledVector(fwd, tStart + 0.3);
    const wh = this.world.raycast(o.x, o.y, o.z, fwd.x, fwd.y, fwd.z, 500);
    let tB = wh ? wh.t : 500; this.aimTarget = null;
    for (const a of this.actors) { if (a === P || !a.alive || a.hidden) continue; const r = a.rayHit(o, fwd, tB); if (r) { tB = r.t; this.aimTarget = a; } }
    this.aimPoint = o.clone().addScaledVector(fwd, tB);
    this.gfx.followShadow(P.pos);
    if (this.cineCam) this.cineCam(cam, dt); // cinematic camera hook (trailer / replays)
  }
}
