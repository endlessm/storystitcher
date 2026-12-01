/* The StoryStitcher village: every game sent from the workshop, each playing as a small live scene. Click one to play it
   full screen. New games arrive by themselves while the page is open. Facilitators can remove a game with their PIN. */
{
  "use strict";
  const $ = (id) => document.getElementById(id);
  const C = window.TB_CONFIG || {}, POLL = 8000, LIVE = !!C.endpoint;
  const games = new Map(); /* key (team + title) -> { id, team, title, created, votes, pkg, card, engine } */
  const seenIds = new Set();
  let since = 0, filter = "session", full = null, fullG = null, holdAll = false;
  try { since = +localStorage.getItem("tbv_since") || 0; } catch (e) { }
  // Workshops: each "New Workshop" starts one, with a name, and All Day shows each in its own section (kept on this screen).
  let shops = []; try { shops = JSON.parse(localStorage.getItem("tbv_workshops") || "[]") || []; } catch (e) { }
  if (!shops.length && since) shops = [{ label: "", start: since }]; /* a workshop started before they had names */
  const saveShops = () => { try { localStorage.setItem("tbv_workshops", JSON.stringify(shops)); localStorage.setItem("tbv_since", String(since)); } catch (e) { } };
  // Games a facilitator removed while the Village script couldn't delete files: kept off this screen.
  let hidden = new Set(); try { hidden = new Set(JSON.parse(localStorage.getItem("tbv_hidden") || "[]")); } catch (e) { }
  const hideHere = (id) => { hidden.add(id); try { localStorage.setItem("tbv_hidden", JSON.stringify([...hidden])); } catch (e) { } };
  // The facilitator PIN, checked here as well as by the script. Only its fingerprint is in this file, not the PIN.
  const PIN_HASH = "c49eb6bbc8b52fd28e99d42a7f29a3bd0c0f6bdf707fce1d10c6ccacc2e281d6";
  async function pinOk(pin) {
    try { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(pin).trim())); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") === PIN_HASH; }
    catch (e) { return false; }
  }
  const scriptSays = (o, fallback) => (o && o.error === "Unknown request." ? "The Village script can't do this yet. Ask whoever runs it to update it." : (o && o.error) || fallback);
  const tr = (s, v) => (window.TBi18n ? window.TBi18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const keyOf = (team, title) => (String(team || "").trim() + "|" + String(title || "").trim()).toLowerCase();
  const voted = (k) => { try { return localStorage.getItem("tbv_vote_" + k) === "1"; } catch (e) { return false; } };
  function fromHTML(html) { const m = /<script type="application\/json" id="tb-game">([\s\S]*?)<\/script>/.exec(html); if (!m) return null; try { return JSON.parse(m[1]); } catch (e) { return null; } }
  async function api(params) {
    const u = C.endpoint + "?" + new URLSearchParams({ ...params, code: C.code || "" }).toString();
    const r = await fetch(u, { redirect: "follow" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
  }
  const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
  // ---------- cards ----------
  const io = new IntersectionObserver((entries) => { for (const e of entries) { const g = e.target._g; if (g && g.engine) g.engine.pause(!e.isIntersecting); } }, { rootMargin: "100px" });
  function makeCard(g, fresh) {
    const d = document.createElement("div"); d.className = "card" + (fresh ? " arrive" : ""); d._g = g;
    const cv = document.createElement("canvas"); d.appendChild(cv);
    const pb = document.createElement("button"); pb.className = "play"; pb.setAttribute("aria-label", "Play " + (g.title || "this game")); pb.innerHTML = "<span>▶ Play</span>"; pb.onclick = () => openFull(g); d.appendChild(pb);
    const meta = document.createElement("div"); meta.className = "meta";
    const t = document.createElement("div"); t.className = "t"; const b = document.createElement("b"); b.textContent = g.title || tr("Untitled game"); if (g.title) b.className = "no-i18n"; /* teams' own titles and names stay as written */ const s = document.createElement("small"); s.textContent = tr("by {team}", { team: g.team || tr("a team") }); s.className = "no-i18n"; t.append(b, s);
    const h = document.createElement("button"); h.className = "heart" + (voted(g.vkey) ? " done" : ""); h.title = "Give this game a heart"; h.onclick = () => vote(g, h); g.heartEl = h; syncHeart(g);
    const x = document.createElement("button"); x.className = "del"; x.title = "Remove from the Village (facilitators)"; x.setAttribute("aria-label", "Remove " + (g.title || "this game") + " from the Village"); x.innerHTML = TRASH; x.onclick = () => askRemove(g);
    meta.append(t, h, x); d.appendChild(meta);
    const rv = document.createElement("div"); rv.className = "review"; const why = document.createElement("div"); why.className = "why"; g.whyEl = why;
    const ok = document.createElement("button"); ok.className = "ok"; ok.textContent = "Show in the Village"; ok.onclick = () => approve(g, ok); rv.append(why, ok); d.appendChild(rv); syncWhy(g);
    if (fresh) { const n = document.createElement("div"); n.className = "new"; n.textContent = "New!"; d.appendChild(n); setTimeout(() => n.remove(), 60000); }
    g.card = d; g.canvas = cv; return d;
  }
  function syncWhy(g) { if (g.whyEl) g.whyEl.textContent = "Held: " + ((g.why && g.why.length) ? g.why.join(", ") : "checking every game"); }
  function syncHeart(g) { if (g.heartEl) { g.heartEl.textContent = "♥ " + (g.votes || 0); g.heartEl.classList.toggle("done", voted(g.vkey)); } }
  async function vote(g, el) {
    if (voted(g.vkey)) return; try { localStorage.setItem("tbv_vote_" + g.vkey, "1"); } catch (e) { }
    g.votes = (g.votes || 0) + 1; syncHeart(g);
    if (LIVE) try { const r = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "vote", code: C.code || "", key: g.vkey }) }); const o = await r.json(); if (o && o.ok && o.votes != null) { g.votes = o.votes; syncHeart(g); } } catch (e) { }
  }
  function render() {
    const grid = $("grid"), list = [...games.values()].filter((g) => g.pkg && !g.held && (filter === "all" || g.created >= since)).sort((a, b) => b.created - a.created);
    const n = (k) => tr(k === 1 ? "{n} game" : "{n} games", { n: k }), cur = shops[shops.length - 1];
    $("count").textContent = (filter === "session" && cur && cur.label ? cur.label + " · " : "") + n(list.length);
    let nodes = list.map((g) => g.card);
    if (filter === "all" && shops.length) { /* All Day: the newest workshop first, each with its own heading */
      nodes = []; const ends = shops.map((w, i) => (shops[i + 1] ? shops[i + 1].start : Infinity));
      for (let i = shops.length - 1; i >= 0; i--) { const mine = list.filter((g) => g.created >= shops[i].start && g.created < ends[i]); nodes.push(head(shops[i], mine.length), ...mine.map((g) => g.card)); }
      const early = list.filter((g) => g.created < shops[0].start); if (early.length) nodes.push(head(null, early.length), ...early.map((g) => g.card));
    }
    const want = new Set(nodes);
    for (const el of [...grid.querySelectorAll(".card, .wsHead")]) if (!want.has(el)) { el.remove(); }
    nodes.forEach((el, i) => { if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i] || null); });
    $("empty").style.display = list.length ? "none" : "";
    if (!list.length && !grid.contains($("empty"))) grid.appendChild($("empty"));
    renderReview();
  }
  const heads = new Map();
  function head(w, count) {
    const k = w ? w.start : 0; let d = heads.get(k);
    if (!d) { d = document.createElement("div"); d.className = "wsHead"; const b = document.createElement("b"), s = document.createElement("span"); d.append(b, s);
      if (w) { const x = document.createElement("button"); x.className = "del"; x.title = "Remove this workshop (facilitators)"; x.innerHTML = TRASH; x.onclick = () => askRemoveShop(w); d.append(x); }
      heads.set(k, d); }
    const b = d.firstChild; if (d.querySelector(".del")) d.querySelector(".del").setAttribute("aria-label", tr("Remove this workshop") + ": " + (w.label || "")); if (w && w.label) { b.textContent = w.label; b.className = "no-i18n"; } else { b.className = ""; b.textContent = w ? tr("Workshop from {time}", { time: new Date(w.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }) : tr("Before the first workshop"); }
    d.children[1].textContent = tr(count === 1 ? "{n} game" : "{n} games", { n: count }); return d;
  }
  function renderReview() {
    const box = $("revList"), held = [...games.values()].filter((g) => g.pkg && g.held).sort((a, b) => a.created - b.created);
    for (const el of [...box.querySelectorAll(".card")]) if (!held.includes(el._g)) el.remove();
    held.forEach((g, i) => { if (box.children[i] !== g.card) box.insertBefore(g.card, box.children[i] || null); });
    $("revEmpty").style.display = held.length ? "none" : "";
    const b = $("bRev"); b.textContent = held.length ? held.length + " to check" : holdAll ? "Checking every game" : "Checks"; b.classList.toggle("warn", held.length > 0);
    $("revAll").checked = holdAll;
  }
  async function addGame(meta, html, fresh) {
    if (hidden.has(meta.id)) return; const pkg = fromHTML(html); if (!pkg) return;
    /* a game is known by its own id, so two teams' games never replace each other even with the same names; a newer copy of the same game does */
    const key = pkg.gid ? "g:" + pkg.gid : keyOf(meta.team || pkg.team, meta.title || pkg.title), old = games.get(key);
    if (old && old.created > meta.created) return; /* we already have a newer copy of this game */
    if (old) { if (old.engine) old.engine.stop(); io.unobserve(old.card); old.card.remove(); }
    /* hearts go to the script under the same key as always: team | title */
    const g = { key, vkey: keyOf(meta.team || pkg.team, meta.title || pkg.title), id: meta.id, team: meta.team || pkg.team, title: meta.title || pkg.title, created: meta.created || Date.now(), votes: meta.votes || (old && old.votes) || 0, held: !!meta.held, why: meta.why, pkg };
    try { await window.TBPlay.load(pkg); } catch (e) { return; }
    games.set(key, g); makeCard(g, fresh); render();
    g.engine = window.TBPlay.create(g.canvas, pkg, { mode: "attract", fps: 12, lang: window.TBi18n && window.TBi18n.lang }); io.observe(g.card);
  }
  function dropGame(g) {
    if (fullG === g) closeFull();
    if (g.engine) g.engine.stop(); io.unobserve(g.card); g.card.remove(); games.delete(g.key); render();
  }
  // ---------- remove a game (facilitators, with the PIN set in the Apps Script) ----------
  let pending = null, pinMem = "";
  try { pinMem = sessionStorage.getItem("tbv_pin") || ""; } catch (e) { }
  // Removing a workshop takes away its section and name; its games stay in the Village, in the workshop before it.
  function askRemoveShop(w) {
    pending = { shop: w }; $("mDelT").textContent = "Remove this workshop?";
    $("mDelWhat").textContent = "“" + (w.label || tr("Workshop from {time}", { time: new Date(w.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })) + "” and its heading leave All Day. Its games stay in the Village and join the workshop before it.";
    $("mDelPin").value = ""; $("mDelErr").textContent = ""; $("mDel").classList.add("on"); $("mDelPin").focus();
  }
  function askRemove(g) {
    $("mDelT").textContent = "Remove this game?";
    pending = g; $("mDelWhat").textContent = "“" + (g.title || "Untitled game") + "” by " + (g.team || "a team") + " will disappear from the Village. The file goes to the Drive bin, so it can be brought back.";
    $("mDelPin").value = ""; $("mDelErr").textContent = ""; $("mDel").classList.add("on"); $("mDelPin").focus(); /* the PIN is typed every time */
  }
  function closeRemove() { pending = null; $("mDel").classList.remove("on"); }
  async function doRemove() {
    const g = pending; if (!g) return; const pin = $("mDelPin").value.trim();
    if (g.shop) { /* a workshop: only this screen keeps workshops, so the PIN is checked here */
      if (!pin) { $("mDelErr").textContent = "Type the facilitator PIN."; $("mDelPin").focus(); return; }
      if (!(await pinOk(pin))) { $("mDelErr").textContent = "That PIN isn't right."; $("mDelPin").select(); return; }
      shops = shops.filter((x) => x !== g.shop); heads.delete(g.shop.start);
      since = shops.length ? shops[shops.length - 1].start : 0; saveShops(); unlocked(pin); closeRemove(); render(); return;
    }
    if (!pin) { $("mDelErr").textContent = "Type the facilitator PIN."; $("mDelPin").focus(); return; }
    if (!(await pinOk(pin))) { $("mDelErr").textContent = "That PIN isn't right."; $("mDelPin").select(); return; }
    if (!LIVE) { closeRemove(); dropGame(g); return; } /* sample games only live on this screen */
    $("mDelGo").disabled = true; $("mDelErr").textContent = "Removing…";
    try {
      const r = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "delete", code: C.code || "", pin, id: g.id }) });
      const o = await r.json();
      if (o && o.ok) { unlocked(pin); closeRemove(); dropGame(g); }
      else if (o && o.error === "wrong-pin") { $("mDelErr").textContent = "The Village script has a different PIN. Ask whoever runs it to set it to the facilitator PIN."; }
      else if (o && o.error === "Unknown request.") { /* the script can't delete files yet: keep it off this screen */
        unlocked(pin); closeRemove(); hideHere(g.id); dropGame(g);
        $("banner").textContent = "Removed from this screen. The Village script can't delete files yet, so it stays in the Drive folder and on other screens."; $("banner").classList.add("on"); setTimeout(() => $("banner").classList.remove("on"), 9000);
      }
      else $("mDelErr").textContent = (o && o.error) || "Couldn't remove it. Try again.";
    } catch (e) { $("mDelErr").textContent = "Can't reach the Village folder. Check the connection and try again."; }
    $("mDelGo").disabled = false;
  }
  $("mDelNo").onclick = closeRemove; $("mDelGo").onclick = doRemove;
  $("mDelPin").addEventListener("keydown", (e) => { if (e.key === "Enter") doRemove(); });
  $("mDel").addEventListener("click", (e) => { if (e.target === $("mDel")) closeRemove(); });
  // ---------- games waiting for a check (facilitators) ----------
  const post = async (body) => { const r = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ code: C.code || "", ...body }) }); return r.json(); };
  function lockReview(msg) { pinMem = ""; try { sessionStorage.removeItem("tbv_pin"); } catch (e) { } $("revLock").style.display = ""; $("revAll").disabled = true; $("revErr").textContent = msg || ""; }
  function unlocked(pin) { pinMem = pin; try { sessionStorage.setItem("tbv_pin", pin); } catch (e) { } $("revLock").style.display = "none"; $("revAll").disabled = false; $("revErr").textContent = ""; }
  function openReview() { if (pinMem) unlocked(pinMem); else lockReview(); renderReview(); $("mRev").classList.add("on"); if (!pinMem) $("revPin").focus(); }
  async function unlock() {
    const pin = $("revPin").value.trim(); if (!pin) { $("revErr").textContent = "Type the facilitator PIN."; return; }
    if (await pinOk(pin)) unlocked(pin); else lockReview("That PIN isn't right.");
  }
  async function approve(g, btn) {
    if (!pinMem) { openReview(); return; }
    if (!LIVE) { g.held = false; render(); return; }
    btn.disabled = true; btn.textContent = "Letting it in…";
    try { const o = await post({ action: "approve", pin: pinMem, id: g.id }); if (o && o.ok) { g.held = false; render(); } else if (o && o.error === "wrong-pin") lockReview("That PIN isn't right."); else alertRev(scriptSays(o, "Couldn't do that. Try again.")); }
    catch (e) { alertRev("Can't reach the Village folder right now."); }
    btn.disabled = false; btn.textContent = "Show in the Village";
  }
  function alertRev(msg) { $("revLock").style.display = ""; $("revErr").textContent = msg; }
  $("revAll").onchange = async (e) => {
    const on = e.target.checked; if (!pinMem) { e.target.checked = holdAll; return; }
    if (!LIVE) { holdAll = on; renderReview(); return; }
    try { const o = await post({ action: "holdall", pin: pinMem, on }); if (o && o.ok) { holdAll = !!o.holdAll; renderReview(); } else { e.target.checked = holdAll; if (o && o.error === "wrong-pin") lockReview("That PIN isn't right."); else alertRev(scriptSays(o, "Couldn't do that. Try again.")); } }
    catch (err) { e.target.checked = holdAll; alertRev("Can't reach the Village folder right now."); }
  };
  $("bRev").onclick = openReview; $("revClose").onclick = () => $("mRev").classList.remove("on"); $("revUnlock").onclick = unlock;
  $("revPin").addEventListener("keydown", (e) => { if (e.key === "Enter") unlock(); });
  $("mRev").addEventListener("click", (e) => { if (e.target === $("mRev")) $("mRev").classList.remove("on"); });
  // ---------- live: the event's Drive folder ----------
  let first = true, busy = false;
  async function poll() {
    if (busy) return; busy = true;
    try {
      const out = await api({ action: "list" }); if (!out || !out.ok) throw new Error((out && out.error) || "list");
      $("banner").classList.remove("on");
      /* a game removed on any screen (or from the Drive folder) leaves every screen */
      const live = new Set(out.games.map((m) => m.id));
      for (const g of [...games.values()]) if (g.id && !live.has(g.id)) dropGame(g);
      const fresh = out.games.filter((m) => !seenIds.has(m.id) && !hidden.has(m.id)).sort((a, b) => a.created - b.created);
      holdAll = !!out.holdAll; let moved = false;
      for (const m of out.games) { const g = [...games.values()].find((x) => x.id === m.id); if (!g) continue;
        if (m.votes != null && m.votes !== g.votes) { g.votes = Math.max(g.votes, m.votes); syncHeart(g); }
        if (!!m.held !== !!g.held) { g.held = !!m.held; g.why = m.why; syncWhy(g); moved = true; } }
      if (moved) render(); else renderReview();
      for (const m of fresh) {
        seenIds.add(m.id);
        try { const r = await api({ action: "get", id: m.id }); if (r && r.ok) await addGame(m, r.html, !first); } catch (e) { seenIds.delete(m.id); }
      }
      first = false;
    } catch (e) { $("banner").textContent = "Can't reach the Village folder right now. Games will appear when the connection comes back."; $("banner").classList.add("on"); }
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
    $("full").classList.add("on"); const pkg = { ...g.pkg }; fullG = g;
    full = window.TBPlay.create($("fullcv"), pkg, { mode: "play", lang: window.TBi18n && window.TBi18n.lang }); $("fullcv").focus();
  }
  function closeFull() { if (!full) return; full.stop(); full = null; fullG = null; $("full").classList.remove("on"); for (const x of games.values()) if (x.engine) x.engine.pause(false); }
  $("fullBack").onclick = closeFull;
  $("fullRemove").onclick = () => { if (fullG) askRemove(fullG); };
  addEventListener("keydown", (e) => { if (e.key === "Escape") { if ($("mWs").classList.contains("on")) closeWs(); else if ($("mDel").classList.contains("on")) closeRemove(); else if (full) closeFull(); else $("mRev").classList.remove("on"); } });
  // ---------- controls ----------
  const setFilter = (f) => { filter = f; $("fSession").classList.toggle("on", f === "session"); $("fAll").classList.toggle("on", f === "all"); render(); };
  $("fSession").onclick = () => setFilter("session"); $("fAll").onclick = () => setFilter("all");
  $("bNew").onclick = () => { $("wsLabel").value = ""; $("wsErr").textContent = ""; $("mWs").classList.add("on"); $("wsLabel").focus(); };
  const closeWs = () => $("mWs").classList.remove("on");
  function startShop() {
    const label = $("wsLabel").value.trim(); if (!label) { $("wsErr").textContent = "Give the workshop a name."; $("wsLabel").focus(); return; }
    since = Date.now(); shops.push({ label, start: since }); saveShops(); closeWs(); setFilter("session");
  }
  $("wsGo").onclick = startShop; $("wsNo").onclick = closeWs;
  $("wsLabel").addEventListener("keydown", (e) => { if (e.key === "Enter") startShop(); });
  $("mWs").addEventListener("click", (e) => { if (e.target === $("mWs")) closeWs(); });
  $("bFs").onclick = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { } };
  renderReview();
  if (LIVE) { poll(); setInterval(poll, POLL); } else samples();
}
