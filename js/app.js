/* Atelier — démarrage, session, chargement des données, navigation */
(function (A) {
  'use strict';
  const { $, S, Store } = A;
  let started = false, starting = null, syncChannel = null, realtimeTimer = 0;

  function clearAccountData() {
    S.user = null; S.spaces = [A.clone(A.DEFSPACE)]; S.projects = []; S.media = [];
    S.space = 'default'; S.tab = 'all'; S.q = '';
    if (A.E) {
      A.E.doc = null; A.E.sel = null; A.E.ms = []; A.E.hist = []; A.E.hi = -1;
      A.E.dirty = false; A.E.panel = null; A.E.crop = false; A.E.clip = null;
    }
    A.IMG?.clear?.();
    $('#home').hidden = true; $('#ed').hidden = true;
    location.hash = '';
  }

  async function loadData(userId) {
    const merge = by => {
      S.spaces = by.spaces; S.projects = by.projects; S.media = by.media;
      if (!S.spaces.find(s => s.id === 'default')) S.spaces.unshift(A.clone(A.DEFSPACE));
      if (!S.spaces.find(s => s.id === S.space)) S.space = 'default';
    };
    const local = await Store.loadLocal(userId);
    if (S.user?.id !== userId) return false;
    merge(local);
    if (S.online) {
      try {
        const remote = await Store.pullRemote();
        if (S.user?.id !== userId) return false;
        merge(remote);
      } catch (e) {
        if (S.user?.id !== userId) return false;
        console.warn(e); A.toast('Synchronisation impossible pour le moment : copie conservée sur cet appareil.', 4000);
      }
    }
    return S.user?.id === userId;
  }

  A.start = async () => {
    if (starting) return starting;
    starting = (async () => {
      const { data: { session }, error } = await A.sb.auth.getSession();
      if (error) throw error;
      if (!session) { started = false; A.showAuth('login'); return }
      if (started && S.user?.id === session.user.id) return;
      if (S.user && S.user.id !== session.user.id) clearAccountData();
      S.user = session.user;
      $('#auth').hidden = true;
      const loaded = await loadData(session.user.id);
      if (!loaded || S.user?.id !== session.user.id) return;
      started = true;
      $('#boot')?.remove();
      route();
      const sync = await Store.flush();
      if (sync?.failed) {
        const detail = sync.error?.message ? ' Détail : ' + sync.error.message : '';
        const diagnostic = sync.error ? [
          sync.error.op ? 'opération=' + sync.error.op : '',
          sync.error.kind ? 'type=' + sync.error.kind : '',
          sync.error.code ? 'code=' + sync.error.code : '',
          sync.error.message || '',
          sync.error.hint || ''
        ].filter(Boolean).join(' · ') : 'Le navigateur n’a pas transmis le détail de l’erreur.';
        A.toast(`Synchronisation impossible : ${sync.left} élément(s) restent enregistrés sur cet appareil. ${diagnostic}`, 30000);
      }
      else if (sync?.left) A.toast(`${sync.left} élément(s) en attente de synchronisation.`, 4000);
      startRealtime(session.user.id);
      await A.refreshCloud({ quiet:true });
    })();
    try { return await starting }
    finally { starting = null }
  };

  function stopRealtime() {
    clearTimeout(realtimeTimer); realtimeTimer = 0;
    if (syncChannel) { A.sb.removeChannel(syncChannel).catch?.(() => {}); syncChannel = null }
  }
  function startRealtime(userId) {
    if (!A.sb.channel || syncChannel?.topic?.includes(userId)) return;
    stopRealtime();
    syncChannel = A.sb.channel('atelier-items-' + userId)
      .on('postgres_changes', { event:'*', schema:'public', table:'items', filter:'user_id=eq.' + userId }, () => {
        clearTimeout(realtimeTimer);
        realtimeTimer = setTimeout(() => A.refreshCloud?.({ quiet:true }), 900);
      })
      .subscribe(status => { if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('Atelier realtime:', status) });
  }

  let cloudRefresh = null;
  const collectionStamp = rows => (rows || []).map(x => String(x.id) + ':' + String(x.up || 0) + ':' + (x.del ? '1' : '0') + ':' + String(x.thumbVersion || 0)).sort().join('|');
  const projectContentStamp = p => { const copy = A.clone(p); delete copy.up; delete copy.thumb; delete copy.thumbVersion; return JSON.stringify(copy) };
  A.refreshCloud = async ({ quiet = true } = {}) => {
    const userId = S.user?.id;
    if (!userId || !S.online || !started || document.visibilityState === 'hidden') return { skipped:true };
    if (cloudRefresh) return cloudRefresh;
    cloudRefresh = (async () => {
      try {
        // Save local edits first; only a clean editor accepts a newer remote project.
        if (A.E?.doc && (A.E.dirty || A.E.saving)) {
          await A.saveNow?.();
          if (A.E.dirty) throw new Error('Le projet ouvert n’a pas pu être enregistré.');
        }
        const mediaBefore = collectionStamp(S.media);
        const before = [collectionStamp(S.spaces),collectionStamp(S.projects),mediaBefore].join('||');
        const sent = await Store.flush();
        if (S.user?.id !== userId) throw new Error('Le compte a changé pendant la synchronisation.');
        const data = await Store.pullRemote();
        if (S.user?.id !== userId) throw new Error('Le compte a changé pendant la synchronisation.');
        S.spaces = data.spaces; S.projects = data.projects; S.media = data.media;
        if (!S.spaces.find(s => s.id === 'default')) S.spaces.unshift(A.clone(A.DEFSPACE));
        if (!S.spaces.find(s => s.id === S.space)) S.space = 'default';
        const mediaChanged = mediaBefore !== collectionStamp(S.media);
        const after = [collectionStamp(S.spaces),collectionStamp(S.projects),collectionStamp(S.media)].join('||');
        if (mediaChanged && A.E?.doc) { A.draw?.(); A.renderSlides?.() }
        let applied = false;
        const openId = A.E?.doc?.id;
        if (openId && !A.E.dirty && !A.E.saving) {
          const latest = S.projects.find(p => p.id === openId && !p.del);
          if (latest && projectContentStamp(latest) !== projectContentStamp(A.E.doc)) applied = !!A.applyRemoteProject?.(latest);
        }
        if (!A.E?.doc && before !== after && !$('#home').hidden) A.renderHome();
        const left = await Store.pending(userId);
        A.emit('sync', { left, failed:!!sent?.failed, userId, remoteChanged:before !== after });
        if (!quiet && (sent?.failed || left)) A.toast('Synchronisation incomplète : ' + left + ' élément(s) en attente.', 4500);
        else if (!quiet) A.toast(applied || before !== after ? 'Atelier est à jour sur tes appareils.' : 'Synchronisation terminée.', 2400);
        return { left, failed:!!sent?.failed, changed:before !== after, applied };
      } catch (e) {
        console.warn('Synchronisation multi-appareils', e);
        if (!quiet) A.toast('Synchronisation impossible : ' + (e.message || 'vérifie ta connexion.'), 5000);
        return { failed:true, error:e };
      }
    })();
    try { return await cloudRefresh }
    finally { cloudRefresh = null }
  };
  A.syncNow = () => A.refreshCloud({ quiet:false });
  A.signOut = async () => {
    const userId = S.user?.id;
    if (!userId) { A.showAuth('login'); return }
    // Enregistrer le document ouvert avant de vider la session locale.
    if (A.E?.doc) {
      await A.saveNow?.();
      if (A.E?.dirty) throw new Error('Le projet n’a pas pu être enregistré. Reste connecté et vérifie ta connexion.');
    }
    if (S.online) {
      const sent = await Store.flush();
      if (sent?.failed) console.warn('Certaines données attendent encore la synchronisation.');
    }
    const left = await Store.pending(userId);
    if (left && !await A.ask(
      'Se déconnecter maintenant ?',
      `${left} modification(s) ne sont pas encore dans le cloud. Elles resteront conservées sur cet appareil, mais ne seront pas visibles sur les autres appareils tant que tu ne te reconnecteras pas ici avec ce compte et que la synchronisation ne sera pas terminée.`,
      'Se déconnecter', 1
    )) return;
    const { error } = await A.sb.auth.signOut({ scope: 'local' });
    if (error) throw error;
    location.hash = '';
  };

  let firstRoute = true;
  function route() {
    if (!S.user) return;
    A.closePop(); if (!$('#modal').hidden) A.closeModal();
    const h = location.hash.slice(1), anim = firstRoute; firstRoute = false;
    A.go(() => {
      if (h.startsWith('p-')) { if (A.E.doc?.id !== h.slice(2)) A.openProject(h.slice(2)) }
      else { if (A.E.doc) A.closeEditor(); else { $('#ed').hidden = true; $('#home').hidden = false; A.renderHome(true) } }
    });
    if (anim && !h) { }
  }
  addEventListener('hashchange', route);

  A.on('sync', ({ left, failed }) => {
    if (failed && left) console.info('Envoi en attente :', left);
  });

  A.sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') { A.showAuth('reset'); return }
    if (ev === 'SIGNED_IN' && (!started || S.user?.id !== session?.user?.id)) setTimeout(() => A.start().catch(e => A.showAuth('login', e.message || 'Connexion impossible.', true)), 0);
    if (ev === 'SIGNED_OUT') {
      started = false; stopRealtime(); clearAccountData();
      A.showAuth('login', 'Tu es déconnecté.');
    }
  });

  // Synchronisation croisée au retour sur l'app puis périodiquement tant qu'elle est visible.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') A.refreshCloud?.({ quiet:true });
  });
  addEventListener('focus', () => A.refreshCloud?.({ quiet:true }));
  addEventListener('online', () => A.refreshCloud?.({ quiet:true }));
  setInterval(() => {
    if (document.visibilityState === 'visible' && S.user) A.refreshCloud?.({ quiet:true });
  }, 8000);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache:'none' }).then(reg => reg.update().catch(() => {})).catch(e => console.warn('sw', e));
  }
  A.start().catch(e => { console.error(e); A.showAuth('login', 'Impossible de démarrer : ' + (e.message || e), true) });
})(window.A);
