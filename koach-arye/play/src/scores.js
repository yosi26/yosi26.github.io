// Original soundtrack (made with Suno): one loopable track per mission mood.
// loop = [start, end] in seconds inside the file; the end of each file is cross-faded into its loop start, so the jump is seamless.
export const SCORES = {
  main:    { url: 'assets/music/ost-main.mp3',    loop: [51.823, 92.645] },    // title theme + urban assault missions
  stealth: { url: 'assets/music/ost-stealth.mp3', loop: [25.455, 78.789] },    // night arrests, hostage rescue, drone overwatch
  chase:   { url: 'assets/music/ost-chase.mp3',   loop: [42.574, 101.424] },   // convoys, desert manhunts, the road breakout
  defense: { url: 'assets/music/ost-defense.mp3', loop: [40.291, 106.791] },   // holding the settlement ridge
};
export const SCORE_OF = { m1: 'main', m2: 'main', m3: 'stealth', m4: 'stealth', m5: 'main', m6: 'chase', m7: 'defense', m8: 'chase', m9: 'main', m10: 'main', m11: 'stealth', m12: 'chase', m13: 'chase', m14: 'main', m15: 'defense', m16: 'chase', m17: 'stealth' };
export const scoreFor = (mission) => (mission && (mission.score || SCORE_OF[mission.id])) || 'main';
