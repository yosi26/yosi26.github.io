// Painted skins and spare parts for the weapons that are built in code.
//  skin(): colour, relief and gloss drawn for one weapon from its real outline: seams, pins, screws, ribs, lettering, scuffs and
//          worn edges, with separate rows for the left side, the right side and the top.
//  part(): the holographic sight, magazine and barrel of the detailed rifle model, reused on the other weapons.
import * as THREE from 'three';
import { MODELS } from './models.js';
import { fbm } from './sprites.js';
import { RNG } from './util.js';
import { geoPreset } from './settings.js';
const V = THREE.Vector3; const cache = new Map();
const ROW = [[0, 0.375], [0.375, 0.375], [0.75, 0.25]];
export function skin(id, o, draw) { // o: z0, z1, y0, y1, base colour, outline, rough, metal
  const small = geoPreset() === 'mobile' || geoPreset() === 'low'; const S = (small ? 1024 : 2048) * (o.size || 1), key = id + S; if (cache.has(key)) return cache.get(key);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; }; const C = mk(), H = mk(), c = C.getContext('2d'), h = H.getContext('2d'); const r = new RNG(id.length * 31 + id.charCodeAt(0));
  c.fillStyle = o.base; c.fillRect(0, 0, S, S); h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, S, S); const W = o.z1 - o.z0, T = o.y1 - o.y0;
  for (let row = 0; row < 3; row++) {
    const oy = ROW[row][0] * S, hh = ROW[row][1] * S; const X = (z) => (z - o.z0) / W * S, Y = row < 2 ? (y) => oy + (o.y1 - y) / T * hh : (x) => oy + (0.5 - x / 0.1) * hh, px = S / W, py = row < 2 ? hh / T : hh / 0.1;
    for (const q of [c, h]) { q.save(); q.beginPath(); q.rect(0, oy, S, hh); q.clip(); }
    const both = (f) => { f(c, false); f(h, true); };
    const path = (q, pts, close) => { q.beginPath(); pts.forEach(([z, y], i) => i ? q.lineTo(X(z), Y(y)) : q.moveTo(X(z), Y(y))); if (close) q.closePath(); };
    const D = {
      row, left: row === 0, top: row === 2,
      seam(pts, w = 0.0011) { both((q, hi) => { path(q, pts); q.lineJoin = 'round'; q.lineWidth = w * px * (hi ? 1 : 2.4); q.strokeStyle = hi ? 'rgb(40,40,40)' : 'rgba(0,0,0,0.35)'; q.stroke(); if (!hi) { q.lineWidth = w * px; q.strokeStyle = 'rgba(0,0,0,0.8)'; q.stroke(); q.save(); q.translate(0, w * py * 0.9); q.lineWidth = w * px * 0.6; q.strokeStyle = 'rgba(255,255,255,0.13)'; path(q, pts); q.stroke(); q.restore(); } }); },
      plate(pts, up = 1, tint = 0) { path(h, pts, true); h.fillStyle = up > 0 ? `rgb(${128 + up * 60},${128 + up * 60},${128 + up * 60})` : `rgb(${128 + up * 60},${128 + up * 60},${128 + up * 60})`; h.fill(); path(c, pts, true); if (tint) { c.fillStyle = tint > 0 ? `rgba(255,255,255,${tint})` : `rgba(0,0,0,${-tint})`; c.fill(); } c.lineWidth = 0.0012 * px; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.stroke(); c.save(); c.translate(0, -0.0009 * py); path(c, pts, true); c.lineWidth = 0.0006 * px; c.strokeStyle = 'rgba(255,255,255,0.2)'; c.stroke(); c.restore(); },
      hole(z, y, a, b = a) { both((q, hi) => { q.beginPath(); q.ellipse(X(z), Y(y), a * px, b * py, 0, 0, 6.3); q.fillStyle = hi ? 'rgb(10,10,10)' : '#050505'; q.fill(); if (!hi) { q.lineWidth = 0.0007 * px; q.strokeStyle = 'rgba(255,255,255,0.22)'; q.stroke(); } }); },
      slot(z, y, a, b) { both((q, hi) => { q.beginPath(); q.roundRect(X(z) - a * px / 2, Y(y) - b * py / 2, a * px, b * py, Math.min(a * px, b * py) / 2); q.fillStyle = hi ? 'rgb(12,12,12)' : '#060606'; q.fill(); if (!hi) { q.lineWidth = 0.0008 * px; q.strokeStyle = 'rgba(255,255,255,0.2)'; q.stroke(); } }); },
      pin(z, y, a = 0.0032) { both((q, hi) => { const g = q.createRadialGradient(X(z) - a * px * 0.3, Y(y) - a * py * 0.3, 0, X(z), Y(y), a * px * 1.25); if (hi) { g.addColorStop(0, 'rgb(215,215,215)'); g.addColorStop(0.75, 'rgb(180,180,180)'); g.addColorStop(0.85, 'rgb(40,40,40)'); g.addColorStop(1, 'rgb(128,128,128)'); } else { g.addColorStop(0, '#8b8e91'); g.addColorStop(0.7, '#4c4f52'); g.addColorStop(0.82, '#080808'); g.addColorStop(1, 'rgba(0,0,0,0)'); } q.fillStyle = g; q.beginPath(); q.ellipse(X(z), Y(y), a * px * 1.25, a * py * 1.25, 0, 0, 6.3); q.fill(); q.lineWidth = 0.0009 * px; q.strokeStyle = hi ? 'rgb(60,60,60)' : 'rgba(0,0,0,0.75)'; q.beginPath(); const t = z * 40; q.moveTo(X(z) - Math.cos(t) * a * px * 0.7, Y(y) - Math.sin(t) * a * py * 0.7); q.lineTo(X(z) + Math.cos(t) * a * px * 0.7, Y(y) + Math.sin(t) * a * py * 0.7); q.stroke(); }); },
      ribs(z0, z1, y0, y1, n, slant = 0) { for (let i = 0; i < n; i++) { const z = z0 + (z1 - z0) * (i + 0.5) / n; both((q, hi) => { q.beginPath(); q.moveTo(X(z - slant / 2), Y(y0)); q.lineTo(X(z + slant / 2), Y(y1)); q.lineCap = 'round'; q.lineWidth = Math.abs(z1 - z0) / n * 0.5 * px; q.strokeStyle = hi ? 'rgb(35,35,35)' : 'rgba(0,0,0,0.62)'; q.stroke(); if (!hi) { q.save(); q.translate(q.lineWidth * 0.55, 0); q.lineWidth *= 0.16; q.strokeStyle = 'rgba(255,255,255,0.17)'; q.stroke(); q.restore(); } }); } },
      stipple(pts) { c.save(); h.save(); path(c, pts, true); c.clip(); path(h, pts, true); h.clip(); const xs = pts.map(p => X(p[0])), ys = pts.map(p => Y(p[1])), a = Math.min(...xs), b = Math.max(...xs), d = Math.min(...ys), e = Math.max(...ys), st = 0.0021 * px; for (let y = d, k = 0; y < e; y += st * 0.86, k++) for (let x = a + (k % 2) * st / 2; x < b; x += st) { const jx = x + (r.next() - 0.5) * st * 0.3, jy = y + (r.next() - 0.5) * st * 0.3; h.fillStyle = 'rgb(205,205,205)'; h.fillRect(jx, jy, st * 0.5, st * 0.5); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(jx, jy + st * 0.45, st * 0.6, st * 0.3); } c.restore(); h.restore(); },
      text(z, y, s, size, col = 'rgba(225,228,230,0.62)') { both((q, hi) => { q.save(); q.translate(X(z), Y(y)); q.scale(row === 0 ? -1 : 1, 1); q.font = `600 ${size * py}px "Arial Narrow", Arial, sans-serif`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillStyle = hi ? 'rgb(70,70,70)' : col; q.fillText(s, 0, 0); q.restore(); }); },
      mark(z, y, w2, h2, col) { c.fillStyle = col; c.fillRect(X(z) - w2 * px / 2, Y(y) - h2 * py / 2, w2 * px, h2 * py); },
      shade(z0, z1, y0, y1, a0, a1, vert = true) { const g = vert ? c.createLinearGradient(0, Y(y0), 0, Y(y1)) : c.createLinearGradient(X(z0), 0, X(z1), 0); g.addColorStop(0, `rgba(0,0,0,${a0})`); g.addColorStop(1, `rgba(0,0,0,${a1})`); c.fillStyle = g; c.fillRect(Math.min(X(z0), X(z1)), Math.min(Y(y0), Y(y1)), Math.abs(X(z1) - X(z0)), Math.abs(Y(y1) - Y(y0))); },
    };
    draw(D);
    if (row < 2 && o.outline) { // paint rubbed off along the edges, in broken strokes
      for (let k = 0; k < o.outline.length; k++) { const a = o.outline[k], b = o.outline[(k + 1) % o.outline.length]; const L = Math.hypot(a[0] - b[0], a[1] - b[1]); for (let t = 0; t < L; t += 0.0022) { if (r.next() < 0.55) continue; const f = t / L, z = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f; c.fillStyle = `rgba(196,200,205,${0.08 + r.next() * 0.3})`; const w = (0.0008 + r.next() * 0.0024) * px; c.beginPath(); c.ellipse(X(z) + (r.next() - 0.5) * 3, Y(y) + (r.next() - 0.5) * 0.002 * py, w, w * 0.45, r.next() * 3, 0, 6.3); c.fill(); } }
    }
    for (let i = 0; i < 46; i++) { const x = r.next() * S, y = oy + r.next() * hh, a = (r.next() - 0.5) * 1.1, l = r.range(6, 60) * S / 2048; c.strokeStyle = `rgba(205,208,212,${0.05 + r.next() * 0.16})`; c.lineWidth = r.range(0.4, 1.3) * S / 2048; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
    c.restore(); h.restore();
  }
  // grain of the moulded surface, dust and grease; relief from the height picture
  const im = c.getImageData(0, 0, S, S), d = im.data, hd = h.getImageData(0, 0, S, S).data; const F = 256, no = new Float32Array(F * F), fi = new Float32Array(F * F); for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) { no[y * F + x] = fbm(x / 26, y / 26, 7, 4); fi[y * F + x] = fbm(x / 2.1, y / 2.1, 19, 2); }
  const N = mk(), n2 = N.getContext('2d'), ni = n2.createImageData(S, S), nd = ni.data; const Q = mk(), q2 = Q.getContext('2d'), qi = q2.createImageData(S, S), qd = qi.data; const st = S / 1024;
  const at = (x, y) => hd[((y < 0 ? 0 : y >= S ? S - 1 : y) * S + (x < 0 ? 0 : x >= S ? S - 1 : x)) * 4] / 255 + (fi[(y % F) * F + (x % F)] || 0) * 0.055;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, b = no[((y / 2 / st) | 0) % F * F + ((x / 2 / st) | 0) % F], g = fi[(y % F) * F + x % F]; const k = 0.8 + b * 0.42 + (g - 0.5) * 0.12, dust = Math.max(0, b - 0.52) * 0.5;
    d[i] = Math.min(255, d[i] * k + 118 * dust); d[i + 1] = Math.min(255, d[i + 1] * k + 106 * dust); d[i + 2] = Math.min(255, d[i + 2] * k + 84 * dust);
    const nx = (at(x - 1, y) - at(x + 1, y)) * 1.5 / st, ny = -(at(x, y - 1) - at(x, y + 1)) * 1.5 / st, l = Math.hypot(nx, ny, 1); nd[i] = nx / l * 127 + 128; nd[i + 1] = ny / l * 127 + 128; nd[i + 2] = 127 / l + 128; nd[i + 3] = 255;
    const bright = (d[i] + d[i + 1] + d[i + 2]) / 765; const ro = Math.max(0.3, Math.min(1, (o.rough ?? 0.62) + (b - 0.5) * 0.5 - Math.max(0, bright - 0.3) * 0.5)); qd[i] = 255; qd[i + 1] = ro * 255; qd[i + 2] = (o.metal ?? 0.2) * 255; qd[i + 3] = 255;
  }
  c.putImageData(im, 0, 0); n2.putImageData(ni, 0, 0); q2.putImageData(qi, 0, 0);
  const tx = (k, srgb) => { const t = new THREE.CanvasTexture(k); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const mr = tx(Q), m = new THREE.MeshStandardMaterial({ map: tx(C, true), normalMap: tx(N), roughnessMap: mr, metalnessMap: mr, roughness: 1, metalness: 1, vertexColors: true }); m.normalScale.set(0.9, 0.9); m.userData.skin = { ...o, W, T }; cache.set(key, m); return m;
}
// lay a cut-out part on its skin: left side, right side or top, by where each face looks
export function skinUV(g, s) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 3) { const nx = n.getX(i) + n.getX(i + 1) + n.getX(i + 2), ny = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)); const row = Math.abs(nx) > ny * 0.8 && Math.abs(nx) > 0.5 ? (nx > 0 ? 0 : 1) : 2;
    for (let k = i; k < i + 3; k++) { const u = (p.getZ(k) - s.z0) / s.W; const v = row < 2 ? (s.y1 - p.getY(k)) / s.T : 0.5 - p.getX(k) / 0.1; uv.setXY(k, u, 1 - (ROW[row][0] + Math.max(0.004, Math.min(0.996, v)) * ROW[row][1])); } }
}
// ---- parts of the detailed rifle ----
const A = new V(-1, 0.26, 0.22).normalize(), U = new V(0, 1, 0).addScaledVector(A, -A.y).normalize(), R = new V().crossVectors(A, U); const K = 0.8;
const PART = {
  optic: { at: [0.056, 0.196, 0.01], ok: (r, u, a, nz) => u > 0.193 && r < 0.104 && a > -0.078 && a < 0.105 && !(u > 0.234 && u < 0.293 && r > 0.025 && r < 0.087 && Math.abs(nz) > 0.4) },
  mag: { at: [0.055, 0.03, 0.0], ok: (r, u, a) => u < 0.075 && u > -0.2 && a > -0.075 && a < 0.062 && r > 0.018 && r < 0.09 },
  muzzle: { at: [0.056, 0.122, 0.4], ok: (r, u, a) => a > 0.395 },
  rear: { at: [0.056, 0.196, -0.185], ok: (r, u, a) => u > 0.195 && a < -0.14 && a > -0.23 }, front: { at: [0.056, 0.19, 0.38], ok: (r, u, a) => u > 0.186 && a > 0.35 && a < 0.4 },
};
let src = null;
export function part(name) {
  if (cache.has('p' + name)) return cache.get('p' + name); const M = MODELS.viewm4; if (!M) return null;
  if (!src) { let mesh; const o = M.scene || M; o.updateMatrixWorld(true); o.traverse(q => { if (q.isMesh && !mesh) mesh = q; }); if (!mesh) return null; const m = mesh.material.clone(); m.metalness = Math.min(m.metalness ?? 0, 0.35); m.roughness = Math.max(m.roughness ?? 1, 0.55); m.envMapIntensity = 0.35; m.side = THREE.DoubleSide; src = { mesh, m }; }
  const g = src.mesh.geometry, P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv, I = g.index.array, mw = src.mesh.matrixWorld, nm = new THREE.Matrix3().getNormalMatrix(mw), D = PART[name]; const v = new V(), c = new V(), pos = [], nor = [], uv = [], tri = [new V(), new V(), new V()], nn = new V();
  for (let i = 0; i < I.length; i += 3) { c.set(0, 0, 0); for (let k = 0; k < 3; k++) { v.fromBufferAttribute(P, I[i + k]).applyMatrix4(mw); tri[k].set(v.dot(R), v.dot(U), v.dot(A)); c.add(tri[k]); } c.divideScalar(3); nn.crossVectors(v.subVectors(tri[1], tri[0]).clone(), v.subVectors(tri[2], tri[0]).clone()).normalize(); if (!D.ok(c.x, c.y, c.z, nn.z)) continue;
    for (let k = 0; k < 3; k++) { const q = tri[k]; pos.push(-(q.x - D.at[0]) * K, (q.y - D.at[1]) * K, (q.z - D.at[2]) * K); v.fromBufferAttribute(N, I[i + k]).applyMatrix3(nm).normalize(); nor.push(-v.dot(R), v.dot(U), v.dot(A)); uv.push(T.getX(I[i + k]), T.getY(I[i + k])); } }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); const e = { geo: G, mat: src.m }; cache.set('p' + name, e); return e;
}
export function putPart(name, parent, x, y, z, s = 1, rx = 0) { const p = part(name); if (!p) return null; const m = new THREE.Mesh(p.geo.clone(), p.mat); m.position.set(x, y, z); m.scale.set(...(Array.isArray(s) ? s : [s, s, s])); m.rotation.x = rx; m.castShadow = true; parent.add(m); return m; }
