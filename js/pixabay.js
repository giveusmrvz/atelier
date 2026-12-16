/* Atelier - recherche d'images Pixabay */
(function (A) {
  'use strict';
  const cachePrefix = 'atelier.pixabay.cache.';
  const cacheTTL = 24 * 60 * 60 * 1000;
  const esc = A.esc;

  function readCache(key) {
    try {
      const value = JSON.parse(localStorage.getItem(cachePrefix + key) || 'null');
      if (value && Date.now() - value.at < cacheTTL) return value.data;
    } catch (e) {}
    return null;
  }
  function writeCache(key, data) {
    try { localStorage.setItem(cachePrefix + key, JSON.stringify({ at: Date.now(), data })); } catch (e) {}
  }

  A.openPixabay = onImported => {
    let q = '', type = 'all', orientation = 'all', page = 1, hits = [], selected = new Set(), busy = false, total = 0;
    const render = (state = '') => {
      const columns = window.innerWidth <= 600 ? 2 : window.innerWidth <= 900 ? 3 : 4;
      const gap = columns === 2 ? 9 : columns === 3 ? 10 : 14;
      const cardWidth = `calc((100% - ${gap * (columns - 1)}px) / ${columns})`;
      const gridStyle = `display:flex;flex-direction:column;align-items:stretch;gap:${gap}px;flex:1 1 auto;width:100%;min-width:0;min-height:0;overflow-y:auto;overflow-x:hidden;`;
      const rowStyle = `display:flex;align-items:stretch;gap:${gap}px;width:100%;flex:0 0 auto;`;
      const cards = hits.map(hit => {
        const chosen = selected.has(hit.id);
        const title = String(hit.tags || 'Image').split(',').slice(0, 2).join(', ');
        return `<div class="px-card ${chosen ? 'selected' : ''}" data-card="${hit.id}" style="flex:0 0 ${cardWidth};width:${cardWidth};min-width:0;display:flex;flex-direction:column;position:relative;overflow:hidden">
          <button type="button" data-px="${hit.id}" aria-pressed="${chosen ? 'true' : 'false'}" style="touch-action:manipulation;-webkit-tap-highlight-color:transparent;display:flex;flex-direction:column;align-items:stretch;flex:1 1 auto;width:100%;min-width:0;height:auto;min-height:0;padding:0;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer">
            <img src="${esc(hit.webformatURL || hit.largeImageURL || hit.previewURL)}" alt="${esc(title)}" loading="lazy" style="display:block;width:100%;height:auto;aspect-ratio:3/2;object-fit:cover">
            ${chosen ? '<span class="px-check">✓</span>' : ''}
            <span class="px-meta"><b>${esc(title)}</b>Par ${esc(hit.user || 'Pixabay')}</span>
          </button>
          <a href="${esc(hit.pageURL)}" target="_blank" rel="noopener noreferrer" class="px-meta" style="display:block;text-decoration:underline">Voir sur Pixabay</a>
        </div>`;
      });
      const rows = [];
      for (let i = 0; i < cards.length; i += columns) {
        rows.push(`<div class="px-row" style="${rowStyle}">${cards.slice(i, i + columns).join('')}</div>`);
      }
      const gridContent = state
        ? `<div class="px-state" style="width:100%;padding:36px 16px;text-align:center">${esc(state)}</div>`
        : rows.join('') || '<div class="px-state" style="width:100%;padding:36px 16px;text-align:center">Saisis un mot-clé pour commencer.</div>';
      const el = A.modal(`<div class="mhead"><h2>Explorer Pixabay</h2><button class="btn icon ghost" id="pxClose" aria-label="Fermer">×</button></div>
        <form class="px-tools" id="pxForm">
          <input id="pxQuery" type="search" maxlength="100" list="pxSuggestions" placeholder="Rechercher une image…" value="${esc(q)}" aria-label="Mots-clés" autocomplete="off">
          <datalist id="pxSuggestions"><option value="portrait editorial"></option><option value="architecture minimaliste"></option><option value="paysage naturel"></option><option value="street photography"></option><option value="interior design"></option><option value="texture papier"></option><option value="abstract background"></option><option value="fashion editorial"></option><option value="food photography"></option><option value="fleurs en gros plan"></option><option value="urban architecture"></option><option value="minimal product photography"></option><option value="sunset landscape"></option><option value="black and white portrait"></option><option value="vintage film photography"></option><option value="typography poster"></option></datalist>
          <select id="pxType" aria-label="Type d’image">
            <option value="all" ${type === 'all' ? 'selected' : ''}>Tous les types</option>
            <option value="photo" ${type === 'photo' ? 'selected' : ''}>Photos</option>
            <option value="illustration" ${type === 'illustration' ? 'selected' : ''}>Illustrations</option>
            <option value="vector" ${type === 'vector' ? 'selected' : ''}>Vecteurs</option>
          </select>
          <select id="pxOrientation" aria-label="Orientation">
            <option value="all" ${orientation === 'all' ? 'selected' : ''}>Toutes orientations</option>
            <option value="horizontal" ${orientation === 'horizontal' ? 'selected' : ''}>Horizontale</option>
            <option value="vertical" ${orientation === 'vertical' ? 'selected' : ''}>Verticale</option>
          </select>
          <button class="btn primary" type="submit" ${busy ? 'disabled' : ''}>Rechercher</button>
        </form>
        <div class="px-credit">Images fournies par <b>Pixabay</b>. Sélectionne les visuels à importer dans ta bibliothèque.</div>
        <div class="px-grid" id="pxGrid" style="${gridStyle}">${gridContent}</div>
        <div class="row" style="justify-content:space-between;align-items:center">
          <span class="muted" id="pxCount">${hits.length ? hits.length + ' résultats' : ''}</span>
          <div style="display:flex;gap:8px">
            <button class="btn" id="pxMore" ${hits.length && hits.length < total && !busy ? '' : 'hidden'}>Voir plus</button>
            <button class="btn primary" id="pxImport" ${selected.size ? '' : 'disabled'}>Importer ${selected.size ? selected.size : ''}</button>
          </div>
        </div>`, 'wide tall pixabay-sheet');
      el.querySelector('#pxClose').onclick = A.closeModal;
      el.querySelector('#pxForm').onsubmit = e => { e.preventDefault(); q = el.querySelector('#pxQuery').value.trim(); type = el.querySelector('#pxType').value; orientation = el.querySelector('#pxOrientation').value; page = 1; selected.clear(); search(true); };

      const grid = el.querySelector('#pxGrid');
      let lastPointerSelection = null;
      const toggleSelection = b => {
        const id = Number(b.dataset.px);
        if (!Number.isFinite(id)) return;
        if (selected.has(id)) selected.delete(id);
        else if (selected.size < 8) selected.add(id);
        else { A.toast('Tu peux importer jusqu’à 8 images à la fois.'); return; }
        const chosen = selected.has(id);
        const card = b.closest('.px-card');
        card?.classList.toggle('selected', chosen);
        b.setAttribute('aria-pressed', chosen ? 'true' : 'false');
        const check = card?.querySelector('.px-check');
        if (chosen && !check) {
          const mark = document.createElement('span');
          mark.className = 'px-check';
          mark.textContent = '✓';
          b.appendChild(mark);
        } else if (!chosen && check) {
          check.remove();
        }
        const importButton = el.querySelector('#pxImport');
        importButton.disabled = selected.size === 0;
        importButton.textContent = 'Importer' + (selected.size ? ' ' + selected.size : '');
      };
      grid.addEventListener('pointerup', e => {
        const b = e.target.closest('button[data-px]');
        if (!b || !grid.contains(b) || e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;
        lastPointerSelection = { id: b.dataset.px, at: Date.now() };
        e.preventDefault();
        toggleSelection(b);
      });
      grid.addEventListener('click', e => {
        const b = e.target.closest('button[data-px]');
        if (!b || !grid.contains(b)) return;
        if (lastPointerSelection && lastPointerSelection.id === b.dataset.px && Date.now() - lastPointerSelection.at < 900) {
          e.preventDefault();
          lastPointerSelection = null;
          return;
        }
        toggleSelection(b);
      });
      el.querySelector('#pxMore').onclick = () => { page++; search(false); };
      el.querySelector('#pxImport').onclick = importSelected;
      const count = el.querySelector('#pxCount');
      if (count && total) count.textContent = `${hits.length} sur ${total} images`;
    };

    async function search(reset) {
      if (!q || busy) return;
      busy = true;
      if (reset) { hits = []; total = 0; render('Recherche en cours…'); }
      else render('Chargement…');
      const key = encodeURIComponent([q.toLowerCase(), type, orientation, page].join('|'));
      let data = readCache(key);
      if (!data) {
        try {
          const { data: result, error } = await A.sb.functions.invoke('pixabay-search', {
            body: { q, image_type: type, orientation, page },
          });
          if (error) throw error;
          if (!result || result.error) throw new Error(result?.error || 'Réponse invalide du serveur.');
          data = result; writeCache(key, data);
        } catch (e) {
          busy = false;
          render(e.message || 'Impossible de contacter Pixabay. Vérifie que la fonction Supabase est déployée.');
          return;
        }
      }
      hits = reset ? (data.hits || []) : hits.concat(data.hits || []);
      total = Number(data.totalHits || 0);
      busy = false;
      render();
    }

    async function importSelected() {
      if (busy || !selected.size) return;
      busy = true;
      const el = A.modal('<div class="mhead"><h2>Import des images</h2></div><p class="muted">Téléchargement des images sélectionnées…</p><div class="prog"><i></i></div>', 'wide');
      const ids = [...selected];
      const files = [];
      for (let i = 0; i < ids.length; i++) {
        const hit = hits.find(item => item.id === ids[i]);
        if (!hit) continue;
        try {
          const response = await fetch(hit.largeImageURL || hit.webformatURL);
          if (!response.ok) throw new Error('Téléchargement impossible');
          const blob = await response.blob();
          files.push(new File([blob], `pixabay-${hit.id}.jpg`, { type: blob.type || 'image/jpeg' }));
        } catch (e) {
          console.warn('Pixabay image download failed', hit.id, e);
        }
      }
      if (!files.length) {
        busy = false;
        A.closeModal();
        A.toast('Aucune image n’a pu être téléchargée.');
        return;
      }
      const importedIds = await A.importFiles(files);
      busy = false;
      A.closeModal();
      if (importedIds.length) A.toast(`${importedIds.length} image${importedIds.length > 1 ? 's' : ''} importée${importedIds.length > 1 ? 's' : ''}.`);
      onImported?.(importedIds);
    }

    render();
  };
})(window.A);
