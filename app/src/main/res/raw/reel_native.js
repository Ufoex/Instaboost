// Native reel scrolling. Instagram's reels viewer keeps its list at scrollTop 0 and moves every reel with a transform
// written by its own JavaScript on each frame, from pointer events (touch-action: none). Any stall of the main thread
// stalls the swipe. Facebook's viewer is a plain scroll container with scroll-snap, moved by the browser's compositor.
// This does the same here: the reels are laid out one under the other in the container (Instagram's transforms are
// cancelled), the container scrolls and snaps by itself, and Instagram is told afterwards which reel is on screen.
//  - Instagram only accepts a change of reel from trusted pointer events, so after the scroll comes to rest the app makes
//    a very short swipe with real touches (the 'swipe' bridge call, fast) along the left edge of the screen, where a thin
//    strip that takes no panning (touch-action: none) is switched on for it: the container is not touched, so it keeps
//    its scroll and its snap, and a flick can start again at any moment.
//  - Instagram plays the reel that is visible by itself; the address, the loading of more reels and the ad logic follow
//    Instagram's own idea of the current reel, which is what that swipe updates.
//  - reel_transition.js leaves its own motion (fade, no-lag, sensitivity) to this when window.__igNativeReels is set.
(function() {
  if (window.__igNativeReels) return;
  if (window.isDesktopMode && window.isDesktopMode()) return;                          // the desktop layout has no such container
  window.__igNativeReels = true;

  const css = document.createElement('style');
  css.textContent =
    '.ib-nsc{touch-action:pan-y !important;scroll-snap-type:y mandatory !important;overscroll-behavior:contain !important;scrollbar-width:none !important}' +
    '.ib-nsc>*:not(#ib-nsync){transform:none !important;scroll-snap-align:start !important;scroll-snap-stop:always !important}' +
    // Fade between reels, the curve the old viewer had: the reel on screen is at full brightness, one going away or coming
    // in is darker the further it is (0 when it is just entering or leaving). It follows the scroll position, so the
    // browser works it out with the scroll itself, off the main thread. progress 0 = entering at the bottom, 50% = in place.
    '@supports (animation-timeline:view()){.ib-nsc>.vertically-snappable{animation-name:ib-nfade;animation-duration:auto;animation-timing-function:linear;animation-fill-mode:both;animation-timeline:view(block)}}' +
    '@keyframes ib-nfade{0%{opacity:0}25%{opacity:.41}50%{opacity:1}75%{opacity:.41}100%{opacity:0}}' +
    '#ib-nsync{position:fixed;left:0;top:0;bottom:0;width:18px;z-index:2147483000;touch-action:none;pointer-events:none;background:transparent}' +
    '#ib-nsync.on{pointer-events:auto}' +
    // "loading more reels": a small circle turning at the bottom, over a dark disc so it reads on any video
    '#ib-nload{display:none;position:fixed;left:50%;bottom:96px;width:36px;height:36px;margin-left:-18px;box-sizing:border-box;border-radius:50%;' +
    'border:3px solid rgba(255,255,255,.3);border-top-color:#fff;background:rgba(0,0,0,.4);z-index:2147482900;pointer-events:none;animation:ib-nspin .8s linear infinite}' +
    '#ib-nload.on{display:block}@keyframes ib-nspin{to{transform:rotate(360deg)}}';
  (document.head || document.documentElement).appendChild(css);

  const loader = document.createElement('div');
  loader.id = 'ib-nload';
  const strip = document.createElement('div');
  strip.id = 'ib-nsync';
  // inside the container: Instagram listens to the pointer events of the container, not the page's
  const mount = () => { if (sc && strip.parentElement !== sc) sc.appendChild(strip); };
  let sc = null, syncing = false, placed = false, lastTop = 0, lastMut = 0, restoreTo = null, restoreAt = 0;

  const items = () => (sc ? [...sc.children].filter(c => c !== strip) : []);
  const H = () => sc.clientHeight || innerHeight;
  const visIdx = () => Math.round(sc.scrollTop / H());
  // Instagram's own current reel: the loaded reel whose transform is zero (a placeholder that is not loaded yet can have
  // no transform either, so it does not count). -1 while Instagram is between two reels.
  const igIdx = () => {
    const ch = items();
    for (let i = 0; i < ch.length; i++) {
      if (!ch[i].classList.contains('vertically-snappable')) continue;
      const t = ch[i].style.transform;
      const m = /translate3d\(\s*0(?:px)?,\s*(-?[\d.]+)px/.exec(t);
      if (t === 'none' || (m && Math.abs(+m[1]) < 1)) return i;
    }
    return -1;
  };
  const place = () => items().forEach((c, i) => { const t = i * 100 + '%'; if (c.style.top !== t) c.style.setProperty('top', t, 'important'); });
  const align = (i) => { sc.scrollTo({ top: i * H(), behavior: 'instant' }); };
  // When Instagram swaps the "loading" placeholder after the last reel for the reels that arrived, the container is for a
  // moment shorter than where the view is, and the browser cuts the scroll position back: the view lands on the old last
  // reel and does not go down. The position is put back as soon as the container is long enough again.
  const tryRestore = () => {
    if (restoreTo === null) return;
    if (Date.now() - restoreAt > 4000) { restoreTo = null; return; }
    if (sc.scrollHeight - sc.clientHeight >= restoreTo - 1) { sc.scrollTo({ top: restoreTo, behavior: 'instant' }); restoreTo = null; }
  };

  const find = () => {
    const first = document.querySelector('.vertically-snappable');
    if (!first) return null;
    for (let p = first.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 50) return first.parentElement === p ? p : null;
    }
    return null;
  };

  const attach = (el) => {
    sc = el; syncing = false; placed = false;
    sc.classList.add('ib-nsc');
    place();
    new MutationObserver(() => { place(); lastMut = Date.now(); tryRestore(); }).observe(sc, { childList: true });
    let t = 0;
    sc.addEventListener('scroll', () => {
      const top = sc.scrollTop;
      if (!touching && restoreTo === null && Date.now() - lastMut < 200 && top < lastTop - 1) { restoreTo = lastTop; restoreAt = Date.now(); tryRestore(); }   // cut back by a re-render
      else if (restoreTo === null) lastTop = top;
      clearTimeout(t); t = setTimeout(rest, 140);
    }, { passive: true });
    sc.addEventListener('scrollend', rest, { passive: true });
  };

  // The scroll has come to rest on a reel. Instagram is told with a short real swipe (~40 ms), one reel at a time, as soon
  // as the finger is away. Two touch sequences at once corrupt each other, so a flick that starts during that swipe is
  // lost: it is made right at rest, when someone who swipes steadily is still waiting for the next reel to play.
  const IDLE = 60;
  let touching = false, timer = 0, pending = false, refused = 0;
  const lag = () => { const g = igIdx(); return g < 0 ? 0 : Math.abs(visIdx() - g); };
  const arm = (ms) => { if (pending) return; pending = true; timer = setTimeout(() => { pending = false; sync(); }, ms); };
  const disarm = () => { clearTimeout(timer); pending = false; };
  // Almost at rest: with flicks one after another the scroll never stops exactly, the next finger lands a few pixels short
  const nearRest = () => { const r = sc.scrollTop / H(); return Math.abs(r - Math.round(r)) < 0.1; };
  const rest = () => {
    if (!sc || syncing || touching || !window.InstaboostPage || !lag() || !nearRest()) return;
    arm(lag() >= 3 ? 0 : IDLE);
  };
  const sync = async () => {
    if (!sc || syncing || !lag()) return;
    if (touching) { arm(150); return; }
    syncing = true;
    const started = Date.now();
    mount();
    strip.classList.add('on');
    try {
      for (let n = 0; n < 24 && !touching; n++) {
        if (!nearRest()) { await new Promise(r => setTimeout(r, 40)); n--; if (Date.now() - started > 4000) break; continue; }
        const v = visIdx(), g = igIdx();
        if (g < 0 || v === g) break;
        window.InstaboostPage.postMessage(JSON.stringify({ call: 'swipe', dir: v > g ? 1 : -1, fast: true, x: 0.01 }));
        const t0 = Date.now();
        while (igIdx() === g && Date.now() - t0 < 700) await new Promise(r => setTimeout(r, 25));
        if (igIdx() === g) {                                                            // Instagram did not take it
          // It is behind the view (e.g. the reels after the last one are still loading): the view stays where the
          // finger left it and the sync is tried again later. Ahead of the view, twice in a row: the view goes to
          // Instagram's reel instead, so what plays is what is shown.
          if (g > v && ++refused >= 2) { refused = 0; align(g); }
          break;
        }
        refused = 0;
      }
    } finally {
      await new Promise(r => setTimeout(r, 30));
      strip.classList.remove('on');
      syncing = false;
    }
  };
  addEventListener('touchstart', () => { touching = true; if (!syncing) disarm(); }, { capture: true, passive: true });
  ['touchend', 'touchcancel'].forEach(n => addEventListener(n, () => { touching = false; }, { capture: true, passive: true }));

  // The view is on the last reel and the next ones have not arrived (they are being asked for): the circle is shown from the
  // moment the view is on Instagram's empty placeholder, or after a short wait on the last real reel; it goes when more
  // reels are added or the view moves, and never for more than 10 s (the end of the feed).
  let endAt = 0, endKids = 0;
  const showLoader = () => {
    const ch = items();
    const atEnd = ch.length > 1 && sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 2;
    let on = false;
    if (atEnd) {
      if (!endAt || ch.length !== endKids) { endAt = Date.now(); endKids = ch.length; }
      const empty = !ch[ch.length - 1].classList.contains('vertically-snappable');
      const waited = Date.now() - endAt;
      on = waited < 10000 && (empty || waited > 700);
    } else endAt = 0;
    if (on) { loader.style.bottom = (window.igNavHeight ? window.igNavHeight() : 56) + 24 + 'px'; if (!loader.isConnected) document.body.appendChild(loader); }
    loader.classList.toggle('on', on);
  };

  setInterval(() => {
    if (!/^\/(reels?|videos)\//.test(location.pathname) && !document.querySelector('.vertically-snappable')) { loader.classList.remove('on'); return; }
    if (sc && !sc.isConnected) { sc = null; loader.classList.remove('on'); }
    if (!sc) { const el = find(); if (el) attach(el); return; }
    if (syncing) return;
    tryRestore();
    showLoader();
    rest();                                                                             // catches up when nothing else asked for it
    // once, when the viewer opens: a reel opened from the feed is not always the first one
    if (!placed) { const g = igIdx(); if (g >= 0) { placed = true; if (g > 0) align(g); } }
  }, 120);
})();
