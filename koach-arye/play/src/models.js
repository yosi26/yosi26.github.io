// User-supplied GLB models: loading, caching and normalized static instances
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getMaxAnisotropy } from './textures.js';
import { settings } from './settings.js';
import { surface } from './gfxplus.js';

// scenery gets the fine surface detail; people, animals, weapons, vehicles and glass keep their own look
const SCENERY = /^(arab-town|israeli-locality)\//;

// shrink a loaded texture to at most `max` px (keeps its settings; frees the big decoded image)
function capTexture(t, max) {
  const im = t.image; if (!im) return; const w = im.width || im.naturalWidth, h = im.height || im.naturalHeight; if (!w || !h || Math.max(w, h) <= max) return;
  const k = max / Math.max(w, h); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(im, 0, 0, c.width, c.height); if (im.close) try { im.close(); } catch (e) { }
  t.image = c; t.needsUpdate = true;
}

export const MODELS = {};          // name -> gltf (or null when missing)
const loader = new GLTFLoader();
const pending = {};

export function loadModel(name) {
  if (name in MODELS) return Promise.resolve(MODELS[name]);
  if (pending[name]) return pending[name];
  pending[name] = loader.loadAsync(`models/${name}.glb`).then(g => {
    g.scene.updateMatrixWorld(true);
    const aniso = getMaxAnisotropy();
    // phones: cap texture resolution (GPU memory) - characters 512, scenery 1024; desktop keeps the originals
    const cap = settings.preset === 'mobile' ? (name.startsWith('characters/') || name.includes('animal-') ? 512 : 1024) : settings.preset === 'low' ? 1024 : 0;
    const done = new Set();
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; const m = o.material; if (m) { m.envMapIntensity = 0.9; if (SCENERY.test(name) && m.isMeshStandardMaterial && !m.transparent && !/glass|animal/.test(m.name + name) && !m.userData.surface) surface(m); if (m.map) m.map.anisotropy = aniso; if (cap) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) { const t = m[k]; if (t && !done.has(t)) { done.add(t); capTexture(t, cap); } } } } });
    MODELS[name] = g; return g;
  }).catch(e => { console.warn('[models] missing', name, e?.message); MODELS[name] = null; return null; });
  return pending[name];
}
export function loadModels(names) { return Promise.all([...new Set(names)].map(loadModel)); }
export const has = (name) => !!MODELS[name];

// first mesh (skinned or not) of a model
export function firstMesh(name) { const g = MODELS[name]; if (!g) return null; let m = null; g.scene.traverse(o => { if (!m && o.isMesh) m = o; }); return m; }

const boxCache = {};
function bounds(name) { if (boxCache[name]) return boxCache[name]; const b = new THREE.Box3().setFromObject(MODELS[name].scene); boxCache[name] = b; return b; }

// A static instance scaled to a real-world size. fit: {length} (longest horizontal side) | {height} | {width}
// rotY rotates after fitting; the base sits on y=0 and the footprint is centered on the origin.
export function instance(name, fit = {}, rotY = 0) {
  const g = MODELS[name]; if (!g) return null;
  const b = bounds(name); const sz = b.getSize(new THREE.Vector3()); const c = b.getCenter(new THREE.Vector3());
  let s = 1;
  if (fit.length) s = fit.length / Math.max(sz.x, sz.z); else if (fit.height) s = fit.height / sz.y; else if (fit.width) s = fit.width / Math.min(sz.x, sz.z); else if (fit.scale) s = fit.scale;
  const inner = g.scene.clone(true); inner.position.set(-c.x * s, -b.min.y * s, -c.z * s); inner.scale.setScalar(s);
  const outer = new THREE.Group(); outer.add(inner); outer.rotation.y = rotY;
  outer.userData.size = new THREE.Vector3(sz.x * s, sz.y * s, sz.z * s);
  return outer;
}
// axis-aligned footprint (half extents in x,z) of an instance after its yaw
export function footprint(obj) { const s = obj.userData.size; const c = Math.abs(Math.cos(obj.rotation.y)), n = Math.abs(Math.sin(obj.rotation.y)); return { hx: (s.x * c + s.z * n) / 2, hz: (s.x * n + s.z * c) / 2, h: s.y }; }

// which GLB characters exist for each role (picked deterministically by seed)
export const CHAR = {
  hero: 'hero_run',
  squad: ['team3', 'team5b', 'team5', 'team1'],
  enemy: ['enemy1', 'enemy3', 'enemy2', 'enemy4'],
  guards: ['team2', 'team4'],
};
export const CHARACTER_MODELS = [CHAR.hero, ...CHAR.squad, ...CHAR.enemy];
export const WEAPON_MODELS = ['rifle2', 'glock', 'grenade1', 'viewm4', 'hand_r', 'hand_l'];
export const PROP_MODELS = ['drone', 'firepos', 'ammobox', ...CHAR.guards];
export const ALL_MODELS = [...CHARACTER_MODELS, ...WEAPON_MODELS, ...PROP_MODELS];
