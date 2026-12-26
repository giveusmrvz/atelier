/* Atelier — interface : fenêtres, connexion, accueil, espaces, bibliothèque, aperçu, export et partage */
(function (A) {
  'use strict';
  const { $, $$, esc, clone, uid, S, Store } = A;

  /* ---------- fenêtres et menus ---------- */
  let modalClose = null;
  A.modal = (html, wide, keep) => {
    const m = $('#modal'), cls = 'sheet' + (wide === true ? ' wide' : wide ? ' ' + wide : '');
    A.closePop?.();
    if (keep && !m.hidden && m.firstElementChild) { const sh = m.firstElementChild; sh.className = cls; sh.style.animation = 'none'; sh.innerHTML = html; A.segs(sh); return sh }
    m.innerHTML = `<div class="${cls}" role="dialog" aria-modal="true">${html}</div>`; m.hidden = false; document.documentElement.classList.add('lock');
    A.segs(m); return m.firstElementChild;
  };
  A.closeModal = () => { const m = $('#modal'); document.documentElement.classList.remove('lock'); m.hidden = true; m.innerHTML = ''; const f = modalClose; modalClose = null; f && f() };
  A.onModalClose = f => { modalClose = f };
  $('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') A.closeModal() });
  A.ask = (title, msg, ok = 'Confirmer', danger) => new Promise(res => {
    const s = A.modal(`<h2>${esc(title)}</h2>${msg ? `<p class="muted">${esc(msg)}</p>` : ''}<div class="row"><button class="btn" id="mNo">Annuler</button><button class="btn ${danger ? 'primary' : 'primary'}" id="mOk">${esc(ok)}</button></div>`);
    A.onModalClose(() => res(false));
    s.querySelector('#mNo').onclick = A.closeModal;
    s.querySelector('#mOk').onclick = () => { modalClose = null; A.closeModal(); res(true) };
  });
  A.askText = (title, val, ok = 'Valider') => new Promise(res => {
    const s = A.modal(`<h2>${esc(title)}</h2><label class="field"><input id="mIn" type="text" value="${esc(val)}"></label><div class="row"><button class="btn" id="mNo">Annuler</button><button class="btn primary" id="mOk">${esc(ok)}</button></div>`);
    A.onModalClose(() => res(null));
    const i = s.querySelector('#mIn'); i.focus(); i.select();
    const go = () => { const v = i.value.trim(); modalClose = null; A.closeModal(); res(v || null) };
    s.querySelector('#mNo').onclick = A.closeModal; s.querySelector('#mOk').onclick = go; i.onkeydown = e => { if (e.key === 'Enter') go() };
  });
  let popEl = null, popAnchor = null;
  A.closePop = () => { popEl?.remove(); popEl = null; popAnchor = null };
  A.pop = (anchor, items, side) => {
    if (popEl && popAnchor === anchor) { A.closePop(); return }
    A.closePop(); const p = document.createElement('div'); p.className = 'pop';
    items.forEach(it => {
      if (it === '-') { p.appendChild(document.createElement('hr')); return }
      if (it.head) { const h = document.createElement('div'); h.className = 'ph'; h.textContent = it.head; p.appendChild(h); return }
      const b = document.createElement('button'); b.innerHTML = it.html || esc(it.label); if (it.danger) b.classList.add('danger');
      b.onclick = e => { e.stopPropagation(); A.closePop(); it.fn() }; p.appendChild(b);
    });
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect(), pw = p.offsetWidth, ph = p.offsetHeight;
    let x = A.clamp(r.left, 8, innerWidth - pw - 8), y = r.bottom + 6;
    if (side === 'right' && innerWidth > 760) { x = r.right + 10; y = A.clamp(r.top, 8, innerHeight - ph - 8) }
    if (y + ph > innerHeight - 8) y = Math.max(8, r.top - ph - 6);
    p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.transformOrigin = (y < r.top ? 'bottom ' : 'top ') + (x + pw / 2 < r.left + r.width / 2 ? 'right' : 'left'); popEl = p; popAnchor = anchor;
  };
  document.addEventListener('pointerdown', e => { if (popEl && !popEl.contains(e.target) && !(popAnchor && popAnchor.contains(e.target))) A.closePop() }, true);

  /* ---------- retour tactile ---------- */
  A.buzz = (ms = 8) => { try { navigator.vibrate?.(ms) } catch (e) { } };
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && e.target.closest('button,.sl,label.upl,.tg')) A.buzz(6) }, { passive: true });

  /* ---------- pilules avec indicateur glissant ---------- */
  A.segs = (root = document) => {
    const list = root.matches?.('.seg,.mobnav') ? [root] : [...root.querySelectorAll('.seg,.mobnav')];
    list.forEach(sg => {
      const on = [...sg.children].find(b => b.tagName === 'BUTTON' && b.classList.contains('on'));
      let ind = sg.querySelector(':scope>.ind');
      if (!on) { if (ind) ind.style.opacity = 0; return }
      if (!on.offsetWidth) return;
      const fresh = !ind;
      if (fresh) { ind = document.createElement('i'); ind.className = 'ind'; sg.prepend(ind); sg.classList.add('has-ind'); ind.style.transition = 'none' }
      ind.style.opacity = 1; ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft}px)`;
      if (fresh) { ind.offsetWidth; ind.style.transition = '' }
    });
  };
  A.setSeg = (sg, pred) => { [...sg.querySelectorAll(':scope>button')].forEach(b => b.classList.toggle('on', !!pred(b))); A.segs(sg) };
  addEventListener('resize', () => A.segs());
  document.fonts?.ready.then(() => A.segs());

  /* ---------- transitions entre les pages ---------- */
  A.go = fn => {
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) { try { return document.startViewTransition(fn) } catch (e) { } }
    fn();
  };
  A.stagger = el => { [...el.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 12))); el.classList.remove('anim'); el.offsetWidth; el.classList.add('anim') };

  /* ---------- choix de police ---------- */
  A.fontPicker = (cur, onPick) => {
    let cat = A.fontInfo(cur)?.[1] || 'Tout';
    const draw = keep => {
      const list = A.FONTLIST.filter(f => cat === 'Tout' || f[1] === cat);
      list.forEach(f => A.loadFont(f[0]));
      const el = A.modal(`<div class="mhead"><h2>Police</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
        <div class="fontcats">${['Tout', ...A.FONTCATS].map(c => `<button class="chip ${c === cat ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        <div class="fontlist">${list.map(f => `<button data-ff="${esc(f[0])}" class="${f[0] === cur ? 'on' : ''}"><span style="font-family:'${esc(f[0])}'">${esc(f[0])}</span><small>${esc(f[1])}</small></button>`).join('')}</div>`, 'tall', keep);
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { cat = b.dataset.cat; draw(1) });
      el.querySelector('.fontlist').onclick = e => { const b = e.target.closest('[data-ff]'); if (!b) return; cur = b.dataset.ff; el.querySelectorAll('.fontlist button').forEach(x => x.classList.toggle('on', x === b)); onPick(cur) };
      el.querySelector('.fontlist .on')?.scrollIntoView({ block: 'center' });
    };
    draw();
  };

  /* ---------- téléchargement et zip ---------- */
  A.download = (blob, name) => {
    const a = document.createElement('a'), u = URL.createObjectURL(blob);
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 30000);
  };
  let CRC;
  const crc32 = u => { if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0 } } let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0 };
  A.zip = async files => {
    const enc = new TextEncoder(), parts = [], cd = []; let off = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, data);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      cd.push(c.buffer, name); off += 30 + name.length + data.length;
    }
    const size = cd.reduce((a, b) => a + b.byteLength, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cd, e.buffer], { type: 'application/zip' });
  };

  /* ---------- connexion ---------- */
  let authMode = 'login';
  A.showAuth = (mode = 'login', msg, err) => {
    authMode = mode;
    $('#boot')?.remove(); $('#home').hidden = true; $('#ed').hidden = true; $('#auth').hidden = false;
    const T = { login: ['Bon retour', 'Connecte-toi pour retrouver tes carrousels sur tous tes appareils.', 'Se connecter', 'Créer un compte'], signup: ['Créer ton compte', 'Un compte suffit : tes projets et tes photos te suivent sur Mac, iPhone et Android.', 'Créer mon compte', 'J’ai déjà un compte'], forgot: ['Mot de passe oublié', 'Indique ton e-mail : tu recevras un lien pour en choisir un nouveau.', 'Envoyer le lien', 'Retour à la connexion'], reset: ['Nouveau mot de passe', 'Choisis ton nouveau mot de passe.', 'Enregistrer', 'Retour à la connexion'] }[mode];
    $('#authTitle').textContent = T[0]; $('#authSub').textContent = T[1]; $('#authGo').textContent = T[2]; $('#authSwitch').textContent = T[3];
    $('#pwdWrap').hidden = mode === 'forgot'; $('#authEmail').closest('.field').hidden = mode === 'reset';
    $('#authPwd').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    $('#authPwd').required = mode !== 'forgot'; $('#authEmail').required = mode !== 'reset';
    $('#authForgot').hidden = mode !== 'login';
    const m = $('#authMsg'); m.hidden = !msg; m.textContent = msg || ''; m.className = 'auth-msg' + (err ? ' err' : '');
  };
  const frErr = e => {
    const t = String(e?.message || e || '');
    if (/Invalid login/i.test(t)) return 'E-mail ou mot de passe incorrect.';
    if (/not confirmed/i.test(t)) return 'Ton e-mail n’est pas encore confirmé : clique sur le lien reçu par e-mail.';
    if (/already registered|already been registered/i.test(t)) return 'Un compte existe déjà avec cet e-mail.';
    if (/at least/i.test(t)) return 'Le mot de passe doit contenir au moins 8 caractères.';
    if (/rate limit/i.test(t)) return 'Trop de tentatives : réessaie dans quelques minutes.';
    if (/fetch|network/i.test(t)) return 'Pas de connexion internet.';
    return t || 'Une erreur est survenue.';
  };
  $('#authForm').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#authEmail').value.trim().toLowerCase(), password = $('#authPwd').value, go = $('#authGo');
    go.disabled = true;
    try {
      if (authMode === 'login') {
        const { error } = await A.sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await A.start();
      }
      else if (authMode === 'signup') {
        const { data, error } = await A.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (!data.session) A.showAuth('login', 'Compte créé. Ouvre l’e-mail de confirmation que tu viens de recevoir, puis connecte-toi ici.');
        else await A.start();
      } else if (authMode === 'forgot') {
        const { error } = await A.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
        if (error) throw error; A.showAuth('login', 'Si un compte existe pour cet e-mail, un lien vient d’être envoyé.');
      } else if (authMode === 'reset') {
        const { error } = await A.sb.auth.updateUser({ password }); if (error) throw error;
        A.toast('Mot de passe mis à jour.'); A.start();
      }
    } catch (err) { const m = $('#authMsg'); m.hidden = false; m.className = 'auth-msg err'; m.textContent = frErr(err) }
    go.disabled = false;
  });
  $('#authSwitch').onclick = () => A.showAuth(authMode === 'login' ? 'signup' : 'login');
  $('#authForgot').onclick = () => A.showAuth('forgot');

  /* ---------- accueil ---------- */
  A.renderTop = () => { const sp = A.space(), initial = (S.user?.email || '·')[0].toUpperCase(); $('#spaceName').textContent = sp.name; $('#spaceDot').style.background = sp.color; $('#meBtn').textContent = initial; const edAccount = $('#edMeBtn'); if (edAccount) edAccount.textContent = initial };
  S.mode = A.LS.get('atelier.mode') || 'classic';
  S.kind = A.LS.get('atelier.kind') || 'carousel';
  const kindOf = p => p.kind === 'design' ? 'design' : 'carousel';
  const tplsOf = m => A.TPLS.filter(t => t[3] === m);
  A.renderHome = (anim) => {
    // Le module vidéo possède son propre écran : aucun rafraîchissement de l'accueil
    // (sync, polices, navigation ou changement d'espace) ne doit le remplacer.
    if (S.activeModule === 'video' || ($('#videoWorkspace') && !$('#videoWorkspace').hidden)) return;
    A.renderTop(); A.showInstallCard();
    const des = S.kind === 'design';
    A.setSeg($('.modules'), b => b.dataset.mod === (des ? 'graphisme' : 'carrousel'));
    $('#modeSeg').hidden = des; if (!des) A.setSeg($('#modeSeg'), b => b.dataset.m === S.mode);
    const act = S.projects.filter(p => !p.del && (p.space || 'default') === S.space && kindOf(p) === S.kind);
    const last = act.sort((a, b) => b.up - a.up)[0], cc = $('#contCard');
    cc.hidden = !last;
    if (last) { cc.dataset.open = last.id; cc.innerHTML = `<span class="cv">${last.thumb ? `<img alt="" src="${esc(last.thumb)}">` : ''}</span><span class="ct"><span class="mono">Reprendre</span><b>${esc(last.name)}</b></span><span class="go"><svg class="i sm"><use href="#i-arrow"/></svg></span>` }
    const h = innerWidth <= 760 ? 70 : 84;
    const list = des ? A.DTPLS : tplsOf(S.mode);
    $('#tpls').innerHTML = list.map(([k, l]) => `<button class="tpl${des ? ' des' : ''}" data-t="${k}"><span class="tv"><canvas data-tc="${k}"></canvas></span><span class="tn">${l}</span></button>`).join('');
    $$('[data-tc]').forEach(cv => { const d = des ? A.newDesign('portrait', cv.dataset.tc) : A.newDoc('4:5', 4, cv.dataset.tc, '', S.mode), hh = des ? h * 1.15 : h; A.renderStrip(cv, d, hh, () => null, 3); cv.style.width = (d.w * Math.min(d.n, 3) * hh / d.h) + 'px' });
    A.renderGrid();
    A.setSeg($('.recents .seg'), b => b.dataset.tab === (S.tab || 'all'));
    if (anim) { A.stagger($('#tpls')); A.stagger($('#grid')) }
    A.setSeg($('.mobnav'), b => b.id === 'mnProjects');
    A.segs($('.modules'));
  };
  A.renderGrid = () => {
    const q = S.q.toLowerCase(), trash = S.tab === 'trash';
    const list = S.projects.filter(p => (p.space || 'default') === S.space && kindOf(p) === S.kind && !!p.del === trash && (!q || p.name.toLowerCase().includes(q))).sort((a, b) => b.up - a.up);
    const g = $('#grid');
    if (!list.length) { g.innerHTML = `<div class="empty">${trash ? 'Corbeille vide' : q ? 'Aucun résultat' : 'Aucun projet'}</div>`; return }
    g.innerHTML = list.map(p => `<article class="card"><button class="th" data-open="${esc(p.id)}" aria-label="Ouvrir ${esc(p.name)}">${p.thumb ? `<img alt="" src="${esc(p.thumb)}">` : ''}</button><div class="meta"><div><b>${esc(p.name)}</b><small>${A.ago(p.up)}</small></div><button class="btn icon ghost" data-menu="${esc(p.id)}" aria-label="Options"><svg class="i sm"><use href="#i-dots"/></svg></button></div></article>`).join('');
  };
  $('#contCard').onclick = e => { const id = e.currentTarget.dataset.open; if (id) location.hash = 'p-' + id };
  $('#modeSeg').onclick = e => { const m = e.target.closest('[data-m]')?.dataset.m; if (!m || m === S.mode) return; S.mode = m; A.LS.set('atelier.mode', m); A.renderHome(); A.stagger($('#tpls')) };
  $('.modules').addEventListener('click', e => { const k = e.target.closest('[data-mod]')?.dataset.mod; if (k === 'video') { if (typeof A.openVideoHome !== 'function') { console.error('Atelier vidéo : module non chargé.'); A.toast('Le module vidéo ne s’est pas chargé. Recharge la page.'); return } A.openVideoHome(); return } if (k) { A.closeVideoView?.(); const nk = k === 'graphisme' ? 'design' : 'carousel'; if (nk !== S.kind) swapKind(nk); else A.renderHome(); return }
  });
  let fontT; A.on('font', () => { clearTimeout(fontT); fontT = setTimeout(() => { if (!$('#home').hidden && !swapping) A.renderHome() }, 400) });
  /* changement de module : la barre du haut ne bouge pas, seul le contenu glisse */
  let swapping = false;
  function swapKind(nk) {
    if (swapping) return; swapping = true;
    const dir = nk === 'design' ? 1 : -1, sel = '#home > .cont:not([hidden]), #home > .block';
    A.setSeg($('.modules'), b => b.dataset.mod === (nk === 'design' ? 'graphisme' : 'carrousel'));
    const out = [...$$(sel)].map(el => el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * 28}px)` }], { duration: 150, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }));
    setTimeout(() => {
      S.kind = nk; A.LS.set('atelier.kind', nk); A.renderHome();
      out.forEach(a => a.cancel());
      [...$$(sel)].forEach((el, i) => el.animate([{ opacity: 0, transform: `translateX(${dir * 36}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, delay: i * 50, easing: 'cubic-bezier(.2,.9,.25,1.05)', fill: 'backwards' }));
      A.stagger($('#tpls')); swapping = false;
    }, 150);
  }
  /* création : choisir un modèle ouvre un tiroir (format, nombre de slides) */
  A.newSheet = (tpl) => {
    const tp = A.TPLS.find(t => t[0] === tpl && t[3] === S.mode) || A.TPLS[0];
    let n = Math.max(S.n, tp[2]), fmt = S.fmt, first = true;
    const draw = () => {
      const el = A.modal(`<div class="mhead"><h2>${esc(tp[1])}</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
        <div class="newprev"><canvas id="npv"></canvas></div>
        <div class="seg" data-seg="fmt">${Object.keys(A.FORMATS).map(f => `<button data-f="${f}" class="${f === fmt ? 'on' : ''}">${f}</button>`).join('')}</div>
        <div class="newrow"><span class="muted">Slides</span><div class="stepper"><button class="btn icon soft" id="nMinus" aria-label="Moins">−</button><b>${n}</b><button class="btn icon soft" id="nPlus" aria-label="Plus">+</button></div></div>
        <button class="btn primary big" id="mOk">Créer</button>`, false, !first);
      first = false;
      const d = A.newDoc(fmt, n, tpl, '', S.mode), cv = el.querySelector('#npv'), hh = 120;
      A.renderStrip(cv, d, hh, () => null, 8); cv.style.width = (d.w * Math.min(d.n, 8) * hh / d.h) + 'px';
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { fmt = b.dataset.f; S.fmt = fmt; draw() });
      el.querySelector('#nMinus').onclick = () => { n = Math.max(tp[2], n - 1); S.n = n; draw() };
      el.querySelector('#nPlus').onclick = () => { n = Math.min(20, n + 1); S.n = n; draw() };
      el.querySelector('#mOk').onclick = () => { A.closeModal(); A.createProject(fmt, n, tpl) };
    };
    draw();
  };
  $('#tpls').onclick = e => { const t = e.target.closest('[data-t]')?.dataset.t; if (t) S.kind === 'design' ? A.newDesignSheet(t) : A.newSheet(t) };
  A.newDesignSheet = tpl => {
    let fmt = A.LS.get('atelier.dfmt') || 'post', first = true;
    const name = (A.DTPLS.find(t => t[0] === tpl) || [0, 'Création'])[1];
    const draw = () => {
      const el = A.modal(`<div class="mhead"><h2>${esc(name)}</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
        <div class="newprev center"><canvas id="npv"></canvas></div>
        <div class="fmts">${Object.entries(A.DFORMATS).map(([k, [w, h, l, r]]) => `<button data-f="${k}" class="${k === fmt ? 'on' : ''}"><i style="aspect-ratio:${w}/${h}"></i><span>${l}</span><small>${r}</small></button>`).join('')}</div>
        <button class="btn primary big" id="mOk">Créer</button>`, false, !first);
      first = false;
      const d = A.newDesign(fmt, tpl), cv = el.querySelector('#npv'), hh = 150;
      A.renderStrip(cv, d, hh, () => null, 1); cv.style.width = (d.w * hh / d.h) + 'px';
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { fmt = b.dataset.f; A.LS.set('atelier.dfmt', fmt); draw() });
      el.querySelector('#mOk').onclick = async () => { A.closeModal(); const d = A.newDesign(fmt, tpl); d.thumb = A.makeThumb(d); S.projects.push(d); try { await Store.put('projects', d) } catch (e) { } location.hash = 'p-' + d.id };
    };
    draw();
  };
  $('#search').oninput = e => { S.q = e.target.value; A.renderGrid() };
  $$('.recents .seg button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; A.setSeg($('.recents .seg'), x => x === b); A.renderGrid(); A.stagger($('#grid')) });
  A.createProject = async (fmt = S.fmt, n = S.n, tpl = 'photos') => {
    const d = A.newDoc(fmt, n, tpl, '', S.mode); d.thumb = A.makeThumb(d); S.projects.push(d);
    try { await Store.put('projects', d) } catch (e) { A.toast('Enregistrement impossible pour le moment.') }
    location.hash = 'p-' + d.id;
  };
  const nav = (id, fn) => { $(id).onclick = () => { A.setSeg($('.mobnav'), b => b.id === id.slice(1)); fn() } };
  const navBack = () => A.setSeg($('.mobnav'), b => b.id === 'mnProjects');
  nav('#mnProjects', () => scrollTo({ top: 0, behavior: 'smooth' }));
  nav('#mnLib', () => { A.openLibrary(null); A.onModalClose(navBack) });
  nav('#mnBrand', () => { A.editSpace(A.space()); A.onModalClose(navBack) });
  $('#grid').onclick = e => {
    const o = e.target.closest('[data-open]'); if (o) { const p = S.projects.find(x => x.id === o.dataset.open); if (p && !p.del) location.hash = 'p-' + p.id; return }
    const m = e.target.closest('[data-menu]'); if (!m) return; const p = S.projects.find(x => x.id === m.dataset.menu); if (!p) return;
    const save = async () => { p.up = Date.now(); await Store.put('projects', p); A.renderGrid() };
    if (p.del) A.pop(m, [
      { label: 'Restaurer', fn: async () => { delete p.del; await save(); A.toast('Projet restauré.') } },
      { label: 'Supprimer définitivement', danger: 1, fn: async () => { if (!await A.ask('Supprimer définitivement ?', `« ${p.name} » et son historique de versions seront effacés. Cette action est irréversible.`, 'Supprimer', 1)) return; await Store.del('projects', p.id); for (const v of await Store.listVersions(p.id)) await Store.del('versions', v.id); S.projects = S.projects.filter(x => x !== p); A.renderGrid() } }
    ]);
    else A.pop(m, [
      { label: 'Ouvrir', fn: () => location.hash = 'p-' + p.id },
      { label: 'Renommer', fn: async () => { const v = await A.askText('Renommer le projet', p.name); if (v) { p.name = v; await save() } } },
      { label: 'Dupliquer', fn: async () => { const c = { ...clone(p), id: uid(), name: p.name + ' (copie)', at: Date.now(), up: Date.now() }; S.projects.push(c); await Store.put('projects', c); A.renderGrid() } },
      ...(S.spaces.length > 1 ? [{ label: 'Déplacer vers un autre espace', fn: () => A.pop(m, S.spaces.filter(s => s.id !== (p.space || 'default')).map(s => ({ label: s.name, fn: async () => { p.space = s.id; await save(); A.toast('Projet déplacé vers ' + s.name + '.') } }))) }] : []),
      '-',
      { label: 'Mettre à la corbeille', danger: 1, fn: async () => { p.del = Date.now(); await save(); A.toast('Projet déplacé dans la corbeille.') } }
    ]);
  };

  /* ---------- compte ---------- */
  A.openAccountMenu = async anchor => {
    const userId = S.user?.id; if (!userId) { A.showAuth('login'); return }
    const left = await Store.pending(userId);
    A.pop(anchor, [
      { head: S.user?.email || '' },
      { head: !S.online ? 'Hors ligne : synchronisation à la prochaine connexion' : left ? `${left} élément(s) à synchroniser` : 'Tout est synchronisé' },
      '-',
      { label: 'Synchroniser maintenant', fn: async () => {
        try {
          const result = await A.syncNow();
          A.toast(result.failed || result.left ? (result.left ? `${result.left} élément(s) restent à synchroniser. Réessaie dans un instant.` : 'La synchronisation a rencontré un problème. Réessaie dans un instant.') : 'Projets et photos synchronisés.');
        } catch (err) { A.toast(err?.message || 'Synchronisation impossible.') }
      } },
      { label: 'Installer l’app sur cet appareil', fn: A.installHelp },
      { label: 'Se déconnecter', danger: 1, fn: async () => {
        try { await A.signOut() }
        catch (err) { A.toast('Déconnexion impossible : ' + (err?.message || 'réessaie.')) }
      } }
    ]);
  };
  $('#meBtn').onclick = e => A.openAccountMenu(e.currentTarget);
  $('#edMeBtn').onclick = e => A.openAccountMenu(e.currentTarget);
  let deferredInstall = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e });
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  A.showInstallCard = () => {
    const c = $('#installCard'); if (!c) return;
    c.hidden = standalone() || A.LS.get('atelier.noinstall') === '1' || !/Android|iPhone|iPad/.test(navigator.userAgent);
  };
  $('#installGo').onclick = () => A.installHelp();
  $('#installX').onclick = () => { A.LS.set('atelier.noinstall', '1'); $('#installCard').hidden = true };
  addEventListener('appinstalled', () => { $('#installCard').hidden = true });
  A.installHelp = async () => {
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return }
    const ios = /iPhone|iPad/.test(navigator.userAgent), notSafari = ios && /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
    const s = A.modal(`<h2>Installer l’Atelier</h2><ol class="steps">${ios ? (notSafari ? '<li>Touche le bouton <b>Partager</b> (en haut ou en bas selon ton navigateur).</li>' : '<li>Touche le bouton <b>Partager</b> en bas de Safari (le carré avec une flèche).</li>') + '<li>Fais défiler et choisis <b>Sur l’écran d’accueil</b>.</li><li>Vérifie que <b>Ouvrir comme app web</b> est activé, puis touche <b>Ajouter</b>.</li>' : /Android/.test(navigator.userAgent) ? '<li>Ouvre cette page dans <b>Chrome</b>.</li><li>Touche le menu <b>⋮</b> en haut à droite.</li><li>Choisis <b>Installer l’application</b> ou <b>Ajouter à l’écran d’accueil</b>.</li>' : '<li>Dans <b>Chrome</b> : clique l’icône d’installation à droite de la barre d’adresse.</li><li>Dans <b>Safari</b> (Mac) : menu <b>Fichier › Ajouter au Dock</b>.</li>'}</ol><div class="row"><button class="btn primary" id="mOk">Compris</button></div>`);
    s.querySelector('#mOk').onclick = A.closeModal;
  };

  /* ---------- espaces ---------- */
  $('#spaceBtn').onclick = e => {
    const items = S.spaces.map(s => ({ html: `<span class="dot" style="background:${esc(s.color)}"></span>${esc(s.name)}${s.id === S.space ? ' <svg class="i sm" style="margin-left:auto"><use href="#i-check"/></svg>' : ''}`, fn: () => { S.space = s.id; A.LS.set('atelier.space', s.id); A.renderHome() } }));
    A.pop(e.currentTarget, [...items, '-', { label: 'Nouvel espace', fn: () => A.editSpace(null) }, { label: 'Identité de l’espace (couleurs, styles)', fn: () => A.editSpace(A.space()) }]);
  };
  A.saveSpace = async sp => { sp.up = Date.now(); const i = S.spaces.findIndex(x => x.id === sp.id); if (i >= 0) S.spaces[i] = sp; else S.spaces.push(sp); await Store.put('spaces', sp) };
  A.editSpace = sp => {
    const s = sp ? clone(sp) : { id: uid(), name: '', color: '#A68BFF', pal: ['#0F0E0C', '#F3EEE6'], styles: [] };
    s.styles = s.styles || [];
    const draw = (again) => {
      const cols = [...new Set([...A.BASECOLS, s.color])];
      const el = A.modal(`<div class="mhead"><h2>${sp ? 'Ma marque' : 'Nouvel espace'}</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
      <label class="field"><span>Nom</span><input id="spN" type="text" value="${esc(s.name)}" placeholder="Ex. Hellobible"></label>
      <div class="field"><span>Couleur</span><div class="sw" id="spC">${cols.map(c => `<button style="background:${esc(c)}" data-c="${esc(c)}" class="${c.toUpperCase() === s.color.toUpperCase() ? 'on' : ''}" aria-label="${esc(c)}"></button>`).join('')}<input type="color" id="spCc" value="${esc(s.color)}" aria-label="Autre couleur"></div></div>
      <div class="field"><span>Palette</span><div class="sw" id="spP">${s.pal.map((c, i) => `<button class="rm" style="background:${esc(c)}" data-rm="${i}" aria-label="Retirer ${esc(c)}"></button>`).join('')}<input type="color" id="spAdd" value="#A68BFF" aria-label="Ajouter une couleur"></div></div>
      ${s.styles.length ? `<div class="field"><span>Styles de texte</span>${s.styles.map((t, i) => `<div class="stylerow"><span style="font:${t.fw} 16px '${esc(t.ff)}'">${esc(t.name)}</span><button class="btn icon ghost" data-rs="${i}" aria-label="Supprimer le style"><svg class="i sm"><use href="#i-trash"/></svg></button></div>`).join('')}</div>` : ''}
      <div class="row">${sp && sp.id !== 'default' ? '<button class="btn ghost danger" id="spDel" style="margin-right:auto">Supprimer</button>' : ''}<button class="btn primary" id="mOk">Enregistrer</button></div>`, false, again);
      const keep = () => { s.name = el.querySelector('#spN').value };
      el.querySelector('#spC').onclick = e => { const c = e.target.dataset?.c; if (c) { keep(); s.color = c; draw(1) } };
      el.querySelector('#spCc').onchange = e => { keep(); s.color = e.target.value.toUpperCase(); draw(1) };
      el.querySelector('#spP').onclick = e => { const i = e.target.dataset?.rm; if (i != null) { keep(); s.pal.splice(+i, 1); draw(1) } };
      el.querySelector('#spAdd').onchange = e => { keep(); s.pal.push(e.target.value.toUpperCase()); draw(1) };
      el.querySelectorAll('[data-rs]').forEach(b => b.onclick = () => { keep(); s.styles.splice(+b.dataset.rs, 1); draw(1) });
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelector('#spDel')?.addEventListener('click', async () => {
        const n = S.projects.filter(p => p.space === s.id && !p.del).length;
        if (!await A.ask('Supprimer cet espace ?', n ? `Ses ${n} projet(s) seront déplacés dans l’espace Perso.` : 'Il ne contient aucun projet.', 'Supprimer', 1)) return;
        for (const p of S.projects.filter(p => p.space === s.id)) { p.space = 'default'; p.up = Date.now(); await Store.put('projects', p) }
        S.spaces = S.spaces.filter(x => x.id !== s.id); await Store.del('spaces', s.id); S.space = 'default'; A.renderHome();
      });
      el.querySelector('#mOk').onclick = async () => { keep(); s.name = s.name.trim() || 'Sans nom'; A.closeModal(); await A.saveSpace(s); S.space = s.id; A.LS.set('atelier.space', s.id); if (!$('#home').hidden) A.renderHome(); else A.emit('space') };
    };
    draw();
  };

  /* ---------- bibliothèque ---------- */
  A.importFiles = async files => {
    files = [...files].filter(f => /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp|gif|avif)$/i.test(f.name)); if (!files.length) return [];
    const added = []; let i = 0;
    for (const f of files) {
      i++; A.toast(`Import ${i} / ${files.length}…`, 0);
      try {
        const bmp = await A.decode(f), w = bmp.width, h = bmp.height;
        const prev = A.scaleTo(bmp, 2048), th = A.scaleTo(prev, 320);
        const id = uid(), path = await Store.putBlob(id, f);
        const m = { id, path, name: f.name, w, h, size: f.size, thumb: th.toDataURL('image/jpeg', .78), space: S.space, at: Date.now(), up: Date.now() };
        await Store.put('media', m); S.media.push(m); A.IMG.set(id, { img: prev }); added.push(id);
      } catch (e) { console.warn(e); A.toast(`« ${f.name} » n’a pas pu être importé (format non pris en charge).`, 4000); await new Promise(r => setTimeout(r, 1200)) }
    }
    A.toast(added.length ? `${added.length} photo${added.length > 1 ? 's' : ''} ajoutée${added.length > 1 ? 's' : ''}.` : 'Aucune photo importée.');
    return added;
  };
  A.usedIn = mid => S.projects.filter(p => !p.del && (p.objs.some(o => o.mid === mid) || p.bg?.mid === mid));
  A.openLibrary = (pick, opts = {}) => {
    let trash = false; const sel = [];
    let first = true;
    const paint = () => {
      const q = S.q.toLowerCase();
      const list = S.media.filter(m => (m.space || 'default') === S.space && !!m.del === trash && (!q || m.name.toLowerCase().includes(q))).sort((a, b) => b.at - a.at);
      const el = A.modal(`<div class="mhead"><h2>${pick ? 'Choisir des photos' : 'Bibliothèque'}</h2><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button class="btn sm" id="pixabayBtn" type="button">Explorer Pixabay</button>
        ${pick ? '' : `<div class="seg small" data-seg="lt"><button data-lt="0" class="${trash ? '' : 'on'}">Photos</button><button data-lt="1" class="${trash ? 'on' : ''}">Corbeille</button></div>`}
        <label class="upl"><svg class="i sm"><use href="#i-plus"/></svg>Importer<input type="file" id="libIn" accept="image/*,.heic,.heif" multiple hidden></label></div></div>
        <div class="lib">${list.map(m => { const k = sel.indexOf(m.id); return `<button data-m="${esc(m.id)}" class="${k >= 0 ? 'on' : ''}"><img alt="" src="${esc(m.thumb)}" loading="lazy">${k >= 0 ? `<span class="ck">${k + 1}</span>` : ''}<span class="nm">${esc(m.name)}</span></button>` }).join('') || `<div class="empty">${trash ? 'Corbeille vide.' : 'Aucune photo'}</div>`}</div>
        <div class="row"><button class="btn" id="mNo">${pick ? 'Annuler' : 'Fermer'}</button>${pick ? `<button class="btn primary" id="mOk" ${sel.length ? '' : 'disabled'}>Ajouter${sel.length ? ' ' + sel.length : ''}</button>` : ''}</div>`, 'wide tall library-sheet', !first);
      first = false;
      el.querySelector('#libIn').onchange = async e => { const ids = await A.importFiles(e.target.files); if (pick) sel.push(...(opts.multi === false ? ids.slice(0, 1) : ids)); paint() };
      el.querySelector('#pixabayBtn').onclick = () => {
        A.closeModal();
        A.openPixabay(ids => {
          if (pick) { if (ids.length) pick(opts.multi === false ? ids.slice(0, 1) : ids); }
          else A.openLibrary(null);
        });
      };
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelectorAll('[data-lt]').forEach(b => b.onclick = () => { trash = b.dataset.lt === '1'; paint() });
      const sc = el.querySelector('.lib'); if (paint.top) sc.scrollTop = paint.top; sc.onscroll = () => paint.top = sc.scrollTop;
      if (pick) el.querySelector('#mOk').onclick = () => { A.closeModal(); pick(sel.slice()) };
      el.querySelector('.lib').onclick = e => {
        const b = e.target.closest('[data-m]'); if (!b) return; const m = A.mediaById(b.dataset.m);
        if (pick) { const k = sel.indexOf(m.id); if (opts.multi === false) { sel.length = 0; if (k < 0) sel.push(m.id) } else k >= 0 ? sel.splice(k, 1) : sel.push(m.id); paint(); return }
        const used = A.usedIn(m.id);
        if (!trash) A.pop(b, [{ head: used.length ? `Utilisée dans ${used.length} projet${used.length > 1 ? 's' : ''}` : 'Utilisée dans aucun projet' }, { label: 'Renommer', fn: async () => { const v = await A.askText('Renommer la photo', m.name); if (v) { m.name = v; m.up = Date.now(); await Store.put('media', m) } A.openLibrary(pick, opts) } }, { label: 'Mettre à la corbeille', danger: 1, fn: async () => { m.del = Date.now(); m.up = Date.now(); await Store.put('media', m); A.toast(used.length ? 'Photo dans la corbeille. Les projets qui l’utilisent l’affichent toujours.' : 'Photo dans la corbeille.', 3500); paint() } }]);
        else A.pop(b, [{ label: 'Restaurer', fn: async () => { delete m.del; m.up = Date.now(); await Store.put('media', m); paint() } }, { label: 'Supprimer définitivement', danger: 1, fn: async () => {
          const ok = await A.ask('Supprimer définitivement ?', used.length ? `Cette photo est encore utilisée dans ${used.length} projet(s) : ${used.map(p => p.name).join(', ')}. Elle y sera remplacée par un cadre vide.` : 'Le fichier original sera effacé de tous tes appareils.', 'Supprimer', 1);
          if (ok) { await Store.delBlob(m.path); await Store.del('media', m.id); S.media = S.media.filter(x => x !== m); A.IMG.delete(m.id) }
          A.openLibrary(pick, opts);
        } }]);
      };
    };
    paint();
  };
  $('#libBtn') && ($('#libBtn').onclick = () => A.openLibrary(null));

  /* ---------- images originales pour l'export ---------- */
  A.fullImages = async (d, scale, onP) => {
    const map = new Map(), ids = [...new Set([...d.objs.filter(o => o.t === 'img' && o.mid && !o.hid).map(o => o.mid), ...(d.bg?.type === 'img' && d.bg.mid ? [d.bg.mid] : [])])]; let i = 0;
    for (const id of ids) {
      const m = A.mediaById(id); i++; onP?.(i / ids.length); if (!m) continue;
      let need = 0; for (const o of d.objs) if (o.mid === id) need = Math.max(need, o.w * scale * (o.z || 1) / m.w, o.h * scale * (o.z || 1) / m.h); if (d.bg?.mid === id) need = Math.max(need, d.w * (A.isClassic(d) ? 1 : d.n) * scale * (d.bg.z || 1) / m.w, d.h * scale * (d.bg.z || 1) / m.h);
      try { const b = await A.decode(await Store.getBlob(m.path)); map.set(id, A.scaleTo(b, Math.max(b.width, b.height) * Math.min(1, need * 1.05))) } catch (e) { }
    }
    return map;
  };
  const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('blob')), type, q));
  A.renderFiles = async (d, { fmt = 'jpg', scale = 1, onP, clear } = {}) => {
    if (clear || d.bg?.type === 'none') fmt = 'png';
    const imgs = await A.fullImages(d, scale, f => onP?.(f * .4)), out = [], base = A.slug(d.name), type = fmt === 'png' ? 'image/png' : 'image/jpeg';
    for (let i = 0; i < d.n; i++) {
      const c = A.renderSlide(d, i, scale, id => imgs.get(id) || A.prevImg(id), { full: 1, clean: 1, nobg: clear || d.bg?.type === 'none' });
      const blob = await toBlob(c, type, .93); c.width = c.height = 0;
      out.push(new File([blob], `${base}-${String(i + 1).padStart(2, '0')}.${fmt}`, { type }));
      onP?.(.4 + .6 * (i + 1) / d.n); await new Promise(r => setTimeout(r, 0));
    }
    imgs.forEach(b => b.close?.()); A.ADJ.forEach((v, k) => { if (k.includes('#f')) A.ADJ.delete(k) });
    return out;
  };

  /* ---------- aperçu ---------- */
  A.openPreview = d => {
    const sp = A.space();
    const el = A.modal(`<div class="ig"><div class="igh"><i></i>${esc(sp.name)}</div><div class="igs" id="igs">${Array.from({ length: d.n }, () => '<div></div>').join('')}</div><div class="igd">${Array.from({ length: d.n }, (_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div><div class="ign"><button class="btn icon soft" id="igp" aria-label="Précédente"><svg class="i"><use href="#i-chevron-left"/></svg></button><span id="igc">1 / ${d.n}</span><button class="btn icon soft" id="ign" aria-label="Suivante"><svg class="i"><use href="#i-chevron-right"/></svg></button></div><div class="row"><button class="btn" id="mNo">Fermer</button></div></div>`);
    const sc = el.querySelector('#igs'), cells = [...sc.children];
    cells.forEach((c, i) => c.appendChild(A.renderSlide(d, i, 720 / d.w, A.prevImg, { clean: 1 })));
    const cur = () => Math.round(sc.scrollLeft / sc.clientWidth), go = i => cells[A.clamp(i, 0, d.n - 1)].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
    sc.onscroll = () => { const i = cur(); el.querySelectorAll('.igd i').forEach((x, k) => x.classList.toggle('on', k === i)); el.querySelector('#igc').textContent = `${i + 1} / ${d.n}` };
    el.querySelector('#igp').onclick = () => go(cur() - 1); el.querySelector('#ign').onclick = () => go(cur() + 1); el.querySelector('#mNo').onclick = A.closeModal;
    const kh = e => { if (e.key === 'ArrowLeft') go(cur() - 1); if (e.key === 'ArrowRight') go(cur() + 1) };
    addEventListener('keydown', kh); A.onModalClose(() => removeEventListener('keydown', kh));
  };

  /* ---------- export et partage ---------- */
  A.openExport = d => {
    let fmt = A.LS.get('atelier.fmt') || 'jpg', big = A.LS.get('atelier.big') === '1', files = null, clear = d.bg?.type === 'none';
    const one = d.n === 1;
    const canShareFiles = !!(navigator.canShare && navigator.share);
    let first = true;
    const draw = () => {
      const el = A.modal(`<div class="mhead"><h2>Exporter</h2><button class="btn icon ghost" id="mNo" aria-label="Fermer"><svg class="i"><use href="#i-x"/></svg></button></div>
        <div class="sec" style="display:flex;flex-direction:column;gap:10px">
          <div class="seg small"><button data-ef="jpg" class="${fmt === 'jpg' && !clear ? 'on' : ''}" ${clear ? 'disabled' : ''}>JPG</button><button data-ef="png" class="${fmt === 'png' || clear ? 'on' : ''}">PNG</button></div>
          <label class="tg">Fond transparent<input type="checkbox" id="exClear" ${clear ? 'checked' : ''}><i></i></label>
          <div class="seg small"><button data-eb="0" class="${big ? '' : 'on'}">${d.w} × ${d.h}</button><button data-eb="1" class="${big ? 'on' : ''}">${d.w * 2} × ${d.h * 2}</button></div>
        </div>
        <div class="prog" id="exBar" hidden><i></i></div><p class="muted" id="exMsg" style="margin:0;font-size:13px"></p>
        <div class="row" style="justify-content:stretch;flex-direction:column">
          ${files ? (canShareFiles ? `<button class="btn primary big" id="exShare"><svg class="i"><use href="#i-share"/></svg>Partager</button>` : '') : `<button class="btn primary big" id="exPrep"><svg class="i"><use href="#i-insta"/></svg>Préparer</button>`}
          ${files ? (one ? `<button class="btn big" id="exOne"><svg class="i"><use href="#i-download"/></svg>Télécharger</button>` : `<button class="btn big" id="exZip"><svg class="i"><use href="#i-download"/></svg>Tout télécharger (.zip)</button>`) : ''}
        </div>
        ${files ? `<p class="hint">${canShareFiles ? (one ? 'Choisis l’app de ton choix.' : 'Choisis <b>Instagram</b> puis <b>Publication</b>.') : 'Partage direct indisponible ici : télécharge le fichier.'}</p><div class="exgrid" id="exGrid"></div>` : ''}
`, false, !first);
      first = false;
      el.querySelectorAll('[data-ef]').forEach(b => b.onclick = () => { fmt = b.dataset.ef; A.LS.set('atelier.fmt', fmt); files = null; draw() });
      el.querySelectorAll('[data-eb]').forEach(b => b.onclick = () => { big = b.dataset.eb === '1'; A.LS.set('atelier.big', big ? '1' : '0'); files = null; draw() });
      el.querySelector('#mNo').onclick = A.closeModal;
      el.querySelector('#exClear').onchange = e => { clear = e.target.checked; files = null; draw() };
      el.querySelector('#exOne')?.addEventListener('click', () => A.download(files[0], files[0].name));
      el.querySelector('#exPrep')?.addEventListener('click', async e => {
        e.currentTarget.disabled = true; const bar = el.querySelector('#exBar'), msg = el.querySelector('#exMsg'); bar.hidden = false;
        msg.textContent = 'Préparation…';
        try { files = await A.renderFiles(d, { fmt, clear, scale: big ? 2 : 1, onP: f => bar.firstElementChild.style.width = Math.round(f * 100) + '%' }); draw() }
        catch (err) { console.error(err); msg.textContent = 'La préparation a échoué. Réessaie, ou choisis la taille Instagram.'; e.currentTarget.disabled = false }
      });
      el.querySelector('#exShare')?.addEventListener('click', async () => {
        try {
          if (navigator.canShare({ files })) await navigator.share({ files });
          else { A.toast('Ton appareil refuse ce partage groupé. Télécharge le lot à la place.', 4000) }
        } catch (err) { if (err.name !== 'AbortError') A.toast('Partage impossible : ' + (err.message || err.name), 4000) }
      });
      el.querySelector('#exZip')?.addEventListener('click', async () => A.download(await A.zip(files.map(f => ({ name: f.name, blob: f }))), A.slug(d.name) + '.zip'));
      const g = el.querySelector('#exGrid');
      if (g && files) files.forEach((f, i) => { const a = document.createElement('a'), u = URL.createObjectURL(f); a.href = u; a.download = f.name; a.innerHTML = `<img alt="Slide ${i + 1}" src="${u}"><span>${i + 1}</span>`; g.appendChild(a) });
    };
    draw();
  };
})(window.A);

/* potards : glisser en douceur, avec des crans d'arrêt (min, milieu, max et valeur neutre) */
(() => {
  const NEUTRAL = { vbrightness: 100, vsaturation: 100, vcontrast: 100, vimageOpacity: 100, vkeyScale: 100, vkeyOpacity: 100, vkeyRotation: 0, vvolume: 100, vtrackvolume: 100, vmaster: 100, vspeed: 100 };
  document.addEventListener('pointerdown', e => { if (e.target.matches?.('input[type=range]')) e.target.step = 'any' }, true);
  document.addEventListener('input', e => {
    const el = e.target; if (!el.matches?.('input[type=range]')) return;
    const min = +el.min, max = +el.max, span = max - min, v = +el.value, pts = [min, (min + max) / 2, max];
    if (NEUTRAL[el.id] != null) pts.push(NEUTRAL[el.id]);
    const hit = pts.find(p => Math.abs(p - v) <= span * .025);
    if (hit != null && hit !== v) { el.value = hit; A.buzz?.() }
  }, true);
})();

