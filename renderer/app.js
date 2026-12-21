(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  const dayKey = () => new Date().toDateString();
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  // ================= icons (Remix Icon, Apache-2.0) =================
  const ALIAS = { clock: 'home', tray: 'shelf', cal: 'calendar', gear: 'settings', x: 'close', left: 'chevron-left', right: 'chevron-right' };
  const icon = (n, s = 18) => {
    const i = window.ICONS[ALIAS[n] || n] || window.ICONS.close;
    return `<svg class="ic" width="${s}" height="${s}" viewBox="${i.vb}">${i.d}</svg>`;
  };
  $$('[data-icon]').forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, Number(el.dataset.size) || 18)));

  // ================= settings =================
  let cfg = { theme: 'black', clock: '12' };
  try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem('isle.cfg') || '{}') }; } catch (_) { /* ignore */ }
  const island = $('#island');
  if (cfg.theme === 'live') cfg.theme = 'glass';
  function applyCfg() {
    document.body.classList.toggle('glass', cfg.theme === 'glass');
    document.body.classList.toggle('clear', cfg.theme === 'clear');
    document.body.classList.toggle('live', cfg.theme === 'live');
    isle.setGlass(cfg.theme === 'glass' || cfg.theme === 'clear');
    if (typeof syncLive === 'function') syncLive();
    isle.setLive(cfg.theme === 'live');
    $$('#segTheme button').forEach((b) => b.classList.toggle('on', b.dataset.v === cfg.theme));
    $$('#segClock button').forEach((b) => b.classList.toggle('on', b.dataset.v === cfg.clock));
    try { localStorage.setItem('isle.cfg', JSON.stringify(cfg)); } catch (_) { /* ignore */ }
    tickClock(true);
  }
  $$('#segTheme button').forEach((b) => b.addEventListener('click', () => { cfg.theme = b.dataset.v; applyCfg(); }));
  $$('#segClock button').forEach((b) => b.addEventListener('click', () => { cfg.clock = b.dataset.v; applyCfg(); }));
  const swLogin = $('#swLogin');
  isle.getLogin().then((v) => swLogin.classList.toggle('on', !!v)).catch(() => {});
  swLogin.addEventListener('click', () => { const v = !swLogin.classList.contains('on'); swLogin.classList.toggle('on', v); isle.setLogin(v); });

  // ================= spring-driven geometry =================
  class Spring {
    constructor(v, k = 155, c = 18) { this.v = v; this.t = v; this.x = 0; this.k = k; this.c = c; }
    settled() { return Math.abs(this.v - this.t) < 0.25 && Math.abs(this.x) < 2; }
    step(dt) {
      let rem = Math.min(Math.max(dt, 0), 0.25);
      while (rem > 0 && !this.settled()) {
        const h = Math.min(rem, 1 / 240);
        this.x += (-this.k * (this.v - this.t) - this.c * this.x) * h;
        this.v += this.x * h;
        rem -= h;
      }
      if (this.settled()) { this.v = this.t; this.x = 0; return true; }
      return false;
    }
  }
  const WINW = 820;
  const WINH = 290;
  const GENTLE = [155, 25];
  const OPENP = { w: 724, h: 236, top: 10, r: 34 }; // expanded: a floating card, detached from the screen edge
  const ALERT = { w: 404, h: 66, top: 10, r: 33 };
  const signs = { l: false, r: false, wide: false };
  const compactTarget = () => {
    const w = 152 + (signs.l ? 26 : 0) + (signs.r ? (signs.wide ? 60 : 26) : 0);
    return { w: Math.ceil(w / 2) * 2, h: 32, s: 10, rb: 16 };
  };
  let layout = { flip: false, float: false }; // where the island sits: flipped = on the lower half (opens upwards), float = away from the screen edge
  const C0 = compactTarget();
  // the notch (resting and open island): width, height, shoulder and bottom-corner radius
  const gN = { w: new Spring(C0.w), h: new Spring(C0.h), s: new Spring(C0.s, ...GENTLE), rb: new Spring(C0.rb, ...GENTLE) };
  // the alert pill: starts from the notch's shape and drops below it
  const TUCK = 16; // at rest the pill hides TUCK px above the screen edge, so it looks like the notch and can grow out of it
  const gP = { w: new Spring(C0.w), h: new Spring(C0.h + TUCK), top: new Spring(-TUCK, ...GENTLE), r: new Spring(C0.rb, ...GENTLE) };
  let pillShown = false;
  const pill = $('#pill');
  const shN = $('#shN');
  const rimSvg = $('#rimN');
  const rimPath = $('#rimPath');
  const rimGlow = $('#rimGlow');
  const glassCanvas = $('#glassBg');
  const glassCanvasP = $('#glassBgP');
  glassCanvas.width = WINW; glassCanvas.height = WINH;
  glassCanvasP.width = WINW; glassCanvasP.height = WINH;
  const r2 = (n) => Math.round(n * 100) / 100;

  // The notch's outline: flat on the screen's top edge, concave shoulders of radius s, rounded bottom corners rb.
  function notchPath(W, h, s, rb) {
    if (s < 0.5) return `M0 0H${r2(W)}V${r2(h - rb)}A${r2(rb)} ${r2(rb)} 0 0 1 ${r2(W - rb)} ${r2(h)}H${r2(rb)}A${r2(rb)} ${r2(rb)} 0 0 1 0 ${r2(h - rb)}Z`;
    return `M0 0H${r2(W)}A${r2(s)} ${r2(s)} 0 0 0 ${r2(W - s)} ${r2(s)}V${r2(h - rb)}A${r2(rb)} ${r2(rb)} 0 0 1 ${r2(W - s - rb)} ${r2(h)}H${r2(s + rb)}A${r2(rb)} ${r2(rb)} 0 0 1 ${r2(s)} ${r2(h - rb)}V${r2(s)}A${r2(s)} ${r2(s)} 0 0 0 0 0Z`;
  }
  // The outline mirrored top to bottom, for an island docked to the bottom edge.
  function mirrorPath(d, h) {
    return d.replace(/([MHVAZ])([^MHVAZ]*)/g, (_, c, args) => {
      const n = args.trim() ? args.trim().split(/[\s,]+/).map(Number) : [];
      if (c === 'M') return `M${n[0]} ${r2(h - n[1])}`;
      if (c === 'V') return `V${r2(h - n[0])}`;
      if (c === 'A') return `A${n[0]} ${n[1]} 0 0 ${n[4] ? 0 : 1} ${n[5]} ${r2(h - n[6])}`;
      return c + args;
    });
  }
  // A plain rounded rectangle: the island away from the screen edge.
  function rrectPath(W, h, rt, rb) {
    return `M${r2(rt)} 0H${r2(W - rt)}A${r2(rt)} ${r2(rt)} 0 0 1 ${r2(W)} ${r2(rt)}V${r2(h - rb)}A${r2(rb)} ${r2(rb)} 0 0 1 ${r2(W - rb)} ${r2(h)}H${r2(rb)}A${r2(rb)} ${r2(rb)} 0 0 1 0 ${r2(h - rb)}V${r2(rt)}A${r2(rt)} ${r2(rt)} 0 0 1 ${r2(rt)} 0Z`;
  }
  // The same outline without the top edge, for the lit rim.
  function rimOutline(W, h, s, rb) {
    return `M0 0A${r2(s)} ${r2(s)} 0 0 1 ${r2(s)} ${r2(s)}V${r2(h - rb)}A${r2(rb)} ${r2(rb)} 0 0 0 ${r2(s + rb)} ${r2(h)}H${r2(W - s - rb)}A${r2(rb)} ${r2(rb)} 0 0 0 ${r2(W - s)} ${r2(h - rb)}V${r2(s)}A${r2(s)} ${r2(s)} 0 0 1 ${r2(W)} 0`;
  }
  // Live look: the window itself is cut to the island's outline (rows of x-ranges), so Windows' blur only shows inside it.
  function shapeRows() {
    const rows = [];
    const sq = (n) => Math.sqrt(Math.max(0, n));
    if (pillShown) {
      const w = gP.w.v, h = gP.h.v, top = gP.top.v, r = Math.min(Math.max(0, gP.r.v), h / 2, w / 2);
      const x0 = (WINW - w) / 2;
      for (let y = Math.max(0, Math.floor(top)); y < Math.ceil(top + h); y++) {
        const yc = y + 0.5 - top;
        let inset = 0;
        if (yc < r) inset = r - sq(r * r - (r - yc) * (r - yc));
        else if (yc > h - r) inset = r - sq(r * r - (yc - (h - r)) * (yc - (h - r)));
        rows.push(y, Math.ceil(x0 + inset), Math.floor(x0 + w - inset));
      }
    } else {
      const s = Math.max(0, gN.s.v), rb = Math.max(0, gN.rb.v), h = gN.h.v;
      const W = gN.w.v + 2 * s;
      const x0 = (WINW - W) / 2;
      for (let y = 0; y < Math.ceil(h); y++) {
        const yc = y + 0.5;
        let l = s;
        if (yc < s) l = sq(s * s - (s - yc) * (s - yc));
        else if (yc > h - rb) l = s + rb - sq(rb * rb - (yc - (h - rb)) * (yc - (h - rb)));
        rows.push(y, Math.ceil(x0 + l), Math.floor(x0 + W - l));
      }
    }
    return rows;
  }
  let raf = 0;
  let last = 0;
  function paint() {
    const fl = layout.float;
    const s = fl ? 0 : Math.max(0, gN.s.v);
    const rb = Math.max(0, gN.rb.v);
    const W = gN.w.v + 2 * s;
    const h = gN.h.v;
    island.style.width = `${W}px`;
    island.style.height = `${h}px`;
    island.style.setProperty('--bw', `${gN.w.v}px`);
    const outline = fl ? rrectPath(W, h, rb, rb) : (layout.flip ? mirrorPath(notchPath(W, h, s, rb), h) : notchPath(W, h, s, rb));
    island.style.clipPath = `path('${outline}')`;
    rimSvg.setAttribute('width', W);
    rimSvg.setAttribute('height', h);
    const rd = fl ? rrectPath(W, h, rb, rb) : rimOutline(W, h, s, rb);
    rimPath.setAttribute('d', rd);
    rimGlow.setAttribute('d', rd);
    shN.style.width = `${gN.w.v}px`;
    shN.style.height = `${h}px`;
    shN.style.borderRadius = fl ? `${rb}px` : (layout.flip ? `${rb}px ${rb}px 0 0` : `0 0 ${rb}px ${rb}px`);
    glassCanvas.style.transform = `translate(${-(WINW - W) / 2}px, ${layout.flip ? -(WINH - h) : 0}px)`;
    pill.style.width = `${gP.w.v}px`;
    pill.style.height = `${gP.h.v}px`;
    if (layout.flip) { pill.style.top = 'auto'; pill.style.bottom = `${gP.top.v}px`; } else { pill.style.bottom = 'auto'; pill.style.top = `${gP.top.v}px`; }
    pill.style.borderRadius = `${Math.max(0, gP.r.v)}px`;
    glassCanvasP.style.transform = `translate(${-(WINW - gP.w.v) / 2}px, ${layout.flip ? -(WINH - gP.top.v - gP.h.v) : -gP.top.v}px)`;
    if (cfg.theme === 'live') isle.setShape(shapeRows());
  }
  function frame(now) {
    raf = 0;
    const dt = (now - last) / 1000;
    last = now;
    let moving = false;
    for (const g of [gN, gP]) for (const k of Object.keys(g)) if (!g[k].step(dt)) moving = true;
    if (pillShown && state === 'compact'
        && Math.abs(gP.w.v - gP.w.t) < 3 && Math.abs(gP.h.v - gP.h.t) < 3 && Math.abs(gP.top.v - gP.top.t) < 1.5 && Math.abs(gP.r.v - gP.r.t) < 3) {
      showPill(false);
      gN.s.v = 0; gN.s.x = 0; // the notch's shoulders flare out after the swap
      moving = true;
    }
    paint();
    if (moving) raf = requestAnimationFrame(frame);
    else { clearTimeout(lensTimer); lensTimer = setTimeout(lensOn, 90); }
  }
  function kick() { lensOff(); if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  // liquid-glass lensing: near the edge the backdrop is pulled in from outside the island, as if the glass bent the light.
  // It is built for the settled shape only, so nothing extra runs while the island animates.
  const lensN = $('#lmN');
  const lensP = $('#lmP');
  function lensMap(bx, by, bw, bh, r) {
    const MW = 205, MH = 73, bevel = 22;
    const c = document.createElement('canvas');
    c.width = MW; c.height = MH;
    const g = c.getContext('2d');
    const im = g.createImageData(MW, MH);
    const d = im.data;
    const cx = bx + bw / 2, cy = by + bh / 2, hw = bw / 2, hh = bh / 2;
    r = Math.min(r, hw, hh);
    for (let y = 0; y < MH; y++) {
      for (let x = 0; x < MW; x++) {
        const px = x * 4 + 2, py = y * 4 + 2;
        const qx = Math.abs(px - cx) - (hw - r), qy = Math.abs(py - cy) - (hh - r);
        const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
        const sdf = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
        let R = 128, G = 128;
        if (sdf < 0 && sdf > -bevel) {
          const m = Math.pow(1 + sdf / bevel, 2.2);
          let nx, ny;
          if (qx > 0 || qy > 0) { const l = Math.hypot(ox, oy) || 1; nx = Math.sign(px - cx) * ox / l; ny = Math.sign(py - cy) * oy / l; }
          else if (qx > qy) { nx = Math.sign(px - cx); ny = 0; } else { nx = 0; ny = Math.sign(py - cy); }
          let vx = nx * m, vy = ny * m;
          const reach = 17; // = half the filter scale
          if (vy < 0) vy *= Math.min(1, Math.max(0, (py - 2) / (-vy * reach)));
          if (vy > 0) vy *= Math.min(1, Math.max(0, (290 - 2 - py) / (vy * reach)));
          if (vx < 0) vx *= Math.min(1, Math.max(0, (px - 2) / (-vx * reach)));
          if (vx > 0) vx *= Math.min(1, Math.max(0, (820 - 2 - px) / (vx * reach)));
          R = 128 + 127 * vx; G = 128 + 127 * vy;
        }
        const i = (y * MW + x) * 4;
        d[i] = R; d[i + 1] = G; d[i + 2] = 128; d[i + 3] = 255;
      }
    }
    g.putImageData(im, 0, 0);
    return c.toDataURL('image/png');
  }
  let lensTimer = 0;
  function lensOff() {
    clearTimeout(lensTimer);
    glassCanvas.style.filter = '';
    glassCanvasP.style.filter = '';
  }
  function lensOn() {
    if (cfg.theme !== 'glass' && cfg.theme !== 'clear') return;
    if (pillShown) {
      const w = gP.w.v, h = gP.h.v;
      lensP.setAttribute('href', lensMap((WINW - w) / 2, layout.flip ? WINH - gP.top.v - h : gP.top.v, w, h, gP.r.v));
      glassCanvasP.style.filter = 'url(#lensP)';
    } else {
      const w = gN.w.v, h = gN.h.v;
      const ext = layout.float ? 0 : 200; // docked: the shape continues past the screen edge
      lensN.setAttribute('href', lensMap((WINW - w) / 2, layout.flip ? WINH - h : -ext, w, h + ext, gN.rb.v));
      glassCanvas.style.filter = 'url(#lensN)';
    }
  }
  let state = 'compact';
  function setState(st) {
    state = st;
    const c = compactTarget();
    gN.w.t = c.w; gN.h.t = c.h; gN.s.t = layout.float ? 0 : c.s; gN.rb.t = c.rb;
    if (st === 'alert') {
      gP.w.t = ALERT.w; gP.h.t = ALERT.h; gP.top.t = ALERT.top; gP.r.t = ALERT.r;
    } else if (st === 'open') {
      gP.w.t = OPENP.w; gP.h.t = OPENP.h; gP.top.t = OPENP.top; gP.r.t = OPENP.r;
    } else {
      gP.w.t = c.w; gP.h.t = c.h + TUCK; gP.top.t = -TUCK; gP.r.t = c.rb;
    }
    island.dataset.state = st;
    pill.dataset.k = st;
    if (st !== 'compact') showPill(true); // the notch hands over to the pill at once (same silhouette); the pill swaps back when it has shrunk home
    if (st === 'alert') isle.setGeom(ALERT.w, ALERT.h, ALERT.top);
    else if (st === 'open') isle.setGeom(OPENP.w, OPENP.h, OPENP.top);
    else isle.setGeom(c.w, c.h, 0);
    kick();
  }
  function showPill(v) {
    pillShown = v;
    pill.classList.toggle('show', v);
    island.classList.toggle('hide', v);
    shN.classList.toggle('off', v);
  }
  const refreshCompact = () => { if (state !== 'open') setState(state); };

  // ================= glass: the screen behind, blurred =================
  const gctx = glassCanvas.getContext('2d');
  const gctxP = glassCanvasP.getContext('2d');
  const PAD = 40;
  const tmpC = document.createElement('canvas');
  tmpC.width = WINW + 2 * PAD;
  tmpC.height = WINH + PAD;
  // when the island sits on the lower half it is mirrored top to bottom, so the picture is mirrored while it is worked on (the notch is then at the top, as in the code below) and back again at the end
  const mirror = (ctx, y0, y1, fn) => { if (!layout.flip) { fn(); return; } ctx.save(); ctx.translate(0, y0 + y1); ctx.scale(1, -1); fn(); ctx.restore(); };
  isle.on('bg', async ({ img, ox, sf, w, h, cover }) => {
    if (cfg.theme !== 'glass' && cfg.theme !== 'clear') return;
    if (live.on) return; // the live picture is newer
    let bmp;
    try { bmp = await createImageBitmap(new Blob([img], { type: 'image/jpeg' })); } catch (_) { return; }
    const t = tmpC.getContext('2d');
    t.clearRect(0, 0, tmpC.width, tmpC.height);
    mirror(t, PAD, PAD + h / sf, () => t.drawImage(bmp, 0, 0, w, h, ox + PAD, PAD, w / sf, h / sf));
    if (cover) {
      // the capture contains the small notch / alert pill: fill that patch from the pixels either side of it
      const m = 14;
      const px = Math.max(0, Math.floor((WINW - cover.w) / 2 - m));
      const pw = Math.min(WINW - px, Math.ceil(cover.w + 2 * m));
      const py = Math.max(0, cover.top - 10);
      const ph = Math.ceil(cover.top + cover.h + 14 - py);
      const X = px + PAD;
      const Y = py + PAD;
      const half = Math.floor(pw / 2);
      t.drawImage(tmpC, X - 4, Y, 3, ph, X, Y, half, ph);
      t.drawImage(tmpC, X + pw + 1, Y, 3, ph, X + half, Y, pw - half, ph);
    }
    t.drawImage(tmpC, 0, PAD, tmpC.width, 1, 0, 0, tmpC.width, PAD); // the screen's top row carried up, so the blur has no dark edge
    gctx.clearRect(0, 0, WINW, WINH);
    gctx.filter = cfg.theme === 'clear' ? 'blur(9px) brightness(.95) saturate(1.7) contrast(1.04)' : 'blur(10px) brightness(.8) saturate(1.8) contrast(1.05)';
    mirror(gctx, 0, WINH, () => gctx.drawImage(tmpC, -PAD, -PAD));
    gctx.filter = 'none';
    gctxP.clearRect(0, 0, WINW, WINH);
    gctxP.drawImage(glassCanvas, 0, 0);
    bmp.close();
  });


  // ---------- live glass: the screen behind the island follows as a video, so there is nothing to wait for ----------
  const LS = 3; // the blur is done at 1/3 size: cheap, and it looks the same
  const lowA = document.createElement('canvas');
  lowA.width = Math.ceil((WINW + 2 * PAD) / LS); lowA.height = Math.ceil((WINH + PAD) / LS);
  const lowB = document.createElement('canvas');
  lowB.width = lowA.width; lowB.height = lowA.height;
  const live = { on: false, starting: false, video: null, stream: null, info: null, timer: 0 };
  function liveFrame() {
    const v = live.video; const i = live.info;
    if (!v || !i || v.readyState < 2 || !v.videoWidth) return false;
    const kx = v.videoWidth / i.dw; const ky = v.videoHeight / i.dh;
    const sx0 = Math.max(0, i.wx - PAD); const sx1 = Math.min(i.dw, i.wx + WINW + PAD);
    const wy = Math.max(0, Math.min(i.wy, i.dh - WINH)); // the island's own window: its picture of the screen, mirrored when the island is flipped
    const a = lowA.getContext('2d');
    a.clearRect(0, 0, lowA.width, lowA.height);
    mirror(a, PAD / LS, (PAD + WINH) / LS, () => a.drawImage(v, sx0 * kx, wy * ky, (sx1 - sx0) * kx, WINH * ky, (sx0 - i.wx + PAD) / LS, PAD / LS, (sx1 - sx0) / LS, WINH / LS));
    // the capture contains the small resting notch: fill that patch from the pixels either side of it
    const m = 14;
    const cx = (WINW - gN.w.v) / 2 - m;
    const X = (cx + PAD) / LS; const W = (gN.w.v + 2 * m) / LS;
    const Y = PAD / LS; const H = (gN.h.v + m) / LS;
    const X0 = Math.max(2, Math.floor(X)); const X1 = Math.min(lowA.width - 3, Math.ceil(X + W));
    const hs = Math.ceil(H) + 1;
    a.drawImage(lowA, X0 - 2, Y, 1, hs, X0, Y, Math.ceil((X1 - X0) / 2), hs);
    a.drawImage(lowA, X1 + 2, Y, 1, hs, X0 + Math.ceil((X1 - X0) / 2), Y, X1 - X0 - Math.ceil((X1 - X0) / 2), hs);
    const row = Math.min(lowA.height - 1, Math.ceil(PAD / LS) + 1);
    a.drawImage(lowA, 0, row, lowA.width, 1, 0, 0, lowA.width, row); // the edge row carried out, so the blur has no dark edge
    const b = lowB.getContext('2d');
    b.clearRect(0, 0, lowB.width, lowB.height);
    b.filter = cfg.theme === 'clear' ? `blur(${9 / LS}px) brightness(.95) saturate(1.7) contrast(1.04)` : `blur(${10 / LS}px) brightness(.8) saturate(1.8) contrast(1.05)`;
    b.drawImage(lowA, 0, 0);
    b.filter = 'none';
    gctx.clearRect(0, 0, WINW, WINH);
    gctx.imageSmoothingEnabled = true; gctx.imageSmoothingQuality = 'high';
    mirror(gctx, 0, WINH, () => gctx.drawImage(lowB, 0, 0, lowB.width, lowB.height, -PAD, -PAD, lowB.width * LS, lowB.height * LS));
    gctxP.clearRect(0, 0, WINW, WINH);
    gctxP.drawImage(glassCanvas, 0, 0);
    return true;
  }
  function liveTick() {
    clearTimeout(live.timer);
    if (!live.on) return;
    // frames are only taken while the island is closed (it then only covers a small notch); the last one is kept while it is open
    if (state === 'compact' && !pillShown) { try { liveFrame(); } catch (_) { /* ignore */ } }
    live.timer = setTimeout(liveTick, 120);
  }
  function stopLive(report) {
    clearTimeout(live.timer);
    if (live.stream) live.stream.getTracks().forEach((t) => t.stop());
    live.stream = null; live.video = null; live.info = null;
    const was = live.on;
    live.on = false;
    if (was || report) isle.glassStop(); // main goes back to snapshots and the island shows in recordings again
  }
  async function startLive() {
    if (live.on || live.starting) return;
    live.starting = true;
    try {
      const info = await isle.glassStart();
      if (!info) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: info.id, maxFrameRate: 24,
          maxWidth: Math.round(info.dw * info.sf * 0.5), maxHeight: Math.round(info.dh * info.sf * 0.5) } },
      });
      const v = document.createElement('video');
      v.muted = true; v.srcObject = stream;
      await v.play();
      live.stream = stream; live.video = v; live.info = info;
      stream.getVideoTracks()[0].addEventListener('ended', () => { stopLive(true); setTimeout(syncLive, 2500); });
      live.on = true;
      // no picture within 3 s: give up and use snapshots
      setTimeout(() => { if (live.on && !(live.video && live.video.videoWidth)) stopLive(true); }, 3000);
      liveTick();
    } catch (e) { stopLive(true); } finally { live.starting = false; }
  }
  let gameHid = false; // a fullscreen app is in front: no screen capture, nothing to draw
  function syncLive() {
    if (gameHid || document.body.classList.contains('dragging')) return;
    if (cfg.theme === 'glass' || cfg.theme === 'clear') startLive(); else if (live.on) stopLive(false);
  }
  isle.on('glass-pref', () => { if (live.on) stopLive(false); syncLive(); });
  syncLive();

  // ================= open / alert / close logic =================
  let hover = false;
  let pinned = false;
  let peekUntil = 0;
  let alertUntil = 0;
  let decideT = null;
  const typing = () => { const a = document.activeElement; return !!a && a.tagName === 'INPUT'; };
  const want = () => {
    if (hover || pinned || Date.now() < peekUntil || typing()) return 'open';
    if (Date.now() < alertUntil) return 'alert';
    return 'compact';
  };
  function evaluate() {
    clearTimeout(decideT);
    const w = want();
    if (w === state) return;
    const delay = w === 'open' ? (hover ? 40 : 0) : (state === 'open' ? 320 : 0);
    decideT = setTimeout(async () => {
      const w2 = want();
      if (w2 === state) return;
      if (w2 !== 'compact' && (cfg.theme === 'glass' || cfg.theme === 'clear')) {
        try { await isle.snap(); } catch (_) { /* glass keeps its last picture */ }
        const w3 = want();
        if (w3 !== state) setState(w3);
      } else {
        setState(w2);
      }
    }, delay);
  }
  const later = (ms) => setTimeout(evaluate, ms + 60);
  function peek(ms) { peekUntil = Date.now() + ms; evaluate(); later(ms); }

  function setPinned(v) {
    pinned = v;
    $('#pinBtn').classList.toggle('on', pinned);
    $('#pinBtn').innerHTML = icon(pinned ? 'pin-fill' : 'pin', 16);
    $('#swPin').classList.toggle('on', pinned);
    evaluate();
  }
  isle.on('hover', (v) => { hover = v; evaluate(); });
  isle.on('blur', () => { if (document.activeElement) document.activeElement.blur(); evaluate(); });
  isle.on('toggle', () => setPinned(!pinned));
  isle.on('game', (on) => { gameHid = !!on; if (on) { stopLive(false); setPinned(false); } else syncLive(); });
  isle.on('peek', (ms) => peek(Math.max(0, +ms || 0)));
  $('#pinBtn').addEventListener('click', () => setPinned(!pinned));
  $('#swPin').addEventListener('click', () => setPinned(!pinned));
  document.addEventListener('focusout', () => setTimeout(evaluate, 0));

  // ================= ambient light =================
  const aura = $('#aura');
  const KINDS = {
    reminder: { c: '#ff9f0a', icon: 'bell-fill', aura: ['#ff9f0a', '#ff6a3d', '#ffd60a'] },
    timer: { c: '#0a84ff', icon: 'timer-fill', aura: ['#0a84ff', '#5e5ce6', '#64d2ff'] },
    charge: { c: '#34c759', icon: 'bolt', ring: true, aura: ['#34c759', '#30d0a0', '#64d2ff'] },
    low: { c: '#ff453a', icon: 'battery-low', ring: true, aura: ['#ff453a', '#ff9f0a', '#ff6a3d'] },
    music: { c: '#fa2d48', icon: 'music-fill', aura: ['#fa2d48', '#ff6a3d', '#ff9f0a'] },
    unplug: { c: '#8e8e93', icon: 'battery', ring: true, aura: ['#8e8e93', '#aeaeb2', '#636366'] },
  };
  function updateAura() {
    aura.classList.toggle('on', Date.now() < alertUntil);
  }

  // alert pill: reminders, timer done, charging, low battery
  function alertPill(kind, title, sub, ms = 5200, value = '', pct = 0) {
    const k = KINDS[kind] || KINDS.timer;
    const el = $('#aIcon');
    el.className = `a-icon${k.ring ? ' ring' : ''}`;
    if (k.ring) {
      const C2 = 2 * Math.PI * 15;
      el.style.background = 'transparent';
      el.innerHTML = `<svg class="rg" width="46" height="46" viewBox="0 0 34 34"><circle class="rg-bg" cx="17" cy="17" r="15"/><circle class="rg-fg" cx="17" cy="17" r="15" transform="rotate(-90 17 17)" stroke="${k.c}" stroke-dasharray="${C2}" stroke-dashoffset="${C2 * (1 - Math.max(0, Math.min(100, pct)) / 100)}"/></svg><span style="color:${k.c};display:grid;position:relative">${icon(k.icon, 19)}</span>`;
    } else {
      el.style.background = k.c;
      el.innerHTML = icon(k.icon, 22);
    }
    if (kind === 'music') {
      el.className = 'a-icon cover';
      el.style.background = music && music.cover ? '#1c1c1e' : k.c;
      el.innerHTML = music && music.cover ? `<img src="${music.cover}" alt="">` : icon(k.icon, 22);
    }
    $('#aTitle').textContent = title;
    $('#aSub').textContent = sub;
    if (kind === 'music') $('#aVal').innerHTML = EQ; else $('#aVal').textContent = value;
    aura.style.setProperty('--a1', k.aura[0]);
    aura.style.setProperty('--a2', k.aura[1]);
    aura.style.setProperty('--a3', k.aura[2]);
    alertUntil = Date.now() + ms;
    updateAura();
    evaluate();
    later(ms);
    setTimeout(updateAura, ms + 80);
  }

  // closed pill: a sign on each side of the clock
  const slotL = $('#slotL');
  const slotR = $('#slotR');
  let flashText = '';
  let flashT = null;
  let charging = false;
  const SG = 2 * Math.PI * 8;
  const EQ = '<span class="eq"><i></i><i></i><i></i><i></i></span>';
  function renderSigns() {
    const musicOn = !!(music && music.playing);
    let l = '';
    let r = flashText;
    if (pomo.running && !r) r = fmt(pomo.left);
    if (charging) l = 'bolt';
    else if (musicOn) l = `cover${music.id}`;
    else if (pomo.running) l = 'ring';
    const rk = r ? 'text' : (musicOn ? 'eq' : '');
    if (slotL.dataset.k !== l) {
      slotL.dataset.k = l;
      if (l === 'ring') slotL.innerHTML = `<span class="sign"><svg width="20" height="20" viewBox="0 0 20 20"><circle class="s-bg" cx="10" cy="10" r="8"/><circle class="s-fg" id="sgRing" cx="10" cy="10" r="8" transform="rotate(-90 10 10)" style="stroke-dasharray:${SG}"/></svg></span>`;
      else if (l === 'bolt') slotL.innerHTML = `<span class="sign bolt">${icon('bolt', 16)}</span>`;
      else if (l) slotL.innerHTML = `<span class="sign cover">${music.cover ? `<img src="${music.cover}" alt="">` : icon('music-fill', 13)}</span>`;
      else slotL.textContent = '';
    }
    if (l === 'ring') {
      const ring = $('#sgRing');
      if (ring) ring.style.strokeDashoffset = String(SG * (1 - pomo.left / total()));
    }
    if (rk === 'eq') {
      if (slotR.dataset.k !== 'eq') { slotR.dataset.k = 'eq'; slotR.innerHTML = EQ; }
      if (music.color) slotR.style.setProperty('--eqc', music.color);
    } else {
      if (slotR.dataset.k === 'eq') { slotR.dataset.k = ''; slotR.textContent = ''; }
      if (slotR.textContent !== r) slotR.textContent = r;
    }
    const wide = r.length > 5;
    if (signs.l !== !!l || signs.r !== !!rk || signs.wide !== wide) {
      signs.l = !!l; signs.r = !!rk; signs.wide = wide;
      refreshCompact();
    }
  }
  function flash(text, ms = 2600) {
    flashText = text;
    renderSigns();
    slotR.classList.remove('pop');
    void slotR.offsetWidth;
    slotR.classList.add('pop');
    clearTimeout(flashT);
    flashT = setTimeout(() => { flashText = ''; renderSigns(); }, ms);
  }
  isle.on('flash', (t) => flash(t));

  // ================= music: whatever Windows reports as playing =================
  let music = null;
  let musicId = 0;
  let musicFirst = true;
  const mmss = (n) => { n = Math.max(0, Math.floor(n || 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
  async function makeCover(buf) {
    try {
      const bmp = await createImageBitmap(new Blob([buf]));
      const c = document.createElement('canvas');
      c.width = 160; c.height = 160;
      const g = c.getContext('2d');
      g.fillStyle = '#1c1c1e';
      g.fillRect(0, 0, 160, 160);
      const sz = Math.min(bmp.width, bmp.height);
      g.drawImage(bmp, (bmp.width - sz) / 2, (bmp.height - sz) / 2, sz, sz, 0, 0, 160, 160);
      const q = document.createElement('canvas');
      q.width = 8; q.height = 8;
      const qg = q.getContext('2d');
      qg.drawImage(c, 0, 0, 8, 8);
      const d = qg.getImageData(0, 0, 8, 8).data;
      let R = 0, G = 0, B = 0, N = 0;
      for (let i = 0; i < d.length; i += 4) {
        const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        const wgt = 0.15 + (mx - mn) / 255; // favour colourful pixels
        R += d[i] * wgt; G += d[i + 1] * wgt; B += d[i + 2] * wgt; N += wgt;
      }
      let col = [R / N, G / N, B / N];
      const mx = Math.max(...col) || 1;
      col = col.map((v) => Math.min(255, Math.round(v * Math.max(1, 190 / mx)))); // lift it so it glows on black
      bmp.close();
      return { url: c.toDataURL('image/jpeg', 0.86), color: `rgb(${col[0]}, ${col[1]}, ${col[2]})`, col };
    } catch (_) { return null; }
  }
  function musicPos() {
    if (!music) return 0;
    let p = music.pos || 0;
    if (music.playing) p += Math.min(Math.max(0, (Date.now() - music.at) / 1000), 86400);
    return music.dur ? Math.min(p, music.dur) : p;
  }
  const muEmptyIcon = $('#muEmptyIcon');
  muEmptyIcon.innerHTML = icon('music', 28);
  function renderMusic() {
    const has = !!music;
    $('#muNow').hidden = !has;
    $('#muEmpty').hidden = has;
    const cv = $('#muCover');
    if (!has) { cv.innerHTML = icon('music', 40); return; }
    $('#muTitle').textContent = music.title;
    $('#muArtist').textContent = music.artist || music.album;
    $('#muState').textContent = music.playing ? music.app : `${music.app} · Paused`;
    $('#muPlay i').innerHTML = icon(music.playing ? 'pause' : 'play', 18);
    $('#muDur').textContent = music.dur ? mmss(music.dur) : '';
    const want = music.cover ? `<img src="${music.cover}" alt="">` : icon('music', 40);
    if (cv.dataset.k !== `${music.id}|${music.cover ? 1 : 0}`) { cv.dataset.k = `${music.id}|${music.cover ? 1 : 0}`; cv.innerHTML = want; }
    tickMusic();
  }
  let seeking = false;
  function tickMusic() {
    if (!music || seeking) return;
    const p = musicPos();
    $('#muPos').textContent = mmss(p);
    $('#muFill').style.width = music.dur ? `${Math.min(100, (p / music.dur) * 100)}%` : '0%';
  }
  setInterval(() => { if (music && state === 'open' && $('#p-music').classList.contains('active')) tickMusic(); }, 500);
  $('#muPrev i').innerHTML = icon('chevron-left', 18);
  $('#muNext i').innerHTML = icon('chevron-right', 18);
  $('#muPlay i').innerHTML = icon('play', 18);
  // ---- lyrics ----
  let lyrOn = false;
  try { lyrOn = localStorage.getItem('isle.lyr') === '1'; } catch (_) { /* ignore */ }
  let lyr = { key: '', status: 'idle', synced: null, plain: null, i: -2 };
  async function loadLyrics() {
    if (!music || !lyrOn) return;
    if (lyr.key === music.key && lyr.status !== 'idle') return;
    const key = music.key;
    lyr = { key, status: 'loading', synced: null, plain: null, i: -2 };
    renderLyrics();
    let r = null;
    try { r = await isle.lyrics({ title: music.title, artist: music.artist, album: music.album, dur: music.dur }); } catch (_) { r = null; }
    if (!music || music.key !== key) return;
    if (r && (r.synced || r.plain)) {
      lyr = { key, status: r.synced && r.synced.length ? 'synced' : 'plain', synced: r.synced, plain: r.plain ? r.plain.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : null, i: -2 };
      if (lyr.status === 'plain' && !lyr.plain) lyr.status = 'none';
    } else lyr = { key, status: 'none', synced: null, plain: null, i: -2 };
    renderLyrics();
  }
  function setLine(el, txt) { if (el.textContent !== txt) el.textContent = txt; }
  function renderLyrics() {
    const page = $('#p-music');
    page.classList.toggle('lyr', lyrOn && !!music);
    $('#muLyrBtn').classList.toggle('on', lyrOn);
    if (!lyrOn || !music) return;
    const cur = $('#lyCur');
    const note = (t) => { cur.className = 'lc note'; setLine($('#lyPrev'), ''); setLine(cur, t); setLine($('#lyNext'), ''); };
    if (lyr.status === 'loading' || lyr.status === 'idle') return note('Looking for lyrics…');
    if (lyr.status === 'none') return note('No lyrics found for this song');
    const pos = musicPos();
    let lines, i;
    if (lyr.status === 'synced') {
      lines = lyr.synced;
      i = -1;
      for (let k = 0; k < lines.length; k++) { if (lines[k][0] <= pos + 0.3) i = k; else break; }
    } else {
      lines = lyr.plain.map((t) => [0, t]);
      i = music.dur ? Math.min(lines.length - 1, Math.floor((pos / music.dur) * lines.length)) : 0;
    }
    if (i === lyr.i) return;
    const prevI = lyr.i;
    lyr.i = i;
    const txt = (k) => (k >= 0 && k < lines.length ? lines[k][1] : '');
    const curTxt = i < 0 ? '♪' : (txt(i) || '♪');
    cur.className = `lc${curTxt.length > 42 ? ' long' : ''}`;
    setLine($('#lyPrev'), txt(i - 1));
    setLine(cur, curTxt);
    setLine($('#lyNext'), txt(i + 1));
    if (prevI !== -2) { cur.classList.add('pop'); }
  }
  $('#muLyrBtn i').innerHTML = icon('lyrics', 16);
  $('#muLyrBtn').addEventListener('click', () => {
    lyrOn = !lyrOn;
    try { localStorage.setItem('isle.lyr', lyrOn ? '1' : '0'); } catch (_) { /* ignore */ }
    lyr.i = -2;
    renderLyrics();
    loadLyrics();
  });
  setInterval(() => { if (lyrOn && music && state === 'open' && $('#p-music').classList.contains('active') && (lyr.status === 'synced' || lyr.status === 'plain')) renderLyrics(); }, 250);
  const musicCmd = (c) => {
    isle.musicCmd(c);
    if (c === 'playpause' && music) { music.pos = musicPos(); music.at = Date.now(); music.playing = !music.playing; renderMusic(); renderSigns(); }
  };
  // volume of the YouTube Music player only
  const volBar = $('#muVol'); const volWrap = $('#muVolWrap'); const muteBtn = $('#muMute');
  let volDrag = false; let volSent = 0;
  const volGlyph = (v, m) => icon(m || v <= 0.001 ? 'volume-mute' : v < 0.5 ? 'volume-down' : 'volume-up', 18);
  function renderVol() {
    const has = !!music && typeof music.vol === 'number';
    volWrap.hidden = !has;
    if (!has || volDrag) return;
    $('#muVol i').style.width = `${(music.muted ? 0 : music.vol) * 100}%`;
    muteBtn.firstElementChild.innerHTML = volGlyph(music.vol, music.muted);
  }
  const volFrac = (e) => { const r = volBar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  const setVol = (f, final) => {
    $('#muVol i').style.width = `${f * 100}%`;
    muteBtn.firstElementChild.innerHTML = volGlyph(f, false);
    if (music) { music.vol = f; music.muted = false; }
    const t = Date.now();
    if (final || t - volSent > 80) { volSent = t; isle.musicVol(f); }
  };
  volBar.addEventListener('pointerdown', (e) => { if (!music) return; volDrag = true; volBar.classList.add('drag'); volBar.setPointerCapture(e.pointerId); setVol(volFrac(e), false); });
  volBar.addEventListener('pointermove', (e) => { if (volDrag) setVol(volFrac(e), false); });
  volBar.addEventListener('pointerup', (e) => { if (!volDrag) return; volDrag = false; volBar.classList.remove('drag'); setVol(volFrac(e), true); });
  volBar.addEventListener('pointercancel', () => { volDrag = false; volBar.classList.remove('drag'); });
  muteBtn.addEventListener('click', () => { if (!music) return; music.muted = !music.muted; musicCmd('mute'); renderVol(); });

  // seek bar: click or drag to jump inside the song
  const bar = $('.mu-bar');
  const frac = (e) => { const r = bar.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  const showSeek = (f) => { $('#muFill').style.width = `${f * 100}%`; if (music && music.dur) $('#muPos').textContent = mmss(f * music.dur); };
  bar.addEventListener('pointerdown', (e) => {
    if (!music || !music.dur) return;
    seeking = true; bar.classList.add('drag'); bar.setPointerCapture(e.pointerId); showSeek(frac(e));
  });
  bar.addEventListener('pointermove', (e) => { if (seeking) showSeek(frac(e)); });
  const endSeek = (e) => {
    if (!seeking) return;
    seeking = false; bar.classList.remove('drag');
    const f = frac(e);
    isle.musicSeek(f);
    if (music && music.dur) { music.pos = f * music.dur; music.at = Date.now(); }
    tickMusic();
  };
  bar.addEventListener('pointerup', endSeek);
  bar.addEventListener('pointercancel', () => { seeking = false; bar.classList.remove('drag'); });
  $('#muOpen i').innerHTML = icon('link', 16);
  $('#muYt').addEventListener('click', () => isle.ytOpen());
  $('#muOpen').addEventListener('click', () => isle.ytOpen());
  $('#muPrev').addEventListener('click', () => musicCmd('prev'));
  $('#muNext').addEventListener('click', () => musicCmd('next'));
  $('#muPlay').addEventListener('click', () => musicCmd('playpause'));
  renderMusic();
  // real levels from the YouTube window: the bars follow the actual sound; without them the bars use the idle animation
  let levelsAt = 0;
  isle.on('levels', (lv) => {
    levelsAt = performance.now();
    for (const eq of document.querySelectorAll('.eq')) {
      eq.classList.add('real');
      const bars = eq.children;
      for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${(0.12 + 0.88 * (lv[i] || 0)).toFixed(3)})`;
    }
  });
  setInterval(() => {
    if (performance.now() - levelsAt < 500) return;
    for (const eq of document.querySelectorAll('.eq.real')) {
      eq.classList.remove('real');
      for (const b of eq.children) b.style.transform = '';
    }
  }, 300);
  isle.on('music', async (m) => {
    if (!m) { music = null; musicFirst = false; renderMusic(); renderLyrics(); renderSigns(); renderVol(); return; }
    const was = music;
    const sameTrack = was && was.key === m.key;
    if (!sameTrack) musicId += 1;
    const next = { ...m, id: sameTrack ? was.id : musicId, cover: sameTrack ? was.cover : null, color: sameTrack ? was.color : '', col: sameTrack ? was.col : null, at: Math.min(m.at, m.now) };
    music = next;
    if (m.thumb) {
      const c = await makeCover(m.thumb);
      if (c && music && music.key === m.key) { music.cover = c.url; music.color = c.color; music.col = c.col; }
    }
    renderMusic();
    renderVol();
    renderLyrics();
    loadLyrics();
    renderSigns();
    if (m.thumb) { slotL.dataset.k = ''; renderSigns(); } // redraw the sign with the real cover
    if (!sameTrack && next.playing && !musicFirst) {
      const c = music.col;
      if (c) KINDS.music.aura = [`rgb(${c})`, `rgb(${c.map((v) => Math.min(255, v + 40))})`, `rgb(${c.map((v) => Math.round(v * 0.7))})`];
      alertPill('music', next.title, next.artist || next.album || next.app, 4600);
    }
    musicFirst = false;
  });

  // battery (laptops): alerts on plug and unplug, and when it runs low
  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      let low = b.level <= 0.2 && !b.charging;
      const sync = () => { charging = b.charging && b.level < 1; renderSigns(); };
      sync();
      b.addEventListener('chargingchange', () => {
        sync();
        const p = Math.round(b.level * 100);
        if (b.charging) alertPill('charge', 'Charging', 'Charger connected', 4500, `${p}%`, p);
        else alertPill('unplug', 'On battery', 'Charger unplugged', 4000, `${p}%`, p);
      });
      b.addEventListener('levelchange', () => {
        sync();
        const now = b.level <= 0.2 && !b.charging;
        if (now && !low) { const p = Math.round(b.level * 100); alertPill('low', 'Low battery', 'Plug in soon', 7000, `${p}%`, p); }
        low = now;
      });
    }).catch(() => {});
  }

  // ================= apps: a taskbar (open windows + pinned launchers) =================
  const ap = { wins: [], pins: [], icons: {}, tiles: new Map(), sig: '' };
  const AP_HINT = 'Click: switch or minimize · Middle-click: close · Right-click: pin or unpin';
  const exeKey = (s) => (s || '').toLowerCase();
  const apName = (exe) => (exe || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  function apRender() {
    const grid = $('#apGrid');
    const used = new Set();
    const list = [];
    for (const p of ap.pins) {
      const w = ap.wins.find((x) => exeKey(x.exe) === exeKey(p.exe) && !used.has(x.id));
      if (w) used.add(w.id);
      list.push({ key: `p:${exeKey(p.exe)}`, exe: p.exe, name: p.name, title: w ? w.title : p.name, win: w || null, pin: p });
    }
    for (const w of ap.wins) if (!used.has(w.id)) list.push({ key: `w:${w.id}`, exe: w.exe, name: apName(w.exe) || w.title, title: w.title, win: w, pin: null });
    list.push({ key: 'add', add: true });
    const keep = new Set(list.map((t) => t.key));
    for (const [k, el] of ap.tiles) if (!keep.has(k)) { el.remove(); ap.tiles.delete(k); }
    let prev = null;
    for (const t of list) {
      let el = ap.tiles.get(t.key);
      if (!el) {
        el = document.createElement('button');
        el.className = 'ap-t'; el.dataset.key = t.key;
        ap.tiles.set(t.key, el);
      }
      el._t = t;
      if (t.add) { if (!el.firstChild) { el.classList.add('add'); el.innerHTML = icon('plus', 22); } el.title = 'Pin an app'; }
      else {
        const w = t.win;
        el.classList.toggle('act', !!(w && w.act));
        el.classList.toggle('min', !!(w && w.min));
        el.classList.toggle('off', !w);
        el.title = t.title;
        const src = ap.icons[t.exe] || '';
        const want = src ? `i:${src.length}` : `l:${(t.name || '?')[0]}`;
        if (el._v !== want) {
          el._v = want;
          el.innerHTML = '';
          if (src) { const im = document.createElement('img'); im.src = src; im.draggable = false; el.appendChild(im); }
          else { const s = document.createElement('span'); s.className = 'ph'; s.textContent = (t.name || '?')[0].toUpperCase(); el.appendChild(s); }
          const d = document.createElement('i'); d.className = 'dot'; el.appendChild(d);
        }
      }
      // keep the order without touching tiles that are already in place (a click must never land on a rebuilt tile)
      const at = prev ? prev.nextSibling : grid.firstChild;
      if (at !== el) grid.insertBefore(el, at);
      prev = el;
    }
  }
  $('#apGrid').addEventListener('click', (e) => {
    const el = e.target.closest('.ap-t'); if (!el || !el._t) return;
    const t = el._t;
    if (t.add) isle.pinBrowse(); else if (t.win) isle.appFocus(t.win.id); else if (t.pin) isle.pinLaunch(t.pin.path);
  });
  $('#apGrid').addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  $('#apGrid').addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const el = e.target.closest('.ap-t'); if (el && el._t && el._t.win) isle.appClose(el._t.win.id);
  });
  $('#apGrid').addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const el = e.target.closest('.ap-t'); if (el && el._t && !el._t.add && el._t.exe) isle.pinToggle(el._t.exe);
  });
  const setHint = (h) => { $('#apHint').innerHTML = h; };
  $('#apGrid').addEventListener('mouseover', (e) => {
    const el = e.target.closest('.ap-t'); if (!el || !el._t) return;
    const t = el._t;
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    setHint(t.add ? '<b>Pin an app</b> to launch it from here' : `<b>${esc(t.title)}</b>${t.pin ? ' · pinned' : ''}${t.win ? '' : ' · not running'}`);
  });
  $('#apGrid').addEventListener('mouseleave', () => setHint(AP_HINT));
  setHint(AP_HINT);
  isle.on('apps', (d) => { ap.wins = d.wins || []; ap.pins = d.pins || []; if ($('#p-apps').classList.contains('active')) apRender(); });
  isle.on('app-icon', (p, url) => { ap.icons[p] = url; if ($('#p-apps').classList.contains('active')) apRender(); });
  let apWatching = false;
  setInterval(() => {
    const on = $('#p-apps').classList.contains('active') && state !== 'compact';
    if (on !== apWatching) { apWatching = on; isle.appsWatch(on); }
  }, 400);

  // ================= move the island: press on it (not on a control) and drag =================
  const NODRAG = 'button, input, textarea, select, a, label, .mu-bar, .ap-grid, .r-list, .ev-list, .cards, [data-nodrag]';
  let dr = null;
  let eatClickUntil = 0;
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('#island, #pill') || e.target.closest(NODRAG)) return;
    dr = { id: e.pointerId, x: e.screenX, y: e.screenY, on: false, el: e.target };
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (!dr || e.pointerId !== dr.id || dr.on) return;
    if (Math.hypot(e.screenX - dr.x, e.screenY - dr.y) < 6) return;
    dr.on = true;
    document.body.classList.add('dragging');
    try { dr.el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    isle.dragStart();
    if (live.on) stopLive(false);
  }, true);
  const dragEnd = (e) => {
    if (!dr || e.pointerId !== dr.id) return;
    const was = dr.on;
    dr = null;
    if (!was) return;
    document.body.classList.remove('dragging');
    eatClickUntil = performance.now() + 250; // the release must not count as a click on whatever is under the pointer
    isle.dragEnd();
  };
  document.addEventListener('pointerup', dragEnd, true);
  document.addEventListener('pointercancel', dragEnd, true);
  document.addEventListener('click', (e) => { if (performance.now() < eatClickUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
  isle.on('layout', (l) => {
    layout = { flip: !!(l && l.flip), float: !!(l && l.float) };
    document.body.classList.toggle('flip', layout.flip);
    document.body.classList.toggle('float', layout.float);
    gN.s.t = layout.float ? 0 : compactTarget().s;
    if (layout.float) { gN.s.v = 0; gN.s.x = 0; }
    paint();
    lensOff();
    kick();
    if (live.on) stopLive(false); // its capture area belongs to the old position
    syncLive(); // (does nothing while the island is being dragged)
  });

  // ================= tabs =================
  function showTab(name) {
    $$('#tabs .tab').forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.firstElementChild.innerHTML = icon(t.dataset.ico + (on ? '-fill' : ''), 18);
    });
    $$('.page').forEach((p) => p.classList.toggle('active', p.id === `p-${name}`));
    if (name === 'apps') apRender();
    $('#gearBtn').classList.toggle('on', name === 'settings');
    $('#pwrBtn').classList.toggle('on', name === 'power');
    if (name !== 'power') { try { localStorage.setItem('isle.tab', name); } catch (_) { /* ignore */ } }
  }
  $$('#tabs .tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
  $('#gearBtn').addEventListener('click', () => showTab($('#p-settings').classList.contains('active') ? 'home' : 'settings'));
  $('#pwrBtn').addEventListener('click', () => showTab($('#p-power').classList.contains('active') ? 'home' : 'power'));
  // power: restart and shut down need a second click within 3 s
  $$('.pw-t').forEach((b) => {
    const label = b.querySelector('span').textContent; let t = null;
    const disarm = () => { clearTimeout(t); b.classList.remove('arm'); b.querySelector('span').textContent = label; };
    b.addEventListener('click', () => {
      if (b.dataset.confirm && !b.classList.contains('arm')) {
        b.classList.add('arm'); b.querySelector('span').textContent = 'Click again to confirm';
        t = setTimeout(disarm, 3000); return;
      }
      disarm();
      isle.power(b.dataset.act);
    });
    b.addEventListener('mouseleave', disarm);
  });
  isle.on('tab', (name) => { showTab(name); peek(6000); });
  try { showTab(localStorage.getItem('isle.tab') || 'home'); } catch (_) { showTab('home'); }

  // ================= clock =================
  function parts(d) {
    if (cfg.clock === '24') return { t: `${pad(d.getHours())}:${pad(d.getMinutes())}`, am: '' };
    return { t: `${d.getHours() % 12 || 12}:${pad(d.getMinutes())}`, am: d.getHours() < 12 ? 'AM' : 'PM' };
  }
  const shortDate = (d) => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
  let lastMin = '';
  function tickClock(force) {
    const d = new Date();
    const key = `${d.getHours()}:${d.getMinutes()}`;
    if (key === lastMin && !force) return;
    lastMin = key;
    const p = parts(d);
    $('#pillTime').textContent = p.t;
    $('#pillAm').textContent = p.am;
    $('#hTime').textContent = p.am ? `${p.t} ${p.am}` : p.t;
    $('#hDate').textContent = shortDate(d);
    $('#hbTime').textContent = p.t;
    $('#hbAm').textContent = p.am;
    $('#hbDate').textContent = `${DAYS_LONG[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
    renderWorlds();
    if (dayKey() !== calToday) { calToday = dayKey(); renderCal(); renderEvents(); }
  }

  isle.on('stats', ({ cpu, mem }) => {
    $('#cpuBar').style.width = `${cpu}%`;
    $('#cpuVal').textContent = `${cpu}%`;
    $('#memBar').style.width = `${mem}%`;
    $('#memVal').textContent = `${mem}%`;
  });

  // ================= pomodoro =================
  const C = 2 * Math.PI * 52;
  const CM = 2 * Math.PI * 7.5;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('isle.pomo') || '{}'); } catch (_) { saved = {}; }
  const pomo = {
    focus: saved.focus || 25,
    rest: saved.rest || 5,
    mode: 'focus',
    running: false,
    left: (saved.focus || 25) * 60,
    endAt: 0,
    day: dayKey(),
    sessions: saved.day === dayKey() ? (saved.sessions || 0) : 0,
  };
  const total = () => (pomo.mode === 'focus' ? pomo.focus : pomo.rest) * 60;
  function savePomo() {
    try { localStorage.setItem('isle.pomo', JSON.stringify({ focus: pomo.focus, rest: pomo.rest, day: pomo.day, sessions: pomo.sessions })); } catch (_) { /* ignore */ }
  }
  let togKey = '';
  function renderPomo() {
    const frac = pomo.left / total();
    $('#pomoTime').textContent = fmt(pomo.left);
    $('#pomoMode').textContent = pomo.mode === 'focus' ? 'Focus' : 'Break';
    $('#ringFg').style.strokeDashoffset = String(C * (1 - frac));
    $('#miniFg').style.strokeDashoffset = String(CM * (pomo.running || pomo.left < total() ? 1 - frac : 1));
    const label = pomo.running ? 'Pause' : (pomo.left < total() ? 'Resume' : 'Start');
    const tkey = `${pomo.running}${label}`;
    if (tkey !== togKey) { togKey = tkey; $('#pomoToggle').innerHTML = `${icon(pomo.running ? 'pause' : 'play', 14)}<span>${label}</span>`; }
    $('#durFocus').textContent = pomo.focus;
    $('#durRest').textContent = pomo.rest;
    $$('.step').forEach((s) => s.classList.toggle('on', s.dataset.mode === pomo.mode));
    $('#pomoCount').textContent = `${pomo.sessions} session${pomo.sessions === 1 ? '' : 's'} today`;
    renderSigns();
  }
  function setMode(mode) {
    pomo.mode = mode;
    pomo.running = false;
    pomo.left = total();
    renderPomo();
  }
  function finish() {
    pomo.running = false;
    if (pomo.day !== dayKey()) { pomo.day = dayKey(); pomo.sessions = 0; }
    if (pomo.mode === 'focus') {
      pomo.sessions += 1;
      isle.notify('Focus complete', 'Nice work. Time for a break.');
      alertPill('timer', 'Focus complete', 'Time for a break');
      pomo.mode = 'rest';
    } else {
      isle.notify('Break over', 'Ready for the next session.');
      alertPill('timer', 'Break over', 'Ready for the next session');
      pomo.mode = 'focus';
    }
    pomo.left = total();
    savePomo();
    renderPomo();
  }
  setInterval(() => {
    if (!pomo.running) return;
    pomo.left = Math.max(0, Math.round((pomo.endAt - Date.now()) / 1000));
    if (pomo.left <= 0) finish(); else renderPomo();
  }, 250);
  $('#pomoToggle').addEventListener('click', () => {
    if (pomo.running) {
      pomo.running = false;
    } else {
      if (pomo.left <= 0) pomo.left = total();
      pomo.endAt = Date.now() + pomo.left * 1000;
      pomo.running = true;
    }
    renderPomo();
  });
  $('#pomoReset').addEventListener('click', () => { pomo.running = false; pomo.left = total(); renderPomo(); });
  $$('.step .lab').forEach((l) => l.addEventListener('click', () => setMode(l.parentElement.dataset.mode)));
  $$('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.step;
    pomo[k] = Math.min(180, Math.max(1, pomo[k] + Number(b.dataset.d)));
    if (!pomo.running && pomo.mode === k) pomo.left = total();
    savePomo();
    renderPomo();
  }));

  // ================= shelf (clipboard) =================
  const clipList = $('#clipList');
  let clips = [];
  const age = (at) => {
    const s = Math.max(0, Math.floor((Date.now() - at) / 1000));
    if (s < 60) return 'now';
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    return `${Math.floor(s / 86400)}d`;
  };
  function renderClips() {
    $('#clipCount').textContent = clips.length;
    clipList.textContent = '';
    if (!clips.length) {
      const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'Copy something and it lands here'; clipList.appendChild(e); return;
    }
    clips.forEach((c, i) => {
      const card = document.createElement('div'); card.className = 'card'; card.tabIndex = 0;
      const a = document.createElement('div'); a.className = 'age'; a.textContent = age(c.at);
      const t = document.createElement('div'); t.className = 't';
      let url = null;
      if (/^https?:\/\/\S+$/i.test(c.t.trim())) { try { url = new URL(c.t.trim()); } catch (_) { url = null; } }
      if (url) {
        const b = document.createElement('b'); b.textContent = url.host.replace(/^www\./, '');
        const u = document.createElement('u'); u.textContent = `${url.host.replace(/^www\./, '')}${url.pathname}${url.search}`.replace(/^[^/]*/, '') || '/';
        t.append(b, u);
      } else {
        t.textContent = c.t.replace(/\s+/g, ' ').trim();
      }
      const x = document.createElement('button'); x.className = 'x'; x.innerHTML = icon('x', 11); x.title = 'Remove';
      x.addEventListener('click', (e) => { e.stopPropagation(); isle.delClip(i); });
      const copy = () => { isle.copyClip(c.t); flash('Copied'); };
      card.addEventListener('click', copy);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') copy(); });
      card.append(a, t, x);
      clipList.appendChild(card);
    });
  }
  isle.on('clips', (items) => { clips = items; renderClips(); });
  setInterval(() => { if (state === 'open' && $('#p-shelf').classList.contains('active')) renderClips(); }, 30000);
  $('#clipClear').addEventListener('click', () => isle.clearClips());
  let paused = false;
  function setPaused(v) {
    paused = v;
    $('#clipPause').innerHTML = icon(paused ? 'play' : 'pause', 14);
    $('#clipPause').classList.toggle('on', paused);
    $('#clipPause').title = paused ? 'Resume capture' : 'Pause capture';
  }
  isle.on('clip-paused', setPaused);
  $('#clipPause').addEventListener('click', () => { setPaused(!paused); isle.pauseClips(paused); });

  // ================= reminders =================
  let rems = [];
  const remText = $('#remText');
  const remTime = $('#remTime');
  function setTimeIn(min) {
    const d = new Date(Date.now() + min * 60000);
    remTime.value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  setTimeIn(10);
  const hm = (ts) => { const d = new Date(ts); const p = parts(d); return `${p.t}${p.am ? ` ${p.am}` : ''}`; };
  function whenLabel(ts) {
    const d = new Date(ts); const now = new Date();
    if (d.toDateString() === now.toDateString()) return hm(ts);
    const tm = new Date(now); tm.setDate(now.getDate() + 1);
    if (d.toDateString() === tm.toDateString()) return `Tomorrow ${hm(ts)}`;
    return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${hm(ts)}`;
  }
  function addReminder() {
    const text = remText.value.trim();
    if (!text || !remTime.value) return;
    const [h, m] = remTime.value.split(':').map(Number);
    const at = new Date(); at.setHours(h, m, 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    isle.addReminder(text, at.getTime());
    remText.value = '';
    setTimeIn(10);
    flash('Reminder set');
  }
  $('#remAdd').addEventListener('click', addReminder);
  remText.addEventListener('keydown', (e) => { if (e.key === 'Enter') addReminder(); });

  function renderReminders() {
    $('#remCount').textContent = rems.length;
    const list = $('#remList');
    list.textContent = '';
    if (!rems.length) {
      const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'Nothing to remember'; list.appendChild(e);
    }
    rems.forEach((r) => {
      const row = document.createElement('div'); row.className = 'r-item';
      const c = document.createElement('button'); c.className = 'circle'; c.title = 'Done';
      c.addEventListener('click', () => isle.delReminder(r.id));
      const t = document.createElement('span'); t.className = 'txt'; t.textContent = r.text;
      const w = document.createElement('span'); w.className = 'when'; w.textContent = whenLabel(r.at);
      const x = document.createElement('button'); x.className = 'mini'; x.innerHTML = icon('x', 12); x.title = 'Delete';
      x.addEventListener('click', () => isle.delReminder(r.id));
      row.append(c, t, w, x);
      list.appendChild(row);
    });
    const n = rems[0];
    $('#nextRem').textContent = n ? `Next · ${n.text} · ${whenLabel(n.at)}` : 'No reminders';
    renderCal();
    renderEvents();
  }
  isle.on('reminders', (items) => { rems = items; renderReminders(); });
  isle.on('fired', (text) => { alertPill('reminder', 'Reminder', text, 8000); });

  // ================= calendar =================
  let calToday = dayKey();
  const now0 = new Date();
  let view = { y: now0.getFullYear(), m: now0.getMonth() };
  let sel = new Date(now0.getFullYear(), now0.getMonth(), now0.getDate());
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  function renderCal() {
    $('#calTitle').innerHTML = '';
    const b = $('#calTitle');
    b.textContent = MONTHS[view.m];
    const sp = document.createElement('span'); sp.textContent = view.y; b.appendChild(sp);
    const g = $('#calGrid');
    g.textContent = '';
    ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((x) => { const s = document.createElement('span'); s.className = 'dow'; s.textContent = x; g.appendChild(s); });
    const first = new Date(view.y, view.m, 1);
    const off = (first.getDay() + 6) % 7;
    const days = new Date(view.y, view.m + 1, 0).getDate();
    const todayD = new Date();
    for (let i = 0; i < off; i++) g.appendChild(document.createElement('span'));
    for (let n = 1; n <= days; n++) {
      const d = new Date(view.y, view.m, n);
      const el = document.createElement('span');
      el.className = 'd';
      if (sameDay(d, todayD)) el.classList.add('today');
      else if (sameDay(d, sel)) el.classList.add('sel');
      if (rems.some((r) => sameDay(new Date(r.at), d))) el.classList.add('has');
      el.textContent = n;
      el.addEventListener('click', () => { sel = d; renderCal(); renderEvents(); });
      g.appendChild(el);
    }
  }
  $('#calPrev').addEventListener('click', () => { view.m -= 1; if (view.m < 0) { view.m = 11; view.y -= 1; } renderCal(); });
  $('#calNext').addEventListener('click', () => { view.m += 1; if (view.m > 11) { view.m = 0; view.y += 1; } renderCal(); });

  function renderEvents() {
    const today = new Date();
    $('#evTitle').textContent = sameDay(sel, today) ? `Today, ${sel.getDate()} ${MONTHS[sel.getMonth()]}` : `${DAYS[sel.getDay()]}, ${sel.getDate()} ${MONTHS[sel.getMonth()]}`;
    const list = $('#evList');
    list.textContent = '';
    const day = rems.filter((r) => sameDay(new Date(r.at), sel));
    if (!day.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No events'; list.appendChild(e); }
    day.forEach((r) => {
      const row = document.createElement('div'); row.className = 'ev';
      const dot = document.createElement('span'); dot.className = 'dot';
      const t = document.createElement('span'); t.className = 'txt'; t.textContent = r.text;
      const w = document.createElement('span'); w.className = 'when'; w.textContent = hm(r.at);
      const x = document.createElement('button'); x.className = 'mini'; x.innerHTML = icon('x', 11);
      x.addEventListener('click', () => isle.delReminder(r.id));
      row.append(dot, t, w, x);
      list.appendChild(row);
    });
  }
  function parseEvent(str) {
    const m = str.match(/(?:^|\s)(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*$/i);
    if (!m || (!m[2] && !m[3])) return null;
    let h = Number(m[1]); const min = Number(m[2] || 0);
    if (m[3]) { const pm = m[3].toLowerCase() === 'pm'; h = (h % 12) + (pm ? 12 : 0); }
    if (h > 23 || min > 59) return null;
    return { title: str.slice(0, m.index).trim() || 'Event', h, min };
  }
  $('#evText').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const p = parseEvent(e.target.value.trim());
    if (!p) { flash('Add a time'); return; }
    const at = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate(), p.h, p.min, 0, 0);
    if (at.getTime() <= Date.now()) { flash('Pick a future time'); return; }
    isle.addReminder(p.title, at.getTime());
    e.target.value = '';
    flash('Event added');
  });

  function renderWorlds() {
    const zones = [
      [Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop().replace(/_/g, ' '), undefined],
      ['Tokyo', 'Asia/Tokyo'], ['London', 'Europe/London'], ['New York', 'America/New_York'],
    ];
    const el = $('#worlds');
    el.textContent = '';
    zones.forEach(([name, tz]) => {
      let s = '';
      try {
        s = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date());
      } catch (_) { return; }
      const sp = document.createElement('span'); sp.textContent = name;
      const b = document.createElement('b'); b.textContent = s;
      sp.appendChild(b);
      el.appendChild(sp);
    });
  }

  // ================= boot =================
  applyCfg();
  tickClock(true);
  setInterval(tickClock, 1000);
  renderPomo();
  renderCal();
  renderEvents();
  renderClips();
  renderReminders();
  paint();
  isle.ready();
})();
