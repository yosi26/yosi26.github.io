// Special operations: Lebanon border, Binyamin, Hebron, Gush Etzion, northern Samaria, Jordan Valley and the indoor missions
import * as THREE from 'three';
import { MISSIONS, apc, iedModel, killObj, reachObj, keepIeds, timerObj } from './missions.js';
import { Vehicle, Civilian, Squadmate } from './actors.js';
import { Settlement } from './settlement.js';
import { Lift, towerDoor } from './tower.js';
import { VOICE_LINES } from './voicelines.js';
import { CHAR, has } from './models.js';
import { settings } from './settings.js';
import { RNG, clamp } from './util.js';

const V = THREE.Vector3;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const ground = (G, x, z) => new V(x, G.world.h(x, z), z);

// ---------- shared pieces ----------
// a man posted inside a house: room FL FR BL BR FX hall cor roof on storey k; he looks towards the way in
function post(G, T, k, room, fu, fv, tag, opts = {}) {
  const p = T.spot(k, room, fu, fv); const c = T.spot(k, 'cor', 0.5, 0.5); const e = G.spawnEnemy({ x: p.x, y: p.y, z: p.z, exact: true }, { tag, stationary: opts.hunt ? false : true, ...opts });
  e.yaw = Math.atan2(c.x - p.x, c.z - p.z); e.nades = 0; e.home.copy(p); return e;
}
function indoorCiv(G, p, opts = {}) { const c = new Civilian(G, p.clone(), { scarfChance: 0.5, stay: true, ...opts }); c.indoor = true; c.stay = true; G.civilians.push(c); G.actors.push(c); return c; }
// where to walk the way through a house: open doorway -> nothing to do; front door locked -> kick, charge or a quiet turn of the handle
const reach = (G, text, pos, r, extra) => reachObj(G, text, pos, r, extra);
const floorOf = (T, p) => (p.x > T.X0 - 1.5 && p.x < T.X1 + 1.5 && p.z > T.Z0 - 1.5 && p.z < T.Z1 + 1.5 && p.y > T.y - 1 ? Math.round((p.y - T.y) / 3.2) : -1);
const onFloor = (G, T, k) => G.humans().some(h => h.alive && floorOf(T, h.pos) >= k);
const say = (G, id) => G.audio.say(id, { priority: 2 });
function arrestIt(G, sus, label = 'אזיקת המבוקש') { const it = { pos: () => sus.pos, r: 2.2, label, time: 1.3, cond: () => sus.surrendered && !sus.arrested && sus.alive, onDone: () => { sus.arrested = true; G.removeInteract(it); say(G, 'r_arrest'); } }; G.addInteract(it); return it; }
// lead the player to somebody inside a house: first the locked door in the way, then the man himself
const guide = (T, p) => (p ? (T.lockFor(p)?.pos || p) : null);
const closest = (G, tag) => G.aliveEnemies(tag).sort((a, b) => a.pos.distanceTo(G.player.pos) - b.pos.distanceTo(G.player.pos))[0]?.pos;
// a wave that comes from a list of places towards a goal
function wave(G, from, n, tag, goal, seed, rpg = 0) { const r = new RNG(seed); for (let i = 0; i < n; i++) { const f = from[i % from.length]; const e = G.spawnEnemy({ x: f.x + r.range(-4, 4), z: f.z + r.range(-4, 4) }, { tag, mode: 'infiltrate', goal: goal.clone(), rpg: i < rpg }); e.spotted = true; e.nades = Math.min(e.nades, 1); } }
// remove a fence and let everybody walk through the hole
function openGap(G, gap) { if (!gap || gap.open) return; gap.open = true; for (const m of gap.meshes) m.visible = false; for (const b of gap.boxes) G.world.removeBox(b); const W = G.world; for (let x = gap.x0 - 1; x <= gap.x1 + 1; x += 0.5) for (let z = gap.z - 1.5; z <= gap.z + 1.5; z += 0.5) { const k = W.navIdx(x, z); if (k < 0) continue; let bad = 0; const y = W.h(x, z); for (const b of W.query(x - 0.4, z - 0.4, x + 0.4, z + 0.4)) if (b.maxY > y + 0.55 && b.minY < y + 1.7) bad = 1; W.nav[k] = bad; } }
function shaftHead(G, p) { // the mouth of the tunnel, shown once the net is searched
  const g = new THREE.Group(); const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.5, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x8d877c, roughness: 0.95, side: THREE.DoubleSide })); ring.position.y = 0.25; g.add(ring);
  const lip = new THREE.Mesh(new THREE.RingGeometry(0.72, 1.0, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9b9588, roughness: 0.95 })); lip.position.y = 0.5; g.add(lip); const hole = new THREE.Mesh(new THREE.CircleGeometry(0.9, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x030303 })); hole.position.y = 0.06; g.add(hole);
  const steel = new THREE.MeshStandardMaterial({ color: 0x55585a, metalness: 0.7, roughness: 0.4 }); for (const s of [-0.22, 0.22]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6), steel); r.position.set(s, 0.65, -0.68); g.add(r); } for (let i = 0; i < 4; i++) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.44, 5).rotateZ(Math.PI / 2), steel); r.position.set(0, 0.2 + i * 0.3, -0.68); g.add(r); }
  g.traverse(o => { if (o.isMesh && o !== hole) { o.castShadow = true; o.receiveShadow = true; } }); g.position.copy(p); G.level.extra.add(g); return g;
}
function bagModel(G, p) { const g = new THREE.Group(); const m = new THREE.MeshStandardMaterial({ color: 0x3b3f2c, roughness: 1 }); const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.75, 4, 10).rotateZ(Math.PI / 2), m); b.position.y = 0.2; g.add(b); const s = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 5, 14, Math.PI), m); s.position.y = 0.32; g.add(s); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.position.copy(p); G.level.extra.add(g); return g; }
function wallOfRadio(G, p) { const g = new THREE.Group(); const lap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.3), new THREE.MeshStandardMaterial({ color: 0x24262a, metalness: 0.5, roughness: 0.4 })); lap.position.y = 0.76; g.add(lap); const scr = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.02), new THREE.MeshStandardMaterial({ color: 0x0d1a22, emissive: 0x2b6f8c, emissiveIntensity: 0.9 })); scr.position.set(0, 0.91, -0.15); g.add(scr); const t = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 0.7), new THREE.MeshStandardMaterial({ color: 0x6b4d30, roughness: 0.8 })); t.position.y = 0.72; g.add(t); for (const x of [-0.6, 0.6]) for (const z of [-0.3, 0.3]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), t.material); l.position.set(x, 0.36, z); g.add(l); } for (let i = 0; i < 3; i++) { const q = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02 + i * 0.012, 0.3), new THREE.MeshStandardMaterial({ color: 0xd8d2c0 })); q.position.set(0.42, 0.76 + i * 0.02, 0.05 * i); q.rotation.y = i * 0.3; g.add(q); } g.position.copy(p); G.level.extra.add(g); return g; }
// a second assault team that follows its own orders
function secondTeam(G, p, n = 3) {
  const glb = settings.glbChars !== false; const out = []; const names = ['רועי', 'איתן', 'גיא']; const guns = [{ id: 'm4', optic: 'holo', grip: true }, { id: 'negev' }, { id: 'm4', optic: 'reflex', grip: true }];
  for (let i = 0; i < n; i++) { const m = CHAR.squad[(i + 1) % CHAR.squad.length]; const s = new Squadmate(G, p.clone().add(new V((i - 1) * 1.6, 0, 0)), { seed: 300 + i, slot: i, nameTag: names[i], model: glb && has(m) ? m : null }, guns[i], 'mute'); s.pos.y = G.world.support(s.pos.x, s.pos.z, p.y + 2); s.team2 = true; s.mode = 'hold'; s.holdPos = s.pos.clone(); s.holdFire = true; if (G.mission.nvg) s.h.setNVG(true); G.squad.push(s); G.actors.push(s); out.push(s); }
  return out;
}
const brief = (id, text) => { VOICE_LINES[id] = { ...VOICE_LINES.b10, text: 'אריה, כאן ברק. ' + text }; };

// =====================================================================================================================
const LIST = [
  {
    id: 'm18', region: 'north', code: 'מגן הצפון', title: 'הגנה על יישוב בגבול לבנון', place: 'הגליל העליון · יישוב צמוד גדר', time: 'לילה · 01:40', env: 'night', theme: 'community', seed: 511, briefing: 'b18', par: 620, nvg: true, night: true, north: true, band: '#2a4a2a', assets: 'settlement', ambience: 'night', score: 'defense', towerLot: { x: 20, z: 39.4, gap: [3, 13] },
    desc: 'חוליות מחבלים מתקרבות לגדר הצפונית. אתרו אותן ברחפן, פנו את המשפחות מהבתים הצמודים לגדר, הדפו את החדירה — וטהרו בית שחוליה התבצרה בו.',
    brief: 'תצפית זיהתה תנועה מעבר לגדר הצפונית. תרים רחפן ותאתר את החוליות, תפנה את המשפחות מהבתים הצמודים לגדר, ותעצור כל מי שמנסה לחדור.',
    setup(G, P) {
      const S = P.settle, T = P.tower; const sett = S ? (G.town = new Settlement(G, S)) : null; sett?.spawnLife();
      const cells = [[8, 101], [-60, 100], [46, 104]].map(([x, z]) => ground(G, x, z)); const seen = [false, false, false]; let breach = false, inside = 0;
      cells.forEach((c, i) => { for (let k = 0; k < 2; k++) G.spawnEnemy({ x: c.x + k * 2.4, z: c.z + k }, { tag: 'c' + i, stationary: true, yaw: Math.PI }); });
      const pad = ground(G, -14, 43.5); G.addInteract({ pos: () => pad, r: 4, label: 'הפעלת הרחפן', time: 0.9, hostOnly: true, cond: () => G.mode === 'foot', onDone: () => G.launchDrone({ at: pad }) });
      const gap = P.fenceGap; const doBreach = () => { breach = true; openGap(G, gap); };
      const evac = P.evac || ground(G, -41, 0); const fams = []; const rows = (P.houses || []).filter(h => h.z > 26).sort((a, b) => Math.abs(a.x) - Math.abs(b.x)); const homes = rows.filter((h, i) => rows.findIndex(q => Math.hypot(q.x - h.x, q.z - h.z) < 6) === i).slice(0, 3);
      homes.forEach((h, i) => { const list = []; const kinds = [{ female: true }, { female: false }, { kind: 'child' }]; for (let k = 0; k < 3; k++) { const w = G.world.nearestWalkable(h.x + (k - 1) * 1.1, h.z - 0.6, 4) || [h.x, h.z]; const c = new Civilian(G, new V(w[0], G.world.support(w[0], w[1], G.world.h(w[0], w[1]) + 1), w[1]), { scarfChance: 0, stay: true, ...kinds[k] }); c.indoor = true; G.civilians.push(c); G.actors.push(c); list.push(c); }
        const f = { list, out: false, pos: new V(h.x, list[0].pos.y, h.z) }; fams.push(f); const go = () => { f.out = true; list.forEach((c, k) => { c.stay = false; c.indoor = false; c.state = 'idle'; c.shelter = new V(evac.x + (k - 1) * 1.2, 0, evac.z + i); G.after(k * 0.4, () => c.scare(null)); }); }; f.go = go;
        const it = G.addInteract({ pos: () => f.pos, r: 3, label: 'פינוי המשפחה', time: 1.2, crouch: false, cond: () => G.obj?.id === 'evac' && !f.out, onDone: () => { go(); G.removeInteract(it); say(G, 'h_civ'); G.hud.toast(`משפחה ${fams.filter(q => q.out).length}/${fams.length} בדרך לרכבי הפינוי`, 'obj'); } }); });
      G.persist('m18', () => [seen.map(Number), breach, inside, fams.map(f => f.out)], v => { v[0].forEach((s, i) => { seen[i] = !!s; if (s) for (const e of G.enemies) if (e.tag === 'c' + i) e.spotted = true; }); if (v[1] && !breach) doBreach(); inside = v[2]; if (!G.guest) v[3].forEach((o, i) => { if (o && !fams[i].out) fams[i].go(); }); });
      const goals = (homes.length ? homes : [{ x: 0, z: 34 }]).map(h => new V(h.x, G.world.h(h.x, h.z), h.z)); const gaps = P.gaps || cells; const r = new RNG(518);
      const attack = (n, tag, rpg) => { for (let i = 0; i < n; i++) { const g = gaps[i % gaps.length]; const e = G.spawnEnemy({ x: g.x + r.range(-3, 3), z: g.z + r.range(4, 14) }, { tag, mode: 'infiltrate', goal: r.pick(goals).clone(), rpg: i < rpg }); e.spotted = true; e.inT = 0; } };
      const nest = () => { for (const [k, n, u, v] of [[0, 'FL', 0.5, 0.6], [0, 'FR', 0.5, 0.4], [1, 'FL', 0.6, 0.5], [1, 'FR', 0.5, 0.6]]) post(G, T, k, n, u, v, 'H'); };
      if (T) towerDoor(G, T, 'front', ['kick'], { label: 'פריצת הדלת', cond: () => G.obj?.id === 'nest' });
      const total = () => fams.reduce((a, f) => a + f.list.filter(c => c.alive).length, 0), safe = () => fams.reduce((a, f) => a + f.list.filter(c => c.alive && c.safe).length, 0);
      const leak = () => (inside >= 3 ? 'מחבלים חדרו לבתי היישוב.' : null);
      const script = { objectives: [
        { text: 'הטיסו רחפן מעל הגדר הצפונית ואתרו שלוש חוליות', marker: () => (G.mode === 'drone' ? cells[seen.findIndex(s => !s)] || cells[0] : pad), check: () => seen.every(Boolean), progress: () => `אותרו ${seen.filter(Boolean).length}/3${G.mode === 'drone' ? '' : ' · החזיקו F בנקודת השיגור'}`, onDone: () => { if (G.mode === 'drone') G.landDrone(); } },
        { id: 'evac', text: 'פנו את המשפחות מהבתים הצמודים לגדר', marker: () => fams.find(f => !f.out)?.pos || evac, check: () => fams.every(f => f.out) && safe() >= total(), progress: () => `ברכבי הפינוי: ${safe()}/${total()}` },
        killObj(G, 'הדפו את החדירה דרך הפרצה בגדר', 'w1', () => (gap ? new V((gap.x0 + gap.x1) / 2, G.world.h(8, 50), 50) : null), { fail: leak, onStart: () => { sett?.alert(); G.explode(new V(gap ? (gap.x0 + gap.x1) / 2 : 8, G.world.h(8, 51) + 0.6, 51), 6, 0, null); doBreach(); G.hud.toast('הגדר הצפונית נפרצה!', 'warn'); attack(5, 'w1', 0); for (const e of G.enemies) if (e.alive && e.tag?.startsWith('c')) { e.stationary = false; e.mode = 'infiltrate'; e.goalPos = r.pick(goals).clone(); e.tag = 'w1'; e.inT = 0; e.spotted = true; } say(G, 'r_wave'); } }),
        killObj(G, 'גל שני — מחבלים עם נ״ט', 'w2', () => (gap ? new V((gap.x0 + gap.x1) / 2, G.world.h(8, 50), 50) : null), { fail: leak, onStart: () => { attack(settings.preset === 'mobile' ? 6 : 8, 'w2', 2); say(G, 'r_wave'); } }),
        ...(T ? [killObj(G, 'חוליה התבצרה בבית שליד הגדר — היכנסו וטהרו אותו', 'H', () => (T.doors.front.open ? closest(G, 'H') || T.spot(0, 'cor') : T.doors.front.pos), { id: 'nest', track: false, sub: 'שתי קומות · מדרגות מאחור', onStart: () => { nest(); say(G, 'r_next'); } })] : []),
        reach(G, 'חזרו לרכבי הפינוי וודאו שהתושבים בטוחים', evac, 10, { onStart: () => say(G, 'r_reinf') }),
      ] };
      script.objectives.forEach(o => { if (o.fail && o.progress) { const p0 = o.progress; o.progress = () => `${p0()} · חדירות: ${inside}/3`; } });
      script.update = (dt) => {
        if (G.mode === 'drone' && G.drone) cells.forEach((c, i) => { if (!seen[i] && Math.hypot(G.drone.pos.x - c.x, G.drone.pos.z - c.z) < 24) { seen[i] = true; for (const e of G.enemies) if (e.tag === 'c' + i) e.spotted = true; G.hud.toast(`חוליה אותרה ${seen.filter(Boolean).length}/3`, 'obj'); G.audio.play('beep', { vol: 0.6, rate: 1.2 }); } });
        for (const e of G.enemies) if (e.alive && e.mode === 'infiltrate' && e.goalPos && flat(e.pos, e.goalPos) < 4) { e.inT = (e.inT || 0) + dt; if (e.inT > 5) { inside++; e.alive = false; e.hp = 0; e.h.root.visible = false; e.hidden = true; G.hud.toast(`מחבל חדר לבית! (${inside}/3)`, 'fail'); } }
      };
      return script;
    },
  },
  {
    id: 'm19', region: 'north', code: 'שורשים', title: 'פיר המנהרה והנ״ט בחורש', place: 'גבול לבנון · הרכס המיוער', time: 'בוקר · 06:55', env: 'morning', theme: 'ridge', seed: 919, briefing: 'b19', par: 700, band: '#2a4a2a', ambience: 'calm', score: 'main',
    desc: 'ברכס המיוער מסתתרות שתי עמדות נ״ט ופיר של מנהרה חוצת גבול. השמידו את המשגרים, סרקו את רשתות ההסוואה, אתרו את הפיר ופוצצו אותו.',
    brief: 'מהרכס שמולכם נורה נ״ט לעבר יישובי הגליל. תעלו דרך החורש, תשמידו את שתי העמדות, ותמצאו את פיר המנהרה שמוסתר מתחת לרשתות.',
    setup(G, P) {
      const mob = settings.preset === 'mobile'; P.postSpots.forEach((l, i) => l.forEach((s, k) => G.spawnEnemy(s, { tag: 'P' + i, rpg: k === 0 })));
      for (const s of P.woods.slice(0, mob ? 5 : 8)) { const p = ground(G, s.x, s.z); for (let k = 0; k < 2; k++) G.spawnEnemy({ x: s.x + k * 3, z: s.z + k * 2 }, { tag: 'X', hiddenUntil: () => G.near(p, 42) }); }
      P.shaftSpots.forEach(l => l.forEach(s => { const p = ground(G, s.x, s.z); G.spawnEnemy(s, { tag: 'S', hiddenUntil: () => G.near(p, 45) }); }));
      const down = [false, false], checked = [false, false, false]; let real = Math.random() < 0.5 ? 0 : 2, planted = false, blown = false; const heads = P.shafts.map(p => { const h = shaftHead(G, p); h.visible = false; return h; });
      G.persist('m19', () => [down, checked, real, planted, blown], v => { v[0].forEach((d, i) => { down[i] = d; if (d) P.posts[i].g.visible = false; }); v[1].forEach((c, i) => { checked[i] = c; }); real = v[2]; planted = v[3]; blown = v[4]; heads[real].visible = checked[real] && !blown; });
      P.posts.forEach((q, i) => { G.job('post' + i, () => { down[i] = true; q.g.visible = false; G.explode(q.pos.clone().add(new V(0, 0.8, 0)), 6, 60, null, { only: 'enemy' }); G.fx.addSmokeColumn({ x: q.pos.x, y: q.pos.y, z: q.pos.z, s: 1.2, dark: true, column: true }); }); let set = false;
        const it = G.addInteract({ pos: () => q.pos, r: 2.8, label: 'חבלה במשגר הנ״ט', time: 2.2, cond: () => !set && !down[i] && G.aliveEnemies('P' + i).length === 0, onDone: () => { set = true; G.removeInteract(it); G.hud.toast('מטען הונח — התרחקו!', 'warn'); say(G, 'h_charge'); G.later(4, 'post' + i); } }); });
      P.shafts.forEach((p, i) => { const it = G.addInteract({ pos: () => p, r: 2.6, label: 'סריקה מתחת לרשת', time: 2.4, cond: () => G.obj?.id === 'search' && !checked[i], onDone: () => { checked[i] = true; G.removeInteract(it); if (i === real) { heads[i].visible = true; G.hud.toast('נמצא פיר המנהרה!', 'obj'); } else G.hud.toast('אין כאן פיר — רק ציוד. המשיכו לחפש', 'warn'); } }); });
      const plant = G.addInteract({ pos: () => P.shafts[real], r: 2.8, label: 'הורדת מטען לפיר', time: 3.5, cond: () => G.obj?.id === 'plant', onDone: () => { planted = true; G.removeInteract(plant); say(G, 'h_charge'); G.after(1.6, () => say(G, 'r_charge')); } });
      const boom = () => { blown = true; const p = P.shafts[real]; heads[real].visible = false; G.explode(p.clone().add(new V(0, 0.5, 0)), 10, 0, null); G.fx.addSmokeColumn({ x: p.x, y: p.y, z: p.z, s: 1.8, column: true }); };
      const from = [ground(G, -70, 112), ground(G, 26, 116), ground(G, 88, 106)]; G.job('more', () => wave(G, from, mob ? 4 : 6, 'W', P.shafts[real], 921, 1)); G.job('chase', () => wave(G, [ground(G, -60, 0), ground(G, 40, 20)], 5, 'Z', P.start, 922));
      const heat = () => { const d = Math.min(...P.shafts.map((p, i) => (i === real ? flat(G.player.pos, p) : 1e9))); return d < 12 ? 'חזק מאוד' : d < 32 ? 'חזק' : d < 60 ? 'בינוני' : 'חלש'; };
      const postObj = i => ({ text: i ? 'השמידו את עמדת הנ״ט השנייה' : 'עלו ברכס והשמידו את עמדת הנ״ט הראשונה', sub: 'נטרלו את הצוות וחבלו במשגר', marker: () => P.posts[i].pos, check: () => down[i], progress: () => (G.aliveEnemies('P' + i).length ? `מחבלים בעמדה: ${G.aliveEnemies('P' + i).length}` : 'חבלו במשגר (F)'), onDone: () => say(G, 'r_pos') });
      return { objectives: [
        postObj(0), postObj(1),
        { id: 'search', text: 'אתרו את פיר המנהרה מתחת לרשתות ההסוואה', marker: () => P.shafts.filter((p, i) => !checked[i]).sort((a, b) => flat(a, G.player.pos) - flat(b, G.player.pos))[0] || P.shafts[real], check: () => checked[real], progress: () => `אות גלאי: ${heat()}` },
        { id: 'plant', text: 'הורידו מטען לתוך הפיר', marker: () => P.shafts[real], check: () => planted, onStart: () => G.later(2, 'more') },
        timerObj(G, 'החזיקו את האזור עד הפיצוץ', 35, { marker: () => P.shafts[real], onDone: boom }),
        reach(G, 'רדו בחזרה לשער בגדר', P.exfil, 10, { onStart: () => { say(G, 'r_exfil'); G.later(5, 'chase'); } }),
      ] };
    },
  },
  {
    id: 'm20', region: 'jas', code: 'קו חיים', title: 'חילוץ נוסעים מאוטובוס במארב', place: 'גזרת בנימין · כביש הררי', time: 'אחה״צ · 16:25', env: 'noon', theme: 'mountain', seed: 411, briefing: 'b20', par: 560, band: '#1a1a1a', ambience: 'calm', score: 'chase',
    desc: 'אוטובוס זעיר נתקע בלב מארב, הנהג פצוע והנוסעים מסתתרים מאחוריו. פרצו אליו, דכאו את האש משני הרכסים, טפלו בנהג והביאו את כולם לרכבי החילוץ.',
    brief: 'אוטובוס עם נוסעים נתקע באמצע מארב על הכביש ההררי. יורים עליהם משני הצדדים. תגיעו אליהם, תטפלו בנהג הפצוע ותוציאו את כולם משם.',
    setup(G, P) {
      const road = P.road, W = G.world; const bi = Math.round(0.36 * (road.length - 1)); const bus = new Vehicle(G, 'bus', road, bi); G.vehicles.push(bus); const bp = bus.pos.clone(); G.convoyHP = null;
      const yaw = bus.point()[2]; const side = new V(Math.cos(yaw), 0, -Math.sin(yaw)); const mob = settings.preset === 'mobile';
      G.level.smokes.push({ x: bp.x, y: bp.y + 1.4, z: bp.z, s: 0.9, dark: true }); G.fx.addSmokeColumn({ x: bp.x + Math.sin(yaw) * 2, y: bp.y + 1.2, z: bp.z + Math.cos(yaw) * 2, s: 0.9, dark: true });
      for (const [ai, a] of P.ambushes.entries()) if (ai < 1) for (const s of a.spots) G.spawnEnemy(s, { tag: 'A', rpg: s.rpg, stationary: true }); const r = new RNG(412);
      for (let i = 0; i < (mob ? 4 : 6); i++) { const sg = i % 2 ? 1 : -1; const x = bp.x + sg * r.range(16, 30), z = bp.z + r.range(-22, 22); const w = W.nearestWalkable(x, z, 6); if (w) G.spawnEnemy({ x: w[0], z: w[1] }, { tag: 'A' }); }
      const pax = []; for (let i = 0; i < 5; i++) { const q = bp.clone().addScaledVector(side, 2.2 + (i % 2) * 0.8); q.x += Math.sin(yaw) * (i - 2) * 1.1; q.z += Math.cos(yaw) * (i - 2) * 1.1; q.y = W.h(q.x, q.z); const h = G.spawnHostage(q, i % 2 === 1); h.state = i === 2 ? 'tied' : 'cower'; h.yaw = yaw + Math.PI / 2; h.hp = h.maxHp = 160; pax.push(h); }
      const drv = pax[2]; let healed = false, called = false; G.persist('m20', () => [healed, called], v => { [healed, called] = v; });
      const heal = G.addInteract({ pos: () => drv.pos, r: 2.4, label: 'חבישת הנהג הפצוע', time: 3, cond: () => G.obj?.id === 'heal', onDone: () => { healed = true; drv.state = 'cower'; G.removeInteract(heal); G.hud.toast('הנהג מסוגל ללכת', 'obj'); } });
      const go = G.addInteract({ pos: () => bp.clone().addScaledVector(side, 2), r: 4, label: 'הנוסעים — אחריי!', time: 1, crouch: false, cond: () => G.obj?.id === 'call', onDone: () => { called = true; for (const h of pax) if (h.alive) { h.state = 'follow'; h.freed = true; } G.removeInteract(go); say(G, 'h_hostage'); } });
      const base = P.at(0.13); base.x += 4; base.y = W.h(base.x, base.z); G.level.vehicleProp('ambulance', base.x + 1, base.z - 5, 0.1, 5.8); apc(G, new V(base.x - 4, 0, base.z - 6), 0.05);
      const mid = P.at(0.24); G.job('second', () => { const c = []; for (const s of [-1, 1]) c.push(ground(G, mid.x + s * 30, mid.z + 6)); wave(G, c, mob ? 5 : 7, 'B', mid, 413, 1); G.hud.toast('מארב שני — שמרו על הנוסעים!', 'warn'); say(G, 'r_convhit'); });
      return { objectives: [
        reach(G, 'התקדמו בכביש אל האוטובוס התקוע', bp, 40, { onStart: () => G.after(3, () => say(G, 'h_move')) }),
        killObj(G, 'דכאו את המארב משני הרכסים', 'A', () => bp, { onDone: () => say(G, 'h_clear') }),
        { id: 'heal', text: 'טפלו בנהג הפצוע', marker: () => drv.pos, check: () => healed || !drv.alive },
        { id: 'call', text: 'אספו את הנוסעים', marker: () => bp, check: () => called },
        { text: 'הובילו את הנוסעים ברגל לרכבי החילוץ', marker: () => base, onStart: () => G.later(9, 'second'), check: () => { for (const h of pax) if (h.alive && h.freed && flat(h.pos, base) < 12) h.extracted = true; return pax.every(h => h.extracted || !h.alive); }, progress: () => `הגיעו לרכבים: ${pax.filter(h => h.extracted).length}/${pax.length}`, fail: () => (pax.filter(h => !h.alive).length > 1 ? 'נוסעים נפגעו. המשימה נכשלה.' : null) },
      ] };
    },
  },
  {
    id: 'm21', region: 'jas', code: 'מבוך', title: 'מעצר בקסבה ויציאה תחת אש', place: 'חברון · הקסבה', time: 'ערב · 18:50', env: 'dusk', theme: 'oldtown', seed: 306, briefing: 'b21', par: 600, band: '#1a1a1a', ambience: 'calm', score: 'main', casbah: true,
    desc: 'המבוקש מסתתר בבית בן שלוש קומות בלב הקסבה. היכנסו, טפסו במדרגות ועצרו אותו חי. אחרי המעצר כל הסמטאות יתעוררו — צאו עם העצור לשער המזרחי.',
    brief: 'המבוקש נמצא בבית בלב הקסבה, כנראה בקומה העליונה. תעצרו אותו חי. ברגע שתצאו איתו, תצפו לאש מכל גג וכל סמטה עד השער המזרחי.',
    setup(G, P) {
      const T = P.T.target, W = G.world; const f = T.front; for (const [dx, dz] of [[-6, 0], [7, 1], [0, -8]]) { const w = W.nearestWalkable(f.x + dx, f.z + dz, 5); if (w) G.spawnEnemy({ x: w[0], z: w[1] }, { tag: 'G' }); }
      post(G, T, 0, 'FL', 0.5, 0.5, 'H'); post(G, T, 0, 'FR', 0.5, 0.5, 'H'); post(G, T, 1, 'FL', 0.5, 0.5, 'H'); post(G, T, 1, 'BL', 0.5, 0.5, 'H', { hunt: true }); post(G, T, 2, 'FL', 0.4, 0.5, 'H');
      G.spawnCivilians(G.level.civSpots, 12, { scarfChance: 0.5 });
      const sus = G.spawnSuspect(T.spot(2, 'FR', 0.6, 0.4), [T.spot(0, 'roof', 0.15, 0.3), T.spot(0, 'roof', 0.85, 0.25)]); arrestIt(G, sus); towerDoor(G, T, 'front', ['charge']);
      const ex = P.exfil; const lerpP = t => ground(G, f.x + (ex.x - f.x) * t, f.z + (ex.z - f.z) * t); const roofs = (P.enemySpots || []).filter(s => s.roof);
      const hot = (t, n, seed) => { const p = lerpP(t); const r = new RNG(seed); for (let i = 0; i < n; i++) { const w = W.nearestWalkable(p.x + r.range(-13, 13), p.z + r.range(-13, 13), 6); if (w) { const e = G.spawnEnemy({ x: w[0], z: w[1] }, { tag: 'R' }); e.alert(G.player.pos); } } };
      G.job('h1', () => hot(0.3, 3, 61)); G.job('h2', () => hot(0.6, 3, 62)); G.job('h3', () => hot(0.85, 3, 63)); G.job('roofs', () => { for (const s of roofs.sort((a, b) => flat(a, lerpP(0.5)) - flat(b, lerpP(0.5))).slice(0, 4)) G.spawnEnemy({ ...s, roof: true }, { tag: 'R' }); G.hud.toast('יריות מהגגות! זוזו מהר', 'warn'); });
      return { objectives: [
        reach(G, 'הגיעו לבית המבוקש דרך הסמטאות', f, 8, { sub: 'אזרחים בסביבה — זהירות באש' }),
        { text: 'פרצו את דלת הבית', marker: () => T.doors.front.pos, check: () => T.doors.front.open },
        { text: 'עצרו את המבוקש — חי', sub: 'קומה עליונה. הוא עלול לברוח לגג', marker: () => sus.pos, check: () => sus.arrested },
        { text: 'צאו עם העצור לשער המזרחי', marker: () => ex, onStart: () => { G.later(4, 'h1'); G.later(12, 'roofs'); G.later(22, 'h2'); G.later(38, 'h3'); say(G, 'r_exfil'); }, check: () => G.near(ex, 11) && flat(sus.pos, ex) < 16, progress: () => `העצור במרחק ${Math.round(G.player.pos.distanceTo(sus.pos))} מ׳ ממך` },
      ] };
    },
  },
  {
    id: 'm22', region: 'jas', code: 'טבעת', title: 'מרדף וסגירת צמתים', place: 'גוש עציון · צומת הגוש והכבישים סביבו', time: 'צהריים · 12:20', env: 'morning', theme: 'junctions', seed: 838, briefing: 'b22', par: 560, band: '#1a1a1a', ambience: 'calm', score: 'chase',
    desc: 'רכב מפגעים מסתובב בין הכבישים ומחפש דרך החוצה. נהגו לצמתים, הציבו מחסומים לפני שהוא מגיע אליהם, ואז היצמדו אליו עד שייעצר.',
    brief: 'רכב מפגעים נמלט בכבישי גוש עציון. יש שלוש יציאות: צפון, מערב ומזרח. תסגור את הצמתים לפני שהוא מגיע, ואז תרדוף אחריו עד שייעצר.',
    setup(G, P) {
      const W = G.world, N = P.nodes, R = P.roads; const seg = (a, b) => (R[`${a}-${b}`] ? R[`${a}-${b}`] : R[`${b}-${a}`]?.slice().reverse()); const pathOf = names => { const out = []; for (let i = 0; i < names.length - 1; i++) { const s = seg(names[i], names[i + 1]); if (s) out.push(...(out.length ? s.slice(1) : s)); } return out; };
      const jeep = new Vehicle(G, 'jeep', [[4, -141], [4, -138]], 0); jeep.manual = true; jeep.free = true; jeep.pos = ground(G, 5.5, -139); jeep.yaw = 0; jeep.group.rotation.y = 0; jeep.group.position.copy(jeep.pos); jeep.place();
      const LOOP = ['C', 'W', 'NW', 'NE', 'E', 'C']; const PH = [{ k: 'N', to: ['C', 'W', 'NW', 'NE', 'E', 'C', 'W', 'NW', 'XN'], T: 110 }, { k: 'W', to: ['NW', 'NE', 'E', 'C', 'W', 'XW'], T: 105 }, { k: 'E', to: ['W', 'NW', 'NE', 'E', 'XE'], T: 110 }];
      const car = new Vehicle(G, 'sedan', pathOf(PH[0].to), 0); car.hostile = true; car.hp = 400; G.vehicles.push(jeep, car);
      let ph = 0, left = PH[0].T, press = 0, stopped = false, searched = false; const names = { N: 'צומת הצפון', W: 'צומת המערב', E: 'צומת המזרח' }; const closed = { N: false, W: false, E: false }; const ex = k => { const [x, z] = N[P.exits[k]]; return ground(G, x, z); };
      const lengthOf = p => { let s = 0; for (let i = 0; i < p.length - 1; i++) s += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); return s; };
      const route = names2 => { // go on from where the car is now, through the node it is heading for
        const cur = [[car.pos.x, car.pos.z]]; const p = pathOf(names2); let bi = 0, bd = 1e9; for (let i = 0; i < p.length; i++) { const d = Math.hypot(p[i][0] - car.pos.x, p[i][1] - car.pos.z); if (d < bd) { bd = d; bi = i; } } car.road = [...cur, ...p.slice(bi + 1)]; if (car.road.length < 2) car.road = p; car.idx = 0; car.t = 0; };
      const blocks = {}; for (const k of ['N', 'W', 'E']) { const p = ex(k); const [ax, az] = N[P.exits[k]]; const s = R[k === 'N' ? 'NW-XN' : k === 'W' ? 'W-XW' : 'E-XE']; const q = s[s.length - 3]; const yaw = Math.atan2(ax - q[0], az - q[1]); p.x += Math.sin(yaw) * 5; p.z += Math.cos(yaw) * 5; p.y = W.h(p.x, p.z); const g = new THREE.Group(); const con = new THREE.MeshStandardMaterial({ color: 0xb8b3a6, roughness: 0.9 }), red = new THREE.MeshStandardMaterial({ color: 0xc23b2e, roughness: 0.7 }), st = new THREE.MeshStandardMaterial({ color: 0x3a3d40, metalness: 0.7, roughness: 0.4 });
        for (const x of [-3, -1, 1, 3]) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.85, 0.55), con); b.position.set(x, 0.42, 0); g.add(b); const t = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 0.57), red); t.position.set(x, 0.62, 0); g.add(t); } const sp = new THREE.Mesh(new THREE.BoxGeometry(7, 0.06, 0.4), st); sp.position.set(0, 0.05, -4); g.add(sp); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.position.copy(p); g.rotation.y = yaw; g.visible = false; G.level.extra.add(g); blocks[k] = { g, p }; }
      const close = k => { if (closed[k]) return; closed[k] = true; const b = blocks[k]; b.g.visible = true; W.addBox(b.p.x - 3.2, b.p.y, b.p.z - 3.2, b.p.x + 3.2, b.p.y + 0.85, b.p.z + 3.2, { cover: true, noNav: false }); };
      for (const k of ['N', 'W', 'E']) { const it = G.addInteract({ pos: () => blocks[k].p, r: 14, prio: 30, label: `הצבת מחסום ודוקרנים ב${names[k]}`, time: 1.6, crouch: false, cond: () => PH[ph]?.k === k && G.objIdx >= 1 && G.mode === 'foot', onDone: () => { close(k); G.removeInteract(it); G.hud.toast(`${names[k]} נסגר! הרכב מסתובב ומחפש יציאה אחרת`, 'obj'); say(G, 'r_pos'); ph++; if (PH[ph]) { left = PH[ph].T; route(PH[ph].to); } else route([...LOOP, ...LOOP.slice(1), ...LOOP.slice(1), ...LOOP.slice(1), ...LOOP.slice(1), ...LOOP.slice(1)]); } }); }
      G.addInteract({ pos: () => jeep.pos, r: 3.6, label: 'כניסה לרכב', time: 0.5, crouch: false, hostOnly: true, cond: () => G.mode === 'foot' && !G.guest, onDone: () => G.enterVehicle(jeep) });
      G.addInteract({ pos: () => jeep.pos, r: 3.8, label: 'עלייה לרכב כנוסע', time: 0.5, crouch: false, local: true, cond: () => G.mode === 'foot' && G.guest, onDone: () => G.rideVehicle(jeep) });
      G.persist('m22', () => [ph, Math.round(left), stopped, searched, closed.N, closed.W, closed.E, [Math.round(car.pos.x * 10) / 10, Math.round(car.pos.z * 10) / 10]], v => { const was = ph; ph = v[0]; left = v[1]; searched = v[3]; ['N', 'W', 'E'].forEach((k, i) => { if (v[4 + i]) close(k); }); if (v[2] && !stopped) { stopped = true; car.manual = true; } if (!G.guest) { car.pos.set(v[7][0], 0, v[7][1]); if (!stopped && (was !== ph || ph)) route(PH[ph] ? PH[ph].to : [...LOOP, ...LOOP.slice(1), ...LOOP.slice(1), ...LOOP.slice(1)]); } if (stopped) { car.pos = ground(G, v[7][0], v[7][1]); car.group.position.copy(car.pos); } else if (G.guest) car.netPos = [v[7][0], v[7][1]]; });
      const search = G.addInteract({ pos: () => car.pos, r: 3.6, label: 'בדיקת הרכב ותפיסת הנשק', time: 2.5, cond: () => G.obj?.id === 'search', onDone: () => { searched = true; G.removeInteract(search); say(G, 'r_done'); } });
      const halt = () => { stopped = true; car.speed = 0; car.manual = true; car.hostile = false; for (let i = 0; i < 5; i++) { const a = i * 1.25; const w = W.nearestWalkable(car.pos.x + Math.cos(a) * 3.4, car.pos.z + Math.sin(a) * 3.4, 4); if (w) { const e = G.spawnEnemy({ x: w[0], z: w[1] }, { tag: 'K' }); e.alert(G.player.pos); } } G.hud.toast('הרכב נעצר — המפגעים יורדים ממנו!', 'warn'); say(G, 'h_contact'); };
      const shut = (k, i) => ({ text: `סגרו את ${names[k]} לפני הרכב`, sub: 'ברכב: גז ובלם בחיצים, F לירידה', marker: () => (G.mode === 'foot' && flat(G.player.pos, blocks[k].p) > 26 && flat(G.player.pos, jeep.pos) < 60 ? jeep.pos : blocks[k].p), check: () => closed[k], progress: () => `הרכב יגיע לצומת בעוד ${Math.max(0, Math.ceil(left))} שניות`, fail: () => (left <= 0 && !closed[k] ? `הרכב נמלט דרך ${names[k]}.` : null), i });
      const script = { objectives: [
        { text: 'היכנסו לרכב', marker: () => jeep.pos, check: () => G.mode === 'drive' || closed.N },
        shut('N', 0), shut('W', 1), shut('E', 2),
        { text: 'כל היציאות סגורות — רדפו אחרי הרכב והיצמדו אליו', marker: () => (G.mode === 'foot' && flat(G.player.pos, jeep.pos) > 5 ? jeep.pos : car.pos), check: () => stopped, progress: () => `לחץ על הרכב ${Math.round(press / 5 * 100)}% · מרחק ${Math.round(flat(G.player.pos, car.pos))} מ׳` },
        killObj(G, 'נטרלו את החוליה', 'K', () => car.pos),
        { id: 'search', text: 'בדקו את רכב המפגעים', marker: () => car.pos, check: () => searched },
      ] };
      script.update = (dt) => {
        if (stopped) return; const on = G.objIdx >= 1; if (!on) return;
        if (PH[ph]) { left = Math.max(0, left - dt); const rem = lengthOf(car.road.slice(car.idx + 1)) + 1; const want = clamp(rem / Math.max(1, left), 4, 17); car.speed += (want - car.speed) * Math.min(1, dt); if (left <= 0) car.speed = 0; car.advance(car.speed * dt); }
        else { const d = flat(G.player.pos, car.pos); const want = d < 25 ? 9.2 : 7.6; car.speed += (want - car.speed) * Math.min(1, dt * 0.8); car.advance(car.speed * dt); if (car.progress() > 0.99) route([...LOOP, ...LOOP.slice(1), ...LOOP.slice(1)]); press = clamp(press + (G.mode === 'drive' && d < 17 ? dt : -dt * 0.35), 0, 5); if (press >= 5) halt(); }
      };
      return script;
    },
  },
  {
    id: 'm23', region: 'jas', code: 'מלקחיים', title: 'פשיטה על מחסן נשק בשני צוותים', place: 'צפון השומרון · כפר ליד ג׳נין', time: 'לפנות בוקר · 04:50', env: 'dawn', theme: 'quarter', seed: 1023, briefing: 'b23', par: 620, band: '#1a1a1a', ambience: 'calm', score: 'stealth',
    q: { look: 'hill', slope: 0.03, start: [-19, -86], lots: { '2,3': { id: 'depot', w: 19, d: 15.5, floors: 2, face: 's', frontDoor: 'metal', plans: ['open', 'split'], styles: ['shop', 'arabHome'], wall: 'concrete|#b3ab9a|14', tile: 'concrete|#9d978b|3', dz: 2 } } },
    desc: 'מחסן נשק פועל בלב הכפר. צוות ב׳ בפיקודך: שלח אותו לתפוס עמדה ממערב, התמקם עם הצוות שלך מול הדלת, ותן את האות לפריצה כפולה.',
    brief: 'שני צוותים, פשיטה אחת. צוות ב׳ מחכה לפקודה שלך. תציב אותו ממערב למחסן, תתמקם מול הדלת, ורק אז תיתן את האות.',
    setup(G, P) {
      const T = P.T.depot, W = G.world; const f = T.front; const w8 = (x, z, r = 6) => { const w = W.nearestWalkable(x, z, r) || [x, z]; return new V(w[0], W.support(w[0], w[1], W.h(w[0], w[1]) + 1), w[1]); };
      const look = w8(-19, f.z - 30), west = w8(-19 - 3, T.z - 3), team = secondTeam(G, w8(P.start.x - 5, P.start.z + 4)); const mine = w8(f.x + 3, f.z - 5); let sent = false, go = false; const packs = [false, false, false]; let blown = false;
      for (const [dx, dz] of [[-7, -2], [8, -3], [T.X0 - f.x - 3, 9], [T.X1 - f.x + 3, 12]]) { const p = w8(f.x + dx, f.z + dz); G.spawnEnemy({ x: p.x, z: p.z }, { tag: 'D' }); } for (const [k, n, u, v, h] of [[0, 'FL', 0.35, 0.4], [0, 'FR', 0.6, 0.5], [0, 'BL', 0.5, 0.5, 1], [1, 'FX', 0.5, 0.5], [1, 'FR', 0.5, 0.5], [1, 'BR', 0.5, 0.5, 1]]) post(G, T, k, n, u, v, 'D', { hunt: !!h });
      G.spawnCivilians(G.level.civSpots, 8, { scarfChance: 0.6 });
      const caches = [T.spot(0, 'FL', 0.2, 0.25), T.spot(0, 'FR', 0.8, 0.3), T.spot(1, 'FL', 0.5, 0.4)]; caches.forEach(p => { const g = new THREE.Group(); for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.32, 0.42), new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.8 })); b.position.set((i % 2) * 0.12, 0.17 + i * 0.33, 0); b.rotation.y = (i - 1) * 0.12; b.castShadow = true; g.add(b); } g.position.copy(p); G.level.extra.add(g); });
      const send = () => { sent = true; const at = [west, w8(west.x, west.z + 3), w8(west.x, west.z - 3)]; team.forEach((s, i) => { s.holdPos = at[i]; }); };
      const release = () => { go = true; for (const s of team) s.holdFire = false; const inside = [T.spot(0, 'hall', 0.4, 0.3), T.spot(0, 'FL', 0.7, 0.5), T.spot(0, 'FR', 0.3, 0.4)]; team.forEach((s, i) => { s.holdPos = inside[i]; }); };
      G.job('go', () => { G.level.openDoor(T.doors.front, true); G.explode(T.doors.front.pos.clone().add(new V(0, 1, 0)), 4, 55, null, { only: 'enemy' }); for (const e of G.aliveEnemies('D')) if (e.pos.distanceTo(T.doors.front.pos) < 9) e.stunT = 2.5; }); G.job('depot', () => { blown = true; for (const p of [T.spot(0, 'FL'), T.spot(0, 'FR'), T.spot(1, 'cor')]) G.explode(p.clone().add(new V(0, 1, 0)), 9, 200, null, { only: 'enemy' }); G.fx.addSmokeColumn({ x: T.x, y: T.roofY, z: T.z, s: 2, dark: true, column: true }); G.hud.toast('מחסן הנשק הושמד', 'obj'); });
      G.persist('m23', () => [sent, go, packs, blown], v => { if (v[0] && !sent) send(); if (v[1] && !go) release(); v[2].forEach((p, i) => { packs[i] = p; }); blown = v[3]; });
      const s1 = G.addInteract({ pos: () => G.nearest(look).pos, r: 40, label: 'פקודה לצוות ב׳: לתפוס עמדה ממערב', time: 0.8, crouch: false, cond: () => G.obj?.id === 'send' && !sent, onDone: () => { send(); G.removeInteract(s1); say(G, 'h_move'); G.hud.toast('צוות ב׳ בתנועה', 'obj'); } });
      const s2 = G.addInteract({ pos: () => mine, r: 7, label: 'לתת את האות — פריצה!', time: 0.8, cond: () => G.obj?.id === 'signal' && !go, onDone: () => { release(); G.removeInteract(s2); G.hud.toast('שלוש, שתיים, אחת — פריצה!', 'warn'); G.later(1.6, 'go'); } });
      caches.forEach((p, i) => { const it = G.addInteract({ pos: () => p, r: 2.2, label: `מטען על ערימת הנשק ${i + 1}`, time: 2.2, cond: () => G.obj?.id === 'packs' && !packs[i], onDone: () => { packs[i] = true; G.removeInteract(it); say(G, 'h_charge'); } }); });
      const far = () => Math.max(...team.filter(s => !s.downed).map(s => flat(s.pos, west)), 0);
      return { objectives: [
        reach(G, 'התקדמו בשקט לנקודת התצפית מול המחסן', look, 9),
        { id: 'send', text: 'שלחו את צוות ב׳ לעמדה ממערב', sub: 'החזיקו F', marker: () => west, check: () => sent && far() < 6.5, progress: () => (sent ? `צוות ב׳ בדרך · ${Math.round(far())} מ׳ מהעמדה` : 'ממתין לפקודה') },
        { id: 'signal', text: 'התמקמו מול הדלת ותנו את האות', marker: () => mine, check: () => T.doors.front.open },
        killObj(G, 'טהרו את המחסן — שתי קומות', 'D', () => closest(G, 'D') || null, { track: false, onDone: () => say(G, 'h_clear') }),
        { id: 'packs', text: 'הניחו מטענים על שלוש ערימות הנשק', marker: () => caches[packs.findIndex(p => !p)] || caches[0], check: () => packs.every(Boolean), progress: () => `${packs.filter(Boolean).length}/3` },
        { text: 'צאו מהמבנה וחזרו לנקודת האיסוף', sub: 'הפיצוץ בעוד 25 שניות', marker: () => P.exfil, onStart: () => { G.later(25, 'depot'); const h = [w8(P.exfil.x - 4, P.exfil.z + 3), w8(P.exfil.x + 4, P.exfil.z + 3), w8(P.exfil.x, P.exfil.z + 6)]; team.forEach((s, i) => { s.holdPos = h[i]; }); say(G, 'r_exfil'); }, check: () => blown && G.near(P.exfil, 11) },
      ] };
    },
  },
  {
    id: 'm24', region: 'jas', code: 'נחל', title: 'עצירת הברחת נשק', place: 'בקעת הירדן · ליד הנהר', time: 'לילה · 02:15', env: 'night', theme: 'valley', seed: 727, briefing: 'b24', par: 520, nvg: true, night: true, band: '#1a1a1a', ambience: 'night', score: 'stealth',
    desc: 'מבריחים חוצים את הירדן עם תיקי נשק אל רכב שמחכה להם. תפסו תצפית, חכו שהרכב יגיע, ורק אז עצרו את העסקה, את הנהג ואת הנשק.',
    brief: 'הלילה עוברת הברחת נשק מהירדן. תתפסו תצפית מעל נקודת המפגש ותחכו. אם תירו לפני שהרכב מגיע, הם ייעלמו.',
    setup(G, P) {
      const W = G.world, meet = P.meet; const van = new Vehicle(G, 'bus', P.dirt, 0); van.speed = 0; G.vehicles.push(van); const di = P.dirt.reduce((b, p, i) => (Math.hypot(p[0] - meet.x, p[1] - meet.z) < Math.hypot(P.dirt[b][0] - meet.x, P.dirt[b][1] - meet.z) ? i : b), 0); const stopAt = di / (P.dirt.length - 1) - 0.03;
      let here = false, started = false, blownCover = false; const got = [false, false, false]; let bags = null;
      const start = () => { started = true; for (let i = 0; i < 5; i++) { const p = ground(G, P.ford.x - 6 + (i % 2) * 2, P.ford.z - 3 + i * 2); const e = G.spawnEnemy({ x: p.x, z: p.z }, { tag: 'A', mode: 'infiltrate', goal: new V(meet.x + 3 + (i % 3) * 2, meet.y, meet.z - 2 + i * 1.3) }); e.nades = 0; } };
      const sus = G.spawnSuspect(ground(G, P.dirt[1][0], P.dirt[1][1]), [ground(G, -96, 40), ground(G, -60, 92), ground(G, 10, 86)]); sus.hidden = true; sus.h.root.visible = false; sus.aboard = true; arrestIt(G, sus, 'אזיקת הנהג'); G.holdFire = true;
      const dropBags = () => { if (bags) return; bags = [[2.5, 1], [4, -1.4], [1, -2.2]].map(([dx, dz]) => { const p = ground(G, meet.x + dx, meet.z + dz); const m = bagModel(G, p); return { p, m }; }); }; const arrive = () => { here = true; van.speed = 0; dropBags(); sus.aboard = false; sus.hidden = false; sus.h.root.visible = true; const q = W.nearestWalkable(van.pos.x + 2.4, van.pos.z + 1, 4) || [meet.x, meet.z]; sus.pos.set(q[0], W.h(q[0], q[1]), q[1]); };
      G.persist('m24', () => [here, started, got, G.holdFire], v => { started = v[1]; if (v[0] && !here) { here = true; dropBags(); sus.aboard = false; sus.hidden = false; sus.h.root.visible = true; } v[2].forEach((g, i) => { got[i] = g; if (g && bags) bags[i].m.visible = false; }); G.holdFire = v[3]; });
      for (let i = 0; i < 3; i++) { const it = G.addInteract({ pos: () => bags?.[i].p || meet, r: 2, label: 'תפיסת תיק נשק', time: 1.4, cond: () => !!bags && !got[i] && G.obj?.id === 'bags', onDone: () => { got[i] = true; bags[i].m.visible = false; G.removeInteract(it); } }); }
      const script = { objectives: [
        reach(G, 'תפסו עמדת תצפית על הגבעה', P.look, 7, { sub: 'זוזו בכריעה · V לראיית לילה' }),
        { text: 'חכו שהמבריחים והרכב ייפגשו — אסור לירות עדיין', sub: 'הישארו בעמדה על הגבעה', marker: () => P.look, onStart: () => start(), check: () => { if (!here) return false; const l = G.aliveEnemies('A'); return l.filter(e => flat(e.pos, meet) < 16).length >= 3 || !l.length || l.some(e => e.state === 'combat'); }, progress: () => (here ? 'הרכב הגיע' : 'הרכב מתקרב...'), fail: () => (blownCover ? 'המבריחים קלטו אתכם ונעלמו.' : null) },
        killObj(G, 'עכשיו! עצרו את ההברחה', 'A', () => meet, { onStart: () => { G.holdFire = false; say(G, 'h_contact'); for (let i = 0; i < 3; i++) { const e = G.spawnEnemy({ x: van.pos.x - 2 + i * 2, z: van.pos.z - 2.5 }, { tag: 'A' }); e.nades = 0; } } }),
        { text: 'תפסו את הנהג — חי', marker: () => sus.pos, check: () => sus.arrested },
        { id: 'bags', text: 'תפסו את תיקי הנשק', marker: () => bags?.[got.findIndex(g => !g)]?.p || meet, check: () => got.every(Boolean), progress: () => `${got.filter(Boolean).length}/3` },
        { text: 'חזרו לרכב עם העצור והנשק', marker: () => P.exfil, onStart: () => say(G, 'r_exfil'), check: () => G.near(P.exfil, 12) && flat(sus.pos, P.exfil) < 18 },
      ] };
      script.update = (dt) => {
        if (started && !here) { const left = stopAt - van.progress(); van.speed += ((left > 0.12 ? 7.5 : 3.5) - van.speed) * Math.min(1, dt); van.advance(van.speed * dt); if (left <= 0) arrive(); }
        if (sus.aboard) { sus.pos.copy(van.pos); sus.h.root.visible = false; }
        if (G.objIdx === 1 && !here && G.enemies.some(e => e.alive && e.state === 'combat')) blownCover = true;
      };
      return script;
    },
  },
  {
    id: 'm25', region: 'jas', code: 'קש', title: 'קש: עמדת צלף על הגג', place: 'גזרת שומרון · בית בלב הכפר', time: 'שחר · 05:20', env: 'dawn', theme: 'quarter', seed: 1025, briefing: 'b25', par: 640, band: '#1a1a1a', ambience: 'calm', score: 'stealth', extraWeapons: ['sniper'],
    q: { look: 'hill', slope: 0.012, start: [19, -87], floors: [1, 1], lots: { '2,2': { id: 'straw', w: 12.4, d: 11.6, floors: 3, face: 's', frontDoor: 'wood', plans: ['apt', 'split', 'apt'], style: 'arabHome' } } },
    desc: 'תפסו בית בשקט, הרגיעו את המשפחה שבו, עלו במדרגות לגג והציבו שם צלף. מלמעלה חפו על כוח רגלי שעובר ברחוב — עד שהבית נחשף.',
    brief: 'תופסים בית. נכנסים בשקט, מרכזים את המשפחה בחדר אחד בלי לפגוע באיש, ומעלים צלף לגג. משם אתם העיניים של הכוח שעובר ברחוב.',
    setup(G, P) {
      const T = P.T.straw, W = G.world; const fam = [[0, 'FL', 0.4, 0.5, { female: true }], [0, 'FL', 0.7, 0.4, { female: false }], [0, 'FR', 0.5, 0.5, { kind: 'child' }], [1, 'FR', 0.5, 0.5, { kind: 'elderly-woman-headscarf' }]].map(([k, n, u, v, o]) => indoorCiv(G, T.spot(k, n, u, v), o));
      G.spawnCivilians(G.level.civSpots, 6, { scarfChance: 0.6 }); let calm = false, posted = false; const sn = G.squad[G.squad.length - 1]; const perch = T.spot(0, 'roof', 0.32, 0.06), mine = T.spot(0, 'roof', 0.7, 0.08);
      const quiet = () => { calm = true; fam.forEach((c, i) => { const p = T.spot(0, 'BL', 0.25 + (i % 2) * 0.5, 0.25 + (i >> 1) * 0.5); c.walkTo = p; c.state = 'idle'; }); };
      const perchUp = () => { posted = true; if (!sn) return; sn.posted = true; sn.mode = 'hold'; sn.holdPos = perch.clone(); sn.eyeRange = 150; sn.giveWeapon('sniper', {}); };
      towerDoor(G, T, 'front', ['open']);
      const z0 = P.lines[2], team = secondTeam(G, new V(-88, W.h(-88, z0), z0)); team.forEach((s, i) => { s.pos.x = -88 - i * 2; s.pos.z = z0 + (i % 2 ? 1.6 : -1.6); s.pos.y = W.support(s.pos.x, s.pos.z, 30); s.holdPos = s.pos.clone(); s.hp = s.maxHp = 220; }); let walk = false, tx = -86; const cont = [[-52, 'O1'], [-8, 'O2'], [42, 'O3']]; const spawned = [false, false, false];
      const roofs = P.roofSpots || []; const ambush = i => { spawned[i] = true; const x = cont[i][0]; const near = [...roofs].filter(s => Math.abs(s.x - x) < 26 && Math.abs(s.z - z0) < 26 && s.y < T.roofY).sort((a, b) => flat(a, { x, z: z0 }) - flat(b, { x, z: z0 })).slice(0, 1); for (const s of near) G.spawnEnemy({ ...s, roof: true }, { tag: cont[i][1] }); for (let k = 0; k < 4 - near.length; k++) { const w = W.nearestWalkable(x + 12 + k * 3, z0 + (k % 2 ? 7 : -7), 7); if (w) { const e = G.spawnEnemy({ x: w[0], z: w[1] }, { tag: cont[i][1], stationary: k === 0, rpg: k === 1 && i > 0 }); e.spotted = true; e.nades = 0; } } G.hud.toast(['מחבלים מתארגנים ליד הכוח!', 'חוליה שנייה לפני הכוח', 'חוליה שלישית בקצה הרחוב'][i], 'warn'); };
      G.persist('m25', () => [calm, posted, walk, Math.round(tx), spawned], v => { if (v[0] && !calm) quiet(); if (v[1] && !posted) perchUp(); walk = v[2]; tx = v[3]; v[4].forEach((s, i) => { spawned[i] = s; }); });
      const talk = G.addInteract({ pos: () => fam[0].pos, r: 2.6, label: 'להרגיע את המשפחה ולרכז אותה בחדר', time: 1.6, crouch: false, cond: () => T.doors.front.open && !calm, onDone: () => { quiet(); G.removeInteract(talk); say(G, 'h_civ'); } });
      const setSn = G.addInteract({ pos: () => perch, r: 3, label: 'הצבת הצלף בעמדה', time: 1.2, cond: () => G.obj?.id === 'post', onDone: () => { perchUp(); G.removeInteract(setSn); say(G, 'h_hold'); } });
      G.addInteract({ pos: () => mine, r: 2.4, label: 'לקיחת רובה צלפים', time: 0.7, local: true, cond: () => posted && G.player.weapons[0].id !== 'sniper', onDone: () => { const pl = G.player; pl.weapons[0] = pl.makeW('sniper', { optic: 'scope' }); pl.equip(0, true); G.vm?.setWeapon('sniper', {}); G.hud.toast('רובה צלפים ביד. כוונת: כפתור המטרה', 'obj'); } });
      { const g = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.18, 0.36), new THREE.MeshStandardMaterial({ color: 0x3f4632, roughness: 0.8 })); g.position.copy(mine).add(new V(0, 0.09, 0)); g.castShadow = true; G.level.extra.add(g); }
      const storm = () => { const from = [ground(G, -56, -56), ground(G, 56, -56), ground(G, 19, 70)]; const r = new RNG(1027); for (let i = 0; i < (settings.preset === 'mobile' ? 7 : 9); i++) { const f = from[i % 3]; const e = G.spawnEnemy({ x: f.x + r.range(-4, 4), z: f.z + r.range(-4, 4) }, { tag: 'Q', mode: 'infiltrate', goal: T.spot(i % 3, 'cor', 0.4 + (i % 2) * 0.2, 0.5) }); e.spotted = true; e.nades = 0; } };
      const force = () => team.filter(s => !s.downed).length;
      const script = { objectives: [
        reach(G, 'הגיעו לבית בשקט', T.front, 7, { sub: 'בלי יריות — הכפר עוד ישן' }),
        { text: 'פתחו את הדלת והיכנסו', marker: () => T.doors.front.pos, check: () => T.doors.front.open },
        { text: 'הרגיעו את המשפחה ורכזו אותה בחדר אחד', marker: () => fam[0].pos, check: () => calm, sub: 'אסור לפגוע באיש' },
        { text: 'עלו במדרגות לגג', marker: () => T.spot(0, 'roof', 0.5, 0.6), check: () => onFloor(G, T, T.floors), progress: () => { const k = floorOf(T, G.player.pos); return k >= 0 ? `קומה ${k}/${T.floors}` : ''; } },
        { id: 'post', text: 'הציבו את הצלף בפינת הגג', marker: () => perch, check: () => posted },
        { text: 'חפו מהגג על הכוח שעובר ברחוב', sub: 'רובה צלפים מחכה לך בארגז', marker: () => (G.enemies.find(e => e.alive && e.tag?.startsWith('O')) || team[0]).pos, onStart: () => { walk = true; say(G, 'r_next'); }, check: () => tx >= 84 && spawned.every(Boolean) && !G.enemies.some(e => e.alive && e.tag?.startsWith('O')), progress: () => `הכוח: ${force()}/3 כשירים · עברו ${clamp(Math.round((tx + 86) / 170 * 100), 0, 100)}%`, fail: () => (force() === 0 ? 'הכוח ברחוב נפגע. המשימה נכשלה.' : null) },
        killObj(G, 'הבית נחשף! הגנו על המדרגות ועל המשפחה', 'Q', () => T.spot(0, 'cor'), { onStart: () => { storm(); G.hud.toast('הם יודעים שאתם בבית!', 'warn'); say(G, 'r_wave'); } }),
        reach(G, 'צאו מהבית וחזרו לנקודת האיסוף', P.exfil, 10, { onStart: () => { if (sn) { sn.posted = false; sn.mode = 'follow'; } say(G, 'r_exfil'); } }),
      ] };
      script.update = (dt) => {
        if (!walk || tx >= 86) return; const danger = G.enemies.some(e => e.alive && e.tag?.startsWith('O') && Math.abs(e.pos.x - tx) < 34); if (!danger) tx = Math.min(86, tx + dt * 2.6);
        cont.forEach(([x], i) => { if (!spawned[i] && tx > x - 30) ambush(i); }); team.forEach((s, i) => { s.holdFire = !danger; if (!s.downed) s.holdPos.set(tx - i * 2.6, s.pos.y, z0 + (i % 2 ? 1.8 : -1.8)); });
      };
      return script;
    },
  },
  {
    id: 'm26', region: 'jas', code: 'מגדל', title: 'הבניין הגבוה', place: 'שכם · בניין מגורים בן שבע קומות', time: 'ערב · 19:30', env: 'dusk', theme: 'quarter', seed: 1026, briefing: 'b26', par: 660, band: '#1a1a1a', ambience: 'calm', score: 'main',
    q: { look: 'city', slope: 0.008, start: [-19, -86], floors: [2, 4], lots: { '2,2': { id: 'tower', w: 15.4, d: 12.6, floors: 7, face: 's', lift: true, plans: ['open', 'apt', 'split', 'apt', 'split', 'apt', 'split'], styles: ['shop', 'arabHome', 'arabHome', 'arabHome', 'arabHome', 'arabHome', 'home'], wall: 'plaster|#d3c6aa|2', yard: false } } },
    desc: 'מפקדת חוליה יושבת בקומה העליונה. עלו במעלית — עד שהיא נתקעת בין הקומות. חלצו את עצמכם, המשיכו במדרגות תחת אש, תפסו את המחשב ואבטחו את הגג.',
    brief: 'המפקדה שלהם בקומה העליונה של בניין בן שבע קומות. המעלית עובדת, אבל אל תסמכו עליה. אם היא נתקעת, ממשיכים במדרגות.',
    setup(G, P) {
      const T = P.T.tower, W = G.world; const lift = new Lift(G, T, { top: 6 }); (G.things || (G.things = [])).push(lift); lift.jamAt = T.fy(4) - 1.0; let freed = false, docs = false; const deskP = T.spot(6, 'FR', 0.6, 0.45); const desk = wallOfRadio(G, deskP); W.addBox(deskP.x - 0.65, deskP.y, deskP.z - 0.35, deskP.x + 0.65, deskP.y + 0.75, deskP.z + 0.35, { cover: true, noStand: true });
      for (const [dx, dz] of [[-8, -2], [9, -1], [2, -9]]) { const w = W.nearestWalkable(T.front.x + dx, T.front.z + dz, 6); if (w) G.spawnEnemy({ x: w[0], z: w[1] }, { tag: 'X' }); } post(G, T, 0, 'FL', 0.4, 0.6, 'L'); post(G, T, 0, 'FR', 0.7, 0.5, 'L'); post(G, T, 0, 'cor', 0.25, 0.5, 'L');
      G.spawnCivilians(G.level.civSpots, 12, { scarfChance: 0.5 }); indoorCiv(G, T.spot(1, 'FL', 0.5, 0.5), { female: true }); indoorCiv(G, T.spot(1, 'FL', 0.7, 0.6), { kind: 'child' }); indoorCiv(G, T.spot(3, 'FR', 0.5, 0.5), { female: false });
      const crew = () => { for (const [k, n, u, v, h] of [[4, 'cor', 0.15, 0.5, 1], [4, 'FL', 0.5, 0.5, 0], [5, 'FL', 0.5, 0.5, 1], [5, 'FR', 0.5, 0.5, 0], [5, 'cor', 0.8, 0.5, 0]]) post(G, T, k, n, u, v, 'S', { hunt: !!h }); }; const hq = () => { for (const [n, u, v] of [['FL', 0.5, 0.5], ['FR', 0.3, 0.7], ['BL', 0.5, 0.5], ['FX', 0.5, 0.5]]) post(G, T, 6, n, u, v, 'M'); post(G, T, 0, 'roof', 0.25, 0.4, 'R'); post(G, T, 0, 'roof', 0.75, 0.3, 'R'); };
      crew(); hq(); lift.onJam = () => { G.shake(0.8); G.audio.play('bolt', { vol: 1, rate: 0.35 }); G.hud.toast('המעלית נתקעה בין הקומות!', 'fail'); say(G, 'h_low'); for (const e of G.aliveEnemies('S')) if (Math.abs(e.pos.y - T.fy(4)) < 1) e.alert(lift.g.position.clone()); };
      G.persist('m26', () => [freed, docs], v => { [freed, docs] = v; if (docs) desk.children[1].visible = false; });
      const pry = G.addInteract({ pos: () => new V(lift.g.position.x, lift.y, lift.g.position.z), r: 1.7, label: 'פתיחת הדלתות בכוח', time: 2.6, cond: () => lift.phase === 'jam', onDone: () => { freed = true; G.removeInteract(pry); lift.force(4); G.hud.toast('הדלתות נפתחו — טפסו החוצה!', 'obj'); } });
      const take = G.addInteract({ pos: () => deskP, r: 2.2, label: 'תפיסת המחשב והמסמכים', time: 2.2, cond: () => G.obj?.id === 'docs', onDone: () => { docs = true; desk.children[1].visible = false; G.removeInteract(take); } });
      const dp = T.pt(T.lift.door, T.S0 - 0.6, T.y), cab = T.pt(T.lift.door, T.S0 + 1.1, T.y);
      return { objectives: [
        killObj(G, 'נטרלו את השומרים בכניסה לבניין', 'X', () => T.front),
        killObj(G, 'טהרו את הלובי', 'L', () => T.spot(0, 'cor')),
        { text: 'עלו במעלית לקומה העליונה', sub: 'היכנסו לתא והחזיקו F', marker: () => (lift.inside(G.player.pos) ? null : lift.k === 0 ? cab : dp), check: () => lift.phase === 'jam' || lift.phase === 'forced' || onFloor(G, T, 4), progress: () => (lift.phase === 'move' ? `קומה ${clamp(Math.round((lift.y - T.y) / 3.2), 0, 6)}` : '') },
        { text: 'המעלית נתקעה! פתחו את הדלתות בכוח', marker: () => null, check: () => freed || onFloor(G, T, 4) },
        { text: 'המשיכו במדרגות לקומה העליונה', sub: 'אש מלמעלה — זהירות בפינות', marker: () => T.spot(6, 'cor'), check: () => onFloor(G, T, 6), progress: () => { const k = floorOf(T, G.player.pos); return `קומה ${Math.max(0, k)}/6 · מחבלים במדרגות: ${G.aliveEnemies('S').length}`; }, onStart: () => say(G, 'h_move') },
        killObj(G, 'טהרו את המפקדה', 'M', () => closest(G, 'M') || null),
        { id: 'docs', text: 'תפסו את המחשב והמסמכים', marker: () => deskP, check: () => docs },
        killObj(G, 'עלו לגג ואבטחו אותו', 'R', () => T.spot(0, 'roof', 0.5, 0.5), { check: () => onFloor(G, T, 7) && G.aliveEnemies('R').length === 0, onStart: () => say(G, 'r_next') }),
      ] };
    },
  },
  {
    id: 'm27', region: 'jas', code: 'עוגן', title: 'חילוץ בני ערובה מהבית', place: 'צפון השומרון · שולי מחנה הפליטים', time: 'שחר · 05:45', env: 'dawn', theme: 'quarter', seed: 1027, briefing: 'b27', par: 480, band: '#1a1a1a', ambience: 'calm', score: 'stealth',
    q: { look: 'camp', slope: 0.018, start: [19, -87], lots: { '2,2': { id: 'house', w: 13.6, d: 12.2, floors: 2, face: 's', frontDoor: 'metal', ladder: true, plans: ['split', 'apt'], doors: { '1:BL': 'wood' }, style: 'arabHome', wall: 'plaster|#c9b792|2' } } },
    desc: 'שלושה בני ערובה מוחזקים בחדר נעול בקומה השנייה. בחרו: לפרוץ בדלת הקדמית, או לטפס בסולם מאחור ולהיכנס מהגג. נקו חדר אחרי חדר, לפני שהשומרים יספיקו להגיב.',
    brief: 'שלושה בני ערובה בקומה השנייה, בחדר נעול. אתה מחליט איך נכנסים: מהדלת או מהגג. מרגע שהם שומעים אתכם, יש לכם פחות מדקה וחצי.',
    setup(G, P) {
      const T = P.T.house, W = G.world; for (const [dx, dz] of [[-7, -3], [8, -4]]) { const w = W.nearestWalkable(T.front.x + dx, T.front.z + dz, 6); if (w) G.spawnEnemy({ x: w[0], z: w[1] }, { tag: 'X' }); }
      for (const [k, n, u, v, h] of [[0, 'FX', 0.5, 0.5], [0, 'FR', 0.6, 0.4], [0, 'BL', 0.5, 0.5, 1], [1, 'FL', 0.4, 0.5], [1, 'FR', 0.6, 0.5], [1, 'cor', 0.85, 0.5]]) post(G, T, k, n, u, v, 'H', { hunt: !!h }); post(G, T, 1, 'BL', 0.2, 0.3, 'H'); post(G, T, 0, 'roof', 0.75, 0.3, 'Y');
      G.spawnCivilians(G.level.civSpots, 8, { scarfChance: 0.55 }); const hs = [0, 1, 2].map(i => { const h = G.spawnHostage(T.spot(1, 'BL', 0.55 + (i % 2) * 0.28, 0.5 + (i >> 1) * 0.28), i === 1); return h; });
      let entry = '', clock = settings.difficulty === 'easy' ? 120 : 85, heard = false; const fr = T.doors.front, room = T.doors['1:BL']; towerDoor(G, T, 'front', ['charge'], { onOpen: () => { entry = entry || 'door'; } }); towerDoor(G, T, '1:BL', ['kick'], { label: 'בעיטה בדלת החדר' });
      G.addInteract({ pos: () => T.ladder.bottom, r: 1.7, label: 'טיפוס בסולם לגג', time: 0.4, crouch: false, local: true, cond: () => Math.abs(G.player.pos.y - T.ladder.bottom.y) < 2, onDone: () => G.climbLadder(new V(T.ladder.bottom.x, G.player.pos.y, T.ladder.bottom.z), T.ladder.top, T.ladder.yaw) }); G.addInteract({ pos: () => T.ladder.top, r: 1.5, label: 'ירידה בסולם', time: 0.4, crouch: false, local: true, cond: () => G.player.pos.y > T.roofY - 0.6, onDone: () => G.climbLadder(T.ladder.top, T.ladder.bottom, T.ladder.yaw) });
      G.job('below', () => { if (fr.open) return; G.level.openDoor(fr, true); G.explode(fr.pos.clone().add(new V(0, 1, 0)), 3.2, 50, null, { only: 'enemy' }); G.hud.toast('הצוות פרץ מלמטה!', 'obj'); for (const s of G.squad) s.mode = 'follow'; });
      G.persist('m27', () => [entry, Math.round(clock), heard], v => { [entry, clock, heard] = v; });
      for (const h of hs) { const it = G.addInteract({ pos: () => h.pos, r: 1.9, label: 'שחרור בן הערובה', time: 1.1, cond: () => h.state === 'tied' && !G.aliveEnemies('H').some(e => Math.abs(e.pos.y - h.pos.y) < 1.6 && flat(e.pos, h.pos) < 5), onDone: () => { h.state = 'follow'; h.freed = true; G.removeInteract(it); say(G, 'h_hostage'); } }); }
      const guard = () => G.aliveEnemies('H').some(e => flat(e.pos, hs[0].pos) < 6 && Math.abs(e.pos.y - hs[0].pos.y) < 1.6);
      const script = { objectives: [
        { text: 'הגיעו לבית ובחרו איך נכנסים', sub: 'דלת קדמית: מטען פריצה · גג: סולם בקיר האחורי', marker: () => (G.player.pos.distanceTo(T.ladder.bottom) < G.player.pos.distanceTo(fr.pos) ? T.ladder.bottom : fr.pos), check: () => fr.open || G.humans().some(h => h.alive && h.pos.y > T.roofY - 0.6 && floorOf(T, h.pos) >= 0), onDone: () => { if (!fr.open) { entry = 'roof'; G.hud.toast('כניסה מהגג. הצוות יפרוץ מלמטה כשתתחיל', 'obj'); } } },
        killObj(G, 'נקו את הבית חדר אחרי חדר', 'H', () => guide(T, closest(G, 'H')), { track: false, progress: () => `נותרו: ${G.aliveEnemies('H').length}${heard && guard() ? ` · בני הערובה בסכנה: ${Math.ceil(clock)} שנ׳` : ''}`, fail: () => (clock <= 0 ? 'השומרים פגעו בבני הערובה. לא הספקתם להגיע אליהם.' : null) }),
        { text: 'שחררו את בני הערובה', marker: () => (room.open ? hs.find(h => !h.freed)?.pos : room.pos) || room.pos, check: () => hs.every(h => h.freed || !h.alive), progress: () => `${hs.filter(h => h.freed).length}/3`, onDone: () => say(G, 'r_hostages') },
        { text: 'פנו את בני הערובה לנקודת האיסוף', marker: () => P.exfil, check: () => { for (const h of hs) if (h.alive && h.freed && flat(h.pos, P.exfil) < 10) h.extracted = true; return hs.every(h => h.extracted || !h.alive); }, progress: () => `${hs.filter(h => h.extracted).length}/3 בחוץ`, onStart: () => { G.later(6, 'late'); } },
      ] };
      G.job('late', () => wave(G, [ground(G, -56, -19), ground(G, 56, -56)], 5, 'Z', T.front, 1028));
      script.update = (dt) => { if (G.objIdx < 1) return; if (!heard && G.aliveEnemies('H').some(e => e.state === 'combat' || e.state === 'alert')) { heard = true; if (entry === 'roof' && !fr.open) G.later(4, 'below'); } if (heard && G.objIdx === 1 && guard()) clock -= dt; };
      return script;
    },
  },
  {
    id: 'm28', region: 'jas', code: 'פטיש', title: 'פשיטה לילית קומה אחרי קומה', place: 'ג׳נין · בניין בן ארבע קומות', time: 'לילה · 03:05', env: 'night', theme: 'quarter', seed: 1028, briefing: 'b28', par: 700, nvg: true, night: true, band: '#1a1a1a', ambience: 'night', score: 'stealth',
    q: { look: 'city', slope: 0.01, start: [-19, -87], floors: [2, 4], lots: { '2,2': { id: 'block', w: 14.2, d: 12.4, floors: 4, face: 's', frontDoor: 'metal', plans: ['apt', 'split', 'apt', 'split'], gates: [1, 2], doors: { '0:FL': 'wood', '0:FR': 'metal', '1:FL': 'metal', '1:FR': 'wood', '2:FL': 'metal', '2:FR': 'metal', '3:FL': 'metal' }, style: 'arabHome', wall: 'plaster|#cbbfa3|2' } } },
    desc: 'בניין שלם של חוליה, דלתות נעולות וסורגים במדרגות. פרצו דלת אחרי דלת, טהרו קומה אחרי קומה ועצרו את המפקד בקומה הרביעית. שימו לב: באחת הדירות גרה משפחה.',
    brief: 'פשיטה בלילה על בניין שלם. מתחילים מלמטה ולא מדלגים על אף קומה. יש דירה אחת עם משפחה, אז לזהות לפני שיורים. המפקד בקומה הרביעית.',
    setup(G, P) {
      const T = P.T.block, W = G.world; for (const [dx, dz] of [[-6, -2], [7, -3]]) { const w = W.nearestWalkable(T.front.x + dx, T.front.z + dz, 6); if (w) G.spawnEnemy({ x: w[0], z: w[1] }, { tag: 'X', patrol: true }); }
      const F = [[['FL', 0.5, 0.5], ['FR', 0.6, 0.4], ['BL', 0.5, 0.5]], [['FL', 0.5, 0.5], ['FX', 0.5, 0.5], ['cor', 0.85, 0.5]], [['FL', 0.5, 0.4], ['FR', 0.5, 0.6], ['BR', 0.5, 0.5]], [['FL', 0.4, 0.5], ['FR', 0.5, 0.5], ['cor', 0.15, 0.5]]]; F.forEach((l, k) => l.forEach(([n, u, v]) => post(G, T, k, n, u, v, 'F' + k)));
      indoorCiv(G, T.spot(1, 'FR', 0.4, 0.4), { female: true }); indoorCiv(G, T.spot(1, 'FR', 0.65, 0.5), { kind: 'child' }); indoorCiv(G, T.spot(1, 'FR', 0.5, 0.7), { female: false }); G.spawnCivilians(G.level.civSpots, 3, { scarfChance: 0.6 });
      const sus = G.spawnSuspect(T.spot(3, 'FX', 0.5, 0.5), [T.spot(0, 'roof', 0.2, 0.3)]); arrestIt(G, sus, 'אזיקת המפקד');
      towerDoor(G, T, 'front', ['charge']); for (const [k, kind] of Object.entries({ '0:FL': 'wood', '0:FR': 'metal', '1:FL': 'metal', '1:FR': 'wood', '2:FL': 'metal', '2:FR': 'metal', '3:FL': 'metal' })) towerDoor(G, T, k, [k === '1:FR' ? 'open' : kind === 'wood' ? 'kick' : 'charge']); for (const k of [1, 2]) towerDoor(G, T, 'gate' + k, ['charge'], { label: 'מטען על הסורג במדרגות', cond: () => G.aliveEnemies('F' + k).length === 0 });
      if (!G.resuming) G.after(4, () => G.audio.say('h_night')); const names = ['קרקע', 'שנייה', 'שלישית', 'רביעית']; const next = k => { const l = G.aliveEnemies('F' + k).sort((a, b) => a.pos.distanceTo(G.player.pos) - b.pos.distanceTo(G.player.pos))[0]; if (!l) return null; const g = k > 1 ? T.doors['gate' + (k - 1)] : null; return g && !g.open && floorOf(T, G.player.pos) < k ? g.pos : guide(T, l.pos); };
      const floorObj = k => killObj(G, `טהרו את קומה ${names[k]}`, 'F' + k, () => next(k), { track: false, sub: k === 1 ? 'זהירות: באחת הדירות גרה משפחה' : 'דלת נעולה? F למטען או בעיטה', onDone: () => say(G, 'h_clear') });
      return { objectives: [
        reach(G, 'התקרבו לבניין בשקט', T.front, 7, { sub: 'V לראיית לילה' }), { text: 'פרצו את דלת הבניין', marker: () => T.doors.front.pos, check: () => T.doors.front.open }, floorObj(0), floorObj(1), floorObj(2), floorObj(3),
        { text: 'עצרו את המפקד — חי', marker: () => guide(T, sus.pos), check: () => sus.arrested }, { text: 'רדו עם העצור וצאו לנקודת האיסוף', marker: () => P.exfil, onStart: () => say(G, 'r_exfil'), check: () => G.near(P.exfil, 11) && flat(sus.pos, P.exfil) < 16 },
      ] };
    },
  },
];
for (const m of LIST) { brief(m.briefing, m.brief); m.open = true; MISSIONS.push(m); }
