// GLB (Meshy) civilian bodies: a drop-in replacement for the procedural Humanoid used by Actor.
// Exposes the same small API (root, body, hitVolumes, update, setShadow, setNVG, setWeapon, joints, pose, dispose).
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { MODELS, has } from './models.js';
import { clamp } from './util.js';

const V = THREE.Vector3;

// per-kind data: real height (m), flags. All civilian GLBs are authored in centimetres.
export const CIV_KINDS = {
  'resident':                { h: 1.66, female: true },
  'worker':                  { h: 1.78 },
  'child':                   { h: 1.38, kid: true },
  'elderly-man':             { h: 1.72, old: true },
  'elderly-woman':           { h: 1.58, old: true, female: true },
  'elderly-woman-headscarf': { h: 1.58, old: true, female: true, scarf: true },
  'falafel-vendor':          { h: 1.76 },
  'grocer':                  { h: 1.74 },
};
export const civFile = (kind) => `characters/civilian-${kind}-v2`;
export const civReady = () => has(civFile('resident'));
export const CIV_FILES = Object.keys(CIV_KINDS).map(civFile);

// pick a body for a new civilian. Settlement missions use the neutral pool; Arab towns also get headscarves etc.
export function pickKind(rng, { theme, female, kind, role } = {}) {
  if (kind && CIV_KINDS[kind] && has(civFile(kind))) return kind;
  if (role === 'vendor') return rng.chance(0.5) ? 'falafel-vendor' : 'grocer';
  const jewish = theme === 'community';
  let pool;
  if (female === true) pool = jewish ? ['resident', 'resident', 'elderly-woman'] : ['resident', 'elderly-woman-headscarf', 'resident'];
  else if (female === false) pool = jewish ? ['worker', 'child', 'elderly-man', 'worker'] : ['worker', 'child', 'elderly-man', 'worker', 'grocer'];
  else pool = jewish ? ['resident', 'worker', 'child', 'elderly-man', 'elderly-woman'] : ['resident', 'worker', 'child', 'elderly-man', 'elderly-woman-headscarf', 'worker'];
  pool = pool.filter(k => has(civFile(k)));
  return pool.length ? rng.pick(pool) : null;
}

const CLIPS = {
  idle: (n) => n.startsWith('idle_') && n !== 'idle_14',
  walk: (n) => n.includes('casual_walk'),
  chat: (n) => n.includes('stand_and_chat'),
  wave: (n) => n.includes('wave_one'),
  flinch: (n) => n.includes('stand_dodge'),
  run: (n) => n.includes('run_fast'),
  creep: (n) => n.includes('cautious_crouch'),
  cower: (n) => n === 'idle_14',
  skip: (n) => n.includes('skip_forward'),
  shaky: (n) => n.includes('elderly_shaky'),
  carry: (n) => n.includes('carry_heavy'),
  pick: (n) => n.includes('pick_up'),
};
const scaleCache = {};

export class GlbBody {
  constructor(spec) {
    const kind = spec.kind; const info = CIV_KINDS[kind] || CIV_KINDS.resident; const gl = MODELS[civFile(kind)];
    this.kind = kind; this.info = info; this.isGlb = true; this.old = !!info.old; this.kid = !!info.kid;
    this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body);
    this.model = SkeletonUtils.clone(gl.scene); this.body.add(this.model);
    // normalise to the real height once per kind (measured on the clone, so skinning/bind pose are included)
    if (!scaleCache[kind]) {
      this.model.scale.setScalar(0.01); this.model.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(this.model, true); const hh = bb.max.y - bb.min.y;
      scaleCache[kind] = hh > 0.3 && hh < 4 ? info.h / hh * 0.01 : 0.01;
    }
    this.model.scale.setScalar(scaleCache[kind] * (spec.hVar || 1)); this.H = info.h * (spec.hVar || 1); this.k = this.H / 1.75;
    this.meshes = [];
    this.model.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; this.meshes.push(o); } });
    this.clips = {}; for (const [key, test] of Object.entries(CLIPS)) { const c = gl.animations.filter(a => test(a.name.toLowerCase())); if (c.length) this.clips[key] = c; }
    this.mixer = new THREE.AnimationMixer(this.model); this.actions = {}; this.cur = null; this.curName = '';
    this.variant = spec.seed || 0;
    this.joints = {}; this.pose = { deathDir: 1 }; this.fallT = 0; this.crouchK = 1;
    this.walkKind = this.old && this.clips.shaky ? 'shaky' : this.kid && this.clips.skip && (spec.seed % 3 === 0) ? 'skip' : 'walk';
    this.hasRun = !!this.clips.run; this.fleeSpeed = this.hasRun ? 4.6 : 2.1; this.walkSpeed = this.old ? 0.75 : 1.25;
    this.set('idle', 0); this.mixer.update(Math.random() * 3);   // desynchronise neighbours
  }
  action(name) {
    if (this.actions[name]) return this.actions[name];
    const list = this.clips[name]; if (!list) return null;
    const clip = name === 'idle' ? list[this.variant % list.length] : list[0];
    const a = this.mixer.clipAction(clip);
    if (name === 'flinch') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    return (this.actions[name] = a);
  }
  set(name, fade = 0.22) {
    if (name === this.curName) return;
    let a = this.action(name); if (!a) { name = name === 'creep' ? 'walk' : name === 'run' ? 'creep' : 'idle'; a = this.action(name) || this.action('idle'); if (!a) return; }
    if (name === this.curName) return;
    if (this.cur && this.cur !== a) this.cur.fadeOut(fade);
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (name !== 'flinch') a.setEffectiveTimeScale(1);
    this.cur = a; this.curName = name;
  }
  setShadow(on) { if (on === this.shadowOn) return; this.shadowOn = on; for (const m of this.meshes) m.castShadow = on; }
  setWeapon() { } setNVG() { }
  // dt, st: { speed, dead, deathDir, anim?, crouch, cover, sit, tied }
  update(dt, st) {
    if (st.dead) {
      this.pose.deathDir = st.deathDir || 1; this.fallT += dt; const k = Math.min(1, this.fallT / 0.5); const e = 1 - (1 - k) * (1 - k);
      this.body.rotation.x = -1.5 * e * (st.deathDir || 1); this.body.position.y = 0.1 * e;
      if (k < 1) this.mixer.update(dt * 0.3);
      return;
    }
    let want = st.anim;
    if (!want) {
      const sp = st.speed || 0;
      if (st.sit || st.tied) want = 'cower';
      else if (sp > 3.0) want = this.hasRun ? 'run' : 'creep';
      else if (sp > 0.25) want = this.walkKind;
      else if (st.crouch || st.cover) want = 'cower';
      else want = 'idle';
    }
    this.set(want);
    this.crouchK = want === 'cower' ? 0.62 : want === 'creep' ? 0.8 : 1;
    const sp = st.speed || 0;
    if (this.cur) { const base = want === 'walk' || want === 'shaky' || want === 'skip' ? 1.25 : want === 'run' ? 4.6 : want === 'creep' ? 1.0 : 0; if (base > 0 && sp > 0.1) this.cur.setEffectiveTimeScale(clamp(sp / base, 0.6, 1.75)); }
    // off-screen skinned characters don't need their bones evaluated
    if (this.body.visible !== false || this.curName === 'flinch') this.mixer.update(dt);
  }
  hitVolumes() {
    const mw = this.root.matrixWorld; const Hh = this.H * this.crouchK;
    const head = new V(0, Hh * 0.935, 0).applyMatrix4(mw); const chest = new V(0, Hh * 0.74, 0).applyMatrix4(mw); const pelvis = new V(0, Hh * 0.53, 0).applyMatrix4(mw);
    return { head, chest, pelvis, headR: 0.125 * this.k, torsoR: 0.21 * this.k };
  }
  dispose() { this.mixer.stopAllAction(); this.model.traverse(o => { if (o.isSkinnedMesh) o.skeleton?.dispose(); }); }
}
