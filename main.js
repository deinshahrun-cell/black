const {
  app, BrowserWindow, ipcMain, screen, clipboard, Tray, Menu, Notification, globalShortcut, nativeImage, desktopCapturer, dialog, net, session, shell,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Window is larger than the island so the shadow has room to render.
const WIN = { w: 820, h: 290 };
// "Live" look: the window uses Windows' own acrylic blur and is cut to the island's outline (needs a restart to switch).
// the app used to be called Isle: carry its settings, clipboard history and reminders over once
try {
  const nu = app.getPath('userData');
  const old = path.join(app.getPath('appData'), 'Isle');
  if (!fs.existsSync(path.join(nu, 'black-mode.json')) && fs.existsSync(old)) {
    fs.mkdirSync(nu, { recursive: true });
    for (const [a, b] of [['isle-mode.json', 'black-mode.json'], ['black-data.json', 'black-data.json']]) {
      if (fs.existsSync(path.join(old, a))) fs.copyFileSync(path.join(old, a), path.join(nu, b));
    }
    const ls = path.join(old, 'Local Storage');
    if (fs.existsSync(ls) && !fs.existsSync(path.join(nu, 'Local Storage'))) fs.cpSync(ls, path.join(nu, 'Local Storage'), { recursive: true, filter: (f) => !f.endsWith('LOCK') });
  }
} catch (_) { /* a fresh start is fine */ }
const modeFile = () => path.join(app.getPath('userData'), 'black-mode.json');
let live = false;
let adblock = true; // block ads in the YouTube Music window
let gameHide = true; // hide the island while a fullscreen app (a game) is in front
let gameKey = 'F3'; // pressed while hidden: shows the island for a few seconds
const GAME_KEYS = ['F3', 'F4', 'F6', 'F8', 'F9', 'F10', 'Control+Alt+B'];
let liveGlassPref = true; // glass follows the screen live
let pos = null; // where the island was dragged to: { x: centre from the screen's left, y: its flat edge from the screen's top, flip: on the lower half, so the card opens upwards }; null = top centre
let layout = { flip: false, float: false };
let anyMusic = false; // false: Black follows only its own YouTube Music window and ignores every other app
try { const m = JSON.parse(fs.readFileSync(modeFile(), 'utf8')); live = !!m.live; anyMusic = !!m.anyMusic; adblock = m.adblock !== false; liveGlassPref = m.liveGlass !== false; gameHide = m.gameHide !== false; if (GAME_KEYS.includes(m.gameKey)) gameKey = m.gameKey; if (m.pos && Number.isFinite(m.pos.x) && Number.isFinite(m.pos.y)) pos = { x: m.pos.x, y: m.pos.y, flip: !!m.pos.flip }; } catch (_) { /* defaults */ }
live = false; // the acrylic "Live" look was retired: Glass now follows the screen live
const saveMode = () => { try { fs.writeFileSync(modeFile(), JSON.stringify({ live, anyMusic, adblock, liveGlass: liveGlassPref, gameHide, gameKey, pos })); } catch (_) { /* ignore */ } };
// Current island geometry, reported by the renderer (drives hover hit-testing).
let geom = { w: 152, h: 32, top: 0 };

let win = null;
let tray = null;
let store = { clips: [], reminders: [], pins: [] };
let hovering = false;
let clipPaused = false;
let visible = true;

const logFile = () => path.join(app.getPath('userData'), 'black-log.txt');
const log = (m) => { try { fs.appendFileSync(logFile(), `${new Date().toISOString()} ${m}\n`); } catch (_) { /* ignore */ } };
process.on('uncaughtException', (e) => {
  log(`uncaught: ${e && e.stack ? e.stack : e}`);
  try { dialog.showErrorBox('Black hit an error', String(e && e.stack ? e.stack : e).slice(0, 1200)); } catch (_) { /* ignore */ }
});
if (!app.requestSingleInstanceLock()) {
  try { dialog.showErrorBox('Black is already running', 'Black is already open. Look for its icon in the tray (click the ^ arrow by the clock), right-click it and choose Quit Black, then open Black again.'); } catch (_) { /* ignore */ }
  app.quit();
}
app.setAppUserModelId('app.black.overlay');

const dataFile = () => path.join(app.getPath('userData'), 'black-data.json');
function load() {
  try {
    const j = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    store.clips = (Array.isArray(j.clips) ? j.clips : []).map((c) => (typeof c === 'string' ? { t: c, at: Date.now() } : c)).filter((c) => c && typeof c.t === 'string');
    store.reminders = Array.isArray(j.reminders) ? j.reminders : [];
    store.pins = Array.isArray(j.pins) ? j.pins.filter((p) => p && typeof p.path === 'string' && typeof p.exe === 'string').slice(0, 40) : [];
  } catch (_) { /* first run */ }
}
function save() {
  try { fs.writeFileSync(dataFile(), JSON.stringify(store)); } catch (_) { /* ignore */ }
}
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };
const pushClips = () => send('clips', store.clips);
const pushReminders = () => send('reminders', store.reminders);

const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function layoutOf() {
  const b = screen.getPrimaryDisplay().bounds;
  if (!pos) return { x: b.x + Math.round((b.width - WIN.w) / 2), y: b.y, flip: false, float: false };
  const cx = clampN(pos.x, WIN.w / 2, b.width - WIN.w / 2);
  const wy = pos.flip ? clampN(pos.y - WIN.h, 0, b.height - WIN.h) : clampN(pos.y, 0, b.height - WIN.h);
  const float = pos.flip ? wy < b.height - WIN.h - 1 : wy > 1; // docked = flat against the screen edge
  return { x: b.x + Math.round(cx - WIN.w / 2), y: b.y + Math.round(wy), flip: !!pos.flip, float };
}
function place() {
  const L = layoutOf();
  layout = { flip: L.flip, float: L.float };
  win.setBounds({ x: L.x, y: L.y, width: WIN.w, height: WIN.h });
  send('layout', layout);
}

function createWindow() {
  win = new BrowserWindow({
    width: WIN.w,
    height: WIN.h,
    frame: false,
    transparent: !live,
    ...(live ? { backgroundMaterial: 'acrylic' } : {}),
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  place();
  if (live) { try { win.setShape([{ x: Math.round((WIN.w - 152) / 2), y: 0, width: 152, height: 32 }]); } catch (_) { /* needs Windows 11 */ } }
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.showInactive());
  win.on('blur', () => send('blur'));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// ---------- hover detection (works even when the window is click-through) ----------
function pollHover() {
  if (peeking && Date.now() > peekEnd) { if (hovering) peekEnd = Date.now() + 2000; else endPeek(); }
  if (!win || win.isDestroyed() || !visible || (gameHidden && !peeking) || dragging) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const m = hovering ? 12 : 6; // a wider margin once it is open, so the pointer on the very edge cannot flip it back and forth
  const x0 = b.x + (b.width - geom.w) / 2;
  const y0 = layout.flip ? b.y + b.height - geom.top - geom.h : b.y + geom.top;
  // The open card floats away from the screen edge (geom.top > 0): the strip between it and the edge still counts as inside.
  let yTop = Math.max(b.y, y0 - m);
  let yBot = Math.min(b.y + b.height, y0 + geom.h + m);
  if (geom.top > 0) { if (layout.flip) yBot = b.y + b.height; else yTop = b.y; }
  const inside = p.x >= x0 - m && p.x <= x0 + geom.w + m && p.y >= yTop && p.y <= yBot;
  if (glassOn && !glassLive && !gameHidden && !inside && !capBusy && geom.h < 60 && Date.now() - lastSnap > 8000
      && Math.abs(p.x - (b.x + b.width / 2)) < 280 && Math.abs(p.y - (layout.flip ? b.y + b.height - 16 : b.y + 16)) < 120) snapshot();
  if (inside !== hovering) {
    hovering = inside;
    win.setIgnoreMouseEvents(!inside);
    send('hover', inside);
  }
}

// ---------- game mode: hide behind fullscreen apps, a key brings the island back for a moment ----------
let gameHidden = false;
let peeking = false;
let peekEnd = 0;
let gameStreak = 0;
let fsCheck = () => false;
function setGameHidden(v) {
  if (v === gameHidden || !win || win.isDestroyed()) return;
  gameHidden = v;
  peeking = false;
  if (v) {
    hovering = false;
    try { win.setIgnoreMouseEvents(true); } catch (_) { /* ignore */ }
    send('hover', false);
    send('game', true);
    win.hide();
    try { if (!globalShortcut.register(gameKey, gamePeek)) log(`game key ${gameKey} is taken by another app`); } catch (e) { log(`game key: ${e && e.message}`); }
  } else {
    try { globalShortcut.unregister(gameKey); } catch (_) { /* ignore */ }
    send('game', false);
    if (visible) { place(); win.showInactive(); }
  }
}
function gamePeek() {
  if (!gameHidden || !visible || !win || win.isDestroyed()) return;
  if (peeking) { endPeek(); return; }
  peeking = true;
  peekEnd = Date.now() + 7000;
  place();
  win.showInactive();
  send('peek', 7000);
}
function endPeek() {
  peeking = false;
  send('peek', 0);
  setTimeout(() => { if (gameHidden && !peeking && win && !win.isDestroyed()) win.hide(); }, 700);
}
function setGameKey(k) {
  if (!GAME_KEYS.includes(k) || k === gameKey) return;
  if (gameHidden) { try { globalShortcut.unregister(gameKey); globalShortcut.register(k, gamePeek); } catch (_) { /* ignore */ } }
  gameKey = k;
  saveMode();
  try { if (tray) tray.setContextMenu(buildTrayMenu()); } catch (_) { /* ignore */ }
}
function pollGame() {
  if (!gameHide) { if (gameHidden) setGameHidden(false); return; }
  let fs2 = null;
  try { fs2 = fsCheck(); } catch (e) { log(`fullscreen check: ${e && e.message}`); }
  if (fs2 === null) return; // Black itself is in front, or Windows could not say: keep things as they are
  if (fs2 === gameHidden) { gameStreak = 0; return; }
  if (++gameStreak >= 2) { gameStreak = 0; setGameHidden(fs2); } // two reads in a row, so a quick alt-tab does not flicker
}

// ---------- apps: the island as a taskbar (open windows + pinned launchers) ----------
let winApi = { ok: false, list: () => [], focus: () => false, minimize: () => false, close: () => false, foreground: () => 0 };
let appsWatch = false;
let appsList = [];
let lastFgApp = 0;
const iconCache = new Map(); // exe path -> data url
const iconAsked = new Set();
let iconsSent = new Set();
function pollApps() {
  if (!appsWatch || !winApi.ok || gameHidden || !visible) return;
  let wins;
  try { wins = winApi.list(); } catch (e) { log(`apps: ${e && e.message}`); return; }
  appsList = wins;
  const fg = winApi.foreground();
  if (wins.some((w) => w.id === fg)) lastFgApp = fg; else if (!wins.some((w) => w.id === lastFgApp)) lastFgApp = 0;
  const paths = new Set([...wins.map((w) => w.exe), ...store.pins.map((p) => p.exe)].filter(Boolean));
  for (const p of paths) {
    if (!iconCache.has(p) && !iconAsked.has(p)) {
      iconAsked.add(p);
      app.getFileIcon(p, { size: 'large' }).then((img) => { if (!img.isEmpty()) iconCache.set(p, img.toDataURL()); }).catch(() => { /* letter tile instead */ });
    }
    if (iconCache.has(p) && !iconsSent.has(p)) { iconsSent.add(p); send('app-icon', p, iconCache.get(p)); }
  }
  send('apps', { wins: wins.map((w) => ({ id: w.id, title: w.title.slice(0, 120), exe: w.exe, min: w.min, act: w.id === lastFgApp })), pins: store.pins });
}
const pinName = (p) => path.basename(p, path.extname(p));
function addPin(p) {
  let exe = p;
  try { if (/\.lnk$/i.test(p)) exe = shell.readShortcutLink(p).target || p; } catch (_) { /* keep the shortcut itself */ }
  if (store.pins.some((x) => x.exe.toLowerCase() === exe.toLowerCase())) return;
  store.pins.push({ path: p, exe, name: pinName(p) });
  save();
}
ipcMain.on('power', (_e, a) => {
  if (process.platform !== 'win32') return;
  const cp = require('child_process');
  const run = (cmd, args) => cp.execFile(cmd, args, { windowsHide: true }, (err) => { if (err) log(`power ${a}: ${err.message}`); });
  if (a === 'restart') run('shutdown', ['/r', '/t', '0']);
  else if (a === 'shutdown') run('shutdown', ['/s', '/t', '0']);
  else if (a === 'lock') run('rundll32.exe', ['user32.dll,LockWorkStation']);
  else if (a === 'taskmgr') {
    try {
      const c = cp.spawn('taskmgr.exe', [], { detached: true, stdio: 'ignore' });
      c.on('error', () => shell.openPath('taskmgr.exe'));
      c.unref();
    } catch (e) { log(`taskmgr: ${e && e.message}`); }
  }
});
ipcMain.on('apps-watch', (_e, on) => {
  appsWatch = !!on;
  if (appsWatch) { iconsSent = new Set(); pollApps(); }
});
ipcMain.on('app-focus', (_e, id) => {
  const w = appsList.find((x) => x.id === id);
  if (!w) return;
  if (w.id === lastFgApp && !w.min) winApi.minimize(w.id); else winApi.focus(w.id);
  setTimeout(pollApps, 250);
});
ipcMain.on('app-close', (_e, id) => {
  if (appsList.some((x) => x.id === id)) { winApi.close(id); setTimeout(pollApps, 500); }
});
ipcMain.on('pin-toggle', (_e, exe) => {
  if (typeof exe !== 'string' || !exe) return;
  const i = store.pins.findIndex((x) => x.exe.toLowerCase() === exe.toLowerCase());
  if (i >= 0) store.pins.splice(i, 1); else addPin(exe);
  save();
  pollApps();
});
ipcMain.on('pin-launch', (_e, p) => {
  const pin = store.pins.find((x) => x.path === p);
  if (!pin) return;
  shell.openPath(pin.path).then((err) => { if (err) log(`launch ${pin.path}: ${err}`); });
  setTimeout(pollApps, 1500);
});
ipcMain.on('pin-browse', async () => {
  try {
    const r = await dialog.showOpenDialog({ title: 'Pin an app', properties: ['openFile'], filters: [{ name: 'Apps', extensions: ['exe', 'lnk'] }] });
    if (!r.canceled && r.filePaths[0]) { addPin(r.filePaths[0]); pollApps(); }
  } catch (e) { log(`pin: ${e && e.message}`); }
});

// ---------- moving the island: drag it, it snaps to the screen edges and the centre, and remembers where it is ----------
let dragging = false;
let dragTimer = null;
let dragOff = { x: 0, y: 0 };
ipcMain.on('drag-start', () => {
  if (!win || win.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  // the pointer's position relative to the resting notch, so whatever was grabbed stays under the pointer
  const notchTop = layout.flip ? b.y + WIN.h - 32 : b.y;
  dragOff = { x: p.x - (b.x + WIN.w / 2), y: p.y - notchTop };
  dragging = true;
  try { win.setIgnoreMouseEvents(false); } catch (_) { /* ignore */ }
  clearInterval(dragTimer);
  dragTimer = setInterval(() => {
    const q = screen.getCursorScreenPoint();
    const d = screen.getPrimaryDisplay().bounds;
    const cx = clampN(q.x - dragOff.x, d.x + WIN.w / 2, d.x + d.width - WIN.w / 2);
    const nt = clampN(q.y - dragOff.y, d.y, d.y + d.height - 32);
    // on the lower half the island flips, so its card opens upwards and the notch can reach the bottom edge
    const mid = d.y + d.height / 2 + (layout.flip ? -30 : 30);
    const flip = nt + 16 > mid;
    if (flip !== layout.flip) { layout = { flip, float: true }; send('layout', layout); }
    const wy = flip ? nt + 32 - WIN.h : nt;
    win.setBounds({
      x: Math.round(cx - WIN.w / 2),
      y: Math.round(clampN(wy, d.y, d.y + d.height - WIN.h)),
      width: WIN.w,
      height: WIN.h,
    });
  }, 12);
});
ipcMain.on('drag-end', () => {
  if (!dragging) return;
  clearInterval(dragTimer);
  dragging = false;
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const d = screen.getPrimaryDisplay().bounds;
  const SNAP = 24;
  let x = b.x - d.x + WIN.w / 2;
  const notchTop = layout.flip ? b.y - d.y + WIN.h - 32 : b.y - d.y; // the resting notch is 32 px tall, at the window's top (or bottom when flipped)
  const flip = notchTop + 16 > d.height / 2;
  let y = flip ? notchTop + 32 : notchTop;
  if (!flip && y < SNAP) y = 0;
  if (flip && d.height - y < SNAP) y = d.height;
  if (Math.abs(x - d.width / 2) < SNAP) x = d.width / 2;
  pos = (x === d.width / 2 && y === 0 && !flip) ? null : { x: Math.round(x), y: Math.round(y), flip };
  saveMode();
  place();
  if (glassOn && !glassLive) snapshot(true, true);
});
function resetPosition() {
  pos = null;
  saveMode();
  if (win && !win.isDestroyed()) { place(); if (glassOn && !glassLive) snapshot(true, true); }
}

// ---------- glass: one snapshot of what is behind the island ----------
// The capture includes the small resting notch (or the alert pill); the renderer paints that patch out of the picture,
// so the island never blinks. Only when the island is wide open (turning Glass on from Settings) is it hidden for the instant.
let glassOn = false;
let glassLive = false; // the renderer is following the screen live, so snapshots are not needed
let capBusy = false;
let lastSnap = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function snapshot(force = false, hide = false) {
  if (dragging || !glassOn || glassLive || capBusy || !win || win.isDestroyed() || !visible) return;
  if (!force && Date.now() - lastSnap < 4000) return;
  capBusy = true;
  let srcs = null;
  const d = screen.getPrimaryDisplay();
  const sf = d.scaleFactor || 1;
  const cover = { w: geom.w, h: geom.h, top: geom.top };
  try {
    if (hide) { win.setOpacity(0); await sleep(60); }
    srcs = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.round(d.size.width * sf), height: Math.round(d.size.height * sf) },
    });
  } catch (_) { srcs = null; } finally {
    if (hide && win && !win.isDestroyed()) win.setOpacity(1);
  }
  try {
    const s = srcs && (srcs.find((x) => x.display_id === String(d.id)) || srcs[0]);
    if (s && !s.thumbnail.isEmpty()) {
      const sz = s.thumbnail.getSize();
      const b = win.getBounds();
      const pad = 40;
      const x0 = Math.max(0, Math.round((b.x - d.bounds.x - pad) * sf));
      const x1 = Math.min(sz.width, Math.round((b.x - d.bounds.x + b.width + pad) * sf));
      const y0 = Math.max(0, Math.round((b.y - d.bounds.y) * sf));
      const y1 = Math.min(sz.height, Math.round((b.y - d.bounds.y + b.height) * sf));
      if (x1 - x0 >= 8 && y1 - y0 >= 8) {
        const crop = s.thumbnail.crop({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
        send('bg', { img: crop.toJPEG(78), ox: d.bounds.x + x0 / sf - b.x, sf, w: x1 - x0, h: y1 - y0, cover: hide ? null : cover });
        lastSnap = Date.now();
      }
    }
  } catch (_) { /* capture can fail while the screen is locked */ }
  capBusy = false;
}

// ---------- music: what Windows says is playing (system media controls) ----------
// Read in a separate process: if the Windows media module fails on this PC, only the music feature is lost.
let musicProc = null;
let musicCrashes = 0;
let smtcData = null;   // what Windows' media controls report (Spotify app, a browser, VLC ...)
let ytData = null;     // what Black's own YouTube Music window reports
const thumbs = new Map();
let sentKey = null;    // the track whose cover the renderer already has
let sentThumbKey = null;
// One source is shown: YouTube Music while it plays, otherwise the system's current media session.
const musicSource = () => (!anyMusic ? ytData : (ytData && (ytData.playing || !smtcData || !smtcData.playing) ? ytData : smtcData));
function emitMusic() {
  const c = musicSource();
  if (!c) { if (sentKey !== null) { sentKey = null; sentThumbKey = null; send('music', null); } return; }
  const out = { ...c, now: Date.now() };
  delete out.src;
  const th = thumbs.get(c.key);
  if (th && sentThumbKey !== c.key) { out.thumb = th; sentThumbKey = c.key; } else delete out.thumb;
  sentKey = c.key;
  send('music', out);
}
function startMusic() {
  if (!anyMusic || musicProc || musicCrashes >= 3) return;
  let child;
  try {
    child = require('child_process').spawn(process.execPath, [path.join(__dirname, 'helpers', 'music.js')], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
  } catch (e) { log(`music: cannot start (${e && e.message})`); return; }
  musicProc = child;
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      try {
        const o = JSON.parse(line);
        if (o && o.thumb) { o.thumb = Buffer.from(o.thumb, 'base64'); thumbs.set(o.key, o.thumb); if (thumbs.size > 6) thumbs.delete(thumbs.keys().next().value); }
        smtcData = o;
        emitMusic();
      } catch (_) { /* ignore a bad line */ }
    }
  });
  child.on('error', (e) => log(`music: ${e && e.message}`));
  child.on('exit', (code) => {
    musicProc = null;
    smtcData = null;
    emitMusic();
    if (anyMusic && code !== 0 && code !== null) { musicCrashes += 1; log(`music helper exited with ${code}`); setTimeout(startMusic, 3000); }
  });
}
app.on('before-quit', () => { try { if (musicProc) musicProc.kill(); } catch (_) { /* ignore */ } });

// ---------- YouTube Music: its own window, plays without a browser ----------
let ytWin = null;
let quitting = false;
let ytArt = '';
const YT_STATE = `(() => {
  const v = document.querySelector('video');
  const md = navigator.mediaSession && navigator.mediaSession.metadata;
  if (!v || !md || !md.title) return null;
  const a = md.artwork || [];
  return { title: md.title, artist: md.artist || '', album: md.album || '', art: a.length ? a[a.length - 1].src : '',
    playing: !v.paused && !v.ended, vol: v.volume, muted: v.muted, pos: v.currentTime || 0, dur: isFinite(v.duration) ? v.duration : 0, host: location.hostname };
})()`;
const ytCtl = (cmd) => `(async (c) => {
  const q = (sel, root) => (root || document).querySelector(sel);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const v = q('video');
  if (c === 'playpause') { if (v) { if (v.paused) v.play(); else v.pause(); } return 'pp'; }
  if (c === 'mute') { if (v) v.muted = !v.muted; return 'mute'; }
  const next = c === 'next';
  const title = () => (navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title) || '';
  // an ad is playing: next/previous are locked then, so the press skips the ad instead
  if (q('.ad-showing, .ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, ytmusic-player-bar .advertisement')) {
    const sk = q('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
    if (sk) sk.click();
    else if (v && isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration - 0.1;
    return 'ad';
  }
  const bar = q('ytmusic-player-bar') || document;
  const re = next ? /^next/i : /^(previous|prev)/i;
  const btn = q(next ? '.next-button' : '.previous-button', bar)
    || [...bar.querySelectorAll('[aria-label]')].find((e) => re.test(e.getAttribute('aria-label') || ''))
    || q(next ? '.ytp-next-button' : '.ytp-prev-button');
  const mp = document.getElementById('movie_player');
  const api = mp && (next ? mp.nextVideo : mp.previousVideo);
  const before = title();
  if (!next && v && v.currentTime > 3) v.currentTime = 0; // "previous" would only restart the song after 3 seconds
  if (btn) {
    (btn.querySelector('button') || btn).click();
    // if the page ignored the click, ask the player directly
    if (next && api) { await wait(1200); if (title() === before) { api.call(mp); return 'api'; } }
    return 'button';
  }
  if (api) { api.call(mp); return 'api'; }
  return 'none';
})(${JSON.stringify(cmd)})`;
// real equalizer: the YouTube page's audio is run through an analyser (sound passes through unchanged) and read in four bands
const YT_HOOK = `(() => {
  if (window.__isle && window.__isle.v === document.querySelector('video')) return 1;
  const v = document.querySelector('video');
  if (!v) return 0;
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    const ctx = new C();
    const src = ctx.createMediaElementSource(v);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    an.smoothingTimeConstant = 0.7;
    src.connect(an);
    an.connect(ctx.destination);
    window.__isle = { ctx, an, v, buf: new Uint8Array(an.frequencyBinCount) };
    if (ctx.resume) ctx.resume();
    return 1;
  } catch (e) { return -1; }
})()`;
const YT_LEVELS = `(() => {
  const h = window.__isle;
  if (!h) return null;
  if (h.ctx.state !== 'running') h.ctx.resume();
  h.an.getByteFrequencyData(h.buf);
  const b = h.buf;
  const avg = (a, z) => { let t = 0; for (let i = a; i < z; i++) t += b[i]; return t / ((z - a) * 255); };
  return [avg(1, 4), avg(4, 12), avg(12, 40), avg(40, 120)];
})()`;
let ytHooked = false;
const peaks = [0.25, 0.2, 0.12, 0.06]; // slow running peak per band: levels are relative to how loud that band normally is
async function pollLevels() {
  if (!ytWin || ytWin.isDestroyed() || !ytData || !ytData.playing || musicSource() !== ytData || geom.h > 80) return;
  try {
    if (!ytHooked) { ytHooked = (await ytWin.webContents.executeJavaScript(YT_HOOK, true)) === 1; if (!ytHooked) return; }
    const r = await ytWin.webContents.executeJavaScript(YT_LEVELS, true);
    if (!r) { ytHooked = false; return; }
    send('levels', r.map((v, i) => {
      peaks[i] = Math.max(v, peaks[i] * 0.992, [0.12, 0.08, 0.04, 0.02][i]);
      const n = v / peaks[i];
      return Math.min(0.9, Math.pow(n, 2.4) * 0.85);
    }));
  } catch (_) { ytHooked = false; }
}
const AD_URLS = ['*://*.doubleclick.net/*', '*://*.googlesyndication.com/*', '*://*.googleadservices.com/*', '*://*.youtube.com/api/stats/ads*',
  '*://*.youtube.com/pagead/*', '*://*.youtube.com/ptracking*', '*://*.youtube.com/get_midroll_info*'];
let adHooked = false;
function openYT() {
  if (ytWin && !ytWin.isDestroyed()) { ytWin.show(); ytWin.focus(); return; }
  if (!adHooked) {
    adHooked = true;
    session.fromPartition('persist:ytm').webRequest.onBeforeRequest({ urls: AD_URLS }, (d, cb) => cb({ cancel: adblock }));
  }
  ytWin = new BrowserWindow({
    width: 1120, height: 740, title: 'YouTube Music', autoHideMenuBar: true, backgroundColor: '#0f0f0f',
    webPreferences: { partition: 'persist:ytm', preload: path.join(__dirname, 'helpers', 'ytpreload.js'), additionalArguments: [`--isle-ad=${adblock ? 1 : 0}`], backgroundThrottling: false, autoplayPolicy: 'no-user-activation-required', sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  // present as plain Chrome (Google refuses sign-in inside windows that say "Electron")
  ytWin.webContents.setUserAgent(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`);
  ytWin.setMenuBarVisibility(false);
  ytHooked = false;
  ytWin.loadURL('https://music.youtube.com');
  ytWin.webContents.on('did-navigate', () => { ytHooked = false; });
  ytWin.webContents.on('did-navigate-in-page', () => { ytHooked = false; });
  // closing the window hides it: the music keeps playing and Black keeps showing it
  ytWin.on('close', (e) => { if (!quitting) { e.preventDefault(); ytWin.hide(); } });
}
async function pollYT() {
  if (!ytWin || ytWin.isDestroyed() || ytWin.webContents.isLoading()) return;
  let r = null;
  try { r = await ytWin.webContents.executeJavaScript(YT_STATE, true); } catch (_) { r = null; }
  if (!r) { if (ytData) { ytData = null; emitMusic(); } return; }
  const key = `yt|${r.title}|${r.artist}`;
  ytData = { key, app: r.host.startsWith('music.') ? 'YouTube Music' : 'YouTube', title: r.title, artist: r.artist, album: r.album, playing: r.playing, vol: r.vol, muted: r.muted, pos: r.pos, dur: r.dur, at: Date.now() };
  if (r.art && r.art !== ytArt) {
    ytArt = r.art;
    try {
      const res = await net.fetch(r.art);
      if (res.ok) { thumbs.set(key, Buffer.from(await res.arrayBuffer())); if (thumbs.size > 6) thumbs.delete(thumbs.keys().next().value); }
    } catch (_) { /* no cover */ }
  }
  emitMusic();
}
app.on('before-quit', () => { quitting = true; });

// ---------- clipboard watcher ----------
let lastClip = '';
function watchClipboard() {
  try { lastClip = clipboard.readText(); } catch (_) { lastClip = ''; }
  setInterval(() => {
    if (clipPaused) return;
    let t = '';
    try { t = clipboard.readText(); } catch (_) { return; }
    if (!t || t === lastClip) return;
    lastClip = t;
    if (!t.trim() || t.length > 20000) return;
    store.clips = [{ t, at: Date.now() }, ...store.clips.filter((c) => c.t !== t)].slice(0, 40);
    save();
    pushClips();
    send('flash', 'Clipped');
  }, 700);
}

// ---------- reminders ----------
function checkReminders() {
  const now = Date.now();
  const due = store.reminders.filter((r) => r.at <= now);
  if (!due.length) return;
  store.reminders = store.reminders.filter((r) => r.at > now);
  save();
  pushReminders();
  for (const r of due) {
    try { new Notification({ title: 'Reminder', body: r.text }).show(); } catch (_) { /* ignore */ }
    send('fired', r.text);
  }
}

// ---------- system stats ----------
function cpuTimes() {
  let idle = 0; let total = 0;
  for (const c of os.cpus()) {
    for (const k of Object.keys(c.times)) total += c.times[k];
    idle += c.times.idle;
  }
  return { idle, total };
}
let prevCpu = cpuTimes();
function pushStats() {
  const cur = cpuTimes();
  const dt = cur.total - prevCpu.total;
  const di = cur.idle - prevCpu.idle;
  prevCpu = cur;
  const cpu = dt > 0 ? Math.round(100 * (1 - di / dt)) : 0;
  const mem = Math.round(100 * (1 - os.freemem() / os.totalmem()));
  send('stats', { cpu, mem });
}

// ---------- tray ----------
function trayIcon() {
  const S = 32;
  const buf = Buffer.alloc(S * S * 4, 0);
  const rad = 7;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const x0 = 3; const x1 = 28; const y0 = 5; const y1 = 23;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      let ok = true;
      if (y > y1 - rad) {
        const cy = y1 - rad;
        if (x < x0 + rad) ok = (x - (x0 + rad)) ** 2 + (y - cy) ** 2 <= rad * rad;
        else if (x > x1 - rad) ok = (x - (x1 - rad)) ** 2 + (y - cy) ** 2 <= rad * rad;
      }
      if (!ok) continue;
      const i = (y * S + x) * 4;
      buf[i] = 0xff; buf[i + 1] = 0x7c; buf[i + 2] = 0x4f; buf[i + 3] = 0xff; // BGRA
    }
  }
  return nativeImage.createFromBitmap(buf, { width: S, height: S, scaleFactor: 2 });
}

function setLiveGlassPref(v) {
  liveGlassPref = !!v;
  saveMode();
  send('glass-pref', liveGlassPref);
  try { if (tray) tray.setContextMenu(buildTrayMenu()); } catch (_) { /* ignore */ }
}
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: visible ? 'Hide island' : 'Show island',
      click: () => {
        visible = !visible;
        if (visible) { if (!gameHidden) { place(); win.showInactive(); } } else { win.hide(); }
        tray.setContextMenu(buildTrayMenu());
      },
    },
    { label: 'YouTube Music', click: () => openYT() },
    {
      label: 'Live glass',
      type: 'checkbox',
      checked: liveGlassPref,
      click: (item) => setLiveGlassPref(item.checked),
    },
    { label: 'Reset island position', click: () => resetPosition() },
    {
      label: 'Hide in fullscreen apps',
      type: 'checkbox',
      checked: gameHide,
      click: (item) => { gameHide = item.checked; saveMode(); pollGame(); },
    },
    {
      label: 'Show key in fullscreen apps',
      submenu: GAME_KEYS.map((k) => ({ label: k.replace('Control', 'Ctrl'), type: 'radio', checked: gameKey === k, click: () => setGameKey(k) })),
    },
    {
      label: 'Block ads in YouTube Music',
      type: 'checkbox',
      checked: adblock,
      click: (item) => {
        adblock = item.checked;
        saveMode();
        if (ytWin && !ytWin.isDestroyed()) ytWin.webContents.executeJavaScript(`window.__isleAdOn = ${adblock}`, true).catch(() => {});
      },
    },
    {
      label: 'Also follow other music apps',
      type: 'checkbox',
      checked: anyMusic,
      click: (item) => {
        anyMusic = item.checked;
        saveMode();
        if (anyMusic) { musicCrashes = 0; startMusic(); } else { try { if (musicProc) musicProc.kill(); } catch (_) { /* ignore */ } smtcData = null; emitMusic(); }
      },
    },
    {
      label: 'Pause clipboard capture',
      type: 'checkbox',
      checked: clipPaused,
      click: (mi) => { clipPaused = mi.checked; send('clip-paused', clipPaused); },
    },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (mi) => app.setLoginItemSettings({ openAtLogin: mi.checked }),
    },
    { type: 'separator' },
    { label: 'Quit Black', click: () => app.quit() },
  ]);
}

// ---------- IPC ----------
ipcMain.on('ready', () => {
  send('layout', layout);
  pushClips();
  pushReminders();
  send('clip-paused', clipPaused);
});
ipcMain.on('set-geom', (_e, w, h, top) => {
  if ([w, h, top].every(Number.isFinite)) geom = { w, h, top };
});
ipcMain.on('set-glass', (_e, v) => {
  glassOn = !!v;
  if (glassOn && !glassLive) snapshot(true, true);
});
// live glass: the renderer follows the screen as a video while the island is closed (the small notch is painted out of each frame)
ipcMain.handle('glass-start', async () => {
  if (!liveGlassPref || !win || win.isDestroyed()) return null;
  try {
    const d = screen.getPrimaryDisplay();
    const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } });
    const src = srcs.find((x) => x.display_id === String(d.id)) || srcs[0];
    if (!src) return null;
    glassLive = true;
    const b = win.getBounds();
    return { id: src.id, sf: d.scaleFactor || 1, dw: d.size.width, dh: d.size.height, wx: b.x - d.bounds.x, wy: b.y - d.bounds.y };
  } catch (e) { log(`glass-start: ${e && e.message}`); return null; }
});
ipcMain.on('glass-stop', () => {
  glassLive = false;
  if (glassOn) snapshot(true);
});
// ---------- lyrics (LRCLIB: free, time-synced lyrics looked up by song title, artist and length) ----------
const lyricCache = new Map();
const cleanTitle = (t) => String(t || '')
  .replace(/^\s*\d{1,3}\s*[-.]\s+/, '')
  .replace(/\s*[(\[][^)\]]*(official|lyric|audio|video|visuali[sz]er|remaster|live|\bhd\b|\bhq\b|\bmv\b)[^)\]]*[)\]]/gi, '')
  .replace(/\s+-\s+(official|lyric).*$/i, '')
  .trim();
const cleanArtist = (a) => String(a || '').replace(/\s*-\s*Topic$/i, '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/i)[0].trim();
function parseLrc(txt) {
  const out = [];
  for (const line of String(txt || '').split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) out.push([Number(m[1]) * 60 + Number(m[2]), text]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}
async function lrcGet(pathAndQuery) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await net.fetch(`https://lrclib.net/api/${pathAndQuery}`, { headers: { 'User-Agent': 'Black-Windows/1.0 (notch overlay)' }, signal: ctl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) { return null; } finally { clearTimeout(timer); }
}
ipcMain.handle('lyrics', async (_e, q) => {
  const title = cleanTitle(q && q.title);
  const artist = cleanArtist(q && q.artist);
  const dur = Math.round((q && q.dur) || 0);
  if (!title) return { none: true };
  const key = `${artist}|${title}|${dur}`;
  if (lyricCache.has(key)) return lyricCache.get(key);
  const enc = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  let hit = await lrcGet(`get?${enc({ track_name: title, artist_name: artist, album_name: q.album, duration: dur })}`);
  if (!hit || (!hit.syncedLyrics && !hit.plainLyrics)) hit = await lrcGet(`get?${enc({ track_name: title, artist_name: artist, duration: dur })}`);
  if (!hit || (!hit.syncedLyrics && !hit.plainLyrics)) {
    const list = (await lrcGet(`search?${enc({ track_name: title, artist_name: artist })}`)) || (await lrcGet(`search?${enc({ q: `${title} ${artist}` })}`)) || [];
    const ok = list.filter((x) => x && (x.syncedLyrics || x.plainLyrics));
    const near = ok.filter((x) => !dur || !x.duration || Math.abs(x.duration - dur) <= 6);
    hit = (near.length ? near : ok).sort((x, y) => (y.syncedLyrics ? 1 : 0) - (x.syncedLyrics ? 1 : 0))[0] || null;
  }
  const res = !hit ? { none: true } : {
    synced: hit.syncedLyrics ? parseLrc(hit.syncedLyrics) : null,
    plain: hit.plainLyrics || null,
    instrumental: !!hit.instrumental,
  };
  if (!hit && lyricCache.size < 200) lyricCache.set(key, res); else if (hit) lyricCache.set(key, res);
  return res;
});
ipcMain.on('yt-open', () => openYT());
ipcMain.on('music-cmd', (_e, cmd) => {
  if (!['playpause', 'next', 'prev'].includes(cmd)) return;
  if (musicSource() === ytData && ytData && ytWin && !ytWin.isDestroyed()) {
    ytWin.webContents.executeJavaScript(ytCtl(cmd), true).then((r) => { if (r === 'none') log(`youtube: no ${cmd} control found`); else log(`youtube ${cmd}: ${r}`); setTimeout(pollYT, 300); }).catch((e) => log(`youtube ${cmd}: ${e && e.message}`));
    return;
  }
  if (!anyMusic || !musicProc || !musicProc.stdin || !musicProc.stdin.writable) return;
  try { musicProc.stdin.write(`${cmd}\n`); } catch (_) { /* ignore */ }
});
// volume of the YouTube Music player only (the Windows system volume is not touched)
ipcMain.on('music-vol', (_e, f) => {
  if (!Number.isFinite(f) || musicSource() !== ytData || !ytData || !ytWin || ytWin.isDestroyed()) return;
  const x = Math.min(1, Math.max(0, f));
  ytWin.webContents.executeJavaScript(`((f) => { const v = document.querySelector('video'); const mp = document.getElementById('movie_player');
    if (mp && mp.setVolume) { mp.setVolume(Math.round(f * 100)); if (f > 0 && mp.unMute) mp.unMute(); }
    if (v) { v.volume = f; if (f > 0) v.muted = false; } return 1; })(${x})`, true)
    .then(() => setTimeout(pollYT, 250)).catch((e) => log(`youtube volume: ${e && e.message}`));
});
ipcMain.on('music-seek', (_e, f) => {
  if (!Number.isFinite(f) || musicSource() !== ytData || !ytData || !ytWin || ytWin.isDestroyed()) return;
  const x = Math.min(1, Math.max(0, f));
  ytWin.webContents.executeJavaScript(`((f) => { const v = document.querySelector('video'); if (!v || !isFinite(v.duration) || v.duration <= 0) return 0; v.currentTime = f * v.duration; return 1; })(${x})`, true)
    .then(() => setTimeout(pollYT, 250)).catch((e) => log(`youtube seek: ${e && e.message}`));
});
ipcMain.on('set-live', (_e, v) => {
  if (!!v === live) return;
  live = !!v;
  saveMode();
  app.relaunch();
  app.exit(0);
});
// the island's outline as rows [y, x0, x1, y, x0, x1, ...]; consecutive identical rows are merged into one rectangle
ipcMain.on('set-shape', (_e, flat) => {
  if (!live || !win || win.isDestroyed() || !Array.isArray(flat)) return;
  const rects = [];
  for (let i = 0; i + 2 < flat.length; i += 3) {
    const y = flat[i] | 0, x0 = flat[i + 1] | 0, x1 = flat[i + 2] | 0;
    if (x1 <= x0) continue;
    const r = rects[rects.length - 1];
    if (r && r.x === x0 && r.width === x1 - x0 && r.y + r.height === y) r.height += 1;
    else rects.push({ x: x0, y, width: x1 - x0, height: 1 });
  }
  if (rects.length) { try { win.setShape(rects); } catch (_) { /* ignore */ } }
});
ipcMain.handle('snap', async () => { await snapshot(); });
ipcMain.handle('login-get', () => app.getLoginItemSettings().openAtLogin);
ipcMain.on('login-set', (_e, v) => {
  app.setLoginItemSettings({ openAtLogin: !!v });
  if (tray) tray.setContextMenu(buildTrayMenu());
});
ipcMain.on('clip-copy', (_e, t) => {
  if (typeof t !== 'string') return;
  lastClip = t;
  clipboard.writeText(t);
  store.clips = [{ t, at: Date.now() }, ...store.clips.filter((c) => c.t !== t)].slice(0, 40);
  save();
  pushClips();
});
ipcMain.on('clip-del', (_e, i) => {
  if (i >= 0 && i < store.clips.length) { store.clips.splice(i, 1); save(); pushClips(); }
});
ipcMain.on('clip-clear', () => { store.clips = []; save(); pushClips(); });
ipcMain.on('clip-pause', (_e, v) => {
  clipPaused = !!v;
  if (tray) tray.setContextMenu(buildTrayMenu());
});
ipcMain.on('rem-add', (_e, text, at) => {
  if (typeof text !== 'string' || !text.trim() || !Number.isFinite(at)) return;
  store.reminders.push({ id: `${Date.now()}${Math.floor(Math.random() * 1000)}`, text: text.trim().slice(0, 200), at });
  store.reminders.sort((a, b) => a.at - b.at);
  save();
  pushReminders();
});
ipcMain.on('rem-del', (_e, id) => {
  store.reminders = store.reminders.filter((r) => r.id !== id);
  save();
  pushReminders();
});
ipcMain.on('notify', (_e, title, body) => {
  try { new Notification({ title: String(title), body: String(body) }).show(); } catch (_) { /* ignore */ }
});

// ---------- lifecycle ----------
app.on('second-instance', () => { send('tab', 'home'); });

app.whenReady().then(() => {
  load();
  createWindow();
  tray = new Tray(trayIcon());
  tray.setToolTip('Black');
  tray.setContextMenu(buildTrayMenu());

  globalShortcut.register('Control+Alt+I', () => { if (gameHidden) gamePeek(); else send('toggle'); });
  globalShortcut.register('Control+Alt+V', () => send('tab', 'shelf'));
  globalShortcut.register('Control+Alt+F', () => send('tab', 'timer'));
  globalShortcut.register('Control+Alt+A', () => { if (!gameHidden) send('tab', 'apps'); });

  screen.on('display-metrics-changed', () => win && place());
  screen.on('display-added', () => win && place());
  screen.on('display-removed', () => win && place());

  try { fsCheck = require('./helpers/fsdetect')(screen, process.pid, log); } catch (e) { log(`fullscreen detection: ${e && e.message}`); }
  try { winApi = require('./helpers/winlist')(process.pid, log); } catch (e) { log(`window list: ${e && e.message}`); }
  setInterval(pollGame, 600);
  setInterval(pollApps, 1000);
  setInterval(pollHover, 40);
  startMusic();
  setInterval(pollYT, 1000);
  setInterval(pollLevels, 70);
  setInterval(checkReminders, 1000);
  setInterval(pushStats, 2000);
  watchClipboard();
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
