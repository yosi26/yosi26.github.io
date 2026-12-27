// The soldier's own arms: gloves, straps and folded sleeves, cut out of the detailed first-person rifle model that ships with the
// game, so every weapon is held by the same real pair of arms. Everything is measured in that rifle's own frame:
// r = to the right, u = up, a = towards the muzzle.
import * as THREE from 'three';
import { MODELS } from './models.js';
import { describe } from './hands.js';
import { weigh, filling } from './handrig.js';
const V = THREE.Vector3; const K = 0.66;      // model units to metres
const A = new V(-1, 0.26, 0.22).normalize(), U = new V(0, 1, 0).addScaledVector(A, -A.y).normalize(), R = new V().crossVectors(A, U);
const inb = (p, b) => p.x > b[0] && p.x < b[1] && p.y > b[2] && p.y < b[3] && p.z > b[4] && p.z < b[5];
const GUN = [[0, 0.138, -1, -0.121, -0.27, 0.1], [0, 0.108, 0.077, 0.5, 0.04, 0.7], [-0.02, 0.2, 0.05, 0.5, -0.29, 0.06], [0.02, 0.085, -0.25, 0.09, -0.075, 0.062], [0.015, 0.1, -0.02, 0.5, -0.6, -0.31], [0.015, 0.082, -0.09, 0, -0.6, -0.445], [0.035, 0.075, -0.012, 0.06, -0.12, -0.05]];
let base = null;
function cut() { // the two arms as triangle soups in the rifle's frame, or null when the file is missing
  if (base !== null) return base; const M = MODELS.viewm4; if (!M) return null; const src = M.scene || M; let mesh = null; src.updateMatrixWorld(true); src.traverse(o => { if (o.isMesh && !mesh) mesh = o; }); if (!mesh) return (base = false);
  const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv, I = g.index.array; const n = P.count, p = [], q = []; const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < n; i++) { const v = new V().fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld); p.push(new V(v.dot(R), v.dot(U), v.dot(A))); const m = new V().fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); q.push(new V(m.dot(R), m.dot(U), m.dot(A))); }
  const key = new Map(), w = new Int32Array(n); p.forEach((v, i) => { const k = Math.round(v.x * 2000) + ',' + Math.round(v.y * 2000) + ',' + Math.round(v.z * 2000); if (!key.has(k)) key.set(k, key.size); w[i] = key.get(k); });
  const c = new V(), side = { L: [], R: [] };
  for (let i = 0; i < I.length; i += 3) { c.copy(p[I[i]]).add(p[I[i + 1]]).add(p[I[i + 2]]).divideScalar(3); if (c.y > 0.2 || c.z > 0.3 || GUN.some(b => inb(c, b))) continue; if (c.z > -0.2 && (c.x < 0.02 || c.z > 0.03)) side.L.push(i); else if (c.z < -0.098) side.R.push(i); }
  const out = {}, used = new Set();
  for (const s of ['L', 'R']) { // keep the arm itself, drop crumbs of the rifle
    const par = Array.from({ length: key.size }, (_, i) => i); const f = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; }; for (const i of side[s]) { const a = f(w[I[i]]); par[f(w[I[i + 1]])] = a; par[f(w[I[i + 2]])] = f(a); }
    const cnt = new Map(); for (const i of side[s]) { const a = f(w[I[i]]); cnt.set(a, (cnt.get(a) || 0) + 1); } const top = [...cnt].sort((a, b) => b[1] - a[1])[0][0];
    const list = side[s].filter(i => f(w[I[i]]) === top), map = new Map(), pos = [], nor = [], uv = [], idx = [];
    for (const i of list) used.add(i); for (const i of list) for (let k = 0; k < 3; k++) { const j = I[i + k]; if (!map.has(j)) { map.set(j, pos.length / 3); pos.push(p[j].x, p[j].y, p[j].z); nor.push(q[j].x, q[j].y, q[j].z); uv.push(T.getX(j), T.getY(j)); } idx.push(map.get(j)); }
    out[s] = { pos, nor, uv, idx };
  }
  // the rifle without its arms, and its magazine on its own
  { const gun = [], mg = []; for (let i = 0; i < I.length; i += 3) { if (used.has(i)) continue; c.copy(p[I[i]]).add(p[I[i + 1]]).add(p[I[i + 2]]).divideScalar(3); (c.y < 0.075 && c.y > -0.2 && c.z > -0.075 && c.z < 0.062 && c.x > 0.018 && c.x < 0.09 ? mg : gun).push(I[i], I[i + 1], I[i + 2]); } out.rifle = { src: mesh, gun, mag: mg }; }
  const m = mesh.material.clone(); m.metalness = Math.min(m.metalness ?? 0, 0.2); m.roughness = Math.max(m.roughness ?? 1, 0.7); m.envMapIntensity = 0.35; m.side = THREE.DoubleSide; out.mat = m;
  return (base = out);
}
// geometry around an anchor, in weapon axes (+x is the soldier's left, +y up, +z forward)
function make(arm, at, o = {}) {
  const B = base[arm], n = B.pos.length / 3, P = new Float32Array(n * 3), N = new Float32Array(n * 3); const dir = arm === 'R' ? new V(0.18, -0.6, -0.78).normalize() : new V(-0.57, -0.65, -0.5).normalize(), from = arm === 'R' ? new V(0.12, -0.06, -0.31) : new V(-0.05, -0.02, 0.05); const t0 = arm === 'R' ? 0.1 : 0.2;
  const flip = o.mirror ? -1 : 1, v = new V(); const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), c = new V(); // which finger joint moves each point
  for (let i = 0; i < n; i++) {
    v.set(B.pos[i * 3], B.pos[i * 3 + 1], B.pos[i * 3 + 2]); const W = weigh(arm, c.set(-(v.x - at.x) * K, (v.y - at.y) * K, (v.z - at.z) * K)); si[i * 4] = W[0]; sw[i * 4] = W[1]; si[i * 4 + 1] = W[2]; sw[i * 4 + 1] = W[3]; const t = v.clone().sub(from).dot(dir); if (t > t0) v.addScaledVector(dir, (t - t0) * 3.2);    // the sleeve goes on past the end of the model
    let x = v.x - at.x; if (o.wide) x += Math.tanh(x / 0.02) * o.wide * Math.max(0, 1 - Math.max(0, t) / 0.1);                                                // open or close the hand on a wider or slimmer handguard
    P[i * 3] = -x * K * flip; P[i * 3 + 1] = (v.y - at.y) * K; P[i * 3 + 2] = (v.z - at.z) * K; N[i * 3] = -B.nor[i * 3] * flip; N[i * 3 + 1] = B.nor[i * 3 + 1]; N[i * 3 + 2] = B.nor[i * 3 + 2];
  }
  const main = (i) => sw[i * 4] >= sw[i * 4 + 1] ? si[i * 4] : si[i * 4 + 1], lvl = (b) => b < 2 ? 0 : (b - 2) % 3 + 1, fin = (b) => b < 2 ? -1 : (b - 2) / 3 | 0;
  const joined = (a, b) => { const x = main(a), y = main(b); if (x === y || x < 2 && y < 2) return true; const d = Math.abs(lvl(x) - lvl(y)); if (fin(x) === fin(y)) return d <= 1; if (fin(x) < 0 || fin(y) < 0) return d <= 1; return d <= 1 && fin(x) < 4 && fin(y) < 4 && lvl(x) + lvl(y) <= 3; };
  // skin that only touches (a fingertip on the palm) goes last, so it can be left out while the hand is open; soft fingers fill the inside
  const I = [], last = []; const tri = (l, a, b, d) => flip < 0 ? l.push(b, a, d) : l.push(a, b, d); for (let i = 0; i < B.idx.length; i += 3) { const [a, b, d] = [B.idx[i], B.idx[i + 1], B.idx[i + 2]]; tri(joined(a, b) && joined(b, d) && joined(a, d) ? I : last, a, b, d); }
  const E = filling(arm), pos = [...P], nor = [...N], uv = [...B.uv], ix = [...si], we = [...sw]; const dark = []; for (const f of E.at) { let bd = 9, bi = 0; for (let i = 0; i < n; i++) { const d = Math.hypot(P[i * 3] * flip - f.x, P[i * 3 + 1] - f.y, P[i * 3 + 2] - f.z); if (d < bd) { bd = d; bi = i; } } dark.push(bi); }
  E.v.forEach((e) => { let x = e.p.x; if (o.wide) x -= Math.tanh(-(x / K) / 0.02) * o.wide * K; pos.push(x * flip, e.p.y, e.p.z); nor.push(e.n.x * flip, e.n.y, e.n.z); const q = dark[e.f]; uv.push(B.uv[q * 2], B.uv[q * 2 + 1]); ix.push(e.b, 0, 0, 0); we.push(1, 0, 0, 0); }); for (let i = 0; i < E.i.length; i += 3) tri(I, n + E.i[i], n + E.i[i + 1], n + E.i[i + 2]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(ix, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(we, 4)); g.userData.open = I.length; g.userData.all = I.length + last.length; for (const q of last) I.push(q); g.setIndex(I); return g;
}
const cache = new Map(); const FIST = new V(0.055, -0.03, -0.167), GUARD = new V(0.055, 0.076, 0.165);
const T = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V(s, s, s));
export const _dbg = () => { cut(); return { base, make, FIST, GUARD, K }; };
export function fighterHands(w) {
  if (!cut()) return null; const key = w.handKey || w.type; let e = cache.get(key); if (e) return e; if (w.realRifle) { e = { mat: base.mat, R: { geo: make('R', FIST), M: T(0, 0, 0) }, L: w.vgrip ? { geo: cache.get('fistL') || cache.set('fistL', make('R', FIST, { mirror: true })).get('fistL'), mirror: true, arm: 'R', M: T(0, w.fore.y + 0.012, w.fore.z) } : { geo: make('L', GUARD), M: T(0, (GUARD.y - FIST.y) * K, (GUARD.z - FIST.z) * K) } }; const fl = cache.get('fistL') || cache.set('fistL', make('R', FIST, { mirror: true })).get('fistL'); e.M = { geo: fl, mirror: true, arm: 'R', M: T(0, 0.0, 0.112, 0.1) }; cache.set(key, e); return e; }
  const D = describe(w); e = { mat: base.mat };
  e.R = { geo: make('R', FIST), M: T(D.gc.x, D.gc.y - 0.03, D.gc.z) };
  const fistL = cache.get('fistL') || cache.set('fistL', make('R', FIST, { mirror: true })).get('fistL');
  if (D.pist) { // two-handed pistol grip: the right hand high on the grip, the left one wrapped over its fingers from the front
    e.R.M = T(D.gc.x, D.gc.y - 0.028, D.gc.z + 0.002, 0.1, 0, 0, 0.84); e.L = { geo: make('L', GUARD, { wide: -0.012 }), M: T(D.gc.x + 0.006, D.gc.y - 0.064, D.gc.z + 0.004, -0.35, 0.1, 0.1, 0.86) }; e.pist = true; }
  else if (D.vert) e.L = { geo: fistL, mirror: true, arm: 'R', M: T(D.vert.c.x, D.vert.c.y - 0.012, D.vert.c.z) };
  else e.L = { geo: make('L', GUARD, { wide: Math.max(-0.02, Math.min(0.02, D.fh[0] / K - 0.043)) }), M: T(D.fc.x, D.fc.y - D.fh[1], D.fc.z) };
  const m = w.mag || w.fore; e.M = { geo: fistL, mirror: true, arm: 'R', M: T(m.x, m.y - (D.pist ? 0.03 : 0.01), m.z + 0.004, D.pist ? 0 : -0.1) };
  cache.set(key, e); return e;
}

// the detailed rifle with its arms taken off, in the usual weapon frame (origin in the firing hand): body, back-up sights and magazine apart
export function rifleParts(ext = 0) {
  if (!cut()) return null; const k = 'rifle' + ext; if (cache.has(k)) return cache.get(k); const D = base.rifle, G = D.src.geometry, PA = G.attributes.position, NA = G.attributes.normal, T2 = G.attributes.uv, mw = D.src.matrixWorld, nm = new THREE.Matrix3().getNormalMatrix(mw); const v = new V(), t = [new V(), new V(), new V()], set = { body: [], irons: [], mag: [] };
  const put = (list, name) => { for (let i = 0; i < list.length; i += 3) { let r = 0, u = 0, a = 0; for (let q = 0; q < 3; q++) { v.fromBufferAttribute(PA, list[i + q]).applyMatrix4(mw); t[q].set(v.dot(R), v.dot(U), v.dot(A)); r += t[q].x / 3; u += t[q].y / 3; a += t[q].z / 3; }
    if (u > 0.193 && r < 0.104 && a > -0.078 && a < 0.105) continue; const to = set[name || (u > 0.195 && a < -0.14 && a > -0.23 ? 'irons' : 'body')]; for (let q = 0; q < 3; q++) { const z = t[q].z + ext * Math.max(0, Math.min(1, (t[q].z - 0.385) / 0.02)); v.fromBufferAttribute(NA, list[i + q]).applyMatrix3(nm).normalize(); to.push([-(t[q].x - FIST.x) * K, (t[q].y - FIST.y) * K, (z - FIST.z) * K, -v.dot(R), v.dot(U), v.dot(A), T2.getX(list[i + q]), T2.getY(list[i + q])]); } } };
  put(D.gun); put(D.mag, 'mag'); const out = {}; for (const n in set) { const g = new THREE.BufferGeometry(), l = set[n]; g.setAttribute('position', new THREE.Float32BufferAttribute(l.flatMap(q => q.slice(0, 3)), 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(l.flatMap(q => q.slice(3, 6)), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(l.flatMap(q => q.slice(6)), 2)); out[n] = g; }
  cache.set(k, out); return out;
}
