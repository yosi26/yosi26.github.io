// Multiplayer room: who is in it, what is played, starting and ending a match
import { Net } from './net.js';
import { NetGame, GOALS } from './netgame.js';
import { netUrl } from './netconfig.js';
import { MISSIONS } from './missions.js';
import { Town } from './town.js';
import { safeStorage } from './util.js';

export const MODES = { coop: 'צוות נגד מחבלים', ffa: 'אחד נגד אחד / כולם נגד כולם', tdm: 'קבוצה נגד קבוצה' };
export const VERSUS_MAPS = ['m1', 'm5', 'm9', 'm4', 'm7', 'm8', 'm6'];
export const MAX_PLAYERS = 4;
const NAME_KEY = 'koach-arye-name';
const WHY = { noroom: 'אין חדר עם הקוד הזה.', full: 'החדר מלא (עד 4 שחקנים).', noserver: 'שרת הרשת עדיין לא הופעל.' };

export const savedName = () => { try { return safeStorage()?.getItem(NAME_KEY) || ''; } catch (e) { return ''; } };
const clean = s => String(s || '').replace(/[<>&"'\n]/g, '').trim().slice(0, 12);

// a mission's map with nobody on it but the players
export function arena(base, mode) {
  const text = mode === 'tdm' ? `קבוצה נגד קבוצה · עד ${GOALS.tdm} חיסולים` : `כולם נגד כולם · עד ${GOALS.ffa} חיסולים`;
  return { ...base, arena: true, setup(game, P) {
    if (P.town) { game.town = new Town(game, P.town); game.town.addDoorInteracts(); Object.assign(game.town.flags, { contact: true, civs: true }); }
    return { objectives: [{ id: 'arena', text, marker: () => null, check: () => false }] };
  } };
}

export class Session {
  constructor(app) { this.app = app; this.reset(); }
  reset() { this.net = null; this.players = []; this.mode = 'coop'; this.map = 'm1'; this.inGame = false; this.ng = null; this.hostId = 0; this.code = ''; }
  get active() { return !!this.net; }
  get isHost() { return !!this.net?.isHost; }
  get me() { return this.players.find(p => p.id === this.net?.id); }
  get version() { return (document.querySelector('.ver')?.textContent.match(/\d+\.\d+\.\d+/) || [''])[0]; }
  get sameVersion() { return this.players.every(p => p.ver === this.players[0]?.ver); }
  changed() { this.app.ui.renderNet(); }

  // create = open a new room with a random 4 digit code, otherwise join the given one
  async open(code, create, name) {
    this.close();
    const url = netUrl(); if (!url) throw new Error(WHY.noserver);
    this.name = clean(name) || 'שחקן'; try { safeStorage()?.setItem(NAME_KEY, this.name); } catch (e) { }
    const busy = this.opening = (this.opening || 0) + 1;
    for (let attempt = 0; ; attempt++) {
      const room = create ? String(1000 + Math.floor(Math.random() * 9000)) : String(code);
      const net = new Net(url);
      try { await net.connect(room, create); }
      catch (e) { net.close(); if (create && e.message === 'taken' && attempt < 5) continue; throw new Error(WHY[e.message] || 'אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.'); }
      if (busy !== this.opening) { net.close(); return; }   // the player left the screen while we were connecting
      this.net = net; this.code = room; this.hostId = net.host;
      break;
    }
    const net = this.net;
    net.onMsg = (from, m) => this.message(from, m);
    net.onJoin = () => { this.hostId = net.host; };
    net.onLeave = (id) => this.left(id);
    net.onClose = () => this.lost();
    if (net.isHost) this.players = [{ id: net.id, name: this.name, team: 'A', ver: this.version }];
    else net.send({ k: 'hi', name: this.name, ver: this.version });
    this.changed();
  }
  close() { this.opening = (this.opening || 0) + 1; this.net?.close(); this.reset(); this.app.comm?.reset(); }

  lobby(to = 0) { this.net.send({ k: 'lobby', players: this.players, mode: this.mode, map: this.map, inGame: this.inGame }, to); }
  setMode(mode) { if (!this.isHost || this.inGame) return; this.mode = mode; if (mode !== 'coop' && !VERSUS_MAPS.includes(this.map)) this.map = VERSUS_MAPS[0]; this.lobby(); this.changed(); }
  setMap(map) { if (!this.isHost || this.inGame) return; this.map = map; this.lobby(); this.changed(); }
  setTeam(team) { const me = this.me; if (!me) return; if (this.isHost) { me.team = team; this.lobby(); this.changed(); } else this.net.send({ k: 'team', team }, this.net.host); }

  // host: why the match cannot start yet ('' = it can)
  blocker() {
    if (!this.sameVersion) return 'לכל השחקנים צריכה להיות אותה גרסת משחק.';
    if (this.mode !== 'coop' && this.players.length < 2) return 'מחכים לעוד שחקן.';
    if (this.mode === 'tdm' && !['A', 'B'].every(t => this.players.some(p => p.team === t))) return 'צריך לפחות שחקן אחד בכל קבוצה.';
    return '';
  }
  start() {
    if (!this.isHost || this.inGame || this.blocker()) return;
    const config = { mode: this.mode, map: this.map, players: this.players.map(p => ({ ...p })) };
    this.net.send({ k: 'start', ...config }); this.launch(config);
  }
  launch(config) {
    const base = MISSIONS.find(m => m.id === config.map); if (!base) return;
    this.inGame = true; this.mode = config.mode; this.map = config.map; this.final = null;
    const mission = config.mode === 'coop' ? base : arena(base, config.mode);
    const ng = this.ng = new NetGame(this, config);
    this.app.startMission(mission, this.app.ui.loadout, null, ng);
  }

  message(from, m) {
    const net = this.net; if (!net) return;
    if (m.k === 't') { this.ng?.receive(from, m); return; }
    if (m.k === 'v') { this.app.comm.hear(from, m); return; }
    if (m.k === 'c') { this.app.comm.read(from, m); return; }
    if (net.isHost) {
      if (m.k === 'hi') {
        if (this.players.some(p => p.id === from)) return;
        let name = clean(m.name) || 'שחקן'; if (this.players.some(p => p.name === name)) name = `${name.slice(0, 10)} ${from}`;
        const a = this.players.filter(p => p.team === 'A').length, b = this.players.length - a;
        this.players.push({ id: from, name, team: a <= b ? 'A' : 'B', ver: String(m.ver) });
        this.lobby(); this.changed(); this.app.hud.toast(`${name} הצטרף`);
        // somebody arriving in the middle of a match jumps straight in
        if (this.inGame && this.ng?.G) {
          const G = this.ng.G; this.ng.addAvatar(this.players.find(p => p.id === from));
          if (String(m.ver) === this.version) net.send({ k: 'start', mode: this.mode, map: this.map, players: this.players, elapsed: G.time + this.ng.offset, score: [...this.ng.score] }, from);
        }
      } else if (m.k === 'team') { const p = this.players.find(q => q.id === from); if (p && !this.inGame) { p.team = m.team === 'B' ? 'B' : 'A'; this.lobby(); this.changed(); } }
      return;
    }
    if (from !== net.host) return;
    if (m.k === 'lobby') {
      this.players = m.players; this.mode = m.mode; this.map = m.map; this.hostInGame = m.inGame; this.changed();
      if (this.inGame && this.ng?.G) for (const p of m.players) this.ng.addAvatar(p);
    } else if (m.k === 'start') {
      this.players = m.players; if (this.inGame) return;
      this.launch(m); this.ng.offset = m.elapsed || 0; if (m.score) this.ng.score = new Map(m.score);
    } else if (m.k === 'end') {
      this.final = m; const G = this.ng?.G;
      if (this.inGame && G) { G.done = true; if (!m.success) G.failed = m.reason; G.finish(m.success); }
      else this.inGame = false;
    }
  }
  left(id) {
    const wasHost = id === this.hostId; this.hostId = this.net.host;
    const p = this.players.find(q => q.id === id); this.players = this.players.filter(q => q.id !== id);
    this.ng?.removeAvatar(id);
    if (wasHost && this.inGame && this.mode === 'coop') {
      const G = this.ng?.G; this.final = { success: false, reason: 'המארח יצא מהמשחק. אפשר להתחיל מחדש מהחדר.' };
      if (G?.running) { G.failed = this.final.reason; G.finish(false); } else this.inGame = false;
    }
    if (this.net.isHost) { if (!this.players.some(q => q.id === this.net.id)) this.players.unshift({ id: this.net.id, name: this.name, team: 'A', ver: this.version }); this.lobby(); }
    if (p && !this.inGame) this.app.hud.toast(`${p.name} יצא`);
    this.changed();
  }
  // a match finished on this phone; returns what the result screen should show
  gameOver(st) {
    const ng = this.ng; const host = this.isHost;
    const r = this.final || { success: st.success, reason: st.reason, winner: ng?.winner || null, board: ng?.versus ? ng.board() : null };
    if (host && this.net) this.net.send({ k: 'end', ...r });
    this.inGame = false; this.final = null;
    return { ...r, mode: this.mode, me: this.net?.id };
  }
  lost() {
    const playing = !!this.app.game; this.close();
    this.app.netLost(playing);
  }
}
