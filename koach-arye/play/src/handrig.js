// A skeleton for the soldier's hands: palm, forearm and five fingers of three joints. The arms come closed on a weapon,
// so every angle here is measured from that closed hand: minus opens the finger, plus squeezes it.
import * as THREE from 'three';
const V = THREE.Vector3;
// joints in centimetres, in the arm's own frame (origin on the grip axis or under the handguard, +x left, +y up, +z muzzle)
const RIG = {
  R: { side: 1, wrist: [-3.4, -1.6, -8.4], palm: [[-5.6, 0.5, -6.6], [-7, 0, -3], [-5.5, -4, -4.5], [-2, -2, -7.5]], pr: 2.6,
    F: [{ p: [[-7.2, 3.9, -0.8], [-4.8, 4, 2], [-2.5, 4, 3.6], [-0.4, 3.8, 3.6]], r: 1.15, ax: [0, 1, 0] }, { p: [[-7.8, 1.2, -1], [-3, 0.8, 1.8], [0.6, 0.2, 1.4], [1.3, 0, -2.6]], r: 1.25 }, { p: [[-7.6, -1.7, -1.2], [-3, -2, 1.5], [0.4, -2.3, 1.1], [1.1, -2.4, -3]], r: 1.2 }, { p: [[-7, -4.3, -1.4], [-3, -4.7, 0.9], [0.1, -4.8, 0.5], [0.8, -4.7, -3]], r: 1.15 }, { p: [[0.4, 0.6, -7], [2.2, 3.2, -4.8], [2.8, 3, -2.2], [2.2, 1.6, 0]], r: 1.35, ax: [0.25, -0.75, 0.6] }] },
  L: { side: -1, wrist: [7.6, -3, -4.6], palm: [[7.4, -1, -2.6], [5, -4, -1.5], [7.8, 0.2, 0], [6, -3, 1]], pr: 2.7,
    F: [{ p: [[6.6, 1.4, 3], [5, 1.8, 5.2], [4.2, 1.9, 6.4], [3.6, 1.9, 7.4]], r: 1.25, ax: [0, -1, 0] }, { p: [[6.2, -1, 3.8], [1, -1.1, 4.3], [-2, -1.2, 2.2], [-1, -1, -0.8]], r: 1.25 }, { p: [[5.6, -3.2, 3.6], [0.8, -3.3, 4], [-2.1, -3.1, 1.6], [-0.9, -2.8, -1.8]], r: 1.25 }, { p: [[4.2, -5.6, 2.6], [0.6, -5.6, 2.8], [-1.5, -5.2, 0.6], [-0.6, -4.9, -2.6]], r: 1.2 }, { p: [[7, 0.4, -3.6], [6.1, 3.2, -1.8], [5.2, 4.7, 0], [4.2, 6, 1.6]], r: 1.4, ax: [-0.5, 0.15, 0.85] }] },
};
export const BONES = 17; // 0 palm, 1 forearm, then finger * 3 + 2
const seg = (v, a, b) => { const d = b.clone().sub(a), L = d.length(), t = v.clone().sub(a).dot(d) / (L * L); return { t, L, d: v.distanceTo(a.clone().addScaledVector(d, Math.max(0, Math.min(1, t)))) }; };
const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const built = {};
function rig(arm) { if (built[arm]) return built[arm]; const D = RIG[arm], v3 = (a) => new V(...a).multiplyScalar(0.01); const F = D.F.map(f => { const p = f.p.map(v3); const ax = f.ax ? new V(...f.ax).normalize() : p[1].clone().sub(p[0]).cross(p[3].clone().sub(p[2])).normalize(); return { p, r: f.r * 0.01, ax }; }); return (built[arm] = { wrist: v3(D.wrist), palm: D.palm.map(v3), pr: D.pr * 0.01, F }); }
// soft inner fingers: one capsule per finger bone, so an open hand is never hollow
export function filling(arm) {
  const D = rig(arm), out = { v: [], i: [], at: [] }; const add = (a, b, r0, r1, bone, f) => { const g = new THREE.CapsuleGeometry(1, 1, 3, 9), P = g.attributes.position, N = g.attributes.normal, d = b.clone().sub(a), L = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), d.normalize()), o = out.v.length; for (let i = 0; i < P.count; i++) { const y = P.getY(i), end = y > 0 ? 1 : 0, r = end ? r1 : r0; const p = new V(P.getX(i) * r, (end ? L : 0) + (y - (end ? 0.5 : -0.5)) * r, P.getZ(i) * r).applyQuaternion(q).add(a); out.v.push({ p, n: new V().fromBufferAttribute(N, i).applyQuaternion(q), b: bone, f }); } for (const k of g.index.array) out.i.push(o + k); };
  const inw = arm === 'R' ? 1 : -1; D.F.map((f, i) => i === 0 || i === 4 ? { p: f.p.map(p => p.clone().add(i ? (arm === 'R' ? new V(-0.007, -0.001, 0.001) : new V(-0.005, -0.002, -0.001)) : new V(0.005 * inw, 0, -0.004))), r: f.r * 0.66 } : { p: f.p, r: f.r * 0.92 }).forEach((f, i) => { out.at.push(f.p[1].clone().lerp(f.p[2], 0.5)); for (let k = i === 4 ? 1 : 0; k < 3; k++) add(f.p[k], k === 2 ? f.p[3].clone().lerp(f.p[2], 0.15) : f.p[k + 1], f.r * ((k ? 0.86 : 0.7) - k * 0.05), f.r * (0.82 - k * 0.06), 2 + i * 3 + k, i); });
  return out;
}
// which bones carry a point of the arm: [i0, w0, i1, w1]
export function weigh(arm, v) {
  const D = rig(arm); let pd = 9; for (let i = 0; i < D.palm.length; i++) for (let j = i + 1; j < D.palm.length; j++) pd = Math.min(pd, seg(v, D.palm[i], D.palm[j]).d - D.pr);
  let best = null; D.F.forEach((f, i) => { for (let k = 0; k < 3; k++) { const s = seg(v, f.p[k], f.p[k + 1]); const e = s.d - f.r; if (!best || e < best.e) best = { e, i, k, t: s.t, L: s.L }; } });
  if (pd < best.e - 0.0015 && !(best.e < 0.001 && best.k > 0)) { const back = v.clone().sub(D.wrist), dir = arm === 'R' ? new V(-0.18, -0.6, -0.78) : new V(0.57, -0.65, -0.5); const w = sm(back.dot(dir.normalize()) / 0.045 + 0.35); return [0, 1 - w, 1, w]; }
  const d = v.clone().sub(D.wrist).dot((arm === 'R' ? new V(-0.18, -0.6, -0.78) : new V(0.57, -0.65, -0.5)).normalize()); if (d > 0.02) { const w = sm(d / 0.045 + 0.35); return [0, 1 - w, 1, w]; }
  const b = 2 + best.i * 3 + best.k, x = best.t * best.L, soft = 0.009; if (x < soft) { const w = sm((x + soft) / (2 * soft)); return [b, w, best.k ? b - 1 : 0, 1 - w]; } const e = best.L - x; if (best.k < 2 && e < soft) { const w = sm((e + soft) / (2 * soft)); return [b, w, b + 1, 1 - w]; } return [b, 1, b, 0];
}
// bend: 17 numbers (rad): [_, forearm, index x3, middle x3, ring x3, little x3, thumb x3]
const _m = new THREE.Matrix4(), _a = new THREE.Matrix4(), _q = new THREE.Quaternion(), _one = new V(1, 1, 1), _ax = new V(), _p = new V();
export class HandMesh extends THREE.SkinnedMesh {
  constructor(arm, geo, mat, mirror = false) {
    super(geo, mat); this.arm = arm; this.mirror = mirror; this.frustumCulled = false; this.matrixAutoUpdate = false; this.bindMode = THREE.DetachedBindMode; this.bend = new Float32Array(BONES); this.target = new Float32Array(BONES); this.scl = 1;
    const sk = new THREE.Skeleton(Array.from({ length: BONES }, () => new THREE.Bone())); sk.update = () => { this.solve(sk.boneMatrices); if (sk.boneTexture) sk.boneTexture.needsUpdate = true; }; this.bind(sk, new THREE.Matrix4()); this.mats = Array.from({ length: BONES }, () => new THREE.Matrix4());
  }
  computeBoundingSphere() { this.boundingSphere = new THREE.Sphere(new V(), 5); }
  use(arm, geo, mirror) { this.arm = arm; this.geometry = geo; this.mirror = !!mirror; }
  solve(out) {
    const D = rig(this.arm), M = this.mats, s = this.mirror ? -1 : 1; const turn = (m, par, j, ax, an) => { _p.set(j.x * s, j.y, j.z); _ax.set(ax.x, ax.y * s, ax.z * s); _q.setFromAxisAngle(_ax, an); m.compose(_p, _q, _one); _a.makeTranslation(-_p.x, -_p.y, -_p.z); m.multiply(_a); if (par) m.premultiply(par); };
    const gd = this.geometry.userData; if (gd.all) { let op = 0; for (let i = 5; i < 14; i++) op = Math.min(op, this.bend[i]); this.geometry.setDrawRange(0, op < -0.03 ? gd.open : gd.all); }
    M[0].identity(); turn(M[1], null, D.wrist, X, this.bend[1]); D.F.forEach((f, i) => { for (let k = 0; k < 3; k++) turn(M[2 + i * 3 + k], k ? M[1 + i * 3 + k] : null, f.p[k], f.ax, this.bend[2 + i * 3 + k]); });
    for (let i = 0; i < BONES; i++) M[i].toArray(out, i * 16);
  }
  ease(k) { for (let i = 0; i < BONES; i++) this.bend[i] += (this.target[i] - this.bend[i]) * k; }
}
const X = new V(1, 0, 0);
// set the target from a named pose blended in by k (0 closed on the weapon, 1 the pose)
export const POSES = { open: [0, 0, -0.1, -0.12, -0.1, -0.32, -0.5, -0.4, -0.36, -0.55, -0.42, -0.42, -0.6, -0.45, -0.35, -0.25, -0.15], loose: [0, 0, 0, -0.05, -0.05, -0.12, -0.15, -0.1, -0.12, -0.15, -0.1, -0.12, -0.15, -0.1, -0.1, -0.06, 0] };
export function poseTo(h, name, k) { const P = POSES[name]; for (let i = 0; i < BONES; i++) h.target[i] = P[i] * k; }
