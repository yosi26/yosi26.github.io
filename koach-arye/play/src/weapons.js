// Weapon & attachment definitions
export const WEAPONS = {
  x95:    { name: 'תבור X95', desc: 'רובה סער בולפאפ. מאוזן, מהיר ומדויק.', model: 'x95', dmg: 34, rpm: 850, mag: 30, reserve: 210, spread: 0.022, ads: 0.0025, recoil: 0.011, reload: 2.2, moveMul: 1.0, adsTime: 0.16, auto: true, sound: 'rifle', range: 450, slot: 'primary' },
  m4:     { name: 'M4A1', desc: 'קרבין קלאסי. טווח טוב ורתע נוח.', model: 'm4', dmg: 33, rpm: 790, mag: 30, reserve: 210, spread: 0.024, ads: 0.0022, recoil: 0.012, reload: 2.4, moveMul: 0.98, adsTime: 0.18, auto: true, sound: 'rifle', range: 480, slot: 'primary' },
  mtar:   { name: 'מיקרו תבור', desc: 'קומפקטי ומהיר לסריקת חדרים.', model: 'mtar', dmg: 30, rpm: 950, mag: 30, reserve: 210, spread: 0.02, ads: 0.0035, recoil: 0.01, reload: 2.0, moveMul: 1.06, adsTime: 0.13, auto: true, sound: 'rifle', range: 300, slot: 'primary' },
  negev:  { name: 'נגב 7', desc: 'מקלע קל. כוח אש מכריע, תנועה איטית.', model: 'negev', dmg: 41, rpm: 700, mag: 125, reserve: 250, spread: 0.035, ads: 0.006, recoil: 0.016, reload: 5.2, moveMul: 0.86, adsTime: 0.3, auto: true, sound: 'lmg', range: 600, slot: 'primary' },
  sniper: { name: 'M24 צלפים', desc: 'רובה צלפים עם טלסקופ x6. ירייה אחת, פגיעה אחת.', model: 'sniper', dmg: 150, rpm: 48, mag: 5, reserve: 35, spread: 0.06, ads: 0.0003, recoil: 0.06, reload: 3.3, moveMul: 0.92, adsTime: 0.34, auto: false, sound: 'sniper', range: 900, slot: 'primary' },
  pistol: { name: 'גלוק 17', desc: 'אקדח צד אמין.', model: 'pistol', dmg: 30, rpm: 420, mag: 17, reserve: 85, spread: 0.03, ads: 0.006, recoil: 0.03, reload: 1.5, moveMul: 1.08, adsTime: 0.12, auto: false, sound: 'pistol', range: 120, slot: 'secondary' },
  // --- expansion: assault rifles / carbines ---
  m16:    { name: 'M16A4', desc: 'קרבין אמריקאי ותיק ואמין. בולם רתע ברור.', model: 'm4', dmg: 32, rpm: 750, mag: 30, reserve: 210, spread: 0.023, ads: 0.0023, recoil: 0.012, reload: 2.5, moveMul: 0.97, adsTime: 0.19, auto: true, sound: 'rifle', range: 470, slot: 'primary' },
  galil:  { name: 'גליל ACE 23', desc: 'רובה סער ישראלי קלאסי. יציב באש רצופה.', model: 'ak', dmg: 32, rpm: 680, mag: 35, reserve: 245, spread: 0.025, ads: 0.0028, recoil: 0.013, reload: 2.6, moveMul: 0.96, adsTime: 0.19, auto: true, sound: 'rifle', range: 430, slot: 'primary' },
  ace21:  { name: 'גליל ACE 21 מקוצר', desc: 'גרסה מקוצרת לפעילות עירונית.', model: 'ak', dmg: 29, rpm: 750, mag: 30, reserve: 210, spread: 0.03, ads: 0.0032, recoil: 0.012, reload: 2.3, moveMul: 1.04, adsTime: 0.14, auto: true, sound: 'rifle', range: 300, slot: 'primary' },
  tar21:  { name: 'תבור TAR-21', desc: 'בולפאפ קומפקטי בעל קצב אש גבוה.', model: 'x95', dmg: 33, rpm: 870, mag: 30, reserve: 210, spread: 0.021, ads: 0.0024, recoil: 0.011, reload: 2.1, moveMul: 1.0, adsTime: 0.15, auto: true, sound: 'rifle', range: 440, slot: 'primary' },
  scar:   { name: 'FN SCAR-L', desc: 'רובה מודולרי בלגי. דיוק גבוה בקצב סביר.', model: 'm4', dmg: 35, rpm: 780, mag: 30, reserve: 210, spread: 0.022, ads: 0.0021, recoil: 0.0115, reload: 2.3, moveMul: 0.96, adsTime: 0.17, auto: true, sound: 'rifle', range: 500, slot: 'primary' },
  mk18:   { name: 'MK18 CQBR', desc: 'קנה קצר לפריצה ולחימה בטווח קצר.', model: 'm4', dmg: 31, rpm: 800, mag: 30, reserve: 210, spread: 0.026, ads: 0.0028, recoil: 0.011, reload: 2.2, moveMul: 1.03, adsTime: 0.13, auto: true, sound: 'rifle', range: 340, slot: 'primary' },
  // --- expansion: SMGs ---
  mp5:     { name: 'MP5', desc: 'תת-מק"ל גרמני קלאסי. שליטה מעולה בירי אוטומטי.', model: 'smg', dmg: 24, rpm: 900, mag: 30, reserve: 240, spread: 0.027, ads: 0.0026, recoil: 0.009, reload: 2.0, moveMul: 1.08, adsTime: 0.12, auto: true, sound: 'rifle', range: 220, slot: 'primary' },
  uzimini: { name: 'עוזי מיני', desc: 'קצר וקל, לפעולות סמוכות וסיורים.', model: 'smg', dmg: 22, rpm: 950, mag: 25, reserve: 225, spread: 0.034, ads: 0.0032, recoil: 0.009, reload: 1.8, moveMul: 1.1, adsTime: 0.1, auto: true, sound: 'rifle', range: 150, slot: 'primary' },
  uzi:     { name: 'עוזי', desc: 'תת-מק"ל ישראלי אגדי.', model: 'smg', dmg: 23, rpm: 600, mag: 32, reserve: 224, spread: 0.03, ads: 0.003, recoil: 0.01, reload: 2.0, moveMul: 1.07, adsTime: 0.12, auto: true, sound: 'rifle', range: 180, slot: 'primary' },
  // --- expansion: LMGs ---
  ng5:    { name: 'נגב 5', desc: 'מקלע קל בקליבר 5.56. ניוד יותר מהנגב 7.', model: 'negev', dmg: 35, rpm: 750, mag: 100, reserve: 300, spread: 0.03, ads: 0.005, recoil: 0.014, reload: 4.6, moveMul: 0.9, adsTime: 0.26, auto: true, sound: 'lmg', range: 550, slot: 'primary' },
  mag58:  { name: 'מאג MAG-58', desc: 'מקלע כבד 7.62. כוח אש מוחץ, איטי מאוד.', model: 'negev', dmg: 46, rpm: 650, mag: 150, reserve: 300, spread: 0.04, ads: 0.0075, recoil: 0.02, reload: 6.0, moveMul: 0.78, adsTime: 0.35, auto: true, sound: 'lmg', range: 650, slot: 'primary' },
  // --- expansion: DMRs / sniper rifles ---
  mk12:   { name: 'MK12 SPR', desc: 'רובה צליפה חצי-אוטומטי לטווחים בינוניים.', model: 'm4', dmg: 55, rpm: 500, mag: 20, reserve: 140, spread: 0.014, ads: 0.0015, recoil: 0.02, reload: 2.6, moveMul: 0.93, adsTime: 0.2, auto: false, sound: 'rifle', range: 650, slot: 'primary' },
  mk14:   { name: 'M14 EBR', desc: 'רובה צליפה חצי-אוטומטי עוצמתי בקליבר 7.62.', model: 'sniper', dmg: 65, rpm: 450, mag: 20, reserve: 120, spread: 0.016, ads: 0.0014, recoil: 0.025, reload: 2.7, moveMul: 0.9, adsTime: 0.22, auto: false, sound: 'sniper', range: 700, slot: 'primary' },
  m110:   { name: 'M110 SASS', desc: 'רובה צלפים חצי-אוטומטי מדויק.', model: 'sniper', dmg: 70, rpm: 400, mag: 20, reserve: 100, spread: 0.02, ads: 0.0012, recoil: 0.03, reload: 2.8, moveMul: 0.88, adsTime: 0.24, auto: false, sound: 'sniper', range: 750, slot: 'primary' },
  barrett: { name: 'M107 .50', desc: 'רובה צלפים כבד בקליבר .50. הרג חד-פעמי, איטי מאוד.', model: 'sniper', dmg: 220, rpm: 35, mag: 10, reserve: 30, spread: 0.05, ads: 0.0002, recoil: 0.09, reload: 4.0, moveMul: 0.72, adsTime: 0.4, auto: false, sound: 'sniper', range: 1100, slot: 'primary' },
  // --- expansion: shotguns ---
  rem870: { name: 'רמינגטון 870', desc: 'רובה פומפ. הרס מוחץ בטווח קצר.', model: 'shotgun', dmg: 95, rpm: 80, mag: 7, reserve: 49, spread: 0.09, ads: 0.01, recoil: 0.045, reload: 3.4, moveMul: 0.95, adsTime: 0.22, auto: false, sound: 'shotgun', range: 60, slot: 'primary' },
  saiga12: { name: 'סייגה-12', desc: 'רובה ציד אוטומטי. קצב אש גבוה לקרב צמוד.', model: 'shotgun', dmg: 80, rpm: 300, mag: 8, reserve: 56, spread: 0.08, ads: 0.009, recoil: 0.03, reload: 3.0, moveMul: 0.94, adsTime: 0.2, auto: true, sound: 'shotgun', range: 70, slot: 'primary' },
  // --- expansion: sidearms ---
  deagle: { name: 'דזרט איגל', desc: 'אקדח כבד וחזק, רתע ניכר.', model: 'revolver', dmg: 55, rpm: 280, mag: 7, reserve: 49, spread: 0.035, ads: 0.007, recoil: 0.05, reload: 2.0, moveMul: 1.05, adsTime: 0.14, auto: false, sound: 'pistol', range: 150, slot: 'secondary' },
  jericho: { name: 'ג\'ריקו 941', desc: 'אקדח צד ישראלי מדויק.', model: 'pistol', dmg: 32, rpm: 400, mag: 16, reserve: 80, spread: 0.028, ads: 0.0055, recoil: 0.028, reload: 1.5, moveMul: 1.08, adsTime: 0.12, auto: false, sound: 'pistol', range: 130, slot: 'secondary' },
  fn57:   { name: 'FN Five-seveN', desc: 'אקדח קל עם מחסנית גדולה.', model: 'pistol', dmg: 26, rpm: 450, mag: 20, reserve: 100, spread: 0.026, ads: 0.005, recoil: 0.02, reload: 1.4, moveMul: 1.1, adsTime: 0.1, auto: false, sound: 'pistol', range: 120, slot: 'secondary' },
  p226:   { name: 'סיג זאואר P226', desc: 'אקדח צד אמין ומדויק.', model: 'pistol', dmg: 30, rpm: 410, mag: 15, reserve: 75, spread: 0.027, ads: 0.0058, recoil: 0.027, reload: 1.5, moveMul: 1.08, adsTime: 0.12, auto: false, sound: 'pistol', range: 125, slot: 'secondary' },
  // --- armory expansion (v1.11): 12 hand-picked 3D weapons ---
  neonflux:     { name: 'ניאון פלאקס', desc: 'תת-מקלע עתידני עם משתיק וכוונת מובנים. מהיר, קל וקטלני מקרוב.', model: 'neonflux', dmg: 26, rpm: 900, mag: 32, reserve: 224, spread: 0.026, ads: 0.0028, recoil: 0.009, reload: 1.9, moveMul: 1.09, adsTime: 0.11, auto: true, sound: 'rifle', range: 240, slot: 'primary', thumb: 1 },
  g3:           { name: 'G3 איראני', desc: 'רובה קרב כבד בקליבר 7.62. פוגע חזק, רתע חזק.', model: 'g3', dmg: 46, rpm: 540, mag: 20, reserve: 140, spread: 0.02, ads: 0.0017, recoil: 0.021, reload: 2.8, moveMul: 0.92, adsTime: 0.21, auto: true, sound: 'rifle', range: 560, slot: 'primary', thumb: 1 },
  crimsonskull: { name: 'גולגולת ארגמן', desc: 'רובה סער מסוגנן עם כוונת אדומה. נזק גבוה ואש יציבה.', model: 'crimsonskull', dmg: 36, rpm: 700, mag: 30, reserve: 210, spread: 0.025, ads: 0.0024, recoil: 0.013, reload: 2.5, moveMul: 0.96, adsTime: 0.18, auto: true, sound: 'rifle', range: 450, slot: 'primary', thumb: 1 },
  awm:          { name: 'AWM צלף', desc: 'רובה צלפים כבד עם טלסקופ x6. ירייה אחת מכריעה.', model: 'awm', dmg: 200, rpm: 40, mag: 5, reserve: 30, spread: 0.06, ads: 0.0002, recoil: 0.08, reload: 3.8, moveMul: 0.9, adsTime: 0.38, auto: false, sound: 'sniper', range: 1100, slot: 'primary', scope: true, thumb: 1 },
  ak12:         { name: 'AK-12 מודרני', desc: 'קלצ\'ניקוב מודרני עם מחסנית מעוקלת. נזק חזק ואמינות מלאה.', model: 'ak12', dmg: 37, rpm: 650, mag: 30, reserve: 210, spread: 0.027, ads: 0.0026, recoil: 0.0145, reload: 2.6, moveMul: 0.95, adsTime: 0.19, auto: true, sound: 'rifle', range: 440, slot: 'primary', thumb: 1 },
  hazard:       { name: 'פס סכנה', desc: 'רובה סער קל עם כיסוי כתום. קצב אש גבוה ותנועה מהירה.', model: 'hazard', dmg: 31, rpm: 830, mag: 30, reserve: 210, spread: 0.023, ads: 0.0024, recoil: 0.0105, reload: 2.2, moveMul: 1.02, adsTime: 0.15, auto: true, sound: 'rifle', range: 400, slot: 'primary', thumb: 1 },
  ionstorm:     { name: 'איון-סטורם', desc: 'בולפאפ עתידני. מאוזן, יציב ומדויק.', model: 'ionstorm', dmg: 34, rpm: 800, mag: 30, reserve: 210, spread: 0.021, ads: 0.0022, recoil: 0.011, reload: 2.3, moveMul: 1.0, adsTime: 0.16, auto: true, sound: 'rifle', range: 450, slot: 'primary', thumb: 1 },
  crimsonpulse: { name: 'פולס ארגמן', desc: 'בולפאפ עם משתיק וכוונת. מחסנית גדולה, אש מהירה.', model: 'crimsonpulse', dmg: 33, rpm: 860, mag: 35, reserve: 245, spread: 0.022, ads: 0.0023, recoil: 0.0105, reload: 2.2, moveMul: 1.0, adsTime: 0.15, auto: true, sound: 'rifle', range: 420, slot: 'primary', thumb: 1 },
  colt:         { name: 'קולט M4 כבד', desc: 'קרבין M4 עם כוונת, פנס ומשגר מותקן. נזק גבוה, פחות ניידות.', model: 'colt', dmg: 35, rpm: 760, mag: 30, reserve: 210, spread: 0.023, ads: 0.0021, recoil: 0.0125, reload: 2.4, moveMul: 0.94, adsTime: 0.2, auto: true, sound: 'rifle', range: 500, slot: 'primary', thumb: 1 },
  ultratech:    { name: 'אולטרהטק בלסטר', desc: 'רובה סער היי-טק עם מחסנית של 40. קצב סביר, כוח אש מתמשך.', model: 'ultratech', dmg: 33, rpm: 780, mag: 40, reserve: 240, spread: 0.024, ads: 0.0025, recoil: 0.012, reload: 2.8, moveMul: 0.97, adsTime: 0.17, auto: true, sound: 'rifle', range: 420, slot: 'primary', thumb: 1 },
  goth:         { name: 'הגותית', desc: 'קומפקטית ומהירה, עם ידית אדומה. מעולה לסריקת חדרים.', model: 'goth', dmg: 30, rpm: 920, mag: 30, reserve: 210, spread: 0.025, ads: 0.0028, recoil: 0.0095, reload: 2.0, moveMul: 1.05, adsTime: 0.13, auto: true, sound: 'rifle', range: 320, slot: 'primary', thumb: 1 },
  glock19:      { name: 'גלוק 19', desc: 'אקדח צד קומפקטי עם מחסנית מורחבת. מהיר ומדויק.', model: 'glock19', dmg: 29, rpm: 460, mag: 15, reserve: 75, spread: 0.027, ads: 0.0055, recoil: 0.026, reload: 1.5, moveMul: 1.08, adsTime: 0.12, auto: false, sound: 'pistol', range: 125, slot: 'secondary' },
  // enemy
  ak:     { name: 'AK', model: 'ak', dmg: 20, rpm: 600, mag: 30, reserve: 999, spread: 0.06, ads: 0.03, recoil: 0.02, reload: 2.8, auto: true, sound: 'ak', range: 300 },
  rpg:    { name: 'RPG', model: 'rpg', dmg: 0, rpm: 10, mag: 1, reserve: 99, spread: 0.03, ads: 0.03, recoil: 0.1, reload: 5, auto: false, sound: 'rpg', range: 250 },
  svd:    { name: 'דרגונוב SVD', model: 'sniper', dmg: 55, rpm: 300, mag: 10, reserve: 999, spread: 0.03, ads: 0.02, recoil: 0.03, reload: 3.0, auto: false, sound: 'sniper', range: 550 },
};

export const OPTICS = {
  iron:   { name: 'כוונות ברזל', zoom: 1.2 },
  reflex: { name: 'כוונת השתקפות', zoom: 1.32 },
  holo:   { name: 'כוונת הולוגרפית', zoom: 1.42 },
  x3:     { name: 'מגדיל x3', zoom: 2.6 },
  scope:  { name: 'טלסקופ x6', zoom: 6 },
};

export const ATTACH = {
  suppressor: { name: 'משתיק קול', desc: 'שקט יותר — האויב שומע רק מקרוב. נזק -6%' },
  laser:      { name: 'מאיר לייזר', desc: 'ירי מהמותן מדויק ב-40%' },
  grip:       { name: 'ידית אחיזה קדמית', desc: 'רתע נמוך ב-25%' },
  extMag:     { name: 'מחסנית מורחבת', desc: '+50% כדורים במחסנית, טעינה איטית יותר' },
};

export const GRENADES = {
  frag:  { name: 'רימון רסס', key: 'frag' },
  smoke: { name: 'רימון עשן', key: 'smoke' },
  flash: { name: 'רימון הלם', key: 'flash' },
};

export const DEFAULT_LOADOUT = { primary: 'm4', optic: 'holo', suppressor: false, laser: false, grip: true, extMag: false, secondary: 'pistol', frag: 2, smoke: 1, flash: 2 };

// weapons with a built-in telescopic sight (fixed x6 scope, no optic choice)
export const isScoped = (id) => id === 'sniper' || !!WEAPONS[id]?.scope;
export function weaponStats(id, lo = {}) {
  const w = { ...WEAPONS[id] };
  if (lo.suppressor) { w.dmg *= 0.94; w.suppressed = true; }
  if (lo.laser) w.spread *= 0.6;
  if (lo.grip) w.recoil *= 0.75;
  if (lo.extMag && w.slot === 'primary' && !isScoped(id)) { w.mag = Math.round(w.mag * 1.5); w.reload += 0.35; }
  w.optic = isScoped(id) ? 'scope' : (w.slot === 'secondary' ? 'iron' : (lo.optic || 'iron'));
  w.zoom = OPTICS[w.optic].zoom;
  return w;
}
