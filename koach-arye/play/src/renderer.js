// Renderer, lighting, sky and post-processing pipeline (scales up to native 4K)
import * as THREE from 'three';
import { FX as SHARED, setDetail, clock } from './gfxplus.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { settings } from './settings.js';
import { setMaxAnisotropy, glowSprite } from './textures.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, resolution: { value: new THREE.Vector2(1, 1) },
    vignette: { value: 0.35 }, grain: { value: 0.05 }, chroma: { value: 0.0015 },
    nvg: { value: 0 }, damage: { value: 0 }, flash: { value: 0 }, sat: { value: 1 }, contrast: { value: 1.05 },
    lift: { value: new THREE.Vector3(0, 0, 0) }, gain: { value: new THREE.Vector3(1, 1, 1) }, gammaV: { value: new THREE.Vector3(1, 1, 1) },
    brightness: { value: 1 }, suppress: { value: 0 }, blind: { value: 0 }, shock: { value: 0 }, edgeBlur: { value: 0 },
    sunUV: { value: new THREE.Vector2(0.5, 0.5) }, rays: { value: 0 }, rayN: { value: 12 },
    sharp: { value: 0.4 }, split: { value: 1 }, fillLift: { value: 0.045 }, mblur: { value: new THREE.Vector2(0, 0) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform vec2 resolution;
    uniform float vignette, grain, chroma, nvg, damage, flash, sat, contrast, brightness, suppress, blind, shock, edgeBlur, rays, rayN, sharp, split, fillLift; uniform vec2 sunUV, mblur;
    uniform vec3 lift, gain, gammaV; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      vec2 c = uv - 0.5; float r2 = dot(c,c);
      float ca = chroma * (1.0 + r2*4.0 + suppress*3.0);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c*ca).r; col.g = texture2D(tDiffuse, uv).g; col.b = texture2D(tDiffuse, uv - c*ca).b;
      // radial blur: explosion shock wave, plus soft peripheral blur while aiming / sprinting (cheap 4 taps, only when needed)
      float rb = shock * 0.05 + edgeBlur * 0.05 * r2;
      if (rb > 0.0006) { vec3 acc = col; for (int i = 1; i <= 4; i++) acc += texture2D(tDiffuse, uv - c * rb * float(i)).rgb; col = acc / 5.0; }
      // directional motion blur while the camera turns fast (4 extra taps, only when the turn is fast enough to matter)
      if (dot(mblur, mblur) > 5e-7) { vec3 acc = col; for (int i = -2; i <= 2; i++) { if (i == 0) continue; acc += texture2D(tDiffuse, uv + mblur * (float(i) * 0.25)).rgb; } col = acc / 5.0; }
      // sun light shafts: bright sky pixels smeared toward the sun, so gaps between buildings throw visible shafts
      if (rays > 0.004) {
        vec2 d = (sunUV - uv) / 12.0; vec2 p = uv; float dec = 1.0; vec3 acc = vec3(0.0);
        for (int i = 0; i < 12; i++) { if (float(i) >= rayN) break; p += d; vec3 s = texture2D(tDiffuse, p).rgb; float lm = dot(s, vec3(0.3, 0.59, 0.11)); acc += s * smoothstep(0.8, 1.0, lm) * dec; dec *= 0.9; }
        col += acc * (1.0 / 14.0) * rays * vec3(1.0, 0.86, 0.62);
      }
      // sharpening (contrast-limited unsharp mask): phones render below native resolution, this brings texture detail back
      if (sharp > 0.001 && nvg < 0.5) {
        vec2 px = 1.0 / resolution;
        vec3 nb = texture2D(tDiffuse, uv + vec2(0.0, -px.y)).rgb + texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, uv + vec2(-px.x, 0.0)).rgb + texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb;
        // contrast-adaptive: strong on soft texture, held back on edges that are already hard, so that nothing gets a halo
        float lc = dot(col, vec3(0.299, 0.587, 0.114)), ln = dot(nb, vec3(0.299, 0.587, 0.114)) * 0.25; float hard = abs(lc - ln);
        col = max(col + (col - nb * 0.25) * sharp * (1.0 - smoothstep(0.04, 0.22, hard) * 0.8), 0.0);
      }
      col *= brightness;
      // grade
      col = col * gain + lift * (1.0 - col);
      col = pow(max(col, 0.0), 1.0 / gammaV);
      float l = dot(col, vec3(0.2126,0.7152,0.0722));
      col = mix(vec3(l), col, sat);
      col = (col - 0.5) * contrast + 0.5;
      // cinematic split-tone (cool shadows, warm highlights) and a gentle shadow fill so characters in shade stay readable
      float lm2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += split * ((1.0 - smoothstep(0.0, 0.55, lm2)) * vec3(-0.012, 0.006, 0.02) + smoothstep(0.45, 1.0, lm2) * vec3(0.02, 0.008, -0.02));
      col += fillLift * (1.0 - col) * (1.0 - smoothstep(0.0, 0.35, lm2));
      if (nvg > 0.5) {
        float L = dot(col, vec3(0.3,0.59,0.11)); L = pow(L, 0.8) * 1.4;
        float n = hash(uv*resolution + time*60.0);
        L += (n - 0.5) * 0.10;
        float scan = 0.94 + 0.06*sin(uv.y*resolution.y*1.4);
        col = vec3(0.18, 1.0, 0.35) * L * scan + vec3(0.0,0.03,0.0);
        float tube = smoothstep(0.55, 0.38, length(c*vec2(resolution.x/resolution.y*0.62, 1.0)));
        col *= tube;
      }
      // vignette
      col *= mix(1.0, smoothstep(0.85, 0.2, length(c)*1.25), vignette + suppress*0.4);
      // damage
      float edge = smoothstep(0.2, 0.75, length(c));
      col = mix(col, vec3(0.55,0.02,0.02), damage * edge * 0.85);
      col = mix(col, col*vec3(1.0,0.75,0.75), damage*0.25);
      // grain
      float g = hash(uv*resolution*0.5 + fract(time)*100.0) - 0.5;
      col += g * grain;
      col = mix(col, vec3(1.0,0.97,0.9), flash);
      col = mix(col, vec3(1.0), blind);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};

// the disc and the glow around a low sun used to burn out half of the picture: bright sky is compressed, the rest stays as it was
function softSky(sky) { const m = sky.material; m.fragmentShader = m.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'vec3 kc = max( retColor, 0.0 ); float kl = max( kc.r, max( kc.g, kc.b ) ); float kt = kl < 0.6 ? kl : 0.6 + ( kl - 0.6 ) / ( 1.0 + ( kl - 0.6 ) * 1.7 ); kc *= kt / max( kl, 0.001 ); gl_FragColor = vec4( kc, 1.0 );'); return sky; }

export class GFX {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    setMaxAnisotropy(Math.min(16, r.capabilities.getMaxAnisotropy()));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1500);
    this.time = 0;

    // lights
    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x7a6448, 0.7); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe2b8, 3.0);
    this.sun.castShadow = true; this.sun.shadow.bias = -0.00022; this.sun.shadow.normalBias = 0.035;
    const sc = this.sun.shadow.camera; sc.near = 1; sc.far = 300; sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.sunDir = new THREE.Vector3(0.5, 0.6, 0.3).normalize();
    // cool fill light from the side opposite the sun (no shadows): gives sun-shadowed sides of characters and walls some form instead of flat black
    this.fill = new THREE.DirectionalLight(0xaac4ff, 0); this.scene.add(this.fill);

    // sky
    this.sky = softSky(new Sky()); this.sky.scale.setScalar(4000); this.scene.add(this.sky);
    this.clouds = this.makeClouds(); this.scene.add(this.clouds);
    this.stars = this.makeStars(); this.stars.visible = false; this.scene.add(this.stars);
    this.scene.fog = new THREE.FogExp2(0xcbb79a, 0.006);
    this.pmrem = new THREE.PMREMGenerator(r);

    // post
    this.composer = new EffectComposer(r);
    this.renderPass = new RenderPass(this.scene, this.camera); this.composer.addPass(this.renderPass);
    this.gtao = null;
    const bloomRes = settings.preset === 'ultra' ? 1024 : settings.preset === 'high' ? 768 : 512;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(bloomRes, bloomRes), 0.35, 0.5, 0.88); this.composer.addPass(this.bloom);
    this.output = new OutputPass(); this.composer.addPass(this.output);
    // edges are smoothed first and the picture is sharpened after that (the other way round the smoothing blurs the sharpening away)
    this.smaa = null; this.fxaa = new ShaderPass(FXAAShader); this.composer.addPass(this.fxaa);
    this.grade = new ShaderPass(GradeShader); this.composer.addPass(this.grade);
    this.fx = { damage: 0, flash: 0, blind: 0, suppress: 0, shock: 0, edge: 0, nvg: false };
    this.baseBloom = 0.35;
    // sun flare: a single soft additive sprite placed far along the sun direction — depth-tested, so buildings/terrain naturally occlude it
    this.sunFlare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite('255,242,216').map, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false }));
    this.sunFlare.scale.setScalar(55); this.sunFlare.renderOrder = 5; this.scene.add(this.sunFlare);
    this._fwd = new THREE.Vector3();
    this.applySettings();
    window.addEventListener('resize', () => this.resize());
  }

  // procedural cloud layer drawn as a sky dome (depth pinned to the far plane like the Sky object, so the camera far plane never clips it)
  makeClouds() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, sunDir: { value: new THREE.Vector3(0.5, 0.6, 0.3) }, cover: { value: 0.42 }, sunCol: { value: new THREE.Color(1, 0.95, 0.85) }, shade: { value: new THREE.Color(0.5, 0.56, 0.68) }, oct: { value: 4 }, lightOn: { value: 1 }, opacity: { value: 0.9 } },
      vertexShader: `varying vec3 vWP; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz; gl_Position = (projectionMatrix * viewMatrix * wp).xyww; }`,
      fragmentShader: `
        uniform float time, cover, oct, lightOn, opacity; uniform vec3 sunDir, sunCol, shade; varying vec3 vWP;
        float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fbm(vec2 p, float n){ float a = 0.5, s = 0.0; mat2 r = mat2(1.62, 1.22, -1.22, 1.62); for (int i = 0; i < 6; i++) { if (float(i) >= n) break; s += a * nz(p); p = r * p + vec2(17.3, 9.1); a *= 0.5; } return s; }
        // billowing heaps: large soft masses with crisp cauliflower edges
        float dens(vec2 p, float n){ vec2 w = vec2(nz(p * 0.8 + 3.1), nz(p * 0.8 + 11.7)) - 0.5; return fbm(p + w * 0.9, n); }
        void main(){
          vec3 d = normalize(vWP - cameraPosition);
          if (d.y < 0.012) discard;
          vec2 q = cameraPosition.xz * 0.0011 + d.xz / (d.y + 0.09) * 1.0;
          vec2 p = q * 1.25 + vec2(time * 0.005, time * 0.0018); float sd = max(dot(d, sunDir), 0.0);
          float e0 = 0.66 - cover * 0.46;
          float dn = dens(p, oct); float c = smoothstep(e0, e0 + 0.14, dn);
          vec3 col = vec3(0.0); float a = 0.0;
          if (c > 0.003) {
            float thick = smoothstep(e0, e0 + 0.34, dn), lit;
            if (lightOn > 0.5) { // light travels through the heap toward the sun: bright rims, grey bellies
              vec2 st = normalize(sunDir.xz + 1e-4) * (0.05 + 0.07 * (1.0 - sunDir.y)); float od = 0.0; for (int i = 1; i <= 3; i++) od += max(dens(p + st * float(i), 4.0) - e0, 0.0); lit = exp(-od * 4.2) * (0.55 + 0.45 * exp(-thick * 1.2)) + 0.12;
            } else lit = clamp(1.05 - thick * 0.75, 0.25, 1.0);
            float rim = pow(sd, 10.0) * (1.0 - thick) * 1.6;
            col = mix(shade, sunCol * 1.12, clamp(lit, 0.0, 1.0)) + sunCol * rim; a = c * mix(0.7, 1.0, thick);
          }
          // thin high veil
          float ci = fbm(q * vec2(0.55, 2.3) + vec2(time * 0.002, 4.0), min(oct, 4.0)); ci = smoothstep(0.5, 0.95, ci) * 0.42 * smoothstep(0.05, 0.35, d.y);
          vec3 cc = sunCol * (1.0 + pow(sd, 8.0) * 0.8); col = mix(cc, col, a / max(a + ci * (1.0 - a), 0.001)); a = a + ci * (1.0 - a);
          a *= smoothstep(0.012, 0.22, d.y) * opacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat); m.scale.setScalar(4000); m.renderOrder = -10; m.frustumCulled = false; return m;
  }

  makeStars() {
    const g = new THREE.BufferGeometry(); const n = 2500; const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = Math.random(), v = Math.random() * 0.9 + 0.1; const th = u * Math.PI * 2, ph = Math.acos(v);
      p[i * 3] = Math.sin(ph) * Math.cos(th) * 1500; p[i * 3 + 1] = Math.cos(ph) * 1500; p[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 1500; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
  }

  pixelRatioFor(w, h) {
    const s = settings.renderScale || 1;
    let pr;
    switch (String(settings.resolution)) {
      case '1080': pr = 1080 / h; break;
      case '1440': pr = 1440 / h; break;
      case '2160': pr = 2160 / h; break;
      default: pr = Math.min(window.devicePixelRatio || 1, 2);
    }
    pr *= s * (this.dynScale || 1); return Math.max(0.35, Math.min(pr, 4));
  }
  get internalSize() { const w = window.innerWidth, h = window.innerHeight; const pr = this.pixelRatioFor(w, h); return [Math.round(w * pr), Math.round(h * pr)]; }

  applySettings() {
    const r = this.renderer;
    const sh = settings.shadows | 0;
    r.shadowMap.enabled = sh > 0; this.sun.castShadow = sh > 0;
    const size = [0, 1536, 2048, 4096, 4096][sh] || 1024;
    if (this.sun.shadow.mapSize.x !== size && size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    const ext = [34, 34, 48, 62, 78][sh]; const sc = this.sun.shadow.camera; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix(); this.sun.shadow.radius = 1 / (2 * ext);
    r.shadowMap.type = sh >= 3 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.bloom.enabled = !!settings.bloom;
    this.baseBloom = { mobile: 0.3, low: 0.3, medium: 0.4, high: 0.6, ultra: 0.7 }[settings.preset] ?? 0.4;
    if (!this.fx.nvg) this.bloom.strength = this.env?.bloom ?? this.baseBloom;
    // AO pass (inserted after render pass)
    if (settings.ao && !this.gtao) {
      const [w, h] = this.internalSize;
      this.gtao = new GTAOPass(this.scene, this.camera, w, h);
      this.gtao.blendIntensity = 0.85;
      // contact shade comes from solid things only: glows, smoke, glass, leaves and the sky used to leave grey squares in the air
      this.gtao.overrideVisibility = function () { const cache = this._visibilityCache; this.scene.traverse((o) => { cache.set(o, o.visible); const m = Array.isArray(o.material) ? o.material[0] : o.material; if (o.isPoints || o.isLine || o.isSprite || (m && (m.transparent || m.alphaTest > 0 || m.isShaderMaterial))) o.visible = false; }); };
      this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1, samples: 12 });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      this.composer.insertPass(this.gtao, 1);
    }
    if (this.gtao) this.gtao.enabled = !!settings.ao;
    // AA
    if (settings.aa === 'smaa' && !this.smaa) { const [w, h] = this.internalSize; this.smaa = new SMAAPass(w, h); this.composer.insertPass(this.smaa, this.composer.passes.indexOf(this.grade)); }
    if (this.smaa) this.smaa.enabled = settings.aa === 'smaa';
    this.fxaa.enabled = settings.aa === 'fxaa';
    this.grade.uniforms.vignette.value = settings.vignette ? 0.24 : 0;
    this.grade.uniforms.grain.value = settings.grain ? 0.03 : 0;
    this.grade.uniforms.chroma.value = settings.chromatic ? 0.0005 : 0;
    this.grade.uniforms.brightness.value = settings.brightness || 1;
    this.grade.uniforms.sharp.value = { mobile: 0.85, low: 0.8, medium: 0.65, high: 0.55, ultra: 0.45 }[settings.preset] ?? 0.6;
    setDetail(settings.preset === 'mobile' ? 0.85 : 1);
    this._half = (settings.shadows | 0) <= 1;
    this.camera.far = Math.max(250, settings.drawDistance * 2.2);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight; const pr = this.pixelRatioFor(w, h);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const W = Math.round(w * pr), H = Math.round(h * pr);
    this.grade.uniforms.resolution.value.set(W, H);
    this.fxaa.material.uniforms.resolution.value.set(1 / W, 1 / H);
    this.bloom.resolution?.set(W / 2, H / 2);
  }

  // env: {sunElev, sunAzim, sunColor, sunI, hemiSky, hemiGround, hemiI, fog, fogD, exposure, turbidity, rayleigh, night, grade}
  setEnvironment(env) {
    this.env = env;
    const elev = THREE.MathUtils.degToRad(env.sunElev), az = THREE.MathUtils.degToRad(env.sunAzim);
    this.sunDir.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az)).normalize();
    this.sun.color.set(env.sunColor); this.sun.intensity = env.sunI;
    this.hemi.color.set(env.hemiSky); this.hemi.groundColor.set(env.hemiGround); this.hemi.intensity = env.hemiI;
    this.scene.fog.color.set(env.fog); this.scene.fog.density = env.fogD;
    this.fogBase = new THREE.Color(env.fog); this.fogCool = new THREE.Color(env.hemiSky); this.fogSun = new THREE.Color(env.sunColor).lerp(new THREE.Color(1, 1, 1), 0.3);
    this.fill.color.set(env.hemiSky).lerp(new THREE.Color(0.6, 0.72, 1), 0.5); this.fill.intensity = env.night ? 0.04 : Math.min(0.6, 0.14 * (env.sunI || 3));
    this.fill.position.set(-this.sunDir.x * 60, 28, -this.sunDir.z * 60);
    { const cu = this.clouds.material.uniforms; cu.cover.value = env.cover ?? 0.4; cu.sunCol.value.set(env.sunColor).multiplyScalar(1.05).lerp(new THREE.Color(1, 1, 1), 0.45); cu.shade.value.set(env.hemiSky).multiplyScalar(0.62); cu.sunDir.value.copy(this.sunDir);
      const lite = settings.preset === 'mobile' || settings.preset === 'low'; cu.oct.value = lite ? 4 : settings.preset === 'medium' ? 5 : 6; cu.lightOn.value = lite ? 0 : 1; this.clouds.visible = !env.night && (env.cover ?? 0.4) > 0.02; }
    this.renderer.toneMappingExposure = env.exposure;
    const u = this.sky.material.uniforms;
    u.turbidity.value = env.turbidity ?? 8; u.rayleigh.value = env.rayleigh ?? 1.5; u.mieCoefficient.value = env.mie ?? 0.008; u.mieDirectionalG.value = 0.85;
    u.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
    this.sky.visible = !env.night; this.stars.visible = !!env.night; this.clouds.visible = this.clouds.visible && !env.night;
    this.scene.background = env.night ? new THREE.Color(env.skyNight || 0x0a0f1a) : null;
    const g = env.grade || {}; const U = this.grade.uniforms;
    U.sat.value = g.sat ?? 1; U.contrast.value = g.contrast ?? 1.06;
    U.lift.value.set(...(g.lift || [0, 0, 0])); U.gain.value.set(...(g.gain || [1, 1, 1])); U.gammaV.value.set(...(g.gamma || [1, 1, 1]));
    // environment map from sky for PBR reflections
    const lite = settings.preset === 'mobile' || settings.preset === 'low';
    try {
      const envScene = new THREE.Scene();
      if (!env.night) { const s2 = softSky(new Sky()); s2.scale.setScalar(1000); Object.assign(s2.material.uniforms.turbidity, { value: u.turbidity.value });
        s2.material.uniforms.rayleigh.value = u.rayleigh.value; s2.material.uniforms.mieCoefficient.value = u.mieCoefficient.value; s2.material.uniforms.sunPosition.value.copy(u.sunPosition.value); envScene.add(s2); }
      else envScene.background = new THREE.Color(0x0b1220);
      const gd = new THREE.Mesh(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(env.hemiGround).multiplyScalar(env.night ? 0.25 : 0.8 + 0.25 * Math.min(3, env.sunI || 3)), side: THREE.DoubleSide, fog: false })); gd.position.y = -14; envScene.add(gd);
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(envScene, 0.04);
      this.scene.environment = lite ? null : this.envRT.texture; this.shiny = lite ? this.envRT.texture : null;
      this.scene.environmentIntensity = env.envI ?? (env.night ? 0.25 : 0.55);
    } catch (e) { console.warn('env map failed', e); }
  }

  followShadow(pos) {
    // the shadow map covers what is in front of the camera, not as much ground behind it: sharper shadows from the same map
    if (this.env) { const f = this._sf || (this._sf = new THREE.Vector3()); this.camera.getWorldDirection(f); f.y = 0; const L = f.length(); if (L > 0.05) { const e = this.sun.shadow.camera.right * 0.52 / L; pos = (this._sp || (this._sp = new THREE.Vector3())).set(pos.x + f.x * e, pos.y, pos.z + f.z * e); } }
    // phones redraw the shadow map every second frame: half the work, and nobody can tell
    if (this._half) { this._hn = (this._hn || 0) + 1; this.renderer.shadowMap.autoUpdate = false; if (this._hn % 2 && !this._jump(pos)) return; this.renderer.shadowMap.needsUpdate = true; } else this.renderer.shadowMap.autoUpdate = true;
    const d = 120; const s = this.sun;
    // snap to texel grid to reduce shimmering
    const ext = s.shadow.camera.right * 2; const texel = ext / (s.shadow.mapSize.x || 1024);
    const x = Math.round(pos.x / texel) * texel, z = Math.round(pos.z / texel) * texel;
    s.target.position.set(x, 0, z); s.position.set(x + this.sunDir.x * d, this.sunDir.y * d, z + this.sunDir.z * d);
  }

  // phones: reflections only on what is really shiny (cars, metal, water, glass); matt walls and ground do without
  reflect(root) {
    if (!this.shiny) return; const seen = new Set();
    root.traverse(o => { for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) { if (seen.has(m) || !m.isMeshStandardMaterial) continue; seen.add(m); const glossy = (m.metalness > 0.35 && !m.metalnessMap) || (m.roughness < 0.45 && !m.roughnessMap) || (m.metalnessMap && /vehicles/.test(m.userData.src || '')); if (!glossy) continue; if (m.envMap !== this.shiny) { m.envMap = this.shiny; m.envMapIntensity = 0.6; m.needsUpdate = true; } } });
  }
  _jump(p) { const q = this.sun.target.position; return Math.hypot(p.x - q.x, p.z - q.z) > 6; }

  setViewModel(vm) {
    if (this.vmPass) { this.composer.removePass(this.vmPass); this.vmPass = null; }
    if (!vm) return;
    this.vmPass = new RenderPass(vm.scene, vm.camera); this.vmPass.clear = false; this.vmPass.clearDepth = true; this.vmPass.enabled = false;
    const idx = this.composer.passes.indexOf(this.gtao || this.renderPass) + 1; this.composer.insertPass(this.vmPass, idx);
  }
  setNVG(on) { this.fx.nvg = on; this.grade.uniforms.nvg.value = on ? 1 : 0; this.bloom.strength = on ? 0.9 : (this.env?.bloom ?? this.baseBloom); }

  render(dt) {
    this.time += dt;
    const U = this.grade.uniforms; U.time.value = this.time;
    this.fx.damage = Math.max(0, this.fx.damage - dt * 0.6); this.fx.flash = Math.max(0, this.fx.flash - dt * 3);
    this.fx.blind = Math.max(0, this.fx.blind - dt * 0.35); this.fx.suppress = Math.max(0, this.fx.suppress - dt * 1.2); this.fx.shock = Math.max(0, this.fx.shock - dt * 1.9);
    U.damage.value = Math.min(1, this.fx.damage); U.flash.value = Math.min(0.6, this.fx.flash); U.blind.value = Math.min(1, this.fx.blind); U.suppress.value = Math.min(1, this.fx.suppress); U.shock.value = Math.min(1, this.fx.shock); U.edgeBlur.value = settings.preset === 'mobile' ? 0 : Math.min(1, this.fx.edge || 0);
    // camera-turn motion blur: screen-space velocity of the view direction (rate independent), smoothed, capped
    { const cam = this.camera; const f = this._mf || (this._mf = new THREE.Vector3()); const pf = this._pf || (this._pf = new THREE.Vector3()); const mb = this._mb || (this._mb = new THREE.Vector2());
      cam.getWorldDirection(f); const e = cam.matrixWorld.elements;
      const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2); let tx = 0, ty = 0;
      const mdt = window.__mbDt || dt;
      if (this._mbN > 6 && mdt > 0.001 && mdt < 0.1 && settings.motionBlur !== false && !window.__noMB) {
        const dx = f.x - pf.x, dy = f.y - pf.y, dz = f.z - pf.z;
        const vx = -(dx * e[0] + dy * e[1] + dz * e[2]) / (2 * th * cam.aspect), vy = -(dx * e[4] + dy * e[5] + dz * e[6]) / (2 * th);
        const k = (this.vmPass && this.vmPass.enabled ? 0.5 : 1) * 0.011 / mdt;   // ~1/90 s shutter, halved when the weapon is in the picture
        tx = THREE.MathUtils.clamp(vx * k, -0.012, 0.012); ty = THREE.MathUtils.clamp(vy * k, -0.012, 0.012);
      }
      this._mbN = (this._mbN || 0) + 1; pf.copy(f);
      mb.x += (tx - mb.x) * 0.6; mb.y += (ty - mb.y) * 0.6; U.mblur.value.copy(mb); }
    const expo = this.env ? this.env.exposure : 1;
    this.renderer.toneMappingExposure = expo * (this.fx.nvg ? (this.env?.night ? 5.5 : 1.3) : 1);
    if (this.stars.visible) this.stars.position.copy(this.camera.position);
    // sun flare: fades in the closer the view direction is to the sun, hidden at night/NVG; depth-tested so geometry occludes it naturally
    if (this.env && !this.env.night && !this.fx.nvg) {
      this.camera.getWorldDirection(this._fwd);
      const dot = Math.max(0, this._fwd.dot(this.sunDir));
      const op = Math.pow(dot, 6) * 0.26 * Math.min(1, this.env.sunI / 3);
      if (op > 0.01) { this.sunFlare.position.copy(this.camera.position).addScaledVector(this.sunDir, 220); this.sunFlare.material.opacity = op; this.sunFlare.visible = true; }
      else this.sunFlare.visible = false;
    } else this.sunFlare.visible = false;
    // light shafts toward the sun (daytime only; fewer taps on phones)
    let rays = 0;
    if (this.env && !this.env.night && !this.fx.nvg) {
      this.camera.getWorldDirection(this._fwd); const dt2 = this._fwd.dot(this.sunDir);
      if (dt2 > 0.5) { this._sv = this._sv || new THREE.Vector3(); this._sv.copy(this.camera.position).addScaledVector(this.sunDir, 1000).project(this.camera); U.sunUV.value.set(this._sv.x * 0.5 + 0.5, this._sv.y * 0.5 + 0.5); const k = Math.min(1, (dt2 - 0.5) / 0.45); rays = k * k * (3 - 2 * k) * 0.17 * Math.min(1, (this.env.sunI || 3) / 3); }
    }
    // looking at a low sun: the glow is held back, so that people standing in front of it can still be seen
    if (!this.fx.nvg && this.env) { const f = this.env.night ? 0 : Math.max(0, this._fwd.dot(this.sunDir)); this.bloom.strength = (this.env.bloom ?? this.baseBloom) * (1 - 0.72 * f * f * f); }
    U.rays.value = rays; U.rayN.value = settings.preset === 'mobile' || settings.preset === 'low' ? 6 : 12;
    // clouds drift; distance fog warms toward the sun and cools away from it (aerial perspective)
    this.clouds.material.uniforms.time.value = this.time; clock.value = this.time;
    if (this.env && !this.env.night && this.fogBase) {
      this.camera.getWorldDirection(this._fwd); const d = Math.max(0, this._fwd.dot(this.sunDir)); const k = Math.pow(d, 3) * 0.5 * Math.min(1, (this.env.sunI || 3) / 3);
      this.scene.fog.color.copy(this.fogBase).lerp(this.fogCool, 0.16 * (1 - d)); void k;
    }
    // haze that glows around the sun, worked out for every pixel (gfxplus.js)
    { const s = SHARED.sun, g = SHARED.glow, on = this.env && !this.env.night && this.fogSun; s.x = this.sunDir.x; s.y = this.sunDir.y; s.z = this.sunDir.z; const k = on ? 0.3 * Math.min(1, (this.env.sunI || 3) / 3) * (this.sunDir.y < 0.3 ? 1.25 : 0.7) : 0; g.x = k * (on ? this.fogSun.r : 0); g.y = k * (on ? this.fogSun.g : 0); g.z = k * (on ? this.fogSun.b : 0); }
    // dynamic resolution: on weak phones step the internal resolution down (and slowly back up) to hold a playable frame rate
    if (dt > 0 && dt < 0.1 && !(typeof window !== 'undefined' && window.__noDyn)) {
      this._fa = this._fa ? this._fa * 0.96 + dt * 0.04 : dt; this._dynT = (this._dynT ?? -4) + dt;
      if (this._dynT > 2.5) {
        this._dynT = 0; const cur = this.dynScale || 1; let ns = cur;
        // strong phones climb to full sharpness by themselves: go up a step, and if the frame rate suffers go back and stay there
        const top = settings.preset === 'mobile' ? this._dynTop ?? 1.25 : 1; if (this._fa > 1 / 30 && cur > 0.65) { ns = Math.max(0.65, cur - 0.1); this._dynTop = Math.min(top, Math.max(1, ns)); } else if (cur > 1 && this._fa > 1 / 50) { ns = Math.max(1, cur - 0.05); this._dynTop = ns; } else if (this._fa < (cur < 1 ? 1 / 50 : 1 / 57) && cur < top) ns = Math.min(top, cur + 0.05);
        if (ns !== cur) { this.dynScale = ns; this.resize(); }
      }
    }
    this.composer.render(dt);
  }
}
