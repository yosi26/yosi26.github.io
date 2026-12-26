// Mission definitions: Gaza + Judea & Samaria campaigns (fictional codenames/places)
import * as THREE from 'three';
import { Vehicle } from './actors.js';
import { RNG } from './util.js';
import { settings } from './settings.js';
import { instance, footprint, has } from './models.js';
import { Town } from './town.js';
import { Settlement } from './settlement.js';

const V = THREE.Vector3;

export function apc(game, pos, yaw = 0) { // extraction vehicle: the Meshy liaison vehicle (+ collider)
  const name = 'vehicles/fictional-liaison-vehicle'; const g = new THREE.Group();
  const inst = has(name) ? instance(name, { length: 4.6 }, 0) : null;
  if (inst) { inst.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); g.add(inst); }
  g.position.copy(pos); g.position.y = game.world.h(pos.x, pos.z); g.rotation.y = yaw; game.level.extra.add(g);
  const ex = inst ? Math.max(1.2, footprint(inst).hx) : 1.2, ez = inst ? Math.max(1.2, footprint(inst).hz) : 1.2; const c = Math.abs(Math.cos(yaw)), n = Math.abs(Math.sin(yaw));
  const hx = ex * c + ez * n, hz = ex * n + ez * c;
  game.world.addBox(pos.x - hx, g.position.y, pos.z - hz, pos.x + hx, g.position.y + (inst ? footprint(inst).h * 0.9 : 1.8), pos.z + hz, { cover: true });
  return g;
}
export function iedModel(game, pos) {
  const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.6, 10), new THREE.MeshStandardMaterial({ color: 0x4a4436, roughness: 0.9 })); b.position.y = 0.3; g.add(b);
  const bag = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6).scale(1.3, 0.6, 1), new THREE.MeshStandardMaterial({ color: 0x6a6a5a, roughness: 1 })); bag.position.set(0.45, 0.18, 0.1); g.add(bag);
  const w = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.008, 4, 16, 3), new THREE.MeshBasicMaterial({ color: 0xc02020 })); w.position.set(0.2, 0.15, 0); w.rotation.x = Math.PI / 2; g.add(w);
  g.position.copy(pos); game.level.extra.add(g); return g;
}
export function killObj(game, text, tag, markerFn, extra = {}) {
  // the last one or two are pointed out, so that nobody has to be searched for
  const last = () => { const l = game.aliveEnemies(tag); if (extra.track === false || !l.length || l.length > 2 || l.some(e => e.hidden)) return markerFn(); const p = game.player.pos; return l.sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0].pos; };
  return { text, marker: last, check: () => game.aliveEnemies(tag).length === 0, progress: () => `נותרו: ${game.aliveEnemies(tag).length}`, ...extra };
}
export function reachObj(game, text, pos, r = 8, extra = {}) {
  return { text, marker: () => pos, check: () => game.humans().some(p => p.alive && Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < r), ...extra };
}
// IEDs that were disarmed / already warned about must stay that way after resuming
export function keepIeds(game, ieds) {
  game.persist('ied', () => ieds.map(d => [d.defused ? 1 : 0, d.warned ? 1 : 0]), v => v.forEach(([a, b], i) => { const d = ieds[i]; if (!d) return; d.defused = !!a; d.warned = !!b; if (a) d.model.visible = false; }));
}
export function timerObj(game, text, secs, extra = {}) {
  let t = secs; game.persist('tm:' + text, () => t, v => { t = v; });
  return { text, onStart: extra.onStart, check: (dt) => (t -= dt) <= 0, progress: () => `${Math.ceil(t)} שניות`, marker: extra.marker, onDone: extra.onDone, fail: extra.fail };
}

// Settlement defence (m7 / m15): Tzeva Adom, residents run to the shelters, three infiltration waves through the gate / fence
function defendSettlement(game, P, seed) {
  const r = new RNG(seed); let breaches = 0; const S = P.settle; let sett = null;
  if (S) { sett = game.town = new Settlement(game, S); sett.spawnLife(); game.after(1.5, () => sett.alert()); }
  else { game.spawnCivilians(game.level.civSpots, 14, { scarfChance: 0.08 }); for (const c of game.civilians) { c.shelter = r.pick(P.shelters); c.scare(c.pos); } }
  const inside = (p) => Math.abs(p.x) < 50 && Math.abs(p.z) < 44;
  const wave = (n, tag, rpg = 0) => { for (let i = 0; i < n; i++) { const ent = r.pick(P.entries); const h = r.pick(P.houses); const e = game.spawnEnemy({ x: ent.x + r.range(-6, 6), z: ent.z + r.range(-6, 6) }, { tag, mode: 'infiltrate', goal: new V(h.x, 0, h.z), rpg: i < rpg }); e.inT = 0; e.spotted = true; } };
  game.persist('def', () => breaches, v => { breaches = v; if (game.objIdx >= 1) sett?.fenceBreach(); });
  const prep = timerObj(game, 'היערכו — התושבים בדרך למרחבים המוגנים', 18, { marker: () => new V(50, 0, -44) });
  if (sett) { const p0 = prep.progress; prep.progress = () => `${p0()} · במקלט ${sett.safeCount}/${sett.civTotal}`; }
  const gate = () => S?.gate || null;
  const script = { objectives: [
    prep,
    killObj(game, 'הדפו את גל החדירה הראשון', 'w1', gate, { onStart: () => { sett?.fenceBreach(); wave(4, 'w1'); game.audio.say('r_wave', { priority: 2 }); } }),
    killObj(game, 'הדפו את הגל השני', 'w2', gate, { onStart: () => { wave(6, 'w2', 1); game.audio.say('r_wave', { priority: 2 }); } }),
    killObj(game, 'הדפו את הגל השלישי', 'w3', gate, { onStart: () => { wave(8, 'w3', 2); game.audio.say('r_wave', { priority: 2 }); game.after(20.0, () => game.audio.say('r_reinf', { priority: 1 })); } }),
  ] };
  script.objectives.forEach(o => { o.fail = () => breaches >= 3 ? 'מחבלים חדרו ליישוב.' : null; if (o.progress) { const p0 = o.progress; o.progress = () => `${p0()} · חדירות: ${breaches}/3`; } });
  script.update = (dt) => {
    for (const e of game.enemies) { if (!e.alive || e.mode !== 'infiltrate') continue; if (inside(e.pos)) { e.inT += dt; if (e.inT > 4) { breaches++; e.alive = false; e.hp = 0; e.h.root.visible = false; e.hidden = true; game.hud.toast(`מחבל חדר ליישוב! (${breaches}/3)`, 'fail'); } } }
  };
  return script;
}

export const MISSIONS = [
  // ======================= רצועת עזה =======================
  {
    id: 'm1', region: 'gaza', code: 'שחר', title: 'פריצה לשכונה', place: 'חאן יונס · שכונה מזרחית, ליד ציר צלאח א-דין', time: 'יום 1 · 06:40', env: 'dawn', theme: 'gaza', seed: 101, briefing: 'b1', par: 540, band: '#2f8a3a', assets: 'town',
    desc: 'הצוות נכנס ראשון לשכונה. נטרלו את שלוש העמדות על הציר, פרצו לבית החשוד, אספו את תיק המסמכים וחשפו את פיר המנהרה — ואז התקדמו לצומת השוק. אזרחים ברחוב: אל תפגעו בהם.',
    setup(game, P) {
      for (const [tag, k] of [['A', 'posASpots'], ['B', 'posBSpots'], ['C', 'posCSpots']]) for (const s of P[k]) game.spawnEnemy(s, { tag });
      const r = new RNG(5); for (let i = 0; i < 4; i++) { const s = r.pick(P.roofSpots.filter(x => x.z > -60 && x.z < 60 && Math.abs(x.x) < 50 && !(x.x > 8 && x.z > 24 && x.z < 55))); if (s) game.spawnEnemy({ ...s, roof: true }, { tag: 'X' }); }
      const T = P.town;
      let town = null;
      if (T) {
        town = game.town = new Town(game, T); town.spawnLife(); town.addDoorInteracts();
        // ambushers inside the breach house (stationary: they hold their rooms and open fire when they hear / see the squad)
        const hs = [...T.spots.L1.slice(0, 5), ...T.spots.L2.slice(0, 3)]; if (settings.preset === 'mobile') hs.length = 6;
        for (const s of hs) game.spawnEnemy({ x: s.x, y: s.y, z: s.z }, { tag: 'H', stationary: true });
        // two lookouts in the ruined quarter
        for (const [x, z] of [[19.5, -43], [31, -56]]) game.spawnEnemy({ x, z }, { tag: 'X', stationary: true });
        if (!game.resuming) game.after(5, () => town.radio('barak-01-move-out'));
      } else game.spawnCivilians(game.level.civSpots, 10);
      apc(game, P.apc.clone(), 0);
      const objs = [
        killObj(game, "נטרלו את עמדה א'", 'A', () => P.posA, { onDone: () => game.audio.say('r_pos', { priority: 2 }) }),
        killObj(game, "נטרלו את עמדה ב'", 'B', () => P.posB, { onDone: () => game.audio.say('r_pos', { priority: 2 }) }),
        killObj(game, "נטרלו את עמדה ג'", 'C', () => P.posC, { onDone: () => game.audio.say('r_next', { priority: 2 }) }),
      ];
      if (T) {
        const got = { docs: false, shaft: false };
        game.persist('got', () => got, v => { Object.assign(got, v); if (got.docs) T.caseMesh.visible = false; });
        const caseIt = game.addInteract({ pos: () => T.casePos, r: 2.2, label: 'איסוף תיק המסמכים', time: 2.5, cond: () => game.obj?.id === 'docs', onDone: () => { got.docs = true; T.caseMesh.visible = false; game.removeInteract(caseIt); game.audio.play('beep', { vol: 0.5 }); game.hud.toast('נאספו מסמכי מודיעין'); } });
        const shaftIt = game.addInteract({ pos: () => T.shaft, r: 3.2, label: 'חשיפת פיר המנהרה', time: 3, cond: () => game.obj?.id === 'shaft', onDone: () => { town.revealShaft(); got.shaft = true; game.removeInteract(shaftIt); } });
        objs.push(
          reachObj(game, 'התקדמו אל הבית החשוד (מזרחית לציר)', T.front, 13, { onStart: () => town.radio('barak-03-suspect-east') }),
          killObj(game, 'פרצו לבית וטהרו אותו', 'H', () => T.frontDoor.pos, { sub: 'דלת מתכת בחזית · החזק F לפריצה', onDone: () => town.radio('noam-01-building-clear') }),
          { id: 'docs', text: 'אספו את תיק המסמכים (חדר המגורים, קומת קרקע)', marker: () => T.casePos, check: () => got.docs },
          { id: 'shaft', text: 'חשפו את פיר המנהרה בחצר האחורית', sub: 'החזיקו F ליד המכסה המוסווה', marker: () => T.shaft, check: () => got.shaft, onDone: () => { town.radio('barak-04-objective-done'); } },
        );
      }
      objs.push(reachObj(game, 'התקדמו לצומת השוק', P.market, 10));
      return { objectives: objs };
    },
  },
  {
    id: 'm2', region: 'gaza', code: 'פיר', title: 'השמדת פיר מנהרה', place: 'חאן יונס · אזור המחסנים והחממות', time: 'יום 2 · 12:15', env: 'noon', theme: 'gaza', seed: 101, briefing: 'b2', par: 480, band: '#2f8a3a',
    desc: 'מודיעין זיהה פיר מנהרה בתוך מחסן. הגיעו אליו, הניחו מטען, והחזיקו את השטח עד הפיצוץ.',
    setup(game, P) {
      for (const s of P.whSpots) game.spawnEnemy(s, { tag: 'W' });
      for (const s of P.posBSpots.slice(0, 3)) game.spawnEnemy(s, { tag: 'X' });
      game.spawnCivilians(game.level.civSpots, 8);
      apc(game, P.apc.clone(), 0);
      let planted = false;
      const plant = { pos: () => P.shaft, r: 2.6, label: 'הנחת מטען בפיר', time: 4, cond: () => game.obj?.id === 'plant', onDone: () => { planted = true; game.removeInteract(plant); game.audio.say('h_charge'); game.after(1.8, () => game.audio.say('r_charge', { priority: 2 })); } };
      game.addInteract(plant);
      game.persist('planted', () => planted, v => { planted = v; if (game.objIdx > 3) game.fx.addSmokeColumn({ x: P.shaft.x, y: P.shaft.y, z: P.shaft.z, s: 1.4, column: true }); });
      const wave = (n) => { const r = new RNG(n * 7); for (let i = 0; i < n; i++) { const p = new V(r.pick([-60, 0]) + r.range(-3, 3), 0, r.range(-80, -10)); const e = game.spawnEnemy({ x: p.x, z: p.z }, { tag: 'D' }); e.alert(P.warehouse); } };
      game.job('wave2', () => wave(4));
      return { objectives: [
        reachObj(game, 'הגיעו למחסן', P.warehouse, 14),
        killObj(game, 'נטרלו את המחבלים במחסן', 'W', () => P.warehouse),
        { id: 'plant', text: 'הניחו מטען בפיר (החזק F)', marker: () => P.shaft, check: () => planted },
        timerObj(game, 'החזיקו את השטח עד הפיצוץ', 45, { marker: () => P.shaft, onStart: () => { wave(4); game.later(18.0, 'wave2'); }, onDone: () => { game.explode(P.shaft.clone().add(new V(0, 0.5, 0)), 9, 0, null); game.fx.addSmokeColumn({ x: P.shaft.x, y: P.shaft.y, z: P.shaft.z, s: 1.4, column: true }); game.audio.say('r_exfil', { priority: 2 }); } }),
        reachObj(game, 'חזרו לנגמ״ש', P.apc, 9),
      ] };
    },
  },
  {
    id: 'm3', region: 'gaza', code: 'בית', title: 'חילוץ בני ערובה', place: 'מערב חאן יונס · מחנה הפליטים, קרוב לחוף', time: 'יום 3 · 18:05', env: 'dusk', theme: 'gaza', seed: 101, briefing: 'b3', par: 420, band: '#2f8a3a',
    desc: 'שלושה בני ערובה מוחזקים בבניין הכתום. פריצה, טיהור, שחרור — ופינוי לנגמ״ש. אין מקום לטעויות.',
    setup(game, P) {
      for (const s of P.ohSpots) game.spawnEnemy(s, { tag: 'O' });
      for (const s of P.posBSpots) game.spawnEnemy(s, { tag: 'X' });
      game.spawnCivilians(game.level.civSpots, 6);
      apc(game, P.apc.clone(), 0);
      const door = game.level.addDoor(P.orangeDoor);
      const room = P.orangeRooms[1];
      const hs = [0, 1, 2].map(i => game.spawnHostage(new V(room.x - 1 + i * 1.1, room.y, room.z + 2.2), i === 1));
      let breached = false;
      const breach = { pos: () => door.pos, r: 2.4, label: 'הנחת מטען פריצה', time: 1.6, onDone: () => { game.removeInteract(breach); game.hud.toast('מטען פריצה הונח — התרחקו!', 'warn'); game.later(2.2, 'breach'); } };
      game.job('breach', () => { game.level.openDoor(door, true); game.explode(door.pos.clone().add(new V(0, 1, 0)), 3.5, 60, game.player, { only: 'enemy' }); for (const e of game.aliveEnemies('O')) if (e.pos.distanceTo(door.pos) < 12) e.stunT = 3; breached = true; });
      game.persist('breached', () => breached, v => { breached = v; });
      game.addInteract(breach);
      for (const h of hs) { const it = { pos: () => h.pos, r: 1.8, label: 'שחרור בן הערובה', time: 1.2, cond: () => game.aliveEnemies('O').length === 0 && h.state === 'tied', onDone: () => { h.state = 'follow'; h.freed = true; game.removeInteract(it); game.audio.say('h_hostage'); } }; game.addInteract(it); }
      return { objectives: [
        reachObj(game, 'התקרבו לבניין הכתום', P.orangeFront, 7),
        { text: 'פרצו את הדלת (החזק F)', marker: () => door.pos, check: () => breached },
        killObj(game, 'טהרו את הבניין', 'O', () => P.orange.interior[0]),
        { text: 'שחררו את בני הערובה (F)', marker: () => room, check: () => hs.every(h => h.freed || !h.alive), progress: () => `${hs.filter(h => h.freed).length}/3`, onDone: () => game.audio.say('r_hostages', { priority: 2 }) },
        { text: 'פנו את בני הערובה לנגמ״ש', marker: () => P.apc, check: () => { for (const h of hs) if (h.alive && h.pos.distanceTo(P.apc) < 9) h.extracted = true; return hs.every(h => h.extracted); }, progress: () => `${hs.filter(h => h.extracted).length}/3 בנגמ״ש` },
      ] };
    },
  },
  // ======================= יהודה ושומרון =======================
  {
    id: 'm4', region: 'jas', code: 'לילה שקט', title: 'מעצר מבוקש', place: 'גזרת שומרון · כפר טרסות בהרים', time: 'לילה · 02:30', env: 'night', theme: 'village', seed: 202, briefing: 'b4', par: 540, nvg: true, night: true, band: '#1a1a1a', ambience: 'night',
    desc: 'מבוקש בכיר מסתתר בבית בקצה הכפר. היכנסו בשקט עם ראיית לילה (V), נטרלו את המאבטחים ועצרו אותו חי.',
    setup(game, P) {
      for (const s of P.guards) game.spawnEnemy(s, { tag: 'G', patrol: s.patrol });
      game.spawnCivilians(game.level.civSpots, 5, { scarfChance: 0.6 });
      const T = P.target; const room = T.interior[1] || T.interior[0];
      const sus = game.spawnSuspect(room.clone().add(new V(0.5, 0, 1)), [new V(T.x + 14, 0, T.z + 16), new V(T.x - 14, 0, T.z + 18), new V(T.x + 4, 0, T.z - 20)].map(p => { p.y = game.world.h(p.x, p.z); return p; }));
      const door = game.level.addDoor(P.targetDoor, '#3f4a55');
      const open = { pos: () => door.pos, r: 2.2, label: 'פתיחה שקטה של הדלת', time: 1.0, onDone: () => { game.level.openDoor(door, false); game.removeInteract(open); } };
      game.addInteract(open);
      const arrest = { pos: () => sus.pos, r: 2.2, label: 'אזיקת המבוקש', time: 1.3, cond: () => sus.surrendered && !sus.arrested && sus.alive, onDone: () => { sus.arrested = true; game.removeInteract(arrest); game.audio.say('r_arrest', { priority: 2 }); } };
      game.addInteract(arrest);
      if (!game.resuming) game.after(4.5, () => game.audio.say('h_night'));
      return { objectives: [
        reachObj(game, 'התקדמו בשקט לבית המבוקש', P.targetFront, 12, { sub: 'טיפ: כריעה + משתיק = שקט' }),
        { text: 'עצרו את המבוקש — חי', marker: () => sus.pos, check: () => sus.arrested },
        { text: 'חזרו לרכבים עם העצור', marker: () => P.exfil, check: () => game.near(P.exfil, 12) && sus.pos.distanceTo(P.exfil) < 16 },
      ] };
    },
  },
  {
    id: 'm5', region: 'jas', code: 'מעבדה', title: 'השמדת מעבדת מטענים', place: 'שכם · הקסבה (העיר העתיקה), בין עיבל לגריזים', time: 'יום · 15:20', env: 'noon', theme: 'oldtown', seed: 303, briefing: 'b5', par: 540, band: '#1a1a1a', ambience: 'calm',
    desc: 'בסמטאות העיר העתיקה פועלת מעבדת מטענים בשני חדרים. הניחו מטען בכל אחד וצאו לפני שהם מתארגנים.',
    setup(game, P) {
      for (const s of P.enemySpots) game.spawnEnemy(s, { tag: s.lab ? 'L' : 'X' });
      game.spawnCivilians(game.level.civSpots, 14, { scarfChance: 0.5 });
      const planted = [false, false];
      game.persist('planted', () => planted, v => { planted[0] = v[0]; planted[1] = v[1]; });
      game.job('labs', () => { for (const l of P.labs) game.explode(l.center.clone().add(new V(0, 1, 0)), 8, 200, null); });
      P.labs.forEach((lab, i) => {
        const d = game.level.addDoor(lab.door, '#5a4632');
        const op = { pos: () => d.pos, r: 2.2, label: 'פתיחת הדלת', time: 0.8, onDone: () => { game.level.openDoor(d); game.removeInteract(op); } }; game.addInteract(op);
        const spot = lab.rooms[lab.rooms.length - 1];
        // lab props
        for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.8, 10), new THREE.MeshStandardMaterial({ color: k % 2 ? 0x2a4a7a : 0x7a2a2a, roughness: 0.5 })); b.position.set(spot.x - 1.5 + k * 0.6, spot.y + 0.4, spot.z - 2); game.level.extra.add(b); }
        const it = { pos: () => spot, r: 2.5, label: `הנחת מטען במעבדה ${i + 1}`, time: 3.5, cond: () => game.objIdx === i, onDone: () => { planted[i] = true; game.removeInteract(it); game.audio.say('h_charge'); game.after(1.5, () => game.audio.say('r_charge', { priority: 2 })); } };
        game.addInteract(it);
      });
      const reinforce = () => { const r = new RNG(55); for (let i = 0; i < 7; i++) { const e = game.spawnEnemy({ x: r.range(-80, 80), z: r.range(20, 85) }, { tag: 'R' }); e.alert(game.player.pos); } };
      return { objectives: [
        { text: 'הניחו מטען במעבדה הראשונה', marker: () => P.labs[0].center, check: () => planted[0], onDone: () => game.audio.say('r_next', { priority: 2 }) },
        { text: 'הניחו מטען במעבדה השנייה', marker: () => P.labs[1].center, check: () => planted[1], onDone: () => { reinforce(); game.later(30, 'labs'); game.audio.say('r_exfil', { priority: 2 }); } },
        reachObj(game, 'צאו מהעיר העתיקה בשער המזרחי', P.exfil, 10, { sub: 'המטענים יופעלו בעוד 30 שניות' }),
      ] };
    },
  },
  {
    id: 'm6', region: 'jas', code: 'ציר ההרים', title: 'אבטחת שיירה', place: 'כביש 60 · גזרת בנימין, מחסום ומגדל שמירה', time: 'בוקר · 07:50', env: 'morning', theme: 'mountain', seed: 404, briefing: 'b6', par: 720, band: '#1a1a1a', ambience: 'calm',
    desc: 'שיירה אזרחית עוברת בציר ההרים. אבטחו לפניה: אתרו ונטרלו מטענים בצד הדרך והדפו מארבים מהרכסים.',
    setup(game, P) {
      const road = P.road; const k0 = 1;
      const lead = new Vehicle(game, 'jeep', road, k0 + 1), bus = new Vehicle(game, 'bus', road, k0), truck = new Vehicle(game, 'truck', road, 0);
      // spacing
      lead.advance(26); bus.advance(12); truck.advance(0);
      game.vehicles.push(lead, bus, truck);
      const ieds = P.ieds.map(d => ({ ...d, model: iedModel(game, d.pos), defused: false, warned: false }));
      for (const d of ieds) { const it = { pos: () => d.pos, r: 2.6, label: 'נטרול מטען', time: 3.2, cond: () => !d.defused, onDone: () => { d.defused = true; d.model.visible = false; game.removeInteract(it); game.audio.say('r_ied', { priority: 2 }); } }; game.addInteract(it); }
      for (const [ai, a] of P.ambushes.entries()) for (const s of a.spots) game.spawnEnemy(s, { tag: 'A' + ai, rpg: s.rpg, stationary: true, hiddenUntil: () => game.near(a.center, 48) || lead.pos.distanceTo(a.center) < 45 });
      let started = false; let hp = 100;
      keepIeds(game, ieds); game.persist('started', () => started, v => { started = v; });
      game.job('convoy', () => { started = true; game.audio.say('r_convoy', { priority: 2 }); });
      game.convoyHP = () => Math.round(Math.min(...game.vehicles.map(v => v.hp)));
      const script = { objectives: [
        { text: 'לוו את השיירה לנקודת הבידוק', marker: () => { const n = ieds.find(d => !d.defused && d.t > lead.progress() - 0.01); return n ? n.pos : P.checkpoint; },
          onStart: () => { game.later(3.0, 'convoy'); },
          check: () => lead.progress() > 0.955,
          progress: () => `שלמות השיירה ${game.convoyHP()}% · מטענים: ${ieds.filter(d => !d.defused).length}`,
          fail: () => game.convoyHP() <= 0 ? 'השיירה הושמדה.' : null },
      ] };
      script.update = (dt) => {
        if (!started) return;
        const lp = lead.progress();
        // ied warnings + triggers
        for (const d of ieds) {
          if (d.defused) continue; const dp = game.nearest(d.pos).pos.distanceTo(d.pos);
          if (!d.warned && (dp < 28 || lead.pos.distanceTo(d.pos) < 40)) { d.warned = true; game.audio.say('a_ied', { priority: 2 }); game.after(2.2, () => game.audio.say('h_ied')); game.hud.toast('חפץ חשוד בצד הדרך! עצרו ונטרלו', 'warn'); }
          if (lead.pos.distanceTo(d.pos) < 6) { d.defused = true; d.model.visible = false; game.explode(d.pos.clone(), 7, 90, null, { vehicleDmg: 70 }); }
        }
        const blockedIED = ieds.some(d => !d.defused && d.t > lp && (d.t - lp) * 520 < 22);
        const amb = P.ambushes.some((a, i) => game.aliveEnemies('A' + i).some(e => !e.hidden) && lead.pos.distanceTo(a.center) < 75);
        for (const e of game.enemies) if (e.alive && !e.hidden && e.tag?.startsWith('A')) e.spotted = true;
        if (amb && !script._ambMsg) { script._ambMsg = true; game.hud.toast('השיירה עצרה — מארב ברכס! נטרלו את המחבלים', 'warn'); }
        if (!amb) script._ambMsg = false;
        if (blockedIED && !script._iedMsg) { script._iedMsg = true; game.hud.toast('השיירה ממתינה לנטרול המטען', 'warn'); }
        if (!blockedIED) script._iedMsg = false;
        const playerAhead = game.near(lead.pos, 55);
        const go = !blockedIED && !amb && playerAhead;
        const target = go ? 4.2 : 0;
        for (const v of game.vehicles) { v.speed += (target - v.speed) * Math.min(1, dt * 1.2); v.advance(v.speed * dt); }
        if (amb && Math.random() < dt * 0.5) game.audio.say('r_convhit', { priority: 1 });
        void hp;
      };
      return script;
    },
  },
  {
    id: 'm7', region: 'jas', code: 'גדר', title: 'הגנה על היישוב', place: 'גזרת בנימין · יישוב על רכס', time: 'ערב · 19:10', env: 'dusk', theme: 'community', seed: 505, briefing: 'b7', par: 480, band: '#1a1a1a', assets: 'settlement', ambience: 'night',
    desc: 'חוליית מחבלים מנסה לחדור ליישוב. התושבים רצים למרחבים המוגנים. החזיקו את הגדר בשלושה גלים עד שהתגבורת מגיעה.',
    setup(game, P) { return defendSettlement(game, P, 77); },
  },
  {
    id: 'm8', region: 'jas', code: 'מצוד', title: 'מצוד במדבר', place: 'מדבר יהודה · ואדי קלט והאמה העתיקה', time: 'צהריים · 13:40', env: 'desert', theme: 'wadi', seed: 606, briefing: 'b8', par: 720, band: '#1a1a1a', ambience: 'wadi',
    desc: 'החוליה שביצעה את הפיגוע ברחה לוואדי. עקבו אחריה, טהרו את המערות ותפסו את המפקד — חי.',
    setup(game, P) {
      for (const s of P.ambush) game.spawnEnemy(s, { tag: 'X', hiddenUntil: () => game.near(new V(s.x, s.y, s.z), 40) });
      P.caves.forEach((c, i) => { for (const p of c.inner.slice(0, i === 2 ? 2 : 3)) game.spawnEnemy({ x: p.x, y: p.y, z: p.z }, { tag: 'c' + i }); game.spawnEnemy({ x: c.entrance.x, y: c.entrance.y, z: c.entrance.z + 3 }, { tag: 'c' + i }); });
      const c2 = P.caves[2]; const sus = game.spawnSuspect(c2.pos.clone().add(new V(0, 0, -2.5)), [c2.entrance.clone().add(new V(0, 0, 25)), c2.entrance.clone().add(new V(0, 0, -25))]);
      const arrest = { pos: () => sus.pos, r: 2.2, label: 'אזיקת המפקד', time: 1.3, cond: () => sus.surrendered && !sus.arrested && sus.alive, onDone: () => { sus.arrested = true; game.removeInteract(arrest); game.audio.say('r_arrest', { priority: 2 }); } };
      game.addInteract(arrest);
      let ti = 0; game.persist('ti', () => ti, v => { ti = v; });
      return { objectives: [
        { text: 'עקבו אחר עקבות החוליה', marker: () => P.track[Math.min(ti, P.track.length - 1)], check: () => { const t = P.track[ti]; if (t && game.near(t, 10)) ti++; return ti >= 3; }, progress: () => `נקודה ${Math.min(ti + 1, 3)}/3` },
        killObj(game, 'טהרו את המערה הראשונה', 'c0', () => P.caves[0].entrance, { onStart: () => game.audio.say('h_cave') }),
        { text: 'המשיכו במעקב', marker: () => P.track[Math.min(ti, P.track.length - 1)], check: () => { const t = P.track[ti]; if (t && game.near(t, 10)) ti++; return ti >= 5; } },
        killObj(game, 'טהרו את המערה השנייה', 'c1', () => P.caves[1].entrance),
        { text: 'עצרו את מפקד החוליה — חי', marker: () => sus.pos, check: () => sus.arrested, onStart: () => game.audio.say('h_cave') },
        { text: 'הגיעו לנקודת החילוץ עם העצור', marker: () => P.exfil, check: () => game.near(P.exfil, 14) && sus.pos.distanceTo(P.exfil) < 20, onStart: () => game.audio.say('r_exfil', { priority: 2 }) },
      ] };
    },
  },
  {
    id: 'm9', region: 'jas', code: 'סמטה', title: 'טיהור מחנה הפליטים', place: "ג'נין · מחנה הפליטים, מערב העיר", time: 'שחר · 05:50', env: 'dawn', theme: 'camp', seed: 707, briefing: 'b9', par: 780, band: '#1a1a1a', ambience: 'calm',
    desc: 'במחנה הפליטים בג׳נין הוטמנו מטענים מתחת לצירי הגישה, ומחסן אמצעי לחימה מוסתר בבית בלב המחנה. נטרלו את המטענים, השמידו את המחסן וצאו. הסמטאות צפופות ומלאות באזרחים — זהירות באש.',
    setup(game, P) {
      apc(game, P.apc.clone(), 0);
      const ieds = P.ieds.map((p, i) => ({ pos: p, i, model: iedModel(game, p), defused: false, warned: false }));
      P.iedSpots.forEach((spots, i) => { for (const s of spots) game.spawnEnemy(s, { tag: 'A', hiddenUntil: () => game.near(ieds[i].pos, 55) }); });
      game.spawnCivilians(game.level.civSpots, 16, { scarfChance: 0.55 });
      for (const d of ieds) { const it = { pos: () => d.pos, r: 2.6, label: 'נטרול מטען', time: 3.2, cond: () => !d.defused && game.objIdx >= 1, onDone: () => { d.defused = true; d.model.visible = false; game.removeInteract(it); game.audio.say('r_ied', { priority: 2 }); } }; game.addInteract(it); }
      const door = game.level.addDoor(P.cache.doors[0], '#4a4a44');
      const op = { pos: () => door.pos, r: 2.2, label: 'פריצת הדלת', time: 1.0, onDone: () => { game.level.openDoor(door); game.removeInteract(op); } }; game.addInteract(op);
      let planted = false, blown = false;
      const charge = { pos: () => P.cacheSpot, r: 2.6, label: 'הנחת מטען על המחסן', time: 3.5, cond: () => game.objIdx === 2 && !planted, onDone: () => { planted = true; cell(); game.removeInteract(charge); game.audio.say('h_charge'); game.after(1.5, () => game.audio.say('r_charge', { priority: 2 })); } };
      game.addInteract(charge);
      keepIeds(game, ieds); game.persist('cache', () => [planted, cellUp, blown], v => { [planted, cellUp, blown] = v; });
      game.job('cache', () => { blown = true; game.explode(P.cacheSpot.clone().add(new V(0, 1, 0)), 9, 220, null, { only: 'enemy' }); game.hud.toast('המחסן הושמד', 'ok'); });
      let cellUp = false; const cell = () => { cellUp = true; for (const s of P.cacheSpots) { const e = game.spawnEnemy(s, { tag: 'C' }); e.alert(game.player.pos); } };
      const left = () => ieds.filter(d => !d.defused);
      const script = { objectives: [
        reachObj(game, 'היכנסו למחנה בציר המזרחי', P.entrance, 9, { onStart: () => game.audio.say('h_move') }),
        { text: 'נטרלו את המטענים בצירי הגישה', marker: () => { const n = left().sort((a, b) => a.pos.distanceTo(game.player.pos) - b.pos.distanceTo(game.player.pos))[0]; return n ? n.pos : null; }, check: () => left().length === 0, progress: () => `נותרו: ${left().length}/3` },
        { text: 'הניחו מטען במחסן אמצעי הלחימה', marker: () => P.cacheFront, check: () => planted, onStart: () => game.audio.say('r_next', { priority: 2 }) },
        killObj(game, 'התרחקו ונטרלו את החוליה שמגינה על המחסן', 'C', () => null, { check: () => cellUp && game.aliveEnemies('C').length === 0, onStart: () => { game.later(12, 'cache'); } }),
        { text: 'חזרו לרכב החילוץ בכניסה למחנה', marker: () => P.apc, check: () => blown && game.near(P.apc, 12), onStart: () => game.audio.say('r_exfil', { priority: 2 }) },
      ] };
      script.update = () => {
        for (const d of ieds) { if (d.defused || d.warned) continue; if (game.near(d.pos, 26)) { d.warned = true; game.hud.toast('חשד למטען מתחת לציר! נטרלו לפני שממשיכים', 'warn'); game.audio.say('h_ied'); } }
      };
      return script;
    },
  },
  // ======================= המשך הקמפיין =======================
  {
    id: 'm10', region: 'gaza', code: 'ברזל', title: 'השתלטות על מעוז דרומי', place: 'חאן יונס · שכונה דרומית, סמוך למעוז מפונה', time: 'יום 4 · 09:15', env: 'morning', theme: 'gaza', seed: 103, briefing: 'b10', par: 480, band: '#2f8a3a',
    desc: 'חוליית מחבלים התבססה מחדש בשכונה הדרומית. נטרלו שלוש עמדות שהתחפרו, והיזהרו מתגבורת שתגיע מכיוון מחנה הפליטים הסמוך.',
    setup(game, P) {
      for (const [tag, k] of [['A', 'posASpots'], ['B', 'posBSpots'], ['C', 'posCSpots']]) for (const s of P[k]) game.spawnEnemy(s, { tag });
      const r0 = new RNG(13); for (let i = 0; i < 4; i++) { const s = r0.pick(P.roofSpots.filter(x => x.z > -60 && x.z < 60 && Math.abs(x.x) < 50)); if (s) game.spawnEnemy({ ...s, roof: true }, { tag: 'X' }); }
      game.spawnCivilians(game.level.civSpots, 10);
      apc(game, P.apc.clone(), 0);
      let reinforced = false; game.persist('reinforced', () => reinforced, v => { reinforced = v; });
      const reinforce = () => { if (reinforced || !P.campSpots || !P.campSpots.length) return; reinforced = true; const r = new RNG(29); game.hud.toast('מחבלים נוספים מתקרבים מכיוון המחנה!', 'warn'); for (let i = 0; i < 3; i++) { const s = r.pick(P.campSpots); if (!s) continue; const e = game.spawnEnemy({ x: s.x, z: s.z }, { tag: 'R' }); e.alert(P.market); } };
      return { objectives: [
        killObj(game, "נטרלו את עמדה א'", 'A', () => P.posA, { onDone: () => game.audio.say('r_pos', { priority: 2 }) }),
        killObj(game, "נטרלו את עמדה ב'", 'B', () => P.posB, { onDone: () => game.audio.say('r_pos', { priority: 2 }) }),
        killObj(game, "נטרלו את עמדה ג'", 'C', () => P.posC, { onDone: () => { reinforce(); game.audio.say('r_next', { priority: 2 }); } }),
        reachObj(game, 'התקדמו לצומת השוק', P.market, 10),
      ] };
    },
  },
  {
    id: 'm11', region: 'jas', code: 'ינשוף', title: 'מעצר מבוקש בכפר הררי', place: 'גזרת שומרון · כפר הררי אחר, ממזרח לציר ההררי', time: 'לילה · 03:10', env: 'night', theme: 'village', seed: 203, briefing: 'b11', par: 560, nvg: true, night: true, band: '#1a1a1a', ambience: 'night',
    desc: 'מבוקש נוסף, מפעיל חוליה, מסתתר בבית בקצה כפר אחר. הערב השומרים מוגברים — התקדמו בשקט ואל תתנו להם להתרעם.',
    setup(game, P) {
      for (const s of P.guards) game.spawnEnemy(s, { tag: 'G', patrol: s.patrol });
      game.spawnCivilians(game.level.civSpots, 5, { scarfChance: 0.6 });
      const T = P.target; const room = T.interior[1] || T.interior[0];
      const sus = game.spawnSuspect(room.clone().add(new V(0.5, 0, 1)), [new V(T.x + 14, 0, T.z + 16), new V(T.x - 14, 0, T.z + 18), new V(T.x + 4, 0, T.z - 20)].map(p => { p.y = game.world.h(p.x, p.z); return p; }));
      const door = game.level.addDoor(P.targetDoor, '#3f4a55');
      const open = { pos: () => door.pos, r: 2.2, label: 'פתיחה שקטה של הדלת', time: 1.0, onDone: () => { game.level.openDoor(door, false); game.removeInteract(open); } };
      game.addInteract(open);
      const arrest = { pos: () => sus.pos, r: 2.2, label: 'אזיקת המבוקש', time: 1.3, cond: () => sus.surrendered && !sus.arrested && sus.alive, onDone: () => { sus.arrested = true; game.removeInteract(arrest); game.audio.say('r_arrest', { priority: 2 }); } };
      game.addInteract(arrest);
      if (!game.resuming) game.after(4.5, () => game.audio.say('h_night'));
      return { objectives: [
        reachObj(game, 'התקדמו בשקט לבית המבוקש', P.targetFront, 12, { sub: 'טיפ: כריעה + משתיק = שקט' }),
        { text: 'עצרו את המבוקש — חי', marker: () => sus.pos, check: () => sus.arrested },
        { text: 'חזרו לרכבים עם העצור', marker: () => P.exfil, check: () => game.near(P.exfil, 12) && sus.pos.distanceTo(P.exfil) < 16 },
      ] };
    },
  },
  {
    id: 'm12', region: 'jas', code: 'ציר דרומי', title: 'אבטחת שיירה בציר הדרומי', place: 'כביש 60 · גזרת חברון, מחסום ומגדל שמירה', time: 'אחה״צ · 15:40', env: 'noon', theme: 'mountain', seed: 405, briefing: 'b12', par: 740, band: '#1a1a1a', ambience: 'calm',
    desc: 'שיירה נוספת זקוקה לאבטחה בציר ההררי הדרומי. אתרו מטענים בצד הדרך והדפו מארבים מהרכסים לפני שהשיירה מגיעה למחסום.',
    setup(game, P) {
      const road = P.road; const k0 = 1;
      const lead = new Vehicle(game, 'jeep', road, k0 + 1), bus = new Vehicle(game, 'bus', road, k0), truck = new Vehicle(game, 'truck', road, 0);
      lead.advance(26); bus.advance(12); truck.advance(0);
      game.vehicles.push(lead, bus, truck);
      const ieds = P.ieds.map(d => ({ ...d, model: iedModel(game, d.pos), defused: false, warned: false }));
      for (const d of ieds) { const it = { pos: () => d.pos, r: 2.6, label: 'נטרול מטען', time: 3.2, cond: () => !d.defused, onDone: () => { d.defused = true; d.model.visible = false; game.removeInteract(it); game.audio.say('r_ied', { priority: 2 }); } }; game.addInteract(it); }
      for (const [ai, a] of P.ambushes.entries()) for (const s of a.spots) game.spawnEnemy(s, { tag: 'A' + ai, rpg: s.rpg, stationary: true, hiddenUntil: () => game.near(a.center, 48) || lead.pos.distanceTo(a.center) < 45 });
      let started = false;
      keepIeds(game, ieds); game.persist('started', () => started, v => { started = v; });
      game.job('convoy', () => { started = true; game.audio.say('r_convoy', { priority: 2 }); });
      game.convoyHP = () => Math.round(Math.min(...game.vehicles.map(v => v.hp)));
      const script = { objectives: [
        { text: 'לוו את השיירה לנקודת הבידוק', marker: () => { const n = ieds.find(d => !d.defused && d.t > lead.progress() - 0.01); return n ? n.pos : P.checkpoint; },
          onStart: () => { game.later(3.0, 'convoy'); },
          check: () => lead.progress() > 0.955,
          progress: () => `שלמות השיירה ${game.convoyHP()}% · מטענים: ${ieds.filter(d => !d.defused).length}`,
          fail: () => game.convoyHP() <= 0 ? 'השיירה הושמדה.' : null },
      ] };
      script.update = (dt) => {
        if (!started) return;
        const lp = lead.progress();
        for (const d of ieds) {
          if (d.defused) continue; const dp = game.nearest(d.pos).pos.distanceTo(d.pos);
          if (!d.warned && (dp < 28 || lead.pos.distanceTo(d.pos) < 40)) { d.warned = true; game.audio.say('a_ied', { priority: 2 }); game.after(2.2, () => game.audio.say('h_ied')); game.hud.toast('חפץ חשוד בצד הדרך! עצרו ונטרלו', 'warn'); }
          if (lead.pos.distanceTo(d.pos) < 6) { d.defused = true; d.model.visible = false; game.explode(d.pos.clone(), 7, 90, null, { vehicleDmg: 70 }); }
        }
        const blockedIED = ieds.some(d => !d.defused && d.t > lp && (d.t - lp) * 520 < 22);
        const amb = P.ambushes.some((a, i) => game.aliveEnemies('A' + i).some(e => !e.hidden) && lead.pos.distanceTo(a.center) < 75);
        for (const e of game.enemies) if (e.alive && !e.hidden && e.tag?.startsWith('A')) e.spotted = true;
        if (amb && !script._ambMsg) { script._ambMsg = true; game.hud.toast('השיירה עצרה — מארב ברכס! נטרלו את המחבלים', 'warn'); }
        if (!amb) script._ambMsg = false;
        if (blockedIED && !script._iedMsg) { script._iedMsg = true; game.hud.toast('השיירה ממתינה לנטרול המטען', 'warn'); }
        if (!blockedIED) script._iedMsg = false;
        const playerAhead = game.near(lead.pos, 55);
        const go = !blockedIED && !amb && playerAhead;
        const target = go ? 4.2 : 0;
        for (const v of game.vehicles) { v.speed += (target - v.speed) * Math.min(1, dt * 1.2); v.advance(v.speed * dt); }
        if (amb && Math.random() < dt * 0.5) game.audio.say('r_convhit', { priority: 1 });
      };
      return script;
    },
  },
  {
    id: 'm13', region: 'jas', code: 'עקבות', title: 'מצוד אחר חוליה נמלטת', place: 'מדבר יהודה · ואדי נוסף, מצפון לואדי קלט', time: 'בוקר מוקדם · 06:20', env: 'desert', theme: 'wadi', seed: 607, briefing: 'b13', par: 740, band: '#1a1a1a', ambience: 'wadi',
    desc: 'חוליה אחרת שביצעה פיגוע באזור נמלטה לוואדי סמוך. עקבו אחריה, טהרו את המערות ותפסו את מפקדה — חי.',
    setup(game, P) {
      for (const s of P.ambush) game.spawnEnemy(s, { tag: 'X', hiddenUntil: () => game.near(new V(s.x, s.y, s.z), 40) });
      P.caves.forEach((c, i) => { for (const p of c.inner.slice(0, i === 2 ? 2 : 3)) game.spawnEnemy({ x: p.x, y: p.y, z: p.z }, { tag: 'c' + i }); game.spawnEnemy({ x: c.entrance.x, y: c.entrance.y, z: c.entrance.z + 3 }, { tag: 'c' + i }); });
      const c2 = P.caves[2]; const sus = game.spawnSuspect(c2.pos.clone().add(new V(0, 0, -2.5)), [c2.entrance.clone().add(new V(0, 0, 25)), c2.entrance.clone().add(new V(0, 0, -25))]);
      const arrest = { pos: () => sus.pos, r: 2.2, label: 'אזיקת המפקד', time: 1.3, cond: () => sus.surrendered && !sus.arrested && sus.alive, onDone: () => { sus.arrested = true; game.removeInteract(arrest); game.audio.say('r_arrest', { priority: 2 }); } };
      game.addInteract(arrest);
      let ti = 0; game.persist('ti', () => ti, v => { ti = v; });
      return { objectives: [
        { text: 'עקבו אחר עקבות החוליה', marker: () => P.track[Math.min(ti, P.track.length - 1)], check: () => { const t = P.track[ti]; if (t && game.near(t, 10)) ti++; return ti >= 3; }, progress: () => `נקודה ${Math.min(ti + 1, 3)}/3` },
        killObj(game, 'טהרו את המערה הראשונה', 'c0', () => P.caves[0].entrance, { onStart: () => game.audio.say('h_cave') }),
        { text: 'המשיכו במעקב', marker: () => P.track[Math.min(ti, P.track.length - 1)], check: () => { const t = P.track[ti]; if (t && game.near(t, 10)) ti++; return ti >= 5; } },
        killObj(game, 'טהרו את המערה השנייה', 'c1', () => P.caves[1].entrance),
        { text: 'עצרו את מפקד החוליה — חי', marker: () => sus.pos, check: () => sus.arrested, onStart: () => game.audio.say('h_cave') },
        { text: 'הגיעו לנקודת החילוץ עם העצור', marker: () => P.exfil, check: () => game.near(P.exfil, 14) && sus.pos.distanceTo(P.exfil) < 20, onStart: () => game.audio.say('r_exfil', { priority: 2 }) },
      ] };
    },
  },
  {
    id: 'm14', region: 'jas', code: 'סוחר', title: 'מעבדת מטענים בעיר עתיקה אחרת', place: 'חברון · מערב הקסבה, סמטאות השוק', time: 'יום · 11:05', env: 'noon', theme: 'oldtown', seed: 304, briefing: 'b14', par: 560, band: '#1a1a1a', ambience: 'calm',
    desc: 'מודיעין איתר מעבדת מטענים נוספת, בעיר עתיקה אחרת. שני חדרי ייצור בסמטאות. הניחו מטען בכל אחד וצאו לפני שהם מתארגנים.',
    setup(game, P) {
      for (const s of P.enemySpots) game.spawnEnemy(s, { tag: s.lab ? 'L' : 'X' });
      game.spawnCivilians(game.level.civSpots, 14, { scarfChance: 0.5 });
      const planted = [false, false];
      game.persist('planted', () => planted, v => { planted[0] = v[0]; planted[1] = v[1]; });
      game.job('labs', () => { for (const l of P.labs) game.explode(l.center.clone().add(new V(0, 1, 0)), 8, 200, null); });
      P.labs.forEach((lab, i) => {
        const d = game.level.addDoor(lab.door, '#5a4632');
        const op = { pos: () => d.pos, r: 2.2, label: 'פתיחת הדלת', time: 0.8, onDone: () => { game.level.openDoor(d); game.removeInteract(op); } }; game.addInteract(op);
        const spot = lab.rooms[lab.rooms.length - 1];
        for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.8, 10), new THREE.MeshStandardMaterial({ color: k % 2 ? 0x2a4a7a : 0x7a2a2a, roughness: 0.5 })); b.position.set(spot.x - 1.5 + k * 0.6, spot.y + 0.4, spot.z - 2); game.level.extra.add(b); }
        const it = { pos: () => spot, r: 2.5, label: `הנחת מטען במעבדה ${i + 1}`, time: 3.5, cond: () => game.objIdx === i, onDone: () => { planted[i] = true; game.removeInteract(it); game.audio.say('h_charge'); game.after(1.5, () => game.audio.say('r_charge', { priority: 2 })); } };
        game.addInteract(it);
      });
      const reinforce = () => { const r = new RNG(56); for (let i = 0; i < 7; i++) { const e = game.spawnEnemy({ x: r.range(-80, 80), z: r.range(20, 85) }, { tag: 'R' }); e.alert(game.player.pos); } };
      return { objectives: [
        { text: 'הניחו מטען במעבדה הראשונה', marker: () => P.labs[0].center, check: () => planted[0], onDone: () => game.audio.say('r_next', { priority: 2 }) },
        { text: 'הניחו מטען במעבדה השנייה', marker: () => P.labs[1].center, check: () => planted[1], onDone: () => { reinforce(); game.later(30, 'labs'); game.audio.say('r_exfil', { priority: 2 }); } },
        reachObj(game, 'צאו מהעיר העתיקה בשער המזרחי', P.exfil, 10, { sub: 'המטענים יופעלו בעוד 30 שניות' }),
      ] };
    },
  },
  {
    id: 'm15', region: 'jas', code: 'רכס', title: 'הגנה על יישוב נוסף', place: 'גזרת חברון · יישוב על רכס דרומי', time: 'ערב · 20:40', env: 'dusk', theme: 'community', seed: 506, briefing: 'b15', par: 480, band: '#1a1a1a', assets: 'settlement', ambience: 'night',
    desc: 'חוליית מחבלים נוספת מנסה לחדור ליישוב אחר על הרכס. התושבים רצים למרחבים המוגנים. החזיקו את הגדר בשלושה גלים עד שהתגבורת מגיעה.',
    setup(game, P) { return defendSettlement(game, P, 78); },
  },
  // ======================= הרחבה =======================
  {
    id: 'm16', region: 'jas', code: 'רכב קישור', title: 'פריצה מטורפת בציר ההרים', place: 'כביש 60 · גזרת שומרון, מסלול הרים תלול', time: 'צהריים · 12:50', env: 'noon', theme: 'mountain', seed: 408, briefing: 'b16', par: 600, band: '#1a1a1a', ambience: 'calm',
    desc: 'רכב קישור משוריין עולה בציר ההרים בשומרון עד למחסום. ליוו אותו ברגל: אתרו ונטרלו מטענים בצד הדרך, והדפו מארבים מהרכסים לפני שחוליית תגבור חוסמת את הדרך.',
    setup(game, P) {
      const road = P.road; const hum = new Vehicle(game, 'hummer', road, 1);
      game.vehicles.push(hum);
      const ieds = P.ieds.map(d => ({ ...d, model: iedModel(game, d.pos), defused: false, warned: false }));
      for (const d of ieds) { const it = { pos: () => d.pos, r: 2.6, label: 'נטרול מטען', time: 3.0, cond: () => !d.defused, onDone: () => { d.defused = true; d.model.visible = false; game.removeInteract(it); game.audio.say('r_ied', { priority: 2 }); } }; game.addInteract(it); }
      for (const [ai, a] of P.ambushes.entries()) for (const s of a.spots) game.spawnEnemy(s, { tag: 'A' + ai, rpg: s.rpg, stationary: true, hiddenUntil: () => game.near(a.center, 48) || hum.pos.distanceTo(a.center) < 45 });
      let started = false; const r = new RNG(409); let finaleDone = false;
      keepIeds(game, ieds); game.persist('started', () => [started, finaleDone], v => { [started, finaleDone] = v; });
      game.job('convoy', () => { started = true; game.audio.say('r_convoy', { priority: 2 }); });
      game.convoyHP = () => Math.round(Math.max(0, hum.hp));
      const script = { objectives: [
        { text: 'ליוו את רכב הקישור עד המחסום', marker: () => { const n = ieds.find(d => !d.defused && d.t > hum.progress() - 0.01); return n ? n.pos : P.checkpoint; },
          onStart: () => { game.later(3.0, 'convoy'); },
          check: () => hum.progress() > 0.955,
          progress: () => `שלמות רכב הקישור ${game.convoyHP()}% · מטענים: ${ieds.filter(d => !d.defused).length}`,
          fail: () => hum.hp <= 0 ? 'רכב הקישור הושמד.' : null },
      ] };
      script.update = (dt) => {
        if (!started) return;
        const lp = hum.progress();
        for (const d of ieds) {
          if (d.defused) continue; const dp = game.nearest(d.pos).pos.distanceTo(d.pos);
          if (!d.warned && (dp < 28 || hum.pos.distanceTo(d.pos) < 40)) { d.warned = true; game.audio.say('a_ied', { priority: 2 }); game.after(2.2, () => game.audio.say('h_ied')); game.hud.toast('מטען על הציר — עצרו ונטרלו', 'warn'); }
          if (hum.pos.distanceTo(d.pos) < 6) { d.defused = true; d.model.visible = false; game.explode(d.pos.clone(), 7, 90, null, { vehicleDmg: 70 }); }
        }
        const blockedIED = ieds.some(d => !d.defused && d.t > lp && (d.t - lp) * 480 < 22);
        const amb = P.ambushes.some((a, i) => game.aliveEnemies('A' + i).some(e => !e.hidden) && hum.pos.distanceTo(a.center) < 80);
        for (const e of game.enemies) if (e.alive && !e.hidden && e.tag?.startsWith('A')) e.spotted = true;
        if (amb && !script._ambMsg) { script._ambMsg = true; game.hud.toast('רכב הקישור עצר — מארב ברכס! נטרלו את המחבלים', 'warn'); }
        if (!amb) script._ambMsg = false;
        if (blockedIED && !script._iedMsg) { script._iedMsg = true; game.hud.toast('רכב הקישור ממתין לנטרול המטען', 'warn'); }
        if (!blockedIED) script._iedMsg = false;
        const playerAhead = game.near(hum.pos, 55);
        const go = !blockedIED && !amb && playerAhead;
        const target = go ? 4.6 : 0;
        hum.speed += (target - hum.speed) * Math.min(1, dt * 1.2); hum.advance(hum.speed * dt);
        if (!finaleDone && lp > 0.82) {
          finaleDone = true; const c = P.checkpoint;
          for (let i = 0; i < 5; i++) { const x = c.x + r.range(-20, 20), z = c.z - r.range(10, 30); const y = game.world.h(x, z); game.spawnEnemy({ x, y, z }, { tag: 'FIN', rpg: i === 0, mode: 'infiltrate', goal: c.clone() }); }
          game.audio.say('r_reinf', { priority: 2 }); game.hud.toast('חוליית תגבור זורמת לכיוון המחסום!', 'warn');
        }
        if (amb && Math.random() < dt * 0.5) game.audio.say('r_convhit', { priority: 1 });
      };
      return script;
    },
  },
  {
    id: 'm17', region: 'jas', code: 'עין בשמיים', title: 'רחפן מעל הבית — המבוקש הבכיר', place: 'גזרת שומרון · כפר מבודד בראש הרכס', time: 'לפנות בוקר · 04:20', env: 'night', theme: 'village', seed: 204, briefing: 'b17', par: 600, nvg: true, night: true, band: '#1a1a1a', ambience: 'night',
    desc: 'המבוקש הבכיר ביותר שעדיין פעיל מסתתר בבית בקצה הכפר, מוקף במאבטחים אישיים. אתה בעצמך מפעיל ומטיס רחפן סיור מעל הבית לפני שתתקדמו, ואז עוצרים אותו חי.',
    setup(game, P) {
      for (const s of P.guards) game.spawnEnemy(s, { tag: 'G', patrol: s.patrol });
      game.spawnCivilians(game.level.civSpots, 4, { scarfChance: 0.6 });
      const T = P.target; const room = T.interior[1] || T.interior[0];
      const sus = game.spawnSuspect(room.clone().add(new V(0.5, 0, 1)), [new V(T.x + 14, 0, T.z + 16), new V(T.x - 14, 0, T.z + 18), new V(T.x + 4, 0, T.z - 20)].map(p => { p.y = game.world.h(p.x, p.z); return p; }));
      // the most senior wanted man in the whole campaign — personal bodyguards beyond the usual patrol
      const bg = [{ x: T.x - 15, z: T.z - 3 }, { x: T.x + 14, z: T.z + 4 }, { x: T.x - 2, z: T.z - 13 }];
      for (const b of bg) { const y = game.world.h(b.x, b.z); game.spawnEnemy({ x: b.x, y, z: b.z }, { tag: 'BG', hp: 130 }); }
      const door = game.level.addDoor(P.targetDoor, '#3f4a55');
      const open = { pos: () => door.pos, r: 2.2, label: 'פתיחה שקטה של הדלת', time: 1.0, onDone: () => { game.level.openDoor(door, false); game.removeInteract(open); } };
      game.addInteract(open);
      const arrest = { pos: () => sus.pos, r: 2.2, label: 'אזיקת המבוקש הבכיר', time: 1.6, cond: () => sus.surrendered && !sus.arrested && sus.alive, onDone: () => { sus.arrested = true; game.removeInteract(arrest); game.audio.say('r_arrest', { priority: 2 }); } };
      game.addInteract(arrest);
      if (!game.resuming) game.after(4.5, () => game.audio.say('h_night'));
      // the player personally launches and pilots the recon drone — from a point along the approach
      // route close enough to the target house for the drone's flight leash (~75m) to actually reach
      // it, not from the squad's far-off starting point (which can be 200m+ from the target)
      const rd = game.level.road; // the village level keeps its road on the level itself (not on poi like the mountain level)
      let launchIdx = rd.length - 1;
      for (let i = rd.length - 1; i >= 0; i--) { const [rx, rz] = rd[i]; if (Math.hypot(rx - T.x, rz - T.z) >= 50) { launchIdx = i; break; } }
      const [lrx, lrz] = rd[launchIdx]; const launchPos = new V(lrx, game.world.h(lrx, lrz), lrz);
      game.addInteract({ pos: () => launchPos, r: 5, label: 'הפעלת הרחפן', time: 0.9, cond: () => game.mode === 'foot', hostOnly: true, onDone: () => game.launchDrone({ at: launchPos }) });
      if (!game.resuming) game.after(1.8, () => game.hud.toast('התקדמו לאורך הציר, ושם החזיקו F כדי להפעיל את הרחפן ולטוס מעל הבית', 'warn'));
      let loiterT = 0, scouted = false, reinforced = false; const needLoiter = 5;
      game.persist('drone', () => [loiterT, scouted, reinforced], v => { [loiterT, scouted, reinforced] = v; });
      game.job('rein', () => { if (sus.arrested) return; const r = new RNG(204); for (let i = 0; i < 4; i++) { const px = T.x + r.range(-26, 26), pz = T.z + r.range(-26, 26); const py = game.world.h(px, pz); game.spawnEnemy({ x: px, y: py, z: pz }, { tag: 'REIN', mode: 'infiltrate', goal: new V(T.x, 0, T.z) }); } game.hud.toast('תגבור מזדרז למקום!', 'fail'); game.audio.say('r_reinf', { priority: 2 }); });
      const script = { objectives: [
        { text: 'טוסו עם הרחפן מעל בית המבוקש וסיירו באוויר',
          // on foot the waypoint leads to the drone launch spot (not the house, which is out of drone range from the start);
          // once airborne it switches to the house itself
          marker: () => game.mode === 'drone' ? new V(T.x, 0, T.z) : launchPos,
          check: () => loiterT >= needLoiter,
          progress: () => game.mode === 'drone' ? `${Math.min(needLoiter, Math.ceil(loiterT))}/${needLoiter} שניות מעל היעד` : `קודם כול: להגיע לנקודת השיגור (${Math.round(Math.hypot(game.player.pos.x - launchPos.x, game.player.pos.z - launchPos.z))} מ׳) ולהחזיק ✋` },
        reachObj(game, 'התקדמו בשקט לבית המבוקש', P.targetFront, 12, { sub: 'טיפ: כריעה + משתיק = שקט',
          onStart: () => { if (reinforced) return; reinforced = true; game.later(45, 'rein'); } }),
        { text: 'עצרו את המבוקש הבכיר — חי', marker: () => sus.pos, check: () => sus.arrested },
        { text: 'חזרו לרכבים עם העצור', marker: () => P.exfil, check: () => game.near(P.exfil, 12) && sus.pos.distanceTo(P.exfil) < 16 },
      ] };
      script.update = (dt) => {
        if (game.mode === 'drone' && game.drone) {
          const dd = Math.hypot(game.drone.pos.x - T.x, game.drone.pos.z - T.z);
          if (dd < 16) {
            loiterT = Math.min(needLoiter, loiterT + dt);
            if (!scouted && loiterT >= needLoiter) { scouted = true; game.hud.toast(`זוהו ${bg.length + 1} מאבטחים אישיים סביב הבית`, 'warn'); }
          }
        }
      };
      return script;
    },
  },
];

export const REGIONS = { gaza: 'רצועת עזה', north: 'גבול הצפון', jas: 'יהודה ושומרון' };
