// Multi-storey houses you can really use: rooms on every floor, a staircase up to the roof, glass windows, balconies,
// locked doors and (tall buildings) a working lift. Includes the path-finding that lets the AI climb the stairs too.
import * as THREE from 'three';
import { addPane, furnishRect } from './interiors.js';
import * as TX from './textures.js';
import { clamp } from './util.js';

const V = THREE.Vector3;
export const FH = 3.2;                      // storey height
const WT = 0.25, IT = 0.15;                 // outer / inner wall thickness
const ST = 2.5, RUN = 0.3, SL = 3.65;       // stairwell: inner width, tread depth, total length (two flights of 8 + landing)
const HALL = 1.3, COR = 1.7;                // half width of the entrance hall, depth of the corridor in front of the stairs
const LIFT = 2.2;                           // inner size of the lift shaft
const RES = 0.4;                            // floor navigation grid
const FACE_YAW = { s: Math.PI, n: 0, e: Math.PI / 2, w: -Math.PI / 2 };

// ================================================= building =================================================
// o: { id, x, z, w, d, floors, face, wall, style, plans:[...], lift, doors:{'1:FL':'metal'|'wood'}, gates:[1], frontDoor, y, ladder, sign }
// w = width of the front, d = depth. Plan per floor: 'apt' (hall + rooms), 'split' (one more room), 'open' (one big front room)
export function buildTower(L, o) {
  const W = L.world, r = L.rng; const { x, z, w, d, floors } = o; const face = o.face || 's';
  const horiz = face === 's' || face === 'n'; const ex = horiz ? w : d, ez = horiz ? d : w;
  const X0 = x - ex / 2, X1 = x + ex / 2, Z0 = z - ez / 2, Z1 = z + ez / 2;
  const P = (u, v) => (face === 's' ? [x + u, Z0 + v] : face === 'n' ? [x - u, Z1 - v] : face === 'e' ? [X1 - v, z + u] : [X0 + v, z - u]);
  const UV = (px, pz) => (face === 's' ? [px - x, pz - Z0] : face === 'n' ? [x - px, Z1 - pz] : face === 'e' ? [pz - z, X1 - px] : [z - pz, px - X0]);
  let y = L.groundY(x, z, ex, ez, o.y ?? W.h(x, z)) + 0.08;
  const S0 = d - WT - SL, C0 = S0 - COR; const roofY = y + floors * FH;
  const T = { id: o.id || 't' + (L.towers?.list.length || 0), x, z, w, d, y, floors, face, P, UV, S0, C0, roofY, X0, X1, Z0, Z1, rooms: [], doors: {}, inYaw: FACE_YAW[face] + Math.PI, outYaw: FACE_YAW[face], lift: null, level: L, style: o.style || 'arabHome' };
  T.pt = (u, v, yy = y) => { const [px, pz] = P(u, v); return new V(px, yy, pz); };
  T.fy = k => y + k * FH;
  const wallMat = o.wall || 'stone|#ddd2bb|23', inMat = o.inner || 'plaster|#d9cfbb|2';
  // world-aligned box from two local corners
  const B = (u0, v0, u1, v1, y0, y1, mat, opt = {}) => { const [ax, az] = P(u0, v0), [bx, bz] = P(u1, v1); const wx = Math.abs(ax - bx), wz = Math.abs(az - bz); if (wx < 0.01 || wz < 0.01 || y1 - y0 < 0.01) return null; return W.box((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2, wx, y1 - y0, wz, mat, { uv: 2, ...opt }); };
  const deco = (u0, v0, u1, v1, y0, y1, mat, far) => B(u0, v0, u1, v1, y0, y1, mat, { collide: false, shadow: false, detail: far ? '' : 'near' });
  // wall along u (at v=c) or along v (at u=c) with openings {c, w, y0, y1, glass}
  const wall = (alongU, c, a, b, y0, h, t, mat, ops = [], props = { wall: true, building: true }) => {
    const seg = (s, e, ya, yb) => { if (e - s < 0.02 || yb - ya < 0.02) return; if (alongU) B(s, c - t / 2, e, c + t / 2, y0 + ya, y0 + yb, mat, { props }); else B(c - t / 2, s, c + t / 2, e, y0 + ya, y0 + yb, mat, { props }); };
    let cur = a; for (const q of ops.slice().sort((m, n) => m.c - n.c)) {
      const s = q.c - q.w / 2, e = q.c + q.w / 2; seg(cur, s, 0, h); seg(s, e, 0, q.y0 || 0); seg(s, e, q.y1, h); cur = e;
      const dd = (u0, u1, k0, k1, ya, yb, m) => (alongU ? deco(u0, c + k0, u1, c + k1, y0 + ya, y0 + yb, m) : deco(c + k0, u0, c + k1, u1, y0 + ya, y0 + yb, m));
      if (q.glass) {
        const [ax, az] = alongU ? P(s, c - 0.02) : P(c - 0.02, s), [bx, bz] = alongU ? P(e, c + 0.02) : P(c + 0.02, e);
        addPane(L, Math.min(ax, bx), y0 + q.y0 + 0.04, Math.min(az, bz), Math.max(ax, bx), y0 + q.y1, Math.max(az, bz));
        dd(s - 0.07, e + 0.07, -t / 2 - 0.05, t / 2 + 0.05, q.y0 - 0.03, q.y0 + 0.04, 'concrete|#9d978b|5');
        dd(s, e, -0.05, 0.05, q.y1 - 0.06, q.y1, 'wood'); dd(q.c - 0.025, q.c + 0.025, -0.05, 0.05, q.y0, q.y1, 'wood');
        dd(s, s + 0.05, -0.05, 0.05, q.y0, q.y1, 'wood'); dd(e - 0.05, e, -0.05, 0.05, q.y0, q.y1, 'wood');
      } else if (q.frame !== false) { dd(s - 0.09, s, -t / 2 - 0.04, t / 2 + 0.04, 0, q.y1 + 0.09, 'wood'); dd(e, e + 0.09, -t / 2 - 0.04, t / 2 + 0.04, 0, q.y1 + 0.09, 'wood'); dd(s, e, -t / 2 - 0.04, t / 2 + 0.04, q.y1, q.y1 + 0.09, 'wood'); }
    }
    seg(cur, b, 0, h);
  };
  const windows = (a, b, skip) => { const len = b - a; if (len < 1.7) return []; const n = Math.max(1, Math.floor(len / 2.5)); const out = []; for (let i = 0; i < n; i++) { const c = a + (i + 0.5) * len / n; if (!skip || !skip(c)) out.push({ c, w: 1.1, y0: 0.95, y1: 2.2, glass: true }); } return out; };
  const U0 = -w / 2, U1 = w / 2, hs = ST / 2;
  const liftU0 = hs + IT, liftU1 = liftU0 + LIFT; const lift = !!o.lift && U1 - WT - liftU1 > -0.05;
  const brU0 = lift ? liftU1 + IT : hs + IT; const hasBR = U1 - WT - brU0 > 1.7, hasBL = -hs - IT - (U0 + WT) > 1.7;
  // foundations and entrance steps
  let lo = y; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) lo = Math.min(lo, W.h(X0 + ex * i / 6, Z0 + ez * j / 6));
  B(U0 - 0.1, -0.1, U1 + 0.1, d + 0.1, lo - 0.8, y - 0.2, 'concrete|#9d978b|5', { props: { floor: true } });
  { const q = T.pt(0, -0.6); const drop = y - Math.min(W.h(q.x, q.z), W.h(...P(0, -1.4))); const n = Math.max(0, Math.ceil(drop / 0.28) - 1);
    for (let i = 0; i < n; i++) B(-1.1, -0.36 * (i + 1), 1.1, -0.36 * i, Math.min(lo, y) - 0.6, y - (i + 1) * drop / (n + 1), 'concrete|#9d978b|5', { props: { floor: true } });
    T.steps = n; }
  // ---------- floors ----------
  const tile = o.tile || 'stone|#c9b9a0|21';
  const slabAt = (yy, top) => {
    // plastered ceiling below, tiles (or the roof screed) on top
    const m = top ? 'concrete|#a8a294|3' : tile, one = (a, b, c, e) => { const q = B(a, b, c, e, yy - 0.2, yy - 0.015, o.ceil || 'plaster|#e6e0d2|5', { props: { floor: true } }); if (q) q.maxY = yy; B(a, b, c, e, yy - 0.015, yy, m, { collide: false, shadow: false }); };
    one(U0, 0, U1, S0); one(U0, S0, -hs, d);
    if (lift && !top) { one(hs, S0 + LIFT, liftU1, d); one(liftU1, S0, U1, d); one(hs, S0, liftU0, S0 + LIFT); }
    else one(hs, S0, U1, d);
    one(-hs, d - WT, hs, d);
  };
  B(U0, 0, U1, d, y - 0.2, y, tile, { props: { floor: true } });
  for (let k = 1; k <= floors; k++) slabAt(T.fy(k), k === floors);
  for (let k = 0; k < floors; k++) {
    const fy = T.fy(k), H = FH - 0.2; const plan = o.plans?.[k] || 'apt'; const open = plan === 'open';
    const style = o.styles?.[k] || T.style;
    const zones = { FL: [U0 + WT, WT, open ? 0 : -HALL - IT / 2, C0], FR: [open ? 0 : HALL + IT / 2, WT, U1 - WT, C0] };
    if (hasBL) zones.BL = [U0 + WT, S0 + IT / 2, -hs - IT, d - WT]; if (hasBR) zones.BR = [brU0, S0 + IT / 2, U1 - WT, d - WT];
    // outer walls
    const bal = k > 0 && o.balcony !== false && !open;
    const front = [...windows(zones.FL[0], open ? -0.9 : zones.FL[2]), ...windows(open ? 0.9 : zones.FR[0], zones.FR[2])];
    front.push(k === 0 ? { c: 0, w: 1.4, y0: 0, y1: 2.35 } : bal ? { c: 0, w: 1.1, y0: 0, y1: 2.3 } : { c: 0, w: 1.4, y0: 0.95, y1: 2.2, glass: true });
    const sideW = [...windows(WT, C0), ...windows(S0, d - WT)];
    wall(true, WT / 2, U0, U1, fy, H, WT, wallMat, front);
    wall(true, d - WT / 2, U0, U1, fy, H, WT, wallMat, [...(hasBL ? windows(zones.BL[0], zones.BL[2]) : []), ...(hasBR ? windows(zones.BR[0], zones.BR[2]) : []), { c: 0, w: 0.9, y0: 2.1, y1: 2.8, glass: true }]);
    wall(false, U0 + WT / 2, WT, d - WT, fy, H, WT, wallMat, sideW); wall(false, U1 - WT / 2, WT, d - WT, fy, H, WT, wallMat, lift && !hasBR ? windows(WT, C0) : sideW);
    // belt course between the storeys
    if (k > 0) { const m = 'concrete|#b9b2a3|5'; deco(U0 - 0.06, -0.06, U1 + 0.06, 0.02, fy - 0.24, fy + 0.02, m, 1); deco(U0 - 0.06, d - 0.02, U1 + 0.06, d + 0.06, fy - 0.24, fy + 0.02, m, 1); deco(U0 - 0.06, 0, U0 + 0.02, d, fy - 0.24, fy + 0.02, m, 1); deco(U1 - 0.02, 0, U1 + 0.06, d, fy - 0.24, fy + 0.02, m, 1); }
    if (bal) { B(-1.6, -1.25, 1.6, 0, fy - 0.18, fy, 'concrete|#a8a294|5', { props: { floor: true } }); for (const [a, b, c, e] of [[-1.6, -1.25, 1.6, -1.17], [-1.6, -1.25, -1.52, 0], [1.52, -1.25, 1.6, 0]]) B(a, b, c, e, fy, fy + 0.95, k % 2 ? 'metal|#4a4d4f|0.5' : wallMat, { props: { cover: true, thin: k % 2 === 1 } }); }
    // inner walls
    const dw = 1.05; const dv = clamp(C0 - 1.3, WT + 1, C0 - 0.7);
    const doorIn = {};
    if (!open) {
      wall(false, -HALL, WT, C0, fy, H, IT, inMat, [{ c: dv, w: dw, y0: 0, y1: 2.2 }]); wall(false, HALL, WT, C0, fy, H, IT, inMat, [{ c: dv, w: dw, y0: 0, y1: 2.2 }]);
      doorIn.FL = [-HALL, dv, false]; doorIn.FR = [HALL, dv, false];
      wall(true, C0, U0 + WT, -HALL, fy, H, IT, inMat); wall(true, C0, HALL, U1 - WT, fy, H, IT, inMat);
    } else { wall(true, C0, U0 + WT, -1.7, fy, H, IT, inMat); wall(true, C0, 1.7, U1 - WT, fy, H, IT, inMat); }
    if (plan === 'split') {           // the front-left flat gets an inner room
      const mv = (WT + C0) / 2 - 0.35; wall(true, mv, U0 + WT, -HALL, fy, H, IT, inMat, [{ c: U0 + WT + 1.1, w: dw, y0: 0, y1: 2.2 }]);
      zones.FX = [zones.FL[0], WT, zones.FL[2], mv - IT / 2]; zones.FL = [zones.FL[0], mv + IT / 2, zones.FL[2], C0]; doorIn.FX = [U0 + WT + 1.1, mv, true];
    }
    for (const s of [-1, 1]) wall(false, s * (hs + IT / 2), S0, d - WT, fy, H, IT, inMat);
    if (hasBL) { const c = (zones.BL[0] + zones.BL[2]) / 2; wall(true, S0, U0 + WT, -hs, fy, H, IT, inMat, [{ c, w: dw, y0: 0, y1: 2.2 }]); doorIn.BL = [c, S0, true]; }
    else wall(true, S0, U0 + WT, -hs, fy, H, IT, inMat);
    { const ops = []; if (lift) ops.push({ c: (liftU0 + liftU1) / 2, w: 1.3, y0: 0, y1: 2.2 }); if (hasBR) { const c = (zones.BR[0] + zones.BR[2]) / 2; ops.push({ c, w: Math.min(dw, zones.BR[2] - zones.BR[0] - 0.5), y0: 0, y1: 2.2 }); doorIn.BR = [c, S0, true]; }
      wall(true, S0, hs, U1 - WT, fy, H, IT, inMat, ops); }
    if (lift) { wall(false, liftU1 + IT / 2, S0, d - WT, fy, H, IT, inMat); wall(true, S0 + LIFT + IT / 2, liftU0, liftU1, fy, FH, IT, 'concrete|#8d877c|5'); }
    // stairs up from this floor
    const step = 'concrete|#aaa497|5';
    for (let i = 0; i < 8; i++) {
      B(-hs, S0 + i * RUN, -0.06, S0 + (i + 1) * RUN + 0.03, fy + 0.2 * i - 0.05, fy + 0.2 * (i + 1), step, { props: { floor: true } });
      B(0.06, S0 + 2.4 - (i + 1) * RUN - 0.03, hs, S0 + 2.4 - i * RUN, fy + 1.6 + 0.2 * i - 0.05, fy + 1.6 + 0.2 * (i + 1), step, { props: { floor: true } });
    }
    B(-hs, S0 + 2.4, hs, d - WT, fy + 1.4, fy + 1.6, step, { props: { floor: true } });
    B(-0.06, S0 + 0.35, 0.06, S0 + 2.42, fy, fy + FH, inMat, { props: { wall: true } });
    if (k === 0) B(0.06, S0 + 0.04, hs, S0 + 0.16, fy, fy + 2.9, inMat, { props: { wall: true } });
    // rooms: interiors (camera, light), furniture
    for (const [n, q] of Object.entries(zones)) {
      const [ax, az] = P(q[0], q[1]), [bx, bz] = P(q[2], q[3]); const rect = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
      const room = { k, n, q, rect, fy }; T.rooms.push(room);
      const dr = doorIn[n]; const ways = []; if (dr) { const [px, pz] = P(dr[0], dr[1]); ways.push([px, pz, dw, dr[2] === horiz]); room.door = { u: dr[0], v: dr[1], x: px, z: pz, axis: dr[2] === horiz ? 'x' : 'z' }; }
      if (plan === 'split' && n === 'FL') { const [px, pz] = P(...doorIn.FX); ways.push([px, pz, dw, horiz]); }
      if (open) ways.push([...P(0, C0), 3.4, horiz], [...P(0, WT), 1.6, horiz]);
      if (o.furnish !== false && !(o.bare || []).includes(k)) { try { furnishRect(L, open && n === 'FR' ? (o.styles?.[k] || style) : style, rect, ways, fy, fy + H); } catch (e) { console.warn('[tower] furnish', e.message); } }
    }
    const [ax, az] = P(U0 + WT, WT), [bx, bz] = P(U1 - WT, d - WT);
    (L.interiors || (L.interiors = [])).push({ x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz), y0: fy, y1: fy + H, walk: true, tower: true });
    // ceiling lamps
    for (const [u, v] of [[0, C0 + COR / 2], [(zones.FL[0] + zones.FL[2]) / 2, (zones.FL[1] + zones.FL[3]) / 2], [(zones.FR[0] + zones.FR[2]) / 2, (zones.FR[1] + zones.FR[3]) / 2]]) deco(u - 0.25, v - 0.07, u + 0.25, v + 0.07, fy + H - 0.05, fy + H, 'color|#fff3d0|0.4');
  }
  // ---------- roof ----------
  const ph = 0.95, pm = wallMat;
  B(U0, 0, U1, 0.2, roofY, roofY + ph, pm, { props: { cover: true } }); B(U0, d - 0.2, U1, d, roofY, roofY + ph, pm, { props: { cover: true } }); B(U0, 0.2, U0 + 0.2, d - 0.2, roofY, roofY + ph, pm, { props: { cover: true } }); B(U1 - 0.2, 0.2, U1, d - 0.2, roofY, roofY + ph, pm, { props: { cover: true } });
  { const h = 2.5, a = -hs - IT, b = hs + IT;            // the little house over the stairs
    B(a, S0 - 0.05, a + IT, d - WT, roofY, roofY + h, pm, { props: { wall: true } }); B(b - IT, S0 - 0.05, b, d - WT, roofY, roofY + h, pm, { props: { wall: true } }); B(a, d - WT, b, d, roofY, roofY + h, pm, { props: { wall: true } });
    B(a, S0 - 0.05, -0.02, S0 + 0.1, roofY, roofY + h, pm, { props: { wall: true } }); B(-0.02, S0 - 0.05, b, S0 + 0.1, roofY + 2.15, roofY + h, pm, { props: { wall: true } });
    B(a - 0.1, S0 - 0.2, b + 0.1, d + 0.05, roofY + h, roofY + h + 0.15, 'concrete|#a8a294|3', {}); }
  if (lift) { B(liftU0 - 0.0, S0, liftU1 + IT, S0 + LIFT + IT, roofY, roofY + 1.5, 'concrete|#9d978b|5', {}); }
  { const [tx, tz] = P(U0 + 1.2, d - 1.2); L.waterTank(tx, roofY, tz); W.addBox(tx - 0.55, roofY, tz - 0.55, tx + 0.55, roofY + 1.1, tz + 0.55, { cover: true }); if (hasBL) { const [qx, qz] = P(U0 + 2.6, d - 1.2); L.waterTank(qx, roofY, qz); W.addBox(qx - 0.55, roofY, qz - 0.55, qx + 0.55, roofY + 1.1, qz + 0.55, { cover: true }); } const [sx, sz] = P(U1 - 1.6, C0 - 0.6); L.dish(sx, roofY, sz, r.next() * 6); }
  // air conditioners and a drainpipe: the outside of a lived-in block
  for (let k = 0; k < floors; k++) for (const s of [-1, 1]) if (r.chance(0.6)) { const v = r.range(1, C0 - 1), yy = T.fy(k) + 2.3; deco(s < 0 ? U0 - 0.35 : U1, v, s < 0 ? U0 : U1 + 0.35, v + 0.85, yy, yy + 0.55, 'color|#d6d4cc|0.6', 1); }
  deco(U1 - 0.35, -0.12, U1 - 0.22, -0.01, y, roofY, 'color|#8b8d8c|0.5|0.4', 1);
  if (o.sign) { const [px, pz] = P(0, -0.1); L.shopSign(px, y + 2.95, pz, 3.4, face, o.sign[0], o.sign[1]); }
  // an iron ladder up an outer wall (the way in through the roof)
  if (o.ladder) {
    const v = d + 0.12, u = o.ladder === true ? U0 + 4.2 : o.ladder; const [bx, bz] = P(u, v);
    for (const s of [-0.28, 0.28]) deco(u + s - 0.03, v - 0.03, u + s + 0.03, v + 0.03, lo - 0.2, roofY + 1.1, 'color|#5a5d5f|0.4|0.7', 1);
    for (let yy = lo + 0.3; yy < roofY + 1; yy += 0.32) deco(u - 0.28, v - 0.02, u + 0.28, v + 0.02, yy - 0.02, yy + 0.02, 'color|#5a5d5f|0.4|0.7', 1);
    const a = T.pt(u, d + 0.75); a.y = W.h(a.x, a.z); T.ladder = { bottom: a, top: T.pt(u, d - 0.8, roofY), wall: new V(bx, 0, bz), yaw: Math.atan2(-(T.pt(0, 1).x - T.pt(0, 0).x), -(T.pt(0, 1).z - T.pt(0, 0).z)) };
  }
  // ---------- doors ----------
  const addDoor = (key, u, v, alongU, fy, width, kind) => {
    const [px, pz] = P(u, v); const dd = L.addDoor({ pos: [px, pz], axis: alongU === horiz ? 'x' : 'z', fy, w: width }, kind === 'metal' ? '#4a5158' : kind === 'gate' ? '#6a6d70' : '#6b4a30'); dd.tower = T; dd.kind = kind; T.doors[key] = dd; return dd;
  };
  if (o.frontDoor) addDoor('front', 0, WT / 2, true, y, 1.4, o.frontDoor);
  for (const [key, kind] of Object.entries(o.doors || {})) { const [k, n] = key.split(':'); const rm = T.rooms.find(q => q.k === +k && q.n === n); if (rm?.door) addDoor(key, rm.door.u, rm.door.v, rm.door.axis === (horiz ? 'x' : 'z'), rm.fy, 1.05, kind); }
  for (const k of o.gates || []) addDoor('gate' + k, -hs / 2 - 0.03, S0 - 0.02, true, T.fy(k), hs - 0.06, 'gate');
  // ---------- places ----------
  T.room = (k, n) => T.rooms.find(q => q.k === k && q.n === n);
  T.spot = (k, n, fu = 0.5, fv = 0.5) => {            // a point on a floor: room (FL FR BL BR FX), hall, cor, roof; fu/fv = 0..1 inside it
    const zone = n === 'hall' ? [-HALL + 0.1, 0.6, HALL - 0.1, C0] : n === 'cor' ? [U0 + WT + 0.4, C0 + 0.2, U1 - WT - 0.4, S0 - 0.2] : n === 'roof' ? [U0 + 0.6, 0.6, U1 - 0.6, S0 - 0.5] : T.room(k, n)?.q || [-1, C0, 1, S0];
    return T.pt(zone[0] + (zone[2] - zone[0]) * fu, zone[1] + (zone[3] - zone[1]) * fv, n === 'roof' ? roofY : T.fy(k));
  };
  // the locked door that stands between the corridor and a point inside (so that a waypoint can lead to the door first)
  T.lockFor = p => { const [u, v] = UV(p.x, p.z), k = clamp(Math.floor((p.y - y + 0.9) / FH), 0, floors); const rm = T.rooms.find(q => q.k === k && u > q.q[0] - 0.1 && u < q.q[2] + 0.1 && v > q.q[1] - 0.1 && v < q.q[3] + 0.1); if (!rm) return null; for (const n of rm.n === 'FX' ? ['FX', 'FL'] : [rm.n]) { const dd = T.doors[`${k}:${n}`]; if (dd && !dd.open) return dd; } return null; };
  T.front = T.pt(0, -3.2); T.front.y = W.h(T.front.x, T.front.z);
  if (lift) T.lift = { u0: liftU0, u1: liftU1, v0: S0, v1: S0 + LIFT, door: (liftU0 + liftU1) / 2 };
  (L.towers || (L.towers = new Towers(L))).list.push(T);
  return T;
}

// ================================================= navigation =================================================
export class Towers {
  constructor(L) { this.L = L; this.list = []; }
  // called once everything stands: the street grid keeps out of the houses, every storey gets its own grid
  finish() {
    const W = this.L.world, B = W.bounds;
    for (const T of this.list) {
      for (let x = T.X0 - 0.3; x <= T.X1 + 0.3; x += 0.5) for (let z = T.Z0 - 0.3; z <= T.Z1 + 0.3; z += 0.5) { const k = W.navIdx(x, z); if (k >= 0) W.nav[k] = 1; }
      T.nu = Math.ceil(T.w / RES); T.nv = Math.ceil((T.d + 1.3) / RES); T.grid = []; for (let k = 0; k <= T.floors; k++) this.scan(T, k);
      // where the street begins in front of the door
      const o = T.pt(0, -1.3 - T.steps * 0.36); const q = W.nearestWalkable(o.x, o.z, 5) || [o.x, o.z]; T.out = q;
      if (T.lift) T.lift.obj = null;
    }
    void B;
  }
  scan(T, k) {
    const W = this.L.world, fy = T.fy(k), g = new Uint8Array(T.nu * T.nv); const roof = k === T.floors; const rad = 0.26;
    for (let j = 0; j < T.nv; j++) for (let i = 0; i < T.nu; i++) {
      const u = -T.w / 2 + (i + 0.5) * RES, v = -1.3 + (j + 0.5) * RES; let bad = false;
      if (Math.abs(u) < ST / 2 + 0.1 && v > T.S0 + 0.05) bad = true;                            // the staircase is walked on its own waypoints
      if (T.lift && u > T.lift.u0 - 0.1 && u < T.lift.u1 + 0.1 && v > T.S0 - 0.1 && v < T.lift.v1 + 0.2) bad = true;
      if (!bad) {
        const [x, z] = T.P(u, v);
        if (W.support(x, z, fy + 0.4, 0.1) < fy - 0.35) bad = true;
        else for (const b of W.query(x - rad, z - rad, x + rad, z + rad)) if (b.maxY > fy + 0.5 && b.minY < fy + 1.7 && x + rad > b.minX && x - rad < b.maxX && z + rad > b.minZ && z - rad < b.maxZ) { bad = true; break; }
      }
      if (bad) g[j * T.nu + i] = 1;
    }
    T.grid[k] = g; void roof;
  }
  refresh(pos) { for (const T of this.list) { if (!T.grid) continue; const [u, v] = T.UV(pos.x, pos.z); if (Math.abs(u) < T.w / 2 + 1 && v > -2 && v < T.d + 1) this.scan(T, clamp(Math.round((pos.y - T.y) / FH), 0, T.floors)); } }
  // which house / storey is this point in (null = outdoors)
  at(p) {
    for (const T of this.list) {
      if (p.x < T.X0 - 1.4 || p.x > T.X1 + 1.4 || p.z < T.Z0 - 1.4 || p.z > T.Z1 + 1.4 || p.y < T.y - 1.2 || p.y > T.roofY + 3) continue;
      const [u, v] = T.UV(p.x, p.z); if (Math.abs(u) > T.w / 2 + 0.02 || v > T.d + 0.02 || v < (p.y > T.y + 2 ? -1.35 : 0)) continue;
      const stairs = Math.abs(u) < ST / 2 + 0.05 && v > T.S0 + 0.12;
      return { T, u, v, k: clamp(Math.floor((p.y - T.y + 0.9) / FH), 0, T.floors), stairs, ks: clamp(Math.floor((p.y - T.y - 0.1) / FH), 0, T.floors - 1) };
    }
    return null;
  }
  link(T, k) { const y = T.fy(k), s = T.S0; return [[-0.62, s - 0.5, y], [-0.62, s + 0.12, y + 0.2], [-0.62, s + 2.95, y + 1.6], [0.62, s + 2.95, y + 1.6], [0.62, s + 0.15, y + FH], [0.62, s - 0.5, y + FH]]; }
  // way across one storey (local coordinates), null when a door is locked
  across(T, k, u0, v0, u1, v1) {
    const g = T.grid[k]; if (!g) return null; const nu = T.nu, nv = T.nv;
    const cell = (u, v) => { let i = Math.floor((u + T.w / 2) / RES), j = Math.floor((v + 1.3) / RES); i = clamp(i, 0, nu - 1); j = clamp(j, 0, nv - 1); if (!g[j * nu + i]) return j * nu + i; let best = -1, bd = 1e9; for (let dj = -6; dj <= 6; dj++) for (let di = -6; di <= 6; di++) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nu || b >= nv || g[b * nu + a]) continue; const d = di * di + dj * dj; if (d < bd) { bd = d; best = b * nu + a; } } return best; };
    const s = cell(u0, v0), e = cell(u1, v1); if (s < 0 || e < 0) return null;
    const mid = c => [-T.w / 2 + (c % nu + 0.5) * RES, -1.3 + (((c / nu) | 0) + 0.5) * RES];
    if (s === e) return [mid(e)];
    const from = new Int32Array(nu * nv).fill(-1), dist = new Float32Array(nu * nv).fill(1e9); dist[s] = 0; const open = [s]; const ei = e % nu, ej = (e / nu) | 0; const h = c => Math.hypot(c % nu - ei, ((c / nu) | 0) - ej);
    let found = false; const done = new Uint8Array(nu * nv);
    while (open.length) {
      let bi = 0; for (let q = 1; q < open.length; q++) if (dist[open[q]] + h(open[q]) < dist[open[bi]] + h(open[bi])) bi = q; const c = open[bi]; open[bi] = open[open.length - 1]; open.pop(); if (done[c]) continue; done[c] = 1;
      if (c === e) { found = true; break; } const i = c % nu, j = (c / nu) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nu || b >= nv) continue; const n = b * nu + a; if (g[n] || done[n]) continue; if (di && dj && (g[j * nu + a] || g[b * nu + i])) continue; const nd = dist[c] + (di && dj ? 1.414 : 1); if (nd < dist[n]) { dist[n] = nd; from[n] = c; open.push(n); } }
    }
    if (!found) return null; const cells = []; for (let c = e; c !== -1; c = from[c]) cells.push(c); cells.reverse();
    const clear = (a, b) => { const [ua, va] = mid(a), [ub, vb] = mid(b); const n = Math.ceil(Math.hypot(ub - ua, vb - va) / 0.15); for (let q = 1; q < n; q++) { const u = ua + (ub - ua) * q / n, v = va + (vb - va) * q / n; if (g[Math.floor((v + 1.3) / RES) * nu + Math.floor((u + T.w / 2) / RES)]) return false; } return true; };
    const out = []; let a = 0; while (a < cells.length - 1) { let f = a + 1; for (let q = cells.length - 1; q > a + 1; q--) if (clear(cells[a], cells[q])) { f = q; break; } out.push(mid(cells[f])); a = f; }
    return out;
  }
  // full route between two points anywhere: rooms, stairs, the street. returns [[x, z, y, tight]] or null
  route(from, to) {
    const A = this.at(from), Z = this.at(to); const out = []; const W = this.L.world;
    const push = (T, pts, y) => { for (const q of pts) { const [x, z] = T.P(q[0], q[1]); out.push([x, z, q[2] ?? y, 1]); } };
    const go = (T, k, u0, v0, u1, v1) => { const p = this.across(T, k, u0, v0, u1, v1); if (!p) return false; push(T, p, T.fy(k)); return true; };
    // climb or descend inside T from cur (region) to storey kt; returns the local point reached, or null
    const travel = (R, kt) => {
      const T = R.T; let k = R.k, u = R.u, v = R.v;
      if (R.stairs) {
        const l = this.link(T, R.ks); const up = kt > R.ks; const landing = v > T.S0 + 2.45, laneA = !landing && u < 0;
        const seq = up ? (landing ? l.slice(3) : laneA ? l.slice(2) : l.slice(4)) : (landing ? l.slice(0, 3).reverse() : laneA ? l.slice(0, 2).reverse() : l.slice(0, 4).reverse());
        push(T, seq); k = up ? R.ks + 1 : R.ks; [u, v] = seq[seq.length - 1];
      }
      while (k !== kt) {
        const up = kt > k; const l = up ? this.link(T, k) : this.link(T, k - 1).reverse(); if (!go(T, k, u, v, l[0][0], l[0][1])) return null;
        const gate = up && T.doors['gate' + k]; if (gate && !gate.open) return null;
        push(T, l); k += up ? 1 : -1; [u, v] = l[l.length - 1];
      }
      return { u, v, k };
    };
    if (A && Z && A.T === Z.T) {
      if (Z.stairs) { const q = travel(A, A.k === Z.k ? Z.k : Z.k); if (!q) return out.length ? out : null; go(A.T, q.k, q.u, q.v, Z.u < 0 ? -0.62 : 0.62, A.T.S0 - 0.5); return out; }
      const q = travel(A, Z.k); if (!q) return out.length ? out : null; if (!go(A.T, q.k, q.u, q.v, Z.u, Z.v)) return out.length ? out : null; return out;
    }
    let sx = from.x, sz = from.z;
    if (A) { const T = A.T; if (T.doors.front && !T.doors.front.open) return null; const q = travel(A, 0); if (!q || !go(T, 0, q.u, q.v, 0, 0.9)) return out.length ? out : null; push(T, [[0, 0.5], [0, -0.7 - T.steps * 0.2]], T.y); out.push([T.out[0], T.out[1], null, 0]); [sx, sz] = T.out; }
    let ex = to.x, ez = to.z; if (Z) [ex, ez] = Z.T.out;
    const st = W.findPath(sx, sz, ex, ez) || [[ex, ez]]; for (const p of st) out.push([p[0], p[1], null, 0]);
    if (Z) { const T = Z.T; if (T.doors.front && !T.doors.front.open) return out; push(T, [[0, -0.7 - T.steps * 0.2], [0, 0.9]], T.y); const q = travel({ T, k: 0, u: 0, v: 0.9, stairs: false }, Z.k); if (q) go(T, q.k, q.u, q.v, Z.stairs ? 0 : Z.u, Z.stairs ? T.S0 - 0.6 : Z.v); }
    return out;
  }
  // a free spot on the same storey, preferably one that sees the target
  pick(a, tgt) {
    const R = this.at(a.pos); if (!R || R.stairs) return null; const { T, k } = R; const g = T.grid[k]; let best = null, bs = -1e9; const W = this.L.world;
    for (let q = 0; q < 14; q++) {
      const u = R.u + (Math.random() - 0.5) * 11, v = R.v + (Math.random() - 0.5) * 11; const i = Math.floor((u + T.w / 2) / RES), j = Math.floor((v + 1.3) / RES); if (i < 0 || j < 0 || i >= T.nu || j >= T.nv || g[j * T.nu + i]) continue;
      const [x, z] = T.P(u, v), y = T.fy(k); const sees = tgt && W.los(x, y + 1.5, z, tgt.pos.x, tgt.pos.y + 1.2, tgt.pos.z); const s = (sees ? 3 : 0) - Math.hypot(u - R.u, v - R.v) * 0.25 + Math.random(); if (s > bs) { bs = s; best = [x, z]; }
    }
    return best;
  }
}

// one step of AI movement when a house with floors is involved. undefined = plain street, use the normal grid
export function towerNav(a, gx, gz, gy, speed, dt, arriveR) {
  const TW = a.game.level.towers; if (!TW || !TW.list.length) return undefined;
  const goal = _g.set(gx, gy ?? a.pos.y, gz); const A = TW.at(a.pos), Z = TW.at(goal); if (!A && !Z) { a.tpath = null; return undefined; }
  a.tpT = (a.tpT || 0) - dt; const moved = !a.tgoal || a.tgoal.distanceTo(goal) > 1.6;
  if (!a.tpath || a.tpT <= 0 && (moved || !a.tpath.length)) { a.tgoal = (a.tgoal || new V()).copy(goal); a.tpT = 0.7 + Math.random() * 0.5; a.tpath = TW.route(a.pos, goal) || []; a.tstuck = 0; }
  let wp = a.tpath[0];
  while (wp && Math.hypot(wp[0] - a.pos.x, wp[1] - a.pos.z) < (a.tpath.length === 1 ? Math.max(0.4, arriveR) : wp[3] ? 0.42 : 0.9) && (wp[2] === null || Math.abs(wp[2] - a.pos.y) < 1.1)) { a.tpath.shift(); wp = a.tpath[0]; a.tstuck = 0; }
  if (!wp) { a.desiredVel(0, 0, dt); return true; }
  const dx = wp[0] - a.pos.x, dz = wp[1] - a.pos.z, L = Math.hypot(dx, dz) || 1; const s = Math.min(speed, wp[3] ? 3.6 : speed);
  a.desiredVel(dx / L * s, dz / L * s, dt, 14);
  // squeezed against a door post or a piece of furniture: step over to the next waypoint
  const last = a.tlast || (a.tlast = a.pos.clone()); if (last.distanceTo(a.pos) > 0.35) { last.copy(a.pos); a.tstuck = 0; } else a.tstuck = (a.tstuck || 0) + dt;
  if (a.tstuck > 1.6 && wp[3] && L < 4) { a.pos.set(wp[0], wp[2] ?? a.pos.y, wp[1]); a.st.vel.set(0, 0, 0); a.tstuck = 0; }
  else if (a.tstuck > 2.5) { a.tpath = null; a.tstuck = 0; }
  return false;
}
const _g = new V();

// ================================================= lift =================================================
export class Lift {
  // stops: storeys it serves. Everything about it is one small state, so that it can be saved and sent to the other players.
  constructor(game, T, opts = {}) {
    this.G = game; this.T = T; this.lab = opts.label || 'מעלית'; this.top = opts.top ?? T.floors - 1; this.y = T.y; this.k = 0; this.to = 0; this.phase = 'open'; this.t = 0; this.open = 1; this.jamAt = null; this.speed = opts.speed || 1.9;
    const L = T.lift; const mat = (c, r = 0.35, m = 0.7) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); const g = this.g = new THREE.Group(); game.level.extra.add(g);
    const [ax, az] = T.P(L.u0 + 0.04, L.v0 + 0.02), [bx, bz] = T.P(L.u1 - 0.04, L.v1 - 0.04); this.x0 = Math.min(ax, bx); this.x1 = Math.max(ax, bx); this.z0 = Math.min(az, bz); this.z1 = Math.max(az, bz);
    const cx = (this.x0 + this.x1) / 2, cz = (this.z0 + this.z1) / 2, wx = this.x1 - this.x0, wz = this.z1 - this.z0; g.position.set(cx, this.y, cz);
    const add = (w, h, d, x, y, z, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); q.receiveShadow = true; g.add(q); return q; };
    const steel = mat(0xb9bdc0), dark = mat(0x3a3d40, 0.5, 0.4); add(wx, 0.1, wz, 0, -0.05, 0, mat(0x55524c, 0.8, 0.1)); add(wx, 0.08, wz, 0, 2.45, 0, steel);
    const out = T.pt(0, -1).sub(T.pt(0, 0)); const alongX = Math.abs(out.z) > 0.5;       // out = towards the corridor
    if (alongX) { add(wx, 2.45, 0.05, 0, 1.22, -out.z * (wz / 2 - 0.03), steel); for (const s of [-1, 1]) add(0.05, 2.45, wz, s * (wx / 2 - 0.03), 1.22, 0, steel); add(wx * 0.7, 0.05, 0.05, 0, 1, -out.z * (wz / 2 - 0.1), dark); }
    else { add(0.05, 2.45, wz, -out.x * (wx / 2 - 0.03), 1.22, 0, steel); for (const s of [-1, 1]) add(wx, 2.45, 0.05, 0, 1.22, s * (wz / 2 - 0.03), steel); add(0.05, 0.05, wz * 0.7, -out.x * (wx / 2 - 0.1), 1, 0, dark); }
    this.lamp = add(wx * 0.6, 0.03, wz * 0.6, 0, 2.4, 0, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 1.6 }));
    this.light = new THREE.PointLight(0xfff0d8, 5, 5, 1.6); this.light.position.set(0, 2.1, 0); g.add(this.light);
    this.floor = { minX: this.x0, maxX: this.x1, minZ: this.z0, maxZ: this.z1, minY: this.y - 0.12, maxY: this.y, solid: true, floor: true, mk: 'metal' }; game.world.dyn.push(this.floor);
    // landing doors, two leaves per storey
    this.gates = []; const dm = new THREE.MeshStandardMaterial({ map: TX.metal('#8f9498', 43, 0.25).map, roughness: 0.4, metalness: 0.6 });
    for (let k = 0; k <= this.top; k++) {
      const leaves = [-1, 1].map(s => { const [px, pz] = T.P(L.door + s * 0.33, T.S0 + 0.02); const m = new THREE.Mesh(new THREE.BoxGeometry(alongX ? 0.66 : 0.05, 2.2, alongX ? 0.05 : 0.66), dm); m.position.set(px, T.fy(k) + 1.1, pz); game.level.extra.add(m); const [qx, qz] = T.P(L.door + s * 0.95, T.S0 + 0.02); return { m, a: [px, pz], b: [qx, qz] }; });
      const [p0x, p0z] = T.P(L.door - 0.66, T.S0 - 0.06), [p1x, p1z] = T.P(L.door + 0.66, T.S0 + 0.08);
      const box = game.world.addBox(Math.min(p0x, p1x), T.fy(k), Math.min(p0z, p1z), Math.max(p0x, p1x), T.fy(k) + 2.2, Math.max(p0z, p1z), { door: true, noNav: false, mk: 'metal' }); this.gates.push({ leaves, box, o: 0 });
    }
    game.persist('lift:' + T.id, () => [Math.round(this.y * 20) / 20, this.k, this.to, this.phase, Math.round(this.open * 10) / 10, this.jamAt], v => { const [y, k, to, ph, op, jam] = v; if (Math.abs(y - this.y) > 0.5 || ph !== this.phase) this.y = y; this.k = k; this.to = to; this.phase = ph; if (Math.abs(op - this.open) > 0.35) this.open = op; this.jamAt = jam; this.place(); });
    // buttons: one inside, one on every landing
    const inside = p => p.x > this.x0 && p.x < this.x1 && p.z > this.z0 && p.z < this.z1 && Math.abs(p.y - this.y) < 1.2; this.inside = inside;
    const mid = new V(cx, 0, cz); const here = () => mid.setY(this.y);
    game.addInteract({ pos: here, r: 1.5, label: `${this.lab}: לקומה ${this.top}`, time: 0.5, crouch: false, cond: () => this.phase === 'open' && this.k === 0 && inside(game.player.pos) || (this.phase === 'open' && this.k === 0 && !!game.net && !game.guest && game.humans().some(h => inside(h.pos))), onDone: () => this.call(this.top) });
    game.addInteract({ pos: here, r: 1.5, label: `${this.lab}: לקומת הקרקע`, time: 0.5, crouch: false, cond: () => this.phase === 'open' && this.k > 0 && game.humans().some(h => inside(h.pos)), onDone: () => this.call(0) });
    for (const k of [0, this.top]) { const p = T.pt(L.door - 0.95, T.S0 - 0.35, T.fy(k)); game.addInteract({ pos: () => p, r: 1.3, label: 'הזמנת מעלית', time: 0.4, crouch: false, cond: () => this.phase === 'open' && this.k !== k, onDone: () => this.call(k) }); }
    this.place();
  }
  call(k) { if (this.phase !== 'open' || k === this.k) return; this.to = k; this.phase = 'closing'; this.G.audio.play('beep', { vol: 0.5, pos: this.g.position }); }
  place() {
    this.g.position.y = this.y; this.floor.maxY = this.y; this.floor.minY = this.y - 0.12;
    this.gates.forEach((q, k) => { const at = Math.abs(this.T.fy(k) - this.y) < 0.62; const o = at ? this.open : 0; q.o = o; q.box.solid = o < 0.7; for (const l of q.leaves) l.m.position.set(l.a[0] + (l.b[0] - l.a[0]) * o, l.m.position.y, l.a[1] + (l.b[1] - l.a[1]) * o); });
  }
  update(dt) {
    const G = this.G, y0 = this.y; const goal = this.T.fy(this.to);
    if (this.phase === 'closing') { this.open = Math.max(0, this.open - dt * 1.2); if (this.open <= 0) { this.phase = 'move'; G.audio.play('mag', { vol: 0.5, rate: 0.5, pos: this.g.position }); } }
    else if (this.phase === 'move') {
      const stop = this.jamAt !== null && !G.guest ? this.jamAt : null; const dir = Math.sign(goal - this.y); const next = this.y + dir * Math.min(this.speed * dt, Math.abs(goal - this.y));
      if (stop !== null && (this.y - stop) * (next - stop) <= 0) { this.y = stop; this.phase = 'jam'; this.onJam?.(); }
      else { this.y = next; if (Math.abs(goal - this.y) < 0.005) { this.y = goal; this.k = this.to; this.phase = 'opening'; G.audio.play('beep', { vol: 0.6, rate: 1.3, pos: this.g.position }); } }
    } else if (this.phase === 'opening') { this.open = Math.min(1, this.open + dt * 1.2); if (this.open >= 1) this.phase = 'open'; }
    else if (this.phase === 'forced') this.open = Math.min(1, this.open + dt * 0.9);
    const jam = this.phase === 'jam' || this.phase === 'forced'; const f = jam ? (Math.sin(G.time * 23) > 0.2 ? 0.15 : 0.9) : 1; this.lamp.material.emissiveIntensity = 1.6 * f; this.light.intensity = 5 * f;
    this.place();
    // whoever stands in the cabin travels with it
    const dy = this.y - y0; if (dy) for (const a of G.actors) if (a.alive && a.pos.x > this.x0 - 0.1 && a.pos.x < this.x1 + 0.1 && a.pos.z > this.z0 - 0.1 && a.pos.z < this.z1 + 0.1 && a.pos.y > y0 - 0.3 && a.pos.y < y0 + 1.2) { a.pos.y += dy; if (a.st.vel.y < 0) a.st.vel.y = 0; }
  }
  // break out of a jammed cabin: it settles just under the storey above and the doors are levered open
  force(k) { this.y = this.T.fy(k) - 0.4; this.k = k; this.phase = 'forced'; this.G.shake(0.5); this.G.audio.play('bolt', { vol: 1, rate: 0.4, pos: this.g.position }); for (const a of this.G.actors) if (this.inside(a.pos) || (a.pos.x > this.x0 && a.pos.x < this.x1 && a.pos.z > this.z0 && a.pos.z < this.z1 && Math.abs(a.pos.y - this.y) < 2.6)) a.pos.y = this.y; this.place(); }
}

// ================================================= door interactions =================================================
// how: 'open' quiet, 'kick' fast and loud, 'charge' breaching charge (stuns whoever is behind it)
export function towerDoor(game, T, key, how, o = {}) {
  const d = T.doors[key]; if (!d) return null; const L = game.level; const st = { opened: false };
  const its = []; const drop = () => { for (const it of its) game.removeInteract(it); };
  const enemies = () => game.enemies.filter(e => e.alive && e.pos.distanceTo(d.pos) < 9 && Math.abs(e.pos.y - d.pos.y) < 2);
  const done = () => { st.opened = true; o.onOpen?.(); };
  const jobKey = `breach:${T.id}:${key}`;
  game.job(jobKey, () => { if (d.open) return; L.openDoor(d, true); game.explode(d.pos.clone().add(new V(0, 1, 0)), 3.2, 55, null, { only: 'enemy' }); for (const e of enemies()) e.stunT = 3; if (game.suspect && game.suspect.pos.distanceTo(d.pos) < 9 && Math.abs(game.suspect.pos.y - d.pos.y) < 2) game.suspect.stun(); done(); });
  const cond = () => !d.open && (!o.cond || o.cond()) && !st.set;
  if (how.includes('open')) its.push(game.addInteract({ pos: () => d.pos, r: 1.9, label: o.label || 'פתיחה שקטה של הדלת', time: 1.0, cond, onDone: () => { L.openDoor(d, false); drop(); done(); } }));
  if (how.includes('kick')) its.push(game.addInteract({ pos: () => d.pos, r: 1.9, label: o.label || 'בעיטה בדלת', time: 0.5, crouch: false, cond, onDone: () => { L.openDoor(d, false); drop(); game.audio.play('mag_out', { vol: 1, rate: 0.45, pos: d.pos }); game.shake(0.35); game.noise(d.pos, 22, game.player); for (const e of enemies()) e.reactT = Math.max(e.reactT || 0, 0.9); done(); } }));
  if (how.includes('charge')) its.push(game.addInteract({ pos: () => d.pos, r: 1.9, label: o.label || 'הנחת מטען פריצה', time: 1.4, cond, onDone: () => { st.set = true; drop(); game.hud.toast('מטען פריצה הונח — התרחקו מהדלת!', 'warn'); game.audio.say('h_charge'); game.later(2.4, jobKey); } }));
  return { d, st, get open() { return d.open; } };
}
