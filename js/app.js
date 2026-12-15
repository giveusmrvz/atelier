/* Atelier — démarrage, session, chargement des données, navigation */
(function (A) {
  'use strict';
  const { $, S, Store } = A;
  let started = false;

  async function loadData() {
    const merge = by => {
      S.spaces = by.spaces; S.projects = by.projects; S.media = by.media;
      if (!S.spaces.find(s => s.id === 'default')) S.spaces.unshift(A.clone(A.DEFSPACE));
      if (!S.spaces.find(s => s.id === S.space)) S.space = 'default';
    };
    merge(await Store.loadLocal());
    if (S.online) {
      try { merge(await Store.pullRemote()) }
      catch (e) { console.warn(e); A.toast('Synchronisation impossible pour le moment : tu travailles sur la copie de cet appareil.', 4000) }
    }
  }

  A.start = async () => {
    const { data: { session } } = await A.sb.auth.getSession();
    if (!session) { A.showAuth('login'); return }
    if (started && S.user?.id === session.user.id) return;
    started = true; S.user = session.user;
    $('#auth').hidden = true;
    await loadData();
    $('#boot')?.remove();
    route();
    Store.flush();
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
    if (ev === 'SIGNED_IN' && !started) setTimeout(A.start, 0);
    if (ev === 'SIGNED_OUT') { started = false; S.user = null }
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
  }

  A.start().catch(e => { console.error(e); A.showAuth('login', 'Impossible de démarrer : ' + (e.message || e), true) });
})(window.A);
