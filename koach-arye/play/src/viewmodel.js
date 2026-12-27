// First-person view model: detailed weapon + gloved arms, rendered in its own pass (never clips into walls)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildWeapon, WEAPON_SHAPES } from './humanoid.js';
import { WEAPONS, isScoped } from './weapons.js';
import * as TX from './textures.js';
import { damp, lerp, clamp } from './util.js';
import { MODELS } from './models.js';
import { weaponHands, LOOKS } from './hands.js';
import { fighterHands } from './fighthands.js';
import { HandMesh, poseTo } from './handrig.js';
import { part } from './gunskin.js';
import { geoPreset } from './settings.js';

const V = THREE.Vector3;
// real (AI-modelled, textured) soldier hands: gloved hand + camo sleeve, one mesh each. Model-space data measured from the GLBs
// (c = point on the grip axis at the palm, end = sleeve opening centre, axis = direction hand -> sleeve opening, rad = sleeve radius)
const GH = {
  R: { name: 'hand_r', c: new V(0.0501, -0.1, -0.1756), end: new V(-0.0003, -0.158, 0.1445), axis: new V(-0.043, -0.12, 0.992).normalize(), rad: 0.115 },
  L: { name: 'hand_l', c: new V(-0.1832, 0.2155, 0.13), end: new V(0.0707, -0.1643, 0.2425), axis: new V(0.431, -0.811, 0.397).normalize(), rad: 0.115 },
};
// what is stamped on each weapon's side
const LABEL = { tar21: ['TAR-21  5.56x45'], mtar: ['MTAR  5.56x45'], ng5: ['NG-5', '5.56 NATO'], uzi: ['UZI  9x19'], uzimini: ['MINI UZI  9x19'], saiga12: ['SAIGA-12   12 GA'] };
const HS = 1.12;   // hand size relative to the rig (the guns are big on screen, hands must read as hands)
const TUNE = () => (typeof window !== 'undefined' && window.__hf) || {};
// ---- realistic soldier hand rig -------------------------------------------------------------------
// hand-local frame: origin = wrist, +Z = towards the fingertips, +Y = back of the hand, +X = thumb side (right hand);
// the left hand is the same rig mirrored (scale.x = -1). Every finger is 3 capsules with a curl joint about local X.
const FINGERS = [
  { x: 0.031, z: 0.088, L: [0.040, 0.026, 0.022], r: 0.0098 },
  { x: 0.010, z: 0.092, L: [0.044, 0.028, 0.023], r: 0.0102 },
  { x: -0.010, z: 0.090, L: [0.041, 0.026, 0.022], r: 0.0096 },
  { x: -0.029, z: 0.084, L: [0.032, 0.020, 0.019], r: 0.0086 },
];
const capZ = (r, len) => new THREE.CapsuleGeometry(r, len, 3, 8).rotateX(Math.PI / 2).translate(0, 0, len / 2);
// a sleeve: cloth that gathers in folds, tighter towards the wrist, deeper at the elbow
const limbGeo = (r0, r1, bulge, seed = 1) => {
  const N = 44, M = 26, pos = [], uv = [], col = [], idx = []; const fold = (t, a) => { const w = Math.sin(a * 2 + seed) * 0.35 + Math.sin(a * 3 + t * 9 + seed * 2) * 0.25; const big = Math.sin((t * 5.2 + w * 0.42 + seed * 0.3) * 6.283), small = Math.sin((t * 13 + Math.sin(a + seed) * 0.5 + w * 0.5) * 6.283); const amp = 0.35 + 0.65 * Math.pow(Math.abs(t * 2 - 1), 1.5); return (Math.pow(Math.abs(big), 0.7) * Math.sign(big) * 0.0021 + small * 0.0009) * amp + Math.sin(a * 2 + t * 4 + seed) * 0.0013; };
  for (let i = 0; i <= N; i++) { const t = i / N; for (let k = 0; k <= M; k++) { const a = k / M * 6.283185; const cuff = t > 0.93 ? 1 - Math.pow((t - 0.93) / 0.07, 2) * 0.1 : 1; const f = fold(t, k === M ? 0 : a); const rr = (r0 + (r1 - r0) * t + bulge * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t)) * cuff + f; pos.push(Math.cos(a) * rr, -t, Math.sin(a) * rr); uv.push(k / M * 3, t * 3.2); const sh = 0.86 + Math.max(-0.32, Math.min(0.16, f * 95)); col.push(sh, sh, sh); } }
  for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) { const a = i * (M + 1) + k, b = a + M + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  // normals for the sleeve at its real length (it is stretched to about 26 cm when worn)
  const q = g.clone(); q.scale(1, 0.26, 1); q.computeVertexNormals(); const nn = q.attributes.normal; for (let i = 0; i < nn.count; i++) { const x = nn.getX(i), y = nn.getY(i) * 0.26, z = nn.getZ(i), l = Math.hypot(x, y, z) || 1; nn.setXYZ(i, x / l, y / l, z / l); } g.setAttribute('normal', nn); return g;
};
// poses: finger curls [MCP, PIP, DIP], index finger separately (trigger finger), thumb [yaw, pitch, curl1, curl2]
const POSE = {
  grip:  { f: [1.12, 1.45, 0.95], idx: [0.28, 0.5, 0.22], th: [-0.1, 0.95, 0.75, 0.55], dy: 0.034, dz: 0.09 },   // hammer grip on a rifle pistol-grip, trigger finger along the guard
  pist:  { f: [1.22, 1.55, 1.0], idx: [0.1, 0.18, 0.08], th: [0.05, 0.75, 0.6, 0.45], dy: 0.03, dz: 0.09 },
  clamp: { f: [0.78, 1.05, 0.78], idx: [0.78, 1.05, 0.78], th: [0.12, 0.2, 0.3, 0.2], dy: 0.047, dz: 0.09 },   // C-clamp under the handguard
  pleft: { f: [1.15, 1.5, 1.0], idx: [1.15, 1.5, 1.0], th: [0.1, 0.15, 0.2, 0.1], dy: 0.03, dz: 0.09 },           // support hand wrapping a pistol grip
  mag:   { f: [0.95, 1.25, 0.85], idx: [0.95, 1.25, 0.85], th: [0.5, 0.4, 0.3, 0.2], dy: 0.034, dz: 0.09 },
};
const _mh = new THREE.Matrix4(), _p1 = new V(), _p2 = new V(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s1 = new V(), _s2 = new V(1, 1, 1);
const _m9 = new THREE.Matrix4(); const ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// what the left hand does during a reload (q 0..1): go = handguard to magazine, open = fingers, out = pulled away, mag = magazine off the gun
export function reloadTrack(q) {
  if (q < 0) return { go: 0, open: 0, out: 0, mag: 0, back: 0 };
  const go = ss(0.05, 0.2, q) * (1 - ss(0.84, 0.97, q)), out = ss(0.29, 0.42, q) * (1 - ss(0.55, 0.72, q)); const open = Math.max(ss(0, 0.05, q) * (1 - ss(0.2, 0.27, q)), ss(0.74, 0.79, q) * (1 - ss(0.93, 1, q)));
  return { go, open, out, mag: out, back: q > 0.46 && q < 0.72 ? 1 : 0 };
}
export class ViewModel {
  constructor(gfx) {
    this.gfx = gfx;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, 1, 0.01, 20);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x554433, 0.8); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.5); this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.flashLight = new THREE.PointLight(0xffb060, 0, 3, 2); this.scene.add(this.flashLight);
    // dedicated viewmodel light rig (like FPS games): key light from upper-right, soft ambient, and a tiny studio env map
    this.key = new THREE.DirectionalLight(0xfff1dc, 1.3); this.key.position.set(0.8, 1.2, 0.9); this.scene.add(this.key);
    this.amb = new THREE.AmbientLight(0xffffff, 0.35); this.scene.add(this.amb);
    try {
      const es = new THREE.Scene(); const sg = new THREE.SphereGeometry(5, 24, 12); const col = []; const pp = sg.attributes.position;
      for (let i = 0; i < pp.count; i++) { const t = pp.getY(i) / 5 * 0.5 + 0.5; col.push(0.25 + t * 0.75, 0.22 + t * 0.7, 0.18 + t * 0.62); }
      sg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      es.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      for (const [x, y, z, s2] of [[3, 3, 2, 2.5], [-3, 2, -2, 1.6], [0, 4.5, 0, 3]]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(s2, s2), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })); pl.position.set(x, y, z); pl.lookAt(0, 0, 0); es.add(pl); }
      const pm = new THREE.PMREMGenerator(gfx.renderer); this.envRT = pm.fromScene(es, 0.03); pm.dispose();
    } catch (e) { this.envRT = null; }
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.holder = new THREE.Group(); this.root.add(this.holder);
    const sleeve = TX.fabric('#5c5641', 10, 'camo'); const glove = TX.fabric('#7d7152', 14);
    this.sleeveMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: sleeve.map, normalMap: sleeve.normalMap, roughness: 0.95 });
    this.gloveMat = new THREE.MeshStandardMaterial({ map: glove.map, normalMap: glove.normalMap, color: 0xffffff, roughness: 0.85 });
    this.sleeveMatL = this.sleeveMat;
    this.cuffMat = new THREE.MeshStandardMaterial({ color: 0x3a3d27, roughness: 0.95 });
    this.rubberMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.55 });
    this.strapMat = new THREE.MeshStandardMaterial({ color: 0x6b5d3e, roughness: 0.9 });
    this.skinMat = new THREE.MeshStandardMaterial({ color: 0xcc9a76, roughness: 0.6, emissive: 0x1c0d06 });
    this.nailMat = new THREE.MeshStandardMaterial({ color: 0xe8cfba, roughness: 0.3 });
    this.arms = {};
    const foreGeo = limbGeo(0.037, 0.0285, 0.003, 1.7), upperGeo = limbGeo(0.042, 0.037, 0.003, 4.1), elbowGeo = new THREE.SphereGeometry(0.0375, 14, 10); { const n = elbowGeo.attributes.position.count; elbowGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.82), 3)); }
    for (const s of ['L', 'R']) {
      const fore = new THREE.Mesh(foreGeo, s === 'L' ? this.sleeveMatL : this.sleeveMat), upper = new THREE.Mesh(upperGeo, this.sleeveMat), elbow = new THREE.Mesh(elbowGeo, this.sleeveMat);
      const hand = this.buildHand(); hand.group.scale.set(s === 'L' ? -HS : HS, HS, HS);
      for (const m of [fore, upper, elbow]) m.frustumCulled = false;
      hand.group.traverse(o => { o.frustumCulled = false; });
      this.root.add(fore, upper, elbow, hand.group); this.arms[s] = { fore, upper, elbow, hand, group: hand.group };
    }
    // muzzle flash sprite
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.flashSprite().map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.scale.setScalar(0.18); this.flash.visible = false; this.scene.add(this.flash);
    this.st = { ads: 0, sprint: 0, swayX: 0, swayY: 0, bob: 0, kick: 0, kickR: 0, lower: 0, flashT: 0, breath: 0 };
    this.weaponId = null;
  }
  setWeapon(id, lo) {
    const key = id + JSON.stringify(lo || {}); if (key === this.weaponKey) return; this.weaponKey = key; this.weaponId = id;
    if (this.w) { this.holder.remove(this.w.group); this.w.group.traverse(o => { if (!o.userData.keepGeo) o.geometry?.dispose(); }); }
    const def = WEAPONS[id];
    this.w = buildWeapon(def.model, { optic: isScoped(id) ? 'scope' : (def.slot === 'secondary' ? 'iron' : lo?.optic), suppressor: lo?.suppressor, laser: lo?.laser, grip: lo?.grip, detail: true, fps: true, label: LABEL[id], vid: id });
    for (const s of ['L', 'R']) { const A = this.arms[s]; const hide = this.w.fullArm; A.group.visible = !this.w.bakedHands; A.fore.visible = A.upper.visible = A.elbow.visible = !hide; }
    if (this.w.glb) this.w.group.traverse(o => { if (o.isMesh && o.material) { const m = o.material.clone(); m.metalness = Math.min(m.metalness ?? 0, 0.35); m.roughness = Math.max(m.roughness ?? 1, 0.55); m.envMapIntensity = 0.35; o.material = m; } });
    this.w.group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    this.holder.add(this.w.group); this.st.lower = 1; this.fitHands();
  }
  // hands modelled for this very weapon (hands.js): the fingers are already closed on it
  fitHands() {
    for (const k of ['R', 'L']) { if (this.fit?.[k]) this.fit[k].visible = false; if (this.rig?.[k]) this.rig[k].visible = false; } if (this.spare) this.spare.visible = false; this.real = false; this.w.group.updateMatrixWorld(true);
    let FH = null; try { FH = this.w.bakedHands || this.w.fullArm ? null : fighterHands(this.w); } catch (e) { console.warn('hands', e); }
    if (FH) { // arms with a skeleton
      this.H = FH; this.real = true; if (!this.rig) { this.rig = {}; for (const k of ['R', 'L']) { this.rig[k] = new HandMesh(k, FH[k].geo, FH.mat); this.root.add(this.rig[k]); } }
      for (const k of ['R', 'L']) { const h = this.rig[k]; h.use(FH[k].arm || k, FH[k].geo, FH[k].mirror); h.bend.fill(0); h.target.fill(0); h.visible = true; }
      if (!this.w.magObj && !this.w.isPistol && this.w.type !== 'shotgun') { if (!this.spare) { const p = part('mag'); if (p) { this.spare = new THREE.Mesh(p.geo, p.mat); this.spare.frustumCulled = false; this.spare.visible = false; this.holder.add(this.spare); } } }
      if (this.w.magObj) this.magRest = this.w.magObj.position.clone(); return;
    }
    if (this.w.bakedHands || this.w.fullArm) return;
    if (!this.fit) { this.fit = {}; const m = this.handMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, normalMap: TX.fabric('#7d7152', 14).normalMap }); m.normalScale.set(0.35, 0.35); for (const k of ['R', 'L']) { const h = this.fit[k] = new THREE.Mesh(undefined, m); h.matrixAutoUpdate = false; h.frustumCulled = false; this.root.add(h); } }
    this.H = weaponHands(this.w, this.look || LOOKS.hero, geoPreset() === 'mobile' || geoPreset() === 'low' ? 0.0029 : 0.0021); for (const k of ['R', 'L']) { this.fit[k].geometry = this.H[k].geo; this.fit[k].visible = true; }
  }
  // lowest point of the handguard around the support-hand anchor, so the palm sits on the real surface of big GLB weapons
  measureFore(w) {
    w.foreBottom = null; w.foreHW = null; if (!w.fore || w.fullArm || w.bakedHands) return;
    this.holder.updateWorldMatrix(true, true); const inv = this.holder.matrixWorld.clone().invert(); const v = new V(); let y0 = 9, hw = 0;
    w.group.traverse(o => { if (o.isMesh && o.geometry?.attributes.position) { const m = inv.clone().multiply(o.matrixWorld); const a = o.geometry.attributes.position; const st = Math.max(1, Math.floor(a.count / 8000));
      for (let i = 0; i < a.count; i += st) { v.fromBufferAttribute(a, i).applyMatrix4(m);
        if (Math.abs(v.z - w.fore.z) < 0.04 && Math.abs(v.y - w.fore.y) < 0.1) { const dx = Math.abs(v.x - w.fore.x); if (dx < 0.09 && dx > hw) hw = dx; }   // half-width of the handguard
        if (Math.abs(v.z - w.fore.z) < 0.04 && Math.abs(v.x - w.fore.x) < 0.05 && v.y < y0 && v.y > w.fore.y - 0.1) y0 = v.y; } } });
    if (hw > 0) w.foreHW = hw;
    if (w.glb && y0 < 9) w.foreBottom = y0;
  }
  // a gloved hand: full-finger tactical glove (knuckle guard plate, velcro strap, rubberised fingertip pads)
  buildHand() {
    const g = new THREE.Group(); const gm = this.gloveMat, rb = this.rubberMat, sk = this.skinMat;
    const mesh = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
    mesh(new RoundedBoxGeometry(0.080, 0.030, 0.090, 3, 0.013), gm, 0, 0, 0.046);                      // palm
    const th = mesh(new THREE.SphereGeometry(0.021, 12, 8), gm, 0.027, -0.009, 0.032); th.scale.set(1, 0.78, 1.35);   // thenar pad
    const hy = mesh(new THREE.SphereGeometry(0.018, 12, 8), gm, -0.028, -0.006, 0.036); hy.scale.set(0.9, 0.8, 1.35); // hypothenar pad
    mesh(new RoundedBoxGeometry(0.062, 0.006, 0.026, 2, 0.003), rb, 0, 0.0170, 0.070);                 // hard knuckle guard
    const cuff = mesh(new THREE.CylinderGeometry(0.0385, 0.0345, 0.05, 18, 1, true).rotateX(Math.PI / 2), gm, 0, 0, -0.012); cuff.scale.set(1.0, 0.9, 1); cuff.material = gm.clone(); cuff.material.side = THREE.DoubleSide;
    const strap = mesh(new THREE.CylinderGeometry(0.0385, 0.0385, 0.014, 18, 1, true).rotateX(Math.PI / 2), this.strapMat, 0, 0, 0.002); strap.scale.set(1.0, 0.9, 1); strap.material = this.strapMat.clone(); strap.material.side = THREE.DoubleSide;
    mesh(new RoundedBoxGeometry(0.03, 0.006, 0.028, 2, 0.002), rb, 0.0, 0.0165, 0.012);    // velcro tab
    const nail = (parent, r, len) => { const n = mesh(new THREE.SphereGeometry(r * 0.62, 8, 6), this.nailMat, 0, r * 0.82, len * 0.62, parent); n.scale.set(1, 0.32, 1.55); };
    const fing = [];
    FINGERS.forEach((f, i) => {   // fingerless glove: glove over the proximal phalanx, bare skin from the middle joint on
      const j1 = new THREE.Group(); j1.position.set(f.x, 0, f.z); g.add(j1);
      mesh(capZ(f.r * 1.08, f.L[0]), gm, 0, 0, 0, j1);
      const j2 = new THREE.Group(); j2.position.z = f.L[0]; j1.add(j2); mesh(capZ(f.r * 0.94, f.L[1]), sk, 0, 0, 0, j2);
      const j3 = new THREE.Group(); j3.position.z = f.L[1]; j2.add(j3); mesh(capZ(f.r * 0.86, f.L[2]), sk, 0, 0, 0, j3); nail(j3, f.r * 0.86, f.L[2]);
      fing.push([j1, j2, j3]);
    });
    const t0 = new THREE.Group(); t0.position.set(0.034, -0.007, 0.026); t0.rotation.order = 'YXZ'; g.add(t0); mesh(capZ(0.0125, 0.040), gm, 0, 0, 0, t0);
    const t1 = new THREE.Group(); t1.position.z = 0.040; t0.add(t1); mesh(capZ(0.0108, 0.032), sk, 0, 0, 0, t1);
    const t2 = new THREE.Group(); t2.position.z = 0.032; t1.add(t2); mesh(capZ(0.0097, 0.026), sk, 0, 0, 0, t2); nail(t2, 0.0097, 0.026);
    return { group: g, fing, thumb: [t0, t1, t2], cur: new Float32Array(16), init: false };
  }
  // 16 numbers: 4 fingers x [MCP, PIP, DIP] + thumb [yaw, pitch, curl1, curl2]
  poseTarget(P, kick, out) {
    const m = [0.92, 1.0, 1.05, 1.12];
    for (let i = 0; i < 4; i++) { const src = i === 0 ? P.idx : P.f; for (let k = 0; k < 3; k++) out[i * 3 + k] = src[k] * (i === 0 ? 1 : m[i]); }
    if (P.squeeze) { out[0] += kick * 0.3; out[1] += kick * 0.4; out[2] += kick * 0.2; }
    out[12] = P.th[0]; out[13] = P.th[1]; out[14] = P.th[2]; out[15] = P.th[3];
  }
  applyPose(H, tgt, dt) {
    const c = H.cur; const k = H.init ? Math.min(1, dt * 16) : 1; H.init = true;
    for (let i = 0; i < 16; i++) c[i] += (tgt[i] - c[i]) * k;
    for (let i = 0; i < 4; i++) { const j = H.fing[i]; j[0].rotation.x = c[i * 3]; j[1].rotation.x = c[i * 3 + 1]; j[2].rotation.x = c[i * 3 + 2]; j[0].rotation.y = (i - 1.5) * -0.05; }
    H.thumb[0].rotation.set(c[13], c[12], 0); H.thumb[1].rotation.x = c[14]; H.thumb[2].rotation.x = c[15];
  }
  // where a hand sits relative to the weapon (weapon-local space): wrist point + orthonormal basis (X = Y x Z) + pose
  handFrame(side, w, pist, rk) {
    const lean = pist ? 0.3 : 0.32; const c = Math.cos(lean), s = Math.sin(lean);
    const X = new V(), Y = new V(), Z = new V(); let S = new V(), P;
    if (side === 'R') { X.set(0, c, s); Y.set(-1, 0, 0); Z.crossVectors(X, Y); S.copy(w.grip).add(new V(0, -0.012, -0.008)); P = pist ? POSE.pist : POSE.grip; if (!pist) P = { ...P, squeeze: true }; else P = { ...P, squeeze: true }; }
    else if (pist) { Y.set(1, 0, 0); Z.set(0, -s, c); X.crossVectors(Y, Z); S.copy(w.grip).add(new V(0.0, -0.022, 0.024)); P = POSE.pleft; }
    else { const T = TUNE(); const roll = T.roll ?? 0.6; const Y0 = new V(0, -1, 0); Z.set(-0.85, 0, 0.53).normalize(); const X0 = new V().crossVectors(Y0, Z); const t = -roll;
      Y.copy(Y0).multiplyScalar(Math.cos(t)).addScaledVector(X0, Math.sin(t)); X.copy(X0).multiplyScalar(Math.cos(t)).addScaledVector(Y0, -Math.sin(t));
      S.copy(w.fore); if (w.foreBottom != null) S.y = clamp(w.foreBottom + 0.03, w.fore.y - 0.07, w.fore.y + 0.02); S.x += T.ox ?? 0; P = POSE.clamp;
      if (rk > 0) { // reload: support hand lets go of the handguard and goes for the magazine
        const mg = w.mag.clone().add(new V(0, -0.05, 0)); S.lerp(mg, rk); const Y2 = new V(1, 0, 0), Z2 = new V(0, -s, c), X2 = new V().crossVectors(Y2, Z2);
        const m1 = new THREE.Matrix4().makeBasis(X, Y, Z), m2 = new THREE.Matrix4().makeBasis(X2, Y2, Z2);
        const q = new THREE.Quaternion().setFromRotationMatrix(m1).slerp(new THREE.Quaternion().setFromRotationMatrix(m2), rk); const mm = new THREE.Matrix4().makeRotationFromQuaternion(q);
        mm.extractBasis(X, Y, Z); P = rk > 0.5 ? POSE.mag : POSE.clamp; } }
    const O = S.clone().addScaledVector(Y, P.dy * HS).addScaledVector(Z, -P.dz * HS);
    return { O, X, Y, Z, P };
  }
  // both arms on their skeleton: trigger finger, grip under recoil, magazine change, a living hold while standing and walking
  moveArms(dt, s, reload, RT) {
    const S = this.st, H = this.H, w = this.w, r = this.rig, kk = Math.min(1.3, S.kick), hw = this.holder.matrixWorld; S.idle = (S.idle || 0) + dt; S.trig = damp(S.trig || 0, S.flashT > 0 ? 1 : 0, S.flashT > 0 ? 60 : 16, dt); const calm = 1 - Math.min(1, kk * 2);
    // right hand: finger rests along the guard, bends to press, all fingers tighten on a shot
    const R = r.R, tR = R.target; tR.fill(0); const off = reload >= 0 || s.sprint ? 1 : 0; tR[2] = -0.16 * off + S.trig * 0.16; tR[3] = -0.12 * off + S.trig * 0.3; tR[4] = S.trig * 0.25; const sq = kk * 0.05; for (let i = 5; i < 14; i++) tR[i] = sq + Math.sin(S.idle * 0.9 + i) * 0.006 * calm; tR[1] = S.kick * 0.03; tR[14] = 0; tR[15] = sq; R.ease(Math.min(1, dt * 40)); R.matrix.multiplyMatrices(hw, H.R.M); R.matrixWorldNeedsUpdate = true;
    // left hand
    const L = r.L, M = _mh.copy(H.L.M); const e = RT.go, swap = e > 0.5; const src = swap ? H.M : H.L; if (L.geometry !== src.geo) { L.use(src.arm || 'L', src.geo, src.mirror); L.bend.fill(0); poseTo(L, 'open', 1); L.ease(1); }
    M.decompose(_p1, _q1, _s1); H.M.M.decompose(_p2, _q2, _s2); const up = H.up; if (up) _p2.addScaledVector(up, -0.34 * RT.out); else _p2.y -= 0.34 * RT.out; _p2.z -= 0.09 * RT.out; const hop = Math.sin(Math.PI * Math.min(1, e * 1.0)) * 0.05; _p1.lerp(_p2, e); if (e > 0 && e < 1) { _p1.y -= hop; _p1.x += hop * 0.6; } M.compose(_p1, _q1.slerp(_q2, e), _s1.lerp(_s2, e));
    if (e <= 0) { M.elements[14] += kk * 0.005; M.elements[13] += Math.sin(S.breath) * 0.0006; }
    poseTo(L, RT.open > 0.02 ? 'open' : 'loose', RT.open > 0.02 ? RT.open : 0); if (RT.open <= 0.02) for (let i = 5; i < 14; i++) L.target[i] = sq * 0.8 + Math.sin(S.idle * 0.8 + i * 1.3) * 0.005 * calm; L.ease(Math.min(1, dt * 26)); L.matrix.multiplyMatrices(hw, M); L.matrixWorldNeedsUpdate = true;
    // the magazine leaves with the hand and a full one comes back
    const mo = w.magObj; if (mo && this.magRest) { mo.position.copy(this.magRest); if (RT.mag > 0) { _p2.set(0, -0.34 * RT.mag, -0.09 * RT.mag); if (mo.parent !== w.group) { _m9.copy(w.group.matrixWorld).invert().multiply(mo.parent.matrixWorld).invert(); _p2.transformDirection(_m9).multiplyScalar(0.352 * RT.mag * _m9.getMaxScaleOnAxis()); } mo.position.add(_p2); } mo.visible = RT.mag < 0.98 && (!w.isPistol || RT.mag > 0.02); }
    if (this.spare) { const on = !w.magObj && !w.isPistol && w.type !== 'shotgun' && RT.back > 0; this.spare.visible = on; if (on) { const c = H.M.M.elements; this.spare.position.set(c[12] , c[13] + 0.055 - 0.34 * RT.out, c[14] - 0.09 * RT.out); } }
  }
  // place a limb mesh (hangs along -Y from origin) from joint a to joint b
  place(mesh, a, b) { mesh.position.copy(a); const d = new V().subVectors(a, b).normalize(); mesh.quaternion.setFromUnitVectors(new V(0, 1, 0), d); }
  fire() { this.st.kick = Math.min(1.6, this.st.kick + 1); this.st.kickR = (Math.random() - 0.5); this.st.flashT = 0.045; }
  update(dt, s) {
    const S = this.st; const w = this.w; if (!w) return;
    const cam = this.gfx.camera;
    this.camera.aspect = cam.aspect; this.camera.fov = lerp(54, 44, S.ads); this.camera.updateProjectionMatrix();
    // lights follow world lighting, expressed in camera space
    const g = this.gfx; this.hemi.color.copy(g.hemi.color); this.hemi.groundColor.copy(g.hemi.groundColor); this.hemi.intensity = g.hemi.intensity * 1.1;
    this.sun.color.copy(g.sun.color); this.sun.intensity = g.sun.intensity * 0.8;
    const inv = cam.quaternion.clone().invert(); const sd = g.sunDir.clone().applyQuaternion(inv); this.sun.position.copy(sd).multiplyScalar(5);
    const worldEnv = g.scene.environment; this.scene.environment = worldEnv || this.envRT?.texture || null;
    this.scene.environmentIntensity = worldEnv ? Math.max(0.35, (g.scene.environmentIntensity || 0.5) * 0.9) : 0.45;
    const dark = g.sun.intensity < 0.6; // night: keep the gun readable but dim
    this.hemi.intensity = Math.max(dark ? 0.35 : 0.7, this.hemi.intensity); this.key.intensity = dark ? 0.45 : 1.3; this.amb.intensity = dark ? 0.18 : 0.35;
    // state blends
    S.ads = damp(S.ads, s.ads ? 1 : 0, 1 / Math.max(0.06, s.adsTime || 0.15) * 0.8, dt);
    S.sprint = damp(S.sprint, s.sprint ? 1 : 0, 9, dt);
    S.lower = Math.max(0, S.lower - dt * 3);
    S.swayX = damp(S.swayX, clamp(-s.lookDX * 6, -0.08, 0.08), 8, dt); S.swayY = damp(S.swayY, clamp(-s.lookDY * 6, -0.06, 0.06), 8, dt);
    S.bob += dt * (s.speed || 0) * (s.sprint ? 1.6 : 1.9); const bobAmp = Math.min(1, (s.speed || 0) / 4) * (1 - S.ads * 0.85);
    S.kick = damp(S.kick, 0, 14, dt);
    const reload = s.reload ?? -1; const RT = reloadTrack(reload); S.rk = damp(S.rk || 0, reload >= 0 && reload < 0.86 ? 1 : 0, 9, dt); const rk = this.real ? 0 : TUNE().rk ?? (reload >= 0 ? Math.sin(Math.min(1, reload) * Math.PI) : 0);
    if (reload >= 0) { if ((S.pq ?? -1) < 0.3 && reload >= 0.3) S.jolt = -1; if ((S.pq ?? -1) < 0.72 && reload >= 0.72) S.jolt = 1.6; if ((S.pq ?? -1) < 0.8 && reload >= 0.8) S.jolt = 1; } S.pq = reload; S.jolt = damp(S.jolt || 0, 0, 13, dt); const rk2 = this.real ? S.rk : 0;
    // hip and ADS positions (camera space; weapon +Z points into the screen)
    const isPist = w.type === 'pistol' || !!WEAPON_SHAPES[w.type]?.pistol || !!w.pistol;
    const sight = w.sight; const adsDist = w.zoom >= 2.5 ? 0.12 : w.glb ? (isPist ? 0.3 : w.near ? 0.24 : 0.34) : (w.optic === 'iron' ? 0.16 : 0.24);
    const hip = w.glb ? (isPist ? new V(0.09, -0.185, -0.55) : w.fullArm ? new V(-0.02, -0.2, -0.32) : new V(0.19, -0.2, -0.5)) : (isPist ? new V(0.1, -0.18, -0.54) : new V(0.17, -0.19, -0.44));
    // the m4fps GLB's hand-estimated sight anchor doesn't sit exactly on the reticle glass; this small
    // correction (measured empirically) re-centers the crosshair inside the sight window during ADS
    const sightCorr = w.fullArm ? new V(-0.0124, 0.019, 0) : new V(0, 0, 0);
    const adsP = new V(-0 + sight.x + sightCorr.x, -sight.y + sightCorr.y, -adsDist + sight.z); // rotated by PI around Y: (x,y,z)->(-x,y,-z)
    const p = hip.clone().lerp(adsP, S.ads);
    // fullArm viewmodels are visually large and sit close to the mobile touch controls — tone down hip/ADS
    // sway & sprint drift for them so the model never swings into the fire/reload/joystick zones
    const swayMul = w.fullArm ? 0.12 : 1;
    // once fully aimed, a fullArm sight needs to stay locked to the crosshair — hip-fire weapons keep more hand-wobble
    const adsLock = w.fullArm ? 0.97 : 0.7;
    p.x += (Math.sin(S.bob) * 0.012 * bobAmp + S.swayX * (1 - S.ads * adsLock) + S.sprint * 0.02) * swayMul;
    p.y += (-Math.abs(Math.cos(S.bob)) * 0.012 * bobAmp + S.swayY * (1 - S.ads * adsLock) - S.sprint * 0.05) * swayMul - rk * 0.1 - S.lower * 0.25 - (s.crouch ? 0.005 : 0);
    // idle breathing: the whole weapon rises and falls with the chest when standing still (stronger after sprinting, calmer when aiming)
    S.breath += dt * (1.5 + (s.winded ? 1.2 : 0)); const still = 1 - Math.min(1, (s.speed || 0) / 2.5); const bAmp = still * (1 - S.ads * 0.55) * (s.winded ? 1.8 : 1) * swayMul;
    p.y += Math.sin(S.breath * 2.0) * 0.0032 * bAmp; p.x += Math.sin(S.breath * 1.0 + 0.8) * 0.0016 * bAmp;
    p.z += S.kick * 0.035 * (S.ads ? 0.7 : 1) + S.sprint * 0.03;
    { const TN = TUNE(), pi = isPist; p.x += rk2 * (TN.rx ?? (pi ? -0.05 : w.fullArm ? 0.05 : -0.05)); p.y += rk2 * (TN.ry ?? (pi ? 0.05 : w.fullArm ? 0.05 : 0.06)) + S.jolt * 0.012; p.z -= rk2 * (TN.rz ?? 0.09) - S.jolt * 0.004; }
    this.holder.position.copy(p);
    const rotLock = w.fullArm ? (1 - S.ads * 0.97) : 1; // keep the sight picture from rotating out of view once fully aimed
    const rx = S.kick * 0.05 + (S.swayY * 0.6 * rotLock - S.sprint * 0.45) * swayMul - rk * 0.25 + S.lower * 0.6 + Math.sin(S.breath * 2.0 + 0.5) * 0.0045 * bAmp + rk2 * (TUNE().px ?? 0.32) + S.jolt * 0.05 + Math.cos(S.bob * 2) * 0.009 * bobAmp;
    const ry = Math.PI + (S.swayX * 0.8 * rotLock + S.sprint * 0.75) * swayMul + S.kickR * S.kick * 0.03 + (w.fullArm || isPist ? 0 : 0.13 * (1 - S.ads));
    const diagRoll = w.fullArm ? 0.3 * (1 - S.ads) : 0; // cinematic diagonal hip-fire tilt; straightens out when aiming
    const rz = diagRoll + S.sprint * 0.3 + rk * 0.7 + Math.sin(S.bob * 0.5) * 0.01 * bobAmp + rk2 * (TUNE().pz ?? 0.35) - S.jolt * 0.03 + Math.sin(S.bob) * 0.022 * bobAmp + S.swayX * 0.5 * (1 - S.ads);
    this.holder.rotation.set(rx, ry, rz, 'YXZ');
    this.holder.updateMatrixWorld(true);
    const toCam = (v) => v.clone().applyMatrix4(this.holder.matrixWorld);
    // hands on weapon
    const pistolShape = w.type === 'pistol' || !!WEAPON_SHAPES[w.type]?.pistol || !!w.pistol;
    this._tg = this._tg || new Float32Array(16);
    const mI = new THREE.Matrix4(); const qW = this.holder.quaternion;
    const baked = !this.real && (w.bakedHands || w.fullArm); if (this.real) this.moveArms(dt, s, reload, RT); void pistolShape; void mI; void qW;
    for (const [sd2, shoulder, eDir] of (w.isPistol ? [['R', new V(0.27, -0.55, 0.12), new V(0.7, -0.75, 0.55)], ['L', new V(-0.27, -0.55, 0.12), new V(-0.8, -0.7, 0.45)]] : [['R', new V(0.27, -0.55, 0.12), new V(0.55, -0.8, 0.5)], ['L', new V(-0.27, -0.55, 0.12), new V(-0.75, -0.75, 0.35)]])) {
      const A = this.arms[sd2]; A.group.visible = false; if (this.real) { A.fore.visible = A.upper.visible = A.elbow.visible = false; continue; } if (baked) continue; const F = this.fit[sd2]; const M = _mh.copy(this.H[sd2].M);
      const kk = Math.min(1.2, S.kick) * (1 - S.ads * 0.5);   // every shot pushes the support hand a little and works the wrist
      if (sd2 === 'L') {
        if (reload >= 0) { // off the handguard, onto the magazine, away with the empty one, back with a full one
          const q = Math.min(1, reload), k = q < 0.16 ? q / 0.16 : q > 0.84 ? (1 - q) / 0.16 : 1, e = k * k * (3 - 2 * k), out = clamp(Math.min((q - 0.24) / 0.16, (0.68 - q) / 0.16), 0, 1);
          M.decompose(_p1, _q1, _s1); this.H.M.M.decompose(_p2, _q2, _s2); _p2.x += 0.03 * out; _p2.y -= 0.3 * out; _p2.z -= 0.08 * out; M.compose(_p1.lerp(_p2, e), _q1.slerp(_q2, e), _s1.lerp(_s2, e));
          const g = e > 0.55 ? this.H.M.geo : this.H.L.geo; if (F.geometry !== g) F.geometry = g;
        } else if (F.geometry !== this.H.L.geo) F.geometry = this.H.L.geo;
        M.elements[14] += kk * 0.006;
      }
      F.matrix.multiplyMatrices(this.holder.matrixWorld, M); F.matrixWorldNeedsUpdate = true;
      const wrist = new V().setFromMatrixPosition(F.matrix), back = new V().setFromMatrixColumn(F.matrix, 2).normalize().negate();
      A.fore.visible = A.upper.visible = A.elbow.visible = true;
      const dirE = new V().subVectors(shoulder, wrist).normalize().lerp(eDir.clone().normalize(), 0.7).normalize().lerp(back, 0.22).normalize();
      wrist.addScaledVector(back, 0.012).addScaledVector(dirE, 0.006); const elbow = wrist.clone().addScaledVector(dirE, 0.26);
      this.place(A.fore, elbow, wrist); A.fore.scale.set(1.17, elbow.distanceTo(wrist), 1.17); this.place(A.upper, shoulder, elbow); A.upper.scale.set(1.1, shoulder.distanceTo(elbow), 1.1); A.elbow.position.copy(elbow); A.elbow.scale.setScalar(1.15);
    }
    // muzzle flash
    S.flashT -= dt;
    if (S.flashT > 0 && !s.suppressed) { this.flash.visible = true; this.flash.position.copy(toCam(w.muzzle.clone().add(new V(0, 0, 0.05)))); this.flash.material.rotation = Math.random() * 6.28; this.flash.scale.setScalar(0.12 + Math.random() * 0.1); this.flashLight.position.copy(this.flash.position); this.flashLight.intensity = 3; }
    else { this.flash.visible = false; this.flashLight.intensity = 0; }
    this.muzzleCam = toCam(w.muzzle);
  }
  // muzzle position in world space (for tracers)
  muzzleWorld() { if (!this.muzzleCam) return null; return this.muzzleCam.clone().applyMatrix4(this.gfx.camera.matrixWorld); }
}
