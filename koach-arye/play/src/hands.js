// Hands that really hold the weapon. Every hand is modelled for the weapon it is on: the palm is laid against the grip or the
// handguard, each finger is bent joint by joint until it touches, the thumb goes round, and the result is turned into one smooth
// skin. Used by the soldiers, the enemies and the first-person view, so all three hold a weapon in the same way.
// Hand space (right hand): origin = wrist, +Z towards the fingertips, +Y back of the hand, +X thumb side. The left hand is the
// mirror image, worked out in a mirrored weapon space.
import * as THREE from 'three';
const V = THREE.Vector3;

const FING = [ // x at the knuckle, z of the knuckle, lengths, radius
  { x: 0.031, z: 0.090, L: [0.043, 0.026, 0.021], r: 0.0099 },
  { x: 0.0105, z: 0.095, L: [0.047, 0.029, 0.022], r: 0.0102 },
  { x: -0.0098, z: 0.092, L: [0.043, 0.027, 0.022], r: 0.0097 },
  { x: -0.0285, z: 0.084, L: [0.034, 0.021, 0.020], r: 0.0087 },
];
const PALM = 0.0155;   // half thickness of the palm

// ---------------- what there is to hold: boxes measured on each weapon ----------------
const SHAPE = { // procedural weapons: grip [half width, half depth], handguard [half width, half height, centre y relative to the anchor]
  x95: [0.0188, 0.0235, 0.0318, 0.0345, 0.05], mtar: [0.0188, 0.0235, 0.0318, 0.0345, 0.05], m4: [0.02, 0.0235, 0.031, 0.036, 0.045], ak: [0.02, 0.0235, 0.031, 0.036, 0.04], negev: [0.0178, 0.0225, 0.028, 0.033, 0.066],
  mag58: [0.0175, 0.0225, 0.021, 0.026, 0.02],
  galil: [0.0185, 0.022, 0.026, 0.043, 0.058], scar: [0.018, 0.022, 0.026, 0.044, 0.066], barrett: [0.0185, 0.022, 0.028, 0.043, 0.07],
  sniper: [0.02, 0.0235, 0.031, 0.041, 0.04], smg: [0.0168, 0.0225, 0.0275, 0.0245, 0.0705], uzi: [0.0178, 0.0215, 0.0225, 0.014, 0.021], shotgun: [0.0185, 0.022, 0.027, 0.028, 0.04], rpg: [0.0175, 0.021, 0.0175, 0.021, 0], pistol: [0.015, 0.021, 0.015, 0.021, 0], revolver: [0.0155, 0.0235, 0.015, 0.02, 0],
};
const box = (c, h, r = 0.006, lean = 0) => ({ c, h, r, cs: Math.cos(lean), sn: Math.sin(lean) });
function boxDist(b, x, y, z) {
  x -= b.c.x; y -= b.c.y; z -= b.c.z; const y2 = y * b.cs + z * b.sn, z2 = z * b.cs - y * b.sn;   // lean: the lower end goes back
  const qx = Math.abs(x) - b.h[0] + b.r, qy = Math.abs(y2) - b.h[1] + b.r, qz = Math.abs(z2) - b.h[2] + b.r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - b.r;
}
const slice = (pts, test) => { const a = pts.filter(test); if (a.length < 12) return null; const q = (k, f) => { const s = a.map(p => p[k]).sort((m, n) => m - n); return s[Math.min(s.length - 1, Math.floor(s.length * f))]; }; return { x0: q('x', 0.04), x1: q('x', 0.96), y0: q('y', 0.03), y1: q('y', 0.97), z0: q('z', 0.05), z1: q('z', 0.95), n: a.length }; };
function weaponPoints(w) {
  const pts = []; w.group.updateMatrixWorld(true); const inv = w.group.matrixWorld.clone().invert();
  w.group.traverse(o => { const a = o.isMesh && o.geometry?.attributes.position; if (!a) return; const m = inv.clone().multiply(o.matrixWorld); const st = Math.max(1, Math.floor(a.count / 14000)); for (let i = 0; i < a.count; i += st) pts.push(new V().fromBufferAttribute(a, i).applyMatrix4(m)); });
  return pts;
}
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
export function describe(w) {
  const pist = w.isPistol; const lean = pist ? 0.24 : 0.3; const S = SHAPE[w.type] || SHAPE.m4; const g = w.grip, f = w.fore; let gh = [S[0], S[1]], gc = g.clone(), fh = [S[2], S[3]], fc = new V(f.x, f.y + S[4], f.z), vert = null, bottom = null;
  if (w.glb || w.measured) {
    const P = weaponPoints(w);
    const s = slice(P, p => Math.abs(p.y - (g.y - 0.022)) < 0.014 && Math.abs(p.z - g.z) < 0.045 && Math.abs(p.x - g.x) < 0.04);
    if (s) { gh = [cl((s.x1 - s.x0) / 2, 0.013, 0.021), cl((s.z1 - s.z0) / 2, 0.018, 0.027)]; gc.set((s.x0 + s.x1) / 2, g.y, cl((s.z0 + s.z1) / 2, g.z - 0.02, g.z + 0.02)); }
    const t = slice(P, p => Math.abs(p.z - f.z) < 0.03 && Math.abs(p.x - f.x) < 0.05 && Math.abs(p.y - f.y) < 0.11);
    if (t) { fh = [cl((t.x1 - t.x0) / 2, 0.018, 0.036), cl((t.y1 - t.y0) / 2, 0.02, 0.045)]; fc.set((t.x0 + t.x1) / 2, t.y0 + fh[1], f.z); }
    if (w.vgrip) { const u = slice(P, p => Math.abs(p.y - f.y) < 0.02 && Math.abs(p.z - f.z) < 0.04 && Math.abs(p.x - f.x) < 0.035); vert = { c: u ? new V((u.x0 + u.x1) / 2, f.y, (u.z0 + u.z1) / 2) : f.clone(), h: u ? [cl((u.x1 - u.x0) / 2, 0.012, 0.02), cl((u.z1 - u.z0) / 2, 0.012, 0.022)] : [0.016, 0.018] }; }
  } else if (w.vgrip) vert = { c: f.clone().add(new V(0, 0.005, 0)), h: [0.015, 0.0175] };
  if (w.type === 'rpg' && !w.glb && !w.measured) vert = { c: f.clone(), h: [0.0175, 0.02] };
  return { pist, lean, gh, gc, fh, fc, vert, bottom };
}

// ---------------- pose ----------------
function frame(X, Y) { const Z = new V().crossVectors(X, Y).normalize(); return new THREE.Matrix4().makeBasis(X, Y, Z); }
// lays the hand on `at` with the given axes, slides it in until the palm touches, closes the fingers. Returns segments + matrix.
function hold(sdf, at, X, Y, o = {}) {
  const Z = new V().crossVectors(X, Y); const O = new V(); const pc = new V(o.px ?? 0, 0, o.pz ?? 0.066);
  const W = (p, out) => out.copy(O).addScaledVector(X, p.x).addScaledVector(Y, p.y).addScaledVector(Z, p.z); const t = new V(), t2 = new V();
  const d = (x, y, z) => { W(t.set(x, y, z), t2); return sdf(t2.x, t2.y, t2.z); };
  const pads = [[0.024, 0.075], [0, 0.08], [-0.022, 0.074], [0.012, 0.055], [-0.02, 0.045], [0.0, 0.04]];
  let k = 0.09; for (; k > -0.03; k -= 0.001) { O.copy(at).addScaledVector(Y, k).addScaledVector(X, -pc.x).addScaledVector(Z, -pc.z); let m = 1; for (const [x, z] of pads) m = Math.min(m, d(x, -PALM + 0.002, z)); if (m < 0) break; }
  O.addScaledVector(Y, 0.001);
  const segs = [];
  FING.forEach((f, i) => {
    let p = new V(f.x, 0.001, f.z), th = 0; const sp = (i - 1.4) * -0.045;
    if (i === 0 && o.trigger) { const c = o.trigger; for (let j = 0; j < 3; j++) { th += c[j]; const e = p.clone().add(new V(sp + 0.05, -Math.sin(th), Math.cos(th)).normalize().multiplyScalar(f.L[j])); segs.push({ a: p, b: e, r0: f.r * (1.06 - j * 0.08), r1: f.r * (0.98 - j * 0.09), part: j }); p = e; } return; }
    const max = [1.45, 1.8, 1.15];
    for (let j = 0; j < 3; j++) {
      const r = f.r * (1 - j * 0.07); let a = j === 0 ? -0.25 : 0.12, ok = a; const at2 = (ang, len) => new V(sp, -Math.sin(th + ang), Math.cos(th + ang)).normalize().multiplyScalar(len).add(p);
      const hit = (ang) => { for (const q of [0.55, 1]) { const e = at2(ang, f.L[j] * q); if (d(e.x, e.y, e.z) < r * 0.88) return true; } return false; };
      while (a < max[j] && !hit(a)) { ok = a; a += 0.035; } if (a >= max[j]) ok = o.loose ? max[j] * 0.75 : max[j] * 0.93;
      th += ok; const e = at2(0, f.L[j]); segs.push({ a: p, b: e, r0: f.r * (1.06 - j * 0.08), r1: f.r * (0.98 - j * 0.09), part: j }); p = e;
    }
  });
  // thumb: a chain of points pushed out of the weapon
  const push = (p, n, r) => { const q = p.clone(); for (let i = 0; i < 90 && d(q.x, q.y, q.z) < r; i++) q.addScaledVector(n, 0.001); return q; };
  const tn = (o.thumbDir || new V(0, -1, 0)); const tp = o.thumb || [[0.043, -0.024, 0.044], [0.041, -0.036, 0.072], [0.034, -0.040, 0.099]];
  const q0 = new V(0.030, -0.006, 0.022), q1 = push(new V(...tp[0]), tn, 0.0115), q2 = push(new V(...tp[1]), tn, 0.0108), q3 = push(new V(...tp[2]), tn, 0.0098);
  const fix = (a, b, l) => a.clone().add(b.clone().sub(a).setLength(l)); const a1 = fix(q0, q1, 0.044), a2 = fix(a1, q2, 0.034), a3 = fix(a2, q3, 0.028);
  segs.push({ a: q0, b: a1, r0: 0.0165, r1: 0.0122, part: 0 }, { a: a1, b: a2, r0: 0.0118, r1: 0.0108, part: 1 }, { a: a2, b: a3, r0: 0.0106, r1: 0.0092, part: 2 });
  return { M: new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(O), segs };
}

// ---------------- skin: smooth union of the bones -> mesh (surface nets) ----------------
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
function polygonize(segs, cell, look) {
  const caps = segs.map(s => { const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, dz = s.b.z - s.a.z; return [s.a.x, s.a.y, s.a.z, dx, dy, dz, 1 / Math.max(1e-9, dx * dx + dy * dy + dz * dz), s.r0, s.r1 - s.r0, s.part]; });
  const lo = [-0.052, -0.045, -0.046], hi = [0.05, 0.034, 0.105]; for (const s of segs) for (const p of [s.a, s.b]) ['x', 'y', 'z'].forEach((k, i) => { lo[i] = Math.min(lo[i], p[k] - 0.018); hi[i] = Math.max(hi[i], p[k] + 0.018); });
  const rb = (x, y, z, cx, cy, cz, hx, hy, hz, r) => { const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r; };
  let near = 0; // part of the closest bone: 0 palm and first joint, 1, 2
  const F = (x, y, z) => {
    // palm: slightly domed, narrower at the wrist
    const tz = Math.max(0, Math.min(1, z / 0.09)), wx = 0.031 + 0.012 * tz; let d = rb(x, y + (x * x) * 1.6, z, 0.0, 0.0, 0.05, wx, PALM * (1.02 - 0.12 * tz), 0.05, 0.0135); near = 0;
    { const e = Math.hypot((x - 0.026) / 1.0, (y + 0.011) / 0.8, (z - 0.033) / 1.6) - 0.0165; d = smin(d, e * 0.85, 0.012); const h = Math.hypot(x + 0.028, (y + 0.009) / 0.8, (z - 0.036) / 1.8) - 0.0145; d = smin(d, h * 0.85, 0.012); }
    { const r = Math.hypot(x / 1.12, y / 0.9) - 0.0285, q = Math.max(r, Math.abs(z + 0.012) - 0.022); d = smin(d, q, 0.012); }                      // wrist
    let best = d;
    for (let i = 0; i < caps.length; i++) { const c = caps[i]; const px = x - c[0], py = y - c[1], pz = z - c[2]; let t = (px * c[3] + py * c[4] + pz * c[5]) * c[6]; t = t < 0 ? 0 : t > 1 ? 1 : t; const e = Math.hypot(px - c[3] * t, py - c[4] * t, pz - c[5] * t) - c[7] - c[8] * t; if (e < best) { best = e; near = c[9] + t * 0.99; } d = smin(d, e, i % 3 === 0 || i > 11 ? 0.0075 : 0.0035); }
    return d;
  };
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / cell) + 2); const [nx, ny, nz] = n; const D = new Float32Array(nx * ny * nz).fill(1); const id = (i, j, k) => i + nx * (j + ny * k);
  const B = 4; for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) { // whole blocks far from the surface are skipped
    const c = F(lo[0] + (i + B / 2) * cell, lo[1] + (j + B / 2) * cell, lo[2] + (k + B / 2) * cell); const far = Math.abs(c) > cell * B * 1.35 + 0.004;
    for (let c2 = k; c2 < Math.min(nz, k + B); c2++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) D[id(a, b, c2)] = far ? c : F(lo[0] + a * cell, lo[1] + b * cell, lo[2] + c2 * cell); }
  const vi = new Int32Array(nx * ny * nz).fill(-1), P = [], I = []; const E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]]; const co = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let m = 0; for (let c = 0; c < 8; c++) { co[c] = D[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]; if (co[c] < 0) m |= 1 << c; } if (m === 0 || m === 255) continue;
    let x = 0, y = 0, z = 0, q = 0; for (const [a, b] of E) { if ((co[a] < 0) === (co[b] < 0)) continue; const t = co[a] / (co[a] - co[b]); x += (a & 1) + ((b & 1) - (a & 1)) * t; y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; z += (a >> 2) + ((b >> 2) - (a >> 2)) * t; q++; }
    vi[id(i, j, k)] = P.length / 3; P.push(lo[0] + (i + x / q) * cell, lo[1] + (j + y / q) * cell, lo[2] + (k + z / q) * cell);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = D[id(i, j, k)] < 0;
    const quad = (b, p, q, r, s) => { if (a === b) return; if (p < 0 || q < 0 || r < 0 || s < 0) return; if (a) I.push(p, q, r, p, r, s); else I.push(p, r, q, p, s, r); };
    quad(D[id(i + 1, j, k)] < 0, vi[id(i, j - 1, k - 1)], vi[id(i, j, k - 1)], vi[id(i, j, k)], vi[id(i, j - 1, k)]);
    quad(D[id(i, j + 1, k)] < 0, vi[id(i - 1, j, k - 1)], vi[id(i - 1, j, k)], vi[id(i, j, k)], vi[id(i, j, k - 1)]);
    quad(D[id(i, j, k + 1)] < 0, vi[id(i - 1, j - 1, k)], vi[id(i, j - 1, k)], vi[id(i, j, k)], vi[id(i - 1, j, k)]); }
  const N = new Float32Array(P.length), C = new Float32Array(P.length), U = new Float32Array(P.length / 3 * 2); const h = cell * 0.7, g = new THREE.Color(look.glove), s = new THREE.Color(look.skin), g2 = new THREE.Color(look.trim || look.glove), c = new THREE.Color();
  for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; let a = F(x + h, y, z) - F(x - h, y, z), b = F(x, y + h, z) - F(x, y - h, z), e = F(x, y, z + h) - F(x, y, z - h); const l = Math.hypot(a, b, e) || 1; a /= l; b /= l; e /= l; N[i] = a; N[i + 1] = b; N[i + 2] = e;
    F(x, y, z); const part = near; const skin = look.mode === 'bare' ? 1 : look.mode === 'full' ? 0 : part > 1.12 ? 1 : 0;
    // creases: the hollows between the fingers and at the joints are darker (how far the surface is from open space)
    const open = Math.max(0, Math.min(1, F(x + a * 0.007, y + b * 0.007, z + e * 0.007) / 0.007)); const joint = part > 0.5 ? 1 - 0.16 * Math.exp(-Math.pow((part % 1) / 0.09, 2)) : 1;
    c.copy(skin ? s : (b > 0.55 && z > 0.055 && z < 0.09 && Math.abs(x) < 0.032) || (z < 0.004 && z > -0.012) ? g2 : g); const sh = (0.42 + 0.58 * open) * joint; if (skin) { c.r *= 1.0; c.g *= 0.97 + 0.03 * open; c.b *= 0.94 + 0.06 * open; if (part > 2.55 && b * 0 + open > 0.9) c.lerp(new THREE.Color('#e9b8a0'), 0.18); }
    C[i] = c.r * sh; C[i + 1] = c.g * sh; C[i + 2] = c.b * sh; U[i / 3 * 2] = (Math.abs(b) > 0.6 ? x : y) * 26; U[i / 3 * 2 + 1] = z * 26; }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.BufferAttribute(C, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(U, 2)); geo.setIndex(I); return geo;
}
function mirror(geo) { for (const k of ['position', 'normal']) { const a = geo.attributes[k].array; for (let i = 0; i < a.length; i += 3) a[i] = -a[i]; } const I = geo.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } return geo; }

// ---------------- the holds of one weapon ----------------
const cache = new Map();
const MAG = { pistol: [0.013, 0.018] };
function poses(w) {
  if (w._poses) return w._poses; const D = describe(w); const out = {};
  const up = (l) => new V(0, Math.cos(l), Math.sin(l)); const grip = box(D.gc.clone().add(new V(0, -0.03, -0.009)), [D.gh[0], 0.055, D.gh[1]], 0.009, -D.lean); const body = box(new V(D.gc.x, D.gc.y + 0.075, D.gc.z + 0.03), [D.gh[0] + (D.pist ? 0 : 0.007), 0.034, 0.12], 0.006);
  const sR = (x, y, z) => Math.min(boxDist(grip, x, y, z), boxDist(body, x, y, z));
  const side = (l, a) => { const U = up(l); const Y = new V(-1, 0, 0).applyAxisAngle(U, a); return [U, Y]; };
  { const [X, Y] = side(D.lean, D.pist ? 0.02 : 0.08); out.R = hold(sR, D.gc.clone().add(new V(0, D.pist ? -0.012 : -0.016, 0.0)), X, Y, { pz: 0.071, trigger: [0.2, 0.42, 0.3] }); }
  const flip = (f) => (x, y, z) => f(-x, y, z); const mir = (v) => new V(-v.x, v.y, v.z);
  if (D.pist) {
    const wrap = box(D.gc.clone().add(new V(0, -0.034, 0.002)), [D.gh[0] + 0.0185, 0.052, D.gh[1] + 0.015], 0.02, -D.lean); const [X, Y] = side(D.lean, 0.5);
    out.L = hold(flip((x, y, z) => boxDist(wrap, x, y, z)), mir(D.gc).add(new V(0, -0.03, 0.004)), X, Y, { pz: 0.066, thumb: [[0.05, -0.012, 0.05], [0.056, -0.018, 0.08], [0.054, -0.024, 0.107]] });
  } else if (D.vert) {
    const v = box(D.vert.c.clone(), [D.vert.h[0], 0.06, D.vert.h[1]], 0.01, 0); const [X, Y] = side(0, 0.3); out.L = hold(flip((x, y, z) => boxDist(v, x, y, z)), mir(D.vert.c).add(new V(0, 0.0, 0)), X, Y, { pz: 0.068 });
  } else {
    const hg = box(D.fc, [D.fh[0], D.fh[1], 0.14], 0.012, 0); const rz = 0.22; const q = new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), -rz);
    const Y = new V(0, -1, 0).applyQuaternion(q), Z = new V(0.8, 0, 0.6).applyQuaternion(q), X = new V().crossVectors(Y, Z);
    out.L = hold(flip((x, y, z) => boxDist(hg, x, y, z)), mir(D.fc).add(new V(0, -D.fh[1], 0)), X, Y, { pz: 0.066, loose: true, thumbDir: new V(1, 0, 0), thumb: [[0.044, -0.01, 0.05], [0.046, -0.034, 0.066], [0.042, -0.056, 0.078]] });
  }
  { const mh = MAG[w.type] || (D.pist ? [0.013, 0.018] : [0.014, 0.031]); const m = w.mag; const b = box(m.clone(), [mh[0], 0.08, mh[1]], 0.006, 0); const [X, Y] = side(-0.1, 0.25); out.M = hold(flip((x, y, z) => boxDist(b, x, y, z)), mir(m).add(new V(0, D.pist ? -0.02 : -0.03, 0)), X, Y, { pz: 0.068 }); }
  for (const k of ['L', 'M']) { const S = new THREE.Matrix4().makeScale(-1, 1, 1); out[k].M = S.clone().multiply(out[k].M).multiply(S); out[k].left = true; }   // back to the real weapon space
  // direction from the wrist towards the hand (for the forearm)
  return (w._poses = out);
}
export const LOOKS = { hero: { glove: '#454136', trim: '#1c1b18', skin: '#b98460', mode: 'full' }, black: { glove: '#17181a', trim: '#232527', skin: '#b98460', mode: 'half' }, tan: { glove: '#4a4130', trim: '#2b2822', skin: '#b98460', mode: 'full' }, green: { glove: '#33372a', trim: '#23261d', skin: '#b98460', mode: 'full' } };
const lookKey = (l) => l.glove + l.skin + l.mode;
// {R, L, M}: {geo, M (weapon space)}; M = the left hand on the magazine
export function weaponHands(w, look, fine = false) {
  const key = (w.handKey || w.type) + '|' + lookKey(look) + '|' + fine; let e = cache.get(key); if (e) return e;
  const P = poses(w); e = {}; for (const k of ['R', 'L', 'M']) { const g = polygonize(P[k].segs, fine || 0.0052, look); e[k] = { geo: P[k].left ? mirror(g) : g, M: P[k].M }; } cache.set(key, e); return e;
}
// an empty hand hanging loosely
export function looseHand(look, left) {
  const key = 'loose|' + lookKey(look) + left; let e = cache.get(key); if (e) return e; const segs = [];
  FING.forEach((f, i) => { let p = new V(f.x, 0.001, f.z), th = 0; const c = [0.35 + i * 0.05, 0.5 + i * 0.05, 0.3]; for (let j = 0; j < 3; j++) { th += c[j]; const q = p.clone().add(new V((i - 1.4) * -0.05, -Math.sin(th), Math.cos(th)).normalize().multiplyScalar(f.L[j])); segs.push({ a: p, b: q, r0: f.r * (1.06 - j * 0.08), r1: f.r * (0.98 - j * 0.09), part: j }); p = q; } });
  const T = [[0.030, -0.006, 0.022], [0.048, -0.018, 0.058], [0.047, -0.030, 0.088], [0.041, -0.039, 0.113]].map(a => new V(...a)); [[0.0165, 0.0122], [0.0118, 0.0108], [0.0106, 0.0092]].forEach(([a, b], j) => segs.push({ a: T[j], b: T[j + 1], r0: a, r1: b, part: j }));
  const g = polygonize(segs, 0.0052, look); e = left ? mirror(g) : g; cache.set(key, e); return e;
}
