// App bootstrap: renderer, menus with live 3D backdrop, mission lifecycle, main loop
import * as THREE from 'three';
import { GFX } from './renderer.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { AudioSys } from './audio.js';
import { UI } from './ui.js';
import { Game, ENVS } from './game.js';
import { buildGaza } from './levels.js';
import { settings } from './settings.js';
import { clearMatCache } from './world.js';
import { clearTextureCache } from './textures.js';
import { HERO } from './humanoid.js';
import { SCORES } from './scores.js';
import { Comm } from './voice.js';
import { MISSIONS } from './missions.js';
import './missions2.js';
import { snapshot, writeSave, readSave, clearSave } from './save.js';
import { Session } from './mp.js';
import { installTaps } from './taps.js';
import { countEntry } from './entry.js';

class App {
  constructor() {
    this.canvas = document.getElementById('c');
    this.gfx = new GFX(this.canvas); this.hud = new HUD(); this.input = new Input(this.canvas); this.audio = new AudioSys();
    this.audio.onSubtitle = (l) => this.hud.subtitle(l);
    document.documentElement.style.setProperty('--hud', settings.hudScale || 1);
    this.session = new Session(this); this.ui = new UI(this); this.game = null; this.comm = new Comm(this); this.last = performance.now();
    installTaps(() => this.ui.changedAt); window.addEventListener('resize', () => this.askShots()); this.canvas.addEventListener('webglcontextrestored', () => this.askShots());
    this.input.onLockChange = (locked) => { if (!locked && this.game?.running && !this.menuOpen && !this.input.touch && !this._ignoreUnlock) this.pause(); };
    window.addEventListener('keydown', e => { if (e.code === 'Escape' && this.game?.running) { if (this.menuOpen) this.resume(); else this.pause(); } });
    document.querySelector('[data-btn=pause]')?.addEventListener('touchstart', e => { e.preventDefault(); this.pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.game?.running && !this.menuOpen) this.pause(); if (document.hidden && this.comm?.on) this.comm.stop(); });
    document.addEventListener('visibilitychange', () => { this.askShots(); const c = this.audio.ctx; if (!c) return; if (document.hidden) c.suspend?.().catch(() => {}); else c.resume?.().catch(() => {}); });
    this.buildMenuScene();
    requestAnimationFrame(t => this.loop(t));
    this.isApp = /KoachAryeApp/.test(navigator.userAgent);
    this.isDesktop = /KoachAryeDesktop/.test(navigator.userAgent);
    window.addEventListener('pagehide', () => this.saveGame());
    // links: the Android app hands them to the phone (WhatsApp, mail, browser) instead of loading them inside the game
    document.addEventListener('click', e => { const a = e.target.closest?.('a[href]'); if (a && window.AndroidTTS?.open) { e.preventDefault(); window.AndroidTTS.open(a.href); } });
    if (!this.isApp && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
      const had = !!navigator.serviceWorker.controller; let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had || reloaded) return; reloaded = true; if (!this.game?.running) location.reload(); });   // new version installed: reload once from the menu
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update?.()).catch(() => {});
    }
    const fi = new Image(); fi.onload = () => { HERO.face = fi; }; fi.src = 'assets/hero-face.png';
    // optional personal media: assets/intro.mp4 (opening video), assets/theme.mp3 (menu music)
    this.media = {};
    const has = (u) => fetch(u, { method: 'HEAD' }).then(r => r.ok && +(r.headers.get('content-length') || 1) > 0).catch(() => false);
    has('assets/intro.mp4').then(ok => { this.media.intro = ok; this.media.introAudio = ok; });
    // menu music: your own assets/theme.mp3 overrides the built-in original theme (assets/theme-arye.mp3, original Suno soundtrack, see scores.js)
    this.themeInfo = { url: SCORES.main.url, loop: SCORES.main.loop, builtin: true };
    has('assets/theme.mp3').then(ok => { if (ok) this.themeInfo = { url: 'assets/theme.mp3', loop: null, builtin: false }; });
    window.__androidBack = () => { if (this.game?.running) { if (this.menuOpen) this.resume(); else this.pause(); return 'ok'; } if (this.ui.cur && this.ui.cur !== 'title') { this.ui.go('title'); return 'ok'; } return 'exit'; };
  }
  // On a phone the menu lies over a still picture: a live 3D city behind it takes the whole processor and the buttons wait in line for seconds.
  buildMenuScene() {
    if (this.input.touch) { document.body.classList.add('menubg'); return; }
    try {
      this.hud.loading(true, 'טוען...');
      this.menuLevel = buildGaza(this.gfx.scene, 101);
      this.gfx.setEnvironment(ENVS.dawn);
      this.menuT = 0;
    } catch (e) { console.error(e); }
    this.hud.loading(false);
  }
  disposeMenuScene() {
    document.body.classList.remove('menubg');
    if (!this.menuLevel) return; this.menuLevel.world.dispose(); this.gfx.scene.remove(this.menuLevel.extra);
    this.menuLevel.extra.traverse(o => o.geometry?.dispose()); this.menuLevel = null; clearMatCache(); clearTextureCache();
  }
  async loadTheme() {
    const info = this.themeInfo; if (this._themeBuf && this._themeUrl === info.url) return this._themeBuf;
    try { const r = await fetch(info.url); if (!r.ok) throw new Error('no theme'); this._themeBuf = await this.audio.ctx.decodeAudioData(await r.arrayBuffer()); this._themeUrl = info.url; }
    catch (e) { this._themeBuf = null; }
    return this._themeBuf;
  }
  menuMusic() {
    if (window.AndroidMusic && this.themeInfo.builtin) { // APK: native player (independent of WebView audio quirks)
      this.audio.init();
      if (this.game?.running || this._nativeMusic) return;
      this.audio.stopMusic(); this._nativeMusic = true;
      try { window.AndroidMusic.play('assets/theme-intro.ogg', 'assets/theme-loop.ogg', Math.min(1, settings.musicVol * settings.masterVol * 1.5)); } catch (e) { this._nativeMusic = false; }
      return;
    }
    this.audio.init().then(async () => {
      if (this.game?.running || this.themeSrc || this._themePending) return;
      const gen = this._themeGen = (this._themeGen || 0) + 1; this._themePending = true;
      const buf = this.audio.ctx ? await this.loadTheme() : null; this._themePending = false;
      if (this.game?.running || this.themeSrc || gen !== this._themeGen) return;
      if (!buf) { this.audio.startMusic('menu'); return; }
      this.audio.stopMusic();
      const ctx = this.audio.ctx; const t = ctx.currentTime; const lp = this.themeInfo.loop;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.6, t + 0.8); g.connect(this.audio.music);
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      if (lp && lp[1] <= buf.duration) { src.loopStart = lp[0]; src.loopEnd = lp[1]; }
      src.connect(g); src.start(t + 0.05); this.themeSrc = src; this.themeGain = g;
    });
  }
  stopTheme(fade = 0.7) {
    this._themeGen = (this._themeGen || 0) + 1;
    if (this._nativeMusic) { this._nativeMusic = false; try { window.AndroidMusic.stop(Math.round(fade * 1000)); } catch (e) { } }
    const src = this.themeSrc, g = this.themeGain; this.themeSrc = null; this.themeGain = null; if (!src) return;
    const t = this.audio.ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    try { src.stop(t + fade + 0.05); } catch (e) { }
  }
  // behind the pause menu and the result nothing moves: a few frames are drawn when something changed, and then the processor is free for the buttons
  askShots(n = 3) { this.shots = Math.max(this.shots || 0, n); }
  applySettings() { this.askShots(); this.gfx.applySettings(); this.audio.applyVolumes(); document.documentElement.style.setProperty('--hud', settings.hudScale || 1); }
  // ---------- save / resume ----------
  saveGame(kind = 'save') {
    const G = this.game; if (!G || !G.running || G.failed || G.done || G.net || !G.player?.alive) return false;
    try { return writeSave(kind, snapshot(G)); } catch (e) { console.warn('[save]', e); return false; }
  }
  resumeFrom(kind) {
    const s = kind === 'cp' ? readSave('cp') : readSave('save') || readSave('cp'); const m = s && MISSIONS.find(x => x.id === s.mission); if (!m) return;
    this.startMission(m, s.loadout, { data: s, checkpoint: kind === 'cp' });
  }
  // ---------- exit ----------
  exitGame() {
    this.saveGame(); if (this.game) this.quitToMenu(true);
    this.stopTheme(0); this.audio.stopVoice(); this.audio.stopMusic();
    if (window.AndroidTTS?.quit) { window.AndroidTTS.quit(); return; }
    window.close();   // closes the Windows app and installed web apps; an ordinary browser tab ignores it, so say goodbye there
    setTimeout(() => this.ui.go('bye'), 150);
  }
  async startMission(m, loadout, resume = null, net = null) {
    if (!net && this.session.active) this.session.close();
    this.netMenu = false; this.ui.flush();
    await this.audio.init();
    this.ui.hideAll(); this.hud.loading(true, 'בונה את זירת המבצע...');
    this.audio.stopMusic(); this.stopTheme(); this.audio.stopVoice();
    await new Promise(r => setTimeout(r, 50));
    if (this.game) { this.game.dispose(); this.game = null; }
    this.disposeMenuScene();
    this.mission = m; this.loadout = loadout;
    this.game = new Game(this.gfx, this.audio, this.hud, this.input);
    this.input.enabled = true; this.input.lock();
    this.game.onAutosave = () => this.saveGame(); this.game.onStage = () => { this.saveGame('cp'); this.saveGame(); };
    try { await this.game.start(m, loadout, (st) => this.onEnd(st), resume, net); this.comm.refresh(); }
    catch (e) { console.error(e); this.hud.loading(false); alert('שגיאה בטעינת המשימה: ' + e.message); this.quitToMenu(); }
  }
  onEnd(st) {
    this.askShots();
    setTimeout(() => this.comm.refresh(), 0);
    const net = this.game?.net; if (!net) clearSave(st.success ? null : 'save'); this.netMenu = false; this.input.enabled = false; this.hud.show(false);
    if (net) { net.detach(); this.ui.showNetResult(this.mission, st, this.session.gameOver(st)); } else this.ui.showResult(this.mission, st);
    this.audio.stopAmbience(); this.menuMusic();
  }
  // in a network match the menu opens on top of a game that keeps running
  get menuOpen() { return !!this.game && (this.game.paused || !!this.netMenu); }
  pause() { if (!this.game?.running) return; this.askShots();
    if (this.game.net) { this.netMenu = true; this.input.enabled = false; this.input.reset(); this._ignoreUnlock = true; this.input.unlock(); this._ignoreUnlock = false; this.ui.setBack = 'pause'; this.ui.go('pause'); return; } this.saveGame(); this.audio.setScoreDuck?.(0.3); this.game.paused = true; this.input.enabled = false; this._ignoreUnlock = true; this.input.unlock(); this._ignoreUnlock = false; this.ui.setBack = 'pause'; this.ui.go('pause'); try { speechSynthesis?.pause?.(); } catch (e) { } this.audio.ctx?.suspend(); }
  resume() { if (!this.game) return; this.ui.flush(); if (this.game.net) { this.netMenu = false; this.ui.hideAll(); this.input.enabled = true; this.input.lock(); return; } this.audio.setScoreDuck?.(1); this.ui.hideAll(); this.game.paused = false; this.input.enabled = true; this.input.lock(); this.audio.ctx?.resume(); try { speechSynthesis?.resume?.(); } catch (e) { } this.last = performance.now(); }
  restart() { this.audio.ctx?.resume(); this.startMission(this.mission, this.ui.loadout); }
  quitToMenu(silent) {
    this.saveGame(); this.netMenu = false; if (this.session.active) this.session.close(); this.audio.ctx?.resume(); this.audio.stopVoice(); if (this.game) { this.game.dispose(); this.game = null; } this.input.enabled = false; this.input.unlock();
    this.hud.show(false); this.buildMenuScene(); if (!silent) this.ui.go('title'); this.menuMusic();
  }
  // ---------- network ----------
  backToRoom() {
    this.netMenu = false; this.audio.ctx?.resume(); this.audio.stopVoice(); if (this.game) { this.game.dispose(); this.game = null; }
    this.input.enabled = false; this.input.unlock(); this.hud.show(false); this.buildMenuScene(); this.ui.go('net'); this.menuMusic();
  }
  netLost(playing) { if (playing) this.backToRoom(); else this.ui.go('net'); this.ui.netStatus('החיבור לשרת נותק.'); }
  loop(t) {
    requestAnimationFrame(tt => this.loop(tt));
    if (window.__noLoop) return;
    const dt = Math.min(0.1, (t - this.last) / 1000); this.last = t;
    if (this.game && this.game.running) {
      if (this.game.paused) { if (this.shots > 0) { this.shots--; this.gfx.render(0); } }
      else { this.game.update(dt); this._nth = (this._nth || 0) + 1; if (!(this.netMenu && this.input.touch) || this._nth % 4 === 0) this.gfx.render(dt); }   // network menu on a phone: the match goes on, drawn less often
    } else if (this.menuLevel) {
      this.menuT += dt * 0.05; const cam = this.gfx.camera; const r = 70;
      cam.position.set(Math.sin(this.menuT) * r, 34 + Math.sin(this.menuT * 2) * 4, Math.cos(this.menuT) * r - 20);
      cam.lookAt(0, 6, 10); cam.fov = 55; cam.updateProjectionMatrix();
      this.gfx.followShadow(new THREE.Vector3(0, 0, 0));
      this.gfx.render(dt);
    } else if (this.game && this.shots > 0) { this.shots--; this.gfx.render(0); }
  }
}
window.addEventListener('DOMContentLoaded', () => { try { window.app = new App(); setTimeout(countEntry, 1500); } catch (e) { console.error(e); document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;background:#000;font:20px Heebo;z-index:99">שגיאה: ${e.message}</div>`); } });
