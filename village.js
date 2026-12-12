/* The StoryStitcher village: every game sent from the workshop, each playing as a small live scene. Click one to play it
   full screen. New games arrive by themselves while the page is open. Facilitators can remove a game with their PIN. */
{
  "use strict";
  const $ = (id) => document.getElementById(id);
  const C = window.TB_CONFIG || {}, POLL = 8000, LIVE = !!C.endpoint;
  let thumbsReady = false, thumbsSupported = false;
  const adminNote = { held: 0, cap: "" }; /* shown on the Admin button: games to check, and how far previews have got */
  function adminLabel() { const ab = document.getElementById("bAdmin"); if (!ab) return; const tr2 = (s) => (window.TBi18n ? window.TBi18n.t(s) : s);
    ab.textContent = tr2("Admin") + (adminNote.cap ? " · " + adminNote.cap : "");
    if (adminNote.held) { const n = document.createElement("span"); n.className = "badge"; n.textContent = adminNote.held; n.title = tr2("Games waiting for a check"); ab.appendChild(n); } }
  const games = new Map(); /* key (team + title) -> { id, team, title, created, votes, pkg, card, engine } */
  const seenIds = new Set();
  let filter = "all", full = null, fullG = null, holdAll = false;
  try { if (localStorage.getItem("tbv_view") === "session") filter = "session"; } catch (e) { }
  // Sessions: the admin starts one before each group. They're kept by the Village script, so every screen has the same ones;
  // a game belongs to the newest session started before it arrived, and games from before any session are in General.
  let sessions = []; try { sessions = JSON.parse(localStorage.getItem("tbv_sessions") || "[]") || []; } catch (e) { }
  const setSessions = (list) => { sessions = (list || []).slice().sort((a, b) => a.start - b.start); try { localStorage.setItem("tbv_sessions", JSON.stringify(sessions)); } catch (e) { } };
  // Previews: kept on this screen too, so they show the moment the page opens; the script's copy refreshes them.
  let thumbMap = {};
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
  function projectFromHTML(html) { const m = /<script type="application\/json" id="tb-project">([\s\S]*?)<\/script>/.exec(html || ""); if (!m) return null; try { return JSON.parse(m[1]); } catch (e) { return null; } } /* the editable project, in games sent since remixing began */
  function fromHTML(html) { const m = /<script type="application\/json" id="tb-game">([\s\S]*?)<\/script>/.exec(html); if (!m) return null; try { return JSON.parse(m[1]); } catch (e) { return null; } }
  async function api(params) {
    const u = C.endpoint + "?" + new URLSearchParams({ ...params, code: C.code || "" }).toString();
    const r = await fetch(u, { redirect: "follow" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
  }
  let thumbsBusy = false, lastThumbs = 0;
  function markThumbsReady() { if (thumbsReady) return; thumbsReady = true; for (const g of games.values()) { if (g.card && !g.thumb) { try { io.unobserve(g.card); io.observe(g.card); } catch (e) { } } } }
  async function loadThumbs() {
    if (!LIVE) { markThumbsReady(); return; }
    if (thumbsBusy) return; thumbsBusy = true; lastThumbs = Date.now();
    try {
      const o = await api({ action: "thumbs" });   /* GET: an older backend just returns the game list (no .thumbs), never a write */
      if (o && o.thumbs) { thumbsSupported = true; thumbMap = o.thumbs; cache.put("__thumbs", o.thumbs); for (const g of games.values()) { const th = g.id && o.thumbs[g.id]; if (th && th !== g.thumb) { g.thumb = th; showThumb(g); } } }
    } catch (e) { }
    thumbsBusy = false; markThumbsReady();
  }
  // Browser cache: a game package never changes (a re-upload is a new id), so once fetched it lives in IndexedDB.
  const cache = (function () {
    let dbp = null;
    function open() {
      if (dbp) return dbp;
      dbp = new Promise((res) => { try { const rq = indexedDB.open("tbv-cache", 1);
        rq.onupgradeneeded = () => { try { rq.result.createObjectStore("pkgs"); } catch (e) { } };
        rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); } catch (e) { res(null); } });
      return dbp;
    }
    return {
      async get(id) { try { const db = await open(); if (!db) return null; return await new Promise((res) => { const r = db.transaction("pkgs", "readonly").objectStore("pkgs").get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch (e) { return null; } },
      put(id, val) { try { open().then((db) => { if (db) db.transaction("pkgs", "readwrite").objectStore("pkgs").put(val, id); }); } catch (e) { } }
    };
  })();
  const inflight = {};
  async function fetchPkgHtml(id) {
    let html = await cache.get(id); if (html) return html;
    if (inflight[id]) return inflight[id];
    inflight[id] = (async () => { const r = await api({ action: "get", id }); if (!r || !r.ok || !r.html) return null; cache.put(id, r.html); return r.html; })();
    try { return await inflight[id]; } finally { delete inflight[id]; }
  }
  let warmed = false;
  function warmCache() {
    if (warmed) return; warmed = true;
    setTimeout(() => { const ids = [...games.values()].map((g) => g.id).filter(Boolean); let i = 0;
      const worker = async () => { while (i < ids.length) { const id = ids[i++]; try { await fetchPkgHtml(id); } catch (e) { } } };
      worker(); worker(); /* gentle: two at a time, in the background */
    }, 2500);
  }
  const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
  // ---------- cards ----------
  const io = new IntersectionObserver((entries) => { for (const e of entries) { const g = e.target._g; if (!g || g.thumb || !thumbsReady) continue;
    if (e.isIntersecting) { if (!g.engine) loadGame(g); else g.engine.pause(false); }
    else if (g.engine) g.engine.pause(true); } }, { rootMargin: "300px" });
  function showThumb(g) { if (!g.thumbImg || !g.thumb) return; g.thumbImg.src = g.thumb; g.thumbImg.hidden = false; if (g.canvas) g.canvas.hidden = true; if (g.card) g.card.classList.remove("waiting"); if (g.engine) { g.engine.stop(); g.engine = null; } }
  function makeCard(g, fresh) {
    const d = document.createElement("div"); d.className = "card waiting" + (fresh ? " arrive" : ""); d._g = g;
    const cv = document.createElement("canvas"); d.appendChild(cv);
    const im = document.createElement("img"); im.className = "thumb"; im.alt = ""; im.hidden = true; d.appendChild(im);
    const pb = document.createElement("button"); pb.className = "play"; pb.setAttribute("aria-label", "Play " + (g.title || "this game")); pb.innerHTML = "<span>▶ Play</span>"; pb.onclick = () => openFull(g); d.appendChild(pb);
    const meta = document.createElement("div"); meta.className = "meta";
    const t = document.createElement("div"); t.className = "t"; const b = document.createElement("b"); b.textContent = g.title || tr("Untitled game"); if (g.title) b.className = "no-i18n"; /* teams' own titles and names stay as written */ const s = document.createElement("small"); s.textContent = tr("by {team}", { team: g.team || tr("a team") }); s.className = "no-i18n"; t.append(b, s);
    const h = document.createElement("button"); h.className = "heart" + (voted(g.vkey) ? " done" : ""); h.title = "Give this game a heart"; h.onclick = () => vote(g, h); g.heartEl = h; syncHeart(g);
    const x = document.createElement("button"); x.className = "del"; x.title = "Remove from the Village (facilitators)"; x.setAttribute("aria-label", "Remove " + (g.title || "this game") + " from the Village"); x.innerHTML = TRASH; x.onclick = () => askRemove(g);
    const btns = [];
    if (LIVE && g.id) { /* share it, or remix it in StoryStitcher: small, on the picture's corner, clear of the names */
      const sh = document.createElement("button"); sh.className = "mini"; sh.title = tr("Share this game"); sh.setAttribute("aria-label", tr("Share") + " " + (g.title || tr("this game"))); sh.innerHTML = SHARE; sh.onclick = () => shareGame(g);
      const rx = document.createElement("button"); rx.className = "mini rx"; rx.hidden = !canRemix(g); rx.title = tr("Remix this game in StoryStitcher"); rx.setAttribute("aria-label", tr("Remix") + " " + (g.title || tr("this game"))); rx.innerHTML = REMIX; rx.onclick = () => remixGame(g);
      btns.push(sh, rx);
    }
    if (btns.length) { const cb = document.createElement("div"); cb.className = "cardbtns"; cb.append(...btns); d.appendChild(cb); }
    meta.append(t, h, x); d.appendChild(meta);
    const rv = document.createElement("div"); rv.className = "review"; const why = document.createElement("div"); why.className = "why"; g.whyEl = why;
    const ok = document.createElement("button"); ok.className = "ok"; ok.textContent = "Show in the Village"; ok.onclick = () => approve(g, ok); rv.append(why, ok); d.appendChild(rv); syncWhy(g);
    if (fresh) { const n = document.createElement("div"); n.className = "new"; n.textContent = "New!"; d.appendChild(n); setTimeout(() => n.remove(), 60000); }
    g.card = d; g.canvas = cv; g.thumbImg = im; if (g.thumb) showThumb(g); return d;
  }
  function syncWhy(g) { if (g.whyEl) g.whyEl.textContent = "Held: " + ((g.why && g.why.length) ? g.why.join(", ") : "checking every game"); }
  function syncHeart(g) { if (g.heartEl) { g.heartEl.textContent = "♥ " + (g.votes || 0); g.heartEl.classList.toggle("done", voted(g.vkey)); } }
  async function vote(g, el) {
    if (voted(g.vkey)) return; try { localStorage.setItem("tbv_vote_" + g.vkey, "1"); } catch (e) { }
    g.votes = (g.votes || 0) + 1; syncHeart(g);
    if (LIVE) try { const r = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "vote", code: C.code || "", key: g.vkey }) }); const o = await r.json(); if (o && o.ok && o.votes != null) { g.votes = o.votes; syncHeart(g); } } catch (e) { }
  }
  function render() {
    const grid = $("grid"), list = [...games.values()].filter((g) => !g.held).sort((a, b) => b.created - a.created);
    const n = (k) => tr(k === 1 ? "{n} game" : "{n} games", { n: k });
    $("count").textContent = n(list.length);
    let nodes = list.map((g) => g.card);
    if (filter === "session") { /* General first, then each session, newest first */
      /* a session runs until the next one starts, or until its own end (a session filed afterwards for an earlier event) */
      nodes = []; const ss = sessions, ends = ss.map((w, i) => Math.min(ss[i + 1] ? ss[i + 1].start : Infinity, w.end || Infinity));
      const inS = (g) => ss.findIndex((w, i) => g.created >= w.start && g.created < ends[i]);
      const general = list.filter((g) => inS(g) < 0);
      if (general.length || !ss.length) nodes.push(head(null, general.length), ...general.map((g) => g.card));
      for (let i = ss.length - 1; i >= 0; i--) { const mine = list.filter((g) => inS(g) === i); nodes.push(head(ss[i], mine.length), ...mine.map((g) => g.card)); }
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
    const k = w ? w.id || w.start : "general"; let d = heads.get(k);
    if (!d) { d = document.createElement("div"); d.className = "wsHead" + (w ? "" : " general"); const b = document.createElement("b"), sp = document.createElement("span"); d.append(b, sp);
      if (w) { const x = document.createElement("button"); x.className = "del"; x.title = "Remove this session (admin)"; x.innerHTML = TRASH; x.onclick = () => askRemoveShop(w); d.append(x); }
      heads.set(k, d); }
    const b = d.firstChild;
    if (w) { const when = new Date(w.start).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }); b.textContent = w.label || tr("Session from {time}", { time: when }); b.className = w.label ? "no-i18n" : ""; d.querySelector(".del").setAttribute("aria-label", tr("Remove this session") + ": " + (w.label || "")); }
    else { b.className = ""; b.textContent = tr("General"); }
    d.children[1].textContent = tr(count === 1 ? "{n} game" : "{n} games", { n: count }) + (w && w.label ? " · " + new Date(w.start).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "");
    return d;
  }
  function renderReview() {
    const box = $("revList"), held = [...games.values()].filter((g) => g.held).sort((a, b) => a.created - b.created);
    for (const el of [...box.querySelectorAll(".card")]) if (!held.includes(el._g)) el.remove();
    held.forEach((g, i) => { if (box.children[i] !== g.card) box.insertBefore(g.card, box.children[i] || null); });
    $("revEmpty").style.display = held.length ? "none" : "";
    const b = $("bRev"), lb = b.querySelector("b") || b; lb.textContent = held.length ? tr("{n} to check", { n: held.length }) : holdAll ? tr("Checking every game") : tr("Checks"); b.classList.toggle("warn", held.length > 0);
    adminNote.held = held.length; adminLabel();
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
    games.set(key, g); makeCard(g, fresh); render();
    io.observe(g.card);
  }
  // Fetch a game's full package (and build its preview engine) only when needed - on scroll or on tap.
  async function loadGame(g) {
    if (g.thumb || g.engine || g.loading) return; g.loading = true;
    try {
      if (!g.pkg) { const html = await fetchPkgHtml(g.id); if (!html) throw 0; const pkg = fromHTML(html); if (!pkg) throw 0; g.pkg = pkg; }
      await window.TBPlay.load(g.pkg);
      // A game with no preview yet gets one now, shared with every screen, so nobody waits for "Make previews".
      const url = await snapQueue(g.pkg);
      if (url && !g.thumb) { g.thumb = url; thumbMap[g.id] = url; cache.put("__thumbs", thumbMap); showThumb(g);
        if (LIVE && g.id && thumbsSupported) fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "thumb", code: C.code || "", id: g.id, thumb: url }) }).catch(() => { }); }
      else if (!g.thumb && g.card && g.card.isConnected && g.canvas && !g.engine) { g.engine = window.TBPlay.create(g.canvas, g.pkg, { mode: "attract", fps: 12, lang: window.TBi18n && window.TBi18n.lang }); g.card.classList.remove("waiting"); }
    } catch (e) { }
    g.loading = false;
  }
  // One preview at a time, so a screenful of new games doesn't draw them all at once.
  let snapChain = Promise.resolve();
  function snapQueue(pkg) { const job = snapChain.then(() => snapGame(pkg).catch(() => null)); snapChain = job.then(() => null, () => null); return job; }
  // Build or refresh a card from the list metadata alone (no package yet).
  function ensureCard(meta, fresh) {
    if (hidden.has(meta.id)) return;
    const key = keyOf(meta.team, meta.title); let g = games.get(key);
    if (!g && meta.id) { const old = [...games.values()].find((x) => x.id === meta.id); if (old) { applyRename(old, meta.team, meta.title); g = old; } } /* renamed on another screen */
    if (g) {
      if ((meta.created || 0) < g.created) return;
      g.id = meta.id; if (meta.created) g.created = meta.created;
      if (meta.votes != null && meta.votes !== g.votes) { g.votes = Math.max(g.votes || 0, meta.votes); syncHeart(g); }
      if (!!meta.held !== !!g.held) { g.held = !!meta.held; g.why = meta.why; syncWhy(g); }
      if (meta.thumb && meta.thumb !== g.thumb) { g.thumb = meta.thumb; showThumb(g); }
      return;
    }
    g = { key, vkey: key, id: meta.id, team: meta.team, title: meta.title, created: meta.created || Date.now(), votes: meta.votes || 0, held: !!meta.held, why: meta.why, thumb: meta.thumb || (meta.id && thumbMap[meta.id]) || null, pkg: null };
    games.set(key, g); makeCard(g, fresh); io.observe(g.card);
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
    pending = { shop: w }; $("mDelT").textContent = tr("Remove this session?");
    $("mDelWhat").textContent = "“" + (w.label || tr("Session from {time}", { time: new Date(w.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })) + "” " + tr("and its heading go from every screen. Its games stay in the Village and join the session before it (or General).");
    delPinField(); $("mDelErr").textContent = ""; $("mDel").classList.add("on"); (admin ? $("mDelGo") : $("mDelPin")).focus();
  }
  function askRemove(g) {
    $("mDelT").textContent = "Remove this game?";
    pending = g; $("mDelWhat").textContent = "“" + (g.title || "Untitled game") + "” by " + (g.team || "a team") + " will disappear from the Village. The file goes to the Drive bin, so it can be brought back.";
    delPinField(); $("mDelErr").textContent = ""; $("mDel").classList.add("on"); (admin ? $("mDelGo") : $("mDelPin")).focus();
  }
  // In admin view the PIN was typed once to unlock it, so the remove box only asks to confirm.
  function delPinField() { const show = !admin; $("mDelPin").value = admin ? pinMem : ""; $("mDelPin").style.display = show ? "" : "none"; const lb = document.querySelector('label[for="mDelPin"]'); if (lb) lb.style.display = show ? "" : "none"; }
  function closeRemove() { pending = null; $("mDel").classList.remove("on"); }
  async function doRemove() {
    const g = pending; if (!g) return; const pin = $("mDelPin").value.trim();
    if (g.shop) { /* a session: removed on the Village script, so it goes from every screen */
      if (!pin) { $("mDelErr").textContent = "Type the facilitator PIN."; $("mDelPin").focus(); return; }
      if (!(await pinOk(pin))) { $("mDelErr").textContent = "That PIN isn't right."; $("mDelPin").select(); return; }
      $("mDelGo").disabled = true; $("mDelErr").textContent = tr("Removing…");
      try { const o = await post({ action: "unsession", pin, id: g.shop.id });
        if (o && o.ok) { setSessions(o.sessions); heads.delete(g.shop.id); unlocked(pin); closeRemove(); render(); }
        else $("mDelErr").textContent = o && o.error === "wrong-pin" ? "That PIN isn't right." : scriptSays(o, "Couldn't remove it. Try again.");
      } catch (e) { $("mDelErr").textContent = "Can't reach the Village folder. Check the connection and try again."; }
      $("mDelGo").disabled = false; return;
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
  // A preview picture of a game: drawn at full size (the world is 1536 x 896), then shrunk in clean steps so the pixel
  // art stays sharp. Drawn directly rather than waiting for the browser to animate, so a background tab can't leave it black.
  const TW = 384, TH = 224;
  function blankish(cv) { const x = cv.getContext("2d"), d = x.getImageData(0, 0, cv.width, cv.height).data; let n = 0, s = 0, s2 = 0;
    for (let i = 0; i < d.length; i += 4 * 37) { const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; s += v; s2 += v * v; n++; }
    const m = s / n; return s2 / n - m * m < 60; /* nearly one flat colour */ }
  async function snapGame(pkg) {
    const cap = document.createElement("canvas"); cap.width = 1536; cap.height = 896;
    cap.style.cssText = "position:fixed;left:-20000px;top:0;width:1536px;height:896px;pointer-events:none";
    document.body.appendChild(cap);
    let eng = null;
    try {
      await window.TBPlay.load(pkg);
      eng = window.TBPlay.create(cap, pkg, { mode: "attract", fps: 12, lang: window.TBi18n && window.TBi18n.lang });
      try { eng.pause(true); } catch (e) { }
      const half = document.createElement("canvas"), out = document.createElement("canvas"); half.width = 768; half.height = 448; out.width = TW; out.height = TH;
      for (let tries = 0; tries < 3; tries++) {
        for (let k = 0; k < 6 + tries * 12; k++) eng.frame(1 / 12);
        await new Promise((r) => setTimeout(r, 60 + tries * 300)); eng.frame(1 / 12); /* pictures that were still decoding */
        const hx = half.getContext("2d"), ox = out.getContext("2d"); hx.imageSmoothingEnabled = ox.imageSmoothingEnabled = true; hx.imageSmoothingQuality = ox.imageSmoothingQuality = "high";
        hx.drawImage(cap, 0, 0, 768, 448); ox.fillStyle = "#161c2e"; ox.fillRect(0, 0, TW, TH); ox.drawImage(half, 0, 0, TW, TH);
        if (!blankish(out)) { let url = out.toDataURL("image/webp", 0.82); if (!url.startsWith("data:image/webp")) url = out.toDataURL("image/jpeg", 0.86); return url; }
      }
      return null;
    } finally { try { eng && eng.stop(); } catch (e) { } try { cap.remove(); } catch (e) { } }
  }
  window.TBVillageSnap = snapGame;
  async function captureThumbs(btn) {
    const all = [...games.values()].filter((g) => g.id);
    if (!all.length) return;
    let done = 0, made = 0, blank = 0;
    for (const g of all) {
      done++; if (btn) btn.textContent = "Capturing " + done + "/" + all.length;
      try {
        if (!g.pkg) { const html = await fetchPkgHtml(g.id); if (!html) continue; const p = fromHTML(html); if (!p) continue; g.pkg = p; }
        const thumb = await snapGame(g.pkg); if (!thumb) { blank++; continue; } /* never replace a preview with a blank one */
        const r = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "thumb", code: C.code || "", id: g.id, thumb }) });
        const o = await r.json().catch(() => null);
        if (o && o.ok) { made++; g.thumb = thumb; showThumb(g); }
      } catch (e) { }
    }
    if (btn) { const bt = $("bThumbs"); if (bt) bt.disabled = false; btn.textContent = "Previews made (" + made + ")" + (blank ? " · " + blank + " blank skipped" : ""); setTimeout(() => { btn.textContent = tr("Make previews"); }, 8000); }
  }
  $("bRev").onclick = () => { $("mAdmin").classList.remove("on"); openReview(); }; $("revClose").onclick = () => $("mRev").classList.remove("on"); $("revUnlock").onclick = unlock;
  $("revPin").addEventListener("keydown", (e) => { if (e.key === "Enter") unlock(); });
  $("mRev").addEventListener("click", (e) => { if (e.target === $("mRev")) $("mRev").classList.remove("on"); });
  // ---------- live: the event's Drive folder ----------
  async function pool(items, n, fn) { let i = 0; const next = async () => { while (i < items.length) { const m = items[i++]; await fn(m); } }; await Promise.all(Array.from({ length: Math.min(n, items.length) }, next)); }
  let first = true, busy = false;
  async function poll() {
    if (busy) return; busy = true;
    try {
      const out = await api({ action: "list" }); if (!out || !out.ok) throw new Error((out && out.error) || "list");
      $("banner").classList.remove("on");
      /* a game removed on any screen (or from the Drive folder) leaves every screen */
      const live = new Set(out.games.map((m) => m.id));
      for (const g of [...games.values()]) if (g.id && !live.has(g.id)) dropGame(g);
      holdAll = !!out.holdAll; if (Array.isArray(out.sessions)) setSessions(out.sessions);
      for (const m of out.games) { const isFresh = !first && !seenIds.has(m.id) && !hidden.has(m.id); seenIds.add(m.id); ensureCard(m, isFresh); }
      render();
      try { localStorage.setItem("tbv_list", JSON.stringify(out.games.map((m) => ({ id: m.id, team: m.team, title: m.title, created: m.created, votes: m.votes, held: m.held, why: m.why, thumb: m.thumb })))); } catch (e) { }
      /* previews for games that arrived since: at most once a minute (the whole set is a few MB) */
      if (!first && Date.now() - lastThumbs > 60000 && [...games.values()].some((g) => g.id && !g.thumb && !g.held)) loadThumbs();
      first = false; openWanted();
    } catch (e) { $("banner").textContent = "Can't reach the Village folder right now. Games will appear when the connection comes back."; $("banner").classList.add("on"); }
    busy = false;
  }
  // ---------- sample games, when sending isn't switched on yet ----------
  async function samples() {
    $("banner").textContent = "Showing sample games. Sending isn't switched on in this copy yet, so learners' games won't appear here."; $("banner").classList.add("on");
    filter = "all"; $("fAll").classList.add("on"); $("fSession").classList.remove("on");
    try {
      const list = await (await fetch("samples/manifest.json")).json();
      await pool(list, 5, async (s) => { try { const html = await (await fetch("samples/" + s.file)).text(); await addGame({ id: s.file, team: s.team, title: s.title, created: Date.now() - (s.ago || 0) * 60000, votes: s.votes || 0 }, html, false); } catch (e) { } });
    } catch (e) { }
  }
  // ---------- full screen play ----------
  // A game's new name: its card, its place in the list, and the title card when it's played.
  function applyRename(g, team, title) {
    const key = keyOf(team, title); if (g.key !== key) { games.delete(g.key); g.key = key; g.vkey = key; games.set(key, g); }
    g.team = team; g.title = title;
    if (g.pkg) { g.pkg = { ...g.pkg, title, team }; }
    if (g.card) { const b = g.card.querySelector(".t b"), sm = g.card.querySelector(".t small"); if (b) b.textContent = title || tr("Untitled game"); if (sm) sm.textContent = tr("by {team}", { team: team || tr("a team") });
      const x = g.card.querySelector(".del"); if (x) x.setAttribute("aria-label", "Remove " + (title || "this game") + " from the Village"); }
    syncHeart(g);
  }
  async function openFull(g) {
    if (!g.pkg) { try { const html = await fetchPkgHtml(g.id); if (html) { const p = fromHTML(html); if (p) g.pkg = p; } } catch (e) { } }
    if (!g.pkg) return;
    try { await window.TBPlay.load(g.pkg); } catch (e) { return; } /* a card may still be loading the same game: wait for its pictures */
    for (const x of games.values()) if (x.engine) x.engine.pause(true);
    $("fullTitle").textContent = g.title || tr("Untitled game"); $("fullTeam").textContent = tr("by {team}", { team: g.team || tr("a team") });
    $("fullRemix").hidden = !canRemix(g); $("fullShare").hidden = !(LIVE && g.id); $("fullLoad").hidden = true; if (full) { full.stop(); full = null; }
    $("full").classList.add("on"); const pkg = { ...g.pkg }; fullG = g;
    full = window.TBPlay.create($("fullcv"), pkg, { mode: "play", lang: window.TBi18n && window.TBi18n.lang }); $("fullcv").focus();
  }
  // ---------- sharing, saving and remixing a game ----------
  const SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  const REMIX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3l4 4-4 4"/><path d="M3 11V9a2 2 0 0 1 2-2h16"/><path d="M7 21l-4-4 4-4"/><path d="M21 13v2a2 2 0 0 1-2 2H3"/></svg>';
  /* games sent before 12 Dec 2026 (10:45 UTC) hold only the finished game, not its scenes and pieces, so they can't be remixed */
  const REMIX_FROM = Date.UTC(2026, 11, 12, 10, 45);
  const canRemix = (g) => !!(g && g.id && (g.created || 0) >= REMIX_FROM);
  const linkOf = (g) => location.href.split("#")[0] + "#play=" + encodeURIComponent(g.id); /* in Dev mode, links stay in the Dev Village */
  const fileName = (g) => ((g.team || "team") + "-" + (g.title || "game")).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() + ".html";
  let shareG = null, qrLib = null;
  const loadQR = () => qrLib || (qrLib = new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"; s.onload = () => ok(window.qrcode); s.onerror = no; document.head.appendChild(s); }));
  async function shareGame(g) {
    const url = linkOf(g), title = g.title || tr("Untitled game"), text = tr("Play “{title}” by {team}, made with Threadbare StoryStitcher", { title, team: g.team || tr("a team") });
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title, text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } } /* phones and tablets: their own share sheet */
    shareG = g; $("shT").textContent = tr("Share “{title}”", { title }); $("shLink").value = url; $("shMsg").textContent = ""; $("shQR").innerHTML = ""; $("mShare").classList.add("on"); setTimeout(() => $("shCopy").focus(), 30);
    try { const qr = (await loadQR())(0, "M"); qr.addData(url); qr.make(); const im = new Image(); im.alt = tr("QR code: scan it to play on a phone"); im.src = qr.createDataURL(5, 8); $("shQR").appendChild(im); } catch (e) { $("shQR").textContent = ""; }
  }
  const closeShare = () => { $("mShare").classList.remove("on"); shareG = null; };
  $("shCopy").onclick = async () => { const v = $("shLink").value; try { await navigator.clipboard.writeText(v); } catch (e) { $("shLink").select(); try { document.execCommand("copy"); } catch (e2) { } } $("shMsg").textContent = tr("Link copied. Paste it anywhere to share the game."); };
  $("shLink").onfocus = () => $("shLink").select();
  $("shDone").onclick = closeShare; $("mShare").onclick = (e) => { if (e.target === $("mShare")) closeShare(); };
  $("shSave").onclick = () => { if (shareG) saveGame(shareG); };
  // Save the game: its one file, which plays in any browser, even without the internet
  async function saveGame(g) {
    const html = await fetchPkgHtml(g.id).catch(() => null); if (!html) { note(tr("Couldn't get that game. Check the connection and try again.")); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], { type: "text/html" })); a.download = fileName(g); document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  // Remix: StoryStitcher opens in a new tab with the game's project, as a new game of the remixing team's own
  async function remixGame(g) {
    const html = await fetchPkgHtml(g.id).catch(() => null); if (!html) { note(tr("Couldn't get that game. Check the connection and try again.")); return; }
    const project = projectFromHTML(html);
    if (!project) { note(tr("This game was made before remixing was possible, so it can't be remixed. Games sent from now on can be.")); return; }
    try { localStorage.setItem("tb_remix", JSON.stringify({ project, from: { title: g.title || "", team: g.team || "", id: g.id } })); } catch (e) { note(tr("This game is too big to remix on this computer.")); return; }
    window.open(window.TBDev ? "dev/#remix" : "index.html#remix", "_blank");
  }
  function note(msg) { $("noteMsg").textContent = msg; $("mNote").classList.add("on"); setTimeout(() => $("noteOk").focus(), 30); }
  $("noteOk").onclick = () => $("mNote").classList.remove("on");
  $("fullShare").onclick = () => { if (fullG) shareGame(fullG); };
  $("fullRemix").onclick = () => { if (fullG) remixGame(fullG); };
  // A shared link (…#play=id) opens that game once the Village knows its games
  let wantPlay = (/#play=([^&]+)/.exec(location.hash) || [])[1]; wantPlay = wantPlay && decodeURIComponent(wantPlay);
  const gone = () => note(tr("That game isn't in the Village right now. It may be waiting to be checked, or it was taken out."));
  /* a shared link goes straight to its game: the player opens at once, over the Village, and the game loads into it */
  async function openDirect() {
    const id = wantPlay; $("fullTitle").textContent = tr("Opening the game…"); $("fullTeam").textContent = ""; $("fullShare").hidden = $("fullRemix").hidden = $("fullRemove").hidden = true;
    $("fullLoad").hidden = false; $("full").classList.add("on");
    let p = null; try { const html = await fetchPkgHtml(id); p = html && fromHTML(html); if (p) await window.TBPlay.load(p); } catch (e) { p = null; }
    if (wantPlay !== id || !$("full").classList.contains("on")) return; /* closed meanwhile, or the Village already opened it */
    if (!p) { if (!first) { wantPlay = null; closeFull(true); gone(); } return; }
    const real = [...games.values()].find((x) => x.id === id);
    if (real && real.held && !admin) { wantPlay = null; closeFull(true); gone(); return; }
    const g = real || { id, title: p.title || "", team: p.team || "", created: p.made ? Date.parse(p.made) : 0 };
    g.pkg = g.pkg || p; if (real || !first) wantPlay = null; $("fullRemove").hidden = false; openFull(g);
  }
  /* once the Village knows its games: the linked game is checked against them (still there, and not held) */
  function openWanted() {
    if (!wantPlay) return; const g = [...games.values()].find((x) => x.id === wantPlay);
    if (!g || (g.held && !admin)) { wantPlay = null; closeFull(true); gone(); return; }
    if (fullG && fullG.id === g.id) { wantPlay = null; if (fullG !== g) { g.pkg = g.pkg || fullG.pkg; fullG = g; $("fullRemix").hidden = !canRemix(g); $("fullTitle").textContent = g.title || tr("Untitled game"); $("fullTeam").textContent = tr("by {team}", { team: g.team || tr("a team") }); } return; }
    if (!$("fullLoad").hidden) return; /* still loading: openDirect finishes it */
    wantPlay = null; openFull(g);
  }
  function closeFull(force) { if (!full && !force) return; if (full) full.stop(); full = null; fullG = null; $("full").classList.remove("on"); $("fullLoad").hidden = true; $("fullRemove").hidden = false;
    if (location.hash.startsWith("#play=")) history.replaceState(null, "", location.pathname + location.search); for (const x of games.values()) if (x.engine) x.engine.pause(false); }
  $("fullBack").onclick = () => closeFull(true);
  $("fullRemove").onclick = () => { if (fullG) askRemove(fullG); };
  addEventListener("keydown", (e) => { if (e.key === "Escape") { if ($("mNote").classList.contains("on")) $("mNote").classList.remove("on"); else if ($("mShare").classList.contains("on")) closeShare(); else if ($("mRen").classList.contains("on")) closeRename(); else if ($("mAdmin").classList.contains("on")) closeAdmin(); else if ($("mWs").classList.contains("on")) closeWs(); else if ($("mDel").classList.contains("on")) closeRemove(); else if (full) closeFull($("full").classList.contains("on")); else $("mRev").classList.remove("on"); } });
  // ---------- admin view: the facilitator tools, behind the PIN ----------
  let admin = false; try { admin = sessionStorage.getItem("tbv_admin") === "1" && !!pinMem; } catch (e) { }
  function setAdmin(on) {
    admin = !!on; document.body.classList.toggle("admin", admin); $("bAdmin").classList.toggle("on", admin);
    try { if (admin) sessionStorage.setItem("tbv_admin", "1"); else sessionStorage.removeItem("tbv_admin"); } catch (e) { }
    $("admLock").hidden = admin; $("admTools").hidden = !admin;
  }
  function openAdmin() { $("admPin").value = ""; $("admErr").textContent = ""; setAdmin(admin); $("mAdmin").classList.add("on"); (admin ? $("admClose") : $("admPin")).focus(); }
  const closeAdmin = () => $("mAdmin").classList.remove("on");
  async function adminUnlock() {
    const pin = $("admPin").value.trim(); if (!pin) { $("admErr").textContent = "Type the admin PIN."; $("admPin").focus(); return; }
    if (!(await pinOk(pin))) { $("admErr").textContent = "That PIN isn't right."; $("admPin").select(); return; }
    unlocked(pin); setAdmin(true); $("bNew").focus();
  }
  $("bAdmin").onclick = openAdmin; $("admGo").onclick = adminUnlock; $("admNo").onclick = closeAdmin; $("admClose").onclick = closeAdmin;
  $("admOff").onclick = () => { setAdmin(false); closeAdmin(); };
  $("admPin").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); adminUnlock(); } });
  $("mAdmin").addEventListener("click", (e) => { if (e.target === $("mAdmin")) closeAdmin(); });
  setAdmin(admin);
  // While previews are being made, the Admin button shows how far it has got.
  { const tb = $("bThumbs"); new MutationObserver(() => { const t = (tb.querySelector("b") || tb).textContent; adminNote.cap = /^Capturing|^Previews made|blank/.test(t) ? t : ""; adminLabel(); }).observe(tb, { childList: true, characterData: true, subtree: true }); }
  // ---------- rename games (admin) ----------
  function renderRename() {
    const box = $("renList"), q = $("renQ").value.trim().toLowerCase(); box.textContent = "";
    const list = [...games.values()].filter((g) => g.id).sort((a, b) => b.created - a.created).filter((g) => !q || ((g.title || "") + " " + (g.team || "")).toLowerCase().includes(q));
    if (!list.length) { const p = document.createElement("p"); p.textContent = tr("No games match."); box.append(p); return; }
    for (const g of list.slice(0, 200)) {
      const row = document.createElement("div"); row.className = "ren";
      const im = g.thumb ? Object.assign(document.createElement("img"), { src: g.thumb, alt: "" }) : Object.assign(document.createElement("div"), { className: "noimg" });
      const f = (lab, val, max) => { const w = document.createElement("div"), l = document.createElement("label"), i = document.createElement("input"); l.textContent = tr(lab); i.value = val || ""; i.maxLength = max; i.className = "no-i18n"; w.append(l, i); return [w, i]; };
      const [wt, it] = f("Game name", g.title, 40), [wm, im2] = f("Team", g.team, 30);
      const go = document.createElement("button"); go.className = "go"; go.textContent = tr("Save"); go.disabled = true;
      const msg = document.createElement("div"); msg.className = "msg";
      const dirty = () => { go.disabled = !it.value.trim() || (it.value.trim() === (g.title || "") && im2.value.trim() === (g.team || "")); };
      it.oninput = im2.oninput = () => { dirty(); msg.textContent = ""; msg.className = "msg"; };
      const save = async () => {
        if (go.disabled) return; const title = it.value.trim(), team = im2.value.trim() || g.team || "";
        const other = games.get(keyOf(team, title)); if (other && other !== g) { msg.className = "msg err"; msg.textContent = tr("Another game already has that name and team."); return; }
        go.disabled = true; msg.className = "msg"; msg.textContent = tr("Saving…");
        try { const o = await post({ action: "rename", pin: pinMem, id: g.id, title, team });
          if (o && o.ok) { applyRename(g, o.team, o.title); it.value = o.title; im2.value = o.team; msg.textContent = tr("Saved."); render(); }
          else { msg.className = "msg err"; msg.textContent = o && o.error === "wrong-pin" ? tr("That PIN isn't right.") : (o && o.error) || tr("Couldn't rename it. Try again."); dirty(); }
        } catch (e) { msg.className = "msg err"; msg.textContent = tr("Can't reach the Village folder. Check the connection and try again."); dirty(); }
      };
      go.onclick = save; for (const i of [it, im2]) i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } });
      row.append(im, wt, wm, go, msg); box.append(row);
    }
  }
  function openRename() { if (!LIVE) return; $("mAdmin").classList.remove("on"); $("renQ").value = ""; renderRename(); $("mRen").classList.add("on"); $("renQ").focus(); }
  const closeRename = () => $("mRen").classList.remove("on");
  $("bRename").onclick = openRename; $("renClose").onclick = closeRename; $("renQ").oninput = renderRename;
  $("mRen").addEventListener("click", (e) => { if (e.target === $("mRen")) closeRename(); });
  // ---------- controls ----------
  const setFilter = (f) => { filter = f; $("fSession").classList.toggle("on", f === "session"); $("fAll").classList.toggle("on", f === "all"); try { localStorage.setItem("tbv_view", f); } catch (e) { } render(); };
  setFilter(filter);
  $("fSession").onclick = () => setFilter("session"); $("fAll").onclick = () => setFilter("all");
  $("bNew").onclick = () => { closeAdmin(); $("wsLabel").value = ""; $("wsErr").textContent = ""; $("mWs").classList.add("on"); $("wsLabel").focus(); };
  const closeWs = () => $("mWs").classList.remove("on");
  async function startShop() {
    const label = $("wsLabel").value.trim(); if (!label) { $("wsErr").textContent = tr("Give the session a name."); $("wsLabel").focus(); return; }
    if (!LIVE) { setSessions([...sessions, { id: "s" + Date.now(), label, start: Date.now() }]); closeWs(); setFilter("session"); return; }
    $("wsGo").disabled = true; $("wsErr").textContent = tr("Starting…");
    try { const o = await post({ action: "session", pin: pinMem, label });
      if (o && o.ok) { setSessions(o.sessions); closeWs(); setFilter("session"); }
      else $("wsErr").textContent = o && o.error === "wrong-pin" ? tr("That PIN isn't right.") : scriptSays(o, tr("Couldn't start it. Try again."));
    } catch (e) { $("wsErr").textContent = tr("Can't reach the Village folder. Check the connection and try again."); }
    $("wsGo").disabled = false;
  }
  $("wsGo").onclick = startShop; $("wsNo").onclick = closeWs;
  $("wsLabel").addEventListener("keydown", (e) => { if (e.key === "Enter") startShop(); });
  $("mWs").addEventListener("click", (e) => { if (e.target === $("mWs")) closeWs(); });
  { const tb = $("bThumbs"); if (tb) tb.onclick = () => { if (!LIVE || tb.disabled) return; const lb = tb.querySelector("b") || tb;
    if (!thumbsSupported) { lb.textContent = tr("Deploy the backend update first"); setTimeout(() => { lb.textContent = tr("Make previews"); }, 4000); return; }
    tb.disabled = true; captureThumbs(lb); }; }
  $("bFs").onclick = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { } };
  renderReview();
  if (LIVE) {
    (async () => {
      try { const t = await cache.get("__thumbs"); if (t && typeof t === "object") thumbMap = t; } catch (e) { }
      try { const cl = JSON.parse(localStorage.getItem("tbv_list") || "null"); if (cl && cl.length) { for (const m of cl) ensureCard(m, false); render(); } } catch (e) { }
      if (wantPlay) openDirect();
      loadThumbs(); poll(); setInterval(poll, POLL); /* the list and the previews at the same time */
    })();
  } else samples();
}
