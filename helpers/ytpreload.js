// Runs inside the YouTube Music window before the page starts. It puts the ad blocker into the page itself.
const { webFrame } = require('electron');

function adBlocker(on) {
  if (window.__isleAd) { window.__isleAdOn = on; return; }
  window.__isleAd = 1;
  window.__isleAdOn = on;
  const KEYS = ['adPlacements', 'playerAds', 'adSlots'];

  // 1) take the ad breaks out of the player data before the player ever sees them
  const strip = (o) => {
    try {
      if (!window.__isleAdOn || !o || typeof o !== 'object') return o;
      for (const k of KEYS) if (k in o) o[k] = [];
      if ('adBreakHeartbeatParams' in o) delete o.adBreakHeartbeatParams;
      if (o.playerResponse && typeof o.playerResponse === 'object') strip(o.playerResponse);
    } catch (_) { /* ignore */ }
    return o;
  };
  const jp = JSON.parse;
  JSON.parse = function () { return strip(jp.apply(this, arguments)); };
  try {
    const rj = Response.prototype.json;
    Response.prototype.json = function () { return rj.apply(this, arguments).then(strip); };
  } catch (_) { /* ignore */ }
  try {
    let v;
    Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, get() { return v; }, set(x) { v = strip(x); } });
  } catch (_) { /* ignore */ }

  // 2) if an ad still gets through: skip it, or mute it and run it out at top speed, then put everything back
  const AD = '.ad-showing, .ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, ytmusic-player-bar .advertisement';
  const SKIP = '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-container button';
  let saved = null;
  setInterval(() => {
    const v = document.querySelector('video');
    if (!v) return;
    const ad = window.__isleAdOn && document.querySelector(AD);
    if (ad) {
      if (!saved) saved = { muted: v.muted, rate: v.playbackRate };
      v.muted = true;
      try { v.playbackRate = 16; } catch (_) { /* ignore */ }
      const sk = document.querySelector(SKIP);
      if (sk) sk.click();
      else if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2) { try { v.currentTime = v.duration - 0.1; } catch (_) { /* ignore */ } }
      if (v.paused) { try { v.play(); } catch (_) { /* ignore */ } }
    } else if (saved) {
      v.muted = saved.muted;
      try { v.playbackRate = saved.rate; } catch (_) { /* ignore */ }
      saved = null;
    }
  }, 250);

  // 3) hide the leftover banners and upsells
  const css = 'ytmusic-mealbar-promo-renderer, ytmusic-statement-banner-renderer, .ytp-ad-overlay-container, .ytp-ad-image-overlay, .ytp-ad-text-overlay { display: none !important; }';
  const addCss = () => { if (document.getElementById('isle-ad-css') || !document.head) return; const s = document.createElement('style'); s.id = 'isle-ad-css'; s.textContent = css; document.head.appendChild(s); };
  document.addEventListener('DOMContentLoaded', addCss);
  setInterval(addCss, 2000);
}

if (process.isMainFrame) {
  const on = !process.argv.includes('--isle-ad=0');
  webFrame.executeJavaScript(`(${adBlocker.toString()})(${on})`);
}
