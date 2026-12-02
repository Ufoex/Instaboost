// Save / unsave the reel on screen. Instagram's web viewer has no save button on reels (it is in the post page and in the feed
// only), so the reel controls draw one (reel_controls.js) and this does the saving the way the site itself does it: the same
// GraphQL mutations (usePolarisSaveMediaSaveMutation / usePolarisSaveMediaUnsaveMutation) sent with the page's own tokens.
// Nothing is fixed to a version of the site: the id of each operation is read from the page's own module of it, and the tokens
// from its data modules. If any of that is missing (the site changed), window.__igSave.available() is false and no button is drawn.
// Tapping the button on a reel that is not saved opens a small window next to it that lists the user's collections (what the desktop site shows above its own save
// button when the pointer rests on it, but touch has no hover): a tap saves the reel into a collection or takes it out. It uses the
// desktop site's own operations (PolarisSavedCollectionPickerQuery, usePolarisMediaSaveToCollectionAdd/RemoveMediaMutation), which the mobile site also carries.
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
  const inColl = new Map();               // media id -> Set of the collection ids it is in
  // The site's own save icon in the feed does not know about our saves: draw it filled / empty to match.
  const paintFeed = (id) => document.querySelectorAll('article').forEach(a => {
    const l = a.querySelector('a[href*="/p/"], a[href*="/reel/"]');
    const m = l && l.getAttribute('href').match(/\/(?:p|reel)\/([A-Za-z0-9_-]+)/);
    const poly = m && idOf(m[1]) === id && a.querySelector('svg[aria-label="Guardar"] polygon, svg[aria-label="Save"] polygon');
    if (poly) poly.setAttribute('fill', saved.get(id) ? 'currentColor' : 'none');
  });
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
    inColl.set(id, new Set((item.saved_collection_ids || []).map(String)));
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
  let colls = null;                                   // [{ id, name }], loaded once (the "all posts" one is not a collection)
  const loadColls = async () => {
    if (colls) return colls;
    const d = await gql('PolarisSavedCollectionPickerQuery.graphql', { first: 20 });
    const edges = (((d.viewer || {}).media_collections || {}).edges) || [];
    colls = edges.map(e => e.node).filter(n => n && n.collection_id && n.collection_name).map(n => ({ id: String(n.collection_id), name: n.collection_name }));
    return colls;
  };

  let panel = null, panelId = null, panelTimer = 0, anchor = null;   // anchor: the button the window opens next to
  const closePicker = () => { clearTimeout(panelTimer); if (panel) panel.remove(); panel = null; panelId = null; };
  const keepOpen = () => { clearTimeout(panelTimer); panelTimer = setTimeout(closePicker, 8000); };
  const place = () => {
    const b = anchor;
    if (!panel || !b || !b.isConnected) return;
    const r = b.getBoundingClientRect();
    panel.style.right = Math.max(8, innerWidth - r.right) + 'px';
    // above the button when it fits (like the desktop one), otherwise below it
    const h = panel.offsetHeight;
    if (r.top - 8 >= h + 8) { panel.style.top = 'auto'; panel.style.bottom = innerHeight - r.top + 8 + 'px'; }
    else { panel.style.bottom = 'auto'; panel.style.top = r.bottom + 8 + 'px'; }
  };
  const openPicker = async (id, btn, module) => {
    closePicker();
    anchor = btn || document.getElementById('mb-reel-save');
    let list;
    try { list = await loadColls(); } catch (_) { return; }                         // nothing is drawn until it can be drawn whole
    const mine = inColl.get(id) || new Set();                                        // the collections it is in (kept up to date by the taps below)
    inColl.set(id, mine);
    const paints = [];
    const el = document.createElement('div');
    el.id = 'mb-save-panel';
    el.style.cssText = 'position:fixed;z-index:2147483200;min-width:190px;max-width:70vw;max-height:40vh;overflow-y:auto;padding:6px;border-radius:14px;' +
      'background:rgba(28,28,30,.96);color:#fff;font:14px/1.3 system-ui,sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.5);touch-action:pan-y';
    const head = document.createElement('div');
    head.textContent = T.saveTo;
    head.style.cssText = 'padding:6px 10px;font-size:12px;opacity:.65';
    el.appendChild(head);
    el.addEventListener('touchstart', keepOpen, { passive: true });
    // a collection is chosen on a reel that is not saved yet: it is saved first
    const ensureSaved = async () => {
      if (saved.get(id)) return;
      saved.set(id, true); changed(); paintFeed(id);
      try { await doSave(id, module); } catch (e) { saved.set(id, false); changed(); paintFeed(id); throw e; }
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
      paint(); paints.push(paint);
      row.addEventListener('click', async (ev) => {
        ev.stopPropagation(); keepOpen();
        if (!c.id) {                                      // "all posts": save it; if it is saved already, take it out of saved (and of every collection)
          const was = saved.get(id);
          try {
            if (was) {
              saved.set(id, false); mine.clear(); changed(); paintFeed(id); paints.forEach(f => f());
              await mutate('usePolarisSaveMediaUnsaveMutation.graphql', { media_id: id });
              toast(T.removed);
            } else { await ensureSaved(); paint(); toast(T.saved); }
          } catch (_) { if (was) { saved.set(id, true); changed(); paintFeed(id); } paints.forEach(f => f()); toast(T.fail); }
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
    document.body.appendChild(el);
    panel = el; panelId = id;
    place(); keepOpen();
  };
  // a tap anywhere else closes it; so does moving to another reel
  document.addEventListener('pointerdown', (e) => { if (panel && !panel.contains(e.target) && !(anchor && anchor.contains(e.target))) closePicker(); }, true);
  document.addEventListener('scroll', (e) => { if (panel && !panel.contains(e.target)) closePicker(); }, true);   // the feed scrolls under the button

  // ---- feed and post page: the site's own save button ----
  // Not saved: its tap opens the same window instead of saving at once. Saved ("Remove" icon): the site's own tap, which unsaves.
  const SAVE_LABELS = ['Save', 'Guardar'];
  document.addEventListener('click', (e) => {
    if (/^\/reels?\//.test(location.pathname) || !e.target.closest) return;
    const icon = e.target.closest('svg[aria-label]');
    if (!icon || !available()) return;
    const label = icon.getAttribute('aria-label');
    const post = icon.closest('article');
    const link = post && post.querySelector('a[href*="/p/"], a[href*="/reel/"]');
    const code = ((((link && link.getAttribute('href')) || location.pathname).match(/\/(?:p|reel)\/([A-Za-z0-9_-]+)/)) || [])[1];
    if (!code) return;
    if (label === 'Eliminar' || label === 'Remove') { saved.set(idOf(code), false); inColl.delete(idOf(code)); return; }   // the site's own tap unsaves it
    if (SAVE_LABELS.indexOf(label) < 0) return;
    e.stopPropagation(); e.preventDefault();
    if (panel) { closePicker(); return; }
    const id = idOf(code);
    const btn = icon.closest('[role="button"], button') || icon;
    // what the site says about it now (our own earlier saves are not in the icon)
    fetchState(id).catch(() => { saved.set(id, false); }).then(() => { paintFeed(id); openPicker(id, btn, 'feed_timeline'); });
  }, true);

  let busy = false;
  const doSave = (id, module) => mutate('usePolarisSaveMediaSaveMutation.graphql', { container_module: module || 'clips_viewer_clips_tab', inventory_source: 'media_or_ad', media_id: id });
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
      if (!was) { await openPicker(id); return; }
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

  // Feed and post page: the icon of each post on screen is checked once, so one saved earlier (or by us, then redrawn from the page's stale data) shows as saved.
  const asked = new Set();
  setInterval(() => {
    if (/^\/reels?\//.test(location.pathname) || !available()) return;
    document.querySelectorAll('article').forEach(a => {
      const l = a.querySelector('a[href*="/p/"], a[href*="/reel/"]');
      const m = l && l.getAttribute('href').match(/\/(?:p|reel)\/([A-Za-z0-9_-]+)/);
      const poly = m && a.querySelector('svg[aria-label="Guardar"] polygon, svg[aria-label="Save"] polygon');
      if (!poly) return;
      const id = idOf(m[1]);
      if (saved.has(id)) { const f = saved.get(id) ? 'currentColor' : 'none'; if (poly.getAttribute('fill') !== f) poly.setAttribute('fill', f); return; }
      const r = a.getBoundingClientRect();
      if (asked.has(id) || r.bottom < 0 || r.top > innerHeight) return;
      asked.add(id);
      fetchState(id).then(() => paintFeed(id)).catch(() => {});
    });
  }, 700);

  // The state of each reel is asked for once, a moment after the address settles on it.
  let lastCode = null, t = 0;
  setInterval(() => {
    const code = codeNow();
    if (code === lastCode) return;
    lastCode = code;
    closePicker();
    clearTimeout(t);
    if (code && available()) t = setTimeout(() => { const id = idOf(code); if (!saved.has(id)) fetchState(id).catch(() => {}); loadColls().catch(() => {}); }, 350);   // the list is kept for when the window opens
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
