// Tap a video in the feed or a profile to open it (Instagram only pauses it): goes to the full-screen reels
// viewer at that video. A double tap still likes, so the jump waits a moment and is dropped by a second tap.
(function() {
  if (window.__igOpenVideo) return;
  window.__igOpenVideo = true;
  const WAIT = 260;
  let timer = 0;
  let unpress = () => {};

  const videoAt = (x, y) => {
    for (const v of document.querySelectorAll('article video')) {
      const r = v.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return v;
    }
    return null;
  };


  // Instagram takes a second or so to build the viewer: until the reel plays, the frame you were
  // watching stays on screen so the tap answers at once instead of showing a black page.
  const cover = (v) => {
    try {
      const w = Math.min(v.videoWidth, 540), h = Math.round(w * v.videoHeight / v.videoWidth);
      if (!w || !h) return null;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(v, 0, 0, w, h);
      const r = v.getBoundingClientRect();
      return { src: c.toDataURL('image/jpeg', 0.7), ratio: w / h };
    } catch (e) { return null; }
  };
  let viewHeight = innerHeight - 45;   // the viewer sits above the tab bar: measured again when one is open
  const showCover = (f, url) => {
    const el = document.createElement('div');
    el.id = 'ig-open-cover';
    el.style.cssText = 'position:fixed;inset:0;z-index:2147482000;background:#000;overflow:hidden';
    if (f) {
      // grows like a picture does: from where it was to the whole frame, as large as fits the viewer, centred
      const img = document.createElement('img');
      img.src = f.src;
      img.style.cssText = 'position:absolute;object-fit:cover;will-change:transform';
      const w = Math.min(innerWidth, viewHeight * f.ratio), h = w / f.ratio;
      const to = { left: (innerWidth - w) / 2, top: (viewHeight - h) / 2, width: w, height: h };
      place(img, to);
      el.appendChild(img);
      img.animate([fit(to, f.rect, 0), fit(to, to, 0)], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
      // the reel buttons wait until it has landed
      document.documentElement.classList.add('ig-closing');
      setTimeout(() => document.documentElement.classList.remove('ig-closing'), 280);
    }
    // a spinner over the frame, shown only if the viewer takes a moment (so a fast load does not flash it)
    const sp = document.createElement('div');
    sp.style.cssText = 'position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;box-sizing:border-box;' +
      'border:4px solid rgba(255,255,255,.3);border-top-color:#fff;border-radius:50%;opacity:0;filter:drop-shadow(0 1px 4px rgba(0,0,0,.6))';
    el.appendChild(sp);
    sp.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 800, iterations: Infinity });
    setTimeout(() => { sp.style.transition = 'opacity .2s'; sp.style.opacity = '1'; }, 350);
    document.body.appendChild(el);
    const t0 = Date.now();
    const done = () => { el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }); setTimeout(() => el.remove(), 280); };
    (function wait() {
      // shown once the address is already the viewer's, so any other address is Back: the load is cancelled
      if (!location.pathname.startsWith('/reels/')) { el.remove(); return; }
      const playing = [...document.querySelectorAll('video')].some(v => !v.paused && v.currentTime > 0.05 && v.readyState >= 3);
      if ((playing && location.pathname === url && Date.now() - t0 > 320) || Date.now() - t0 > 6000) done();
      else setTimeout(wait, 60);
    })();
  };

  // A small press effect on the video while the tap waits to see if it is a double tap.
  const press = (v) => {
    const a = v.animate([{ transform: 'scale(1)' }, { transform: 'scale(.97)' }], { duration: 120, fill: 'forwards', easing: 'ease-out' });
    return () => a.cancel();
  };

  // Back while the tap is still waiting (double tap?) drops the opening; asked by backHandlerNB in scripts.js.
  window.__igCancelOpen = () => {
    if (!timer) return false;
    clearTimeout(timer); timer = 0; unpress();
    return true;
  };

  const codeOf = (href) => (String(href).match(/\/(?:p|reel)\/([\w-]+)/) || [])[1];
  // Where the picture itself is: a tall video in the feed sits inside a wider box, with black at the sides.
  const picture = (v) => {
    const r = v.getBoundingClientRect();
    const vw = v.videoWidth || v.naturalWidth, vh = v.videoHeight || v.naturalHeight;
    if (getComputedStyle(v).objectFit !== 'contain' || !vw) return r;
    const k = Math.min(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
  };
  const closing = document.createElement('style');   // the reel buttons do not float over the closing video
  closing.textContent = 'html.ig-closing [id^="mb-reel-"],html.ig-closing #ib-download{opacity:0 !important}';
  document.documentElement.appendChild(closing);
  const pop = () => window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  // What was opened from where: Back to that page closes the still into its card. A stack, as a post opened from a
  // grid can itself open the reels viewer.
  const cards = [];
  let shot = null;   // the last picture seen on what is open
  const opened = (r) => { cards.push({ r, path: location.pathname }); shot = null; };
  // the reels viewer, opened as a page change (the page you were on keeps its place for Back)
  const openReel = (code, frame, from) => {
    const url = '/reels/' + code + '/';
    opened(from);
    window.__igFromFeed = true;
    history.pushState({}, '', url);
    showCover(frame, url);
    pop();
    if (window.__mbReelTick) window.__mbReelTick();   // the reel buttons show now, not on the next tick
    // Instagram first brings back the viewer of the last visit (old video, old address): ask once more.
    // Not after a touch: a swipe changes the address too.
    let touched = false, tries = 0;
    document.addEventListener('touchstart', () => { touched = true; }, { capture: true, passive: true, once: true });
    const check = setInterval(() => {
      const p = location.pathname;
      if (touched || ++tries > 30 || !p.startsWith('/reels/')) { clearInterval(check); return; }
      if (p === url) return;
      clearInterval(check);
      history.replaceState(history.state, '', url);
      pop();
    }, 100);
  };

  // In the viewer: what covers the middle of the screen. On a post page: the slide in view.
  const onScreen = (reels) => {
    const shown = (x) => {
      const r = x.getBoundingClientRect();
      if (r.width <= innerWidth * 0.5) return false;
      return reels ? r.top < innerHeight / 2 && r.bottom > innerHeight / 2
        : r.left > -5 && r.right < innerWidth + 5 && r.bottom > 100 && r.top < innerHeight - 100;
    };
    const root = (!reels && document.querySelector('article')) || document;
    return [...root.querySelectorAll('video')].find(x => shown(x) && x.readyState >= 2 && x.videoWidth) ||
      [...root.querySelectorAll('img')].find(x => shown(x) && x.complete && x.naturalWidth);
  };

  // Shows an element laid out at `base` as if it filled `b`, cropping what spills over. Only transform and clip
  // change, so nothing is laid out again while Instagram is busy drawing the page.
  const fit = (base, b, radius) => {
    const k = Math.max(b.width / base.width, b.height / base.height);
    const x = b.left + b.width / 2 - base.left - base.width / 2, y = b.top + b.height / 2 - base.top - base.height / 2;
    return {
      transform: 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')',
      clipPath: 'inset(' + (base.height - b.height / k) / 2 + 'px ' + (base.width - b.width / k) / 2 + 'px round ' + radius / k + 'px)'
    };
  };
  const place = (el, r) => Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });

  // A picture tapped in a grid grows from its card to where the post page puts it. It sets off at once towards
  // where it should end up (full width, under the header), without waiting for the page, and is nudged at the end
  // if the page put it elsewhere. Black from the first frame: a fade let the finished page show through.
  let pageTop = 101;   // where the picture starts on a post page: measured again on every one opened
  const grow = (tile) => {
    const pic = tile.querySelector('img'), from = tile.getBoundingClientRect(), img = new Image();
    img.src = pic.currentSrc || pic.src;
    const to = { left: 0, top: pageTop, width: innerWidth, height: innerWidth * (pic.naturalHeight / pic.naturalWidth || 1) };
    img.style.cssText = 'position:absolute;object-fit:cover;will-change:transform';
    place(img, to);
    const ov = document.createElement('div');
    ov.id = 'ig-grow-cover';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147482000;pointer-events:none;background:#000';
    ov.appendChild(img);
    document.body.appendChild(ov);
    const move = img.animate([fit(to, from, 0), fit(to, to, 0)], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
    const gone = () => { ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).onfinish = () => ov.remove(); };
    const t0 = Date.now(), home = location.pathname;
    let last = '', inside = false;
    (function wait() {
      if (location.pathname !== home) inside = true;
      else if (inside) { ov.remove(); return; }   // Back before the page was drawn
      if (Date.now() - t0 > 3000) { gone(); return; }
      const v = location.pathname.includes('/p/') && document.querySelector('article') && onScreen(false);
      const r = v && picture(v), now = r ? [r.left, r.top, r.width, r.height].map(Math.round).join() : '';
      if (!now || now !== last) { last = now; setTimeout(wait, 60); return; }   // until it holds still
      pageTop = r.top;
      move.finished.then(() => {
        if (now === [to.left, to.top, to.width, to.height].map(Math.round).join()) { gone(); return; }
        img.animate([fit(to, to, 0), fit(to, r, 0)], { duration: 120, easing: 'ease-out', fill: 'forwards' }).onfinish = gone;
      });
    })();
  };

  // Instagram has already taken the viewer (or post page) away when Back reaches the page, so a still of what is on
  // screen is kept while one opened from here is up.
  const still = document.createElement('canvas');
  setInterval(() => {
    const top = cards[cards.length - 1], reels = location.pathname.startsWith('/reels/');
    if (!top || location.pathname === top.path || !(reels || location.pathname.includes('/p/'))) return;
    const v = onScreen(reels);
    if (!v) return;
    const nw = v.videoWidth || v.naturalWidth, nh = v.videoHeight || v.naturalHeight, k = Math.min(1, 540 / nw);
    still.width = nw * k; still.height = nh * k;
    still.getContext('2d').drawImage(v, 0, 0, still.width, still.height);
    shot = picture(v);
    const tall = v.getBoundingClientRect().height;
    if (reels && tall > innerHeight * 0.8) viewHeight = tall;
  }, 250);

  // Leaving it (Back): the still shrinks into the card it opened from while it fades out.
  window.addEventListener('popstate', () => {
    const top = cards[cards.length - 1];
    if (!top || location.pathname !== top.path) return;
    cards.pop();
    const c = top.r, s = shot;
    shot = null;
    if (!s) return;
    const ov = document.createElement('div');
    ov.id = 'ig-close-cover';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147482000;pointer-events:none';
    const back = document.createElement('div');
    back.style.cssText = 'position:absolute;inset:0;background:#000';
    still.style.cssText = 'position:absolute;object-fit:cover;will-change:transform';
    place(still, s);
    ov.append(back, still);
    document.body.appendChild(ov);
    const root = document.documentElement;
    root.classList.add('ig-closing');
    back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
    const path = [fit(s, s, 0), fit(s, c, 12)];
    if (c.width > s.width * 0.85) {
      // as wide in the feed as in the viewer: it dips smaller on the way, or nothing would be seen to shrink
      const w = s.width * 0.7, h = s.height * 0.7;
      path.splice(1, 0, fit(s, { left: (innerWidth - w) / 2, top: (s.top + s.height / 2 + c.top + c.height / 2) / 2 - h / 2, width: w, height: h }, 16));
    }
    still.animate(path, { duration: 340, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'forwards' }).onfinish = () => {
      // landed: it melts into the video underneath, which has gone on playing meanwhile
      ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }).onfinish = () => { ov.remove(); root.classList.remove('ig-closing'); };
    };
  });

  // Back from a post or reel opened from a profile (or Explore): Instagram draws the page again at the top, so the
  // place is noted on the way out and put back. Held for a moment, as the grid and Instagram's own scroll come late.
  const spots = {};
  document.addEventListener('click', (e) => {
    if (location.pathname === '/' || !e.isTrusted) return;
    if (e.target.closest && e.target.closest('a[href*="/p/"], a[href*="/reel/"]')) spots[location.pathname] = scrollY;
  }, true);
  window.addEventListener('popstate', () => {
    const path = location.pathname, y = spots[path];
    if (y === undefined) return;
    delete spots[path];
    let touched = false, tries = 0;
    document.addEventListener('touchstart', () => { touched = true; }, { capture: true, passive: true, once: true });
    const back = setInterval(() => {
      if (touched || ++tries > 30 || location.pathname !== path) { clearInterval(back); return; }
      if (Math.abs(scrollY - y) > 2) scrollTo(0, y);
    }, 50);
  });

  document.addEventListener('click', (e) => {
    if (!e.isTrusted || /^\/(reels?|direct|stories)\//.test(location.pathname)) return;
    if (timer) { clearTimeout(timer); timer = 0; unpress(); return; }   // second tap: a double tap
    // a picture in a grid opens Instagram's post page as usual; only its card is noted, to close back into it
    const photo = e.target.closest && e.target.closest('a[href*="/p/"]');
    if (photo && location.pathname !== '/' && !photo.closest('article') && photo.querySelector('img')) {
      opened(photo.getBoundingClientRect());
      grow(photo);
      return;
    }
    // a video in a profile grid: straight to the viewer instead of Instagram's post page
    const tile = e.target.closest && e.target.closest('a[href*="/reel/"]');
    if (tile && location.pathname !== '/' && !tile.closest('article')) {
      e.preventDefault(); e.stopPropagation();
      const pic = tile.querySelector('img'), r = tile.getBoundingClientRect();
      openReel(codeOf(tile.getAttribute('href')),
        pic && pic.naturalWidth ? { src: pic.currentSrc || pic.src, rect: r, ratio: pic.naturalWidth / pic.naturalHeight } : null, r);
      return;
    }
    const v = videoAt(e.clientX, e.clientY);
    // Not a video inside a carousel (a list of slides): the reels viewer shows those slides as still pictures.
    if (!v || v.closest('li')) return;
    // Instagram lays its own pause button over the whole player, so only smaller buttons and links count
    const hit = e.target.closest && e.target.closest('button, a, [role="button"], [role="link"], input');
    if (hit) {
      const h = hit.getBoundingClientRect(), r = v.getBoundingClientRect();
      if (h.width < r.width * 0.9 || h.height < r.height * 0.9) return;
    }
    const link = v.closest('article').querySelector('a[href*="/reel/"], a[href*="/p/"]');
    const code = codeOf(link ? link.getAttribute('href') : location.pathname);
    if (!code) return;
    const from = picture(v), frame = cover(v);
    if (frame) frame.rect = from;
    unpress = press(v);
    timer = setTimeout(() => {
      timer = 0;
      unpress();
      openReel(code, frame, from);
    }, WAIT);
  }, true);
})();
