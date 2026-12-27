// Procedural level generators: Gaza city, Samaria village, old town, mountain road, community, Judean desert wadi
import { barrierCell, barrierTop } from './scenery.js';
import { surface, bakeOcclusion, hillside, cliffs } from './gfxplus.js';
import { townReady, TOWN_LOTS, TOWN_HOLES, buildTown } from './town.js';
import { settlementReady, buildSettlement } from './settlement.js';
import { makeEnterable, addPane, furnishRect, buildGrounds, flushPanes } from './interiors.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { World } from './world.js';
import { RNG, fbm, clamp, smoothstep, lerp } from './util.js';
import * as TX from './textures.js';
import { settings, geoPreset } from './settings.js';
import { instance, footprint, has, MODELS } from './models.js';

const FLOOR_H = 3.0;
const ARABIC_SHOPS = [['بقالة', '#1f6b3a'], ['مخبز', '#b8322a'], ['حلويات', '#c2571a'], ['صيدلية', '#1d5f8f'], ['مطعم', '#7a2a6b'], ['ملحمة', '#2a6b5f'], ['خضار', '#3f7d24'], ['مكتبة', '#5b4a8a']];

// ---------- geometry helpers ----------
export function cylGeo(x, y, z, rt, rb, h, seg = 10, open = false) { const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); g.translate(x, y + h / 2, z); return g; }
function rockGeo(x, y, z, s, rng, sy = 0.7) {
  const g = new THREE.IcosahedronGeometry(1, 1); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const f = 0.75 + rng.next() * 0.5; p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); }
  g.scale(s * rng.range(0.8, 1.3), s * sy, s * rng.range(0.8, 1.3)); g.rotateY(rng.next() * 6); g.translate(x, y, z); g.computeVertexNormals();
  // uv from position
  const uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) + p.getZ(i)) / 3; uv[i * 2 + 1] = p.getY(i) / 3; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
function wireGeo(a, b, sag = 1.2, r = 0.018) {
  const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector3(lerp(a.x, b.x, t), lerp(a.y, b.y, t) - Math.sin(t * Math.PI) * sag, lerp(a.z, b.z, t))); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, r, 3, false);
}
export function planeGeo(x, y, z, w, d, uvS = 4) {
  const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); g.translate(x, y, z);
  const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / uvS, p.getZ(i) / uvS); return g;
}
function signGeo(x, y, z, w, h, face) { // face: 'n','s','e','w' (direction it faces)
  const g = new THREE.PlaneGeometry(w, h);
  const rot = { s: Math.PI, n: 0, e: Math.PI / 2, w: -Math.PI / 2 }[face]; g.rotateY(rot); g.translate(x, y, z); return g;
}

function L_dome(L, x, y, z, rad) { L.dome(x, y, z, rad); }
// stepped agricultural terraces: flat treads with steep stone risers
export function terrace(h, step) { const q = Math.floor(h / step) * step; const f = (h - q) / step; return q + step * smoothstep(0.8, 1, f); }
function terraceColor(W, base) { return (x, z, y) => { const c = base(x, z, y); const sl = Math.abs(W.h(x + 0.8, z) - W.h(x - 0.8, z)) + Math.abs(W.h(x, z + 0.8) - W.h(x, z - 0.8)); const k = smoothstep(0.6, 1.6, sl); return [lerp(c[0], 1.08, k), lerp(c[1], 1.02, k), lerp(c[2], 0.9, k)]; }; }
// ---------- level object ----------
export class Level {
  constructor(scene, bounds, seed) {
    this.world = new World(scene, bounds); this.rng = new RNG(seed); this.scene = scene;
    this.poi = {}; this.enemySpots = []; this.civSpots = []; this.lamps = []; this.smokes = []; this.fires = [];
    this.doors = []; this.signs = []; this.extra = new THREE.Group(); scene.add(this.extra);
    this.interactables = []; this.ammoCrates = []; this.flags = [];
  }
  // bake height function to grid for speed
  bakeHeight(fn, res = 1) {
    const B = this.world.bounds; const W = Math.ceil((B.maxX - B.minX) / res) + 2, H = Math.ceil((B.maxZ - B.minZ) / res) + 2;
    const g = new Float32Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) g[j * W + i] = fn(B.minX + i * res, B.minZ + j * res);
    this.hgrid = { g, W, H, res };
    this.world.setHeight((x, z) => {
      let fx = (x - B.minX) / res, fz = (z - B.minZ) / res; fx = clamp(fx, 0, W - 1.001); fz = clamp(fz, 0, H - 1.001);
      const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j; const k = j * W + i;
      return (g[k] * (1 - tx) + g[k + 1] * tx) * (1 - tz) + (g[k + W] * (1 - tx) + g[k + W + 1] * tx) * tz;
    });
  }
  terrainMesh(matKey, colorFn, spacing = 2) {
    const B = this.world.bounds; const w = B.maxX - B.minX, d = B.maxZ - B.minZ;
    const sx = Math.ceil(w / spacing), sz = Math.ceil(d / spacing);
    const g = new THREE.PlaneGeometry(w, d, sx, sz); g.rotateX(-Math.PI / 2); g.translate((B.minX + B.maxX) / 2, 0, (B.minZ + B.maxZ) / 2);
    const p = g.attributes.position, uv = g.attributes.uv; const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i); const y = this.world.h(x, z); p.setY(i, y); uv.setXY(i, x / 5, z / 5);
      const c = colorFn ? colorFn(x, z, y) : [1, 1, 1]; col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    if (this.holes?.length) { // cut openings (e.g. the tunnel shaft pit) out of the terrain
      const ix = g.index.array, pa = g.attributes.position, keep = [];
      for (let i = 0; i < ix.length; i += 3) { const cx = (pa.getX(ix[i]) + pa.getX(ix[i + 1]) + pa.getX(ix[i + 2])) / 3, cz = (pa.getZ(ix[i]) + pa.getZ(ix[i + 1]) + pa.getZ(ix[i + 2])) / 3; if (!this.holes.some(h => cx > h[0] && cx < h[2] && cz > h[1] && cz < h[3])) keep.push(ix[i], ix[i + 1], ix[i + 2]); }
      g.setIndex(keep);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const base = this.world.constructor; void base;
    const t = matKey; const mat = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, vertexColors: true, roughness: 1 });
    mat.normalScale.set(1.2, 1.2); cliffs(mat);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = settings.shadows >= 3; this.extra.add(m);
    // far skirt plane to hide edges
    const skMat = hillside(new THREE.MeshStandardMaterial({ color: this.skirtColor || 0x9c8566, roughness: 1 }));
    let mn = 1e9; if (this.hgrid) for (const v of this.hgrid.g) if (v < mn) mn = v; if (mn > 1e8) mn = 0;
    const skirtRects = [[-3000, -3000, 3000, 3000]];
    for (const h of this.holes || []) { const [a, b, c, d] = skirtRects.pop(); skirtRects.push([a, b, h[0], d], [h[2], b, c, d], [h[0], b, h[2], h[1]], [h[0], h[3], h[2], d]); }
    for (const [a, b, c, d] of skirtRects) { const sk = new THREE.Mesh(new THREE.PlaneGeometry(c - a, d - b).rotateX(-Math.PI / 2), skMat); sk.position.set((a + c) / 2, mn - 1.5, (b + d) / 2); this.extra.add(sk); }
    return m;
  }

  // ---------------- props ----------------
  waterTank(x, y, z) { const W = this.world; W.mesh(cylGeo(x, y, z, 0.55, 0.55, 1.1, 12), 'color|#121212|0.5'); W.mesh(cylGeo(x, y + 1.1, z, 0.12, 0.12, 0.08, 8), 'color|#222|0.6'); }
  solarHeater(x, y, z, rot = 0) {
    const W = this.world; const g = new THREE.BoxGeometry(1.0, 0.06, 1.8); g.rotateX(-0.7); g.rotateY(rot); g.translate(x, y + 0.75, z); W.mesh(g, 'color|#1f2a3a|0.2|0.6');
    const t = new THREE.CylinderGeometry(0.25, 0.25, 1.2, 10); t.rotateZ(Math.PI / 2); t.rotateY(rot); t.translate(x - Math.sin(rot) * 0.9, y + 1.3, z - Math.cos(rot) * 0.9); W.mesh(t, 'metal|#b9b9b2|0.3');
    const f = new THREE.BoxGeometry(0.05, 1.3, 0.05); f.translate(x, y + 0.6, z); W.mesh(f, 'metal|#888|0.5');
  }
  dish(x, y, z, rot) { const g = new THREE.SphereGeometry(0.4, 10, 6, 0, Math.PI * 2, 0, 0.9); g.scale(1, 0.4, 1); g.rotateX(-1.2); g.rotateY(rot); g.translate(x, y + 0.5, z); this.world.mesh(g, 'color|#d6d6d0|0.4'); this.world.mesh(cylGeo(x, y, z, 0.03, 0.03, 0.5, 5), 'color|#555'); }
  rebar(x, y, z) { for (let i = 0; i < 4; i++) this.world.mesh(cylGeo(x + (i % 2) * 0.12, y, z + (i >> 1) * 0.12, 0.012, 0.012, 1.2 + this.rng.next() * 0.6, 4), 'color|#5a3a22|0.7|0.4'); }
  barrel(x, y, z, color = '#2f4f6f') { this.world.mesh(cylGeo(x, y, z, 0.3, 0.3, 0.9, 12), `metal|${color}|0.5`); this.world.addBox(x - 0.3, y, z - 0.3, x + 0.3, y + 0.9, z + 0.3, { mk: 'metal' }); }
  tire(x, y, z) { const g = new THREE.TorusGeometry(0.32, 0.12, 6, 12); g.rotateX(Math.PI / 2 + this.rng.range(-0.3, 0.3)); g.translate(x, y + 0.12, z); this.world.mesh(g, 'color|#151515|0.95'); }
  crate(x, y, z, s = 0.8) { this.world.box(x, y + s / 2, z, s, s, s, 'wood', { uv: 1 }); }
  sandbags(x, y, z, len, rot = 0) {
    if (has('firepos') && !this.noGLB) { this.prop('firepos', x, y, z, { length: Math.max(2.4, len) }, -rot, { cover: true }); return; }
    const n = Math.ceil(len / 0.55); const dx = Math.cos(rot), dz = Math.sin(rot);
    for (let row = 0; row < 3; row++) for (let i = 0; i < n; i++) {
      const g = new THREE.CapsuleGeometry(0.16, 0.3, 3, 6); g.rotateZ(Math.PI / 2); g.scale(1, 0.75, 1); g.rotateY(-rot);
      const o = (i - n / 2 + (row % 2) * 0.5) * 0.55; g.translate(x + dx * o, y + 0.13 + row * 0.24, z + dz * o); this.world.mesh(g, 'color|#8a7a5a|0.95');
    }
    const hx = Math.abs(dx) * len / 2 + 0.25, hz = Math.abs(dz) * len / 2 + 0.25;
    this.world.addBox(x - hx, y, z - hz, x + hx, y + 0.75, z + hz, { cover: true });
  }
  concreteBlock(x, y, z, rot = 0) { // jersey barrier
    const W = this.world; const along = Math.abs(Math.cos(rot)) > 0.5;
    const w = along ? 2.4 : 0.6, d = along ? 0.6 : 2.4;
    W.box(x, y + 0.45, z, w, 0.9, d, 'concrete|#b9b4a8|12', { uv: 2 });
  }
  car(x, y, z, rot, burnt = false, color = null) { // Meshy vehicles only (long axis along z at rot 0, along x at rot PI/2)
    const r = this.rng; let name;
    if (burnt) { name = r.chance(0.5) ? 'vehicles/burnt-car-sedan' : 'vehicles/burnt-pickup'; if (r.chance(0.5)) this.smokes.push({ x, y: y + 1, z, s: 0.5, dark: true }); }
    else { const k = r.pick([0, 1, 2, 3, 4, 5]); name = ['vehicles/parked-old-sedan', 'vehicles/parked-taxi', 'vehicles/civilian-delivery-van'][k % 3]; if (color === '#4b5132') name = 'vehicles/fictional-liaison-vehicle'; }
    if (!has(name)) return null;
    return this.prop(name, x, y + 0.03, z, { scale: 1 }, rot, { cover: true }, 1.4);
  }
  pole(x, y, z, h = 7.5) { this.world.mesh(cylGeo(x, y, z, 0.11, 0.14, h, 7), 'concrete|#9a958c|2'); this.world.addBox(x - 0.14, y, z - 0.14, x + 0.14, y + h, z + 0.14, { thin: true });
    const g = new THREE.BoxGeometry(1.4, 0.08, 0.08); g.translate(x, y + h - 0.3, z); this.world.mesh(g, 'color|#2a2a2a'); return new THREE.Vector3(x, y + h - 0.25, z); }
  wiresBetween(a, b) { for (const o of [-0.6, 0, 0.6]) this.world.mesh(wireGeo(new THREE.Vector3(a.x + o, a.y, a.z), new THREE.Vector3(b.x + o, b.y, b.z), 0.6 + this.rng.next()), 'wire', { shadow: false }); }
  lamp(x, y, z, h = 6, armDir = [1, 0]) {
    const W = this.world; W.mesh(cylGeo(x, y, z, 0.07, 0.1, h, 6), 'metal|#555|0.3');
    const ax = x + armDir[0] * 1.2, az = z + armDir[1] * 1.2;
    const arm = new THREE.BoxGeometry(Math.abs(armDir[0]) * 1.2 + 0.06, 0.06, Math.abs(armDir[1]) * 1.2 + 0.06); arm.translate((x + ax) / 2, y + h, (z + az) / 2); W.mesh(arm, 'metal|#555|0.3');
    const bulb = new THREE.BoxGeometry(0.45, 0.12, 0.25); bulb.translate(ax, y + h - 0.08, az); W.mesh(bulb, 'emissive|#ffd59a|6', { shadow: false });
    this.lamps.push(new THREE.Vector3(ax, y + h - 0.4, az));
  }
  oliveTree(x, y, z, s = 1) {
    const r = this.rng; const W = this.world; const kind = r.next(); this._treeCol = kind < 0.7 ? null : kind < 0.85 ? 'color|#4f6e2c|0.9' : 'color|#c9b8b0|0.9'; // olive / fig / almond (blossom)
    const t = new THREE.CylinderGeometry(0.13 * s, 0.26 * s, 1.6 * s, 7, 3); const p = t.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = p.getY(i); p.setX(i, p.getX(i) + Math.sin(k * 3 + x) * 0.12 * s); p.setZ(i, p.getZ(i) + Math.cos(k * 2 + z) * 0.1 * s); }
    t.translate(x, y + 0.8 * s, z); t.computeVertexNormals(); W.mesh(t, 'wood');
    const n = r.int(4, 7);
    for (let i = 0; i < n; i++) {
      const g = new THREE.IcosahedronGeometry(r.range(0.8, 1.25) * s, 1); const q = g.attributes.position;
      for (let k = 0; k < q.count; k++) { const f = 0.8 + r.next() * 0.4; q.setXYZ(k, q.getX(k) * f, q.getY(k) * f * 0.75, q.getZ(k) * f); }
      g.translate(x + r.range(-1, 1) * s, y + (1.8 + r.range(0, 0.9)) * s, z + r.range(-1, 1) * s); g.computeVertexNormals();
      W.foliage(g, this._treeCol || (r.chance(0.5) ? 'color|#6b7650|0.95' : 'color|#7d8762|0.95'), {}, 0.95 * s);
    }
    W.addBox(x - 0.25 * s, y, z - 0.25 * s, x + 0.25 * s, y + 1.8 * s, z + 0.25 * s, { thin: true });
  }
  shrub(x, y, z) { const r = this.rng; for (let i = 0; i < 3; i++) { const g = new THREE.IcosahedronGeometry(r.range(0.35, 0.7), 0); g.scale(1, 0.7, 1); g.translate(x + r.range(-0.5, 0.5), y + 0.3, z + r.range(-0.5, 0.5)); this.world.foliage(g, r.chance(0.5) ? 'color|#4d5e33|0.95' : 'color|#5f6b3c|0.95', { shadow: false }, 0.7); } }
  cypress(x, y, z, s = 1) { const g = new THREE.ConeGeometry(0.9 * s, 7 * s, 8); g.translate(x, y + 3.6 * s, z); this.world.foliage(g, 'color|#2f4026|0.95', {}, 1.0 * s, 'needles'); this.world.addBox(x - 0.3, y, z - 0.3, x + 0.3, y + 3, z + 0.3, { thin: true }); }
  rock(x, y, z, s) { this.world.mesh(rockGeo(x, y + s * 0.3, z, s, this.rng), 'rock|#a88d6a'); this.world.addBox(x - s * 0.8, y, z - s * 0.8, x + s * 0.8, y + s * 0.9, z + s * 0.8, { cover: true }); }
  rubble(x, y, z, size = 4, collide = true) {
    const r = this.rng; const W = this.world;
    for (let i = 0; i < size * 4; i++) {
      const w = r.range(0.4, 2.2), h = r.range(0.15, 0.6), d = r.range(0.4, 1.8);
      const g = new THREE.BoxGeometry(w, h, d); g.rotateX(r.range(-0.5, 0.5)); g.rotateY(r.next() * 3); g.rotateZ(r.range(-0.5, 0.5));
      const rr = r.next() * size * 0.5, a = r.next() * 6.28; const hh = (1 - rr / (size * 0.5)) * size * 0.25;
      g.translate(x + Math.cos(a) * rr, y + hh + h / 2, z + Math.sin(a) * rr);
      const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * w / 2, uv.getY(k) * d / 2);
      W.mesh(g, r.chance(0.6) ? 'concrete|#a49e92|2' : 'plaster|#cdb592|1');
    }
    for (let i = 0; i < 4; i++) { const g = cylGeo(x + r.range(-size, size) * 0.3, y, z + r.range(-size, size) * 0.3, 0.012, 0.012, r.range(0.6, 1.6), 3); g.rotateX(r.range(-0.6, 0.6)); W.mesh(g, 'color|#4a2d1a|0.7|0.4'); }
    if (collide) W.addBox(x - size * 0.35, y, z - size * 0.35, x + size * 0.35, y + size * 0.22, z + size * 0.35, { cover: true });
  }

  // ---------------- buildings ----------------
  // solid multi-story building (not enterable) with roof details. returns roof info
  // a room floor never sits below the ground it stands on
  groundY(x, z, w, d, y) { let top = -1e9; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) top = Math.max(top, this.world.h(x - w / 2 + w * i / 6, z - d / 2 + d * j / 6)); return Math.max(y, top + 0.02); }
  hollowOK(x, z, w, d) { const B = this.world.bounds; return w >= 3.4 && d >= 3.4 && x - w / 2 > B.minX && x + w / 2 < B.maxX && z - d / 2 > B.minZ && z + d / 2 < B.maxZ; }
  solidBuilding(x, z, w, d, floors, opts = {}) {
    const r = this.rng; const W = this.world; let y = opts.y ?? W.h(x, z);
    const hollow = this.hollowOK(x, z, w, d); if (hollow) y = this.groundY(x, z, w, d, y);
    const kind = opts.kind || 'gaza'; const hex = opts.color || r.pick(['#cdb592', '#c9b89a', '#bfae8e', '#b8b0a0']);
    const H = floors * FLOOR_H; const dmg = opts.damaged ?? r.chance(0.25);
    const fac = `facade|${kind}|${dmg ? 9 : r.int(1, 2)}|${dmg ? '#bfae8e' : hex}|${dmg ? 1 : 0}`;
    const base = y - 1.5; // foundations into ground
    const block = (y0, y1) => { W.mesh(this.facadeBox(x, (y0 + y1) / 2, z, w, y1 - y0, d, fac, y), fac); W.addBox(x - w / 2, y0, z - d / 2, x + w / 2, y1, z + d / 2, { building: true }); };
    if (!hollow) block(base, y + H);
    else {
      if (floors > 1) block(y + FLOOR_H, y + H); else W.addBox(x - w / 2, y + FLOOR_H - 0.05, z - d / 2, x + w / 2, y + H, z + d / 2, { building: true });
      W.box(x, y - 1.18, z, w, 2.4, d, 'concrete|#9d978b|5', { uv: 2, collide: false });     // plinth
      (this.grounds || (this.grounds = [])).push({ x, z, w, d, y, wallMat: `plaster|${hex}|2`, style: kind === 'modern' ? 'home' : 'arabHome', shop: opts.shops?.length ? opts.shops : null, damaged: dmg, solid: () => block(base, y + FLOOR_H) });
    }
    // roof slab and parapet
    const ry = y + H; const roofMat = `concrete|#a8a294|3`;
    W.box(x, ry + 0.05, z, w + 0.2, 0.1, d + 0.2, roofMat, { uv: 3, collide: false });
    const ph = 0.9, pt = 0.2;
    W.box(x, ry + ph / 2, z - d / 2 + pt / 2, w, ph, pt, `plaster|${hex}|1`, { uv: 2, props: { cover: true } });
    W.box(x, ry + ph / 2, z + d / 2 - pt / 2, w, ph, pt, `plaster|${hex}|1`, { uv: 2, props: { cover: true } });
    W.box(x - w / 2 + pt / 2, ry + ph / 2, z, pt, ph, d - 2 * pt, `plaster|${hex}|1`, { uv: 2, props: { cover: true } });
    W.box(x + w / 2 - pt / 2, ry + ph / 2, z, pt, ph, d - 2 * pt, `plaster|${hex}|1`, { uv: 2, props: { cover: true } });
    // roof props
    const nTanks = r.int(1, 4);
    for (let i = 0; i < nTanks; i++) this.waterTank(x + r.range(-w / 2 + 1, w / 2 - 1), ry, z + r.range(-d / 2 + 1, d / 2 - 1));
    if (r.chance(0.6)) this.solarHeater(x + r.range(-w / 3, w / 3), ry, z + r.range(-d / 3, d / 3), r.pick([0, Math.PI / 2, Math.PI]));
    if (r.chance(0.4)) this.dish(x + r.range(-w / 3, w / 3), ry, z + r.range(-d / 3, d / 3), r.next() * 6);
    if (r.chance(0.35)) for (let i = 0; i < 4; i++) this.rebar(x + (i % 2 ? 1 : -1) * (w / 2 - 0.5), ry, z + (i < 2 ? 1 : -1) * (d / 2 - 0.5));
    if (kind === 'old' && r.chance(0.4)) { const dr = Math.min(w, d) * r.range(0.18, 0.3); L_dome(this, x + r.range(-w / 5, w / 5), ry, z + r.range(-d / 5, d / 5), dr); }
    else if (r.chance(0.5)) { W.box(x + r.range(-w / 4, w / 4), ry + 1.25, z + r.range(-d / 4, d / 4), 2.5, 2.5, 2.5, `plaster|${hex}|1`, { uv: 2 }); }
    // shop signs on ground floor
    if (opts.shops) for (const side of opts.shops) {
      const [txt, bg] = r.pick(ARABIC_SHOPS); const sw = Math.min(4, (side === 'n' || side === 's' ? w : d) * 0.6);
      const off = 0.06; let sx = x, sz = z;
      if (side === 's') sz = z - d / 2 - off; if (side === 'n') sz = z + d / 2 + off; if (side === 'e') sx = x + w / 2 + off; if (side === 'w') sx = x - w / 2 - off;
      const m = new THREE.Mesh(signGeo(0, 0, 0, sw, sw / 4, side), new THREE.MeshStandardMaterial({ map: TX.sign(txt, bg).map, roughness: 0.6, emissive: 0xffffff, emissiveMap: TX.sign(txt, bg).map, emissiveIntensity: 0.15 }));
      m.position.set(sx, y + 3.3, sz); this.extra.add(m); this.signs.push(m);
      // shutter (only where the shop could not be opened up)
      if (hollow) continue;
      const sh = new THREE.Mesh(signGeo(0, 0, 0, sw, 2.4, side), new THREE.MeshStandardMaterial({ map: TX.metal('#7c7b74', 31, 0.35).map, roughness: 0.6, metalness: 0.5 }));
      sh.position.set(sx + (side === 'e' ? 0.01 : side === 'w' ? -0.01 : 0), y + 1.25, sz + (side === 'n' ? 0.01 : side === 's' ? -0.01 : 0)); this.extra.add(sh);
    }
    // roof spots for enemies
    const spots = [];
    for (const [sx, sz, face] of [[x, z - d / 2 + 0.7, Math.PI], [x, z + d / 2 - 0.7, 0], [x - w / 2 + 0.7, z, -Math.PI / 2], [x + w / 2 - 0.7, z, Math.PI / 2]]) spots.push({ x: sx, y: ry, z: sz, face });
    if (dmg && r.chance(0.5)) this.smokes.push({ x: x + r.range(-w / 3, w / 3), y: ry, z: z + r.range(-d / 3, d / 3), s: 1, dark: true });
    return { roofY: ry, spots, x, z, w, d };
  }
  shopSign(x, y, z, sw, side, txt, bg) {
    const t = TX.sign(txt, bg).map;
    const m = new THREE.Mesh(signGeo(0, 0, 0, sw, sw / 4, side), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.15 }));
    m.position.set(x, y, z); this.extra.add(m); this.signs.push(m);
  }
  // a house or shop beside a road or path: side is the wall that faces the way in
  roadsideHouse(lot) {
    const { x, z, w, d, y, kind, face } = lot; const jew = kind === 'jew'; const shop = kind === 'shop';
    const info = this.smallHouse(x, z, w, d, { y, floors: shop || !jew ? 1 : 2, gable: jew, kind: jew ? 'modern' : 'village', color: this.rng.pick(jew ? ['#efe9dd', '#e9e1cf', '#f2ede4'] : ['#e2d8c2', '#d9ccb0', '#cfc3a8']), shop: shop ? face : null, prefer: [face] });
    if (shop) {
      const [txt, bg] = this.rng.pick(ARABIC_SHOPS); const off = 0.08; const [ox, oz] = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[face];
      this.shopSign(x + ox * (w / 2 + off), info.y + 3.35, z + oz * (d / 2 + off), Math.min(4.5, (ox ? d : w) * 0.65), face, txt, bg);
    }
    return info;
  }
  facadeBox(cx, cy, cz, w, h, d, matKey, baseY) {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(cx, cy, cz);
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    const u0 = (cx * 7.31 + cz * 3.17) % 12; // offset per building to vary atlas
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
      let u, v; if (ny > 0.5) { u = 0.1; v = 0.1; } else if (nx > 0.5) { u = z + u0; v = y - baseY; } else { u = x + u0; v = y - baseY; }
      uv.setXY(i, u / 12, v / 12);
    }
    return g;
  }

  // Enterable building with rooms, door openings and windows.
  // sides: openings per side {n:[{c, w, y0, y1}]...} c = offset along side from center
  // returns {interior points, door positions}
  roomHouse(x, z, w, d, opts = {}) {
    const W = this.world; const r = this.rng; let y = opts.y ?? W.h(x, z);
    // hillside: never let the ground come up through the floor
    { let top = -1e9; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) top = Math.max(top, W.h(x - w / 2 + w * i / 4, z - d / 2 + d * j / 4)); if (top > y + 0.06) y = Math.min(top - 0.06, y + 0.4); }
    const H = opts.height || 3.2; const t = 0.25; const hex = opts.color || '#d6c7a8';
    const wallMat = opts.wallMat || `plaster|${hex}|2`;
    const doors = opts.doors || [{ side: 's', c: 0 }];
    const openings = { n: [], s: [], e: [], w: [] };
    for (const dr of doors) openings[dr.side].push({ c: dr.c, w: dr.w || 1.2, y0: 0, y1: 2.3, door: dr });
    for (const side of ['n', 's', 'e', 'w']) {
      const len = side === 'n' || side === 's' ? w : d;
      const nwin = opts.windows === false ? 0 : Math.floor(len / 3.2);
      for (let i = 0; i < nwin; i++) {
        const c = (i - (nwin - 1) / 2) * (len / Math.max(1, nwin)) * 0.8;
        if (openings[side].some(o => Math.abs(o.c - c) < 1.6)) continue;
        if (r.chance(0.75)) openings[side].push({ c, w: 1.0, y0: 1.0, y1: 2.1, window: true });
      }
    }
    // foundation slab
    W.box(x, y - 0.5 + 0.1, z, w + 0.3, 1.0, d + 0.3, 'concrete|#9d978b|5', { uv: 2, props: { floor: true } });
    const fy = y + 0.1;
    // floor tiles visual
    W.mesh(planeGeo(x, fy + 0.01, z, w - 2 * t, d - 2 * t, 1.2), opts.floorMat || 'stone|#c9b9a0|21', { shadow: false });
    const mkWall = (side) => {
      const horiz = side === 'n' || side === 's'; const len = horiz ? w : d;
      const ox = side === 'e' ? x + w / 2 - t / 2 : side === 'w' ? x - w / 2 + t / 2 : x;
      const oz = side === 'n' ? z + d / 2 - t / 2 : side === 's' ? z - d / 2 + t / 2 : z;
      const ops = openings[side].slice().sort((a, b) => a.c - b.c);
      let cur = -len / 2;
      const seg = (a, b, y0, y1) => { if (b - a < 0.02 || y1 - y0 < 0.02) return; const c = (a + b) / 2, L = b - a;
        if (horiz) W.box(ox + c, fy + (y0 + y1) / 2, oz, L, y1 - y0, t, wallMat, { uv: 2, props: { wall: true } });
        else W.box(ox, fy + (y0 + y1) / 2, oz + c, t, y1 - y0, L, wallMat, { uv: 2, props: { wall: true } }); };
      for (const o of ops) {
        const a = o.c - o.w / 2, b = o.c + o.w / 2;
        seg(cur, a, 0, H); seg(a, b, 0, o.y0); seg(a, b, o.y1, H); cur = b;
        if (o.window) { // dark glass-less frame + shutters
          const fg = horiz ? new THREE.BoxGeometry(o.w, 0.06, t + 0.04) : new THREE.BoxGeometry(t + 0.04, 0.06, o.w);
          fg.translate(horiz ? ox + o.c : ox, fy + o.y0, horiz ? oz : oz + o.c); W.mesh(fg, 'concrete|#bdb6a8|5');
          if (opts.glass !== false) {     // clear glass in a wooden frame: see through it, shoot it out
            const th = 0.04; if (horiz) addPane(this, ox + a, fy + o.y0 + 0.03, oz - th / 2, ox + b, fy + o.y1, oz + th / 2); else addPane(this, ox - th / 2, fy + o.y0 + 0.03, oz + a, ox + th / 2, fy + o.y1, oz + b);
            const frame = (cu, cy, lu, lh) => { if (horiz) W.box(ox + cu, cy, oz, lu, lh, 0.09, 'wood', { collide: false, shadow: false }); else W.box(ox, cy, oz + cu, 0.09, lh, lu, 'wood', { collide: false, shadow: false }); };
            frame(o.c, fy + o.y1 - 0.03, o.w, 0.06); frame(a + 0.03, fy + (o.y0 + o.y1) / 2, 0.06, o.y1 - o.y0); frame(b - 0.03, fy + (o.y0 + o.y1) / 2, 0.06, o.y1 - o.y0); frame(o.c, fy + (o.y0 + o.y1) / 2, 0.04, o.y1 - o.y0);
          }
        }
        if (o.door) { o.door.pos = horiz ? [ox + o.c, oz] : [ox, oz + o.c]; o.door.axis = horiz ? 'x' : 'z'; o.door.side = side; o.door.fy = fy;
          const out = side === 'n' || side === 'e' ? 1 : -1; const sx = o.door.pos[0] + (horiz ? 0 : out * 0.45), sz = o.door.pos[1] + (horiz ? out * 0.45 : 0); const low = W.h(sx, sz);
          if (fy - low > 0.34) W.box(sx, (low + fy) / 2 - 0.3, sz, horiz ? o.w + 0.4 : 0.6, 0.6, horiz ? 0.6 : o.w + 0.4, 'concrete|#9d978b|5', { uv: 2, props: { floor: true } });
        }
      }
      seg(cur, len / 2, 0, H);
    };
    for (const s of ['n', 's', 'e', 'w']) mkWall(s);
    // roof
    W.box(x, fy + H + 0.15, z, w + 0.2, 0.3, d + 0.2, 'concrete|#a8a294|3', { uv: 3 });
    // interior partition
    const rooms = [];
    if (opts.partition !== false && w > 6) {
      const px = x + (opts.partX ?? r.range(-0.15, 0.15) * w); const dw = 1.1, dz = z + (opts.partDoor ?? 0);
      const a = z - d / 2 + t, b = z + d / 2 - t;
      const s1 = dz - dw / 2 - a, s2 = b - (dz + dw / 2);
      if (s1 > 0.05) W.box(px, fy + H / 2, a + s1 / 2, 0.2, H, s1, wallMat, { uv: 2 });
      if (s2 > 0.05) W.box(px, fy + H / 2, b - s2 / 2, 0.2, H, s2, wallMat, { uv: 2 });
      W.box(px, fy + H - 0.4, dz, 0.2, 0.8, dw, wallMat, { uv: 2 });
      rooms.push({ x: (x - w / 2 + px) / 2, z, w: px - (x - w / 2), d }, { x: (px + x + w / 2) / 2, z, w: x + w / 2 - px, d });
    } else rooms.push({ x, z, w, d });
    (this.interiors || (this.interiors = [])).push({ x0: x - w / 2 + t, z0: z - d / 2 + t, x1: x + w / 2 - t, z1: z + d / 2 - t, y0: fy, y1: fy + H, walk: true });
    // furniture
    for (const rm of opts.furniture === false ? [] : rooms) {
      if (r.chance(0.7)) W.box(rm.x + r.range(-rm.w / 4, rm.w / 4), fy + 0.12, rm.z + r.range(-rm.d / 4, rm.d / 4), 1.9, 0.24, 0.9, 'color|#7b5a4a|0.95', { props: { noStand: true } }); // mattress
      if (r.chance(0.6)) { const tx = rm.x + r.range(-rm.w / 4, rm.w / 4), tz = rm.z + r.range(-rm.d / 4, rm.d / 4); W.box(tx, fy + 0.72, tz, 1.2, 0.06, 0.8, 'wood', { uv: 1 }); for (const sx of [-0.5, 0.5]) for (const sz of [-0.32, 0.32]) W.box(tx + sx, fy + 0.36, tz + sz, 0.06, 0.72, 0.06, 'wood', { collide: false }); W.addBox(tx - 0.6, fy, tz - 0.4, tx + 0.6, fy + 0.75, tz + 0.4, { noStand: true }); }
      if (r.chance(0.5)) this.crate(rm.x + rm.w / 2 - 0.8, fy, rm.z + rm.d / 2 - 0.8);
    }
    // roof details
    this.waterTank(x + w / 2 - 1, fy + H + 0.3, z + d / 2 - 1);
    if (r.chance(0.5)) this.solarHeater(x - w / 4, fy + H + 0.3, z, 0);
    const interior = rooms.map(rm => new THREE.Vector3(rm.x, fy, rm.z));
    const info = { x, z, w, d, fy, rooms, interior, doors, H };
    return info;
  }
  // a breachable door blocking an opening
  addDoor(door, color = '#5b4632') {
    const W = this.world; const [px, pz] = door.pos; const w = (door.w || 1.2); const t = 0.08;
    const along = door.axis === 'x';
    const geo = new THREE.BoxGeometry(along ? w : t, 2.3, along ? t : w);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: TX.metal(color, 41, 0.5).map, normalMap: TX.metal(color, 41, 0.5).normalMap, roughness: 0.6, metalness: 0.4 }));
    mesh.position.set(px, door.fy + 1.15, pz); mesh.castShadow = true; this.extra.add(mesh);
    const box = W.addBox(px - (along ? w / 2 : 0.15), door.fy, pz - (along ? 0.15 : w / 2), px + (along ? w / 2 : 0.15), door.fy + 2.3, pz + (along ? 0.15 : w / 2), { door: true });
    const d = { mesh, box, pos: new THREE.Vector3(px, door.fy, pz), open: false, side: door.side };
    this.doors.push(d); return d;
  }
  openDoor(d, blast = false) {
    if (d.open) return; d.open = true; d.blast = blast; d.box.solid = false; this.world.removeBox(d.box);
    if (blast) d.mesh.visible = false;
    else if (d.tower) { const g = d.mesh.geometry.parameters, along = g.width > g.depth, h = Math.max(g.width, g.depth) / 2 - 0.05; d.mesh.rotation.y += Math.PI / 2; d.mesh.position.x += h; d.mesh.position.z += h * (along ? 1 : 1); }
    else { d.mesh.rotation.y += Math.PI / 2; d.mesh.position.x += 0.5; }
    if (d.tower) { this.towers.refresh(d.pos); return; }
    // update nav grid around
    if (this.world.nav) { const W = this.world; for (let dx = -1.5; dx <= 1.5; dx += 0.5) for (let dz = -1.5; dz <= 1.5; dz += 0.5) { const k = W.navIdx(d.pos.x + dx, d.pos.z + dz); if (k >= 0) { const bx = d.pos.x + dx, bz = d.pos.z + dz; let blocked = false; for (const b of W.query(bx - 0.4, bz - 0.4, bx + 0.4, bz + 0.4)) { if (b.maxY > d.pos.y + 0.6 && b.minY < d.pos.y + 1.7) { blocked = true; break; } } W.nav[k] = blocked ? 1 : 0; } } }
  }
  smallHouse(x, z, w, d, opts = {}) { // village/community house with flat or gable roof, walk-in ground floor
    const W = this.world; const r = this.rng; let y = opts.y ?? W.h(x, z);
    const hollow = this.hollowOK(x, z, w, d); if (hollow) y = this.groundY(x, z, w, d, y);
    const floors = opts.floors || 1; const H = floors * FLOOR_H; const kind = opts.kind || 'village';
    const hex = opts.color || r.pick(['#e2d8c2', '#d9ccb0', '#e8e1d2', '#cfc3a8']);
    const fac = `facade|${kind}|${r.int(1, 2)}|${hex}|0`; const base = y - 2;
    const block = (y0, y1) => { W.mesh(this.facadeBox(x, (y0 + y1) / 2, z, w, y1 - y0, d, fac, y), fac); W.addBox(x - w / 2, y0, z - d / 2, x + w / 2, y1, z + d / 2, { building: true }); };
    if (!hollow) block(base, y + H);
    else {
      if (floors > 1) block(y + FLOOR_H, y + H); else W.addBox(x - w / 2, y + FLOOR_H - 0.05, z - d / 2, x + w / 2, y + H, z + d / 2, { building: true });
      W.box(x, y - 2.18, z, w, 4.4, d, 'concrete|#9d978b|5', { uv: 2, collide: false });
      (this.grounds || (this.grounds = [])).push({ x, z, w, d, y, wallMat: kind === 'modern' ? `plaster|${hex}|2` : `stone|${hex}|63`, style: kind === 'modern' ? 'home' : 'arabHome', shop: opts.shop ? [opts.shop] : null, prefer: opts.prefer, damaged: false, solid: () => block(base, y + FLOOR_H) });
    }
    if (opts.gable) {
      const rh = Math.min(w, d) * 0.35; const g = new THREE.CylinderGeometry(0, 1, 1, 4, 1); g.rotateY(Math.PI / 4); g.scale(w * 0.78, rh, d * 0.78); g.translate(x, y + H + rh / 2, z);
      const uv = g.attributes.uv; const p = g.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) / 2, p.getY(i) * 1.5);
      W.mesh(g, 'tiles');
    } else {
      W.box(x, y + H + 0.45, z, w, 0.9, d, `plaster|${hex}|4`, { uv: 2, collide: false });
      W.addBox(x - w / 2, y + H, z - d / 2, x + w / 2, y + H + 0.9, z + d / 2, { cover: true });
      this.waterTank(x + r.range(-w / 3, w / 3), y + H + 0.9, z + r.range(-d / 3, d / 3));
      if (r.chance(0.6)) this.solarHeater(x + r.range(-w / 4, w / 4), y + H + 0.9, z, 0);
    }
    return { roofY: y + H, x, z, w, d, y };
  }
  wall(x0, z0, x1, z1, h = 1.2, mat = 'stone|#cfc1a3|3', t = 0.5) { // low wall / terrace
    const W = this.world; const len = Math.hypot(x1 - x0, z1 - z0); const n = Math.max(1, Math.ceil(len / 3));
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n; const xa = lerp(x0, x1, a), za = lerp(z0, z1, a), xb = lerp(x0, x1, b), zb = lerp(z0, z1, b);
      const cx = (xa + xb) / 2, cz = (za + zb) / 2; const y = Math.min(W.h(xa, za), W.h(xb, zb), W.h(cx, cz));
      const horiz = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      W.box(cx, y + h / 2 - 0.3, cz, horiz ? Math.abs(xb - xa) + 0.05 : t, h + 0.6, horiz ? t : Math.abs(zb - za) + 0.05, mat, { uv: 2, props: { cover: true } });
    }
  }
  fence(x0, z0, x1, z1, h = 2.6) { // security fence
    const W = this.world; const len = Math.hypot(x1 - x0, z1 - z0); const n = Math.ceil(len / 3); const horiz = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8c9090, metalness: 0.7, roughness: 0.4, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
    for (let i = 0; i <= n; i++) { const t = i / n; const x = lerp(x0, x1, t), z = lerp(z0, z1, t); const y = W.h(x, z); W.mesh(cylGeo(x, y, z, 0.04, 0.04, h + 0.3, 5), 'metal|#77797a|0.3'); }
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n; const xa = lerp(x0, x1, a), za = lerp(z0, z1, a), xb = lerp(x0, x1, b), zb = lerp(z0, z1, b);
      const cx = (xa + xb) / 2, cz = (za + zb) / 2; const y = W.h(cx, cz);
      const g = new THREE.PlaneGeometry(Math.hypot(xb - xa, zb - za), h); if (!horiz) g.rotateY(Math.PI / 2); g.translate(cx, y + h / 2, cz);
      const m = new THREE.Mesh(g, mat); this.extra.add(m);
      W.addBox(cx - (horiz ? Math.abs(xb - xa) / 2 : 0.08), y - 0.5, cz - (horiz ? 0.08 : Math.abs(zb - za) / 2), cx + (horiz ? Math.abs(xb - xa) / 2 : 0.08), y + h, cz + (horiz ? 0.08 : Math.abs(zb - za) / 2), { fence: true, glass: true, thin: true });
    }
  }
  stall(x, z, rot = 0) { // market stall
    const W = this.world; const y = W.h(x, z); const r = this.rng;
    W.box(x, y + 0.45, z, 2.2, 0.9, 1.0, 'wood', { uv: 1, props: { cover: true } });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) W.mesh(cylGeo(x + sx * 1.05, y, z + sz * 0.45, 0.03, 0.03, 2.3, 4), 'wood');
    const g = new THREE.PlaneGeometry(2.5, 1.4); g.rotateX(-Math.PI / 2 + 0.25); g.translate(x, y + 2.3, z);
    W.mesh(g, `color|${r.pick(['#a8352b', '#2b5ea8', '#d9a62b', '#3c8a4a', '#e0e0d6'])}|0.9`);
    for (let i = 0; i < 6; i++) { const b = new THREE.SphereGeometry(0.09, 6, 4); b.translate(x + r.range(-0.9, 0.9), y + 0.95, z + r.range(-0.35, 0.35)); W.mesh(b, `color|${r.pick(['#d8401f', '#e8a01f', '#4f9a2a', '#a01f2f'])}|0.6`, { shadow: false }); }
    void rot;
  }
  // a strip that hugs the ground: finely cut along and across, facing up, a hair above the highest ground beneath it
  roadRibbon(points, width, matKey = 'asphalt', lift = 0.04) {
    const W = this.world; const pos = [], uv = [], idx = []; let acc = 0; const pts = [];
    for (let i = 0; i < points.length; i++) { const p = points[i], q = points[i + 1]; pts.push(p); if (!q) break; const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 1.6); for (let k = 1; k < n; k++) pts.push([lerp(p[0], q[0], k / n), lerp(p[1], q[1], k / n)]); }
    const cols = Math.max(1, Math.round(width / 1.7)), C = cols + 1;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dz = q[1] - o[1]; const L = Math.hypot(dx, dz) || 1; const nx = -dz / L, nz = dx / L;
      if (i > 0) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      for (let c = 0; c <= cols; c++) { const s = c / cols * 2 - 1, x = p[0] + nx * width / 2 * s, z = p[1] + nz * width / 2 * s; const y = Math.max(W.h(x, z), W.h(x + 0.7, z), W.h(x - 0.7, z), W.h(x, z + 0.7), W.h(x, z - 0.7)); pos.push(x, y + lift + 0.015, z); uv.push((s + 1) / 2 * width / 4, acc / 4); }
      if (i < pts.length - 1) for (let c = 0; c < cols; c++) { const a = i * C + c; idx.push(a, a + 1, a + C, a + 1, a + C + 1, a + C); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    W.mesh(g, matKey, { shadow: false });
  }

  // ---------------- researched environment pieces ----------------
  sea(edgeX, y = -0.42) { // Mediterranean on the west edge (Gaza coast)
    const wn = TX.waterNormal();
    const mat = new THREE.MeshStandardMaterial({ color: 0x2b8592, roughness: 0.1, metalness: 0.05, normalMap: wn.normalMap, normalScale: new THREE.Vector2(0.6, 0.6) });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), mat); m.position.set(edgeX - 1500, y, 0); m.receiveShadow = true; this.extra.add(m);
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(3, 900).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
    foam.position.set(edgeX + 0.5, y + 0.02, 0); this.extra.add(foam);
    this.water = { mat, foam, t: 0 };
  }
  boat(x, z, rot = 0) { // small Gaza fishing boat pulled up on the sand
    const W = this.world; const y = W.h(x, z); const r = this.rng;
    const g = new THREE.BoxGeometry(2.0, 0.9, 6, 2, 1, 8); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const zz = p.getZ(i), yy = p.getY(i); const taper = zz > 1.2 ? 1 - (zz - 1.2) / 1.8 * 0.92 : (zz < -2.4 ? 0.85 : 1); p.setX(i, p.getX(i) * taper * (yy < 0 ? 0.7 : 1)); if (zz > 2.2 && yy > 0) p.setY(i, yy + 0.25); }
    g.computeVertexNormals(); g.rotateY(rot); g.translate(x, y + 0.45, z); W.mesh(g, `color|${r.pick(['#e9e6dc', '#2c6aa0', '#c9472f', '#3b8a6a'])}|0.6`);
    const ex = Math.abs(Math.sin(rot)) * 3 + Math.abs(Math.cos(rot)) * 1.1, ez = Math.abs(Math.cos(rot)) * 3 + Math.abs(Math.sin(rot)) * 1.1;
    W.addBox(x - ex, y, z - ez, x + ex, y + 1, z + ez, { cover: true });
  }
  greenhouse(x, z, len = 28, rad = 3) {
    const W = this.world; const y = W.h(x, z);
    const g = new THREE.CylinderGeometry(rad, rad, len, 14, 1, true, -Math.PI / 2, Math.PI); g.rotateX(Math.PI / 2); g.translate(x, y, z); W.mesh(g, 'greenhouse', { shadow: false });
    for (let k = -len / 2; k <= len / 2; k += 4) { const t = new THREE.TorusGeometry(rad, 0.03, 4, 16, Math.PI); t.translate(x, y, z + k); W.mesh(t, 'metal|#b9bbb6|0.2'); }
    W.addBox(x - rad, y, z - len / 2, x + rad, y + rad, z + len / 2, { greenhouse: true });
    W.mesh(planeGeo(x, y + 0.04, z, rad * 1.8, len - 0.5, 4), 'fields', { shadow: false });
  }
  farmland(x0, z0, x1, z1) {
    const W = this.world; const r = this.rng;
    W.mesh(planeGeo((x0 + x1) / 2, W.h((x0 + x1) / 2, (z0 + z1) / 2) + 0.03, (z0 + z1) / 2, x1 - x0, z1 - z0, 14), 'fields', { shadow: false });
    for (let z = z0 + 6; z < z1 - 6; z += 9) if (r.chance(0.6)) this.greenhouse((x0 + x1) / 2 + r.range(-3, 3), z, Math.min(28, x1 - x0 - 4), 2.6);
    if (r.chance(0.5)) this.smallHouse(x0 + 6, z0 + 6, 7, 6, { kind: 'village', floors: 1 });
    for (let i = 0; i < 6; i++) this.oliveTree(r.range(x0, x1), W.h(x0, z0), r.range(z0, z1), r.range(0.7, 1));
  }
  campBlock(x0, z0, x1, z1, spots) { // dense refugee-camp fabric: 2-4 floors, 1.5-3 m alleys
    const r = this.rng; let x = x0;
    while (x < x1 - 4) {
      const w = Math.min(r.range(6, 9.5), x1 - x); let z = z0;
      while (z < z1 - 4) {
        const d = Math.min(r.range(5.5, 10), z1 - z); const alley = r.chance(0.3) ? 0.12 : r.range(1.4, 2.7); // many houses share walls
        const cx = x + (w - alley) / 2, cz = z + (d - alley) / 2;
        if (r.chance(0.07)) this.rubble(cx, 0, cz, 4);
        else { const info = this.solidBuilding(cx + r.range(-0.3, 0.3), cz, w - alley, d - alley, r.pick([1, 2, 2, 3, 3, 3, 4, 4]), { kind: 'gaza', color: r.pick(['#bdb4a2', '#c4b69a', '#a8a296', '#cfc3a8', '#b3a58c']), y: this.world.h(cx, cz), damaged: r.chance(0.3) }); if (spots && r.chance(0.2)) spots.push(...info.spots.slice(0, 1).map(s => ({ ...s, roof: true }))); }
        z += d;
      }
      x += w;
    }
    for (let i = 0; i < 26; i++) { const a = new THREE.Vector3(r.range(x0, x1), r.range(5, 8), r.range(z0, z1)); const b = a.clone().add(new THREE.Vector3(r.range(-9, 9), r.range(-1, 1), r.range(-9, 9))); this.world.mesh(wireGeo(a, b, 0.4, 0.012), 'wire', { shadow: false }); }
  }
  dome(x, y, z, rad, mat = 'stone|#d8c9a8|3') { const g = new THREE.SphereGeometry(rad, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); g.translate(x, y, z); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rad * 2, uv.getY(i) * rad); this.world.mesh(g, mat); }
  clockTower(x, z) { // late-Ottoman style square clock tower (inspired by Nablus' Manara)
    const W = this.world; const y = W.h(x, z); const H = 17;
    W.box(x, y + 0.6, z, 4.2, 1.2, 4.2, 'stone|#cfc1a3|3', { uv: 2, props: { cover: true } });
    W.box(x, y + H / 2, z, 2.8, H, 2.8, 'stone|#dccfb2|33', { uv: 2 });
    W.box(x, y + H + 0.3, z, 3.4, 0.6, 3.4, 'stone|#cfc1a3|3', { uv: 2, collide: false });
    const cap = new THREE.ConeGeometry(1.9, 3.2, 4); cap.rotateY(Math.PI / 4); cap.translate(x, y + H + 2.2, z); W.mesh(cap, 'metal|#6f7a6a|0.3');
    const ct = TX.clockFace();
    for (const [dx, dz, ry] of [[0, 1.42, 0], [0, -1.42, Math.PI], [1.42, 0, Math.PI / 2], [-1.42, 0, -Math.PI / 2]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), new THREE.MeshStandardMaterial({ map: ct.map, roughness: 0.7 })); m.position.set(x + dx, y + H - 2, z + dz); m.rotation.y = ry; this.extra.add(m); }
  }
  soapStacks(x, z) { // Nabulsi soap drying towers
    const W = this.world; const y = W.h(x, z); const r = this.rng;
    for (let i = 0; i < 3; i++) { const h = r.range(1.6, 2.4); const g = new THREE.CylinderGeometry(0.25, 0.6, h, 10, 6, true); g.translate(x + i * 1.5, y + h / 2, z); W.mesh(g, 'color|#e9dfc4|0.9'); }
    W.addBox(x - 0.7, y, z - 0.7, x + 3.7, y + 2, z + 0.7, { cover: true });
  }
  watchTower(x, z, rot = 0) { // concrete pillbox tower (checkpoints / roads)
    const W = this.world; const y = W.h(x, z);
    W.box(x, y + 2.5, z, 2.6, 5, 2.6, 'concrete|#9e9a8f|19', { uv: 2 });
    W.box(x, y + 6, z, 3.4, 2, 3.4, 'concrete|#a7a397|19', { uv: 2 });
    for (const [dx, dz] of [[0, 1.71], [0, -1.71], [1.71, 0], [-1.71, 0]]) { const s = new THREE.BoxGeometry(Math.abs(dz) > 0 ? 2.2 : 0.05, 0.35, Math.abs(dx) > 0 ? 2.2 : 0.05); s.translate(x + dx, y + 6.3, z + dz); W.mesh(s, 'dark', { shadow: false }); }
    W.box(x, y + 7.15, z, 3.6, 0.3, 3.6, 'metal|#6c6f6a|0.3', { uv: 2, collide: false });
    const net = new THREE.BoxGeometry(3.8, 2.4, 3.8); net.translate(x, y + 6, z); this.world.mesh(net, 'color|#3e4a35|0.95', { shadow: false });
    void rot;
  }
  earthMound(x, z, len = 6, rot = 0) { const W = this.world; const y = W.h(x, z); const g = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(len / 2, 1.4, 1.6); g.rotateY(rot); g.translate(x, y - 0.1, z); W.mesh(g, 'ground|#8a7656|92|1'); W.addBox(x - len / 2, y, z - 1.6, x + len / 2, y + 1.3, z + 1.6, { cover: true }); }
  roadSign(x, z, lines, rot = 0) { // green inter-city road sign (Hebrew / Arabic / English)
    const W = this.world; const y = W.h(x, z);
    for (const s of [-1, 1]) W.mesh(cylGeo(x + Math.cos(rot) * s * 1.2, y, z - Math.sin(rot) * s * 1.2, 0.06, 0.06, 3.6, 6), 'color|#5f625e|0.7');
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const ctx = c.getContext('2d');
    ctx.fillStyle = '#1d6b3c'; ctx.fillRect(0, 0, 512, 256); ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, 496, 240);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 56px Heebo, Arial'; ctx.direction = 'rtl'; ctx.fillText(lines[0], 256, 80); ctx.font = 'bold 46px Arial'; ctx.fillText(lines[1] || '', 256, 150); ctx.direction = 'ltr'; ctx.font = 'bold 40px Arial'; ctx.fillText(lines[2] || '', 256, 215);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, side: THREE.DoubleSide })); m.position.set(x, y + 3.2, z); m.rotation.y = rot; this.extra.add(m);
  }
  distantMountain(x, z, rad, h, seed = 1) { // big far-away ridge (e.g. Mount Ebal / Gerizim around Nablus)
    const g = new THREE.SphereGeometry(rad, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i); const n = fbm(X * 0.004 + seed, Z * 0.004, 4); p.setY(i, Y / rad * h * (0.75 + n * 0.6)); p.setX(i, X * (1 + n * 0.1)); }
    g.computeVertexNormals(); g.translate(x, -2, z);
    const m = new THREE.Mesh(g, hillside(new THREE.MeshStandardMaterial({ color: 0x8f8068, roughness: 1, flatShading: false }))); this.extra.add(m);
  }
  stream(points, width = 2.2) { // shallow stream with pools (Wadi Qelt)
    const W = this.world; const pos = [], idx = [];
    points.forEach((p, i) => { for (const s of [-1, 1]) { const x = p[0] + s * width / 2 * (1 + Math.sin(i * 0.7) * 0.5); pos.push(x, W.h(p[0], p[1]) + 0.06, p[1]); } if (i < points.length - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const wn = TX.waterNormal(); const mat = new THREE.MeshStandardMaterial({ color: 0x5f8a7a, roughness: 0.1, metalness: 0.1, normalMap: wn.normalMap, transparent: true, opacity: 0.85 });
    const m = new THREE.Mesh(g, mat); this.extra.add(m); this.water = this.water || { mat, t: 0 };
    // reeds and green shrubs along the stream
    const r = this.rng;
    for (let i = 0; i < points.length; i += 2) for (let k = 0; k < 3; k++) { const [px, pz] = points[i]; const x = px + r.sign() * r.range(1.2, 3), z = pz + r.range(-2, 2); if (this.noGrow?.(x, z)) continue; const y = W.h(x, z);
      const b = new THREE.IcosahedronGeometry(r.range(0.5, 1.1), 1); b.scale(1, r.range(0.7, 1.6), 1); b.translate(x, y + 0.5, z); W.foliage(b, r.chance(0.5) ? 'color|#5a6f38|0.95' : 'color|#687d42|0.95', {}, 0.85); }
  }
  aqueduct(points) { // ancient stone water channel along the cliff
    const W = this.world;
    for (let i = 0; i < points.length - 1; i++) { const [ax, ay, az] = points[i], [bx, by, bz] = points[i + 1]; const len = Math.hypot(bx - ax, bz - az); const g = new THREE.BoxGeometry(1.2, 0.8, len); g.rotateY(Math.atan2(bx - ax, bz - az)); g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); W.mesh(g, 'stone|#b8a682|71'); }
  }
  laundry(x, y, z, len, rot = 0) { // clothes line strung across a camp alley
    const r = this.rng; const a = new THREE.Vector3(x - Math.cos(rot) * len / 2, y, z + Math.sin(rot) * len / 2), b = new THREE.Vector3(x + Math.cos(rot) * len / 2, y, z - Math.sin(rot) * len / 2);
    this.world.mesh(wireGeo(a, b, 0.25, 0.01), 'wire', { shadow: false });
    const n = Math.floor(len / 0.7);
    for (let i = 1; i < n; i++) { const t = i / n; if (r.chance(0.3)) continue; const w = r.range(0.35, 0.6), h = r.range(0.4, 0.8);
      const g = new THREE.PlaneGeometry(w, h); g.rotateY(rot); g.translate(lerp(a.x, b.x, t), y - Math.sin(t * Math.PI) * 0.25 - h / 2, lerp(a.z, b.z, t));
      this.world.mesh(g, `cloth|${r.pick(['#d9d4c8', '#3c5a8a', '#a33a3a', '#6b8a4a', '#e0c060', '#4a4a4a', '#b07ab0'])}`, { shadow: false }); }
  }
  // ---- user GLB props (vehicles, ruins, crates, guards) ----
  prop(name, x, y, z, fit, rotY = 0, colProps = { cover: true }, colH = null) {
    const o = instance(name, fit, rotY); if (!o) return null;
    o.position.set(x, y ?? this.world.h(x, z), z); this.extra.add(o);
    if (colProps) { const f = footprint(o); this.world.addBox(x - f.hx * 0.92, o.position.y, z - f.hz * 0.92, x + f.hx * 0.92, o.position.y + (colH ?? f.h * 0.9), z + f.hz * 0.92, colProps); }
    return o;
  }
  // only Meshy-made vehicles are used: 'hummer' -> liaison vehicle, 'ambulance' -> medical vehicle (Meshy vehicles face +z); there is no Meshy tank, so none is placed
  vehicleProp(name, x, z, yaw, length) {
    const m = { hummer: 'vehicles/fictional-liaison-vehicle', ambulance: 'vehicles/fictional-medical-vehicle' }[name]; if (!m || !has(m)) return null;
    return this.prop(m, x, null, z, { length: name === 'hummer' ? Math.min(length, 4.6) : length }, yaw, { cover: true });
  }
  guard(x, z, yaw, k = 0) { const n = ['team2', 'team4'][k % 2]; if (!has(n)) return null; return this.prop(n, x, null, z, { height: 1.8 }, yaw, null); }
  ammoCrate(x, z, rot = 0) { if (!has('ammobox')) { this.crate(x, this.world.h(x, z), z, 0.7); return null; } const o = this.prop('ammobox', x, null, z, { length: 0.9 }, rot, { cover: true }); this.ammoCrates.push(o.position.clone()); return o; }
  ruin(x, z, size = 13) { // rubble pile for a destroyed house, only on open ground (never inside another building)
    const h = size * 0.38; for (const bx of this.world.query(x - h, z - h, x + h, z + h)) if (bx.building) return null;
    this.rubble(x, this.world.h(x, z), z, size * 0.65); return null;
  }
  hesco(x, z, n = 4, rot = 0) { // wire-mesh sand barriers
    const W = this.world; const dx = Math.cos(rot), dz = -Math.sin(rot);
    for (let i = 0; i < n; i++) { const cx = x + dx * (i - (n - 1) / 2) * 1.12, cz = z + dz * (i - (n - 1) / 2) * 1.12; const y = W.h(cx, cz);
      const sd = Math.round(cx * 13 + cz * 7) + i; const g = barrierCell(Math.abs(sd)); g.rotateY(rot); g.translate(cx, y + 0.625, cz); W.mesh(g, 'hesco', {});
      const t = barrierTop(Math.abs(sd)); t.rotateY(rot); t.translate(cx, y + 1.25, cz); W.mesh(t, 'ground|#a18a62|7|1', { shadow: false }); }
    const hx = Math.abs(dx) * n * 0.56 + Math.abs(dz) * 0.56, hz = Math.abs(dz) * n * 0.56 + Math.abs(dx) * 0.56; W.addBox(x - hx, W.h(x, z), z - hz, x + hx, W.h(x, z) + 1.25, z + hz, { cover: true });
  }
  palm(x, z, s = 1) { // date palm
    const W = this.world; const y = W.h(x, z); const r = this.rng; const H = r.range(6, 9) * s; const lean = r.range(-0.2, 0.2);
    const pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push(new THREE.Vector3(x + Math.sin(lean) * t * t * H * 0.3, y + t * H, z + Math.cos(lean) * t * t * H * 0.08)); }
    W.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.2 * s, 7, false), 'bark|#7a6448');
    const top = pts[6];
    for (let i = 0; i < 11; i++) { const a = i / 11 * Math.PI * 2 + r.range(-0.2, 0.2); const len = r.range(2.6, 3.6) * s; const g = new THREE.PlaneGeometry(len, 0.7 * s, 4, 1); const pp = g.attributes.position;
      for (let j = 0; j < pp.count; j++) { const u = (pp.getX(j) + len / 2) / len; pp.setY(j, pp.getY(j) * (1 - u * 0.7)); pp.setZ(j, -u * u * 1.4 * s); }
      g.rotateX(-Math.PI / 2); g.translate(len / 2, 0, 0); g.rotateZ(-r.range(0.1, 0.5)); g.rotateY(a); g.translate(top.x, top.y, top.z); W.mesh(g, 'frond', { shadow: false }); }
    W.addBox(x - 0.25, y, z - 0.25, x + 0.25, y + 3, z + 0.25, { thin: true });
  }
  minaret(x, z, h = 26) {
    const W = this.world; const y = W.h(x, z);
    W.mesh(cylGeo(x, y, z, 1.4, 1.6, h * 0.62, 10), 'stone|#e3d8c2|3'); W.mesh(cylGeo(x, y + h * 0.62, z, 2.1, 1.5, 0.6, 12), 'stone|#d6c9ae|3');
    W.mesh(cylGeo(x, y + h * 0.62 + 0.6, z, 1.15, 1.15, h * 0.25, 10), 'stone|#e3d8c2|3');
    const c = new THREE.ConeGeometry(1.3, h * 0.13, 10); c.translate(x, y + h * 0.87 + h * 0.065, z); W.mesh(c, 'metal|#4f7f6a|0.4');
    W.addBox(x - 1.6, y, z - 1.6, x + 1.6, y + h * 0.62, z + 1.6, { building: true });
  }
  flag(x, z, h = 6) { const W = this.world; const y = W.h(x, z); W.mesh(cylGeo(x, y, z, 0.05, 0.06, h, 6), 'metal|#b8b8b8|0.3');
    const g = new THREE.PlaneGeometry(1.8, 1.2, 10, 4); const pp = g.attributes.position; for (let j = 0; j < pp.count; j++) pp.setZ(j, Math.sin((pp.getX(j) + 0.9) * 2.4) * 0.12 * (pp.getX(j) + 0.9));
    g.translate(0.9, 0, 0); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: TX.flagPatch().map, side: THREE.DoubleSide, roughness: 0.9 })); m.position.set(x + 0.05, y + h - 0.65, z); this.extra.add(m); this.flags.push(m); }
  puddle(x, z, r = 2) { const g = new THREE.CircleGeometry(r, 18); const pp = g.attributes.position; for (let j = 1; j < pp.count; j++) { const k = 0.7 + this.rng.next() * 0.45; pp.setX(j, pp.getX(j) * k); pp.setY(j, pp.getY(j) * k * 0.8); }
    g.rotateX(-Math.PI / 2); g.translate(x, this.world.h(x, z) + 0.045, z); const m = new THREE.Mesh(g, this.puddleMat || (this.puddleMat = new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.72 }))); this.extra.add(m); }
  // IDF staging area: vehicles, guards, HESCO, flag, ammo crates
  base(x, z, yaw = 0, opts = {}) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const at = (a, b) => [x + rx * a + fx * b, z + rz * a + fz * b];
    if (opts.hummer !== false) { const [hx, hz] = at(opts.humX ?? 7.5, opts.humZ ?? -3); this.vehicleProp('hummer', hx, hz, yaw + 0.15, 4.9); }
    if (opts.ambulance) { const [ax, az] = at(opts.ambX ?? 8, opts.ambZ ?? 6); this.vehicleProp('ambulance', ax, az, yaw - 0.1, 6.2); }
    { const [gx, gz] = at(-3.5, -1); this.guard(gx, gz, yaw + 0.4, 0); } { const [gx, gz] = at(4, 1.5); this.guard(gx, gz, yaw - 0.6, 1); }
    { const [cx, cz] = at(2.5, -4.5); this.ammoCrate(cx, cz, yaw); } { const [cx, cz] = at(3.6, -4.2); this.ammoCrate(cx, cz, yaw + 0.3); }
    { const [hx, hz] = at(-1, -7.5); this.hesco(hx, hz, opts.hescoN || 6, -yaw); }
    { const [fx2, fz2] = at(-5, -5); this.flag(fx2, fz2); }
  }
  update(dt) {
    for (const f of this.flags) { const pp = f.geometry.attributes.position; this._ft = (this._ft || 0) + dt * 0.35; for (let j = 0; j < pp.count; j++) { const u = pp.getX(j); pp.setZ(j, Math.sin(u * 2.4 - this._ft * 6) * 0.12 * u); } pp.needsUpdate = true; }
    if (this.water) { this.water.t += dt; const nm = this.water.mat.normalMap; if (nm) { nm.offset.x = this.water.t * 0.004; nm.offset.y = this.water.t * 0.006; } if (this.water.foam) this.water.foam.material.opacity = 0.25 + Math.sin(this.water.t * 0.8) * 0.12; } }
  // phones: every building model is ~20 separate meshes. Merge the ones that never move, per material and map block.
  batchStatic() {
    this.extra.updateMatrixWorld(true);
    const groups = new Map(); const roots = []; this.extra.traverse(o => { if (o.userData.batch) roots.push(o); });
    const c = new THREE.Vector3();
    for (const root of roots) root.traverse(m => {
      if (!m.isMesh || m.isSkinnedMesh || Array.isArray(m.material) || m.material.transparent || !m.visible) return;
      const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox(); g.boundingBox.getCenter(c).applyMatrix4(m.matrixWorld);
      // plain untextured paints with the same surface are one draw call, whatever their colour (baked into the vertices)
      const t = m.material; const plain = !(t.map || t.normalMap || t.roughnessMap || t.metalnessMap || t.emissiveMap || t.alphaMap || t.aoMap || t.vertexColors) && t.color && t.onBeforeCompile === THREE.Material.prototype.onBeforeCompile;
      const look = plain ? `P|${t.type}|${t.roughness}|${t.metalness}|${t.emissive?.getHex()}|${t.emissiveIntensity}|${t.envMapIntensity}|${t.side}|${t.flatShading}` : t.uuid;
      const key = `${look}|${m.castShadow ? 1 : 0}|${Math.floor((c.x + 50) / 100)},${Math.floor((c.z + 50) / 100)}`;
      let a = groups.get(key); if (!a) groups.set(key, a = []); a.push(m);
    });
    const v = new THREE.Vector3(); const nm = new THREE.Matrix3(); const paints = new Map();
    for (const [key, list] of groups) {
      if (list.length < 2) continue;
      const paint = key.startsWith('P|'); const colors = !!list[0].material.vertexColors; const geos = [];
      for (const m of list) {
        const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; const n = src.attributes.position.count; const g = new THREE.BufferGeometry(); nm.getNormalMatrix(m.matrixWorld);
        const take = (name, size, fn) => { const A = src.attributes[name]; const out = new Float32Array(n * size); if (A) for (let i = 0; i < n; i++) { if (fn) { v.fromBufferAttribute(A, i); fn(v); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; } else for (let k = 0; k < size; k++) out[i * size + k] = A.getComponent(i, k); } g.setAttribute(name, new THREE.BufferAttribute(out, size)); };
        take('position', 3, p => p.applyMatrix4(m.matrixWorld)); take('normal', 3, p => p.applyMatrix3(nm).normalize()); take('uv', 2); if (colors) take('color', src.attributes.color?.itemSize || 3);
        if (paint) { const col = m.material.color, out = new Float32Array(n * 3); for (let i = 0; i < n; i++) { out[i * 3] = col.r; out[i * 3 + 1] = col.g; out[i * 3 + 2] = col.b; } g.setAttribute('color', new THREE.BufferAttribute(out, 3)); }
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false); geos.forEach(g => g.dispose()); if (!merged) continue;
      let mat = list[0].material;
      if (paint) { const pk = key.split('|').slice(0, -2).join('|'); mat = paints.get(pk); if (!mat) { mat = list[0].material.clone(); mat.color.setRGB(1, 1, 1); mat.vertexColors = true; paints.set(pk, mat); } }
      const mesh = new THREE.Mesh(merged, mat); mesh.castShadow = list[0].castShadow; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.extra.add(mesh);
      for (const m of list) m.removeFromParent();
    }
  }
  finalize() {
    const t = performance.now();
    try { buildGrounds(this); } catch (e) { console.warn('[grounds]', e); }
    try { flushPanes(this); } catch (e) { console.warn('[panes]', e); }
    try { this.batchStatic(); } catch (e) { console.warn('[batch]', e); }
    this.world.finalize(); const t2 = performance.now();
    this.world.buildNav(1);
    // AI and civilians stay out of the rooms (doorways are narrower than the nav grid)
    for (const q of (this.interiors || []).filter(q => !q.walk)) { const W = this.world, B = W.bounds; for (let x = q.x0; x <= q.x1 + 0.5; x += 0.5) for (let z = q.z0; z <= q.z1 + 0.5; z += 0.5) { const k = W.navIdx(Math.min(x, q.x1), Math.min(z, q.z1)); if (k >= 0) W.nav[k] = 1; } }
    this.towers?.finish();
    try { bakeOcclusion(this.world); } catch (e) { console.warn('[occlusion]', e); }
    if (window.__debug) console.log('[load] merge', Math.round(t2 - t), 'nav', Math.round(performance.now() - t2), 'boxes', this.world.boxes.length);
  }
}

// ======================================================================
// Theme builders. Each returns a Level with poi set.
// ======================================================================

// ---------- Meshy Arab buildings as solid city blocks (origin-preserving clones; body extents measured from the GLBs) ----------
const MBD = 'arab-town/';
export const MB = {
  apartment: { n: 'arab-apartment-block', body: [-7.15, 7.15, -5.15, 6.2], h: 17.02 },
  shop: { n: 'arab-shop-row', body: [-7.65, 7.65, -3.15, 4.72], h: 5.35 },
  block: { n: 'arab-unfinished-block', body: [-5.4, 5.4, -4.65, 5.7], h: 11.05 },
  house: { n: 'arab-house-walled', body: [-5.7, 5.7, -4.15, 8.26], h: 10.27 },
};
export const MESHY_BUILDING_MODELS = Object.values(MB).flatMap(b => [MBD + b.n, MBD + b.n + '-damaged']);
export const meshyOK = () => has(MBD + 'arab-shop-row') && has(MBD + 'arab-apartment-block');
export const meshyCap = () => ({ mobile: 4, low: 8 }[geoPreset()] ?? 16);
const _probe = {};
function roofProbe(name, spec) {            // where on the roof an enemy can stand (vertical rays through the real model)
  if (_probe[name]) return _probe[name];
  const out = []; const g = MODELS[name];
  if (g) {
    g.scene.updateMatrixWorld(true); const rc = new THREE.Raycaster(); const down = new THREE.Vector3(0, -1, 0); const [x0, x1, z0, z1] = spec.body; const ins = 0.9;
    for (const [lx, lz, face] of [[(x0 + x1) / 2, z0 + ins, Math.PI], [(x0 + x1) / 2, z1 - ins, 0], [x0 + ins, (z0 + z1) / 2, -Math.PI / 2], [x1 - ins, (z0 + z1) / 2, Math.PI / 2]]) {
      rc.set(new THREE.Vector3(lx, spec.h + 2, lz), down); const hit = rc.intersectObject(g.scene, true)[0];
      if (hit && hit.point.y > spec.h * 0.4) out.push({ lx, lz, y: hit.point.y, face });
    }
  }
  return (_probe[name] = out);
}
export function meshyBuilding(L, key, dmg, cx, cz, y, yaw) {
  const spec = MB[key]; if (!spec) return null;
  const base = MBD + spec.n, name = dmg && has(base + '-damaged') ? base + '-damaged' : base; if (!has(name)) return null;
  const [x0, x1, z0, z1] = spec.body; const sn = Math.sin(yaw), cs = Math.cos(yaw); const rot = (lx, lz) => [lx * cs + lz * sn, -lx * sn + lz * cs];
  const [bcx, bcz] = rot((x0 + x1) / 2, (z0 + z1) / 2); const ox = cx - bcx, oz = cz - bcz;      // origin such that the body is centred on (cx,cz)
  const o = MODELS[name].scene.clone(true); o.position.set(ox, y, oz); o.rotation.y = yaw; o.userData.mb = { name, cx, cz, yaw }; o.userData.batch = true; L.extra.add(o);
  o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  const cr = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([lx, lz]) => { const [rx, rz] = rot(lx, lz); return [ox + rx, oz + rz]; });
  const minX = Math.min(...cr.map(p => p[0])), maxX = Math.max(...cr.map(p => p[0])), minZ = Math.min(...cr.map(p => p[1])), maxZ = Math.max(...cr.map(p => p[1]));
  const pr = roofProbe(base, spec); const ys = pr.map(p => p.y).sort((a, b) => a - b); const roofRel = ys.length ? ys[Math.floor(ys.length / 2)] : spec.h * 0.86;
  const inside = makeEnterable(L, o, name, { roof: roofRel, keep: pr.map(p => [p.lx, p.lz]) });
  if (!inside) L.world.addBox(minX, y - 0.3, minZ, maxX, y + roofRel, maxZ, { building: true });
  const spots = pr.map(p => { const [rx, rz] = rot(p.lx, p.lz); return { x: ox + rx, y: y + p.y, z: oz + rz, face: p.face + yaw }; });
  if (dmg && L.rng.chance(0.5)) L.smokes.push({ x: cx, y: y + roofRel, z: cz, s: 1, dark: true });
  L._mb = (L._mb || 0) + 1;
  return { roofY: y + roofRel, spots, x: cx, z: cz, w: maxX - minX, d: maxZ - minZ, meshy: true };
}
// which Meshy building suits a cell: by height class, only if it fits (footprint rotated by the facing)
export function pickMeshy(r, floors, availW, availD, yaw) {
  const swap = Math.abs(Math.sin(yaw)) > 0.5; const fits = (k) => { const [x0, x1, z0, z1] = MB[k].body; const w = swap ? z1 - z0 : x1 - x0, d = swap ? x1 - x0 : z1 - z0; return w <= availW && d <= availD; };
  const order = floors >= 5 ? ['apartment', 'block', 'house', 'shop'] : floors === 4 ? ['block', 'apartment', 'house', 'shop'] : floors === 3 ? ['house', 'block', 'shop'] : ['shop', 'house'];
  const ok = order.filter(fits); return ok.length ? ok[0] : null;
}

export function buildGaza(scene, seed = 101, mission = null) {
  const L = new Level(scene, { minX: -135, maxX: 135, minZ: -135, maxZ: 135 }, seed); const W = L.world; const r = L.rng;
  const town = mission?.assets === 'town' && townReady();   // the Meshy asset pack district (mission 1)
  if (town) L.holes = TOWN_HOLES;
  L.skirtColor = 0x9f8a6a;
  // Researched layout: Mediterranean coast + al-Rashid coastal road on the west, Salah al-Din road as the north-south spine,
  // dense refugee-camp fabric in the north-west, farmland & greenhouses toward the eastern border fence.
  L.bakeHeight((x, z) => { const base = Math.min(0, fbm(x * 0.01, z * 0.01, 3) * 0.5) - 0.04; return x < -112 ? base - Math.min(1.8, (-112 - x) * 0.026) + fbm(x * 0.05, z * 0.05, 2) * 0.08 : base; }, 2);
  L.terrainMesh(TX.ground('#b39c78', 5), (x, z) => { const n = fbm(x * 0.03, z * 0.03, 3); const sand = smoothstep(-112, -122, x); return [0.9 + n * 0.2 + sand * 0.15, 0.88 + n * 0.18 + sand * 0.12, 0.85 + n * 0.15 + sand * 0.05]; }, 3);
  const vx = [-110, -60, 0, 52, 104]; const hz = [-115, -70, -24, 22, 68, 114];
  const sw = (x) => x === 0 ? 14 : x === -110 ? 11 : 8;
  // streets
  for (const x of vx) W.mesh(planeGeo(x, W.h(x, 0) + 0.03, 0, sw(x), 270, 6), 'asphalt', { shadow: false });
  for (const z of hz) W.mesh(planeGeo(0, 0.035, z, 270, 8, 6), 'asphalt', { shadow: false });
  // reserved special lots
  const reserved = [];
  const reserve = (x0, z0, x1, z1) => reserved.push([x0, z0, x1, z1]);
  // warehouse west (between x -60..0 , z -70..-24)
  const wh = { x: -30, z: -47, w: 22, d: 16 };
  reserve(wh.x - wh.w / 2 - 3, wh.z - wh.d / 2 - 3, wh.x + wh.w / 2 + 3, wh.z + wh.d / 2 + 3);
  // orange house east (x 0..52, z -24..22)
  const oh = { x: 27, z: 0, w: 12, d: 9 };
  reserve(oh.x - oh.w / 2 - 5, oh.z - oh.d / 2 - 5, oh.x + oh.w / 2 + 5, oh.z + oh.d / 2 + 5);
  // market plaza around (0, 68)
  reserve(-22, 52, 22, 84);
  // start area
  reserve(-14, -135, 14, -118);
  reserve(-30, 84, -22, 92);   // the free-standing minaret needs its own clear lot (it used to poke through a house)
  if (town) for (const l of TOWN_LOTS) reserve(...l);
  const isReserved = (x0, z0, x1, z1) => reserved.some(([a, b, c, d]) => x0 < c && x1 > a && z0 < d && z1 > b);
  const roofSpotsAll = [];
  const buildings = []; const campSpots = [];
  // blocks
  const xs = [-135, ...vx, 135], zs = [-135, ...hz, 135];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const x0 = xs[i] + (vx.includes(xs[i]) ? sw(xs[i]) / 2 : 0) + 1.5, x1 = xs[i + 1] - (vx.includes(xs[i + 1]) ? sw(xs[i + 1]) / 2 : 0) - 1.5;
    const z0 = zs[j] + (hz.includes(zs[j]) ? 4 : 0) + 1.5, z1 = zs[j + 1] - (hz.includes(zs[j + 1]) ? 4 : 0) - 1.5;
    if (x1 - x0 < 8 || z1 - z0 < 8) continue;
    if (x1 < -108) continue; // beach strip between al-Rashid road and the sea
    if (x0 > 100) { L.farmland(x0, z0, x1, z1); continue; } // eastern farmland
    if (x0 > -110 && x1 < -58 && z0 > 20) { L.campBlock(x0, z0, x1, z1, campSpots); continue; } // refugee camp
    // sidewalk
    { const X0 = x0 - 1.3, X1 = x1 + 1.3, Z0 = z0 - 1.3, Z1 = z1 + 1.3; const hole = town ? TOWN_HOLES.find(h => h[0] > X0 && h[2] < X1 && h[1] > Z0 && h[3] < Z1) : null;
      const slab = (a, b, c, d) => W.box((a + c) / 2, 0.08, (b + d) / 2, c - a, 0.16, d - b, 'paving|#b5ada0|9', { uv: 2.4, collide: true, props: { floor: true } });
      if (!hole) slab(X0, Z0, X1, Z1); else { slab(X0, Z0, hole[0], Z1); slab(hole[2], Z0, X1, Z1); slab(hole[0], Z0, hole[2], hole[1]); slab(hole[0], hole[3], hole[2], Z1); } }
    const nx = Math.max(1, Math.round((x1 - x0) / 16)), nz = Math.max(1, Math.round((z1 - z0) / 16));
    const lw = (x1 - x0) / nx, ld = (z1 - z0) / nz;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const lx0 = x0 + a * lw, lz0 = z0 + b * ld; const cx = lx0 + lw / 2, cz = lz0 + ld / 2;
      if (isReserved(lx0, lz0, lx0 + lw, lz0 + ld)) continue;
      const roll = r.next();
      if (roll < 0.14) { L.rubble(cx, 0.16, cz, r.range(5, 9)); if (r.chance(0.5)) L.smokes.push({ x: cx, y: 1, z: cz, s: 1.2, dark: true }); continue; }
      if (roll < 0.19) { L.car(cx + r.range(-3, 3), 0.16, cz, r.pick([0, Math.PI / 2]), true); continue; }
      const bw = lw - r.range(2, 4), bd = ld - r.range(2, 4);
      const dist = Math.hypot(cx, cz);
      const floors = r.int(2, dist < 60 ? 6 : 5);
      const shops = [];
      if (Math.abs(cx - 0) < 30 && r.chance(0.7)) shops.push(cx < 0 ? 'e' : 'w');
      if (r.chance(0.3)) shops.push(r.pick(['n', 's']));
      const dmgF = r.chance(0.35); let info = null;
      if (meshyOK() && (L._mb || 0) < meshyCap() && r.chance(0.72)) {       // Meshy Arab building, front towards the nearest street
        const dN = z1 - cz, dS = cz - z0, dE = x1 - cx, dW = cx - x0; const m = Math.min(dN, dS, dE, dW); const yaw = m === dN ? 0 : m === dS ? Math.PI : m === dE ? Math.PI / 2 : -Math.PI / 2;
        const key = pickMeshy(r, floors, lw - 1, ld - 1, yaw); if (key) info = meshyBuilding(L, key, dmgF, cx, cz, 0.16, yaw);
      }
      if (!info) info = L.solidBuilding(cx, cz, bw, bd, floors, { kind: 'gaza', shops, y: 0.16, damaged: dmgF });
      buildings.push(info); roofSpotsAll.push(...info.spots.map(s => ({ ...s, b: info })));
    }
  }
  // street props: poles + wires along main avenue and cross streets
  let prev = null;
  for (let z = -125; z <= 125; z += 22) { const p = L.pole(-8.2, 0.16, z); if (prev) L.wiresBetween(prev, p); prev = p; }
  prev = null; for (let z = -125; z <= 125; z += 22) { const p = L.pole(8.2, 0.16, z); if (prev) L.wiresBetween(prev, p); prev = p; }
  for (const zz of hz) { prev = null; for (let x = -125; x <= 125; x += 25) { if (Math.abs(x) < 10) continue; const p = L.pole(x, 0.16, zz + 4.6); if (prev) L.wiresBetween(prev, p); prev = p; } }
  // debris / cars along streets
  for (let i = 0; i < 70; i++) {
    const onMain = r.chance(0.45); const x = onMain ? r.range(-6, 6) : r.pick(vx) + r.range(-3, 3); const z = r.range(-125, 125);
    if (Math.abs(z + 125) < 10 && Math.abs(x) < 10) continue;
    const k = r.next();
    if (k < 0.25) L.car(x, 0.03, z, r.chance(0.8) ? 0 : Math.PI / 2, r.chance(0.6));
    else if (k < 0.5) L.rubble(x, 0.03, z, r.range(2, 4));
    else if (k < 0.65) L.tire(x, 0.03, z);
    else if (k < 0.8) L.concreteBlock(x, 0.03, z, r.pick([0, Math.PI / 2]));
    else L.barrel(x, 0.03, z, r.pick(['#2f4f6f', '#6f2f2f', '#3a5a3a']));
  }
  for (const zz of hz) for (let i = 0; i < 6; i++) { const x = r.range(-125, 125); if (Math.abs(x) < 9) continue; const k = r.next(); if (k < 0.4) L.rubble(x, 0.03, zz + r.range(-2, 2), r.range(2, 3.5)); else if (k < 0.7) L.car(x, 0.03, zz, Math.PI / 2, r.chance(0.5)); else L.tire(x, 0.03, zz); }

  // ---- coast: sea, beach, fishing boats; eastern border fence; road signs ----
  L.sea(-127);
  for (let i = 0; i < 9; i++) L.boat(r.range(-124, -117), r.range(-120, 120), r.range(-0.4, 0.4) + Math.PI / 2);
  L.fence(133, -134, 133, 134, 5.5);
  for (const z of [-100, -10, 95]) L.roadSign(9.5, z, ['כביש צלאח א-דין', 'شارع صلاح الدين', 'Salah al-Din Rd'], Math.PI);
  for (const z of [-60, 40]) L.roadSign(-104, z, ['רחוב א-רשיד (החוף)', 'شارع الرشيد', 'Al-Rashid St'], -Math.PI / 2);
  L.poi.campSpots = campSpots;
  // IDF staging area at the southern entry, palms along the coast road, a minaret over the market
  L.base(0, -119, 0, { tankX: -8, tankZ: 3, humX: 9, humZ: -2, hescoN: 7 });
  for (let z = -100; z <= 110; z += 16) L.palm(-113.5 + r.range(-1, 1), z + r.range(-3, 3), r.range(0.9, 1.15));
  for (let i = 0; i < 6; i++) L.palm(r.pick([-17, 17]) + r.range(-2, 2), 54 + r.range(0, 28));
  L.minaret(-26, 88, 27);
  for (let i = 0; i < 18; i++) L.puddle(r.range(-5, 5), r.range(-110, 110), r.range(1.2, 2.6));
  for (const [x, z] of [[-34, -96], [78, 40], [-84, -40]]) if (!isReserved(x - 8, z - 8, x + 8, z + 8)) { r.range(0, 6); L.ruin(x, z, 13); }
  // ---- special: warehouse with tunnel shaft ----
  const whInfo = L.roomHouse(wh.x, wh.z, wh.w, wh.d, { height: 5, color: '#a9a397', wallMat: 'concrete|#a9a397|14', doors: [{ side: 'e', c: 0, w: 3.2 }, { side: 'n', c: 5, w: 1.3 }], partition: false, y: 0.16, floorMat: 'concrete|#8f8a80|15' });
  // shaft: dark square with sandbag ring
  W.mesh(planeGeo(wh.x - 3, whInfo.fy + 0.03, wh.z, 1.6, 1.6, 1), 'dark', { shadow: false });
  W.box(wh.x - 3, whInfo.fy + 0.25, wh.z - 0.95, 2.1, 0.5, 0.3, 'concrete|#8d877c|5'); W.box(wh.x - 3, whInfo.fy + 0.25, wh.z + 0.95, 2.1, 0.5, 0.3, 'concrete|#8d877c|5');
  W.box(wh.x - 4.05, whInfo.fy + 0.25, wh.z, 0.3, 0.5, 1.6, 'concrete|#8d877c|5'); W.box(wh.x - 1.95, whInfo.fy + 0.25, wh.z, 0.3, 0.5, 1.6, 'concrete|#8d877c|5');
  for (let i = 0; i < 8; i++) L.crate(wh.x + r.range(-8, 8), whInfo.fy, wh.z + r.range(-5, 5), r.range(0.7, 1.1));
  L.poi.shaft = new THREE.Vector3(wh.x - 3, whInfo.fy, wh.z); L.poi.warehouse = new THREE.Vector3(wh.x + wh.w / 2 + 3, 0.16, wh.z);
  L.poi.warehouseInside = whInfo.interior;
  // ---- special: orange house with hostages ----
  const ohInfo = L.roomHouse(oh.x, oh.z, oh.w, oh.d, { color: '#d9772b', wallMat: 'plaster|#d0782f|17', doors: [{ side: 'w', c: 0 }], partX: 0, partDoor: 1.5, y: 0.16 });
  L.poi.orangeDoor = ohInfo.doors[0]; L.poi.orange = ohInfo; L.poi.orangeFront = new THREE.Vector3(oh.x - oh.w / 2 - 3, 0.16, oh.z);
  L.poi.orangeRooms = ohInfo.interior;
  // ---- market plaza ----
  for (let i = 0; i < 10; i++) { const sx = r.range(-16, 16), sz = 56 + r.range(0, 24); if (!town) L.stall(sx, sz); }
  L.poi.market = new THREE.Vector3(0, 0, 68);
  // ---- start / APC ----
  L.poi.start = new THREE.Vector3(0, 0.05, -124); L.poi.startYaw = 0;
  L.poi.apc = new THREE.Vector3(5, 0.05, -112);
  // ---- enemy positions along avenue ----
  const nearRoofs = (z, maxD = 30) => roofSpotsAll.filter(s => Math.abs(s.z - z) < maxD && Math.abs(s.x) < 40 && s.b.roofY < 16).sort(() => r.next() - 0.5);
  const posAt = (name, z) => {
    const spots = [];
    const roofs = nearRoofs(z, 18).slice(0, 3); for (const s of roofs) spots.push({ x: s.x, y: s.y, z: s.z, roof: true, face: s.face });
    // ground positions behind barricades
    for (let i = 0; i < 3; i++) { const x = r.range(-5, 5), zz = z + r.range(-3, 6); L.sandbags(x, 0.03, zz - 1.2, 3, 0); spots.push({ x, y: 0.03, z: zz + 0.6 }); }
    L.poi[name] = new THREE.Vector3(0, 0, z); L.poi[name + 'Spots'] = spots;
  };
  posAt('posA', -70); posAt('posB', -24); posAt('posC', 22);
  // warehouse guards
  L.poi.whSpots = [{ x: wh.x + wh.w / 2 + 4, y: 0.16, z: wh.z - 4 }, { x: wh.x + wh.w / 2 + 5, y: 0.16, z: wh.z + 5 }, { x: wh.x + 4, y: 0.16, z: wh.z }, { x: wh.x - 6, y: 0.16, z: wh.z + 4 }, { x: wh.x - 2, y: 0.16, z: wh.z - 5 }];
  for (const s of nearRoofs(wh.z, 25).filter(s => s.x < -10).slice(0, 3)) L.poi.whSpots.push({ x: s.x, y: s.y, z: s.z, roof: true });
  L.poi.ohSpots = [...ohInfo.interior.map(p => ({ x: p.x + 1, y: p.y, z: p.z - 1.5 })), { x: oh.x - oh.w / 2 - 4, y: 0.16, z: oh.z + 5 }, { x: oh.x - oh.w / 2 - 4, y: 0.16, z: oh.z - 6 }];
  for (const s of nearRoofs(oh.z, 25).filter(s => s.x > 10).slice(0, 2)) L.poi.ohSpots.push({ x: s.x, y: s.y, z: s.z, roof: true });
  L.poi.roofSpots = roofSpotsAll;
  // civilians: around market and side streets
  for (let i = 0; i < 26; i++) L.civSpots.push(new THREE.Vector3(r.range(-14, 14), 0.05, r.range(-60, 90)));
  for (let i = 0; i < 6; i++) L.smokes.push({ x: r.range(-120, 120), y: r.range(5, 15), z: r.range(-50, 130), s: 2.5, dark: true, column: true });
  if (town) buildTown(L, r, mission);
  L.finalize();
  return L;
}

export function buildVillage(scene, seed = 202) {
  const L = new Level(scene, { minX: -130, maxX: 130, minZ: -130, maxZ: 130 }, seed); const W = L.world; const r = L.rng;
  L.skirtColor = 0x6d5f4a; L.skirtY = -2;
  // road path from south to north-east
  const road = []; for (let t = 0; t <= 1.0001; t += 0.02) { const z = -125 + t * 220; const x = Math.sin(t * 5) * 28 + t * 40 - 10; road.push([x, z]); }
  L.road = road;
  const distRoad = (x, z) => { let best = 1e9, by = 0; for (let i = 0; i < road.length - 1; i++) { const [ax, az] = road[i], [bx, bz] = road[i + 1]; const dx = bx - ax, dz = bz - az; const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); const px = ax + dx * t, pz = az + dz * t; const d = Math.hypot(x - px, z - pz); if (d < best) { best = d; by = (i + t) / (road.length - 1); } } return [best, by]; };
  const baseH = (x, z) => fbm(x * 0.008 + 3, z * 0.008, 4) * 26 + (x + 40) * 0.06 + fbm(x * 0.04, z * 0.04, 2) * 2;
  const terr = (x, z) => { const [d, t] = distRoad(x, z); const roadY = baseH(road[Math.floor(t * (road.length - 1))][0], road[Math.floor(t * (road.length - 1))][1]); const h = baseH(x, z); return lerp(roadY, h, smoothstep(4, 14, d)); };
  // flat lots along the road for the walk-in houses and shops (decided before the terrain is baked)
  const pads = [];
  if (has(MBD + 'arab-house-walled') && has(MBD + 'arab-shop-row')) {
    const keys = ['house', 'shop', 'house', 'block', 'shop'].slice(0, geoPreset() === 'mobile' ? 3 : 5);
    const spots = [[0.2, 1], [0.38, -1], [0.56, 1], [0.3, 1], [0.72, -1], [0.48, -1], [0.64, -1], [0.12, -1], [0.82, 1]];
    const end = road[road.length - 1];
    for (const [f, side] of spots) {
      if (pads.length >= keys.length) break;
      const key = keys[pads.length]; const [bx0, bx1, bz0, bz1] = MB[key].body;
      const i = Math.floor(f * (road.length - 2)); const [ax, az] = road[i], [cx2, cz2] = road[i + 1]; const Ln = Math.hypot(cx2 - ax, cz2 - az) || 1; const nx = -(cz2 - az) / Ln, nz = (cx2 - ax) / Ln;
      for (const off of [14, 17, 20]) {
        const x = ax + nx * off * side, z = az + nz * off * side; const yaw = Math.round(Math.atan2(-nx * side, -nz * side) / (Math.PI / 2)) * (Math.PI / 2);
        const quarter = Math.abs(Math.round(yaw / (Math.PI / 2))) % 2 === 1; const hx = (quarter ? bz1 - bz0 : bx1 - bx0) / 2 + 0.8, hz = (quarter ? bx1 - bx0 : bz1 - bz0) / 2 + 0.8;
        let clear = Math.abs(x) + hx < 122 && Math.abs(z) + hz < 122 && Math.hypot(x - end[0] - 18, z - end[1] - 2) > 24 && !pads.some(p => Math.abs(p.x - x) < p.hx + hx + 3 && Math.abs(p.z - z) < p.hz + hz + 3);
        for (let u = -1; u <= 1 && clear; u += 0.5) for (let v = -1; v <= 1; v += 0.5) if (distRoad(x + u * hx, z + v * hz)[0] < 4.6) { clear = false; break; }
        if (!clear) continue;
        const roadH = terr(ax, az); const y = lerp(roadH, terr(x, z), 0.45);
        pads.push({ key, x, z, hx, hz, yaw, y, w: hx * 2, d: hz * 2, front: [ax, az] }); break;
      }
    }
  }
  { const e = road[road.length - 1], x = e[0] + 18, z = e[1] + 2; pads.push({ target: true, x, z, hx: 6.8, hz: 5.3, w: 13.6, d: 10.6, y: terr(x, z) }); }
  const padDist = (p, x, z) => Math.hypot(Math.max(Math.abs(x - p.x) - p.hx - 1.2, 0), Math.max(Math.abs(z - p.z) - p.hz - 1.2, 0));
  const onPad = (x, z, m = 0) => pads.some(p => Math.abs(x - p.x) < p.hx + m && Math.abs(z - p.z) < p.hz + m);
  // terraces: quantize terrain lightly away from road
  L.bakeHeight((x, z) => {
    const h = terr(x, z); const [d] = distRoad(x, z); let v = lerp(h, terrace(h, 2.2), smoothstep(10, 20, d));
    for (const p of pads) { const e = padDist(p, x, z); if (e < 6) v = lerp(p.y, v, smoothstep(0, 6, e) * (e > 0 ? 1 : 0)); }
    return v;
  }, 1.5);
  L.terrainMesh(TX.ground('#8d7a5c', 51), terraceColor(W, (x, z) => { const n = fbm(x * 0.05, z * 0.05, 3); const s = smoothstep(0, 1, n + 0.3); return [0.8 + s * 0.2, 0.78 + s * 0.2, 0.7 + s * 0.15]; }), 1.5);
  L.roadRibbon(road, 7, 'asphalt');
  // houses along road
  const houses = pads.map(p => ({ x: p.x, z: p.z, w: p.w, d: p.d }));
  for (const p of pads) if (!p.target) meshyBuilding(L, p.key, false, p.x, p.z, p.y - 0.02, p.yaw);
  for (let i = 4; i < road.length - 2; i++) {
    for (const side of [-1, 1]) {
      if (!r.chance(0.55)) continue;
      const [ax, az] = road[i], [bx, bz] = road[i + 1]; const dx = bx - ax, dz = bz - az; const Ln = Math.hypot(dx, dz); const nx = -dz / Ln, nz = dx / Ln;
      const off = r.range(11, 22); const x = ax + nx * off * side, z = az + nz * off * side;
      const w = r.range(8, 13), d = r.range(7, 11);
      if (houses.some(h => Math.abs(h.x - x) < (h.w + w) / 2 + 2 && Math.abs(h.z - z) < (h.d + d) / 2 + 2)) continue;
      const y = Math.min(W.h(x - w / 2, z - d / 2), W.h(x + w / 2, z + d / 2), W.h(x - w / 2, z + d / 2), W.h(x + w / 2, z - d / 2));
      const info = L.smallHouse(x, z, w, d, { floors: r.int(1, 3), kind: 'village', y }); houses.push(info);
    }
  }
  // target house at the road end (north-east), enterable with yard wall
  const end = road[road.length - 1];
  const tx = end[0] + 18, tz = end[1] + 2; const ty = Math.min(W.h(tx - 6, tz - 5), W.h(tx + 6, tz + 5), W.h(tx - 6, tz + 5), W.h(tx + 6, tz - 5));
  const target = L.roomHouse(tx, tz, 13, 10, { color: '#e2d8c2', wallMat: 'stone|#ddd2bb|23', doors: [{ side: 'w', c: -2 }], partX: 1, partDoor: -2, y: ty });
  L.wall(tx - 12, tz - 9, tx + 10, tz - 9, 1.6); L.wall(tx + 10, tz - 9, tx + 10, tz + 9, 1.6); L.wall(tx - 12, tz + 9, tx + 10, tz + 9, 1.6);
  L.poi.target = target; L.poi.targetDoor = target.doors[0]; L.poi.targetFront = new THREE.Vector3(tx - 12, ty, tz - 2);
  // olive groves on slopes
  for (let i = 0; i < 260; i++) {
    const x = r.range(-125, 125), z = r.range(-125, 125); const [d] = distRoad(x, z); if (d < 8) continue;
    if (houses.some(h => Math.abs(h.x - x) < h.w / 2 + 2 && Math.abs(h.z - z) < h.d / 2 + 2)) continue;
    if (Math.abs(x - tx) < 14 && Math.abs(z - tz) < 12) continue;
    if (!onPad(x, z, 2.5)) L.oliveTree(x, W.h(x, z) - 0.1, z, r.range(0.8, 1.3));
  }
  for (let i = 0; i < 160; i++) { const x = r.range(-125, 125), z = r.range(-125, 125); const [d] = distRoad(x, z); if (d < 7 || onPad(x, z, 0.8)) continue; L.shrub(x, W.h(x, z), z); }
  for (let i = 0; i < 30; i++) { const x = r.range(-125, 125), z = r.range(-125, 125); const [d] = distRoad(x, z); if (d < 10) continue; const x2 = x + r.range(8, 20), z2 = z + r.range(-2, 2); if (![0, 0.25, 0.5, 0.75, 1].some(t => onPad(lerp(x, x2, t), lerp(z, z2, t), 1.5))) L.wall(x, z, x2, z2, 0.9); }
  for (let i = 0; i < 50; i++) { const x = r.range(-125, 125), z = r.range(-125, 125); const [d] = distRoad(x, z); if (d < 6 || onPad(x, z, 1.6)) continue; L.rock(x, W.h(x, z) - 0.2, z, r.range(0.6, 1.6)); }
  // lamps along road
  for (let i = 3; i < road.length; i += 4) { const [x, z] = road[i]; const [bx, bz] = road[Math.min(road.length - 1, i + 1)]; const dx = bx - x, dz = bz - z, Ln = Math.hypot(dx, dz) || 1; const nx = -dz / Ln, nz = dx / Ln; const lx = x + nx * 4.5, lz = z + nz * 4.5; L.lamp(lx, W.h(lx, lz), lz, 6, [-nx, -nz]); }
  L.poi.start = new THREE.Vector3(road[0][0], W.h(road[0][0], road[0][1]), road[0][1] + 3); L.poi.startYaw = 0;
  L.poi.vehicles = new THREE.Vector3(road[1][0] + 5, 0, road[1][1]);
  L.car(road[1][0] + 5, W.h(road[1][0] + 5, road[1][1]), road[1][1], 0, false, '#4b5132');
  // guards
  const g = [];
  for (const p of target.interior) g.push({ x: p.x, y: p.y, z: p.z + 1.5 });
  g.push({ x: tx - 13, y: W.h(tx - 13, tz + 5), z: tz + 5 }, { x: tx + 3, y: W.h(tx + 3, tz - 11), z: tz - 11 }, { x: tx - 6, y: W.h(tx - 6, tz + 11), z: tz + 11 });
  for (let i = 0; i < 6; i++) { const k = Math.floor(road.length * (0.55 + i * 0.07)); const [x, z] = road[Math.min(road.length - 1, k)]; const px = x + r.range(-14, 14), pz = z + r.range(-6, 6); g.push({ x: px, y: W.h(px, pz), z: pz, patrol: true }); }
  // nobody is posted inside a wall: a guard whose spot fell on a lot waits in the street in front of it
  for (const q of g) { const p = pads.find(p => !p.target && Math.abs(q.x - p.x) < p.hx + 0.8 && Math.abs(q.z - p.z) < p.hz + 0.8); if (p) { q.x = p.front[0]; q.z = p.front[1]; q.y = W.h(q.x, q.z); } }
  L.poi.guards = g;
  for (let i = 0; i < 8; i++) { const k = Math.floor(road.length * r.range(0.2, 0.9)); const [x, z] = road[k]; L.civSpots.push(new THREE.Vector3(x + r.range(-8, 8), 0, z + r.range(-4, 4))); }
  L.poi.exfil = L.poi.start.clone();
  L.finalize();
  return L;
}

export function buildOldTown(scene, seed = 303, mission = null) {
  const L = new Level(scene, { minX: -95, maxX: 95, minZ: -95, maxZ: 95 }, seed); const W = L.world; const r = L.rng;
  L.skirtColor = 0x8f8068;
  L.bakeHeight((x, z) => fbm(x * 0.01, z * 0.01, 2) * 1.2 + z * 0.02, 2);
  L.terrainMesh(TX.stoneBlocks('#b9ab90', 61), null, 3);
  // grid of narrow alleys: cells 12x12 with 3.5m alleys
  const cell = 13, alley = 3.6; const N = 13;
  const labs = [{ i: 3, j: 9 }, { i: 9, j: 5 }]; const plaza = { i0: 5, i1: 7, j0: 6, j1: 7 };
  const spots = [];
  const SHOPS = { '4,6': 'e', '4,7': 'e', '8,6': 'w', '8,7': 'w', '5,8': 's', '7,8': 's', '5,5': 'n', '7,5': 'n' };   // cell -> the side facing the square
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const cx = -84 + i * cell + cell / 2, cz = -84 + j * cell + cell / 2; const s = cell - alley;
    if (i >= plaza.i0 && i <= plaza.i1 && j >= plaza.j0 && j <= plaza.j1) continue;
    if (j === 0 && (i === 6)) continue; // south gate passage
    if (i === N - 1 && j === 6) continue; // east gate
    const lab = labs.find(l => l.i === i && l.j === j);
    const y = Math.min(W.h(cx - s / 2, cz - s / 2), W.h(cx + s / 2, cz + s / 2));
    // some of the houses around the market square are shops you can walk into
    const shopSide = SHOPS[`${i},${j}`];
    if (shopSide && !lab) {
      const info = L.roomHouse(cx, cz, s, s, { wallMat: `stone|${(i + j) % 2 ? '#d8c9a8' : '#cdbd98'}|63`, doors: [{ side: shopSide, c: 0, w: 2.2 }], partition: false, furniture: false, height: 3.4, y });
      const t = 0.25, door = info.doors[0];
      furnishRect(L, 'shop', [cx - s / 2 + t, cz - s / 2 + t, cx + s / 2 - t, cz + s / 2 - t], [[door.pos[0], door.pos[1], 2.2, door.axis === 'x']], info.fy, info.fy + 3.35);
      // awning over the doorway
      const out = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[shopSide]; const ax = door.pos[0] + out[0] * 0.55, az = door.pos[1] + out[1] * 0.55;
      W.box(ax, info.fy + 2.62, az, out[0] ? 1.1 : 3.0, 0.07, out[0] ? 3.0 : 1.1, `cloth|${['#8e2f2a', '#2b5a86', '#3f6b45'][(i + j) % 3]}`, { collide: false });
      continue;
    }
    if (lab && mission?.casbah && lab.i === 9) { L.poi.T = { target: HOOKS.casbah(L, cx, cz, s, y) }; lab.info = { x: cx, z: cz, fy: L.poi.T.target.y, doors: [{}], interior: [] }; continue; }
    if (lab) {
      const info = L.roomHouse(cx, cz, s, s, { wallMat: 'stone|#d3c6a9|63', doors: [{ side: r.pick(['s', 'w']), c: 0 }], partX: 0, partDoor: 2, y });
      lab.info = info; continue;
    }
    // split into 1-2 buildings
    if (r.chance(0.35)) {
      L.solidBuilding(cx - s / 4 - 0.3, cz, s / 2 - 0.6, s, r.int(2, 3), { kind: 'old', color: '#d8c9a8', y, damaged: false });
      L.solidBuilding(cx + s / 4 + 0.3, cz, s / 2 - 0.6, s, r.int(2, 4), { kind: 'old', color: '#cdbd98', y, damaged: false });
    } else {
      const info = L.solidBuilding(cx, cz, s, s, r.int(2, 4), { kind: 'old', color: r.pick(['#d8c9a8', '#e0d3b6', '#cdbd98']), y, damaged: false, shops: r.chance(0.4) ? [r.pick(['n', 's', 'e', 'w'])] : [] });
      for (const sp of info.spots) if (r.chance(0.25)) spots.push({ ...sp, roof: true });
    }
  }
  // arches over some alleys
  for (let k = 0; k < 60; k++) { // roofed/vaulted streets are typical of the old city
    const i = r.int(1, N - 2), j = r.int(1, N - 2); const ax = -84 + i * cell, az = -84 + j * cell + cell / 2; const y = W.h(ax, az);
    const g = new THREE.CylinderGeometry(1.8, 1.8, 3, 10, 1, true, 0, Math.PI); g.rotateZ(Math.PI / 2); g.rotateY(Math.PI / 2); g.scale(1, 1, 1); g.translate(ax, y + 3.3, az);
    W.mesh(g, 'stone|#cfc1a3|3'); W.box(ax, y + 5.6, az, alley + 0.4, 1.2, 3, 'stone|#cfc1a3|3', { uv: 2, collide: false });
  }
  // plaza
  const pcx = -84 + 6 * cell + cell / 2, pcz = -84 + 6.5 * cell + cell / 2;
  L.poi.plaza = new THREE.Vector3(pcx, W.h(pcx, pcz), pcz);
  for (let i = 0; i < 6; i++) L.stall(pcx + r.range(-12, 12), pcz + r.range(-9, 9));
  L.clockTower(pcx, pcz);
  L.soapStacks(pcx - 10, pcz + 8); L.soapStacks(pcx + 7, pcz - 9);
  // the old city sits in the valley between Mount Ebal (north, ~935 m) and Mount Gerizim (south)
  L.distantMountain(0, 520, 430, 300, 3); L.distantMountain(-60, -520, 430, 270, 7);
  // clutter in alleys
  for (let i = 0; i < 90; i++) {
    const vertical = r.chance(0.5); const k = r.int(1, N - 1);
    const x = vertical ? -84 + k * cell + r.range(-1, 1) : r.range(-84, 84); const z = vertical ? r.range(-84, 84) : -84 + k * cell + r.range(-1, 1);
    const y = W.h(x, z); const t = r.next();
    if (t < 0.3) L.crate(x, y, z, r.range(0.5, 0.9)); else if (t < 0.5) L.barrel(x, y, z, '#4a4a3a'); else if (t < 0.6) L.tire(x, y, z);
  }
  // wires across alleys
  for (let i = 0; i < 50; i++) { const x = r.range(-80, 80), z = r.range(-80, 80); const a = new THREE.Vector3(x, W.h(x, z) + r.range(4, 7), z); const b = a.clone().add(new THREE.Vector3(r.range(-8, 8), r.range(-0.5, 0.5), r.range(-8, 8))); W.mesh(wireGeo(a, b, 0.5, 0.012), 'wire', { shadow: false }); }
  L.poi.start = new THREE.Vector3(-84 + 6 * cell + cell / 2, 0, -92); L.poi.start.y = W.h(L.poi.start.x, L.poi.start.z); L.poi.startYaw = 0;
  L.poi.exfil = new THREE.Vector3(91, 0, -84 + 6 * cell + cell / 2); L.poi.exfil.y = W.h(L.poi.exfil.x, L.poi.exfil.z);
  L.poi.labs = labs.map(l => ({ center: new THREE.Vector3(l.info.x, l.info.fy, l.info.z), door: l.info.doors[0], rooms: l.info.interior, info: l.info }));
  const es = [];
  for (const lab of L.poi.labs) { for (const p of lab.rooms) es.push({ x: p.x, y: p.y, z: p.z + 1, lab: true }); es.push({ x: lab.center.x + 8, y: lab.center.y, z: lab.center.z - 6.5 }); es.push({ x: lab.center.x - 6.5, y: lab.center.y, z: lab.center.z + 7 }); }
  es.push(...spots.slice(0, 8));
  L.poi.enemySpots = es;
  for (let i = 0; i < 18; i++) { const x = pcx + r.range(-12, 12), z = pcz + r.range(-10, 10); L.civSpots.push(new THREE.Vector3(x, W.h(x, z), z)); }
  L.finalize();
  return L;
}

export function buildMountain(scene, seed = 404) {
  const L = new Level(scene, { minX: -110, maxX: 110, minZ: -270, maxZ: 270 }, seed); const W = L.world; const r = L.rng;
  L.skirtColor = 0x7c6a50; L.skirtY = -5;
  const road = []; for (let t = 0; t <= 1.0001; t += 0.012) { const z = -260 + t * 520; const x = Math.sin(t * 9) * 30 + Math.sin(t * 3.3) * 18; road.push([x, z]); }
  L.road = road;
  const distRoad = (x, z) => { let best = 1e9, bi = 0; for (let i = 0; i < road.length - 1; i++) { const [ax, az] = road[i], [bx, bz] = road[i + 1]; const dx = bx - ax, dz = bz - az; const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); const d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < best) { best = d; bi = i + t; } } return [best, bi]; };
  const roadY = (z) => Math.sin(z * 0.01) * 10 + z * 0.03;
  const terr = (x, z) => {
    const [d, bi] = distRoad(x, z); const ry = roadY(road[Math.min(road.length - 1, Math.round(bi))][1]);
    const side = (x - road[Math.min(road.length - 1, Math.round(bi))][0]);
    const slope = side * 0.45 + fbm(x * 0.02, z * 0.02, 4) * 18 + fbm(x * 0.006, z * 0.006, 2) * 30;
    return lerp(ry, ry + slope, smoothstep(4.5, 18, d));
  };
  // roadside hamlets on flat lots: a Jewish one by the start, Arab houses and shops further up (clear of the ambush ridges)
  const lots = [];
  for (const [f, side, kind] of [[0.098, 1, 'jew'], [0.11, -1, 'jew'], [0.145, 1, 'jew'], [0.27, -1, 'shop'], [0.285, 1, 'arab'], [0.515, 1, 'shop'], [0.525, -1, 'arab'], [0.56, 1, 'arab'], [0.79, -1, 'arab'], [0.8, 1, 'shop'], [0.9, -1, 'jew']]) {
    const [ax, az] = road[Math.round(f * (road.length - 1))]; const w = 8, d = 7;
    for (let off = 10; off <= 22; off += 1) {
      const x = ax + side * off; let clear = !lots.some(p => Math.abs(p.x - x) < 10 && Math.abs(p.z - az) < 9.5);
      for (let u = -1; u <= 1 && clear; u += 0.5) for (let v = -1; v <= 1; v += 0.5) if (distRoad(x + u * w / 2, az + v * d / 2)[0] < 5.2) { clear = false; break; }
      if (clear) { lots.push({ x, z: az, w, d, kind, face: side > 0 ? 'w' : 'e', y: roadY(az) + 0.02 }); break; }
    }
  }
  const lotEdge = (p, x, z) => Math.hypot(Math.max(Math.abs(x - p.x) - p.w / 2 - 1.4, 0), Math.max(Math.abs(z - p.z) - p.d / 2 - 1.4, 0));
  const onLot = (x, z, m) => lots.some(p => Math.abs(x - p.x) < p.w / 2 + m && Math.abs(z - p.z) < p.d / 2 + m);
  L.bakeHeight((x, z) => {
    const h = terr(x, z); const [d] = distRoad(x, z); let v = lerp(h, terrace(h, 2.4), smoothstep(14, 26, d) * 0.85);
    for (const p of lots) { const e = lotEdge(p, x, z); if (e < 6 && d > 4) v = lerp(p.y, v, smoothstep(0, 6, e)); }
    return v;
  }, 2);
  L.terrainMesh(TX.ground('#9a8462', 71), terraceColor(W, (x, z, y) => { const n = fbm(x * 0.03, z * 0.03, 3); return [0.85 + n * 0.25, 0.8 + n * 0.22, 0.72 + n * 0.2]; }), 2.5);
  L.roadRibbon(road, 7.5, 'asphalt');
  // guard rails & rocks & bushes
  for (let i = 0; i < 260; i++) { const x = r.range(-105, 105), z = r.range(-265, 265); const [d] = distRoad(x, z); if (d < 7 || onLot(x, z, 2.6)) continue; if (r.chance(0.6)) L.rock(x, W.h(x, z) - 0.3, z, r.range(0.6, 2.2)); else L.oliveTree(x, W.h(x, z) - 0.1, z, r.range(0.7, 1.1)); }
  for (let i = 0; i < 16; i++) { const k = r.int(5, road.length - 5); const [x, z] = road[k]; L.pole(x + 5, W.h(x + 5, z), z); }
  const at = (t) => { const k = Math.min(road.length - 1, Math.round(t * (road.length - 1))); const [x, z] = road[k]; return new THREE.Vector3(x, W.h(x, z), z); };
  L.poi.at = at;
  L.poi.start = at(0.075); L.poi.startYaw = 0;
  L.poi.ieds = [0.22, 0.47, 0.72].map(t => { const p = at(t); p.x += r.range(-2.5, 2.5); p.y = W.h(p.x, p.z); return { pos: p, t }; });
  L.poi.ambushes = [0.35, 0.62, 0.86].map(t => {
    const c = at(t); const sp = [];
    for (let i = 0; i < 5; i++) { const side = r.sign(); const x = c.x + side * r.range(14, 28), z = c.z + r.range(-14, 14); const y = W.h(x, z); L.rock(x + side * -1.4, y - 0.2, z, 1.2); sp.push({ x, y, z, rpg: i === 0 }); }
    return { t, center: c, spots: sp };
  });
  L.poi.checkpoint = at(0.97);
  const cp = L.poi.checkpoint; L.concreteBlock(cp.x - 4, cp.y, cp.z, 0); L.concreteBlock(cp.x + 4, cp.y, cp.z, 0);
  // checkpoint: concrete pillbox tower, blocks, earth mounds on the dirt bypasses, road signs
  L.watchTower(cp.x - 9, cp.z + 4); L.concreteBlock(cp.x - 4, cp.y, cp.z + 6, 0); L.concreteBlock(cp.x + 4, cp.y, cp.z + 6, 0);
  L.earthMound(cp.x - 16, cp.z - 3, 7, 0.3); L.earthMound(cp.x + 17, cp.z + 2, 7, -0.2);
  { const s0 = at(0.122); L.roadSign(s0.x + 6, s0.z, ['כביש 60', 'طريق 60', 'Route 60'], Math.PI); const s1 = at(0.925); L.roadSign(s1.x - 6, s1.z, ['מחסום לפניך', 'حاجز', 'Checkpoint'], Math.PI); }
  L.solidBuilding(cp.x + 12, cp.z + 5, 6, 5, 1, { kind: 'modern', color: '#cfc9b9', y: cp.y, damaged: false });
  L.poi.road = road;
  for (const p of lots) L.roadsideHouse(p);
  L.finalize();
  return L;
}

export function buildCommunity(scene, seed = 505, mission = null) {
  const L = new Level(scene, { minX: -125, maxX: 125, minZ: -125, maxZ: 125 }, seed); const W = L.world; const r = L.rng;
  const SET = mission?.assets === 'settlement' && settlementReady();   // Meshy settlement pack (fence, gate, houses, shelters...)
  L.skirtColor = 0x7d6c52; L.skirtY = -1;
  const inside = (x, z) => Math.abs(x) < 52 && Math.abs(z) < 45;
  L.bakeHeight((x, z) => { const h = fbm(x * 0.012, z * 0.012, 4) * 14 + Math.max(0, Math.abs(x) - 60) * 0.12; const f = smoothstep(58, 48, Math.max(Math.abs(x) * 0.95, Math.abs(z) * 1.1)); return lerp(h, SET ? 2.25 + fbm(x * 0.03, z * 0.03, 2) * 0.08 : 2 + fbm(x * 0.03, z * 0.03, 2) * 0.6, f); }, 1.5);
  L.terrainMesh(TX.ground(mission?.north ? '#7f7a54' : '#9b8663', 81), (x, z) => inside(x, z) ? [0.75, 0.85, 0.6] : mission?.north ? [0.78, 0.92, 0.62] : [0.95, 0.9, 0.82], 2);
  // inner roads
  for (const z of [-30, 0, 30]) W.mesh(planeGeo(0, 2.3, z, 100, 6, 5), 'asphalt', { shadow: false });
  W.mesh(planeGeo(0, 2.32, 0, 6, 92, 5), 'asphalt', { shadow: false });
  // houses with red roofs (procedural fallback; the settlement pack builds its own street grid)
  const houses = [];
  if (!SET) {
    for (const z of [-40, -18, 15, 40]) for (let x = -44; x <= 44; x += 13) {
      if (Math.abs(x) < 7) continue; if (r.chance(0.12)) continue;
      const zz = z + r.range(-2, 2); const y = W.h(x, zz) - 0.3; const info = L.smallHouse(x, zz, 8, 7, { gable: true, kind: 'modern', color: r.pick(['#efe9dd', '#e9e1cf', '#f2ede4']), y, floors: r.chance(0.3) ? 2 : 1 });
      houses.push(info);
      // garden hedge & tree
      if (r.chance(0.6)) L.cypress(x + 5, W.h(x + 5, zz + 4), zz + 4, r.range(0.7, 1));
      L.lamp(x + 6.5, W.h(x + 6.5, zz), zz + (z < 0 ? 4.5 : -4.5), 5, [0, z < 0 ? 1 : -1]);
    }

  }
  if (!SET) L.poi.houses = houses;
  // fence perimeter
  if (!SET) L.fence(-56, -50, 56, -50); if (!SET) { L.fence(56, -50, 56, 50); L.fence(56, 50, -56, 50); L.fence(-56, 50, -56, -6); L.fence(-56, 6, -56, -50); }
  // gate at west (gap with barrier) and watchtower
  if (!SET) { L.concreteBlock(-58, W.h(-58, -5), -5, Math.PI / 2); L.concreteBlock(-58, W.h(-58, 5), 5, Math.PI / 2); }
  // security patrol road just inside the perimeter fence, gate booth with yellow barrier
  L.roadRibbon([[-52, -46], [52, -46], [52, 46], [-52, 46], [-52, -46]], 4, 'asphalt', 0.05);
  if (!SET) { W.box(-53, W.h(-53, 8) + 1.3, 8, 2.2, 2.6, 2.2, 'concrete|#d8d2c4|23', { uv: 2 });
    const g = new THREE.BoxGeometry(0.12, 0.12, 9); g.translate(-56.5, W.h(-56.5, 0) + 1.1, 0); W.mesh(g, 'color|#e8c020|0.6'); }
  L.roadSign(-62, -12, ['ברוכים הבאים', mission?.north ? 'יישוב בגבול הצפון' : 'יישוב בהרי בנימין', 'Welcome'], -Math.PI / 2);
  if (!SET) { const tw = [50, -44]; const ty = W.h(tw[0], tw[1]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) W.mesh(cylGeo(tw[0] + sx * 1.2, ty, tw[1] + sz * 1.2, 0.1, 0.1, 6, 5), 'metal|#666|0.4');
    W.box(tw[0], ty + 6, tw[1], 3, 0.2, 3, 'wood', { uv: 1 }); W.box(tw[0], ty + 6.6, tw[1] - 1.45, 3, 1, 0.1, 'wood', { uv: 1 }); W.box(tw[0], ty + 6.6, tw[1] + 1.45, 3, 1, 0.1, 'wood', { uv: 1 }); }
  // perimeter lamps
  for (let x = -54; x <= 54; x += 18) { L.lamp(x, W.h(x, -48), -48, 6, [0, -1]); L.lamp(x, W.h(x, 48), 48, 6, [0, 1]); }
  for (let z = -40; z <= 40; z += 20) L.lamp(54, W.h(54, z), z, 6, [1, 0]);
  // outside: olive groves north/west, rocks east
  for (let i = 0; i < 220; i++) { const x = r.range(-122, 122), z = r.range(-122, 122); if (Math.abs(x) < 62 && Math.abs(z) < 56) continue; if (mission?.north && z > 56) continue; if (r.chance(0.7)) L.oliveTree(x, W.h(x, z) - 0.1, z, r.range(0.8, 1.2)); else L.rock(x, W.h(x, z) - 0.2, z, r.range(0.7, 1.8)); }
  for (let i = 0; i < 12; i++) { const x = r.range(-110, 110), z = r.range(55, 115); L.wall(x, z, x + r.range(8, 16), z, 0.9); }
  // shelters (miklat): small concrete bunkers
  if (!SET) { L.poi.shelters = [];
    for (const [x, z] of [[-20, -8], [22, 8], [-30, 26], [30, -26]]) { const y = W.h(x, z); W.box(x, y + 1, z, 4, 2.2, 3, 'concrete|#b0aa9c|19', { uv: 2 }); L.poi.shelters.push(new THREE.Vector3(x, y, z - 2)); } }
  else buildSettlement(L, r, mission.towerLot);
  if (mission?.north) HOOKS.north(L, r, mission);
  L.poi.start = new THREE.Vector3(-40, W.h(-40, 0), 0); L.poi.startYaw = Math.PI / 2;
  L.poi.entries = [new THREE.Vector3(-118, 0, 60), new THREE.Vector3(10, 0, 118), new THREE.Vector3(118, 0, -30), new THREE.Vector3(-110, 0, -100), new THREE.Vector3(90, 0, 110)];
  for (const e of L.poi.entries) e.y = W.h(e.x, e.z);
  { const hl = SET ? L.poi.houses : houses; if (hl.length) for (let i = 0; i < 16; i++) { const h = r.pick(hl); L.civSpots.push(new THREE.Vector3(h.x + r.range(-5, 5), 0, h.z + r.range(-5, 5))); } }
  L.finalize();
  return L;
}

export function buildWadi(scene, seed = 606) {
  const L = new Level(scene, { minX: -95, maxX: 95, minZ: -240, maxZ: 240 }, seed); const W = L.world; const r = L.rng;
  L.skirtColor = 0xb59a72; L.skirtY = 10;
  const center = (z) => Math.sin(z * 0.012) * 26 + Math.sin(z * 0.031) * 8;
  const terr = (x, z) => {
    const c = center(z); const d = Math.abs(x - c); const floor = -z * 0.02 + fbm(x * 0.05, z * 0.05, 2) * 0.4;
    const wallH = 18 + fbm(x * 0.01, z * 0.01, 3) * 14; const halfW = 9 + fbm(z * 0.02, 1, 2) * 4;
    const t = smoothstep(halfW, halfW + 9, d); const cliff = Math.pow(t, 0.6) * wallH;
    return floor + cliff + fbm(x * 0.06, z * 0.06, 3) * (1 + t * 3) + Math.max(0, d - halfW - 15) * 0.15;
  };
  // a few stone houses (and a farm by the start) on flat lots along the canyon floor
  const lots = [[-205, 1, 'jew'], [-168, -1, 'arab'], [12, 1, 'arab'], [36, -1, 'shop'], [96, 1, 'arab'], [172, -1, 'arab'], [224, -1, 'jew']].map(([z, side, kind]) => {
    const x = center(z) + side * 7.4; return { x, z, w: 7, d: 6, kind, face: side > 0 ? 'w' : 'e', y: terr(center(z), z) + 0.1 };
  });
  const lotEdge = (p, x, z) => Math.hypot(Math.max(Math.abs(x - p.x) - p.w / 2 - 1.2, 0), Math.max(Math.abs(z - p.z) - p.d / 2 - 1.2, 0));
  const onLot = (x, z, m) => lots.some(p => Math.abs(x - p.x) < p.w / 2 + m && Math.abs(z - p.z) < p.d / 2 + m);
  L.noGrow = (x, z) => onLot(x, z, 1.2);
  L.bakeHeight((x, z) => { let v = terr(x, z); for (const p of lots) { const e = lotEdge(p, x, z); if (e < 4) v = lerp(p.y, v, smoothstep(0, 4, e)); } return v; }, 1.5);
  L.terrainMesh(TX.rock('#b39a74', 91), (x, z, y) => { const c = center(z); const d = Math.abs(x - c); const t = smoothstep(9, 16, d); const band = 0.9 + Math.sin(y * 0.9) * 0.06; return [lerp(1.0, 0.92, t) * band, lerp(0.92, 0.82, t) * band, lerp(0.8, 0.7, t) * band]; }, 1.8);
  // boulders on canyon floor
  for (let i = 0; i < 130; i++) { const z = r.range(-230, 230); const x = center(z) + r.range(-10, 10); if (!onLot(x, z, 2.2)) L.rock(x, W.h(x, z) - 0.3, z, r.range(0.5, 2.0)); }
  for (let i = 0; i < 40; i++) { const z = r.range(-230, 230); const x = center(z) + r.sign() * r.range(16, 40); L.rock(x, W.h(x, z) - 0.3, z, r.range(1, 3)); }
  // caves: rock masses with an entrance against canyon wall
  const cave = (z, side) => {
    const c = center(z); const x = c + side * 13; const y = W.h(c, z);
    const w = 9, d = 9, H = 3.6; const rockM = 'rock|#a88d6a';
    // rooms from boxes: walls and roof, entrance facing canyon (toward -side)
    const t = 1.2;
    W.box(x, y + H / 2, z - d / 2, w, H + 1, t, rockM, { uv: 3 }); W.box(x, y + H / 2, z + d / 2, w, H + 1, t, rockM, { uv: 3 });
    W.box(x + side * w / 2, y + H / 2, z, t, H + 1, d, rockM, { uv: 3 });
    // front wall with opening
    const fx = x - side * w / 2; W.box(fx, y + H / 2, z - d / 4 - 0.7, t, H + 1, d / 2 - 1.4, rockM, { uv: 3 }); W.box(fx, y + H / 2, z + d / 4 + 0.7, t, H + 1, d / 2 - 1.4, rockM, { uv: 3 });
    W.box(fx, y + H - 0.2, z, t, 1.4, 2.8, rockM, { uv: 3 });
    W.box(x, y + H + 0.6, z, w + 2, 1.6, d + 2, rockM, { uv: 3 });
    for (let i = 0; i < 10; i++) L.world.mesh(rockGeo(x + r.range(-w / 2, w / 2), y + H + r.range(0, 2), z + r.range(-d / 2, d / 2), r.range(1.5, 3.5), r), rockM);
    W.mesh(planeGeo(x, y + 0.05, z, w - 1, d - 1, 2), 'ground|#8a7656|92|1', { shadow: false });
    // inside props: mattresses, crates, lantern
    L.crate(x + side * 2.5, y, z + 2); L.crate(x + side * 2.5, y, z - 2.5, 0.6);
    W.box(x, y + 0.12, z - 2.8, 1.9, 0.24, 0.9, 'color|#5b4a3a|0.95', { props: { noStand: true } });
    L.lamps.push(new THREE.Vector3(x, y + 2.5, z));
    return { pos: new THREE.Vector3(x, y, z), entrance: new THREE.Vector3(fx - side * 2.5, y, z), inner: [new THREE.Vector3(x + side * 1.5, y, z + 2), new THREE.Vector3(x + side * 1.5, y, z - 2), new THREE.Vector3(x - side * 1, y, z)] };
  };
  // Wadi Qelt-style canyon: spring-fed stream on the floor, reeds, an ancient aqueduct channel on the cliff
  { const pts = []; for (let z = -238; z <= 238; z += 4) pts.push([center(z) + Math.sin(z * 0.05) * 2.5, z]); L.stream(pts, 2.4);
    const aq = []; for (let z = -200; z <= 200; z += 10) { const x = center(z) - 15.5; aq.push([x, W.h(x, z) + 0.4, z]); } L.aqueduct(aq); }
  L.poi.caves = [cave(-20, 1), cave(120, -1), cave(200, 1)];
  const along = (z) => { const x = center(z); return new THREE.Vector3(x, W.h(x, z), z); };
  L.poi.along = along;
  L.poi.start = along(-225); L.poi.startYaw = 0;
  L.poi.track = [-180, -130, -80, -40, 40, 90, 160].map(along);
  const ambush = [];
  for (const z of [-110, -60, 60, 140]) for (let i = 0; i < 3; i++) { const side = r.sign(); const zz = z + r.range(-12, 12); const x = center(zz) + side * r.range(11, 17); ambush.push({ x, y: W.h(x, zz), z: zz }); }
  L.poi.ambush = ambush;
  L.poi.exfil = along(232);
  for (const p of lots) L.roadsideHouse(p);
  L.finalize();
  return L;
}


// Jenin refugee camp (researched): ~0.4 km² of dense 2-4 storey concrete on a west-facing hillside just west of Jenin city,
// 1.5-3 m alleys, a few access roads bulldozed wide during recent operations, black rooftop water tanks, laundry lines and
// tangles of overhead wires; the city rises to the east, the Jezreel Valley (Marj Ibn Amer) opens to the north.
export function buildCamp(scene, seed = 707) {
  const L = new Level(scene, { minX: -110, maxX: 110, minZ: -120, maxZ: 118 }, seed); const W = L.world; const r = L.rng;
  L.skirtColor = 0x8c7b60; L.skirtY = -1;
  L.bakeHeight((x, z) => (x + 110) * 0.032 + fbm(x * 0.015, z * 0.015, 3) * 1.4, 2);
  L.terrainMesh(TX.ground('#a8977a', 707), (x, z) => { const n = fbm(x * 0.04, z * 0.04, 3); return [0.9 + n * 0.2, 0.88 + n * 0.18, 0.84 + n * 0.15]; }, 2);
  // roads: perimeter street on the south, two north-south and two east-west access roads bulldozed through the camp
  const vx = [-45, 35], hz = [-60, 10, 70]; const RW = 8;
  L.roadRibbon([[-110, -106], [110, -106]], 11, 'asphalt', 0.05);
  const dirt = 'ground|#8d7a5c|93|1';
  for (const x of vx) { const pts = []; for (let z = -106; z <= 118; z += 8) pts.push([x + Math.sin(z * 0.05) * 1.2, z]); L.roadRibbon(pts, RW, dirt, 0.06); }
  for (const z of hz) { const pts = []; for (let x = -110; x <= 110; x += 8) pts.push([x, z + Math.sin(x * 0.06) * 1]); L.roadRibbon(pts, RW - 1, dirt, 0.07); }
  // reserved: weapons-cache house, small square, entrance
  const cache = { x: 72, z: 40, w: 11, d: 8 }; const sq = { x: -5, z: 40, r: 13 };
  const reserved = [[cache.x - cache.w / 2 - 4, cache.z - cache.d / 2 - 4, cache.x + cache.w / 2 + 4, cache.z + cache.d / 2 + 4], [sq.x - sq.r, sq.z - sq.r, sq.x + sq.r, sq.z + sq.r]];
  const campSpots = [];
  const fill = (x0, z0, x1, z1, depth = 0) => {
    if (x1 - x0 < 7 || z1 - z0 < 7) return;
    const R = reserved.find(([a, b, c, d]) => x0 < c && x1 > a && z0 < d && z1 > b);
    if (!R || depth > 3) { L.campBlock(x0, z0, x1, z1, campSpots); return; }
    const [a, b, c, d] = R;
    fill(x0, z0, a, z1, depth + 1); fill(c, z0, x1, z1, depth + 1); fill(Math.max(x0, a), z0, Math.min(x1, c), b, depth + 1); fill(Math.max(x0, a), d, Math.min(x1, c), z1, depth + 1);
  };
  const xs = [-110, ...vx, 110], zs = [-99, ...hz, 118];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const x0 = xs[i] + (vx.includes(xs[i]) ? RW / 2 + 1 : 0), x1 = xs[i + 1] - (vx.includes(xs[i + 1]) ? RW / 2 + 1 : 0);
    const z0 = zs[j] + (hz.includes(zs[j]) ? RW / 2 + 0.5 : 0), z1 = zs[j + 1] - (hz.includes(zs[j + 1]) ? RW / 2 + 0.5 : 0);
    fill(x0, z0, x1, z1);
  }
  // shops facing the perimeter street (outside the camp)
  for (let x = -100; x <= 100; x += 16) {
    if (Math.abs(x - 35) < 9 || Math.abs(x + 45) < 9) continue; const y = W.h(x, -114); const fl = r.int(2, 4), dm = r.chance(0.15);
    if (meshyOK() && (L._mb || 0) < Math.min(meshyCap(), 9) && r.chance(0.8)) {   // Meshy shop row facing the perimeter street
      const yy = Math.min(W.h(x - 7.6, -115.6), W.h(x + 7.6, -115.6), W.h(x, -115.6)) - 0.3; if (meshyBuilding(L, 'shop', dm, x, -115.6, yy, 0)) continue;
    }
    L.solidBuilding(x, -115.5, 11, 7, fl, { kind: 'gaza', shops: ['n'], y, damaged: dm });
  }
  // bulldozed-road debris: broken asphalt slabs, earth berms, rubble and wrecked cars along the access roads
  for (let i = 0; i < 60; i++) {
    const onV = r.chance(0.55); const x = onV ? r.pick(vx) + r.sign() * r.range(2.2, 3.6) : r.range(-100, 100); const z = onV ? r.range(-95, 110) : r.pick(hz) + r.sign() * r.range(2, 3);
    if (Math.hypot(x - 35, z + 96) < 10) continue;
    const k = r.next(); const y = W.h(x, z);
    if (k < 0.35) L.rubble(x, y, z, r.range(1.5, 3)); else if (k < 0.5) L.car(x, y, z, onV ? 0 : Math.PI / 2, true); else if (k < 0.7) L.concreteBlock(x, y, z, r.pick([0, Math.PI / 2])); else if (k < 0.85) L.tire(x, y, z); else L.barrel(x, y, z, r.pick(['#2f4f6f', '#3a5a3a']));
  }
  for (const x of vx) for (let z = -80; z < 110; z += r.range(18, 30)) L.earthMound(x + r.sign() * 4.2, z, r.range(4, 7), 0);
  // laundry lines over the alleys
  for (let i = 0; i < 70; i++) { const x = r.range(-105, 105), z = r.range(-95, 115); if (vx.some(v => Math.abs(x - v) < 6) || hz.some(h => Math.abs(z - h) < 6)) continue; L.laundry(x, W.h(x, z) + r.range(3.2, 6.5), z, r.range(2.2, 3.6), r.pick([0, Math.PI / 2])); }
  // small square with stalls (civilians)
  W.mesh(planeGeo(sq.x, W.h(sq.x, sq.z) + 0.05, sq.z, sq.r * 2 - 2, sq.r * 2 - 2, 3), 'concrete|#a9a294|9', { shadow: false });
  for (let i = 0; i < 5; i++) L.stall(sq.x + r.range(-8, 8), sq.z + r.range(-8, 8), r.pick([0, Math.PI / 2]));
  // weapons-cache house
  const cy = W.h(cache.x, cache.z);
  const ci = L.roomHouse(cache.x, cache.z, cache.w, cache.d, { color: '#b9b2a2', wallMat: 'concrete|#b3ab9a|14', doors: [{ side: 'w', c: 1 }], partX: 1, partDoor: 1.5, y: cy, height: 3.2 });
  for (let i = 0; i < 6; i++) L.crate(cache.x + 2.5 + r.range(-1.2, 1.2), ci.fy, cache.z + r.range(-2.5, 2.5), r.range(0.6, 0.9));
  L.poi.cache = ci; L.poi.cacheSpot = ci.interior[ci.interior.length - 1]; L.poi.cacheFront = new THREE.Vector3(cache.x - cache.w / 2 - 3, cy, cache.z + 1);
  // the city of Jenin rising to the east, hills of the northern West Bank around
  L.distantMountain(520, 30, 380, 70, 3); L.distantMountain(-200, -560, 420, 55, 7); L.distantMountain(150, -620, 350, 60, 11);
  for (let i = 0; i < 40; i++) { const x = r.range(125, 260), z = r.range(-160, 160); const y = (x + 110) * 0.032 + 2; L.solidBuilding(x, z, r.range(8, 14), r.range(8, 14), r.int(3, 7), { kind: 'gaza', y: y + (x - 110) * 0.06, damaged: false }); }
  // IEDs buried under the access roads on the route in
  L.poi.ieds = [new THREE.Vector3(35, 0, -36), new THREE.Vector3(35, 0, 18), new THREE.Vector3(-8, 0, 70)].map(p => { p.y = W.h(p.x, p.z) + 0.05; return p; });
  const roofSpots = campSpots.filter(s => s.roof);
  L.poi.iedSpots = L.poi.ieds.map(p => roofSpots.filter(s => Math.hypot(s.x - p.x, s.z - p.z) < 30).sort(() => r.next() - 0.5).slice(0, 3).concat([{ x: p.x + r.range(-3, 3), z: p.z + 12 }]));
  L.poi.cacheSpots = [{ x: cache.x - cache.w / 2 - 5, z: cache.z - 5 }, { x: cache.x + cache.w / 2 + 3, z: cache.z + 6 }, ...ci.interior.map(p => ({ x: p.x, y: p.y, z: p.z }))].concat(roofSpots.filter(s => Math.hypot(s.x - cache.x, s.z - cache.z) < 30).slice(0, 3));
  L.poi.roofSpots = roofSpots;
  L.poi.start = new THREE.Vector3(30, W.h(30, -110), -110); L.poi.startYaw = 0;
  L.poi.apc = new THREE.Vector3(24, W.h(24, -108), -108);
  L.poi.entrance = new THREE.Vector3(35, W.h(35, -92), -92);
  for (let i = 0; i < 14; i++) L.civSpots.push(new THREE.Vector3(sq.x + r.range(-9, 9), 0, sq.z + r.range(-9, 9)));
  for (let i = 0; i < 12; i++) L.civSpots.push(new THREE.Vector3(r.range(-100, 100), 0, -102 + r.range(-2, 2)));
  for (let i = 0; i < 5; i++) L.smokes.push({ x: r.range(-90, 90), y: r.range(4, 12), z: r.range(-40, 110), s: 2, dark: true, column: true });
  L.finalize();
  return L;
}

export const HOOKS = {};
export const BUILDERS = { camp: buildCamp, gaza: buildGaza, village: buildVillage, oldtown: buildOldTown, mountain: buildMountain, community: buildCommunity, wadi: buildWadi };
