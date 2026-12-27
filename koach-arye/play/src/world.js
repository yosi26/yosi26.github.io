// World: static geometry builder, collision (AABB grid + heightfield), raycasts, navigation grid
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { clamp } from './util.js';
import { surface, leafMat, leafCards } from './gfxplus.js';
import { geoPreset } from './settings.js';


// ---- grime / wear shader: dirt near the ground, rain streaks, large soft stains (world-space, no extra textures) ----
const GRIME_FN = `
float gH(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(gH(i), gH(i + vec2(1., 0.)), f.x), mix(gH(i + vec2(0., 1.)), gH(i + vec2(1., 1.)), f.x), f.y); }
`;
const GRIME_FRAG = `
{
  float gY = vKW.y - kaG.y; float gv = 1.0 - smoothstep(0.35, 0.8, abs(vKN.y));          // 1 on walls, 0 on roofs / floors
  float gx = vKW.x * abs(vKN.z) + vKW.z * abs(vKN.x);          // coordinate running along the wall
  float gb = gN(vec2(gx * 2.6, 3.7));
  float gDirt = (1.0 - smoothstep(0.05, 0.9 + gb * 1.1, gY)) * gv;              // dirt band at the base
  float gSplash = (1.0 - smoothstep(0.0, 0.35 + gb * 0.5, gY)) * gv;           // dark splash right at the ground
  float gS1 = gN(vec2(gx * 5.5, gY * 0.16 + gx * 0.03));                        // long vertical rain streaks
  float gLen = gN(vec2(gx * 1.7 + 9.0, 5.0));
  float gStreak = smoothstep(0.64, 0.92, gS1) * smoothstep(0.3, 0.75, gLen) * gv * (0.45 + 0.55 * smoothstep(1.0, 6.0, gY));
  float gBl = gN(vKW.xz * 0.21 + gY * 0.27) * 0.58 + gN(vKW.xz * 0.83 + gY * 1.05 + 4.0) * 0.42;
  vec3 gc = diffuseColor.rgb;
  gc *= mix( 0.93 + gBl * 0.12, 0.84 + gBl * 0.30, gv );                                                        // broad stains
  gc = mix(gc, gc * vec3(0.50, 0.45, 0.39), gDirt * 0.78);                         // earthy dirt
  gc *= 1.0 - gSplash * 0.30;
  gc = mix(gc, gc * vec3(0.66, 0.64, 0.62), gStreak * 0.7);                        // rain streaks
  diffuseColor.rgb = gc;
}
`;
// painted windows: the dark cool pixels of a facade are glass, they reflect the sky and catch the sun
const WINDOW_FRAG = `
float kaGlass = 0.0;
{ vec3 wc = diffuseColor.rgb; float wl = dot( wc, vec3( 0.33 ) ); kaGlass = ( 1.0 - smoothstep( 0.05, 0.13, wl ) ) * smoothstep( -0.004, 0.006, wc.b - wc.r ) * ( 1.0 - smoothstep( 0.35, 0.8, abs( vKN.y ) ) ); }
`;
const GLASS_FRAG = `
if ( kaGlass > 0.01 ) {
  vec3 wv = normalize( vKW - cameraPosition ), wn = normalize( vKN ); vec3 wr = reflect( wv, wn ); float fr = 0.12 + 0.75 * pow( 1.0 - abs( dot( wv, wn ) ), 3.0 );
  float pane = kaD1.b * 0.0 + gN( floor( vKW.xz * 0.9 + vKW.y * 0.31 ) * 3.1 ); vec3 sky = vec3( 0.55, 0.68, 0.86 );
  #ifdef USE_FOG
    sky = mix( fogColor, sky, clamp( wr.y * 1.6 + 0.15, 0.0, 1.0 ) * step( 0.12, dot( fogColor, vec3( 0.33 ) ) ) ); sky += kaGlow * pow( max( dot( wr, kaSun ), 0.0 ), 60.0 ) * 3.0;
  #endif
  sky *= 0.75 + 0.5 * pane;
  outgoingLight = mix( outgoingLight, sky, kaGlass * fr );
}
`;
function addGrime(m, facade = false) {
  m.userData.grime = true;
  // vGW.y = height above the ground at this spot, so that hillside houses get their dirt at the foot as well
  return surface(m, { key: facade ? 'facade' : 'grime', extra: (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GRIME_FN)
      .replace('#include <roughnessmap_fragment>', (facade ? WINDOW_FRAG : '') + '\n#include <roughnessmap_fragment>' + (facade ? '\nroughnessFactor = mix( roughnessFactor, 0.08, kaGlass );' : '') + '\n' + GRIME_FRAG);
    if (facade) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', GLASS_FRAG + '\n#include <opaque_fragment>');
  } });
}

// indoor floor: 50 cm ceramic tiles with grout (uvS 2 -> 4x4 tiles per texture)
function floorTiles(base) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  x.fillStyle = base; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${rnd() * 0.09})` : `rgba(0,0,0,${rnd() * 0.09})`; x.fillRect(i * 128, j * 128, 128, 128); }
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '60,50,40'},${rnd() * 0.16})`; x.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 3, 1 + rnd() * 3); }
  x.strokeStyle = 'rgba(70,62,52,0.55)'; x.lineWidth = 3; for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 128, 0); x.lineTo(i * 128, 512); x.moveTo(0, i * 128); x.lineTo(512, i * 128); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------------- materials ----------------
const matCache = new Map();
export function getMat(key) {
  if (matCache.has(key)) return matCache.get(key);
  const [type, ...args] = key.split('|');
  let m;
  const std = (t, o = {}) => new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.92, metalness: 0, ...o });
  switch (type) {
    case 'plaster': m = addGrime(std(TX.plaster(args[0] || '#d8c3a0', +(args[1] || 1)))); break;
    case 'concrete': m = addGrime(std(TX.concrete(args[0] || '#9a948a', +(args[1] || 2)))); break;
    case 'paving': m = surface(std(TX.paving(args[0] || '#b5ada0', +(args[1] || 9)), { roughness: 0.94 })); break;
    case 'stone': m = addGrime(std(TX.stoneBlocks(args[0] || '#d9ccb0', +(args[1] || 3)))); break;
    case 'asphalt': m = surface(std(TX.asphalt(4), { roughness: 0.95 })); break;
    case 'ground': m = std(TX.ground(args[0] || '#b59a72', +(args[1] || 5), args[2] !== '0'), { roughness: 1 }); surface(m); break;
    case 'rock': m = surface(std(TX.rock(args[0] || '#a88d6a', 6), { roughness: 1 })); break;
    case 'tiles': m = surface(std(TX.roofTiles(7), { roughness: 0.8 })); break;
    case 'fields': m = std(TX.fields(21), { roughness: 1 }); break;
    case 'greenhouse': m = new THREE.MeshStandardMaterial({ color: 0xe8ece6, roughness: 0.35, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false }); break;
    case 'metal': m = std(TX.metal(args[0] || '#6f7270', 8, +(args[1] ?? 0.4)), { roughness: 0.55, metalness: 0.6 }); break;
    case 'wood': m = std(TX.wood(9), { roughness: 0.85 }); break;
    case 'floortile': m = new THREE.MeshStandardMaterial({ map: floorTiles(args[0] || '#c4b59b'), roughness: 0.55, metalness: 0.02 }); break;
    case 'facade': { const t = TX.facade(args[0], +args[1], args[2], args[3] === '1');
      m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, emissiveMap: t.emissiveMap, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0, roughness: 0.9 });
      m.userData.facade = true; addGrime(m, true); break; }
    case 'hesco': m = surface(std(TX.hesco(), { roughness: 0.9 })); break;
    case 'frond': m = new THREE.MeshStandardMaterial({ map: TX.frond().map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }); break;
    case 'bark': m = std(TX.ground(args[0] || '#7a6448', 31), { roughness: 1 }); break;
    case 'cloth': m = new THREE.MeshStandardMaterial({ color: new THREE.Color(args[0]), roughness: 0.95, side: THREE.DoubleSide }); break;
    case 'color': m = new THREE.MeshStandardMaterial({ color: new THREE.Color(args[0]), roughness: +(args[1] ?? 0.8), metalness: +(args[2] ?? 0) }); break;
    case 'paint': m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: +(args[0] ?? 0.8), metalness: +(args[1] ?? 0), side: args[2] === '2' ? THREE.DoubleSide : THREE.FrontSide }); break;
    case 'tinted': if (args[0] === 'leaves' || args[0] === 'needles') { m = leafMat(args[0]); break; }
      m = addGrime(std(args[0] === 'stone' ? TX.stoneBlocks('#ffffff', 63) : TX.plaster('#ffffff', 2), { vertexColors: true })); break;
    case 'emissive': m = new THREE.MeshStandardMaterial({ color: new THREE.Color(args[0]), emissive: new THREE.Color(args[0]), emissiveIntensity: +(args[1] || 2), roughness: 0.5 }); break;
    case 'glass': m = new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.1, metalness: 0.9 }); break;
    case 'dark': m = new THREE.MeshStandardMaterial({ color: 0x0b0a09, roughness: 1 }); break;
    case 'wire': m = new THREE.MeshBasicMaterial({ color: 0x141414 }); break;
    default: m = new THREE.MeshStandardMaterial({ color: 0xff00ff });
  }
  matCache.set(key, m); return m;
}
export function clearMatCache() { for (const m of matCache.values()) m.dispose(); matCache.clear(); }

// box geometry with world-space UVs (texture repeats every uvS meters)
function worldBox(cx, cy, cz, w, h, d, uvS = 2, uvMode = 'world') {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(cx, cy, cz);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    let u, v;
    if (uvMode === 'facade') { // v from building base
      const by = cy - h / 2;
      if (nx > 0.5) { u = z; v = y - by; } else if (ny > 0.5) { u = x; v = z; } else { u = x; v = y - by; }
    } else {
      if (nx > 0.5) { u = z; v = y; } else if (ny > 0.5) { u = x; v = z; } else { u = x; v = y; }
    }
    uv.setXY(i, u / uvS, v / uvS);
  }
  return g;
}

// ---------------- World ----------------
export class World {
  constructor(scene, bounds = { minX: -150, maxX: 150, minZ: -150, maxZ: 150 }) {
    this.scene = scene; this.bounds = bounds;
    this.root = new THREE.Group(); scene.add(this.root);
    this.boxes = []; this.cell = 6; this.grid = new Map(); this.stamp = 0;
    this.pending = new Map(); // chunkKey|mat -> geometries
    this.heightFn = () => 0;
    this.lampPoints = []; this.smokeSources = []; this.dynamic = [];
    this.coverPoints = [];
    this.chunk = 70;
    this.dyn = []; // dynamic AABBs (vehicles) updated each frame
  }
  setHeight(fn) { this.heightFn = fn; }
  h(x, z) { return this.heightFn(x, z); }

  // ---- collision boxes ----
  addBox(minX, minY, minZ, maxX, maxY, maxZ, props = {}) {
    const b = { minX, minY, minZ, maxX, maxY, maxZ, id: this.boxes.length, stamp: 0, solid: true, ...props };
    this.boxes.push(b); this.insert(b); return b;
  }
  insert(b) {
    const c = this.cell;
    const x0 = Math.floor(b.minX / c), x1 = Math.floor(b.maxX / c), z0 = Math.floor(b.minZ / c), z1 = Math.floor(b.maxZ / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x * 73856093 ^ z * 19349663; let a = this.grid.get(k); if (!a) { a = []; this.grid.set(k, a); } a.push(b); }
  }
  removeBox(b) {
    b.solid = false; b.removed = true;
  }
  query(minX, minZ, maxX, maxZ, out = []) {
    out.length = 0; const c = this.cell; this.stamp++;
    const x0 = Math.floor(minX / c), x1 = Math.floor(maxX / c), z0 = Math.floor(minZ / c), z1 = Math.floor(maxZ / c);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      const a = this.grid.get(x * 73856093 ^ z * 19349663); if (!a) continue;
      for (const b of a) { if (b.stamp === this.stamp || !b.solid) continue; b.stamp = this.stamp; out.push(b); }
    }
    for (const b of this.dyn) if (b.solid && b.maxX > minX && b.minX < maxX && b.maxZ > minZ && b.minZ < maxZ) out.push(b);
    return out;
  }

  // ---- geometry builder ----
  addGeo(geo, matKey, { shadow = true, receive = true, chunkX = null, chunkZ = null, detail = '' } = {}) {
    geo.computeBoundingBox(); const bb = geo.boundingBox;
    const cx = chunkX ?? (bb.min.x + bb.max.x) / 2, cz = chunkZ ?? (bb.min.z + bb.max.z) / 2;
    // detail: '' always drawn, 'in' furniture (only close up), 'near' window frames (mid range); in small blocks so they can be switched off
    const size = detail ? 24 : this.chunk;
    const key = detail + ':' + Math.floor(cx / size) + ',' + Math.floor(cz / size) + '|' + (shadow ? 1 : 0) + '|' + matKey;
    let arr = this.pending.get(key); if (!arr) { arr = []; this.pending.set(key, arr); }
    if (!geo.attributes.uv) { const n = geo.attributes.position.count; geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); }
    if (geo.index) geo = geo.toNonIndexed();
    // keep only common attributes for merging
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    arr.push(geo); void receive;
  }
  // visual + collider box
  box(cx, cy, cz, w, h, d, matKey, opt = {}) {
    const g = worldBox(cx, cy, cz, w, h, d, opt.uv || 2, opt.uvMode);
    this.addGeo(g, matKey, opt);
    if (opt.collide !== false) return this.addBox(cx - w / 2, cy - h / 2, cz - d / 2, cx + w / 2, cy + h / 2, cz + d / 2, { mk: String(matKey).split('|')[0], ...(opt.props || {}) });
    return null;
  }
  // a bush, a treetop, a cypress: the solid shape becomes the dark inside, leaves grow all over it
  foliage(geo, matKey, opt = {}, size = 0.8, kind = 'leaves') {
    const lite = geoPreset() === 'mobile' || geoPreset() === 'low'; const hex = matKey.split('|')[1]; const cards = leafCards(geo, lite ? 1.5 : 2.1, size * (lite ? 1.25 : 1), kind === 'needles');
    geo.computeBoundingBox(); const c = geo.boundingBox.getCenter(new THREE.Vector3()); geo.translate(-c.x, -c.y, -c.z); geo.scale(0.68, 0.76, 0.68); geo.translate(c.x, c.y, c.z);
    this.addGeo(geo, 'color|#' + new THREE.Color(hex).multiplyScalar(0.36).getHexString() + '|0.95', opt); this.addGeo(cards, `tint|${kind}|#${new THREE.Color(hex).multiplyScalar(1.4).getHexString()}`, lite ? { ...opt, shadow: false } : opt); // on phones the solid inside throws the shadow
  }
  mesh(geo, matKey, opt = {}) { this.addGeo(geo, matKey, opt); }

  finalize() {
    // flat paints differ only by colour: bake it into the vertices and draw each block of them in one call
    const paints = new Map();
    for (const [key, geos] of [...this.pending]) {
      const [cell, sh, type, a, b, m] = key.split('|');
      let k, hex;
      if (type === 'color' || type === 'cloth') {            // three finishes are enough: matte, satin, metal
        const rough = type === 'cloth' ? 0.95 : +(b ?? 0.8), metal = type === 'cloth' ? 0 : +(m ?? 0);
        hex = a; k = `${cell}|${sh}|paint|${metal >= 0.4 ? '0.3|0.75' : rough < 0.6 ? '0.45|0.1' : '0.9|0'}|${type === 'cloth' ? 2 : 0}`;
      } else if (type === 'tint') { hex = b; k = `${cell}|${sh}|tinted|${a}`; } else continue;
      const c = new THREE.Color(hex);
      let list = paints.get(k); if (!list) paints.set(k, list = []);
      for (const g of geos) { const n = g.attributes.position.count, col = new Float32Array(n * 3); for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); list.push(g); }
      this.pending.delete(key);
    }
    for (const [k, list] of paints) this.pending.set(k, list);
    this.detail = [];
    for (const [key, geos] of this.pending) {
      const [cell, sh, ...mk] = key.split('|'); const detail = cell.split(':')[0];
      const matKey = mk.join('|');
      let merged;
      try { merged = mergeGeometries(geos, false); } catch (e) { console.warn('merge fail', matKey, e); continue; }
      if (!merged) { console.warn('merge null', matKey); continue; }
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, getMat(matKey));
      mesh.castShadow = sh === '1'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      if (detail) this.detail.push({ mesh, c: merged.boundingSphere.center, r: merged.boundingSphere.radius, far: detail === 'in' ? 24 : 55 });
      this.root.add(mesh);
      for (const g of geos) g.dispose();
    }
    this.pending.clear();
  }

  // draw furniture and window frames only around the camera
  cull(x, z) { for (const d of this.detail || []) d.mesh.visible = Math.hypot(d.c.x - x, d.c.z - z) - d.r < d.far; }

  dispose() {
    this.root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.scene.remove(this.root);
  }

  // ---- support / movement ----
  support(x, z, yMax, r = 0.2) {
    let g = this.h(x, z);
    const arr = this.query(x - r, z - r, x + r, z + r, this._q || (this._q = []));
    for (const b of arr) {
      if (b.noStand) continue;
      if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ && b.maxY <= yMax && b.maxY > g) g = b.maxY;
    }
    return g;
  }
  // feet position pos (Vector3), resolve horizontal penetration
  resolveXZ(pos, radius, height, stepUp = 0.45) {
    const arr = this.query(pos.x - radius - 0.1, pos.z - radius - 0.1, pos.x + radius + 0.1, pos.z + radius + 0.1, this._q2 || (this._q2 = []));
    let hit = false;
    for (let iter = 0; iter < 2; iter++) {
      for (const b of arr) {
        if (b.maxY <= pos.y + stepUp || b.minY >= pos.y + height) continue;
        const cx = clamp(pos.x, b.minX, b.maxX), cz = clamp(pos.z, b.minZ, b.maxZ);
        let dx = pos.x - cx, dz = pos.z - cz; const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        hit = true;
        if (d2 > 1e-8) { const d = Math.sqrt(d2); const push = radius - d; pos.x += dx / d * push; pos.z += dz / d * push; }
        else { // inside: push along min axis
          const pl = pos.x - b.minX, pr = b.maxX - pos.x, pb = pos.z - b.minZ, pf = b.maxZ - pos.z; const m = Math.min(pl, pr, pb, pf);
          if (m === pl) pos.x = b.minX - radius; else if (m === pr) pos.x = b.maxX + radius; else if (m === pb) pos.z = b.minZ - radius; else pos.z = b.maxZ + radius;
        }
      }
    }
    const B = this.bounds; pos.x = clamp(pos.x, B.minX + 1, B.maxX - 1); pos.z = clamp(pos.z, B.minZ + 1, B.maxZ - 1);
    return hit;
  }
  // full character step. state: {vel, onGround}
  moveChar(pos, state, dt, radius = 0.35, height = 1.8, stepUp = 0.5) {
    pos.x += state.vel.x * dt; pos.z += state.vel.z * dt;
    const blocked = this.resolveXZ(pos, radius, height, stepUp);
    state.vel.y -= 22 * dt; pos.y += state.vel.y * dt;
    const g = this.support(pos.x, pos.z, pos.y + stepUp, radius * 0.6);
    if (pos.y <= g + 0.001) { if (g - pos.y < stepUp + 0.05 || state.vel.y < 0) { pos.y = g; state.vel.y = Math.max(0, state.vel.y); state.onGround = true; } }
    else if (pos.y - g < 0.08 && state.vel.y <= 0) { pos.y = g; state.vel.y = 0; state.onGround = true; }
    else state.onGround = false;
    return blocked;
  }

  // ---- raycast ---- returns {t, x,y,z, nx,ny,nz, box|null, terrain}
  raycast(ox, oy, oz, dx, dy, dz, maxT = 300, opts = {}) {
    let best = maxT, bestBox = null, bn = [0, 1, 0], bestOut = 0;
    const c = this.cell;
    // 2D DDA over grid cells
    let cx = Math.floor(ox / c), cz = Math.floor(oz / c);
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    const tDX = Math.abs(dx) > 1e-9 ? Math.abs(c / dx) : 1e9, tDZ = Math.abs(dz) > 1e-9 ? Math.abs(c / dz) : 1e9;
    let tMX = Math.abs(dx) > 1e-9 ? ((stepX > 0 ? (cx + 1) * c - ox : ox - cx * c) / Math.abs(dx)) : 1e9;
    let tMZ = Math.abs(dz) > 1e-9 ? ((stepZ > 0 ? (cz + 1) * c - oz : oz - cz * c) / Math.abs(dz)) : 1e9;
    this.stamp++; const st = this.stamp; let tCell = 0;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    for (let guard = 0; guard < 400 && tCell < best; guard++) {
      const a = this.grid.get(cx * 73856093 ^ cz * 19349663);
      if (a) for (const b of a) {
        if (b.stamp === st || !b.solid) continue; b.stamp = st;
        if (opts.ignoreGlass && b.glass) continue;
        if (opts.bulletPass && b.thin) continue;
        let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix; let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2); let ax = 0;
        t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy; let lo = Math.min(t1, t2), hi = Math.max(t1, t2); let ay = 0;
        if (lo > tmin) { tmin = lo; ax = 1; } tmax = Math.min(tmax, hi);
        t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz; lo = Math.min(t1, t2); hi = Math.max(t1, t2);
        if (lo > tmin) { tmin = lo; ax = 2; } tmax = Math.min(tmax, hi); void ay;
        if (tmax >= Math.max(tmin, 0) && tmin < best && tmin >= 0) {
          best = tmin; bestBox = b; bestOut = tmax;
          bn = ax === 0 ? [-Math.sign(dx), 0, 0] : ax === 1 ? [0, -Math.sign(dy), 0] : [0, 0, -Math.sign(dz)];
        }
      }
      if (tMX < tMZ) { tCell = tMX; tMX += tDX; cx += stepX; } else { tCell = tMZ; tMZ += tDZ; cz += stepZ; }
    }
    for (const b of this.dyn) {
      if (!b.solid) continue;
      let t1 = (b.minX - ox) * ix, t2 = (b.maxX - ox) * ix; let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2); let ax = 0;
      t1 = (b.minY - oy) * iy; t2 = (b.maxY - oy) * iy; let lo = Math.min(t1, t2), hi = Math.max(t1, t2);
      if (lo > tmin) { tmin = lo; ax = 1; } tmax = Math.min(tmax, hi);
      t1 = (b.minZ - oz) * iz; t2 = (b.maxZ - oz) * iz; lo = Math.min(t1, t2); hi = Math.max(t1, t2);
      if (lo > tmin) { tmin = lo; ax = 2; } tmax = Math.min(tmax, hi);
      if (tmax >= Math.max(tmin, 0) && tmin < best && tmin >= 0) { best = tmin; bestBox = b; bestOut = tmax; bn = ax === 0 ? [-Math.sign(dx), 0, 0] : ax === 1 ? [0, -Math.sign(dy), 0] : [0, 0, -Math.sign(dz)]; }
    }
    // terrain march
    let terrain = false;
    if (!opts.noTerrain) {
      const step = 0.75; let prevT = 0, prevAbove = oy - this.h(ox, oz);
      if (prevAbove < 0) { return { t: 0, x: ox, y: oy, z: oz, nx: 0, ny: 1, nz: 0, box: null, terrain: true }; }
      for (let t = step; t < best; t += step) {
        const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t; const above = y - this.h(x, z);
        if (above < 0) {
          let a = prevT, b2 = t; for (let k = 0; k < 6; k++) { const m = (a + b2) / 2; const yy = oy + dy * m - this.h(ox + dx * m, oz + dz * m); if (yy < 0) b2 = m; else a = m; }
          best = b2; bestBox = null; bestOut = b2; terrain = true; const X = ox + dx * best, Z = oz + dz * best;
          const e = 0.5; const hx = this.h(X + e, Z) - this.h(X - e, Z), hz = this.h(X, Z + e) - this.h(X, Z - e);
          const n = new THREE.Vector3(-hx, 2 * e, -hz).normalize(); bn = [n.x, n.y, n.z]; break;
        }
        prevT = t; prevAbove = above;
        if (above > 60 && dy >= 0) break;
      }
    }
    if (best >= maxT) return null;
    return { t: best, tOut: bestOut, x: ox + dx * best, y: oy + dy * best, z: oz + dz * best, nx: bn[0], ny: bn[1], nz: bn[2], box: bestBox, terrain };
  }
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az; const L = Math.hypot(dx, dy, dz); if (L < 0.01) return true;
    const hit = this.raycast(ax, ay, az, dx / L, dy / L, dz / L, L - 0.05, { ignoreGlass: true });
    return !hit;
  }

  // ---- navigation grid ----
  buildNav(res = 1) {
    const B = this.bounds; this.navRes = res;
    const W = Math.ceil((B.maxX - B.minX) / res), H = Math.ceil((B.maxZ - B.minZ) / res);
    this.navW = W; this.navH = H; const grid = this.nav = new Uint8Array(W * H);
    const hgt = this.navY = new Float32Array(W * H);
    const r = 0.4;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = B.minX + (i + 0.5) * res, z = B.minZ + (j + 0.5) * res; hgt[j * W + i] = this.h(x, z); }
    for (const b of this.boxes) {
      if (!b.solid || b.noNav === false) continue;
      const i0 = Math.max(0, Math.floor((b.minX - r - B.minX) / res)), i1 = Math.min(W - 1, Math.floor((b.maxX + r - B.minX) / res));
      const j0 = Math.max(0, Math.floor((b.minZ - r - B.minZ) / res)), j1 = Math.min(H - 1, Math.floor((b.maxZ + r - B.minZ) / res));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * W + i; const gy = hgt[k];
        if (b.maxY > gy + 0.55 && b.minY < gy + 1.7) grid[k] = 1;
        else if (b.maxY <= gy + 0.55 && b.maxY > gy) hgt[k] = Math.max(hgt[k], b.maxY);
      }
    }
    // slopes
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
      const k = j * W + i; const y = hgt[k];
      if (Math.abs(hgt[k + 1] - y) > 0.9 * res || Math.abs(hgt[k - 1] - y) > 0.9 * res || Math.abs(hgt[k + W] - y) > 0.9 * res || Math.abs(hgt[k - W] - y) > 0.9 * res) grid[k] = grid[k] || 2;
    }
  }
  navIdx(x, z) { const B = this.bounds; const i = Math.floor((x - B.minX) / this.navRes), j = Math.floor((z - B.minZ) / this.navRes); if (i < 0 || j < 0 || i >= this.navW || j >= this.navH) return -1; return j * this.navW + i; }
  walkable(x, z) { const k = this.navIdx(x, z); return k >= 0 && this.nav[k] === 0; }
  nearestWalkable(x, z, maxR = 6) {
    if (this.walkable(x, z)) return [x, z];
    for (let r = 1; r <= maxR; r++) for (let a = 0; a < 16; a++) { const an = a / 16 * Math.PI * 2; const X = x + Math.cos(an) * r, Z = z + Math.sin(an) * r; if (this.walkable(X, Z)) return [X, Z]; }
    return null;
  }
  gridLos(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az; const L = Math.hypot(dx, dz); const n = Math.ceil(L / (this.navRes * 0.5));
    for (let s = 1; s < n; s++) { const t = s / n; if (!this.walkable(ax + dx * t, az + dz * t)) return false; }
    return true;
  }
  findPath(ax, az, bx, bz, maxIter = 12000) {
    if (!this.nav) return null;
    const s0 = this.nearestWalkable(ax, az, 3), g0 = this.nearestWalkable(bx, bz, 6); if (!s0 || !g0) return null;
    if (this.gridLos(s0[0], s0[1], g0[0], g0[1])) return [[g0[0], g0[1]]];
    const W = this.navW, start = this.navIdx(s0[0], s0[1]), goal = this.navIdx(g0[0], g0[1]);
    const N = this.nav.length;
    if (!this._g || this._g.length !== N) { this._g = new Float32Array(N); this._from = new Int32Array(N); this._seen = new Uint32Array(N); this._gen = 0; }
    const gS = this._g, from = this._from, seen = this._seen; const gen = ++this._gen;
    const gi = goal % W, gj = (goal / W) | 0;
    const heap = [], push = (k, f) => { heap.push([f, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const hfn = k => { const di = Math.abs(k % W - gi), dj = Math.abs(((k / W) | 0) - gj); return (di + dj) + (1.414 - 2) * Math.min(di, dj); };
    seen[start] = gen; gS[start] = 0; from[start] = -1; push(start, hfn(start));
    const closedGen = gen; let found = false, iter = 0;
    const nb = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    while (heap.length && iter++ < maxIter) {
      const [, k] = pop(); if (k === goal) { found = true; break; }
      const i = k % W, j = (k / W) | 0;
      for (const [di, dj, c] of nb) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= this.navH) continue;
        const nk = nj * W + ni; if (this.nav[nk] !== 0) continue;
        if (di && dj && (this.nav[j * W + ni] !== 0 || this.nav[nj * W + i] !== 0)) continue;
        const ng = gS[k] + c;
        if (seen[nk] !== closedGen || ng < gS[nk]) { seen[nk] = closedGen; gS[nk] = ng; from[nk] = k; push(nk, ng + hfn(nk)); }
      }
    }
    if (!found) return null;
    const B = this.bounds, res = this.navRes; const pts = [];
    for (let k = goal; k !== -1; k = from[k]) pts.push([B.minX + (k % W + 0.5) * res, B.minZ + (((k / W) | 0) + 0.5) * res]);
    pts.reverse();
    // string pull
    const out = []; let a = [s0[0], s0[1]]; let idx = 0;
    while (idx < pts.length - 1) {
      let far = idx + 1;
      for (let t = pts.length - 1; t > idx + 1; t--) { if (this.gridLos(a[0], a[1], pts[t][0], pts[t][1])) { far = t; break; } }
      out.push(pts[far]); a = pts[far]; idx = far;
    }
    if (!out.length) out.push([g0[0], g0[1]]);
    return out;
  }
}
