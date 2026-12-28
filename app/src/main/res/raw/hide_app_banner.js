// Close Instagram's "Use app" bar above the tab bar.
(function() {
  // Known class (fast, no JS cost once the style is in) ...
  const style = document.createElement('style');
  style.textContent = 'div._acc8._abpk{display:none!important}';
  document.documentElement.appendChild(style);

  // ... and a fallback for when the obfuscated classes change: a short fixed bar whose
  // button reads "Use app" / "Open app" in the usual languages.
  const TEXT = /^(usar|use|open|abrir|utiliser|ouvrir|app)\b.*\b(app|aplicaci|application)/i;
  const sweep = () => {
    document.querySelectorAll('button').forEach(b => {
      if (!TEXT.test(b.textContent.trim())) return;
      for (let p = b.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
        if (getComputedStyle(p).position !== 'fixed') continue;
        // hidden first so it never shows, then closed with its own X (the role=button with the icon)
        p.style.display = 'none';
        const x = [...p.querySelectorAll('[role="button"]')].find(el => el.querySelector('svg'));
        if (x && !x.__igClosed) { x.__igClosed = true; x.click(); }
        return;
      }
    });
  };
  sweep();
  // Once per frame, before it is painted. Not "after a quiet moment": a playing video keeps changing the page.
  let pending = 0;
  new MutationObserver(() => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; sweep(); }); })
    .observe(document.body, { childList: true, subtree: true });
})();
