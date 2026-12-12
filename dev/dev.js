/* StoryStitcher Dev mode: the copy for trying out new mechanics, tile sets and kits before learners see them.
   Only the Dev pages (dev/index.html, dev/village.html) load this file; the real StoryStitcher never does.
   It must come straight after config.js. It:
   1. turns Dev mode on (window.TB_CONFIG.dev), so anything marked dev-only shows up,
   2. keeps Dev mode's saved projects, hearts and settings apart from the real ones in the same browser,
   3. sends games, hearts and sessions to Dev mode's own Village (the same Village script, asked with dev: 1,
      keeps them in a separate "Dev test games" folder), so nothing from Dev mode ever reaches the real Village,
   4. shows a DEV badge so the copy is never mistaken for the real thing. */
(function () {
  const C = (window.TB_CONFIG = window.TB_CONFIG || {}); C.dev = true;

  const P = "dev:", S = Storage.prototype, get = S.getItem, set = S.setItem, del = S.removeItem;
  S.getItem = function (k) { return get.call(this, P + k); };
  S.setItem = function (k, v) { return set.call(this, P + k, v); };
  S.removeItem = function (k) { return del.call(this, P + k); };
  if (window.indexedDB) { const open = indexedDB.open.bind(indexedDB); indexedDB.open = (name, v) => open(P + name, v); }

  const f = window.fetch.bind(window), home = (u) => String(u).split("?")[0];
  window.fetch = (input, init) => {
    const E = C.endpoint, url = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
    if (E && url && home(url) === home(E)) {
      if (init && init.method === "POST" && typeof init.body === "string") { try { const d = JSON.parse(init.body); d.dev = 1; init = { ...init, body: JSON.stringify(d) }; } catch (e) { } }
      else { const u = new URL(url, location.href); u.searchParams.set("dev", "1"); input = u.href; }
    }
    return f(input, init);
  };

  window.TBDev = { on: true, village: document.querySelector("base") ? "dev/village.html" : "village.html",
    real: { set: (store, k, v) => set.call(store, k, v), del: (store, k) => del.call(store, k) } }; /* the real app's saved things, e.g. to carry admin view out of Dev mode */

  // Unmistakable: a purple frame round the window, a striped purple header with a DEV MODE tag, an all-purple stripe, and a corner badge
  document.documentElement.classList.add("devmode");
  const css = document.createElement("style");
  css.textContent = `html.devmode header{background:repeating-linear-gradient(135deg,#f1eafe 0 16px,#e6dafd 16px 32px)!important}
html.devmode .weave span{background:#7c65dd!important}
html.devmode body::after{content:"";position:fixed;inset:0;border:5px solid #7c65dd;pointer-events:none;z-index:99998}
.dev-tag{flex:none;align-self:center;background:#7c65dd;color:#fff;font:800 13px/1 system-ui,sans-serif;letter-spacing:.1em;padding:7px 10px;border-radius:8px;white-space:nowrap;box-shadow:0 1px 0 #653e6e}
.dev-badge{position:fixed;left:12px;bottom:12px;z-index:99999;background:#7c65dd;color:#fff;font:800 12px/1.25 system-ui,sans-serif;padding:8px 11px;border-radius:9px;box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:none}
.dev-badge b{display:block;letter-spacing:.1em;font-size:13px}`;
  // Dev mode wears the purple brand colours where the real StoryStitcher wears teal (the deeper purples, so white text stays easy to read).
  // Piece colours (Player, Friend, Enemy...) stay as they are: learners tell pieces apart by them.
  const PURPLE = {"#217d94": "#6f4da7", "#325a7a": "#653e6e", "#35a097": "#7c65dd", "#a6cbd4": "#c4baf0", "#e9f2f4": "#f2f0fc", "#e4eff2": "#eeebfb", "#eff6f8": "#f6f4fd", "#edf5f6": "#f5f3fc", "#ebf6f5": "#f3f1fc", "#f8fbfc": "#fbfafe", "#fbfcfe": "#fcfcfe"};
  for (const st of document.querySelectorAll("style")) st.textContent = st.textContent.replace(/#[0-9a-f]{6}\b/gi, (h) => PURPLE[h.toLowerCase()] || h);
  document.head.appendChild(css);
  const badge = () => {
    if (document.querySelector(".dev-badge")) return;
    const b = document.createElement("div"); b.className = "dev-badge"; b.innerHTML = "<b>DEV MODE</b>Learners can't see this";
    b.title = "StoryStitcher Dev mode: new things being tried out. Games sent from here go to Dev mode's own Village.";
    document.body.appendChild(b); if (!/^Dev /.test(document.title)) document.title = "Dev · " + document.title;
    const h = document.querySelector("header h1"); if (h && !document.querySelector(".dev-tag")) { const t = document.createElement("span"); t.className = "dev-tag no-i18n"; t.textContent = "DEV MODE"; const at = h.parentElement.tagName === "HEADER" ? h : h.parentElement; at.after(t); }
  };
  if (document.body) badge(); else document.addEventListener("DOMContentLoaded", badge);
})();
