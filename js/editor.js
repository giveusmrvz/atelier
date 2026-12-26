/* Atelier — éditeur de carrousel */
(function (A) {
  'use strict';
  const { $, $$, esc, clone, uid, clamp, S, Store } = A;
  const E = A.E = { doc: null, sel: null, hist: [], hi: -1, dirty: false, saving: false, again: false, cur: 0, guides: [], dimGuides: null, crop: false, panel: null, view: A.LS.get('atelier.view') || (A.isMobile() ? 'slide' : 'canvas'), bgSelected: false };
  const V = A.V = { z: .3, x: 0, y: 0 };
  const cv = $('#cv'), cx = cv.getContext('2d');
  $('#ed').addEventListener('scroll', e => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0 });
  let DPR = 1;

  /* ---------- historique et sauvegarde ---------- */
  const snap = () => JSON.stringify({ n: E.doc.n, bg: E.doc.bg, objs: E.doc.objs });
  function setStatus(s) {
    const el = $('#status'); el.className = 'status ' + (s === 'ok' ? '' : s);
    el.lastElementChild.textContent = s === 'ok' ? (S.online ? 'Enregistré' : 'Enregistré sur l’appareil') : s === 'pending' ? 'Enregistrement…' : 'Erreur, nouvel essai…';
  }
  A.on('net', () => { if (E.doc && !E.dirty) setStatus('ok') });
  function commit() {
    const s = snap(); if (E.hist[E.hi] === s) return;
    E.hist = E.hist.slice(0, E.hi + 1); E.hist.push(s); if (E.hist.length > 100) E.hist.shift(); E.hi = E.hist.length - 1;
    markDirty(); updUndo(); thumbsLater();
  }
  A.commit = commit;
  function applySnap(s) { Object.assign(E.doc, JSON.parse(s)); if (E.sel && !selObj()) E.sel = null; E.cur = Math.min(E.cur, E.doc.n - 1); markDirty(); refreshAll(); updUndo(); renderThumbs() }
  const undo = () => { if (E.hi > 0) { E.hi--; applySnap(E.hist[E.hi]) } };
  const redo = () => { if (E.hi < E.hist.length - 1) { E.hi++; applySnap(E.hist[E.hi]) } };
  function updUndo() { $('#undoBtn').disabled = E.hi <= 0; $('#redoBtn').disabled = E.hi >= E.hist.length - 1 }
  let saveT, savePromise = null;
  function markDirty() { E.dirty = true; setStatus('pending'); clearTimeout(saveT); saveT = setTimeout(save, 700) }
  async function save() {
    if (!E.doc) return;
    if (E.saving) { E.again = true; return savePromise; }
    if (!E.dirty) return;
    clearTimeout(saveT);
    E.saving = true; E.dirty = false;
    const d = E.doc;
    d.up = Date.now();
    savePromise = (async () => {
      try {
        d.thumb = A.makeThumb(d);
        await Store.put('projects', d);
        const i = S.projects.findIndex(p => p.id === d.id), c = clone(d);
        if (i >= 0) S.projects[i] = c; else S.projects.push(c);
        setStatus(E.dirty ? 'pending' : 'ok');
      } catch (e) {
        console.error(e); E.dirty = true; setStatus('err');
        saveT = setTimeout(save, 4000);
      } finally {
        E.saving = false;
        if (E.again) {
          E.again = false;
          if (E.dirty) await save();
        }
      }
    })();
    return savePromise;
  }
  A.saveNow = save;

  /* ---------- versions ---------- */
  const stripDoc = d => { const c = clone(d); delete c.thumb; delete c.up; return c };
  async function addVersion(label) {
    const d = E.doc, v = { id: uid(), pid: d.id, at: Date.now(), up: Date.now(), label, dev: A.DEV, data: JSON.stringify(stripDoc(d)) };
    await Store.put('versions', v);
    const vs = (await Store.listVersions(d.id)).sort((a, b) => b.at - a.at);
    for (const o of vs.slice(30)) await Store.del('versions', o.id);
  }
  async function openVersions() {
    const el = A.modal(`<h2>Versions</h2><p class="muted" style="margin:0">Restaurer une version n’efface rien : l’état actuel est d’abord gardé comme version.</p><div><button class="btn primary" id="vNew">Créer une version maintenant</button></div><div class="vlist" id="vl"><div><span class="muted">Chargement…</span></div></div><div class="row"><button class="btn" id="mNo">Fermer</button></div>`);
    el.querySelector('#mNo').onclick = A.closeModal;
    el.querySelector('#vNew').onclick = async () => { const n = await A.askText('Nom de la version', 'Version du ' + new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })); if (n) { await save(); await addVersion(n); A.toast('Version créée.') } openVersions() };
    let vs = []; try { vs = (await Store.listVersions(E.doc.id)).sort((a, b) => b.at - a.at) } catch (e) { }
    const vl = el.querySelector('#vl'); if (!vl) return;
    vl.innerHTML = vs.map(v => { let n = '?'; try { n = JSON.parse(v.data).n } catch (e) { } return `<div><span>${esc(v.label)}<small>${new Date(v.at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })} · ${esc(v.dev)} · ${n} slides</small></span><button class="btn sm" data-v="${esc(v.id)}">Restaurer</button></div>` }).join('') || '<div><span class="muted">Aucune version pour l’instant.</span></div>';
    vl.onclick = async e => {
      const id = e.target.dataset.v; if (!id) return; const v = vs.find(x => x.id === id);
      await addVersion('Avant restauration'); const data = JSON.parse(v.data);
      Object.assign(E.doc, { n: data.n, bg: data.bg, objs: data.objs }); E.sel = null; E.cur = 0; commit(); refreshAll(); fit(); A.closeModal();
      A.toast('Version restaurée. L’état précédent reste disponible dans les versions.', 3500);
    };
  }

  /* ---------- ouverture et fermeture ---------- */
  A.applyRemoteProject = p => {
    if (!E.doc || E.doc.id !== p?.id || E.dirty || E.saving) return false;
    const d = clone(p); delete d.grain;
    d.objs.forEach(o => { if (o.t === 'img' && o.path && !o.mid) o.mid = o.path });
    E.doc = d; E.sel = null; E.ms = []; E.multi = false; E.crop = false;
    E.panel = null; E.bgSelected = false; E.cur = clamp(E.cur, 0, d.n - 1);
    E.hist = [snap()]; E.hi = 0; E.dirty = false; E.again = false;
    $('#pname').value = d.name;
    setStatus('ok'); updUndo(); refreshAll(); renderThumbs(); refreshLegacyThumb();
    return true;
  };
  A.openProject = async id => {
    if (anim) { cancelAnimationFrame(anim); anim = 0 }
    const p = S.projects.find(x => x.id === id); if (!p || p.del) { location.hash = ''; return }
    const d = clone(p); delete d.grain;
    d.objs.forEach(o => { if (o.t === 'img' && o.path && !o.mid) o.mid = o.path }); // compat
    Object.assign(E, { doc: d, sel: null, cur: 0, hist: [], hi: -1, dirty: false, crop: false, panel: null, bgSelected: false });
    E.hist = [snap()]; E.hi = 0;
    $('#home').hidden = true; $('#auth').hidden = true; $('#ed').hidden = false; $('#pname').value = d.name; setStatus('ok'); updUndo();
    $('#ed').classList.toggle('design', isDesign());
    setView(isDesign() ? 'slide' : (A.isMobile() ? 'slide' : E.view), true); resize(); fit(); refreshAll(); renderThumbs(); refreshLegacyThumb();
    try { const vs = (await Store.listVersions(id)).sort((a, b) => b.at - a.at), cur = JSON.stringify(stripDoc(E.doc)); if (!vs.length || vs[0].data !== cur) await addVersion('Ouverture du projet') } catch (e) { }
  };
  A.closeEditor = () => { if (anim) { cancelAnimationFrame(anim); anim = 0 } save(); E.doc = null; E.crop = false; $('#ed').hidden = true; $('#home').hidden = false; A.closePop(); A.renderHome(true) };
  $('#backBtn').onclick = () => { location.hash = '' };
  $('#pname').onchange = e => { E.doc.name = e.target.value.trim() || 'Carrousel sans titre'; markDirty() };
  $('#undoBtn').onclick = undo; $('#redoBtn').onclick = redo;
  $('#verBtn').onclick = openVersions;
  $('#prevBtn').onclick = () => { save(); A.openPreview(E.doc) };
  $('#expBtn').onclick = () => { save(); A.openExport(E.doc) };

  /* ---------- vues : toile / slide ---------- */
  const isDesign = () => E.doc?.kind === 'design';
  function setView(v, silent) {
    if (isDesign()) v = 'slide';
    E.view = v; if (!isDesign()) A.LS.set('atelier.view', v);
    $('#ed').classList.toggle('slidemode', v === 'slide');
    $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    if (!silent) { fit(); renderSlides() }
  }
  $('#viewSeg').onclick = e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) setView(v) };
  $('#snPrev').onclick = () => goSlide(E.cur - 1);
  $('#snNext').onclick = () => goSlide(E.cur + 1);

  /* ---------- dessin ---------- */
  let lastCanvasSize = { w:cv.clientWidth, h:cv.clientHeight };
  function resize(preserveFocus = true) {
    if (anim) { cancelAnimationFrame(anim); anim = 0 }
    const r = cv.getBoundingClientRect(), w = cv.clientWidth, h = cv.clientHeight;
    const focus = preserveFocus && E.doc && V.z > 0
      ? (lastPinchFocus || { doc:toDoc(lastCanvasSize.w/2,lastCanvasSize.h/2), screen:{x:w/2,y:h/2} })
      : null;
    DPR = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.max(1, Math.round(r.width * DPR));
    cv.height = Math.max(1, Math.round(r.height * DPR));
    if (focus) { V.x = focus.screen.x - focus.doc.x * V.z; V.y = focus.screen.y - focus.doc.y * V.z }
    lastCanvasSize = { w, h };
    draw();
  }
  const ro = new ResizeObserver(() => { if (E.doc) resize(true) }); ro.observe(cv);
  const area = () => {
    const W = cv.clientWidth, H = cv.clientHeight, m = A.isMobile();
    const safeTop = m ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0) : 0;
    const top = m ? 120 + safeTop : 88, bot = m ? (isDesign() ? 110 : 170) : (isDesign() ? 40 : 104), left = m ? 12 : 92, right = m ? 12 : (E.panel === 'layers' ? 456 : (selObj() || E.panel ? 332 : 92));
    return { x: left, y: top, w: Math.max(80, W - left - right), h: Math.max(80, H - top - bot) };
  };
  function fit(all) {
    if (!E.doc) return; if (anim) { cancelAnimationFrame(anim); anim = 0 } lastPinchFocus = null; const d = E.doc, a = area(), TW = d.w * d.n;
    if (E.view === 'slide') { const z = Math.min(a.w / d.w, a.h / d.h) * .94; V.z = z; V.x = a.x + (a.w - d.w * z) / 2 - E.cur * d.w * z; V.y = a.y + (a.h - d.h * z) / 2 + 8 }
    else {
      const zA = Math.min(a.w / TW, a.h / d.h), zH = a.h / d.h; let z = zA;
      if (!all && zA < zH * .45) z = Math.min(zH, a.w / (d.w * 1.35));
      V.z = z; V.y = a.y + (a.h - d.h * z) / 2 + 8; V.x = TW * z <= a.w ? a.x + (a.w - TW * z) / 2 : a.x;
    }
    draw(); updZoom();
  }
  A.fit = fit;
  let anim = 0;
  function goSlide(i, smooth = true) {
    lastPinchFocus = null;
    if (anim) { cancelAnimationFrame(anim); anim = 0 }
    const d = E.doc; i = clamp(i, 0, d.n - 1); E.cur = i; renderSlides();
    if (E.view !== 'slide') { const a = area(); V.x = a.x + a.w / 2 - (i + .5) * d.w * V.z; draw(); return }
    const a = area(), tz = V.z > 0 ? V.z : Math.min(a.w / d.w, a.h / d.h) * .94;
    const tx = a.x + (a.w - d.w * tz) / 2 - i * d.w * tz, ty = a.y + (a.h - d.h * tz) / 2 + 8;
    if (!smooth) { V.x = tx; V.y = ty; V.z = tz; draw(); updZoom(); return }
    cancelAnimationFrame(anim); const x0 = V.x, y0 = V.y, t0 = performance.now();
    const step = t => {
      const k = Math.min(1, (t - t0) / 210), e = 1 - Math.pow(1 - k, 3);
      V.x = x0 + (tx - x0) * e; V.y = y0 + (ty - y0) * e; V.z = tz;
      if (raf) { cancelAnimationFrame(raf); raf = 0 }
      paint();
      if (k < 1) anim = requestAnimationFrame(step); else anim = 0;
    };
    anim = requestAnimationFrame(step);
  }
  A.goSlide = goSlide;
  const zoomAt = (px, py, f) => { const anchor = toDoc(px,py), z = clamp(V.z * f, .03, 100); V.x = px - anchor.x * z; V.y = py - anchor.y * z; V.z = z; lastPinchFocus = { doc:anchor, screen:{x:px,y:py} }; draw(); updZoom() };
  const toDoc = (px, py) => ({ x: (px - V.x) / V.z, y: (py - V.y) / V.z });
  const scr = p => ({ x: V.x + p.x * V.z, y: V.y + p.y * V.z });
  function bgFrame() {
    const d = E.doc, b = d?.bg;
    if (!d || b?.type !== 'img' || !b.mid) return null;
    const classic = A.isClassic(d), x = classic ? E.cur * d.w : 0;
    return { id:'__atelier_background__', _bg:true, t:'img', x, y:0, w:classic ? d.w : d.w*d.n, h:d.h, r:b.r||0, z:b.z||1, ox:b.ox||0, oy:b.oy||0, mid:b.mid, fx:!!b.fx, fy:!!b.fy };
  }
  function zoomFocusIn(o) {
    const center = { x:o.x + o.w/2, y:o.y + o.h/2 };
    const p = lastZoomPoint ? toDoc(lastZoomPoint.x, lastZoomPoint.y) : center;
    const local = imageLocalPoint(o, p);
    return Math.abs(local.x) <= o.w/2 && Math.abs(local.y) <= o.h/2 ? p : center;
  }
  function imageLocalPoint(o, point, rotation = o.r || 0) {
    const dx = point.x - (o.x + o.w / 2), dy = point.y - (o.y + o.h / 2), a = rotation * Math.PI / 180;
    let x = dx * Math.cos(a) + dy * Math.sin(a), y = -dx * Math.sin(a) + dy * Math.cos(a);
    if (o.fx) x = -x; if (o.fy) y = -y;
    return { x, y };
  }
  // Keeps the same source-image point beneath the anchor while zooming or panning.
  function setImageZoomAt(o, im, fromDoc, toDoc, zoom, base = o, rotation = base?.r || 0) {
    if (!o || !im) return;
    const z0 = Math.max(1, base.z || 1), r0 = base.r || 0;
    const initial = { ...o, z: z0, ox: base.ox || 0, oy: base.oy || 0, r: r0 };
    const g0 = A.imgDraw(initial, im), scale0 = g0.iw / im.width;
    const local0 = imageLocalPoint(initial, fromDoc, r0);
    const u = (local0.x - g0.dx) / scale0, v = (local0.y - g0.dy) / scale0;
    const normalizedRotation = ((rotation + 540) % 360) - 180;
    const target = { ...initial, z: clamp(zoom, 1, 100), r: normalizedRotation, ox: 0, oy: 0 };
    const g1 = A.imgDraw(target, im), scale1 = g1.iw / im.width;
    const local1 = imageLocalPoint(target, toDoc, target.r);
    const dx = local1.x - u * scale1, dy = local1.y - v * scale1;
    const ox = g1.ex > 0 ? clamp(-2 * (dx + o.w / 2 + g1.ex / 2) / g1.ex, -1, 1) : 0;
    const oy = g1.ey > 0 ? clamp(-2 * (dy + o.h / 2 + g1.ey / 2) / g1.ey, -1, 1) : 0;
    if (o._bg) Object.assign(E.doc.bg, { z:target.z, ox, oy, r:target.r });
    else Object.assign(o, { z:target.z, ox, oy, r:target.r });
  }
  let raf = 0, dragRenderCache = null, dragRenderSurface = null;
  function draw() { if (!E.doc || raf) return; raf = requestAnimationFrame(() => { raf = 0; paint() }) }
  A.draw = draw;
  function paintArtBase(c, d, viewport, excludeIds = null, moving = false) {
    const TW = d.w * d.n, slide = E.view === 'slide', fx0 = slide ? E.cur * d.w : 0, fw = slide ? d.w : TW;
    const k = DPR * V.z, R = 14 / V.z;
    c.setTransform(k,0,0,k,DPR*V.x,DPR*V.y); A.setRK(k);
    c.imageSmoothingQuality = moving ? 'medium' : 'high';
    if (slide) {
      const ghostOpt = { viewport, excludeSlide:E.cur, excludeIds };
      c.save(); A.rr(c,0,0,TW,d.h,R); c.clip(); c.globalAlpha=.28; A.paintDoc(c,d,A.prevImg,ghostOpt); c.restore();
    }
    c.save(); c.shadowColor='rgba(0,0,0,.55)'; c.shadowBlur=(moving?18:50)*DPR; c.shadowOffsetY=(moving?6:14)*DPR;
    c.fillStyle=d.bg.type==='none'?checker(c):'#1A1816'; A.rr(c,fx0,0,fw,d.h,R); c.fill(); c.restore();
    c.save(); A.rr(c,fx0,0,fw,d.h,R); c.clip();
    A.paintDoc(c,d,A.prevImg,{ viewport, excludeIds, ...(slide && A.isClassic(d) ? {slide:E.cur} : {}) });
    c.restore();
  }
  let thumbRefreshTimer = 0, thumbRefreshDoc = null;
  function refreshLegacyThumb() {
    const d = E.doc;
    if (!d || d.thumbVersion === 2) return;
    const mids = [...new Set([d.bg?.mid, ...d.objs.filter(o => o.t === 'img').map(o => o.mid)].filter(Boolean))];
    const images = mids.map(mid => A.prevImg(mid));
    if (images.some(img => !img)) return; // wait until every source image has finished loading
    clearTimeout(thumbRefreshTimer); thumbRefreshDoc = d;
    thumbRefreshTimer = setTimeout(async () => {
      if (E.doc !== d || thumbRefreshDoc !== d) return;
      const thumb = A.makeThumb(d);
      if (!thumb) return;
      d.thumb = thumb; d.thumbVersion = 2;
      const index = S.projects.findIndex(p => p.id === d.id);
      if (index >= 0) {
        S.projects[index] = { ...S.projects[index], thumb, thumbVersion:2 };
        try { await Store.put('projects', S.projects[index]) } catch (e) { console.warn('Actualisation de la vignette', e) }
      }
    }, 350);
  }
  A.on('img', () => { draw(); thumbsLater(); refreshLegacyThumb() }); A.on('font', () => { draw(); thumbsLater() });
  function corners(o) { const c0x = o.x + o.w / 2, c0y = o.y + o.h / 2, a = (o.r || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => { const lx = sx * o.w / 2, ly = sy * o.h / 2; return { x: c0x + lx * c - ly * s, y: c0y + lx * s + ly * c } }) }
  function handles(o) {
    const cs = corners(o).map(scr), a = (o.r || 0) * Math.PI / 180, top = { x: (cs[0].x + cs[1].x) / 2, y: (cs[0].y + cs[1].y) / 2 };
    const H = cs.map((p, i) => ({ t: 'c', i, ...p }));
    H.push({ t: 'rot', x: top.x + Math.sin(a) * 30, y: top.y - Math.cos(a) * 30 });
    if (o.t === 'text') H.push({ t: 'w', x: (cs[1].x + cs[2].x) / 2, y: (cs[1].y + cs[2].y) / 2 });
    return H;
  }
  let CHK = null;
  const checker = c => { if (!CHK) { const n = document.createElement('canvas'); n.width = n.height = 32; const g = n.getContext('2d'); g.fillStyle = '#2B2824'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#3A3631'; g.fillRect(0, 0, 16, 16); g.fillRect(16, 16, 16, 16); CHK = n } const p = c.createPattern(CHK, 'repeat'); p.setTransform?.(new DOMMatrix().scale(1 / V.z)); return p };
  function paint() {
    if (!E.doc) return;
    const d = E.doc, c = cx, TW = d.w * d.n;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
    const k = DPR * V.z; c.setTransform(k, 0, 0, k, DPR * V.x, DPR * V.y); A.setRK(k);
    const moving = !!anim || (G && ['move','mmove','res','w','rot','crop','bgmove','bgzoom','bgrot','bgselect','pan','swipe','pinch','nativeTouchPinch','nativeTouchBg','pinchobj','pinchcrop','pinchbg'].includes(G.m));
    c.imageSmoothingQuality = moving ? 'medium' : 'high';
    const R = 14 / V.z, slide = E.view === 'slide';
    const viewport = { l:(-V.x)/V.z-28, t:(-V.y)/V.z-28, r:(cv.clientWidth-V.x)/V.z+28, b:(cv.clientHeight-V.y)/V.z+28 };
    const dragMode = G && G.moved && ['move','mmove','res','w','rot','crop'].includes(G.m);
    const dragObjects = dragMode
      ? (G.m === 'mmove' ? G.list.filter(o=>!o.lk) : G.o ? [G.o] : [])
      : [];
    const movingIds = dragObjects.length ? new Set(dragObjects.map(o=>o.id)) : null;
    if (dragObjects.length) {
      const valid = dragRenderCache && dragRenderCache.gesture === G &&
        dragRenderCache.width === cv.width && dragRenderCache.height === cv.height &&
        dragRenderCache.x === V.x && dragRenderCache.y === V.y && dragRenderCache.z === V.z &&
        dragRenderCache.slide === E.cur && dragRenderCache.doc === d;
      if (!valid) {
        if (!dragRenderSurface) dragRenderSurface = document.createElement('canvas');
        const surface = dragRenderSurface;
        if (surface.width !== cv.width) surface.width = cv.width;
        if (surface.height !== cv.height) surface.height = cv.height;
        const sc = surface.getContext('2d');
        sc.setTransform(1,0,0,1,0,0); sc.clearRect(0,0,surface.width,surface.height);
        paintArtBase(sc,d,viewport,movingIds,true);
        dragRenderCache = { gesture:G, canvas:surface, width:cv.width, height:cv.height, x:V.x, y:V.y, z:V.z, slide:E.cur, doc:d };
      }
      c.setTransform(1,0,0,1,0,0); c.clearRect(0,0,cv.width,cv.height); c.drawImage(dragRenderCache.canvas,0,0);
      c.setTransform(k,0,0,k,DPR*V.x,DPR*V.y); A.setRK(k);
      c.save();
      if (slide) { A.rr(c,E.cur*d.w,0,d.w,d.h,R); c.clip() }
      for (const o of dragObjects) A.paintObj(c,o,A.prevImg);
      c.restore();
    } else {
      dragRenderCache = null;
      paintArtBase(c,d,viewport,null,moving);
    }
    if (E.crop) { const o = selObj(); if (o && o.t === 'img' && o.mid) { const im = A.prevImg(o.mid); if (im) { c.save(); c.translate(o.x + o.w / 2, o.y + o.h / 2); c.rotate((o.r || 0) * Math.PI / 180); if (o.fx) c.scale(-1, 1); const g = A.imgDraw(o, im); c.globalAlpha = .35; c.drawImage(im, g.dx, g.dy, g.iw, g.ih); c.restore() } } }
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    const sw = d.w * V.z, sh = d.h * V.z;
    if (!slide && A.isClassic(d)) { c.fillStyle = '#0F0E0C'; for (let i = 1; i < d.n; i++) c.fillRect(Math.round(V.x + i * sw) - 3, V.y - 1, 6, sh + 2) }
    else if (!slide) for (let i = 1; i < d.n; i++) { const x = Math.round(V.x + i * sw) + .5; c.setLineDash([4, 6]); c.lineWidth = 1; c.strokeStyle = 'rgba(243,238,230,.35)'; c.beginPath(); c.moveTo(x, V.y); c.lineTo(x, V.y + sh); c.stroke() }
    c.setLineDash([]); c.font = '500 11px "Geist Mono", ui-monospace, monospace'; c.textAlign = 'center'; c.textBaseline = 'bottom';
    for (let i = 0; i < d.n; i++) { c.fillStyle = i === E.cur ? '#A68BFF' : 'rgba(243,238,230,.4)'; c.fillText(String(i + 1).padStart(2, '0'), V.x + (i + .5) * sw, V.y - 10) }
    const emptySlides = new Set();
    // The empty-slide CTA is static UI. Skip its full document scan during gestures.
    if (!moving) {
      for (let i = 0; i < d.n; i++) if (!slide || i === E.cur) emptySlides.add(i);
      for (const obj of d.objs) {
        if (obj.hid || !emptySlides.size) continue;
        const b = aabb(obj), first = Math.max(0, Math.floor((b.l + d.w * .03) / d.w)), last = Math.min(d.n - 1, Math.floor((b.r - d.w * .03) / d.w));
        for (let i = first; i <= last; i++) if (emptySlides.has(i) && b.r > i*d.w+d.w*.03 && b.l < (i+1)*d.w-d.w*.03 && b.b > 0 && b.t < d.h) emptySlides.delete(i);
      }
    }
    for (let i = 0; i < d.n; i++) {
      if ((slide && i !== E.cur) || !emptySlides.has(i)) continue;
      const cxs = V.x + (i + .5) * sw, cys = V.y + sh / 2, r = Math.min(28, sw * .12);
      c.fillStyle = 'rgba(166,139,255,.9)'; c.beginPath(); c.arc(cxs, cys - 10, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#0F0E0C'; c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(cxs - r * .38, cys - 10); c.lineTo(cxs + r * .38, cys - 10); c.moveTo(cxs, cys - 10 - r * .38); c.lineTo(cxs, cys - 10 + r * .38); c.stroke();
      if (sw > 140) { c.fillStyle = lum(d.bg.c1) > 150 ? 'rgba(15,14,12,.55)' : 'rgba(243,238,230,.7)'; c.font = '500 13px Geist, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'top'; c.fillText('Ajouter une photo', cxs, cys - 10 + r + 10) }
    }
    c.strokeStyle = '#A68BFF'; c.lineWidth = 1;
    for (const g of E.guides) {
      if (g.gapX) {
        const q = g.gapX, y = V.y + q.y * V.z, x1 = V.x + q.a * V.z, x2 = V.x + q.b * V.z, x3 = V.x + q.c * V.z, x4 = V.x + q.d * V.z;
        for (const [a, b] of [[x1, x2], [x3, x4]]) { c.beginPath(); c.moveTo(a, y); c.lineTo(b, y); c.moveTo(a, y - 4); c.lineTo(a, y + 4); c.moveTo(b, y - 4); c.lineTo(b, y + 4); c.stroke() }
        c.fillStyle = '#A68BFF'; c.font = '600 10px Geist Mono, monospace'; c.textAlign = 'center'; c.textBaseline = 'bottom';
        c.fillText(Math.round(Math.abs(q.b - q.a)) + ' px', (x1 + x2) / 2, y - 5); c.fillText(Math.round(Math.abs(q.d - q.c)) + ' px', (x3 + x4) / 2, y - 5);
      } else if (g.gapY) {
        const q = g.gapY, x = V.x + q.x * V.z, y1 = V.y + q.a * V.z, y2 = V.y + q.b * V.z, y3 = V.y + q.c * V.z, y4 = V.y + q.d * V.z;
        for (const [a, b] of [[y1, y2], [y3, y4]]) { c.beginPath(); c.moveTo(x, a); c.lineTo(x, b); c.moveTo(x - 4, a); c.lineTo(x + 4, a); c.moveTo(x - 4, b); c.lineTo(x + 4, b); c.stroke() }
        c.fillStyle = '#A68BFF'; c.font = '600 10px Geist Mono, monospace'; c.textAlign = 'left'; c.textBaseline = 'middle';
        c.fillText(Math.round(Math.abs(q.b - q.a)) + ' px', x + 6, (y1 + y2) / 2); c.fillText(Math.round(Math.abs(q.d - q.c)) + ' px', x + 6, (y3 + y4) / 2);
      } else {
        c.save(); c.strokeStyle = g.center ? '#F2C94C' : '#A68BFF'; c.lineWidth = g.center ? 1.6 : 1;
        c.beginPath();
        if (g.x != null) { const x = V.x + g.x * V.z; c.moveTo(x, V.y - 14); c.lineTo(x, V.y + sh + 14) }
        else if (g.y != null) { const y = V.y + g.y * V.z; c.moveTo(V.x - 14, y); c.lineTo(V.x + TW * V.z + 14, y) }
        c.stroke(); c.restore();
      }
    }
    if (E.dimGuides && selObj()) {
      const mw = E.dimGuides.matched?.w ? '✓ ' : '', mh = E.dimGuides.matched?.h ? '✓ ' : '';
      const label = mw + Math.round(E.dimGuides.w) + ' × ' + mh + Math.round(E.dimGuides.h) + ' px';
      c.font = '600 11px Geist Mono, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const w = c.measureText(label).width + 18, h = 26, b = aabb(selObj()), p = scr({ x: (b.l + b.r) / 2, y: b.t });
      A.rr(c, p.x - w / 2, p.y - 34, w, h, 13); c.fillStyle = '#A68BFF'; c.fill();
      c.fillStyle = '#0F0E0C'; c.fillText(label, p.x, p.y - 21);
    }
    if (E.grid) {
      c.save(); c.strokeStyle = 'rgba(166,139,255,.55)'; c.lineWidth = 1; c.setLineDash([3, 5]);
      for (let i = 0; i < d.n; i++) { const x0 = V.x + i * sw, mg = Math.min(d.w, d.h) * .06 * V.z; c.strokeRect(x0 + mg, V.y + mg, sw - mg * 2, sh - mg * 2); c.beginPath(); for (const f of [1 / 3, 2 / 3]) { c.moveTo(x0 + sw * f, V.y); c.lineTo(x0 + sw * f, V.y + sh); c.moveTo(x0, V.y + sh * f); c.lineTo(x0 + sw, V.y + sh * f) } c.stroke() }
      c.restore();
    }
    // Instagram safe zone: subtle editor guides, never included in exports.
    {
      const portrait = d.h / d.w > 1.5, square = d.h / d.w < 1.1;
      const mx = d.w * (portrait ? .07 : square ? .06 : .05);
      const mt = d.h * (portrait ? .12 : square ? .06 : .07);
      const mb = d.h * (portrait ? .19 : square ? .06 : .07);
      c.save();
      c.strokeStyle = 'rgba(255,255,255,.38)';
      c.lineWidth = 1;
      c.setLineDash([4, 5]);
      for (let i = 0; i < d.n; i++) {
        if (slide && i !== E.cur) continue;
        const sx = V.x + i * sw, sy = V.y;
        c.beginPath();
        c.moveTo(sx + mx * V.z, sy); c.lineTo(sx + mx * V.z, sy + sh);
        c.moveTo(sx + sw - mx * V.z, sy); c.lineTo(sx + sw - mx * V.z, sy + sh);
        c.moveTo(sx, sy + mt * V.z); c.lineTo(sx + sw, sy + mt * V.z);
        c.moveTo(sx, sy + sh - mb * V.z); c.lineTo(sx + sw, sy + sh - mb * V.z);
        c.stroke();
      }
      c.setLineDash([]);
      c.restore();
    }
    if (G?.m === 'selectbox' && G.p0 && G.p1) {
      const p0 = scr(G.p0), p1 = scr(G.p1), x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y), w = Math.abs(p1.x - p0.x), h = Math.abs(p1.y - p0.y);
      c.save(); c.fillStyle = 'rgba(166,139,255,.13)'; c.strokeStyle = '#A68BFF'; c.lineWidth = 1.5; c.setLineDash([6, 4]); c.fillRect(x, y, w, h); c.strokeRect(x, y, w, h); c.restore();
    }
    const activeGroup = G?.list?.length > 1 && (G.m === 'mmove' || G.m === 'pinchobj') ? G.list : isMulti() ? selSet() : [];
    if (activeGroup.length > 1) {
      const list = activeGroup;
      c.save(); c.strokeStyle = '#A68BFF'; c.lineWidth = 1.8; c.setLineDash([5, 4]);
      for (const m of list) {
        const cs = corners(m).map(scr);
        c.beginPath(); cs.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.closePath(); c.stroke();
      }
      c.setLineDash([]); c.lineWidth = 2.2;
      const b = selBox(list), p0 = scr({ x: b.l, y: b.t }), p1 = scr({ x: b.r, y: b.b });
      A.rr(c, p0.x - 7, p0.y - 7, p1.x - p0.x + 14, p1.y - p0.y + 14, 10); c.stroke();
      c.restore();
    }
    const o = isMulti() ? null : (E.bgSelected ? bgFrame() : selObj());
    if (E.bgSelected && !o) {
      c.save(); c.strokeStyle = '#A68BFF'; c.lineWidth = 2; c.setLineDash([6,4]);
      const bx = E.cur * d.w; c.strokeRect(V.x + bx * V.z, V.y, d.w * V.z, d.h * V.z);
      c.restore();
    }
    if (o && !o.hid) {
      const cs = corners(o).map(scr); c.strokeStyle = '#A68BFF'; c.lineWidth = 2; c.beginPath(); cs.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.closePath(); c.stroke();
      if (!o.lk && !E.crop) {
        const hs = handles(o), top = { x: (cs[0].x + cs[1].x) / 2, y: (cs[0].y + cs[1].y) / 2 }, rh = hs.find(h => h.t === 'rot');
        c.beginPath(); c.moveTo(top.x, top.y); c.lineTo(rh.x, rh.y); c.stroke();
        const big = A.isMobile() ? 1.3 : 1;
        for (const h of hs) { c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 6; c.shadowOffsetY = 1; c.fillStyle = h.t === 'rot' ? '#A68BFF' : '#F3EEE6'; c.strokeStyle = '#A68BFF'; c.lineWidth = 2; c.beginPath(); if (h.t === 'rot') c.arc(h.x, h.y, 8 * big, 0, Math.PI * 2); else if (h.t === 'w') A.rr(c, h.x - 5 * big, h.y - 12 * big, 10 * big, 24 * big, 5 * big); else c.arc(h.x, h.y, 7 * big, 0, Math.PI * 2); c.fill(); c.shadowColor = 'transparent'; c.stroke(); c.restore() }
        const spans = Math.floor((aabb(o).r - 1) / d.w) - Math.floor((aabb(o).l + 1) / d.w);
        if (spans >= 1 && !A.isClassic(d)) { const b = cs.reduce((m, p) => ({ x: Math.min(m.x, p.x), y: Math.max(m.y, p.y) }), { x: 1e9, y: -1e9 }); const t = `Traverse ${spans + 1} slides`; c.font = '600 11px Geist, sans-serif'; const tw = c.measureText(t).width + 18; c.fillStyle = '#A68BFF'; A.rr(c, b.x, b.y + 12, tw, 24, 12); c.fill(); c.fillStyle = '#0F0E0C'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(t, b.x + 9, b.y + 24) }
      } else if (o.lk) { c.fillStyle = '#A68BFF'; c.font = '600 11px Geist, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText('Verrouillé', cs[0].x, cs[0].y - 6) }
    }
    $('#snPrev').disabled = E.cur <= 0; $('#snNext').disabled = E.cur >= d.n - 1;
  }
  function updZoom() { const z = $('#zLbl'); if (z) z.textContent = Math.round(V.z * 100) + ' %' }
  const selObj = () => E.doc?.objs.find(o => o.id === E.sel);
  A.selObj = selObj;
  function hits(p) { const out = [], objs = E.doc.objs; for (let i = objs.length - 1; i >= 0; i--) { const o = objs[i]; if (o.hid) continue; const a = -(o.r || 0) * Math.PI / 180, dx = p.x - (o.x + o.w / 2), dy = p.y - (o.y + o.h / 2), lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a); if (Math.abs(lx) <= o.w / 2 && Math.abs(ly) <= o.h / 2) out.push(o) } if (out.length > 1) { const textHits = out.filter(o => o.t === 'text'), others = out.filter(o => o.t !== 'text'); return [...textHits, ...others] } return out }
  const slideOf = o => { const d = E.doc; return clamp(Math.floor((o.x + o.w / 2) / d.w), 0, d.n - 1) };
  const slideEmpty = i => { const d = E.doc, L = i * d.w + d.w * .03, R = (i + 1) * d.w - d.w * .03; return !d.objs.some(o => { if (o.hid) return false; const b = aabb(o); return b.r > L && b.l < R && b.b > 0 && b.t < d.h }) };
  const slideAt = p => { const d = E.doc; if (p.y < 0 || p.y > d.h || p.x < 0 || p.x > d.w * d.n) return null; return clamp(Math.floor(p.x / d.w), 0, d.n - 1) };
  const visSlide = () => { if (E.view === 'slide') return E.cur; const d = E.doc; return clamp(Math.floor(((cv.clientWidth / 2 - V.x) / V.z) / d.w), 0, d.n - 1) };
  const selSet = () => { const ids = E.ms && E.ms.length > 1 ? E.ms : E.sel ? [E.sel] : []; return E.doc ? E.doc.objs.filter(o => ids.includes(o.id)) : [] };
  const isMulti = () => E.ms && E.ms.length > 1;
  function toggleMulti(t) {
    let ms = E.ms && E.ms.length ? [...E.ms] : E.sel ? [E.sel] : [];
    const ids = t.g ? E.doc.objs.filter(x => x.g === t.g).map(x => x.id) : [t.id];
    if (ms.includes(t.id)) ms = ms.filter(i => !ids.includes(i)); else ms.push(...ids.filter(i => !ms.includes(i)));
    E.ms = ms; E.sel = ms[ms.length - 1] || null; E.panel = E.sel ? 'props' : null; A.buzz?.(8); refreshAll();
  }
  function selBox(list = selSet()) { const bs = list.map(aabb); return { l: Math.min(...bs.map(b => b.l)), r: Math.max(...bs.map(b => b.r)), t: Math.min(...bs.map(b => b.t)), b: Math.max(...bs.map(b => b.b)) } }
  function select(id, opts = {}) {
    E.bgSelected = false;
    if (E.sel !== id) { E.crop = false; E.msheet = false } E.sel = id; const o = selObj();
    E.ms = o && o.g ? E.doc.objs.filter(x => x.g === o.g).map(x => x.id) : [];
    if (!id) E.multi = false;
    if (o && E.view !== 'slide') E.cur = slideOf(o);
    if (id) E.panel = 'props'; else if (!opts.keepPanel) E.panel = null;
    if (id && A.buzz) A.buzz(10);
    refreshAll();
  }
  A.select = select;
  function refreshAll() { renderInsp(); renderCtx(); renderSlides(); draw(); $('#cropTip').hidden = !E.crop; $$('.tools button').forEach(b => b.classList.toggle('on', (b.dataset.tool === 'layers' && E.panel === 'layers') || (b.dataset.tool === 'bg' && E.panel === 'doc'))) }
  A.refreshAll = refreshAll;

  /* ---------- pointeur ---------- */
  const PT = new Map(); let G = null;
  function aabb(o) { const cs = corners(o), xs = cs.map(p => p.x), ys = cs.map(p => p.y); return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) } }
  function makeSnapCache(ignore = new Set()) {
    const d = E.doc, bySlide = new Map();
    const portrait = d.h / d.w > 1.5, square = d.h / d.w < 1.1;
    const mx = d.w * (portrait ? .07 : square ? .06 : .05);
    const my = d.h * (portrait ? .12 : square ? .06 : .07);
    const mb = d.h * (portrait ? .19 : square ? .06 : .07);
    for (let si = 0; si < d.n; si++) {
      bySlide.set(si, {
        peerBounds:[],
        X:[si*d.w,si*d.w+mx,(si+.5)*d.w,(si+1)*d.w-mx,(si+1)*d.w],
        Y:[0,my,d.h/2,d.h-mb,d.h], rows:[], cols:[]
      });
    }
    for (const q of d.objs) {
      if (ignore.has(q) || q.hid) continue;
      const si = slideOf(q), data = bySlide.get(si);
      if (data) data.peerBounds.push({ q, b:aabb(q) });
    }
    for (const data of bySlide.values()) {
      for (const {b} of data.peerBounds) {
        data.X.push(b.l,b.r,(b.l+b.r)/2);
        data.Y.push(b.t,b.b,(b.t+b.b)/2);
      }
      data.rows = [...data.peerBounds].sort((a,b)=>a.b.l-b.b.l);
      data.cols = [...data.peerBounds].sort((a,b)=>a.b.t-b.b.t);
    }
    return bySlide;
  }
  function snapMove(o, ignore = null, cache = null) {
    // Accrochage léger : 14 px à l'écran. En poursuivant le geste au-delà, on sort du guide.
    const d = E.doc, th = 22 / Math.max(.05, V.z), bx = aabb(o), si = slideOf(o);
    const cached = cache?.get?.(si);
    const data = cached || (() => {
      const peers = d.objs.filter(q => q !== o && !ignore?.has(q) && !q.hid && slideOf(q) === si).map(q => ({ q, b:aabb(q) }));
      const X = [si*d.w,si*d.w+d.w*.05,(si+.5)*d.w,(si+1)*d.w-d.w*.05,(si+1)*d.w];
      const Y = [0,d.h*.05,d.h/2,d.h*.95,d.h];
      for (const {b} of peers) { X.push(b.l,b.r,(b.l+b.r)/2); Y.push(b.t,b.b,(b.t+b.b)/2) }
      return { peerBounds:peers, X, Y, rows:[...peers].sort((a,b)=>a.b.l-b.b.l), cols:[...peers].sort((a,b)=>a.b.t-b.b.t) };
    })();
    const X = data.X, Y = data.Y, peerBounds = data.peerBounds;
    E.guides = [];
    const cx0 = (bx.l + bx.r) / 2, cy0 = (bx.t + bx.b) / 2;
    let dx = null, gx = null, dy = null, gy = null, gapX = null, gapY = null, centerX = false, centerY = false;
    const takeX = (delta, target, gap, isCenter = false) => { if (Math.abs(delta) < th && (dx == null || Math.abs(delta) < Math.abs(dx))) { dx = delta; gx = target; gapX = gap || null; centerX = isCenter } };
    const takeY = (delta, target, gap, isCenter = false) => { if (Math.abs(delta) < th && (dy == null || Math.abs(delta) < Math.abs(dy))) { dy = delta; gy = target; gapY = gap || null; centerY = isCenter } };
    const slideCenterX = (si + .5) * d.w, slideCenterY = d.h / 2;
    for (const x of X) for (const edge of [bx.l, cx0, bx.r]) takeX(x - edge, x, null, Math.abs(edge - cx0) < .5 && Math.abs(x - slideCenterX) < .5);
    for (const y of Y) for (const edge of [bx.t, cy0, bx.b]) takeY(y - edge, y, null, Math.abs(edge - cy0) < .5 && Math.abs(y - slideCenterY) < .5);
    const overlaps = (a1, a2, b1, b2) => Math.min(a2, b2) - Math.max(a1, b1) > -th;
    // Equal-spacing candidates only need neighbours in the same visual row or column.
    // Sorting once avoids the old all-pairs O(n²) work on every pointer movement.
    const rowPeers = data.rows.filter(({ b }) => overlaps(bx.t, bx.b, b.t, b.b));
    for (let i = 0; i < rowPeers.length - 1; i++) {
      const a = rowPeers[i].b, b = rowPeers[i + 1].b;
      if (!overlaps(a.t, a.b, b.t, b.b)) continue;
      const [left, right] = a.l <= b.l ? [a, b] : [b, a], space = right.l - left.r, free = space - (bx.r - bx.l);
      if (free >= 0) {
        const half = free / 2, target = left.r + half;
        takeX(target - bx.l, target, { gapX: { a:left.r, b:target, c:target+(bx.r-bx.l), d:right.l, y:(Math.max(bx.t,left.t,right.t)+Math.min(bx.b,left.b,right.b))/2 } });
      }
      if (space >= 0) {
        const before = left.l - space - (bx.r - bx.l), after = right.r + space;
        takeX(before - bx.l, before, { gapX: { a:before+(bx.r-bx.l), b:left.l, c:left.r, d:right.l, y:(Math.max(bx.t,left.t,right.t)+Math.min(bx.b,left.b,right.b))/2 } });
        takeX(after - bx.l, after, { gapX: { a:right.r, b:after, c:left.r, d:right.l, y:(Math.max(bx.t,left.t,right.t)+Math.min(bx.b,left.b,right.b))/2 } });
      }
    }
    const colPeers = data.cols.filter(({ b }) => overlaps(bx.l, bx.r, b.l, b.r));
    for (let i = 0; i < colPeers.length - 1; i++) {
      const a = colPeers[i].b, b = colPeers[i + 1].b;
      if (!overlaps(a.l, a.r, b.l, b.r)) continue;
      const [top, bottom] = a.t <= b.t ? [a, b] : [b, a], space = bottom.t - top.b, free = space - (bx.b - bx.t);
      if (free >= 0) {
        const half = free / 2, target = top.b + half;
        takeY(target - bx.t, target, { gapY: { a:top.b, b:target, c:target+(bx.b-bx.t), d:bottom.t, x:(Math.max(bx.l,top.l,bottom.l)+Math.min(bx.r,top.r,bottom.r))/2 } });
      }
      if (space >= 0) {
        const before = top.t - space - (bx.b - bx.t), after = bottom.b + space;
        takeY(before - bx.t, before, { gapY: { a:before+(bx.b-bx.t), b:top.t, c:top.b, d:bottom.t, x:(Math.max(bx.l,top.l,bottom.l)+Math.min(bx.r,top.r,bottom.r))/2 } });
        takeY(after - bx.t, after, { gapY: { a:bottom.b, b:after, c:top.b, d:bottom.t, x:(Math.max(bx.l,top.l,bottom.l)+Math.min(bx.r,top.r,bottom.r))/2 } });
      }
    }
    // A guide gently attracts the element while it is inside the short snap radius.
    // Continuing the drag beyond that radius releases it, so placement is never locked.
    if (dx != null) { o.x += dx; E.guides.push({ x:gx, center:centerX }); if (gapX) E.guides.push(gapX) }
    if (dy != null) { o.y += dy; E.guides.push({ y:gy, center:centerY }); if (gapY) E.guides.push(gapY) }
  }
  const local = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } };
  let touchPinch = null;
  let lastZoomPoint = null, lastPinchFocus = null;
  // The zoom buttons use the last point the user indicated on the canvas, not its center.
  cv.addEventListener('pointermove', e => { lastZoomPoint = local(e) }, { passive: true });
  cv.addEventListener('pointerdown', e => { lastZoomPoint = local(e) }, { passive: true });
  const zoomAnchor = () => lastZoomPoint || { x:cv.clientWidth/2, y:cv.clientHeight/2 };
  let lastTap = 0, lastHitCycle = null;
  let lpTimer;
  cv.addEventListener('pointerdown', e => {
    if (!E.doc) return; cv.setPointerCapture(e.pointerId); A.closePop(); const lp = local(e); PT.set(e.pointerId, lp);
    if (PT.size === 1) lastPinchFocus = null;
    if (PT.size === 2) {
      const [a, b] = [...PT.values()]; if (G && G.moved && G.m !== 'pan' && G.m !== 'swipe') commit();
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const midScreen = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const midDoc = toDoc(midScreen.x, midScreen.y);
      const o = selObj();
      // On mobile, two fingers zoom the canvas, not the selected object.
      // Photo-content zoom remains available in the dedicated crop mode.
      G = E.crop && o
        ? { m:'pinchcrop', o, z0:o.z||1, ox0:o.ox||0, oy0:o.oy||0, r0:o.r||0, anchorDoc:midDoc, d0:distance }
        : { m:'pinch', d0:distance, z0:V.z, anchorDoc:midDoc };
      E.guides = []; return;
    }
    if (PT.size > 2) return;
    const p = toDoc(lp.x, lp.y), o = isMulti() ? null : (E.bgSelected ? bgFrame() : selObj()), R = e.pointerType === 'touch' ? 22 : 12;
    if (E.pip) { pickColorAt(p); G = { m: 'dead' }; return }
    if (E.crop && o) { if (hits(p).includes(o) || true) { G = { m: 'crop', o, lp, ox: o.ox || 0, oy: o.oy || 0, moved: false }; return } }
    if (o && !o.lk && !o.hid) {
      const h = handles(o).find(h => Math.hypot(h.x - lp.x, h.y - lp.y) < R);
      if (h) {
        const o0 = clone(o), cs = corners(o);
        if (o._bg) {
          const center = { x:o.x+o.w/2, y:o.y+o.h/2 };
          if (h.t === 'rot') G = { m:'bgrot', o, bg0:{...E.doc.bg}, center, angle0:Math.atan2(p.y-center.y,p.x-center.x)*180/Math.PI };
          else G = { m:'bgzoom', o, bg0:{...E.doc.bg}, center, anchorDoc:p, dist0:Math.hypot(p.x-center.x,p.y-center.y) };
        } else if (h.t === 'rot') G = { m: 'rot', o, o0 };
        else if (h.t === 'w') G = { m: 'w', o, o0, fix: { x: (cs[0].x + cs[3].x) / 2, y: (cs[0].y + cs[3].y) / 2 } };
        else G = { m: 'res', o, o0, i: h.i, fix: cs[(h.i + 2) % 4] };
        G.lp = lp; return;
      }
    }
    const hs = hits(p);
    let t = hs[0] || null, cycled = false, selectedTextDoubleTap = false;
    if (hs.length > 1) {
      const now = Date.now(), ids = hs.map(x => x.id), key = ids.join('|');
      const sameSpot = lastHitCycle && lastHitCycle.key === key && now - lastHitCycle.time < 1200 &&
        Math.hypot(lp.x - lastHitCycle.x, lp.y - lastHitCycle.y) <= (e.pointerType === 'touch' ? 34 : 14);
      selectedTextDoubleTap = sameSpot && E.sel === lastHitCycle.id && E.doc.objs.some(x => x.id === E.sel && x.t === 'text') && now - lastHitCycle.time < 320;
      if (selectedTextDoubleTap) t = hs.find(x => x.id === E.sel) || t;
      if (e.altKey || (sameSpot && !selectedTextDoubleTap)) {
        const current = hs.findIndex(x => x.id === E.sel);
        const index = e.altKey ? (current + 1 + hs.length) % hs.length :
          ((lastHitCycle.index + 1) % hs.length);
        t = hs[index]; cycled = true;
        lastHitCycle = { key, index, id: t.id, x: lp.x, y: lp.y, time: now };
        A.toast(`Élément ${index + 1}/${hs.length} : ${nameOf(t)}`, 1300);
      } else {
        const index = 0;
        lastHitCycle = { key, index, id: t.id, x: lp.x, y: lp.y, time: now };
      }
    } else lastHitCycle = null;
    clearTimeout(lpTimer);
    if (t) E.bgSelected = false;
    if (t && e.pointerType === 'touch' && !E.multi) lpTimer = setTimeout(() => { if (G && !G.moved && PT.size === 1) { if (E.sel !== t.id) { E.sel = null; E.ms = [] } E.multi = true; toggleMulti(t); A.buzz?.(25);  G = { m: 'dead' } } }, 480);
    if (t && (e.shiftKey || E.multi)) { if (e.pointerType === 'mouse') { toggleMulti(t); G = { m: 'dead' }; return } G = { m: E.view === 'slide' ? 'swipe' : 'pan', lp, pd: p, vx: V.x, vy: V.y, moved: false, tapMulti: t }; return }
    if (t && isMulti() && E.ms.includes(t.id) && !E.multi) { const list = selSet(); G = { m:'mmove', list, o0s:list.map(clone), snapCache:makeSnapCache(new Set(list)), p0:p, lp, moved:false, wasSelected:true }; return }
    if (e.altKey && hs.length > 1 && o) { const k = hs.indexOf(o); t = hs[(k + 1) % hs.length] }
    if (t && e.pointerType !== 'mouse' && t.id !== E.sel) { G = { m: E.view === 'slide' ? 'swipe' : 'pan', lp, pd: p, vx: V.x, vy: V.y, moved: false, tap: t }; return }
    if (t && E.view === 'slide' && slideAt(p) !== E.cur && slideAt(p) != null) { G = { m: 'swipe', lp, pd: p, vx: V.x, vy: V.y, moved: false }; return }
    if (t) {
      const wasSelected = t.id === E.sel || (isMulti() && E.ms.includes(t.id));
      const now = Date.now(), dbl = selectedTextDoubleTap || (!cycled && wasSelected && now - lastTap < 320); lastTap = now;
      if (t.id !== E.sel) select(t.id);
      if (E.ms && E.ms.length > 1 && !E.multi) {
        const list = selSet();
        G = { m:'mmove', list, o0s:list.map(clone), snapCache:makeSnapCache(new Set(list)), p0:p, lp, moved:false, wasSelected };
      } else {
        G = { m:'move', o:t, o0:clone(t), snapCache:makeSnapCache(new Set([t])), p0:p, lp, moved:false, dbl, wasSel:wasSelected };
      }
      return;
    }
    if (E.multi) {
      const si = slideAt(p);
      G = { m: 'selectbox', lp, p0: p, p1: p, slide: si == null ? visSlide() : si, moved: false };
      return;
    }
    const bg = bgFrame(), bgSlide = slideAt(p);
    if (bgSlide != null) {
      G = { m:'bgTap', lp, p0:p, slide:bgSlide, vx:V.x, vy:V.y, wasSelected:!!E.bgSelected, moved:false };
      return;
    }
    E.bgSelected = false;
    G = { m: E.view === 'slide' ? 'swipe' : 'pan', lp, pd: p, vx: V.x, vy: V.y, moved: false };
  });
  cv.addEventListener('contextmenu', e => {
    if (!E.doc) return;
    const lp = local(e), hs = hits(toDoc(lp.x, lp.y));
    if (hs.length < 2) return;
    e.preventDefault();
    A.pop(cv, [{ head: 'Choisir un élément' }, ...hs.map(o => ({
      label: `${nameOf(o)} · ${typeOf(o)}`,
      fn: () => { select(o.id); E.crop = false; refreshAll() }
    }))], 'right');
  });
  cv.addEventListener('pointermove', e => {
    if (touchPinch) return;
    if (!PT.has(e.pointerId) || !G) return; const lp = local(e); PT.set(e.pointerId, lp); if (G.m === 'dead') return;
    if (G.m === 'postpinch') return;
    if (G.m === 'pinch' || G.m === 'pinchcrop') {
      if (PT.size < 2) return;
      const [a, b] = [...PT.values()], dd = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      if (G.m === 'pinchcrop') {
        const o = G.o, im = A.prevImg(o.mid), mid = toDoc((a.x + b.x) / 2, (a.y + b.y) / 2);
        setImageZoomAt(o, im, G.anchorDoc, mid, G.z0 * dd / G.d0, { z:G.z0, ox:G.ox0, oy:G.oy0, r:G.r0 });
        draw(); return;
      }
      if (G.m === 'pinchobj' && G.list) {
        const k = Math.max(.08, dd / G.d0), cx0 = G.cx, cy0 = G.cy;
        G.list.forEach((o, i) => { const o0 = G.o0s[i]; o.w = o0.w * k; o.h = o0.h * k; if (o.t === 'text') o.fs = Math.max(6, o0.fs * k); const ccx = cx0 + (o0.x + o0.w / 2 - cx0) * k, ccy = cy0 + (o0.y + o0.h / 2 - cy0) * k; o.x = ccx - o.w / 2; o.y = ccy - o.h / 2 });
        draw(); return;
      }
      if (G.m === 'pinchobj') {
        const o = G.o, o0 = G.o0, k = Math.max(.08, dd / G.d0), cxo = o0.x + o0.w / 2, cyo = o0.y + o0.h / 2;
        o.w = o0.w * k; o.h = o0.h * k; if (o.t === 'text') o.fs = Math.max(6, o0.fs * k); o.x = cxo - o.w / 2; o.y = cyo - o.h / 2;
        let r = (o0.r || 0) + (Math.atan2(b.y - a.y, b.x - a.x) - G.a0) * 180 / Math.PI; r = ((r + 540) % 360) - 180; const sn = Math.round(r / 15) * 15; if (Math.abs(r - sn) < 4) r = sn; o.r = Math.round(r * 10) / 10;
        draw(); return;
      }
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, z = clamp(G.z0 * dd / G.d0, .03, 100);
      lastPinchFocus = { doc:G.anchorDoc, screen:mid };
      V.x = mid.x - G.anchorDoc.x * z;
      V.y = mid.y - G.anchorDoc.y * z;
      V.z = z; draw(); updZoom(); return;
    }
    if (Math.hypot(lp.x - G.lp.x, lp.y - G.lp.y) > 3) { G.moved = true; clearTimeout(lpTimer) }
    if (G.m === 'bgTap') {
      if (!G.moved) return;
      lastPinchFocus = null;
      const pending = G, dx = lp.x - pending.lp.x, dy = lp.y - pending.lp.y;
      // A horizontal gesture on a mobile slide is navigation, never background selection.
      if (A.isMobile() && E.view === 'slide' && (!pending.wasSelected || !bgFrame()) && Math.abs(dx) > Math.abs(dy) * 1.15) {
        G = { m:'swipe', lp:pending.lp, pd:pending.p0, vx:pending.vx, vy:pending.vy, moved:true };
        V.x = pending.vx + dx; draw(); return;
      }
      // A selected photo background can still be reframed with a one-finger drag.
      if (pending.wasSelected && bgFrame()) {
        const bg0 = { ...E.doc.bg }, o = bgFrame(), im = A.prevImg(bg0.mid);
        G = { m:'bgmove', o, bg0, p0:pending.p0, lp:pending.lp, moved:true };
        if (im) setImageZoomAt(o, im, pending.p0, toDoc(lp.x,lp.y), bg0.z||1, bg0);
        draw(); return;
      }
      G = { m:E.view === 'slide' ? 'pan' : 'pan', lp:pending.lp, pd:pending.p0, vx:pending.vx, vy:pending.vy, moved:true };
      V.x = pending.vx + dx; V.y = pending.vy + dy; draw(); return;
    }
    if (G.m === 'pan') { if (G.moved) { lastPinchFocus = null; V.x = G.vx + lp.x - G.lp.x; V.y = G.vy + lp.y - G.lp.y; draw() } return }
    if (G.m === 'swipe') { if (G.moved) { lastPinchFocus = null; V.x = G.vx + (lp.x - G.lp.x); draw() } return }
    if (G.m === 'bgmove' || G.m === 'bgzoom') {
      if (!G.moved) return;
      const im = A.prevImg(G.bg0.mid), dest = toDoc(lp.x, lp.y);
      let z = G.bg0.z || 1;
      if (G.m === 'bgzoom') z = clamp(z * Math.hypot(dest.x-G.center.x,dest.y-G.center.y) / Math.max(1,G.dist0),1,100);
      setImageZoomAt(G.o, im, G.m === 'bgmove' ? G.p0 : G.anchorDoc, dest, z, G.bg0);
      draw(); return;
    }
    if (G.m === 'bgrot') {
      if (!G.moved) return;
      const p = toDoc(lp.x, lp.y), angle = Math.atan2(p.y-G.center.y,p.x-G.center.x)*180/Math.PI;
      let r = (G.bg0.r || 0) + angle - G.angle0; r = ((r+540)%360)-180;
      const snap = Math.round(r/15)*15; if (Math.abs(r-snap)<3) r=snap;
      E.doc.bg.r = Math.round(r*10)/10; draw(); return;
    }
    if (G.m === 'selectbox') {
      if (Math.hypot(lp.x - G.lp.x, lp.y - G.lp.y) > 4) G.moved = true;
      G.p1 = toDoc(lp.x, lp.y); draw(); return;
    }
    if (G.m === 'crop') {
      const o = G.o, im = A.prevImg(o.mid); if (!im || !G.moved) return; const g = A.imgDraw({ ...o, ox: 0, oy: 0 }, im);
      const a = -(o.r || 0) * Math.PI / 180, ddx = (lp.x - G.lp.x) / V.z, ddy = (lp.y - G.lp.y) / V.z;
      let lx = ddx * Math.cos(a) - ddy * Math.sin(a), ly = ddx * Math.sin(a) + ddy * Math.cos(a); if (o.fx) lx = -lx;
      o.ox = g.ex > 0 ? clamp(G.ox - 2 * lx / g.ex, -1, 1) : 0; o.oy = g.ey > 0 ? clamp(G.oy - 2 * ly / g.ey, -1, 1) : 0; draw(); return;
    }
    const p = toDoc(lp.x, lp.y), o = G.o, o0 = G.o0;
    if (G.m === 'mmove') {
      if (!G.moved) return;
      G.list.forEach((m, i) => { if (m.lk) return; m.x = G.o0s[i].x + p.x - G.p0.x; m.y = G.o0s[i].y + p.y - G.p0.y });
      const movable = G.list.filter(m => !m.lk);
      if (movable.length && !e.altKey) {
        const b = selBox(movable), virtual = { x:b.l, y:b.t, w:b.r-b.l, h:b.b-b.t, r:0, t:'shape' };
        snapMove(virtual, new Set(G.list), G.snapCache);
        const dx = virtual.x - b.l, dy = virtual.y - b.t;
        if (dx || dy) movable.forEach(m => { m.x += dx; m.y += dy });
      } else E.guides = [];
      draw(); return;
    }
    if (G.m === 'move') { if (!G.moved || o.lk) return; o.x = o0.x + p.x - G.p0.x; o.y = o0.y + p.y - G.p0.y; if (e.altKey) E.guides = []; else snapMove(o, null, G.snapCache); draw(); return }
    if (G.m === 'rot') { let a = Math.atan2(p.y - (o.y + o.h / 2), p.x - (o.x + o.w / 2)) * 180 / Math.PI + 90; a = ((a + 540) % 360) - 180; const sn = Math.round(a / 15) * 15; if (Math.abs(a - sn) < 3) a = sn; o.r = Math.round(a * 10) / 10; draw(); return }
    const a = (o0.r || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), vx = p.x - G.fix.x, vy = p.y - G.fix.y, lx = vx * c + vy * s, ly = -vx * s + vy * c;
    if (G.m === 'w') { const w = Math.max(40, lx), ncx = G.fix.x + c * w / 2, ncy = G.fix.y + s * w / 2; o.w = w; o.x = ncx - w / 2; o.y = ncy - o.h / 2; draw(); return }
    if (G.m === 'res') {
      const sx = [-1, 1, 1, -1][G.i], sy = [-1, -1, 1, 1][G.i]; let w = Math.max(20, lx * sx), h = Math.max(20, ly * sy);
      const uni = o.t === 'text' || (o.t === 'img' && !e.shiftKey) || (o.t === 'shape' && e.shiftKey);
      if (uni) { const k = Math.max(.05, (lx * sx * o0.w + ly * sy * o0.h) / (o0.w * o0.w + o0.h * o0.h)); w = o0.w * k; h = o0.h * k; if (o.t === 'text') o.fs = Math.max(6, o0.fs * k) }
      const tol = 18 / Math.max(.05, V.z), peers = E.doc.objs.filter(q => q !== o && !q.hid && slideOf(q) === slideOf(o)), matched = { w: false, h: false };
      if (uni) {
        let best = null, bestDiff = Infinity;
        for (const q of peers) {
          const ratioA = w / h, ratioB = q.w / q.h, ratioDiff = Math.abs(ratioA - ratioB) / Math.max(ratioA, ratioB);
          const diff = Math.max(Math.abs(q.w - w), Math.abs(q.h - h));
          if (ratioDiff < .025 && diff < tol && diff < bestDiff) { best = q; bestDiff = diff }
        }
        if (best) { w = best.w; h = best.h; matched.w = true; matched.h = true }
      } else {
        let bestW = null, bestH = null, diffW = tol, diffH = tol;
        for (const q of peers) {
          const dw = Math.abs(q.w - w), dh = Math.abs(q.h - h);
          if (dw < diffW) { diffW = dw; bestW = q.w }
          if (dh < diffH) { diffH = dh; bestH = q.h }
        }
        if (bestW != null) { w = bestW; matched.w = true }
        if (bestH != null) { h = bestH; matched.h = true }
      }
      E.dimGuides = { w, h, matched };
      const hx = sx * w / 2, hy = sy * h / 2, ncx = G.fix.x + hx * c - hy * s, ncy = G.fix.y + hx * s + hy * c; o.w = w; o.h = h; o.x = ncx - w / 2; o.y = ncy - h / 2; draw();
    }
  });
  function endPtr(e) {
    clearTimeout(lpTimer);
    if (touchPinch) return;
    if (!PT.has(e.pointerId)) return; PT.delete(e.pointerId); if (!G) return; if (G.m === 'dead') { if (!PT.size) G = null; return }
    if (G.m === 'postpinch') { if (!PT.size) G = null; return }
    if (G.m === 'pinchbg') { commit(); renderInsp(); G = PT.size ? { m: 'dead' } : null; return }
    if (G.m === 'pinchobj' && G.list) { G.list.forEach(m => { if (m.t === 'text') m.fs = Math.round(m.fs * 10) / 10 }); commit(); renderInsp(); G = PT.size ? { m: 'dead' } : null; return }
    if (G.m === 'mmove') {
      if (G.moved) commit();
      else if (G.wasSelected) { E.sel = null; E.ms = []; E.multi = false; E.panel = null; E.bgSelected = false; refreshAll() }
      else refreshAll();
      E.guides = []; G = null; draw(); return;
    }
    if (G.m === 'pinchobj') { if (G.o.t === 'text') G.o.fs = Math.round(G.o.fs * 10) / 10; commit(); renderInsp(); G = PT.size ? { m: 'dead' } : null; return }
    if (G.m === 'pinch' || G.m === 'pinchcrop') {
      if (G.m === 'pinchcrop') { commit(); renderInsp() }
      G = PT.size ? { m:'postpinch' } : null;
      return;
    }
    if (G.m === 'bgTap') {
      if (e.type === 'pointercancel') { G = null; draw(); return }
      E.cur = G.slide; E.sel = null; E.ms = []; E.multi = false; E.crop = false;
      E.bgSelected = true; E.panel = 'doc'; G = null; refreshAll(); draw(); return;
    }
    if (G.m === 'bgmove' || G.m === 'bgzoom' || G.m === 'bgrot') { if (G.moved) commit(); renderInsp(); G = PT.size ? { m: 'dead' } : null; draw(); return }
    if (G.m === 'selectbox') {
      if (e.type === 'pointercancel') { G = null; draw(); return }
      if (G.moved) {
        const rect = { l: Math.min(G.p0.x, G.p1.x), r: Math.max(G.p0.x, G.p1.x), t: Math.min(G.p0.y, G.p1.y), b: Math.max(G.p0.y, G.p1.y) };
        const intersects = b => b.r >= rect.l && b.l <= rect.r && b.b >= rect.t && b.t <= rect.b;
        const hitsInBox = E.doc.objs.filter(o => !o.hid && !o.lk && slideOf(o) === G.slide && intersects(aabb(o)));
        const ids = new Set(hitsInBox.map(o => o.id));
        hitsInBox.forEach(o => { if (o.g) E.doc.objs.filter(x => x.g === o.g).forEach(x => ids.add(x.id)) });
        const picked = E.doc.objs.filter(o => ids.has(o.id) && !o.hid);
        E.ms = picked.length > 1 ? picked.map(o => o.id) : [];
        E.sel = picked[picked.length - 1]?.id || null;
        E.multi = false; E.panel = E.sel ? 'props' : null;
      } else {
        E.multi = false;
        if (!isMulti()) { E.ms = []; E.sel = null; E.panel = null }
      }
      G = null; refreshAll(); return;
    }
    const tapped = () => {
      const sl = G.pd ? slideAt(G.pd) : null;
      if (E.crop) endCrop();
      else if (G.tapMulti) toggleMulti(G.tapMulti);
      else if (E.multi) { }
      else if (E.view === 'canvas' && A.isMobile() && sl != null) {
        const previousZoom = V.z;
        setView('slide', true); E.cur = sl;
        const a = area(), fitted = Math.min(a.w / E.doc.w, a.h / E.doc.h) * .94;
        if (previousZoom < fitted * .85) fit(); else { V.z = previousZoom; goSlide(sl, false) }
      }
      else if (E.view === 'slide' && sl != null && sl !== E.cur) goSlide(sl);
      else if (G.tap) { select(G.tap.id); if (G.tap.t === 'img' && !G.tap.mid) pickInto(G.tap) }
      else if (sl != null && slideEmpty(sl)) { select(null); E.cur = sl; pickForSlide(sl) }
      else { if (sl != null) E.cur = sl; select(null) }
    };
    if (G.m === 'swipe') {
      const dx = V.x - G.vx;
      if (!G.moved) { const before = E.cur; tapped(); if (E.cur === before) goSlide(E.cur) }
      else if (dx < -50) goSlide(E.cur + 1); else if (dx > 50) goSlide(E.cur - 1); else goSlide(E.cur);
      E.guides = []; E.dimGuides = null; G = null; draw(); return;
    } else if (G.m === 'pan') {
      if (!G.moved) tapped();
      G = null; draw(); return;
    }
    else if (G.m === 'crop') { if (G.moved) commit(); else if (!hits(toDoc(local(e).x, local(e).y)).includes(G.o)) endCrop() }
    else if (G.m === 'move' && !G.moved) {
      const o = G.o;
      if (G.dbl && o.t === 'text') focusText();
      else if (G.wasSel) { E.sel = null; E.ms = []; E.multi = false; E.panel = null; E.crop = false; refreshAll() }
      else if (o.t === 'img' && !o.mid) pickInto(o);
    }
    else if (G.moved || G.m !== 'move') { const o = G.o; if (G.m === 'res' && o?.t === 'text') o.fs = Math.round(o.fs * 10) / 10; commit(); renderInsp() }
    E.guides = []; E.dimGuides = null; G = null; draw();
  }
  cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);

  // iOS Safari: handle two-finger canvas zoom through native Touch Events.
  // This avoids Pointer Events compatibility transitions recentering the canvas at gesture end.
  const touchPoint = t => local({ clientX:t.clientX, clientY:t.clientY });
  const startTouchPinch = e => {
    if (!E.doc || e.touches.length !== 2) return;
    e.preventDefault(); clearTimeout(lpTimer);
    const a = touchPoint(e.touches[0]), b = touchPoint(e.touches[1]);
    const mid = { x:(a.x+b.x)/2, y:(a.y+b.y)/2 }, distance = Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    const selected = selObj(), crop = !!(E.crop && selected?.t === 'img' && selected.mid);
    const bg = !crop && E.bgSelected && E.doc.bg?.type === 'img' ? bgFrame() : null;
    const base = crop
      ? { z:selected.z||1, ox:selected.ox||0, oy:selected.oy||0, r:selected.r||0 }
      : bg ? { ...E.doc.bg } : null;
    const mode = crop ? 'crop' : bg ? 'background' : 'canvas';
    const angle0 = Math.atan2(b.y-a.y,b.x-a.x);
    touchPinch = {
      mode, o:crop?selected:bg, base,
      z0:mode==='canvas'?V.z:(base.z||1),
      ox0:base?.ox||0, oy0:base?.oy||0, r0:base?.r||0,
      d0:distance, anchorDoc:toDoc(mid.x,mid.y), angle0
    };
    if (mode === 'canvas') lastPinchFocus = { doc:touchPinch.anchorDoc, screen:mid };
    else lastPinchFocus = null;
    G = { m:mode==='background'?'nativeTouchBg':'nativeTouchPinch' };
    E.guides = [];
  };
  const moveTouchPinch = e => {
    if (!touchPinch || e.touches.length < 2) return;
    e.preventDefault();
    const a = touchPoint(e.touches[0]), b = touchPoint(e.touches[1]);
    const mid = { x:(a.x+b.x)/2, y:(a.y+b.y)/2 }, distance = Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    const z = clamp(touchPinch.z0 * distance / touchPinch.d0, touchPinch.mode==='canvas' ? .03 : 1, 100);
    if (touchPinch.mode === 'crop' || touchPinch.mode === 'background') {
      const o = touchPinch.o, im = A.prevImg(touchPinch.mode==='background' ? touchPinch.base.mid : o.mid);
      if (im) {
        let rotation = touchPinch.r0;
        if (touchPinch.mode === 'background') {
          const angle = Math.atan2(b.y-a.y,b.x-a.x);
          const delta = Math.atan2(Math.sin(angle-touchPinch.angle0),Math.cos(angle-touchPinch.angle0));
          rotation = touchPinch.r0 + delta * 180 / Math.PI;
        }
        setImageZoomAt(o,im,touchPinch.anchorDoc,toDoc(mid.x,mid.y),z,touchPinch.base,rotation);
      }
    } else {
      V.x = mid.x - touchPinch.anchorDoc.x * z;
      V.y = mid.y - touchPinch.anchorDoc.y * z;
      V.z = z; lastPinchFocus = { doc:touchPinch.anchorDoc, screen:mid }; updZoom();
    }
    draw();
  };
    const endTouchPinch = e => {
    if (!touchPinch || (e.type !== 'touchcancel' && e.touches.length >= 2)) return;
    clearTimeout(lpTimer);
    const shouldCommit = touchPinch.mode === 'crop' || touchPinch.mode === 'background';
    touchPinch = null; PT.clear(); G = null; E.guides = []; E.dimGuides = null;
    if (shouldCommit) { commit(); renderInsp() }
    draw();
  };
  cv.addEventListener('touchstart',startTouchPinch,{passive:false});
  cv.addEventListener('touchmove',moveTouchPinch,{passive:false});
  cv.addEventListener('touchend',endTouchPinch,{passive:false});
  cv.addEventListener('touchcancel',endTouchPinch,{passive:false});
  cv.addEventListener('wheel', e => {
    e.preventDefault(); const lp = local(e); lastZoomPoint = lp;
    if (e.ctrlKey || e.metaKey) {
      const o = E.bgSelected ? bgFrame() : E.crop ? selObj() : null;
      if (o?.mid) {
        const im = A.prevImg(o.mid), anchor = toDoc(lp.x, lp.y), base = E.bgSelected ? { ...E.doc.bg } : { z:o.z||1, ox:o.ox||0, oy:o.oy||0, r:o.r||0 };
        setImageZoomAt(o, im, anchor, anchor, (base.z||1) * Math.exp(-e.deltaY*.01), base);
        draw(); clearTimeout(wheelT); wheelT=setTimeout(()=>{commit();renderInsp()},300); return;
      }
      zoomAt(lp.x, lp.y, Math.exp(-e.deltaY * .01)); return;
    }
    if (E.view === 'slide') { wheelAcc += e.deltaX || (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : 0); clearTimeout(wheelT); wheelT = setTimeout(() => { if (wheelAcc > 40) goSlide(E.cur + 1); else if (wheelAcc < -40) goSlide(E.cur - 1); wheelAcc = 0 }, 80); return }
    const big = Math.abs(e.deltaY) > Math.abs(e.deltaX); V.x -= big && !e.shiftKey ? e.deltaY : e.deltaX; if (e.shiftKey) V.y -= e.deltaY; draw();
  }, { passive: false });
  let wheelT, wheelAcc = 0;

  /* ---------- clavier ---------- */
  let nudgeT;
  addEventListener('keydown', e => {
    if (!E.doc || $('#ed').hidden) return;
    if (e.key === 'Escape') { if (!$('#modal').hidden) A.closeModal(); else if (E.crop) endCrop(); else select(null); return }
    if (!$('#modal').hidden || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    const mod = e.metaKey || e.ctrlKey, o = selObj();
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
    if (!o) { if (e.key === 'ArrowRight' && E.view === 'slide') goSlide(E.cur + 1); if (e.key === 'ArrowLeft' && E.view === 'slide') goSlide(E.cur - 1); return }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delObj(); return }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); dupObj(); return }
    if (e.key === 'Enter' && o.t === 'text') { e.preventDefault(); focusText(); return }
    const st = e.shiftKey ? 10 : 1, dx = { ArrowLeft: -st, ArrowRight: st }[e.key] || 0, dy = { ArrowUp: -st, ArrowDown: st }[e.key] || 0;
    if ((dx || dy) && !o.lk) { e.preventDefault(); o.x += dx; o.y += dy; draw(); clearTimeout(nudgeT); nudgeT = setTimeout(commit, 400) }
  });

  /* ---------- recadrage ---------- */
  function startCrop() { const o = selObj(); if (!o || o.t !== 'img' || !o.mid) return; E.crop = true; o.z = o.z || 1; refreshAll() }
  function endCrop() { E.crop = false; refreshAll() }
  $('#cropDone').onclick = endCrop;

  /* ---------- éléments ---------- */
  const lum = hex => { const c = (hex || '#fff').replace('#', ''); const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16); return (r * 299 + g * 587 + b * 114) / 1000 };
  const ink = () => lum(E.doc.bg.c1) > 150 ? '#0F0E0C' : '#FFFFFF';
  function add(o) { E.doc.objs.push(o); commit(); select(o.id) }
  function addText(kind, style) {
    const d = E.doc, s = visSlide();
    const P = { title: [.1, 800, 'Ton titre ici', 'Geist', 1.05, -2], sub: [.058, 600, 'Un sous-titre', 'Geist', 1.15, -1], body: [.04, 400, 'Ton texte. Raconte ici ce qui se passe sur cette slide.', 'Inter', 1.35, 0] }[kind] || [.06, 700, 'Texte', 'Geist', 1.15, 0];
    const fs = Math.round(d.w * P[0]);
    const o = { id: uid(), t: 'text', x: s * d.w + d.w * .1, y: d.h * .42, w: d.w * .8, h: fs * 1.2, r: 0, op: 1, ff: P[3], fs, fw: P[1], col: ink(), al: 'left', lh: P[4], ls: P[5], text: P[2] };
    if (style) applyStyle(o, style), o.text = style.name;
    add(o); focusText();
  }
  function addShape(k) {
    const d = E.doc, s = visSlide(), sz = Math.min(d.w, d.h) * .32;
    const o = { id: uid(), t: 'shape', k: k === 'circle' ? 'ellipse' : k === 'round' ? 'rect' : k, x: s * d.w + d.w / 2 - sz / 2, y: d.h / 2 - sz / 2, w: sz, h: sz, r: 0, op: 1, fill: (A.space().pal || [])[2] || '#A68BFF', rad: k === 'round' ? 18 : 0, sw: 0, stroke: '#FFFFFF' };
    if (k === 'arrow' || k === 'wave') { o.w = sz * 1.6; o.h = sz * .5; o.x -= sz * .3; o.y += sz * .25 }
    if (k === 'line') { o.w = d.w * .7; o.h = Math.max(4, d.w * .006); o.x = s * d.w + d.w * .15; o.y = d.h / 2; o.fill = ink() }
    if (k === 'band') { o.k = 'rect'; o.w = d.w * (isDesign() ? 1.2 : Math.min(d.n, 2.2)); o.h = d.h * .14; o.x = s * d.w + (isDesign() ? -d.w * .1 : d.w * .4); o.y = d.h * .7; o.r = -4 }
    if (k === 'line') o.k = 'rect';
    add(o);
  }
  function placePhotos(ids, targetSlide = E.cur) {
    const d = E.doc, oldSlide = E.cur, s = clamp(targetSlide, 0, d.n - 1);
    const media = [...new Set(ids)].map(A.mediaById).filter(m => m && m.w > 0 && m.h > 0);
    if (!media.length) return;
    const selected = selObj();
    if (media.length === 1 && selected?.t === 'img' && selected.mid && slideOf(selected) === s) {
      selected.mid = media[0].id; selected.ox = 0; selected.oy = 0; selected.z = 1; selected.rad = 0;
      E.cur = s; commit(); refreshAll(); renderThumbs(); return;
    }

    // Remplir d'abord les cadres photo vides de la slide ciblée.
    const frames = d.objs.filter(o => o.t === 'img' && !o.mid && slideOf(o) === s);
    if (selected?.t === 'img' && !selected.mid && slideOf(selected) === s && !frames.includes(selected)) frames.unshift(selected);
    let remaining = media.slice(), last = null;
    const filled = Math.min(frames.length, remaining.length);
    for (let i = 0; i < filled; i++) {
      const frame = frames[i], m = remaining[i];
      frame.mid = m.id; frame.ox = 0; frame.oy = 0; frame.z = 1; frame.rad = 0;
      last = frame;
    }
    remaining = remaining.slice(filled);

    const makePhoto = (m, cell) => {
      const scale = Math.min(cell.w / m.w, cell.h / m.h);
      const w = m.w * scale, h = m.h * scale;
      return {
        id: uid(), t: 'img',
        x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2,
        w, h, r: 0, op: 1, rad: 0, mid: m.id, z: 1, ox: 0, oy: 0
      };
    };

    let existing = d.objs.filter(o => o.t === 'img' && o.mid && slideOf(o) === s);
    const reflowAllPhotos = incoming => {
      const entries = [
        ...existing.map(o => ({ o, m: A.mediaById(o.mid) })),
        ...incoming.map(m => ({ o: null, m }))
      ].filter(x => x.m && x.m.w > 0 && x.m.h > 0);
      if (!entries.length) return;
      const count = entries.length;
      const cols = Math.max(2, Math.ceil(Math.sqrt(count * d.w / d.h)));
      const rows = Math.ceil(count / cols);
      const margin = Math.min(d.w, d.h) * .045, gap = Math.min(d.w, d.h) * .018;
      const cellW = (d.w - margin * 2 - gap * (cols - 1)) / cols;
      const cellH = (d.h - margin * 2 - gap * (rows - 1)) / rows;
      const created = [];
      entries.forEach((entry, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const cell = {
          x: s * d.w + margin + col * (cellW + gap),
          y: margin + row * (cellH + gap), w: cellW, h: cellH
        };
        if (entry.o) {
          const scale = Math.min(cell.w / entry.m.w, cell.h / entry.m.h);
          const w = entry.m.w * scale, h = entry.m.h * scale;
          entry.o.x = cell.x + (cell.w - w) / 2;
          entry.o.y = cell.y + (cell.h - h) / 2;
          entry.o.w = w; entry.o.h = h;
          entry.o.z = 1; entry.o.ox = 0; entry.o.oy = 0;
        } else {
          const photo = makePhoto(entry.m, cell);
          created.push(photo); last = photo;
        }
      });
      if (created.length) d.objs.splice(firstTextIdx(), 0, ...created);
    };

    if (remaining.length > 1 && existing.length) {
      // Un import multiple sur une slide devient une vraie composition en grille,
      // plutôt qu'une pile de photos au même emplacement.
      reflowAllPhotos(remaining);
    } else if (remaining.length) {
      const total = existing.length + remaining.length;
      const cols = total === 1 ? 1 : Math.max(2, Math.ceil(Math.sqrt(total * d.w / d.h)));
      const rows = Math.ceil(total / cols);
      const margin = Math.min(d.w, d.h) * (total === 1 ? .08 : .045);
      const gap = Math.min(d.w, d.h) * .018;
      const cellW = (d.w - margin * 2 - gap * (cols - 1)) / cols;
      const cellH = (d.h - margin * 2 - gap * (rows - 1)) / rows;
      const occupied = existing.map(aabb);
      const free = [];
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        const cell = {
          x: s * d.w + margin + col * (cellW + gap),
          y: margin + row * (cellH + gap), w: cellW, h: cellH
        };
        const box = { l: cell.x, r: cell.x + cell.w, t: cell.y, b: cell.y + cell.h };
        const blocked = occupied.some(q =>
          Math.min(q.r, box.r) > Math.max(q.l, box.l) + cellW * .12 &&
          Math.min(q.b, box.b) > Math.max(q.t, box.t) + cellH * .12
        );
        if (!blocked) free.push(cell);
      }
      if (free.length >= remaining.length) {
        remaining.forEach((m, i) => {
          last = makePhoto(m, free[i]);
          d.objs.splice(firstTextIdx(), 0, last);
        });
      } else {
        // Si la slide est déjà pleine, redistribuer les photos ensemble pour
        // garantir des emplacements distincts sur cette même slide.
        reflowAllPhotos(remaining);
      }
    }

    E.cur = s; E.sel = last?.id || null; E.ms = []; E.multi = false; E.crop = false;
    commit(); renderSlides(); renderThumbs(); refreshAll();
    if (E.view === 'slide' && oldSlide !== s) goSlide(s, false);
  }
  const firstTextIdx = () => { const i = E.doc.objs.findIndex(o => o.t === 'text'); return i < 0 ? E.doc.objs.length : i };
  function pickForSlide(s) { A.openLibrary(ids => { if (ids.length) placePhotos(ids, s) }) }
  function addPhotos(ids) { if (ids?.length) placePhotos(ids, clamp(E.cur, 0, E.doc.n - 1)) }
  function delObj() { const list = selSet(); if (!list.length) return; E.doc.objs = E.doc.objs.filter(x => !list.includes(x)); E.sel = null; E.ms = []; E.multi = false; E.crop = false; commit(); refreshAll() }
  function dupObj() {
    const list = selSet(); if (!list.length) return;
    if (list.length === 1 && !isMulti()) { const o = list[0]; add({ ...clone(o), id: uid(), x: o.x + 40, y: o.y + 40, lk: false, g: undefined }); return }
    const gmap = {}, copies = list.map(o => ({ ...clone(o), id: uid(), x: o.x + 40, y: o.y + 40, lk: false, g: o.g ? (gmap[o.g] = gmap[o.g] || uid()) : undefined }));
    E.doc.objs.push(...copies); E.ms = copies.map(c => c.id); E.sel = E.ms[E.ms.length - 1]; commit(); refreshAll();
  }
  /* grouper, aligner et répartir plusieurs éléments */
  function groupSel() { const list = selSet(); if (list.length < 2) return; const g = list.every(m => m.g && m.g === list[0].g) ? null : uid(); list.forEach(m => { if (g) m.g = g; else delete m.g }); A.toast(g ? 'Groupé' : 'Dégroupé'); commit(); refreshAll() }
  /* décalage nécessaire pour aligner la boîte a sur la boîte b */
  function alignDelta(how, a, b) {
    let dx = 0, dy = 0;
    if (how === 'l') dx = b.l - a.l; if (how === 'c') dx = (b.l + b.r) / 2 - (a.l + a.r) / 2; if (how === 'r') dx = b.r - a.r;
    if (how === 't') dy = b.t - a.t; if (how === 'm') dy = (b.t + b.b) / 2 - (a.t + a.b) / 2; if (how === 'b') dy = b.b - a.b;
    return { dx, dy };
  }
  /* vrai si l'alignement fait se chevaucher deux éléments qui ne se touchaient pas avant */
  function alignOverlaps(list, boxes, how, b) {
    const moved = boxes.map(a => { const { dx, dy } = alignDelta(how, a, b); return { l: a.l + dx, r: a.r + dx, t: a.t + dy, b: a.b + dy } });
    const hit = (p, q) => p.l < q.r - 1 && q.l < p.r - 1 && p.t < q.b - 1 && q.t < p.b - 1;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (!hit(boxes[i], boxes[j]) && hit(moved[i], moved[j])) return true;
    return false;
  }
  /* aligne la sélection ; demande confirmation si cela superposerait des éléments */
  function alignSel(how, force) {
    const list = selSet(), b = selBox(list), boxes = list.map(aabb);
    if (!force && alignOverlaps(list, boxes, how, b)) { alignWarn(how); return false }
    list.forEach((m, i) => { const { dx, dy } = alignDelta(how, boxes[i], b); m.x += dx; m.y += dy });
    commit(); draw(); return true;
  }
  function alignWarn(how) {
    A.toast('Ça superposerait ces éléments. Aligner quand même ?', 6000);
    const toast = $('#toast'); if (!toast) return;
    const button = document.createElement('button'); button.type = 'button'; button.className = 'toast-undo'; button.textContent = 'Aligner quand même';
    button.onclick = () => { toast.hidden = true; if (alignSel(how, true)) alignmentUndoToast() };
    toast.append(button);
  }
  function distribute(axis) {
    const list = selSet(); if (list.length < 3) { A.toast('Sélectionne au moins 3 éléments'); return }
    const k = axis === 'h' ? ['l', 'r', 'x'] : ['t', 'b', 'y'], arr = list.map(m => ({ m, a: aabb(m) })).sort((p, q) => p.a[k[0]] - q.a[k[0]]);
    const total = arr.reduce((s, q) => s + q.a[k[1]] - q.a[k[0]], 0), span = arr[arr.length - 1].a[k[1]] - arr[0].a[k[0]], gap = (span - total) / (arr.length - 1);
    let cur = arr[0].a[k[0]]; arr.forEach(q => { const sz = q.a[k[1]] - q.a[k[0]]; q.m[k[2]] += cur - q.a[k[0]]; cur += sz + gap });
    commit(); draw();
  }
  /* copier / coller le style */
  const STYLEK = { text: ['ff', 'fw', 'fs', 'col', 'col2', 'tfx', 'fxa', 'sh', 'sha', 'shd', 'shb', 'shc', 'sho', 'hl', 'hlp', 'hlr', 'lh', 'ls', 'up', 'it', 'al', 'curve', 'list', 'op'], img: ['adj', 'mask', 'rad', 'bw', 'bc', 'bsh', 'blur', 'fade', 'fdir', 'op'], shape: ['fill', 'fill2', 'sw', 'stroke', 'rad', 'sh', 'op'] };
  function copyStyle() { const o = selObj(); if (!o) return; E.clip = { t: o.t, v: Object.fromEntries(STYLEK[o.t].filter(k => o[k] !== undefined).map(k => [k, clone(o[k])])) }; A.toast('Style copié'); renderInsp() }
  function pasteStyle() { if (!E.clip) return; const list = selSet().filter(m => m.t === E.clip.t); if (!list.length) { A.toast('Le style copié vient d’un autre type d’élément'); return } list.forEach(m => Object.assign(m, clone(E.clip.v))); commit(); refreshAll(); A.toast('Style appliqué') }
  /* pipette : prend une couleur dans la création */
  function startPip(k) { E.pip = k; if (A.isMobile()) { E.msheet = false; renderInsp(); renderCtx() } A.toast('Touche la création pour prendre une couleur') }
  function pickColorAt(p) {
    const d = E.doc, i = slideAt(p); const k = E.pip; E.pip = null; if (i == null) return;
    const sc = Math.min(1, 600 / d.w), cvs = A.renderSlide(d, i, sc, A.prevImg, { clean: 1 }), px = cvs.getContext('2d').getImageData(clamp(Math.round((p.x - i * d.w) * sc), 0, cvs.width - 1), clamp(Math.round(p.y * sc), 0, cvs.height - 1), 1, 1).data;
    const hex = '#' + [px[0], px[1], px[2]].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    setProp(k, hex); commit(); E.msheet = true; refreshAll(); draw(); A.toast('Couleur ' + hex);
  }
  function layer(dir) { const a = E.doc.objs, o = selObj(), i = a.indexOf(o); a.splice(i, 1); const j = dir === 'top' ? a.length : dir === 'bottom' ? 0 : clamp(i + dir, 0, a.length); a.splice(j, 0, o); commit(); refreshAll() }

  /* ---------- styles de texte de marque ---------- */
  const STYLE_KEYS = ['ff', 'fw', 'col', 'lh', 'ls', 'up', 'it', 'sh', 'hl', 'al'];
  function applyStyle(o, st) { STYLE_KEYS.forEach(k => { if (st[k] !== undefined) o[k] = st[k] }); if (st.fsr) o.fs = Math.round(st.fsr * E.doc.w) }
  async function saveStyle() {
    const o = selObj(); if (!o || o.t !== 'text') return;
    const name = await A.askText('Nom du style', o.fs > E.doc.w * .07 ? 'Titre' : o.fs > E.doc.w * .045 ? 'Sous-titre' : 'Texte'); if (!name) return;
    const sp = clone(A.space()); sp.styles = sp.styles || [];
    const st = { id: uid(), name, fsr: +(o.fs / E.doc.w).toFixed(4) }; STYLE_KEYS.forEach(k => { if (o[k] !== undefined) st[k] = o[k] });
    sp.styles.push(st); await A.saveSpace(sp); A.toast(`Style « ${name} » ajouté à l’espace ${sp.name}.`); renderInsp();
  }

  /* ---------- éléments : formes, graphiques, lignes ---------- */
  function shapeIcon(k) {
    const c = document.createElement('canvas'), S = 56, g = c.getContext('2d'); c.width = c.height = S * 2; g.scale(2, 2);
    const o = { t: 'shape', k: k === 'circle' ? 'ellipse' : k === 'round' || k === 'line' || k === 'band' ? 'rect' : k, x: 8, y: 8, w: 40, h: 40, op: 1, fill: '#F3EEE6', rad: k === 'round' ? 22 : 0 };
    if (k === 'ellipse') o.k = 'ellipse';
    if (k === 'line') { o.y = 26; o.h = 4 } if (k === 'band') { o.y = 20; o.h = 16; o.r = -8 } if (k === 'arrow' || k === 'wave') { o.y = 16; o.h = 24 }
    A.paintObj(g, o, () => null); return c.toDataURL();
  }
  let ICONS = null;
  function openElements() {
    ICONS = ICONS || Object.fromEntries(A.SHAPES.map(([k]) => [k, shapeIcon(k)]));
    const cats = [...new Set(A.SHAPES.map(x => x[2]))];
    const el = A.modal(`<div class="mhead"><h2>Éléments</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
      ${cats.map(c => `<div class="field"><span>${c}</span><div class="elgrid">${A.SHAPES.filter(x => x[2] === c).map(([k, l]) => `<button data-sh="${k}" aria-label="${l}"><img alt="" src="${ICONS[k]}"></button>`).join('')}</div></div>`).join('')}`);
    el.querySelector('#mNo').onclick = A.closeModal;
    el.onclick = e => { const k = e.target.closest('[data-sh]')?.dataset.sh; if (k) { A.closeModal(); addShape(k) } };
  }

  /* ---------- associations de polices ---------- */
  function applyPair(P) {
    const d = E.doc, texts = (isMulti() ? selSet() : d.objs).filter(o => o.t === 'text'); if (!texts.length) return;
    const max = Math.max(...texts.map(o => o.fs));
    texts.forEach(o => { const title = o.fs >= max * .6; o.ff = title ? P[1] : P[4]; o.fw = title ? P[2] : P[5]; o.it = title ? !!P[3] : false; if (title && P[6]) o.up = true; A.loadFont(o.ff) });
    commit(); refreshAll(); A.toast('Association « ' + P[0] + ' » appliquée');
  }
  function openTitleBlocks() {
    const el = A.modal(`<div class="mhead"><h2>Blocs de titre</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
      <div class="tblocks">${A.PAIRS.map((P, i) => { A.loadFont(P[1]); A.loadFont(P[4]); return `<button data-tb="${i}"><b style="font-family:'${esc(P[1])}';font-weight:${P[2]};${P[3] ? 'font-style:italic;' : ''}${P[6] ? 'text-transform:uppercase;' : ''}">Un beau titre</b><small style="font-family:'${esc(P[4])}';font-weight:${P[5]}">Le sous-titre qui l’accompagne</small><i>${esc(P[0])}</i></button>` }).join('')}</div>`);
    el.querySelector('#mNo').onclick = A.closeModal;
    el.onclick = e => {
      const i = e.target.closest('[data-tb]')?.dataset.tb; if (i == null) return; A.closeModal();
      const P = A.PAIRS[+i], d = E.doc, s = visSlide(), m = Math.min(d.w, d.h), col = ink(), x = s * d.w + d.w * .1, w = d.w * .8, g = uid();
      const t1 = { id: uid(), t: 'text', x, y: d.h * .36, w, h: 10, r: 0, op: 1, text: 'Un beau titre', ff: P[1], fw: P[2], it: !!P[3], up: !!P[6], fs: m * .1, col, al: 'center', lh: 1.02, ls: -1, g };
      const t2 = { id: uid(), t: 'text', x, y: d.h * .36 + m * .14, w, h: 10, r: 0, op: 1, text: 'Le sous-titre qui l’accompagne', ff: P[4], fw: P[5], fs: m * .038, col, al: 'center', lh: 1.3, g };
      d.objs.push(t1, t2); E.sel = t2.id; E.ms = [t1.id, t2.id]; E.panel = 'props'; commit(); refreshAll();
    };
  }

  /* ---------- grilles photo ---------- */
  const GRIDS = {
    '2v': [[0, 0, .5, 1], [.5, 0, .5, 1]],
    '2h': [[0, 0, 1, .5], [0, .5, 1, .5]],
    '3a': [[0, 0, .6, 1], [.6, 0, .4, .5], [.6, .5, .4, .5]],
    '3b': [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]],
    '3c': [[0, 0, 1, .6], [0, .6, .5, .4], [.5, .6, .5, .4]],
    '4': [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]],
    '4b': [[0, 0, 1, .55], [0, .55, 1 / 3, .45], [1 / 3, .55, 1 / 3, .45], [2 / 3, .55, 1 / 3, .45]],
    '5': [[0, 0, .5, .6], [.5, 0, .5, .6], [0, .6, 1 / 3, .4], [1 / 3, .6, 1 / 3, .4], [2 / 3, .6, 1 / 3, .4]],
    '3x3': [[0, 0, 1 / 3, 1 / 3], [1 / 3, 0, 1 / 3, 1 / 3], [2 / 3, 0, 1 / 3, 1 / 3], [0, 1 / 3, 1 / 3, 1 / 3], [1 / 3, 1 / 3, 1 / 3, 1 / 3], [2 / 3, 1 / 3, 1 / 3, 1 / 3], [0, 2 / 3, 1 / 3, 1 / 3], [1 / 3, 2 / 3, 1 / 3, 1 / 3], [2 / 3, 2 / 3, 1 / 3, 1 / 3]]
  };
  function openGrids() {
    let gap = A.LS.get('atelier.gap') || 'fin';
    const draw_ = (keep) => {
      const el = A.modal(`<div class="mhead"><h2>Grille photo</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
        <div class="seg" data-seg="gap">${[['aucun', 'Collé'], ['fin', 'Fin'], ['large', 'Aéré']].map(([k, l]) => `<button data-gap="${k}" class="${gap === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="grids">${Object.entries(GRIDS).map(([k, cells]) => `<button data-grid="${k}" title="${k === '3x3' ? 'Grille 3 × 3' : 'Disposition ' + k}" aria-label="${k === '3x3' ? 'Grille 3 × 3' : 'Disposition ' + k}"><span>${cells.map(([x, y, w, h]) => `<i style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"></i>`).join('')}</span><small>${k === '3x3' ? '3 × 3' : esc(k)}</small></button>`).join('')}</div>`, false, keep);
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelectorAll('[data-gap]').forEach(b => b.onclick = () => { gap = b.dataset.gap; A.LS.set('atelier.gap', gap); draw_(1) });
      el.querySelectorAll('[data-grid]').forEach(b => b.onclick = () => { A.closeModal(); placeGrid(b.dataset.grid, gap) });
    };
    draw_();
  }
  function placeGrid(k, gap) {
    const d = E.doc, s = clamp(E.cur, 0, d.n - 1), m = Math.min(d.w, d.h), G0 = gap === 'aucun' ? 0 : gap === 'large' ? m * .045 : m * .015, M = gap === 'aucun' ? 0 : G0, W = d.w - M * 2, H = d.h - M * 2, gid = uid();
    const frames = GRIDS[k].map(([x, y, w, h]) => ({ id: uid(), t: 'img', x: s * d.w + M + x * W + (x > 0 ? G0 / 2 : 0), y: M + y * H + (y > 0 ? G0 / 2 : 0), w: w * W - (x > 0 ? G0 / 2 : 0) - (x + w < .999 ? G0 / 2 : 0), h: h * H - (y > 0 ? G0 / 2 : 0) - (y + h < .999 ? G0 / 2 : 0), r: 0, op: 1, rad: 0, z: 1, ox: 0, oy: 0 }));
    d.objs.splice(firstTextIdx(), 0, ...frames); E.sel = null; E.ms = []; commit(); refreshAll();
    A.openLibrary(ids => { ids.slice(0, frames.length).forEach((id, i) => { frames[i].mid = id }); commit(); refreshAll(); renderThumbs() });
  }

  /* ---------- photos libres de droits (Openverse, CC0 / domaine public) ---------- */
  function openFreePhotos() {
    let q = A.LS.get('atelier.fq') || '', res = [], busy = false, first = true;
    const paint_ = () => {
      const el = A.modal(`<div class="mhead"><h2>Photos libres</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
        <form id="fqf" class="fsearch"><input id="fq" type="search" placeholder="Rechercher (en anglais : beach, coffee…)" value="${esc(q)}" enterkeyhint="search"><button class="btn primary sm">Chercher</button></form>
        <div class="lib">${busy ? '<p class="muted">Recherche…</p>' : res.length ? res.map((r, i) => `<button data-fp="${i}"><img alt="" loading="lazy" src="${esc(r.thumbnail)}"></button>`).join('') : `<p class="muted">${q ? 'Aucun résultat' : 'Photos libres de droits, sans attribution obligatoire (Openverse).'}</p>`}</div>`, 'wide tall', !first);
      first = false;
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelector('#fqf').onsubmit = async e => {
        e.preventDefault(); q = el.querySelector('#fq').value.trim(); if (!q) return; A.LS.set('atelier.fq', q); busy = true; paint_();
        try { const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license=cc0,pdm&page_size=40&mature=false`); const j = await r.json(); res = (j.results || []).filter(x => x.thumbnail) } catch (err) { res = []; A.toast('Recherche impossible pour le moment') }
        busy = false; paint_();
      };
      el.querySelectorAll('[data-fp]').forEach(b => b.onclick = async () => {
        const r = res[+b.dataset.fp]; A.toast('Téléchargement…', 0);
        try {
          let blob = null;
          for (const u of [r.url, r.thumbnail + (r.thumbnail.includes('?') ? '&' : '?') + 'full_size=true&compressed=false', r.thumbnail]) { try { const x = await fetch(u, { mode: 'cors' }); if (x.ok) { blob = await x.blob(); if (blob.size > 2000 && /^image\//.test(blob.type)) break; blob = null } } catch (e) { } }
          if (!blob) throw new Error('dl');
          const ids = await A.importFiles([new File([blob], (r.title || 'photo').slice(0, 40) + '.jpg', { type: blob.type })]);
          A.closeModal(); addPhotos(ids);
        } catch (e) { A.toast('Cette photo n’a pas pu être téléchargée, essaie-en une autre.') }
      });
    };
    paint_();
    if (q) setTimeout(() => document.querySelector('#fqf')?.requestSubmit(), 50);
  }

  /* ---------- coller une image ---------- */
  async function pasteImage() {
    try {
      const items = await navigator.clipboard.read(); const files = [];
      for (const it of items) { const t = it.types.find(x => x.startsWith('image/')); if (t) { const b = await it.getType(t); files.push(new File([b], 'collage.' + t.split('/')[1], { type: t })) } }
      if (!files.length) { A.toast('Aucune image dans le presse-papiers'); return }
      addPhotos(await A.importFiles(files));
    } catch (e) { A.toast('Accès au presse-papiers refusé : copie une image puis réessaie.') }
  }
  addEventListener('paste', async e => {
    if (!E.doc || $('#ed').hidden || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/')); if (!files.length) return;
    e.preventDefault(); addPhotos(await A.importFiles(files));
  });

  /* ---------- détourage (dans le navigateur, sans serveur) ---------- */
  let BGR = null;
  async function cutout(o) {
    const m = A.mediaById(o.mid); if (!m) return;
    A.toast('Détourage… (la première fois, le modèle se télécharge)', 0);
    try {
      BGR = BGR || await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm');
      const src = await Store.getBlob(m.path);
      const out = await BGR.removeBackground(src, { model: 'isnet_fp16', output: { format: 'image/png' }, progress: (k, cur, tot) => { if (tot) A.toast(`Détourage… ${Math.round(cur / tot * 100)} %`, 0) } });
      const ids = await A.importFiles([new File([out], (m.name || 'photo').replace(/\.\w+$/, '') + '-detoure.png', { type: 'image/png' })]);
      if (ids[0]) { o.orig = o.orig || m.id; o.mid = ids[0]; o.bw = 0; commit(); refreshAll(); A.toast('Fond retiré') }
    } catch (e) { console.warn(e); A.toast('Le détourage n’a pas pu se faire sur cet appareil.') }
  }

  /* retouche du détourage : effacer ou restaurer des zones au pinceau */
  function openRetouch(o) {
    const cut = A.prevImg(o.mid), orig = o.orig && A.prevImg(o.orig);
    if (!cut || !orig) { A.toast('Refais le détourage pour pouvoir le retoucher'); return }
    const sh = A.modal(`<h2>Retoucher le détourage</h2>
      <div class="rtwrap"><canvas id="rtC"></canvas></div>
      <div class="rtbar"><div class="rtmode"><button class="on" data-mode="erase">Effacer</button><button data-mode="restore">Restaurer</button></div>
      <label class="rtsz"><span>Pinceau</span><input type="range" min="4" max="160" value="40" id="rtSz"></label></div>
      <div class="row"><button class="btn" data-rt="undo">Annuler</button><button class="btn" data-rt="reset">Tout rétablir</button><button class="btn primary" data-rt="ok">Valider</button></div>`, true);
    const cv = sh.querySelector('#rtC'), x = cv.getContext('2d');
    const W = cut.naturalWidth || cut.width, H = cut.naturalHeight || cut.height;
    cv.width = W; cv.height = H; x.drawImage(cut, 0, 0, W, H);
    const initial = x.getImageData(0, 0, W, H), hist = [];
    let mode = 'erase', drawing = false, last = null;
    const pos = e => { const r = cv.getBoundingClientRect(), k = W / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * H / r.height, k } };
    const stamp = (p, r) => {
      x.save(); x.beginPath(); x.arc(p.x, p.y, r, 0, Math.PI * 2);
      if (mode === 'erase') { x.globalCompositeOperation = 'destination-out'; x.fill() }
      else { x.clip(); x.drawImage(orig, 0, 0, W, H) }
      x.restore();
    };
    const paint = p => {
      const r = +sh.querySelector('#rtSz').value * p.k / 2;
      if (!last) stamp(p, r);
      else { const d = Math.hypot(p.x - last.x, p.y - last.y), n = Math.max(1, Math.ceil(d / Math.max(1, r / 3))); for (let i = 1; i <= n; i++) stamp({ x: last.x + (p.x - last.x) * i / n, y: last.y + (p.y - last.y) * i / n }, r) }
      last = p;
    };
    const end = () => { drawing = false; last = null };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); hist.push(x.getImageData(0, 0, W, H)); if (hist.length > 12) hist.shift(); drawing = true; paint(pos(e)) });
    cv.addEventListener('pointermove', e => { if (drawing) paint(pos(e)) });
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    sh.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.mode) { mode = b.dataset.mode; sh.querySelectorAll('[data-mode]').forEach(q => q.classList.toggle('on', q === b)); return }
      if (b.dataset.rt === 'undo') { const prev = hist.pop(); if (prev) x.putImageData(prev, 0, 0); return }
      if (b.dataset.rt === 'reset') { hist.push(x.getImageData(0, 0, W, H)); x.putImageData(initial, 0, 0); return }
      if (b.dataset.rt === 'ok') cv.toBlob(async blob => {
        if (!blob) { A.toast('Validation impossible sur cet appareil'); return }
        const name = (A.mediaById(o.mid)?.name || 'photo').replace(/\.\w+$/, '') + '-retouche.png';
        const ids = await A.importFiles([new File([blob], name, { type: 'image/png' })]);
        if (ids[0]) { o.mid = ids[0]; commit(); refreshAll(); A.closeModal(); A.toast('Détourage retouché') }
      }, 'image/png');
    });
  }

  /* ---------- couleurs tirées d'une photo ---------- */
  function showPalette(o) {
    const im = A.prevImg(o.mid); if (!im) return;
    const c = document.createElement('canvas'), S0 = 64; c.width = c.height = S0; const g = c.getContext('2d'); g.drawImage(im, 0, 0, S0, S0);
    const px = g.getImageData(0, 0, S0, S0).data, pts = []; for (let i = 0; i < px.length; i += 4) pts.push([px[i], px[i + 1], px[i + 2]]);
    let cs = [0, .2, .4, .6, .8].map(f => pts[Math.floor(f * pts.length)].slice());
    for (let it = 0; it < 8; it++) { const acc = cs.map(() => [0, 0, 0, 0]); for (const p of pts) { let bi = 0, bd = 1e9; cs.forEach((q, j) => { const dd = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (dd < bd) { bd = dd; bi = j } }); const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++ } cs = acc.map((a, j) => a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3], a[3]] : cs[j]) }
    const hex = cs.sort((a, b) => (b[3] || 0) - (a[3] || 0)).map(q => '#' + q.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase());
    const out = $('#palOut'); if (!out) return;
    out.innerHTML = `<div class="sec"><span class="lab">Touche une couleur pour l’ajouter à ta palette</span><div class="sw">${hex.map(h => `<button style="background:${h}" data-addc="${h}" aria-label="${h}"></button>`).join('')}</div></div>`;
  }

  /* ---------- décliner une création dans un autre format ---------- */
  async function decline(fmt) {
    const d = E.doc, des = isDesign(), F = des ? A.DFORMATS[fmt] : A.FORMATS[fmt]; if (!F) return;
    const [w2, h2] = F, sx = w2 / d.w, sy = h2 / d.h, k = Math.min(sx, sy);
    const nd = { ...clone(d), id: uid(), fmt, w: w2, h: h2, name: d.name + ' · ' + (des ? A.DFORMATS[fmt][2] : fmt), at: Date.now(), up: Date.now() };
    nd.objs = d.objs.map(o => {
      const s = slideOf(o), lx = o.x + o.w / 2 - s * d.w, ly = o.y + o.h / 2, full = o.w >= d.w * .98 && o.h >= d.h * .98;
      const n = { ...clone(o), id: uid() };
      if (full) { n.w = o.w * sx; n.h = o.h * sy } else { n.w = o.w * k; n.h = o.h * k; if (o.fs) n.fs = o.fs * k; if (o.sw) n.sw = o.sw * k; if (o.bw) n.bw = o.bw * k }
      n.x = s * w2 + lx * sx - n.w / 2; n.y = ly * sy - n.h / 2; return n;
    });
    nd.thumb = A.makeThumb(nd); S.projects.push(nd); await Store.put('projects', nd);
    A.toast('Déclinaison créée'); location.hash = 'p-' + nd.id;
  }
  function declineMenu(anchor) {
    const des = isDesign(), list = des ? Object.entries(A.DFORMATS).filter(([k]) => k !== E.doc.fmt).map(([k, v]) => ({ label: v[2] + ' · ' + v[3], fn: () => decline(k) })) : Object.keys(A.FORMATS).filter(k => k !== E.doc.fmt).map(k => ({ label: k, fn: () => decline(k) }));
    A.pop(anchor, [{ head: 'Décliner en' }, ...list]);
  }

  /* ---------- aligner sur la page ---------- */
  function alignObj(how) {
    const o = selObj(), d = E.doc; if (!o) return; const s = slideOf(o), b = aabb(o), w = b.r - b.l, h = b.b - b.t, cxo = o.x + o.w / 2 - (b.l + w / 2), cyo = o.y + o.h / 2 - (b.t + h / 2), m = Math.min(d.w, d.h) * .06;
    let l = b.l, t = b.t;
    if (how === 'l') l = s * d.w + m; if (how === 'c') l = s * d.w + (d.w - w) / 2; if (how === 'r') l = (s + 1) * d.w - w - m;
    if (how === 't') t = m; if (how === 'm') t = (d.h - h) / 2; if (how === 'b') t = d.h - h - m;
    o.x = l + w / 2 + cxo - o.w / 2; o.y = t + h / 2 + cyo - o.h / 2; commit(); draw();
  }
  let alignPreview = null, alignUndoTimer = 0;
  function restoreAlignPreview() {
    if (!alignPreview) return;
    for (const p of alignPreview) if (E.doc?.objs.includes(p.o)) { p.o.x = p.x; p.o.y = p.y }
    alignPreview = null; draw();
  }
  function applyAlignPreview(how, multi) {
    const list = multi ? selSet() : (selObj() ? [selObj()] : []);
    if (!list.length) return;
    if (multi) {
      const b = selBox(list);
      list.forEach(o => {
        const a = aabb(o); let dx = 0, dy = 0;
        if (how === 'l') dx = b.l - a.l; if (how === 'c') dx = (b.l + b.r) / 2 - (a.l + a.r) / 2; if (how === 'r') dx = b.r - a.r;
        if (how === 't') dy = b.t - a.t; if (how === 'm') dy = (b.t + b.b) / 2 - (a.t + a.b) / 2; if (how === 'b') dy = b.b - a.b;
        o.x += dx; o.y += dy;
      });
    } else {
      const o = list[0], d = E.doc, s = slideOf(o), b = aabb(o), w = b.r - b.l, h = b.b - b.t;
      const cxo = o.x + o.w / 2 - (b.l + w / 2), cyo = o.y + o.h / 2 - (b.t + h / 2), m = Math.min(d.w, d.h) * .06;
      let l = b.l, t = b.t;
      if (how === 'l') l = s * d.w + m; if (how === 'c') l = s * d.w + (d.w - w) / 2; if (how === 'r') l = (s + 1) * d.w - w - m;
      if (how === 't') t = m; if (how === 'm') t = (d.h - h) / 2; if (how === 'b') t = d.h - h - m;
      o.x = l + w / 2 + cxo - o.w / 2; o.y = t + h / 2 + cyo - o.h / 2;
    }
  }
  function startAlignPreview(button) {
    restoreAlignPreview();
    const multi = button.dataset.maln != null, how = multi ? button.dataset.maln : button.dataset.aln;
    const list = multi ? selSet() : (selObj() ? [selObj()] : []);
    if (!list.length) return;
    alignPreview = list.map(o => ({ o, x: o.x, y: o.y }));
    applyAlignPreview(how, multi); draw();
  }
  function alignmentUndoToast() {
    clearTimeout(alignUndoTimer);
    const toast = $('#toast'); if (!toast) return;
    A.toast('Alignement appliqué', 0);
    const button = document.createElement('button'), historyIndex = E.hi;
    button.type = 'button'; button.className = 'toast-undo'; button.textContent = 'Annuler';
    button.onclick = () => {
      clearTimeout(alignUndoTimer); toast.hidden = true;
      if (E.hi === historyIndex) { undo(); A.toast('Alignement annulé') }
      else A.toast('Une modification plus récente a déjà été faite');
    };
    toast.append(button);
    alignUndoTimer = setTimeout(() => { if (button.isConnected) toast.hidden = true }, 3000);
  }

  /* ---------- outils ---------- */
  $('.tools').onclick = e => {
    const b = e.target.closest('[data-tool]'); if (!b || !E.doc) return; const t = b.dataset.tool;
    if (t === 'photo') A.pop(b, [{ label: 'Mes photos', fn: () => A.openLibrary(addPhotos) }, { label: 'Grille photo', fn: openGrids }, { label: 'Explorer Pixabay', fn: () => A.openPixabay(ids => { if (ids.length) addPhotos(ids) }) }, { label: 'Coller une image', fn: pasteImage }], 'right');
    if (t === 'text') { const st = A.space().styles || []; A.pop(b, [...(st.length ? [{ head: 'Styles de ' + A.space().name }, ...st.map(s => ({ html: `<span style="font:${s.fw} 15px '${esc(s.ff)}'">${esc(s.name)}</span>`, fn: () => addText(null, s) })), '-'] : []), { html: '<b style="font:800 18px Geist">Titre</b>', fn: () => addText('title') }, { html: '<b style="font:600 15px Geist">Sous-titre</b>', fn: () => addText('sub') }, { label: 'Paragraphe', fn: () => addText('body') }, { label: 'Liste à puces', fn: () => { addText('body'); const o = selObj(); if (o) { o.list = 'bullet'; o.text = 'Premier point\nDeuxième point\nTroisième point'; commit(); refreshAll() } } }, '-', { label: 'Blocs de titre…', fn: openTitleBlocks }], 'right') }
    if (t === 'shape') openElements();
    if (t === 'bg') { E.sel = null; E.ms = []; E.multi = false; E.crop = false; E.panel = E.panel === 'doc' ? null : 'doc'; refreshAll() }
    if (t === 'layers') { E.panel = E.panel === 'layers' ? (E.sel ? 'props' : null) : 'layers'; refreshAll() }
  };

  /* ---------- inspecteur ---------- */
  const palette = () => [...new Set([...(A.space().pal || []), ...A.BASECOLS])];
  const colorF = (lbl, k, v) => `<div class="sec"><span class="lab">${lbl}</span><div class="sw">${palette().map(c => `<button style="background:${esc(c)}" data-sw="${k}" data-c="${esc(c)}" class="${String(v).toUpperCase() === c.toUpperCase() ? 'on' : ''}" aria-label="Couleur ${esc(c)}"></button>`).join('')}<input type="color" data-k="${k}" value="${esc(v && v.length === 7 ? v : '#ffffff')}" aria-label="Autre couleur"><button class="pip" data-pip="${k}" aria-label="Pipette"><svg viewBox="0 0 24 24" class="i sm"><path d="M14.5 4.5l5 5M17 2l5 5-3 3-5-5zM13 6L4 15v5h5l9-9"/></svg></button></div></div>`;
  const fmtN = v => String(Math.round(v * 100) / 100).replace('.', ',');
  const rangeF = (lbl, k, min, max, step, v, unit = '') => { const f = (clamp(v, min, max) - min) / (max - min) * 100, z = min < 0 ? -min / (max - min) * 100 : 0; return `<div class="sec"><span class="lab">${lbl}<b data-out="${k}" data-unit="${unit}">${fmtN(v)}${unit}</b></span><div class="sl" data-sk="${k}" data-min="${min}" data-max="${max}" data-step="${step}" data-v="${v}" role="slider" aria-label="${lbl}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${v}" tabindex="0"><i class="tr"></i><i class="fi" style="left:${Math.min(z, f)}%;width:${Math.abs(f - z)}%"></i><i class="th" style="left:${f}%"></i></div></div>` };
  const tog = (lbl, k, v) => `<label class="tg">${lbl}<input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}><i></i></label>`;
  const closeBtn = '<button class="btn icon ghost" data-a="close" aria-label="Fermer"><svg class="i sm"><use href="#i-x"/></svg></button>';
  const nameOf = o => o.t === 'text' ? (String(o.text).split('\n')[0].slice(0, 28) || 'Texte') : o.t === 'img' ? (o.mid ? (A.mediaById(o.mid)?.name || 'Photo') : 'Cadre photo vide') : o.k === 'ellipse' ? 'Cercle' : 'Forme';
  const typeOf = o => o.t === 'text' ? 'Texte' : o.t === 'img' ? 'Photo' : 'Forme';
  function renderInsp() {
    const box = $('#insp'), el = $('#inspIn'), d = E.doc; if (!d) return;
    const o = selObj(), panel = E.panel === 'layers' ? 'layers' : o ? 'props' : E.panel === 'doc' ? 'doc' : null;
    const show = !!panel && (!A.isMobile() || panel !== 'props' || E.msheet);
    const sc = el.scrollTop, wasOpen = box.classList.contains('open');
    box.classList.toggle('layers-open', panel === 'layers');
    box.classList.toggle('open', show); if (!show) box.classList.remove('full');
    if (!panel) { el.innerHTML = ''; return }
    requestAnimationFrame(() => { A.segs(el); if (wasOpen && show) el.scrollTop = sc });
    if (panel === 'layers') { renderLayers(el); return }
    if (panel === 'doc') {
      el.innerHTML = `<h3>Fond <span class="acts">${closeBtn}</span></h3>
        ${isDesign() ? '' : `<div class="sec"><span class="lab">Type</span><div class="seg small"><button data-mode="classic" class="${A.isClassic(d) ? 'on' : ''}">Classique</button><button data-mode="pano" class="${A.isClassic(d) ? '' : 'on'}">Panoramique</button></div></div>`}
        <div class="sec"><span class="lab">Fond</span><div class="chips">${[['solid', 'Uni'], ['img', 'Image'], ['lin', 'Dégradé'], ['rad', 'Radial'], ['mesh', 'Maillage'], ['none', 'Transparent']].map(([k, l]) => `<button class="chip ${(d.bg.type || 'solid') === k ? 'on' : ''}" data-bgt="${k}">${l}</button>`).join('')}</div></div>
        ${d.bg.type === 'img' ? `<div class="chips"><button class="chip" data-a="bgpick"><svg class="i sm"><use href="#i-image"/></svg>${d.bg.mid ? 'Changer l’image' : 'Choisir une image'}</button></div>${d.bg.mid ? rangeF('Zoom', 'bg.z', 1, 3, .01, d.bg.z || 1, '×') + rangeF('Position horizontale', 'bg.ox', -1, 1, .01, d.bg.ox || 0) + rangeF('Position verticale', 'bg.oy', -1, 1, .01, d.bg.oy || 0) + rangeF('Rotation', 'bg.r', -180, 180, 1, d.bg.r || 0, '°') + rangeF('Assombrir', 'bg.dim', 0, 85, 1, d.bg.dim || 0, '%') + rangeF('Flou', 'bg.blur', 0, 30, 1, d.bg.blur || 0) : ''}` : ''}
        ${!['none', 'img'].includes(d.bg.type) ? colorF(d.bg.type === 'solid' ? 'Couleur' : 'Couleur 1', 'bg.c1', d.bg.c1) : ''}
        ${['lin', 'rad', 'mesh'].includes(d.bg.type) ? colorF('Couleur 2', 'bg.c2', d.bg.c2 || '#A68BFF') : ''}${d.bg.type === 'mesh' ? colorF('Couleur 3', 'bg.c3', d.bg.c3 || '#FF7AB6') : ''}${d.bg.type === 'lin' ? rangeF('Angle', 'bg.a', 0, 360, 1, d.bg.a || 0, '°') : ''}
        
        ${tog('Grille et marges (aide)', 'docGrid', !!E.grid)}
        <div class="sec"><span class="lab">Format</span><button class="fontbtn" data-a="decline"><span style="font-size:16px">${isDesign() ? esc(A.DFORMATS[d.fmt]?.[2] || d.fmt) : esc(d.fmt)}</span><small>Décliner</small></button></div>
`;
      return;
    }
    if (isMulti()) {
      const list = selSet(), grouped = list.every(m => m.g && m.g === list[0].g);
      el.innerHTML = `<h3>${list.length} éléments <span class="acts">${closeBtn}</span></h3>
        <div class="chips"><button class="chip" data-a="group">${grouped ? 'Dégrouper' : 'Grouper'}</button><button class="chip" data-a="dup">Dupliquer</button><button class="chip" data-a="del">Supprimer</button>${E.clip ? '<button class="chip" data-a="pastestyle">Coller le style</button>' : ''}</div>
        <div class="sec"><span class="lab">Aligner entre eux</span><div class="aligns">${[['l', 'align-l', 'Gauche'], ['c', 'align-c', 'Centre'], ['r', 'align-r', 'Droite'], ['t', 'up', 'Haut'], ['m', 'sliders', 'Milieu'], ['b', 'down', 'Bas']].map(([k, i, l]) => `<button data-maln="${k}" aria-label="${l}" title="${l}"><svg class="i sm"${k === 'm' ? ' style="transform:rotate(90deg)"' : ''}><use href="#i-${i}"/></svg><span>${l}</span></button>`).join('')}</div></div>
        <div class="sec"><span class="lab">Répartir l’espace</span><div class="chips"><button class="chip" data-a="disth">Horizontalement</button><button class="chip" data-a="distv">Verticalement</button></div></div>`;
      return;
    }
    const head = `<h3>${typeOf(o)} <span class="acts"><button class="btn icon ghost" data-a="dup" aria-label="Dupliquer"><svg class="i sm"><use href="#i-copy"/></svg></button><button class="btn icon ghost" data-a="lock" aria-label="${o.lk ? 'Déverrouiller' : 'Verrouiller'}"><svg class="i sm"><use href="#i-${o.lk ? 'lock' : 'unlock'}"/></svg></button><button class="btn icon ghost danger" data-a="del" aria-label="Supprimer"><svg class="i sm"><use href="#i-trash"/></svg></button>${closeBtn}</span></h3>`;
    const sx0 = slideOf(o) * d.w, num = (k, l, v, dis) => `<label class="nm"><span>${l}</span><input type="number" inputmode="decimal" data-numk="${k}" value="${Math.round(v)}" ${dis ? 'disabled' : ''}></label>`;
    const common = `<hr><div class="sec"><span class="lab">Position et taille</span><div class="nums">${num('x', 'X', o.x - sx0)}${num('y', 'Y', o.y)}${num('w', 'L', o.w, o.t === 'text' && o.curve)}${num('h', 'H', o.h, o.t === 'text')}</div></div>
      <div class="chips"><button class="chip" data-a="copystyle">Copier le style</button>${E.clip && E.clip.t === o.t ? '<button class="chip" data-a="pastestyle">Coller le style</button>' : ''}<button class="chip" data-a="flipx">↔ Miroir</button><button class="chip" data-a="flipy">↕ Retourner</button><button class="chip" data-a="multi">Sélection multiple</button></div>
      <div class="sec"><span class="lab">Aligner sur la page</span><div class="aligns">${[['l', 'align-l', 'Gauche'], ['c', 'align-c', 'Centre'], ['r', 'align-r', 'Droite'], ['t', 'up', 'Haut'], ['m', 'sliders', 'Milieu'], ['b', 'down', 'Bas']].map(([k, i, l]) => `<button data-aln="${k}" aria-label="${l}" title="${l}"><svg class="i sm"${k === 'm' ? ' style="transform:rotate(90deg)"' : ''}><use href="#i-${i}"/></svg><span>${l}</span></button>`).join('')}</div></div>${rangeF('Opacité', 'op', 0, 1, .01, o.op ?? 1)}${rangeF('Rotation', 'r', -180, 180, 1, o.r || 0, '°')}
      <div class="sec"><span class="lab">Ordre</span><div class="chips"><button class="chip" data-a="front">Premier plan</button><button class="chip" data-a="up">Avancer</button><button class="chip" data-a="down">Reculer</button><button class="chip" data-a="back">Arrière-plan</button></div></div>`;
    let body = '';
    if (o.t === 'img') {
      const adj = o.adj || {};
      body = `<div class="chips"><button class="chip" data-a="pick"><svg class="i sm"><use href="#i-image"/></svg>${o.mid ? 'Remplacer' : 'Choisir une photo'}</button>${o.mid ? `<button class="chip ${E.crop ? 'on' : ''}" data-a="crop"><svg class="i sm"><use href="#i-crop"/></svg>Recadrer</button><button class="chip" data-a="fill">Remplir la slide</button><button class="chip" data-a="span">Sur 2 slides</button>` : ''}</div>
        ${o.mid ? rangeF('Zoom dans le cadre', 'z', 1, 4, .01, o.z || 1, '×') : ''}
        ${o.mid ? `<div class="sec" data-sec="flt"><span class="lab">Filtres</span><div class="filters" id="filters">${A.FILTERS.map(([k, l]) => `<button data-flt="${k}" class="${(adj.f || 'none') === k ? 'on' : ''}"><canvas width="72" height="72" data-fc="${k}"></canvas>${l}</button>`).join('')}</div></div>
        <div class="sec"><span class="lab">Réglages <button class="link" data-a="resetadj" style="padding:0;font-size:12px">Réinitialiser</button></span></div>
        ${rangeF('Luminosité', 'adj.b', -100, 100, 1, adj.b || 0)}${rangeF('Contraste', 'adj.c', -100, 100, 1, adj.c || 0)}${rangeF('Saturation', 'adj.s', -100, 100, 1, adj.s || 0)}${rangeF('Chaleur', 'adj.w', -100, 100, 1, adj.w || 0)}${rangeF('Hautes lumières', 'adj.h', -100, 100, 1, adj.h || 0)}${rangeF('Grain', 'adj.g', 0, 60, 1, adj.g || 0)}${rangeF('Vignette', 'adj.v', 0, 100, 1, adj.v || 0)}` : ''}
        ${o.mid ? `${tog('Duotone', 'duoOn', !!adj.duo)}${adj.duo ? `<div class="r2">${['Ombres', 'Lumières'].map((l, i) => `<label class="sec"><span class="lab">${l}</span><input type="color" class="cpick" data-duo="${i}" value="${esc(adj.duo[i])}"></label>`).join('')}</div>` : ''}` : ''}
        <hr><div class="sec"><span class="lab">Forme du cadre</span><div class="masks">${[['rect', 'rect'], ['circle', 'ellipse'], ['arch', 'arch'], ['blob1', 'blob1'], ['blob2', 'blob2'], ['star', 'star'], ['heart', 'heart'], ['flower', 'flower'], ['hex', 'hex'], ['burst', 'burst']].map(([m, ic]) => `<button data-mask="${m}" class="${(o.mask || 'rect') === m ? 'on' : ''}" aria-label="${m}"><img alt="" src="${(ICONS = ICONS || Object.fromEntries(A.SHAPES.map(([k]) => [k, shapeIcon(k)])))[ic]}"></button>`).join('')}</div></div>
        ${!o.mask || o.mask === 'rect' ? rangeF('Arrondi des coins', 'rad', 0, 50, 1, o.rad || 0, '%') : ''}
        ${o.mid ? `<hr><div class="chips"><button class="chip" data-a="cutout"><svg class="i sm"><use href="#i-wand"/></svg>Détourer</button>${o.orig ? '<button class="chip" data-a="retouch">Retoucher le détourage</button>' : ''}<button class="chip" data-a="palette">Couleurs de la photo</button></div><div id="palOut"></div>
        ${rangeF('Flou', 'blur', 0, 40, 1, o.blur || 0)}${rangeF('Fondu', 'fade', 0, 100, 1, o.fade || 0, '%')}
        ${o.fade ? `<div class="chips">${[['b', 'Vers le bas'], ['t', 'Vers le haut'], ['l', 'Vers la gauche'], ['r', 'Vers la droite'], ['c', 'Bords']].map(([k, l]) => `<button class="chip ${(o.fdir || 'b') === k ? 'on' : ''}" data-fdir="${k}">${l}</button>`).join('')}</div>` : ''}` : ''}
        ${rangeF('Bordure', 'bw', 0, 80, 1, o.bw || 0, ' px')}${o.bw > 0 ? colorF('Couleur de la bordure', 'bc', o.bc || '#FFFFFF') : ''}
        ${tog('Ombre portée', 'bsh', o.bsh)}`;
    }
    if (o.t === 'shape') body = `<div class="sec"><span class="lab">Forme</span><div class="masks">${A.SHAPES.filter(x => !['round', 'line', 'band'].includes(x[0])).map(([k]) => `<button data-shk="${k}" class="${o.k === k ? 'on' : ''}" aria-label="${k}"><img alt="" src="${(ICONS = ICONS || Object.fromEntries(A.SHAPES.map(([q]) => [q, shapeIcon(q)])))[k]}"></button>`).join('')}</div></div>${tog('Ombre portée', 'sh', o.sh)}<div data-sec="col">${colorF('Remplissage', 'fill', o.fill)}</div>${tog('Dégradé', 'gradOn', !!o.fill2)}${o.fill2 ? colorF('Couleur d’arrivée', 'fill2', o.fill2) : ''}${o.k === 'rect' ? rangeF('Arrondi', 'rad', 0, 50, 1, o.rad || 0, '%') : ''}${rangeF('Contour', 'sw', 0, 60, 1, o.sw || 0, ' px')}${o.sw > 0 ? colorF('Couleur du contour', 'stroke', o.stroke) : ''}`;
    if (o.t === 'text') {
      const st = A.space().styles || [];
      const fi = A.fontInfo(o.ff), ws = A.WEIGHTS.filter(([w]) => !fi || fi[2].includes(w)), fx = o.tfx || 'none';
      A.loadFont(o.ff);
      body = `${A.isMobile() ? `<button class="fontbtn" data-a="edittext"><span style="font-family:var(--font);font-size:16px">${esc(String(o.text).slice(0, 60))}</span><small>Modifier</small></button>` : `<label class="sec"><span class="lab">Texte</span><textarea id="txt" data-k="text">${esc(o.text)}</textarea></label>`}
        <div class="sec" data-sec="font"><span class="lab">Police</span><button class="fontbtn" data-a="font"><span style="font-family:'${esc(o.ff)}'">${esc(o.ff)}</span><small>${esc(fi?.[1] || '')}</small></button></div>
        ${ws.length > 1 ? `<label class="sec"><span class="lab">Graisse</span><select data-k="fw" data-num>${ws.map(([w, l]) => `<option value="${w}" ${w == o.fw ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
        <div class="sec"><span class="lab">Styles de ${esc(A.space().name)}</span><div class="chips">${st.map((s, i) => `<button class="chip" data-st="${i}" style="font-family:'${esc(s.ff)}';font-weight:${s.fw}">${esc(s.name)}</button>`).join('')}<button class="chip add" data-a="savestyle">+ Enregistrer comme style</button></div></div>
        <div class="sec"><span class="lab">Associations de polices</span><div class="pairs">${A.PAIRS.map((p, i) => `<button data-pair="${i}"><b style="font-family:'${esc(p[1])}';font-weight:${p[2]};${p[3] ? 'font-style:italic;' : ''}${p[6] ? 'text-transform:uppercase;' : ''}">${esc(p[0])}</b><small style="font-family:'${esc(p[4])}';font-weight:${p[5]}">${esc(p[1])} · ${esc(p[4])}</small></button>`).join('')}</div></div>
        <div class="sec" data-sec="fx"><span class="lab">Effet</span><div class="fxs">${[['none', 'Aucun', ''], ['outline', 'Évidé', 'fo'], ['grad', 'Dégradé', 'fg'], ['neon', 'Néon', 'fn'], ['retro', 'Décalé', 'fr'], ['splice', 'Découpe', 'fsp'], ['echo', 'Écho', 'fe'], ['glitch', 'Glitch', 'fgl'], ['lift', 'Relief', 'fl']].map(([k, l, c]) => `<button data-tfx="${k}" class="${c} ${fx === k ? 'on' : ''}"><b>Aa</b>${l}</button>`).join('')}</div></div>
        ${['retro', 'splice', 'echo', 'glitch', 'lift', 'neon'].includes(fx) ? rangeF('Intensité de l’effet', 'fxa', 0, 100, 1, o.fxa ?? 50) : ''}
        ${['grad', 'retro', 'splice'].includes(fx) ? colorF(fx === 'grad' ? 'Couleur d’arrivée du dégradé' : 'Couleur du décalage', 'col2', o.col2 || '#A68BFF') : ''}
        ${rangeF('Courbe', 'curve', -100, 100, 1, o.curve || 0)}
        ${rangeF('Taille', 'fs', 12, Math.round(d.w * .35), 1, o.fs, ' px')}
        <div class="sec"><span class="lab">Alignement</span><div class="seg small">${[['left', 'l'], ['center', 'c'], ['right', 'r']].map(([a, i]) => `<button data-al="${a}" class="${(o.al || 'left') === a ? 'on' : ''}" aria-label="${a}"><svg class="i sm"><use href="#i-align-${i}"/></svg></button>`).join('')}</div></div>
        <div data-sec="col">${colorF('Couleur', 'col', o.col)}</div>
        ${rangeF('Interligne', 'lh', .8, 2, .01, o.lh || 1.15)}${rangeF('Espacement des lettres', 'ls', -10, 30, .5, o.ls || 0)}
        <div class="sec"><span class="lab">Liste</span><div class="seg small"><button data-list="" class="${!o.list ? 'on' : ''}">Aucune</button><button data-list="bullet" class="${o.list === 'bullet' ? 'on' : ''}">• Puces</button><button data-list="num" class="${o.list === 'num' ? 'on' : ''}">1. Numéros</button></div></div>
        ${tog('Majuscules', 'up', o.up)}${tog('Italique', 'it', o.it)}
        ${tog('Ombre portée', 'sh', o.sh)}${o.sh ? rangeF('Direction', 'sha', 0, 360, 1, o.sha ?? 90, '°') + rangeF('Distance', 'shd', 0, 40, 1, o.shd ?? 6) + rangeF('Flou', 'shb', 0, 100, 1, o.shb ?? 22) + rangeF('Opacité de l’ombre', 'sho', 0, 100, 1, o.sho ?? 45, '%') + colorF('Couleur de l’ombre', 'shc', o.shc || '#000000') : ''}
        ${tog('Fond derrière le texte', 'hlOn', !!o.hl)}
        ${o.hl ? colorF('Couleur du fond', 'hl', o.hl) + rangeF('Marge du fond', 'hlp', 0, 80, 1, o.hlp ?? 24) + rangeF('Arrondi du fond', 'hlr', 0, 50, 1, o.hlr ?? 16) : ''}`;
    }
    el.innerHTML = head + body + common;
    if (o.t === 'img' && o.mid) drawFilterThumbs(o);
  }
  A.renderInsp = renderInsp;
  function drawFilterThumbs(o) {
    const im = A.prevImg(o.mid); if (!im) return;
    const base = document.createElement('canvas'), s = 72 / Math.min(im.width, im.height); base.width = base.height = 72;
    base.getContext('2d').drawImage(im, (72 - im.width * s) / 2, (72 - im.height * s) / 2, im.width * s, im.height * s);
    $$('[data-fc]').forEach(c => c.getContext('2d').drawImage(A.applyAdj(base, { f: c.dataset.fc }), 0, 0));
  }
  function setProp(k, v) {
    const d = E.doc;
    if (k === 'bg.z' && d.bg.type === 'img' && d.bg.mid) {
      const o = bgFrame(), im = A.prevImg(d.bg.mid);
      if (o && im) { const p = zoomFocusIn(o); setImageZoomAt(o, im, p, p, v, { ...d.bg }); return }
    }
    if (k.startsWith('bg.')) { d.bg[k.slice(3)] = v; return }
    if (k === 'z') {
      const image = selObj(), im = image?.t === 'img' && image.mid ? A.prevImg(image.mid) : null;
      if (image && im) { const p = zoomFocusIn(image); setImageZoomAt(image, im, p, p, v, { z:image.z||1, ox:image.ox||0, oy:image.oy||0, r:image.r||0 }); return }
    }
    if (k === 'docGrid') { E.grid = v; draw(); return }
    const o = selObj(); if (!o) return;
    if (k.startsWith('adj.')) { o.adj = { ...(o.adj || {}), [k.slice(4)]: v }; return }
    if (k === 'hlOn') { o.hl = v ? (o.hl || '#A68BFF') : ''; return }
    if (k === 'duoOn') { const a = { ...(o.adj || {}) }; if (v) a.duo = ['#1B1340', '#FF9EC4']; else delete a.duo; o.adj = a; return }
    if (k === 'gradOn') { o.fill2 = v ? (o.fill2 || '#E8344E') : ''; return }
    o[k] = v;
  }
  const insp = $('#insp');
  insp.addEventListener('pointerover', e => {
    const button = e.target.closest('[data-aln],[data-maln]');
    if (!button || button.contains(e.relatedTarget)) return;
    startAlignPreview(button);
  });
  insp.addEventListener('pointerout', e => {
    const button = e.target.closest('[data-aln],[data-maln]');
    if (!button || button.contains(e.relatedTarget)) return;
    restoreAlignPreview();
  });
  insp.addEventListener('pointerleave', restoreAlignPreview);
  insp.addEventListener('input', e => {
    const t = e.target, k = t.dataset.k; if (!k) return;
    let v = t.type === 'checkbox' ? t.checked : t.value; if (t.hasAttribute('data-num')) v = +v; setProp(k, v);
    const out = insp.querySelector(`[data-out="${k}"]`); if (out) out.textContent = Math.round(v * 100) / 100 + (out.dataset.unit || '');
    draw();
  });
  insp.addEventListener('change', e => {
    const t = e.target, k = t.dataset.numk; if (!k) return; const o = selObj(); if (!o) return; const v = parseFloat(String(t.value).replace(',', '.')); if (!isFinite(v)) return;
    if (k === 'x') o.x = slideOf(o) * E.doc.w + v; if (k === 'y') o.y = v; if (k === 'w') { const cx = o.x; o.w = Math.max(4, v); if (o.t === 'img' && o.mask === 'circle') o.h = o.w; o.x = cx } if (k === 'h') o.h = Math.max(4, v);
    commit(); draw(); renderInsp();
  });
  insp.addEventListener('input', e => { const t = e.target; if (t.dataset.duo == null) return; const o = selObj(); if (!o?.adj?.duo) return; const du = [...o.adj.duo]; du[+t.dataset.duo] = t.value; o.adj = { ...o.adj, duo: du }; draw() });
  insp.addEventListener('change', e => { const t = e.target; if (t.dataset.duo != null) { commit(); return } if (!t.dataset.k) return; commit(); if (t.type === 'checkbox' || t.tagName === 'SELECT' || t.type === 'color') renderInsp() });
  insp.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.aln != null) { alignPreview = null; alignObj(b.dataset.aln); alignmentUndoToast(); return }
    if (b.dataset.maln != null) { restoreAlignPreview(); if (alignSel(b.dataset.maln)) alignmentUndoToast(); return }
    restoreAlignPreview();
    const o = selObj(), d = E.doc;
    if (b.dataset.sw) { setProp(b.dataset.sw, b.dataset.c); commit(); renderInsp(); draw(); return }
    if (b.dataset.mode) { d.mode = b.dataset.mode; commit(); renderInsp(); renderThumbs(); draw(); return }
    if (b.dataset.bgt === 'img' && !d.bg.mid) { pickBg(); return }
    if (b.dataset.bgt) { if (!d.bg.c2) d.bg.c2 = '#A68BFF'; if (!d.bg.c3) d.bg.c3 = '#FF7AB6'; d.bg.type = b.dataset.bgt; commit(); renderInsp(); draw(); return }
    if (b.dataset.pip) { startPip(b.dataset.pip); return }
    if (b.dataset.pair != null) { applyPair(A.PAIRS[+b.dataset.pair]); return }
    if (b.dataset.list != null) { o.list = b.dataset.list; commit(); renderInsp(); draw(); return }
    if (b.dataset.fdir) { o.fdir = b.dataset.fdir; commit(); renderInsp(); draw(); return }
    if (b.dataset.addc) { const sp = A.space(); sp.pal = [...new Set([...(sp.pal || []), b.dataset.addc])]; A.saveSpace?.(sp); A.toast('Ajoutée à ta palette'); renderInsp(); return }
    if (b.dataset.shk) { o.k = b.dataset.shk; commit(); renderInsp(); draw(); return }
    if (b.dataset.tfx) { o.tfx = b.dataset.tfx === 'none' ? '' : b.dataset.tfx; if (o.tfx === 'neon' && lum(o.col) < 90) o.col = '#A68BFF'; commit(); renderInsp(); draw(); return }
    if (b.dataset.al) { o.al = b.dataset.al; commit(); renderInsp(); draw(); return }
    if (b.dataset.mask) { o.mask = b.dataset.mask; if (o.mask === 'circle') { const s = Math.min(o.w, o.h); o.x += (o.w - s) / 2; o.y += (o.h - s) / 2; o.w = o.h = s } commit(); renderInsp(); draw(); return }
    if (b.dataset.flt) { o.adj = { ...(o.adj || {}), f: b.dataset.flt }; commit(); renderInsp(); draw(); return }
    if (b.dataset.st != null) { applyStyle(o, A.space().styles[+b.dataset.st]); commit(); renderInsp(); draw(); return }
    const a = b.dataset.a; if (!a) return;
    if (a === 'close') { E.crop = false; if (A.isMobile() && E.sel && E.panel === 'props') { closeSheet(); return } if (E.panel === 'layers' || E.panel === 'doc') { E.panel = E.sel ? 'props' : null; refreshAll(); return } select(null); return }
    if (a === 'del') delObj(); if (a === 'dup') dupObj(); if (a === 'front') layer('top'); if (a === 'back') layer('bottom'); if (a === 'up') layer(1); if (a === 'down') layer(-1);
    if (a === 'lock') { o.lk = !o.lk; commit(); refreshAll() }
    if (a === 'group') groupSel(); if (a === 'disth') distribute('h'); if (a === 'distv') distribute('v');
    if (a === 'copystyle') copyStyle(); if (a === 'pastestyle') pasteStyle();
    if (a === 'flipx' || a === 'flipy') { const k = a === 'flipx' ? 'fx' : 'fy'; selSet().forEach(m => m[k] = !m[k]); commit(); draw() }
    if (a === 'multi') { E.multi = true; E.ms = E.sel ? [E.sel] : []; if (A.isMobile()) { E.msheet = false }  refreshAll() }
    if (a === 'cutout') cutout(o);
    if (a === 'retouch') openRetouch(o);
    if (a === 'palette') showPalette(o);
    if (a === 'savestyle') saveStyle();
    if (a === 'edittext') focusText();
    if (a === 'decline') declineMenu(b);
    if (a === 'bgpick') pickBg();
    if (a === 'font') pickFont(o);
    if (a === 'crop') E.crop ? endCrop() : startCrop();
    if (a === 'resetadj') { o.adj = {}; commit(); renderInsp(); draw() }
    if (a === 'pick') pickInto(o);
    if (a === 'fill' || a === 'span') { const s = slideOf(o), n = a === 'span' ? Math.min(2, d.n - s) : 1; o.r = 0; o.x = s * d.w; o.y = 0; o.w = d.w * n; o.h = d.h; o.mask = 'rect'; o.rad = 0; o.bw = 0; commit(); refreshAll() }
  });
  function pickBg() { A.openLibrary(ids => { if (!ids[0]) return; const d = E.doc; d.bg = { ...d.bg, type: 'img', mid: ids[0], z: 1, ox: 0, oy: 0 }; commit(); renderInsp(); renderThumbs(); draw() }, { multi: false }) }
  function pickInto(o) { A.openLibrary(ids => { if (ids[0]) { o.mid = ids[0]; o.ox = 0; o.oy = 0; o.z = 1; E.sel = o.id; commit(); refreshAll() } }, { multi: false }) }
  function pickFont(o) {
    A.fontPicker(o.ff, ff => {
      o.ff = ff; const fi = A.fontInfo(ff);
      if (fi && !fi[2].includes(+o.fw)) o.fw = fi[2].reduce((a, b) => Math.abs(b - o.fw) < Math.abs(a - o.fw) ? b : a);
      commit(); draw(); renderInsp();
    });
  }
  /* édition du texte : sur téléphone, un écran plein dont le champ prend le focus dans le geste (le clavier s'ouvre) */
  const TE = $('#tedit'), TA = $('#teArea'); let teO = null, te0 = '';
  function focusText() {
    const o = selObj(); if (!o || o.t !== 'text') return;
    if (!A.isMobile()) { E.panel = 'props'; renderInsp(); const t = $('#txt'); if (t) { t.focus(); t.select() } return }
    teO = o; te0 = o.text; TA.value = o.text; TA.style.fontFamily = `'${o.ff}', Geist, sans-serif`; TA.style.fontWeight = o.fw; TA.style.fontStyle = o.it ? 'italic' : ''; TA.style.textTransform = o.up ? 'uppercase' : '';
    TE.hidden = false; TA.focus(); TA.select();
  }
  A.focusText = focusText;
  const teClose = ok => { if (!teO) return; if (!ok) teO.text = te0; else if (teO.text !== te0) commit(); teO = null; TE.hidden = true; TA.blur(); refreshAll() };
  TA.addEventListener('input', () => { if (teO) { teO.text = TA.value; draw() } });
  $('#teOk').onclick = () => teClose(true); $('#teCancel').onclick = () => teClose(false);

  /* ---------- curseurs : seul un glissé horizontal les fait bouger (le défilement vertical reste libre) ---------- */
  function slSet(sl, x, live) {
    const r = sl.getBoundingClientRect(), min = +sl.dataset.min, max = +sl.dataset.max, st = +sl.dataset.step;
    let v = min + clamp((x - r.left) / r.width, 0, 1) * (max - min); v = Math.round(v / st) * st; v = +v.toFixed(4);
    { const span = max - min; for (const p of [min, (min + max) / 2, max]) if (Math.abs(v - p) <= span * .02) { v = p; break } }
    const k = sl.dataset.sk; if (+sl.dataset.v === v && !live) return; sl.dataset.v = v; slPaint(sl);
    setProp(k, v); const out = $('#inspIn').querySelector(`[data-out="${k}"]`); if (out) out.textContent = fmtN(v) + (out.dataset.unit || ''); draw();
  }
  function slPaint(sl) { const min = +sl.dataset.min, max = +sl.dataset.max, v = +sl.dataset.v, f = (clamp(v, min, max) - min) / (max - min) * 100, z = min < 0 ? -min / (max - min) * 100 : 0; sl.querySelector('.th').style.left = f + '%'; const fi = sl.querySelector('.fi'); fi.style.left = Math.min(z, f) + '%'; fi.style.width = Math.abs(f - z) + '%'; sl.setAttribute('aria-valuenow', v) }
  let SL = null;
  $('#inspIn').addEventListener('pointerdown', e => {
    const sl = e.target.closest('.sl'); if (!sl) return;
    SL = { sl, x: e.clientX, y: e.clientY, id: e.pointerId, on: e.pointerType === 'mouse', onThumb: !!e.target.closest('.th') };
    if (SL.on) { sl.setPointerCapture(e.pointerId); sl.classList.add('drag'); slSet(sl, e.clientX); e.preventDefault() }
  });
  $('#inspIn').addEventListener('pointermove', e => {
    if (!SL || e.pointerId !== SL.id) return;
    const dx = e.clientX - SL.x, dy = e.clientY - SL.y;
    if (!SL.on) { if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { SL = null; return } if (Math.abs(dx) > 6) { SL.on = true; SL.sl.setPointerCapture(e.pointerId); SL.sl.classList.add('drag') } else return }
    slSet(SL.sl, e.clientX);
  });
  const slEnd = e => {
    if (!SL || e.pointerId !== SL.id) { SL = null; return }
    const { sl, on } = SL; SL = null; sl.classList.remove('drag');
    if (!on && e.type === 'pointerup') slSet(sl, e.clientX);
    commit();
  };
  $('#inspIn').addEventListener('pointerup', slEnd); $('#inspIn').addEventListener('pointercancel', e => { SL = null });
  $('#inspIn').addEventListener('keydown', e => {
    const sl = e.target.closest?.('.sl'); if (!sl) return; const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault();
    const st = +sl.dataset.step * (e.shiftKey ? 10 : 1), v = clamp(+sl.dataset.v + d * st, +sl.dataset.min, +sl.dataset.max), r = sl.getBoundingClientRect();
    slSet(sl, r.left + (v - sl.dataset.min) / (sl.dataset.max - sl.dataset.min) * r.width); clearTimeout(nudgeT); nudgeT = setTimeout(commit, 400);
  });

  /* ---------- tiroir (téléphone) : à moitié ou en plein écran ----------
     à moitié : un glissé vers le haut l'agrandit, vers le bas le ferme ;
     en plein écran : le contenu défile, et tout en haut un glissé vers le bas le réduit */
  (() => {
    const box = $('#insp'), inn = $('#inspIn'); let D = null;
    const full = () => box.classList.contains('full');
    box.addEventListener('touchstart', e => {
      // Le réordonnancement des calques gère lui-même le toucher long : ne pas déplacer le tiroir.
      if (e.target.closest('.layer')) { D = null; return }
      if (!A.isMobile() || !box.classList.contains('open') || e.touches.length > 1) return;
      const t = e.touches[0]; D = { x: t.clientX, y: t.clientY, t: Date.now(), dir: null, drag: false, base: full() ? 0 : innerHeight * .4, onGrab: !!e.target.closest('#grab'), st: inn.scrollTop, h: e.target.closest('.filters,.fontcats,.chips') };
    }, { passive: true });
    box.addEventListener('touchmove', e => {
      if (!D) return; const t = e.touches[0], dx = t.clientX - D.x, dy = t.clientY - D.y;
      if (!D.dir) { if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return; D.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'; if (D.dir === 'v') D.drag = D.onGrab || !full() || (inn.scrollTop <= 0 && dy > 0) }
      if (D.dir !== 'v' || !D.drag) return;
      if (SL && SL.on) { D = null; return }
      e.preventDefault(); box.classList.add('dragging'); box.style.transform = `translateY(${Math.max(0, D.base + dy)}px)`;
    }, { passive: false });
    const end = e => {
      if (!D) return; const d0 = D; D = null; if (!d0.drag && !d0.onGrab) return;
      const t = e.changedTouches[0], dy = t.clientY - d0.y, fast = Math.abs(dy) / (Date.now() - d0.t) > .6;
      box.classList.remove('dragging'); box.style.transform = '';
      if (!d0.drag) { if (d0.onGrab && Math.abs(dy) < 7) box.classList.toggle('full'); return }
      if (dy < -30) box.classList.add('full');
      else if (dy > 30) { if (full() && !(fast && dy > 220) && dy < innerHeight * .45) box.classList.remove('full'); else closeSheet() }
    };
    box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
    $('#grab').addEventListener('click', () => { if (!A.isMobile()) return });
  })();
  function closeSheet() { const box = $('#insp'); box.classList.remove('full'); if (E.panel === 'layers' || E.panel === 'doc') E.panel = E.sel ? 'props' : null; E.msheet = false; refreshAll() }
  function openSheet(sec) {
    E.msheet = true; E.panel = 'props'; refreshAll();
    if (sec) requestAnimationFrame(() => { const t = $('#inspIn').querySelector(`[data-sec="${sec}"]`); if (t) $('#inspIn').scrollTop = t.offsetTop - 60 });
  }

  /* ---------- barre contextuelle (téléphone) ---------- */
  const IC = n => `<svg class="i sm"><use href="#i-${n}"/></svg>`;
  function renderCtx() {
    const bar = $('#ctx'), o = selObj();
    if (A.isMobile() && (E.multi || isMulti()) && !$('#insp').classList.contains('open')) {
      const n = selSet().length, list = selSet(), grouped = n > 1 && list.every(m => m.g && m.g === list[0].g);
      bar.innerHTML = `<button class="main" data-c="done">${IC('check')}${n} sélectionné${n > 1 ? 's' : ''}</button><button data-c="group" ${n < 2 ? 'disabled' : ''}>${grouped ? 'Dégrouper' : 'Grouper'}</button><button class="ic" data-c="more" aria-label="Aligner et répartir">${IC('sliders')}</button><button class="ic" data-c="dup" aria-label="Dupliquer">${IC('copy')}</button><button class="ic del" data-c="del" aria-label="Supprimer">${IC('trash')}</button>`;
      if (bar.hidden) { bar.hidden = false; bar.scrollLeft = 0 } bar.dataset.k = 'multi'; return;
    }
    const show = A.isMobile() && o && !E.crop && !$('#insp').classList.contains('open');
    if (!show) { bar.hidden = true; bar.dataset.k = ''; return }
    const k = o.id + (o.mid ? 1 : 0) + o.lk; const same = bar.dataset.k === k && !bar.hidden;
    let b = '';
    const dot = col => `<span class="cdot" style="background:${esc(col || '#fff')}"></span>`, I = (c, ic, l) => `<button class="ic" data-c="${c}" aria-label="${l}">${ic}</button>`;
    const more = I('more', IC('sliders'), 'Réglages'), multi = I('multi', IC('layers'), 'Sélection multiple'), del = `<button class="ic del" data-c="del" aria-label="Supprimer">${IC('trash')}</button>`;
    if (o.lk) b = `<button class="main" data-c="unlock">${IC('unlock')}Déverrouiller</button>`;
    else if (o.t === 'text') b = `<button class="main" data-c="edit">Modifier</button>${I('font', `<b class="aa" style="font-family:'${esc(o.ff)}'">Aa</b>`, 'Police')}${I('col', dot(o.col), 'Couleur')}${I('fx', IC('wand'), 'Effets')}${more}${multi}${del}`;
    else if (o.t === 'img' && !o.mid) b = `<button class="main" data-c="pick">${IC('plus')}Photo</button>${more}${multi}${del}`;
    else if (o.t === 'img') b = `<button class="main" data-c="crop">${IC('crop')}Recadrer</button>${I('flt', IC('wand'), 'Filtres')}${I('pick', IC('image'), 'Remplacer')}${more}${multi}${del}`;
    else b = `<button class="main" data-c="col">${dot(o.fill)}Couleur</button>${more}${multi}${del}`;
    bar.innerHTML = b; bar.dataset.k = k;
    if (!same) { bar.hidden = true; bar.offsetWidth; bar.hidden = false; bar.scrollLeft = 0 }
  }
  $('#ctx').addEventListener('click', e => {
    const c = e.target.closest('[data-c]')?.dataset.c, o = selObj(); if (!c || !o) return;
    if (c === 'edit') focusText();
    if (c === 'font') pickFont(o);
    if (c === 'col' || c === 'fx' || c === 'flt' || c === 'more') openSheet(c === 'more' ? null : c);
    if (c === 'pick') pickInto(o);
    if (c === 'crop') startCrop();
    if (c === 'dup') dupObj();
    if (c === 'del') delObj();
    if (c === 'unlock') { o.lk = false; commit(); refreshAll() }
    if (c === 'done') { E.multi = false; refreshAll() }
    if (c === 'group') groupSel();
    if (c === 'multi') { E.multi = true; E.ms = E.sel ? [E.sel] : []; A.toast('Touche les éléments à ajouter'); refreshAll() }
  });

  /* ---------- panneau des calques ---------- */
  function renderLayers(el) {
    const d = E.doc, list = d.objs.slice().reverse();
    el.innerHTML = `<h3>Calques <span class="acts">${closeBtn}</span></h3>
      <p class="layers-hint">Maintiens un élément pour le déplacer. Glisse-le vers le haut ou le bas pour changer son ordre.</p>
      <div class="layers" id="lyr">${list.map(o => `<div class="layer ${o.id === E.sel ? 'on' : ''} ${o.hid ? 'hid' : ''}" data-id="${esc(o.id)}"><span class="grip" data-grip aria-label="Déplacer le calque"><svg class="i sm"><use href="#i-grip"/></svg></span><span class="layer-order"><button type="button" data-layer-up aria-label="Monter le calque" title="Monter">↑</button><button type="button" data-layer-down aria-label="Descendre le calque" title="Descendre">↓</button></span><span class="thumb">${o.t === 'img' && o.mid ? `<img alt="" src="${esc(A.mediaById(o.mid)?.thumb || '')}" style="width:100%;height:100%;object-fit:cover">` : o.t === 'text' ? '<svg class="i sm"><use href="#i-text"/></svg>' : `<span style="width:16px;height:16px;border-radius:${o.k === 'ellipse' ? '50%' : '4px'};background:${esc(o.fill || '#ccc')}"></span>`}</span><span class="nm">${esc(nameOf(o))}<small>${typeOf(o)} · slide ${slideOf(o) + 1}</small></span><button class="btn icon ghost" data-lhid aria-label="${o.hid ? 'Afficher' : 'Masquer'}"><svg class="i sm"><use href="#i-${o.hid ? 'eye-off' : 'eye'}"/></svg></button><button class="btn icon ghost" data-llk aria-label="${o.lk ? 'Déverrouiller' : 'Verrouiller'}"><svg class="i sm"><use href="#i-${o.lk ? 'lock' : 'unlock'}"/></svg></button>${o.t === 'img' ? '<button class="btn icon ghost layer-delete" data-ldel aria-label="Supprimer la photo du projet" title="Supprimer"><svg class="i sm"><use href="#i-trash"/></svg></button>' : ''}</div>`).join('') || '<p class="hint">La toile est vide.</p>'}</div>`;
    el.querySelector('[data-a="close"]').onclick = () => { E.panel = E.sel ? 'props' : null; refreshAll() };
    const lyr = el.querySelector('#lyr');
    lyr.onclick = e => {
      if (Date.now() < suppressLayerClickUntil) return;
      const row = e.target.closest('.layer'); if (!row) return; const o = d.objs.find(x => x.id === row.dataset.id);
      if (e.target.closest('[data-lhid]')) { o.hid = !o.hid; if (o.hid && E.sel === o.id) E.sel = null; commit(); refreshAll(); return }
      if (e.target.closest('[data-llk]')) { o.lk = !o.lk; commit(); refreshAll(); return }
      if (e.target.closest('[data-ldel]')) {
        d.objs = d.objs.filter(x => x.id !== o.id);
        if (E.sel === o.id) { E.sel = null; E.crop = false }
        E.ms = (E.ms || []).filter(id => id !== o.id); E.multi = E.ms.length > 1;
        commit(); refreshAll(); draw(); return;
      }
      if (e.target.closest('[data-layer-up]') || e.target.closest('[data-layer-down]')) { const idx = d.objs.findIndex(x => x.id === o.id), dir = e.target.closest('[data-layer-up]') ? 1 : -1, next = idx + dir; if (next >= 0 && next < d.objs.length) { [d.objs[idx], d.objs[next]] = [d.objs[next], d.objs[idx]]; commit(); refreshAll() } return }
      if (e.target.closest('[data-grip]')) return;
      E.sel = o.id; E.crop = false; if (E.view === 'slide') goSlide(slideOf(o)); refreshAll();
    };
    let drag = null, pointerPending = null, touchPending = null, moveFrame = 0, queuedPoint = null, autoFrame = 0;
    let suppressLayerClickUntil = 0;
    const visibleRows = () => [...lyr.querySelectorAll('.layer')].filter(row => row !== drag?.row && !row.classList.contains('layer-source-hidden'));
    function animateShift(before) {
      for (const row of visibleRows()) {
        const first = before.get(row), last = row.getBoundingClientRect(); if (!first) continue;
        const dy = first.top - last.top; if (Math.abs(dy) < 1) continue;
        row.getAnimations?.().forEach(a => a.cancel());
        row.animate?.([{ transform: `translate3d(0,${dy}px,0)` }, { transform: 'translate3d(0,0,0)' }], { duration: 145, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }
    function placePlaceholder(y) {
      if (!drag) return;
      const rows = visibleRows(), before = new Map(rows.map(row => [row, row.getBoundingClientRect()]));
      const next = rows.find(row => { const b = row.getBoundingClientRect(); return y < b.top + b.height / 2 }) || null;
      let currentNext = drag.placeholder.nextElementSibling;
      while (currentNext && (!currentNext.classList.contains('layer') || currentNext.classList.contains('layer-source-hidden'))) currentNext = currentNext.nextElementSibling;
      if (currentNext === next) return;
      if (next) lyr.insertBefore(drag.placeholder, next); else lyr.appendChild(drag.placeholder);
      animateShift(before);
    }
    function applyDragPoint(x, y) { if (!drag) return; drag.lastY = y; drag.ghost.style.transform = `translate3d(0,${y - drag.startY}px,0)`; placePlaceholder(y) }
    function queueDragPoint(x, y) { queuedPoint = { x, y }; if (moveFrame) return; moveFrame = requestAnimationFrame(() => { moveFrame = 0; if (queuedPoint) applyDragPoint(queuedPoint.x, queuedPoint.y); queuedPoint = null }) }
    function autoScroll() {
      if (!drag) { autoFrame = 0; return }
      const bounds = el.getBoundingClientRect(), y = drag.lastY, edge = 48; let speed = 0;
      if (y < bounds.top + edge) speed = -Math.ceil(Math.min(12, (bounds.top + edge - y) / edge * 12));
      else if (y > bounds.bottom - edge) speed = Math.ceil(Math.min(12, (y - (bounds.bottom - edge)) / edge * 12));
      if (speed) { el.scrollTop += speed; placePlaceholder(y) }
      autoFrame = requestAnimationFrame(autoScroll);
    }
    function startDrag(row, x, y, kind, pointerId) {
      if (drag) return;
      const b = row.getBoundingClientRect(), placeholder = document.createElement('div');
      placeholder.className = 'layer-placeholder'; placeholder.style.height = b.height + 'px'; lyr.insertBefore(placeholder, row);
      const ghost = row.cloneNode(true); ghost.classList.add('layer-ghost'); ghost.setAttribute('aria-hidden', 'true');
      ghost.style.left = b.left + 'px'; ghost.style.top = b.top + 'px'; ghost.style.width = b.width + 'px'; document.body.appendChild(ghost);
      row.classList.add('layer-source-hidden');
      drag = { row, placeholder, ghost, kind, pointerId, startY: y, lastY: y };
      suppressLayerClickUntil = Date.now() + 700; A.buzz?.(12);
      if (kind === 'pointer') { try { lyr.setPointerCapture(pointerId) } catch (_) {} }
      if (!autoFrame) autoFrame = requestAnimationFrame(autoScroll);
    }
    function finishDrag() {
      if (!drag) return; const active = drag; drag = null;
      if (autoFrame) cancelAnimationFrame(autoFrame); autoFrame = 0;
      if (moveFrame) cancelAnimationFrame(moveFrame); moveFrame = 0; queuedPoint = null;
      lyr.insertBefore(active.row, active.placeholder); active.placeholder.remove(); active.ghost.remove();
      active.row.classList.remove('layer-source-hidden', 'drag');
      const ids = [...lyr.querySelectorAll('.layer')].map(r => r.dataset.id).reverse();
      const byId = new Map(d.objs.map(o => [o.id, o])), reordered = ids.map(id => byId.get(id)).filter(Boolean);
      const changed = reordered.length === d.objs.length && reordered.some((o, i) => o.id !== d.objs[i].id);
      if (changed) { d.objs = reordered; commit(); draw() }
      suppressLayerClickUntil = Date.now() + 500;
    }
    lyr.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || e.button !== 0 || e.target.closest('button')) return;
      const row = e.target.closest('.layer'); if (!row) return;
      pointerPending = { row, pointerId: e.pointerId, x: e.clientX, y: e.clientY };
    });
    lyr.addEventListener('pointermove', e => {
      if (drag?.kind === 'pointer' && drag.pointerId === e.pointerId) { e.preventDefault(); queueDragPoint(e.clientX, e.clientY); return }
      if (!pointerPending || pointerPending.pointerId !== e.pointerId || Math.hypot(e.clientX - pointerPending.x, e.clientY - pointerPending.y) < 5) return;
      const p = pointerPending; pointerPending = null; startDrag(p.row, p.x, p.y, 'pointer', p.pointerId); queueDragPoint(e.clientX, e.clientY); e.preventDefault();
    }, { passive: false });
    lyr.addEventListener('pointerup', e => { if (drag?.kind === 'pointer' && drag.pointerId === e.pointerId) finishDrag(); if (pointerPending?.pointerId === e.pointerId) pointerPending = null });
    lyr.addEventListener('pointercancel', e => { if (drag?.kind === 'pointer' && drag.pointerId === e.pointerId) finishDrag(); if (pointerPending?.pointerId === e.pointerId) pointerPending = null });
    const touchFor = (list, id) => [...list].find(t => t.identifier === id);
    let touchSessionId = null;
    const clearTouchPending = () => { if (touchPending?.timer) clearTimeout(touchPending.timer); touchPending = null };
    const onTouchMove = e => {
      const t = drag?.kind === 'touch' ? touchFor(e.touches, drag.pointerId) : touchPending ? touchFor(e.touches, touchPending.pointerId) : null; if (!t) return;
      if (drag?.kind === 'touch') { e.preventDefault(); queueDragPoint(t.clientX, t.clientY); return }
      if (touchPending && Math.hypot(t.clientX - touchPending.x, t.clientY - touchPending.y) > 9) clearTouchPending();
    };
    const onTouchEnd = e => {
      const ended = touchFor(e.changedTouches, touchSessionId); if (!ended) return;
      if (drag?.kind === 'touch') finishDrag(); else clearTouchPending();
      touchSessionId = null;
      document.removeEventListener('touchmove', onTouchMove); document.removeEventListener('touchend', onTouchEnd); document.removeEventListener('touchcancel', onTouchEnd);
    };
    lyr.addEventListener('touchstart', e => {
      if (!A.isMobile() || e.touches.length !== 1 || e.target.closest('button')) return;
      const row = e.target.closest('.layer'); if (!row) return; const t = e.touches[0]; clearTouchPending(); touchSessionId = t.identifier;
      touchPending = { row, pointerId: t.identifier, x: t.clientX, y: t.clientY, timer: null }; const pending = touchPending;
      pending.timer = setTimeout(() => { if (touchPending !== pending) return; touchPending = null; startDrag(row, pending.x, pending.y, 'touch', pending.pointerId) }, 300);
      document.addEventListener('touchmove', onTouchMove, { passive: false }); document.addEventListener('touchend', onTouchEnd); document.addEventListener('touchcancel', onTouchEnd);
    }, { passive: true });
  }

  /* ---------- barre des slides ---------- */
  let thumbT;
  const thumbsLater = () => { clearTimeout(thumbT); thumbT = setTimeout(renderThumbs, 350) };
  function renderThumbs() {
    const d = E.doc; if (!d) return; const h = A.isMobile() ? 46 : 58;
    $$('.sthumb canvas').forEach((c, i) => { if (i >= d.n) return; const s = A.renderSlide(d, i, (h * 2) / d.h, A.prevImg); c.width = s.width; c.height = s.height; c.getContext('2d').drawImage(s, 0, 0) });
  }
  function renderSlides() {
    const d = E.doc; if (!d) return; const bar = $('#slidebar');
    const sameCount = bar.querySelectorAll('.sthumb').length === d.n;
    if (!sameCount) {
      bar.innerHTML = `<div class="strip">${Array.from({ length: d.n }, (_, i) => `<button class="sthumb" data-s="${i}" aria-label="Slide ${i + 1}"><canvas></canvas><span>${i + 1}</span></button>`).join('')}</div><button class="sadd" data-sa="add" aria-label="Ajouter une slide" ${d.n >= 20 ? 'disabled' : ''}>+</button><span class="vsep hide-sm"></span><div class="zoom"><button class="btn icon ghost sm" id="zOut" aria-label="Dézoomer">−</button><span id="zLbl"></span><button class="btn icon ghost sm" id="zIn" aria-label="Zoomer">+</button><button class="btn ghost sm" id="zFit">Ajuster</button><button class="btn ghost sm" id="zDel" title="Supprimer la slide actuelle" ${d.n <= 1 ? 'disabled' : ''}>Supprimer</button></div>`;
      $('#zIn').onclick = () => { const p = zoomAnchor(); zoomAt(p.x, p.y, 1.25) };
      $('#zOut').onclick = () => { const p = zoomAnchor(); zoomAt(p.x, p.y, .8) };
      $('#zFit').onclick = () => fit(true);
      $('#zDel').onclick = () => delSlide(E.cur);
      renderThumbs(); updZoom();
    }
    bar.querySelectorAll('.sthumb').forEach((b, i) => b.classList.toggle('on', i === E.cur));
  }
  A.renderSlides = renderSlides;
  $('#slidebar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !E.doc) return;
    if (b.dataset.s != null) { const i = +b.dataset.s; if (i === E.cur) { slideMenu(b, i); return } goSlide(i); return }
    if (b.dataset.sa === 'add') { E.doc.n++; commit(); renderSlides(); goSlide(E.doc.n - 1) }
  });
  $('#slidebar').addEventListener('contextmenu', e => { const b = e.target.closest('[data-s]'); if (b) { e.preventDefault(); slideMenu(b, +b.dataset.s) } });
  function slideMenu(anchor, i) {
    const d = E.doc;
    A.pop(anchor, [{ head: `Slide ${i + 1}` },
      { label: 'Déplacer vers la gauche', fn: () => moveSlide(i, -1) }, { label: 'Déplacer vers la droite', fn: () => moveSlide(i, 1) },
      { label: 'Dupliquer', fn: () => dupSlide(i) }, '-',
      { label: 'Supprimer la slide', danger: 1, fn: () => delSlide(i) }].filter(it => !(it.label === 'Déplacer vers la gauche' && i === 0) && !(it.label === 'Déplacer vers la droite' && i === d.n - 1) && !(it.label === 'Supprimer la slide' && d.n <= 1) && !(it.label === 'Dupliquer' && d.n >= 20)));
  }
  function moveSlide(i, dir) { const d = E.doc, w = d.w, j = i + dir; for (const o of d.objs) { const s = slideOf(o); if (s === i) o.x += dir * w; else if (s === j) o.x -= dir * w } E.cur = j; commit(); renderSlides(); goSlide(j, false); renderThumbs() }
  function dupSlide(i) { const d = E.doc, w = d.w, src = d.objs.filter(o => slideOf(o) === i); for (const o of d.objs) if (slideOf(o) > i) o.x += w; d.objs.push(...src.map(o => ({ ...clone(o), id: uid(), x: o.x + w }))); d.n++; commit(); renderSlides(); goSlide(i + 1) }
  async function delSlide(i) {
    const d = E.doc; if (!d || d.n <= 1 || i < 0 || i >= d.n) return;
    if (!await A.ask(`Supprimer la slide ${i + 1} ?`, 'Les éléments de cette slide seront supprimés. Cette action peut être annulée avec ↶.', 'Supprimer', 1)) return;
    const w = d.w, removed = d.objs.filter(o => slideOf(o) === i).map(o => o.id), removedSet = new Set(removed);
    d.objs = d.objs.filter(o => !removedSet.has(o.id));
    for (const o of d.objs) if (slideOf(o) > i) o.x -= w;
    d.n--;
    if (removedSet.has(E.sel)) E.sel = null;
    E.ms = (E.ms || []).filter(id => !removedSet.has(id)); E.multi = E.ms.length > 1;
    E.cur = E.cur > i ? E.cur - 1 : E.cur === i ? Math.min(i, d.n - 1) : E.cur;
    commit(); renderSlides(); renderThumbs(); goSlide(E.cur, false); refreshAll();
  }

  A.on('space', () => { if (E.doc) renderInsp() });
  addEventListener('pagehide', () => { if (E.dirty) save() });
  // pas de nouveau rendu du panneau au redimensionnement : l'ouverture du clavier le détruisait
  let wasMobile = A.isMobile();
  addEventListener('resize', () => { if (!E.doc) return; const m = A.isMobile(); if (m !== wasMobile) { wasMobile = m; refreshAll() } });
})(window.A);
