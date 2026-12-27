// Effects: GPU billboard particles (smoke/dust/fire/sparks), tracers, decals, light flashes
import * as THREE from 'three';
import * as TX from './textures.js';
import { settings } from './settings.js';
import { smokeAtlas, flashAtlas, holeAtlas } from './sprites.js';
import { RNG } from './util.js';

// Particles: smoke is lit by the sun and the sky and by the last flash near it, and it thins out in tatters instead of fading;
// fire cools from white to dark red; sparks are drawn as streaks along their path.
const vert = `
  attribute vec3 offset; attribute vec4 pcolor; attribute vec4 psize; // size, rotation, picture, age
  attribute float pfloor;
  #ifdef STREAK
  attribute vec3 pvel;
  #endif
  varying vec2 vUv; varying vec4 vColor; varying float vFog; varying float vAge;
  uniform float fogDensity; uniform float grid; varying float vH;
  #ifdef LIT
  uniform vec3 sunV; uniform vec4 flV; uniform vec3 flC; varying vec3 vL; varying vec3 vF; varying float vBack;
  #endif
  void main(){
    float f = psize.z; vUv = (uv + vec2(mod(f, grid), floor(f / grid + 0.001))) / grid; vColor = pcolor; vAge = psize.w;
    vec4 mv = modelViewMatrix * vec4(offset, 1.0);
    float c = cos(psize.y), s = sin(psize.y);
    vec2 p = vec2(position.x*c - position.y*s, position.x*s + position.y*c) * psize.x;
    #ifdef FIRE
    if (psize.x < 1.3) p = vec2(p.x * 0.8, p.y * 1.5 + psize.x * 0.2);   // small flames lick upwards
    #endif
    #ifdef STREAK
    vec2 sv = (modelViewMatrix * vec4(pvel, 0.0)).xy; float sl = length(sv);
    if (sl > 0.8) { sv /= sl; p = sv * position.y * (psize.x + sl * 0.022) + vec2(-sv.y, sv.x) * position.x * psize.x * 0.7; }
    #endif
    #ifdef LIT
    vL = vec3(sunV.x*c + sunV.y*s, -sunV.x*s + sunV.y*c, sunV.z); vBack = pow(max(0.0, dot(normalize(mv.xyz), sunV)), 6.0);
    vec3 fd = flV.xyz - mv.xyz; vF = flC * flV.w / (1.0 + dot(fd, fd) * 0.7);
    #endif
    float d = -mv.z; if (psize.x > 0.3) vColor.a *= smoothstep(0.25, 0.9 + psize.x * 0.25, d);
    mv.xy += p; // height of this corner above the ground the particle rose from, so the cloud melts into the floor instead of being cut by it
    vH = psize.x > 0.45 ? (offset.y + dot(p, viewMatrix[1].xy) - pfloor) / (psize.x * 0.22) : 1.0;
    gl_Position = projectionMatrix * mv;
    vFog = 1.0 - exp(-fogDensity*fogDensity*d*d);
  }`;
const frag = `
  uniform sampler2D map; uniform vec3 fogColor;
  varying vec2 vUv; varying vec4 vColor; varying float vFog; varying float vAge; varying float vH;
  #ifdef LIT
  uniform vec3 sunC; uniform vec3 skyC; varying vec3 vL; varying vec3 vF; varying float vBack;
  #endif
  void main(){
    vec4 t = texture2D(map, vUv);
    #ifdef LIT
    float thr = vAge * 0.5; float a = t.a * smoothstep(thr - 0.12, thr + 0.5, t.b) * vColor.a * smoothstep(-0.1, 1.0, vH); if (a < 0.004) discard;
    vec2 n2 = t.rg * 2.0 - 1.0; vec3 n = vec3(n2, sqrt(max(0.05, 1.0 - dot(n2, n2))));
    float l = dot(n, vL) * 0.5 + 0.5; l = l * l * 1.25;
    vec3 lit = skyC * (0.72 + 0.28 * t.b) + sunC * (l + vBack * (1.0 - t.b * 0.8) * 1.6) + vF;
    vec3 c = vColor.rgb * lit; c = mix(c, fogColor, vFog); gl_FragColor = vec4(c, min(1.0, a));
    #elif defined(FIRE)
    float h = smoothstep(vAge * 0.7 - 0.05, vAge * 0.7 + 0.75, t.b) * pow(t.a, 1.3) * (1.2 - vAge * 0.9) * vColor.a * smoothstep(-0.1, 0.8, vH); if (h < 0.01) discard;
    vec3 c = vec3(h * 0.62, h * 0.13 + h * h * 0.3, h * h * h * 0.13) * vColor.rgb;
    gl_FragColor = vec4(c * (1.0 - vFog), 1.0);
    #else
    vec4 c = t * vColor; if (c.a < 0.003) discard; gl_FragColor = vec4(c.rgb * c.a * (1.0 - vFog), 1.0);
    #endif
  }`;


// bullet-impact look per surface (sparks = additive glow, chips = tiny falling debris, puff = dust cloud)
const IMPACT = {
  metal:    { puff: 2, puffS: 0.35, puffT: 0.5, puffA: 0.25, col: [0.55, 0.55, 0.55], chips: 0, chipS: 0.03, chipC: [0.5, 0.5, 0.5], sparks: 9, sp: 6, spG: 9, spS: 0.045, spT: 0.4, spC: [1, 0.85, 0.4], flash: 3, decal: true },
  stone:    { puff: 4, puffS: 0.7, puffT: 0.9, puffA: 0.5, col: [0.85, 0.8, 0.7], chips: 4, chipS: 0.05, chipC: [0.75, 0.7, 0.6], sparks: 2, sp: 4, spG: 9, spS: 0.04, spT: 0.25, spC: [1, 0.8, 0.45], decal: true },
  concrete: { puff: 5, puffS: 0.85, puffT: 1.0, puffA: 0.55, col: [0.66, 0.66, 0.63], chips: 5, chipS: 0.05, chipC: [0.55, 0.55, 0.53], sparks: 2, sp: 4, spG: 9, spS: 0.04, spT: 0.25, spC: [1, 0.8, 0.45], decal: true },
  plaster:  { puff: 6, puffS: 0.9, puffT: 1.0, puffA: 0.6, col: [0.93, 0.89, 0.8], chips: 4, chipS: 0.045, chipC: [0.95, 0.92, 0.85], sparks: 0, sp: 0, spG: 9, spS: 0.03, spT: 0.2, spC: [1, 1, 1], decal: true },
  wood:     { puff: 2, puffS: 0.45, puffT: 0.6, puffA: 0.35, col: [0.62, 0.46, 0.3], chips: 7, chipS: 0.04, chipC: [0.68, 0.48, 0.26], sparks: 0, sp: 0, spG: 9, spS: 0.03, spT: 0.2, spC: [1, 1, 1], decal: true },
  glass:    { puff: 0, puffS: 0.3, puffT: 0.4, puffA: 0.2, col: [0.8, 0.9, 0.95], chips: 3, chipS: 0.03, chipC: [0.85, 0.95, 1], sparks: 11, sp: 4.5, spG: 13, spS: 0.035, spT: 0.7, spC: [0.8, 0.95, 1], decal: false },
  sand:     { puff: 5, puffS: 0.9, puffT: 1.1, puffA: 0.5, col: [0.78, 0.68, 0.5], chips: 3, chipS: 0.04, chipC: [0.55, 0.44, 0.3], sparks: 0, sp: 0, spG: 9, spS: 0.03, spT: 0.2, spC: [1, 1, 1], decal: true },
  dust:     { puff: 4, puffS: 0.7, puffT: 0.9, puffA: 0.5, col: [0.75, 0.65, 0.5], chips: 2, chipS: 0.04, chipC: [0.5, 0.4, 0.28], sparks: 0, sp: 0, spG: 9, spS: 0.03, spT: 0.2, spC: [1, 1, 1], decal: true },
};
export const surfaceOf = (hit) => {
  if (!hit) return 'dust'; if (hit.terrain || !hit.box) return 'dust'; const b = hit.box;
  if (b.vehicle) return 'metal'; if (b.glass || b.greenhouse) return 'glass'; if (b.door && !b.mk) return 'wood';
  const mk = b.mk; if (mk) { if (mk === 'metal') return 'metal'; if (mk === 'wood' || mk === 'bark') return 'wood'; if (mk === 'plaster' || mk === 'facade') return 'plaster'; if (mk === 'concrete' || mk === 'asphalt') return 'concrete'; if (mk === 'hesco' || mk === 'ground' || mk === 'fields') return 'sand'; if (mk === 'glass') return 'glass'; return 'stone'; }
  if (b.building) return 'plaster'; if (b.thin) return 'wood'; if (b.cover) return 'concrete'; return 'stone';
};

class Particles {
  constructor(scene, max, tex, additive, kind = 'GLOW', grid = 1) {
    this.grid = grid;
    this.max = max; this.n = 0;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv;
    this.off = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.siz = new Float32Array(max * 4); this.flo = new Float32Array(max); g.setAttribute('pfloor', new THREE.InstancedBufferAttribute(this.flo, 1).setUsage(THREE.DynamicDrawUsage)); this.vel = kind === 'STREAK' ? new Float32Array(max * 3) : null;
    g.setAttribute('offset', new THREE.InstancedBufferAttribute(this.off, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.InstancedBufferAttribute(this.siz, 4).setUsage(THREE.DynamicDrawUsage));
    if (this.vel) g.setAttribute('pvel', new THREE.InstancedBufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({ defines: { [kind]: 1 }, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: tex }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0.005 }, grid: { value: grid },
        ...(kind === 'LIT' ? { sunV: { value: new THREE.Vector3(0, 1, 0) }, sunC: { value: new THREE.Color(0.7, 0.7, 0.7) }, skyC: { value: new THREE.Color(0.5, 0.5, 0.5) }, flV: { value: new THREE.Vector4() }, flC: { value: new THREE.Color() } } : {}) } });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 11 : 10; scene.add(this.mesh);
    this.g = g;
    // cpu state
    this.p = []; for (let i = 0; i < max; i++) this.p.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1, s1: 1, rot: 0, vr: 0, r: 1, gc: 1, b: 1, a: 1, drag: 0, grav: 0, fadeIn: 0.1, f: 0, floor: -1e6, ease: false });
    this.alive = []; this.free = this.p.slice();
  }
  spawn(o) {
    let p = this.free.pop();
    if (!p) { p = this.alive.shift(); if (!p) return; }
    Object.assign(p, { vx: 0, vy: 0, vz: 0, rot: Math.random() * 6.28, vr: 0, drag: 0, grav: 0, fadeIn: 0.1, r: 1, gc: 1, b: 1, a: 1, floor: this.floor ?? -1e6, ease: false, f: this.grid > 1 ? Math.floor(Math.random() * (this.pics || 4)) : 0 }, o); p.life = 0;
    this.alive.push(p); return p;
  }
  update(dt, scene) {
    const fog = scene.fog; if (fog) { this.mat.uniforms.fogColor.value.copy(fog.color); this.mat.uniforms.fogDensity.value = fog.density; }
    let n = 0; const keep = [];
    for (const p of this.alive) {
      p.life += dt; if (p.life >= p.max) { this.free.push(p); continue; }
      const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; p.vz *= k; p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
      const t = p.life / p.max; const fade = Math.min(1, t / p.fadeIn) * (1 - t) * (1 - t * 0.3);
      this.off[n * 3] = p.x; this.off[n * 3 + 1] = p.y; this.off[n * 3 + 2] = p.z;
      this.col[n * 4] = p.r; this.col[n * 4 + 1] = p.gc; this.col[n * 4 + 2] = p.b; this.col[n * 4 + 3] = p.a * fade;
      this.siz[n * 4] = p.s0 + (p.s1 - p.s0) * (p.ease ? 1 - (1 - t) * (1 - t) * (1 - t) : t); this.siz[n * 4 + 1] = p.rot; this.siz[n * 4 + 2] = p.f; this.siz[n * 4 + 3] = t; this.flo[n] = p.floor;
      if (this.vel) { this.vel[n * 3] = p.vx; this.vel[n * 3 + 1] = p.vy; this.vel[n * 3 + 2] = p.vz; }
      keep.push(p); n++;
    }
    this.alive = keep; this.n = n;
    this.g.instanceCount = n;
    this.g.attributes.offset.needsUpdate = true; this.g.attributes.pcolor.needsUpdate = true; this.g.attributes.psize.needsUpdate = true; this.g.attributes.pfloor.needsUpdate = true; if (this.vel) this.g.attributes.pvel.needsUpdate = true;
  }
}

export class FX {
  constructor(scene, camera) {
    this.scene = scene; this.camera = camera; this.r = new RNG(9);
    const q = settings.particles || 2;
    this.smoke = new Particles(scene, [0, 400, 800, 1400][q], smokeAtlas(q >= 2 ? 256 : 128), false, 'LIT', 2); this.smoke.pics = 3;
    this.fire = new Particles(scene, [0, 90, 180, 320][q], smokeAtlas(q >= 2 ? 256 : 128), true, 'FIRE', 2); this.fire.pics = 3;
    this.add = new Particles(scene, [0, 250, 450, 700][q], TX.glowSprite().map, true, 'STREAK');
    this.flashP = new Particles(scene, 60, flashAtlas(q >= 2 ? 256 : 128), true, 'GLOW', 2);
    // tracers
    this.tracers = [];
    const tg = new THREE.BoxGeometry(0.025, 0.025, 1); tg.translate(0, 0, -0.5);
    const tm = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(tg, tm); m.visible = false; m.frustumCulled = false; scene.add(m); this.tracers.push({ m, life: 0, from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, speed: 0, t: 0 }); }
    this.tIdx = 0;
    // decals
    const dg = new THREE.PlaneGeometry(0.12, 0.12);
const HA = holeAtlas(q >= 2 ? 192 : 96);
    const dm = new THREE.MeshStandardMaterial({ map: HA.map, normalMap: HA.normalMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.95 }); dm.normalScale.set(1.3, 1.3);
    dm.onBeforeCompile = (sh) => { sh.vertexShader = 'attribute float pic;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = vec2((vMapUv.x + pic) * 0.25, vMapUv.y); vNormalMapUv = vMapUv;'); }; dm.customProgramCacheKey = () => 'holes';
    this.decalN = 160; this.decals = new THREE.InstancedMesh(dg, dm, this.decalN); this.decalPic = new THREE.InstancedBufferAttribute(new Float32Array(this.decalN), 1); dg.setAttribute('pic', this.decalPic); this.decals.count = 0; this.decalIdx = 0; this.decals.frustumCulled = false; scene.add(this.decals);
    // blood decals (separate pool/texture so bullet holes and blood splats don't share one material)
    const bg = new THREE.PlaneGeometry(0.16, 0.16);
    const bm = new THREE.MeshStandardMaterial({ map: TX.bloodSplat().map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.9 });
    this.bloodN = q >= 2 ? 90 : 40; this.bloodDecals = new THREE.InstancedMesh(bg, bm, this.bloodN); this.bloodDecals.count = 0; this.bloodIdx = 0; this.bloodDecals.frustumCulled = false; scene.add(this.bloodDecals);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._z = new THREE.Vector3(0, 0, 1);
    // shell casings: small tumbling brass ejected on every shot (bounded pool, recycled)
    const sN = [0, 10, 18, 26][q] || 12;
    const sGeo = new THREE.CylinderGeometry(0.0035, 0.004, 0.013, 6);
    const sMat = new THREE.MeshStandardMaterial({ color: 0xcf9a3f, metalness: 0.85, roughness: 0.35 });
    this.shells = [];
    for (let i = 0; i < sN; i++) {
      const m = new THREE.Mesh(sGeo, sMat); m.visible = false; m.frustumCulled = false; scene.add(m);
      this.shells.push({ m, vel: new THREE.Vector3(), ang: new THREE.Vector3(), life: 0, max: 1 });
    }
    this.shellIdx = 0;
    // blast rubble: chunks thrown by explosions that fall, bounce and settle
    const cN = [0, 30, 70, 120][q] || 50;
    this.chunkMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), cN);
    this.chunkMesh.count = cN; this.chunkMesh.frustumCulled = false; this.chunkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.chunkMesh);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0), cc = new THREE.Color();
    this.chunks = []; for (let i = 0; i < cN; i++) { this.chunkMesh.setMatrixAt(i, zero); this.chunkMesh.setColorAt(i, cc.setHSL(0.08, 0.15, 0.14 + 0.2 * Math.random())); this.chunks.push({ i, p: new THREE.Vector3(), v: new THREE.Vector3(), rx: 0, ry: 0, spin: 0, s: 0.05, life: 0, max: 0, floor: 0 }); }
    this.cIdx = 0;
    // scorched ground under a blast
    const sc = document.createElement('canvas'); sc.width = sc.height = 128; const sx = sc.getContext('2d'), rr = new RNG(31);
    const sg = sx.createRadialGradient(64, 64, 4, 64, 64, 62); sg.addColorStop(0, 'rgba(8,6,4,0.95)'); sg.addColorStop(0.45, 'rgba(18,13,9,0.75)'); sg.addColorStop(1, 'rgba(30,22,14,0)'); sx.fillStyle = sg; sx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 90; i++) { const a = rr.next() * 6.28, d = 18 + rr.next() * 40; sx.fillStyle = `rgba(10,8,6,${0.15 + rr.next() * 0.4})`; sx.beginPath(); sx.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1 + rr.next() * 3.5, 0, 6.3); sx.fill(); }
    const stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace; const sGeo2 = new THREE.PlaneGeometry(1, 1); sGeo2.rotateX(-Math.PI / 2);
    this.scorch = new THREE.InstancedMesh(sGeo2, new THREE.MeshBasicMaterial({ map: stex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 14);
    this.scorch.count = 0; this.scorchIdx = 0; this.scorch.frustumCulled = false; this.scorch.renderOrder = 1; scene.add(this.scorch);
    // ambient dust motes (atmosphere) — only on mid/high tiers, mobile/low stay clean for performance
    this.dustOn = q >= 2; this.dustAcc = 0;
    // flash lights pool (fixed count to avoid shader recompiles)
    this.lights = [];
    const nl = settings.preset === 'mobile' ? 1 : 3;
    for (let i = 0; i < nl; i++) { const l = new THREE.PointLight(0xffb060, 0, 14, 2); l.castShadow = false; scene.add(l); this.lights.push({ l, life: 0, max: 0.06, I: 0 }); }
    this.lIdx = 0;
    this.emitters = [];
    // soft contact shadows under every character (cheap instanced discs) — grounds them even where real shadows are off
    this.blobN = settings.preset === 'mobile' ? 36 : 64;
    const bc = document.createElement('canvas'); bc.width = bc.height = 64; const bx = bc.getContext('2d');
    const bgr = bx.createRadialGradient(32, 32, 2, 32, 32, 31); bgr.addColorStop(0, 'rgba(0,0,0,0.85)'); bgr.addColorStop(0.45, 'rgba(0,0,0,0.5)'); bgr.addColorStop(1, 'rgba(0,0,0,0)');
    bx.fillStyle = bgr; bx.fillRect(0, 0, 64, 64);
    const btex = new THREE.CanvasTexture(bc); btex.colorSpace = THREE.SRGBColorSpace;
    const blobGeo = new THREE.PlaneGeometry(1, 1); blobGeo.rotateX(-Math.PI / 2);
    this.blobMat = new THREE.MeshBasicMaterial({ map: btex, color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.blob = new THREE.InstancedMesh(blobGeo, this.blobMat, this.blobN); this.blob.count = 0; this.blob.frustumCulled = false; this.blob.renderOrder = 2;
    this.blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.blob);
    this._bm = new THREE.Matrix4(); this._bq = new THREE.Quaternion(); this._bp = new THREE.Vector3(); this._bs = new THREE.Vector3();
  }
  blobs(actors, cam) {
    let n = 0; const N = this.blobN;
    for (const a of actors) {
      if (n >= N) break;
      if (a.hidden || !a.h || !a.h.root || a.h.root.visible === false) continue;
      const dx = a.pos.x - cam.x, dz = a.pos.z - cam.z, d2 = dx * dx + dz * dz; if (d2 > 3600) continue;
      const dead = !a.alive; const base = dead ? 0.9 : (a.crouch ? 0.5 : 0.44);
      const r = base * (1 - Math.min(0.5, d2 / 7200)); // fade out with distance
      this._bp.set(a.pos.x, a.pos.y + 0.035, a.pos.z); this._bs.set(r * 2.1, 1, r * 2.1);
      this._bm.compose(this._bp, this._bq, this._bs); this.blob.setMatrixAt(n++, this._bm);
    }
    this.blob.count = n; this.blob.instanceMatrix.needsUpdate = true;
  }
  lightFlash(pos, I = 6, dur = 0.06, color = 0xffb060, dist = 14) {
    if (!this.lights.length) return; const L = this.lights[this.lIdx++ % this.lights.length];
    L.l.position.copy(pos); L.l.color.set(color); L.l.distance = dist; L.life = dur; L.max = dur; L.I = I; L.l.intensity = I;
  }
  muzzle(pos, dir, big = 1, suppressed = false) {
    const R = Math.random;
    if (!suppressed) {
      const x = pos.x + dir.x * 0.08, y = pos.y + dir.y * 0.08, z = pos.z + dir.z * 0.08;
      this.flashP.spawn({ x, y, z, s0: (0.3 + R() * 0.16) * big, s1: 0.5 * big, max: 0.05, fadeIn: 0.01, r: 1, gc: 0.85, b: 0.6, a: 1 });
      this.flashP.spawn({ x: x + dir.x * 0.1, y: y + dir.y * 0.1, z: z + dir.z * 0.1, s0: (0.14 + R() * 0.12) * big, s1: 0.3 * big, max: 0.04, fadeIn: 0.01, r: 1, gc: 0.7, b: 0.35, a: 0.9 });
      this.add.spawn({ x: x + dir.x * 0.24 * big, y: y + dir.y * 0.24 * big, z: z + dir.z * 0.24 * big, s0: 0.2 * big, s1: 0.08, max: 0.045, fadeIn: 0.01, r: 1, gc: 0.6, b: 0.2, a: 0.85 });
      for (let i = 0; i < 3; i++) this.add.spawn({ x, y, z, vx: dir.x * 9 + (R() - 0.5) * 3, vy: dir.y * 9 + (R() - 0.5) * 3, vz: dir.z * 9 + (R() - 0.5) * 3, drag: 4, grav: 5, s0: 0.022, s1: 0.008, max: 0.08 + R() * 0.1, fadeIn: 0.01, r: 1, gc: 0.72, b: 0.3, a: 1 });
      this.lightFlash(pos, (5 + R() * 2.5) * big, 0.055);
    }
    const now = performance.now(); this._heat = Math.min(1, (this._heat || 0) * Math.exp(-(now - (this._heatT || now)) / 1400) + 0.1); this._heatT = now;
    this.smoke.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: dir.x * 1.5 + (R() - 0.5) * 0.3, vy: 0.4, vz: dir.z * 1.5 + (R() - 0.5) * 0.3, drag: 2, s0: 0.1, s1: 0.75, ease: true, vr: (R() - 0.5) * 1.5, max: 1.0, r: 0.8, gc: 0.78, b: 0.74, a: 0.24 });
    if (this._heat > 0.55 && R() < 0.35) this.smoke.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: (R() - 0.5) * 0.15, vy: 0.3 + R() * 0.2, vz: (R() - 0.5) * 0.15, drag: 0.4, s0: 0.1, s1: 0.65, max: 2.2, fadeIn: 0.15, r: 0.85, gc: 0.85, b: 0.83, a: 0.15 });
  }
  tracer(from, to, speed = 380) {
    const T = this.tracers[this.tIdx++ % this.tracers.length];
    T.from.copy(from); T.dir.subVectors(to, from); T.len = T.dir.length(); if (T.len < 1) return; T.dir.divideScalar(T.len);
    T.t = 0; T.speed = speed; T.life = 1; T.m.visible = true;
  }
  // per-material bullet impact: dust colour, chips (gravity), sparks / glass glitter, decal
  impact(p, n, kind = 'dust', big = false) {
    const r = this.r;
    if (kind === 'flesh') {
      for (let i = 0; i < 5; i++) this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: n.x * 1 + r.range(-0.5, 0.5), vy: r.range(-0.2, 0.6), vz: n.z * 1 + r.range(-0.5, 0.5), drag: 4, s0: 0.08, s1: 0.35, max: 0.4, r: 0.45, gc: 0.06, b: 0.05, a: 0.55 });
      if (big) for (let i = 0; i < 7; i++) this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: n.x * 1.6 + r.range(-1.1, 1.1), vy: r.range(0, 1.4), vz: n.z * 1.6 + r.range(-1.1, 1.1), drag: 2.5, grav: 6, s0: 0.05, s1: 0.16, max: 0.55, r: 0.4, gc: 0.04, b: 0.04, a: 0.8 });
      this.bloodDecal(p, n);
      return;
    }
    const M = IMPACT[kind] || IMPACT.dust; const q = settings.particles || 2; const k = q >= 3 ? 1 : q === 2 ? 0.7 : 0.4;
    const cnt = (x) => Math.round(x * k + (r.chance(0.5) ? 0.5 : 0));
    for (let i = 0, c = cnt(M.puff); i < c; i++) this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: n.x * 2 + r.range(-0.6, 0.6), vy: n.y * 2 + r.range(0, 1), vz: n.z * 2 + r.range(-0.6, 0.6), drag: 4, s0: 0.08, s1: M.puffS * 1.15, ease: true, vr: r.range(-0.6, 0.6), max: M.puffT * 1.25, r: M.col[0], gc: M.col[1], b: M.col[2], a: M.puffA });
    for (let i = 0, c = cnt(M.chips); i < c; i++) this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: n.x * 3.5 + r.range(-2.2, 2.2), vy: n.y * 3.5 + r.range(0.5, 3), vz: n.z * 3.5 + r.range(-2.2, 2.2), drag: 0.6, grav: 11, s0: M.chipS, s1: M.chipS * 0.7, max: r.range(0.45, 0.9), fadeIn: 0.02, f: 3, vr: r.range(-18, 18), r: M.chipC[0], gc: M.chipC[1], b: M.chipC[2], a: 1 });
    for (let i = 0, c = cnt(M.sparks); i < c; i++) this.add.spawn({ x: p.x, y: p.y, z: p.z, vx: n.x * M.sp + r.range(-3, 3), vy: n.y * M.sp + r.range(0, 3), vz: n.z * M.sp + r.range(-3, 3), grav: M.spG, s0: M.spS, s1: 0.015, max: r.range(0.2, M.spT), fadeIn: 0.01, r: M.spC[0], gc: M.spC[1], b: M.spC[2], a: 1 });
    if (M.puff && q >= 2) this.smoke.spawn({ x: p.x + n.x * 0.15, y: p.y + n.y * 0.15, z: p.z + n.z * 0.15, vx: n.x * 0.4, vy: 0.15, vz: n.z * 0.4, drag: 1.2, s0: 0.25, s1: M.puffS * 1.5, max: M.puffT * 2.4, fadeIn: 0.1, r: M.col[0], gc: M.col[1], b: M.col[2], a: M.puffA * 0.3 });
    if (kind === 'stone' || kind === 'concrete' || kind === 'metal') this.add.spawn({ x: p.x + n.x * 0.03, y: p.y + n.y * 0.03, z: p.z + n.z * 0.03, s0: 0.22, s1: 0.04, max: 0.06, fadeIn: 0.01, r: 1, gc: 0.85, b: 0.55, a: 0.8 });
    if ((kind === 'dust' || kind === 'sand') && n.y > 0.7) for (let i = 0; i < 4; i++) this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: r.range(-0.25, 0.25), vy: r.range(1.6, 3.4), vz: r.range(-0.25, 0.25), drag: 3.5, grav: 3, s0: 0.07, s1: 0.45, max: 0.75, r: M.col[0] * 0.85, gc: M.col[1] * 0.85, b: M.col[2] * 0.85, a: 0.65 });
    if (M.flash) this.lightFlash(p, M.flash, 0.05, 0xffd9a0, 5);
    if (M.decal) this.decal(p, n, kind);
  }
  decal(p, n, kind = 'stone') {
    const i = this.decalIdx++ % this.decalN; this.decals.count = Math.min(this.decalN, this.decals.count + 1);
    this._q.setFromUnitVectors(this._z, new THREE.Vector3(n.x, n.y, n.z)); const pic = kind === 'metal' ? 1 : kind === 'wood' ? 2 : kind === 'dust' || kind === 'sand' ? 3 : 0; this.decalPic.setX(i, pic); this.decalPic.needsUpdate = true; if (pic !== 2) this._q.multiply(new THREE.Quaternion().setFromAxisAngle(this._z, Math.random() * 6.28));
    const s = (0.75 + Math.random() * 0.6) * [1.55, 0.8, 1.15, 1.5][pic];
    this._m.compose(new THREE.Vector3(p.x + n.x * 0.01, p.y + n.y * 0.01, p.z + n.z * 0.01), this._q, new THREE.Vector3(s, s, s));
    this.decals.setMatrixAt(i, this._m); this.decals.instanceMatrix.needsUpdate = true;
  }
  bloodDecal(p, n) {
    if (!this.bloodN) return;
    const i = this.bloodIdx++ % this.bloodN; this.bloodDecals.count = Math.min(this.bloodN, this.bloodDecals.count + 1);
    this._q.setFromUnitVectors(this._z, new THREE.Vector3(n.x, n.y, n.z)); this._q.multiply(new THREE.Quaternion().setFromAxisAngle(this._z, Math.random() * 6.28));
    const s = 0.8 + Math.random() * 0.9;
    this._m.compose(new THREE.Vector3(p.x + n.x * 0.012, p.y + n.y * 0.012, p.z + n.z * 0.012), this._q, new THREE.Vector3(s, s, s));
    this.bloodDecals.setMatrixAt(i, this._m); this.bloodDecals.instanceMatrix.needsUpdate = true;
  }
  // brass casing ejected sideways off the weapon on every shot — bounded pool, purely cosmetic
  shell(pos, dir, floor = -1e9) {
    if (!this.shells.length) return;
    let right = this._shellRight || (this._shellRight = new THREE.Vector3());
    right.set(-dir.z, 0, dir.x); if (right.lengthSq() < 1e-6) right.set(1, 0, 0); right.normalize();
    const S = this.shells[this.shellIdx++ % this.shells.length];
    S.rest = false; S.m.visible = true; S.m.position.set(pos.x, pos.y, pos.z);
    const spd = 1.1 + Math.random() * 0.9;
    S.vel.set(right.x * spd - dir.x * 0.35 + (Math.random() - 0.5) * 0.2, 1.7 + Math.random() * 0.9, right.z * spd - dir.z * 0.35 + (Math.random() - 0.5) * 0.2);
    S.ang.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
    S.life = 0; S.floor = floor + 0.012; S.max = floor > -1e8 ? 3 + Math.random() : 1.1;
  }
  explosion(p, size = 1, floor = p.y) {
    const r = this.r;
    this.add.spawn({ x: p.x, y: p.y + 0.6, z: p.z, s0: 2.2 * size, s1: 6.5 * size, max: 0.12, fadeIn: 0.01, r: 1, gc: 0.92, b: 0.7, a: 1 });
    if (p.y - floor < 1.2) {
      const i = this.scorchIdx++ % 14; this.scorch.count = Math.min(14, this.scorch.count + 1);
      const s = 3.4 * size * (0.85 + r.next() * 0.3); this._m.compose(new THREE.Vector3(p.x, floor + 0.025 + (i % 7) * 0.001, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.next() * 6.28), new THREE.Vector3(s, 1, s));
      this.scorch.setMatrixAt(i, this._m); this.scorch.instanceMatrix.needsUpdate = true;
    }
    for (let k = 0, n = Math.min(this.chunks.length, Math.round(26 * size)); k < n; k++) {
      const C = this.chunks[this.cIdx++ % this.chunks.length]; const a = r.next() * 6.28, sp = r.range(2, 8) * Math.sqrt(size);
      C.p.set(p.x, Math.max(p.y, floor) + 0.15, p.z); C.v.set(Math.cos(a) * sp, r.range(3, 9), Math.sin(a) * sp);
      C.s = r.range(0.025, 0.1) * (k < 3 ? 1.6 : 1); C.floor = floor + C.s * 0.6; C.spin = r.range(-14, 14); C.rx = r.next() * 6; C.ry = r.next() * 6; C.life = 0; C.trail = 0; C.max = r.range(3.5, 6);
    }
    this.lightFlash(p, 40 * size, 0.25, 0xff9a40, 30);
const k = (settings.particles || 2) >= 2 ? 1 : 0.6; const y0 = Math.max(p.y, floor); this.smoke.floor = this.fire.floor = floor;
    // fireball: burning lumps that roll outwards and cool
    for (let i = 0; i < 16 * size * k; i++) { const a = r.next() * 6.283, e = r.next() * 1.3, sp = r.range(2, 7) * size; this.fire.spawn({ x: p.x + r.range(-0.4, 0.4), y: y0 + r.range(0.1, 0.9), z: p.z + r.range(-0.4, 0.4), vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp * 1.25 + 1, vz: Math.sin(a) * Math.cos(e) * sp, drag: 3.2, vr: r.range(-1.5, 1.5), s0: 1.1 * size, s1: r.range(2.6, 4.4) * size, ease: true, max: r.range(0.45, 1.0), fadeIn: 0.01, a: 1.3 }); }
    // black smoke that boils up after it
    for (let i = 0; i < 16 * size * k; i++) { const sh = r.range(0.75, 1.3); this.smoke.spawn({ x: p.x + r.range(-0.8, 0.8), y: y0 + r.range(0.2, 1.5), z: p.z + r.range(-0.8, 0.8), vx: r.range(-3.5, 3.5) * size, vy: r.range(1.5, 6), vz: r.range(-3.5, 3.5) * size, drag: 1.5, vr: r.range(-0.5, 0.5), s0: 1.2 * size, s1: r.range(4, 6.5) * size, ease: true, max: r.range(2.8, 5.5), fadeIn: 0.12, r: 0.17 * sh, gc: 0.145 * sh, b: 0.125 * sh, a: 0.95 }); }
    // earth thrown straight up in jets
    for (let i = 0; i < 12 * k; i++) { const a = r.next() * 6.283, sp = r.range(0.5, 2.6), up = r.range(5, 12) * Math.sqrt(size); this.smoke.spawn({ x: p.x, y: y0 + 0.2, z: p.z, vx: Math.cos(a) * sp, vy: up, vz: Math.sin(a) * sp, drag: 1.4, grav: 7, s0: 0.35, s1: r.range(1.2, 2.2), max: r.range(1.1, 1.9), fadeIn: 0.02, r: 0.3, gc: 0.23, b: 0.155, a: 0.95 }); }
    // the blast wave sweeping dust along the ground
    if (y0 - floor < 2) for (let i = 0, n = Math.round(20 * k); i < n; i++) { const a = (i + r.next()) / n * 6.283, sp = r.range(9, 13) * Math.sqrt(size); this.smoke.spawn({ x: p.x + Math.cos(a) * 0.8, y: floor + 0.25, z: p.z + Math.sin(a) * 0.8, vx: Math.cos(a) * sp, vy: r.range(0.1, 0.8), vz: Math.sin(a) * sp, drag: 2.3, vr: r.range(-1, 1), s0: 0.5, s1: r.range(2.2, 3.4), ease: true, max: r.range(1.6, 3), fadeIn: 0.03, r: 0.46, gc: 0.385, b: 0.29, a: 0.55 }); }
    for (let i = 0; i < 34 * k; i++) this.add.spawn({ x: p.x, y: y0 + 0.3, z: p.z, vx: r.range(-14, 14), vy: r.range(3, 15), vz: r.range(-14, 14), grav: 14, drag: 0.4, s0: 0.11, s1: 0.04, max: r.range(0.5, 1.5), fadeIn: 0.01, r: 1, gc: 0.7, b: 0.3, a: 1 });
    for (let i = 0; i < 5 * k; i++) { const C = this.chunks.length && this.chunks[(this.cIdx - 1 - i + this.chunks.length * 9) % this.chunks.length]; if (C) C.trail = 1.1; }
    this.smoke.floor = this.fire.floor = -1e6;
  }
  smokeGrenade(p) { this.emitters.push({ x: p.x, y: p.y, z: p.z, rate: 14, t: 0, dur: 16, kind: 'smokegren', acc: 0 }); }
  addSmokeColumn(s) { this.onSmoke?.(s); this.emitters.push({ ...s, rate: s.column ? 5 : 3, t: 0, dur: 1e9, kind: s.column ? 'column' : 'small', acc: 0 }); }
  addFire(p) { this.emitters.push({ x: p.x, y: p.y, z: p.z, rate: 24, t: 0, dur: 1e9, kind: 'fire', acc: 0 }); }
  update(dt, camPos) {
    const r = this.r;
    for (const e of this.emitters) {
      e.t += dt; if (e.t > e.dur) continue;
      const d2 = (e.x - camPos.x) ** 2 + (e.z - camPos.z) ** 2; if (d2 > 260 * 260 && e.kind !== 'column') continue;
      e.acc += dt * e.rate * (settings.particles >= 2 ? 1 : 0.5);
      this.smoke.floor = this.fire.floor = e.y - (e.kind === 'column' ? 2 : 0.05);
      while (e.acc > 1) {
        e.acc -= 1;
        if (e.kind === 'column') this.smoke.spawn({ x: e.x + r.range(-1, 1), y: e.y, z: e.z + r.range(-1, 1), vx: 0.8 + r.range(-0.3, 0.3), vy: r.range(2.5, 4), vz: r.range(-0.3, 0.3), drag: 0.05, s0: 3 * e.s, s1: 12 * e.s, max: 14, fadeIn: 0.05, r: 0.13, gc: 0.12, b: 0.11, a: 0.6 });
        else if (e.kind === 'small') this.smoke.spawn({ x: e.x + r.range(-0.3, 0.3), y: e.y, z: e.z + r.range(-0.3, 0.3), vx: 0.4, vy: r.range(0.8, 1.5), vz: 0, drag: 0.1, s0: 0.6 * e.s, s1: 4 * e.s, max: 6, r: 0.16, gc: 0.15, b: 0.14, a: 0.5 });
        else if (e.kind === 'smokegren') this.smoke.spawn({ x: e.x + r.range(-0.5, 0.5), y: e.y + 0.3, z: e.z + r.range(-0.5, 0.5), vx: r.range(-1.6, 1.6), vy: r.range(0.3, 1.2), vz: r.range(-1.6, 1.6), drag: 0.6, s0: 1.2, s1: 5.5, max: 9, fadeIn: 0.05, r: 0.86, gc: 0.86, b: 0.84, a: 0.85 });
        else if (e.kind === 'fire') {
          this.fire.spawn({ x: e.x + r.range(-0.4, 0.4), y: e.y + 0.1, z: e.z + r.range(-0.4, 0.4), vx: r.range(-0.15, 0.35), vy: r.range(1.2, 2.6), vz: r.range(-0.2, 0.2), vr: r.range(-1.4, 1.4), s0: r.range(0.7, 1.1), s1: 0.45, max: r.range(0.55, 1.05), fadeIn: 0.12, a: 1.1 });
          if (r.chance(0.12)) this.add.spawn({ x: e.x + r.range(-0.4, 0.4), y: e.y + 0.4, z: e.z + r.range(-0.4, 0.4), vx: r.range(-0.4, 0.9), vy: r.range(1.8, 3.8), vz: r.range(-0.5, 0.5), drag: 0.4, s0: 0.03, s1: 0.012, max: r.range(0.9, 2), fadeIn: 0.05, r: 1, gc: 0.55, b: 0.18, a: 1 });
          if (r.chance(0.16)) this.smoke.spawn({ x: e.x + r.range(-0.3, 0.3), y: e.y + 1.3, z: e.z + r.range(-0.3, 0.3), vx: 0.4, vy: r.range(1.2, 2), vz: 0, drag: 0.1, vr: r.range(-0.4, 0.4), s0: 0.6, s1: 2.6, max: 3.2, fadeIn: 0.2, r: 0.1, gc: 0.09, b: 0.08, a: 0.45 });
        }
      }
    }
    this.smoke.floor = this.fire.floor = -1e6;
    this.emitters = this.emitters.filter(e => e.t <= e.dur);
    for (const T of this.tracers) {
      if (!T.m.visible) continue; T.t += dt * T.speed; if (T.t > T.len) { T.m.visible = false; continue; }
      const seg = Math.min(3.5, T.t); T.m.position.copy(T.from).addScaledVector(T.dir, T.t); T.m.lookAt(T.m.position.clone().add(T.dir)); T.m.scale.set(1, 1, seg);
    }
    for (const L of this.lights) { if (L.life > 0) { L.life -= dt; L.l.intensity = Math.max(0, L.I * (L.life / L.max)); } else L.l.intensity = 0; }
    for (const S of this.shells) {
      if (!S.m.visible) continue;
      S.life += dt; if (S.life >= S.max) { S.m.visible = false; continue; }
      if (S.rest) continue;
      S.vel.y -= 7.5 * dt;
      S.m.position.addScaledVector(S.vel, dt);
      S.m.rotation.x += S.ang.x * dt; S.m.rotation.y += S.ang.y * dt; S.m.rotation.z += S.ang.z * dt;
      if (S.m.position.y < S.floor) { S.m.position.y = S.floor; if (S.vel.y < -0.9) { S.vel.y *= -0.35; S.vel.x *= 0.5; S.vel.z *= 0.5; S.ang.multiplyScalar(0.6); } else { S.rest = true; S.m.rotation.set(Math.PI / 2, S.m.rotation.y, 0); } }
    }
    if (this.dustOn && camPos) {
      this.dustAcc += dt * 2.6;
      while (this.dustAcc > 1) {
        this.dustAcc -= 1;
        const a = r.next() * Math.PI * 2, rad = 2 + r.next() * 6;
        this.smoke.spawn({ x: camPos.x + Math.cos(a) * rad, y: camPos.y + r.range(-0.5, 2.2), z: camPos.z + Math.sin(a) * rad,
          vx: r.range(-0.08, 0.08), vy: r.range(0.03, 0.1), vz: r.range(-0.08, 0.08), drag: 0.15,
          s0: 0.015 + r.next() * 0.02, s1: 0.02 + r.next() * 0.03, max: r.range(5, 9), fadeIn: 0.15, r: 0.92, gc: 0.88, b: 0.78, a: 0.12 });
      }
    }
    let moved = false;
    for (const C of this.chunks) {
      if (C.life >= C.max) continue; C.life += dt; moved = true;
      if (C.trail > 0) { C.trail -= dt; if (r.chance(dt * 28)) this.smoke.spawn({ x: C.p.x, y: C.p.y, z: C.p.z, vy: 0.2, s0: 0.12, s1: 0.75, ease: true, max: 1.3, fadeIn: 0.02, r: 0.2, gc: 0.17, b: 0.14, a: 0.7 }); }
      if (C.spin !== 0 || C.p.y > C.floor) {
        C.v.y -= 14 * dt; C.p.addScaledVector(C.v, dt); C.rx += C.spin * dt; C.ry += C.spin * 0.7 * dt;
        if (C.p.y < C.floor) { C.p.y = C.floor; if (C.v.y < -1.5) { C.v.y *= -0.3; C.v.x *= 0.55; C.v.z *= 0.55; C.spin *= 0.5; } else { C.v.set(0, 0, 0); C.spin = 0; } }
      }
      const s = C.life >= C.max ? 0 : C.s * Math.min(1, (C.max - C.life) * 1.5);
      this._cq = this._cq || new THREE.Quaternion(); this._ce = this._ce || new THREE.Euler(); this._cq.setFromEuler(this._ce.set(C.rx, C.ry, 0));
      this._cs = this._cs || new THREE.Vector3(); this._m.compose(C.p, this._cq, this._cs.set(s, s * 0.7, s * 0.85)); this.chunkMesh.setMatrixAt(C.i, this._m);
    }
    if (moved) this.chunkMesh.instanceMatrix.needsUpdate = true;
    this.lightSmoke(); this.fire.update(dt, this.scene);
    this.smoke.update(dt, this.scene); this.add.update(dt, this.scene); this.flashP.update(dt, this.scene);
  }
  // the light the smoke sees: the sun and sky of this mission, and whichever flash is still burning
  lightSmoke() {
    if (!this.sunL) for (const c of this.scene.children) { if (c.isHemisphereLight) this.skyL = c; else if (c.isDirectionalLight && !this.sunL) this.sunL = c; }
    const U = this.smoke.mat.uniforms, V = this.camera.matrixWorldInverse; const S = this.sunL, K = this.skyL;
    if (S) { this._sv = this._sv || new THREE.Vector3(); U.sunV.value.copy(S.position).sub(S.target.position).transformDirection(V); U.sunC.value.copy(S.color).multiplyScalar(Math.min(1.05, S.intensity * 0.33)); }
    if (K) U.skyC.value.copy(K.color).lerp(K.groundColor, 0.35).multiplyScalar(Math.min(0.75, K.intensity * 0.75));
    let L = null; for (const q of this.lights) if (q.life > 0 && (!L || q.l.intensity > L.l.intensity)) L = q;
    if (L) { const v = (this._fv = this._fv || new THREE.Vector3()).copy(L.l.position).applyMatrix4(V); U.flV.value.set(v.x, v.y, v.z, Math.min(6, L.l.intensity * 0.35)); U.flC.value.copy(L.l.color); } else U.flV.value.w = 0;
  }
  // smoke volumes for AI vision blocking
  smokeBlocks(ax, az, bx, bz) {
    for (const e of this.emitters) {
      if (e.kind !== 'smokegren' || e.t < 1.2 || e.t > e.dur - 1) continue;
      const dx = bx - ax, dz = bz - az; const L2 = dx * dx + dz * dz; const t = Math.max(0, Math.min(1, ((e.x - ax) * dx + (e.z - az) * dz) / L2));
      const px = ax + dx * t, pz = az + dz * t; if ((px - e.x) ** 2 + (pz - e.z) ** 2 < 25) return true;
    }
    return false;
  }
  dispose() { this.scene.remove(this.blob); this.blob.dispose(); this.scene.remove(this.chunkMesh, this.scorch); this.chunkMesh.dispose(); this.scorch.dispose(); this.scene.remove(this.fire.mesh, this.smoke.mesh, this.add.mesh, this.flashP.mesh, this.decals, this.bloodDecals); for (const T of this.tracers) this.scene.remove(T.m); for (const L of this.lights) this.scene.remove(L.l); for (const S of this.shells) this.scene.remove(S.m); }
}
