// Game settings with quality presets (up to 4K) and persistence
import { safeStorage, isTouch } from './util.js';

const KEY = 'koach-arye-settings-v1';

export const PRESETS = {
  mobile: { label: 'נייד (קל)', resolution: 'native', renderScale: 0.8, shadows: 1, ao: false, bloom: true, aa: 'fxaa', texQ: 1, drawDistance: 170, particles: 1, npcDensity: 0.7, grain: true, chromatic: false },
  low:    { label: 'נמוך', resolution: 'native', renderScale: 0.8, shadows: 1, ao: false, bloom: false, aa: 'fxaa', texQ: 1, drawDistance: 200, particles: 1, npcDensity: 0.8, grain: true, chromatic: false },
  medium: { label: 'בינוני', resolution: 'native', renderScale: 1, shadows: 2, ao: false, bloom: true, aa: 'smaa', texQ: 2, drawDistance: 280, particles: 2, npcDensity: 1, grain: true, chromatic: false },
  high:   { label: 'גבוה', resolution: '1440', renderScale: 1, shadows: 3, ao: true, bloom: true, aa: 'smaa', texQ: 3, drawDistance: 380, particles: 3, npcDensity: 1, grain: true, chromatic: true },
  ultra:  { label: 'אולטרה 4K', resolution: '2160', renderScale: 1, shadows: 4, ao: true, bloom: true, aa: 'smaa', texQ: 4, drawDistance: 520, particles: 3, npcDensity: 1.2, grain: true, chromatic: true },
};

const DEFAULTS = {
  preset: isTouch() ? 'mobile' : 'high',
  ...PRESETS[isTouch() ? 'mobile' : 'high'],
  vignette: true,
  fov: 70, sens: 1.0, adsSens: 0.7, invertY: false, shoulder: 'right',
  toggleAim: isTouch(), toggleCrouch: true, autoReload: true,
  subtitles: true, subsSize: 1, masterVol: 0.9, voiceVol: 1, talkVol: 1, musicVol: 0.55, sfxVol: 0.9,
  radioFx: true,
  difficulty: 'normal', crosshair: 'dot', hitmarkers: true, showFps: false,
  unlockAll: false, cameraShake: 1, headBob: true, hudScale: 1, minimapRotate: true,
  touchSens: 1, aimAssist: isTouch(),
  brightness: 1, gamma: 1, view: 'tps',
};

export const settings = { ...DEFAULTS };
(function load() {
  const st = safeStorage(); if (!st) return;
  try { const raw = st.getItem(KEY); if (raw) Object.assign(settings, JSON.parse(raw)); } catch (e) { /* ignore */ }
  // whoever plays on one of the ready-made quality levels gets their new values; a personal mix stays as it is
  const p = PRESETS[settings.preset]; if (p && settings.gfxV !== 2) { const { label, ...v } = p; const keep = settings.npcDensity; Object.assign(settings, v); if (keep) settings.npcDensity = keep; } settings.gfxV = 2;
})();

export function saveSettings() {
  const st = safeStorage(); if (!st) return;
  try { st.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
}
export function applyPreset(name) {
  const p = PRESETS[name]; if (!p) return;
  const { label, ...vals } = p; Object.assign(settings, vals); settings.preset = name;
}
export function resetSettings() { Object.assign(settings, DEFAULTS); saveSettings(); }

// multiplayer builds the level the same way on every phone: the places where the quality preset decides what gets placed ask here
export const geo = { force: null };
export const geoPreset = () => geo.force || settings.preset;
export const npcDensity = () => (geo.force ? PRESETS[geo.force].npcDensity : settings.npcDensity || 1);

export const DIFFICULTY = {
  easy:      { label: 'קל', enemyDmg: 0.45, enemyAcc: 0.55, react: 1.3, regen: 9, hp: 150 },
  normal:    { label: 'רגיל', enemyDmg: 0.8, enemyAcc: 0.8, react: 1.0, regen: 6, hp: 100 },
  hard:      { label: 'קשה', enemyDmg: 1.1, enemyAcc: 1.0, react: 0.75, regen: 3, hp: 100 },
  realistic: { label: 'ריאליסטי', enemyDmg: 1.8, enemyAcc: 1.15, react: 0.6, regen: 0, hp: 100 },
};

// progress (unlocks / stars)
const PKEY = 'koach-arye-progress-v1';
export const progress = { unlocked: 1, stars: {}, best: {} , loadout: null};
(function loadP() {
  const st = safeStorage(); if (!st) return;
  try { const raw = st.getItem(PKEY); if (raw) Object.assign(progress, JSON.parse(raw)); } catch (e) { }
})();
export function saveProgress() {
  const st = safeStorage(); if (!st) return;
  try { st.setItem(PKEY, JSON.stringify(progress)); } catch (e) { }
}
