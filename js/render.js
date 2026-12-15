/* Atelier — moteur de rendu : fond, photos (recadrage, retouches), textes, formes, modèles, mise en page auto */
(function (A) {
  'use strict';
  const { uid } = A;
  let RK = 1; // facteur d'échelle courant (pour les ombres)
  A.setRK = k => { RK = k };

  /* ---------- polices ---------- */
  const fontsOk = new Set();
  A.ensureFont = (ff, fw) => {
    const k = fw + ' ' + ff; if (fontsOk.has(k)) return; fontsOk.add(k);
    document.fonts?.load(`${fw} 40px "${ff}"`).then(() => A.emit('font')).catch(() => { });
  };

  /* ---------- retouches photo (calculées sur les pixels, sans IA) ---------- */
  A.FILTERS = [
    ['none', 'Original', {}],
    ['vif', 'Vif', { c: 18, s: 28, b: 3 }],
    ['doux', 'Doux', { c: -18, s: -12, b: 6, f: 18 }],
    ['chaud', 'Chaud', { w: 32, s: 8, c: 6 }],
    ['froid', 'Froid', { w: -30, c: 4 }],
    ['cine', 'Ciné', { c: 22, s: -10, w: 10, f: 10, t: 1 }],
    ['nb', 'N&B', { s: -100, c: 14 }],
    ['fane', 'Fané', { c: -26, s: -30, f: 30, w: 12 }]
  ];
  const filterParams = id => (A.FILTERS.find(f => f[0] === id) || A.FILTERS[0])[2];
  A.adjKey = adj => adj ? JSON.stringify(adj) : '';
  A.hasAdj = adj => adj && (adj.f && adj.f !== 'none' || ['b', 'c', 's', 'w', 'h'].some(k => adj[k]));
  A.applyAdj = (src, adj) => {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
    if (!A.hasAdj(adj)) return c;
    const P = filterParams(adj.f), mix = (k) => (P[k] || 0) + (adj[k] || 0);
    const b = mix('b'), ct = mix('c'), sat = mix('s'), w = mix('w'), fade = P.f || 0, tealOrange = P.t, hl = adj.h || 0;
    const cf = (259 * (ct * 1.6 + 255)) / (255 * (259 - ct * 1.6));
    const lutR = new Uint8ClampedArray(256), lutG = new Uint8ClampedArray(256), lutB = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      let v = i * (1 + b / 100 * 0.7);
      v = cf * (v - 128) + 128;
      if (hl) { const t = i / 255; v += hl * 0.6 * (t > 0.5 ? (t - 0.5) * 2 : -(0.5 - t) * 0.6); }
      if (fade) v = v * (1 - fade / 255) + fade;
      lutR[i] = v + w * 0.35; lutG[i] = v + w * 0.06; lutB[i] = v - w * 0.35;
    }
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data, sf = 1 + sat / 100;
    for (let i = 0; i < p.length; i += 4) {
      let r = lutR[p[i]], gg = lutG[p[i + 1]], bb = lutB[p[i + 2]];
      if (sf !== 1) { const l = 0.299 * r + 0.587 * gg + 0.114 * bb; r = l + (r - l) * sf; gg = l + (gg - l) * sf; bb = l + (bb - l) * sf; }
      if (tealOrange) { const l = (r + gg + bb) / 765; r += (l - 0.5) * 18; bb -= (l - 0.5) * 18; }
      p[i] = r; p[i + 1] = gg; p[i + 2] = bb;
    }
    g.putImageData(d, 0, 0);
    return c;
  };
  const ADJ = new Map();
  A.ADJ = ADJ;
  const adjusted = (mid, img, adj) => {
    if (!A.hasAdj(adj)) return img;
    const k = mid + '|' + img.width + '|' + A.adjKey(adj);
    let e = ADJ.get(k);
    if (!e) { e = A.applyAdj(img, adj); ADJ.set(k, e); if (ADJ.size > 40) ADJ.delete(ADJ.keys().next().value); }
    return e;
  };

  /* ---------- formes de base ---------- */
  A.rr = (c, x, y, w, h, r) => {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  };
  const framePath = (c, o, x, y) => {
    if (o.mask === 'circle') { c.beginPath(); c.ellipse(0, 0, o.w / 2, o.h / 2, 0, 0, Math.PI * 2); return }
    if (o.mask === 'arch') { const r = o.w / 2; c.beginPath(); c.moveTo(x, y + o.h); c.lineTo(x, y + r); c.arc(0, y + r, r, Math.PI, 0); c.lineTo(x + o.w, y + o.h); c.closePath(); return }
    A.rr(c, x, y, o.w, o.h, (o.rad || 0) / 100 * Math.min(o.w, o.h));
  };

  /* ---------- fond ---------- */
  A.paintBg = (c, d) => {
    const TW = d.w * d.n, H = d.h, b = d.bg;
    if (b.type === 'lin') {
      const a = (b.a || 0) * Math.PI / 180, cx = TW / 2, cy = H / 2, L = Math.abs(TW * Math.cos(a)) / 2 + Math.abs(H * Math.sin(a)) / 2;
      const g = c.createLinearGradient(cx - Math.cos(a) * L, cy - Math.sin(a) * L, cx + Math.cos(a) * L, cy + Math.sin(a) * L);
      g.addColorStop(0, b.c1); g.addColorStop(1, b.c2); c.fillStyle = g;
    } else c.fillStyle = b.c1;
    c.fillRect(0, 0, TW, H);
  };

  /* ---------- texte ---------- */
  A.fontOf = o => `${o.it ? 'italic ' : ''}${o.fw || 700} ${o.fs}px "${o.ff}", Geist, Inter, sans-serif`;
  A.layout = (c, o) => {
    c.font = A.fontOf(o);
    if ('letterSpacing' in c) c.letterSpacing = (o.ls || 0) * o.fs / 100 + 'px';
    const lines = [], txt = o.up ? String(o.text).toUpperCase() : String(o.text);
    for (const p of txt.split('\n')) {
      let line = '';
      for (const w of p.split(' ')) { const t = line ? line + ' ' + w : w; if (line && c.measureText(t).width > o.w) { lines.push(line); line = w } else line = t }
      lines.push(line);
    }
    return lines;
  };

  /* ---------- un élément ---------- */
  A.imgDraw = (o, im) => {
    const z = Math.max(1, o.z || 1), s = Math.max(o.w / im.width, o.h / im.height) * z, iw = im.width * s, ih = im.height * s;
    const ex = iw - o.w, ey = ih - o.h;
    return { iw, ih, ex, ey, dx: -o.w / 2 - ex / 2 - (o.ox || 0) * ex / 2, dy: -o.h / 2 - ey / 2 - (o.oy || 0) * ey / 2 };
  };
  A.paintObj = (c, o, get, opt = {}) => {
    if (o.hid) return;
    c.save(); c.globalAlpha *= o.op ?? 1; c.translate(o.x + o.w / 2, o.y + o.h / 2); c.rotate((o.r || 0) * Math.PI / 180);
    const x = -o.w / 2, y = -o.h / 2;
    if (o.t === 'img') {
      if (o.fx) c.scale(-1, 1);
      if (o.bw > 0) { c.save(); framePath(c, { ...o, w: o.w + o.bw * 2, h: o.h + o.bw * 2, rad: o.rad }, x - o.bw, y - o.bw); c.fillStyle = o.bc || '#fff'; if (o.bsh) { c.shadowColor = 'rgba(0,0,0,.25)'; c.shadowBlur = 30 * RK; c.shadowOffsetY = 10 * RK } c.fill(); c.restore() }
      else if (o.bsh) { c.save(); framePath(c, o, x, y); c.fillStyle = '#000'; c.shadowColor = 'rgba(0,0,0,.28)'; c.shadowBlur = 34 * RK; c.shadowOffsetY = 12 * RK; c.fill(); c.restore() }
      framePath(c, o, x, y); c.save(); c.clip();
      let im = o.mid && get(o.mid);
      if (im) {
        im = adjusted(o.mid + (opt.full ? '#f' : ''), im, o.adj);
        const g = A.imgDraw(o, im); c.drawImage(im, g.dx, g.dy, g.iw, g.ih);
        if (o.adj && o.adj.v) { const rg = c.createRadialGradient(0, 0, Math.min(o.w, o.h) * 0.25, 0, 0, Math.hypot(o.w, o.h) / 2); rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, `rgba(0,0,0,${o.adj.v / 100 * 0.75})`); c.fillStyle = rg; c.fillRect(x, y, o.w, o.h) }
      } else {
        c.fillStyle = 'rgba(140,140,150,.28)'; c.fillRect(x, y, o.w, o.h);
        if (!o.mid) { const s = Math.min(o.w, o.h) * .14; c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(2, s * .09); c.lineCap = 'round'; c.beginPath(); c.moveTo(-s / 2, 0); c.lineTo(s / 2, 0); c.moveTo(0, -s / 2); c.lineTo(0, s / 2); c.stroke() }
      }
      c.restore();
    } else if (o.t === 'shape') {
      if (o.k === 'ellipse') { c.beginPath(); c.ellipse(0, 0, o.w / 2, o.h / 2, 0, 0, Math.PI * 2) } else A.rr(c, x, y, o.w, o.h, (o.rad || 0) / 100 * Math.min(o.w, o.h));
      if (o.fill && o.fill !== 'none') {
        if (o.fill2) { const g = c.createLinearGradient(x, y, x + o.w, y + o.h); g.addColorStop(0, o.fill); g.addColorStop(1, o.fill2); c.fillStyle = g } else c.fillStyle = o.fill;
        c.fill();
      }
      if (o.sw > 0) { c.strokeStyle = o.stroke || '#fff'; c.lineWidth = o.sw; c.stroke() }
    } else if (o.t === 'text') {
      A.ensureFont(o.ff, o.fw || 700);
      const lines = A.layout(c, o), lh = o.fs * (o.lh || 1.15);
      o.h = Math.max(lh * lines.length, o.fs * .5);
      const y0 = -o.h / 2; c.textBaseline = 'middle'; c.textAlign = o.al || 'left';
      const ax = o.al === 'center' ? 0 : o.al === 'right' ? o.w / 2 : -o.w / 2;
      lines.forEach((ln, i) => {
        const ly = y0 + (i + .5) * lh;
        if (o.hl && ln) { const tw = c.measureText(ln).width, px = o.fs * .24, bx = o.al === 'center' ? -tw / 2 : o.al === 'right' ? ax - tw : ax; c.fillStyle = o.hl; A.rr(c, bx - px, ly - lh / 2 + lh * .04, tw + px * 2, lh * .92, o.fs * .16); c.fill() }
        if (o.sh) { c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = o.fs * .18 * RK; c.shadowOffsetY = o.fs * .05 * RK }
        c.fillStyle = o.col || '#fff'; c.fillText(ln, ax, ly); c.shadowColor = 'transparent';
      });
      if ('letterSpacing' in c) c.letterSpacing = '0px';
    }
    c.restore();
  };
  A.paintDoc = (c, d, get, opt) => { A.paintBg(c, d); for (const o of d.objs) A.paintObj(c, o, get, opt) };

  A.renderSlide = (d, i, scale, get, opt) => {
    const cv = document.createElement('canvas'); cv.width = Math.round(d.w * scale); cv.height = Math.round(d.h * scale);
    const c = cv.getContext('2d'); c.imageSmoothingQuality = 'high';
    c.setTransform(scale, 0, 0, scale, -i * d.w * scale, 0); RK = scale;
    c.save(); c.beginPath(); c.rect(i * d.w, 0, d.w, d.h); c.clip(); A.paintDoc(c, d, get, opt); c.restore();
    return cv;
  };
  A.renderStrip = (cv, d, hpx, get, maxN = 99, lines = true) => {
    const n = Math.min(d.n, maxN), s = hpx / d.h, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(d.w * n * s * dpr); cv.height = Math.round(hpx * dpr);
    const c = cv.getContext('2d'); c.setTransform(s * dpr, 0, 0, s * dpr, 0, 0); RK = s * dpr;
    c.save(); c.beginPath(); c.rect(0, 0, d.w * n, d.h); c.clip(); A.paintDoc(c, d, get); c.restore();
    if (lines) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.strokeStyle = 'rgba(255,255,255,.6)'; c.setLineDash([3, 3]); c.lineWidth = 1;
      for (let i = 1; i < n; i++) { const x = Math.round(i * d.w * s) + .5; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, hpx); c.stroke() }
    }
    return cv;
  };
  A.makeThumb = d => {
    const cv = document.createElement('canvas'); A.renderStrip(cv, d, 150, A.prevImg, 5);
    const dpr = Math.min(2, devicePixelRatio || 1), o = document.createElement('canvas');
    o.width = Math.round(cv.width / dpr); o.height = 150; o.getContext('2d').drawImage(cv, 0, 0, o.width, o.height);
    try { return o.toDataURL('image/jpeg', .74) } catch (e) { return '' }
  };

  /* ---------- modèles ---------- */
  const ACC = '#2F5BFF';
  const T = (x, y, w, text, fs, fw, col, extra) => ({ id: uid(), t: 'text', x, y, w, h: fs * 1.2, r: 0, op: 1, ff: 'Geist', fs: Math.round(fs), fw, col, al: 'left', lh: 1.05, text, ...extra });
  const P = (x, y, w, h, extra) => ({ id: uid(), t: 'img', x, y, w, h, r: 0, op: 1, rad: 0, mid: null, z: 1, ox: 0, oy: 0, ...extra });
  const R = (x, y, w, h, fill, extra) => ({ id: uid(), t: 'shape', k: 'rect', x, y, w, h, r: 0, op: 1, fill, rad: 0, sw: 0, ...extra });
  A.TPLS = [
    ['vide', 'Toile vierge', 1],
    ['pano', 'Panorama photo', 3],
    ['liste', 'Titre + étapes', 4],
    ['ap', 'Avant / Après', 2],
    ['citation', 'Citation', 2],
    ['galerie', 'Galerie', 4],
    ['annonce', 'Annonce', 3]
  ];
  A.newDoc = (fmt, n, tpl, name) => {
    const [w, h] = A.FORMATS[fmt] || A.FORMATS['4:5'];
    const min = (A.TPLS.find(t => t[0] === tpl) || [0, 0, 1])[2];
    if (tpl !== 'vide') n = Math.max(n, min);
    const d = { v: 2, id: uid(), name: name || 'Carrousel sans titre', space: A.S.space, fmt, w, h, n, bg: { type: 'solid', c1: '#FFFFFF', c2: '#EAF0FF', a: 0 }, objs: [], at: Date.now(), up: Date.now() };
    const TW = w * n, o = d.objs;
    if (tpl === 'pano') {
      d.bg = { type: 'solid', c1: '#101114', c2: '#2a2b30', a: 0 };
      o.push(P(0, 0, TW, h));
      o.push(T(w * .08, h * .72, w * .84, 'Une histoire en panorama', w * .085, 800, '#FFFFFF', { hl: ACC, lh: 1.2 }));
    }
    if (tpl === 'liste') {
      d.bg = { type: 'solid', c1: '#F4F4F6', c2: '#FFFFFF', a: 0 };
      const ly = h * .86, lw = Math.max(4, w * .005), dot = w * .035;
      o.push(R(w * .08, ly - lw / 2, TW - w * .16, lw, '#0B0B0F', { op: .25 }));
      o.push(T(w * .08, h * .22, w * .84, '5 idées pour bien commencer', w * .105, 800, '#0B0B0F', { lh: 1.02, ls: -3 }));
      o.push(T(w * .08, h * .6, w * .7, 'Fais glisser →', w * .045, 500, ACC));
      for (let i = 1; i < n; i++) {
        o.push(T(i * w + w * .08, h * .12, w * .5, String(i).padStart(2, '0'), w * .2, 800, ACC, { ls: -4 }));
        o.push(T(i * w + w * .08, h * .42, w * .84, 'Écris ici l’idée numéro ' + i + '. Une ou deux phrases suffisent.', w * .055, 500, '#0B0B0F', { lh: 1.25 }));
        o.push({ ...R(i * w + w * .08 - dot / 2, ly - dot / 2, dot, dot, ACC), k: 'ellipse' });
      }
    }
    if (tpl === 'ap') {
      d.bg = { type: 'solid', c1: '#F3EFE8', c2: '#FFFFFF', a: 0 };
      [0, 1].forEach(i => {
        o.push(P(i * w + w * .07, h * .07, w * .86, h * .86, { rad: 3 }));
        o.push(T(i * w + w * .12, h * .12, w * .5, i ? 'Après' : 'Avant', w * .06, 700, '#FFFFFF', { hl: i ? ACC : '#0B0B0F', lh: 1.3 }));
      });
      const c = w * .17; o.push({ ...R(w - c / 2, h / 2 - c / 2, c, c, '#0B0B0F', { sw: Math.round(w * .008), stroke: '#F3EFE8' }), k: 'ellipse' });
      o.push(T(w - c / 2, h / 2 - w * .05, c, '→', w * .08, 700, '#FFFFFF', { al: 'center', lh: 1.2 }));
    }
    if (tpl === 'citation') {
      d.bg = { type: 'lin', c1: '#EAF0FF', c2: '#FFFFFF', a: 0 };
      o.push(T(w * .1, h * .12, w * .3, '“', w * .4, 800, ACC, { ff: 'Fraunces', lh: 1 }));
      o.push(T(w * .1, h * .38, w * 1.5, 'Une phrase forte qui traverse les deux slides.', w * .1, 600, '#0B0B0F', { ff: 'Fraunces', lh: 1.1, ls: -2 }));
      o.push(T(w + w * .4, h * .82, w * .5, '— Ton nom', w * .04, 500, '#6B6B74'));
    }
    if (tpl === 'galerie') {
      d.bg = { type: 'solid', c1: '#FFFFFF', c2: '#FFFFFF', a: 0 };
      o.push(T(w * .08, h * .1, w * .84, 'Ma sélection', w * .09, 800, '#0B0B0F', { ls: -3 }));
      o.push(P(w * .08, h * .3, w * 1.4, h * .58, { rad: 2 }));
      for (let i = 1; i < n; i++) { if (i === 1) { o.push(P(w * 1.56, h * .3, w * .36, h * .58, { rad: 2 })); continue } o.push(P(i * w + w * .08, h * .1, w * .84, h * .78, { rad: 2 })) }
    }
    if (tpl === 'annonce') {
      d.bg = { type: 'solid', c1: '#0B0B0F', c2: '#1C1D22', a: 0 };
      o.push(R(-w * .1, h * .62, TW + w * .2, h * .16, ACC, { r: -5 }));
      o.push(T(w * .08, h * .16, w * 1.8, 'Grande nouvelle', w * .16, 800, '#FFFFFF', { ls: -4, lh: .98 }));
      o.push(T(w * .08, h * .45, w * .8, 'Présente ici ce qui arrive, en une phrase.', w * .05, 500, '#C9C9D1', { lh: 1.3 }));
      o.push(P(w * 2 + w * .1, h * .1, w * .8, h * .5, { rad: 4 }));
      o.push(T(w * 2 + w * .1, h * .84, w * .8, 'Rendez-vous le [DATE]', w * .045, 600, '#FFFFFF'));
    }
    return d;
  };

  /* ---------- mise en page automatique des photos ---------- */
  A.LAYOUTS = [['pano', 'Panorama'], ['galerie', 'Galerie'], ['polaroid', 'Polaroïd']];
  A.autoLayout = (d, ids, style, seed = 0) => {
    const W = d.w, H = d.h, out = [];
    const ms = ids.map(A.mediaById).filter(Boolean);
    const ph = (m, x, y, w, h, extra) => ({ id: uid(), t: 'img', x, y, w, h, r: 0, op: 1, rad: 0, mid: m.id, z: 1, ox: 0, oy: 0, ...extra });
    let s = 0;
    if (style === 'pano') {
      ms.forEach((m, i) => {
        const k = (i + seed) % 3, land = m.w >= m.h;
        if (i === 0 || (k === 0 && land)) { out.push(ph(m, s * W, 0, W * 2, H)); s += 2 }
        else if (k === 1) { const w = W * .78, h = Math.min(H * .62, w * m.h / m.w); out.push(ph(m, (s + 1) * W - w / 2, (H - h) / 2, w, h, { bw: Math.round(W * .012), bc: '#FFFFFF', bsh: 1 })); s += 2 }
        else { out.push(ph(m, s * W, 0, W, H)); s += 1 }
      });
    } else if (style === 'galerie') {
      ms.forEach((m, i) => {
        const k = (i + seed) % 4, mg = W * .07;
        if (k === 3 && m.w > m.h) { out.push(ph(m, s * W + mg, H * .2, W * 2 - mg * 2, H * .6, { rad: 2 })); s += 2 }
        else { out.push(ph(m, s * W + mg, mg, W - mg * 2, H - mg * 2, { rad: 2 })); s += 1 }
      });
    } else {
      ms.forEach((m, i) => {
        const w = W * .62, h = w * Math.min(1.3, Math.max(.75, m.h / m.w)), slot = i * .62;
        const cx = (seed % 2 ? .62 : .5) * W + slot * W, cy = H / 2 + (i % 2 ? 1 : -1) * H * .06;
        out.push(ph(m, cx - w / 2, cy - h / 2, w, h, { bw: Math.round(W * .03), bc: '#FFFFFF', bsh: 1, r: (i % 2 ? 1 : -1) * (2.5 + (i + seed) % 3) }));
        s = Math.ceil((cx + w / 2) / W);
      });
    }
    return { objs: out, n: Math.max(1, Math.min(20, s)) };
  };
})(window.A);
