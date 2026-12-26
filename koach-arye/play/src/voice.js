// Live talk and text chat between the players of a room. Both travel through the same room server as the game itself,
// so they work wherever the game works (no direct phone-to-phone connection is needed).
import { settings } from './settings.js';

const RATE = 16000, FRAME = 1600;            // 16 kHz mono, packets of 100 ms
const HANG = 5;                              // packets still sent after the voice drops (no clipped word endings)
export const QUICK = ['בואו אליי', 'מחפה עליכם', 'נפגעתי!', 'חכו לי', 'פורצים!', 'כל הכבוד'];

// ---------- 4 bit IMA ADPCM: 64 kbit/s, tiny, and the same on every phone ----------
const STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const IDX = [-1, -1, -1, -1, 2, 4, 6, 8];
const clamp16 = v => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);
export function encode(pcm, st = { p: 0, i: 0 }) {
  const out = new Uint8Array(3 + (pcm.length >> 1)); out[0] = st.p & 255; out[1] = (st.p >> 8) & 255; out[2] = st.i;
  for (let n = 0; n < pcm.length; n++) {
    const s = STEP[st.i]; let d = pcm[n] - st.p, c = 0; if (d < 0) { c = 8; d = -d; } let q = s >> 3;
    if (d >= s) { c |= 4; d -= s; q += s; } if (d >= s >> 1) { c |= 2; d -= s >> 1; q += s >> 1; } if (d >= s >> 2) { c |= 1; q += s >> 2; }
    st.p = clamp16(c & 8 ? st.p - q : st.p + q); st.i = Math.max(0, Math.min(88, st.i + IDX[c & 7])); out[3 + (n >> 1)] |= n & 1 ? c << 4 : c;
  }
  return out;
}
export function decode(b) {
  let p = (b[0] | (b[1] << 8)) << 16 >> 16, i = b[2]; const out = new Float32Array((b.length - 3) * 2);
  for (let n = 0; n < out.length; n++) { const c = n & 1 ? b[3 + (n >> 1)] >> 4 : b[3 + (n >> 1)] & 15; const s = STEP[Math.min(88, i)]; let q = s >> 3; if (c & 4) q += s; if (c & 2) q += s >> 1; if (c & 1) q += s >> 2; p = clamp16(c & 8 ? p - q : p + q); i = Math.max(0, Math.min(88, i + IDX[c & 7])); out[n] = p / 32768; }
  return out;
}
const toText = b => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
const toBytes = t => { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); return b; };

const WORKLET = `class Mic extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0}process(i){const c=i[0]&&i[0][0];if(c){for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===2048){this.port.postMessage(this.b.slice());this.n=0}}}return true}}registerProcessor('mic-tap',Mic);`;

export class Comm {
  constructor(app) { this.app = app; this.on = false; this.opening = false; this.talkers = new Map(); this.muted = new Set(); this.log = []; this.unread = 0; this.level = 0; this.sending = false; this.buildUi(); }
  get S() { return this.app.session; }
  name(id) { return this.S.players.find(p => p.id === id)?.name || 'שחקן'; }
  // who hears me: in team against team only my own side, otherwise the whole room
  targets() { const S = this.S, me = S.me; if (S.mode === 'tdm' && S.inGame && me) return S.players.filter(p => p.id !== me.id && p.team === me.team).map(p => p.id); return [0]; }
  send(m) { const S = this.S; if (!S.net || S.players.length < 2) return; for (const to of this.targets()) S.net.send(m, to); }

  // ---------- microphone ----------
  async toggle() { if (this.on || this.opening) this.stop(); else await this.start(); }
  async start() {
    if (!this.S.active) return; this.opening = true; this.refresh();
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('nomic');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      if (!this.opening) { stream.getTracks().forEach(t => t.stop()); return; }
      const AC = window.AudioContext || window.webkitAudioContext; const ctx = this.mic = new AC(); await ctx.resume?.(); this.stream = stream; const src = ctx.createMediaStreamSource(stream); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110; src.connect(hp);
      this.acc = new Float32Array(FRAME); this.fill = 0; this.phase = 0; this.carry = 0; this.cnt = 0; this.floor = 0.006; this.hang = 0; this.enc = { p: 0, i: 0 };
      const tap = c => this.feed(c, ctx.sampleRate);
      try { const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })); await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url); const node = new AudioWorkletNode(ctx, 'mic-tap', { numberOfOutputs: 1 }); node.port.onmessage = e => tap(e.data); hp.connect(node); const z = ctx.createGain(); z.gain.value = 0; node.connect(z); z.connect(ctx.destination); }
      catch (e) { const node = ctx.createScriptProcessor(2048, 1, 1); node.onaudioprocess = ev => tap(ev.inputBuffer.getChannelData(0).slice()); hp.connect(node); const z = ctx.createGain(); z.gain.value = 0; node.connect(z); z.connect(ctx.destination); this.node = node; }
      this.on = true; this.note('המיקרופון פתוח. דברו רגיל, כולם שומעים');
    } catch (e) {
      const why = e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'אין הרשאה למיקרופון. אשרו אותה בהגדרות הטלפון ונסו שוב.' : e?.name === 'NotFoundError' || e?.message === 'nomic' ? 'לא נמצא מיקרופון במכשיר.' : 'המיקרופון לא נפתח. נסו שוב.'; this.note(why, true); this.release();
    }
    this.opening = false; this.refresh();
  }
  release() { try { this.stream?.getTracks().forEach(t => t.stop()); } catch (e) { } try { this.mic?.close(); } catch (e) { } this.stream = this.mic = this.node = null; this.on = false; this.sending = false; this.level = 0; }
  stop() { this.opening = false; if (this.on) this.note('המיקרופון נסגר'); this.release(); this.refresh(); }
  // microphone samples at the device rate -> 16 kHz packets
  feed(c, rate) {
    if (!this.on) return; const k = rate / RATE;
    for (let i = 0; i < c.length; i++) { this.carry += c[i]; this.cnt++; this.phase++; if (this.phase >= k) { this.phase -= k; this.acc[this.fill++] = this.carry / this.cnt; this.carry = 0; this.cnt = 0; if (this.fill === FRAME) { this.fill = 0; this.packet(this.acc); } } }
  }
  packet(f) {
    let e = 0; for (let i = 0; i < f.length; i++) e += f[i] * f[i]; const rms = Math.sqrt(e / f.length); this.level = rms;
    // the threshold follows the noise in the room
    this.floor = rms < this.floor ? this.floor * 0.8 + rms * 0.2 : Math.min(0.03, this.floor * 1.01); const talk = rms > Math.max(0.008, this.floor * 2.6);
    if (talk) this.hang = HANG; else if (this.hang > 0) this.hang--; const was = this.sending; this.sending = talk || this.hang > 0; if (was !== this.sending) this.refresh(); if (!this.sending) { this.enc.i = 0; return; }
    const pcm = new Int16Array(f.length); for (let i = 0; i < f.length; i++) pcm[i] = clamp16(Math.round(f[i] * 32767)); this.send({ k: 'v', a: toText(encode(pcm, this.enc)) });
  }
  // ---------- the others ----------
  hear(from, m) {
    if (this.muted.has(from) || typeof m.a !== 'string' || m.a.length > 4000) return; const A = this.app.audio; A.init?.(); const ctx = A.ctx; if (!ctx) return;
    let t = this.talkers.get(from); if (!t) { const g = ctx.createGain(); g.gain.value = 1.5; const cp = ctx.createDynamicsCompressor(); cp.threshold.value = -22; cp.ratio.value = 4; g.connect(cp); cp.connect(ctx.destination); t = { g, at: 0, until: 0 }; this.talkers.set(from, t); }
    let pcm; try { pcm = decode(toBytes(m.a)); } catch (e) { return; } t.g.gain.value = 1.5 * (settings.talkVol ?? 1);
    const now = ctx.currentTime; if (t.at < now + 0.02) t.at = now + 0.14; if (t.at > now + 0.75) return;     // fell behind: drop a packet instead of talking late
    const b = ctx.createBuffer(1, pcm.length, RATE); b.copyToChannel(pcm, 0); const s = ctx.createBufferSource(); s.buffer = b; s.connect(t.g); s.start(t.at); t.at += b.duration; this.heard = (this.heard || 0) + 1;
    if (performance.now() > t.until) this.refreshSoon(); t.until = performance.now() + 450; clearTimeout(this._q); this._q = setTimeout(() => this.refresh(), 520);
  }
  talking(id) { return id === this.S.net?.id ? this.sending : (this.talkers.get(id)?.until || 0) > performance.now(); }
  mute(id) { if (this.muted.has(id)) this.muted.delete(id); else this.muted.add(id); this.refresh(); }

  // ---------- text ----------
  say(text) { const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (!t || !this.S.active) return; const now = performance.now(); if (now - (this._last || -1e4) < 350) return; this._last = now; this.send({ k: 'c', t }); this.add(this.S.net.id, t); }
  read(from, m) { if (this.muted.has(from)) return; const t = String(m.t || '').slice(0, 120); if (t) { this.add(from, t); if (!this.isOpen) { this.unread++; this.app.audio.play?.('ui', { vol: 0.5 }); } this.refresh(); } }
  add(id, text) { this.log.push({ id, who: this.name(id), text, at: Date.now() }); if (this.log.length > 60) this.log.shift(); this.render(); this.toastLine(this.log[this.log.length - 1]); }
  note(text, bad) { this.app.hud.toast(text, bad ? 'fail' : 'warn'); if (this.lobbyNote) this.lobbyNote.textContent = text; }
  reset() { this.release(); this.opening = false; for (const t of this.talkers.values()) try { t.g.disconnect(); } catch (e) { } this.talkers.clear(); this.muted.clear(); this.log = []; this.unread = 0; this.close(); this.feedEl.innerHTML = ''; this.render(); this.refresh(); }

  // ---------- screen ----------
  buildUi() {
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; }; const stopT = e => ['touchstart', 'touchend', 'mousedown', 'pointerdown', 'click'].forEach(n => e.addEventListener(n, ev => ev.stopPropagation()));
    // in the match: two round buttons, a short feed, and a panel to write in
    const bar = this.bar = el('div', 'comm'); this.micB = el('button', 'cbtn mic', '🎤'); this.micB.setAttribute('aria-label', 'מיקרופון'); this.chatB = el('button', 'cbtn', '💬'); this.chatB.setAttribute('aria-label', 'צ׳אט'); this.badge = el('i'); this.chatB.appendChild(this.badge); bar.append(this.micB, this.chatB); this.who = el('div', 'cwho'); this.feedEl = el('div', 'cfeed'); document.body.append(bar, this.who, this.feedEl); stopT(bar);
    this.micB.onclick = () => this.toggle(); this.chatB.onclick = () => (this.isOpen ? this.close() : this.open());
    const p = this.panel = el('div', 'cpanel'); const mk = (host) => { const list = el('div', 'clist'); const q = el('div', 'cquick'); for (const t of QUICK) { const b = el('button', null, t); b.onclick = () => this.say(t); q.appendChild(b); } const f = el('form', 'cform'); const i = el('input'); i.maxLength = 120; i.placeholder = 'הודעה לחדר'; i.autocomplete = 'off'; const s = el('button', 'btn', 'שליחה'); s.type = 'submit'; f.append(i, s); f.onsubmit = e => { e.preventDefault(); this.say(i.value); i.value = ''; if (host === this.panel && !this.app.input.touch) this.close(); }; for (const n of ['keydown', 'keyup', 'keypress']) i.addEventListener(n, e => { e.stopPropagation(); if (e.code === 'Escape') this.close(); }); host.append(list, q, f); return { list, i }; };
    const x = el('button', 'cx', '✕'); x.setAttribute('aria-label', 'סגירה'); x.onclick = () => this.close(); p.appendChild(x); this.game = mk(p); document.body.appendChild(p); stopT(p);
    // in the room
    const box = document.getElementById('netTalk'); if (box) { const row = el('div', 'ctalk'); this.lobbyMic = el('button', 'btn'); this.lobbyMic.onclick = () => this.toggle(); this.lobbyNote = el('span', 'small'); row.append(this.lobbyMic, this.lobbyNote); box.appendChild(row); this.lobby = mk(box); }
    window.addEventListener('keydown', e => { if (!this.S?.active || !this.S.inGame || this.isOpen || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; if (e.code === 'KeyB') this.toggle(); else if (e.code === 'KeyY' || e.code === 'Enter') { e.preventDefault(); this.open(); } });
  }
  open() { this.isOpen = true; this.unread = 0; this.panel.classList.add('on'); this.app.input.reset?.(); this.app.input.unlock?.(); this.render(); this.refresh(); if (!this.app.input.touch) this.game.i.focus(); }
  close() { if (!this.isOpen) return; this.isOpen = false; this.panel.classList.remove('on'); this.game.i.blur(); this.refresh(); if (!this.app.input.touch && this.app.game?.running && !this.app.menuOpen) this.app.input.lock(); }
  render() { for (const v of [this.game, this.lobby]) { if (!v) continue; v.list.innerHTML = ''; for (const m of this.log.slice(-30)) { const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = m.who + ': '; d.append(b, m.text); if (m.id === this.S?.net?.id) d.className = 'me'; v.list.appendChild(d); } if (!this.log.length) { const d = document.createElement('div'); d.className = 'none'; d.textContent = 'עוד אין הודעות'; v.list.appendChild(d); } v.list.scrollTop = 1e6; } }
  toastLine(m) { if (!this.S.inGame) return; const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = m.who + ': '; d.append(b, m.text); this.feedEl.appendChild(d); while (this.feedEl.children.length > 4) this.feedEl.firstChild.remove(); setTimeout(() => d.classList.add('out'), 7000); setTimeout(() => d.remove(), 7600); }
  refreshSoon() { setTimeout(() => this.refresh(), 0); }
  refresh() {
    const S = this.S; if (!S) return; const play = S.active && S.inGame && !!this.app.game; this.bar.classList.toggle('on', play); if (!play && this.isOpen) this.close(); if (!play) this.feedEl.innerHTML = '';
    this.micB.classList.toggle('live', this.on); this.micB.classList.toggle('talk', this.sending); this.badge.textContent = this.unread ? String(Math.min(9, this.unread)) : '';
    if (this.lobbyMic) { this.lobbyMic.textContent = this.opening ? 'פותח מיקרופון...' : this.on ? '🎤 המיקרופון פתוח · לחצו לסגירה' : '🎤 פתיחת מיקרופון'; this.lobbyMic.classList.toggle('primary', this.on); }
    const list = S.active ? S.players.filter(p => this.talking(p.id)) : []; this.who.textContent = play && list.length ? '🔊 ' + list.map(p => p.name).join(' · ') : '';
    for (const e of document.querySelectorAll('#netPlayers .pl')) e.classList.toggle('talk', this.talking(+e.dataset.id));
  }
}
