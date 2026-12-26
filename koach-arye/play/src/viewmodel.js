// First-person view model: detailed weapon + gloved arms, rendered in its own pass (never clips into walls)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildWeapon, WEAPON_SHAPES } from './humanoid.js';
import { WEAPONS, isScoped } from './weapons.js';
import * as TX from './textures.js';
import { damp, lerp, clamp } from './util.js';
import { MODELS } from './models.js';

const V = THREE.Vector3;
// real (AI-modelled, textured) soldier hands: gloved hand + camo sleeve, one mesh each. Model-space data measured from the GLBs
// (c = point on the grip axis at the palm, end = sleeve opening centre, axis = direction hand -> sleeve opening, rad = sleeve radius)
const GH = {
  R: { name: 'hand_r', c: new V(0.0501, -0.1, -0.1756), end: new V(-0.0003, -0.158, 0.1445), axis: new V(-0.043, -0.12, 0.992).normalize(), rad: 0.115 },
  L: { name: 'hand_l', c: new V(-0.1832, 0.2155, 0.13), end: new V(0.0707, -0.1643, 0.2425), axis: new V(0.431, -0.811, 0.397).normalize(), rad: 0.115 },
};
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
const limbGeo = (r0, r1, bulge) => { const pts = []; for (let i = 10; i >= 0; i--) { const t = i / 10; pts.push(new THREE.Vector2(r0 + (r1 - r0) * t + bulge * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t), -t)); } const g = new THREE.LatheGeometry(pts, 18); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 1.4); return g; };
// poses: finger curls [MCP, PIP, DIP], index finger separately (trigger finger), thumb [yaw, pitch, curl1, curl2]
const POSE = {
  grip:  { f: [1.12, 1.45, 0.95], idx: [0.28, 0.5, 0.22], th: [-0.1, 0.95, 0.75, 0.55], dy: 0.034, dz: 0.09 },   // hammer grip on a rifle pistol-grip, trigger finger along the guard
  pist:  { f: [1.22, 1.55, 1.0], idx: [0.1, 0.18, 0.08], th: [0.05, 0.75, 0.6, 0.45], dy: 0.03, dz: 0.09 },
  clamp: { f: [0.78, 1.05, 0.78], idx: [0.78, 1.05, 0.78], th: [0.12, 0.2, 0.3, 0.2], dy: 0.047, dz: 0.09 },   // C-clamp under the handguard
  pleft: { f: [1.15, 1.5, 1.0], idx: [1.15, 1.5, 1.0], th: [0.1, 0.15, 0.2, 0.1], dy: 0.03, dz: 0.09 },           // support hand wrapping a pistol grip
  mag:   { f: [0.95, 1.25, 0.85], idx: [0.95, 1.25, 0.85], th: [0.5, 0.4, 0.3, 0.2], dy: 0.034, dz: 0.09 },
};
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
    const sleeve = TX.fabric('#4b5132', 10, 'woodland'); const glove = TX.fabric('#7d7152', 14);
    this.sleeveMat = new THREE.MeshStandardMaterial({ map: sleeve.map, normalMap: sleeve.normalMap, roughness: 0.95 });
    this.gloveMat = new THREE.MeshStandardMaterial({ map: glove.map, normalMap: glove.normalMap, color: 0xffffff, roughness: 0.85 });
    const sleeveL = TX.fabric('#8a8260', 10, 'woodland');
    this.sleeveMatL = new THREE.MeshStandardMaterial({ map: sleeveL.map, normalMap: sleeveL.normalMap, roughness: 0.95 });   // tan multicam to continue the left GLB sleeve
    this.cuffMat = new THREE.MeshStandardMaterial({ color: 0x3a3d27, roughness: 0.95 });
    this.rubberMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.55 });
    this.strapMat = new THREE.MeshStandardMaterial({ color: 0x6b5d3e, roughness: 0.9 });
    this.skinMat = new THREE.MeshStandardMaterial({ color: 0xcc9a76, roughness: 0.6, emissive: 0x1c0d06 });
    this.nailMat = new THREE.MeshStandardMaterial({ color: 0xe8cfba, roughness: 0.3 });
    this.arms = {};
    const foreGeo = limbGeo(0.037, 0.0285, 0.003), upperGeo = limbGeo(0.042, 0.037, 0.003), elbowGeo = new THREE.SphereGeometry(0.0375, 14, 10);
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
    if (this.w) { this.holder.remove(this.w.group); this.w.group.traverse(o => o.geometry?.dispose()); }
    const def = WEAPONS[id];
    this.w = buildWeapon(def.model, { optic: isScoped(id) ? 'scope' : (def.slot === 'secondary' ? 'iron' : lo?.optic), suppressor: lo?.suppressor, laser: lo?.laser, grip: lo?.grip, detail: true, fps: true });
    for (const s of ['L', 'R']) { const A = this.arms[s]; const hide = this.w.fullArm; A.group.visible = !this.w.bakedHands; A.fore.visible = A.upper.visible = A.elbow.visible = !hide; }
    if (this.w.glb) this.w.group.traverse(o => { if (o.isMesh && o.material) { const m = o.material.clone(); m.metalness = Math.min(m.metalness ?? 0, 0.35); m.roughness = Math.max(m.roughness ?? 1, 0.55); m.envMapIntensity = 0.35; o.material = m; } });
    this.w.group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    this.holder.add(this.w.group); this.st.lower = 1; this.measureFore(this.w); this.ensureGlbHands();
  }
  // builds the three hand pivots (right, left, mirrored-right for the pistol support hand) once the GLBs are loaded
  ensureGlbHands() {
    if (this.glbHands !== undefined) return;
    if (!('hand_r' in MODELS) || !('hand_l' in MODELS)) return;       // not requested yet: try again on the next weapon
    if (!MODELS.hand_r || !MODELS.hand_l) { this.glbHands = null; return; }   // missing files: keep the procedural hands
    const mk = (name) => { const grp = new THREE.Group(); const inner = MODELS[name].scene.clone(true); grp.add(inner); grp.matrixAutoUpdate = false; grp.visible = false;
      // the sleeve was trimmed right behind the wrist: close its opening with a disc so you never look into the hollow cuff
      const G = name === 'hand_r' ? GH.R : GH.L; const capMat = (name === 'hand_r' ? this.sleeveMat : this.sleeveMatL).clone(); capMat.side = THREE.DoubleSide;
      const cap = new THREE.Mesh(new THREE.CircleGeometry(G.rad * 1.08, 20), capMat); cap.position.copy(G.end).addScaledVector(G.axis, -0.015); cap.quaternion.setFromUnitVectors(new V(0, 0, 1), G.axis); cap.frustumCulled = false; inner.add(cap);
      inner.traverse(o => { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; if (o.isMesh && o.material) { const m = o.material.clone(); m.metalness = Math.min(m.metalness ?? 0, 0.05); m.roughness = Math.max(m.roughness ?? 1, 0.72); m.envMapIntensity = 0.45; o.material = m; } });
      this.root.add(grp); return grp; };
    this.glbHands = { R: mk('hand_r'), L: mk('hand_l'), Lm: mk('hand_r') };
  }
  // weapon-local matrix that puts the GLB hand's grip point c on `anchor`, rotated by q, scaled by s (mirror = left-handed copy)
  gmat(G, anchor, q, s, mirror) {
    const m = new THREE.Matrix4().makeTranslation(anchor.x, anchor.y, anchor.z);
    m.multiply(new THREE.Matrix4().makeRotationFromQuaternion(q));
    m.multiply(new THREE.Matrix4().makeScale(mirror ? -s : s, s, s));
    return m.multiply(new THREE.Matrix4().makeTranslation(-G.c.x, -G.c.y, -G.c.z));
  }
  // where the real hands sit on this weapon (weapon-local). model +Y = grip axis, -Z = fingertips, +X = back of the right hand
  glbFrames(w, pist, rk) {
    const T = TUNE(); const out = {}; const lean = T.lean ?? (pist ? 0.3 : 0.32);
    const qy = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), Math.PI);
    const yaw = T.ryaw ?? (pist ? 0.25 : 0.4);   // the forearm swings out to the right (elbow out) instead of coming straight at the camera and hiding the hand
    const kk = T.kk ?? Math.min(1.2, this.st.kick) * (1 - this.st.ads * 0.5);   // recoil: the wrist flexes and the support hand slides a little on every shot
    const qX = new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), lean + kk * (T.kkr ?? 0.09));
    const qR = qX.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), Math.PI + yaw));
    const qLm = qX.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), Math.PI - (T.lyaw ?? yaw)));
    const sR = T.sR ?? (pist ? 0.34 : 0.44);
    out.R = { M: this.gmat(GH.R, w.grip.clone().add(new V(T.rox ?? 0, (T.roy ?? -0.01) + kk * 0.004, (T.roz ?? 0) - kk * 0.006)), qR, sR, false), G: GH.R, pivot: 'R' };
    if (pist) {
      // one-handed pistol hold (like most mobile shooters): the support hand only appears to feed the magazine on reload
      if (rk > 0.04) {
        const qL = new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), T.lphi ?? 1.17).multiply(qy);
        const q2 = new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), Math.PI / 2 * 0.95).multiply(qL);
        const end = w.grip.clone().add(new V(-0.012, -0.075, 0.012)); const start = end.clone().add(new V(0.14, -0.2, -0.08));
        out.L = { M: this.gmat(GH.L, start.lerp(end, Math.min(1, rk * 1.4)), q2, 0.4, false), G: GH.L, pivot: 'L', s: 0.4 };
      } else out.L = null;
    } else {
      const qL = new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), T.lphi ?? 1.17).multiply(qy);
      const sL = T.sL ?? clamp((w.foreHW || 0.04) / 0.074, 0.42, 0.58);
      const an = w.fore.clone(); if (w.foreBottom != null) an.y = clamp(w.foreBottom + 0.074 * sL, w.fore.y - 0.06, w.fore.y + 0.02);
      an.x += T.lox ?? 0; an.y += (T.loy ?? 0) + kk * 0.004; an.z += (T.loz ?? 0) + kk * 0.01;
      let q = qL, a = an;
      if (rk > 0) { a = an.clone().lerp(w.mag.clone().add(new V(0, -0.04, 0)), rk); const q2 = new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), Math.PI / 2 * 0.95).multiply(qL); q = qL.clone().slerp(q2, rk); }
      out.L = { M: this.gmat(GH.L, a, q, sL, false), G: GH.L, pivot: 'L', s: sL };
    }
    out.R.s = sR;
    return out;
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
    const reload = s.reload ?? -1; const rk = TUNE().rk ?? (reload >= 0 ? Math.sin(Math.min(1, reload) * Math.PI) : 0);
    // hip and ADS positions (camera space; weapon +Z points into the screen)
    const isPist = w.type === 'pistol' || !!WEAPON_SHAPES[w.type]?.pistol || !!w.pistol;
    const sight = w.sight; const adsDist = w.zoom >= 2.5 ? 0.12 : w.glb ? (isPist ? 0.3 : w.fullArm ? 0.135 : 0.34) : (w.optic === 'iron' ? 0.16 : 0.24);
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
    this.holder.position.copy(p);
    const rotLock = w.fullArm ? (1 - S.ads * 0.97) : 1; // keep the sight picture from rotating out of view once fully aimed
    const rx = S.kick * 0.05 + (S.swayY * 0.6 * rotLock - S.sprint * 0.45) * swayMul - rk * 0.25 + S.lower * 0.6 + Math.sin(S.breath * 2.0 + 0.5) * 0.0045 * bAmp;
    const ry = Math.PI + (S.swayX * 0.8 * rotLock + S.sprint * 0.75) * swayMul + S.kickR * S.kick * 0.03 + (w.fullArm || isPist ? 0 : 0.13 * (1 - S.ads));
    const diagRoll = w.fullArm ? 0.3 * (1 - S.ads) : 0; // cinematic diagonal hip-fire tilt; straightens out when aiming
    const rz = diagRoll + S.sprint * 0.3 + rk * 0.7 + Math.sin(S.bob * 0.5) * 0.01 * bobAmp;
    this.holder.rotation.set(rx, ry, rz, 'YXZ');
    this.holder.updateMatrixWorld(true);
    const toCam = (v) => v.clone().applyMatrix4(this.holder.matrixWorld);
    // hands on weapon
    const pistolShape = w.type === 'pistol' || !!WEAPON_SHAPES[w.type]?.pistol || !!w.pistol;
    this._tg = this._tg || new Float32Array(16);
    const mI = new THREE.Matrix4(); const qW = this.holder.quaternion;
    const useG = !!this.glbHands && !w.bakedHands && !w.fullArm && !TUNE().noglb;
    if (this.glbHands) for (const k of ['R', 'L', 'Lm']) this.glbHands[k].visible = false;
    const GF = useG ? this.glbFrames(w, pistolShape, rk) : null;
    for (const [sd2, shoulder, eDir] of (pistolShape ? [['R', new V(0.27, -0.55, 0.12), new V(0.85, -0.6, 0.18)], ['L', new V(-0.27, -0.55, 0.12), new V(-0.85, -0.6, 0.2)]] : [['R', new V(0.27, -0.55, 0.12), new V(0.8, -0.55, 0.4)], ['L', new V(-0.27, -0.55, 0.12), new V(-0.85, -0.5, 0.3)]])) {
      const A = this.arms[sd2]; if (w.bakedHands) continue;
      let wrist, axC = null, fk = HS;
      if (useG) {
        // real hand mesh: the sleeve of the GLB ends at its opening, the procedural forearm continues from there
        const e = GF[sd2];
        if (!e) { A.group.visible = false; A.fore.visible = A.upper.visible = A.elbow.visible = false; continue; }
        A.fore.visible = A.upper.visible = A.elbow.visible = true;
        const pv = this.glbHands[e.pivot]; pv.matrix.multiplyMatrices(this.holder.matrixWorld, e.M); pv.matrixWorldNeedsUpdate = true; pv.visible = true; A.group.visible = false;
        axC = e.G.axis.clone().transformDirection(pv.matrix);
        wrist = e.G.end.clone().applyMatrix4(pv.matrix).addScaledVector(axC, -0.035);
        fk = e.G.rad * e.s * 1.05 / 0.037;
      } else {
        const F = this.handFrame(sd2, w, pistolShape, sd2 === 'L' ? rk : 0);
        mI.makeBasis(F.X, F.Y, F.Z); const qLoc = new THREE.Quaternion().setFromRotationMatrix(mI);
        A.group.position.copy(F.O).applyMatrix4(this.holder.matrixWorld); A.group.quaternion.copy(qW).multiply(qLoc);
        this.poseTarget(F.P, S.kick > 0.05 ? Math.min(1, S.kick) : 0, this._tg); this.applyPose(A.hand, this._tg, dt);
        wrist = A.group.position.clone(); const zH = new V(0, 0, 1).applyQuaternion(A.group.quaternion); wrist.addScaledVector(zH, -0.004);
      }
      // forearm hangs from the wrist down-and-back to the elbow, the upper arm runs on to the (off-screen) shoulder
      const dirE = new V().subVectors(shoulder, wrist).normalize().lerp(eDir.clone().normalize(), 0.78).normalize();
      if (axC) { dirE.lerp(axC, TUNE().axb ?? 0.1); dirE.y -= 0.25; dirE.normalize(); }   // leave the screen quickly: sleeves must never cover the weapon
      const elbow = wrist.clone().addScaledVector(dirE, 0.27);
      this.place(A.fore, elbow, wrist); A.fore.scale.set(fk, elbow.distanceTo(wrist), fk);
      this.place(A.upper, shoulder, elbow); A.upper.scale.set(1, shoulder.distanceTo(elbow), 1); A.elbow.position.copy(elbow);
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
