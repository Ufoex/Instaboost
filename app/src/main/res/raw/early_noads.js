// Runs before the page's own scripts (document start), only when the ad blocker is on. Instagram sends the feed as JSON
// (XHR to /graphql/query) where an ad is a list item with an `ad` object instead of `media`:
//   {"node":{"media":null,"ad":{"ad_id":"..."}}}
// In the reels viewer the ads are not in the list at all: Instagram asks for them apart and injects them at the
// positions it is told (xdt_injected_reels_units.ad_media_items[], each with client_gap_rules.target_insertion_position).
// That list is emptied, so nothing is injected. Those items are dropped from the response before Instagram reads it, so an ad is never drawn. Hiding it afterwards
// (adblock.js) leaves a gap and changing its height breaks Instagram's virtual list when swiping fast. adblock.js stays
// as the fallback for what is left. The first posts of the feed come inside the page itself, in <script type="application/
// json" data-sjs> blocks that Instagram reads when it starts: those are cleaned as soon as the parser inserts them.
(function() {
  if (window.__igNoAds) return;
  var stats = window.__igNoAds = { dropped: 0, parsed: 0 };
  var proto = XMLHttpRequest.prototype;
  var textGet = Object.getOwnPropertyDescriptor(proto, 'responseText').get;
  var respGet = Object.getOwnPropertyDescriptor(proto, 'response').get;
  var open = proto.open;

  // Remove every list item whose node is an ad, wherever the lists are (the query name changes between pages).
  var strip = function(o, keep) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      for (var i = o.length - 1; i >= 0; i--) {
        var it = o[i];
        if (it && it.node && typeof it.node === 'object' && it.node.ad) {
          if (keep) it.node.ad = null; else o.splice(i, 1);
          stats.dropped++;
        } else strip(it, keep);
      }
      return;
    }
    if (Array.isArray(o.ad_media_items) && o.ad_media_items.length) { stats.dropped += o.ad_media_items.length; o.ad_media_items.length = 0; }
    for (var k in o) strip(o[k], keep);
  };
  var cache = { src: null, out: null };
  var filter = function(text) {
    if (typeof text !== 'string' || (text.indexOf('"ad":{') < 0 && text.indexOf('"ad_media_items"') < 0)) return text;   // nothing to remove: untouched
    if (cache.src === text) return cache.out;
    var out = text;
    try { var j = JSON.parse(text); strip(j); out = JSON.stringify(j); stats.parsed++; } catch (e) { out = text; }
    cache.src = text; cache.out = out;
    return out;
  };

  // The blocks of data inside the page: cleaned once they are complete (they parse as JSON), before Instagram reads them.
  var scan = function(el) {
    if (!el || el.__ibNoAds || el.tagName !== 'SCRIPT' || !el.hasAttribute('data-sjs') || !/json/.test(el.type)) return;
    var t = el.textContent, j;
    if (!t) return;
    try { j = JSON.parse(t); } catch (e) { return; }                                   // not all here yet: wait for the rest
    el.__ibNoAds = true;
    if (t.indexOf('"ad":{') < 0 && t.indexOf('"ad_media_items"') < 0) return;
    var before = stats.dropped;
    strip(j, false);
    if (stats.dropped > before) {
      var out = JSON.stringify(j);
      // Instagram checks the block against data-content-len: keep the length with spaces (valid JSON)
      el.textContent = out.length < t.length ? out + new Array(t.length - out.length + 1).join(' ') : out;
    }
  };
  new MutationObserver(function(ms) {
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      scan(m.target.nodeType === 1 ? m.target : m.target.parentElement);
      for (var k = 0; k < m.addedNodes.length; k++) { var n = m.addedNodes[k]; scan(n.nodeType === 1 ? n : n.parentElement); }
    }
  }).observe(document, { childList: true, subtree: true, characterData: true });

  proto.open = function(method, url) {
    var xhr = this;
    if (typeof url === 'string' && (url.indexOf('/graphql/query') >= 0 || url.indexOf('/api/graphql') >= 0)) {
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: function() { return filter(textGet.call(xhr)); } });
      Object.defineProperty(xhr, 'response', { configurable: true, get: function() {
        var r = respGet.call(xhr);
        if (xhr.responseType === '' || xhr.responseType === 'text') return filter(r);
        if (xhr.responseType === 'json' && r && typeof r === 'object') { strip(r); }
        return r;
      } });
    }
    return open.apply(this, arguments);
  };
})();
