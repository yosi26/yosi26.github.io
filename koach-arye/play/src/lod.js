// Lighter copies of detailed shapes for soldiers seen from a few metres: points closer together than one cell become one point.
// Every point keeps its own picture coordinates, so the texture stays where it was.
import * as THREE from 'three';
const cache = new WeakMap();
export function lighter(geo, cell) {
  let m = cache.get(geo); if (!m) cache.set(geo, m = new Map()); const key = cell.toFixed(5); if (m.has(key)) return m.get(key);
  const P = geo.attributes.position, n = P.count, I = geo.index?.array, N = I ? I.length : n; const rep = new Map(), to = new Uint32Array(n), first = new Map(), out = new Uint32Array(n), keep = [];
  for (let i = 0; i < n; i++) { const c = Math.round(P.getX(i) / cell) + '|' + Math.round(P.getY(i) / cell) + '|' + Math.round(P.getZ(i) / cell); let r = rep.get(c); if (r === undefined) rep.set(c, r = i); to[i] = r; }
  const U = geo.attributes.uv, Q = geo.attributes.normal; // corners that ended up in the same place with nearly the same picture and direction are shared
  for (let i = 0; i < n; i++) { const k = to[i] + '|' + (U ? Math.round(U.getX(i) * 90) + '|' + Math.round(U.getY(i) * 90) : '') + '|' + (Q ? Math.round(Q.getX(i) * 1.5) + '|' + Math.round(Q.getY(i) * 1.5) + '|' + Math.round(Q.getZ(i) * 1.5) : ''); let f = first.get(k); if (f === undefined) { f = keep.length; keep.push(i); first.set(k, f); } out[i] = f; }
  const idx = [], seen = new Set(); for (let i = 0; i < N; i += 3) { const a = I ? I[i] : i, b = I ? I[i + 1] : i + 1, c = I ? I[i + 2] : i + 2, x = to[a], y = to[b], z = to[c]; if (x === y || y === z || x === z) continue; const s = [x, y, z].sort((p, q) => p - q).join(); if (seen.has(s)) continue; seen.add(s); idx.push(out[a], out[b], out[c]); }
  const g = new THREE.BufferGeometry(); for (const k in geo.attributes) { const A = geo.attributes[k], s = A.itemSize, src = A.isInterleavedBufferAttribute, T = src ? Float32Array : A.array.constructor, d = new T(keep.length * s); keep.forEach((v, j) => { const w = k === 'position' ? to[v] : v; for (let q = 0; q < s; q++) d[j * s + q] = src ? A.getComponent(w, q) : A.array[w * s + q]; }); g.setAttribute(k, new THREE.BufferAttribute(d, s, src ? false : A.normalized)); }
  g.setIndex(idx); m.set(key, g); return g;
}
