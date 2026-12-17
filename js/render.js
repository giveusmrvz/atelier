/* Atelier — moteur de rendu : fond, photos (recadrage, retouches), textes, formes, modèles, mise en page auto */
(function (A) {
  'use strict';
  const { uid } = A;
  let RK = 1; // facteur d'échelle courant (pour les ombres)
  A.setRK = k => { RK = k };

  /* ---------- polices ---------- */
  const fontsOk = new Set();
  A.ensureFont = (ff, fw) => {
    const k = fw + ' ' + ff; if (fontsOk.has(k)) return; fontsOk.add(k); A.loadFont(ff);
    const tryLoad = (n) => document.fonts?.load(`${fw} 40px "${ff}"`).then(r => { if (r && r.length) A.emit('font'); else if (n < 6) setTimeout(() => tryLoad(n + 1), 400) }).catch(() => { });
    tryLoad(0);
  };

  /* ---------- retouches photo (calculées sur les pixels, sans IA) ---------- */
  A.FILTERS = [
    ['none', 'Original', {}],
    ['kodak', 'Portra', { w: 14, t: 4, c: 6, s: 6, f: 8, st: [10, 0, -12], ht: [12, 6, -6], g: 8 }],
    ['fuji', 'Fuji', { w: -6, c: 10, s: 4, st: [-8, 6, 10], ht: [4, 8, -6], g: 6 }],
    ['cine', 'Ciné', { c: 18, s: -8, st: [-14, 4, 16], ht: [16, 6, -12] }],
    ['ambre', 'Ambre', { w: 30, s: 6, c: 8, st: [14, 4, -10] }],
    ['retro', 'Rétro', { w: 18, t: 10, c: -8, s: -14, f: 20, ht: [10, 0, 8], g: 14 }],
    ['pastel', 'Pastel', { c: -20, s: -6, b: 12, f: 22, ht: [6, 0, 10] }],
    ['brume', 'Brume', { w: -18, c: -14, s: -18, f: 22, b: 6 }],
    ['doux', 'Doux', { c: -16, s: -10, b: 6, f: 16 }],
    ['vif', 'Éclat', { c: 16, s: 30, b: 2 }],
    ['nuit', 'Nuit', { w: -24, b: -12, c: 14, s: -10, st: [-6, 0, 14] }],
    ['fane', 'Fané', { c: -24, s: -28, f: 30, w: 10, g: 10 }],
    ['noir', 'Noir', { s: -100, c: 30, b: -4, g: 10 }],
    ['argent', 'Argent', { s: -100, c: -10, f: 24, b: 6, g: 12 }],
    ['clean', 'Net', { c: 8, s: 8, h: -20 }]
  ];
  const filterParams = id => (A.FILTERS.find(f => f[0] === id) || A.FILTERS[0])[2];
  A.adjKey = adj => adj ? JSON.stringify(adj) : '';
  A.hasAdj = adj => adj && (adj.f && adj.f !== 'none' || adj.duo || ['b', 'c', 's', 'w', 'h', 'g'].some(k => adj[k]));
  A.applyAdj = (src, adj) => {
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
    if (!A.hasAdj(adj)) return c;
    const P = filterParams(adj.f), mix = k => (P[k] || 0) + (adj[k] || 0);
    const b = mix('b'), ct = mix('c'), sat = Math.max(-100, mix('s')), w = mix('w'), tint = P.t || 0, fade = P.f || 0, hl = mix('h'), grain = mix('g');
    const st = P.st || [0, 0, 0], ht = P.ht || [0, 0, 0];
    const hx = h => { const c = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)) };
    const D = adj.duo ? [...hx(adj.duo[0]), ...hx(adj.duo[1])] : null;
    const cf = (259 * (ct * 1.6 + 255)) / (255 * (259 - ct * 1.6));
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      let v = i * (1 + b / 100 * 0.7);
      v = cf * (v - 128) + 128;
      if (hl) { const t = v / 255; if (t > .5) v += hl * 0.9 * (t - .5) * 2 }
      if (fade) v = v * (1 - fade / 255) + fade;
      lut[i] = v;
    }
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data, sf = 1 + sat / 100;
    let seed = (c.width * 73856093 ^ c.height * 19349663) >>> 0; const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 1000) / 1000 };
    const gs = grain * 0.9 * Math.max(.6, Math.min(1.4, c.width / 1600));
    for (let i = 0; i < p.length; i += 4) {
      let r = lut[p[i]] + w * 0.35, gg = lut[p[i + 1]] + w * 0.06 - tint * 0.2, bb = lut[p[i + 2]] - w * 0.35 + tint * 0.1;
      const l = (0.299 * r + 0.587 * gg + 0.114 * bb) / 255;
      if (sf !== 1) { const L = l * 255; r = L + (r - L) * sf; gg = L + (gg - L) * sf; bb = L + (bb - L) * sf }
      const sw = 1 - l; r += st[0] * sw + ht[0] * l; gg += st[1] * sw + ht[1] * l; bb += st[2] * sw + ht[2] * l;
      if (gs) { const n = (rnd() - .5) * gs; r += n; gg += n; bb += n }
      if (D) { const t = Math.max(0, Math.min(1, (0.299 * r + 0.587 * gg + 0.114 * bb) / 255)); r = D[0] + (D[3] - D[0]) * t; gg = D[1] + (D[4] - D[1]) * t; bb = D[2] + (D[5] - D[2]) * t }
      p[i] = r; p[i + 1] = gg; p[i + 2] = bb;
    }
    g.putImageData(d, 0, 0);
    return c;
  };
  const ADJ = new Map();
  A.ADJ = ADJ;
  A.adjImg = (mid, img, adj) => adjusted(mid, img, adj);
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
  A.SHAPES = [
    ['rect', 'Rectangle', 'Formes'], ['round', 'Arrondi', 'Formes'], ['ellipse', 'Cercle', 'Formes'], ['tri', 'Triangle', 'Formes'], ['hex', 'Hexagone', 'Formes'], ['arch', 'Arche', 'Formes'],
    ['star', 'Étoile', 'Graphiques'], ['burst', 'Badge', 'Graphiques'], ['blob1', 'Galet', 'Graphiques'], ['blob2', 'Nuage', 'Graphiques'], ['heart', 'Cœur', 'Graphiques'], ['flower', 'Fleur', 'Graphiques'], ['spark', 'Éclat', 'Graphiques'], ['ring', 'Anneau', 'Graphiques'],
    ['line', 'Ligne', 'Lignes'], ['arrow', 'Flèche', 'Lignes'], ['wave', 'Vague', 'Lignes'], ['band', 'Bandeau', 'Lignes']
  ];
  const poly = (n, r1, r2, rot = -90) => { let d = ''; const k = r2 ? n * 2 : n; for (let i = 0; i < k; i++) { const a = (rot + i * 360 / k) * Math.PI / 180, r = r2 && i % 2 ? r2 : r1; d += (i ? 'L' : 'M') + (50 + Math.cos(a) * r).toFixed(2) + ' ' + (50 + Math.sin(a) * r).toFixed(2) } return d + 'Z' };
  const flower = () => { let d = ''; for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2, r = 38 + 12 * Math.cos(a * 6); d += (i ? 'L' : 'M') + (50 + Math.cos(a) * r).toFixed(2) + ' ' + (50 + Math.sin(a) * r).toFixed(2) } return d + 'Z' };
  const SP = {
    tri: 'M50 4 L97 94 L3 94 Z', hex: poly(6, 50, 0, 0), star: poly(5, 50, 21), burst: poly(16, 50, 41), spark: 'M50 0 C54 36 64 46 100 50 C64 54 54 64 50 100 C46 64 36 54 0 50 C36 46 46 36 50 0 Z',
    blob1: 'M73 8 C92 17 100 42 94 63 C88 85 66 99 43 96 C20 93 2 76 1 52 C0 28 16 8 38 3 C50 0 62 3 73 8 Z',
    blob2: 'M24 34 C22 16 44 6 58 16 C70 4 92 12 90 32 C102 42 98 64 82 70 C82 88 60 98 46 88 C30 98 8 88 12 70 C-2 62 2 40 24 34 Z',
    heart: 'M50 92 C22 72 2 54 2 31 C2 14 15 3 30 3 C40 3 47 9 50 16 C53 9 60 3 70 3 C85 3 98 14 98 31 C98 54 78 72 50 92 Z',
    flower: flower(), arch: 'M0 100 L0 50 A50 50 0 0 1 100 50 L100 100 Z',
    ring: 'M50 0 A50 50 0 1 1 49.99 0 Z M50 22 A28 28 0 1 0 50.01 22 Z',
    arrow: 'M0 40 L70 40 L70 18 L100 50 L70 82 L70 60 L0 60 Z',
    wave: 'M0 40 C12 20 25 20 37.5 40 C50 60 62.5 60 75 40 C87.5 20 100 20 100 40 L100 60 C87.5 40 87.5 40 75 60 C62.5 80 50 80 37.5 60 C25 40 12 40 0 60 Z'
  };
  const P2 = new Map();
  A.shapePath = (k, x, y, w, h) => {
    const d = SP[k]; if (!d) return null;
    let base = P2.get(k); if (!base) { base = new Path2D(d); P2.set(k, base) }
    const p = new Path2D(); p.addPath(base, new DOMMatrix([w / 100, 0, 0, h / 100, x, y])); return p;
  };
  const framePath = (c, o, x, y) => {
    const sp = o.mask && SP[o.mask] && o.mask !== 'arch' ? A.shapePath(o.mask, x, y, o.w, o.h) : null;
    if (sp) { c.beginPath(); return sp }
    if (o.mask === 'circle') { c.beginPath(); c.ellipse(0, 0, o.w / 2, o.h / 2, 0, 0, Math.PI * 2); return }
    if (o.mask === 'arch') { const r = o.w / 2; c.beginPath(); c.moveTo(x, y + o.h); c.lineTo(x, y + r); c.arc(0, y + r, r, Math.PI, 0); c.lineTo(x + o.w, y + o.h); c.closePath(); return }
    A.rr(c, x, y, o.w, o.h, (o.rad || 0) / 100 * Math.min(o.w, o.h));
  };

  /* ---------- fond ---------- */
  A.paintBg = (c, d, x0 = 0, W, get) => {
    const TW = W || d.w * d.n, H = d.h, b = d.bg;
    if (b.type === 'none') return;
    if (b.type === 'img') {
      c.fillStyle = b.c1 || '#0F0E0C'; c.fillRect(x0, 0, TW, H);
      const im = b.mid && get ? get(b.mid) : null;
      if (im) {
        const o = { w: TW, h: H, z: b.z || 1, ox: b.ox || 0, oy: b.oy || 0 }, g = A.imgDraw(o, im), src = A.adjImg ? A.adjImg(b.mid, im, b.adj) : im;
        const src2 = b.blur ? A.blurred('bg' + b.mid + A.adjKey(b.adj), src, b.blur) : src;
        c.save(); c.beginPath(); c.rect(x0, 0, TW, H); c.clip();
        c.translate(x0 + TW / 2, H / 2); c.rotate((b.r || 0) * Math.PI / 180);
        c.drawImage(src2, g.dx, g.dy, g.iw, g.ih); c.restore();
      }
      if (b.dim) { c.fillStyle = `rgba(0,0,0,${b.dim / 100})`; c.fillRect(x0, 0, TW, H) }
      return;
    }
    if (b.type === 'rad') {
      const g = c.createRadialGradient(x0 + TW * .3, H * .25, 0, x0 + TW * .3, H * .25, Math.hypot(TW, H) * .85); g.addColorStop(0, b.c2); g.addColorStop(1, b.c1); c.fillStyle = g; c.fillRect(x0, 0, TW, H); return;
    }
    if (b.type === 'mesh') {
      c.fillStyle = b.c1; c.fillRect(x0, 0, TW, H);
      const blobs = [[.15, .2, b.c2, .75], [.85, .35, b.c3 || b.c2, .7], [.45, .95, b.c2, .65], [1, 1, b.c3 || b.c1, .5]], R = Math.max(TW, H);
      for (const [fx, fy, col, rr] of blobs) { const cx = x0 + fx * TW, cy = fy * H, g = c.createRadialGradient(cx, cy, 0, cx, cy, R * rr); g.addColorStop(0, col); g.addColorStop(1, hexA(col, 0)); c.fillStyle = g; c.fillRect(x0, 0, TW, H) }
      return;
    }
    if (b.type === 'lin') {
      const a = (b.a || 0) * Math.PI / 180, cx = x0 + TW / 2, cy = H / 2, L = Math.abs(TW * Math.cos(a)) / 2 + Math.abs(H * Math.sin(a)) / 2;
      const g = c.createLinearGradient(cx - Math.cos(a) * L, cy - Math.sin(a) * L, cx + Math.cos(a) * L, cy + Math.sin(a) * L);
      g.addColorStop(0, b.c1); g.addColorStop(1, b.c2); c.fillStyle = g;
    } else c.fillStyle = b.c1;
    c.fillRect(x0, 0, TW, H);
  };

  const hexA = (h, a) => { const c = (h || '#000').replace('#', ''); return `rgba(${parseInt(c.slice(0, 2), 16)},${parseInt(c.slice(2, 4), 16)},${parseInt(c.slice(4, 6), 16)},${a})` };
  let NOISE = null;
  const noise = () => { if (NOISE) return NOISE; const n = document.createElement('canvas'); n.width = n.height = 256; const g = n.getContext('2d'), im = g.createImageData(256, 256); for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255 | 0; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255 } g.putImageData(im, 0, 0); return NOISE = n };
  const paintGrain = (c, d, x0, W) => { if (!d.grain) return; c.save(); c.globalAlpha = d.grain / 100 * .35; c.globalCompositeOperation = 'overlay'; const pt = c.createPattern(noise(), 'repeat'); const s = Math.max(1, d.w / 1080 * 1.4); c.translate(x0, 0); c.scale(s, s); c.fillStyle = pt; c.fillRect(0, 0, W / s, d.h / s); c.restore() };

  /* ---------- texte ---------- */
  A.fontOf = o => `${o.it ? 'italic ' : ''}${o.fw || 700} ${o.fs}px "${o.ff}", Geist, Inter, sans-serif`;
  A.layout = (c, o) => {
    c.font = A.fontOf(o);
    if ('letterSpacing' in c) c.letterSpacing = (o.ls || 0) * o.fs / 100 + 'px';
    const lines = []; let txt = o.up ? String(o.text).toUpperCase() : String(o.text);
    if (o.list) txt = txt.split('\n').map((p, i) => p.trim() ? (o.list === 'num' ? (i + 1) + '.  ' : '•  ') + p : p).join('\n');
    if (o.curve) return [txt.replace(/\n+/g, ' ')];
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
  const BLUR = new Map();
  const FADE_CACHE = new WeakMap();
  const OBJECT_BOUNDS = new WeakMap();
  const blurred = (key, im, amt) => {
    const k = key + '|' + amt + '|' + im.width; let r = BLUR.get(k); if (r) return r;
    const f = 1 + amt / 3, w = Math.max(2, Math.round(im.width / f)), h = Math.max(2, Math.round(im.height / f));
    const a = document.createElement('canvas'); a.width = w; a.height = h; const g = a.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h);
    const b = document.createElement('canvas'); b.width = Math.max(2, w >> 1); b.height = Math.max(2, h >> 1); b.getContext('2d').drawImage(a, 0, 0, b.width, b.height);
    r = document.createElement('canvas'); r.width = im.width; r.height = im.height; const gr = r.getContext('2d'); gr.imageSmoothingQuality = 'high'; gr.drawImage(b, 0, 0, im.width, im.height);
    if (BLUR.size > 24) BLUR.delete(BLUR.keys().next().value); BLUR.set(k, r); return r;
  };
  A.blurred = blurred;
  const fadeMask = (g, o) => {
    const a = (o.fade || 0) / 100, w = o.w, h = o.h, d = o.fdir || 'b';
    let gr;
    if (d === 'c') { gr = g.createRadialGradient(0, 0, Math.min(w, h) * (.5 - a * .45), 0, 0, Math.hypot(w, h) / 2) }
    else { const v = { b: [0, -h / 2, 0, h / 2], t: [0, h / 2, 0, -h / 2], r: [-w / 2, 0, w / 2, 0], l: [w / 2, 0, -w / 2, 0] }[d]; gr = g.createLinearGradient(...v) }
    if (d === 'c') { gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)') } else { gr.addColorStop(Math.max(0, 1 - a * 1.1), 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)') }
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(-w / 2, -h / 2, w, h); g.globalCompositeOperation = 'source-over';
  };
  A.paintObj = (c, o, get, opt = {}) => {
    if (o.hid) return;
    if (opt.clean && o.t === 'img' && !o.mid) return;
    c.save(); c.globalAlpha *= o.op ?? 1; c.translate(o.x + o.w / 2, o.y + o.h / 2); c.rotate((o.r || 0) * Math.PI / 180);
    const x = -o.w / 2, y = -o.h / 2;
    if (o.fx) c.scale(-1, 1); if (o.fy) c.scale(1, -1);
    if (o.t === 'img') {
      const F = (oo, xx, yy) => { const p = framePath(c, oo, xx, yy); return p ? [p] : [] };
      if (o.bw > 0) { c.save(); const p = F({ ...o, w: o.w + o.bw * 2, h: o.h + o.bw * 2, rad: o.rad }, x - o.bw, y - o.bw); c.fillStyle = o.bc || '#fff'; if (o.bsh) { c.shadowColor = 'rgba(0,0,0,.25)'; c.shadowBlur = 30 * RK; c.shadowOffsetY = 10 * RK } c.fill(...p); c.restore() }
      else if (o.bsh) { c.save(); const p = F(o, x, y); c.fillStyle = '#000'; c.shadowColor = 'rgba(0,0,0,.28)'; c.shadowBlur = 34 * RK; c.shadowOffsetY = 12 * RK; c.fill(...p); c.restore() }
      const fp = F(o, x, y); c.save(); c.clip(...fp);
      let im = o.mid && get(o.mid);
      if (im) {
        im = adjusted(o.mid + (opt.full ? '#f' : ''), im, o.adj);
        if (o.blur) im = blurred(o.mid + A.adjKey(o.adj) + (opt.full ? '#f' : ''), im, o.blur);
        const g = A.imgDraw(o, im);
        if (o.fade) {
          // Stable document-space surface: camera zoom/pan never invalidates it.
          const k = Math.min(2048 / Math.max(o.w, o.h), 2);
          const key = [o.mid, im.width, im.height, Math.round(o.w * 100) / 100, Math.round(o.h * 100) / 100, o.fade, o.fdir || 'b', A.adjKey(o.adj), o.blur || 0, opt.full ? 1 : 0].join('|');
          const cropKey = [o.z || 1, o.ox || 0, o.oy || 0].join('|');
          let cached = FADE_CACHE.get(o);
          if (!cached || cached.key !== key || cached.image !== im) {
            const tc = document.createElement('canvas');
            tc.width = Math.max(1, Math.round(o.w * k)); tc.height = Math.max(1, Math.round(o.h * k));
            cached = { key, image:im, canvas:tc, cropKey:null };
            FADE_CACHE.set(o, cached);
          }
          const tc = cached.canvas;
          if (cached.cropKey !== cropKey) {
            const w = Math.max(1, Math.round(o.w * k)), h = Math.max(1, Math.round(o.h * k));
            if (tc.width !== w) tc.width = w;
            if (tc.height !== h) tc.height = h;
            const g2 = tc.getContext('2d');
            g2.setTransform(1,0,0,1,0,0); g2.clearRect(0,0,w,h);
            g2.scale(k, k); g2.translate(o.w / 2, o.h / 2); g2.drawImage(im, g.dx, g.dy, g.iw, g.ih); fadeMask(g2, o);
            cached.cropKey = cropKey;
          }
          c.drawImage(tc, x, y, o.w, o.h);
        } else c.drawImage(im, g.dx, g.dy, g.iw, g.ih);
        if (o.adj && o.adj.v) { const rg = c.createRadialGradient(0, 0, Math.min(o.w, o.h) * 0.25, 0, 0, Math.hypot(o.w, o.h) / 2); rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, `rgba(0,0,0,${o.adj.v / 100 * 0.75})`); c.fillStyle = rg; c.fillRect(x, y, o.w, o.h) }
      } else {
        c.fillStyle = 'rgba(166,139,255,.10)'; c.fillRect(x, y, o.w, o.h);
        if (!o.mid) {
          const m = Math.min(o.w, o.h), s = m * .1, lw = Math.max(2, m * .006);
          c.restore(); c.save(); c.setLineDash([lw * 5, lw * 4]); c.strokeStyle = 'rgba(166,139,255,.75)'; c.lineWidth = lw; { const p = F(o, x + lw / 2, y + lw / 2); c.stroke(...p) } c.setLineDash([]);
          c.strokeStyle = 'rgba(243,238,230,.9)'; c.lineWidth = Math.max(2, s * .12); c.lineCap = 'round'; c.beginPath(); c.moveTo(-s / 2, -s * .3); c.lineTo(s / 2, -s * .3); c.moveTo(0, -s * .8); c.lineTo(0, s * .2); c.stroke();
          const fs = Math.max(10, Math.min(m * .07, 64)); c.font = `600 ${fs}px Geist, sans-serif`; c.fillStyle = 'rgba(243,238,230,.85)'; c.textAlign = 'center'; c.textBaseline = 'top'; c.fillText('Ajouter une photo', 0, s * .55);
        }
      }
      c.restore();
    } else if (o.t === 'shape') {
      let pth = null;
      if (o.k === 'ellipse') { c.beginPath(); c.ellipse(0, 0, o.w / 2, o.h / 2, 0, 0, Math.PI * 2) } else if (SP[o.k]) pth = A.shapePath(o.k, x, y, o.w, o.h); else A.rr(c, x, y, o.w, o.h, (o.rad || 0) / 100 * Math.min(o.w, o.h));
      const P = pth ? [pth, 'evenodd'] : [];
      if (o.sh) { c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = Math.min(o.w, o.h) * .12 * RK; c.shadowOffsetY = Math.min(o.w, o.h) * .04 * RK }
      if (o.fill && o.fill !== 'none') {
        if (o.fill2) { const g = c.createLinearGradient(x, y, x + o.w, y + o.h); g.addColorStop(0, o.fill); g.addColorStop(1, o.fill2); c.fillStyle = g } else c.fillStyle = o.fill;
        c.fill(...P);
      }
      c.shadowColor = 'transparent';
      if (o.sw > 0) { c.strokeStyle = o.stroke || '#fff'; c.lineWidth = o.sw; c.lineJoin = 'round'; pth ? c.stroke(pth) : c.stroke() }
    } else if (o.t === 'text') {
      A.ensureFont(o.ff, o.fw || 700);
      const lines = A.layout(c, o), lh = o.fs * (o.lh || 1.15), col = o.col || '#fff', fx = o.tfx || 'none', K = (o.fxa ?? 50) / 50, D = o.fs * .07 * K, col2 = o.col2 || '#A68BFF';
      let run, y0;
      if (o.curve) {
        const t = lines[0], tw = c.measureText(t).width, sg = o.curve > 0 ? 1 : -1, th = Math.min(Math.PI * 1.9, Math.abs(o.curve) / 100 * Math.PI * 1.9), R = tw / Math.max(th, .001);
        const sag = R * (1 - Math.cos(Math.min(th, Math.PI * 2) / 2)), chord = th < Math.PI ? 2 * R * Math.sin(th / 2) : 2 * R;
        o.w = Math.max(chord + o.fs * .3, o.fs); o.h = Math.max(sag + lh, lh) + (th > Math.PI ? R * .2 : 0);
        const apex = sg > 0 ? -o.h / 2 + lh / 2 : o.h / 2 - lh / 2;
        c.textBaseline = 'middle'; c.textAlign = 'center';
        run = (txt, dx, dy, draw) => {
          let cur = 0;
          for (const ch of txt) {
            const cw = c.measureText(ch).width, an = (cur + cw / 2 - tw / 2) / R; cur += cw;
            c.save(); c.translate(R * Math.sin(an) + dx, apex + sg * (R - R * Math.cos(an)) + dy); c.rotate(sg * an); draw(ch, 0, 0); c.restore();
          }
        };
        y0 = null;
      } else {
        o.h = Math.max(lh * lines.length, o.fs * .5); y0 = -o.h / 2; c.textBaseline = 'middle'; c.textAlign = o.al || 'left';
      }
      const ax = o.curve ? 0 : o.al === 'center' ? 0 : o.al === 'right' ? o.w / 2 : -o.w / 2;
      const shadowOn = () => { if (!o.sh) return; const an = (o.sha ?? 90) * Math.PI / 180, dd = o.fs * (o.shd ?? 6) / 100; c.shadowColor = hexA(o.shc || '#000000', (o.sho ?? 45) / 100); c.shadowBlur = o.fs * (o.shb ?? 22) / 100 * RK; c.shadowOffsetX = Math.cos(an) * dd * RK; c.shadowOffsetY = Math.sin(an) * dd * RK };
      const shadowOff = () => { c.shadowColor = 'transparent'; c.shadowOffsetX = c.shadowOffsetY = 0; c.shadowBlur = 0 };
      (o.curve ? [lines[0]] : lines).forEach((ln, i) => {
        const ly = o.curve ? 0 : y0 + (i + .5) * lh;
        const R0 = o.curve ? run : (t, dx, dy, draw) => draw(t, ax + dx, ly + dy);
        const F = (style, dx = 0, dy = 0) => { c.fillStyle = style; R0(ln, dx, dy, (t, x, y) => c.fillText(t, x, y)) };
        const S = (style, lw, dx = 0, dy = 0) => { c.strokeStyle = style; c.lineWidth = lw; c.lineJoin = 'round'; R0(ln, dx, dy, (t, x, y) => c.strokeText(t, x, y)) };
        if (o.hl && ln && !o.curve) { const tw = c.measureText(ln).width, px = o.fs * (o.hlp ?? 24) / 100, bx = o.al === 'center' ? -tw / 2 : o.al === 'right' ? ax - tw : ax; c.fillStyle = o.hl; A.rr(c, bx - px, ly - lh / 2 + lh * .04, tw + px * 2, lh * .92, o.fs * (o.hlr ?? 16) / 100); c.fill() }
        if (fx === 'retro') F(col2, D, D);
        if (fx === 'splice') { F(col2, D, D); shadowOn(); S(col, Math.max(1, o.fs * .035)); shadowOff(); return }
        if (fx === 'echo') { const a0 = c.globalAlpha; c.globalAlpha = a0 * .22; F(col, D * 2.4, D * 2.4); c.globalAlpha = a0 * .45; F(col, D * 1.2, D * 1.2); c.globalAlpha = a0 }
        if (fx === 'glitch') { F('#00E5FF', -D * .8, 0); F('#FF2E93', D * .8, 0) }
        if (fx === 'lift') { c.shadowColor = `rgba(0,0,0,${Math.min(.6, .28 * K)})`; c.shadowBlur = o.fs * .45 * RK; c.shadowOffsetY = o.fs * .08 * RK }
        else shadowOn();
        if (fx === 'neon') { c.shadowColor = col; c.shadowBlur = o.fs * .45 * K * RK; c.shadowOffsetX = c.shadowOffsetY = 0; F(col); c.shadowBlur = o.fs * .15 * RK; const a0 = c.globalAlpha; c.globalAlpha = a0 * .9; F('#FFFFFF'); c.globalAlpha = a0 }
        else if (fx === 'outline') S(col, Math.max(1, o.fs * .045))
        else if (fx === 'grad') { const tw = c.measureText(ln).width, gx = o.curve ? -tw / 2 : o.al === 'center' ? -tw / 2 : o.al === 'right' ? ax - tw : ax, gl = o.curve ? 0 : ly, gr = c.createLinearGradient(gx, gl - o.fs / 2, gx + tw, gl + o.fs / 2); gr.addColorStop(0, col); gr.addColorStop(1, col2); F(gr) }
        else F(col);
        shadowOff();
      });
      if ('letterSpacing' in c) c.letterSpacing = '0px';
    }
    c.restore();
  };
  A.slideOf = (d, o) => Math.max(0, Math.min(d.n - 1, Math.floor((o.x + o.w / 2) / d.w)));
  A.isClassic = d => d.mode === 'classic';
  /* classique : chaque slide est indépendante (fond et éléments découpés slide par slide) */
  A.paintDoc = (c, d, get, opt) => {
    const bg = !(opt && opt.nobg), viewport = opt && opt.viewport;
    const visible = o => {
      if (!viewport) return true;
      const r = o.r || 0;
      let b = OBJECT_BOUNDS.get(o);
      if (!b || b.x !== o.x || b.y !== o.y || b.w !== o.w || b.h !== o.h || b.r !== r) {
        const a = r * Math.PI / 180, co = Math.abs(Math.cos(a)), si = Math.abs(Math.sin(a));
        const hw = (co * o.w + si * o.h) / 2 + 50, hh = (si * o.w + co * o.h) / 2 + 50;
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        b = { x:o.x, y:o.y, w:o.w, h:o.h, r, l:cx-hw, right:cx+hw, t:cy-hh, bottom:cy+hh };
        OBJECT_BOUNDS.set(o,b);
      }
      return b.right >= viewport.l && b.l <= viewport.r && b.bottom >= viewport.t && b.t <= viewport.b;
    };
    if (!A.isClassic(d)) {
      if (bg) A.paintBg(c, d, 0, 0, get);
      for (const o of d.objs) {
        if (opt?.excludeIds?.has(o.id) || !visible(o)) continue;
        if (opt && opt.excludeSlide != null) { const left = opt.excludeSlide * d.w, right = left + d.w, b = { l:o.x, r:o.x+o.w }; if (!(o.r || 0) && b.l >= left && b.r <= right) continue }
        A.paintObj(c, o, get, opt);
      }
      if (bg) paintGrain(c, d, 0, d.w * d.n);
      return;
    }
    const only = opt && opt.slide != null ? opt.slide : null;
    for (let i = 0; i < d.n; i++) {
      if (only != null && i !== only) continue;
      if (opt && opt.excludeSlide === i) continue;
      const sx = i * d.w;
      if (viewport && (sx > viewport.r || sx + d.w < viewport.l || d.h < viewport.t || 0 > viewport.b)) continue;
      c.save(); c.beginPath(); c.rect(sx, 0, d.w, d.h); c.clip();
      if (bg) A.paintBg(c, d, sx, d.w, get);
      for (const o of d.objs) if (!opt?.excludeIds?.has(o.id) && A.slideOf(d, o) === i && visible(o)) A.paintObj(c, o, get, opt);
      if (bg) paintGrain(c, d, sx, d.w);
      c.restore();
    }
  };

  A.renderSlide = (d, i, scale, get, opt) => {
    const cv = document.createElement('canvas'); cv.width = Math.round(d.w * scale); cv.height = Math.round(d.h * scale);
    const c = cv.getContext('2d'); c.imageSmoothingQuality = 'high';
    c.setTransform(scale, 0, 0, scale, -i * d.w * scale, 0); RK = scale;
    c.save(); c.beginPath(); c.rect(i * d.w, 0, d.w, d.h); c.clip(); A.paintDoc(c, d, get, { ...(opt || {}), slide: i }); c.restore();
    return cv;
  };
  A.renderStrip = (cv, d, hpx, get, maxN = 99, lines = true) => {
    const n = Math.min(d.n, maxN), s = hpx / d.h, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(d.w * n * s * dpr); cv.height = Math.round(hpx * dpr);
    const c = cv.getContext('2d'); c.setTransform(s * dpr, 0, 0, s * dpr, 0, 0); RK = s * dpr;
    c.save(); c.beginPath(); c.rect(0, 0, d.w * n, d.h); c.clip(); A.paintDoc(c, d, get); c.restore();
    if (lines && !A.isClassic(d)) {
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
  const ACC = '#7B5CF0';
  const T = (x, y, w, text, fs, fw, col, extra) => ({ id: uid(), t: 'text', x, y, w, h: fs * 1.2, r: 0, op: 1, ff: 'Geist', fs: Math.round(fs), fw, col, al: 'left', lh: 1.05, text, ...extra });
  const P = (x, y, w, h, extra) => ({ id: uid(), t: 'img', x, y, w, h, r: 0, op: 1, rad: 0, mid: null, z: 1, ox: 0, oy: 0, ...extra });
  const R = (x, y, w, h, fill, extra) => ({ id: uid(), t: 'shape', k: 'rect', x, y, w, h, r: 0, op: 1, fill, rad: 0, sw: 0, ...extra });
  A.TPLS = [
    ['magazine', 'Magazine', 3, 'classic'],
    ['photos', 'Photos', 1, 'classic'],
    ['cadre', 'Photo + légende', 1, 'classic'],
    ['titre', 'Couverture', 2, 'classic'],
    ['vide', 'Vierge', 1, 'classic'],
    ['pano', 'Panorama photo', 3, 'pano'],
    ['liste', 'Titre + étapes', 4, 'pano'],
    ['ap', 'Avant / Après', 2, 'pano'],
    ['citation', 'Citation', 2, 'pano'],
    ['galerie', 'Galerie', 4, 'pano'],
    ['annonce', 'Annonce', 3, 'pano'],
    ['vide', 'Vierge', 1, 'pano']
  ];
  A.newDoc = (fmt, n, tpl, name, mode) => {
    const [w, h] = A.FORMATS[fmt] || A.FORMATS['4:5'];
    const tp = A.TPLS.find(t => t[0] === tpl && (!mode || t[3] === mode)) || A.TPLS.find(t => t[0] === tpl) || [0, 0, 1, 'classic'];
    n = Math.max(n, tp[2]);
    const d = { v: 2, id: uid(), name: name || 'Carrousel sans titre', space: A.S.space, fmt, w, h, n, mode: mode || tp[3], bg: { type: 'solid', c1: '#F7F3EC', c2: '#EEE8FF', a: 0 }, objs: [], at: Date.now(), up: Date.now() };
    const TW = w * n, o = d.objs;
    if (tpl === 'magazine') {
      d.bg = { type: 'solid', c1: '#F3EEE6', c2: '#F3EEE6', a: 0 }; d.grain = 35;
      o.push(T(w * .08, h * .06, w * .84, 'N° 01 — CARNET', w * .026, 400, '#0F0E0C', { ff: 'Space Mono', ls: 6 }));
      o.push(T(w * .08, h * .12, w * .84, 'Le titre de ton histoire', w * .13, 400, '#0F0E0C', { ff: 'Gloock', lh: .98, ls: -3 }));
      o.push(P(w * .3, h * .5, w * .62, h * .44, { mask: 'arch' }));
      o.push(T(w * .08, h * .88, w * .2, '→', w * .08, 400, '#0F0E0C', { ff: 'Gloock' }));
      for (let i = 1; i < n; i++) {
        o.push(P(i * w + w * .08, h * .07, w * .84, h * .55, { rad: 2 }));
        o.push(T(i * w + w * .08, h * .66, w * .3, String(i).padStart(2, '0') + ' / ' + String(n - 1).padStart(2, '0'), w * .026, 400, '#0F0E0C', { ff: 'Space Mono', ls: 4 }));
        o.push(T(i * w + w * .08, h * .71, w * .84, 'Un sous-titre élégant', w * .07, 400, '#0F0E0C', { ff: 'Gloock', lh: 1.02 }));
        o.push(T(i * w + w * .08, h * .82, w * .84, 'Deux phrases pour raconter ce moment, simplement.', w * .036, 400, '#3A3631', { ff: 'Geist', lh: 1.35 }));
      }
    }
    if (tpl === 'photos') { d.bg = { type: 'solid', c1: '#17150F', c2: '#17150F', a: 0 }; for (let i = 0; i < n; i++) o.push(P(i * w, 0, w, h)) }
    if (tpl === 'cadre') {
      for (let i = 0; i < n; i++) { o.push(P(i * w + w * .08, w * .08, w * .84, h - w * .08 - w * .26, { rad: 2 })); o.push(T(i * w + w * .08, h - w * .14, w * .84, i ? 'Ta légende' : 'Ton titre', w * .05, 400, '#0F0E0C', { ff: 'Gloock' })) }
    }
    if (tpl === 'titre') {
      d.bg = { type: 'solid', c1: '#0F0E0C', c2: '#0F0E0C', a: 0 };
      o.push(T(w * .08, h * .58, w * .84, 'Le titre de ton carrousel', w * .11, 400, '#F3EEE6', { ff: 'Gloock', lh: 1, ls: -2 }));
      o.push(T(w * .08, h * .86, w * .84, 'Fais glisser →', w * .04, 500, ACC));
      for (let i = 1; i < n; i++) o.push(P(i * w, 0, w, h));
    }
    if (tpl === 'pano') {
      d.bg = { type: 'solid', c1: '#101114', c2: '#2a2b30', a: 0 };
      o.push(P(0, 0, TW, h));
      o.push(T(w * .08, h * .72, w * .84, 'Une histoire en panorama', w * .085, 800, '#FFFFFF', { hl: ACC, lh: 1.2 }));
    }
    if (tpl === 'liste') {
      d.bg = { type: 'solid', c1: '#F4F4F6', c2: '#FFFFFF', a: 0 };
      const ly = h * .86, lw = Math.max(4, w * .005), dot = w * .035;
      o.push(R(w * .08, ly - lw / 2, TW - w * .16, lw, '#0B0B0F', { op: .25 }));
      o.push(T(w * .08, h * .22, w * .84, '5 idées pour bien commencer', w * .105, 400, '#0B0B0F', { lh: 1.02, ls: -2, ff: 'Gloock' }));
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
      d.bg = { type: 'lin', c1: '#EEE8FF', c2: '#F7F3EC', a: 0 };
      o.push(T(w * .1, h * .12, w * .3, '“', w * .4, 400, ACC, { ff: 'Gloock', lh: 1 }));
      o.push(T(w * .1, h * .38, w * 1.5, 'Une phrase forte qui traverse les deux slides.', w * .1, 400, '#0B0B0F', { ff: 'Gloock', lh: 1.1, ls: -2 }));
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

  /* ---------- graphisme : formats et modèles d'une page ---------- */
  A.DFORMATS = { post: [1080, 1080, 'Post carré', '1:1'], portrait: [1080, 1350, 'Post portrait', '4:5'], story: [1080, 1920, 'Story', '9:16'], a4: [1240, 1754, 'Affiche A4', 'A4'], banner: [1920, 1080, 'Bannière', '16:9'], yt: [1280, 720, 'Miniature YouTube', 'YouTube'] };
  A.DTPLS = [['d-zine', 'Collage'], ['d-swiss', 'Grille suisse'], ['d-electric', 'Électrique'], ['d-polaroid', 'Polaroïd'], ['d-folk', 'Fait main'], ['d-minimax', 'Grand mot'], ['d-citation', 'Citation'], ['d-annonce', 'Lancement'], ['d-event', 'Événement'], ['d-promo', 'Promo'], ['d-edito', 'Éditorial'], ['d-vide', 'Vierge']];
  const S_ = (k, x, y, w, h, fill, extra) => ({ id: uid(), t: 'shape', k, x, y, w, h, r: 0, op: 1, fill, rad: 0, sw: 0, ...extra });
  A.newDesign = (fmt, tpl, name) => {
    const [w, h] = A.DFORMATS[fmt] || A.DFORMATS.post, m = Math.min(w, h), land = w > h * 1.2;
    const d = { v: 2, id: uid(), kind: 'design', name: name || 'Création sans titre', space: A.S.space, fmt, w, h, n: 1, mode: 'classic', bg: { type: 'solid', c1: '#F3EEE6', c2: '#A68BFF', c3: '#FF7AB6', a: 0 }, grain: 0, objs: [], at: Date.now(), up: Date.now() };
    const o = d.objs, T2 = (x, y, ww, text, fs, extra) => T(x, y, ww, text, fs, extra.fw || 400, extra.col || '#0F0E0C', extra);
    const MONO = { ff: 'Space Mono' };
    if (tpl === 'd-zine') {
      d.bg = { type: 'solid', c1: '#EDE6D8', c2: '#EDE6D8', a: 0 }; d.grain = 55;
      const TAPE = 'rgba(206,186,146,.78)';
      o.push(P(w * .08, h * .09, m * .5, m * .6, { bw: m * .022, bc: '#FAF7F0', bsh: 1, r: -5 }));
      o.push(P(w - m * .46 - w * .07, h * .09 + m * .36, m * .46, m * .54, { bw: m * .022, bc: '#FAF7F0', bsh: 1, r: 6 }));
      o.push(R(w * .08 + m * .16, h * .09 - m * .03, m * .2, m * .055, TAPE, { r: -9 }));
      o.push(R(w - m * .3 - w * .07, h * .09 + m * .33, m * .18, m * .055, TAPE, { r: 11 }));
      o.push(T(w * .08, h - m * .3, w * .84, 'Souvenirs d’été', m * .11, 400, '#1A1712', { ff: 'Gloock', it: 1, lh: 1, ls: -2 }));
      o.push(T(w * .1, h - m * .15, w * .7, 'les meilleurs moments ♡', m * .055, 400, '#B9532F', { ff: 'Caveat', r: -3 }));
    }
    if (tpl === 'd-swiss') {
      d.bg = { type: 'solid', c1: '#F2F0EB', c2: '#F2F0EB', a: 0 }; d.grain = 20;
      o.push(T(-m * .04, h * .02, w * 1.1, '24', m * .7, 400, '#E8344E', { ff: 'Archivo Black', lh: .9, ls: -6 }));
      o.push({ ...R(w - m * .12, h * .05, m * .06, m * .06, '#111111'), k: 'ellipse' });
      o.push(R(w * .06, h * .62, w * .88, Math.max(3, m * .004), '#111111'));
      o.push(T(w * .06, h * .67, w * .38, 'PROGRAMME\nPRINTEMPS 2026', m * .025, 400, '#111111', { ...MONO, lh: 1.5 }));
      o.push(T(w * .5, h * .67, w * .44, 'Un titre court et précis pour ton message.', m * .05, 600, '#111111', { ff: 'Geist', lh: 1.12, ls: -2 }));
      o.push(T(w * .06, h - m * .08, w * .88, 'TON NOM — @TONCOMPTE', m * .022, 400, '#111111', { ...MONO, ls: 4 }));
    }
    if (tpl === 'd-electric') {
      d.bg = { type: 'mesh', c1: '#07060F', c2: '#FF2E93', c3: '#3D5AFE', a: 0 }; d.grain = 50;
      o.push(T(w * .06, h * .07, w * .6, 'COLLECTION 01', m * .026, 400, '#F3EEE6', { ...MONO, ls: 6 }));
      o.push(S_('spark', w - m * .2, h * .05, m * .12, m * .12, '#F3EEE6'));
      const y0 = h * .5 - m * .42;
      o.push(T(w * .05, y0, w * 1.2, 'NEW', m * .3, 400, '#F3EEE6', { ff: 'Anton', lh: .86, tfx: 'outline' }));
      o.push(T(w * .05, y0 + m * .27, w * 1.2, 'DROP', m * .3, 400, '#F3EEE6', { ff: 'Anton', lh: .86 }));
      o.push(T(w * .05, y0 + m * .54, w * 1.2, 'SOON', m * .3, 400, '#F3EEE6', { ff: 'Anton', lh: .86, tfx: 'outline' }));
      o.push(T(w * .06, h - m * .12, w * .88, 'Disponible le 12.03 — lien en bio', m * .034, 500, '#F3EEE6', { ff: 'Geist' }));
    }
    if (tpl === 'd-polaroid') {
      d.bg = { type: 'solid', c1: '#E7E1D6', c2: '#E7E1D6', a: 0 }; d.grain = 45;
      const pw = m * .7, px = w / 2 - pw / 2, py = Math.max(m * .07, h * .5 - pw * .7), bd = m * .035;
      o.push(R(px - bd, py - bd, pw + bd * 2, pw + bd * 4.2, '#FBF9F4', { sh: 1 }));
      o.push(P(px, py, pw, pw, { adj: { f: 'fane' } }));
      o.push(T(px, py + pw + bd * .6, pw, 'Lisbonne, été 2026', m * .06, 400, '#2B2824', { ff: 'Caveat', al: 'center' }));
      const ty = py + pw + bd * 4.2 + m * .05; if (ty < h - m * .1) o.push(T(w * .1, ty, w * .8, 'Les jours qu’on garde', m * .055, 400, '#2B2824', { ff: 'Gloock', al: 'center', it: 1 }));
    }
    if (tpl === 'd-folk') {
      d.bg = { type: 'solid', c1: '#B9532F', c2: '#B9532F', a: 0 }; d.grain = 50;
      o.push(S_('flower', -m * .12, -m * .12, m * .44, m * .44, '#F1D9B5'));
      o.push(S_('flower', w - m * .3, h - m * .32, m * .42, m * .42, '#E9A23B'));
      o.push({ ...R(w - m * .2, m * .12, m * .07, m * .07, '#F7EBDD'), k: 'ellipse' });
      o.push(T(w * .1, h * .3, w * .8, 'fait main', m * .08, 400, '#F1D9B5', { ff: 'Caveat', al: 'center', r: -4 }));
      o.push(T(w * .08, h * .4, w * .84, 'Marché de saison', m * .13, 400, '#F7EBDD', { ff: 'Gloock', lh: .98, al: 'center', ls: -2 }));
      o.push(T(w * .08, h * .72, w * .84, 'SAMEDI · 9H—13H · PLACE DU VILLAGE', m * .024, 400, '#F7EBDD', { ...MONO, al: 'center', ls: 4 }));
    }
    if (tpl === 'd-minimax') {
      d.bg = { type: 'solid', c1: '#D4F23C', c2: '#D4F23C', a: 0 }; d.grain = 30;
      o.push(T(-m * .03, -m * .05, w * 1.2, 'OUI.', m * .5, 400, '#0F0E0C', { ff: 'Anton', lh: .9 }));
      o.push(P(w - m * .5 - w * .06, h - m * .62 - m * .06, m * .5, m * .62, { mask: 'arch' }));
      o.push(T(w * .06, h - m * .3, w - m * .5 - w * .18, 'Une réponse courte, une grande idée.', m * .045, 600, '#0F0E0C', { ff: 'Geist', lh: 1.15 }));
      o.push(T(w * .06, h - m * .1, w * .4, '— 2026', m * .024, 400, '#0F0E0C', MONO));
    }
    if (tpl === 'd-citation') {
      d.bg = { type: 'mesh', c1: '#160F2E', c2: '#7B5CF0', c3: '#FF6FAE', a: 0 }; d.grain = 45;
      o.push(T2(w * .1, h * .14, m * .3, '“', m * .32, { ff: 'Gloock', col: '#F3EEE6', lh: 1 }));
      o.push(T2(w * .1, h * .4, w * .8, 'Les petites choses font les grandes histoires.', m * (land ? .085 : .095), { ff: 'Gloock', col: '#F3EEE6', lh: 1.08, ls: -1.5 }));
      o.push(T2(w * .1, h * .84, w * .8, '— TON NOM', m * .03, { ff: 'Space Mono', col: '#F3EEE6', ls: 8, op: .8 }));
    }
    if (tpl === 'd-annonce') {
      d.bg = { type: 'solid', c1: '#F3EEE6', c2: '#F3EEE6', a: 0 }; d.grain = 25;
      o.push(P(land ? w * .52 : w * .18, land ? h * .1 : h * .3, land ? w * .42 : w * .74, land ? h * .8 : h * .5, { mask: 'blob1' }));
      o.push(T2(w * .07, h * .07, land ? w * .5 : w * .86, 'NOUVEAU', m * .2, { ff: 'Anton', col: '#0F0E0C', lh: .9, ls: -1 }));
      const bs = m * .3; o.push(S_('burst', land ? w * .38 : w * .64, land ? h * .55 : h * .2, bs, bs, '#A68BFF', { r: -12 }));
      o.push(T2(land ? w * .38 : w * .64, (land ? h * .55 : h * .2) + bs * .36, bs, 'Dès\nlundi', bs * .17, { ff: 'Syne', fw: 800, col: '#0F0E0C', al: 'center', lh: 1, r: -12 }));
      o.push(T2(w * .07, h * .88, w * .86, 'Une phrase pour présenter ce qui arrive.', m * .035, { ff: 'Geist', fw: 500, col: '#0F0E0C', lh: 1.3 }));
    }
    if (tpl === 'd-event') {
      d.bg = { type: 'solid', c1: '#0F0E0C', c2: '#0F0E0C', a: 0 }; d.grain = 35;
      o.push(P(land ? w * .55 : w * .08, land ? h * .08 : h * .05, land ? w * .38 : w * .84, land ? h * .84 : h * .5, { mask: 'arch' }));
      const dy = land ? h * .1 : h * .05 + h * .5 + m * .03;
      o.push(T2(w * .08, dy, land ? w * .45 : w * .84, '24.12', m * .26, { ff: 'Bebas Neue', col: '#A68BFF', lh: .9 }));
      o.push(T2(w * .08, dy + m * .25, land ? w * .45 : w * .84, 'Le nom de ton événement', m * .07, { ff: 'Gloock', col: '#F3EEE6', lh: 1.05 }));
      o.push(T2(w * .08, h * .92, w * .84, '19H · LIEU · ENTRÉE LIBRE', m * .028, { ff: 'Space Mono', col: '#F3EEE6', ls: 6, op: .75 }));
    }
    if (tpl === 'd-promo') {
      d.bg = { type: 'rad', c1: '#E8344E', c2: '#FFB37A', a: 0 }; d.grain = 30;
      o.push(P(land ? w * .55 : w * .3, land ? h * .15 : h * .38, land ? h * .7 : w * .62, land ? h * .7 : w * .62, { mask: 'circle', bw: m * .015, bc: '#F3EEE6' }));
      o.push(T2(w * .07, h * .06, w * .86, '-30%', m * .3, { ff: 'Archivo Black', col: '#F3EEE6', lh: .9, ls: -3 }));
      o.push(S_('spark', w * .78, h * .07, m * .12, m * .12, '#F3EEE6'));
      o.push(S_('spark', w * .1, land ? h * .62 : h * .5, m * .07, m * .07, '#0F0E0C'));
      o.push(S_('round', w * .07, h * .86, m * .42, m * .09, '#0F0E0C', { rad: 50 }));
      o.push(T2(w * .07, h * .86 + m * .025, m * .42, 'Je fonce →', m * .035, { ff: 'Geist', fw: 700, col: '#F3EEE6', al: 'center', lh: 1.2 }));
    }
    if (tpl === 'd-edito') {
      d.bg = { type: 'solid', c1: '#0F0E0C', c2: '#0F0E0C', a: 0 };
      o.push(P(0, 0, w, h));
      o.push(S_('rect', 0, h * .45, w, h * .55, 'rgba(15,14,12,0)', { fill2: 'rgba(15,14,12,.85)', r: 0 }));
      o.push(T2(w * .07, h * .06, w * .86, 'N° 01 — CARNET', m * .028, { ff: 'Space Mono', col: '#F3EEE6', ls: 8 }));
      o.push(T2(w * .07, h * .7, w * .86, 'Un titre qui donne envie', m * .1, { ff: 'Gloock', col: '#F3EEE6', lh: 1, ls: -2 }));
    }
    return d;
  };

  /* ---------- mise en page automatique des photos ---------- */
  A.LAYOUTS = [['pano', 'Panorama'], ['galerie', 'Galerie'], ['polaroid', 'Polaroïd'], ['grille3', 'Grille 3 × 3']];
  A.autoLayout = (d, ids, style, seed = 0) => {
    const W = d.w, H = d.h, out = [];
    const ms = ids.map(A.mediaById).filter(Boolean);
    const ph = (m, x, y, w, h, extra) => ({ id: uid(), t: 'img', x, y, w, h, r: 0, op: 1, rad: 0, mid: m.id, z: 1, ox: 0, oy: 0, ...extra });
    let s = 0;
    if (style === 'grille3') {
      const gap = W * .025, margin = W * .055, cellW = (W - margin * 2 - gap * 2) / 3, cellH = (H - margin * 2 - gap * 2) / 3;
      ms.forEach((m, i) => {
        const slide = Math.floor(i / 9), slot = i % 9, col = slot % 3, row = Math.floor(slot / 3);
        const x = slide * W + margin + col * (cellW + gap), y = margin + row * (cellH + gap);
        const scale = Math.min(cellW / m.w, cellH / m.h), w = m.w * scale, h = m.h * scale;
        out.push(ph(m, x + (cellW - w) / 2, y + (cellH - h) / 2, w, h, { rad: 0 }));
      });
      s = Math.ceil(ms.length / 9);
    } else if (style === 'pano') {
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
        else { out.push(ph(m, s * W + mg, mg, W - mg * 2, H - mg * 2, { rad: 0 })); s += 1 }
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
