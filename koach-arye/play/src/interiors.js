// Enterable houses and shops. The Meshy buildings are hollow shells with real window and door openings:
// interiors.json (tools/enterable.py) lists, per model, ground-floor wall boxes, glass panes, doorways and rooms.
// Here: wall colliders instead of one solid box, open doors, clear breakable glass, floor, ceiling and furniture.
import * as THREE from 'three';
import { MODELS } from './models.js';
import { RNG } from './util.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = THREE.Vector3;
const TOP = 3.05;                     // model height of the walkable ground floor
const DOORMATS = new Set(['door', 'door_olive', 'gate', 'shutter_m', 'shutter', 'glass']);
let DATA = null;
export async function loadInteriors() {
  if (DATA) return DATA;
  try { DATA = await (await fetch('models/interiors.json')).json(); } catch (e) { console.warn('[interiors]', e); DATA = {}; }
  return DATA;
}
export const interiorSpec = (name) => (DATA && DATA[name]) || null;

const STYLE = {
  'arab-town/arab-shop-row': 'shop', 'arab-town/arab-shop-row-damaged': 'wreck',
  'arab-town/arab-house-walled': 'arabHome', 'arab-town/arab-house-walled-damaged': 'wreck',
  'arab-town/arab-unfinished-block': 'site', 'arab-town/arab-unfinished-block-damaged': 'wreck',
  'arab-town/arab-apartment-block': 'shop', 'arab-town/arab-apartment-block-damaged': 'wreck',
  'arab-town/corner-grocery-v2': 'none',
  'israeli-locality/house-tiled-roof': 'home', 'israeli-locality/house-two-storey': 'home',
  'israeli-locality/kindergarten': 'kinder', 'israeli-locality/community-center': 'hall', 'israeli-locality/synagogue': 'synagogue',
};

// ---------------- clear glass ----------------
let GLASS = null;
export function glassMat() {
  if (GLASS) return GLASS;
  const m = new THREE.MeshStandardMaterial({ color: 0x9fc0cf, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
  m.name = 'glass_clear';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlassP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlassP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlassP;')
      .replace('#include <opaque_fragment>', `
      { float fr = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 3.0);
        float gd = (vGlassP.x + vGlassP.z) * 1.9 + vGlassP.y * 2.3;                       // slanted reflection streaks
        float st = smoothstep(0.82, 1.0, sin(gd)) * 0.7 + smoothstep(0.95, 1.0, sin(gd * 2.3 + 1.7)) * 0.5;
        vec3 sky = vec3(0.60, 0.70, 0.84);
        #ifdef USE_FOG
          sky = mix(fogColor, sky, 0.3);
        #endif
        outgoingLight = mix(outgoingLight, sky, clamp(0.15 + fr * 0.7 + st * 0.5, 0.0, 1.0));
        diffuseColor.a = clamp(diffuseColor.a + fr * 0.55 + st * 0.13, 0.0, 0.85); }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'glass_clear1';
  return (GLASS = m);
}

// ---------------- geometry helpers ----------------
// the same mesh without a solid liner box that would seal the inside of the shell
const linerCache = new Map();
function cutLiner(mesh, rel, l) {
  const src = mesh.geometry; const key = src.uuid; if (linerCache.has(key)) return linerCache.get(key);
  const geo = src.index ? src.toNonIndexed() : src; const P = geo.attributes.position; const v = new V(); const keep = [];
  const corner = (i) => { v.fromBufferAttribute(P, i).applyMatrix4(rel); return ['x', 'y', 'z'].every((k, a) => Math.abs(v[k] - l[a]) < 0.01 || Math.abs(v[k] - l[a + 3]) < 0.01); };
  for (let i = 0; i + 2 < P.count; i += 3) if (!(corner(i) && corner(i + 1) && corner(i + 2))) keep.push(i);
  const g = new THREE.BufferGeometry();
  for (const n of ['position', 'normal', 'uv']) {
    const A = geo.attributes[n]; if (!A) continue; const s = A.itemSize; const arr = new Float32Array(keep.length * 3 * s); let o = 0;
    for (const i of keep) for (let j = 0; j < 3; j++) for (let c = 0; c < s; c++) arr[o++] = A.getComponent(i + j, c);
    g.setAttribute(n, new THREE.BufferAttribute(arr, s));
  }
  linerCache.set(key, g); return g;
}
// split a mesh into the triangles that stay and the door / shutter leaves standing in each doorway
const cutCache = new Map();
function cutDoors(mesh, rel, doors) {
  const src = mesh.geometry; const key = src.uuid; if (cutCache.has(key)) return cutCache.get(key);
  const geo = src.index ? src.toNonIndexed() : src;
  const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv;
  const keep = [], gone = doors.map(() => []); const a = new V(), b = new V(), c = new V();
  for (let i = 0; i + 2 < P.count; i += 3) {
    a.fromBufferAttribute(P, i).applyMatrix4(rel); b.fromBufferAttribute(P, i + 1).applyMatrix4(rel); c.fromBufferAttribute(P, i + 2).applyMatrix4(rel);
    const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
    const k = doors.findIndex(d => x > d[0] - 0.09 && x < d[3] + 0.09 && y > d[1] - 0.06 && y < d[4] + 0.04 && z > d[2] - 0.09 && z < d[5] + 0.09);
    if (k < 0) keep.push(i); else gone[k].push(i);
  }
  const nm = new THREE.Matrix3().getNormalMatrix(rel);
  const build = (idx, matrix) => {
    const g = new THREE.BufferGeometry(); const n = idx.length * 3;
    const p = new Float32Array(n * 3), nn = new Float32Array(n * 3), uv = new Float32Array(n * 2); const v = new V();
    let o = 0;
    for (const i of idx) for (let j = 0; j < 3; j++, o++) {
      v.fromBufferAttribute(P, i + j); if (matrix) v.applyMatrix4(matrix); p.set([v.x, v.y, v.z], o * 3);
      if (N) { v.fromBufferAttribute(N, i + j); if (matrix) v.applyMatrix3(nm).normalize(); nn.set([v.x, v.y, v.z], o * 3); }
      if (U) { uv[o * 2] = U.getX(i + j); uv[o * 2 + 1] = U.getY(i + j); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (!N) g.computeVertexNormals();
    return g;
  };
  const out = { keep: build(keep, null), gone: gone.map(idx => idx.length ? build(idx, rel) : null) };
  cutCache.set(key, out); return out;
}
// triangles of a geometry (model space) filtered by the x/z position of their centre
function part(geo, test) {
  const P = geo.attributes.position; const idx = [];
  for (let i = 0; i + 2 < P.count; i += 3) if (test((P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3, (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3)) idx.push(i);
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const A = geo.attributes[name], s = A.itemSize, arr = new Float32Array(idx.length * 3 * s);
    idx.forEach((i, k) => arr.set(A.array.subarray(i * s, (i + 3) * s), k * 3 * s));
    g.setAttribute(name, new THREE.BufferAttribute(arr, s));
  }
  return g;
}
// swing the removed leaves open (inwards); wide shop shutters are rolled up under the lintel
function addLeaf(root, spec, d, geo, mat) {
  const alongX = d[3] - d[0] >= d[5] - d[2]; const w = alongX ? d[3] - d[0] : d[5] - d[2];
  const cx = (d[0] + d[3]) / 2, cz = (d[2] + d[5]) / 2; const U = spec.upper;
  const n = (alongX ? Math.sign((U[1] + U[3]) / 2 - cz) : Math.sign((U[0] + U[2]) / 2 - cx)) || -1;
  const add = (g, pos, rot) => { const m = new THREE.Mesh(g, mat); m.position.copy(pos); m.rotation.y = rot; m.castShadow = true; m.receiveShadow = true; root.add(m); };
  if (mat.name.startsWith('shutter') && w > 1.2) {
    const g = geo.clone(); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, d[4] - (d[4] - p.getY(i)) * 0.09); add(g, new V(), 0); return;
  }
  const th = alongX ? -n * 1.72 : n * 1.72;
  const leaf = (g, far, rot) => {
    if (!g.attributes.position.count) return;
    const h = alongX ? new V(far ? d[3] : d[0], 0, cz) : new V(cx, 0, far ? d[5] : d[2]);
    add(g.clone().translate(-h.x, 0, -h.z), h, rot);
  };
  if (w > 1.7) { leaf(part(geo, (x, z) => (alongX ? x < cx : z < cz)), false, th); leaf(part(geo, (x, z) => (alongX ? x >= cx : z >= cz)), true, -th); }
  else leaf(geo, false, th);
}
// roof height of a model (vertical rays through the real mesh), cached
const roofCache = new Map();
function roofHeight(name, spec) {
  if (roofCache.has(name)) return roofCache.get(name);
  const g = MODELS[name]; const ys = []; const U = spec.upper; const rc = new THREE.Raycaster(); const down = new V(0, -1, 0);
  if (g) {
    g.scene.updateMatrixWorld(true);
    for (const fx of [0.2, 0.5, 0.8]) for (const fz of [0.2, 0.5, 0.8]) {
      rc.set(new V(U[0] + (U[2] - U[0]) * fx, spec.height + 2, U[1] + (U[3] - U[1]) * fz), down); const h = rc.intersectObject(g.scene, true)[0]; if (h && h.point.y > 3) ys.push(h.point.y);
    }
  }
  ys.sort((a, b) => a - b); const r = ys.length ? ys[Math.floor(ys.length / 2)] : spec.height * 0.86; roofCache.set(name, r); return r;
}

// ---------------- the building ----------------
// root: the placed clone of the GLB scene (already positioned / rotated / scaled, yaw in quarter turns)
// opts: { roof, upper:[x0,z0,x1,z1] (model space), keep:[[x,z]] (model points the upper block must cover) }
export function makeEnterable(L, root, name, opts = {}) {
  const spec = interiorSpec(name); if (!spec || !root) return false;
  const W = L.world; root.updateWorldMatrix(true, true); const M = root.matrixWorld;
  const inv = M.clone().invert();
  const box = (x0, y0, z0, x1, y1, z1) => { const b = new THREE.Box3(new V(x0, y0, z0), new V(x1, y1, z1)); return b.applyMatrix4(M); };
  const add = (b, props) => W.addBox(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, props);
  const scale = new V().setFromMatrixScale(M).y; const y0 = new V(0, 0, 0).applyMatrix4(M).y;
  const floorY = y0 + spec.floor * scale, ceilY = y0 + 3.0 * scale;
  const style = STYLE[name] || 'none';

  // walls
  const walls = spec.walls.map(w => add(box(w[0], w[1], w[2], w[3], w[4], w[5]), { building: true, mk: 'concrete' }));

  // rooms (damaged shells may have no closed room: use the footprint)
  const U = opts.upper || spec.upper;
  let rooms = spec.rooms.filter(r => (r[2] - r[0]) * (r[3] - r[1]) > 5);
  if (!rooms.length) rooms = [[U[0] + 0.3, U[1] + 0.3, U[2] - 0.3, U[3] - 0.3]];
  const roomsW = rooms.map(r => box(r[0], 0, r[1], r[2], 1, r[3]));
  for (const r of roomsW) {
    W.addBox(r.min.x - 0.3, y0 - 0.6, r.min.z - 0.3, r.max.x + 0.3, floorY, r.max.z + 0.3, { floor: true, mk: 'concrete' });
    (L.interiors || (L.interiors = [])).push({ x0: r.min.x, z0: r.min.z, x1: r.max.x, z1: r.max.z, y0: floorY, y1: ceilY });
  }

  // doorways (world centre + inward direction)
  const mid = box(U[0], 0, U[1], U[2], 1, U[3]).getCenter(new V());
  for (const d of spec.doors) {
    const b = box(d[0], d[1], d[2], d[3], d[4], d[5]); const c = b.getCenter(new V()); const thinX = b.max.x - b.min.x < b.max.z - b.min.z;
    (L.doorways || (L.doorways = [])).push({ name, x: c.x, z: c.z, y: floorY, nx: thinX ? Math.sign(mid.x - c.x) || 1 : 0, nz: thinX ? 0 : Math.sign(mid.z - c.z) || 1, w: thinX ? b.max.z - b.min.z : b.max.x - b.min.x });
  }

  // solid upper part (upper floors + roof: still cover, still something to stand on)
  const roof = opts.roof ?? roofHeight(name, spec);
  if (roof > TOP + 0.1) {
    let [x0, z0, x1, z1] = U;
    for (const [px, pz] of opts.keep || []) { x0 = Math.min(x0, px - 0.5); x1 = Math.max(x1, px + 0.5); z0 = Math.min(z0, pz - 0.5); z1 = Math.max(z1, pz + 0.5); }
    add(box(x0, TOP, z0, x1, roof, z1), { building: true, mk: 'concrete' });
  }

  for (const l of spec.liners || []) {
    const found = []; root.traverse(o => { if (o.isMesh && o.material?.name === l.mat) found.push(o); });
    for (const mesh of found) mesh.geometry = cutLiner(mesh, inv.clone().multiply(mesh.matrixWorld), l.box);
  }

  // doors and glass
  const meshes = []; root.traverse(o => { if (o.isMesh && DOORMATS.has(o.material?.name)) meshes.push(o); });
  const paneRec = spec.glass.map(() => ({ tris: [] }));
  for (const mesh of meshes) {
    const mat = mesh.material; const rel = inv.clone().multiply(mesh.matrixWorld);
    const cut = cutDoors(mesh, rel, spec.doors);
    cut.gone.forEach((g, i) => { if (g) addLeaf(root, spec, spec.doors[i], g, mat.name === 'glass' ? glassMat() : mat); });
    if (mat.name !== 'glass') { mesh.geometry = cut.keep; continue; }
    const g = cut.keep.clone(); mesh.geometry = g; mesh.material = glassMat(); mesh.castShadow = false;     // own copy: panes break one by one
    const P = g.attributes.position; const c = new V(), t = new V();
    for (let i = 0; i + 2 < P.count; i += 3) {
      c.set(0, 0, 0); for (let j = 0; j < 3; j++) c.add(t.fromBufferAttribute(P, i + j)); c.divideScalar(3).applyMatrix4(rel);
      const k = spec.glass.findIndex(p => c.x > p[0] - 0.05 && c.x < p[3] + 0.05 && c.y > p[1] - 0.05 && c.y < p[4] + 0.05 && c.z > p[2] - 0.05 && c.z < p[5] + 0.05);
      if (k >= 0) paneRec[k].tris.push([g, i]);
    }
  }
  spec.glass.forEach((p, i) => {
    if (!paneRec[i].tris.length) return;
    const b = box(p[0], p[1], p[2], p[3], p[4], p[5]); const thinX = b.max.x - b.min.x < b.max.z - b.min.z;
    const grow = p[1] > 2.9 ? 0.28 : 0.015;             // upper windows sit in the solid block: stick out so they can be hit
    if (thinX) { b.min.x -= grow; b.max.x += grow; } else { b.min.z -= grow; b.max.z += grow; }
    const rec = paneRec[i]; rec.thinX = thinX; rec.min = b.min.clone(); rec.max = b.max.clone(); rec.level = L;
    const col = add(b, { glass: true, thin: true, mk: 'glass', noNav: false, pane: rec }); (W.panes || (W.panes = [])).push(col);
  });

  // floor, ceiling and furniture
  if (style !== 'none') furnish(L, style, roomsW, spec.doors.map(d => box(d[0], d[1], d[2], d[3], d[4], d[5])), walls, floorY, ceilY);
  return true;
}

// ---------------- procedural rooms (village, old city, hideouts) ----------------
// a breakable clear pane filling a window opening (world space). The pane is solid at once; the glass of
// neighbouring windows is merged into one mesh per block by flushPanes(), so hundreds of windows stay cheap.
export function addPane(L, x0, y0, z0, x1, y1, z1) {
  const rec = { tris: [], thinX: x1 - x0 < z1 - z0, min: new V(x0, y0, z0), max: new V(x1, y1, z1), level: L };
  (L.paneQueue || (L.paneQueue = [])).push(rec);
  const col = L.world.addBox(x0, y0, z0, x1, y1, z1, { glass: true, thin: true, mk: 'glass', noNav: false, pane: rec }); (L.world.panes || (L.world.panes = [])).push(col);
}
export function flushPanes(L) {
  const chunks = new Map();
  for (const r of L.paneQueue || []) { const k = `${Math.floor(r.min.x / 40)},${Math.floor(r.min.z / 40)}`; let a = chunks.get(k); if (!a) chunks.set(k, a = []); a.push(r); }
  for (const list of chunks.values()) {
    const geos = list.map(({ min, max }) => new THREE.BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z).toNonIndexed().translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2));
    const g = mergeGeometries(geos, false); geos.forEach(q => q.dispose());
    let at = 0; for (const r of list) { for (let i = 0; i < 36; i += 3) r.tris.push([g, at + i]); at += 36; }
    const m = new THREE.Mesh(g, glassMat()); m.castShadow = false; L.extra.add(m);
  }
  L.paneQueue = null;
}

// ---------------- ground floors for the procedural buildings ----------------
// Every block that used to be solid gets a real ground floor: walls with a doorway and windows, clear glass,
// floor, ceiling and furniture. Doors are picked once everything else stands, so that they never open into a
// neighbour, a wreck or a pile of rubble. rec: { x, z, w, d, y, wallMat, style, shop, damaged, prefer, solid() }
const WT = 0.25;
const OUT = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] };
export function buildGrounds(L) {
  let open = 0, shut = 0;
  for (const g of L.grounds || []) { if (buildGround(L, g)) open++; else { g.solid(); shut++; } }
  if (window.__debug) console.log('[grounds] open', open, 'shut', shut);
  L.grounds = null;
}
// is there room to stand here (nothing between knee and head height)?
// (the other blocks' ground floors are not built yet, so their footprints are checked as if they were still solid)
function freeAt(L, g, x, z, fy, r = 0.36) {
  for (const b of L.world.query(x - r, z - r, x + r, z + r, [])) if (b.solid && b.maxY > fy + 0.45 && b.minY < fy + 1.75 && x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ) return false;
  for (const o of L.grounds) if (o !== g && o.y + 3 > fy + 0.45 && o.y < fy + 1.75 && Math.abs(x - o.x) < o.w / 2 + r && Math.abs(z - o.z) < o.d / 2 + r) return false;
  return true;
}
function findDoor(L, g, fy) {
  const W = L.world, B = W.bounds; const { x, z, w, d } = g;
  const sides = ['n', 's', 'e', 'w'];
  const pref = [...(g.shop || []), ...(g.prefer || [])];
  let best = null;
  for (const side of sides) {
    const horiz = side === 'n' || side === 's'; const len = horiz ? w : d; const [ox, oz] = OUT[side];
    const rank = pref.includes(side) ? 0 : 0.35;
    for (const width of g.shop?.includes(side) && len > 4.2 ? [2.2, 1.2] : [1.2, 1.0]) {
      if (len < width + 0.9) continue;
      const room = (len - width) / 2 - 0.45;
      for (const c of [0, -room * 0.7, room * 0.7]) {
        const px = x + (horiz ? c : ox * w / 2), pz = z + (horiz ? oz * d / 2 : c);
        const at = (dist) => [px + ox * dist, pz + oz * dist];
        const [qx, qz] = at(0.9);
        if (qx < B.minX + 0.6 || qx > B.maxX - 0.6 || qz < B.minZ + 0.6 || qz > B.maxZ - 0.6) continue;
        // how far the street is below the room floor (also right at the sill: sloping ground can dip against the wall)
        const diff = fy - Math.min(W.support(qx, qz, fy + 0.45), W.support(...at(0.15), fy + 0.45));
        if (W.h(qx, qz) - fy > 0.4 || diff > 2.6) continue;
        const steps = diff > 0.45 ? Math.ceil(diff / 0.3) - 1 : 0;
        const reach = 0.75 + steps * 0.36;
        let ok = true; for (let dist = 0.42; ok && dist <= reach + 0.01; dist += 0.33) ok = freeAt(L, g, ...at(dist), fy);
        if (!ok) continue;
        const score = Math.max(0, diff) + rank + (freeAt(L, g, ...at(reach + 0.9), fy) ? 0 : 1) + Math.abs(c) * 0.01 + (width < 1.2 ? 0.2 : 0);
        if (!best || score < best.score) best = { side, c, width, steps, diff, score };
      }
    }
  }
  return best;
}
function buildGround(L, g) {
  const W = L.world; const { x, z, w, d } = g; const fy = g.y + 0.02, top = g.y + 3.0;
  const door = findDoor(L, g, fy); if (!door) return false;
  const style = g.damaged ? 'wreck' : door.width > 1.5 || g.shop?.includes(door.side) ? 'shop' : g.style;
  const walls = [];
  const [wm, wc] = g.wallMat.split('|'); const tint = `tint|${wm}|${wc}`;
  const wallBox = (bx, by, bz, bw, bh, bd) => walls.push(W.box(bx, by, bz, bw, bh, bd, tint, { uv: 2, props: { wall: true, building: true, mk: wm } }));
  const deco = (bx, by, bz, bw, bh, bd, mat) => W.box(bx, by, bz, bw, bh, bd, mat, { collide: false, shadow: false, detail: 'near' });
  for (const side of ['n', 's', 'e', 'w']) {
    const horiz = side === 'n' || side === 's'; const len = horiz ? w : d - 2 * WT; const [ox, oz] = OUT[side];
    const lx = x + (horiz ? 0 : ox * (w / 2 - WT / 2)), lz = z + (horiz ? oz * (d / 2 - WT / 2) : 0);
    // box in wall space: u along the wall, v out of it
    const at = (u, v = 0) => [lx + (horiz ? u : v * ox), lz + (horiz ? v * oz : u)];
    const piece = (fn, u, y, v, lu, lh, lv, mat) => { const [px, pz] = at(u, v); fn(px, y, pz, horiz ? lu : lv, lh, horiz ? lv : lu, mat); };
    const ops = [];
    if (door.side === side) ops.push({ c: door.c, w: door.width, y0: 0, y1: 2.3, door: true });
    const n = Math.floor((len - 0.6) / 2.6);
    for (let i = 0; i < n; i++) {
      const c = (i - (n - 1) / 2) * ((len - 0.6) / n); const ww = 1.1;
      if (ops.some(o => Math.abs(o.c - c) < (o.w + ww) / 2 + 0.3)) continue;
      const [px, pz] = at(c, WT / 2 + 0.3); if (!freeAt(L, g, px, pz, fy + 0.6, 0.2)) continue;   // a shared wall gets no window
      ops.push({ c, w: ww, y0: 1.0, y1: 2.15 });
    }
    ops.sort((a, b) => a.c - b.c);
    let cur = -len / 2;
    const seg = (a, b, y0, y1) => { if (b - a > 0.02 && y1 - y0 > 0.02) piece(wallBox, (a + b) / 2, (y0 + y1) / 2, 0, b - a, y1 - y0, WT); };
    for (const o of ops) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      seg(cur, a, fy, top); seg(a, b, fy, fy + o.y0); seg(a, b, fy + o.y1, top); cur = b;
      if (!o.door) {
        piece(deco, o.c, fy + o.y0 + 0.01, 0.02, o.w + 0.14, 0.06, WT + 0.1, 'concrete|#9d978b|5');     // sill
        piece(deco, o.c, fy + o.y1 - 0.03, 0, o.w, 0.06, 0.09, 'wood');
        piece(deco, o.c, fy + (o.y0 + o.y1) / 2, 0, 0.05, o.y1 - o.y0, 0.09, 'wood');
        if (!g.damaged) { const [ax, az] = at(a, -0.02), [bx, bz] = at(b, 0.02); addPane(L, Math.min(ax, bx), fy + o.y0 + 0.04, Math.min(az, bz), Math.max(ax, bx), fy + o.y1, Math.max(az, bz)); }
      } else {
        for (const u of [a - 0.05, b + 0.05]) piece(deco, u, fy + 1.18, 0, 0.1, 2.36, WT + 0.08, 'wood');
        piece(deco, o.c, fy + 2.36, 0, o.w + 0.2, 0.12, WT + 0.08, 'wood');
        if (o.w > 1.5) piece(deco, o.c, fy + 2.56, WT / 2 + 0.1, o.w + 0.3, 0.3, 0.2, 'metal|#7c7b74|0.45');     // rolled-up shutter
        else piece(deco, a + 0.04, fy + 1.13, -(WT / 2 + 0.52), 0.06, 2.22, 1.02, 'color|#5b4330|0.7');          // the door, swung open
      }
    }
    seg(cur, len / 2, fy, top);
  }
  // foundation / floor under the room, and steps up from the street where the ground falls away
  let lo = fy; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) lo = Math.min(lo, W.h(x - w / 2 + w * i / 4, z - d / 2 + d * j / 4));
  W.addBox(x - w / 2, lo - 0.6, z - d / 2, x + w / 2, fy, z + d / 2, { floor: true, mk: 'concrete' });
  const [ox, oz] = OUT[door.side]; const horiz = door.side === 'n' || door.side === 's';
  const px = x + (horiz ? door.c : ox * w / 2), pz = z + (horiz ? oz * d / 2 : door.c);
  for (let i = 0; i < door.steps; i++) {
    const h = fy - (i + 1) * (door.diff / (door.steps + 1)), bx = px + ox * (0.18 + i * 0.36), bz = pz + oz * (0.18 + i * 0.36);
    const low = Math.min(W.h(bx, bz), fy - door.diff) - 0.4;
    W.box(bx, (h + low) / 2, bz, horiz ? door.width + 0.5 : 0.37, h - low, horiz ? 0.37 : door.width + 0.5, 'concrete|#9d978b|5', { uv: 2, props: { floor: true } });
  }
  (L.doorways || (L.doorways = [])).push({ name: 'ground', x: px - ox * WT / 2, z: pz - oz * WT / 2, y: fy, nx: horiz ? 0 : -ox, nz: horiz ? -oz : 0, w: door.width });
  const q = { x0: x - w / 2 + WT, z0: z - d / 2 + WT, x1: x + w / 2 - WT, z1: z + d / 2 - WT, y0: fy, y1: top - 0.1 };
  (L.interiors || (L.interiors = [])).push(q);
  const doorBox = new THREE.Box3(new V(px - (horiz ? door.width / 2 : WT), fy, pz - (horiz ? WT : door.width / 2)), new V(px + (horiz ? door.width / 2 : WT), fy + 2.3, pz + (horiz ? WT : door.width / 2)));
  // wide rooms get two furnished halves
  const alongX = q.x1 - q.x0 > q.z1 - q.z0; const long = alongX ? q.x1 - q.x0 : q.z1 - q.z0;
  const rooms = (long > 9.5 ? [[0, 0.5], [0.5, 1]] : [[0, 1]]).map(([a, b]) => new THREE.Box3(
    new V(alongX ? q.x0 + (q.x1 - q.x0) * a : q.x0, fy, alongX ? q.z0 : q.z0 + (q.z1 - q.z0) * a),
    new V(alongX ? q.x0 + (q.x1 - q.x0) * b : q.x1, fy + 1, alongX ? q.z1 : q.z0 + (q.z1 - q.z0) * b)));
  furnish(L, style, rooms, [doorBox], walls, fy, top - 0.1, true);
  if (style === 'wreck') deco(x, top - 0.06, z, w - 2 * WT, 0.08, d - 2 * WT, 'concrete|#6f6a62|4');
  return true;
}

// furniture for a room built from boxes: rect = [x0, z0, x1, z1] inner faces, doorways = [[x, z, width, alongX]]
export function furnishRect(L, style, rect, doorways, y, ceilY) {
  const room = new THREE.Box3(new V(rect[0], y, rect[1]), new V(rect[2], y + 1, rect[3]));
  const doors = doorways.map(([x, z, w, alongX]) => new THREE.Box3(new V(x - (alongX ? w / 2 : 0.05), y, z - (alongX ? 0.05 : w / 2)), new V(x + (alongX ? w / 2 : 0.05), y + 2.3, z + (alongX ? 0.05 : w / 2))));
  const walls = L.world.query(rect[0] - 1, rect[1] - 1, rect[2] + 1, rect[3] + 1, []).filter(b => !b.floor && !b.pane);
  furnish(L, style, [room], doors, walls, y, ceilY, false);
}

// ---------------- breaking glass ----------------
export function breakPane(G, col, at, silent = false) {
  const p = col.pane; if (!p || p.broken) return false; p.broken = true; G.world.removeBox(col);
  for (const [g, i] of p.tris) { const a = g.attributes.position; const x = a.getX(i), y = a.getY(i), z = a.getZ(i); a.setXYZ(i + 1, x, y, z); a.setXYZ(i + 2, x, y, z); a.needsUpdate = true; }
  const { min, max, thinX } = p; const mid = thinX ? (min.x + max.x) / 2 : (min.z + max.z) / 2;
  const u0 = thinX ? min.z : min.x, u1 = thinX ? max.z : max.x, v0 = min.y, v1 = max.y;
  const pt = (u, v) => (thinX ? new V(mid, v, u) : new V(u, v, mid));
  // jagged shards left standing in the frame
  const pos = [];
  for (let k = 0; k < 16; k++) {
    const edge = k % 4, t = Math.random(), len = 0.06 + Math.random() * 0.2, wid = 0.05 + Math.random() * 0.14;
    let a, b, c;
    if (edge < 2) { const v = edge ? v1 : v0, s = edge ? -1 : 1, u = u0 + t * (u1 - u0); a = pt(Math.max(u0, u - wid), v); b = pt(Math.min(u1, u + wid), v); c = pt(u, v + s * len * (edge ? 0.7 : 1)); }
    else { const u = edge === 3 ? u1 : u0, s = edge === 3 ? -1 : 1, v = v0 + t * (v1 - v0); a = pt(u, Math.max(v0, v - wid)); b = pt(u, Math.min(v1, v + wid)); c = pt(u + s * len * 0.6, v); }
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  p.level.extra.add(new THREE.Mesh(g, glassMat()));
  if (silent) return true;
  // falling glass
  const n = G.fx.smoke;
  for (let k = 0; k < 26; k++) {
    const q = pt(u0 + Math.random() * (u1 - u0), v0 + Math.random() * (v1 - v0)); const s = 0.03 + Math.random() * 0.05;
    n.spawn({ x: q.x, y: q.y, z: q.z, vx: (Math.random() - 0.5) * 1.6, vy: Math.random() * 1.2 - 0.2, vz: (Math.random() - 0.5) * 1.6, drag: 0.4, grav: 9.8, s0: s, s1: s, max: 0.5 + Math.random() * 0.5, fadeIn: 0.01, r: 0.82, gc: 0.92, b: 0.97, a: 0.9 });
  }
  const centre = pt((u0 + u1) / 2, (v0 + v1) / 2);
  G.audio.play('imp_glass', { pos: at || centre, vol: 0.9, ref: 7 });
  return true;
}

// ---------------- furniture ----------------
const C = (hex, rough = 0.8, metal = 0) => `color|${hex}|${rough}|${metal}`;
const CL = (hex) => `cloth|${hex}`;
const WOOD = 'wood';
const DARK = C('#1d1c1b', 0.5, 0.2);
const GOLD = C('#c8a24c', 0.3, 0.8);
const WHITE = C('#e9e7e1', 0.45, 0.1);
const GOODS = [C('#b5432f'), C('#2f6db5'), C('#d9b23a'), C('#3f8a4a'), C('#e6e1d3'), C('#7a4b9a')];

function furnish(L, style, rooms, doors, walls, y, ceilY, shell = true) {
  const W = L.world; const rng = new RNG(Math.round((rooms[0].min.x * 31 + rooms[0].min.z * 17) * 10) | 0 || 7);
  const taken = [];
  // keep the way through every doorway clear
  const zones = doors.map(d => { const thinX = d.max.x - d.min.x < d.max.z - d.min.z; return { x0: d.min.x - (thinX ? 1.35 : 0.2), x1: d.max.x + (thinX ? 1.35 : 0.2), z0: d.min.z - (thinX ? 0.2 : 1.35), z1: d.max.z + (thinX ? 0.2 : 1.35) }; });
  const hits = (a, b, pad = 0) => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
  const wallHit = (r) => walls.some(w => w.minY < y + 1.2 && w.maxY > y + 0.15 && r.x0 < w.maxX - 0.04 && r.x1 > w.minX + 0.04 && r.z0 < w.maxZ - 0.04 && r.z1 > w.minZ + 0.04);
  const free = (r) => !zones.some(z => hits(r, z)) && !taken.some(t => hits(r, t, 0.05)) && !wallHit(r);

  for (const rm of rooms) {
    const R = { x0: rm.min.x, x1: rm.max.x, z0: rm.min.z, z1: rm.max.z };
    const w = R.x1 - R.x0, d = R.z1 - R.z0, cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
    if (w < 1.6 || d < 1.6) continue;
    const b = (x, yy, z, bw, bh, bd, mat, col = false) => W.box(x, y + yy, z, bw, bh, bd, mat, { collide: col, shadow: false, uv: 1.4, detail: 'in', props: { cover: true, thin: true } });
    // floor and ceiling (procedural rooms bring their own)
    const floorMat = { home: 'floortile|#cdbfa6', arabHome: 'floortile|#b9a58c', shop: 'floortile|#a9a49a', kinder: 'floortile|#d6c7a2', hall: 'floortile|#b7ae9c', synagogue: 'floortile|#c9bca2', site: 'concrete|#8f8a80|4', wreck: 'concrete|#6f6a62|4' }[style];
    if (shell) W.box(cx, y - 0.01, cz, w + 0.1, 0.03, d + 0.1, floorMat, { collide: false, shadow: false, uv: 2, detail: 'near' });
    if (shell && style !== 'wreck') W.box(cx, ceilY + 0.04, cz, w + 0.1, 0.08, d + 0.1, style === 'site' ? 'concrete|#9a958b|4' : C('#d9d3c6', 0.95), { collide: false, shadow: false, detail: 'near' });

    // front = the wall with the main doorway
    const main = doors.filter(q => { const mx = (q.min.x + q.max.x) / 2, mz = (q.min.z + q.max.z) / 2; return mx > R.x0 - 0.7 && mx < R.x1 + 0.7 && mz > R.z0 - 0.7 && mz < R.z1 + 0.7; })[0];
    let front = 'zmax';
    if (main) { const mx = (main.min.x + main.max.x) / 2, mz = (main.min.z + main.max.z) / 2; const ds = { xmin: Math.abs(mx - R.x0), xmax: Math.abs(mx - R.x1), zmin: Math.abs(mz - R.z0), zmax: Math.abs(mz - R.z1) }; front = Object.keys(ds).sort((p, q) => ds[p] - ds[q])[0]; }
    const BACK = { zmax: 'zmin', zmin: 'zmax', xmax: 'xmin', xmin: 'xmax' }[front];
    const LEFT = front[0] === 'z' ? 'xmin' : 'zmin', RIGHT = front[0] === 'z' ? 'xmax' : 'zmax';
    const len = (s) => (s[0] === 'z' ? w : d), depth = (s) => (s[0] === 'z' ? d : w);
    // a piece standing against a wall: (u along the wall, v away from it) -> world
    const frame = (side, t) => {
      const along = side[0] === 'z'; const sign = side.endsWith('min') ? 1 : -1; const wall = side === 'zmin' ? R.z0 : side === 'zmax' ? R.z1 : side === 'xmin' ? R.x0 : R.x1;
      const at = (u, v) => (along ? [R.x0 + t + u, wall + sign * v] : [wall + sign * v, R.z0 + t + u]);
      const put = (u, yy, v, bw, bh, bd, mat) => { const [x, z] = at(u, v); b(x, yy, z, along ? bw : bd, bh, along ? bd : bw, mat); };
      put.at = at; put.along = along; return put;
    };
    // find a free spot along a wall
    const against = (side, pw, pd, ph, pref = 0.5, solid = true) => {
      const L2 = len(side); if (pw > L2 - 0.1 || pd > depth(side) - 0.5) return null;
      for (const f of [pref, 0.5, 0.2, 0.8, 0.35, 0.65, 0.05, 0.95]) {
        const t = pw / 2 + 0.04 + f * Math.max(0, L2 - pw - 0.08); const put = frame(side, t);
        const [ax, az] = put.at(-pw / 2, 0.03), [bx, bz] = put.at(pw / 2, pd + 0.03);
        const r = { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
        if (!free(r)) continue;
        taken.push(r); if (solid) W.addBox(r.x0, y, r.z0, r.x1, y + ph, r.z1, { cover: true, thin: true, mk: 'wood' });
        return put;
      }
      return null;
    };
    const spot = (x, z, pw, pd, ph, solid = true) => {
      const r = { x0: x - pw / 2, x1: x + pw / 2, z0: z - pd / 2, z1: z + pd / 2 };
      if (r.x0 < R.x0 || r.x1 > R.x1 || r.z0 < R.z0 || r.z1 > R.z1 || !free(r)) return false;
      taken.push(r); if (solid) W.addBox(r.x0, y, r.z0, r.x1, y + ph, r.z1, { cover: true, thin: true, mk: 'wood' }); return true;
    };
    const lamp = (x, z) => { const h = ceilY - y; b(x, h - 0.16, z, 0.03, 0.32, 0.03, DARK); b(x, h - 0.36, z, 0.34, 0.1, 0.34, 'emissive|#ffdca0|1.5'); };

    // ---- pieces ----
    const sofa = (side, col, pref) => { const p = against(side, 2.0, 0.9, 0.8, pref); if (!p) return; const m = CL(col);
      p(0, 0.2, 0.47, 1.96, 0.26, 0.82, m); p(0, 0.6, 0.14, 1.96, 0.56, 0.24, m); for (const u of [-0.9, 0.9]) p(u, 0.42, 0.47, 0.18, 0.34, 0.84, m);
      for (const u of [-0.4, 0.4]) p(u, 0.4, 0.55, 0.76, 0.14, 0.62, m); p(-0.62, 0.6, 0.32, 0.4, 0.34, 0.14, CL('#c9a44a')); };
    const tv = (side, pref) => { const p = against(side, 1.6, 0.46, 0.5, pref); if (!p) return; p(0, 0.24, 0.23, 1.56, 0.46, 0.44, WOOD); p(0, 0.52, 0.2, 0.3, 0.1, 0.12, DARK);
      p(0, 0.93, 0.18, 1.24, 0.72, 0.05, DARK); p(0, 0.93, 0.21, 1.16, 0.64, 0.01, 'emissive|#16283a|0.55'); };
    const chair = (x, z, dx, dz, m = WOOD, k = 1) => { b(x, 0.45 * k, z, 0.42 * k, 0.06, 0.42 * k, m); for (const [ix, iz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b(x + ix * 0.17 * k, 0.22 * k, z + iz * 0.17 * k, 0.05, 0.43 * k, 0.05, m);
      b(x - dx * 0.19 * k, 0.72 * k, z - dz * 0.19 * k, dx ? 0.05 : 0.4 * k, 0.5 * k, dz ? 0.05 : 0.4 * k, m); };
    const table = (x, z, tw, td, th, top = WOOD) => { b(x, th, z, tw, 0.06, td, top); for (const ix of [-1, 1]) for (const iz of [-1, 1]) b(x + ix * (tw / 2 - 0.07), th / 2, z + iz * (td / 2 - 0.07), 0.07, th, 0.07, WOOD); };
    const dining = (x, z) => { if (!spot(x, z, 1.5, 0.9, 0.8)) return; table(x, z, 1.4, 0.85, 0.75); for (const u of [-0.38, 0.38]) { chair(x + u, z - 0.62, 0, 1); chair(x + u, z + 0.62, 0, -1); }
      b(x, 0.84, z, 0.34, 0.1, 0.34, C('#b7b0a0', 0.4)); b(x + 0.4, 0.86, z + 0.1, 0.09, 0.15, 0.09, C('#7fb0c4', 0.2)); };
    const bed = (side, pref) => { const p = against(side, 1.6, 2.1, 0.55, pref); if (!p) return; p(0, 0.18, 1.05, 1.56, 0.26, 2.05, WOOD); p(0, 0.4, 1.05, 1.48, 0.2, 1.96, CL('#e8e3d6')); p(0, 0.52, 1.38, 1.52, 0.08, 1.36, CL(rng.pick(['#3f5d84', '#7d3b3b', '#4d6b4a'])));
      p(-0.35, 0.56, 0.36, 0.55, 0.14, 0.36, WHITE); p(0.35, 0.56, 0.36, 0.55, 0.14, 0.36, WHITE); p(0, 0.62, 0.05, 1.6, 0.8, 0.08, WOOD); };
    const wardrobe = (side, pref) => { const p = against(side, 1.4, 0.6, 2.05, pref); if (!p) return; p(0, 1.02, 0.3, 1.36, 2.04, 0.56, WOOD); p(0, 1.02, 0.585, 0.015, 1.9, 0.01, DARK); for (const u of [-0.08, 0.08]) p(u, 1.05, 0.6, 0.03, 0.18, 0.03, GOLD); };
    const kitchen = (side, pref) => { const p = against(side, 3.0, 0.66, 0.92, pref); if (!p) return; p(-0.38, 0.43, 0.32, 2.2, 0.86, 0.6, C('#d8d2c4')); p(-0.38, 0.89, 0.32, 2.24, 0.06, 0.64, C('#3b3a39', 0.3, 0.2));
      for (const u of [-1.2, -0.65, -0.1, 0.45]) p(u, 0.62, 0.63, 0.14, 0.03, 0.03, DARK); p(-0.8, 0.925, 0.32, 0.5, 0.012, 0.38, DARK); p(-0.8, 1.05, 0.1, 0.04, 0.24, 0.04, C('#b9bec2', 0.2, 0.9));
      p(-0.38, 1.9, 0.18, 2.2, 0.62, 0.34, C('#c9bda6')); p(0.05, 0.98, 0.3, 0.24, 0.14, 0.24, C('#9a9ea1', 0.3, 0.8));
      p(1.15, 0.9, 0.33, 0.66, 1.8, 0.64, C('#dfe3e6', 0.25, 0.4)); p(0.9, 1.1, 0.665, 0.03, 0.5, 0.03, DARK); p(1.15, 1.18, 0.66, 0.66, 0.012, 0.01, DARK); };
    const shelf = (side, pref, goods = true) => { const p = against(side, 1.5, 0.4, 1.95, pref); if (!p) return; for (const u of [-0.72, 0.72]) p(u, 0.98, 0.2, 0.05, 1.94, 0.38, WOOD); p(0, 0.98, 0.02, 1.48, 1.94, 0.02, WOOD);
      for (const sy of [0.1, 0.55, 1.0, 1.45, 1.9]) { p(0, sy, 0.2, 1.42, 0.04, 0.36, WOOD); if (!goods || sy > 1.8) continue; let u = -0.64; while (u < 0.6) { const gw = rng.range(0.09, 0.2), gh = rng.range(0.14, 0.34); p(u + gw / 2, sy + 0.02 + gh / 2, 0.2 + rng.range(-0.03, 0.05), gw - 0.02, gh, rng.range(0.14, 0.24), rng.pick(GOODS)); u += gw; } } };
    const counter = (x, z, alongX) => { const sw = alongX ? 2.0 : 0.66, sd = alongX ? 0.66 : 2.0; if (!spot(x, z, sw, sd, 1.02)) return false; b(x, 0.48, z, sw - 0.06, 0.96, sd - 0.06, WOOD); b(x, 0.99, z, sw, 0.06, sd, C('#2f2d2b', 0.3, 0.3));
      b(x + (alongX ? 0.55 : 0), 1.14, z + (alongX ? 0 : 0.55), 0.36, 0.24, 0.3, DARK); b(x + (alongX ? 0.55 : 0), 1.3, z + (alongX ? 0 : 0.55), 0.26, 0.09, 0.05, 'emissive|#3f8f6a|0.7');
      for (const u of [-0.6, -0.3]) b(x + (alongX ? u : 0), 1.12, z + (alongX ? 0 : u), 0.2, 0.2, 0.2, rng.pick(GOODS)); return true; };
    const picture = (side, f, col) => { const L2 = len(side); const t = 0.6 + f * Math.max(0, L2 - 1.2); const p = frame(side, t); const [x, z] = p.at(0, 0.06); if (wallHit({ x0: x - 0.02, x1: x + 0.02, z0: z - 0.02, z1: z + 0.02 }) || zones.some(q => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1)) return;
      p(0, 1.68, 0.03, 0.74, 0.54, 0.04, WOOD); p(0, 1.68, 0.055, 0.62, 0.42, 0.012, C(col)); p(-0.08, 1.62, 0.064, 0.3, 0.16, 0.006, C('#d8cfa8')); };
    const rug = (x, z, rw, rd, c1, c2) => { b(x, 0.012, z, rw, 0.012, rd, CL(c1)); b(x, 0.02, z, rw * 0.72, 0.01, rd * 0.72, CL(c2)); b(x, 0.027, z, rw * 0.42, 0.008, rd * 0.42, CL(c1)); };
    const sacks = (side, pref) => { const p = against(side, 1.3, 0.9, 0.55, pref); if (!p) return; for (let k = 0; k < 7; k++) { const row = k < 4 ? 0 : k < 6 ? 1 : 2; p(rng.range(-0.3, 0.3), 0.08 + row * 0.16, 0.25 + rng.range(0, 0.4), 0.62, 0.16, 0.38, CL(rng.pick(['#b8b09c', '#a99f8a', '#c4bda9']))); } };
    const crates = (side, pref) => { const p = against(side, 1.2, 0.6, 0.9, pref); if (!p) return; for (const [u, yy] of [[-0.3, 0.2], [0.3, 0.2], [0, 0.6]]) { p(u, yy, 0.3, 0.52, 0.38, 0.46, WOOD); p(u, yy + 0.21, 0.3, 0.44, 0.04, 0.38, rng.pick(GOODS)); } };
    const debris = (n) => { for (let k = 0; k < n; k++) { const x = rng.range(R.x0 + 0.3, R.x1 - 0.3), z = rng.range(R.z0 + 0.3, R.z1 - 0.3); if (zones.some(q => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1)) continue;
      const s = rng.range(0.08, 0.42); const g = new THREE.BoxGeometry(s * rng.range(0.7, 1.8), s * rng.range(0.25, 0.7), s); g.rotateY(rng.range(0, 3)); g.rotateZ(rng.range(-0.3, 0.3)); g.translate(x, y + s * 0.18, z);
      W.mesh(g, rng.pick(['concrete|#8a847a|4', 'concrete|#6c675f|4', C('#9c6a4c', 0.95), 'wood']), { shadow: false, detail: 'in' }); } };

    // ---- rooms by kind ----
    if (style === 'home') {
      kitchen(BACK, 0.05); sofa(LEFT, rng.pick(['#5a6b7a', '#7a4a3c', '#4f5d45', '#8a7a66']), 0.45); tv(RIGHT, 0.45);
      rug(cx - (front[0] === 'z' ? w * 0.18 : 0), cz - (front[0] === 'z' ? 0 : d * 0.18), 1.9, 1.5, '#7e3f35', '#d3b98a');
      dining(cx + (front[0] === 'z' ? w * 0.14 : 0), cz + (front[0] === 'z' ? -d * 0.04 : d * 0.14));
      bed(BACK, 0.98); wardrobe(RIGHT, 0.02); shelf(LEFT, 0.02, true);
      picture(LEFT, 0.55, '#3d6d8f'); picture(RIGHT, 0.6, '#5f8a52'); picture(BACK, 0.5, '#a2603a');
    } else if (style === 'arabHome') {
      const divan = (side, pref) => { const p = against(side, 2.4, 0.8, 0.45, pref); if (!p) return; p(0, 0.13, 0.4, 2.36, 0.24, 0.76, CL('#7d2b2b')); for (const u of [-0.78, 0, 0.78]) { p(u, 0.46, 0.14, 0.72, 0.42, 0.2, CL('#a9843c')); p(u, 0.26, 0.45, 0.02, 0.03, 0.68, CL('#d8c08a')); } };
      divan(LEFT, 0.5); divan(BACK, 0.2); tv(RIGHT, 0.5); kitchen(BACK, 0.95); wardrobe(RIGHT, 0.02);
      rug(cx, cz, Math.min(3.2, w - 2), Math.min(2.4, d - 2), '#7a1f24', '#c79a54');
      if (spot(cx, cz, 1.0, 0.7, 0.42)) { table(cx, cz, 0.95, 0.65, 0.38); b(cx, 0.45, cz, 0.55, 0.03, 0.4, GOLD); b(cx - 0.1, 0.54, cz, 0.16, 0.18, 0.12, GOLD); for (const u of [0.08, 0.2]) b(cx + u, 0.5, cz + 0.08, 0.06, 0.08, 0.06, WHITE); }
      sacks(LEFT, 0.02); picture(LEFT, 0.5, '#2f5a46'); picture(BACK, 0.55, '#8b6a2f');
    } else if (style === 'shop') {
      const n = Math.max(1, Math.floor(w / 4.6));
      for (let i = 0; i < 6; i++) shelf(BACK, i / 5, true);
      for (let i = 0; i < n; i++) { const x = R.x0 + (w / n) * (i + 0.5); counter(x - 0.5, cz + (front === 'zmax' ? -0.2 : 0.2), true); }
      shelf(LEFT, 0.25); shelf(LEFT, 0.75); shelf(RIGHT, 0.3); crates(RIGHT, 0.8); sacks(RIGHT, 0.05);
      picture(LEFT, 0.5, '#b5432f');
    } else if (style === 'site') {
      sacks(BACK, 0.1); sacks(LEFT, 0.7); crates(RIGHT, 0.3);
      const p = against(BACK, 1.6, 0.9, 0.9, 0.85); if (p) for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) p(-0.6 + i * 0.4 + (j % 2) * 0.05, 0.11 + j * 0.21, 0.45, 0.38, 0.19, 0.8, C('#a65c3c', 0.95));
      const q = against(RIGHT, 2.6, 0.5, 0.3, 0.7); if (q) for (let j = 0; j < 5; j++) q(rng.range(-0.1, 0.1), 0.04 + j * 0.055, 0.25 + rng.range(-0.05, 0.05), 2.4, 0.045, 0.22, WOOD);
      debris(18);
    } else if (style === 'wreck') {
      debris(Math.min(60, Math.round(w * d * 0.8)));
      const p = against(LEFT, 1.6, 0.8, 0.5, 0.5); if (p) { p(0, 0.2, 0.4, 1.4, 0.08, 0.75, WOOD); p(-0.55, 0.42, 0.4, 0.07, 0.4, 0.07, WOOD); p(0.4, 0.1, 0.5, 0.5, 0.18, 0.3, CL('#5a4a44')); }
      shelf(BACK, 0.2, false); picture(RIGHT, 0.4, '#5d5348');
    } else if (style === 'synagogue') {
      const k = against(BACK, 2.2, 0.7, 2.5, 0.5); if (k) { k(0, 0.1, 0.35, 2.2, 0.2, 0.68, C('#d9cfb8')); k(0, 1.3, 0.22, 1.7, 2.2, 0.42, WOOD); k(0, 1.25, 0.445, 1.3, 1.85, 0.03, CL('#5e1726'));
        k(0, 2.02, 0.465, 1.34, 0.14, 0.02, GOLD); k(0, 0.42, 0.465, 1.34, 0.06, 0.02, GOLD); k(0, 1.35, 0.465, 0.34, 0.34, 0.01, GOLD); k(0, 2.5, 0.22, 1.9, 0.14, 0.46, WOOD); k(0, 2.72, 0.5, 0.14, 0.14, 0.14, 'emissive|#ff9a3c|2.2'); }
      if (spot(cx, cz, 1.7, 1.5, 0.22)) { b(cx, 0.1, cz, 1.7, 0.2, 1.5, WOOD); b(cx, 0.7, cz, 0.7, 1.0, 0.5, WOOD); b(cx, 1.23, cz, 0.82, 0.05, 0.6, CL('#1f3566')); }
      const toBack = { zmin: [0, -1], zmax: [0, 1], xmin: [-1, 0], xmax: [1, 0] }[BACK];
      const ax = toBack[0], az = toBack[1];
      for (const row of [-0.1, 0.16, 0.34]) for (const s of [-1, 1]) {
        const x = cx + (ax ? -ax * row * w : s * w * 0.29), z = cz + (az ? -az * row * d : s * d * 0.29);
        const bw = ax ? 0.5 : 1.9, bd = ax ? 1.9 : 0.5; if (!spot(x, z, bw, bd, 0.55)) continue;
        b(x, 0.45, z, bw, 0.07, bd, WOOD); b(x - ax * 0.24, 0.78, z - az * 0.24, ax ? 0.06 : 1.9, 0.56, az ? 0.06 : 1.9, WOOD);
        for (const e of [-0.85, 0.85]) b(x + (ax ? 0 : e), 0.22, z + (ax ? e : 0), 0.08, 0.44, 0.08, WOOD);
      }
      shelf(LEFT, 0.05, true); shelf(RIGHT, 0.05, true); lamp(cx - w * 0.25, cz); lamp(cx + w * 0.25, cz);
    } else if (style === 'kinder') {
      rug(cx - w * 0.22, cz, 2.6, 2.2, '#3f7fb5', '#e0b84a');
      for (const [fx, fz] of [[0.18, -0.2], [0.34, 0.18], [0.02, 0.2]]) { const x = cx + w * fx, z = cz + d * fz; if (!spot(x, z, 1.0, 0.8, 0.55)) continue; const m = rng.pick(GOODS);
        table(x, z, 0.95, 0.65, 0.5, m); for (const u of [-0.25, 0.25]) { chair(x + u, z - 0.48, 0, 1, rng.pick(GOODS), 0.62); chair(x + u, z + 0.48, 0, -1, rng.pick(GOODS), 0.62); } }
      for (let i = 0; i < 16; i++) { const s = rng.range(0.09, 0.18); b(cx - w * 0.22 + rng.range(-1, 1), s / 2 + 0.02, cz + rng.range(-0.8, 0.8), s, s, s, rng.pick(GOODS)); }
      shelf(BACK, 0.2); shelf(BACK, 0.8); shelf(LEFT, 0.5); crates(RIGHT, 0.5);
      for (let i = 0; i < 5; i++) picture(BACK, i / 4, rng.pick(['#d0533f', '#3f7fb5', '#d9b23a', '#4a9a55']));
      lamp(cx - w * 0.22, cz); lamp(cx + w * 0.22, cz);
    } else if (style === 'hall') {
      const s = against(BACK, Math.max(2, len(BACK) - 4), 1.6, 0.35, 0.5); if (s) { s(0, 0.17, 0.8, Math.max(2, len(BACK) - 4), 0.34, 1.58, WOOD); s(0, 0.9, 0.55, 0.6, 1.1, 0.4, WOOD); s(0, 2.0, 0.04, 2.6, 0.9, 0.04, C('#1f3f6b')); }
      const toBack = { zmin: [0, -1], zmax: [0, 1], xmin: [-1, 0], xmax: [1, 0] }[BACK]; const ax = toBack[0], az = toBack[1];
      for (const row of [-0.02, 0.14, 0.3]) for (let k = -4; k <= 4; k++) {
        if (k === 0) continue;
        const x = cx + (ax ? -ax * row * w : k * 0.62), z = cz + (az ? -az * row * d : k * 0.62); if (!spot(x, z, 0.5, 0.5, 0.9, false)) continue;
        chair(x, z, ax, az, C('#e4e1d8', 0.4));
      }
      for (const f of [0.1, 0.9]) { const t = against(LEFT, 1.6, 0.7, 0.8, f); if (t) { t(0, 0.74, 0.36, 1.55, 0.05, 0.68, WOOD); for (const u of [-0.7, 0.7]) t(u, 0.36, 0.36, 0.07, 0.72, 0.6, DARK); t(-0.3, 0.86, 0.36, 0.14, 0.2, 0.14, C('#c3ccd1', 0.2, 0.7)); t(0.2, 0.8, 0.3, 0.4, 0.05, 0.3, WHITE); } }
      picture(RIGHT, 0.3, '#3d6d8f'); picture(RIGHT, 0.7, '#a2603a'); lamp(cx - w * 0.28, cz); lamp(cx + w * 0.28, cz);
    }
    if (style !== 'wreck' && style !== 'synagogue' && style !== 'kinder' && style !== 'hall') { lamp(cx, cz); if (w > 8) { lamp(cx - w * 0.3, cz); lamp(cx + w * 0.3, cz); } }
  }
}
