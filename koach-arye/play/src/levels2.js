// More theatres: the Lebanon border (community + wooded ridge), the Jordan Valley, the Gush Etzion road net and a town quarter
// with houses you can take over floor by floor.
import * as THREE from 'three';
import { Level, BUILDERS, HOOKS, cylGeo, planeGeo, terrace, meshyBuilding, pickMeshy, meshyCap, meshyOK } from './levels.js';
import { buildTower } from './tower.js';
import { geoPreset } from './settings.js';
import { fbm, clamp, smoothstep, lerp } from './util.js';
import * as TX from './textures.js';

const V = THREE.Vector3;
const mob = () => geoPreset() === 'mobile';
const segDist = (pts, x, z) => { let best = 1e9, at = 0; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; const dx = bx - ax, dz = bz - az; const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); const d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < best) { best = d; at = i + t; } } return [best, at]; };
const smooth = (pts, n = 10) => { const c = new THREE.CatmullRomCurve3(pts.map(p => new V(p[0], 0, p[1]))); return c.getPoints(n * (pts.length - 1)).map(p => [p.x, p.z]); };

// ---------- vegetation ----------
function pine(L, x, y, z, s = 1) {
  const W = L.world, r = L.rng; const h = r.range(5.5, 8.5) * s; W.mesh(cylGeo(x, y, z, 0.1 * s, 0.2 * s, h * 0.55, 5), 'color|#5b4632|0.95');
  const n = 3; for (let i = 0; i < n; i++) { const t = i / n; const g = new THREE.ConeGeometry((1.9 - t * 1.1) * s * r.range(0.9, 1.1), h * 0.42, 7); const p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * r.range(0.85, 1.15), p.getY(k), p.getZ(k) * r.range(0.85, 1.15)); g.rotateY(r.next() * 6); g.translate(x + r.range(-0.15, 0.15), y + h * (0.42 + t * 0.62), z + r.range(-0.15, 0.15)); g.computeVertexNormals(); W.foliage(g, r.pick(['color|#33492b|0.95', 'color|#3c5530|0.95', 'color|#2d4227|0.95']), {}, 1.25 * s, 'needles'); }
  W.addBox(x - 0.18 * s, y, z - 0.18 * s, x + 0.18 * s, y + 2.4 * s, z + 0.18 * s, { thin: true, mk: 'wood' });
}
function oak(L, x, y, z, s = 1) {
  const W = L.world, r = L.rng; W.mesh(cylGeo(x, y, z, 0.13 * s, 0.24 * s, 1.7 * s, 6), 'color|#4e4030|0.95');
  for (let i = 0; i < 4; i++) { const g = new THREE.IcosahedronGeometry(r.range(1, 1.5) * s, 1); const q = g.attributes.position; for (let k = 0; k < q.count; k++) { const f = r.range(0.82, 1.18); q.setXYZ(k, q.getX(k) * f, q.getY(k) * f * 0.8, q.getZ(k) * f); } g.translate(x + r.range(-1, 1) * s, y + (2.1 + r.range(0, 1.2)) * s, z + r.range(-1, 1) * s); g.computeVertexNormals(); W.foliage(g, r.pick(['color|#46602f|0.95', 'color|#52703a|0.95', 'color|#3d5529|0.95']), {}, 1.1 * s); }
  W.addBox(x - 0.22 * s, y, z - 0.22 * s, x + 0.22 * s, y + 2 * s, z + 0.22 * s, { thin: true, mk: 'wood' });
}
function vineRow(L, x0, z0, x1, z1) { const W = L.world, r = L.rng; const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2.2); for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n), z = lerp(z0, z1, i / n), y = W.h(x, z); W.mesh(cylGeo(x, y, z, 0.04, 0.05, 1.3, 4), 'color|#6b563c|0.95', { shadow: false }); const g = new THREE.IcosahedronGeometry(0.62, 0); g.scale(1.25, 0.62, 1.25); g.rotateY(r.next() * 6); g.translate(x, y + 1.15, z); W.foliage(g, r.pick(['color|#5c7a34|0.95', 'color|#6c8a3d|0.95']), {}, 0.7); } W.addBox(Math.min(x0, x1) - 0.1, W.h((x0 + x1) / 2, (z0 + z1) / 2), Math.min(z0, z1) - 0.1, Math.max(x0, x1) + 0.1, W.h((x0 + x1) / 2, (z0 + z1) / 2) + 1.3, Math.max(z0, z1) + 0.1, { thin: true, cover: true }); }
function camoNet(L, x, y, z, w, d, h = 2.3, col = '#5b6340') {
  const g = new THREE.PlaneGeometry(w, d, 8, 6); g.rotateX(-Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = Math.abs(p.getX(i)) / (w / 2), v = Math.abs(p.getZ(i)) / (d / 2); p.setY(i, h - Math.max(u, v) ** 3 * 1.5 + L.rng.range(-0.12, 0.12)); } g.translate(x, y, z); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: TX.fabric(col, 23, 'camo').map, side: THREE.DoubleSide, roughness: 1 })); m.castShadow = true; m.receiveShadow = true; L.extra.add(m);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.world.mesh(cylGeo(x + sx * (w / 2 - 0.4), y, z + sz * (d / 2 - 0.4), 0.03, 0.03, h - 0.7, 4), 'wood');
}
// an anti-tank position: sandbags, a launcher on its tripod, crates of missiles, a net above
function atPost(L, x, z, yaw) {
  const W = L.world, y = W.h(x, z); for (let i = 0; i < 5; i++) { const a = yaw - 1.2 + i * 0.6; L.sandbags(x + Math.sin(a) * 2.4, y, z + Math.cos(a) * 2.4, 1.5, Math.round(a / (Math.PI / 2)) * Math.PI / 2); }
  const g = new THREE.Group(); const dark = new THREE.MeshStandardMaterial({ color: 0x3c4030, roughness: 0.7, metalness: 0.3 }); const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.35, 12).rotateX(Math.PI / 2), dark); tube.position.set(0, 0.95, 0.1); g.add(tube); const box = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.34), dark); box.position.set(-0.2, 0.95, -0.1); g.add(box);
  for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.05, 6), dark); const a = i * 2.094; l.position.set(Math.sin(a) * 0.27, 0.45, Math.cos(a) * 0.27); l.rotation.set(Math.cos(a) * 0.55, 0, -Math.sin(a) * 0.55); g.add(l); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.position.set(x, y, z); g.rotation.y = yaw; L.extra.add(g); W.addBox(x - 0.4, y, z - 0.4, x + 0.4, y + 1.1, z + 0.4, { cover: true, thin: true });
  L.crate(x - Math.sin(yaw) * 1.6 + 0.6, y, z - Math.cos(yaw) * 1.6, 0.6); camoNet(L, x, y, z, 6.2, 5.6, 2.7); return { pos: new V(x, y, z), g };
}

// ================================================= northern community on the border =================================================
HOOKS.north = (L, r, mission) => {
  const W = L.world; const m = mob();
  // the lot kept free inside the fence: a two-storey family house you can walk through
  const lot = mission.towerLot; if (lot) L.poi.tower = buildTower(L, { id: 'home', x: lot.x, z: lot.z, w: 10.4, d: 9.6, floors: 2, face: 's', frontDoor: 'metal', wall: 'plaster|#ece5d6|2', inner: 'plaster|#efe9dc|2', style: 'home', plans: ['apt', 'split'], y: W.h(lot.x, lot.z) });
  // border road, technical fence and the concrete wall towards Lebanon
  L.roadRibbon([[-122, 74], [-60, 72], [0, 74], [60, 73], [122, 76]], 5, 'ground|#9a8762|93|1', 0.06);
  for (let x = -120; x < 118; x += 6) { if (Math.abs(x + 3 - 8) < 7 || Math.abs(x + 3 + 62) < 7 || Math.abs(x + 3 - 46) < 7) continue; const z = 84 + Math.sin(x * 0.03) * 2; const y = Math.min(W.h(x, z), W.h(x + 6, z)); W.box(x + 3, y + 1.6, z, 6, 4.2, 0.3, 'concrete|#a9a69c|7', { uv: 3, props: { cover: true } }); W.mesh(cylGeo(x, y + 3.6, z, 0.03, 0.03, 0.6, 4), 'metal|#77797a|0.3'); }
  L.poi.gaps = [new V(8, W.h(8, 84), 84), new V(-62, W.h(-62, 84), 84), new V(46, W.h(46, 84), 84)];
  for (const g of L.poi.gaps) L.rubble(g.x + 4.5, g.y, g.z - 1, 3);
  // Lebanese ridges, villages with a few lights on them
  L.distantMountain(-160, 420, 260, 110, 5); L.distantMountain(180, 470, 300, 140, 9); L.distantMountain(20, 620, 380, 190, 13);
  for (let i = 0; i < 16; i++) { const x = r.range(-150, 150), z = r.range(190, 260); const w = r.range(8, 12); L.solidBuilding(x, z, w, w, r.int(2, 4), { kind: 'village', y: 12 + (z - 190) * 0.22 + r.range(-2, 2), damaged: false }); }
  for (let i = 0; i < (m ? 70 : 130); i++) { const x = r.range(-120, 120), z = r.range(58, 122); if (Math.abs(z - 73) < 4 || Math.abs(z - 84) < 3 || L.poi.gaps.some(g => Math.hypot(g.x - x, g.z - z) < 7)) continue; (r.chance(0.65) ? pine : oak)(L, x, W.h(x, z) - 0.1, z, r.range(0.8, 1.15)); }
  // the evacuation point: vehicles waiting by the gate
  L.vehicleProp('ambulance', -44, 4.6, Math.PI / 2, 5.8); L.poi.evac = new V(-41, W.h(-41, 0), -1.5);
};

HOOKS.casbah = (L, x, z, s, y) => buildTower(L, { id: 'target', x, z, w: s, d: s, floors: 3, face: 's', y, wall: 'stone|#d3c6a9|63', inner: 'stone|#d9cdb0|23', style: 'arabHome', frontDoor: 'wood', plans: ['apt', 'apt', 'apt'], balcony: false });

// ================================================= wooded ridge (Lebanon) =================================================
export function buildRidge(scene, seed = 919) {
  const L = new Level(scene, { minX: -125, maxX: 125, minZ: -135, maxZ: 125 }, seed); const W = L.world, r = L.rng; L.skirtColor = 0x4c5138; L.skirtY = -4;
  const trail = smooth([[6, -140], [0, -105], [-22, -72], [-10, -38], [-34, -8], [-48, 16], [-18, 34], [22, 36], [42, 52], [20, 78], [-14, 84]], 9); L.road = trail;
  const posts = [[-52, 26, -2.6], [50, 60, -2.4]]; const shafts = [[-30, 66], [4, 98], [60, 92]]; const flats = [...posts.map(p => [p[0], p[1], 5]), ...shafts.map(p => [p[0], p[1], 4.5]), [0, -122, 9]];
  const ridge = (x, z) => 24 * smoothstep(-95, 78, z + Math.sin(x * 0.03) * 14) + fbm(x * 0.014 + 5, z * 0.014, 4) * 11 + fbm(x * 0.05, z * 0.05, 2) * 1.6 - 9 * smoothstep(92, 135, z);
  const th = trail.map(([x, z]) => ridge(x, z));
  L.bakeHeight((x, z) => { const [d, at] = segDist(trail, x, z); const i = Math.min(trail.length - 1, Math.round(at)); let h = lerp(lerp(th[Math.max(0, i - 1)], th[i], 0.5), ridge(x, z), smoothstep(1.8, 8, d)); for (const [fx, fz, R] of flats) { const e = Math.hypot(x - fx, z - fz); if (e < R + 5) h = lerp(ridge(fx, fz), h, smoothstep(R, R + 5, e)); } return h; }, 1.5);
  L.terrainMesh(TX.ground('#6f6a48', 31), (x, z) => { const n = fbm(x * 0.05, z * 0.05, 3); const s = Math.abs(W.h(x + 1, z) - W.h(x - 1, z)) + Math.abs(W.h(x, z + 1) - W.h(x, z - 1)); const k = smoothstep(1, 2.2, s); return [lerp(0.62 + n * 0.2, 1, k), lerp(0.74 + n * 0.2, 0.95, k), lerp(0.48 + n * 0.12, 0.82, k)]; }, 1.6);
  L.roadRibbon(trail.slice(0, -1), 2.4, 'ground|#8f7c58|93|1', 0.05);
  // border fence and the gate the force left through
  L.fence(-122, -108, -8, -108, 3.2); L.fence(12, -108, 122, -108, 3.2); L.watchTower(-16, -114); L.hesco(14, -113, 4, 0); L.vehicleProp('hummer', 9, -121, 0.1, 4.6); L.vehicleProp('ambulance', -7, -124, 0.05, 5.8);
  const keep = (x, z, m2) => segDist(trail, x, z)[0] > m2 && !flats.some(([fx, fz, R]) => Math.hypot(x - fx, z - fz) < R - 0.3);
  const n = mob() ? 330 : 520; for (let i = 0; i < n; i++) { const x = r.range(-122, 122), z = r.range(-104, 122); if (!keep(x, z, 2.6) || r.next() > 0.55 + fbm(x * 0.03 + 9, z * 0.03, 2) * 1.4) continue; (r.chance(0.6) ? pine : oak)(L, x, W.h(x, z) - 0.15, z, r.range(0.75, 1.2)); }
  for (let i = 0; i < 190; i++) { const x = r.range(-122, 122), z = r.range(-104, 122); if (keep(x, z, 1.8)) L.shrub(x, W.h(x, z), z); }
  for (let i = 0; i < 95; i++) { const x = r.range(-120, 120), z = r.range(-100, 120); if (keep(x, z, 3)) L.rock(x, W.h(x, z) - 0.25, z, r.range(0.6, 2.1)); }
  for (let i = 0; i < 9; i++) { const x = r.range(-100, 90), z = r.range(-80, 40); if (keep(x, z, 5) && keep(x + 11, z, 5)) L.wall(x, z, x + 11, z, 0.9); }
  L.poi.posts = posts.map(([x, z, a]) => atPost(L, x, z, a));
  // suspicious spots: a stone heap, a shepherd's shed ... and the shaft itself under a net
  L.poi.shafts = shafts.map(([x, z], i) => { const y = W.h(x, z); camoNet(L, x, y, z, 4.6, 4.2, 2.1, i % 2 ? '#6a6a4a' : '#5b6340'); for (let k = 0; k < 7; k++) { const a = k * 0.9 + i; L.rock(x + Math.cos(a) * 2.7, y - 0.15, z + Math.sin(a) * 2.7, r.range(0.35, 0.6)); } if (i !== 1) { L.crate(x + 0.9, y, z + 0.8, 0.6); L.barrel(x - 1, y, z + 0.6, '#3f4a34'); } return new V(x, y, z); });
  L.distantMountain(0, 430, 330, 210, 21); L.distantMountain(-330, 160, 210, 120, 23); L.distantMountain(350, 200, 230, 150, 27);
  const S = (x, z) => ({ x, z }); L.poi.postSpots = posts.map(([x, z]) => [S(x - 3, z - 2), S(x + 3.4, z - 1), S(x + 1, z + 4), S(x - 5, z + 3)]); L.poi.woods = [S(-26, -46), S(-4, -20), S(-30, 2), S(6, 20), S(30, 28), S(-8, 48), S(34, 74), S(-20, 92)]; L.poi.shaftSpots = shafts.map(([x, z]) => [S(x + 5, z + 1), S(x - 4, z + 4)]);
  L.poi.start = new V(3, W.h(3, -118), -118); L.poi.startYaw = 0; L.poi.exfil = new V(2, W.h(2, -104), -104);
  L.civSpots.push(new V(8, 0, -119)); L.finalize(); return L;
}

// ================================================= Jordan Valley at night =================================================
export function buildValley(scene, seed = 727) {
  const L = new Level(scene, { minX: -130, maxX: 130, minZ: -130, maxZ: 130 }, seed); const W = L.world, r = L.rng; L.skirtColor = 0x7a6a4c; L.skirtY = -3;
  const river = smooth([[96, -140], [104, -95], [92, -50], [101, -8], [90, 38], [103, 82], [96, 140]], 9); const dirt = smooth([[-130, 28], [-88, 22], [-48, 34], [-12, 20], [26, 30], [58, 18]], 8), patrol = smooth([[56, -140], [58, -70], [54, -10], [60, 60], [56, 140]], 8);
  const hill = (x, z) => fbm(x * 0.012, z * 0.012, 3) * 6 + fbm(x * 0.045, z * 0.045, 2) * 1.5 + 8 * smoothstep(-40, -120, x) + 5 * smoothstep(-10, 45, x) * smoothstep(52, 40, x) * 0.4;
  L.bakeHeight((x, z) => { let h = hill(x, z); const [dr] = segDist(river, x, z); h = lerp(-3.4, lerp(-1.2, h, smoothstep(14, 34, dr)), smoothstep(4, 12, dr)); const [dd, a1] = segDist(dirt, x, z); h = lerp(hill(...dirt[Math.min(dirt.length - 1, Math.round(a1))]) * 0.9, h, smoothstep(2.5, 9, dd)); const [dp, a2] = segDist(patrol, x, z); h = lerp(hill(...patrol[Math.min(patrol.length - 1, Math.round(a2))]) * 0.6, h, smoothstep(3, 10, dp)); return h; }, 1.5);
  L.terrainMesh(TX.ground('#b09a6c', 47), (x, z) => { const [d] = segDist(river, x, z); const g = smoothstep(22, 8, d), n = fbm(x * 0.06, z * 0.06, 3); return [lerp(1 + n * 0.15, 0.55, g), lerp(0.96 + n * 0.14, 0.72, g), lerp(0.85 + n * 0.1, 0.42, g)]; }, 1.8);
  L.stream(river, 9); L.roadRibbon(dirt, 4.5, 'ground|#a58e62|93|1', 0.06); L.roadRibbon(patrol, 5.5, 'asphalt', 0.05);
  // border fence between the patrol road and the river, cut in one place
  for (const [a, b] of [[-126, -14], [-6, 126]]) L.fence(66, a, 66, b, 3); L.poi.cut = new V(66, W.h(66, -10), -10);
  // date plantations in straight rows, greenhouses, a packing shed
  for (let x = -96; x <= -34; x += 8.5) for (let z = -104; z <= -30; z += 8.5) { if (r.chance(0.08)) continue; L.palm(x + r.range(-0.4, 0.4), z + r.range(-0.4, 0.4), r.range(0.85, 1.1)); }
  if (!mob()) for (let x = -100; x <= -50; x += 9) for (let z = 62; z <= 108; z += 9) L.palm(x, z, r.range(0.8, 1));
  L.greenhouse(-16, -78); L.greenhouse(-6, -78); L.greenhouse(4, -78); L.smallHouse(-20, 58, 10, 8, { floors: 1, kind: 'village', prefer: ['s'] }); L.smallHouse(-70, 48, 9, 8, { floors: 1, kind: 'village', prefer: ['s'] });
  for (let i = 0; i < 170; i++) { const x = r.range(-126, 126), z = r.range(-126, 126); if (segDist(dirt, x, z)[0] < 4 || segDist(patrol, x, z)[0] < 5 || segDist(river, x, z)[0] < 7) continue; if (r.chance(0.6)) L.shrub(x, W.h(x, z), z); else L.rock(x, W.h(x, z) - 0.2, z, r.range(0.4, 1.4)); }
  for (let i = 0; i < 150; i++) { const [px, pz] = river[r.int(0, river.length - 1)]; const x = px + r.sign() * r.range(6, 13), z = pz + r.range(-5, 5), y = W.h(x, z); for (let k = 0; k < 4; k++) { const g = new THREE.ConeGeometry(0.05, r.range(1.6, 2.7), 4); g.translate(x + r.range(-0.6, 0.6), y + 1, z + r.range(-0.6, 0.6)); W.mesh(g, r.pick(['color|#7d8a4a|0.95', 'color|#98945a|0.95']), { shadow: false }); } }
  L.distantMountain(480, -80, 330, 260, 31); L.distantMountain(520, 260, 330, 300, 35); L.distantMountain(-430, 60, 260, 170, 37);
  // the overlook: a low hill with an old position on it, 60-70 m from the meeting point
  L.poi.meet = new V(-12, 0, 20); L.poi.meet.y = W.h(-12, 20); const ox = -8, oz = -34; L.poi.look = new V(ox, W.h(ox, oz), oz); for (const [dx, a] of [[-2.4, 0], [0, 0], [2.4, 0]]) L.sandbags(ox + dx, W.h(ox + dx, oz + 1.6), oz + 1.6, 2.2, a);
  for (const [dx, dz] of [[14, 3], [-13, -2], [9, -9], [-8, 11], [18, 13]]) L.rock(L.poi.meet.x + dx, W.h(L.poi.meet.x + dx, L.poi.meet.z + dz) - 0.2, L.poi.meet.z + dz, r.range(1.1, 1.8));
  L.poi.dirt = dirt; L.poi.ford = new V(88, W.h(88, -12), -12); L.poi.start = new V(-26, W.h(-26, -112), -112); L.poi.startYaw = 0; L.poi.exfil = L.poi.start.clone(); L.vehicleProp('hummer', -31, -114, 0.1, 4.6);
  L.civSpots.push(new V(-20, 0, 50), new V(-68, 0, 40)); L.finalize(); return L;
}

// ================================================= Gush Etzion: a net of roads and junctions =================================================
export function buildJunctions(scene, seed = 838) {
  const L = new Level(scene, { minX: -170, maxX: 170, minZ: -170, maxZ: 170 }, seed); const W = L.world, r = L.rng; L.skirtColor = 0x6d6a48; L.skirtY = -4;
  const N = { S: [0, -150], SW: [-88, -84], SE: [90, -78], C: [4, -8], W: [-100, 18], E: [104, 26], NW: [-62, 96], NE: [66, 100], XN: [2, 152], XW: [-160, 34], XE: [162, 40] };
  const E = { 'S-SW': [[0, -150], [-34, -128], [-66, -112], [-88, -84]], 'S-SE': [[0, -150], [38, -126], [72, -108], [90, -78]], 'SW-W': [[-88, -84], [-112, -50], [-104, -14], [-100, 18]], 'SE-E': [[90, -78], [116, -40], [108, -4], [104, 26]], 'SW-C': [[-88, -84], [-52, -62], [-24, -34], [4, -8]], 'SE-C': [[90, -78], [58, -52], [30, -34], [4, -8]], 'C-W': [[4, -8], [-34, 8], [-68, 6], [-100, 18]], 'C-E': [[4, -8], [40, 4], [72, 14], [104, 26]], 'W-NW': [[-100, 18], [-104, 52], [-84, 78], [-62, 96]], 'E-NE': [[104, 26], [106, 60], [90, 84], [66, 100]], 'NW-XN': [[-62, 96], [-40, 118], [-16, 132], [2, 152]], 'NE-XN': [[66, 100], [44, 122], [20, 132], [2, 152]], 'NW-NE': [[-62, 96], [-22, 88], [24, 90], [66, 100]], 'W-XW': [[-100, 18], [-126, 30], [-160, 34]], 'E-XE': [[104, 26], [132, 36], [162, 40]] };
  const roads = {}; for (const [k, p] of Object.entries(E)) roads[k] = smooth(p, 8);
  const hill = (x, z) => fbm(x * 0.0085 + 2, z * 0.0085, 4) * 24 + fbm(x * 0.03, z * 0.03, 2) * 3; const flat = (x, z) => fbm(x * 0.0085 + 2, z * 0.0085, 2) * 15;
  const all = Object.values(roads); const dRoad = (x, z) => { let b = 1e9; for (const p of all) { if (Math.min(...[p[0], p[p.length >> 1], p[p.length - 1]].map(q => Math.hypot(q[0] - x, q[1] - z))) > b + 80) continue; const d = segDist(p, x, z)[0]; if (d < b) b = d; } return b; };
  const lots = [[-26, -96, 'jew', 'n'], [26, -92, 'jew', 'n'], [-122, 44, 'jew', 'e'], [128, 8, 'jew', 'w'], [-40, 30, 'arab', 's'], [-54, 34, 'arab', 's'], [36, 28, 'arab', 's'], [52, -26, 'shop', 'n'], [0, 112, 'arab', 'n'], [82, 120, 'jew', 's'], [-86, 118, 'jew', 's']].map(([x, z, kind, face]) => ({ x, z, w: 8.5, d: 7.5, kind, face }));
  const quarry = [4, 46];
  L.bakeHeight((x, z) => { const d = dRoad(x, z); const h = hill(x, z); let v = lerp(flat(x, z), lerp(h, terrace(h, 2.2), smoothstep(16, 30, d) * 0.8), smoothstep(5, 24, d)); for (const p of lots) { const e = Math.hypot(Math.max(Math.abs(x - p.x) - 5.5, 0), Math.max(Math.abs(z - p.z) - 5, 0)); if (e < 7 && d > 4) v = lerp(flat(p.x, p.z) + 0.4, v, smoothstep(0, 7, e)); } { const e = Math.hypot(x - quarry[0], z - quarry[1]); v = lerp(flat(...quarry) - 1, v, smoothstep(17, 25, e)); } return v; }, 2);
  L.terrainMesh(TX.ground('#8f8055', 61), (x, z) => { const n = fbm(x * 0.03, z * 0.03, 3); return [0.8 + n * 0.25, 0.86 + n * 0.22, 0.62 + n * 0.16]; }, 2.6);
  for (const p of all) L.roadRibbon(p, 7.5, 'asphalt', 0.05);
  for (const p of lots) { p.y = W.h(p.x, p.z) + 0.02; L.roadsideHouse(p); }
  const free = (x, z, m) => dRoad(x, z) > m && !lots.some(p => Math.abs(p.x - x) < 8 && Math.abs(p.z - z) < 7) && Math.hypot(x - quarry[0], z - quarry[1]) > 24;
  for (const [cx, cz, n, len] of [[-44, -8, 7, 30], [44, 52, 7, 28], [58, -96, 5, 22], [-34, 60, 6, 26], [-128, -30, 6, 22]]) for (let i = 0; i < n; i++) { const z = cz + i * 3.4; let ok = true; for (let t = 0; t <= 1; t += 0.25) if (!free(cx - len / 2 + len * t, z, 7)) ok = false; if (ok) vineRow(L, cx - len / 2, z, cx + len / 2, z); }
  for (let i = 0; i < (mob() ? 380 : 560); i++) { const x = r.range(-165, 165), z = r.range(-165, 165); if (!free(x, z, 8)) continue; const k = r.next(); if (k < 0.4) pine(L, x, W.h(x, z) - 0.1, z, r.range(0.8, 1.15)); else if (k < 0.62) L.oliveTree(x, W.h(x, z) - 0.1, z, r.range(0.8, 1.2)); else if (k < 0.8) L.rock(x, W.h(x, z) - 0.25, z, r.range(0.6, 1.8)); else L.shrub(x, W.h(x, z), z); }
  const sign = (x, z, t, a) => L.roadSign(x, z, t, a); sign(9, 128, ['צומת הצפון', 'المفرق الشمالي', 'North Junction'], Math.PI); sign(-118, 20, ['צומת המערב', 'المفرق الغربي', 'West Junction'], Math.PI / 2); sign(118, 24, ['צומת המזרח', 'المفرق الشرقي', 'East Junction'], -Math.PI / 2); sign(9, -132, ['גוש עציון', 'غوش عتصيون', 'Gush Etzion'], Math.PI);
  for (const k of ['XN', 'XW', 'XE', 'C', 'W', 'E']) { const [x, z] = N[k]; L.lamp(x + 6, W.h(x + 6, z), z, 6, [-1, 0]); }
  // the old quarry where the chase ends
  { const [x, z] = quarry; const y = W.h(x, z); L.ruin(x + 9, z + 7, 9); for (let i = 0; i < 12; i++) { const a = i * 0.62; L.rock(x + Math.cos(a) * r.range(9, 16), y - 0.2, z + Math.sin(a) * r.range(9, 16), r.range(1, 2)); } L.car(x - 9, y, z + 6, 1.1, true); L.concreteBlock(x + 4, y, z + 6, 0); }
  L.distantMountain(-20, 560, 380, 160, 41); L.distantMountain(520, 40, 330, 120, 43); L.distantMountain(-540, -80, 350, 130, 47);
  L.poi.nodes = N; L.poi.roads = roads; L.poi.quarry = new V(quarry[0], W.h(...quarry), quarry[1]);
  L.poi.exits = { N: 'XN', W: 'XW', E: 'XE' }; L.poi.start = new V(3, W.h(3, -147), -147); L.poi.startYaw = 0;
  for (const p of lots) L.civSpots.push(new V(p.x + (p.face === 'e' ? 7 : p.face === 'w' ? -7 : 2), 0, p.z + (p.face === 'n' ? 7 : p.face === 's' ? -7 : 0)));
  L.finalize(); return L;
}

// ================================================= a town quarter =================================================
// mission.q: { look: 'city'|'hill'|'camp', lots: { 'i,j': tower options }, slope, open: ['i,j'], floors: [min,max] }
export function buildQuarter(scene, seed = 1010, mission = null) {
  const q = mission?.q || {}; const look = q.look || 'city'; const L = new Level(scene, { minX: -96, maxX: 96, minZ: -96, maxZ: 96 }, seed); const W = L.world, r = L.rng; L.skirtColor = look === 'hill' ? 0x75684c : 0x8a7a60; L.skirtY = -2;
  const lines = [-93, -56, -19, 19, 56, 93], RW = 8; const slope = q.slope ?? 0.02;
  L.bakeHeight((x, z) => x * slope + z * slope * 0.6 + fbm(x * 0.012 + seed, z * 0.012, 3) * (look === 'hill' ? 5 : 1.6), 2);
  L.terrainMesh(TX.ground(look === 'hill' ? '#97835f' : '#a4937a', seed % 97), (x, z) => { const n = fbm(x * 0.05, z * 0.05, 3); return [0.9 + n * 0.2, 0.88 + n * 0.18, 0.82 + n * 0.15]; }, 2);
  const road = look === 'camp' ? 'ground|#8d7a5c|93|1' : 'asphalt'; const line = (fn, t0, t1) => { const p = []; for (let t = t0; t <= t1 + 0.01; t += 2) p.push(fn(t)); return p; };
  for (const c of lines.slice(1, -1)) { L.roadRibbon(line(t => [c, t], -96, 96), RW - 1.6, road, 0.09); L.roadRibbon(line(t => [t, c], -96, 96), RW - 1.6, road, 0.1); }
  if (look !== 'camp') for (const c of lines.slice(1, -1)) for (let i = 0; i < 5; i++) { const a = lines[i] + 4, b = lines[i + 1] - 4; for (const s of [-1, 1]) { L.roadRibbon(line(t => [c + s * 3.95, t], a, b), 1.5, 'concrete|#aaa294|9', 0.15); L.roadRibbon(line(t => [t, c + s * 3.95], a, b), 1.5, 'concrete|#aaa294|9', 0.15); } }
  const pal = { city: ['#cdb592', '#c9b89a', '#d3c9b4', '#b8b0a0', '#dccfb2'], hill: ['#e2d8c2', '#d9ccb0', '#e8e1d2', '#cfc3a8'], camp: ['#bdb4a2', '#c4b69a', '#a8a296', '#cfc3a8'] }[look]; const [f0, f1] = q.floors || { city: [2, 5], hill: [1, 2], camp: [1, 3] }[look];
  const roofs = []; L.poi.T = {}; const cx = i => (lines[i] + lines[i + 1]) / 2;
  const occupied = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    const key = `${i},${j}`; const x = cx(i), z = cx(j); const half = 13.4;
    if (q.lots?.[key]) {
      const o = q.lots[key]; const T = buildTower(L, { x: x + (o.dx || 0), z: z + (o.dz || 0), wall: look === 'hill' ? 'stone|#ddd2bb|23' : 'stone|#d6c9ab|23', ...o }); L.poi.T[o.id || key] = T; occupied.push([T.X0 - 3, T.Z0 - 3, T.X1 + 3, T.Z1 + 3]);
      if (o.yard !== false) { // garden wall with an opening in front of the door, trees, a parked car
        const a = half - 0.4, g = T.P(0, -((o.face === 'e' || o.face === 'w' ? Math.abs(o.dx || 0) : Math.abs(o.dz || 0)) + 1)); for (const [sx, sz, ex, ez, side] of [[-a, -a, a, -a, 's'], [-a, a, a, a, 'n'], [-a, -a, -a, a, 'w'], [a, -a, a, a, 'e']]) { if (side !== (o.face || 's')) { L.wall(x + sx, z + sz, x + ex, z + ez, 1.5, 'stone|#cfc1a3|3', 0.35); continue; } const hor = side === 's' || side === 'n'; const at = hor ? g[0] - x : g[1] - z; if (hor) { L.wall(x + sx, z + sz, x + at - 2, z + ez, 1.5, 'stone|#cfc1a3|3', 0.35); L.wall(x + at + 2, z + sz, x + ex, z + ez, 1.5, 'stone|#cfc1a3|3', 0.35); } else { L.wall(x + sx, z + sz, x + ex, z + at - 2, 1.5, 'stone|#cfc1a3|3', 0.35); L.wall(x + sx, z + at + 2, x + ex, z + ez, 1.5, 'stone|#cfc1a3|3', 0.35); } }
        for (let k = 0; k < 7; k++) { const tx = x + r.range(-half + 1.5, half - 1.5), tz = z + r.range(-half + 1.5, half - 1.5); if (!occupied.some(([a0, b0, c0, d0]) => tx > a0 - 0.6 && tx < c0 + 0.6 && tz > b0 - 0.6 && tz < d0 + 0.6) && Math.hypot(tx - T.front.x, tz - T.front.z) > 4) L.oliveTree(tx, W.h(tx, tz) - 0.1, tz, 0.9); }
      }
      continue;
    }
    if ((q.open || []).includes(key)) { // a square with stalls
      W.mesh(planeGeo(x, W.h(x, z) + 0.06, z, 24, 24, 3), 'concrete|#a9a294|9', { shadow: false }); for (let k = 0; k < 6; k++) L.stall(x + r.range(-9, 9), z + r.range(-9, 9)); for (let k = 0; k < 8; k++) L.civSpots.push(new V(x + r.range(-10, 10), 0, z + r.range(-10, 10))); L.poi.square = new V(x, W.h(x, z), z); continue;
    }
    const sw = look === 'hill' ? 2.4 : look === 'camp' ? 1.7 : 1.9;
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      if (r.chance(look === 'hill' ? 0.2 : 0.05)) { for (let k = 0; k < 3; k++) { const tx = x + a * 6.7 + r.range(-4, 4), tz = z + b * 6.7 + r.range(-4, 4); L.oliveTree(tx, W.h(tx, tz) - 0.1, tz, r.range(0.8, 1.1)); } continue; }
      const s = half - sw / 2; const bx = x + a * (s / 2 + sw / 2), bz = z + b * (s / 2 + sw / 2); const fl = r.int(f0, f1); const y = Math.min(W.h(bx - s / 2, bz - s / 2), W.h(bx + s / 2, bz + s / 2), W.h(bx - s / 2, bz + s / 2), W.h(bx + s / 2, bz - s / 2)); const side = r.chance(0.5) ? (a < 0 ? 'w' : 'e') : (b < 0 ? 's' : 'n');
      if (meshyOK() && (L._mb || 0) < meshyCap() && r.chance(0.6)) { const yaw = { n: 0, e: Math.PI / 2, s: Math.PI, w: -Math.PI / 2 }[side]; const mk = pickMeshy(r, fl + 1, s + 1, s + 1, yaw); const o = mk && meshyBuilding(L, mk, false, bx, bz, y - 0.05, yaw); if (o) { roofs.push(...o.spots.map(p => ({ ...p, roof: true }))); continue; } }
      const info = look === 'hill' ? L.smallHouse(bx, bz, s - r.range(0, 1.4), s - r.range(0, 1.4), { floors: fl, kind: 'village', color: r.pick(pal), prefer: [side] }) : L.solidBuilding(bx, bz, s - r.range(0, 0.8), s - r.range(0, 0.8), fl, { kind: 'gaza', color: r.pick(pal), damaged: false, y, shops: r.chance(look === 'city' ? 0.6 : 0.2) ? [side] : [] }); if (info.spots) roofs.push(...info.spots.map(p => ({ ...p, roof: true })));
    }
  }
  const clear = (x, z, m = 1) => !occupied.some(([a, b, c, d]) => x > a - m && x < c + m && z > b - m && z < d + m);
  // the street: parked cars, poles with wires, lamps, rubbish
  for (const c of lines.slice(1, -1)) for (const vert of [0, 1]) {
    let prev = null; for (let t = -86; t <= 86; t += 24) { const px = vert ? c + 4.4 : t, pz = vert ? t : c + 4.4; if (lines.some(l => Math.abs(t - l) < 5)) { prev = null; continue; } const y = W.h(px, pz); if (r.chance(0.5)) { L.pole(px, y, pz); const top = new V(px, y + 7.2, pz); if (prev) L.wiresBetween(prev, top); prev = top; } else L.lamp(px, y, pz, 5.5, vert ? [-1, 0] : [0, -1]); }
    for (let k = 0; k < (mob() ? 2 : 4); k++) { const t = r.range(-84, 84); if (lines.some(l => Math.abs(t - l) < 8)) continue; const px = vert ? c + r.sign() * 2.6 : t, pz = vert ? t : c + r.sign() * 2.6; L.car(px, W.h(px, pz), pz, vert ? 0 : Math.PI / 2, r.chance(0.12)); }
    for (let k = 0; k < 5; k++) { const t = r.range(-88, 88); const px = vert ? c + r.sign() * 4.1 : t, pz = vert ? t : c + r.sign() * 4.1; const kd = r.next(); if (kd < 0.35) L.barrel(px, W.h(px, pz), pz, '#4a4a3a'); else if (kd < 0.7) L.crate(px, W.h(px, pz), pz, r.range(0.5, 0.8)); else L.tire(px, W.h(px, pz), pz); }
  }
  if (look !== 'hill') for (let k = 0; k < 26; k++) { const x = r.range(-85, 85), z = r.range(-85, 85); if (clear(x, z, 3) && !lines.some(l => Math.abs(l - x) < 4 || Math.abs(l - z) < 4)) L.laundry(x, W.h(x, z) + r.range(3.4, 6), z, 2.2, r.pick([0, Math.PI / 2])); }
  for (let k = 0; k < 26; k++) { const vert = r.chance(0.5), c = r.pick(lines.slice(1, -1)), t = r.range(-80, 80); L.civSpots.push(vert ? new V(c + r.sign() * 3.8, 0, t) : new V(t, 0, c + r.sign() * 3.8)); }
  L.distantMountain(-30, 470, 360, look === 'hill' ? 150 : 90, seed % 50 + 3); L.distantMountain(420, -90, 300, 100, seed % 50 + 7); L.distantMountain(-440, -40, 300, 110, seed % 50 + 11);
  for (let i = 0; i < 26; i++) { const a = r.range(0, 6.28), R = r.range(125, 190); const x = Math.cos(a) * R, z = Math.sin(a) * R; L.solidBuilding(x, z, r.range(8, 13), r.range(8, 13), r.int(f0, f1 + 1), { kind: look === 'hill' ? 'village' : 'gaza', y: clamp(x, -96, 96) * slope + clamp(z, -96, 96) * slope * 0.6 - 0.5, damaged: false }); }
  L.poi.roofSpots = roofs; L.poi.lines = lines; const st = q.start || [lines[2], -88]; L.poi.start = new V(st[0], W.h(...st), st[1]); L.poi.startYaw = st[2] || 0; L.poi.exfil = L.poi.start.clone();
  L.finalize(); return L;
}

Object.assign(BUILDERS, { ridge: buildRidge, valley: buildValley, junctions: buildJunctions, quarter: buildQuarter });
