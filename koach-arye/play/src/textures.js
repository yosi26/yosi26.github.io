// Procedural textures (canvas) with derived normal maps
import * as THREE from 'three';
import { RNG } from './util.js';
import { settings } from './settings.js';

const cache = new Map();
let maxAniso = 8;
export function setMaxAnisotropy(a) { maxAniso = a; }
export function getMaxAnisotropy() { return maxAniso; }
const texSize = () => [256, 384, 512, 1024, 2048][settings.texQ || 2];

function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true }); return c; }

// ---------- tileable value noise canvas ----------
const noiseCache = new Map();
function tileNoise(size, period, seed = 1, oct = 4) {
  const key = size + ':' + period + ':' + seed + ':' + oct;
  if (noiseCache.has(key)) return noiseCache.get(key);
  const c = mk(size, size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size); const d = img.data;
  const r = new RNG(seed);
  const lat = []; let P = period;
  const layers = [];
  for (let o = 0; o < oct; o++) {
    const g = new Float32Array(P * P); for (let i = 0; i < P * P; i++) g[i] = r.next();
    layers.push({ P, g }); P *= 2;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, amp = 1, tot = 0;
    for (const L of layers) {
      const fx = x / size * L.P, fy = y / size * L.P;
      const x0 = Math.floor(fx), y0 = Math.floor(fy); const tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const P2 = L.P, g = L.g;
      const a = g[(y0 % P2) * P2 + (x0 % P2)], b = g[(y0 % P2) * P2 + ((x0 + 1) % P2)];
      const cc = g[((y0 + 1) % P2) * P2 + (x0 % P2)], dd = g[((y0 + 1) % P2) * P2 + ((x0 + 1) % P2)];
      v += ((a + (b - a) * sx) * (1 - sy) + (cc + (dd - cc) * sx) * sy) * amp; tot += amp; amp *= 0.5;
    }
    v /= tot; const i = (y * size + x) * 4; const g8 = v * 255;
    d[i] = d[i + 1] = d[i + 2] = g8; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); noiseCache.set(key, c); void lat; return c;
}

// overlay noise onto ctx with given composite and alpha, tiling at scale
function layerNoise(ctx, S, { period = 4, seed = 1, oct = 4, alpha = 0.3, op = 'overlay', tiles = 1 } = {}) {
  const n = tileNoise(256, period, seed, oct);
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = op;
  const t = S / tiles;
  for (let y = 0; y < tiles; y++) for (let x = 0; x < tiles; x++) ctx.drawImage(n, x * t, y * t, t, t);
  ctx.restore();
}
function grain(ctx, S, amount = 18, seed = 3) {
  const img = ctx.getImageData(0, 0, S, S), d = img.data; const r = new RNG(seed);
  for (let i = 0; i < d.length; i += 4) { const n = (r.next() - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
}
function cracks(ctx, S, n, seed, color = 'rgba(40,30,20,0.35)', width = 1) {
  const r = new RNG(seed); ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width * S / 512;
  for (let k = 0; k < n; k++) {
    let x = r.next() * S, y = r.next() * S, a = r.next() * Math.PI * 2;
    ctx.beginPath(); ctx.moveTo(x, y);
    const len = r.int(6, 20);
    for (let i = 0; i < len; i++) { a += (r.next() - 0.5) * 1.2; x += Math.cos(a) * S * 0.02; y += Math.sin(a) * S * 0.02; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();
}
function stains(ctx, S, n, seed, rgba) {
  const r = new RNG(seed);
  for (let k = 0; k < n; k++) {
    const x = r.next() * S, y = r.next() * S, rad = S * r.range(0.05, 0.25);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, rgba); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    // wrap for tiling
    for (const [ox, oy] of [[S, 0], [-S, 0], [0, S], [0, -S]]) { ctx.save(); ctx.translate(ox, oy); ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2); ctx.restore(); }
  }
}

// ---------- normal map from luminance ----------
function normalFrom(canvas, strength = 2, invert = false) {
  const w = canvas.width, h = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = mk(w, h), octx = out.getContext('2d'); const img = octx.createImageData(w, h), d = img.data;
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const j = i * 4; L[i] = (src[j] * 0.3 + src[j + 1] * 0.59 + src[j + 2] * 0.11) / 255; }
  const s = invert ? -strength : strength;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xl = (x - 1 + w) % w, xr = (x + 1) % w, yu = (y - 1 + h) % h, yd = (y + 1) % h;
    const dx = (L[y * w + xr] - L[y * w + xl]) * s, dy = (L[yd * w + x] - L[yu * w + x]) * s;
    let nx = -dx, ny = dy, nz = 1; const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    const i = (y * w + x) * 4; d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0); return out;
}

function toTex(canvas, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = maxAniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true; return t;
}

// Returns {map, normalMap}
function build(key, drawFn, { normal = 1.5, invertN = false, size } = {}) {
  if (cache.has(key)) return cache.get(key);
  const S = size || texSize(); const c = mk(S, S); const ctx = c.getContext('2d');
  drawFn(ctx, S);
  const res = { map: toTex(c), normalMap: normal ? toTex(normalFrom(c, normal, invertN), false) : null, canvas: c };
  cache.set(key, res); return res;
}


// weathering baked into the texture: rain streaks running down from the top, soot / damp near the bottom, a darker edge band
function grime(ctx, S, seed = 1, amount = 1) {
  const r = new RNG(seed * 7 + 5); const u = S / 512;
  for (let i = 0; i < 26 * amount; i++) { // vertical streaks
    const x = r.next() * S, y = r.next() * S * 0.6, len = S * r.range(0.15, 0.55), w = r.range(1.5, 7) * u;
    const g = ctx.createLinearGradient(0, y, 0, y + len); const a = r.range(0.05, 0.16); g.addColorStop(0, `rgba(45,34,22,${a})`); g.addColorStop(1, 'rgba(45,34,22,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, len);
  }
  const g2 = ctx.createLinearGradient(0, S * 0.72, 0, S); g2.addColorStop(0, 'rgba(30,24,18,0)'); g2.addColorStop(1, `rgba(30,24,18,${0.28 * amount})`); ctx.fillStyle = g2; ctx.fillRect(0, S * 0.72, S, S * 0.28); // damp / soot near the ground
  for (let i = 0; i < 5 * amount; i++) { const x = r.next() * S, y = r.next() * S, rad = S * r.range(0.04, 0.1); const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, 'rgba(20,16,12,0.16)'); g.addColorStop(1, 'rgba(20,16,12,0)'); ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
}

// ---------- materials library ----------
export function plaster(hex = '#d8c3a0', seed = 1) {
  return build('plaster' + hex + seed, (ctx, S) => {
    ctx.fillStyle = hex; ctx.fillRect(0, 0, S, S);
    layerNoise(ctx, S, { period: 3, seed, alpha: 0.35, op: 'overlay' });
    layerNoise(ctx, S, { period: 16, seed: seed + 7, oct: 3, alpha: 0.25, op: 'overlay' });
    stains(ctx, S, 6, seed + 3, 'rgba(70,50,30,0.18)');
    cracks(ctx, S, 5, seed + 9);
    grime(ctx, S, seed, 1);
    grain(ctx, S, 14, seed);
  }, { normal: 2.2 });
}
export function concrete(hex = '#9a948a', seed = 2) {
  return build('concrete' + hex + seed, (ctx, S) => {
    ctx.fillStyle = hex; ctx.fillRect(0, 0, S, S);
    layerNoise(ctx, S, { period: 4, seed, alpha: 0.4, op: 'overlay' });
    const r = new RNG(seed);
    for (let i = 0; i < S * 1.2; i++) { ctx.fillStyle = `rgba(30,30,30,${r.range(0.15, 0.4)})`; const s = r.range(0.5, 2) * S / 512; ctx.fillRect(r.next() * S, r.next() * S, s, s); }
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = S / 512 * 1.5;
    for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(0, k * S / 4); ctx.lineTo(S, k * S / 4); ctx.stroke(); }
    stains(ctx, S, 5, seed + 1, 'rgba(40,35,30,0.2)');
    cracks(ctx, S, 4, seed + 2, 'rgba(20,20,20,0.35)');
    grime(ctx, S, seed + 2, 1.2);
    grain(ctx, S, 16, seed);
  }, { normal: 2.5 });
}
export function stoneBlocks(hex = '#d9ccb0', seed = 3) { // Jerusalem / old-town stone
  return build('stone' + hex + seed, (ctx, S) => {
    ctx.fillStyle = '#8f8270'; ctx.fillRect(0, 0, S, S);
    const r = new RNG(seed); const rows = 6; const rh = S / rows;
    const base = new THREE.Color(hex);
    for (let y = 0; y < rows; y++) {
      let x = (y % 2) * -rh * 0.7; const bw0 = rh * 1.6;
      while (x < S) {
        const bw = bw0 * r.range(0.7, 1.4); const c = base.clone().offsetHSL(r.range(-0.015, 0.015), r.range(-0.05, 0.05), r.range(-0.07, 0.05));
        ctx.fillStyle = '#' + c.getHexString();
        const m = S / 256; ctx.fillRect(x + m, y * rh + m, bw - 2 * m, rh - 2 * m);
        // chisel bevel
        const g = ctx.createLinearGradient(0, y * rh, 0, y * rh + rh); g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(0.15, 'rgba(255,255,255,0)'); g.addColorStop(0.85, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.18)');
        ctx.fillStyle = g; ctx.fillRect(x + m, y * rh + m, bw - 2 * m, rh - 2 * m);
        if (x + bw > S) { ctx.fillStyle = '#' + c.getHexString(); ctx.fillRect(x + m - S, y * rh + m, bw - 2 * m, rh - 2 * m); }
        x += bw;
      }
    }
    layerNoise(ctx, S, { period: 8, seed, alpha: 0.35, op: 'overlay' });
    layerNoise(ctx, S, { period: 2, seed: seed + 4, alpha: 0.2, op: 'multiply' });
    stains(ctx, S, 4, seed + 5, 'rgba(60,50,30,0.15)');
    grain(ctx, S, 20, seed);
  }, { normal: 3 });
}
// fine branching cracks: a jagged line that thins out, with a pale worn lip on one side
function fissures(ctx, S, n, seed, dark = 0.4) {
  const r = new RNG(seed), u = S / 512; const go = (x, y, a, len, w, d) => { for (let i = 0; i < len; i++) { a += (r.next() - 0.5) * 0.9; const st = r.range(3, 9) * u, X = x + Math.cos(a) * st, Y = y + Math.sin(a) * st, k = w * (1 - i / len * 0.8); for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) { ctx.lineWidth = Math.max(0.5, k * u); ctx.strokeStyle = `rgba(235,225,205,${dark * 0.22})`; ctx.beginPath(); ctx.moveTo(x + ox + u, y + oy + u); ctx.lineTo(X + ox + u, Y + oy + u); ctx.stroke(); ctx.strokeStyle = `rgba(16,14,12,${dark * (0.6 + r.next() * 0.4)})`; ctx.beginPath(); ctx.moveTo(x + ox, y + oy); ctx.lineTo(X + ox, Y + oy); ctx.stroke(); } if (d < 2 && r.next() < 0.07) go(X, Y, a + (r.next() < 0.5 ? 1 : -1) * r.range(0.5, 1.2), len * 0.45 | 0, k * 0.7, d + 1); x = X; y = Y; } };
  for (let i = 0; i < n; i++) go(r.next() * S, r.next() * S, r.next() * 6.28, r.int(18, 46), r.range(0.9, 1.7), 0);
}
export function asphalt(seed = 4) {
  return build('asphalt' + seed, (ctx, S) => {
    ctx.fillStyle = '#55524d'; ctx.fillRect(0, 0, S, S); const r = new RNG(seed), u = S / 512;
    layerNoise(ctx, S, { period: 5, seed, alpha: 0.32, op: 'overlay' }); layerNoise(ctx, S, { period: 16, seed: seed + 5, alpha: 0.3, op: 'overlay' });
    for (let i = 0; i < 15000; i++) { const v = r.int(26, 150), s = r.range(0.7, 2.1) * u; ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},${r.range(0.25, 0.6)})`; ctx.fillRect(r.next() * S, r.next() * S, s, s); } // the stones in the tar
    for (let i = 0; i < 1; i++) { const x = r.range(0.05, 0.6) * S, y = r.range(0.05, 0.6) * S, w = r.range(0.16, 0.34) * S, h = r.range(0.12, 0.3) * S; ctx.fillStyle = 'rgba(28,27,26,0.17)'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = 'rgba(20,18,16,0.22)'; ctx.lineWidth = 2 * u; ctx.strokeRect(x, y, w, h); } // old repairs
    stains(ctx, S, 7, seed + 1, 'rgba(176,152,116,0.13)'); stains(ctx, S, 3, seed + 6, 'rgba(12,11,10,0.2)'); fissures(ctx, S, 7, seed + 2, 0.55); grain(ctx, S, 12, seed);
  }, { normal: 2.2 });
}
// concrete paving stones, each with its own tone, sandy joints and chipped corners
export function paving(hex = '#b5ada0', seed = 9) {
  return build('paving' + hex + seed, (ctx, S) => {
    ctx.fillStyle = '#6f6350'; ctx.fillRect(0, 0, S, S); const r = new RNG(seed), u = S / 512, rows = 8, cols = 4, H = S / rows, W = S / cols, base = parseInt(hex.slice(1), 16), R = base >> 16, G = base >> 8 & 255, B = base & 255;
    for (let y = 0; y < rows; y++) for (let x = -1; x < cols; x++) { const q = ((x + cols) % cols) + y * 10, rr = new RNG(seed * 97 + q * 13 + 1), k = rr.range(0.84, 1.08), w = rr.next() < 0.18 ? [1.0, 0.93, 0.85] : [1, 1, 1], X = x * W + (y % 2 ? W / 2 : 0), Y = y * H, g = 2.6 * u, c = (v, i) => Math.min(255, v * k * w[i]) | 0; const lg = ctx.createLinearGradient(0, Y, 0, Y + H); lg.addColorStop(0, `rgb(${c(R * 1.05, 0)},${c(G * 1.05, 1)},${c(B * 1.05, 2)})`); lg.addColorStop(1, `rgb(${c(R * 0.95, 0)},${c(G * 0.95, 1)},${c(B * 0.95, 2)})`); ctx.fillStyle = lg; ctx.beginPath(); ctx.roundRect(X + g, Y + g, W - 2 * g, H - 2 * g, 5 * u); ctx.fill(); if (rr.next() < 0.2) { ctx.fillStyle = '#665b4a'; ctx.beginPath(); ctx.arc(X + (rr.next() < 0.5 ? g : W - g), Y + (rr.next() < 0.5 ? g : H - g), rr.range(3, 9) * u, 0, 6.3); ctx.fill(); } }
    for (let i = 0; i < 9000; i++) { const v = r.int(50, 210), s = r.range(0.6, 1.7) * u; ctx.fillStyle = `rgba(${v},${v - 6},${v - 16},0.3)`; ctx.fillRect(r.next() * S, r.next() * S, s, s); }
    layerNoise(ctx, S, { period: 3, seed, alpha: 0.34, op: 'overlay' }); stains(ctx, S, 6, seed + 1, 'rgba(120,98,66,0.2)'); stains(ctx, S, 4, seed + 4, 'rgba(34,30,26,0.2)'); for (let i = 0; i < 9; i++) { ctx.fillStyle = 'rgba(40,37,34,0.4)'; ctx.beginPath(); ctx.ellipse(r.next() * S, r.next() * S, 3.4 * u, 2.7 * u, 0, 0, 6.3); ctx.fill(); }
    fissures(ctx, S, 3, seed + 2, 0.4); grain(ctx, S, 12, seed);
  }, { normal: 3 });
}
export function ground(hex = '#b59a72', seed = 5, pebbles = true) {
  return build('ground' + hex + seed + pebbles, (ctx, S) => {
    ctx.fillStyle = hex; ctx.fillRect(0, 0, S, S);
    layerNoise(ctx, S, { period: 3, seed, alpha: 0.5, op: 'overlay' });
    layerNoise(ctx, S, { period: 12, seed: seed + 2, alpha: 0.3, op: 'overlay' });
    if (pebbles) {
      const r = new RNG(seed);
      for (let i = 0; i < S * 0.8; i++) {
        const x = r.next() * S, y = r.next() * S, s = r.range(1, 4) * S / 512; const v = r.int(80, 200);
        ctx.fillStyle = `rgba(${v},${v - 10},${v - 25},0.8)`; ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.7, r.next() * 3, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + s * 0.3, y + s * 0.4, s, s * 0.6, 0, 0, 6.3); ctx.fill();
      }
    }
    grain(ctx, S, 20, seed);
  }, { normal: 2.5 });
}
export function rock(hex = '#a88d6a', seed = 6) {
  return build('rock' + hex + seed, (ctx, S) => {
    ctx.fillStyle = hex; ctx.fillRect(0, 0, S, S);
    const r = new RNG(seed);
    for (let y = 0; y < S; y += S / 24) { const v = r.range(-30, 30); ctx.fillStyle = `rgba(${128 + v},${110 + v},${85 + v},0.25)`; ctx.fillRect(0, y, S, S / 24 * r.range(0.5, 1.2)); }
    layerNoise(ctx, S, { period: 4, seed, alpha: 0.5, op: 'overlay' });
    layerNoise(ctx, S, { period: 16, seed: seed + 1, alpha: 0.35, op: 'overlay' });
    cracks(ctx, S, 10, seed + 3, 'rgba(40,30,20,0.4)', 1.4);
    grain(ctx, S, 22, seed);
  }, { normal: 3.5 });
}
export function roofTiles(seed = 7) {
  return build('tiles' + seed, (ctx, S) => {
    ctx.fillStyle = '#7a2f1e'; ctx.fillRect(0, 0, S, S);
    const rows = 8, cols = 8, th = S / rows, tw = S / cols; const r = new RNG(seed);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const ox = (y % 2) * tw / 2; const v = r.range(-20, 20);
      const g = ctx.createLinearGradient(0, y * th, 0, y * th + th);
      g.addColorStop(0, `rgb(${178 + v},${78 + v * 0.5},${50})`); g.addColorStop(1, `rgb(${120 + v},${45},${30})`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x * tw + ox + tw / 2, y * th + th / 2, tw * 0.48, th * 0.55, 0, 0, Math.PI); ctx.fill();
      ctx.fillRect(x * tw + ox + tw * 0.02, y * th, tw * 0.96, th / 2);
    }
    layerNoise(ctx, S, { period: 6, seed, alpha: 0.3, op: 'overlay' });
    grain(ctx, S, 12, seed);
  }, { normal: 3 });
}
export function metal(hex = '#6f7270', seed = 8, rust = 0.4) {
  return build('metal' + hex + seed + rust, (ctx, S) => {
    ctx.fillStyle = hex; ctx.fillRect(0, 0, S, S);
    layerNoise(ctx, S, { period: 4, seed, alpha: 0.3, op: 'overlay' });
    if (rust > 0) stains(ctx, S, 10, seed + 1, `rgba(120,60,25,${rust})`);
    const r = new RNG(seed); ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 60; i++) { ctx.beginPath(); const y = r.next() * S; ctx.moveTo(0, y); ctx.lineTo(S, y + r.range(-4, 4)); ctx.stroke(); }
    grain(ctx, S, 10, seed);
  }, { normal: 1 });
}
export function wood(seed = 9) {
  return build('wood' + seed, (ctx, S) => {
    ctx.fillStyle = '#7a5a3a'; ctx.fillRect(0, 0, S, S);
    const r = new RNG(seed); const planks = 5;
    for (let p = 0; p < planks; p++) {
      const v = r.range(-25, 25); ctx.fillStyle = `rgb(${120 + v},${88 + v * 0.8},${55 + v * 0.5})`;
      ctx.fillRect(0, p * S / planks + 1, S, S / planks - 2);
      ctx.strokeStyle = 'rgba(40,25,10,0.35)';
      for (let i = 0; i < 12; i++) { ctx.beginPath(); const y = p * S / planks + r.next() * S / planks; ctx.moveTo(0, y); ctx.bezierCurveTo(S * 0.3, y + r.range(-5, 5), S * 0.6, y + r.range(-5, 5), S, y); ctx.stroke(); }
    }
    grain(ctx, S, 14, seed);
  }, { normal: 1.5 });
}
export function fabric(hex = '#4b5132', seed = 10, pattern = null) {
  return build('fabric' + hex + seed + pattern, (ctx, S) => {
    ctx.fillStyle = hex; ctx.fillRect(0, 0, S, S);
    if (pattern === 'woodland' || pattern === 'desert') {
      const cols = pattern === 'woodland' ? ['#2e3522', '#4a4a2c', '#5c4a30', '#1c1c18'] : ['#b8a27a', '#8f7a55', '#6e5b3e', '#cbb58e'];
      const r = new RNG(seed);
      for (let i = 0; i < 70; i++) {
        ctx.fillStyle = r.pick(cols); ctx.beginPath(); let x = r.next() * S, y = r.next() * S; ctx.moveTo(x, y);
        for (let k = 0; k < 7; k++) { x += r.range(-S * 0.08, S * 0.08); y += r.range(-S * 0.05, S * 0.05); ctx.lineTo(x, y); }
        ctx.closePath(); ctx.fill();
      }
    }
    if (pattern === 'camo') { // soft-edged field uniform blotches, tiling
      const r = new RNG(seed), cols = ['#3f4230', '#7d7356', '#4d4433', '#2f3026', '#6a6a4c'];
      for (let i = 0; i < 90; i++) { ctx.fillStyle = r.pick(cols); ctx.globalAlpha = 0.5 + r.next() * 0.35; const cx = r.next() * S, cy = r.next() * S, n = 11, q = S * r.range(0.025, 0.085), p = []; for (let k = 0; k < n; k++) { const a = k / n * 6.283, d = q * r.range(0.45, 1.2); p.push([Math.cos(a) * d * 1.6, Math.sin(a) * d]); }
        for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { ctx.beginPath(); for (let k = 0; k <= n; k++) { const a = p[k % n], b = p[(k + 1) % n], mx = (a[0] + b[0]) / 2 + cx + ox, my = (a[1] + b[1]) / 2 + cy + oy; if (!k) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(a[0] + cx + ox, a[1] + cy + oy, mx, my); } ctx.fill(); } }
      ctx.globalAlpha = 1;
    }
    if (pattern === 'denim') { layerNoise(ctx, S, { period: 32, seed, alpha: 0.35, op: 'overlay' }); }
    // weave
    ctx.globalAlpha = 0.08; ctx.fillStyle = '#000';
    const st = Math.max(2, S / 128);
    for (let y = 0; y < S; y += st) ctx.fillRect(0, y, S, st / 2);
    for (let x = 0; x < S; x += st) ctx.fillRect(x, 0, st / 2, S);
    ctx.globalAlpha = 1;
    layerNoise(ctx, S, { period: 4, seed, alpha: 0.25, op: 'overlay' });
    grain(ctx, S, 10, seed);
  }, { normal: 1.2, size: Math.min(512, texSize()) });
}

// Facade atlas: 4 bays x 4 floors. kind: 'gaza' | 'village' | 'old' | 'modern'
export function facade(kind = 'gaza', seed = 11, wallHex = '#cdb592', damaged = false) {
  const key = 'facade' + kind + seed + wallHex + damaged;
  if (cache.has(key)) return cache.get(key);
  const S = Math.max(512, texSize()); const c = mk(S, S), ctx = c.getContext('2d');
  const e = mk(S, S), ectx = e.getContext('2d'); ectx.fillStyle = '#000'; ectx.fillRect(0, 0, S, S);
  const r = new RNG(seed);
  // wall
  if (kind === 'old' || kind === 'village') {
    const st = stoneBlocks(wallHex, seed).canvas; ctx.drawImage(st, 0, 0, S, S); ctx.drawImage(st, 0, 0, S / 2, S / 2);
  } else {
    ctx.drawImage(plaster(wallHex, seed).canvas, 0, 0, S, S);
  }
  const bay = S / 4;
  for (let fy = 0; fy < 4; fy++) {
    // slab line / floor band
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, fy * bay + bay - S / 128, S, S / 128);
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(0, fy * bay + bay - S / 64, S, S / 256);
    for (let bx = 0; bx < 4; bx++) {
      const x0 = bx * bay, y0 = fy * bay;
      const ww = bay * r.range(0.34, 0.5), wh = bay * r.range(0.38, 0.5);
      const wx = x0 + (bay - ww) / 2, wy = y0 + bay * 0.22;
      const type = r.next();
      if (type < 0.08 && kind !== 'old') continue; // blank wall
      // recess shadow
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(wx - bay * 0.03, wy - bay * 0.03, ww + bay * 0.06, wh + bay * 0.08);
      if (kind === 'old') { // arched window
        ctx.fillStyle = '#1b1712'; ctx.beginPath(); ctx.moveTo(wx, wy + wh); ctx.lineTo(wx, wy + ww / 2); ctx.arc(wx + ww / 2, wy + ww / 2, ww / 2, Math.PI, 0); ctx.lineTo(wx + ww, wy + wh); ctx.fill();
      } else {
        ctx.fillStyle = '#15171a'; ctx.fillRect(wx, wy, ww, wh);
      }
      const lit = r.next() < 0.22;
      if (lit) { const lc = r.pick(['#ffcf7a', '#ffe2a8', '#d9f0ff', '#ffb35c']); ectx.fillStyle = lc; ectx.globalAlpha = r.range(0.4, 0.9); ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4); ectx.globalAlpha = 1; }
      if (type < 0.45) { // shutters (trissim)
        const sc = r.pick(['#5a6b5c', '#7d7468', '#6b5a48', '#8c8a84', '#3f4f5f']);
        const open = r.next();
        ctx.fillStyle = sc; const sh = wh * (open < 0.5 ? r.range(0.5, 1) : 0.15);
        ctx.fillRect(wx, wy, ww, sh);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let k = 0; k < sh; k += S / 170) ctx.fillRect(wx, wy + k, ww, S / 512);
      } else { // glass + frame
        ctx.fillStyle = lit ? '#3a3020' : 'rgba(90,110,120,0.55)'; ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        ctx.strokeStyle = '#a9a39a'; ctx.lineWidth = S / 300; ctx.strokeRect(wx, wy, ww, wh);
        ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh); ctx.stroke();
      }
      // grills on low floors
      if (fy === 3 && r.next() < 0.6) {
        ctx.strokeStyle = 'rgba(25,25,25,0.85)'; ctx.lineWidth = S / 400;
        for (let k = 0; k <= ww; k += ww / 6) { ctx.beginPath(); ctx.moveTo(wx + k, wy); ctx.lineTo(wx + k, wy + wh); ctx.stroke(); }
      }
      // AC unit
      if (r.next() < 0.18 && kind !== 'old') {
        const ax = wx + ww + bay * 0.04, ay = wy + wh * 0.55; ctx.fillStyle = '#d8d6cf'; ctx.fillRect(ax, ay, bay * 0.2, bay * 0.14);
        ctx.fillStyle = '#555'; ctx.beginPath(); ctx.arc(ax + bay * 0.1, ay + bay * 0.07, bay * 0.05, 0, 6.3); ctx.fill();
      }
      // balcony rail
      if (kind === 'gaza' && fy < 3 && r.next() < 0.25) {
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x0 + bay * 0.1, wy + wh + bay * 0.05, bay * 0.8, bay * 0.04);
        ctx.strokeStyle = 'rgba(40,40,40,0.8)'; ctx.lineWidth = S / 500;
        for (let k = 0; k < 10; k++) { ctx.beginPath(); const xx = x0 + bay * 0.1 + k * bay * 0.08; ctx.moveTo(xx, wy + wh - bay * 0.02); ctx.lineTo(xx, wy + wh + bay * 0.08); ctx.stroke(); }
      }
      // water streaks under window
      const g = ctx.createLinearGradient(0, wy + wh, 0, wy + wh + bay * 0.5); g.addColorStop(0, 'rgba(60,45,30,0.22)'); g.addColorStop(1, 'rgba(60,45,30,0)');
      ctx.fillStyle = g; ctx.fillRect(wx, wy + wh, ww, bay * 0.5);
    }
  }
  if (damaged) {
    for (let i = 0; i < 7; i++) { // burn & holes
      const x = r.next() * S, y = r.next() * S, rad = S * r.range(0.05, 0.16);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, 'rgba(10,8,6,0.85)'); g.addColorStop(0.5, 'rgba(20,15,10,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    ctx.fillStyle = 'rgba(15,12,10,0.7)';
    for (let i = 0; i < 90; i++) { ctx.beginPath(); ctx.arc(r.next() * S, r.next() * S, r.range(1, 3.5) * S / 512, 0, 6.3); ctx.fill(); }
  }
  grain(ctx, S, 8, seed);
  const res = { map: toTex(c), normalMap: toTex(normalFrom(c, 1.6), false), emissiveMap: toTex(e), canvas: c };
  cache.set(key, res); return res;
}

// Shop sign with Arabic word (generic nouns) or Hebrew text
export function sign(text, bg = '#1f6b3a', fg = '#ffffff', w = 512, h = 128, font = 'bold 76px "Noto Naskh Arabic", "Arial", sans-serif') {
  const key = 'sign' + text + bg + fg;
  if (cache.has(key)) return cache.get(key);
  const c = mk(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(0, 0, w, h * 0.12);
  ctx.fillStyle = fg; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';
  ctx.fillText(text, w / 2, h / 2 + 4);
  layerNoise(ctx, w, { period: 4, seed: text.length, alpha: 0.25, op: 'overlay' });
  const t = toTex(c, true, false); const res = { map: t }; cache.set(key, res); return res;
}

export function flagPatch() {
  return build('flag', (ctx, S) => {
    ctx.fillStyle = '#e9ece6'; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#2d4a8a'; ctx.fillRect(0, S * 0.12, S, S * 0.13); ctx.fillRect(0, S * 0.75, S, S * 0.13);
    ctx.strokeStyle = '#2d4a8a'; ctx.lineWidth = S * 0.035; const cx = S / 2, cy = S / 2, R = S * 0.17;
    for (const rot of [0, Math.PI]) { ctx.beginPath(); for (let i = 0; i < 3; i++) { const a = rot - Math.PI / 2 + i * 2 * Math.PI / 3; ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); } ctx.closePath(); ctx.stroke(); }
    ctx.globalAlpha = 0.25; layerNoise(ctx, S, { period: 4, alpha: 0.4 }); ctx.globalAlpha = 1;
  }, { normal: 0, size: 128 });
}

// Face texture (front of head). opts: skin, beard, brows, mask: 'none'|'balaclava'|'shemagh', eyepro
export function face({ skin = '#c69a74', hair = '#2a2018', beard = 0, mask = 'none', eyepro = false, female = false, seed = 1, photo = null } = {}) {
  const key = 'face' + [skin, hair, beard, mask, eyepro, female, seed, photo ? 'photo' : ''].join(',');
  if (photo) return photoFace(key, photo, skin);
  if (cache.has(key)) return cache.get(key);
  const S = 256; const c = mk(S, S), ctx = c.getContext('2d'); const r = new RNG(seed);
  // texture u: 0..1 around head (front at 0.5), v: top..bottom
  ctx.fillStyle = skin; ctx.fillRect(0, 0, S, S);
  layerNoise(ctx, S, { period: 8, seed, alpha: 0.12, op: 'overlay' });
  // hair cap region
  ctx.fillStyle = hair; ctx.fillRect(0, 0, S, S * (female ? 0.34 : 0.27));
  if (female) { ctx.fillRect(0, 0, S * 0.3, S * 0.85); ctx.fillRect(S * 0.7, 0, S * 0.3, S * 0.85); }
  else { ctx.fillRect(0, 0, S * 0.25, S * 0.5); ctx.fillRect(S * 0.75, 0, S * 0.25, S * 0.5); }
  const cx = S * 0.5, ey = S * 0.47;
  // brows
  ctx.fillStyle = hair; ctx.fillRect(cx - S * 0.13, ey - S * 0.07, S * 0.09, S * 0.022); ctx.fillRect(cx + S * 0.04, ey - S * 0.07, S * 0.09, S * 0.022);
  // eyes
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#f2efe8'; ctx.beginPath(); ctx.ellipse(cx + s * S * 0.085, ey, S * 0.04, S * 0.022, 0, 0, 6.3); ctx.fill();
    ctx.fillStyle = r.pick(['#3b2a1a', '#4a3a22', '#2c3b2a', '#22201c']); ctx.beginPath(); ctx.arc(cx + s * S * 0.085, ey, S * 0.018, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx + s * S * 0.085, ey, S * 0.008, 0, 6.3); ctx.fill();
  }
  // nose shading + mouth
  ctx.fillStyle = 'rgba(80,45,30,0.25)'; ctx.fillRect(cx - S * 0.015, ey + S * 0.02, S * 0.03, S * 0.1);
  ctx.fillStyle = female ? '#a5524a' : '#8a5040'; ctx.fillRect(cx - S * 0.05, ey + S * 0.17, S * 0.1, S * 0.018);
  if (beard > 0) {
    ctx.fillStyle = hair; ctx.globalAlpha = beard;
    ctx.beginPath(); ctx.moveTo(cx - S * 0.2, ey + S * 0.05); ctx.quadraticCurveTo(cx, ey + S * 0.42, cx + S * 0.2, ey + S * 0.05); ctx.lineTo(cx + S * 0.16, ey + S * 0.2); ctx.quadraticCurveTo(cx, ey + S * 0.15, cx - S * 0.16, ey + S * 0.2); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = skin; ctx.fillRect(cx - S * 0.05, ey + S * 0.165, S * 0.1, S * 0.03); ctx.fillStyle = '#7a4536'; ctx.fillRect(cx - S * 0.045, ey + S * 0.172, S * 0.09, S * 0.014);
  }
  if (mask === 'balaclava') {
    ctx.fillStyle = '#16171a'; ctx.fillRect(0, 0, S, S);
    layerNoise(ctx, S, { period: 32, seed, alpha: 0.2, op: 'overlay' });
    ctx.fillStyle = skin; ctx.beginPath(); ctx.ellipse(cx, ey, S * 0.15, S * 0.045, 0, 0, 6.3); ctx.fill();
    for (const s of [-1, 1]) { ctx.fillStyle = '#efe9e0'; ctx.beginPath(); ctx.ellipse(cx + s * S * 0.085, ey, S * 0.035, S * 0.02, 0, 0, 6.3); ctx.fill(); ctx.fillStyle = '#2a1f15'; ctx.beginPath(); ctx.arc(cx + s * S * 0.085, ey, S * 0.016, 0, 6.3); ctx.fill(); }
  } else if (mask === 'tactical') { // soldier face mask lower half (olive)
    ctx.fillStyle = '#4c5236'; ctx.fillRect(0, ey + S * 0.06, S, S);
    layerNoise(ctx, S, { period: 32, seed, alpha: 0.2, op: 'overlay' });
  }
  if (eyepro) { ctx.fillStyle = 'rgba(20,24,28,0.92)'; ctx.beginPath(); ctx.ellipse(cx - S * 0.085, ey, S * 0.06, S * 0.035, 0, 0, 6.3); ctx.ellipse(cx + S * 0.085, ey, S * 0.06, S * 0.035, 0, 0, 6.3); ctx.fill(); ctx.fillStyle = '#222'; ctx.fillRect(cx - S * 0.22, ey - S * 0.008, S * 0.44, S * 0.016); }
  const res = { map: toTex(c, true, false) }; cache.set(key, res); return res;
}

// name tape / text patch
export function textPatch(text, bg = '#4b5132', fg = '#111') {
  const key = 'tp' + text + bg; if (cache.has(key)) return cache.get(key);
  const c = mk(256, 64), ctx = c.getContext('2d'); ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = fg; ctx.font = 'bold 40px "Heebo", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl'; ctx.fillText(text, 128, 34);
  const res = { map: toTex(c, true, false) }; cache.set(key, res); return res;
}

export function smokeSprite() {
  if (cache.has('smoke')) return cache.get('smoke');
  const S = 128, c = mk(S, S), ctx = c.getContext('2d');
  const n = tileNoise(128, 4, 77, 5);
  ctx.drawImage(n, 0, 0);
  const img = ctx.getImageData(0, 0, S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4; const dx = (x - S / 2) / (S / 2), dy = (y - S / 2) / (S / 2);
    const fall = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy)); const v = d[i] / 255;
    const a = Math.pow(fall, 1.5) * (0.55 + v * 0.6);
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.min(255, a * 255);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const res = { map: t }; cache.set('smoke', res); return res;
}
export function glowSprite(color = '255,210,140') {
  const key = 'glow' + color; if (cache.has(key)) return cache.get(key);
  const S = 64, c = mk(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, `rgba(${color},1)`); g.addColorStop(0.25, `rgba(${color},0.6)`); g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const res = { map: t }; cache.set(key, res); return res;
}
export function flashSprite() {
  if (cache.has('flash')) return cache.get('flash');
  const S = 128, c = mk(S, S), ctx = c.getContext('2d'); ctx.translate(S / 2, S / 2);
  for (let i = 0; i < 7; i++) {
    ctx.rotate(Math.PI * 2 / 7 + 0.2);
    const g = ctx.createLinearGradient(0, 0, S / 2, 0); g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -S * 0.05); ctx.lineTo(S / 2, 0); ctx.lineTo(0, S * 0.05); ctx.fill();
  }
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.3); g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, S * 0.3, 0, 6.3); ctx.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const res = { map: t }; cache.set('flash', res); return res;
}
export function decalHole() {
  if (cache.has('hole')) return cache.get('hole');
  const S = 64, c = mk(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(5,5,5,1)'); g.addColorStop(0.18, 'rgba(20,18,15,0.95)'); g.addColorStop(0.35, 'rgba(60,50,40,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const res = { map: t }; cache.set('hole', res); return res;
}
export function bloodSplat(seed = 1) {
  const key = 'blood' + seed; if (cache.has(key)) return cache.get(key);
  const S = 64, c = mk(S, S), ctx = c.getContext('2d'); const r = new RNG(seed);
  const cx = S / 2, cy = S / 2;
  // irregular dark-red core blot
  ctx.save();
  const blobs = 5 + (r.next() * 4 | 0);
  for (let i = 0; i < blobs; i++) {
    const a = r.next() * Math.PI * 2, d = r.next() * S * 0.22, bx = cx + Math.cos(a) * d, by = cy + Math.sin(a) * d * 0.8;
    const rad = S * (0.1 + r.next() * 0.17);
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, rad);
    g.addColorStop(0, 'rgba(60,4,4,0.95)'); g.addColorStop(0.5, 'rgba(46,3,3,0.8)'); g.addColorStop(1, 'rgba(30,2,2,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, rad, 0, 6.3); ctx.fill();
  }
  // a couple of thin drip/spatter flecks
  for (let i = 0; i < 6; i++) {
    const a = r.next() * Math.PI * 2, d = S * (0.2 + r.next() * 0.3);
    const px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d * 0.8, rad = S * (0.015 + r.next() * 0.035);
    ctx.fillStyle = `rgba(50,3,3,${0.5 + r.next() * 0.35})`; ctx.beginPath(); ctx.arc(px, py, rad, 0, 6.3); ctx.fill();
  }
  ctx.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const res = { map: t }; cache.set(key, res); return res;
}
export function clearTextureCache() { for (const v of cache.values()) { v.map?.dispose(); v.normalMap?.dispose(); v.emissiveMap?.dispose(); } cache.clear(); }

// hero face from a real photo: soft-masked crop on the front of the head
function photoFace(key, img, skin) {
  if (cache.has(key)) return cache.get(key);
  const S = 512; const c = mk(S, S), ctx = c.getContext('2d');
  ctx.fillStyle = skin; ctx.fillRect(0, 0, S, S);
  layerNoise(ctx, S, { period: 8, seed: 3, alpha: 0.1, op: 'overlay' });
  ctx.fillStyle = '#1b1713'; ctx.fillRect(0, 0, S, S * 0.16); // under-helmet shade
  const w = S * 0.4, h = S * 0.72, x = S * 0.5 - w / 2, y = S * 0.17;
  const t = mk(img.width, img.height), tc = t.getContext('2d'); tc.drawImage(img, 0, 0);
  tc.globalCompositeOperation = 'destination-in';
  const g = tc.createRadialGradient(img.width / 2, img.height * 0.5, img.width * 0.22, img.width / 2, img.height * 0.5, img.width * 0.62);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  tc.save(); tc.scale(1, img.height / img.width * 0.92); tc.fillStyle = g; tc.fillRect(0, 0, img.width, img.width * 1.3); tc.restore();
  ctx.drawImage(t, x, y, w, h);
  const res = { map: toTex(c, true, false) }; cache.set(key, res); return res;
}

// crop rows / plowed fields
export function fields(seed = 21) {
  return build('fields' + seed, (ctx, S) => {
    ctx.fillStyle = '#6b5236'; ctx.fillRect(0, 0, S, S);
    layerNoise(ctx, S, { period: 6, seed, alpha: 0.4, op: 'overlay' });
    const r = new RNG(seed); const rows = 16;
    for (let i = 0; i < rows; i++) {
      const y = (i + 0.5) * S / rows; ctx.fillStyle = r.chance(0.5) ? '#4f6b2a' : '#5d7a30';
      for (let x = 0; x < S; x += S / 64) { const h = S / rows * r.range(0.35, 0.55); ctx.beginPath(); ctx.ellipse(x + r.range(-2, 2), y, S / 90 * r.range(0.8, 1.4), h / 2, 0, 0, 6.3); ctx.fill(); }
    }
    grain(ctx, S, 16, seed);
  }, { normal: 2.5 });
}
// tileable water normal map
export function waterNormal() {
  if (cache.has('waterN')) return cache.get('waterN');
  const S = 256; const c = mk(S, S); const ctx = c.getContext('2d');
  ctx.drawImage(tileNoise(256, 8, 91, 4), 0, 0); ctx.globalAlpha = 0.5; ctx.drawImage(tileNoise(256, 16, 92, 3), 0, 0); ctx.globalAlpha = 1;
  const t = toTex(normalFrom(c, 3), false); t.repeat.set(60, 60); const res = { normalMap: t }; cache.set('waterN', res); return res;
}
export function clockFace() {
  if (cache.has('clock')) return cache.get('clock');
  const S = 256, c = mk(S, S), ctx = c.getContext('2d'); ctx.fillStyle = '#d9ccb0'; ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#f3efe4'; ctx.beginPath(); ctx.arc(S / 2, S / 2, S * 0.42, 0, 6.3); ctx.fill(); ctx.strokeStyle = '#2a241c'; ctx.lineWidth = 6; ctx.stroke();
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(S / 2 + Math.cos(a) * S * 0.34, S / 2 + Math.sin(a) * S * 0.34); ctx.lineTo(S / 2 + Math.cos(a) * S * 0.39, S / 2 + Math.sin(a) * S * 0.39); ctx.stroke(); }
  ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(S / 2, S / 2); ctx.lineTo(S / 2, S * 0.24); ctx.stroke(); ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(S / 2, S / 2); ctx.lineTo(S * 0.7, S * 0.56); ctx.stroke();
  const res = { map: toTex(c, true, false) }; cache.set('clock', res); return res;
}
export function hesco() { // galvanised mesh over sand-filled cloth: the cloth swells a little in every square, wire crosses over it
  return build('hesco', (ctx, S) => {
    const u = S / 512, n = 14, q = S / n, r = new RNG(41); ctx.fillStyle = '#a08d69'; ctx.fillRect(0, 0, S, S); layerNoise(ctx, S, { period: 4, seed: 41, alpha: 0.5, op: 'overlay' });
    for (let i = 0; i < S; i += 2 * u) { ctx.fillStyle = `rgba(70,58,38,${r.range(0.02, 0.09)})`; ctx.fillRect(i, 0, u, S); ctx.fillRect(0, i, S, u); } // weave
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const g = ctx.createRadialGradient((x + 0.45) * q, (y + 0.38) * q, q * 0.05, (x + 0.5) * q, (y + 0.5) * q, q * 0.72); g.addColorStop(0, `rgba(255,240,206,${r.range(0.07, 0.17)})`); g.addColorStop(0.6, 'rgba(120,100,70,0)'); g.addColorStop(1, 'rgba(42,32,18,0.3)'); ctx.fillStyle = g; ctx.fillRect(x * q, y * q, q, q); }
    stains(ctx, S, 5, 43, 'rgba(66,46,24,0.24)'); { const g = ctx.createLinearGradient(0, S * 0.7, 0, S); g.addColorStop(0, 'rgba(60,46,28,0)'); g.addColorStop(1, 'rgba(60,46,28,0.4)'); ctx.fillStyle = g; ctx.fillRect(0, S * 0.7, S, S * 0.3); }
    const w = Math.max(1, 2.1 * u); for (let i = 0; i <= n; i++) { const p = i * q; for (const v of [0, 1]) { const a = (o, s, c) => { ctx.strokeStyle = c; ctx.lineWidth = s; ctx.beginPath(); if (v) { ctx.moveTo(p + o, 0); ctx.lineTo(p + o, S); } else { ctx.moveTo(0, p + o); ctx.lineTo(S, p + o); } ctx.stroke(); }; a(1.7 * u, w * 1.4, 'rgba(28,22,12,0.42)'); a(0, w, '#77776f'); a(-0.6 * u, w * 0.4, 'rgba(214,214,204,0.6)'); } }
    for (let i = 0; i < 40; i++) { ctx.fillStyle = 'rgba(120,66,30,0.5)'; ctx.fillRect(Math.round(r.next() * n) * q - u, r.next() * S, 2 * u, r.range(6, 26) * u); } // rust
  }, { normal: 2.6 });
}
export function frond() { // palm leaf with transparent gaps
  return build('frond', (ctx, S) => {
    ctx.clearRect(0, 0, S, S); ctx.strokeStyle = '#4f6a2c'; ctx.lineWidth = S / 40; ctx.beginPath(); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2); ctx.stroke();
    for (let i = 0; i < 26; i++) { const x = i / 26 * S; const l = S * 0.48 * (1 - i / 30); ctx.strokeStyle = i % 2 ? '#5d7a34' : '#6b8a3c'; ctx.lineWidth = S / 70;
      ctx.beginPath(); ctx.moveTo(x, S / 2); ctx.lineTo(x + S * 0.06, S / 2 - l); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, S / 2); ctx.lineTo(x + S * 0.06, S / 2 + l); ctx.stroke(); }
  }, { normal: 0 });
}
