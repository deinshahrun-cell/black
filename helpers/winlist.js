'use strict';
// Lists the open application windows (what a taskbar shows) and switches / minimizes / closes them. Windows only.
// Everything is wrapped: if the native calls fail, the list is just empty and the island keeps working.
const SKIP_CLASS = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'XamlExplorerHostIslandWindow', 'Windows.UI.Core.CoreWindow', 'NotifyIconOverflowWindow']);

module.exports = function create(ownPid, log) {
  const none = { ok: false, list: () => [], focus: () => false, minimize: () => false, close: () => false, foreground: () => 0 };
  if (process.platform !== 'win32') return none;
  let koffi; let u; let dwm; let k32;
  const f = {};
  try {
    koffi = require('koffi');
    u = koffi.load('user32.dll');
    k32 = koffi.load('kernel32.dll');
    try { dwm = koffi.load('dwmapi.dll'); } catch (_) { dwm = null; }
    const Proc = koffi.proto('bool __stdcall BlkWinEnum(intptr_t hwnd, intptr_t lp)');
    f.enum = u.func('bool __stdcall EnumWindows(BlkWinEnum *cb, intptr_t lp)');
    f.visible = u.func('bool __stdcall IsWindowVisible(intptr_t hwnd)');
    f.iconic = u.func('bool __stdcall IsIconic(intptr_t hwnd)');
    f.owner = u.func('intptr_t __stdcall GetWindow(intptr_t hwnd, uint32_t cmd)');
    f.exstyle = u.func('int32_t __stdcall GetWindowLongW(intptr_t hwnd, int nIndex)');
    f.textLen = u.func('int __stdcall GetWindowTextLengthW(intptr_t hwnd)');
    f.text = u.func('int __stdcall GetWindowTextW(intptr_t hwnd, void *buf, int max)');
    f.cls = u.func('int __stdcall GetClassNameA(intptr_t hwnd, void *buf, int max)');
    f.pid = u.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)');
    f.fg = u.func('intptr_t __stdcall GetForegroundWindow()');
    f.show = u.func('bool __stdcall ShowWindow(intptr_t hwnd, int cmd)');
    f.setFg = u.func('bool __stdcall SetForegroundWindow(intptr_t hwnd)');
    f.top = u.func('bool __stdcall BringWindowToTop(intptr_t hwnd)');
    f.post = u.func('bool __stdcall PostMessageW(intptr_t hwnd, uint32_t msg, uintptr_t w, intptr_t l)');
    f.key = u.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)');
    f.isWin = u.func('bool __stdcall IsWindow(intptr_t hwnd)');
    f.open = k32.func('intptr_t __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
    f.close = k32.func('bool __stdcall CloseHandle(intptr_t h)');
    f.image = k32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t h, uint32_t flags, void *buf, _Inout_ uint32_t *size)');
    f.cloak = dwm ? dwm.func('int32_t __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ int32_t *val, uint32_t size)') : null;
    f.cb = koffi.register((h) => { try { found.push(h); } catch (_) { /* ignore */ } return true; }, koffi.pointer(Proc));
  } catch (e) { log(`window list unavailable: ${e && e.message}`); return none; }

  let found = [];
  const exeCache = new Map(); // pid -> exe path
  const seen = new Map(); // hwnd -> first-seen order, keeps the tiles from jumping when focus changes
  let seq = 0;

  const exeOf = (pid) => {
    if (exeCache.has(pid)) return exeCache.get(pid);
    let p = '';
    try {
      const h = f.open(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
      if (h) {
        const buf = Buffer.alloc(1040); const n = [520];
        if (f.image(h, 0, buf, n)) p = buf.toString('utf16le', 0, n[0] * 2);
        f.close(h);
      }
    } catch (_) { /* unknown */ }
    exeCache.set(pid, p);
    return p;
  };
  const titleOf = (h) => {
    const n = f.textLen(h);
    if (n <= 0) return '';
    const buf = Buffer.alloc((n + 1) * 2);
    const got = f.text(h, buf, n + 1);
    return got > 0 ? buf.toString('utf16le', 0, got * 2) : '';
  };
  const isAppWindow = (h) => {
    if (!f.visible(h)) return false;
    if (f.owner(h, 4)) return false; // GW_OWNER: dialogs and popups belong to their app's window
    const ex = f.exstyle(h, -20); // GWL_EXSTYLE
    if ((ex & 0x80) && !(ex & 0x40000)) return false; // tool windows, unless they ask to be on the taskbar
    if (f.cloak) { const v = [0]; try { if (f.cloak(h, 14, v, 4) === 0 && v[0]) return false; } catch (_) { /* ignore */ } } // other virtual desktop / suspended UWP
    const buf = Buffer.alloc(128);
    const n = f.cls(h, buf, 128);
    if (n > 0 && SKIP_CLASS.has(buf.toString('latin1', 0, n))) return false;
    return true;
  };

  return {
    ok: true,
    foreground: () => { try { return f.fg() || 0; } catch (_) { return 0; } },
    list() {
      found = [];
      try { f.enum(f.cb, 0); } catch (e) { log(`window list: ${e && e.message}`); return []; }
      const out = [];
      const alive = new Set();
      for (const hh of found) {
        const h = Number(hh);
        try {
          if (!isAppWindow(h)) continue;
          const title = titleOf(h);
          if (!title) continue;
          const pid = [0]; f.pid(h, pid);
          if (pid[0] === ownPid) continue;
          alive.add(h);
          if (!seen.has(h)) seen.set(h, ++seq);
          out.push({ id: h, title, exe: exeOf(pid[0]), min: !!f.iconic(h), order: seen.get(h) });
        } catch (_) { /* a window vanished while reading it */ }
      }
      for (const h of [...seen.keys()]) if (!alive.has(h)) seen.delete(h);
      out.sort((a, b) => a.order - b.order);
      return out;
    },
    focus(h) {
      try {
        if (!f.isWin(h)) return false;
        if (f.iconic(h)) f.show(h, 9); // SW_RESTORE
        f.top(h);
        if (f.setFg(h)) return true;
        f.key(0x12, 0, 0, 0); f.key(0x12, 0, 2, 0); // a tap on Alt lets Windows hand over the foreground
        return !!f.setFg(h);
      } catch (_) { return false; }
    },
    minimize(h) { try { return !!f.show(h, 6); } catch (_) { return false; } }, // SW_MINIMIZE
    close(h) { try { return !!f.post(h, 0x10, 0, 0); } catch (_) { return false; } }, // WM_CLOSE: the app can still ask to save
  };
};
