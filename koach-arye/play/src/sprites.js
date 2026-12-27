// Sprites for the effects, worked out in code: billowing smoke with its own surface (so the sun can light it), flying chips,
// muzzle flashes, and bullet marks for each material with a matching relief map.
import * as THREE from 'three';
import { RNG } from './util.js';
const cache = new Map(); const once = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const hash = (x, y, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const noise = (x, y, s) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
export const fbm = (x, y, s, o = 4) => { let v = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { v += noise(x, y, s + i * 17) * a; t += a; a *= 0.5; x *= 2.03; y *= 2.03; } return v / t; };
const data = (S, d) => { const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };

// 2 x 2: three clouds and one splinter. Red, green = surface direction, blue = thickness, alpha = outline
export const smokeAtlas = (cell) => once('smoke' + cell, () => {
  const S = cell * 2, d = new Uint8Array(S * S * 4);
  for (let f = 0; f < 4; f++) {
    const r = new RNG(100 + f * 7), H = new Float32Array(cell * cell), balls = [];
    for (let i = 0; i < 34; i++) { const a = r.next() * 6.283, q = Math.pow(r.next(), 0.6) * 0.62, rad = 0.36 - q * 0.33 + r.next() * 0.08; balls.push([Math.cos(a) * q, Math.sin(a) * q, rad, 0.5 * (1 - q)]); }
    const poly = []; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; poly.push([Math.cos(a) * r.range(0.35, 0.85), Math.sin(a) * r.range(0.3, 0.7)]); }
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      let u = (x + 0.5) / cell * 2 - 1, v = (y + 0.5) / cell * 2 - 1, h = 0;
      if (f === 3) { let m = 9; for (let i = 0; i < 6; i++) { const p = poly[i], q = poly[(i + 1) % 6], ex = q[0] - p[0], ey = q[1] - p[1]; m = Math.min(m, (ex * (v - p[1]) - ey * (u - p[0])) / Math.hypot(ex, ey)); } h = Math.max(0, Math.min(1, m * 6)); }
      else { const w = 0.16; u += (fbm(u * 3 + 9, v * 3, 5 + f, 3) - 0.5) * w * 2; v += (fbm(u * 3, v * 3 + 7, 9 + f, 3) - 0.5) * w * 2; for (const b of balls) { const q = 1 - ((u - b[0]) ** 2 + (v - b[1]) ** 2) / (b[2] * b[2]); if (q > 0) h = Math.max(h, b[3] + Math.sqrt(q) * b[2] * 1.35); } h *= 0.75 + 0.5 * fbm(u * 5, v * 5, 31 + f, 4); }
      H[y * cell + x] = h;
    }
    const at = (x, y) => H[Math.max(0, Math.min(cell - 1, y)) * cell + Math.max(0, Math.min(cell - 1, x))]; const ox = (f % 2) * cell, oy = (f >> 1) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const k = cell / 64, h = at(x, y), g = f === 3 ? 0 : 3.2, nx = (at(x - k | 0, y) - at(x + k | 0, y)) * g, ny = (at(x, y - k | 0) - at(x, y + k | 0)) * g, l = Math.hypot(nx, ny, 1);
      const u = (x + 0.5) / cell * 2 - 1, v = (y + 0.5) / cell * 2 - 1, e = Math.hypot(u, v), rim = f === 3 ? 1 : Math.max(0, Math.min(1, (0.98 - e) * 2.2)); const wisp = f === 3 ? 1 : 0.55 + 0.45 * fbm(u * 4 + 3, v * 4, 61 + f, 4); const i = ((oy + y) * S + ox + x) * 4;
      // round the whole cloud a little on top of its lumps
      let X = nx / l * 0.5 + u * 0.55, Y = ny / l * 0.5 + v * 0.55; const L = Math.max(1, Math.hypot(X, Y)); X /= L; Y /= L;
      d[i] = X * 127 + 128; d[i + 1] = Y * 127 + 128; d[i + 2] = Math.min(1, h * 1.15) * 255; d[i + 3] = (f === 3 ? h : Math.pow(Math.min(1, Math.max(0, h * 1.35 - 0.04)), 1.25) * rim * rim * (3 - 2 * rim) * wisp) * 255;
    }
  }
  return data(S, d);
});

// 2 x 2 muzzle flashes, no two shots alike: ragged petals of burning gas round a white core
export const flashAtlas = (cell) => once('flash' + cell, () => {
  const S = cell * 2, d = new Uint8Array(S * S * 4);
  for (let f = 0; f < 4; f++) {
    const r = new RNG(50 + f), n = [5, 3, 6, 4][f], ph = r.next() * 6.28, amp = Array.from({ length: n }, () => r.range(0.55, 1)); const ox = (f % 2) * cell, oy = (f >> 1) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const u = (x + 0.5) / cell * 2 - 1, v = (y + 0.5) / cell * 2 - 1, e = Math.hypot(u, v), a = Math.atan2(v, u) + ph; const s = ((a / 6.2832 * n) % n + n) % n, i0 = Math.floor(s), q = Math.abs(s - i0 - 0.5) * 2;
      const len = 0.24 + amp[i0 % n] * 0.72 * Math.pow(1 - q, 1.8); const t = fbm(u * 6 + f * 5, v * 6, 71, 4); let h = Math.max(0, 1 - e / (len * (0.65 + t * 0.7))); h = Math.pow(h, 0.8) * (0.55 + t * 0.8) + Math.max(0, 1 - e / 0.26) * 1.1; h *= Math.min(1, (1 - e) * 5);
      if (e >= 1) h = 0; const i = ((oy + y) * S + ox + x) * 4; d[i] = Math.min(1, h * 2.0) * 255; d[i + 1] = Math.min(1, h * 1.25) * 255; d[i + 2] = Math.min(1, h * h * 0.9) * 255; d[i + 3] = Math.min(1, h * 1.6) * 255;
    }
  }
  const t = data(S, d); return t;
});

// bullet marks, one row of four: masonry, metal, wood, earth; colour and relief
export const holeAtlas = (cell) => once('hole' + cell, () => {
  const W = cell * 4, C = new Uint8Array(W * cell * 4), N = new Uint8Array(W * cell * 4);
  for (let f = 0; f < 4; f++) {
    const H = new Float32Array(cell * cell), A = new Float32Array(cell * cell), K = new Float32Array(cell * cell * 3);
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const u = (x + 0.5) / cell * 2 - 1, v = (y + 0.5) / cell * 2 - 1, e = Math.hypot(u, v), a = Math.atan2(v, u), i = y * cell + x; let h = 0, al = 0, c = [0, 0, 0]; const n = fbm(u * 7, v * 7, 5 + f, 4), rag = fbm(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2 + 5, 40 + f, 3);
      if (f === 0) { const R = 0.22 + rag * 0.62, k = e / R; if (k < 1) { h = -Math.pow(1 - k, 0.6) * 0.8 - n * 0.35; al = Math.min(1, (1 - k) * 12); const g = 0.36 + n * 0.3 + k * 0.12; c = [g * 1.02, g * 0.97, g * 0.89]; const q = Math.min(1, e / 0.13); c = c.map(z => z * (0.06 + 0.94 * q * q)); } else { const d = Math.max(0, 1 - (k - 1) / 0.5) * n * 1.2; al = Math.min(0.55, d * 0.7); c = [0.78, 0.75, 0.68]; } const cr = Math.abs(Math.sin(a * 2.5 + rag * 6)) < 0.05 * (1 - e) && e > 0.2 && e < 0.9; if (cr) { al = Math.max(al, 0.75 * (1 - e)); c = [0.12, 0.11, 0.1]; h -= 0.3; } }
      if (f === 1) { const k = e / 0.62; const hole = e < 0.2 + rag * 0.05; h = hole ? -1 : -Math.max(0, 1 - k) * 0.7 + Math.exp(-Math.pow((e - 0.27) / 0.06, 2)) * 0.6; const br = 0.35 + 0.4 * Math.exp(-Math.pow((e - 0.27) / 0.07, 2)) + n * 0.15; c = hole ? [0.01, 0.01, 0.012] : [br, br, br * 1.02]; const ray = Math.max(0, fbm(Math.cos(a) * 9, Math.sin(a) * 9, 91, 2) - 0.45) * 2; al = hole ? 1 : e < 0.4 ? 0.95 - Math.max(0, e - 0.3) * 4 : Math.max(0, (0.95 - e)) * ray * 0.9; if (e > 0.42) c = [0.1, 0.095, 0.09]; }
      if (f === 2) { const g = fbm(u * 16, v * 1.6, 12, 3), R = 0.2 + rag * 0.16 + Math.pow(Math.abs(Math.sin(a)), 3) * (0.3 + g * 0.45), k = e / R; if (k < 1) { al = Math.min(1, (1 - k) * 8); const q = 0.32 + g * 0.42; c = [q * 1.15, q * 0.82, q * 0.5]; h = -0.5 + g * 0.8; if (e < 0.17) { c = [0.02, 0.014, 0.01]; h = -1; al = 1; } } }
      if (f === 3) { const R = 0.55 + rag * 0.4, k = e / R; if (k < 1) { al = Math.min(0.85, (1 - k) * 2.2); const q = 0.07 + n * 0.1 + k * 0.05; c = [q * 1.25, q, q * 0.72]; h = -Math.pow(1 - k, 1.2) - n * 0.4; } }
      H[i] = h; A[i] = e < 0.98 ? al : 0; K[i * 3] = c[0]; K[i * 3 + 1] = c[1]; K[i * 3 + 2] = c[2];
    }
    const at = (x, y) => H[Math.max(0, Math.min(cell - 1, y)) * cell + Math.max(0, Math.min(cell - 1, x))];
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) { const i = y * cell + x, o = (y * W + f * cell + x) * 4, k = cell / 26; const nx = (at(x - 1, y) - at(x + 1, y)) * k, ny = (at(x, y - 1) - at(x, y + 1)) * k, l = Math.hypot(nx, ny, 1); N[o] = nx / l * 127 + 128; N[o + 1] = ny / l * 127 + 128; N[o + 2] = 127 / l + 128; N[o + 3] = 255; for (let j = 0; j < 3; j++) C[o + j] = Math.pow(Math.min(1, Math.max(0, K[i * 3 + j])), 0.75) * 255; C[o + 3] = Math.max(0, Math.min(1, A[i])) * 255; }
  }
  const mk = (d, srgb) => { const t = new THREE.DataTexture(d, W, cell, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  return { map: mk(C, true), normalMap: mk(N, false) };
});
