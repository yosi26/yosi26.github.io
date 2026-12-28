// One line to the owner's private entries counter when the game opens: only the kind of device, nothing about the player.
// Nothing waits for it and nothing depends on it: without a network, or when the server is down, the game does not notice.
const URL_ = 'https://yossi-ai-studio.pages.dev/v4/koach/api/hit', KEY = 'koach-arye-entry', GAP = 30 * 60e3;
export function countEntry(url = window.__entryUrl || URL_) {
  try {
    const now = Date.now(); let last = 0;
    try { last = +localStorage.getItem(KEY) || 0; } catch (e) { }
    if (now >= last && now - last < GAP) return false;      // a reload, or back within half an hour: the same entry
    if (navigator.onLine === false) return false;
    const ua = navigator.userAgent;
    const kind = /KoachAryeDesktop/.test(ua) ? 'windows' : /KoachAryeApp/.test(ua) ? 'android' : /Mobi|Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'phone' : 'pc';
    const sent = navigator.sendBeacon?.(url, JSON.stringify({ kind }));
    if (sent) try { localStorage.setItem(KEY, String(now)); } catch (e) { }
    return !!sent;
  } catch (e) { return false; }
}
