// Cosmetic ground clutter: broken masonry chunks + trash scraps scattered along building walls and street edges.
// Two instanced meshes, no collision / navigation impact (everything is lower than ankle height).
import * as THREE from 'three';
import { RNG } from './util.js';

export function scatterLitter(scene, world, seed, count) {
  const r = new RNG((seed || 7) * 2654435761);
  const blds = world.boxes.filter(b => b.building && b.maxX - b.minX > 3 && b.maxZ - b.minZ > 3 && b.maxY - b.minY > 2.5);
  if (!blds.length || !count) return null;
  // perimeter-weighted building choice
  const per = blds.map(b => 2 * ((b.maxX - b.minX) + (b.maxZ - b.minZ))); const tot = per.reduce((a, c) => a + c, 0);
  const pickB = () => { let t = r.next() * tot; for (let i = 0; i < blds.length; i++) { t -= per[i]; if (t <= 0) return blds[i]; } return blds[blds.length - 1]; };
  const nChunk = Math.round(count * 0.62), nScrap = count - nChunk;
  const chunkGeo = new THREE.IcosahedronGeometry(0.5, 0), scrapGeo = new THREE.BoxGeometry(1, 0.012, 1);
  const mk = (geo, n, flat) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, flatShading: flat }), n); m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; return m; };
  const chunks = mk(chunkGeo, nChunk, true), scraps = mk(scrapGeo, nScrap, false);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const stone = ['#8c8579', '#a69d8c', '#756f66', '#b0a590', '#6e655a', '#9a7e68', '#5e5a54'];
  const trash = ['#d8d4c8', '#7a8a96', '#4c5a48', '#a89a7a', '#2c2c2e', '#9c4a3c', '#c9c2a8'];
  const spot = (b) => {
    for (let tries = 0; tries < 6; tries++) {
      const side = r.int(0, 3), off = r.range(0.25, 1.9) * (r.chance(0.7) ? 1 : 2.2);
      let x, z;
      if (side < 2) { x = r.range(b.minX, b.maxX); z = side === 0 ? b.minZ - off : b.maxZ + off; } else { z = r.range(b.minZ, b.maxZ); x = side === 2 ? b.minX - off : b.maxX + off; }
      if (x < world.bounds.minX + 2 || x > world.bounds.maxX - 2 || z < world.bounds.minZ + 2 || z > world.bounds.maxZ - 2) continue;
      const gy = world.h(x, z); const y = world.support(x, z, gy + 0.35, 0.05);
      let inside = false; for (const o of world.query(x - 0.05, z - 0.05, x + 0.05, z + 0.05, [])) { if (o.noStand) continue; if (x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ && o.maxY > y + 0.4 && o.minY < y + 0.3) { inside = true; break; } }
      if (inside) continue;
      return [x, y, z];
    }
    return null;
  };
  let nc = 0, ns = 0;
  for (let i = 0; i < nChunk * 2 && nc < nChunk; i++) {
    const s = spot(pickB()); if (!s) continue; const k = r.next();
    const sz = k < 0.8 ? r.range(0.06, 0.16) : r.range(0.18, 0.34);          // mostly pebbles, a few real chunks
    P.set(s[0], s[1] + sz * 0.22, s[2]); E.set(r.range(-0.5, 0.5), r.range(0, 6.28), r.range(-0.5, 0.5)); Q.setFromEuler(E); S.set(sz * r.range(0.8, 1.5), sz * r.range(0.45, 0.8), sz * r.range(0.8, 1.4));
    M.compose(P, Q, S); chunks.setMatrixAt(nc, M); C.set(r.pick(stone)).multiplyScalar(r.range(0.8, 1.1)); chunks.setColorAt(nc, C); nc++;
  }
  for (let i = 0; i < nScrap * 2 && ns < nScrap; i++) {
    const s = spot(pickB()); if (!s) continue;
    P.set(s[0], s[1] + 0.008, s[2]); E.set(r.range(-0.08, 0.08), r.range(0, 6.28), r.range(-0.08, 0.08)); Q.setFromEuler(E); S.set(r.range(0.12, 0.42), 1, r.range(0.1, 0.34));
    M.compose(P, Q, S); scraps.setMatrixAt(ns, M); C.set(r.pick(trash)).multiplyScalar(r.range(0.75, 1.05)); scraps.setColorAt(ns, C); ns++;
  }
  chunks.count = nc; scraps.count = ns;
  for (const m of [chunks, scraps]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; scene.add(m); }
  return { meshes: [chunks, scraps], dispose() { for (const m of [chunks, scraps]) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); m.dispose(); } } };
}
