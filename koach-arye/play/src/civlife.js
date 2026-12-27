// Where civilians can go: walk-in houses with an open door, and places that hide them from gunfire.
// Built once per level, on first use. Only houses that can really be reached and really have standing room are listed.
import * as THREE from 'three';

const PER_HOUSE = 4;

// connected parts of the walking grid, so that nobody is sent to a place without a way there
function label(W) {
  const N = W.nav.length, lab = new Int32Array(N), w = W.navW, q = new Int32Array(N); let id = 0;
  for (let s = 0; s < N; s++) {
    if (W.nav[s] !== 0 || lab[s]) continue; id++; lab[s] = id; let a = 0, b = 0; q[b++] = s;
    while (a < b) { const k = q[a++], i = k % w; for (const n of [i > 0 ? k - 1 : -1, i < w - 1 ? k + 1 : -1, k - w, k + w]) if (n >= 0 && n < N && !lab[n] && W.nav[n] === 0) { lab[n] = id; q[b++] = n; } }
  }
  return lab;
}
// a person fits here, standing on a floor at height y
function free(W, x, z, y, r = 0.24) {
  for (const b of W.query(x - r, z - r, x + r, z + r, [])) { if (b.maxY <= y + 0.45 || b.minY >= y + 1.7) continue; if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ) return false; }
  return true;
}
function clearLine(W, ax, az, bx, bz, y, r = 0.22) { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2)); for (let i = 0; i <= n; i++) if (!free(W, ax + (bx - ax) * i / n, az + (bz - az) * i / n, y, r)) return false; return true; }

export class CivPlaces {
  constructor(game) {
    this.G = game; const W = this.W = game.world; this.lab = W.nav ? label(W) : null; this.houses = [];
    if (this.lab) for (const d of game.level.doorways || []) {
      const out = this.outside(d); if (!out) continue;
      // standing places inside, reached in a straight line from the doorway
      const cx = d.x + d.nx * 0.45, cz = d.z + d.nz * 0.45; const spots = [];
      for (const depth of [2.6, 3.4, 1.9, 1.3]) for (const side of [0.9, -0.9, 1.9, -1.9, 0]) {
        if (spots.length >= PER_HOUSE) break; const x = d.x + d.nx * depth - d.nz * side, z = d.z + d.nz * depth + d.nx * side;
        if (spots.some(s => Math.hypot(s.x - x, s.z - z) < 0.7)) continue;
        if (Math.abs(W.support(x, z, d.y + 0.6, 0.15) - d.y) > 0.4 || !free(W, x, z, d.y) || !clearLine(W, cx, cz, x, z, d.y)) continue;
        if (!W.raycast(x, d.y + 1, z, 0, 1, 0, 6, { noTerrain: true })) continue;      // must have a roof over it
        spots.push({ x, z, who: null });
      }
      if (spots.length) this.houses.push({ x: d.x, z: d.z, y: d.y, nx: d.nx, nz: d.nz, out, spots, bad: 0, lab: this.at(out[0], out[1]) });
    }
  }
  outside(d) {
    const W = this.W; for (const k of [1.2, 1.7, 2.3, 3]) for (const s of [0, 0.5, -0.5]) {
      const x = d.x - d.nx * k - d.nz * s, z = d.z - d.nz * k + d.nx * s; if (!W.walkable(x, z)) continue;
      const g = W.support(x, z, d.y + 0.5, 0.2); if (d.y - g > 1.6) return null;
      if (clearLine(W, x, z, d.x + d.nx * 0.45, d.z + d.nz * 0.45, Math.max(g, d.y - 0.1))) return [x, z];
    }
    return null;
  }
  at(x, z) { const k = this.W.navIdx(x, z); return k < 0 || !this.lab ? 0 : this.lab[k]; }
  // the part of the grid this person stands in
  region(p) { const w = this.W.nearestWalkable(p.x, p.z, 3); return w ? this.at(w[0], w[1]) : 0; }
  walk(x, z, r, lab) { const p = this.W.nearestWalkable(x, z, r); return p && (!lab || this.at(p[0], p[1]) === lab) ? p : null; }
  hostileNear(x, z, r) { return this.G.enemies.some(e => e.alive && Math.abs(e.pos.x - x) < r && Math.abs(e.pos.z - z) < r); }

  // the best house to run into: close, away from the shooting and not across the player's line of fire
  shelter(c, from, maxD, calm = false) {
    const lab = this.region(c.pos), P = this.G.player, now = this.G.time; let best = null, bs = 1e9;
    const ax = Math.sin(P.camYaw ?? P.yaw), az = Math.cos(P.camYaw ?? P.yaw);
    for (const h of this.houses) {
      const d = Math.hypot(h.out[0] - c.pos.x, h.out[1] - c.pos.z); if (d > maxD || h.lab !== lab || h.bad > now) continue;
      if (!h.spots.some(s => !s.who || s.who === c)) continue;
      let s = d + (calm ? Math.random() * 14 : Math.random() * 3); if (s >= bs) continue;
      if (this.hostileNear(h.x, h.z, 6)) continue;
      if (from) { const dn = Math.hypot(h.x - from.x, h.z - from.z), dc = Math.hypot(c.pos.x - from.x, c.pos.z - from.z); if (dn < 5) continue; if (dn < dc) s += (dc - dn) * 1.2; }
      if (!calm && this.crosses(P.pos, ax, az, c.pos, h.out)) s += 25;
      if (s < bs) { bs = s; best = h; }
    }
    if (!best) return null; const spot = best.spots.find(s => !s.who || s.who === c); spot.who = c; return { h: best, spot };
  }
  crosses(p, ax, az, a, b) { const sd = (x, z) => (x - p.x) * az - (z - p.z) * ax, fw = (x, z) => (x - p.x) * ax + (z - p.z) * az; return sd(a.x, a.z) * sd(b[0], b[1]) < 0 && (fw(a.x, a.z) > 0 || fw(b[0], b[1]) > 0); }
  // no house near: behind something solid, out of sight of the shooting
  cover(c, from) {
    const W = this.W, lab = this.region(c.pos); let best = null, bs = -1e9; const base = Math.atan2(c.pos.z - from.z, c.pos.x - from.x); const P = this.G.player, ax = Math.sin(P.camYaw ?? P.yaw), az = Math.cos(P.camYaw ?? P.yaw);
    for (let i = 0; i < 18; i++) {
      const a = base + (Math.random() - 0.5) * 3.6, r = 9 + Math.random() * 24; const p = this.walk(c.pos.x + Math.cos(a) * r, c.pos.z + Math.sin(a) * r, 3, lab); if (!p) continue;
      const y = W.support(p[0], p[1], c.pos.y + 4); const df = Math.hypot(p[0] - from.x, p[1] - from.z);
      let s = Math.min(df, 45) * 0.5 - r * 0.25 + Math.random() * 3; if (!W.los(from.x, (from.y || 0) + 1.4, from.z, p[0], y + 0.9, p[1])) s += 16;
      if (this.crosses(P.pos, ax, az, c.pos, p)) s -= 10; if (this.hostileNear(p[0], p[1], 7)) s -= 14;
      if (s > bs) { bs = s; best = p; }
    }
    return best;
  }
}
export const places = (game) => (game._civPlaces && game._civPlaces.W === game.world ? game._civPlaces : (game._civPlaces = new CivPlaces(game)));
export { free as standFree, clearLine };
