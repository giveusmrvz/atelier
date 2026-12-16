/* Atelier — démarrage, session, chargement des données, navigation */
(function (A) {
  'use strict';
  const { $, S, Store } = A;
  let started = false, starting = null;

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
      if (sync?.failed) A.toast(`Synchronisation impossible : ${sync.left} élément(s) restent enregistrés sur cet appareil.`, 5000);
      else if (sync?.left) A.toast(`${sync.left} élément(s) en attente de synchronisation.`, 4000);
    })();
    try { return await starting }
    finally { starting = null }
  };

  A.syncNow = async () => {
    const userId = S.user?.id;
    if (!userId) throw new Error('Connecte-toi pour synchroniser tes projets.');
    if (!S.online) throw new Error('Connecte-toi à Internet pour synchroniser.');
    // Inclure les modifications encore ouvertes dans l'éditeur avant l'envoi.
    if (A.E?.doc) {
      await A.saveNow?.();
      if (A.E?.dirty) throw new Error('Le projet ouvert n’a pas pu être enregistré. Réessaie avant de synchroniser.');
    }
    const sent = await Store.flush();
    if (S.user?.id !== userId) throw new Error('Le compte a changé pendant la synchronisation.');
    const data = await Store.pullRemote();
    if (S.user?.id !== userId) throw new Error('Le compte a changé pendant la synchronisation.');
    S.spaces = data.spaces; S.projects = data.projects; S.media = data.media;
    if (!S.spaces.find(s => s.id === 'default')) S.spaces.unshift(A.clone(A.DEFSPACE));
    if (!S.spaces.find(s => s.id === S.space)) S.space = 'default';
    A.renderHome();
    const left = await Store.pending(userId);
    return { left, failed: !!sent?.failed };
  };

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
      started = false; clearAccountData();
      A.showAuth('login', 'Tu es déconnecté.');
    }
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
  }

  A.start().catch(e => { console.error(e); A.showAuth('login', 'Impossible de démarrer : ' + (e.message || e), true) });
})(window.A);
