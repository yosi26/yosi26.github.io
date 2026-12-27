// Auto-rig the user's GLB characters onto the procedural humanoid skeleton.
// The GLB mesh is fitted to a real height, joint landmarks are found (from its own skeleton when it has one,
// otherwise from the geometry of an A-pose figure), every vertex gets smooth weights to the game's bones,
// and the game's IK animation then drives it. Enemies with a weapon modelled into their hands get an extra
// "weapon bone" so that weapon follows the aim direction.
import * as THREE from 'three';
import { lighter } from './lod.js';
import { person } from './gfxplus.js';
import { geoPreset } from './settings.js';
import { firstMesh } from './models.js';
import { looseHand } from './hands.js';

const V = THREE.Vector3;
// weapons modelled into enemy hands (model-space as exported): rear end, muzzle, gripping hand, "down" side, capsule radius
export const BAKED = {
  enemy1: { fat: 1.1, arms: { '-1': [[-0.2, 0.57, -0.1], [-0.27, 0.27, -0.09], [-0.37, 0.03, 0.01], [-0.4, -0.12, 0.07]], 1: [[0.23, 0.57, -0.1], [0.37, 0.26, -0.09], [0.46, 0.01, 0.02], [0.455, -0.15, 0.03]] }, rear: [-0.385, 0.16, 0.08], muzzle: [-0.28, -0.66, 0.17], grip: [-0.37, -0.06, 0.1], down: [-1, 0, 0], r: 0.115, kind: 'ak' },
  enemy2: { fat: 1.3, rear: [-0.64, 0.76, -0.07], muzzle: [0.64, 0.1, 0.3], grip: [-0.2, 0.4, 0.05], down: [0, -1, 0], r: 0.09, kind: 'rpg', arms: { '-1': [[-0.25, 0.6, -0.13], [-0.42, 0.33, -0.1], [-0.28, 0.38, 0.08], [-0.13, 0.39, 0.14]], 1: [[0.21, 0.6, -0.13], [0.24, 0.24, -0.13], [0.2, 0.25, 0.07], [0.13, 0.3, 0.16]] } },
  enemy3: { fat: 1.2, arms: { '-1': [[-0.11, 0.6, -0.3], [-0.23, 0.31, -0.27], [-0.34, 0.15, -0.16], [-0.35, 0.02, -0.07]], 1: [[0.4, 0.6, -0.3], [0.54, 0.3, -0.3], [0.62, 0.14, -0.18], [0.62, -0.06, -0.11]] }, rear: [-0.13, 0.23, -0.36], muzzle: [-0.68, -0.4, 0.48], grip: [-0.35, 0.12, -0.12], down: [0, -1, 0], r: 0.14, kind: 'lmg' },
  enemy4: { rear: [-0.3, 0.52, 0.09], muzzle: [0.46, -0.39, 0.34], grip: [-0.05, 0.25, 0.2], down: [0, -1, 0], r: 0.08, kind: 'sniper', arms: { '-1': [[-0.27, 0.58, -0.15], [-0.38, 0.27, -0.02], [-0.2, 0.27, 0.18], [-0.06, 0.24, 0.24]], 1: [[0.24, 0.58, -0.15], [0.32, 0.2, -0.05], [0.25, 0.08, 0.18], [0.2, 0.0, 0.24]] } },
};
const MESHY = { // joint name -> [bone key, side by x sign handled later]
  Hips: 'pelvis', Spine02: 'torso', Spine01: 'torso', Spine: 'torso', neck: 'torso', LeftShoulder: 'torso', RightShoulder: 'torso',
  Head: 'head', head_end: 'head', headfront: 'head',
  LeftArm: 'upperR', LeftForeArm: 'foreR', LeftHand: 'handR', RightArm: 'upperL', RightForeArm: 'foreL', RightHand: 'handL',
  LeftUpLeg: 'thighR', LeftLeg: 'shinR', LeftFoot: 'footR', LeftToeBase: 'footR', RightUpLeg: 'thighL', RightLeg: 'shinL', RightFoot: 'footL', RightToeBase: 'footL',
};

const THICK = { upper: 0.036, fore: 0.026, hand: 0.03, thigh: 0.045, shin: 0.032, torso: 0.075, pelvis: 0.07, head: 0.055, foot: 0.025 };
const NEXT = { pelvis: ['torso', 'thigh'], torso: ['pelvis', 'head', 'upper', 'thigh'], head: ['torso'], thigh: ['pelvis', 'shin', 'thigh', 'torso'], shin: ['thigh', 'foot'], foot: ['shin'], upper: ['torso', 'fore'], fore: ['upper', 'hand'], hand: ['fore'] };
function segDist(p, a, b) { const ab = _ab.subVectors(b, a); const t = Math.max(0, Math.min(1, _ap.subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq()))); return _ap.copy(a).addScaledVector(ab, t).distanceTo(p); }
const _ab = new V(), _ap = new V();

// landmarks of an A-pose figure (fitted: feet at y=0, facing +z) from its vertices
function geoLandmarks(pos, H, skip) {
  const n = pos.length / 3; const L = {};
  const mean = (test) => { let sx = 0, sy = 0, sz = 0, c = 0; for (let i = 0; i < n; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (test(x, y, z)) { sx += x; sy += y; sz += z; c++; } } return c ? new V(sx / c, sy / c, sz / c) : null; };
  for (const s of [-1, 1]) {
    const leg = (fy, band = 0.018) => mean((x, y) => Math.abs(y - fy * H) < band * H && x * s > 0.008 * H && Math.abs(x) < 0.15 * H);
    const th = leg(0.42) || new V(s * 0.065 * H, 0.42 * H, 0), kn = leg(0.27) || new V(s * 0.065 * H, 0.27 * H, 0), an = leg(0.075, 0.02) || new V(s * 0.065 * H, 0.06 * H, 0);
    L['hip' + s] = new V(th.x * 0.92, 0.475 * H, th.z);
    L['knee' + s] = new V(kn.x, 0.272 * H, kn.z);
    L['ankle' + s] = new V(an.x, 0.058 * H, an.z - 0.012 * H);
    L['toe' + s] = L['ankle' + s].clone().add(new V(0, -0.03 * H, 0.11 * H));
  }
  const tc = mean((x, y) => Math.abs(x) < 0.07 * H && y > 0.56 * H && y < 0.74 * H) || new V(0, 0.65 * H, 0);
  const hc = mean((x, y) => y > 0.885 * H) || new V(0, 0.93 * H, tc.z);
  L.torsoZ = tc.z; L.head = new V(hc.x * 0.5, 0.905 * H, hc.z);
  for (const s of [-1, 1]) {
    const sh = new V(s * 0.115 * H, 0.765 * H, tc.z); L['sh' + s] = sh;
    const P = (i) => new V(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const arm = []; for (let i = 0; i < n; i++) { const x = pos[i * 3], y = pos[i * 3 + 1]; if (x * s > 0.14 * H && y > 0.36 * H && y < 0.8 * H && !(skip && skip(P(i)))) arm.push(i); }
    let tip = new V(s * 0.27 * H, 0.42 * H, tc.z);
    if (arm.length > 30) { const ds = arm.map(i => [P(i).distanceTo(sh), i]).sort((a, b) => b[0] - a[0]); const k = Math.max(3, Math.floor(ds.length * 0.03)); tip = new V(); for (let j = 0; j < k; j++) tip.add(P(ds[j][1])); tip.divideScalar(k); }
    const dir = tip.clone().sub(sh); const len = dir.length(); dir.normalize();
    const along = (t0, t1) => { const c = new V(); let m = 0; for (const i of arm) { const p = P(i); const t = p.clone().sub(sh).dot(dir) / len; if (t >= t0 && t <= t1) { c.add(p); m++; } } return m > 4 ? c.divideScalar(m) : sh.clone().addScaledVector(dir, len * (t0 + t1) / 2); };
    L['elbow' + s] = along(0.42, 0.54); L['wrist' + s] = along(0.8, 0.86); L['tip' + s] = tip;
  }
  return L;
}

function skelLandmarks(src, M) { // from a Meshy-style skeleton (bind pose), mapped through fit matrix M
  const J = {}; for (const b of src.skeleton.bones) J[b.name] = new V().setFromMatrixPosition(b.matrixWorld).applyMatrix4(M);
  if (!J.Hips || !J.LeftArm) return null;
  const L = {};
  for (const [s, side] of [[1, 'Left'], [-1, 'Right']]) {
    L['hip' + s] = J[side + 'UpLeg']; L['knee' + s] = J[side + 'Leg']; L['ankle' + s] = J[side + 'Foot']; L['toe' + s] = J[side + 'ToeBase'];
    L['sh' + s] = J[side + 'Arm']; L['elbow' + s] = J[side + 'ForeArm']; L['wrist' + s] = J[side + 'Hand'];
    L['tip' + s] = J[side + 'Hand'].clone().add(J[side + 'Hand'].clone().sub(J[side + 'ForeArm']).normalize().multiplyScalar(0.09));
  }
  L.torsoZ = J.Spine.z; L.head = J.Head.clone().lerp(J.head_end || J.Head, 0.45);
  return L;
}

// h: Humanoid (bones in h.seg, all children of h.body). Returns true when the model was applied.
export function rigHumanoid(h, name, opts = {}) {
  const src = firstMesh(name); if (!src) return false;
  const geo = src.geometry.clone(); src.updateWorldMatrix(true, false);
  for (const k of Object.keys(geo.attributes)) { const at = geo.attributes[k]; if (at.isInterleavedBufferAttribute) { const c = new THREE.BufferAttribute(new Float32Array(at.count * at.itemSize), at.itemSize, at.normalized); for (let i = 0; i < at.count; i++) for (let j = 0; j < at.itemSize; j++) c.array[i * at.itemSize + j] = at.getComponent(i, j); geo.setAttribute(k, c); } }
  geo.applyMatrix4(src.isSkinnedMesh ? src.bindMatrix : src.matrixWorld);
  // ---- fit to height, feet on the ground ----
  geo.computeBoundingBox(); const bb = geo.boundingBox; const H = opts.height || 1.8; const s = H / (bb.max.y - bb.min.y);
  const M = new THREE.Matrix4().makeScale(s, s, s).premultiply(new THREE.Matrix4().makeTranslation(0, -bb.min.y * s, 0));
  geo.applyMatrix4(M);
  let pos = geo.attributes.position.array;
  let L = src.isSkinnedMesh ? skelLandmarks(src, M) : null; // joints are in world (bind) space like the vertices
  if (!L) {
    const b0 = opts.baked !== false ? BAKED[name] : null; let skip = null; if (b0) { const f = (a) => new V(...a).applyMatrix4(M), r0 = f(b0.rear), m0 = f(b0.muzzle); skip = (q) => segDist(q.clone(), r0, m0) < 0.055 * s * 1.0; }
    L = geoLandmarks(pos, H, skip);
    if (b0?.arms) for (const k of ['-1', '1']) ['sh', 'elbow', 'wrist', 'tip'].forEach((nm, i) => { L[nm + k] = new V(...b0.arms[k][i]).applyMatrix4(M); });
  }
  // center: hips midpoint at x=0,z=0
  const hc = L['hip-1'].clone().add(L['hip1']).multiplyScalar(0.5); const T = new V(-hc.x, 0, -hc.z);
  geo.translate(T.x, 0, T.z); pos = geo.attributes.position.array;
  for (const k of Object.keys(L)) if (L[k] instanceof V) L[k].add(T); L.torsoZ += T.z;
  // ---- dimensions for the IK animator ----
  const D = h.dim; const S = h.scale;
  const hipY = (L['hip-1'].y + L.hip1.y) / 2;
  const avg = (a, b) => (a + b) / 2, dist = (k1, k2) => avg(L[k1 + '-1'].distanceTo(L[k2 + '-1']), L[k1 + '1'].distanceTo(L[k2 + '1']));
  D.pelvisY = hipY + 0.04 * S; D.hipW = avg(Math.abs(L['hip-1'].x), Math.abs(L.hip1.x));
  D.thigh = dist('hip', 'knee'); D.shin = dist('knee', 'ankle'); D.ankleY = avg(L['ankle-1'].y, L.ankle1.y); D.footZ = avg(L['ankle-1'].z, L.ankle1.z);
  const torsoY = hipY + 0.08 * S; const shY = avg(L['sh-1'].y, L.sh1.y);
  D.chestH = shY - torsoY + 0.06 * S; D.shoulderW = avg(Math.abs(L['sh-1'].x), Math.abs(L.sh1.x)); D.shoulderZ = avg(L['sh-1'].z, L.sh1.z);
  D.upper = dist('sh', 'elbow'); D.fore = dist('elbow', 'wrist');
  D.neck = L.head.y - (torsoY + D.chestH) - 0.06 * S; D.headZ = L.head.z;
  // ---- bind pose of the game skeleton matching the model ----
  const seg = h.seg; const keys = Object.keys(seg); const B = {};
  const comp = (p, q) => new THREE.Matrix4().compose(p, q || new THREE.Quaternion(), new V(1, 1, 1));
  const along = (a, b) => new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), a.clone().sub(b).normalize());
  B.pelvis = comp(new V(0, hipY + 0.04 * S, 0)); B.torso = comp(new V(0, torsoY, 0)); B.head = comp(L.head);
  const segs = { pelvis: [new V(L['hip-1'].x, hipY, 0), new V(L.hip1.x, hipY, 0)], torso: [new V(0, hipY + 0.06 * H, L.torsoZ), new V(0, shY + 0.02 * H, L.torsoZ)], head: [new V(0, shY + 0.045 * H, L.head.z), new V(0, H * 0.99, L.head.z)] };
  for (const [s1, k] of [[-1, 'L'], [1, 'R']]) {
    const hip = L['hip' + s1], knee = L['knee' + s1], ank = L['ankle' + s1], sh = L['sh' + s1], el = L['elbow' + s1], wr = L['wrist' + s1];
    B['thigh' + k] = comp(hip, along(hip, knee)); B['shin' + k] = comp(knee, along(knee, ank)); B['foot' + k] = comp(ank);
    const qf = along(el, wr); B['upper' + k] = comp(sh, along(sh, el)); B['fore' + k] = comp(el, qf); B['hand' + k] = comp(wr, qf);
    segs['thigh' + k] = [hip, knee]; segs['shin' + k] = [knee, ank]; segs['foot' + k] = [ank, L['toe' + s1]];
    segs['upper' + k] = [sh, el]; segs['fore' + k] = [el, wr]; segs['hand' + k] = [wr, L['tip' + s1]];
  }
  const bones = keys.map(k => seg[k]); const inv = keys.map(k => B[k].clone().invert());
  // ---- optional weapon bone (weapon modelled into the hands) ----
  const bk = opts.baked !== false ? BAKED[name] : null; let wsel = null, wbind = null;
  if (bk) {
    const f = (a) => new V(...a).applyMatrix4(M).add(T);
    const rear = f(bk.rear), muz = f(bk.muzzle), grip = f(bk.grip); const r = bk.r * s;
    const zAx = muz.clone().sub(rear).normalize(); const dn = new V(...bk.down); const up = dn.clone().addScaledVector(zAx, -dn.dot(zAx)).normalize().negate(); const xAx = new V().crossVectors(up, zAx).normalize();
    const Fb = new THREE.Matrix4().makeBasis(xAx, up, zAx).setPosition(grip);
    wbind = Fb.clone().invert();
    wsel = { rear, muz, r };
  }
  // ---- weights ----
  const n = pos.length / 3; const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const onGun = new Uint8Array(n), hw = new Uint8Array(n), dom = new Array(n); const idx = {}; keys.forEach((k, i) => { idx[k] = i; });
  const srcJ = src.isSkinnedMesh && src.geometry.attributes.skinIndex ? { j: src.geometry.attributes.skinIndex, w: src.geometry.attributes.skinWeight, names: src.skeleton.bones.map(b => MESHY[b.name] || null) } : null;
  const tcx = (L['sh-1'].x + L.sh1.x) / 2, tw = Math.abs(L.sh1.x - L['sh-1'].x) / 2 * 0.7;
  const p = new V(); const segKeys = Object.keys(segs);
  for (let i = 0; i < n; i++) {
    p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    if (wsel) { const dw = segDist(p, wsel.rear, wsel.muz); if (dw < wsel.r) { let db = 1e9; for (const k of ['thighL', 'thighR', 'shinL', 'shinR', 'torso', 'pelvis', 'head']) db = Math.min(db, segDist(p, segs[k][0], segs[k][1])); let da = 1e9; for (const k of ['upperL', 'upperR', 'foreL', 'foreR']) da = Math.min(da, segDist(p, segs[k][0], segs[k][1])); if ((dw < db * 0.85 || dw < 0.025) && dw < da * 1.1) { onGun[i] = 1; si[i * 4] = idx.torso; sw[i * 4] = 1; continue; } } }
    let acc = null;
    if (srcJ) { // reuse the model's own skin weights, remapped to the game bones
      acc = new Map(); for (let c = 0; c < 4; c++) { const w = srcJ.w.getComponent(i, c); if (w <= 0) continue; const k = srcJ.names[srcJ.j.getComponent(i, c)]; if (!k) continue; acc.set(k, (acc.get(k) || 0) + w); }
      if (!acc.size) acc = null;
    }
    if (!acc) {
      acc = new Map(); const ds = [];
      for (const k of segKeys) { const sd = k.endsWith('L') ? -1 : k.endsWith('R') ? 1 : 0; if (sd && p.x * sd < -0.02 * H) continue; ds.push([segDist(p, segs[k][0], segs[k][1]), k]); }
      for (const q of ds) q[2] = q[0];
      if (wsel) for (const q of ds) { const fat = /^(upper|fore)/.test(q[1]) ? bk.fat || 1 : 1; const lim = q[1].startsWith('fore') ? 0.033 : q[1].startsWith('hand') ? 0.05 : q[1].startsWith('upper') ? 0.075 : 0; q[0] = Math.max(-0.02, q[2] - (THICK[q[1].replace(/[LR]$/, '')] || 0) * H * fat);   // distance from the outside of that part, not from the bone inside it
        if (wsel && q[1] === 'torso' && p.y > segs.torso[0].y - 0.03 * H && p.y < segs.torso[1].y) { const e = Math.hypot((p.x - tcx) / tw, (p.z - L.torsoZ) / (0.09 * H)); q[0] = (e - 1) * 0.09 * H; }
        if (lim && q[2] > lim * H * fat) q[0] += 0.5; }
      ds.sort((a, b) => a[0] - b[0]); const near = NEXT[ds[0][1].replace(/[LR]$/, '')]; const sd0 = /[LR]$/.exec(ds[0][1])?.[0]; const top = ds.filter((q, i) => !i || !wsel || (near.includes(q[1].replace(/[LR]$/, '')) && (!sd0 || !/[LR]$/.test(q[1]) || q[1].endsWith(sd0) || (q[1].startsWith('thigh') && ds[0][1].startsWith('thigh'))))).slice(0, 3); const e = 0.012 * H;
      for (const [d, k] of top) acc.set(k, 1 / Math.pow(Math.max(0, d) + e, 4));
    }
    const arr = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); let tot = 0; for (const [, w] of arr) tot += w;
    arr.forEach(([k, w], c) => { const ww = w / tot; if (ww < 0.04 && c > 0) return; si[i * 4 + c] = idx[k]; sw[i * 4 + c] = ww; });
    dom[i] = arr[0][0].replace(/[LR]$/, ''); if (arr[0][0] === 'handL' || arr[0][0] === 'handR') hw[i] = 1;
    const t2 = sw[i * 4] + sw[i * 4 + 1] + sw[i * 4 + 2] + sw[i * 4 + 3]; for (let c = 0; c < 4; c++) sw[i * 4 + c] /= t2;
  }
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'tangent'].includes(k)) geo.deleteAttribute(k);
  // the model's own hands are stiff and open, and a weapon modelled into them is glued to the clothes: both are cut off. The hands are
  // replaced by ones that close on the weapon (hands.js), and a real weapon model takes the place of the glued one.
  const ix = geo.index ? geo.index.array : null, tn = (ix ? ix.length : n) / 3, body = [];
  const far = (a, b, c) => { const q = (m, k) => m !== k && !NEXT[m].includes(k); return q(a, b) || q(b, c) || q(a, c); };   // cloth that joined an arm to a leg in the model's resting pose
  for (let t = 0; t < tn; t++) { const a = ix ? ix[t * 3] : t * 3, b = ix ? ix[t * 3 + 1] : t * 3 + 1, c = ix ? ix[t * 3 + 2] : t * 3 + 2; const g = onGun[a] + onGun[b] + onGun[c]; if (g) continue; if (wsel && far(dom[a], dom[b], dom[c])) continue; if (hw[a] && hw[b] && hw[c]) continue; body.push(a, b, c); }
  if (wsel) { // small loose bits of the old weapon that stayed in the air go too
    const key = new Map(), par = [], id = new Int32Array(n); for (let i = 0; i < n; i++) { const k = Math.round(pos[i * 3] * 2000) + '_' + Math.round(pos[i * 3 + 1] * 2000) + '_' + Math.round(pos[i * 3 + 2] * 2000); let v = key.get(k); if (v === undefined) { v = par.length; par.push(v); key.set(k, v); } id[i] = v; }
    const root = (v) => { while (par[v] !== v) v = par[v] = par[par[v]]; return v; }; for (let t = 0; t < body.length; t += 3) { const a = root(id[body[t]]); par[root(id[body[t + 1]])] = a; par[root(id[body[t + 2]])] = a; }
    const cnt = new Map(), nearGun = new Map(); for (let t = 0; t < body.length; t += 3) { const c = root(id[body[t]]); cnt.set(c, (cnt.get(c) || 0) + 1); p.set(pos[body[t] * 3], pos[body[t] * 3 + 1], pos[body[t] * 3 + 2]); if (segDist(p, wsel.rear, wsel.muz) < wsel.r * 1.7) nearGun.set(c, 1); }
    let o = 0; for (let t = 0; t < body.length; t += 3) { const c = root(id[body[t]]); if (nearGun.has(c) && cnt.get(c) < tn * 0.05) continue; body[o++] = body[t]; body[o++] = body[t + 1]; body[o++] = body[t + 2]; } body.length = o;
  }
  geo.setIndex(body);
  // size of the wrist and colour of the old hand, for the new ones
  { let rs = [], uvs = []; for (const s1 of [-1, 1]) { const el = L['elbow' + s1], wr = L['wrist' + s1], ax = wr.clone().sub(el).normalize(), q = new V(); for (let i = 0; i < n; i += 2) { if (onGun[i]) continue; q.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).sub(wr); const t = q.dot(ax); if (Math.abs(t) < 0.02 * H && q.lengthSq() < 0.0064) rs.push(Math.sqrt(q.lengthSq() - t * t)); if (hw[i] && geo.attributes.uv && uvs.length < 400) uvs.push(geo.attributes.uv.getX(i), geo.attributes.uv.getY(i)); } }
    rs.sort((a, b) => a - b); h.wristRad = Math.max(0.027, Math.min(0.044, rs.length ? rs[Math.floor(rs.length * 0.7)] : 0.034)); h.handLook = lookOf(name, src.material.map, uvs); }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.computeBoundingSphere();
  // ---- swap the procedural body for the model ----
  for (const c of [...h.body.children]) if (c.isSkinnedMesh) { h.body.remove(c); c.geometry.dispose(); }
  const skel = new THREE.Skeleton(bones, inv);
  const lite = (geoPreset() === 'mobile' || geoPreset() === 'low') && name !== 'hero_run'; const mat = person(src.material); const sm = new THREE.SkinnedMesh(lite ? lighter(geo, 0.011) : geo, mat); sm.bind(skel, new THREE.Matrix4()); sm.frustumCulled = false; sm.castShadow = true; sm.receiveShadow = true;
  // loose hands and wrists on the bones; the hands that hold the weapon travel with the weapon
  h.loose = {}; for (const k of ['L', 'R']) { const hm = new THREE.Mesh(lighter(looseHand(h.handLook, k === 'R'), geoPreset() === 'mobile' || geoPreset() === 'low' ? 0.0085 : 0.0036), handMat()); hm.rotation.set(Math.PI / 2, k === 'L' ? -Math.PI / 2 : Math.PI / 2, 0, 'YXZ'); hm.castShadow = true; seg['hand' + k].add(hm); h.loose[k] = hm;
    const r0 = h.wristRad * 1.04; const cg = new THREE.CylinderGeometry(r0, 0.0285, 0.055, 14, 1); const cm = new THREE.Mesh(cg, cuffMat(h.handLook)); cm.position.y = -D.fore + 0.006; cm.castShadow = true; seg['fore' + k].add(cm); }
  h.body.add(sm); h.skeleton = skel; h.modelMesh = sm; h.model = name; h.modelH = H;
  if (h.nvg) h.nvg.position.set(0, (L.head.y - shY) * 0.15, 0.03);
  return true;
}

let _hm = null; export const handMat = () => _hm || (_hm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }));
const _cm = new Map(); const cuffMat = (l) => { const c = l.mode === 'bare' ? l.skin : l.glove; if (!_cm.has(c)) _cm.set(c, new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.9 })); return _cm.get(c); };
// glove or skin colour, read from the model's own picture
const _lk = {}; function lookOf(name, map, uvs) {
  if (_lk[name]) return _lk[name]; let c = [40, 38, 34]; try { const im = map.image, S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, S, S); const d = x.getImageData(0, 0, S, S).data; const a = [[], [], []];
    for (let i = 0; i < uvs.length; i += 2) { const u = ((uvs[i] % 1) + 1) % 1, v = ((uvs[i + 1] % 1) + 1) % 1; const o = ((map.flipY ? 1 - v : v) * (S - 1) | 0) * S + (u * (S - 1) | 0); for (let k = 0; k < 3; k++) a[k].push(d[o * 4 + k]); } if (a[0].length > 8) c = a.map(l => l.sort((p, q) => p - q)[l.length >> 1]); } catch (e) { }
  const hex = (q) => '#' + q.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); const bare = c[0] > 105 && c[0] > c[2] * 1.3; return (_lk[name] = bare ? { glove: hex(c), skin: hex(c), mode: 'bare' } : { glove: hex(c.map(v => v * 1.05 + 4)), trim: hex(c.map(v => v * 0.6)), skin: '#b98460', mode: 'full' });
}
