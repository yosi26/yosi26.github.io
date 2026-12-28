// Menus: missions, briefing, loadout, settings (graphics up to 4K), pause, results
import { settings, saveSettings, applyPreset, resetSettings, PRESETS, DIFFICULTY, progress, saveProgress } from './settings.js';
import { MISSIONS, REGIONS } from './missions.js';
import { WEAPONS, OPTICS, ATTACH, DEFAULT_LOADOUT, isScoped } from './weapons.js';
import { fmtTime, safeStorage } from './util.js';
import { readSave } from './save.js';
import { MODES, VERSUS_MAPS, savedName } from './mp.js';

const $ = s => document.querySelector(s);
export class UI {
  constructor(app) {
    this.app = app; this.cur = 'warn'; this.loadout = { ...DEFAULT_LOADOUT, ...(progress.loadout || {}) };
    document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { this.click(); const g = b.dataset.go; if (g === 'campaign') this.openBrief(this.nextMission()); else { if (g === 'loadout') this.loBack = b.dataset.from || 'title'; this.go(g); } }));
    $('#warnOk').onclick = () => { this.app.audio.init(); this.playIntro(); if (!(this.app.media?.intro && this.app.media.introAudio)) this.app.menuMusic(); };
    $('#s-intro').onclick = () => this.endIntro();
    $('#loBack').onclick = () => { this.click(); this.go(this.loBack || 'title'); };
    $('#setBack').onclick = () => { this.click(); this.go(this.setBack || 'title'); };
    $('#setReset').onclick = () => { resetSettings(); this.app.applySettings(); this.renderSettings(); };
    $('#bStart').onclick = () => { this.click(); this.app.startMission(this.brief, this.loadout); };
    $('#bVoice').onclick = () => { this.app.audio.init().then(() => this.app.audio.say(this.brief.briefing, { force: true, priority: 3 })); };
    $('#pResume').onclick = () => this.app.resume();
    $('#pSettings').onclick = () => { this.setBack = 'pause'; this.go('settings'); };
    $('#pRestart').onclick = () => this.app.restart();
    $('#pQuit').onclick = () => this.app.quitToMenu();
    $('#pExit').onclick = () => this.app.exitGame();
    $('#quitApp').onclick = () => this.askExit();
    $('#bContinue').onclick = () => { this.click(); this.app.resumeFrom('save'); };
    $('#rCp').onclick = () => { this.click(); this.app.resumeFrom('cp'); };
    $('#rMenu').onclick = () => this.app.quitToMenu();
    $('#rRetry').onclick = () => this.app.restart();
    $('#rNext').onclick = () => { const i = MISSIONS.indexOf(this.brief); const n = MISSIONS[i + 1]; if (n) { this.app.quitToMenu(true); this.openBrief(n); } else this.app.quitToMenu(); };
    this.initNet();
    const bd = $('#bDiff'); for (const [k, v] of Object.entries(DIFFICULTY)) bd.add(new Option(v.label, k)); bd.onchange = () => { settings.difficulty = bd.value; saveSettings(); };
    this.renderMissions(); this.renderLoadout(); this.renderSettings(); this.changedAt = -1e9; this.fit(); window.addEventListener('resize', () => this.fit());
    // the team emblem; the owner's portrait (assets/hero.jpg) is only on the About screen
    $('#portrait').style.backgroundImage = 'url(assets/emblem.svg)';
    if (window.__early) setTimeout(() => $('#warnOk').click(), 0);   // pressed while the game was still loading
  }
  playIntro() {
    this.go('intro'); const vid = $('#introVid');
    if (this.app.media?.intro) { vid.src = 'assets/intro.mp4'; vid.muted = !this.app.media.introAudio; vid.classList.add('on'); vid.play().catch(() => {}); vid.onended = () => this.endIntro(); this._introT = setTimeout(() => this.endIntro(), 30000); }
    else this._introT = setTimeout(() => this.endIntro(), this.app.themeInfo?.builtin ? 9500 : 6200); // title lands on the theme's first hit
    this.app.audio.init().then(() => { this.app.audio.play('explosion', { vol: 0.35, rate: 0.6 }); setTimeout(() => this.app.audio.play('explosion', { vol: 0.5, rate: 0.5 }), 2400); });
  }
  endIntro() { if (this.cur !== 'intro') return; clearTimeout(this._introT); const v = $('#introVid'); try { v.pause(); } catch (e) { } this.go('title'); this.app.menuMusic(); }
  click() { this.app.audio.play('ui', { vol: 0.5 }); }
  // a second tap confirms (window.confirm does not work inside the Android app)
  askExit() {
    const b = $('#quitApp'); this.click();
    if (b.dataset.sure) { this.resetExit(); this.app.exitGame(); return; }
    b.dataset.sure = '1'; b.textContent = 'לצאת? לחץ שוב'; this._exitT = setTimeout(() => this.resetExit(), 4500);
  }
  resetExit() { clearTimeout(this._exitT); const b = $('#quitApp'); delete b.dataset.sure; b.textContent = 'יציאה מהמשחק'; }
  refreshContinue() {
    const s = readSave('save') || readSave('cp'); const i = s ? MISSIONS.findIndex(m => m.id === s.mission) : -1; const b = $('#bContinue');
    b.style.display = i >= 0 ? '' : 'none';
    if (i >= 0) b.querySelector('small').textContent = `משימה ${i + 1} · ${MISSIONS[i].title} · ${fmtTime(s.time)}`;
  }
  go(id) {
    this.flush(); document.querySelectorAll('.screen').forEach(s => s.classList.remove('on'));
    const el = document.getElementById('s-' + id); if (el) el.classList.add('on'); this.cur = id;
    if (id === 'missions') this.renderMissions();
    if (id === 'title') { this.refreshContinue(); this.resetExit(); }
    if (id === 'settings') this.renderSettings();
    if (id === 'loadout') this.renderLoadout();
    if (id === 'title' && this.app.session.active && !this.app.game) this.app.session.close();
    if (id === 'net') { this.netStatus(''); this.renderNet(); }
    if (id === 'pause') { const net = !!this.app.game?.net; $('#pRestart').style.display = net ? 'none' : ''; $('#pQuit').textContent = net ? 'יציאה מהחדר' : 'שמירה ויציאה לתפריט'; $('#s-pause h1').textContent = net ? 'המשחק ממשיך' : 'השהיה'; }
    $('#resInfo').textContent = ' · רזולוציית רינדור: ' + this.app.gfx.internalSize.join('×');
    this.shown();
  }
  // remembers when the new screen could first be seen (taps.js drops taps that were meant for the previous one),
  // and on a screen that needs no scrolling hands the whole gesture to the buttons, so a sliding finger still presses
  shown() {
    this.changedAt = performance.now();
    requestAnimationFrame(() => requestAnimationFrame(() => { this.changedAt = performance.now(); this.fit(); }));
  }
  fit() { const s = document.querySelector('.screen.on'); if (s) s.classList.toggle('fits', s.scrollHeight <= s.clientHeight + 2); }
  hideAll() { this.flush(); document.querySelectorAll('.screen').forEach(s => s.classList.remove('on')); this.cur = null; this.shown(); }
  unlocked(i) { return settings.unlockAll || i < progress.unlocked; }
  nextMission() { const i = Math.min(MISSIONS.length - 1, progress.unlocked - 1); return MISSIONS[Math.max(0, i)]; }
  renderMissions() {
    const box = $('#missionList'); box.innerHTML = '';
    for (const [rk, rn] of Object.entries(REGIONS)) {
      const reg = document.createElement('div'); reg.className = 'region'; reg.innerHTML = `<h2>${rn}</h2>`;
      MISSIONS.forEach((m, i) => {
        if (m.region !== rk) return; const st = progress.stars[m.id] || 0; const lock = !m.open && !this.unlocked(i);
        const c = document.createElement('div'); c.className = 'mcard' + (lock ? ' locked' : '');
        c.innerHTML = `<div><div class="num">משימה ${String(i + 1).padStart(2, '0')} · מבצע "${m.code}"${m.open && !st ? ' <span class="new">חדש</span>' : ''}</div><div class="t">${m.title}</div></div><div class="st">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</div><div class="p">${m.place} · ${m.time}${progress.best[m.id] ? ' · שיא: ' + fmtTime(progress.best[m.id]) : ''}</div>`;
        if (!lock) c.onclick = () => { this.click(); this.openBrief(m); };
        reg.appendChild(c);
      });
      box.appendChild(reg);
    }
  }
  openBrief(m) {
    this.brief = m; this.go('brief');
    $('#bTitle').textContent = m.title; $('#bCode').textContent = `מבצע "${m.code}"`; $('#bPlace').textContent = m.place; $('#bTime').textContent = m.time;
    $('#bDesc').textContent = m.desc; $('#bDiff').value = settings.difficulty;
    const lo = this.loadout; const att = ['suppressor', 'laser', 'grip', 'extMag'].filter(k => lo[k]).map(k => ATTACH[k].name).join(' · ');
    $('#bLoad').textContent = `ציוד: ${WEAPONS[lo.primary].name} · ${OPTICS[isScoped(lo.primary) ? 'scope' : lo.optic].name}${att ? ' · ' + att : ''} · רימונים: ${lo.frag} רסס, ${lo.flash} הלם, ${lo.smoke} עשן`;
    this.app.audio.init().then(() => setTimeout(() => { if (this.cur === 'brief') this.app.audio.say(m.briefing, { force: true, priority: 3 }); }, 400));
  }
  renderLoadout() {
    const lo = this.loadout; const P = $('#loPrimary'); P.innerHTML = '';
    const maxD = 150, maxR = 950;
    const primaryIds = Object.entries(WEAPONS).filter(([, w]) => w.slot === 'primary').map(([id]) => id).sort((a, b) => (!!WEAPONS[b].thumb) - (!!WEAPONS[a].thumb)); // the new 3D weapons first
    if (!primaryIds.includes(lo.primary)) lo.primary = primaryIds.includes('m4') ? 'm4' : primaryIds[0];
    for (const id of primaryIds) {
      const w = WEAPONS[id]; const c = document.createElement('div'); c.className = 'wcard' + (lo.primary === id ? ' on' : '');
      const acc = Math.round((1 - w.ads / 0.008) * 100); const mob = Math.round(w.moveMul * 90);
      c.innerHTML = `${w.thumb ? `<img class="wthumb" src="models/thumbs/${id}.webp" alt="" draggable="false">` : ''}<b>${w.name}${w.thumb ? ' <em class="wnew">חדש</em>' : ''}</b><p>${w.desc}</p><div class="bars"><span>נזק</span><i style="--v:${Math.min(100, w.dmg / maxD * 100 + 15)}%"></i><span>קצב אש</span><i style="--v:${Math.min(100, w.rpm / maxR * 100)}%"></i><span>דיוק</span><i style="--v:${Math.max(10, acc)}%"></i><span>ניידות</span><i style="--v:${Math.min(100, mob)}%"></i><span>מחסנית</span><i style="--v:${Math.min(100, w.mag / 125 * 100)}%"></i></div>`;
      c.onclick = () => { lo.primary = id; this.saveLo(); this.renderLoadout(); this.click(); };
      P.appendChild(c);
    }
    const O = $('#loOptic'); O.innerHTML = '';
    const optics = isScoped(lo.primary) ? ['scope'] : ['iron', 'reflex', 'holo', 'x3'];
    for (const k of optics) { const c = document.createElement('span'); c.className = 'chip' + ((isScoped(lo.primary) || lo.optic === k) ? ' on' : ''); c.textContent = OPTICS[k].name; c.onclick = () => { if (!isScoped(lo.primary)) { lo.optic = k; this.saveLo(); this.renderLoadout(); this.click(); } }; O.appendChild(c); }
    const S = $('#loSecondary'); S.innerHTML = '';
    const secondaryIds = Object.entries(WEAPONS).filter(([, w]) => w.slot === 'secondary').map(([id]) => id);
    if (!secondaryIds.includes(lo.secondary)) lo.secondary = secondaryIds.includes('pistol') ? 'pistol' : secondaryIds[0];
    for (const id of secondaryIds) { const w = WEAPONS[id]; const c = document.createElement('span'); c.className = 'chip' + (lo.secondary === id ? ' on' : ''); c.textContent = w.name; c.title = w.desc || ''; c.onclick = () => { lo.secondary = id; this.saveLo(); this.renderLoadout(); this.click(); }; S.appendChild(c); }
    const A = $('#loAtt'); A.innerHTML = '';
    for (const [k, a] of Object.entries(ATTACH)) { const c = document.createElement('span'); c.className = 'chip' + (lo[k] ? ' on' : ''); c.title = a.desc; c.textContent = a.name; c.onclick = () => { lo[k] = !lo[k]; this.saveLo(); this.renderLoadout(); this.click(); }; A.appendChild(c); }
    const G = $('#loGren'); G.innerHTML = '';
    for (const [k, n] of [['frag', 'רימון רסס'], ['flash', 'רימון הלם'], ['smoke', 'רימון עשן']]) {
      const d = document.createElement('div'); d.innerHTML = `<span>${n}</span><button>−</button><b>${lo[k]}</b><button>+</button>`;
      const [m, p] = d.querySelectorAll('button'); m.onclick = () => { lo[k] = Math.max(0, lo[k] - 1); this.saveLo(); this.renderLoadout(); };
      p.onclick = () => { if (lo.frag + lo.flash + lo.smoke < 5) { lo[k]++; this.saveLo(); this.renderLoadout(); } }; G.appendChild(d);
    }
    const tips = Object.entries(ATTACH).filter(([k]) => lo[k]).map(([, a]) => '• ' + a.desc).join('<br>');
    $('#loStats').innerHTML = tips || 'בחרו תוספות כדי להתאים את הנשק לסגנון המשחק שלכם.';
  }
  saveLo() { progress.loadout = this.loadout; saveProgress(); }
  // ---------- settings ----------
  renderSettings() {
    const tabs = [['gfx', 'גרפיקה'], ['ctl', 'שליטה'], ['snd', 'שמע'], ['game', 'משחק']];
    this.tab = this.tab || 'gfx'; const T = $('#setTabs'); T.innerHTML = '';
    for (const [k, n] of tabs) { const b = document.createElement('button'); b.textContent = n; b.className = this.tab === k ? 'on' : ''; b.onclick = () => { this.tab = k; this.renderSettings(); }; T.appendChild(b); }
    const B = $('#setBody'); B.innerHTML = '';
    const S = settings; const app = this.app;
    const row = (label, sub, ctrl) => { const r = document.createElement('div'); r.className = 'srow'; r.innerHTML = `<label>${label}${sub ? `<small>${sub}</small>` : ''}</label>`; r.appendChild(ctrl); B.appendChild(r); if (ctrl.flip) { r.classList.add('tap'); r.onclick = ctrl.flip; } return r; };   // an on/off line answers anywhere along it
    const sel = (key, opts, onch) => { const s = document.createElement('select'); for (const [v, n] of opts) s.add(new Option(n, v)); s.value = String(S[key]); s.onchange = () => { const v = s.value; S[key] = isNaN(+v) || v === '' ? v : +v; if (['true', 'false'].includes(v)) S[key] = v === 'true'; onch?.(); this.changed(); }; return s; };
    const tog = (key, onch) => { const t = document.createElement('div'); t.className = 'toggle' + (S[key] ? ' on' : ''); t.flip = () => { S[key] = !S[key]; t.classList.toggle('on', S[key]); onch?.(); this.changed(); }; return t; };
    const rng = (key, min, max, step, fmt = v => v, onch) => { const w = document.createElement('div'); const i = document.createElement('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = S[key]; const v = document.createElement('div'); v.className = 'val'; v.textContent = fmt(S[key]); i.oninput = () => { S[key] = +i.value; v.textContent = fmt(S[key]); onch?.(); this.changed(true); }; i.onchange = () => this.changed(); w.append(i, v); return w; };
    if (this.tab === 'gfx') {
      row('איכות כללית', 'קובע את כל הערכים למטה', sel('preset', Object.entries(PRESETS).map(([k, p]) => [k, p.label]).concat([['custom', 'מותאם אישית']]), () => { if (S.preset !== 'custom') applyPreset(S.preset); this.renderSettings(); }));
      row('רזולוציה', 'עד 4K מלא (2160p)', sel('resolution', [['native', 'מקורית של המסך'], ['1080', '1080p (Full HD)'], ['1440', '1440p (2K)'], ['2160', '2160p (4K UHD)']], () => this.custom()));
      row('קנה מידה לרינדור', 'מעל 100% = חדות-על (סופר-סמפלינג)', rng('renderScale', 0.5, 2, 0.05, v => Math.round(v * 100) + '%', () => this.custom()));
      row('צללים', '', sel('shadows', [['0', 'כבוי'], ['1', 'נמוך'], ['2', 'בינוני'], ['3', 'גבוה'], ['4', 'אולטרה (4096)']], () => this.custom()));
      row('הצללה סביבתית (AO)', 'עומק וצללים רכים בפינות', tog('ao', () => this.custom()));
      row('זוהר (Bloom)', '', tog('bloom', () => this.custom()));
      row('החלקת קצוות', '', sel('aa', [['smaa', 'SMAA (איכותי)'], ['fxaa', 'FXAA (מהיר)'], ['off', 'כבוי']], () => this.custom()));
      row('איכות טקסטורות', 'נטען מחדש במשימה הבאה', sel('texQ', [['1', 'נמוכה'], ['2', 'בינונית'], ['3', 'גבוהה (1024)'], ['4', 'אולטרה (2048)']], () => this.custom()));
      row('מרחק ראייה', '', rng('drawDistance', 150, 600, 10, v => v + ' מ׳', () => this.custom()));
      row('חלקיקים ועשן', '', sel('particles', [['1', 'נמוך'], ['2', 'בינוני'], ['3', 'גבוה']], () => this.custom()));
      row('צפיפות דמויות', '', rng('npcDensity', 0.4, 1.5, 0.1, v => Math.round(v * 100) + '%', () => this.custom()));
      row('גרעיניות קולנועית', '', tog('grain')); row('וינייט', '', tog('vignette')); row('סטייה כרומטית', '', tog('chromatic'));
      row('בהירות', '', rng('brightness', 0.6, 1.6, 0.05, v => Math.round(v * 100) + '%'));
      row('הצגת FPS ורזולוציה', '', tog('showFps'));
    } else if (this.tab === 'ctl') {
      row('רגישות עכבר', '', rng('sens', 0.2, 3, 0.05, v => v.toFixed(2)));
      row('רגישות בכוונת', '', rng('adsSens', 0.2, 1.5, 0.05, v => v.toFixed(2)));
      row('רגישות מגע', '', rng('touchSens', 0.3, 3, 0.05, v => v.toFixed(2)));
      row('היפוך ציר Y', '', tog('invertY'));
      row('כוונת בלחיצה (Toggle)', 'במקום החזקה', tog('toggleAim'));
      row('כריעה בלחיצה (Toggle)', '', tog('toggleCrouch'));
      row('טעינה אוטומטית', '', tog('autoReload'));
      row('כתף מצלמה', '', sel('shoulder', [['right', 'ימין'], ['left', 'שמאל']]));
      row('שדה ראייה (FOV)', '', rng('fov', 55, 100, 1, v => v + '°'));
    } else if (this.tab === 'snd') {
      row('ווליום ראשי', '', rng('masterVol', 0, 1, 0.05, v => Math.round(v * 100) + '%', () => app.audio.applyVolumes()));
      row('מוזיקה', '', rng('musicVol', 0, 1, 0.05, v => Math.round(v * 100) + '%', () => app.audio.applyVolumes()));
      row('אפקטים', '', rng('sfxVol', 0, 1, 0.05, v => Math.round(v * 100) + '%', () => app.audio.applyVolumes()));
      row('שחקנים אחרים במיקרופון', 'משחק ברשת', rng('talkVol', 0, 1.5, 0.05, v => Math.round(v * 100) + '%'));
      row('דיבוב', '', rng('voiceVol', 0, 1.5, 0.05, v => Math.round(v * 100) + '%', () => app.audio.applyVolumes()));
      row('אפקט קשר (רדיו)', 'סינון קול לחמ״ל', tog('radioFx'));
      row('כתוביות בעברית', '', tog('subtitles'));
      row('גודל כתוביות', '', rng('subsSize', 0.7, 1.6, 0.05, v => Math.round(v * 100) + '%'));
      const info = document.createElement('div'); info.className = 'val'; info.textContent = app.audio.voiceCount ? `${app.audio.voiceCount} קטעי דיבוב נטענו` : 'דיבוב מוקלט לא נמצא — קול מובנה'; row('מצב דיבוב', '', info);
    } else {
      const d = sel('difficulty', Object.entries(DIFFICULTY).map(([k, v]) => [k, v.label])); row('רמת קושי', 'ריאליסטי: בלי ריפוי, אויב קטלני', d);
      row('מצלמה', 'אפשר להחליף גם במשחק עם H', sel('view', [['tps', 'גוף שלישי'], ['fps', 'גוף ראשון']]));
      row('סגנון כוונת', '', sel('crosshair', [['dot', 'צלב + נקודה'], ['circle', 'עיגול'], ['cross', 'צלב']]));
      row('סימון פגיעה', '', tog('hitmarkers'));
      row('רעידת מצלמה', '', rng('cameraShake', 0, 1.5, 0.05, v => Math.round(v * 100) + '%'));
      row('מפה מסתובבת', '', tog('minimapRotate'));
      row('גודל ממשק', '', rng('hudScale', 0.7, 1.4, 0.05, v => Math.round(v * 100) + '%', () => document.documentElement.style.setProperty('--hud', settings.hudScale)));
      row('פתיחת כל המשימות', '', tog('unlockAll'));
    }
    $('#setRes').textContent = 'רזולוציית רינדור בפועל: ' + this.app.gfx.internalSize.join('×') + ' פיקסלים';
  }
  custom() { if (settings.preset !== 'custom') { settings.preset = 'custom'; const s = document.querySelector('#setBody select'); if (s) s.value = 'custom'; } }
  // the switch moves at once; rebuilding the picture (slow on a phone) waits a moment and happens once for several quick changes
  changed(live) { saveSettings(); if (!live) { clearTimeout(this._ap); this._ap = setTimeout(() => this.flush(), 120); } }
  flush() {
    if (!this._ap) return; clearTimeout(this._ap); this._ap = 0; this.app.applySettings();
    $('#setRes').textContent = 'רזולוציית רינדור בפועל: ' + this.app.gfx.internalSize.join('×') + ' פיקסלים';
  }
  // ---------- network play ----------
  netStatus(t) { $('#netStatus').textContent = t; }
  initNet() {
    $('#netName').value = savedName();
    const enter = async (create) => {
      const code = $('#netCode').value.trim(); this.app.audio.init(); this.click();
      if (!create && !/^\d{4}$/.test(code)) { this.netStatus('הקוד הוא 4 ספרות.'); return; }
      this.netStatus('מתחבר...'); $('#netCreate').disabled = $('#netJoinBtn').disabled = true;
      try { await this.app.session.open(code, create, $('#netName').value); this.netStatus(''); }
      catch (e) { this.netStatus(e.message); }
      $('#netCreate').disabled = $('#netJoinBtn').disabled = false;
    };
    $('#netCreate').onclick = () => enter(true);
    $('#netJoinBtn').onclick = () => enter(false);
    $('#netStart').onclick = () => { this.click(); this.app.session.start(); };
    $('#netMap').onchange = () => this.app.session.setMap($('#netMap').value);
    $('#rRoom').onclick = () => { this.click(); this.app.backToRoom(); };
  }
  renderNet() {
    const S = this.app.session; const room = S.active && S.players.length > 0;
    $('#netJoin').style.display = room ? 'none' : ''; $('#netRoom').style.display = room ? '' : 'none';
    if (!room) { if (S.active) this.netStatus('מחכים למארח...'); return; }
    const host = S.isHost, me = S.net.id;
    $('#netRoomCode').textContent = S.code;
    $('#netShare').href = 'https://wa.me/?text=' + encodeURIComponent(`בוא לשחק איתי ב"כוח אריה"! פתח את המשחק, לחץ "משחק ברשת" והקלד את הקוד: ${S.code}`);
    const list = $('#netPlayers'); list.innerHTML = '';
    for (const p of S.players) {
      const d = document.createElement('div'); d.className = 'pl' + (S.mode === 'tdm' ? (p.team === 'B' ? ' red' : ' blue') : '');
      d.dataset.id = p.id; d.textContent = p.name + (p.id === me ? ' (אתה)' : '') + (p.id === S.net.host ? ' · מארח' : '') + (p.ver !== S.players[0].ver ? ' · גרסה שונה' : '');
      list.appendChild(d);
    }
    const chip = (box, label, on, click) => { const c = document.createElement('button'); c.className = 'chip' + (on ? ' on' : ''); c.textContent = label; if (click) c.onclick = () => { this.click(); click(); }; else c.disabled = true; box.appendChild(c); };
    const modes = $('#netModes'); modes.innerHTML = ''; for (const [k, v] of Object.entries(MODES)) chip(modes, v, S.mode === k, host ? () => S.setMode(k) : null);
    const teams = $('#netTeams'); teams.innerHTML = ''; if (S.mode === 'tdm') for (const [t, n] of [['A', 'אני בכחולים'], ['B', 'אני באדומים']]) chip(teams, n, S.me?.team === t, () => S.setTeam(t));
    const sel = $('#netMap'); sel.innerHTML = ''; MISSIONS.forEach((m, i) => { if (S.mode === 'coop' || VERSUS_MAPS.includes(m.id)) sel.add(new Option(S.mode === 'coop' ? `${i + 1}. ${m.title}` : m.place, m.id)); }); sel.value = S.map; sel.disabled = !host;
    $('#netMapL').textContent = S.mode === 'coop' ? 'משימה' : 'מפה';
    const why = host ? S.blocker() : '';
    $('#netInfo').textContent = host ? why : 'מחכים שהמארח יתחיל.';
    $('#netStart').style.display = host ? '' : 'none'; $('#netStart').disabled = !!why; this.app.comm?.refresh();
  }
  showNetResult(m, st, r) {
    this.go('result'); for (const id of ['#rCp', '#rRetry', '#rNext']) $(id).style.display = 'none'; $('#rRoom').style.display = this.app.session.active ? '' : 'none';
    $('#rStars').innerHTML = '';
    const stats = $('#rStats'); stats.innerHTML = ''; stats.classList.toggle('board', !!r.board);
    const row = (a, b) => { const s = document.createElement('span'); s.textContent = a; const v = document.createElement('b'); v.textContent = b; stats.append(s, v); };
    if (r.board) {
      const me = r.board.find(p => p.id === r.me), w = r.winner || '';
      const lost = w && w !== 'תיקו' && me && (w.startsWith('הקבוצה') ? !w.includes(me.team === 'A' ? 'הכחולה' : 'האדומה') : w !== `${me.name} ניצח`);
      $('#rTitle').textContent = w || 'המשחק נגמר'; $('#rTitle').className = lost ? 'bad' : 'ok';
      $('#rReason').textContent = `${m.place} · חיסולים / נפילות`;
      for (const p of r.board) row(p.name + (p.id === r.me ? ' (אתה)' : ''), `${p.k} / ${p.d}`);
    } else {
      $('#rTitle').textContent = r.success ? 'המשימה הושלמה' : 'המשימה נכשלה'; $('#rTitle').className = r.success ? 'ok' : 'bad';
      $('#rReason').textContent = r.success ? `מבצע "${m.code}" — ${m.title}` : (r.reason || '');
      row('זמן', fmtTime(st.time)); row('מחבלים שנוטרלו', st.kills); row('דיוק שלך', (st.shots ? Math.round(st.hits / st.shots * 100) : 0) + '%');
    }
  }
  // ---------- results ----------
  showResult(m, st) {
    this.go('result'); $('#rRoom').style.display = 'none'; $('#rRetry').style.display = ''; $('#rStats').classList.remove('board');
    const cp = !st.success && readSave('cp'); $('#rCp').style.display = cp && cp.mission === m.id && cp.objIdx > 0 ? '' : 'none';
    const ok = st.success; $('#rTitle').textContent = ok ? 'המשימה הושלמה' : 'המשימה נכשלה'; $('#rTitle').className = ok ? 'ok' : 'bad';
    $('#rReason').textContent = ok ? `מבצע "${m.code}" — ${m.title}` : (st.reason || '');
    const acc = st.shots ? Math.round(st.hits / st.shots * 100) : 0;
    let stars = 0; const crit = [];
    if (ok) { stars = 1; crit.push('★ המשימה הושלמה'); if (st.time <= m.par) { stars++; crit.push('★ סיום בזמן היעד (' + fmtTime(m.par) + ')'); } else crit.push('☆ זמן יעד: ' + fmtTime(m.par)); if (st.squadDowns === 0) { stars++; crit.push('★ אף לוחם לא נפגע'); } else crit.push('☆ בלי פצועים בצוות'); }
    $('#rStars').innerHTML = [0, 1, 2].map(i => `<span class="${i < stars ? 'on' : ''}">★</span>`).join('') + `<small>${crit.join('<br>')}</small>`;
    $('#rStats').innerHTML = `<span>זמן</span><b>${fmtTime(st.time)}</b><span>מחבלים שנוטרלו</span><b>${st.kills}</b><span>דיוק</span><b>${acc}%</b><span>פגיעות ראש</span><b>${st.heads}</b><span>פצועים בצוות</span><b>${st.squadDowns}</b>`;
    if (ok) {
      const i = MISSIONS.indexOf(m); if (!m.open || i < progress.unlocked) progress.unlocked = Math.max(progress.unlocked, i + 2); progress.stars[m.id] = Math.max(progress.stars[m.id] || 0, stars);
      if (!progress.best[m.id] || st.time < progress.best[m.id]) progress.best[m.id] = Math.round(st.time); saveProgress();
    }
    $('#rNext').style.display = ok && MISSIONS.indexOf(m) < MISSIONS.length - 1 ? '' : 'none';
  }
}
void safeStorage;
