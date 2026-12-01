/* The StoryStitcher village: every game sent from the workshop, each playing as a small live scene. Click one to play it
   full screen. New games arrive by themselves while the page is open. */
{
  "use strict";
  const $ = (id) => document.getElementById(id);
  const C = window.TB_CONFIG || {}, POLL = 8000, LIVE = !!C.endpoint;
  const games = new Map(); /* key (team + title) -> { id, team, title, created, votes, pkg, card, engine } */
  const seenIds = new Set();
  let since = 0, filter = "session", full = null;
  try { since = +localStorage.getItem("tbv_since") || 0; } catch (e) { }
  const tr = (s, v) => (window.TBi18n ? window.TBi18n.t(s, v) : s);
  if (C.event) $("sub").textContent = "The StoryStitcher village · " + C.event;
  const keyOf = (team, title) => (String(team || "").trim() + "|" + String(title || "").trim()).toLowerCase();
  const voted = (k) => { try { return localStorage.getItem("tbv_vote_" + k) === "1"; } catch (e) { return false; } };
  function fromHTML(html) { const m = /<script type="application\/json" id="tb-game">([\s\S]*?)<\/script>/.exec(html); if (!m) return null; try { return JSON.parse(m[1]); } catch (e) { return null; } }
  async function api(params) {
    const u = C.endpoint + "?" + new URLSearchParams({ ...params, code: C.code || "" }).toString();
    const r = await fetch(u, { redirect: "follow" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
  }
  // ---------- cards ----------
  const io = new IntersectionObserver((entries) => { for (const e of entries) { const g = e.target._g; if (g && g.engine) g.engine.pause(!e.isIntersecting); } }, { rootMargin: "100px" });
  function makeCard(g, fresh) {
    const d = document.createElement("div"); d.className = "card" + (fresh ? " arrive" : ""); d._g = g;
    const cv = document.createElement("canvas"); d.appendChild(cv);
    const pb = document.createElement("button"); pb.className = "play"; pb.setAttribute("aria-label", "Play " + (g.title || "this game")); pb.innerHTML = "<span>▶ Play</span>"; pb.onclick = () => openFull(g); d.appendChild(pb);
    const meta = document.createElement("div"); meta.className = "meta";
    const t = document.createElement("div"); t.className = "t"; const b = document.createElement("b"); b.textContent = g.title || tr("Untitled game"); if (g.title) b.className = "no-i18n"; /* teams' own titles and names stay as written */ const s = document.createElement("small"); s.textContent = tr("by {team}", { team: g.team || tr("a team") }); s.className = "no-i18n"; t.append(b, s);
    const h = document.createElement("button"); h.className = "heart" + (voted(g.vkey) ? " done" : ""); h.title = "Give this game a heart"; h.onclick = () => vote(g, h); g.heartEl = h; syncHeart(g);
    meta.append(t, h); d.appendChild(meta);
    if (fresh) { const n = document.createElement("div"); n.className = "new"; n.textContent = "New!"; d.appendChild(n); setTimeout(() => n.remove(), 60000); }
    g.card = d; g.canvas = cv; return d;
  }
  function syncHeart(g) { if (g.heartEl) { g.heartEl.textContent = "♥ " + (g.votes || 0); g.heartEl.classList.toggle("done", voted(g.vkey)); } }
  async function vote(g, el) {
    if (voted(g.vkey)) return; try { localStorage.setItem("tbv_vote_" + g.vkey, "1"); } catch (e) { }
    g.votes = (g.votes || 0) + 1; syncHeart(g);
    if (LIVE) try { const r = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "vote", code: C.code || "", key: g.vkey }) }); const o = await r.json(); if (o && o.ok && o.votes != null) { g.votes = o.votes; syncHeart(g); } } catch (e) { }
  }
  function render() {
    const grid = $("grid"), list = [...games.values()].filter((g) => g.pkg && (filter === "all" || g.created >= since)).sort((a, b) => b.created - a.created);
    $("count").textContent = list.length + (list.length === 1 ? " game" : " games");
    const want = new Set(list.map((g) => g.card));
    for (const el of [...grid.querySelectorAll(".card")]) if (!want.has(el)) { el.remove(); }
    list.forEach((g, i) => { if (grid.children[i] !== g.card) grid.insertBefore(g.card, grid.children[i] || null); });
    $("empty").style.display = list.length ? "none" : "";
    if (!list.length && !grid.contains($("empty"))) grid.appendChild($("empty"));
  }
  async function addGame(meta, html, fresh) {
    const pkg = fromHTML(html); if (!pkg) return;
    /* a game is known by its own id, so two teams' games never replace each other even with the same names; a newer copy of the same game does */
    const key = pkg.gid ? "g:" + pkg.gid : keyOf(meta.team || pkg.team, meta.title || pkg.title), old = games.get(key);
    if (old && old.created > meta.created) return; /* we already have a newer copy of this game */
    if (old) { if (old.engine) old.engine.stop(); io.unobserve(old.card); old.card.remove(); }
    /* hearts go to the script under the same key as always: team | title */
    const g = { key, vkey: keyOf(meta.team || pkg.team, meta.title || pkg.title), id: meta.id, team: meta.team || pkg.team, title: meta.title || pkg.title, created: meta.created || Date.now(), votes: meta.votes || (old && old.votes) || 0, pkg };
    try { await window.TBPlay.load(pkg); } catch (e) { return; }
    games.set(key, g); makeCard(g, fresh); render();
    g.engine = window.TBPlay.create(g.canvas, pkg, { mode: "attract", fps: 12, lang: window.TBi18n && window.TBi18n.lang }); io.observe(g.card);
  }
  // ---------- live: the event's Drive folder ----------
  let first = true, busy = false;
  async function poll() {
    if (busy) return; busy = true;
    try {
      const out = await api({ action: "list" }); if (!out || !out.ok) throw new Error((out && out.error) || "list");
      $("banner").classList.remove("on");
      const fresh = out.games.filter((m) => !seenIds.has(m.id)).sort((a, b) => a.created - b.created);
      for (const m of out.games) { const g = [...games.values()].find((x) => x.id === m.id); if (g && m.votes != null && m.votes !== g.votes) { g.votes = Math.max(g.votes, m.votes); syncHeart(g); } }
      for (const m of fresh) {
        seenIds.add(m.id);
        try { const r = await api({ action: "get", id: m.id }); if (r && r.ok) await addGame(m, r.html, !first); } catch (e) { seenIds.delete(m.id); }
      }
      first = false;
    } catch (e) { $("banner").textContent = "Can't reach the village folder right now. Games will appear when the connection comes back."; $("banner").classList.add("on"); }
    busy = false;
  }
  // ---------- sample games, when sending isn't switched on yet ----------
  async function samples() {
    $("banner").textContent = "Showing sample games. Sending isn't switched on in this copy yet, so learners' games won't appear here."; $("banner").classList.add("on");
    filter = "all"; $("fAll").classList.add("on"); $("fSession").classList.remove("on");
    try {
      const list = await (await fetch("samples/manifest.json")).json();
      for (const s of list) { try { const html = await (await fetch("samples/" + s.file)).text(); await addGame({ id: s.file, team: s.team, title: s.title, created: Date.now() - (s.ago || 0) * 60000, votes: s.votes || 0 }, html, false); } catch (e) { } }
    } catch (e) { }
  }
  // ---------- full screen play ----------
  async function openFull(g) {
    for (const x of games.values()) if (x.engine) x.engine.pause(true);
    $("fullTitle").textContent = g.title || tr("Untitled game"); $("fullTeam").textContent = tr("by {team}", { team: g.team || tr("a team") });
    $("full").classList.add("on"); const pkg = { ...g.pkg };
    full = window.TBPlay.create($("fullcv"), pkg, { mode: "play", lang: window.TBi18n && window.TBi18n.lang }); $("fullcv").focus();
  }
  function closeFull() { if (!full) return; full.stop(); full = null; $("full").classList.remove("on"); for (const x of games.values()) if (x.engine) x.engine.pause(false); }
  $("fullBack").onclick = closeFull;
  addEventListener("keydown", (e) => { if (e.key === "Escape" && full) closeFull(); });
  // ---------- controls ----------
  const setFilter = (f) => { filter = f; $("fSession").classList.toggle("on", f === "session"); $("fAll").classList.toggle("on", f === "all"); render(); };
  $("fSession").onclick = () => setFilter("session"); $("fAll").onclick = () => setFilter("all");
  $("bNew").onclick = () => { since = Date.now(); try { localStorage.setItem("tbv_since", String(since)); } catch (e) { } setFilter("session"); };
  $("bFs").onclick = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { } };
  if (LIVE) { poll(); setInterval(poll, POLL); } else samples();
}
