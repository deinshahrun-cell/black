const { contextBridge, ipcRenderer } = require('electron');

const send = (ch, ...a) => ipcRenderer.send(ch, ...a);
const CHANNELS = ['hover', 'blur', 'toggle', 'tab', 'stats', 'clips', 'reminders', 'fired', 'flash', 'clip-paused', 'bg', 'music', 'levels', 'glass-pref', 'game', 'peek'];

contextBridge.exposeInMainWorld('isle', {
  ready: () => send('ready'),
  snap: () => ipcRenderer.invoke('snap'),
  lyrics: (q) => ipcRenderer.invoke('lyrics', q),
  setGlass: (v) => send('set-glass', !!v),
  glassStart: () => ipcRenderer.invoke('glass-start'),
  glassStop: () => send('glass-stop'),
  ytOpen: () => send('yt-open'),
  musicCmd: (c) => send('music-cmd', String(c)),
  musicSeek: (f) => send('music-seek', Number(f)),
  musicVol: (f) => send('music-vol', Number(f)),
  setLive: (v) => send('set-live', !!v),
  setShape: (a) => send('set-shape', a),
  setGeom: (w, h, top) => send('set-geom', w, h, top),
  getLogin: () => ipcRenderer.invoke('login-get'),
  setLogin: (v) => send('login-set', !!v),
  copyClip: (t) => send('clip-copy', String(t)),
  delClip: (i) => send('clip-del', i | 0),
  clearClips: () => send('clip-clear'),
  pauseClips: (v) => send('clip-pause', !!v),
  addReminder: (text, at) => send('rem-add', String(text), Number(at)),
  delReminder: (id) => send('rem-del', String(id)),
  notify: (title, body) => send('notify', String(title), String(body)),
  on: (ch, cb) => {
    if (CHANNELS.includes(ch)) ipcRenderer.on(ch, (_e, ...a) => cb(...a));
  },
});
