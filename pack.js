/* StoryStitcher packing: turns the scene being edited into a game package (one background picture, one sheet of
   character pictures, and the cast with their roles), a one-file HTML game, and a submission to the village. */
(function (global) {
  "use strict";
  const CELL = 64;
  const ROLES = ["player", "friend", "enemy", "goal", "door", "item", "powerup", "scenery"];
  // Which pieces stop the player by default: buildings, trees, rocks, fences and the like.
  const SOLID = /house|cottage|inn|temple|tower|loom|tree|rock|stone|barrel|crate|sign|well|wall|fence|bush/i;
  // The InkDrinkers' own colours, and the game's three ink colours (magenta, cyan and yellow, from its ink combat).
  const INK_TINT = global.TBInkTint = { blue: [70, 151, 172], green: [67, 181, 102], purple: [132, 110, 193], red: [231, 97, 97], yellow: [229, 213, 80], grey: [128, 128, 140],
    magenta: [255, 0, 255], cyan: [0, 255, 255], gold: [255, 255, 0] };
  const defaultSolid = (a) => !!(a && (a.structure || SOLID.test((a.name || "") + " " + (a.key || ""))));

  // Every picture a piece needs: its idle animation when it has one, otherwise its still picture.
  function framesFor(a) {
    const k = a.k || 1;
    if (a.mo && a.mo.ok) return { k, d: a.mo.d.slice(), list: a.mo.f.map((f, i) => ({ img: a.mo.imgs[i], x: f[0], y: f[1], w: a.mo.w, h: a.mo.h, ox: a.mo.ox, oy: a.mo.oy })) };
    return { k, d: [1], list: [{ img: a.img, x: a.x, y: a.y, w: a.w, h: a.h, ox: a.ax, oy: a.ay }] };
  }
  // Packs pictures in rows on one sheet, at most 2048 wide.
  function packAtlas(list) {
    const MAXW = 2048, PAD = 2; let x = 0, y = 0, rowH = 0, W = 0;
    const order = list.map((f, i) => i).sort((p, q) => list[q].h - list[p].h);
    for (const i of order) { const f = list[i]; if (x + f.w + PAD > MAXW) { x = 0; y += rowH + PAD; rowH = 0; } f.ax = x; f.ay = y; x += f.w + PAD; rowH = Math.max(rowH, f.h); W = Math.max(W, x); }
    const c = document.createElement("canvas"); c.width = Math.max(1, W); c.height = Math.max(1, y + rowH); const g = c.getContext("2d"); g.imageSmoothingEnabled = false;
    for (const f of list) if (f.img && f.img.naturalWidth !== 0) try { g.drawImage(f.img, f.x, f.y, f.w, f.h, f.ax, f.ay, f.w, f.h); } catch (e) { }
    return c;
  }
  // The scenes of a game, each as a project of its own. A game made before scenes is one scene.
  function scenesOf(P) {
    if (!P.scenes || P.scenes.length < 2) return [P];
    const R = global.TBRender, GAME = ["team", "title", "intro", "winText", "imports", "id"];
    return P.scenes.map((rec) => {
      if (rec.id === P.sceneId) return P;
      const q = JSON.parse(JSON.stringify(rec)); q._T = new R.Terrain(q.terrain); delete q.terrain; for (const k of GAME) q[k] = P[k]; return q;
    });
  }
  // The whole game: every scene, with one sheet of pictures shared between them.
  // dataURLs: true for a file to keep or send; false to play straight away in the editor.
  function build(P0, A, opts = {}) {
    const R = global.TBRender, G = global.TBGen, list = scenesOf(P0), ids = list.map((q, i) => q.sceneId || (P0.scenes && P0.scenes[i] && P0.scenes[i].id) || "s" + i);
    const ix = (id) => { const i = ids.indexOf(id); return i < 0 ? null : i; };
    // the cast
    const anims = [], frames = [], index = new Map(), pics = [];
    const picIx = new Map(), pic = (f) => { const key = [f.img && f.img.src, f.x, f.y, f.w, f.h, f.ox, f.oy].join(); if (!picIx.has(key)) { pics.push(f); picIx.set(key, pics.length - 1); } return picIx.get(key); };
    const animOf = (a) => {
      if (!index.has(a.id)) { const fr = framesFor(a), ids = fr.list.map(pic); index.set(a.id, anims.length); anims.push({ f: ids, d: fr.d, k: fr.k }); }
      return index.get(a.id);
    };
    // The game's own actions for players, friends and enemies: idle, walk, run, attack and defeat, each with its timings.
    // once: plays through and rests on its last frame. s0: where a fresh press starts (the StoryWeaver's repel skips its wind-up).
    const actAnim = (a, st) => {
      const key = a.id + "@" + st; if (index.has(key)) return index.get(key);
      const f = A.actFrames(a, st); if (!f) return null;
      const ids = f.f.map(([x, y]) => pic({ img: f.img, x, y, w: f.w, h: f.h, ox: f.ox, oy: f.oy }));
      const an = { f: ids, d: f.d.slice(), k: a.k || 1 }; if (!f.loop) an.once = 1;
      if (st === "attack" && A.kindOf(a) === "weaver") an.s0 = 0.3;
      index.set(key, anims.length); anims.push(an); return anims.length - 1;
    };
    // The InkDrinker's ink: throwing settings, where the ink leaves its hand, and the ink's own pictures (added once).
    let inkFrames = null;
    const inkPics = () => {
      if (inkFrames || !A.ink) return inkFrames;
      const strip = (im, n, w, h, vertical, ox, oy) => Array.from({ length: n }, (_, i) => pic({ img: im, x: vertical ? 0 : i * w, y: vertical ? i * h : 0, w, h, ox, oy }));
      return (inkFrames = { blob: strip(A.ink.blob, 6, 64, 64, true, 35, 32), splat: strip(A.ink.splat, 8, 32, 32, false, 16, 16), part: strip(A.ink.part, 5, 32, 32, true, 16, 16) });
    };
    // the walking picture that goes with a standing one, where the game has it (enemies and the StoryWeaver)
    const walkOf = (a) => { const id = a.id.replace(/_Idle$/, "_Walk").replace(/^game:vore_(?!walk)/, "game:vore_walk_"); return id !== a.id ? A.get(id) : null; };
    const scenes = list.map((P, si) => {
      const T = P._T, W = P.worldW, H = P.worldH;
      // background: the ground only (every piece is drawn by the game, so they sort in front of and behind each other)
      const full = R.terrainCanvas(P, A, R.hiddenTerrain(P)), bg = document.createElement("canvas"); bg.width = W; bg.height = H;
      const bx = bg.getContext("2d"); bx.imageSmoothingEnabled = false; bx.drawImage(full, T.gx0 * CELL, T.gy0 * CELL);
      // the grid of where you can walk: 0 open, 1 blocked (water, cliffs, fences, painted collision), 2 the Void
      const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL); let cells = "", kind = ""; /* kind: w water, c cliff, f fence, l Loom wall, x painted wall: what ink bounces off */
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const k = cellKind(T, x, y); cells += k === "." ? "0" : k === "v" ? "2" : "1"; kind += k === "v" ? "." : k; }
      // A fence fills only part of its tile: each fence tile gets an 8 by 8 map of where its posts and rails are drawn.
      let fine = null;
      if (kind.includes("f")) {
        const fc = document.createElement("canvas"); fc.width = cols * CELL; fc.height = rows * CELL; const fx = fc.getContext("2d"); fx.imageSmoothingEnabled = false;
        R.drawTerrain(fx, T, "fence", (x, y) => T.get("fence", x, y) === 1, A, P.region || "standard");
        const px = fx.getImageData(0, 0, fc.width, fc.height).data; fine = {};
        for (let i = 0; i < kind.length; i++) if (kind[i] === "f") {
          const cx = (i % cols) * CELL, cy = Math.floor(i / cols) * CELL; let m = "";
          for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
            let n = 0; for (let yy = 0; yy < 8; yy++) for (let xx = 0; xx < 8; xx++) if (px[((cy + by * 8 + yy) * fc.width + cx + bx * 8 + xx) * 4 + 3] > 160) n++;
            m += n >= 12 ? "1" : "0";
          }
          fine[i] = m;
        }
      }
      const sprites = [], parts = P.autoDepth === false ? new Map() : R.attachedParts(P, A);
      for (const l of P.layers) {
        if (l.type !== "sprite" || l.hidden) continue; const a = A.get(l.asset); if (!a) continue;
        const ai = animOf(a), k = anims[ai].k, sc = (l.scale || 1) * k, role = ROLES.includes(l.role) ? l.role : "scenery";
        const s = { a: ai, x: Math.round(l.x), y: Math.round(l.y), flip: !!l.flip, sc: +sc.toFixed(3), role };
        if (role === "scenery" && l.z) s.z = l.z;
        { const on = parts.get(l); if (on && on.y >= l.y) s.z = +((on.y - l.y) + 0.5 + (l.z || 0)).toFixed(2); } /* a house part stays on the front of its house */
        if (role === "enemy" || role === "friend" || role === "player") {
          if (a.act && A.acts) {
            s.acts = {}; for (const st of A.actsOf(a)) { const i = actAnim(a, st); if (i != null) s.acts[st] = i; }
            s.a = s.acts.idle != null ? s.acts.idle : ai; s.kind = A.kindOf(a);
            if (role === "enemy" && s.acts.defeat != null && l.beat !== false) s.beat = 1; /* Space can beat it, as in the game */
            if (role === "enemy" && s.kind === "ink" && l.throws && inkPics()) {
              const own = a.act.set.replace(/^ink_/, ""), c = l.inkColour && l.inkColour !== "own" ? l.inkColour : own;
              s.ink = { every: l.throwEvery || 5, follow: !!l.inkFollow, any: !!l.inkAny, off: ["obj", "water", "cliff", "fence"].filter((k) => !l.inkOff || l.inkOff[k] !== false).join(), tint: INK_TINT[c] || INK_TINT.blue, mx: Math.round(131 - a.act.ax), my: Math.round(95 - a.act.ay) }; /* the game's ProjectileMarker */
            }
          } else { const w = walkOf(a); if (w) s.aw = animOf(w); }
        }
        if (role === "scenery") { const hk = l.hook == null ? defaultHook(a) : +l.hook || 0; if (hk) s.hook = hk; } /* a grapple point: 1 pulls the player to it, 2 threads through (Threadbare's pins and needles) */
        if (role === "powerup") { s.give = ["repel", "grapple", "longer"].includes(l.give) ? l.give : "grapple"; if (l.msg) s.msg = String(l.msg).slice(0, 200); }
        if (role === "scenery") { s.solid = l.solid == null ? defaultSolid(a) : !!l.solid; s.foot = [Math.round(Math.max(24, a.w * sc * 0.62)), Math.round(Math.min(64, Math.max(18, a.h * sc * 0.18)))]; }
        if (role === "goal" || role === "door") s.box = [Math.round(a.w * sc * 0.8), Math.round(a.h * sc * 0.6)];
        if ((role === "item" || role === "goal" || role === "powerup") && l.hit && l.hit !== 1) s.hit = Math.max(0.5, Math.min(3, +l.hit)); /* a bigger (or smaller) pickup or goal zone */
        if (role === "door") { const t = l.to ? ix(l.to) : null; if (t != null && t !== si) s.to = t; } /* where the door leads */
        if (role === "door" && Array.isArray(l.spawn)) s.spawn = [Math.round(l.spawn[0]), Math.round(l.spawn[1])]; /* where players come out of it */
        if (role === "enemy" && l.sight) s.sight = { r: Math.round((l.sightRange || 5) * 64.4), n: l.notice == null ? 1 : +l.notice, on: l.seen === "chase" ? "chase" : "catch" }; /* line of sight */
      if (role === "enemy") { s.beh = l.beh || "patrol"; s.speed = l.speed || "normal"; s.range = l.range || 3; s.reach = Math.max(1, Math.min(5, l.reach || 1)); if (l.path && l.path.length) s.path = l.path.map((p) => [Math.round(p[0]), Math.round(p[1])]); if (s.beh === "patrol" && !s.path) s.beh = "wander"; }
        if (role === "friend") { /* their words (one bubble a line), how they move, and what talking to them does */
          const lines = String(l.say || "").split(/\n+/).map((t) => t.trim()).filter(Boolean).slice(0, 12).map((t) => t.slice(0, 300));
          s.say = lines.join(" "); if (lines.length > 1) s.lines = lines; /* say: the words as one, for players made before */
          s.beh = l.beh === "wander" ? "wander" : l.beh === "patrol" && l.path && l.path.length ? "patrol" : "stand";
          if (s.beh === "patrol") s.path = l.path.map((p) => [Math.round(p[0]), Math.round(p[1])]);
          if (l.block) s.block = 1;
          if (l.need) { s.need = 1; if (l.needSay) s.needSay = String(l.needSay).slice(0, 300); }
          if (l.afterSay) s.after = String(l.afterSay).slice(0, 300);
          if (l.then === "walk" && l.walk && l.walk.length) { s.then = "walk"; s.walk = l.walk.map((p) => [Math.round(p[0]), Math.round(p[1])]); }
          else if (l.then === "follow" || l.then === "leave") s.then = l.then;
          if (l.msg) s.msg = String(l.msg).slice(0, 200);
          if (l.fin === true) { s.fin = 1; if (l.goTo) { const t = l.goTo === "win" ? -1 : ix(l.goTo); if (t != null && t !== si) s.to = t; } }
          s._show = (l.show || []).slice(); s._hide = (l.hide || []).slice();
        }
        if (role === "player") { s.speed = l.speed || "normal"; if (l.swim && global.TB_CONFIG && global.TB_CONFIG.dev) s.swim = 1; } /* the swim mechanic: Dev mode only for now */
        if (role === "goal") { /* what reaching it does: finish the scene (or not), a message, pieces that appear or disappear */
          if (l.fin === false) s.fin = 0; if (l.msg) s.msg = String(l.msg).slice(0, 200);
          if (l.fin !== false && l.goTo) { const t = l.goTo === "win" ? -1 : ix(l.goTo); if (t != null && t !== si) s.to = t; }
          s._show = (l.show || []).slice(); s._hide = (l.hide || []).slice();
        }
        s._id = l.id; sprites.push(s);
      }
      // only one player: the first one placed
      let seen = false; for (const s of sprites) if (s.role === "player") { if (seen) s.role = "scenery"; seen = true; }
      // goals point at the pieces they make appear or disappear by their place in this list; the player never does either
      const at = (id) => sprites.findIndex((s) => s._id === id && s.role !== "player");
      for (const s of sprites) if (s._show) {
        const sh = s._show.map(at).filter((k) => k >= 0), hd = s._hide.map(at).filter((k) => k >= 0); delete s._show; delete s._hide;
        if (sh.length) s.show = sh; if (hd.length) s.hide = hd;
      }
      const lights = R.lightsOf(P, A).map((l) => { const o = { x: Math.round(l.x), y: Math.round(l.y), c: l.c, r: Math.round(l.r), e: +(Math.min(1.6, l.e) * ((G.TIMES[P.time] || {}).lights > 0 ? 0.55 : 0.25)).toFixed(2) };
        if (l.f != null && l.f !== 1) o.f = +(+l.f).toFixed(2); if (l.sw) o.sw = 1; /* f: how much it flickers; sw: a swarm of fireflies */
        if (l.of != null) { const k = sprites.findIndex((s) => s._id === l.of); if (k >= 0) { o.on = k; o.dx = Math.round(l.dx); o.dy = Math.round(l.dy); } } /* on: carried by this piece, dx/dy from its feet facing right */
        return o; });
      for (const s of sprites) delete s._id;
      const ex = {}; for (const e of ["n", "e", "s", "w"]) { const t = P.exits && P.exits[e] ? ix(P.exits[e]) : null; if (t != null && t !== si) ex[e] = t; }
      const then = !P.then || P.then === "auto" ? null : P.then === "win" ? -1 : ix(P.then);
      return { id: ids[si], name: P.sceneName || "Scene " + (si + 1), story: P.story || "", win: P.win || null, then, exits: Object.keys(ex).length ? ex : undefined, trans: P.trans || "auto",
        W, H, tint: ((G.TIMES[P.time] || G.TIMES.midday).tint || [255, 255, 255]).slice(), lights, weather: P.weather || "clear", seed: P.seed || 1, sat: P.saturation == null ? 1.2 : P.saturation,
        grid: { cols, rows, cells, kind, fine, vw: P.voidUnweave ? 1 : 0 }, sprites, bg: opts.dataURLs ? bg.toDataURL("image/png") : bg };
    });
    const blow = A.blow ? pic({ img: A.blow, x: 0, y: 0, w: 300, h: 300, ox: 150, oy: 150 }) : undefined; /* the repel's air stream */
    const seeing = list.some((q) => q.layers.some((l) => l.role === "enemy" && l.sight)); /* the guard's cone of sight and its "!" */
    const cone = seeing && A.sight ? pic({ img: A.sight.cone, x: 0, y: 0, w: 395, h: 278, ox: 0, oy: 0 }) : undefined, mark = seeing && A.sight ? pic({ img: A.sight.mark, x: 0, y: 0, w: 124, h: 124, ox: 62, oy: 62 }) : undefined;
    const atlas = packAtlas(pics);
    for (const f of pics) frames.push([f.ax, f.ay, f.w, f.h, f.ox, f.oy]);
    for (const an of anims) delete an.k;
    return {
      v: 2, kind: "threadbare-storystitcher", gid: P0.id || "", /* the game's own id: the village tells games apart by it, never by name */ lang: global.TBi18n ? global.TBi18n.lang : "en", /* the game's own words (Caught!, the win card) in the team's language */ team: P0.team || "", title: P0.title || "", intro: P0.intro || "", winText: P0.winText || "",
      repelReach: +P0.repelReach && +P0.repelReach !== 1 ? Math.max(0.5, Math.min(3, +P0.repelReach)) : undefined, /* how far a repel blows (1 = the game's own) */
      abilities: Array.isArray(P0.abilities) ? P0.abilities.filter((k) => ["repel", "grapple", "longer"].includes(k)) : undefined, /* what the player can do from the start; none given means Repel, for games made before */
      frames, anims, ink: inkFrames || undefined, blow, cone, mark, scenes, made: new Date().toISOString(), atlas: opts.dataURLs ? atlas.toDataURL("image/png") : atlas,
    };
  }
  // A small picture of the game, for the village and the send screen.
  function thumbnail(P, A, maxSide = 480) { return global.TBRender.renderProject(scenesOf(P)[0], A, 1, maxSide); } /* the first scene */

  // One HTML file that plays the game in any browser, with nothing else needed.
  let engineSrc = null;
  async function engine() { if (engineSrc) return engineSrc; const tag = document.querySelector('script[src*="play.js"]'), r = await fetch(tag ? tag.getAttribute("src") : "play.js"); /* the same version as the page plays */ if (!r.ok) throw new Error("Couldn't read the game engine."); return (engineSrc = await r.text()); }
  const escJSON = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
  const escHTML = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // opts.project: the game's editable project, kept in the file so the game can be remixed in StoryStitcher
  async function toHTML(pkg, opts = {}) {
    const src = await engine(), es = pkg.lang === "es", title = (pkg.title || (es ? "Una historia de Threadbare" : "A Threadbare story")) + (pkg.team ? (es ? " de " : " by ") + pkg.team : "");
    return `<!DOCTYPE html>
<html lang="${es ? "es" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHTML(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&display=swap" rel="stylesheet">
<style>html,body{margin:0;height:100%;background:#161c2e;overflow:hidden}canvas{display:block;width:100vw;height:100vh;image-rendering:pixelated;touch-action:none}
.tag{position:fixed;right:12px;bottom:10px;font:600 13px Fredoka,system-ui,sans-serif;color:#d4edc2;opacity:.8}</style></head>
<body><canvas id="game"></canvas><div class="tag">${es ? "Hecho con" : "Made with"} Threadbare StoryStitcher</div>
<script type="application/json" id="tb-game">${escJSON(pkg)}</script>${opts.project ? `
<script type="application/json" id="tb-project">${escJSON(opts.project)}</script>` : ""}
<script>${src}</script>
<script>(async function(){const pkg=JSON.parse(document.getElementById("tb-game").textContent);await TBPlay.load(pkg);TBPlay.create(document.getElementById("game"),pkg,{mode:"play"});})();</script>
</body></html>`;
  }
  // Reads the package back out of a game file (the village page uses this).
  function fromHTML(html) {
    const m = /<script type="application\/json" id="tb-game">([\s\S]*?)<\/script>/.exec(html); if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  }
  // Reads the editable project out of a game file, for remixing (games made before remixing have none)
  function projectFromHTML(html) {
    const m = /<script type="application\/json" id="tb-project">([\s\S]*?)<\/script>/.exec(html || ""); if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  }
  // Sends a finished game to the Drive folder through the event's Apps Script. Learners need no account.
  async function send(html, meta) {
    const C = global.TB_CONFIG || {}; if (!C.endpoint) throw new Error("not-set-up");
    const body = JSON.stringify({ action: "submit", code: C.code || "", team: meta.team || "", title: meta.title || "", html });
    const r = await fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, redirect: "follow" });
    const out = await r.json().catch(() => null); if (!out || !out.ok) throw new Error((out && out.error) || "The village didn't answer.");
    return out;
  }
  // The games already in the village (team, title and id of each), or null when sending isn't switched on.
  async function list() {
    const C = global.TB_CONFIG || {}; if (!C.endpoint) return null;
    const ac = global.AbortController ? new AbortController() : null, tm = ac && setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(C.endpoint + "?" + new URLSearchParams({ action: "list", code: C.code || "" }).toString(), { redirect: "follow", signal: ac && ac.signal });
      const out = await r.json(); if (!out || !out.ok) throw new Error((out && out.error) || "list"); return out.games || [];
    } finally { if (tm) clearTimeout(tm); }
  }
  // What one tile is for walking: "." open, "v" the Void, or what blocks it: w water, c cliff (or the stone face hanging
  // below one), f fence, l Loom wall, x a wall painted on the Collision layer. Collision paint wins: 1 always blocks,
  // 2 is always walkable (a path through water, a gap in a fence), and the Void stays the Void unless painted walkable or bridged.
  function cellKind(T, x, y) {
    const b = T.L.block ? T.get("block", x, y) : 0;
    if (b === 1) return "x"; if (b === 2) return ".";
    if (T.get("void", x, y) && !T.get("bridge", x, y)) return "v"; /* a bridge crosses the Void as it crosses water */
    if (T.get("water", x, y) && !T.get("bridge", x, y)) return "w";
    if (T.get("cliff", x, y) >= 1) return "c";
    if (T.get("fence", x, y)) return "f";
    if (T.L.wood && T.get("wood", x, y) === 2) return "l";
    if (T.get("cliff", x, y - 1) >= 1) return "c"; /* a cliff's stone face hangs one tile below its top */
    return ".";
  }
  // Threadbare's pins pull the player to them; its needles are connections the thread goes through.
  function defaultHook(a) { const n = String((a && a.name) || ""); return /^pin$/i.test(n) ? 1 : /^needle$/i.test(n) && a.cat !== "Items" ? 2 : 0; }
  global.TBPack = { build, cellKind, defaultHook, scenesOf, toHTML, fromHTML, projectFromHTML, send, list, thumbnail, defaultSolid, ROLES };
})(window);
