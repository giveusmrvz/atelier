/* Atelier — socle : utilitaires, état, stockage local-first + synchronisation Supabase */
window.A = window.A || {};
(function (A) {
  'use strict';

  /* ---------- configuration ---------- */
  A.cfg = {
    url: 'https://otqvlwiheyngqirepkfx.supabase.co',
    key: 'sb_publishable_c2TxVnTEV0iDyLg0MyXJ3A_TgFxd_5R',
    bucket: 'media',
    version: '2.5.0'
  };

  /* ---------- utilitaires ---------- */
  A.$ = s => document.querySelector(s);
  A.$$ = s => [...document.querySelectorAll(s)];
  A.uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
  A.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  A.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  A.clone = o => JSON.parse(JSON.stringify(o));
  A.LS = {
    get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set(k, v) { try { localStorage.setItem(k, v) } catch (e) { } }
  };
  A.DEV = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone/iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.platform) ? 'Mac' : /Win/.test(navigator.platform) ? 'Windows' : 'Navigateur';
  A.isMobile = () => innerWidth <= 760;
  const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
  A.ago = t => {
    const s = (t - Date.now()) / 1000, a = Math.abs(s);
    if (a < 60) return 'à l’instant';
    if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    if (a < 86400 * 30) return rtf.format(Math.round(s / 86400), 'day');
    return new Date(t).toLocaleDateString('fr-FR');
  };
  A.slug = s => (String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'carrousel').slice(0, 60);
  let toastT;
  A.toast = (m, ms = 2800) => {
    const t = A.$('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT);
    if (ms) toastT = setTimeout(() => t.hidden = true, ms);
  };

  /* ---------- constantes de création ---------- */
  A.FORMATS = { '4:5': [1080, 1350], '3:4': [1080, 1440], '1:1': [1080, 1080], '9:16': [1080, 1920] };
  A.FONTLIST = [
    ['Geist', 'Classiques', [400, 500, 600, 700, 800]],
    ['Inter Tight', 'Classiques', [300, 400, 500, 600, 700, 800, 900]], ['Archivo', 'Classiques', [400, 500, 600, 700, 800, 900]], ['Bricolage Grotesque', 'Classiques', [400, 500, 600, 700, 800]], ['Jost', 'Classiques', [300, 400, 500, 600, 700]], ['EB Garamond', 'Élégantes', [400, 500, 600, 700], 1], ['Geist Mono', 'Machine', [400, 500, 700]], ['Inter', 'Classiques', [400, 500, 600, 700, 800]], ['DM Sans', 'Classiques', [400, 500, 700]], ['Manrope', 'Classiques', [400, 600, 800]], ['Outfit', 'Classiques', [300, 500, 700]], ['Plus Jakarta Sans', 'Classiques', [400, 600, 800]],
    ['Gloock', 'Élégantes', [400]], ['Instrument Serif', 'Élégantes', [400], 1], ['Fraunces', 'Élégantes', [400, 600, 800]], ['Playfair Display', 'Élégantes', [400, 700, 900]], ['Cormorant Garamond', 'Élégantes', [400, 600, 700]], ['Bodoni Moda', 'Élégantes', [400, 600, 800]], ['DM Serif Display', 'Élégantes', [400]], ['Young Serif', 'Élégantes', [400]], ['Libre Caslon Display', 'Élégantes', [400]],
    ['Anton', 'Affiches', [400]], ['Bebas Neue', 'Affiches', [400]], ['Archivo Black', 'Affiches', [400]], ['Big Shoulders Display', 'Affiches', [700, 900]], ['Oswald', 'Affiches', [400, 600, 700]], ['Unbounded', 'Affiches', [400, 700, 900]], ['Syne', 'Affiches', [500, 700, 800]], ['Dela Gothic One', 'Affiches', [400]], ['Space Grotesk', 'Affiches', [400, 500, 700]],
    ['Monoton', 'Fantaisie', [400]], ['Bungee', 'Fantaisie', [400]], ['Bungee Shade', 'Fantaisie', [400]], ['Shrikhand', 'Fantaisie', [400]], ['Rubik Mono One', 'Fantaisie', [400]], ['Righteous', 'Fantaisie', [400]], ['Abril Fatface', 'Fantaisie', [400]], ['Rampart One', 'Fantaisie', [400]], ['Climate Crisis', 'Fantaisie', [400]],
    ['Caveat', 'Manuscrites', [400, 700]], ['Pacifico', 'Manuscrites', [400]], ['Permanent Marker', 'Manuscrites', [400]], ['Homemade Apple', 'Manuscrites', [400]], ['Dancing Script', 'Manuscrites', [400, 700]], ['Satisfy', 'Manuscrites', [400]], ['Gloria Hallelujah', 'Manuscrites', [400]], ['Reenie Beanie', 'Manuscrites', [400]], ['Nothing You Could Do', 'Manuscrites', [400]],
    ['Space Mono', 'Machine', [400, 700]], ['DM Mono', 'Machine', [400, 500]], ['Courier Prime', 'Machine', [400, 700]], ['Special Elite', 'Machine', [400]]
  ];
  A.FONTS = A.FONTLIST.map(f => f[0]);
  /* associations de polices : [nom, titre, graisse, italique, texte, graisse, majuscules du titre] */
  A.PAIRS = [
    ['Éditorial', 'Instrument Serif', 400, 0, 'Inter Tight', 400], ['Galerie', 'EB Garamond', 400, 1, 'Archivo', 500], ['Affiche', 'Archivo Black', 400, 0, 'Space Mono', 400, 1],
    ['Pop 70s', 'Fraunces', 800, 0, 'Bricolage Grotesque', 500], ['Suisse', 'Inter Tight', 800, 0, 'Inter Tight', 300], ['Rétro-futur', 'Unbounded', 700, 0, 'Geist Mono', 400],
    ['Douceur', 'Cormorant Garamond', 600, 1, 'Jost', 400], ['Fait main', 'Gloock', 400, 0, 'Caveat', 500]
  ];
  A.FONTCATS = ['Classiques', 'Élégantes', 'Affiches', 'Fantaisie', 'Manuscrites', 'Machine'];
  A.fontInfo = n => A.FONTLIST.find(f => f[0] === n) || ['Geist', 'Classiques', [400, 500, 600, 700, 800]];
  const loadedCss = new Set(['Geist', 'Gloock', 'Geist Mono']);
  A.loadFont = n => {
    if (loadedCss.has(n)) return; loadedCss.add(n);
    const f = A.fontInfo(n), fam = n.replace(/ /g, '+');
    const spec = f[3] ? `${fam}:ital@0;1` : f[2].length > 1 ? `${fam}:wght@${f[2].join(';')}` : fam;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${spec}&display=swap`;
    l.onload = () => A.emit && A.emit('fontcss', n); document.head.appendChild(l);
  };
  A.WEIGHTS = [[300, 'Léger'], [400, 'Normal'], [500, 'Medium'], [600, 'Semi-gras'], [700, 'Gras'], [800, 'Extra-gras'], [900, 'Noir']];
  A.BASECOLS = ['#0F0E0C', '#F3EEE6', '#FFFFFF', '#A68BFF', '#E8344E', '#D4F23C', '#FFB37A', '#6FA8FF'];
  A.DEFSPACE = { id: 'default', name: 'Perso', color: '#A68BFF', pal: ['#0F0E0C', '#F3EEE6', '#A68BFF'], styles: [] };

  /* ---------- état global ---------- */
  A.S = {
    user: null, spaces: [], projects: [], media: [],
    space: A.LS.get('atelier.space') || 'default',
    tab: 'all', q: '', fmt: '4:5', n: 4, tpl: 'pano', online: navigator.onLine
  };
  A.space = () => A.S.spaces.find(s => s.id === A.S.space) || A.S.spaces[0] || A.DEFSPACE;
  A.mediaById = id => A.S.media.find(m => m.id === id);

  /* ---------- Supabase ---------- */
  A.sb = window.supabase.createClient(A.cfg.url, A.cfg.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'atelier-auth' }
  });
  if (window.__ATELIER_MOCK__) A.sb = window.__ATELIER_MOCK__(A); // tests automatisés uniquement

  /* ---------- base locale (IndexedDB) ---------- */
  const IDB = {
    db: null,
    async open() {
      if (this.db) return this.db;
      this.db = await new Promise((res, rej) => {
        const r = indexedDB.open('atelier-v2', 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore('items', { keyPath: 'k' });
          d.createObjectStore('queue', { keyPath: 'k' });
          d.createObjectStore('blobs', { keyPath: 'path' });
        };
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
      return this.db;
    },
    async tx(store, mode, fn) {
      const d = await this.open();
      return new Promise((res, rej) => {
        const t = d.transaction(store, mode), r = fn(t.objectStore(store));
        t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
      });
    },
    all(store) { return this.tx(store, 'readonly', s => s.getAll()).then(a => a || []) },
    get(store, k) { return this.tx(store, 'readonly', s => s.get(k)) },
    put(store, v) { return this.tx(store, 'readwrite', s => s.put(v)) },
    del(store, k) { return this.tx(store, 'readwrite', s => s.delete(k)) }
  };
  A.IDB = IDB;

  /* ---------- magasin : local d'abord, puis synchronisation ---------- */
  const key = (kind, id, userId = A.S.user?.id) => {
    if (!userId) throw new Error('Une session est nécessaire pour enregistrer ces données.');
    return userId + '|' + kind + '|' + id;
  };
  const Store = {
    flushing: false, flushingUser: null, inFlight: null, timer: 0,
    async loadLocal(userId = A.S.user?.id) {
      const by = { spaces: [], projects: [], media: [] };
      if (!userId) return by;
      const uidp = userId + '|';
      const rows = (await IDB.all('items')).filter(r => r.k.startsWith(uidp) && r.kind !== 'versions');
      rows.forEach(r => by[r.kind] && by[r.kind].push(r.data));
      return by;
    },
    async pullRemote() {
      const userId = A.S.user?.id;
      if (!userId) throw new Error('Connecte-toi pour charger tes projets.');
      // Supabase peut limiter les réponses à 1 000 lignes : charger toutes les pages
      // avant de considérer qu'un élément local a réellement été supprimé du cloud.
      const data = [], pageSize = 500;
      for (let from = 0; ; from += pageSize) {
        const { data: page, error } = await A.sb.from('items')
          .select('kind,id,data,updated_at')
          .eq('user_id', userId).neq('kind', 'versions')
          .order('kind', { ascending:true }).order('id', { ascending:true })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        if (A.S.user?.id !== userId) throw new Error('Le compte a changé pendant le chargement.');
        const rows = page || [];
        data.push(...rows);
        if (rows.length < pageSize) break;
      }
      const itemPrefix = userId + '|', blobPrefix = 'blob|' + userId + '/';
      const queued = new Set((await IDB.all('queue')).filter(q => q.k.startsWith(itemPrefix) || q.k.startsWith(blobPrefix)).map(q => q.k));
      const seen = new Set();
      for (const r of data) {
        if (A.S.user?.id !== userId) throw new Error('Le compte a changé pendant le chargement.');
        const k = key(r.kind, r.id, userId); seen.add(k);
        if (queued.has(k) || await IDB.get('queue', k)) continue; // une modification locale, même arrivée pendant le pull, gagne
        // Queues protect local edits. When there is no queued local write,
        // the cloud copy is authoritative; client clocks are not comparable.
        await IDB.put('items', { k, kind: r.kind, data: r.data });
      }
      // éléments supprimés sur un autre appareil, après récupération complète de toutes les pages
      for (const r of await IDB.all('items')) {
        if (A.S.user?.id !== userId) throw new Error('Le compte a changé pendant le chargement.');
        if (r.k.startsWith(itemPrefix) && r.kind !== 'versions' && !seen.has(r.k) && !queued.has(r.k) && !await IDB.get('queue', r.k)) await IDB.del('items', r.k);
      }
      if (A.S.user?.id !== userId) throw new Error('Le compte a changé pendant le chargement.');
      return this.loadLocal(userId);
    },
    async put(kind, obj) {
      const userId = A.S.user?.id; if (!userId) throw new Error('Une session est nécessaire pour enregistrer ces données.');
      const data = A.clone(obj); if (!data.up) data.up = Date.now();
      const k = key(kind, data.id, userId);
      const t = Date.now();
      // Queue first: a simultaneous cloud pull must see the pending write before it can replace local data.
      await IDB.put('queue', { k, op: 'put', kind, id: data.id, data, t });
      await IDB.put('items', { k, kind, data });
      this.kick();
    },
    async del(kind, id) {
      const userId = A.S.user?.id; if (!userId) throw new Error('Une session est nécessaire pour supprimer ces données.');
      const k = key(kind, id, userId);
      const t = Date.now();
      await IDB.put('queue', { k, op: 'del', kind, id, t });
      await IDB.del('items', k);
      this.kick();
    },
    async listVersions(pid) {
      const userId = A.S.user?.id; if (!userId) return [];
      const uidp = userId + '|versions|';
      const loc = (await IDB.all('items')).filter(r => r.k.startsWith(uidp) && r.data.pid === pid).map(r => r.data);
      if (!A.S.online) return loc;
      try {
        const { data, error } = await A.sb.from('items').select('data').eq('user_id', userId).eq('kind', 'versions').eq('pid', pid);
        if (error) throw error;
        if (A.S.user?.id !== userId) return loc;
        const m = new Map(loc.map(v => [v.id, v]));
        data.forEach(r => m.set(r.data.id, r.data));
        return [...m.values()];
      } catch (e) { return loc }
    },
    /* fichiers des médias */
    path(mid) { return A.S.user.id + '/' + mid },
    async putBlob(mid, file) {
      const path = this.path(mid);
      await IDB.put('blobs', { path, blob: file, type: file.type || 'image/jpeg' });
      await IDB.put('queue', { k: 'blob|' + path, op: 'blob', path, t: Date.now() });
      this.kick();
      return path;
    },
    async getBlob(path) {
      const loc = await IDB.get('blobs', path);
      if (loc) return loc.blob;
      const { data, error } = await A.sb.storage.from(A.cfg.bucket).download(path);
      if (error) throw error;
      IDB.put('blobs', { path, blob: data, type: data.type }).catch(() => { });
      return data;
    },
    async delBlob(path) {
      await IDB.del('blobs', path).catch(() => { });
      await IDB.put('queue', { k: 'blob|' + path, op: 'blobdel', path, t: Date.now() });
      this.kick();
    },
    kick() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 400) },
    async pending(userId = A.S.user?.id) {
      if (!userId) return 0;
      const itemPrefix = userId + '|', blobPrefix = 'blob|' + userId + '/';
      return (await IDB.all('queue')).filter(q => q.k.startsWith(itemPrefix) || q.k.startsWith(blobPrefix)).length;
    },
    async flush() {
      const userId = A.S.user?.id;
      if (!userId) return { left: 0, failed: false, userId: null };
      if (this.flushing) {
        if (this.flushingUser === userId && this.inFlight) {
          const prior = await this.inFlight;
          const left = await this.pending(userId);
          if (left && !prior?.failed && A.S.user?.id === userId) this.kick();
          return { ...(prior || {}), left, userId };
        }
        return { left: await this.pending(userId), failed: true, userId };
      }
      this.flushing = true; this.flushingUser = userId;
      this.inFlight = (async () => {
        let failed = false, failure = null;
        const itemPrefix = userId + '|', blobPrefix = 'blob|' + userId + '/';
        try {
          const ops = (await IDB.all('queue'))
            .filter(q => q.k.startsWith(itemPrefix) || q.k.startsWith(blobPrefix))
            .sort((a, b) => (a.op === 'blob' ? -1 : 0) - (b.op === 'blob' ? -1 : 0) || a.t - b.t);
          for (const q of ops) {
            if (A.S.user?.id !== userId) break;
            try {
              if (q.op === 'put') {
                const { error } = await A.sb.from('items').upsert({ user_id: userId, kind: q.kind, id: q.id, pid: q.data.pid || null, data: q.data, updated_at: new Date().toISOString() }, { onConflict: 'user_id,kind,id' });
                if (error) throw error;
              } else if (q.op === 'del') {
                const { error } = await A.sb.from('items').delete().eq('user_id', userId).eq('kind', q.kind).eq('id', q.id);
                if (error) throw error;
              } else if (q.op === 'blob') {
                const b = await IDB.get('blobs', q.path);
                // Un fichier vide ne peut jamais être envoyé : on le signale sans bloquer le reste de la file
                if (!b || !b.blob || !b.blob.size) console.warn('sync: média vide ou absent ignoré', q.path);
                else {
                  const { error } = await A.sb.storage.from(A.cfg.bucket).upload(q.path, b.blob, { upsert: true, contentType: b.type || 'image/jpeg' });
                  if (error) throw error;
                }
              } else if (q.op === 'blobdel') {
                const { error } = await A.sb.storage.from(A.cfg.bucket).remove([q.path]);
                if (error) throw error;
              }
              if (A.S.user?.id !== userId) break;
              const cur = await IDB.get('queue', q.k);
              if (cur && cur.t === q.t) await IDB.del('queue', q.k);
            } catch (e) {
              failed = true;
              failure = { op:q.op, kind:q.kind || null, code:e?.code || null, message:e?.message || String(e), details:e?.details || null, hint:e?.hint || null };
              console.warn('sync: première opération bloquée', failure, e);
              break;
            }
          }
        } catch (e) {
          failed = true;
          failure = { op:'queue', code:e?.code || null, message:e?.message || String(e), details:e?.details || null, hint:e?.hint || null };
          console.warn('sync queue', failure, e);
        }
        const left = await this.pending(userId);
        A.emit('sync', { left, failed, userId, error:failure });
        if (left && !failed && A.S.user?.id === userId) this.kick();
        if (left && failed && A.S.user?.id === userId) { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 15000) }
        return { left, failed, userId, error:failure };
      })();
      try { return await this.inFlight }
      finally { this.flushing = false; this.flushingUser = null; this.inFlight = null }
    }
  };
  A.Store = Store;
  addEventListener('online', () => { A.S.online = true; Store.flush(); A.emit('net') });
  addEventListener('offline', () => { A.S.online = false; A.emit('net') });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') Store.flush() });

  /* ---------- petits événements internes ---------- */
  const L = {};
  A.on = (n, f) => (L[n] = L[n] || []).push(f);
  A.emit = (n, d) => (L[n] || []).forEach(f => { try { f(d) } catch (e) { console.error(e) } });

  /* ---------- images ---------- */
  A.decode = async blob => {
    try { return await createImageBitmap(blob) }
    catch (e) {
      return await new Promise((res, rej) => {
        const u = URL.createObjectURL(blob), i = new Image();
        i.onload = () => res(i); i.onerror = () => rej(new Error('decode')); i.src = u;
      });
    }
  };
  A.scaleTo = (src, max) => {
    const w = src.width, h = src.height, s = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
    if (src.close) src.close();
    return c;
  };
  const IMG = new Map();
  A.IMG = IMG;
  A.prevImg = mid => {
    let e = IMG.get(mid);
    if (e?.img) return e.img;
    if (e?.loading) return null;
    // Do not permanently cache a missing metadata record: another device may
    // still be syncing the media row before the project row becomes visible.
    const m = A.mediaById(mid);
    if (!m) return null;
    if (e?.retryAt && e.retryAt > Date.now()) return null;
    e = { loading:true, retryAt:0 }; IMG.set(mid, e);
    Store.getBlob(m.path).then(A.decode).then(b => {
      e.img = A.scaleTo(b, 2048); e.loading = false; e.err = 0;
      A.emit('img', mid);
    }).catch(() => {
      e.err = 1; e.loading = false; e.retryAt = Date.now() + 5000;
    });
    return null;
  };
})(window.A);
