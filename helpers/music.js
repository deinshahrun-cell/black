// Runs in its own process, so a failure in the Windows media module can never take Black down.
let SMTC = null;
try { SMTC = require('@coooookies/windows-smtc-monitor').SMTCMonitor; } catch (_) { SMTC = null; }
// media keys (the same ones on a keyboard) so Black can play, pause and skip in any player, Spotify Web Player included
let keyEvent = null;
try {
  const koffi = require('koffi');
  keyEvent = koffi.load('user32.dll').func('void keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)');
} catch (_) { keyEvent = null; }
if (!SMTC && !keyEvent) process.exit(3);
const VK = { playpause: 0xB3, next: 0xB0, prev: 0xB1 };
function press(cmd) {
  const vk = VK[cmd];
  if (!vk || !keyEvent) return;
  try { keyEvent(vk, 0, 1, 0); keyEvent(vk, 0, 3, 0); } catch (_) { /* ignore */ }
  setTimeout(poll, 350);
  setTimeout(poll, 1200);
}
let inbuf = '';
process.stdin.on('data', (d) => {
  inbuf += d.toString('utf8');
  let i;
  while ((i = inbuf.indexOf('\n')) >= 0) { press(inbuf.slice(0, i).trim()); inbuf = inbuf.slice(i + 1); }
});
process.stdin.on('end', () => process.exit(0));
let key = '';
let thumbSent = false;
let none = false;
const out = (o) => { try { process.stdout.write(JSON.stringify(o) + '\n'); } catch (_) { /* ignore */ } };
function poll() {
  if (!SMTC) return;
  let m = null;
  try { m = SMTC.getCurrentMediaSession(); } catch (_) { return; }
  if (!m || !m.media || (!m.media.title && !m.media.artist)) {
    if (!none) { none = true; key = ''; out(null); }
    return;
  }
  none = false;
  const md = m.media;
  const k = `${m.sourceAppId}|${md.title}|${md.artist}|${md.albumTitle}`;
  if (k !== key) { key = k; thumbSent = false; }
  const o = {
    key: k,
    app: String(m.sourceAppId || '').replace(/\.exe$/i, ''),
    title: md.title || '',
    artist: md.artist || md.albumArtist || '',
    album: md.albumTitle || '',
    playing: !!(m.playback && m.playback.playbackStatus === 4),
    pos: m.timeline ? m.timeline.position : 0,
    dur: m.timeline ? m.timeline.duration : 0,
    at: m.lastUpdatedTime || Date.now(),
    now: Date.now(),
  };
  if (!thumbSent && md.thumbnail && md.thumbnail.length > 64) { o.thumb = Buffer.from(md.thumbnail).toString('base64'); thumbSent = true; }
  out(o);
}
poll();
setInterval(poll, 2000);
