/* Counts a visit to this page for the admin view counts (stats.html). It sends only the page name and whether this
   browser is new or new today: no names, no games, nothing that identifies anyone. Does nothing without an endpoint. */
(function () {
  const C = window.TB_CONFIG || {};
  if (!C.endpoint || !window.fetch) return;
  const page = document.documentElement.getAttribute("data-page") || "editor";
  const today = new Date().toISOString().slice(0, 10);
  let fresh = 0, day = 0;
  try {
    const k = "tb_seen_" + page, last = localStorage.getItem(k);
    if (!last) fresh = 1;
    if (last !== today) { day = 1; localStorage.setItem(k, today); }
  } catch (e) { day = 1; }
  try {
    fetch(C.endpoint, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "view", code: C.code || "", page: page, fresh: fresh, day: day }) }).catch(function () { });
  } catch (e) { }
})();
