// WebSocket transport to the room relay. Out: "<to>\n<json>" (0 = everyone else). In: "<from>\n<json>" (0 = the relay).
export class Net {
  constructor(url) { this.url = url.replace(/\/+$/, ''); this.id = 0; this.host = 0; this.peers = new Set(); this.ws = null; this.onMsg = this.onJoin = this.onLeave = this.onClose = null; }
  get isHost() { return this.id === this.host; }
  connect(room, create) {
    return new Promise((res, rej) => {
      let ready = false; const fail = (why) => { clearTimeout(timer); if (!ready) rej(new Error(why)); };
      const ws = this.ws = new WebSocket(`${this.url.replace(/^http/, 'ws')}/ws/${room}?create=${create ? 1 : 0}`); this.room = room;
      const timer = setTimeout(() => { fail('timeout'); ws.close(); }, 9000);
      ws.onmessage = (ev) => {
        const s = String(ev.data); const i = s.indexOf('\n'); if (i < 0) return; const from = +s.slice(0, i); let m; try { m = JSON.parse(s.slice(i + 1)); } catch (e) { return; }
        if (from !== 0) { this.onMsg?.(from, m); return; }
        if (m.sys === 'hello') { this.id = m.id; this.host = m.host; this.peers = new Set(m.peers); ready = true; clearTimeout(timer); res(); }
        else if (m.sys === 'join') { this.peers.add(m.id); this.host = m.host; this.onJoin?.(m.id); }
        else if (m.sys === 'leave') { this.peers.delete(m.id); this.host = m.host; this.onLeave?.(m.id); }
        else fail(m.sys);
      };
      ws.onclose = () => { if (!ready) fail('closed'); else this.onClose?.(); };
      ws.onerror = () => { };
    });
  }
  send(msg, to = 0) { if (this.ws?.readyState === 1) this.ws.send(to + '\n' + JSON.stringify(msg)); }
  close() { this.onMsg = this.onJoin = this.onLeave = this.onClose = null; try { this.ws?.close(); } catch (e) { } this.ws = null; }
}
