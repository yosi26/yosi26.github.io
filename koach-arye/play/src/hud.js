// HUD: health/ammo, objective + waypoint, minimap, compass, prompts, subtitles, hit/damage indicators
import * as THREE from 'three';
import { settings } from './settings.js';
import { WEAPONS, GRENADES } from './weapons.js';

const $ = (s) => document.querySelector(s);
export class HUD {
  constructor() {
    this.root = $('#hud'); this.el = {};
    for (const k of ['hpFill', 'hpText', 'wName', 'ammoMag', 'ammoRes', 'gren', 'objT', 'objS', 'compass', 'cross', 'hitm', 'prompt', 'promptT', 'promptBar', 'subs', 'toasts', 'feed', 'squad', 'wp', 'wpD', 'scope', 'nvgTag', 'fps', 'dmg', 'loading', 'loadingT', 'timer', 'stance'])
      this.el[k] = document.getElementById(k);
    this.mm = document.getElementById('minimap'); this.mmc = this.mm.getContext('2d');
    this.v = new THREE.Vector3(); this.fpsA = 0; this.fpsN = 0; this.fpsT = 0;
    this.buildCompass();
  }
  show(on) { this.root.classList.toggle('on', on); document.getElementById('touch')?.classList.toggle('play', on); }
  loading(on, text = '') { this.el.loading.classList.toggle('on', on); if (text) this.el.loadingT.textContent = text; }
  objective(t, s) { if (this._ot !== t) { this.el.objT.textContent = t; this._ot = t; this.el.objT.parentElement.classList.remove('pulse'); void this.el.objT.offsetWidth; this.el.objT.parentElement.classList.add('pulse'); } if (this._os !== s) { this.el.objS.textContent = s || ''; this._os = s; } }
  toast(msg, kind = '') {
    this.onToast?.(msg, kind);
    const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = msg; this.el.toasts.appendChild(d);
    setTimeout(() => d.classList.add('out'), 3200); setTimeout(() => d.remove(), 3800);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }
  feed(msg) { const d = document.createElement('div'); d.textContent = msg; this.el.feed.prepend(d); setTimeout(() => d.remove(), 4500); while (this.el.feed.children.length > 5) this.el.feed.lastChild.remove(); }
  subtitle(line) {
    if (!line || !settings.subtitles) { this.el.subs.classList.remove('on'); return; }
    this.el.subs.innerHTML = `<b class="sp-${line.who}">${line.name}:</b> ${line.text}`; this.el.subs.style.fontSize = (settings.subsSize || 1) * 100 + '%'; this.el.subs.classList.add('on');
  }
  hitmarker(kill) { const h = this.el.hitm; h.className = 'hitm on' + (kill ? ' kill' : ''); clearTimeout(this._hm); this._hm = setTimeout(() => h.className = 'hitm', kill ? 380 : 160); }
  damageDir(angle) {
    const d = document.createElement('div'); d.className = 'dmgarc'; d.style.transform = `translate(-50%,-50%) rotate(${-angle}rad)`; this.el.dmg.appendChild(d);
    setTimeout(() => d.remove(), 1200);
  }
  grenades(P) {
    const g = P.grenades; const names = { frag: 'רסס', flash: 'הלם', smoke: 'עשן' };
    this.el.gren.innerHTML = ['frag', 'flash', 'smoke'].map(k => `<span class="${k === P.gType ? 'sel' : ''}">${names[k]} ×${g[k]}</span>`).join('');
  }
  buildCompass() {
    const c = this.el.compass; if (!c) return; let h = '';
    const marks = { 0: 'צ', 45: 'צ״מ', 90: 'מז', 135: 'ד״מ', 180: 'ד', 225: 'ד״מע', 270: 'מע', 315: 'צ״מע' };
    for (let k = -1; k <= 1; k++) for (let a = 0; a < 360; a += 15) { const lab = marks[a]; h += `<i style="left:${(a + k * 360) * 4}px" class="${lab ? 'big' : ''}">${lab || '|'}</i>`; }
    c.innerHTML = `<div class="strip">${h}</div><div class="wpm"></div>`; this.cStrip = c.querySelector('.strip'); this.cWp = c.querySelector('.wpm');
  }
  buildMinimap(world, level) {
    const S = 512; const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true });
    const B = world.bounds; const sx = S / (B.maxX - B.minX), sz = S / (B.maxZ - B.minZ); this.mmScale = [sx, sz]; this.mmBounds = B;
    x.fillStyle = '#2b2a24'; x.fillRect(0, 0, S, S);
    // terrain shading
    if (level.hgrid) { const img = x.getImageData(0, 0, S, S); const d = img.data; for (let j = 0; j < S; j += 2) for (let i = 0; i < S; i += 2) { const wx = B.maxX - i / sx, wz = B.maxZ - j / sz; const h = world.h(wx, wz); const hx = world.h(wx + 2, wz) - h; const v = 46 + Math.max(-20, Math.min(20, h * 0.6)) + hx * 12; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { const k = ((j + a) * S + i + b) * 4; d[k] = v + 8; d[k + 1] = v + 6; d[k + 2] = v; d[k + 3] = 255; } } x.putImageData(img, 0, 0); }
    x.fillStyle = 'rgba(210,200,170,0.85)';
    for (const b of world.boxes) { if (!b.solid || b.maxY - b.minY < 1.4 || b.thin) continue; x.fillRect((B.maxX - b.maxX) * sx, (B.maxZ - b.maxZ) * sz, Math.max(1, (b.maxX - b.minX) * sx), Math.max(1, (b.maxZ - b.minZ) * sz)); }
    if (level.road) { x.strokeStyle = 'rgba(30,30,30,0.9)'; x.lineWidth = 7 * sx; x.beginPath(); level.road.forEach(([px, pz], i) => { const X = (B.maxX - px) * sx, Z = (B.maxZ - pz) * sz; i ? x.lineTo(X, Z) : x.moveTo(X, Z); }); x.stroke(); }
    this.mapImg = c;
  }
  toMap(p) { const B = this.mmBounds; return [(B.maxX - p.x) * this.mmScale[0], (B.maxZ - p.z) * this.mmScale[1]]; }
  drawMinimap(G) {
    const c = this.mmc, W = this.mm.width, H = this.mm.height, P = G.player; if (!this.mapImg) return;
    const range = 70; const scale = W / (range * 2) / this.mmScale[0];
    c.save(); c.clearRect(0, 0, W, H); c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 2, 0, 6.3); c.clip();
    c.fillStyle = '#1d1c18'; c.fillRect(0, 0, W, H);
    c.translate(W / 2, H / 2); const rot = settings.minimapRotate ? P.camYaw : 0; c.rotate(rot); c.scale(scale, scale);
    const [px, pz] = this.toMap(P.pos); c.translate(-px, -pz); c.globalAlpha = 0.95; c.drawImage(this.mapImg, 0, 0); c.globalAlpha = 1;
    const dot = (p, col, r = 3.5) => { const [x, z] = this.toMap(p); c.fillStyle = col; c.beginPath(); c.arc(x, z, r / scale, 0, 6.3); c.fill(); };
    for (const s of G.squad) dot(s.pos, s.downed ? '#ff8a00' : '#5fd0ff');
    for (const v of G.vehicles) if (v.hostile) dot(v.pos, '#ff9a1f');
    for (const e of G.enemies) if (e.alive && !e.hidden && (e.state === 'combat' || e.spotted)) dot(e.pos, '#ff3b30');
    for (const cv of G.civilians) if (cv.alive && !cv.hidden) dot(cv.pos, '#f2f2f2', 2.5);
    for (const h of G.hostages) if (h.alive && !h.extracted) dot(h.pos, '#ffd60a');
    if (G.suspect?.alive) dot(G.suspect.pos, '#ffd60a');
    for (const v of G.vehicles) dot(v.pos, '#9be15d', 5);
    const m = G.obj?.marker?.(); if (m) { const [x, z] = this.toMap(m); c.strokeStyle = '#ffd60a'; c.lineWidth = 2 / scale; c.beginPath(); c.arc(x, z, 7 / scale, 0, 6.3); c.stroke(); }
    c.restore();
    // player arrow
    c.save(); c.translate(W / 2, H / 2); if (!settings.minimapRotate) c.rotate(-P.camYaw); c.fillStyle = '#9be15d'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 3); c.lineTo(-6, 7); c.closePath(); c.fill(); c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 2; c.beginPath(); c.arc(W / 2, H / 2, W / 2 - 2, 0, 6.3); c.stroke();
  }
  update(G, dt) {
    const P = G.player; const W = P.W; const e = this.el;
    // driving/flying: swap the combat HUD + touch buttons for a simple mode banner, so the
    // player always knows which control scheme is active and isn't confused by an irrelevant
    // crosshair/weapon readout or fire/aim/reload buttons that do nothing in these modes
    const flying = G.mode && G.mode !== 'foot';
    if (!this._modeTag) {
      const d = document.createElement('div'); d.id = 'modeTag';
      d.style.cssText = 'position:absolute;top:10px;left:50%;transform:translateX(-50%);background:rgba(20,30,15,0.8);color:#d8f0c0;padding:7px 18px;border-radius:9px;font-weight:700;font-size:16px;letter-spacing:.3px;display:none;z-index:5;pointer-events:none;border:1px solid rgba(180,230,140,0.4);white-space:nowrap';
      this.root.appendChild(d); this._modeTag = d;
    }
    if (G.mode === 'drive') { this._modeTag.textContent = '🚙 נוהג ברכב · החזק ✋/F כדי לרדת'; this._modeTag.style.display = ''; }
    else if (G.mode === 'drone') { this._modeTag.textContent = '🛸 טס עם הרחפן · החזק ✋/F לנחיתה'; this._modeTag.style.display = ''; }
    else this._modeTag.style.display = 'none';
    if (!this._hudBR) this._hudBR = document.querySelector('.hud-br');
    if (this._hudBR) this._hudBR.style.display = flying ? 'none' : '';
    if (!this._combatTouchBtns) this._combatTouchBtns = Array.from(document.querySelectorAll('[data-btn="fire"],[data-btn="aim"],[data-btn="reload"],[data-btn="grenade"],[data-btn="swap"],[data-btn="squad"],[data-btn="nvg"]'));
    for (const b of this._combatTouchBtns) b.style.display = flying ? 'none' : '';
    // touch has no separate gas/brake or ascend/descend pedals — driving and flying reuse the
    // jump/crouch buttons for that (see Game.driveVehicle/flyDrone), so relabel them here instead
    // of leaving the on-foot jump/crouch glyphs showing, which looked unrelated to driving/flying
    // and is why pressing them seemed to "do nothing"
    if (!this._jumpBtn) { this._jumpBtn = document.querySelector('[data-btn="jump"]'); this._jumpGlyph = this._jumpBtn?.textContent; }
    if (!this._crouchBtn) { this._crouchBtn = document.querySelector('[data-btn="crouch"]'); this._crouchGlyph = this._crouchBtn?.textContent; }
    if (this._jumpBtn) this._jumpBtn.textContent = G.mode === 'drive' ? '⬆' : G.mode === 'drone' ? '⬆' : this._jumpGlyph;
    if (this._crouchBtn) this._crouchBtn.textContent = G.mode === 'drive' ? '⬇' : G.mode === 'drone' ? '⬇' : this._crouchGlyph;
    // fps
    this.fpsT += dt; this.fpsN++; if (this.fpsT > 0.5) { this.fpsA = this.fpsN / this.fpsT; this.fpsT = 0; this.fpsN = 0; e.fps.textContent = settings.showFps ? `${Math.round(this.fpsA)} FPS · ${G.gfx.internalSize.join('×')}` : ''; }
    const hp = Math.max(0, P.hp / P.maxHp); e.hpFill.style.width = hp * 100 + '%'; e.hpFill.classList.toggle('low', hp < 0.35); e.hpText.textContent = Math.ceil(P.hp);
    e.wName.textContent = W.s.name + (W.s.suppressed ? ' · משתיק' : '');
    e.ammoMag.textContent = P.reloadT >= 0 ? '...' : W.mag; e.ammoRes.textContent = W.reserve; e.ammoMag.classList.toggle('low', W.mag <= W.s.mag * 0.2);
    if (!this._g || this._gc !== JSON.stringify(P.grenades) + P.gType) { this.grenades(P); this._gc = JSON.stringify(P.grenades) + P.gType; this._g = 1; }
    e.stance.textContent = P.crouch ? 'כריעה' : P.sprinting ? 'ריצה' : 'עמידה';
    // crosshair
    const spread = (P.adsT > 0.5 ? W.s.ads : W.s.spread) + P.spreadKick + Math.min(1, Math.hypot(P.st.vel.x, P.st.vel.z) / 4) * 0.02 * (1 - P.adsT);
    const px = Math.min(80, spread * window.innerHeight / (2 * Math.tan(G.camera.fov * Math.PI / 360)));
    e.cross.style.setProperty('--gap', (6 + px) + 'px');
    e.cross.className = 'cross ' + settings.crosshair + (G.aimTarget && G.aimTarget.team === 'enemy' && G.aimTarget.alive ? ' enemy' : '') + (G.aimTarget && (G.aimTarget.team === 'civ' || G.aimTarget.team === 'hostage') ? ' civ' : '') + (P.sprinting ? ' hide' : '') + (G.scoped ? ' hide' : '') + (G.fps && P.adsT > 0.5 ? ' hide' : '') + (flying ? ' hide' : '') + (P.adsT > 0.6 && W.s.optic !== 'iron' ? ' dot' : '');
    e.scope.classList.toggle('on', !!G.scoped);
    e.nvgTag.classList.toggle('on', !!P.nvgOn);
    // prompt
    if (P.interact) { e.prompt.classList.add('on'); e.promptT.textContent = (G.input.touch ? 'החזק ✋ — ' : 'החזק F — ') + P.interact.label; e.promptBar.style.width = (P.interactT / P.interact.time * 100) + '%'; }
    else e.prompt.classList.remove('on');
    // waypoint
    const m = G.obj?.marker?.();
    if (m) {
      const v = this.v.set(m.x, m.y + 1.8, m.z).project(G.camera); let x = v.x, y = v.y; const behind = v.z > 1;
      if (behind) { x = -x; y = -1; }
      const cx = Math.max(-0.92, Math.min(0.92, x)), cy = Math.max(-0.85, Math.min(0.85, y));
      e.wp.style.display = 'block'; e.wp.style.left = ((cx + 1) / 2 * 100) + '%'; e.wp.style.top = ((1 - cy) / 2 * 100) + '%';
      e.wpD.textContent = Math.round(Math.hypot(m.x - P.pos.x, m.z - P.pos.z)) + 'מ׳';
      // compass marker
      const ang = Math.atan2(m.x - P.pos.x, m.z - P.pos.z); const rel = ((ang - P.camYaw) * -180 / Math.PI);
      this.cWp.style.left = `calc(50% + ${((rel + 540) % 360 - 180) * 4}px)`; this.cWp.style.display = Math.abs(((rel + 540) % 360) - 180) < 90 ? 'block' : 'none';
    } else { e.wp.style.display = 'none'; if (this.cWp) this.cWp.style.display = 'none'; }
    // compass
    const heading = ((-P.camYaw * 180 / Math.PI) % 360 + 360) % 360; if (this.cStrip) this.cStrip.style.transform = `translateX(${-(heading * 4) - 360 * 4}px)`;
    // squad
    const sq = G.squad.filter(s => !s.team2).map(s => `<div class="${s.downed ? 'down' : ''}"><b>${s.spec.nameTag}</b><i style="width:${Math.max(0, s.hp / s.maxHp) * 100}%"></i><em>${s.downed ? 'פצוע' : s.mode === 'hold' ? 'מחזיק' : 'אחריך'}</em></div>`).join('');
    if (sq !== this._sq) { e.squad.innerHTML = sq; this._sq = sq; }
    e.timer.textContent = fmt(G.time);
    this._mmT = (this._mmT || 0) - dt; if (this._mmT <= 0) { this._mmT = 1 / 20; this.drawMinimap(G); }
  }
}
function fmt(s) { s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
void WEAPONS; void GRENADES;
