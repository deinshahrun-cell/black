'use strict';
// Tells whether the app in the foreground is running fullscreen (a game, F11 video, a slideshow). Windows only.
// Returns a function: true = fullscreen app in front, false = not, null = cannot tell / Black itself is in front (keep the last answer).
// Any failure just means "not fullscreen", so a missing native module can never break the island.
const SHELL = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'XamlExplorerHostIslandWindow', 'Windows.UI.Core.CoreWindow']);

module.exports = function create(screen, ownPid, log) {
  if (process.platform !== 'win32') return () => false;
  let fg; let rectOf; let pidOf; let classOf; let notif;
  try {
    const koffi = require('koffi');
    koffi.struct('BLK_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
    const u = koffi.load('user32.dll');
    fg = u.func('intptr_t __stdcall GetForegroundWindow()');
    rectOf = u.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ BLK_RECT *rect)');
    pidOf = u.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)');
    classOf = u.func('int __stdcall GetClassNameA(intptr_t hwnd, void *buf, int max)');
    try { notif = koffi.load('shell32.dll').func('int32_t __stdcall SHQueryUserNotificationState(_Out_ int32_t *state)'); } catch (_) { notif = null; }
  } catch (e) { log(`fullscreen detection unavailable: ${e && e.message}`); return () => false; }

  return function isFullscreen() {
    const h = fg();
    if (!h) return null;
    const pid = [0];
    pidOf(h, pid);
    if (pid[0] === ownPid) return null; // Black's own windows (the island, the YouTube Music window): keep the last answer
    const buf = Buffer.alloc(256);
    let cls = '';
    try { const n = classOf(h, buf, 256); cls = buf.toString('latin1', 0, Math.max(0, n)); } catch (_) { /* class unknown */ }
    if (SHELL.has(cls)) return false;
    // Windows' own idea of "a full screen app is in front" (exclusive Direct3D fullscreen, presentation mode)
    if (notif) {
      try { const s = [0]; if (notif(s) === 0 && (s[0] === 3 || s[0] === 4)) return true; } catch (_) { /* ignore */ }
    }
    // borderless "fullscreen": the foreground window covers a whole monitor
    const r = {};
    if (!rectOf(h, r)) return false;
    for (const d of screen.getAllDisplays()) {
      const b = screen.dipToScreenRect(null, d.bounds);
      if (r.left <= b.x + 1 && r.top <= b.y + 1 && r.right >= b.x + b.width - 1 && r.bottom >= b.y + b.height - 1) return true;
    }
    return false;
  };
};
