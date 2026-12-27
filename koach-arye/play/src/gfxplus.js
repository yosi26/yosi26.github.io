// Picture upgrade shared by every mission: soft sun shadows, per-pixel haze that glows toward the sun, fine surface detail
// and contact shade around houses. Works by extending the shader building blocks before any material is compiled, so that
// every surface in the game gets it, on the PC and on the phone (the phone path is lighter).
import * as THREE from 'three';
import { geoPreset } from './settings.js';

// ---- values shared by all materials (plain objects: three passes them on by reference instead of copying them) ----
export const FX = { sun: { x: 0, y: 1, z: 0 }, glow: { r: 0, g: 0, b: 0, x: 0, y: 0, z: 0 } };
export const clock = { value: 0 };
const occ = { value: null }, occB = { value: new THREE.Vector4(0, 0, 1, 0) }, detail = { value: null }, detK = { value: 1 };

// ---------------- haze ----------------
const C = THREE.ShaderChunk;
C.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying vec3 vFogRay;\n#endif';
C.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tvFogRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n#endif';
C.fog_pars_fragment = `#ifdef USE_FOG
	uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogRay; uniform vec3 kaSun; uniform vec3 kaGlow;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear; uniform float fogFar;
	#endif
#endif`;
C.fog_fragment = `#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogL = length( vFogRay ); float fogFactor = 1.0 - exp( - fogDensity * fogDensity * fogL * fogL );
	#else
		float fogL = vFogDepth; float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	float fogS = max( dot( vFogRay, kaSun ) / max( fogL, 0.001 ), 0.0 ), fogS2 = fogS * fogS, fogS5 = fogS2 * fogS2 * fogS, fogS7 = fogS5 * fogS2, fogS28 = fogS7 * fogS7; fogS28 *= fogS28;
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor + kaGlow * ( fogS5 * 0.45 + fogS28 * 0.4 ), fogFactor );
#endif`;
for (const k of ['basic', 'lambert', 'phong', 'standard', 'physical', 'toon', 'matcap', 'points', 'sprite']) { const s = THREE.ShaderLib[k]; if (s?.uniforms) { s.uniforms.kaSun = { value: FX.sun }; s.uniforms.kaGlow = { value: FX.glow }; } }

// ---------------- sun shadows ----------------
// shadowRadius carries "one metre in shadow-map units". Low presets: 9 taps on a disc turned per pixel (was 17 on a fixed grid);
// high presets: the edge gets softer with the distance to whatever throws the shadow.
{
  const src = C.shadowmap_pars_fragment; const a = src.indexOf('float getShadow('); let i = src.indexOf('{', a), d = 0; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}' && --d === 0) break; }
  C.shadowmap_pars_fragment = src.slice(0, a) + `
	float kaTurn( vec2 p ) { return 6.2831853 * fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
	vec2 kaDisc( float i, float n, float t ) { float r = sqrt( ( i + 0.5 ) / n ), a = i * 2.39996323 + t; return r * vec2( cos( a ), sin( a ) ); }
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		shadowCoord.xyz /= shadowCoord.w; shadowCoord.z += shadowBias;
		if ( shadowCoord.x <= 0.0 || shadowCoord.x >= 1.0 || shadowCoord.y <= 0.0 || shadowCoord.y >= 1.0 || shadowCoord.z > 1.0 ) return 1.0;
		float t = kaTurn( gl_FragCoord.xy ), texel = 1.0 / shadowMapSize.x, shadow = 0.0;
		#if defined( SHADOWMAP_TYPE_PCF_SOFT )
			float sum = 0.0, cnt = 0.0; float reach = max( 0.55 * shadowRadius, 3.0 * texel );
			for ( int i = 0; i < 9; i ++ ) { float z = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + kaDisc( float( i ), 9.0, t ) * reach ) ); if ( z < shadowCoord.z ) { sum += z; cnt += 1.0; } }
			if ( cnt < 0.5 ) return 1.0;
			float gap = ( shadowCoord.z - sum / cnt ) * 299.0;
			float rad = clamp( gap * 0.03, 0.02, 0.5 ) * shadowRadius; rad = max( rad, 1.3 * texel );
			for ( int i = 0; i < 14; i ++ ) shadow += texture2DCompare( shadowMap, shadowCoord.xy + kaDisc( float( i ), 14.0, t ) * rad, shadowCoord.z );
			shadow /= 14.0;
		#else
			float rad = max( 0.045 * shadowRadius, 1.25 * texel );
			float kc = cos( t ) * rad, ks = sin( t ) * rad; mat2 kr = mat2( kc, ks, - ks, kc );
			shadow += texture2DCompare( shadowMap, shadowCoord.xy + kr * vec2( 0.28868, 0.00000 ), shadowCoord.z ); shadow += texture2DCompare( shadowMap, shadowCoord.xy + kr * vec2( -0.36868, 0.33775 ), shadowCoord.z ); shadow += texture2DCompare( shadowMap, shadowCoord.xy + kr * vec2( 0.05643, -0.64303 ), shadowCoord.z ); shadow += texture2DCompare( shadowMap, shadowCoord.xy + kr * vec2( 0.46470, 0.60612 ), shadowCoord.z ); shadow += texture2DCompare( shadowMap, shadowCoord.xy + kr * vec2( -0.85279, -0.15085 ), shadowCoord.z ); shadow += texture2DCompare( shadowMap, shadowCoord.xy + kr * vec2( 0.80783, -0.51388 ), shadowCoord.z );
			shadow /= 6.0;
		#endif
		vec2 e = min( shadowCoord.xy, 1.0 - shadowCoord.xy ); shadow = mix( 1.0, shadow, smoothstep( 0.0, 0.06, min( e.x, e.y ) ) );   // no hard line where the shadow map ends
		return mix( 1.0, shadow, shadowIntensity );
	}` + src.slice(i + 1);
}

// ---------------- surfaces ----------------
// fine grain: r,g = slope of the relief, b = tone. One small tiling texture for everything, laid out in the world, so that walls and
// ground stay crisp when you stand next to them no matter how large their own picture is stretched.
function detailTexture(S = 256) {
  let seed = 90210; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const h = new Float32Array(S * S);
  for (let P = 8, amp = 0.5; P <= 128; P *= 2, amp *= 0.72) { const g = new Float32Array(P * P); for (let i = 0; i < g.length; i++) g[i] = rnd();
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const fx = x / S * P, fy = y / S * P, x0 = fx | 0, y0 = fy | 0; let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); const x1 = (x0 + 1) % P, y1 = (y0 + 1) % P; h[y * S + x] += amp * ((g[y0 * P + x0] * (1 - tx) + g[y0 * P + x1] * tx) * (1 - ty) + (g[y1 * P + x0] * (1 - tx) + g[y1 * P + x1] * tx) * ty); } }
  let mn = 1e9, mx = -1e9; for (const v of h) { mn = Math.min(mn, v); mx = Math.max(mx, v); } for (let i = 0; i < h.length; i++) h[i] = (h[i] - mn) / (mx - mn);
  const d = new Uint8Array(S * S * 4); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, gx = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], gy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]; d[i * 4] = 128 + Math.max(-127, Math.min(127, gx * 620)); d[i * 4 + 1] = 128 + Math.max(-127, Math.min(127, gy * 620)); d[i * 4 + 2] = h[i] * 255; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// contact shade: the ground plan of everything solid, blurred. r = how built-up it is here, g = height of the ground
export function bakeOcclusion(world) {
  const B = world.bounds; const w = B.maxX - B.minX, d = B.maxZ - B.minZ; const N = 512, sx = w / N, sz = d / N; const a = new Float32Array(N * N);
  for (const b of world.boxes) {
    if (!b.solid || b.maxY - b.minY < 0.35) continue; const x0 = (b.minX - B.minX) / sx, x1 = (b.maxX - B.minX) / sx, z0 = (b.minZ - B.minZ) / sz, z1 = (b.maxZ - B.minZ) / sz;
    const gy = world.h((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2); if (b.minY > gy + 0.7 || b.maxY < gy + 0.35) continue; const k = Math.min(1, (b.maxY - gy) / 1.4);
    for (let j = Math.max(0, Math.floor(z0)); j < Math.min(N, Math.ceil(z1)); j++) for (let i = Math.max(0, Math.floor(x0)); i < Math.min(N, Math.ceil(x1)); i++) { const c = Math.min(1, Math.min(i + 1, x1) - Math.max(i, x0)) * Math.min(1, Math.min(j + 1, z1) - Math.max(j, z0)); const q = j * N + i; if (c * k > a[q]) a[q] = c * k; }
  }
  const blur = (src, r) => { const t = new Float32Array(N * N), o = new Float32Array(N * N); const run = (s, q, st, ln) => { for (let l = 0; l < N; l++) { let sum = 0; const at = i => s[l * ln + Math.max(0, Math.min(N - 1, i)) * st]; for (let i = -r; i <= r; i++) sum += at(i); for (let i = 0; i < N; i++) { q[l * ln + i * st] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } } }; run(src, t, 1, N); run(t, o, N, 1); return o; };
  const px = 1 / Math.max(sx, 0.2); const n1 = blur(blur(a, Math.max(1, Math.round(0.35 * px))), Math.max(1, Math.round(0.35 * px))), n2 = blur(blur(a, Math.max(1, Math.round(1.6 * px))), Math.max(1, Math.round(1.6 * px)));
  const out = new Uint16Array(N * N * 4), hf = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = j * N + i; out[q * 4] = hf(Math.min(1, n1[q] * 0.75 + n2[q] * 0.6)); out[q * 4 + 1] = hf(world.h(B.minX + (i + 0.5) * sx, B.minZ + (j + 0.5) * sz)); out[q * 4 + 3] = hf(1); }
  occ.value?.dispose(); const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; occ.value = t; occB.value.set(B.minX, B.minZ, 1 / w, 1 / d);
}

const PARS = 'varying vec3 vKW; varying vec3 vKN; uniform sampler2D kaOcc; uniform vec4 kaOccB; uniform sampler2D kaDetail; uniform float kaDetK;\nvec3 kaD1 = vec3( 0.5 ); float kaNear = 0.0; vec2 kaG = vec2( 0.0 );\n';
const COLOR = `
{
  vec3 kn = abs( vKN ); vec2 kuv = kn.y > max( kn.x, kn.z ) ? vKW.xz : ( kn.x > kn.z ? vKW.zy : vKW.xy );
  float kd = distance( vKW, cameraPosition ); kaNear = 1.0 - smoothstep( 6.0, 26.0, kd );
  vec3 k1 = texture2D( kaDetail, kuv * 0.83 ).rgb; kaD1 = k1;
#ifdef KALITE
  vec3 k0 = vec3( 0.5 );
#else
  vec3 k0 = texture2D( kaDetail, kuv * 0.061 + 0.37 ).rgb;
#endif
  float ktone = ( k1.b - 0.5 ) * 0.30 * kaNear * kaDetK + ( k0.b - 0.5 ) * 0.13;
  diffuseColor.rgb *= 1.0 + ktone;
  vec2 g = texture2D( kaOcc, ( vKW.xz - kaOccB.xy ) * kaOccB.zw ).rg; kaG = g;
}
`;
// indirect light only: a sunlit wall stays sunlit, its foot and the ground next to it lose sky light
const AO = `
{ float kh = max( vKW.y - kaG.y, 0.0 ); float up = smoothstep( 0.3, 0.8, vKN.y );
  float ka = 1.0 - clamp( kaG.x, 0.0, 1.0 ) * mix( 0.55 * exp( - kh * 0.9 ), 0.85 * exp( - kh * 1.6 ), up );
  reflectedLight.indirectDiffuse *= ka; reflectedLight.indirectSpecular *= ka; reflectedLight.directDiffuse *= mix( 1.0, ka, 0.35 ); }
`;
const NORMAL = `
{ vec3 kn = abs( vKN ); vec2 s = ( kaD1.rg - 0.5 ) * 0.62 * kaNear * kaDetK; vec3 wd = kn.y > max( kn.x, kn.z ) ? vec3( s.x, 0.0, s.y ) : ( kn.x > kn.z ? vec3( 0.0, s.y, s.x ) : vec3( s.x, s.y, 0.0 ) );
  normal = normalize( normal - ( viewMatrix * vec4( wd, 0.0 ) ).xyz ); }
`;
// add the surface detail to a standard material. extra(sh) can go on editing the shader
export function surface(m, { extra = null, key = '', k = 1 } = {}) {
  void k; const lite = geoPreset() === 'mobile' || geoPreset() === 'low'; detail.value ||= detailTexture();
  if (!occ.value) { const t = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true; occ.value = t; }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.kaOcc = occ; sh.uniforms.kaOccB = occB; sh.uniforms.kaDetail = detail; sh.uniforms.kaDetK = detK;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKW; varying vec3 vKN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 kp = vec4( transformed, 1.0 ); vec3 kq = objectNormal;
  #ifdef USE_INSTANCING
    kp = instanceMatrix * kp; kq = mat3( instanceMatrix ) * kq;
  #endif
  vKW = ( modelMatrix * kp ).xyz; vKN = normalize( mat3( modelMatrix ) * kq ); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + COLOR)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + NORMAL)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + AO);
    if (lite) sh.fragmentShader = '#define KALITE\n' + sh.fragmentShader;
    extra?.(sh);
  };
  m.customProgramCacheKey = () => 'surf1' + key + (lite ? 'l' : ''); m.userData.surface = true; return m;
}
export const setDetail = (k) => { detK.value = k; };

// far hills: rock, dry grass, scrub and the stone terraces of the mountain ridge instead of one flat colour
export function hillside(m) {
  return surface(m, { key: 'hill', extra: (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{ vec3 hn = abs( vKN ); vec2 hp = hn.y > 0.62 ? vKW.xz : ( hn.x > hn.z ? vKW.zy : vKW.xy );
  vec3 a = texture2D( kaDetail, hp * 0.0023 ).rgb, b = texture2D( kaDetail, hp * 0.011 + 0.3 ).rgb, c = texture2D( kaDetail, hp * 0.057 + 0.7 ).rgb;
  float slope = 1.0 - clamp( vKN.y, 0.0, 1.0 ); vec3 soil = diffuseColor.rgb;
  soil = mix( soil, vec3( 0.36, 0.33, 0.18 ), smoothstep( 0.42, 0.62, a.b * 0.6 + b.b * 0.4 ) * 0.6 );          // dry grass
  soil = mix( soil, vec3( 0.50, 0.46, 0.39 ), smoothstep( 0.5, 0.7, b.b * 0.5 + c.b * 0.5 + slope * 0.12 ) * 0.75 );   // bare limestone
  float ty = vKW.y * 0.24 + a.b * 2.4 + b.b * 0.5, tf = fract( ty ); float terr = smoothstep( 0.0, 0.08, tf ) * ( 1.0 - smoothstep( 0.16, 0.26, tf ) );
  soil = mix( soil, soil * 0.62, terr * smoothstep( 0.4, 0.55, a.b ) * 0.8 );                                     // terrace walls and their shade
  float e = texture2D( kaDetail, hp * 0.16 + 0.1 ).b; float bush = smoothstep( 0.58, 0.64, e * 0.5 + c.b * 0.28 + b.b * 0.22 ); soil = mix( soil, vec3( 0.115, 0.12, 0.06 ), bush * 0.8 );      // scrub
  diffuseColor.rgb = soil * ( 0.74 + 0.26 * c.b + 0.24 * e ); }
`).replace('#include <lights_fragment_begin>', '{ vec3 hn = abs( vKN ); vec2 hp = hn.y > 0.62 ? vKW.xz : ( hn.x > hn.z ? vKW.zy : vKW.xy ); vec2 hs = ( texture2D( kaDetail, hp * 0.011 + 0.3 ).rg - 0.5 ) * 0.9 + ( texture2D( kaDetail, hp * 0.057 + 0.7 ).rg - 0.5 ) * 0.7; normal = normalize( normal - ( viewMatrix * vec4( hs.x, 0.0, hs.y, 0.0 ) ).xyz ); }\n#include <lights_fragment_begin>');
  } });
}

// ---------------- plants ----------------
// a cluster of leaves (or needles) with gaps, drawn once and used by every bush and tree
const leafTex = {};
function leafTexture(kind) {
  if (leafTex[kind]) return leafTex[kind]; const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); let seed = kind === 'needles' ? 5 : 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = kind === 'needles' ? 420 : 520;
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * S * 0.41, px = S / 2 + Math.cos(a) * d, py = S / 2 + Math.sin(a) * d, v = 95 + 150 * (i / n) * (0.6 + rnd() * 0.4) | 0;
    x.save(); x.translate(px, py); x.fillStyle = `rgb(${v},${Math.min(255, v + 6)},${v - 14})`;
    if (kind === 'needles') { x.rotate(a + (rnd() - 0.5) * 1.1); x.fillRect(-2, -1.6, 24 + rnd() * 12, 3.4); }
    else { x.rotate(rnd() * 6.283); const l = 5.5 + rnd() * 5; x.beginPath(); x.ellipse(0, 0, l, l * 0.46, 0, 0, 6.283); x.fill(); x.strokeStyle = `rgba(30,40,20,0.22)`; x.lineWidth = 1; x.beginPath(); x.moveTo(-l, 0); x.lineTo(l, 0); x.stroke(); }
    x.restore();
  }
  // colour of the transparent parts = leaf colour, otherwise the smaller mipmaps get a dark rim
  const im = x.getImageData(0, 0, S, S), q = im.data; for (let i = 0; i < q.length; i += 4) if (q[i + 3] < 128) { q[i] = 150; q[i + 1] = 156; q[i + 2] = 138; if (!q[i + 3]) q[i + 3] = 1; } x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return (leafTex[kind] = t);
}
export function leafMat(kind) {
  const m = new THREE.MeshStandardMaterial({ map: leafTexture(kind), vertexColors: true, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.kaTime = clock;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float kaTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz += vec2( sin( kaTime * 1.7 + position.x * 0.9 + position.y * 2.0 ), cos( kaTime * 1.3 + position.z * 0.8 + position.y * 1.6 ) ) * 0.028;');
    // lit as one round plant and not as flat cards; the sun shines through the leaves a little
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= 0.55 + 0.6 * clamp( normal.y * 0.5 + 0.6, 0.0, 1.0 );\n#if NUM_DIR_LIGHTS > 0\n{ float through = pow( max( dot( - normalize( vViewPosition ), directionalLights[ 0 ].direction ), 0.0 ), 3.0 ); reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[ 0 ].color * through * 0.10; }\n#endif');
  };
  m.customProgramCacheKey = () => 'leaf1'; return m;
}
// cards of leaves all over a solid shape; returns the cards (the shape itself stays inside as a dark core). Own random numbers: the
// level's generator must give the same map to every player whether or not plants are drawn richly.
export function leafCards(geo, n, size, tall = false) {
  const g = geo.index ? geo.toNonIndexed() : geo; const P = g.attributes.position; const T = P.count / 3; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Vector3();
  geo.computeBoundingBox(); geo.boundingBox.getCenter(M); const sz = geo.boundingBox.getSize(new THREE.Vector3());
  let seed = (Math.abs(Math.round(M.x * 131 + M.y * 57 + M.z * 977)) % 2147483000) + 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; rnd(); rnd();
  const cum = []; let tot = 0; for (let i = 0; i < T; i++) { a.fromBufferAttribute(P, i * 3); b.fromBufferAttribute(P, i * 3 + 1); c.fromBufferAttribute(P, i * 3 + 2); tot += b.clone().sub(a).cross(c.clone().sub(a)).length(); cum.push(tot); }
  n = Math.max(6, Math.min(90, Math.round(n * tot * 0.5 / (size * size)))); // as many cards as the surface needs
  const put = []; const pos = new Float32Array(n * 18), nor = new Float32Array(n * 18), uv = new Float32Array(n * 12); const U = new THREE.Vector3(), W = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    // evenly spread: of seven places the one farthest from the leaves already there
    let best = -1; for (let e = 0; e < 7; e++) {
      const r = rnd() * tot; let t = 0; while (t < T - 1 && cum[t] < r) t++; a.fromBufferAttribute(P, t * 3); b.fromBufferAttribute(P, t * 3 + 1); c.fromBufferAttribute(P, t * 3 + 2);
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } q.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
      let d = 1e9; for (let k = 0; k < put.length; k++) d = Math.min(d, q.distanceToSquared(put[k])); if (d > best) { best = d; p.copy(q); }
    } put.push(p.clone());
    N.set((p.x - M.x) / (sz.x || 1), (p.y - M.y) / (sz.y || 1) * 0.8 + 0.12, (p.z - M.z) / (sz.z || 1)); if (tall) N.y = Math.min(N.y, Math.hypot(N.x, N.z) * 0.6 + 0.02); N.normalize(); // tall shapes: no flat lid on the tip
    // a card stands across the surface, turned at random
    U.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(N).normalize(); W.copy(N).cross(U).addScaledVector(N, (rnd() - 0.5) * 1.5).normalize(); let s = size * (0.75 + rnd() * 0.5) * 0.5; if (tall) s *= 1 - 0.6 * Math.max(0, (p.y - M.y) / sz.y + 0.15); p.addScaledVector(N, -s * 0.25);
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    cs.forEach(([cu, cv], k) => { q.copy(p).addScaledVector(U, cu * s).addScaledVector(W, cv * s); const o = (i * 6 + k) * 3; pos[o] = q.x; pos[o + 1] = q.y; pos[o + 2] = q.z; const nx = N.x + (q.x - p.x) * 0.5, ny = N.y + (q.y - p.y) * 0.5, nz = N.z + (q.z - p.z) * 0.5, l = Math.hypot(nx, ny, nz) || 1; nor[o] = nx / l; nor[o + 1] = ny / l; nor[o + 2] = nz / l; uv[(i * 6 + k) * 2] = (cu + 1) / 2; uv[(i * 6 + k) * 2 + 1] = (cv + 1) / 2; });
  }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return out;
}
// ground of canyons and slopes: on steep parts the picture is laid on from the side, so that cliffs show rock instead of long smears
export function cliffs(m) {
  return surface(m, { key: 'cliff', extra: (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
{ vec3 cw = pow( abs( normalize( vKN ) ), vec3( 5.0 ) ); cw /= cw.x + cw.y + cw.z; vec4 cc = vec4( 0.0 );
  vec2 gx = dFdx( vKW.xz ), gy = dFdy( vKW.xz ), hx = dFdx( vKW.zy ), hy = dFdy( vKW.zy ), kx = dFdx( vKW.xy ), ky = dFdy( vKW.xy );
  if ( cw.y > 0.02 ) cc += textureGrad( map, vKW.xz * 0.2, gx * 0.2, gy * 0.2 ) * cw.y;
  if ( cw.x > 0.02 ) cc += textureGrad( map, vKW.zy * 0.17, hx * 0.17, hy * 0.17 ) * cw.x;
  if ( cw.z > 0.02 ) cc += textureGrad( map, vKW.xy * 0.17, kx * 0.17, ky * 0.17 ) * cw.z;
  diffuseColor *= cc / max( cw.x * step( 0.02, cw.x ) + cw.y * step( 0.02, cw.y ) + cw.z * step( 0.02, cw.z ), 0.01 );
  // layers of rock in the steep faces
  float st = 1.0 - smoothstep( 0.45, 0.8, abs( vKN.y ) ); vec2 l1 = vec2( ( vKW.x + vKW.z ) * 0.012, vKW.y * 0.16 ), l2 = vec2( ( vKW.x - vKW.z ) * 0.05, vKW.y * 0.55 ), l1x = dFdx( l1 ), l1y = dFdy( l1 ), l2x = dFdx( l2 ), l2y = dFdy( l2 );
  if ( st > 0.01 ) { float lay = textureGrad( kaDetail, l1, l1x, l1y ).b, fine = textureGrad( kaDetail, l2, l2x, l2y ).b;
  diffuseColor.rgb *= 1.0 + st * ( ( lay - 0.5 ) * 0.75 + ( fine - 0.5 ) * 0.45 ); } }
`).replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * smoothstep( 0.55, 0.85, vKN.y );'));
  } });
}
// ---------------- people ----------------
// cloth gets a fine weave up close, skin lets warm light through at the edge of the shade, and the sky lifts the shaded side so faces never go black
export function person(m) {
  if (!m || m.userData.person || !m.isMeshStandardMaterial) return m; m.userData.person = true; const lite = geoPreset() === 'mobile' || geoPreset() === 'low'; detail.value ||= detailTexture();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.kaDetail = detail;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 kpW;').replace('#include <project_vertex>', '#include <project_vertex>\nkpW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 kpW; uniform sampler2D kaDetail; float kpSkin = 0.0; vec3 kpD = vec3( 0.5 ); float kpN = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
{ vec3 c = diffuseColor.rgb; float mx = max( c.r, max( c.g, c.b ) ) + 1e-4; float sat = ( mx - min( c.r, min( c.g, c.b ) ) ) / mx; kpSkin = smoothstep( 0.24, 0.42, sat ) * ( 1.0 - smoothstep( 0.86, 0.95, sat ) ) * smoothstep( 0.13, 0.3, c.r ) * smoothstep( 1.22, 1.5, c.r / ( c.g + 1e-4 ) ) * smoothstep( 1.0, 1.2, c.g / ( c.b + 1e-4 ) );
  kpN = 1.0 - smoothstep( 2.5, 9.0, distance( kpW, cameraPosition ) ); if ( kpN > 0.0 ) { kpD = texture2D( kaDetail, vMapUv * 21.0 ).rgb; vec3 k2 = texture2D( kaDetail, vMapUv * 63.0 ).rgb; kpD = mix( kpD, k2, 0.5 ); float a = kpN * mix( 0.62, 0.16, kpSkin ); diffuseColor.rgb *= 1.0 + ( kpD.b - 0.5 ) * a; } }
#endif`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec2 s = ( kpD.rg - 0.5 ) * kpN * mix( 0.7, 0.2, kpSkin ); normal = normalize( normal + vec3( s, 0.0 ) ); }')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ vec3 up = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ); float sky = 0.5 + 0.5 * dot( normal, up ); float nv = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ); vec3 amb = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
    amb += mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, sky );
  #endif
  float lum = dot( amb, vec3( 0.333 ) ); vec3 soft = mix( amb, vec3( lum ), 0.45 );
  reflectedLight.indirectDiffuse += soft * diffuseColor.rgb * RECIPROCAL_PI * ( 0.55 + 0.35 * nv );                    // light bounced from the street
  float rim = pow( 1.0 - nv, 3.0 ) * sky; reflectedLight.indirectDiffuse += soft * rim * 0.10;                          // sky behind the shoulders
  #if NUM_DIR_LIGHTS > 0
    float w = dot( normal, directionalLights[ 0 ].direction ); reflectedLight.directDiffuse += directionalLights[ 0 ].color * diffuseColor.rgb * vec3( 1.0, 0.28, 0.12 ) * kpSkin * smoothstep( -0.35, 0.05, w ) * ( 1.0 - smoothstep( 0.05, 0.45, w ) ) * 0.07;
  #endif
}`);
  }; m.customProgramCacheKey = () => 'person' + (lite ? 'l' : ''); m.needsUpdate = true; return m;
}
