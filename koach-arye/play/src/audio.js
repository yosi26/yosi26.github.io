// Audio: synthesized weapon/explosion/foley SFX, ambience, adaptive music, Hebrew voice lines (MP3 or speech fallback)
import { settings } from './settings.js';
import { SCORES } from './scores.js';
import { VOICE_LINES } from './voicelines.js';

// recorded background bed per map type (audio/amb/*.mp3), on top of the wind and the distant battle
const BED_VOL = { drone: 0.45, city: 0.75, birds: 0.75, desert: 0.65, night: 0.8 };
const ambienceBed = (kind, theme) => kind === 'night' ? 'night' : kind === 'wadi' ? 'desert' : theme === 'gaza' ? 'drone' : theme === 'oldtown' || theme === 'camp' ? 'city' : 'birds';

const SAMPLES = ['rifle', 'ak', 'sniper', 'pistol', 'lmg', 'shotgun', 'suppressed', 'distant', 'explosion', 'mag_out', 'mag', 'bolt', 'imp_stone', 'imp_metal', 'imp_glass', 'ric'];

export class AudioSys {
  constructor() {
    this.ctx = null; this.buffers = {}; this.voiceBuf = {}; this.ready = false; this.voiceQueue = []; this.voiceBusy = false;
    this.onSubtitle = null; this.intensity = 0; this.musicOn = false; this.lastShot = {};
  }
  async init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.music = ctx.createGain(); this.voice = ctx.createGain();
    // hearing chain: every bus passes one low-pass so a nearby blast can muffle the whole mix (and the ring bypasses it)
    this.hearLP = ctx.createBiquadFilter(); this.hearLP.type = 'lowpass'; this.hearLP.frequency.value = 20000; this.hearLP.Q.value = 0.5; this.hearLP.connect(this.master);
    this.sfx.connect(this.hearLP); this.music.connect(this.hearLP); this.voice.connect(this.hearLP);
    this.deaf = 0; this._deafOn = false; this.indoor = 0; this.indoorT = 0;
    try { this.initReverb(); } catch (e) { this.wetIn = null; this.wetOut = null; }
    // radio fx chain for HQ voice
    this.radioIn = ctx.createBiquadFilter(); this.radioIn.type = 'bandpass'; this.radioIn.frequency.value = 1700; this.radioIn.Q.value = 0.7;
    const shaper = ctx.createWaveShaper(); const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.2); } shaper.curve = curve;
    const rg = ctx.createGain(); rg.gain.value = 1.25; this.radioIn.connect(shaper); shaper.connect(rg); rg.connect(this.voice);
    this.applyVolumes();
    await this.synthAll();
    this.ready = true;
    this.loadSamples();
    this.loadVoices();
  }
  // recorded-quality effects replace the synthesized ones; a missing file keeps the synthesized fallback
  async loadSamples() {
    await Promise.all(SAMPLES.map(async name => {
      try { const r = await fetch(`audio/sfx/${name}.mp3`); if (!r.ok) return; this.buffers[name] = await this.ctx.decodeAudioData(await r.arrayBuffer()); } catch (e) { /* keep the synthesized one */ }
    }));
  }
  applyVolumes() {
    if (!this.ctx) return; const s = settings;
    this.master.gain.value = s.masterVol; this.sfx.gain.value = s.sfxVol; this.music.gain.value = s.musicVol * 0.5; this.voice.gain.value = s.voiceVol * 1.2;
    try { window.AndroidMusic?.setVolume(Math.min(1, s.musicVol * s.masterVol * 1.5)); } catch (e) { }
  }
  // ---------- space: indoor reverb / outdoor slap-echo, and hearing damage ----------
  initReverb() {
    const ctx = this.ctx, sr = ctx.sampleRate, mobile = settings.preset === 'mobile';
    const ir = (dur, decay, lp0, lp1, echoes) => {
      const n = Math.floor(sr * dur), b = ctx.createBuffer(2, n, sr);
      for (let c = 0; c < 2; c++) {
        const d = b.getChannelData(c); let y = 0;
        for (let i = 0; i < n; i++) { const t = i / sr; const a = lp0 + (lp1 - lp0) * Math.min(1, t / dur); const x = (Math.random() * 2 - 1) * (echoes ? 0.12 : 1); y += (x - y) * a; d[i] = t < 0.012 ? 0 : y * Math.exp(-t * decay); }
        if (echoes) for (const [et, eg] of echoes) { const k = Math.floor((et + (c ? 0.013 : 0)) * sr); if (k < n) d[k] += eg * (c ? -1 : 1); }
      }
      return b;
    };
    this.revIndoor = ctx.createConvolver(); this.revIndoor.buffer = ir(mobile ? 0.6 : 0.95, 4.2, 0.55, 0.12);
    this.wetIn = ctx.createGain(); this.wetIn.gain.value = 0.02; this.sfx.connect(this.wetIn); this.wetIn.connect(this.revIndoor); this.revIndoor.connect(this.hearLP);
    if (!mobile) {
      this.revEcho = ctx.createConvolver(); this.revEcho.buffer = ir(1.7, 2.2, 0.35, 0.08, [[0.18, 0.5], [0.43, 0.32], [0.76, 0.2], [1.2, 0.1]]);
      this.wetOut = ctx.createGain(); this.wetOut.gain.value = 0.12; this.sfx.connect(this.wetOut); this.wetOut.connect(this.revEcho); this.revEcho.connect(this.hearLP);
    }
  }
  setIndoor(v) { this.indoorT = Math.max(0, Math.min(1, v)); }
  // a close explosion / flashbang: muffled hearing + ringing that fade over several seconds
  deafen(level) {
    if (!this.ctx || !this.ready) return; level = Math.max(0, Math.min(1, level)); if (level <= this.deaf) return;
    this.deaf = level; this._deafOn = true;
    if (level > 0.15) this.play('ring', { vol: 0.04 + level * 0.22, bus: 'direct', vary: 0 });
  }
  // ---------- synthesis ----------
  async render(dur, fn) {
    const sr = 44100; const oc = new OfflineAudioContext(1, Math.ceil(sr * dur), sr); fn(oc); return oc.startRendering();
  }
  noiseBuf(oc, dur) { const b = oc.createBuffer(1, Math.ceil(oc.sampleRate * dur), oc.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  shot(oc, { dur = 0.5, f1 = 1800, f2 = 400, q = 0.8, thump = 90, thumpG = 0.9, crack = 0.8, tail = 0.35, sup = false }) {
    const t = 0; const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, dur);
    const bp = oc.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.setValueAtTime(sup ? 2200 : f1 * 4, t); bp.frequency.exponentialRampToValueAtTime(f2, t + dur * 0.6); bp.Q.value = q;
    const g = oc.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(crack, t + 0.002); g.gain.exponentialRampToValueAtTime(crack * 0.25, t + 0.04); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(t);
    if (!sup) { const o = oc.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(thump * 1.8, t); o.frequency.exponentialRampToValueAtTime(thump * 0.5, t + 0.15);
      const og = oc.createGain(); og.gain.setValueAtTime(thumpG, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(og); og.connect(oc.destination); o.start(t); o.stop(t + 0.25);
      // reverb-ish tail
      const n2 = oc.createBufferSource(); n2.buffer = this.noiseBuf(oc, dur); const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; const g2 = oc.createGain(); g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(tail * 0.3, t + 0.05); g2.gain.exponentialRampToValueAtTime(0.001, t + dur);
      n2.connect(lp); lp.connect(g2); g2.connect(oc.destination); n2.start(t); }
  }
  async synthAll() {
    const B = this.buffers;
    const mk = async (name, dur, fn) => { B[name] = await this.render(dur, fn); };
    await Promise.all([
      mk('rifle', 0.7, oc => this.shot(oc, { dur: 0.7, f1: 2000, f2: 300, thump: 85, crack: 0.9, tail: 0.5 })),
      mk('lmg', 0.7, oc => this.shot(oc, { dur: 0.7, f1: 1600, f2: 260, thump: 75, thumpG: 1, crack: 0.95, tail: 0.6 })),
      mk('sniper', 1.6, oc => this.shot(oc, { dur: 1.6, f1: 2400, f2: 180, thump: 60, thumpG: 1.2, crack: 1, tail: 1 })),
      mk('pistol', 0.45, oc => this.shot(oc, { dur: 0.45, f1: 2600, f2: 500, thump: 120, thumpG: 0.6, crack: 0.75, tail: 0.3 })),
      mk('ak', 0.75, oc => this.shot(oc, { dur: 0.75, f1: 1400, f2: 250, thump: 70, thumpG: 1, crack: 0.85, tail: 0.55 })),
      mk('suppressed', 0.25, oc => this.shot(oc, { dur: 0.25, f1: 900, f2: 300, crack: 0.45, sup: true })),
      mk('shotgun', 0.8, oc => this.shot(oc, { dur: 0.8, f1: 1300, f2: 200, thump: 65, thumpG: 1.2, crack: 1, tail: 0.7 })),
      mk('mag_out', 0.12, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.1); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 3; const g = oc.createGain(); g.gain.setValueAtTime(0.6, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.08); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('bolt', 0.3, oc => { for (const [t, f] of [[0, 1800], [0.14, 1100]]) { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.1); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 2.5; const g = oc.createGain(); g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.07); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(t); } }),
      // brass casing tinkling on the floor
      mk('casing', 0.5, oc => { for (const [t, f, v] of [[0, 5200, 0.22], [0.004, 7900, 0.12], [0.13, 5450, 0.13], [0.21, 6100, 0.07], [0.27, 5300, 0.04]]) { const o = oc.createOscillator(); o.frequency.value = f; const g = oc.createGain(); g.gain.setValueAtTime(0, 0); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09); o.connect(g); g.connect(oc.destination); o.start(t); o.stop(t + 0.1); } }),
      // headshot: a hard dry crack over a dull thud
      mk('headshot', 0.2, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.2); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 2; const g = oc.createGain(); g.gain.setValueAtTime(0.9, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.05); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(); const o = oc.createOscillator(); o.frequency.setValueAtTime(240, 0); o.frequency.exponentialRampToValueAtTime(70, 0.12); const og = oc.createGain(); og.gain.setValueAtTime(0.7, 0); og.gain.exponentialRampToValueAtTime(0.001, 0.14); o.connect(og); og.connect(oc.destination); o.start(); o.stop(0.18); }),
      mk('distant', 1.4, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 1.4); const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; const g = oc.createGain(); g.gain.setValueAtTime(0.6, 0); g.gain.exponentialRampToValueAtTime(0.001, 1.3); n.connect(lp); lp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('explosion', 3.2, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 3.2); const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(3000, 0); lp.frequency.exponentialRampToValueAtTime(120, 2.5); const g = oc.createGain(); g.gain.setValueAtTime(1, 0); g.gain.exponentialRampToValueAtTime(0.001, 3.1); n.connect(lp); lp.connect(g); g.connect(oc.destination); n.start();
        const o = oc.createOscillator(); o.frequency.setValueAtTime(70, 0); o.frequency.exponentialRampToValueAtTime(25, 1.2); const og = oc.createGain(); og.gain.setValueAtTime(1.3, 0); og.gain.exponentialRampToValueAtTime(0.001, 1.6); o.connect(og); og.connect(oc.destination); o.start(); o.stop(1.7); }),
      mk('step', 0.12, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.12); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.9; const g = oc.createGain(); g.gain.setValueAtTime(0.5, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.1); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('click', 0.08, oc => { const o = oc.createOscillator(); o.type = 'square'; o.frequency.value = 2400; const g = oc.createGain(); g.gain.setValueAtTime(0.25, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.05); o.connect(g); g.connect(oc.destination); o.start(); o.stop(0.06); }),
      mk('mag', 0.35, oc => { for (const [t, f] of [[0, 900], [0.18, 1400]]) { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.1); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 3; const g = oc.createGain(); g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(t); } }),
      mk('hit', 0.1, oc => { const o = oc.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(1800, 0); o.frequency.exponentialRampToValueAtTime(900, 0.06); const g = oc.createGain(); g.gain.setValueAtTime(0.35, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.08); o.connect(g); g.connect(oc.destination); o.start(); o.stop(0.1); }),
      mk('kill', 0.25, oc => { for (const [t, f] of [[0, 1400], [0.07, 2100]]) { const o = oc.createOscillator(); o.type = 'triangle'; o.frequency.value = f; const g = oc.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12); o.connect(g); g.connect(oc.destination); o.start(t); o.stop(t + 0.14); } }),
      mk('whiz', 0.3, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.3); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(4000, 0); bp.frequency.exponentialRampToValueAtTime(1500, 0.25); bp.Q.value = 4; const g = oc.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.5, 0.08); g.gain.exponentialRampToValueAtTime(0.001, 0.28); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('crack', 0.14, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.14); const hp = oc.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2200; const g = oc.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.9, 0.0008); g.gain.exponentialRampToValueAtTime(0.001, 0.11); n.connect(hp); hp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('imp_stone', 0.22, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.22); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.8; const g = oc.createGain(); g.gain.setValueAtTime(0.7, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.14); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(); const o = oc.createOscillator(); o.frequency.setValueAtTime(170, 0); o.frequency.exponentialRampToValueAtTime(60, 0.12); const og = oc.createGain(); og.gain.setValueAtTime(0.5, 0); og.gain.exponentialRampToValueAtTime(0.001, 0.14); o.connect(og); og.connect(oc.destination); o.start(); o.stop(0.2); }),
      mk('imp_wood', 0.2, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.2); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = 1.4; const g = oc.createGain(); g.gain.setValueAtTime(0.6, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.1); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(); const o = oc.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(330, 0); o.frequency.exponentialRampToValueAtTime(140, 0.09); const og = oc.createGain(); og.gain.setValueAtTime(0.5, 0); og.gain.exponentialRampToValueAtTime(0.001, 0.1); o.connect(og); og.connect(oc.destination); o.start(); o.stop(0.18); }),
      mk('imp_metal', 0.6, oc => { for (const [f, gg, dd] of [[2350, 0.32, 0.5], [3790, 0.2, 0.34], [5210, 0.12, 0.22]]) { const o = oc.createOscillator(); o.frequency.value = f; const g = oc.createGain(); g.gain.setValueAtTime(gg, 0); g.gain.exponentialRampToValueAtTime(0.001, dd); o.connect(g); g.connect(oc.destination); o.start(); o.stop(dd + 0.02); } const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.05); const hp = oc.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000; const g2 = oc.createGain(); g2.gain.setValueAtTime(0.5, 0); g2.gain.exponentialRampToValueAtTime(0.001, 0.04); n.connect(hp); hp.connect(g2); g2.connect(oc.destination); n.start(); }),
      mk('imp_glass', 0.6, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.5); const hp = oc.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3200; const g = oc.createGain(); g.gain.setValueAtTime(0.55, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.32); n.connect(hp); hp.connect(g); g.connect(oc.destination); n.start(); for (let i = 0; i < 9; i++) { const t = 0.03 + Math.random() * 0.4; const o = oc.createOscillator(); o.frequency.value = 3800 + Math.random() * 3200; const gg = oc.createGain(); gg.gain.setValueAtTime(0.12, t); gg.gain.exponentialRampToValueAtTime(0.001, t + 0.07); o.connect(gg); gg.connect(oc.destination); o.start(t); o.stop(t + 0.09); } }),
      mk('imp_dirt', 0.22, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.22); const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; const g = oc.createGain(); g.gain.setValueAtTime(0.55, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.18); n.connect(lp); lp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('imp_flesh', 0.18, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.18); const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; const g = oc.createGain(); g.gain.setValueAtTime(0.7, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.12); n.connect(lp); lp.connect(g); g.connect(oc.destination); n.start(); const o = oc.createOscillator(); o.frequency.setValueAtTime(110, 0); o.frequency.exponentialRampToValueAtTime(55, 0.1); const og = oc.createGain(); og.gain.setValueAtTime(0.5, 0); og.gain.exponentialRampToValueAtTime(0.001, 0.12); o.connect(og); og.connect(oc.destination); o.start(); o.stop(0.15); }),
      mk('body_fall', 0.4, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.4); const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; const g = oc.createGain(); g.gain.setValueAtTime(0.9, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.3); n.connect(lp); lp.connect(g); g.connect(oc.destination); n.start(); const o = oc.createOscillator(); o.frequency.setValueAtTime(80, 0); o.frequency.exponentialRampToValueAtTime(38, 0.25); const og = oc.createGain(); og.gain.setValueAtTime(0.8, 0); og.gain.exponentialRampToValueAtTime(0.001, 0.28); o.connect(og); og.connect(oc.destination); o.start(); o.stop(0.34); }),
      mk('ric', 0.4, oc => { const o = oc.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(3200, 0); o.frequency.exponentialRampToValueAtTime(1200, 0.35); const g = oc.createGain(); g.gain.setValueAtTime(0.12, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.35); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500; o.connect(bp); bp.connect(g); g.connect(oc.destination); o.start(); o.stop(0.4); }),
      mk('pin', 0.3, oc => { const o = oc.createOscillator(); o.type = 'square'; o.frequency.value = 3200; const g = oc.createGain(); g.gain.setValueAtTime(0.1, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.2); o.connect(g); g.connect(oc.destination); o.start(); o.stop(0.25); }),
      mk('squelch', 0.18, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 0.18); const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 1.5; const g = oc.createGain(); g.gain.setValueAtTime(0.18, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.17); n.connect(bp); bp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('ui', 0.12, oc => { const o = oc.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(660, 0); o.frequency.exponentialRampToValueAtTime(990, 0.08); const g = oc.createGain(); g.gain.setValueAtTime(0.2, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.1); o.connect(g); g.connect(oc.destination); o.start(); o.stop(0.12); }),
      mk('beep', 0.15, oc => { const o = oc.createOscillator(); o.type = 'square'; o.frequency.value = 1500; const g = oc.createGain(); g.gain.setValueAtTime(0.12, 0); g.gain.exponentialRampToValueAtTime(0.001, 0.12); o.connect(g); g.connect(oc.destination); o.start(); o.stop(0.14); }),
      mk('ring', 4, oc => { const o = oc.createOscillator(); o.type = 'sine'; o.frequency.value = 3600; const g = oc.createGain(); g.gain.setValueAtTime(0.25, 0); g.gain.exponentialRampToValueAtTime(0.001, 3.8); o.connect(g); g.connect(oc.destination); o.start(); o.stop(4); }),
      mk('wind', 6, oc => { const n = oc.createBufferSource(); n.buffer = this.noiseBuf(oc, 6); const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; const g = oc.createGain(); g.gain.value = 0.35; n.connect(lp); lp.connect(g); g.connect(oc.destination); n.start(); }),
      mk('crickets', 4, oc => { for (let i = 0; i < 26; i++) { const t = Math.random() * 3.8; const o = oc.createOscillator(); o.frequency.value = 4200 + Math.random() * 600; const g = oc.createGain(); g.gain.setValueAtTime(0, t); for (let k = 0; k < 4; k++) { g.gain.setValueAtTime(0.02, t + k * 0.03); g.gain.setValueAtTime(0, t + k * 0.03 + 0.015); } o.connect(g); g.connect(oc.destination); o.start(t); o.stop(t + 0.15); } }),
    ]);
  }
  // ---------- playback ----------
  setListener(pos, fwd) {
    if (!this.ctx) return; const L = this.ctx.listener;
    if (L.positionX) { L.positionX.value = pos.x; L.positionY.value = pos.y; L.positionZ.value = pos.z; L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    else { L.setPosition(pos.x, pos.y, pos.z); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
    this.lpos = pos;
  }
  play(name, opt = {}) {
    if (!this.ready) return null; const b = this.buffers[name]; if (!b) return null;
    const ctx = this.ctx; const src = ctx.createBufferSource(); src.buffer = b; src.playbackRate.value = (opt.rate || 1) * (1 + (Math.random() - 0.5) * (opt.vary ?? 0.08));
    const g = ctx.createGain(); g.gain.value = opt.vol ?? 1;
    let node = src;
    if (opt.pos && this.lpos) {
      const d = Math.hypot(opt.pos.x - this.lpos.x, opt.pos.y - this.lpos.y, opt.pos.z - this.lpos.z);
      // air absorption: far sounds lose their highs, and a wall in between muffles them further
      if (d > 14 || opt.occl) {
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(name === 'explosion' ? 600 : 420, (name === 'explosion' ? 9000 : 13000) - d * (name === 'explosion' ? 30 : 55)) * (opt.occl ? 0.2 : 1);
        node.connect(lp); node = lp; if (opt.occl) g.gain.value *= 0.6;
      }
      const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = opt.ref || 4; p.rolloffFactor = opt.roll ?? 1; p.maxDistance = 1000;
      if (p.positionX) { p.positionX.value = opt.pos.x; p.positionY.value = opt.pos.y; p.positionZ.value = opt.pos.z; } else p.setPosition(opt.pos.x, opt.pos.y, opt.pos.z);
      node.connect(p); node = p;
    }
    node.connect(g); g.connect(opt.bus === 'music' ? this.music : opt.bus === 'direct' ? this.master : this.sfx); src.loop = !!opt.loop; src.start(ctx.currentTime + (opt.delay || 0));
    return { src, g };
  }
  startAmbience(kind, theme) {
    this.stopAmbience(); if (!this.ready) return;
    this.amb = [this.play('wind', { loop: true, vol: kind === 'wadi' ? 0.45 : 0.22, vary: 0 })];
    for (const a of this.amb) if (a) a.base = a.g.gain.value;
    this.playBed(ambienceBed(kind, theme));
    this.deaf = 0; this._deafOn = false; this.indoor = 0; this.indoorT = 0;
    this.distantTimer = 2;
    this.ambKind = kind;
  }
  // loaded on first use and cached; fades in under tick()
  async playBed(name) {
    const gen = this._ambGen, key = 'amb_' + name;
    try {
      if (!this.buffers[key]) { const r = await fetch(`audio/amb/${name}.mp3`); if (!r.ok) throw new Error('no bed'); this.buffers[key] = await this.ctx.decodeAudioData(await r.arrayBuffer()); }
    } catch (e) { if (name !== 'night' || gen !== this._ambGen || !this.amb) return; }
    if (gen !== this._ambGen || !this.amb) return;   // the mission ended (or another one started) while loading
    const rec = this.buffers[key], a = this.play(rec ? key : 'crickets', { loop: true, vol: 0, vary: 0 }); if (!a) return;
    if (rec) { a.src.loopStart = 0.06; a.src.loopEnd = rec.duration - 0.06; }
    a.base = rec ? BED_VOL[name] : 0.5; a.fade = 0; this.amb.push(a);
  }
  stopAmbience() { this._ambGen = (this._ambGen || 0) + 1; if (this.amb) for (const a of this.amb) try { a?.src.stop(); } catch (e) { } this.amb = null; }
  tick(dt) {
    if (!this.ready) return;
    const k = 1 - Math.exp(-3 * dt); this.indoor += (this.indoorT - this.indoor) * k;
    if (this.wetIn) this.wetIn.gain.value = 0.02 + 0.55 * this.indoor;
    if (this.wetOut) this.wetOut.gain.value = 0.14 * (1 - this.indoor);
    if (this.amb) for (const a of this.amb) if (a && a.base !== undefined) { if (a.fade < 1) a.fade = Math.min(1, a.fade + dt / 2); a.g.gain.value = a.base * (a.fade ?? 1) * (1 - 0.65 * this.indoor); }
    if (this._deafOn) {
      this.deaf = Math.max(0, this.deaf - dt * 0.1); const now = this.ctx.currentTime;
      this.hearLP.frequency.setTargetAtTime(this.deaf > 0.001 ? 20000 * Math.pow(0.03, this.deaf) : 20000, now, 0.05);
      this.sfx.gain.value = settings.sfxVol * (1 - 0.45 * this.deaf);
      if (this.deaf <= 0.001) { this._deafOn = false; this.sfx.gain.value = settings.sfxVol; }
    }
    if (this.ambKind && this.ambKind !== 'night-quiet') {
      this.distantTimer -= dt;
      if (this.distantTimer <= 0 && this.lpos) { // distant battle
        this.distantTimer = 1.5 + Math.random() * (this.ambKind === 'war' ? 3 : 9);
        const a = Math.random() * 6.28, d = 250 + Math.random() * 400; const pos = { x: this.lpos.x + Math.cos(a) * d, y: 10, z: this.lpos.z + Math.sin(a) * d };
        const burst = Math.random() < 0.6 ? Math.floor(2 + Math.random() * 6) : 1;
        for (let i = 0; i < burst; i++) this.play('distant', { pos, vol: 0.5, delay: i * 0.1, ref: 30, roll: 0.6 });
        if (this.ambKind === 'war' && Math.random() < 0.15) this.play('explosion', { pos, vol: 0.5, ref: 40, roll: 0.5, rate: 0.7 });
      }
    }
    this.musicTick(dt); this.scoreTick(dt);
  }
  // ---------- adaptive music ----------
  startMusic(mood = 'tense') {
    if (!this.ready) return; this.stopMusic(); this.musicOn = true; this.mood = mood; this.nextBeat = this.ctx.currentTime + 0.2; this.beat = 0;
    const ctx = this.ctx; const pad = ctx.createGain(); pad.gain.value = 0; pad.connect(this.music); this.padGain = pad;
    const root = mood === 'menu' ? 55 : 49; this.padOsc = [];
    for (const [f, type, det] of [[root, 'sawtooth', -6], [root * 1.5, 'sawtooth', 5], [root * 2, 'triangle', 0], [root * 1.189, 'sine', 0]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; o.connect(lp); lp.connect(pad); o.start(); this.padOsc.push(o); this.padLP = lp;
    }
    pad.gain.linearRampToValueAtTime(mood === 'menu' ? 0.09 : 0.06, ctx.currentTime + 3);
  }
  stopMusic() { this.musicOn = false; if (this.padOsc) { for (const o of this.padOsc) try { o.stop(); } catch (e) { } this.padOsc = null; } this.stopScore(0.8); }
  // ---------- mission soundtrack (loopable Suno tracks, one per mission mood) ----------
  async playScore(key, fade = 2.5) {
    const info = SCORES[key]; if (!info || !this.ready) return false;
    const gen = this._scoreGen = (this._scoreGen || 0) + 1; const bufs = this._scoreBufs || (this._scoreBufs = {});
    let buf = bufs[key];
    if (!buf) { try { const r = await fetch(info.url); if (!r.ok) throw new Error('no score'); buf = bufs[key] = await this.ctx.decodeAudioData(await r.arrayBuffer()); } catch (e) { return false; } }
    if (gen !== this._scoreGen) return true;   // superseded by a newer request or stopped: nothing to do
    this._killScore(0.3);
    const ctx = this.ctx, t = ctx.currentTime; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + fade); g.connect(this.music);
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; if (info.loop && info.loop[1] <= buf.duration) { src.loopStart = info.loop[0]; src.loopEnd = info.loop[1]; }
    src.connect(g); src.start(t + 0.05); this.score = { src, g, key, level: 0.5 }; this.scoreDuck = 1; return true;
  }
  _killScore(fade) {
    const s = this.score; this.score = null; if (!s || !this.ctx) return; const t = this.ctx.currentTime;
    try { s.g.gain.cancelScheduledValues(t); s.g.gain.setValueAtTime(Math.max(0.0001, s.g.gain.value), t); s.g.gain.exponentialRampToValueAtTime(0.0001, t + fade); s.src.stop(t + fade + 0.05); } catch (e) { }
  }
  stopScore(fade = 0.6) { this._scoreGen = (this._scoreGen || 0) + 1; this._killScore(fade); }
  setScoreDuck(v) {   // pause menu: soundtrack drops to a murmur (tick() does not run while paused, so ramp it here)
    this.scoreDuck = v; const s = this.score; if (!s || !this.ctx) return;
    const to = (0.5 + 0.45 * Math.min(1, this.intensity || 0)) * v, t = this.ctx.currentTime; s.level = to;
    try { s.g.gain.cancelScheduledValues(t); s.g.gain.setValueAtTime(Math.max(0.0001, s.g.gain.value), t); s.g.gain.linearRampToValueAtTime(to, t + 0.3); } catch (e) { }
  }
  // the soundtrack swells with the fight: calm patrols sit under the foley, firefights bring it up
  scoreTick(dt) {
    const s = this.score; if (!s) return; const target = (0.5 + 0.45 * Math.min(1, this.intensity || 0)) * (this.scoreDuck ?? 1);
    s.level += (target - s.level) * Math.min(1, dt * 1.2); s.g.gain.value = s.level;
  }
  musicTick() {
    if (!this.musicOn || !this.ctx) return; const ctx = this.ctx; const bpm = this.mood === 'menu' ? 84 : 96; const spb = 60 / bpm / 2;
    while (this.nextBeat < ctx.currentTime + 0.15) {
      const t = this.nextBeat; const b = this.beat++; const I = this.mood === 'menu' ? 0.35 : this.intensity;
      if (I > 0.05) {
        if (b % 8 === 0 || (b % 8 === 5 && I > 0.5) || (b % 16 === 14 && I > 0.3)) this.drum(t, 55, 0.5 * (0.4 + I));
        if (I > 0.45 && b % 2 === 1) this.hat(t, 0.05 * I);
        if (b % 4 === 2 && I > 0.25) this.drum(t, 110, 0.18 * I, 0.12);
      }
      if (this.mood === 'menu' && b % 16 === 0) this.pluck(t, [220, 261.6, 196, 233][(b / 16) % 4 | 0]);
      this.nextBeat += spb;
    }
  }
  drum(t, f, v, len = 0.45) { const ctx = this.ctx; const o = ctx.createOscillator(); o.frequency.setValueAtTime(f * 2.2, t); o.frequency.exponentialRampToValueAtTime(f * 0.6, t + len * 0.5); const g = ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g); g.connect(this.music); o.start(t); o.stop(t + len + 0.05); }
  hat(t, v) { const ctx = this.ctx; const src = ctx.createBufferSource(); src.buffer = this.buffers.step; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6000; const g = ctx.createGain(); g.gain.value = v * 4; src.connect(hp); hp.connect(g); g.connect(this.music); src.start(t); }
  pluck(t, f) { const ctx = this.ctx; const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 2.4); o.connect(g); g.connect(this.music); o.start(t); o.stop(t + 2.5); }

  // ---------- voice ----------
  async loadVoices() {
    await Promise.all(Object.keys(VOICE_LINES).map(id => this.loadVoice(id)));
    this.voiceCount = Object.keys(this.voiceBuf).length;
  }
  loadVoice(id) {
    this.voicePending ||= {};
    return this.voicePending[id] ||= (async () => {
      try {
        const res = await fetch(`voice/${id}.mp3`); if (!res.ok) return; const ab = await res.arrayBuffer();
        // speech needs no more than 22 kHz: half the memory of decoding at the device rate
        let dec = this.ctx; try { dec = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 22050); } catch (e) { }
        this.voiceBuf[id] = await new Promise((ok, no) => dec.decodeAudioData(ab, ok, no));
      } catch (e) { /* missing file: speech fallback */ }
    })();
  }
  // cut whatever is being said (a new mission or leaving one)
  stopVoice() {
    this._voiceGen = (this._voiceGen || 0) + 1; this.voiceQueue = []; this.voiceBusy = false; this.lastSaid = null;
    if (this.voiceSrc) { this.voiceSrc.onended = null; try { this.voiceSrc.stop(); } catch (e) { } this.voiceSrc = null; }
    try { window.AndroidTTS?.stop?.(); } catch (e) { }
    try { speechSynthesis.cancel(); } catch (e) { }
    this.onSubtitle?.(null);
  }
  say(id, { priority = 1, force = false } = {}) {
    const line = VOICE_LINES[id]; if (!line) return;
    this.onSayNet?.(id, { priority, force });
    const now = performance.now();
    if (!force && this.lastSaid && this.lastSaid[id] && now - this.lastSaid[id] < 6000) return;
    (this.lastSaid ||= {})[id] = now;
    if (this.voiceBusy) { if (priority >= 2) this.voiceQueue.unshift(id); else if (this.voiceQueue.length < 2) this.voiceQueue.push(id); return; }
    this._speak(id, line);
  }
  _speak(id, line) {
    this.voiceBusy = true; let fired = false; const gen = this._voiceGen || 0; const done = () => { if (fired || gen !== (this._voiceGen || 0)) return; fired = true; this.voiceBusy = false; this.onSubtitle?.(null); const n = this.voiceQueue.shift(); if (n) setTimeout(() => this.say(n, { force: true }), 150); };
    this.onSubtitle?.(line);
    // a recording that is still loading (first briefing on a slow phone) is worth a short wait
    if (!this.voiceBuf[id] && this.ctx) Promise.race([this.loadVoice(id), new Promise(r => setTimeout(r, 2500))]).then(() => { if (gen === (this._voiceGen || 0)) this._sound(id, line, done); });
    else this._sound(id, line, done);
  }
  _sound(id, line, done) {
    const buf = this.voiceBuf[id];
    if (buf && this.ctx) {
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      if (line.radio && settings.radioFx) { this.play('squelch', { vol: 0.6 }); src.connect(this.radioIn); } else src.connect(this.voice);
      src.onended = () => { if (line.radio && settings.radioFx) this.play('squelch', { vol: 0.5 }); done(); };
      src.start(this.ctx.currentTime + (line.radio ? 0.12 : 0)); this.voiceSrc = src;
      return;
    }
    // Android app: native Hebrew text-to-speech bridge
    if (window.AndroidTTS && window.AndroidTTS.ready()) {
      try {
        AndroidTTS.speak(line.text, line.radio ? 1.05 : 1.12, { hq: 0.8, hero: 0.95, dan: 1.15, alon: 1.05 }[line.who] || 1);
        let n = 0; const iv = setInterval(() => { n++; if ((n > 3 && !AndroidTTS.speaking()) || n > 60) { clearInterval(iv); done(); } }, 200);
        return;
      } catch (e) { }
    }
    // speech synthesis fallback (Hebrew)
    try {
      const u = new SpeechSynthesisUtterance(line.text); u.lang = 'he-IL';
      const vs = speechSynthesis.getVoices().filter(v => v.lang && v.lang.toLowerCase().startsWith('he'));
      if (vs.length) u.voice = vs[0];
      u.rate = line.radio ? 1.05 : 1.15; u.pitch = { hq: 0.8, hero: 0.95, dan: 1.15, alon: 1.05 }[line.who] || 1; u.volume = settings.voiceVol;
      u.onend = done; u.onerror = done; speechSynthesis.speak(u);
      setTimeout(() => { if (this.voiceBusy) done(); }, 9000);
    } catch (e) { setTimeout(done, 2500); }
  }
}
