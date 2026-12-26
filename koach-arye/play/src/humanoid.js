// Procedural humanoids (soldiers, enemies, civilians) with IK-driven animation + procedural weapon models
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { clamp, lerp, damp, RNG } from './util.js';
import { rigHumanoid } from './rig.js';
import { MODELS } from './models.js';

// weapons from the user's GLB models. Points are in the model's own (exported) space; muzzle points to -x.
// len = real length in metres. wristR/wristL (fps variant) = where the sleeves meet the modelled gloves.
const GLB_WEAPONS = {
  m4:     { model: 'rifle2', len: 0.84, grip: [0.37, -0.08, 0], fore: [-0.4, -0.12, 0], muzzle: [-0.95, 0.183, 0], mag: [-0.02, -0.2, 0], stock: [0.95, 0.15, 0], sight: [0.15, 0.32, 0] },
  m4fps:  { model: 'viewm4', len: 0.84, grip: [0.1, -0.1, -0.05], fore: [-0.3, 0.05, -0.05], muzzle: [-0.55, 0.19, -0.1], mag: [0.1, -0.2, -0.05], stock: [0.4, -0.1, -0.05], sight: [0.05, 0.28, -0.05], wristR: [0.3, -0.25, 0.1], wristL: [-0.2, -0.25, -0.2], hands: true, fullArm: true },
  pistol: { model: 'glock', len: 0.187, grip: [0.6, 0.15, 0], fore: [0.6, 0.0, 0], muzzle: [-0.95, 0.517, 0], mag: [0.62, -0.5, 0], stock: [0.95, 0.6, 0], sight: [0.72, 0.68, 0] },
  // --- armory expansion: user-supplied 3D weapons (anchors measured on the baked models; fb = procedural fallback shape) ---
  neonflux: { model: 'wp_neonflux', len: 0.66, grip: [0.43, -0.14, 0], fore: [-0.35, -0.08, 0], muzzle: [-0.95, 0.25, 0], mag: [-0.09, -0.3, 0], stock: [0.92, 0.12, 0], sight: [0.05, 0.5, 0], fb: 'smg', keep: true },
  g3: { model: 'wp_g3', len: 1.0, grip: [0.28, -0.11, 0], fore: [-0.5, 0.11, 0], muzzle: [-0.95, 0.115, 0], mag: [-0.03, -0.12, 0], stock: [0.93, 0.02, 0], sight: [0.3, 0.2, 0], fb: 'm4', keep: true },
  crimsonskull: { model: 'wp_crimsonskull', len: 0.88, grip: [0.38, -0.19, 0], fore: [-0.45, 0, 0], muzzle: [-0.945, 0.14, 0], mag: [-0.08, -0.3, 0], stock: [0.92, 0.02, 0], sight: [-0.06, 0.33, 0], fb: 'm4', keep: true },
  awm: { model: 'wp_awm', len: 1.2, grip: [0.27, -0.07, 0], fore: [-0.3, -0.03, 0], muzzle: [-0.95, 0.05, 0], mag: [-0.03, -0.1, 0], stock: [0.94, -0.05, 0], sight: [0.29, 0.167, 0], fb: 'sniper', zoom: 6, optic: 'scope', keep: true },
  ak12: { model: 'wp_ak12', len: 0.9, grip: [0.385, -0.08, 0], fore: [-0.4, 0.1, 0], muzzle: [-0.95, 0.15, 0], mag: [0, -0.17, 0], stock: [0.93, 0.06, 0], sight: [0.33, 0.3, 0], fb: 'ak', keep: true },
  hazard: { model: 'wp_hazard', len: 0.84, grip: [0.3, -0.15, 0], fore: [-0.5, 0.14, 0], muzzle: [-0.95, 0.17, 0], mag: [-0.14, -0.2, 0], stock: [0.92, 0.05, 0], sight: [0.35, 0.27, 0], fb: 'm4', keep: true },
  ionstorm: { model: 'wp_ionstorm', len: 0.78, grip: [0.36, -0.08, 0], fore: [-0.48, 0.07, 0], muzzle: [-0.95, 0.12, 0], mag: [0, -0.2, 0], stock: [0.93, 0, 0], sight: [0.24, 0.3, 0], fb: 'x95', keep: true },
  crimsonpulse: { model: 'wp_crimsonpulse', len: 0.8, grip: [0.15, -0.14, 0], fore: [-0.36, -0.12, 0], muzzle: [-0.95, 0.14, 0], mag: [0.35, -0.3, 0], stock: [0.93, 0.03, 0], sight: [0, 0.39, 0], fb: 'x95', keep: true },
  glock19: { model: 'wp_glock19', len: 0.19, grip: [0.58, -0.02, 0], fore: [0.58, 0, 0], muzzle: [-0.95, 0.55, 0], mag: [0.65, -0.55, 0], stock: [0.8, 0.5, 0], sight: [0.67, 0.72, 0], fb: 'pistol', pistol: true, keep: true },
  colt: { model: 'wp_colt', len: 0.86, grip: [0.47, -0.15, 0], fore: [-0.4, -0.04, 0], muzzle: [-0.95, 0.11, 0], mag: [0.12, -0.3, 0], stock: [0.93, 0, 0], sight: [0.28, 0.43, 0], fb: 'm4', keep: true },
  ultratech: { model: 'wp_ultratech', len: 0.86, grip: [0.36, -0.15, 0], fore: [-0.45, -0.02, 0], muzzle: [-0.95, 0.06, 0], mag: [0.05, -0.22, 0], stock: [0.93, 0, 0], sight: [0.25, 0.28, 0], fb: 'm4', keep: true },
  goth: { model: 'wp_goth', len: 0.85, grip: [0.31, -0.18, 0], fore: [-0.52, 0.06, 0], muzzle: [-0.93, 0.11, 0], mag: [-0.12, -0.19, 0], stock: [0.92, 0.03, 0], sight: [0.33, 0.28, 0], fb: 'm4', keep: true },
};
// GLB files a weapon type needs (so the game can load just the equipped ones)
export const glbFileOf = (type) => GLB_WEAPONS[type]?.model || null;
function glbWeapon(type, att) {
  const def = GLB_WEAPONS[att.fps && GLB_WEAPONS[type + 'fps'] ? type + 'fps' : type]; if (!def || !MODELS[def.model]) return null;
  const sc = MODELS[def.model].scene; const k = def.len / 1.9;
  // straighten: rotate the model (about the grip) so muzzle-minus-grip points to model -x, same convention every weapon is authored to.
  // a no-op for models already authored that way; corrects ones exported at a dramatic/angled reference pose (e.g. image-to-3D viewmodels).
  const gripV = new THREE.Vector3(...def.grip);
  const qCorr = new THREE.Quaternion();
  if (def.muzzle && !def.keep) { const dir = new THREE.Vector3(...def.muzzle).sub(gripV).normalize(); if (dir.lengthSq() > 0.01) qCorr.setFromUnitVectors(dir, new THREE.Vector3(-1, 0, 0)); }
  const rotY90 = (v) => new THREE.Vector3(v.z, v.y, -v.x);
  const loc = (p) => rotY90(new THREE.Vector3(...p).sub(gripV).applyQuaternion(qCorr)).multiplyScalar(k);
  const qY90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const g = new THREE.Group(); const inner = sc.clone(true); inner.quaternion.multiplyQuaternions(qY90, qCorr); inner.scale.setScalar(k); inner.position.copy(loc([0, 0, 0]));
  inner.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } }); g.add(inner);
  const info = { group: g, type, glb: def.model, grip: new THREE.Vector3(), fore: loc(def.fore), muzzle: loc(def.muzzle), mag: loc(def.mag), stock: loc(def.stock), sight: loc(def.sight).add(new THREE.Vector3(0, type === 'pistol' ? 0.004 : 0.008, 0)), sightBase: loc(def.sight), optic: def.optic || (type === 'pistol' || def.pistol ? 'iron' : 'holo'), zoom: def.zoom || 1.18 };
  if (def.hands) { info.bakedHands = true; info.wristR = loc(def.wristR); info.wristL = loc(def.wristL); }
  if (def.fullArm) info.fullArm = true;
  if (att.suppressor && !(type === 'pistol' || def.pistol)) { const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.17, 12).rotateX(Math.PI / 2), gunMat('#202122')); sup.position.copy(info.muzzle).add(new THREE.Vector3(0, 0, 0.08)); g.add(sup); info.muzzle.z += 0.16; }
  return info;
}

export const HERO = { face: null };
const mats = new Map();
function M(key, make) { if (!mats.has(key)) mats.set(key, make()); return mats.get(key); }
const colMat = (hex, rough = 0.85, metal = 0) => M('c' + hex + rough + metal, () => new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: rough, metalness: metal }));
const fabMat = (hex, pattern = null) => M('f' + hex + pattern, () => { const t = TX.fabric(hex, 10, pattern); const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.95 }); m.map.repeat.set(2, 2); m.normalMap.repeat.set(2, 2); return m; });
const gunMat = (hex = '#1d1e1f') => M('g' + hex, () => new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.45, metalness: 0.65 }));
const skinMat = (hex) => M('s' + hex, () => new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.7 }));

const Y = new THREE.Vector3(0, 1, 0);
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

// ---------------- weapons ----------------
export const WEAPON_SHAPES = {
  x95: { len: 0.66, bullpup: true }, m4: { len: 0.86 }, negev: { len: 1.0, lmg: true }, sniper: { len: 1.15 }, pistol: { len: 0.2, pistol: true }, glock19: { len: 0.19, pistol: true }, ak: { len: 0.88 }, rpg: { len: 1.0, rpg: true }, mtar: { len: 0.6, bullpup: true },
  smg: { len: 0.5 }, shotgun: { len: 0.95 }, revolver: { len: 0.22, pistol: true },
};
function box(w, h, d, x, y, z, mat, parent, r = 0.012) {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2)) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
function cyl(r1, r2, len, x, y, z, mat, parent, seg = 10, axis = 'z') {
  const g = new THREE.CylinderGeometry(r1, r2, len, seg); if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
// Weapon local frame: origin at right-hand grip, forward +Z, up +Y.
const gunMatD = (hex, rough = 0.42, metal = 0.7) => M('gd' + hex + rough, () => { const t = TX.metal(hex, 51, 0.04); const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: t.map, normalMap: t.normalMap, roughness: rough, metalness: metal }); m.normalScale.set(0.4, 0.4); return m; });
// extra parts for close-up (first-person) weapons
function addDetail(info, type, g, blk, blk2) {
  const teeth = (x, y, z0, z1, w = 0.03) => { for (let z = z0; z < z1; z += 0.012) box(w, 0.006, 0.006, x, y, z, blk2, g, 0); };
  if (type === 'x95' || type === 'mtar') {
    teeth(0, 0.159, 0.1, 0.27);                                    // picatinny rail teeth
    box(0.012, 0.03, 0.05, 0.04, 0.09, 0.12, blk2, g, 0.004);      // charging handle
    box(0.004, 0.035, 0.09, -0.036, 0.07, -0.12, gunMatD('#0d0d0e', 0.6), g, 0); // ejection port
    box(0.006, 0.025, 0.012, 0, -0.025, 0.035, blk2, g, 0);        // trigger
    for (let i = 0; i < 4; i++) box(0.042, 0.004, 0.06, 0, -0.04 - i * 0.03, -0.17, blk, g, 0); // mag ribs
    cyl(0.018, 0.016, 0.05, 0, 0.07, 0.535, blk2, g, 8);           // flash hider
    for (const s of [-1, 1]) box(0.004, 0.06, 0.16, s * 0.036, 0.04, -0.05, blk2, g, 0); // side panels
    box(0.052, 0.012, 0.14, 0, -0.045, 0.22, blk2, g, 0.004);      // handguard bottom rail
  } else if (type === 'm4') {
    teeth(0, 0.128, -0.05, 0.4, 0.028);
    box(0.012, 0.016, 0.04, 0, 0.09, -0.1, blk2, g, 0.003);        // charging handle
    box(0.004, 0.03, 0.06, 0.031, 0.07, 0.0, gunMatD('#0d0d0e', 0.6), g, 0); // ejection port
    box(0.006, 0.022, 0.01, 0, -0.005, 0.035, blk2, g, 0);
    for (let i = 0; i < 5; i++) box(0.042, 0.004, 0.072, 0, -0.03 - i * 0.025, 0.12, blk, g, 0);
    cyl(0.016, 0.014, 0.045, 0, 0.065, 0.645, blk2, g, 8);
    for (let z = 0.2; z < 0.44; z += 0.04) for (const s of [-1, 1]) box(0.004, 0.012, 0.018, s * 0.031, 0.065, z, gunMatD('#0d0d0e', 0.6), g, 0); // vents
    box(0.02, 0.045, 0.02, 0, 0.105, 0.42, blk, g, 0.003);        // front sight post
  } else if (type === 'negev') {
    teeth(0, 0.138, -0.03, 0.34, 0.028);
    box(0.09, 0.02, 0.1, 0, 0.125, 0.0, blk2, g, 0.005);           // feed cover
    for (let i = 0; i < 6; i++) box(0.004, 0.02, 0.02, -0.142, -0.06 + i * 0.006, 0.07 + i * 0.015, gunMatD('#b8963a', 0.35, 0.9), g, 0); // ammo links
    cyl(0.022, 0.02, 0.06, 0, 0.07, 0.86, blk2, g, 8);
  } else if (type === 'sniper') {
    box(0.006, 0.03, 0.05, 0.035, 0.07, -0.02, blk2, g, 0.003);    // bolt handle
    cyl(0.009, 0.009, 0.04, 0.05, 0.07, -0.02, blk2, g, 6, 'x');
    cyl(0.02, 0.018, 0.06, 0, 0.06, 0.83, blk2, g, 8);
  } else if (type === 'pistol') {
    for (let i = 0; i < 6; i++) box(0.031, 0.03, 0.003, 0, 0.055, -0.02 + i * 0.006, blk2, g, 0); // slide serrations
    box(0.006, 0.012, 0.006, 0, 0.078, 0.13, blk2, g, 0);
  }
}
export function buildWeapon(type, att = {}) {
  if (att.glb !== false) { const gw = glbWeapon(type, att); if (gw) return gw; if (GLB_WEAPONS[type]?.fb) type = GLB_WEAPONS[type].fb; }
  const g = new THREE.Group(); const blk = att.detail ? gunMatD('#1c1d1e') : gunMat('#1c1d1e'); const blk2 = att.detail ? gunMatD('#2a2b2b', 0.5) : gunMat('#2a2b2b');
  const tan = gunMat('#7c6a4c'); const wood = M('gwood', () => new THREE.MeshStandardMaterial({ map: TX.wood(9).map, color: 0x9a6a3a, roughness: 0.6 }));
  const info = { group: g, type, grip: new THREE.Vector3(0, 0, 0), fore: new THREE.Vector3(0, 0, 0.3), muzzle: new THREE.Vector3(0, 0.08, 0.6), sight: new THREE.Vector3(0, 0.15, 0.05), mag: new THREE.Vector3(0, -0.12, 0.1), stock: new THREE.Vector3(0, 0.05, -0.25), zoom: 1, optic: att.optic || 'iron' };
  if (type === 'x95' || type === 'mtar') {
    box(0.07, 0.11, 0.62, 0, 0.06, 0.02, blk, g, 0.02);               // body
    box(0.05, 0.05, 0.2, 0, 0.13, 0.18, blk2, g);                       // top rail front
    box(0.045, 0.12, 0.05, 0, -0.06, 0.0, blk, g);                      // pistol grip
    box(0.06, 0.03, 0.12, 0, -0.01, 0.04, blk, g);                      // trigger guard
    box(0.04, 0.17, 0.08, 0, -0.07, -0.17, blk2, g);                    // magazine behind grip
    cyl(0.013, 0.013, 0.22, 0, 0.07, 0.42, blk, g);                     // barrel
    box(0.05, 0.08, 0.16, 0, 0.0, 0.22, blk, g, 0.02);                  // handguard
    box(0.06, 0.05, 0.12, 0, 0.06, -0.24, blk2, g);                     // butt pad
    info.fore.set(0, -0.01, 0.24); info.muzzle.set(0, 0.07, 0.54); info.mag.set(0, -0.12, -0.17); info.stock.set(0, 0.06, -0.3);
    info.sightBase = new THREE.Vector3(0, 0.15, 0.08);
  } else if (type === 'm4') {
    box(0.06, 0.09, 0.3, 0, 0.06, 0.02, blk, g);                       // receiver
    box(0.06, 0.07, 0.3, 0, 0.065, 0.31, blk2, g, 0.015);               // handguard
    cyl(0.012, 0.012, 0.18, 0, 0.065, 0.54, blk, g);                    // barrel
    box(0.04, 0.11, 0.045, 0, -0.05, 0.0, blk, g);                      // grip
    box(0.04, 0.16, 0.07, 0, -0.06, 0.12, blk2, g);                     // mag
    box(0.05, 0.07, 0.24, 0, 0.05, -0.24, blk, g);                      // stock
    box(0.03, 0.02, 0.5, 0, 0.115, 0.15, blk2, g, 0.004);               // rail
    info.fore.set(0, 0.02, 0.32); info.muzzle.set(0, 0.065, 0.64); info.mag.set(0, -0.12, 0.12); info.stock.set(0, 0.06, -0.33);
    info.sightBase = new THREE.Vector3(0, 0.125, 0.04);
  } else if (type === 'negev') {
    box(0.08, 0.11, 0.42, 0, 0.06, 0.06, blk, g);
    box(0.07, 0.08, 0.32, 0, 0.07, 0.43, blk2, g);
    cyl(0.016, 0.016, 0.3, 0, 0.07, 0.72, blk, g);
    box(0.045, 0.12, 0.05, 0, -0.05, 0.0, blk, g);
    box(0.13, 0.13, 0.15, -0.07, -0.06, 0.12, tan, g, 0.02);            // ammo box
    box(0.05, 0.08, 0.26, 0, 0.05, -0.26, blk, g);
    for (const s of [-1, 1]) { const b = cyl(0.007, 0.007, 0.22, s * 0.04, -0.03, 0.62, blk2, g, 5, 'y'); b.rotation.x = 0.9; }
    box(0.03, 0.02, 0.4, 0, 0.125, 0.15, blk2, g, 0.004);
    info.fore.set(0, 0.02, 0.36); info.muzzle.set(0, 0.07, 0.87); info.mag.set(-0.07, -0.08, 0.12); info.stock.set(0, 0.06, -0.37);
    info.sightBase = new THREE.Vector3(0, 0.135, 0.05);
  } else if (type === 'sniper') {
    box(0.06, 0.08, 0.36, 0, 0.05, 0.04, blk, g);
    cyl(0.015, 0.017, 0.6, 0, 0.06, 0.52, blk, g);
    box(0.04, 0.12, 0.045, 0, -0.05, 0.0, blk, g);
    box(0.05, 0.12, 0.3, 0, 0.02, -0.27, tan, g, 0.02);
    box(0.04, 0.07, 0.06, 0, -0.04, 0.12, blk2, g);
    for (const s of [-1, 1]) { const b = cyl(0.006, 0.006, 0.2, s * 0.03, -0.02, 0.5, blk2, g, 5, 'y'); b.rotation.x = 1.0; }
    info.fore.set(0, 0.01, 0.3); info.muzzle.set(0, 0.06, 0.83); info.mag.set(0, -0.08, 0.12); info.stock.set(0, 0.05, -0.4);
    info.sightBase = new THREE.Vector3(0, 0.12, 0.05); if (!att.optic || att.optic === 'iron') att.optic = 'scope';
    info.optic = att.optic;
  } else if (type === 'pistol') {
    box(0.03, 0.035, 0.18, 0, 0.055, 0.05, blk, g, 0.008);
    box(0.028, 0.1, 0.04, 0, 0.0, -0.005, blk2, g, 0.008);
    info.fore.set(0, -0.01, 0.0); info.muzzle.set(0, 0.055, 0.15); info.mag.set(0, -0.06, 0); info.stock.set(0, 0, -0.05);
    info.sightBase = new THREE.Vector3(0, 0.08, 0.02);
  } else if (type === 'ak') {
    box(0.06, 0.09, 0.34, 0, 0.05, 0.05, blk, g);
    box(0.06, 0.07, 0.22, 0, 0.05, 0.33, wood, g, 0.015);
    cyl(0.012, 0.012, 0.24, 0, 0.065, 0.55, blk, g);
    box(0.04, 0.11, 0.045, 0, -0.05, 0.0, wood, g);
    const mag = box(0.04, 0.2, 0.07, 0, -0.09, 0.14, blk2, g); mag.rotation.x = -0.35;
    box(0.05, 0.09, 0.28, 0, 0.02, -0.25, wood, g, 0.02);
    info.fore.set(0, 0.01, 0.33); info.muzzle.set(0, 0.065, 0.68); info.mag.set(0, -0.15, 0.16); info.stock.set(0, 0.03, -0.38);
  } else if (type === 'rpg') {
    cyl(0.04, 0.04, 1.0, 0, 0.05, 0.1, gunMat('#3d4a2e'), g, 12);
    const w = cyl(0.0, 0.055, 0.22, 0, 0.05, 0.72, gunMat('#4a5a36'), g, 10); w.rotation.x = Math.PI / 2;
    cyl(0.055, 0.04, 0.12, 0, 0.05, 0.55, gunMat('#4a5a36'), g, 10);
    box(0.035, 0.1, 0.04, 0, -0.04, 0.0, blk, g); box(0.035, 0.1, 0.04, 0, -0.04, 0.25, blk, g);
    info.fore.set(0, -0.04, 0.25); info.muzzle.set(0, 0.05, 0.85); info.stock.set(0, 0.05, -0.38);
  } else if (type === 'smg') {
    box(0.055, 0.08, 0.26, 0, 0.055, 0.02, blk, g);                       // receiver
    box(0.05, 0.05, 0.1, 0, 0.055, 0.2, blk2, g, 0.01);                    // short handguard
    cyl(0.01, 0.01, 0.09, 0, 0.055, 0.32, blk, g);                         // short barrel
    box(0.035, 0.1, 0.04, 0, -0.05, 0.04, blk, g);                         // grip
    box(0.032, 0.17, 0.06, 0, -0.14, 0.1, blk2, g);                        // vertical mag forward of grip
    box(0.045, 0.06, 0.16, 0, 0.045, -0.17, blk, g, 0.01);                  // folded stock block
    info.fore.set(0, 0.0, 0.18); info.muzzle.set(0, 0.055, 0.37); info.mag.set(0, -0.2, 0.1); info.stock.set(0, 0.045, -0.24);
    info.sightBase = new THREE.Vector3(0, 0.1, 0.03);
  } else if (type === 'shotgun') {
    box(0.065, 0.09, 0.28, 0, 0.06, 0.05, blk, g);                         // receiver
    cyl(0.015, 0.015, 0.45, 0, 0.065, 0.42, blk, g);                       // long barrel
    cyl(0.013, 0.013, 0.34, 0, 0.01, 0.4, blk2, g);                        // tube magazine under barrel
    box(0.05, 0.07, 0.14, 0, 0.015, 0.34, wood, g, 0.015);                 // pump foreend
    box(0.045, 0.12, 0.045, 0, -0.05, 0.0, wood, g);                       // grip
    box(0.06, 0.09, 0.3, 0, 0.03, -0.28, wood, g, 0.02);                   // stock
    info.fore.set(0, 0.0, 0.34); info.muzzle.set(0, 0.065, 0.64); info.mag.set(0, -0.1, 0.1); info.stock.set(0, 0.04, -0.4);
    info.sightBase = new THREE.Vector3(0, 0.12, 0.05);
  } else if (type === 'revolver') {
    box(0.035, 0.09, 0.14, 0, 0.05, 0.02, blk, g, 0.01);                   // frame
    cyl(0.032, 0.032, 0.045, 0, 0.05, -0.02, blk2, g, 10, 'x');            // cylinder (sideways)
    cyl(0.012, 0.012, 0.13, 0, 0.055, 0.1, blk, g);                        // short barrel
    box(0.03, 0.1, 0.045, 0, -0.04, -0.06, blk2, g, 0.01);                 // grip
    info.fore.set(0, -0.005, 0.0); info.muzzle.set(0, 0.055, 0.165); info.mag.set(0, -0.06, -0.06); info.stock.set(0, 0, -0.1);
    info.sightBase = new THREE.Vector3(0, 0.08, 0.04);
  }
  if (att.detail) addDetail(info, type, g, blk, blk2);
  // attachments
  const sb = info.sightBase;
  if (sb && type !== 'rpg') {
    if (info.optic === 'holo') {
      if (att.detail) { // open hood: base + side walls + top, see-through window
        box(0.05, 0.012, 0.085, 0, sb.y - 0.002, sb.z, blk, g, 0.003);
        for (const sx of [-1, 1]) box(0.006, 0.05, 0.08, sx * 0.024, sb.y + 0.022, sb.z, blk, g, 0.002);
        box(0.05, 0.006, 0.08, 0, sb.y + 0.047, sb.z, blk, g, 0.002);
        box(0.046, 0.008, 0.012, 0, sb.y + 0.007, sb.z + 0.034, blk2, g, 0.002);
      } else box(0.05, 0.05, 0.08, 0, sb.y + 0.02, sb.z, blk, g, 0.008);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.03), M('glassHolo', () => new THREE.MeshStandardMaterial({ color: 0x88aaff, transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.9 })));
      glass.position.set(0, sb.y + 0.03, sb.z + 0.03); g.add(glass); info.sight.set(0, sb.y + 0.03, sb.z); info.zoom = 1.15;
      if (att.detail) { const ret = reticle(0.006); ret.position.set(0, sb.y + 0.03, sb.z + 0.032); g.add(ret); }
    } else if (info.optic === 'reflex') {
      if (att.detail) { box(0.036, 0.01, 0.05, 0, sb.y, sb.z, blk, g, 0.003); for (const sx of [-1, 1]) box(0.005, 0.03, 0.012, sx * 0.016, sb.y + 0.02, sb.z + 0.02, blk, g, 0.002); box(0.036, 0.005, 0.012, 0, sb.y + 0.036, sb.z + 0.02, blk, g, 0.002); }
      else box(0.035, 0.035, 0.05, 0, sb.y + 0.01, sb.z, blk, g, 0.006);
      info.sight.set(0, sb.y + 0.025, sb.z); info.zoom = 1.1;
      if (att.detail) { const ret = reticle(0.003); ret.position.set(0, sb.y + 0.025, sb.z + 0.026); g.add(ret); }
    } else if (info.optic === 'x3') {
      box(0.05, 0.05, 0.08, 0, sb.y + 0.02, sb.z + 0.08, blk, g, 0.008);
      cyl(0.022, 0.022, 0.1, 0, sb.y + 0.035, sb.z - 0.05, blk, g); info.sight.set(0, sb.y + 0.035, sb.z); info.zoom = 3;
    } else if (info.optic === 'scope') {
      cyl(0.024, 0.024, 0.28, 0, sb.y + 0.045, sb.z + 0.04, blk, g, 12); cyl(0.032, 0.026, 0.06, 0, sb.y + 0.045, sb.z + 0.2, blk, g, 12); cyl(0.03, 0.024, 0.05, 0, sb.y + 0.045, sb.z - 0.12, blk, g, 12);
      box(0.02, 0.04, 0.02, 0, sb.y + 0.01, sb.z - 0.04, blk2, g, 0); box(0.02, 0.04, 0.02, 0, sb.y + 0.01, sb.z + 0.12, blk2, g, 0);
      info.sight.set(0, sb.y + 0.045, sb.z); info.zoom = 6;
    } else { // iron sights
      box(0.012, 0.03, 0.012, 0, sb.y, sb.z + 0.35 * (WEAPON_SHAPES[type]?.len || 0.6), blk, g, 0); box(0.03, 0.025, 0.015, 0, sb.y, sb.z - 0.04, blk, g, 0);
      info.sight.set(0, sb.y + 0.012, sb.z); info.zoom = 1.05;
    }
  }
  if (att.suppressor && type !== 'rpg') { cyl(0.022, 0.022, 0.17, 0, info.muzzle.y, info.muzzle.z + 0.08, blk, g, 12); info.muzzle.z += 0.17; }
  if (att.laser && type !== 'rpg') { box(0.025, 0.025, 0.06, 0.035, info.muzzle.y - 0.02, info.fore.z + 0.08, gunMat('#3a3c2e'), g, 0.005); info.laser = new THREE.Vector3(0.035, info.muzzle.y - 0.02, info.fore.z + 0.12); }
  if (att.grip && !WEAPON_SHAPES[type]?.pistol && type !== 'rpg') { box(0.03, 0.09, 0.035, 0, info.fore.y - 0.07, info.fore.z, blk2, g, 0.008); info.fore.y -= 0.08; }
  mergeSegment(g);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return info;
}

function reticle(r) {
  const m = M('reticle', () => new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
  const g = new THREE.Group(); const ring = new THREE.Mesh(new THREE.RingGeometry(r * 1.6, r * 2, 24), m); const dot = new THREE.Mesh(new THREE.CircleGeometry(r * 0.35, 12), m); ring.rotation.y = Math.PI; dot.rotation.y = Math.PI; g.add(ring, dot); g.userData.keep = true; return g;
}
// merge direct mesh children of a segment group by material (fewer draw calls)
function mergeSegment(group) {
  const byMat = new Map(); const keep = [];
  for (const c of group.children) {
    if (!c.isMesh) { keep.push(c); continue; }
    c.updateMatrix(); let g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone(); g.applyMatrix4(c.matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const a = byMat.get(c.material) || []; a.push(g); byMat.set(c.material, a); c.geometry.dispose();
  }
  group.clear(); for (const k of keep) group.add(k);
  for (const [mat, geos] of byMat) { const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false); const m = new THREE.Mesh(merged, mat); m.castShadow = true; group.add(m); }
}
// ---------------- humanoid ----------------
// spec: {role:'soldier'|'enemy'|'civilian'|'hostage'|'target', female, colors..., seed, hero}
export class Humanoid {
  constructor(spec = {}) {
    this.spec = spec; const r = new RNG(spec.seed || 1);
    this.root = new THREE.Group();     // positioned at feet, rotated by body yaw
    this.body = new THREE.Group(); this.root.add(this.body); // for death tilt
    const role = spec.role || 'civilian'; this.role = role;
    const female = !!spec.female; this.female = female;
    const skin = spec.skin || r.pick(['#b07f5c', '#a06f4f', '#bb8a66', '#8f603f', '#c49673']);
    const hair = spec.hair || r.pick(['#1e1712', '#2a2016', '#3b2a1c', '#121010', '#4a3a28']);
    const S = this.scale = spec.scale || (female ? 0.95 : r.range(0.97, 1.04));
    this.dim = { pelvisY: 0.98 * S, hipW: 0.1 * S, thigh: 0.45 * S, shin: 0.44 * S, chestH: 0.5 * S, shoulderW: 0.19 * S, upper: 0.29 * S, fore: 0.27 * S, neck: 0.12 * S };
    // ---- materials by role ----
    let top, pants, boots, gloves, headMat;
    if (role === 'soldier') {
      top = fabMat('#4b5132'); pants = fabMat('#4b5132'); boots = colMat('#3b3328', 0.9); gloves = colMat('#3a3a30', 0.9);
    } else if (role === 'enemy') {
      const sets = [['#1c1c1e', '#2a2a2c'], ['#2e3522', '#2b2b26'], ['#1e2a1e', '#2c2c2c'], ['#25221f', '#33302b']];
      const [a, b] = r.pick(sets); top = r.chance(0.35) ? fabMat('#3a4030', 'woodland') : fabMat(a); pants = fabMat(b);
      boots = colMat('#1a1a1a', 0.9); gloves = skinMat(skin);
    } else {
      const shirt = r.pick(['#d9d4c7', '#7d8a99', '#a8433a', '#3d5a80', '#6b705c', '#e8e2d0', '#5a4a6a', '#2f3e46', '#8c6d46']);
      top = fabMat(shirt); pants = r.chance(0.5) ? fabMat('#3b4a63', 'denim') : fabMat(r.pick(['#2f2f2f', '#5a5246', '#454a54', '#6b6152']));
      if (female) pants = fabMat(r.pick(['#2b2f3a', '#4a3f5a', '#5b4b3b', '#2e4a4a', '#6a5a4a']));
      boots = colMat(r.pick(['#2b2420', '#3a3a3a', '#5a4632']), 0.8); gloves = skinMat(skin);
    }
    const sk = skinMat(skin);
    // ---- segments ----
    const mk = () => { const gp = new THREE.Bone(); this.body.add(gp); return gp; };
    this.seg = {};
    const capsule = (r0, len, mat, parent, sx = 1, sz = 1) => { const g = new THREE.CapsuleGeometry(r0, Math.max(0.001, len), 4, 10); g.translate(0, -len / 2 - 0.0, 0); g.scale(sx, 1, sz); const m = new THREE.Mesh(g, mat); m.castShadow = true; parent.add(m); return m; };
    const D = this.dim;
    // pelvis
    this.seg.pelvis = mk(); { const g = new THREE.CapsuleGeometry(0.12 * S, 0.12 * S, 4, 10); g.rotateZ(Math.PI / 2); g.scale(1, 0.95, 0.85); const m = new THREE.Mesh(g, pants); m.castShadow = true; this.seg.pelvis.add(m); }
    // torso: group positioned at pelvis, rotated by lean/twist
    this.seg.torso = mk();
    { const g = new THREE.CapsuleGeometry(0.16 * S, 0.25 * S, 4, 12); g.translate(0, 0.27 * S, 0); g.scale(1.12, 1, 0.7); const m = new THREE.Mesh(g, top); m.castShadow = true; this.seg.torso.add(m); }
    // head (child of torso via neck group)
    this.seg.head = mk();
    const faceT = TX.face({ skin, hair, beard: spec.beard ?? (female ? 0 : (role === 'soldier' ? r.range(0, 0.5) : r.range(0, 0.9))), mask: spec.mask || (role === 'enemy' ? (r.chance(0.7) ? 'balaclava' : 'none') : 'none'), eyepro: spec.eyepro ?? (role === 'soldier' && r.chance(0.6)), female, seed: spec.seed || 1, photo: spec.hero ? HERO.face : null });
    headMat = M('face' + faceT.map.uuid, () => new THREE.MeshStandardMaterial({ map: faceT.map, roughness: 0.75 }));
    { const g = new THREE.SphereGeometry(0.112 * S, 20, 14); g.rotateY(-Math.PI / 2); g.scale(0.9, 1.12, 1.0); const m = new THREE.Mesh(g, headMat); m.castShadow = true; this.seg.head.add(m); this.headMesh = m; }
    { const g = new THREE.CylinderGeometry(0.05 * S, 0.06 * S, D.neck, 8); g.translate(0, -D.neck / 2 - 0.06 * S, 0); const m = new THREE.Mesh(g, (role === 'enemy' && faceT) ? colMat('#141416') : sk); this.seg.head.add(m); }
    // limbs
    for (const s of ['L', 'R']) {
      this.seg['thigh' + s] = mk(); capsule(0.088 * S, D.thigh - 0.13 * S, pants, this.seg['thigh' + s], 1, 1.05);
      this.seg['shin' + s] = mk(); capsule(0.068 * S, D.shin - 0.1 * S, pants, this.seg['shin' + s]); if (role === 'soldier' || role === 'enemy') { const bt = new THREE.CylinderGeometry(0.068 * S, 0.062 * S, 0.16 * S, 10); bt.translate(0, -D.shin + 0.1 * S, 0); const bm = new THREE.Mesh(bt, boots); bm.castShadow = true; this.seg['shin' + s].add(bm); }
      this.seg['foot' + s] = mk(); { const g = new RoundedBoxGeometry(0.1 * S, 0.09 * S, 0.27 * S, 2, 0.03); g.translate(0, -0.04 * S, 0.06 * S); const m = new THREE.Mesh(g, boots); m.castShadow = true; this.seg['foot' + s].add(m); }
      this.seg['upper' + s] = mk(); capsule(0.066 * S, D.upper - 0.1 * S, top, this.seg['upper' + s]);
      this.seg['fore' + s] = mk(); capsule(0.055 * S, D.fore - 0.08 * S, (role === 'civilian' || role === 'hostage') && r.chance(0.3) && !female ? sk : top, this.seg['fore' + s]);
      this.seg['hand' + s] = mk(); { const g = new RoundedBoxGeometry(0.075 * S, 0.1 * S, 0.035 * S, 2, 0.015); g.translate(0, -0.05 * S, 0); const m = new THREE.Mesh(g, gloves); m.castShadow = true; this.seg['hand' + s].add(m); }
    }
    // ---- role gear ----
    if (role === 'soldier') this.addSoldierGear(S, r, spec);
    else if (role === 'enemy') this.addEnemyGear(S, r, spec);
    else this.addCivilianDetails(S, r, female, hair, spec);
    // state
    this.phase = r.next() * 6; this.t = 0; this.pose = { crouch: 0, aim: 0, sprint: 0, speed: 0, f: 0, s: 0, pitch: 0, recoil: 0, reload: -1, death: 0, deathDir: 1, handsUp: 0, tied: 0, sit: 0, cover: 0, flinch: 0, wave: 0, lean: 0 };
    this.weapon = null; this.joints = {};
    this.skin();
    if (spec.model) rigHumanoid(this, spec.model, { height: spec.modelHeight, baked: spec.baked });
    this.meshes = []; this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; this.meshes.push(o); } });
    this.shadowOn = true;
  }
  addSoldierGear(S, r, spec) {
    const vest = fabMat(spec.vest || '#5b5a3d'); const helmetM = fabMat('#4f5536'); const blk = colMat('#1b1c1c', 0.6, 0.3);
    const T = this.seg.torso;
    box(0.33 * S, 0.34 * S, 0.1 * S, 0, 0.3 * S, 0.1 * S, vest, T, 0.03);      // front plate carrier
    box(0.33 * S, 0.36 * S, 0.1 * S, 0, 0.3 * S, -0.1 * S, vest, T, 0.03);     // back plate
    for (let i = -1; i <= 1; i++) box(0.085 * S, 0.12 * S, 0.06 * S, i * 0.1 * S, 0.19 * S, 0.17 * S, vest, T, 0.015); // mag pouches
    box(0.1 * S, 0.08 * S, 0.05 * S, 0.1 * S, 0.37 * S, 0.17 * S, vest, T, 0.012);   // radio pouch
    box(0.26 * S, 0.34 * S, 0.14 * S, 0, 0.3 * S, -0.21 * S, fabMat('#4a4c33'), T, 0.04); // backpack
    cyl(0.012, 0.012, 0.22, 0.09 * S, 0.62 * S, -0.2 * S, blk, T, 5, 'y');          // antenna
    // name tape
    if (spec.nameTag) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.16 * S, 0.04 * S), new THREE.MeshStandardMaterial({ map: TX.textPatch(spec.nameTag, '#5b5a3d', '#1b1b12').map, roughness: 0.9 })); p.position.set(0, 0.43 * S, 0.152 * S); T.add(p); }
    // flag patch on right upper arm
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.07 * S, 0.05 * S), M('flagM', () => new THREE.MeshStandardMaterial({ map: TX.flagPatch().map, roughness: 0.9 })));
    flag.position.set(0.058 * S, -0.08 * S, 0); flag.rotation.y = Math.PI / 2; this.seg.upperR.add(flag);
    // helmet
    const H = this.seg.head;
    { const g = new THREE.SphereGeometry(0.135 * S, 18, 10, 0, Math.PI * 2, 0, 1.75); g.scale(1, 0.92, 1.1); g.translate(0, 0.03 * S, -0.005); const m = new THREE.Mesh(g, helmetM); m.castShadow = true; H.add(m); }
    box(0.05 * S, 0.035 * S, 0.03 * S, 0, 0.1 * S, 0.135 * S, blk, H, 0.006);             // NVG mount
    for (const s of [-1, 1]) { cyl(0.045 * S, 0.045 * S, 0.035 * S, s * 0.115 * S, -0.005, 0.0, colMat('#2a2c26', 0.7), H, 12, 'x'); box(0.012, 0.09 * S, 0.06 * S, s * 0.13 * S, 0.06 * S, 0, blk, H, 0.004); }
    // nvg device (hidden unless night)
    this.nvg = new THREE.Group(); H.add(this.nvg); cyl(0.018 * S, 0.02 * S, 0.06 * S, -0.035 * S, 0.035 * S, 0.17 * S, blk, this.nvg); cyl(0.018 * S, 0.02 * S, 0.06 * S, 0.035 * S, 0.035 * S, 0.17 * S, blk, this.nvg); this.nvg.visible = false;
    // knee pads
    for (const s of ['L', 'R']) box(0.1 * S, 0.11 * S, 0.06 * S, 0, -0.02 * S, 0.06 * S, colMat('#2e2f27', 0.8), this.seg['shin' + s], 0.02);
    // belt with pouches
    box(0.3 * S, 0.06 * S, 0.24 * S, 0, 0.04 * S, 0, vest, this.seg.pelvis, 0.02);
  }
  addEnemyGear(S, r, spec) {
    const rig = fabMat(r.pick(['#2b2b22', '#3a3326', '#222']));
    const T = this.seg.torso;
    box(0.3 * S, 0.16 * S, 0.07 * S, 0, 0.2 * S, 0.12 * S, rig, T, 0.02);
    for (let i = -1; i <= 1; i++) box(0.08 * S, 0.11 * S, 0.05 * S, i * 0.095 * S, 0.18 * S, 0.16 * S, rig, T, 0.012);
    // headband
    const band = spec.band || '#2f8a3a';
    const g = new THREE.TorusGeometry(0.105 * S, 0.016 * S, 6, 18); g.rotateX(Math.PI / 2); g.scale(0.92, 1, 1.02); const m = new THREE.Mesh(g, colMat(band, 0.8)); m.position.y = 0.05 * S; this.seg.head.add(m);
    if (!spec.mask || spec.mask === 'none') { // cap of hair
      const hg = new THREE.SphereGeometry(0.116 * S, 14, 8, 0, Math.PI * 2, 0, 1.3); hg.scale(0.92, 1.05, 1.02); const hm = new THREE.Mesh(hg, colMat('#16120e')); hm.position.y = 0.012; this.seg.head.add(hm);
    }
  }
  addCivilianDetails(S, r, female, hair, spec) {
    const H = this.seg.head;
    const scarf = spec.scarf ?? (female && r.chance(spec.scarfChance ?? 0.4));
    if (scarf) {
      const col = r.pick(['#3a3a4a', '#5a3a3a', '#d8d0c0', '#2a3a4a', '#4a4a3a', '#7a6a8a']);
      const g = new THREE.SphereGeometry(0.128 * S, 16, 12, 0, Math.PI * 2, 0, 2.3); g.scale(0.95, 1.12, 1.05); const m = new THREE.Mesh(g, fabMat(col)); m.position.set(0, 0.005, -0.012); H.add(m);
    } else {
      const g = new THREE.SphereGeometry(0.118 * S, 14, 8, 0, Math.PI * 2, 0, female ? 1.6 : 1.25); g.scale(0.94, 1.08, 1.05); const m = new THREE.Mesh(g, colMat(hair, 0.9)); m.position.y = 0.012; H.add(m);
      if (female) { const t = new THREE.CapsuleGeometry(0.07 * S, 0.14 * S, 3, 8); t.translate(0, -0.12 * S, -0.08 * S); H.add(new THREE.Mesh(t, colMat(hair, 0.9))); }
    }
    if (female) { // long modest skirt/dress
      const col = r.pick(['#2b2f3a', '#4a3f5a', '#5b4b3b', '#2e4a4a', '#6a5a4a', '#3a2f2f', '#4f5a6a']);
      const g = new THREE.CylinderGeometry(0.17 * S, 0.29 * S, 0.88 * S, 14, 1, true); g.translate(0, -0.44 * S, 0);
      this.skirt = new THREE.Mesh(g, M('skirt' + col, () => new THREE.MeshStandardMaterial({ map: TX.fabric(col, 12).map, color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide })));
      this.skirt.castShadow = true; this.seg.pelvis.add(this.skirt);
    }
    if (!female && r.chance(0.35)) { // jacket
      const j = fabMat(r.pick(['#3a3a3a', '#5a4632', '#2f3a4a', '#4a4a3a']));
      box(0.34 * S, 0.42 * S, 0.24 * S, 0, 0.26 * S, 0, j, this.seg.torso, 0.06);
    }
  }
  // convert per-segment meshes into a few rigid-skinned meshes (one draw call per material)
  skin() {
    const bones = Object.values(this.seg); const byMat = new Map();
    bones.forEach((bone, bi) => {
      for (const c of [...bone.children]) {
        if (!c.isMesh) continue;
        c.updateMatrix(); const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone(); g.applyMatrix4(c.matrix);
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        const n = g.attributes.position.count; if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
        const a = byMat.get(c.material) || []; a.push(g); byMat.set(c.material, a); bone.remove(c); c.geometry.dispose();
      }
    });
    const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    for (const [mat, geos] of byMat) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      const sm = new THREE.SkinnedMesh(merged, mat); sm.bind(skeleton, new THREE.Matrix4()); sm.frustumCulled = false; sm.castShadow = true; this.body.add(sm);
    }
    this.skeleton = skeleton;
  }
  setShadow(on) { if (on === this.shadowOn) return; this.shadowOn = on; for (const m of this.meshes) m.castShadow = on; if (this.weapon) this.weapon.group.traverse(o => { if (o.isMesh) o.castShadow = on; }); }
  setWeapon(info) {
    if (this.weapon) this.body.remove(this.weapon.group);
    this.weapon = info; if (info) this.body.add(info.group);
  }
  setNVG(on) { if (this.nvg) this.nvg.visible = on; }

  // place a limb segment group from joint a to joint b (character-local)
  place(seg, a, b, twist = null) {
    seg.position.copy(a);
    _v1.subVectors(a, b).normalize(); // segment geometry hangs down -Y from origin, so -Y should point a->b
    _q.setFromUnitVectors(Y, _v1);
    seg.quaternion.copy(_q);
    if (twist) seg.quaternion.multiply(twist);
  }
  // 2-bone IK: root a, target t, lengths l1,l2, pole direction -> returns joint position (out)
  ik(a, t, l1, l2, pole, out) {
    _v2.subVectors(t, a); let d = _v2.length(); const maxD = (l1 + l2) * 0.999; if (d > maxD) { _v2.multiplyScalar(maxD / d); t = _v3.copy(a).add(_v2); d = maxD; }
    d = Math.max(d, Math.abs(l1 - l2) + 0.01);
    const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1); const sinA = Math.sqrt(1 - cosA * cosA);
    const dir = _v2.clone().normalize();
    const p = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))); if (p.lengthSq() < 1e-8) p.set(0, 0, 1); p.normalize();
    out.copy(a).addScaledVector(dir, cosA * l1).addScaledVector(p, sinA * l1);
    return t;
  }

  // ---- main pose update ----
  update(dt, st) {
    const P = this.pose; const D = this.dim; const S = this.scale;
    this.t += dt;
    // smooth state
    P.crouch = damp(P.crouch, st.crouch ? 1 : 0, 10, dt);
    P.aim = damp(P.aim, st.aim ? 1 : 0, 12, dt);
    P.sprint = damp(P.sprint, st.sprint ? 1 : 0, 8, dt);
    P.speed = damp(P.speed, st.speed || 0, 10, dt);
    P.f = damp(P.f, st.f ?? 1, 8, dt); P.s = damp(P.s, st.s || 0, 8, dt);
    P.pitch = damp(P.pitch, st.pitch || 0, 18, dt);
    P.recoil = Math.max(0, P.recoil - dt * 9); if (st.fired) P.recoil = 1;
    P.handsUp = damp(P.handsUp, st.handsUp ? 1 : 0, 6, dt); P.tied = damp(P.tied, st.tied ? 1 : 0, 6, dt);
    P.sit = damp(P.sit, st.sit ? 1 : 0, 5, dt); P.cover = damp(P.cover, st.cover ? 1 : 0, 6, dt);
    P.flinch = Math.max(0, P.flinch - dt * 4); if (st.hit) { P.flinch = 1; if (!st.dead) { P.hz = st.hitPart || 'torso'; P.hs = st.hitSide || 0; } }
    P.lean = damp(P.lean, st.lean || 0, 8, dt);
    const reload = st.reload ?? -1;
    if (st.dead) { P.death = Math.min(1, P.death + dt * 1.6); P.dT = (P.dT || 0) + dt; P.kind = st.deathKind || 'torso'; P.fx = st.fallX ?? 0; P.fz = st.fallZ ?? 1; } else { P.death = 0; P.dT = 0; }
    if (st.deathDir) P.deathDir = st.deathDir;

    const spd = P.speed; const running = spd > 3.2;
    const stride = running ? 2.4 : 1.15, stance = running ? 0.34 : 0.62;   // metres per cycle / share of it a foot is planted
    this.phase += (spd * dt / stride) * Math.PI * 2;
    const moveAmt = clamp(spd / 1.5, 0, 1);
    const crouch = Math.max(P.crouch, P.sit);
    const cyc = this.phase - Math.PI * stance;                             // 0 = left leg in mid stance
    const idle = st.dead ? 0 : clamp(1 - moveAmt * 4, 0, 1);
    const off = this.idleOff ?? (this.idleOff = (this.phase * 7.31) % 6.28);
    const breathe = st.dead ? 0 : Math.sin(this.t * 1.7 + off);
    // lean into a start, back on a sudden stop
    const accel = (spd - (this.prevSpd ?? spd)) / Math.max(dt, 1e-3); this.prevSpd = spd;
    P.acc = damp(P.acc || 0, clamp(accel * 0.035, -0.13, 0.15), 6, dt);

    // pelvis: rises over the planted leg, shifts towards it, and turns with the leading leg
    const bob = (running ? -0.04 : 0.022) * Math.cos(2 * cyc) * moveAmt;
    const sway = (-Math.cos(cyc) * (running ? 0.012 : 0.026) * moveAmt + Math.sin(this.t * 0.42 + off) * 0.018 * idle * (1 - crouch)) * S;
    const pelvisY = D.pelvisY - crouch * 0.38 * S - P.sit * 0.1 * S + bob - (running ? 0.03 : 0) - Math.abs(sway) * 0.15;
    const pel = new THREE.Vector3(sway, pelvisY, -crouch * 0.05);
    const hipYaw = Math.cos(this.phase) * 0.1 * moveAmt * P.f;
    this.seg.pelvis.position.copy(pel); this.seg.pelvis.rotation.set(0, hipYaw, 0);

    // ---- legs (IK to foot targets) ----
    const fwd = P.f, side = P.s; const L = new THREE.Vector3();
    this.joints.feet = [];
    const half = stride * stance / 2 * S * moveAmt;   // a planted foot travels back exactly as fast as the body goes forward
    for (const [s, ph] of [['L', 0], ['R', Math.PI]]) {
      const sx = s === 'L' ? -1 : 1;
      const hip = new THREE.Vector3(sx * D.hipW + sway, pelvisY - 0.04 * S, pel.z);
      let u = ((this.phase + ph) / (Math.PI * 2)) % 1; if (u < 0) u += 1;
      let along, lift = 0, roll = 0;
      if (u < stance) {          // planted: heel strike, flat, push off
        const t = u / stance; along = half * (1 - 2 * t);
        if (t < 0.18) roll = -0.28 * (1 - t / 0.18); else if (t > 0.72) { const k = (t - 0.72) / 0.28; roll = 0.5 * k; lift = 0.045 * k; }
      } else {                   // swinging forward
        const t = (u - stance) / (1 - stance); along = -half + 2 * half * t * t * (3 - 2 * t);
        lift = Math.sin(t * Math.PI) * (running ? 0.2 : 0.09) + 0.045 * (1 - t); roll = 0.5 * (1 - t) - 0.28 * t;
      }
      lift *= moveAmt; roll *= moveAmt;
      let fx = sx * D.hipW * (1 + P.sit * 0.4) - side * along * 0.65, fz = fwd * along + crouch * 0.12 * S;
      let fy = (D.ankleY ?? 0.09 * S) + lift; fz += D.footZ || 0;
      if (P.sit) { fz = 0.45 * S * P.sit; fy = 0.09 * S; }
      if (crouch > 0.5 && s === 'R' && !moveAmt) { fz -= 0.2 * S; } // kneel-ish asymmetry
      const foot = new THREE.Vector3(fx, fy, fz);
      const knee = new THREE.Vector3(); const pole = new THREE.Vector3(sx * 0.1, 0, 1);
      const ft = this.ik(hip, foot, D.thigh, D.shin, pole, knee);
      this.place(this.seg['thigh' + s], hip, knee); this.place(this.seg['shin' + s], knee, ft);
      this.seg['foot' + s].position.copy(ft); this.seg['foot' + s].rotation.set(roll, 0, 0);
      this.joints.feet.push(ft.clone());
      void L;
    }
    // skirt follows pelvis
    // ---- torso ----
    const lean = 0.08 + crouch * 0.25 + P.sprint * 0.25 + (running ? 0.08 : 0) - P.sit * 0.1 + P.cover * 0.35 + P.flinch * 0.15 + P.acc * fwd + breathe * 0.008 * idle;
    // torso hit: the upper body twists away from the impact; walking: the shoulders counter the hips
    const twist = (P.hz === 'torso' ? P.flinch * 0.3 * (P.hs || 0) : 0) - hipYaw * 0.8 * (1 - P.aim * 0.85);
    const torsoQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, twist, P.lean * 0.35, 'YXZ'));
    this.seg.torso.position.copy(pel).add(new THREE.Vector3(0, 0.04 * S, 0)); this.seg.torso.quaternion.copy(torsoQ);
    const tM = _m.compose(this.seg.torso.position, torsoQ, new THREE.Vector3(1, 1, 1));
    const neckBase = new THREE.Vector3(0, D.chestH, 0).applyMatrix4(tM);
    const shL = new THREE.Vector3(-D.shoulderW, D.chestH - 0.06 * S, D.shoulderZ || 0).applyMatrix4(tM);
    const shR = new THREE.Vector3(D.shoulderW, D.chestH - 0.06 * S, D.shoulderZ || 0).applyMatrix4(tM);
    const chestPivot = new THREE.Vector3(0, D.chestH - 0.08 * S + breathe * 0.006 * S, 0.02).applyMatrix4(tM);
    // ---- head ----
    const headPos = neckBase.clone().add(new THREE.Vector3(0, D.neck + 0.06 * S, D.headZ ?? 0.01));
    this.seg.head.position.copy(headPos);
    const lookPitch = -(P.aim > 0.1 ? P.pitch : P.pitch * 0.5) - lean * 0.6 + P.cover * 0.4;
    const look = (Math.sin(this.t * 0.27 + off) * 0.42 + Math.sin(this.t * 0.71 + off * 2) * 0.16) * idle * (1 - P.aim) * (1 - P.tied * 0.6);   // glances around while standing
    this.seg.head.rotation.set(clamp(lookPitch, -0.7, 0.8), look - twist * 0.5, P.lean * 0.2, 'YXZ');
    if (P.flinch > 0 && P.hz === 'head') this.seg.head.rotation.x -= P.flinch * 0.55;   // headshot: the head snaps back
    this.joints.head = headPos;
    this.joints.chest = new THREE.Vector3(0, D.chestH * 0.55, 0).applyMatrix4(tM);

    // ---- arms ----
    const handL = new THREE.Vector3(), handR = new THREE.Vector3();
    let elbowPoleR = new THREE.Vector3(0.8, -1, -0.2), elbowPoleL = new THREE.Vector3(-0.8, -1, -0.2);
    const W = this.weapon;
    if (W && !P.death && !P.handsUp) {
      const pistol = W.type === 'pistol' || !!WEAPON_SHAPES[W.type]?.pistol; const rpg = W.type === 'rpg';
      // weapon orientation: blend between low ready and aim
      const aimBlend = Math.max(P.aim, st.firing ? 1 : 0, st.ready ? 0.7 : 0) * (1 - P.sprint * 0.9);
      const pitch = lerp(-0.55, -P.pitch, aimBlend) - P.recoil * 0.06 * (pistol ? 2 : 1);
      const yawW = lerp(-0.35, 0, aimBlend) + P.sprint * -0.5;
      const roll = lerp(0.2, 0, aimBlend) + (reload >= 0 ? Math.sin(Math.min(1, reload) * Math.PI) * 0.6 : 0);
      const wq = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, -yawW, -roll, 'YXZ')); // right-handed (weapon on the -x side)
      // grip position
      let gripLocal;
      if (rpg) gripLocal = new THREE.Vector3(-0.12 * S, 0.03 * S, 0.0);
      else if (pistol) gripLocal = new THREE.Vector3(-0.04, -0.06, 0.42 * S);
      else gripLocal = new THREE.Vector3(-0.1 * S, -0.1 * S, 0.16 * S);
      const stockOffset = W.stock.clone().multiplyScalar(-1); // so stock sits at shoulder
      const gp = chestPivot.clone();
      if (!pistol && !rpg) { // stock at shoulder pocket when aiming
        const pocket = new THREE.Vector3(-0.11 * S, -0.03 * S, 0.06 * S).add(chestPivot);
        const aimGrip = pocket.clone().add(stockOffset.clone().applyQuaternion(wq));
        const lowGrip = chestPivot.clone().add(gripLocal).add(new THREE.Vector3(0, -0.12 * S, 0.02));
        gp.copy(lowGrip.lerp(aimGrip, aimBlend));
      } else if (rpg) { gp.copy(shL).add(new THREE.Vector3(0.05, 0.08 * S, 0.1).applyQuaternion(wq)); }
      else { gp.copy(chestPivot).add(new THREE.Vector3(-0.03, -0.04 - (1 - aimBlend) * 0.25, 0.2 + aimBlend * 0.25).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.9, 0, 0)))); }
      gp.z -= P.recoil * 0.035;
      // the weapon rides on the steps and on the breath, much less when shouldered
      gp.y += Math.cos(2 * cyc) * 0.012 * moveAmt * (1 - aimBlend * 0.75) + breathe * 0.004 * idle;
      gp.x += Math.cos(cyc) * 0.012 * moveAmt * (1 - aimBlend * 0.8);
      W.group.position.copy(gp); W.group.quaternion.copy(wq);
      handR.copy(W.grip).applyQuaternion(wq).add(gp);
      if (pistol) handL.copy(handR).add(new THREE.Vector3(0.03, -0.01, 0.01));
      else {
        handL.copy(W.fore).applyQuaternion(wq).add(gp);
        if (reload >= 0 && reload < 1) { // left hand to magazine and back
          const k = Math.sin(reload * Math.PI); const magW = W.mag.clone().applyQuaternion(wq).add(gp);
          const belt = new THREE.Vector3(0.12 * S, pelvisY + 0.08, 0.15);
          const mid = reload < 0.5 ? magW.clone().lerp(belt, Math.min(1, reload * 3) * 0.7) : magW;
          handL.lerp(mid, k);
        }
      }
      this.joints.muzzle = W.muzzle.clone().applyQuaternion(wq).add(gp);
      this.joints.weaponQ = wq;
      // grip hand is the right one (-x, 'L' bones), support hand the left (+x)
      { const t = handL.clone(); handL.copy(handR); handR.copy(t); elbowPoleL = new THREE.Vector3(-0.6, -1, -0.3); elbowPoleR = new THREE.Vector3(0.8, -1, -0.2); }
      if (this.wbone) { // weapon modelled into the hands follows the aim
        const F = new THREE.Matrix4().compose(handL, wq, new THREE.Vector3(1, 1, 1)); this.wbone.matrixAutoUpdate = true; F.decompose(this.wbone.position, this.wbone.quaternion, this.wbone.scale);
        this.joints.muzzle = this.wbind.muzzleLocal.clone().applyMatrix4(F); W.group.visible = false;
      }
    } else {
      if (W) { W.group.visible = !P.death && !this.wbone; if (P.handsUp) { W.group.position.copy(shL).add(new THREE.Vector3(-0.1, -0.35, 0.05)); W.group.quaternion.setFromEuler(new THREE.Euler(1.4, 0, 0)); } }
      // free arms: swing / hands up / tied / cover head
      const swing = -Math.cos(this.phase) * 0.35 * moveAmt * (running ? 1.4 : 1) * (P.f < 0 ? -1 : 1);
      for (const [s, sh, out] of [['L', shL, handL], ['R', shR, handR]]) {
        const sx = s === 'L' ? -1 : 1; const sw = s === 'L' ? swing : -swing;
        let target = sh.clone().add(new THREE.Vector3(sx * 0.06, -(D.upper + D.fore) * 0.92, sw * 0.35 + (running ? 0.1 : 0)));
        if (running) target.y += 0.15;
        if (P.handsUp > 0.01) target.lerp(sh.clone().add(new THREE.Vector3(sx * 0.18, 0.42 * S, 0.05)), P.handsUp);
        if (P.tied > 0.01) target.lerp(new THREE.Vector3(sx * 0.05, pelvisY + 0.02, -0.18), P.tied);
        if (P.cover > 0.01) target.lerp(headPos.clone().add(new THREE.Vector3(sx * 0.08, 0.1, 0.06)), P.cover);
        if (P.death > 0) target.lerp(sh.clone().add(new THREE.Vector3(sx * 0.45, -0.2, 0.1)), P.death);
        out.copy(target);
      }
      this.joints.muzzle = null;
    }
    // solve arms
    for (const [s, sh, hand, pole] of [['L', shL, handL, elbowPoleL], ['R', shR, handR, elbowPoleR]]) {
      const elbow = new THREE.Vector3(); const pl = pole.clone();
      if (P.handsUp > 0.5) pl.set(s === 'L' ? -1 : 1, 0, 0);
      const ht = this.ik(sh, hand, D.upper, D.fore, pl, elbow);
      this.place(this.seg['upper' + s], sh, elbow); this.place(this.seg['fore' + s], elbow, ht);
      this.seg['hand' + s].position.copy(ht); this.seg['hand' + s].quaternion.copy(this.seg['fore' + s].quaternion);
    }
    if (this.wbone && !(W && !P.death && !P.handsUp)) { const hb = this.seg.handL; hb.updateMatrix(); const F = hb.matrix.clone().multiply(this.wbind.handBindInv).multiply(this.wbind.F); F.decompose(this.wbone.position, this.wbone.quaternion, this.wbone.scale); }
    // death: the body falls away from the shooter (any direction), buckles at the knees when shot in the legs, lurches when hit in the torso,
    // is thrown by a blast; pivot at the feet
    if (P.death > 0) {
      const kind = P.kind, delay = kind === 'legs' ? 0.34 : 0;
      const rate = kind === 'head' ? 2.6 : kind === 'legs' ? 1.5 : kind === 'blast' ? 1.3 : 1.7;
      const k = clamp((P.dT - delay) * rate, 0, 1); const e = 1 - Math.pow(1 - k, 3);
      const fx = P.fx, fz = P.fz; _v1.set(fz, 0, -fx).normalize();
      this.body.quaternion.setFromAxisAngle(_v1, e * 1.5 + (kind === 'blast' ? Math.min(1, P.dT * 1.2) * 0.7 : 0));
      const kneel = kind === 'legs' ? Math.min(1, P.dT / 0.3) * (1 - e) : 0;
      const stag = kind === 'torso' ? Math.sin(Math.min(1, P.dT * 2.5) * Math.PI) * 0.14 * (1 - e) : 0;
      this.body.position.set(fx * stag, e * 0.08 - kneel * 0.22, fz * stag);
      this.seg.head.rotation.x -= (kind === 'head' ? 0.9 * Math.min(1, P.dT * 5) : 0.25 * e);
    } else {
      this.body.quaternion.identity(); this.body.position.set(0, P.hz === 'legs' ? -P.flinch * 0.07 : 0, 0);   // leg hit: the pelvis dips
    }
  }

  // world-space hit volumes (call after root matrixWorld updated)
  hitVolumes() {
    const mw = this.root.matrixWorld; const j = this.joints; const S = this.scale;
    const head = (j.head || new THREE.Vector3(0, 1.62 * S, 0)).clone().applyMatrix4(mw);
    const chest = (j.chest || new THREE.Vector3(0, 1.3 * S, 0)).clone().applyMatrix4(mw);
    const pelvis = this.seg.pelvis.position.clone().applyMatrix4(mw);
    return { head, chest, pelvis, headR: 0.14 * S, torsoR: 0.24 * S };
  }
  dispose() { this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); }); this.skeleton?.dispose(); }
}
