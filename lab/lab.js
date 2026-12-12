/* StoryStitcher Lab: the copy for trying out new mechanics, tile sets and kits before learners see them.
   Only the lab pages (lab/index.html, lab/village.html) load this file; the real StoryStitcher never does.
   It must come straight after config.js. It:
   1. turns lab mode on (window.TB_CONFIG.lab), so anything marked lab-only shows up,
   2. keeps the lab's saved projects, hearts and settings apart from the real ones in the same browser,
   3. sends games, hearts and sessions to the lab's own Village (the same Village script, asked with lab: 1,
      keeps them in a separate "Lab test games" folder), so nothing from the lab ever reaches the real Village,
   4. shows a LAB badge so the copy is never mistaken for the real thing. */
(function () {
  const C = (window.TB_CONFIG = window.TB_CONFIG || {}); C.lab = true;

  const P = "lab:", S = Storage.prototype, get = S.getItem, set = S.setItem, del = S.removeItem;
  S.getItem = function (k) { return get.call(this, P + k); };
  S.setItem = function (k, v) { return set.call(this, P + k, v); };
  S.removeItem = function (k) { return del.call(this, P + k); };
  if (window.indexedDB) { const open = indexedDB.open.bind(indexedDB); indexedDB.open = (name, v) => open(P + name, v); }

  const f = window.fetch.bind(window), home = (u) => String(u).split("?")[0];
  window.fetch = (input, init) => {
    const E = C.endpoint, url = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
    if (E && url && home(url) === home(E)) {
      if (init && init.method === "POST" && typeof init.body === "string") { try { const d = JSON.parse(init.body); d.lab = 1; init = { ...init, body: JSON.stringify(d) }; } catch (e) { } }
      else { const u = new URL(url, location.href); u.searchParams.set("lab", "1"); input = u.href; }
    }
    return f(input, init);
  };

  window.TBLab = { on: true, village: document.querySelector("base") ? "lab/village.html" : "village.html",
    real: { set: (store, k, v) => set.call(store, k, v), del: (store, k) => del.call(store, k) } }; /* the real app's saved things, e.g. to carry admin view out of the Lab */

  const badge = () => {
    if (document.querySelector(".lab-badge")) return;
    const b = document.createElement("div"); b.className = "lab-badge"; b.textContent = "LAB";
    b.title = "StoryStitcher Lab: new things being tried out. Games sent from here go to the lab's own Village.";
    b.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:99999;background:#7c65dd;color:#fff;font:800 12px/1 system-ui,sans-serif;letter-spacing:.12em;padding:7px 10px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:none";
    document.body.appendChild(b); if (!/^Lab /.test(document.title)) document.title = "Lab · " + document.title;
  };
  if (document.body) badge(); else document.addEventListener("DOMContentLoaded", badge);
})();
