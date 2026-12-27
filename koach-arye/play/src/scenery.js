// Scenery shared by the missions: sand barriers with real bulging cloth, a far skyline in the haze, and the pigeons on the roofs.
import * as THREE from 'three';
import { RNG } from './util.js';
import { settings, geoPreset } from './settings.js';
const V = THREE.Vector3; const lite = () => geoPreset() === 'mobile' || geoPreset() === 'low';

// ---------------- sand barrier: one cell, bulging between its wire corners, sagging at the foot, heaped sand on top ----------------
export function barrierCell(seed, w = 1.1, h = 1.25) {
  const r = new RNG(seed * 31 + 7), k = lite() ? 4 : 8, g = new THREE.BoxGeometry(w, h, w, k, k, k), P = g.attributes.position, a = r.range(0.05, 0.085), sag = r.range(0.02, 0.06), ph = r.range(0, 6);
  for (let i = 0; i < P.count; i++) { const x = P.getX(i) / w * 2, y = P.getY(i) / h * 2, z = P.getZ(i) / w * 2; const bx = Math.cos(z * 1.5708) * Math.cos(y * 1.35), bz = Math.cos(x * 1.5708) * Math.cos(y * 1.35), low = Math.max(0, -y) * sag, wob = Math.sin(y * 5 + ph + x * 2 + z * 3) * 0.009;
    if (Math.abs(x) > 0.999) P.setX(i, Math.sign(x) * (w / 2 + a * bx + low * bx + wob * bx)); if (Math.abs(z) > 0.999) P.setZ(i, Math.sign(z) * (w / 2 + a * bz + low * bz + wob * bz)); }
  g.computeVertexNormals(); return g;
}
export function barrierTop(seed, w = 1.06) {
  const r = new RNG(seed * 17 + 3), k = lite() ? 3 : 7, g = new THREE.PlaneGeometry(w, w, k, k).rotateX(-Math.PI / 2), P = g.attributes.position, a = r.range(0.05, 0.13), ox = r.range(-0.2, 0.2), oz = r.range(-0.2, 0.2);
  for (let i = 0; i < P.count; i++) { const x = P.getX(i) / w * 2, z = P.getZ(i) / w * 2; const e = (1 - x * x) * (1 - z * z); P.setY(i, e * (a + 0.03 * Math.sin(x * 7 + seed) * Math.sin(z * 6 + seed * 2)) - 0.03 + (x * ox + z * oz) * 0.05 * e); }
  g.computeVertexNormals(); return g;
}

// ---------------- far skyline ----------------
function windowsTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), r = new RNG(77); x.fillStyle = '#cfc4ae'; x.fillRect(0, 0, 256, 256);
  for (let f = 0; f < 8; f++) for (let b = 0; b < 8; b++) { const X = b * 32, Y = f * 32, q = r.next(); x.fillStyle = 'rgba(60,50,38,0.16)'; x.fillRect(X, Y + 30, 32, 2); if (q < 0.14) continue; x.fillStyle = q < 0.3 ? '#8b8576' : q < 0.4 ? '#5c4b3a' : '#3b3f42'; const w = q > 0.8 ? 18 : 11; x.fillRect(X + 16 - w / 2, Y + 8, w, 14); x.fillStyle = 'rgba(255,250,235,0.25)'; x.fillRect(X + 16 - w / 2 - 1, Y + 22, w + 2, 2); if (q > 0.86) { x.fillStyle = 'rgba(40,34,28,0.35)'; x.fillRect(X + 3, Y + 24, 26, 5); } }
  for (let i = 0; i < 26; i++) { const X = r.next() * 256, Y = r.next() * 200, g = x.createLinearGradient(0, Y, 0, Y + 60); g.addColorStop(0, 'rgba(70,58,42,0.22)'); g.addColorStop(1, 'rgba(70,58,42,0)'); x.fillStyle = g; x.fillRect(X, Y, r.range(2, 10), 60); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
export function skyline(level, theme) {
  if (!['gaza', 'camp', 'quarter'].includes(theme) || !level?.extra || !level.world?.bounds) return null; const B = level.world.bounds, r = new RNG(4242), pos = [], nor = [], uv = [], col = []; const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2, hx = (B.maxX - B.minX) / 2, hz = (B.maxZ - B.minZ) / 2;
  const quad = (a, b, c, d, n, u, v, t) => { for (const [p, q] of [[a, [0, 0]], [b, [u, 0]], [c, [u, v]], [a, [0, 0]], [c, [u, v]], [d, [0, v]]]) { pos.push(...p); nor.push(...n); uv.push(...q); col.push(...t); } };
  const block = (x, y, z, w, h, d, t, plain) => { const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h, U = plain ? 0.01 : Math.max(1, Math.round(w / 2.7)) / 8, W = plain ? 0.01 : Math.max(1, Math.round(d / 2.7)) / 8, Q = plain ? 0.01 : Math.round(h / 3.1) / 8; quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], U, Q, t); quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], U, Q, t); quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], W, Q, t); quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], W, Q, t); quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], 0.004, 0.004, t); };
  const sea = theme === 'gaza' || theme === 'camp', n = lite() ? 130 : 300; let made = 0;
  for (let i = 0; i < n * 3 && made < n; i++) { const a = r.next() * 6.2832, ring = 1 + Math.pow(r.next(), 1.6) * 2.6; const x = cx + Math.cos(a) * (hx + 26) * ring * 1.2, z = cz + Math.sin(a) * (hz + 26) * ring * 1.2; if (Math.abs(x - cx) < hx + 22 && Math.abs(z - cz) < hz + 22) continue; if (sea && x < B.minX + 25) continue; if ((level.holes || []).length > 9) continue;
    const y = Math.min(level.world.h(Math.max(B.minX, Math.min(B.maxX, x)), Math.max(B.minZ, Math.min(B.maxZ, z))), 0) - 3, far = ring > 2 ? 1.35 : 1, w = r.range(9, 20), d = r.range(9, 18), h = (r.chance(0.12) ? r.range(24, 38) : r.range(8, 21)) * far + 3; const s = r.range(0.72, 1.08), t = [s, s * r.range(0.93, 1), s * r.range(0.84, 0.96)]; block(x, y, z, w, h, d, t); made++;
    if (r.chance(0.6)) block(x + r.range(-w, w) * 0.25, y + h, z + r.range(-d, d) * 0.25, r.range(3, 5), 2.6, r.range(3, 5), t, true); if (r.chance(0.5)) block(x + r.range(-w, w) * 0.35, y + h, z + r.range(-d, d) * 0.35, 1.5, 1.9, 1.5, [0.16, 0.16, 0.17], true); }
  for (let i = 0; i < 4; i++) { const a = r.range(-1.3, 1.3) + (i % 2 ? 0 : 0.4), k = r.range(1.5, 2.4), x = cx + Math.cos(a) * (hx + 40) * k, z = cz + Math.sin(a) * (hz + 40) * k; block(x, -3, z, 3.2, 34, 3.2, [1, 0.97, 0.9], true); block(x, 26, z, 4.6, 1.2, 4.6, [0.95, 0.92, 0.85], true); block(x, 31, z, 2, 6, 2, [1, 0.97, 0.9], true); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: windowsTexture(), vertexColors: true })); m.name = 'skyline'; m.matrixAutoUpdate = false; level.extra.add(m); return m;
}

// ---------------- pigeons: they sit on the roofs around the player and burst into the air at the first shots ----------------
function birdGeometry() {
  const p = [], n = [], w = [], c = [], I = []; const add = (x, y, z, q, t) => { p.push(x, y, z); n.push(0, 1, 0); w.push(q); c.push(t, t, t * 1.04); return p.length / 3 - 1; };
  // body: a slim spindle, tail fan, head
  const ring = [[0.17, 0.0, 0.0], [0.13, 0.026, 0.024], [0.09, 0.03, 0.03], [0.02, 0.046, 0.046], [-0.07, 0.036, 0.034], [-0.13, 0.014, 0.012]], R = ring.map(([z, a, b], i) => Array.from({ length: 6 }, (_, k) => add(Math.cos(k * 1.0472) * a, Math.sin(k * 1.0472) * b + (i < 3 ? 0.012 : 0), z, 0, i < 3 ? 0.55 : 0.82)));
  for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < 6; k++) { const a = R[i][k], b = R[i][(k + 1) % 6], d = R[i + 1][k], e = R[i + 1][(k + 1) % 6]; I.push(a, d, b, b, d, e); }
  const t0 = add(-0.012, 0.004, -0.12, 0, 0.6), t1 = add(0.012, 0.004, -0.12, 0, 0.6), t2 = add(0.05, 0, -0.24, 0, 0.38), t3 = add(-0.05, 0, -0.24, 0, 0.38); I.push(t0, t1, t2, t0, t2, t3);
  for (const s of [-1, 1]) { const a = add(0.03 * s, 0.02, 0.07, 0.05 * s, 0.9), b = add(0.03 * s, 0.02, -0.07, 0.05 * s, 0.75), d = add(0.17 * s, 0.03, 0.09, 0.45 * s, 0.95), e = add(0.17 * s, 0.03, -0.06, 0.45 * s, 0.55), f = add(0.34 * s, 0.02, 0.0, s, 0.4), h = add(0.27 * s, 0.02, -0.075, 0.8 * s, 0.35); I.push(a, b, d, d, b, e, d, e, h, d, h, f); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('wing', new THREE.Float32BufferAttribute(w, 1)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const flap = (time) => (sh) => { sh.uniforms.uT = time; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float wing; attribute vec3 bird; uniform float uT;')
  .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float aw = abs( wing ); float f = bird.y; float beat = sin( uT * bird.z + bird.x - aw * 0.9 ); transformed.y += f * ( beat * 0.24 * aw + 0.05 * aw ) - ( 1.0 - f ) * aw * 0.03; transformed.x = mix( sign( wing ) * ( 0.03 + aw * 0.022 ) * step( 0.01, aw ) + transformed.x * step( aw, 0.01 ), transformed.x * ( 1.0 - aw * 0.14 * abs( beat ) ), f ); transformed.z -= ( 1.0 - f ) * aw * 0.13; }'); };
export class Pigeons {
  constructor(game) {
    this.G = game; const N = this.N = lite() ? 34 : 84; const r = this.r = new RNG((game.mission?.id || 'm').split('').reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7) >>> 0); this.t = 0; this.time = { value: 0 }; this.air = 0; this.state = 'sit';
    const P = game.player.pos, W = game.world, spots = []; // roof edges and walls near the start, with free sky above
    for (const b of W.boxes) { if (!b.solid) continue; const x = Math.max(b.minX, Math.min(P.x, b.maxX)), z = Math.max(b.minZ, Math.min(P.z, b.maxZ)), d = Math.hypot(x - P.x, z - P.z), up = b.maxY - W.h(x, z); if (d < 9 || d > 62 || up < 2.6 || up > 17 || b.maxX - b.minX + b.maxZ - b.minZ < 3) continue; spots.push([b, d]); }
    spots.sort((a, b) => a[1] - b[1]); const seats = this.seats = []; const ray = new THREE.Raycaster(), meshes = []; game.scene.updateMatrixWorld(); game.scene.traverse(o => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.visible && o.receiveShadow) meshes.push(o); }); let shots = 0;
    const roof = (x, y, z) => { if (++shots > 26) return null; ray.set(_t.set(x, y + 9, z), _d.set(0, -1, 0)); ray.far = 11; let best = null; for (const m of meshes) { const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox(); _bb.copy(g.boundingBox).applyMatrix4(m.matrixWorld); if (x < _bb.min.x || x > _bb.max.x || z < _bb.min.z || z > _bb.max.z || _bb.max.y < y - 2) continue; const h = ray.intersectObject(m, false)[0]; if (h && (best == null || h.point.y > best)) best = h.point.y; } return best; };   // the visible top, parapet included
    for (const [b] of spots) { if (seats.length >= N * 2) break; const nx = P.x < b.minX ? -1 : P.x > b.maxX ? 1 : 0; const n = r.int(5, 12), along = nx ? [b.minZ, b.maxZ] : [b.minX, b.maxX], len = along[1] - along[0], st = r.range(0, Math.max(0, len - n * 0.4)); const edge = nx ? (nx < 0 ? b.minX : b.maxX) - nx * 0.12 : (P.z < b.minZ ? b.minZ + 0.12 : b.maxZ - 0.12); const mid = along[0] + st + n * 0.2; const top = roof(nx ? edge : mid, b.maxY, nx ? mid : edge); if (top == null || top > b.maxY + 3.2) continue;
      for (let i = 0; i < n && st + i * 0.34 < len; i++) { const q = along[0] + st + i * r.range(0.24, 0.42); seats.push(new V(nx ? edge : q, top + 0.035, nx ? q : edge)); } }
    if (seats.length < 10) for (let i = 0; i < N; i++) { const a = r.next() * 6.28, d = r.range(13, 30), x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d; seats.push(new V(x, W.support ? W.support(x, z, P.y + 4) + 0.035 : P.y + 0.035, z)); }
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); mat.onBeforeCompile = flap(this.time); const g = birdGeometry(); this.inst = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); g.setAttribute('bird', this.inst); const m = this.mesh = new THREE.InstancedMesh(g, mat, N); m.frustumCulled = false; m.name = 'pigeons';
    if (!lite()) { m.castShadow = true; const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); dm.onBeforeCompile = flap(this.time); m.customDepthMaterial = dm; }
    const c = new THREE.Color(); this.b = []; for (let i = 0; i < N; i++) { const s = seats[i % seats.length], k = r.next(); c.setScalar(k < 0.12 ? 1.0 : k < 0.3 ? 0.24 : r.range(0.42, 0.6)); if (k > 0.86) c.setRGB(0.5, 0.36, 0.28); m.setColorAt(i, c); this.b.push({ p: s.clone(), v: new V(), yaw: r.next() * 6.28, ph: r.next() * 6.28, sp: r.range(24, 31), fly: 0, wait: 0, seat: i, o: new V(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)), land: null }); }
    game.scene.add(m); this.write();
  }
  startle(pos) {
    if (this.state === 'fly') { this.air = Math.min(this.air, 6); return; } this.state = 'fly'; this.air = 0; const from = pos || this.G.player.pos; this.ang = Math.PI / 2 - (this.G.player.camYaw || 0) - 0.5; if (this.G.camFwd) this.ang = Math.atan2(this.G.camFwd.z, this.G.camFwd.x) - 0.5; for (const b of this.b) { b.wait = Math.min(1.6, b.p.distanceTo(from) * 0.014 + this.r.next() * 0.45); b.land = null; } this.sound();
  }
  sound() { try { const A = this.G.audio, ctx = A?.ctx; if (!ctx || ctx.state !== 'running') return; const len = 1.9, sr = ctx.sampleRate, buf = ctx.createBuffer(2, sr * len, sr); for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let y = 0; const beats = Array.from({ length: 34 }, () => [Math.random() * 1.3, 9 + Math.random() * 4]); for (let i = 0; i < d.length; i++) { const t = i / sr; let e = 0; for (const [s, f] of beats) { const q = t - s; if (q > 0 && q < 0.7) { const w = Math.max(0, Math.sin(q * f * 6.283)); e += w * w * w * Math.exp(-q * 3.2); } } y += (Math.random() * 2 - 1 - y) * 0.32; d[i] = y * e * 0.16 * Math.min(1, (len - t) * 3); } } const s = ctx.createBufferSource(); s.buffer = buf; const g = ctx.createGain(); g.gain.value = 0.55 * (settings.sfx ?? settings.volume ?? 1); s.connect(g); g.connect(A.sfx || A.master || ctx.destination); s.start(); } catch { /* sound is optional */ } }
  update(dt) {
    this.t += dt; this.time.value = this.t; const P = this.G.player.pos; if (this.state === 'sit' && this.t > 9 && this.air === 0 && !this.seen) { this.seen = true; this.startle(P); }
    if (this.state === 'fly') { this.air += dt; const a = this.ang += dt * 0.36, land = this.air > 24; if (land && !this.b[0].land) { const S = this.seats, o = this.r.int(0, S.length - 1); this.b.forEach((b, i) => { b.land = S[(o + i) % S.length]; }); }
      const cx = P.x + Math.cos(a) * 27, cz = P.z + Math.sin(a) * 27, cy = P.y + 11.5 + Math.sin(a * 1.7) * 3.5; let up = 0;
      for (const b of this.b) { if (b.wait > 0) { b.wait -= dt; up++; continue; } b.fly = Math.min(1, b.fly + dt * 7); const T = this.t; _t.set(cx, cy, cz); if (b.land) { const d = b.p.distanceTo(b.land); _t.copy(b.land); if (d > 5) _t.y += Math.min(6, d * 0.3); if (d < 0.35) { b.p.copy(b.land); b.v.set(0, 0, 0); b.fly = Math.max(0, b.fly - dt * 12); if (b.fly <= 0) { b.done = true; } continue; } up++; } else { up++; _t.x += b.o.x * 7 + Math.sin(T * 1.1 + b.ph) * 2.4; _t.y += b.o.y * 3 + Math.sin(T * 1.6 + b.ph * 2) * 1.1; _t.z += b.o.z * 7 + Math.cos(T * 0.9 + b.ph) * 2.4; }
        _d.subVectors(_t, b.p); const D = _d.length() || 1, sp = b.land ? Math.min(9, 1.2 + D * 1.5) : Math.min(13, 6 + D * 0.5); _d.multiplyScalar(sp / D); if (this.air < 1.2) _d.y = Math.max(_d.y, 6.5); b.v.lerp(_d, Math.min(1, dt * (b.land && D < 4 ? 6 : 2.1))); b.p.addScaledVector(b.v, dt); const gy = this.G.world.h(b.p.x, b.p.z) + 0.2; if (b.p.y < gy) b.p.y = gy; }
      if (!up && this.air > 24) { this.state = 'sit'; for (const b of this.b) { b.fly = 0; b.land = null; } } }
    this.write();
  }
  write() {
    const m = this.mesh, A = this.inst.array; this.b.forEach((b, i) => { if (b.fly > 0.02 && b.v.lengthSq() > 0.05) { const y = Math.atan2(b.v.x, b.v.z); let d = y - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * 0.25; b.roll = (b.roll || 0) * 0.9 - d * 0.35; b.pit = -Math.atan2(b.v.y, Math.hypot(b.v.x, b.v.z)) * 0.7; } else { b.roll = 0; const q = Math.sin(this.t * 0.9 + b.ph * 3); b.pit = q > 0.86 ? 0.55 * Math.abs(Math.sin(this.t * 7 + b.ph)) : -0.12; if (Math.sin(this.t * 0.37 + b.ph) > 0.995) b.yaw += 0.12; }
      _e.set(b.pit, b.yaw, b.roll, 'YXZ'); _q.setFromEuler(_e); _m.compose(b.p, _q, _s); m.setMatrixAt(i, _m); A[i * 3] = b.ph; A[i * 3 + 1] = b.fly; A[i * 3 + 2] = b.sp; }); m.instanceMatrix.needsUpdate = true; this.inst.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
const _bb = new THREE.Box3(), _t = new V(), _d = new V(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new V(1.12, 1.12, 1.12);
