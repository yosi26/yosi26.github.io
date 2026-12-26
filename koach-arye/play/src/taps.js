// Menu buttons on touch screens. The browser only makes a "click" when exactly one finger touches the glass and hardly moves,
// so a thumb resting on the screen or a finger that slides a little kills the button. Here every finger is followed on its own:
// lifting it over the button it went down on presses that button right away. A finger that starts a scroll is left to the browser.
const SEL = 'button,.btn,.mcard,.wcard,.chip,.back,.srow.tap,#s-intro,a[href]';
const DRIFT = 40, EDGE = 14, BLIND = 140;   // px the finger may slide, px around the button that still count, ms in which nobody can have seen a new screen yet

export function installTaps(changedAt = () => -1e9) {
  const live = new Map(); let doneT = -1e9, doneX = 0, doneY = 0;
  const pick = n => { const el = n?.closest?.(SEL); return el && !el.closest('#touch') ? el : null; };
  const opt = passive => ({ capture: true, passive });
  window.addEventListener('touchstart', e => {
    for (const t of e.changedTouches) {
      const el = pick(t.target); if (!el) continue;
      const blind = e.timeStamp < changedAt() + BLIND;   // meant for the screen that was here before
      live.set(t.identifier, { el, x: t.clientX, y: t.clientY, blind }); if (!blind && !el.disabled) el.classList.add('press');
    }
  }, opt(true));
  window.addEventListener('touchmove', e => {
    for (const t of e.changedTouches) { const s = live.get(t.identifier); if (s && Math.hypot(t.clientX - s.x, t.clientY - s.y) > DRIFT) { s.el.classList.remove('press'); s.far = true; } }
  }, opt(true));
  const drop = e => { for (const t of e.changedTouches) { const s = live.get(t.identifier); if (s) { live.delete(t.identifier); s.el.classList.remove('press'); } } };
  window.addEventListener('touchcancel', drop, opt(true));
  window.addEventListener('touchend', e => {
    for (const t of e.changedTouches) {
      const s = live.get(t.identifier); if (!s) continue; live.delete(t.identifier); let el = s.el;
      setTimeout(() => s.el.classList.remove('press'), 90);
      if (s.far) continue;
      if (!el.isConnected) { const n = pick(document.elementFromPoint(t.clientX, t.clientY)); if (!n || n.textContent !== el.textContent) continue; el = n; }   // the list was redrawn under the finger
      const r = el.getBoundingClientRect(); if (t.clientX < r.left - EDGE || t.clientX > r.right + EDGE || t.clientY < r.top - EDGE || t.clientY > r.bottom + EDGE) continue;
      if (e.cancelable) e.preventDefault();   // no second, delayed click on whatever is under the finger by then
      doneT = performance.now(); doneX = t.clientX; doneY = t.clientY;
      if (s.blind || el.disabled) continue;
      const f = document.activeElement; if (f && f !== el && /^(INPUT|SELECT|TEXTAREA)$/.test(f.tagName)) f.blur();   // puts the keyboard away, as a normal click would
      el.click();
    }
  }, opt(false));
  window.addEventListener('click', e => {
    if (e.isTrusted && performance.now() - doneT < 600 && Math.hypot(e.clientX - doneX, e.clientY - doneY) < 45 && pick(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
}
