// Save / unsave the reel on screen. Instagram's web viewer has no save button on reels (it is in the post page and in the feed
// only), so the reel controls draw one (reel_controls.js) and this does the saving the way the site itself does it: the same
// GraphQL mutations (usePolarisSaveMediaSaveMutation / usePolarisSaveMediaUnsaveMutation) sent with the page's own tokens.
// Nothing is fixed to a version of the site: the id of each operation is read from the page's own module of it, and the tokens
// from its data modules. If any of that is missing (the site changed), window.__igSave.available() is false and no button is drawn.
// Tapping the button on a reel that is not saved opens a small window next to it that lists the user's collections (what the desktop site shows above its own save
// button when the pointer rests on it, but touch has no hover): a tap saves the reel into a collection or takes it out. It uses the
// desktop site's own operations (PolarisSavedCollectionPickerQuery, PolarisClipsViewerContainerSeedMediaQuery for the collections
// the reel is already in, PolarisAPIEditCollectionAdd/RemoveMediaMutation), which the mobile site also carries.
(function() {
  if (window.__igSave) return;
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const es = (navigator.language || '').toLowerCase().indexOf('es') === 0;
  const T = es
    ? { saved: 'Guardado', removed: 'Quitado de guardados', fail: 'No se pudo guardar', saveTo: 'Guardar en', all: 'Todas las publicaciones', addedTo: 'Añadido a ', removedFrom: 'Quitado de ', collFail: 'No se pudo cambiar la colección' }
    : { saved: 'Saved', removed: 'Removed from saved', fail: 'Could not save', saveTo: 'Save to', all: 'All posts', addedTo: 'Added to ', removedFrom: 'Removed from ', collFail: 'Could not change the collection' };

  const mod = (n) => { try { return window.require(n); } catch (_) { return null; } };
  const available = () => typeof window.require === 'function' && !!(mod('usePolarisSaveMediaSaveMutation.graphql') &&
    mod('usePolarisSaveMediaUnsaveMutation.graphql') && mod('DTSGInitialData') && mod('LSD') && mod('SiteData') &&
    mod('CurrentUserInitialData') && mod('PolarisConfig'));

  // The reel on screen: the address follows it (reel_native.js keeps Instagram's idea of the current reel in step).
  const codeNow = () => ((location.pathname.match(/^\/reels?\/([A-Za-z0-9_-]+)/) || [])[1]) || null;
  const idOf = (code) => { let n = 0n; for (const ch of code) n = n * 64n + BigInt(ALPHA.indexOf(ch)); return n.toString(); };

  const saved = new Map();                // media id -> true / false, as far as it is known
  let listener = null;
  const changed = () => { if (listener) listener(); };
  const toast = (msg) => { if (window.InstaboostDownloads) window.InstaboostDownloads.postMessage(JSON.stringify({ call: 'toast', a: msg })); };

  const fetchState = async (id) => {
    const r = await fetch('/api/v1/media/' + id + '/info/', {
      credentials: 'include', headers: { 'X-IG-App-ID': '936619743392459', 'X-Requested-With': 'XMLHttpRequest' }
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const item = ((await r.json()).items || [])[0];
    if (!item) throw new Error('no media');
    saved.set(id, !!item.has_viewer_saved);
    changed();
    return saved.get(id);
  };

  let req = 0;
  // One operation of the site: its id and the variables the page provides itself come from its own module of it.
  const gql = async (opModule, variables) => {
    const dtsg = mod('DTSGInitialData').token, lsd = mod('LSD').token, site = mod('SiteData');
    const actor = mod('CurrentUserInitialData').NON_FACEBOOK_USER_ID, op = (mod(opModule) || {}).params;
    const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1];
    if (!dtsg || !lsd || !actor || !csrf || !op || !op.id) throw new Error('missing data');
    const provided = {};
    const pv = op.providedVariables || {};
    for (const k of Object.keys(pv)) { try { provided[k] = pv[k] && typeof pv[k].get === 'function' ? pv[k].get() : pv[k]; } catch (_) {} }
    const body = new URLSearchParams({
      av: actor, __d: 'www', __user: '0', __a: '1', __req: (++req).toString(36), __hs: site.haste_session,
      dpr: String(Math.round(devicePixelRatio) || 3), __ccg: 'EXCELLENT', __rev: String(site.__spin_r), __hsi: site.hsi,
      fb_dtsg: dtsg, jazoest: '2' + [...dtsg].reduce((a, c) => a + c.charCodeAt(0), 0), lsd,
      fb_api_caller_class: 'RelayModern', fb_api_req_friendly_name: op.name,
      variables: JSON.stringify(Object.assign({}, variables, provided)), server_timestamps: 'true', doc_id: op.id
    });
    const r = await fetch('/api/graphql', {
      method: 'POST', credentials: 'include', body,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRFToken': csrf, 'X-IG-App-ID': String(mod('PolarisConfig').getIGAppID()),
        'X-FB-LSD': lsd, 'X-ASBD-ID': '359341', 'X-Requested-With': 'XMLHttpRequest'
      }
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j.errors || !j.data) throw new Error('rejected');
    return j.data;
  };
  const mutate = (opModule, input) => {
    const actor = mod('CurrentUserInitialData').NON_FACEBOOK_USER_ID;
    return gql(opModule, { input: Object.assign({ actor_id: actor, client_mutation_id: String(req + 1) }, input) });
  };


  // ---- collections window ----
  const find = (o, k, d) => {
    if (!o || typeof o !== 'object' || (d || 0) > 8) return undefined;
    if (k in o) return o[k];
    for (const v of Object.values(o)) { const r = find(v, k, (d || 0) + 1); if (r !== undefined) return r; }
    return undefined;
  };
  let colls = null;                                   // [{ id, name }], loaded once (the "all posts" one is not a collection)
  const loadColls = async () => {
    if (colls) return colls;
    const d = await gql('PolarisSavedCollectionPickerQuery.graphql', { first: 20 });
    const edges = (((d.viewer || {}).media_collections || {}).edges) || [];
    colls = edges.map(e => e.node).filter(n => n && n.collection_id && n.collection_name).map(n => ({ id: String(n.collection_id), name: n.collection_name }));
    return colls;
  };
  const memberOf = async (id) => {
    const d = await gql('PolarisClipsViewerContainerSeedMediaQuery.graphql', { mediaId: id });
    const ids = find(d, 'saved_collection_ids');
    return new Set((Array.isArray(ids) ? ids : []).map(String));
  };

  let panel = null, panelId = null, panelTimer = 0;
  const closePicker = () => { clearTimeout(panelTimer); if (panel) panel.remove(); panel = null; panelId = null; };
  const keepOpen = () => { clearTimeout(panelTimer); panelTimer = setTimeout(closePicker, 8000); };
  const place = () => {
    const b = document.getElementById('mb-reel-save');
    if (!panel || !b) return;
    const r = b.getBoundingClientRect();
    panel.style.right = Math.max(8, innerWidth - r.right) + 'px';
    // above the button when it fits (like the desktop one), otherwise below it
    const h = panel.offsetHeight;
    if (r.top - 8 >= h + 8) { panel.style.top = 'auto'; panel.style.bottom = innerHeight - r.top + 8 + 'px'; }
    else { panel.style.bottom = 'auto'; panel.style.top = r.bottom + 8 + 'px'; }
  };
  const openPicker = async (id) => {
    closePicker();
    panelId = id;
    const el = document.createElement('div');
    panel = el;
    el.id = 'mb-save-panel';
    el.style.cssText = 'position:fixed;z-index:2147483200;min-width:190px;max-width:70vw;max-height:40vh;overflow-y:auto;padding:6px;border-radius:14px;' +
      'background:rgba(28,28,30,.96);color:#fff;font:14px/1.3 system-ui,sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.5);touch-action:pan-y';
    const head = document.createElement('div');
    head.textContent = T.saveTo;
    head.style.cssText = 'padding:6px 10px;font-size:12px;opacity:.65';
    el.appendChild(head);
    document.body.appendChild(el);
    place(); keepOpen();
    el.addEventListener('touchstart', keepOpen, { passive: true });
    let list, mine;
    try { [list, mine] = await Promise.all([loadColls(), memberOf(id)]); } catch (_) { if (panel === el) closePicker(); return; }
    if (panel !== el) return;
    // a collection is chosen on a reel that is not saved yet: it is saved first
    const ensureSaved = async () => {
      if (saved.get(id)) return;
      saved.set(id, true); changed();
      try { await doSave(id); } catch (e) { saved.set(id, false); changed(); throw e; }
    };
    const rows = [{ id: null, name: T.all }].concat(list);
    for (const c of rows) {
      const row = document.createElement('div');
      const mark = document.createElement('span');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px;border-radius:10px';
      mark.style.cssText = 'width:18px;text-align:center;font-weight:bold';
      const nm = document.createElement('span');
      nm.textContent = c.name;
      nm.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      row.append(nm, mark);
      const paint = () => { mark.textContent = (c.id ? mine.has(c.id) : saved.get(id)) ? '✓' : ''; };
      paint();
      row.addEventListener('click', async (ev) => {
        ev.stopPropagation(); keepOpen();
        if (!c.id) {                                      // "all posts": just save it
          try { await ensureSaved(); paint(); toast(T.saved); } catch (_) { paint(); toast(T.fail); }
          return;
        }
        const has = mine.has(c.id);
        has ? mine.delete(c.id) : mine.add(c.id); paint();
        try {
          if (!has) await ensureSaved();
          await gql(has ? 'usePolarisMediaSaveToCollectionRemoveMediaMutation.graphql' : 'usePolarisMediaSaveToCollectionAddMediaMutation.graphql',
            { input: { collection_id: c.id, media_id: id } });
          toast((has ? T.removedFrom : T.addedTo) + c.name);
        } catch (_) {
          has ? mine.add(c.id) : mine.delete(c.id); paint();
          toast(T.collFail);
        }
      });
      el.appendChild(row);
    }
    place();
  };
  // a tap anywhere else closes it; so does moving to another reel
  document.addEventListener('pointerdown', (e) => { if (panel && !panel.contains(e.target) && !(e.target.closest && e.target.closest('#mb-reel-save'))) closePicker(); }, true);

  let busy = false;
  const doSave = (id) => mutate('usePolarisSaveMediaSaveMutation.graphql', { container_module: 'clips_viewer_clips_tab', inventory_source: 'media_or_ad', media_id: id });
  // Saved reel: the button takes it out of saved. Not saved: the button only opens the collections window; the reel is saved
  // when a collection (or "all posts") is chosen there.
  const toggle = async () => {
    const code = codeNow();
    if (!code || busy || !available()) return;
    if (panel) { closePicker(); return; }
    busy = true;
    const id = idOf(code);
    let was;
    try {
      was = saved.has(id) ? saved.get(id) : await fetchState(id);
      if (!was) { openPicker(id); return; }
      saved.set(id, false); changed();                                             // shown at once, undone if it fails
      await mutate('usePolarisSaveMediaUnsaveMutation.graphql', { media_id: id });
      toast(T.removed);
    } catch (e) {
      if (was) { saved.set(id, true); changed(); }
      toast(T.fail);
    } finally {
      busy = false;
    }
  };

  // The state of each reel is asked for once, a moment after the address settles on it.
  let lastCode = null, t = 0;
  setInterval(() => {
    const code = codeNow();
    if (code === lastCode) return;
    lastCode = code;
    closePicker();
    clearTimeout(t);
    if (code && available()) t = setTimeout(() => { const id = idOf(code); if (!saved.has(id)) fetchState(id).catch(() => {}); }, 350);
    changed();
  }, 200);

  window.__igSave = {
    available,
    // true / false / undefined (not known yet) for the reel on screen
    state: () => { const c = codeNow(); return c ? saved.get(idOf(c)) : undefined; },
    toggle,
    onChange: (fn) => { listener = fn; }
  };
})();
