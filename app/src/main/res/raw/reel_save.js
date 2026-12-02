// Save / unsave the reel on screen. Instagram's web viewer has no save button on reels (it is in the post page and in the feed
// only), so the reel controls draw one (reel_controls.js) and this does the saving the way the site itself does it: the same
// GraphQL mutations (usePolarisSaveMediaSaveMutation / usePolarisSaveMediaUnsaveMutation) sent with the page's own tokens.
// Nothing is fixed to a version of the site: the id of each operation is read from the page's own module of it, and the tokens
// from its data modules. If any of that is missing (the site changed), window.__igSave.available() is false and no button is drawn.
(function() {
  if (window.__igSave) return;
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const es = (navigator.language || '').toLowerCase().indexOf('es') === 0;
  const T = es
    ? { saved: 'Guardado', removed: 'Quitado de guardados', fail: 'No se pudo guardar' }
    : { saved: 'Saved', removed: 'Removed from saved', fail: 'Could not save' };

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
  const mutate = async (opModule, input) => {
    const dtsg = mod('DTSGInitialData').token, lsd = mod('LSD').token, site = mod('SiteData');
    const actor = mod('CurrentUserInitialData').NON_FACEBOOK_USER_ID, op = mod(opModule).params;
    const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1];
    if (!dtsg || !lsd || !actor || !csrf || !op || !op.id) throw new Error('missing data');
    const body = new URLSearchParams({
      av: actor, __d: 'www', __user: '0', __a: '1', __req: (++req).toString(36), __hs: site.haste_session,
      dpr: String(Math.round(devicePixelRatio) || 3), __ccg: 'EXCELLENT', __rev: String(site.__spin_r), __hsi: site.hsi,
      fb_dtsg: dtsg, jazoest: '2' + [...dtsg].reduce((a, c) => a + c.charCodeAt(0), 0), lsd,
      fb_api_caller_class: 'RelayModern', fb_api_req_friendly_name: op.name,
      variables: JSON.stringify({ input: Object.assign({ actor_id: actor, client_mutation_id: String(req) }, input) }),
      server_timestamps: 'true', doc_id: op.id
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
  };

  let busy = false;
  const toggle = async () => {
    const code = codeNow();
    if (!code || busy || !available()) return;
    busy = true;
    const id = idOf(code);
    let was;
    try {
      was = saved.has(id) ? saved.get(id) : await fetchState(id);
      saved.set(id, !was); changed();                                              // shown at once, undone if it fails
      if (was) await mutate('usePolarisSaveMediaUnsaveMutation.graphql', { media_id: id });
      else await mutate('usePolarisSaveMediaSaveMutation.graphql', { container_module: 'clips_viewer_clips_tab', inventory_source: 'media_or_ad', media_id: id });
      toast(was ? T.removed : T.saved);
    } catch (e) {
      if (was !== undefined) { saved.set(id, was); changed(); }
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
