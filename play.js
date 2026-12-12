/* StoryStitcher game engine. Plays one game package on a canvas: the player, friends, enemies, collectibles and a goal.
   The same file runs inside the editor (Play), inside every downloaded game, and on the village page (small, moving
   previews and full-screen play). It needs nothing else: a package carries its own pictures. */
(function (global) {
  "use strict";
  const CELL = 64, TAU = Math.PI * 2;
  const loadImg = (src) => new Promise((res, rej) => {
    if (!src || typeof src !== "string") return res(src); /* already a canvas or image */
    const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("A picture in this game didn't load.")); i.src = src;
  });
  // Turns the package's pictures (data URLs) into images. Returns the same package, ready to play.
  // A game is one or more scenes sharing one sheet of pictures. Games made before scenes are one scene.
  async function load(pkg) {
    if (pkg._ready) return pkg;
    if (!pkg.scenes) { const one = { ...pkg }; delete one.atlas; pkg.scenes = [one]; }
    const [atlas, ...bgs] = await Promise.all([loadImg(pkg.atlas), ...pkg.scenes.map((sc) => loadImg(sc.bg))]);
    pkg._atlas = atlas; pkg.scenes.forEach((sc, i) => { sc._bg = bgs[i]; }); pkg._ready = true; return pkg;
  }
  const rnd = (seed) => { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const BLOBS = {};
  function blob(rgb) {
    if (BLOBS[rgb]) return BLOBS[rgb];
    const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.45, `rgba(${rgb},0.45)`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return (BLOBS[rgb] = c);
  }
  function wrapText(ctx, text, maxW) {
    const out = []; for (const para of String(text || "").split(/\n/)) {
      let line = ""; for (const w of para.split(/\s+/)) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
      out.push(line);
    }
    return out.filter((l, i, a) => l || i < a.length - 1).slice(0, 8);
  }

  // mode: "play" (keyboard, messages, winning) or "attract" (a small preview: everything moves, nobody plays).
  function create(canvas, pkg, opts = {}) {
    const mode = opts.mode || "play", attract = mode === "attract";
    if (!pkg.scenes) { const one = { ...pkg }; pkg.scenes = [one]; }
    const SCENES = pkg.scenes, ctx = canvas.getContext("2d");
    // The game's own words, in English or Spanish (opts.lang from the page showing it, or the language it was made in).
    // Spanish follows Threadbare's own translation. What teams wrote (titles, stories, friends' words) stays as written.
    const ES = (opts.lang || pkg.lang) === "es", T = (en, es) => (ES ? es : en);
    const sceneName = (n) => (ES && /^Scene \d+$/.test(n || "") ? n.replace("Scene", "Escena") : n || "");
    let si = 0, SC = SCENES[0], W = SC.W, H = SC.H, G = SC.grid;
    const R = rnd((SC.seed || pkg.seed || 7) * 31 + 5);
    const frames = pkg.frames, anims = pkg.anims;
    // ---------- the world ----------
    // A fence tile blocks only where its posts and rails are drawn (G.fine: an 8 by 8 map for each fence tile).
    const fineOpen = (i, x, y, cx, cy) => { const m = G.fine && G.fine[i]; return !!m && m[Math.min(7, Math.floor((y - cy * CELL) / 8)) * 8 + Math.min(7, Math.floor((x - cx * CELL) / 8))] !== "1"; };
    const cellAt = (x, y) => { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) return 1; const i = cy * G.cols + cx, v = +G.cells[i] || 0; return v === 1 && fineOpen(i, x, y, cx, cy) ? 0 : v; };
    const solidOf = (s) => { const fw = s.foot ? s.foot[0] : 40, fh = s.foot ? s.foot[1] : 24; return { s, x0: s.x - fw / 2, y0: s.y - fh, x1: s.x + fw / 2, y1: s.y + 2 }; };
    const solidsOf = (sprites) => sprites.filter((s) => s.role === "scenery" && s.solid && !s.away).map(solidOf);
    let solids = [];
    // The swim mechanic (Dev mode for now): a player that can swim goes into water; nothing else does.
    const waterAt = (x, y) => { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) return false; const i = cy * G.cols + cx; return !!G.kind && G.kind[i] === "w" && +G.cells[i] === 1; };
    const blockedAt = (x, y) => { let c = cellAt(x, y); if (c === 1 && mover && mover.swim && waterAt(x, y)) c = 0; if (friendIn(x, y)) return true; return c === 1 || (c === 2 && G.vw === 0) || solids.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1); }; /* the Void blocks like water, unless the scene says it unweaves (vw 1; games made before have none and unweave) */
    const FOOT = 14;
    const blocked = (x, y) => blockedAt(x - FOOT, y) || blockedAt(x + FOOT, y) || blockedAt(x, y - 6) || blockedAt(x, y + 2) || blockedAt(x - FOOT, y - 6) || blockedAt(x + FOOT, y - 6);
    // ---------- the cast ----------
    let S = [], player = null, items = [], goals = [], enemies = [], friends = [], doors = [], win = "explore";
    // ---------- actions: idle, walk, run, attack and defeat, as the game plays them ----------
    const anOf = (s, st) => (s.acts && s.acts[st] != null ? anims[s.acts[st]] : null), has = (s, st) => !!anOf(s, st);
    const lenOf = (an) => an.total || (an.total = an.d.reduce((a, b) => a + b, 0));
    // The pose a character wants this moment. A throw, a repel or a fall plays to its end first; a fall is never undone.
    function pose(s, st) {
      if (s.st === st || s.st === "defeat") return;
      const cur = anOf(s, s.st); if (cur && cur.once && s.stT < lenOf(cur)) return;
      if (!has(s, st)) st = st === "run" && has(s, "walk") ? "walk" : "idle";
      if (s.st !== st) { s.st = st; s.stT = 0; }
    }
    const act = (s, st, from = 0) => { if (has(s, st)) { s.st = st; s.stT = from; return true; } return false; };
    const faceTo = (s, x) => { s.flip = x < s.x ? !s.f0faceLeft : s.f0faceLeft; };
    // ---------- scenes ----------
    // Each scene keeps its own cast while the game runs, so things collected stay collected and beaten enemies stay beaten
    // when the player comes back. The player is the scene's own player piece, or the one from the scene before.
    let SS = [], tr = null, doorArmed = true, introT = null, visited = new Set();
    function castOf(i, prevPlayer) {
      if (SS[i]) return SS[i];
      const sc = SCENES[i], cast = sc.sprites.map((s, k) => ({ ...s, i: k, x0: s.x, y0: s.y, sx: s.x, sy: s.y, f0: !!s.flip, hidden: false, t: R() * 5, tx: s.x, ty: s.y, pi: 0, pd: 1, moving: false, ph: R(), st: "idle", stT: 0 }));
      for (const s of cast) s.f0faceLeft = !!s.flip; /* a piece placed facing left keeps facing the way it walks */
      let pl = cast.find((s) => s.role === "player");
      if (!pl && prevPlayer) { pl = { ...prevPlayer, i: -1, sx: sc.W / 2, sy: sc.H / 2, dead: false, gone: false }; cast.push(pl); }
      // pieces a goal makes appear wait, out of the game, until it is reached
      for (const g of cast) if ((g.role === "goal" || g.role === "friend") && g.show) for (const k of g.show) if (cast[k] && cast[k] !== pl) cast[k].away = true;
      const here = cast.filter((s) => !s.away), its = here.filter((s) => s.role === "item"), gls = here.filter((s) => s.role === "goal");
      const ends = cast.some((s) => (s.role === "goal" && s.fin !== 0) || (s.role === "friend" && s.fin === 1)), anyItems = cast.some((s) => s.role === "item");
      return (SS[i] = { S: here, cast, player: pl, items: its, goals: gls, enemies: here.filter((s) => s.role === "enemy"), friends: here.filter((s) => s.role === "friend"), doors: here.filter((s) => s.role === "door"),
        win: sc.win || (ends ? (anyItems ? "both" : "goal") : anyItems && !cast.some((s) => s.role === "friend" && s.need) ? "collect" : "explore"), got: 0, solids: solidsOf(cast) }); /* a friend who wants everything collected is the point of collecting */
    }
    function useScene(i, prevPlayer) {
      if (SS[si]) SS[si].got = got;
      si = i; SC = SCENES[i]; W = SC.W; H = SC.H; G = SC.grid;
      const c = castOf(i, prevPlayer); ({ S, player, items, goals, enemies, friends, doors, win, solids } = c); got = c.got;
      canvas.style.filter = SC.sat && SC.sat !== 1 ? `saturate(${SC.sat}) contrast(1.03)` : "";
      if (opts.onScene) try { opts.onScene(i); } catch (e) { } /* the editor lights up the scene being played */
    }
    // somewhere the player can stand near (x, y)
    function clearSpot(x, y) {
      const ok = (px, py) => px > 14 && px < W - 14 && py > 10 && py < H - 4 && !blocked(px, py) && cellAt(px, py) !== 2;
      if (ok(x, y)) return [x, y];
      for (let r = 8; r < 400; r += 8) for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (ok(px, py)) return [px, py]; }
      return [x, y];
    }
    // Arrive in scene i: across from the edge walked off, in front of the door back to where the player came from, or at
    // the scene's own start. Getting caught sends the player back to where they arrived.
    function enter(i, o = {}) {
      const from = si, prev = player, fol = SS[from] && i !== from ? SS[from].friends.filter((f) => f.mode === "follow" && !f.left) : [];
      for (const f of fol) { const c = SS[from]; for (const L of [c.S, c.friends, c.cast]) { const k = L.indexOf(f); if (k >= 0) L.splice(k, 1); } }
      useScene(i, prev);
      if (fol.length) { const c = here(); for (const f of fol) { c.S.push(f); c.friends.push(f); c.cast.push(f); } }
      if (!player) return;
      let ax = null, ay = null;
      if (o.edge && prev) [ax, ay] = { e: [22, prev.y], w: [W - 22, prev.y], s: [prev.x, 26], n: [prev.x, H - 10] }[o.edge];
      else if (o.door) { const back = doors.find((d) => d.to === from); if (back) { const sp = back.spawn || [0, 56]; ax = back.x + sp[0]; ay = back.y + sp[1]; } } /* out of the portal back, where its maker chose */
      if (ax == null) { ax = player.sx; ay = player.sy; }
      if (o.edge && prev) { ax = Math.max(0, Math.min(W, ax)); ay = Math.max(0, Math.min(H, ay)); }
      [ax, ay] = clearSpot(ax, ay);
      player.x0 = ax; player.y0 = ay; if (prev && prev !== player) player.f0 = prev.flip;
      hook = null; doorArmed = false; blobs = []; splats = []; inkDrops = []; sparks = []; talking = null; msg = null; ending = null;
      resetRun(); if (prev && o.edge) player.flip = prev.flip;
    }
    // Leave this scene for scene `to`, with one of the transitions: fade, circle (closing on the player) or slide.
    function go(to, o = {}) {
      if (!SCENES[to] || tr) return;
      let how = SC.trans && SC.trans !== "auto" ? SC.trans : o.edge ? "slide" : "fade";
      if (attract) how = "cut";
      tr = { t: 0, how, dir: o.edge || "e", to, o, swapped: false, cx: player ? player.x : W / 2, cy: player ? player.y - 30 : H / 2, half: how === "circle" ? 0.45 : how === "slide" ? 0 : 0.35 };
      tr.dur = how === "slide" ? 0.55 : how === "cut" ? 0 : tr.half * 2;
      if (how === "slide") { tr.snap = document.createElement("canvas"); tr.snap.width = canvas.width; tr.snap.height = canvas.height; tr.snap.getContext("2d").drawImage(canvas, 0, 0); swap(); }
      if (how === "cut") { swap(); tr = null; afterArrive(); return; }
      state = "trans";
    }
    function swap() { tr.swapped = true; enter(tr.to, tr.o); }
    function afterArrive() {
      const first = !visited.has(si); visited.add(si);
      if (first && SC.story && !attract) { introT = { title: sceneName(SC.name), by: "", text: SC.story, go: T("Press an arrow key to carry on", "Pulsa una flecha para seguir") }; state = "intro"; }
      else state = "run";
    }
    // Finishing a scene (its goal, or everything collected) goes on to the next scene, to a scene of its own choosing,
    // or wins the game.
    function finishScene(own) {
      const t = own != null ? own : SC.then, to = t === -1 ? -1 : t == null ? (si + 1 < SCENES.length ? si + 1 : -1) : t;
      if (to < 0 || !SCENES[to]) return won(); go(to, { finish: true });
    }
    const gameIntro = () => ({ title: pkg.title || T("A Threadbare story", "Una historia de Threadbare"), by: pkg.team ? T("by ", "de ") + pkg.team : "", text: [pkg.intro, SCENES[0].story].filter(Boolean).join("\n\n"), go: T("Press an arrow key to start", "Pulsa una flecha para empezar") });
    let caughtUntil = 0, tapAct = false, got = 0, tries = 0, state = attract ? "run" : "intro", msg = null, msgUntil = 0, shake = 0, wonAt = 0, sparks = [], talking = null, keys = {}, last = 0, raf = 0, time = 0, alive = true;
    const say = (text, secs = 2.2) => { msg = text; msgUntil = time + secs; };
    // Goals as triggers. Reaching a goal can show its message, bring in pieces that were waiting, and take pieces away;
    // a goal that finishes the scene then goes on (after its message, if it has one).
    let ending = null;
    const here = () => SS[si];
    const itemTotal = () => items.length + here().cast.filter((s) => s.role === "item" && s.away && !s.left).length; /* items still to appear count too */
    const listOf = (c, s) => ({ item: c.items, goal: c.goals, enemy: c.enemies, friend: c.friends, door: c.doors })[s.role];
    function puff(s, cols) { for (let k = 0; k < 18; k++) sparks.push({ x: s.x, y: s.y - 24, vx: (R() - 0.5) * 300, vy: -R() * 280 - 40, life: 0.5 + R() * 0.5, c: cols[k % cols.length] }); }
    function bring(s) {
      if (!s.away || s.left) return; const c = here(); s.away = false; c.S.push(s); const L = listOf(c, s); if (L && !L.includes(s)) L.push(s);
      if (s.role === "scenery" && s.solid) c.solids.push(solidOf(s));
      s.x = s.x0; s.y = s.y0; s.st = "idle"; s.stT = 0; puff(s, ["#e5d550", "#fffbd8", "#63c9c9"]);
    }
    function take(s) {
      if (s.left || s === player) return; const c = here(); if (!s.away && !s.hidden) puff(s, ["#fffbd8", "#b9c3d9"]); s.away = true; s.left = true;
      for (const L of [c.S, listOf(c, s), c.solids]) if (L) { const k = L.findIndex((o) => o === s || o.s === s); if (k >= 0) L.splice(k, 1); }
      if (talking === s) talking = null;
    }
    function reach(g) {
      const c = here(); for (const k of g.show || []) if (c.cast[k]) bring(c.cast[k]); for (const k of g.hide || []) if (c.cast[k]) take(c.cast[k]);
      if (g.msg) say(g.msg, 3.2);
    }
    // ---------- abilities: nothing is a given ----------
    // A game says which abilities its player starts with (pkg.abilities); games made before had Repel. Power-ups add
    // more as they are found, for the rest of the game. "longer" is Threadbare's Longer Thread for the grappling hook.
    const ABIL0 = Array.isArray(pkg.abilities) ? pkg.abilities.slice() : ["repel"];
    let abil = {};
    function resetAbil() { abil = {}; for (const k of ABIL0) abil[k] = true; }
    const GIFT = { repel: [T("You can Repel now! Press Space to blow enemies away.", "¡Ya puedes Repeler! Pulsa Espacio para apartar a los enemigos.")],
      grapple: [T("You got the Grappling Hook! Aim, then press X (or click a hook point) to throw your thread.", "¡Tienes el Gancho! Apunta y pulsa X (o haz clic en un punto de enganche) para lanzar tu hilo.")],
      longer: [T("Longer Thread! Your grappling hook reaches twice as far.", "¡Hilo más largo! Tu gancho llega el doble de lejos.")] };
    function powerUp(p) {
      p.hidden = true; const k = p.give || "grapple"; abil[k] = true; if (k === "longer") abil.grapple = true; /* a longer thread comes with the hook */
      for (let j = 0; j < 22; j++) sparks.push({ x: p.x, y: p.y - 24, vx: (R() - 0.5) * 320, vy: -R() * 300 - 60, life: 0.7 + R() * 0.5, c: ["#ffe27a", "#fffbd8", "#e76161", "#63c9c9"][j % 4] });
      say(p.msg || (GIFT[k] || GIFT.grapple)[0], 4);
    }
    // ---------- the grappling hook: Threadbare's PlayerHook ----------
    // Aim with the mouse, or the way the player last walked; X (or a click on a hook point) throws the thread. It reaches
    // 200 px (400 with the Longer Thread). What it hits: a pin pulls the player to it, over water and the Void; a
    // collectible or power-up is pulled to the player; a needle is a connection: the thread goes through it and the
    // player aims again from there, and the next pull follows the whole thread. A wall or nothing: the thread comes back.
    // Walking more than 250 px (450) from the thread's first point snaps it. While aiming, the arrow is solid and the hook
    // point bounces when a throw would catch it.
    const HOOK_IMG = (src) => { const i = new Image(); i.src = src; return i; };
    const IMG_STRING = HOOK_IMG("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAYAAAB3AH1ZAAAAAXNSR0IArs4c6QAAAHpJREFUSIljYBgFo2CkA8bMrKz/yALTp01jJMUASvWzfGIpRzOQ4T8DAwPDpI4zRBqBrg7iIHRzcQHG6LyH/7FJ8P3pJMERmCCvwoQoR+B0AMwRDAykhAamIxgY8IcGy9JJ8kTEWRaGI4mL61MMDAyIaCVd/ygYBXQAAJprKwkonsdhAAAAAElFTkSuQmCC"), IMG_AIM = HOOK_IMG("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IB2cksfwAAAARnQU1BAACxjwv8YQUAAAAgY0hSTQAAeiYAAICEAAD6AAAAgOgAAHUwAADqYAAAOpgAABdwnLpRPAAAAAZiS0dEAAAAAAAA+UO7fwAAAAlwSFlzAAALEwAACxMBAJqcGAAAAAd0SU1FB+oEDg4mNfGnKboAAAFnSURBVFjD7ZWhbsMwEEDvIlWFJVFRVUWVQgvGxrYf2A8MDgwPV0NT8fBA4H6gP7CxsYEGThqoGlKNDE4FHTrLu/jsi111JCdZitzcvZezawP00cc/B8Ym3l3dHuj5cfWEJxOwwTxiRDAWvtxvzPxiMI2WwFR4qgQeA54igbHwKi/N883XR7QEpsJTJTLph/Fk3oIvBlMnnKQIbMvaddQdGE/mh+uz8xZ8Nhqadz6/f8wzn7dzAACe399gt12jqgPSl0twl0yXTohLQEB7PV1waZ7ybPGgAFneX14AAEBRN3+KSHAuQe9TPtVzdUHswMPLqxe+3G/M8ElQHdUm5IZk7oL7DiGfAN+MYgdC8KJuzHBJUR7V6XQOSPDZaAhVXhooRVE3UOVla8NpJDLtpRFaU75ntJHFwnfbNdJIkUDpIOJt43DfASbluvKCf0MNnM9LuZ3ughBEc4lpclFbSAM/Rm4ffZw8fgFlDexeEJ9fUAAAAABJRU5ErkJggg=="), IMG_MARK = HOOK_IMG("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IB2cksfwAAAARnQU1BAACxjwv8YQUAAAAgY0hSTQAAeiYAAICEAAD6AAAAgOgAAHUwAADqYAAAOpgAABdwnLpRPAAAAAZiS0dEAAAAAAAA+UO7fwAAAAlwSFlzAAALEwAACxMBAJqcGAAAAAd0SU1FB+oEDg4mDzer8AgAAAE/SURBVFjD7ZUxjsJADEVnIq0oaaJtQAghUcIZ4AJcgoKaGlEhamqKXIILwBmgRFqh1W6DaChXW0DlaGRsjz0UUORXk2T8/7OHBOcqVXqxPPfgs9m/hdfnn73XmlpqvcbAAmGt9ZLBfDhwzjm32O5UECm1GWcGBnjNdUiF43V0AmCC6WPdSJ3jazwFrzk/DiJljxng1GuU6yLvsgEQPr4cy3vtw+9zAGG4ZGrZjwGymFmRd8vOuRBqUlDD7RcBwnA8fsqUOqZwLUFkls8mBcGFa5VR5wPnFv6gQLOPFtl5eB8E9eBn+hCBYQwiFk49i/4XTEeT8m1Y/n8/jPfr+vdQ06nXxPDVZu3VAFaI1HARQAOhGbsUHgWwQKSEqwA0EKnhagAOgnsTtOEmAAkiNdwMgCGwrOFJABRISnClSm+jO1Tp0jV8MBhBAAAAAElFTkSuQmCC");
    let hook = null, aimMouse = null, aimDir = [1, 0], strPat = null;
    const reachOf = () => (abil.longer ? 400 : 200), snapOf = () => (abil.longer ? 450 : 250), PULL = 1000;
    const handOf = () => [player.x, player.y - 26];
    function anchorOf(s) { const f = frameOf(s), h = f ? f[5] * (s.sc || 1) : 40; return [s.x, s.y - (s.role === "scenery" ? h * 0.72 : Math.min(26, h * 0.5))]; }
    const hookables = () => S.filter((s) => !s.hidden && !s.gone && !s.away && !s.left && (s.role === "item" || s.role === "powerup" || (s.role === "scenery" && s.hook)) && !(hook && hook.links.includes(s)));
    // a wall for the thread: cliffs, Loom walls, painted walls and solid pieces; water, the Void and fences let it over
    const hooked = (b) => hook && (b.s === hook.target || hook.links.includes(b.s)); /* what the thread is tied to never blocks it */
    function wallAt(x, y, skip) {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) return true;
      const i = cy * G.cols + cx, v = +G.cells[i] || 0, k = G.kind ? G.kind[i] : "c";
      if (v === 1 && k !== "w" && k !== "f") return true;
      return solids.some((b) => b.s !== skip && !hooked(b) && x > b.x0 && x < b.x1 && y > b.y0 - 40 && y < b.y1);
    }
    function rayWall(o, a, len, skip) { const c = Math.cos(a), sn = Math.sin(a); for (let d = 12; d <= len; d += 6) { const x = o[0] + c * d, y = o[1] + sn * d; if (wallAt(x, y, skip)) return [x, y]; } return null; }
    const clearTo = (o, p, s) => { const d = Math.hypot(p[0] - o[0], p[1] - o[1]); return d <= reachOf() && !rayWall(o, Math.atan2(p[1] - o[1], p[0] - o[0]), d - 14, s); };
    const aimFrom = () => (hook && hook.mode === "link" ? anchorOf(hook.links[hook.links.length - 1]) : handOf());
    function aimAngle(o) { if (aimMouse) return Math.atan2(aimMouse[1] - o[1], aimMouse[0] - o[0]); return Math.atan2(aimDir[1], aimDir[0]); }
    // what a throw would catch: the hook point nearest the aim, within reach, in sight, within about 20 degrees
    function pointing() {
      const o = aimFrom(), a = aimAngle(o); let best = null, bs = 1e9;
      for (const s of hookables()) { const p = anchorOf(s), d = Math.hypot(p[0] - o[0], p[1] - o[1]); if (d > reachOf() || d < 8) continue;
        let da = Math.abs(Math.atan2(p[1] - o[1], p[0] - o[0]) - a); if (da > Math.PI) da = TAU - da; if (da > 0.36) continue;
        const sc = da * 300 + d * 0.15; if (sc < bs && clearTo(o, p, s)) { bs = sc; best = s; } }
      return best;
    }
    // a hook point under a click (its picture or its anchor)
    function hookAt(wx, wy) {
      let best = null, bd = 60; for (const s of hookables()) { const p = anchorOf(s), d = Math.min(Math.hypot(wx - p[0], wy - p[1]), Math.hypot(wx - s.x, wy - (s.y - 20))); if (d < bd && clearTo(aimFrom(), p, s)) { bd = d; best = s; } }
      return best;
    }
    function throwHook(at) {
      if (!abil.grapple || !player || state !== "run" || (hook && hook.mode !== "link")) return;
      const o = aimFrom(), t = at || pointing();
      hook = hook || { links: [] };
      if (t) {
        if (t.hook === 2) { hook.links.push(t); hook.mode = "link"; hook.flash = time; return; } /* through a needle: aim again from it */
        hook.target = t; hook.mode = "pull"; hook.weight = t.role === "scenery" ? 1 : 0; hook.flash = time; hook.last = handOf(); return;
      }
      const a = aimAngle(o), L = reachOf(), w = rayWall(o, a, L);
      hook.mode = "back"; hook.tip = w || [o[0] + Math.cos(a) * L, o[1] + Math.sin(a) * L]; hook.fail = true;
    }
    function shatter() { if (!hook) return; const pts = hookPoints(); for (let k = 0; k + 1 < pts.length; k++) for (let j = 0; j < 6; j++) { const u = R(), x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * u, y = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * u; sparks.push({ x, y, vx: (R() - 0.5) * 120, vy: (R() - 0.5) * 120, life: 0.35 + R() * 0.3, c: k % 2 ? "#fff36b" : "#5b6fd6" }); } hook = null; }
    function hookPoints() {
      if (!hook || !player) return []; const pts = [handOf(), ...hook.links.map(anchorOf)];
      if (hook.mode === "pull" && hook.target) pts.push(anchorOf(hook.target)); else if (hook.mode === "back" && hook.tip) pts.push(hook.tip);
      return pts;
    }
    // where the player can go while pulled: over water and the Void, but not through walls, fences or solid pieces
    function pullBlocked(x, y) {
      for (const [px, py] of [[x - FOOT, y], [x + FOOT, y], [x, y - 6], [x, y + 2]]) {
        const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL); if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) return true;
        const i = cy * G.cols + cx, v = +G.cells[i] || 0, k = G.kind ? G.kind[i] : "c";
        if (v === 1 && k !== "w" && !fineOpen(i, px, py, cx, cy)) return true;
        if (solids.some((b) => !hooked(b) && px > b.x0 && px < b.x1 && py > b.y0 && py < b.y1)) return true;
      }
      return false;
    }
    // Returns true while the hook is pulling the player (it moves them, not the keys).
    function hookStep(dt) {
      if (!hook) return false;
      if (hook.target && (hook.target.hidden || hook.target.left)) { hook = null; return false; } /* collected on the way */
      const hand = handOf();
      if (hook.mode === "back") { /* a miss: the thread comes back quickly, never slower than the player walks, then it's gone */
        const prev = hook.links.length ? anchorOf(hook.links[hook.links.length - 1]) : hand, d = Math.hypot(prev[0] - hook.tip[0], prev[1] - hook.tip[1]);
        if (d < 10) { hook = null; return false; }
        const v = Math.min(d, Math.max(10 * d, 210 * (SPEED[player.speed] || 1) + 300) * dt); hook.tip = [hook.tip[0] + (prev[0] - hook.tip[0]) / d * v, hook.tip[1] + (prev[1] - hook.tip[1]) / d * v];
        return false;
      }
      if (hook.mode === "link") { const p = anchorOf(hook.links[0]); if (Math.hypot(p[0] - hand[0], p[1] - hand[1]) > snapOf()) shatter(); return false; }
      if (hook.mode !== "pull") return false;
      const pts = hookPoints();
      if (hook.weight === 1) { /* the player flies along the thread, point by point */
        const t = pts[1], dx = t[0] - hand[0], dy = t[1] - hand[1], d = Math.hypot(dx, dy);
        if (d < 10) { if (hook.links.length) { hook.links.shift(); return true; } return endPull(); }
        const v = Math.min(d, PULL * dt), nx = player.x + dx / d * v, ny = player.y + dy / d * v;
        if (pullBlocked(nx, ny)) { if (!pullBlocked(nx, player.y)) player.x = nx; else if (!pullBlocked(player.x, ny)) player.y = ny; else { shatter(); landSafely(); return false; } }
        else { player.x = nx; player.y = ny; }
        if (Math.abs(dx) > 1) player.flip = dx < 0 ? !player.f0faceLeft : player.f0faceLeft;
        return true;
      }
      /* the thing hooked flies to the player, along the thread the other way */
      const tg = hook.target, from = pts[pts.length - 1], to = pts[pts.length - 2], dx = to[0] - from[0], dy = to[1] - from[1], d = Math.hypot(dx, dy);
      if (d < 10) { if (hook.links.length) { hook.links.pop(); return false; } tg.x = player.x; tg.y = player.y + 4; hook = null; return false; }
      const v = Math.min(d, PULL * dt); tg.x += dx / d * v; tg.y += dy / d * v; return false;
    }
    function endPull() { hook = null; landSafely(); return false; }
    function landSafely() { if (!player) return; mover = player; const bad = blocked(player.x, player.y); mover = null; if (bad || cellAt(player.x, player.y) === 2 && G.vw === 0) { [player.x, player.y] = clearSpot(player.x, player.y); } } /* never left standing in water (unless they swim) or a wall */
    function drawHook() {
      if (!player || !abil.grapple) return;
      const pts = hookPoints();
      if (pts.length > 1 && IMG_STRING.complete && IMG_STRING.naturalWidth) {
        strPat = strPat || ctx.createPattern(IMG_STRING, "repeat-x");
        for (let k = 0; k + 1 < pts.length; k++) { const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], L = Math.hypot(x1 - x0, y1 - y0); if (L < 1) continue;
          ctx.save(); ctx.translate(x0, y0); ctx.rotate(Math.atan2(y1 - y0, x1 - x0)); ctx.translate(0, -8); ctx.fillStyle = strPat; ctx.fillRect(0, 0, L, 16); ctx.restore(); }
        if (hook && hook.flash && time - hook.flash < 0.3) { const p = pts[pts.length - 1]; ctx.save(); ctx.globalAlpha = 1 - (time - hook.flash) / 0.3; ctx.strokeStyle = "#fff36b"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p[0], p[1], 10 + 30 * (time - hook.flash), 0, TAU); ctx.stroke(); ctx.restore(); }
      }
      if (state !== "run" || (hook && hook.mode !== "link")) return;
      const o = aimFrom(), t = pointing(), a = t ? Math.atan2(anchorOf(t)[1] - o[1], anchorOf(t)[0] - o[0]) : aimAngle(o);
      if (IMG_AIM.complete && IMG_AIM.naturalWidth) { ctx.save(); ctx.globalAlpha = t ? 1 : 0.45; ctx.translate(o[0] + Math.cos(a) * 51, o[1] + Math.sin(a) * 51); ctx.rotate(a + Math.PI / 2); ctx.drawImage(IMG_AIM, -16, -16, 32, 32); ctx.restore(); }
      if (t && IMG_MARK.complete && IMG_MARK.naturalWidth) { const p = anchorOf(t), b = Math.abs(Math.sin(time * 6)) * 8; ctx.drawImage(IMG_MARK, p[0] - 16, p[1] - 52 - b, 32, 32); }
    }
    // ---------- friends ----------
    // A friend's words are bubbles, one after another (Space, or a tap, shows the next). Hearing the last one is the
    // interaction: then they can walk to a new spot, follow the player (even to other scenes), leave, say something new
    // from then on, show a message, bring pieces in or take them away, and finish the scene. A friend can want everything
    // in the scene collected first, and can stand in the way until talked to.
    let talkPress = false, mover = null; const TOUCH = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
    const linesOf = (f) => f.lines || (f.say ? [f.say] : []);
    const waiting = (f) => !f.done && f.need && got < itemTotal();
    function wordsOf(f) {
      if (f.done) { if (f.mode === "follow" || f.leaveAt) return []; const L = linesOf(f); return f.after ? [f.after] : L.length ? [L[L.length - 1]] : []; } /* a companion keeps quiet; others repeat their last words */
      if (waiting(f)) return [f.needSay || T(`Could you find everything first? You have ${got} of ${itemTotal()}.`, `¿Puedes encontrarlo todo primero? Tienes ${got} de ${itemTotal()}.`)];
      return linesOf(f);
    }
    const chatting = (f) => { const w = wordsOf(f); return !f.done && !waiting(f) ? true : (f.li || 0) < w.length - 1; }; /* Space talks (instead of repelling) while there is more to hear */
    const friendIn = (x, y) => friends.some((f) => f.block && f !== mover && f.mode !== "follow" && !f.left && Math.abs(x - f.x) < 24 && y > f.y - 20 && y < f.y + 8);
    function friendMove(f, dt) {
      if (f.leaveAt && time >= f.leaveAt) { f.leaveAt = 0; take(f); return; }
      const sp = 120;
      if (f.mode === "walk") {
        const t = f.walk[f.wi || 0], stuck = step(f, t[0], t[1], sp, dt);
        if (Math.hypot(t[0] - f.x, t[1] - f.y) < 4 || stuck) { f.wi = (f.wi || 0) + 1; if (f.wi >= f.walk.length) { f.mode = null; f.x0 = f.x; f.y0 = f.y; f.beh = "stand"; } }
      } else if (f.mode === "follow" && player) {
        const d = Math.hypot(player.x - f.x, player.y - f.y);
        if (d > 640) { [f.x, f.y] = clearSpot(player.x - 46, player.y + 4); f.moving = false; } /* lost behind something: catch up */
        else if (d > 78) step(f, player.x, player.y, Math.max(sp, d * 2.2), dt); else { f.moving = false; faceTo(f, player.x); }
      } else if (talking === f && player) { f.moving = false; faceTo(f, player.x); }
      else if (f.beh === "wander") wander(f, 70, dt);
      else if (f.beh === "patrol" && f.path && f.path.length) {
        const pts = [[f.x0, f.y0], ...f.path], t = pts[f.pi], stuck = step(f, t[0], t[1], 80, dt);
        if (Math.hypot(t[0] - f.x, t[1] - f.y) < 4 || stuck) { if (f.pi + f.pd >= pts.length || f.pi + f.pd < 0) f.pd = -f.pd; f.pi += f.pd; }
      } else f.moving = false;
      pose(f, f.moving ? (f.mode === "follow" && f.moving && Math.hypot(player.x - f.x, player.y - f.y) > 160 ? "run" : "walk") : "idle");
    }
    function talkFriends() {
      const was = talking; talking = null; let best = 120;
      for (const f of friends) { if (f.leaveAt) continue; const d = Math.hypot(player.x - f.x, player.y - f.y); if (d < best && wordsOf(f).length) { best = d; talking = f; } }
      if (was && was !== talking && was.lastAt != null && !was.done) { if (fire(was)) return true; } /* walked away after the last words */
      const f = talking, press = talkPress; talkPress = false; if (!f) return false;
      if (f.li == null) f.li = 0;
      const w = wordsOf(f); if (f.li >= w.length) f.li = w.length - 1;
      if (press && f.li < w.length - 1) { f.li++; return false; }
      if (!f.done && !waiting(f) && f.li === w.length - 1) {
        if (f.lastAt == null) f.lastAt = time;
        else if (press || time - f.lastAt > 3.5) return fire(f);
      }
      if (press && f.done) f.li = 0; /* hear them again */
      return false;
    }
    // what happens once the player has heard everything
    function fire(f) {
      if (f.done) return false; f.done = true; f.li = 0; f.lastAt = null; if (talking === f) talking = f.after ? f : null;
      reach(f);
      if (f.then === "walk" && f.walk && f.walk.length) { f.mode = "walk"; f.wi = 0; }
      else if (f.then === "follow") { f.mode = "follow"; }
      else if (f.then === "leave") { f.leaveAt = time + 0.5; }
      if (f.fin === 1) { if (f.msg) { ending = { at: time + 2.2, to: f.to }; return false; } finishScene(f.to); return true; }
      return false;
    }
    function resetRun() {
      for (const f of friends) if (f.mode === "walk") { const end = f.walk[f.walk.length - 1]; f.x0 = end[0]; f.y0 = end[1]; f.mode = null; } /* caught mid-walk: they're already there */
      blobs = []; for (const s of S) { s.inkT = null; s.throwing = false; s.repT = null; s.aware = 0; s.hunt = null; s.seeing = false; s.dir = null; s.alertT = -9; }
      for (const s of S) { if (s.dead) continue; s.x = s.x0; s.y = s.y0; s.flip = s.f0; s.pi = 0; s.pd = 1; s.moving = false; s.tx = s.x0; s.ty = s.y0; s.chasing = false; s.alertUntil = 0; s.st = "idle"; s.stT = 0; }
      if (player) for (const f of friends) if (f.mode === "follow") { [f.x, f.y] = clearSpot(player.x - 46, player.y + 4); f.tx = f.x; f.ty = f.y; }
    }
    // opts.start: the editor plays from the scene being worked on; everything else starts at the first scene.
    const START = Math.max(0, Math.min(SCENES.length - 1, opts.start || 0));
    function restart() {
      SS = []; visited = new Set([START]); si = START; tr = null; ending = null; hook = null; resetAbil();
      let prev = null; for (let j = START; j >= 0 && !prev; j--) prev = castOf(j, null).player; /* a scene with no player of its own borrows one */
      useScene(START, prev); if (player) { player.x0 = player.sx; player.y0 = player.sy; }
      blobs = []; resetRun(); got = 0; tries = 0; sparks = []; introT = START ? { title: sceneName(SC.name), by: pkg.title || "", text: SC.story || "", go: T("Press an arrow key to start", "Pulsa una flecha para empezar") } : gameIntro(); state = attract ? "run" : "intro"; msg = null; wonAt = 0;
    }
    // ---------- input ----------
    const KEY = { arrowup: "u", w: "u", arrowdown: "d", s: "d", arrowleft: "l", a: "l", arrowright: "r", d: "r" };
    const onKey = (down) => (e) => {
      if (attract) return; const tag = (e.target && e.target.tagName || "").toLowerCase(); if (tag === "input" || tag === "textarea") return;
      const k = KEY[e.key.toLowerCase()];
      if (k) { keys[k] = down; e.preventDefault(); if (down && state === "intro") state = "run"; }
      if (e.key === "Shift") keys.run = down; /* hold Shift to run, as in the game */
      if (e.key.toLowerCase() === "x" && state === "run") { if (down && !e.repeat) throwHook(); e.preventDefault(); return; } /* X throws the grappling hook, as in Threadbare */
      if ((e.key === " " || e.key.toLowerCase() === "z" || e.key.toLowerCase() === "e") && state === "run") { /* Space talks to the friend beside the player, or repels; Z repels */
        if (down && !e.repeat && e.key.toLowerCase() !== "z" && talking && chatting(talking)) talkPress = true; else if (e.key.toLowerCase() !== "e") keys.act = down && !!abil.repel;
        e.preventDefault(); return; }
      if (down && (e.key === " " || e.key === "Enter")) { if (state === "intro") { state = "run"; e.preventDefault(); } else if (state === "won") { restart(); e.preventDefault(); } }
      if (down && e.key.toLowerCase() === "r" && state === "won") restart();
    };
    const kd = onKey(true), ku = onKey(false);
    if (!attract) { addEventListener("keydown", kd); addEventListener("keyup", ku); }
    // on-screen arrows for touch screens: press and hold on the canvas, the player walks that way
    let pointer = null;
    if (!attract) {
      canvas.addEventListener("pointerdown", (e) => {
        if (state === "intro") state = "run"; else if (state === "won") restart();
        else if (state === "run" && player) { const r = canvas.getBoundingClientRect(), [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
          if (abil.grapple) { const t = hookAt(wx, wy); if (t) { aimMouse = [wx, wy]; throwHook(t); return; } } /* click or tap a hook point to throw at it */
          if (Math.hypot(wx - player.x, wy - (player.y - 30)) < 50) { tapAct = true; return; } } /* tap the player to repel (or talk) */
        pointer = e;
      });
      canvas.addEventListener("pointermove", (e) => { if (pointer) pointer = e; if (e.pointerType === "mouse") { const r = canvas.getBoundingClientRect(); aimMouse = toWorld(e.clientX - r.left, e.clientY - r.top); } }); /* the mouse aims, as in Threadbare */
      const up = () => { pointer = null; }; canvas.addEventListener("pointerup", up); canvas.addEventListener("pointerleave", () => { up(); aimMouse = null; });
    }
    // ---------- movement ----------
    function moveTo(s, nx, ny, solidCheck = true) {
      mover = s; const okX = !solidCheck || !blocked(nx, s.y), okY = !solidCheck || !blocked(okX ? nx : s.x, ny);
      mover = null; if (okX) s.x = nx; if (okY) s.y = ny; return okX || okY;
    }
    function step(s, tx, ty, speed, dt) {
      const dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy); if (d < 2) { s.moving = false; return true; }
      const v = Math.min(d, speed * dt), moved = moveTo(s, s.x + (dx / d) * v, s.y + (dy / d) * v, true);
      if (Math.abs(dx) > 1) s.flip = dx < 0 ? !s.f0faceLeft : s.f0faceLeft; s.moving = moved; return !moved;
    }
    const SPEED = { slow: 0.65, normal: 1, fast: 1.45 };
    // Swimming: in water the player sinks to about a third of their height (a splash going in and coming out), bobs and rocks, and moves at a little over half speed
    const SWIM = 0.55;
    function swimTick(dt) {
      const w = waterAt(player.x, player.y - 4) && waterAt(player.x, player.y + 1);
      if (w !== !!player.wet && player.sub != null) for (let k = 0; k < 14; k++) sparks.push({ x: player.x + (R() - 0.5) * 30, y: player.y - 4, vx: (R() - 0.5) * 160, vy: -R() * 200 - 60, life: 0.35 + R() * 0.3, c: k % 2 ? "#e8f8ff" : "#9fd6e8" });
      player.wet = w; player.sub = Math.max(0, Math.min(1, (player.sub || 0) + (w ? 1 : -1) * dt * 5));
    }
    function update(dt) {
      time += dt; for (const s of S) { s.t += dt; s.stT += dt; if (s.repT != null) s.repT += dt; }
      inkFx(dt);
      sparks = sparks.filter((p) => (p.life -= dt) > 0); for (const p of sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
      if (state === "caught") { if (time >= caughtUntil) { resetRun(); state = "run"; } return; }
      if (state === "trans") { tr.t += dt; if (!tr.swapped && tr.t >= tr.half) swap(); if (tr.t >= tr.dur) { tr = null; afterArrive(); } return; }
      if (state === "won" || state === "intro") { if (state === "intro" && attract) state = "run"; animateIdle(dt); return; }
      // the player
      if (player && player.swim) swimTick(dt);
      if (player && !attract && hookStep(dt)) { pose(player, "run"); player.moving = true; } /* pulled along the thread */
      else if (player && !attract) {
        let ix = (keys.r ? 1 : 0) - (keys.l ? 1 : 0), iy = (keys.d ? 1 : 0) - (keys.u ? 1 : 0);
        if (pointer && !ix && !iy) { const r = canvas.getBoundingClientRect(), [wx, wy] = toWorld(pointer.clientX - r.left, pointer.clientY - r.top), dx = wx - player.x, dy = wy - player.y; if (Math.hypot(dx, dy) > 12) { ix = dx; iy = dy; } }
        const n = Math.hypot(ix, iy), running = !!keys.run; if (n && (keys.l || keys.r || keys.u || keys.d)) aimDir = [ix / n, iy / n];
        if (n) { const v = 210 * (SPEED[player.speed] || 1) * (running ? RUN : 1) * (player.wet ? SWIM : 1) * dt; moveTo(player, player.x + (ix / n) * v, player.y + (iy / n) * v); if (ix) player.flip = ix < 0 ? !player.f0faceLeft : player.f0faceLeft; player.moving = true; pose(player, running ? "run" : "walk"); }
        else { player.moving = false; pose(player, "idle"); }
        // walking off an edge that leads to another scene
        if (n && SC.exits) { const ex = SC.exits, e = ix > 0 && player.x >= W - 18 ? "e" : ix < 0 && player.x <= 18 ? "w" : iy > 0 && player.y >= H - 8 ? "s" : iy < 0 && player.y <= 14 ? "n" : null;
          if (e && ex[e] != null && SCENES[ex[e]]) return go(ex[e], { edge: e }); }
        // repel, for every player (the game's PlayerRepel): 0.6 s, the air stream blowing from 0.3 s to the end. A fresh
        // press skips the wind-up; holding it repels again and again. A StoryWeaver swings its needle as it does.
        const rep = anOf(player, "attack");
        if (tapAct && talking && chatting(talking)) { tapAct = false; talkPress = true; } /* a tap talks to a friend, as Space does */
        if (!abil.repel) tapAct = false;
        if (keys.act || tapAct) {
          if (player.repT == null) { player.repT = 0.3; player.hit = false; player.repN = (player.repN || 0) + 1; if (rep) act(player, "attack", rep.s0 || 0.3); }
          else if (player.repT >= 0.6) { player.repT = 0; player.hit = false; player.repN = (player.repN || 0) + 1; if (rep) act(player, "attack", 0); }
        }
        tapAct = false;
        if (player.repT != null) {
          if (player.repT >= 0.3 && !player.hit) { player.hit = true; repel(); }
          if (player.repT >= 0.3 && player.repT <= 0.6) repelInk();
          if (player.repT > 0.6 && !keys.act) player.repT = null;
        }
        if (G.vw !== 0 && cellAt(player.x, player.y) === 2) return caught(T("The Void pulled you back to the start!", "¡El Void te devolvió al inicio!"));
      }
      animateIdle(dt);
      // enemies
      for (const e of enemies) {
        if (e.dead) { const dl = has(e, "defeat") ? lenOf(anOf(e, "defeat")) : 0; if (e.stT > dl + 1) e.gone = true; continue; }
        const sp = 115 * (SPEED[e.speed] || 1), range = (e.range || 3) * CELL, near = player && Math.hypot(player.x - e.x, player.y - e.y) < range;
        const beh = e.beh || "guard";
        const lx = e.x, ly = e.y;
        if (e.ink && player && inkTurn(e, dt)) { /* stops to throw its ink, as the game's InkDrinker does */ }
        else if (e.hunt && !attract) huntStep(e, sp, dt); /* chasing what it saw, or looking where it last saw the player */
        else if (beh === "chase" && near && !attract) {
          if (!e.chasing && e.kind === "vore" && act(e, "attack")) { e.alertUntil = time + lenOf(anOf(e, "attack")); e.moving = false; } /* a Storyvore is alerted first */
          e.chasing = true;
          if (time < e.alertUntil) faceTo(e, player.x); else { step(e, player.x, player.y, sp * 1.15, dt); pose(e, e.moving ? "run" : "idle"); }
        }
        else if (beh === "chase") { e.chasing = false; step(e, e.x0, e.y0, sp * 0.8, dt); pose(e, e.moving ? "walk" : "idle"); }
        else if (beh === "patrol" && e.path && e.path.length) {
          const pts = [[e.x0, e.y0], ...e.path], t = pts[e.pi];
          const stuck = step(e, t[0], t[1], sp, dt);
          if (Math.hypot(t[0] - e.x, t[1] - e.y) < 4 || stuck) { if (e.pi + e.pd >= pts.length || e.pi + e.pd < 0) e.pd = -e.pd; e.pi += e.pd; }
          pose(e, e.moving ? "walk" : "idle");
        } else if (beh === "wander") { wander(e, sp * 0.7, dt); pose(e, e.moving ? "walk" : "idle"); }
        else if (beh === "guard") { if (player && !attract && !e.sight) faceTo(e, player.x); pose(e, "idle"); } /* a guard that can see keeps looking the way it was placed */
        if (e.sight && player && !attract && look(e, lx, ly, dt)) return;
        const half = (e.reach || 1) * CELL / 2; /* the catch zone: a box 1 to 5 tiles wide around the enemy */
        if (player && !attract && Math.abs(player.x - e.x) < half && Math.abs(player.y - (e.y - 16)) < half) return caught(e.catchText || T("Caught! Back to the start.", "¡Atrapado! Vuelves al inicio."), e);
      }
      if (blobs.length && inkFly(dt)) return;
      for (const f of friends.slice()) friendMove(f, dt);
      if (!player || attract) return;
      // friends talk when the player comes close; Space shows their next words; the last words set off what happens after
      if (talkFriends()) return;
      // collectibles
      for (const p of S) if (p.role === "powerup" && !p.hidden && Math.hypot(player.x - p.x, player.y - (p.y - 10)) < 42 * (p.hit || 1)) powerUp(p);
      for (const it of items) if (!it.hidden && Math.hypot(player.x - it.x, player.y - (it.y - 10)) < 42 * (it.hit || 1)) {
        it.hidden = true; got++; for (let k = 0; k < 14; k++) sparks.push({ x: it.x, y: it.y - 20, vx: (R() - 0.5) * 240, vy: -R() * 260 - 60, life: 0.6 + R() * 0.4, c: k % 2 ? "#e5d550" : "#fffbd8" });
        const total = itemTotal(); if (got >= total && win === "collect") return finishScene(); say(got >= total ? T("You found them all!", "¡Los encontraste todos!") : T(`Found ${got} of ${total}`, `Encontraste ${got} de ${total}`), 1.6);
      }
      // the goal
      if (ending) { if (time >= ending.at) { const to = ending.to; ending = null; return finishScene(to); } }
      else for (const g of goals) {
        if (g.fired) continue; /* a goal that doesn't finish the scene does its work once */
        const r = g.box || [60, 60], h = g.hit || 1, hx = (r[0] / 2 + 20) * h, cy = g.y + (34 - r[1] - 10) / 2, hy = (r[1] + 44) / 2 * h; /* the goal zone, grown or shrunk around its middle */
        const inside = Math.abs(player.x - g.x) < hx && Math.abs(player.y - cy) < hy;
        if (!inside) continue;
        const fin = g.fin !== 0, total = itemTotal();
        if (fin && (win === "both" || win === "collect") && got < total) {
          if (!g.done) { g.done = true; reach(g); continue; } /* what it brings in may be what there is to collect */
          if (!msg || time > msgUntil - 1.2) say(T(`Find all ${total} first! You have ${got}.`, `¡Primero encuentra los ${total}! Tienes ${got}.`), 1.8); continue;
        }
        g.fired = true; if (!g.done) { g.done = true; reach(g); } else if (fin && g.msg) { say(g.msg, 3.2); }
        if (fin) { if (g.msg) { ending = { at: time + 2.2, to: g.to }; break; } return finishScene(g.to); }
      }
      // doors: walk in to go to another scene. A door only works once the player has stepped away from where they arrived.
      let inDoor = null;
      for (const d of doors) { const r = d.box || [60, 60]; if (player.x > d.x - r[0] / 2 - 10 && player.x < d.x + r[0] / 2 + 10 && player.y > d.y - r[1] && player.y < d.y + 24) inDoor = d; }
      if (!inDoor) doorArmed = true; else if (doorArmed && inDoor.to != null && SCENES[inDoor.to]) return go(inDoor.to, { door: true });
    }
    function wander(s, sp, dt) {
      if (s.t > (s.nextT || 0) || Math.hypot(s.tx - s.x, s.ty - s.y) < 4) {
        s.nextT = s.t + 1.2 + R() * 2.2; const a = R() * TAU, d = R() * 2.4 * CELL; s.tx = s.x0 + Math.cos(a) * d; s.ty = s.y0 + Math.sin(a) * d * 0.7;
        if (R() < 0.3) { s.tx = s.x; s.ty = s.y; }
      }
      if (step(s, s.tx, s.ty, sp, dt)) { s.tx = s.x; s.ty = s.y; }
    }
    function animateIdle() { }
    // Caught: the enemy strikes and the player falls (where the game has those pictures), then everyone goes back to the start.
    function caught(text, by) {
      if (hook) shatter(); tries++; shake = 0.35; say(text, 2.2); keys = {}; let wait = 0; for (const b of blobs) burst(b); blobs = [];
      if (player) { player.moving = false; if (act(player, "defeat")) wait = lenOf(anOf(player, "defeat")) + 0.35; }
      if (by) { by.moving = false; faceTo(by, player ? player.x : by.x); if (act(by, "attack")) wait = Math.max(wait, lenOf(anOf(by, "attack")) + 0.2); }
      if (wait) { state = "caught"; caughtUntil = time + wait; } else resetRun();
    }
    // Repel: InkDrinkers and MemoryMoths close by are beaten (as in the game); Storyvores can't be.
    const REACH = +pkg.repelReach || 1; /* how far the repel blows, set for the game */
    function repel() {
      for (const e of enemies) {
        if (e.dead || !e.beat || Math.hypot(player.x - e.x, player.y - e.y) > CELL * 1.6 * REACH) continue;
        e.dead = true; e.moving = false; act(e, "defeat");
        for (let k = 0; k < 12; k++) sparks.push({ x: e.x, y: e.y - 30, vx: (R() - 0.5) * 220, vy: -R() * 220 - 40, life: 0.5 + R() * 0.3, c: k % 2 ? "#161c2e" : "#846ec1" });
      }
    }
    const RUN = 500 / 300; /* the game's run speed over its walk speed */
    // ---------- line of sight: the game's guard (Storyvore) ----------
    // A cone of sight in front of the enemy (the game's DetectionArea polygon, scaled to the sight range), turning towards
    // where it walks at 10 radians a second. Cliffs, Loom walls and solid scenery block its view; water and fences don't.
    // While the player is in view, awareness fills over the noticing time and drains when they slip away; full means
    // alerted. Very close (35 px) it notices at once. Lost from view while noticing, it goes to look where it last saw them.
    const CONE = [[302, 48], [279, 52], [101, 114], [79, 124], [71, 131], [71, 138], [78, 145], [95, 154], [275, 226], [292, 231], [316, 230], [330, 222], [341, 214], [347, 205], [351, 185], [351, 100], [347, 82], [338, 67], [325, 55]].map(([x, y]) => [x - 29.333, y - 132]);
    const inPoly = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    function sightBlocked(x0, y0, x1, y1) {
      const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 8);
      for (let i = 1; i < n; i++) {
        const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
        if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) return true;
        const k = G.kind ? G.kind[cy * G.cols + cx] : "."; if (k === "c" || k === "l") return true;
        if (solids.some((b) => x > b.x0 && x < b.x1 && y > b.y0 - 30 && y < b.y1)) return true; /* things standing up hide what's behind them */
      }
      return false;
    }
    const facingOf = (e) => (e.flip ? Math.PI : 0);
    function look(e, lx, ly, dt) {
      const sg = e.sight, k = sg.r / 322;
      if (e.dir == null) e.dir = facingOf(e);
      const vx = e.x - lx, vy = e.y - ly; if (Math.hypot(vx, vy) > 0.3) { const want = Math.atan2(vy, vx); let d = ((want - e.dir + Math.PI * 3) % TAU) - Math.PI; const turn = 10 * dt; e.dir += Math.max(-turn, Math.min(turn, d)); }
      else if (!e.hunt && e.beh === "guard") e.dir = facingOf(e);
      const ex = e.x, ey = e.y - 19, px = player.x, py = player.y - 10, dx = px - ex, dy = py - ey, c = Math.cos(-e.dir), s = Math.sin(-e.dir);
      const u = (dx * c - dy * s) / k, v = (dx * s + dy * c) / k;
      const close = Math.hypot(player.x - e.x, player.y - e.y) < 35, inCone = close || inPoly(CONE, u, v);
      const seen = inCone && !sightBlocked(ex, ey, px, py);
      if (seen) { e.lastX = player.x; e.lastY = player.y; }
      if (!seen && e.seeing && e.aware > 0 && !(e.hunt && e.hunt.chase)) e.hunt = { x: e.lastX, y: e.lastY, chase: false, wait: 0 }; /* slipped away: go and look */
      e.seeing = seen;
      if (e.hunt && e.hunt.chase) return false;
      e.aware = seen ? (sg.n <= 0 || close ? sg.n + 1 : e.aware + dt) : Math.max(0, e.aware - dt);
      if (e.aware < Math.max(0.0001, sg.n)) return false;
      // alerted
      e.aware = Math.max(sg.n, 0.0001); e.alertT = time;
      if (sg.on === "chase") { act(e, "attack"); e.hunt = { x: player.x, y: player.y, chase: true, wait: 0, from: time + (has(e, "attack") ? lenOf(anOf(e, "attack")) : 0) }; return false; }
      return caught(e.catchText || T("Spotted! Back to the start.", "¡Te vio! Vuelves al inicio."), e), true;
    }
    function huntStep(e, sp, dt) {
      const h = e.hunt;
      if (h.chase) {
        if (time < h.from) { faceTo(e, player.x); e.moving = false; return; }
        if (e.seeing) { h.x = player.x; h.y = player.y; }
        step(e, h.x, h.y, sp * 1.15, dt); pose(e, e.moving ? "run" : "idle");
      } else { step(e, h.x, h.y, sp * 0.8, dt); pose(e, e.moving ? "walk" : "idle"); }
      if (Math.hypot(h.x - e.x, h.y - e.y) < 8 || !e.moving) { if ((h.wait += dt) > 1) { e.hunt = null; e.aware = 0; } } /* looks about for a second, then goes back to its rounds */
    }
    function drawSight() {
      if (pkg.cone == null) return;
      for (const e of enemies) {
        if (!e.sight || e.dead) continue; const k = e.sight.r / 322, dir = e.dir == null ? facingOf(e) : e.dir, al = time - e.alertT < 1, warm = Math.min(1, e.aware / Math.max(0.3, e.sight.n || 0.3));
        const tint = al || (e.hunt && e.hunt.chase) ? "255,120,110" : warm > 0 ? "255,235,140" : "255,255,203", [, , fw, fh] = frames[pkg.cone];
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.22 + 0.18 * warm; ctx.translate(e.x, e.y - 19); ctx.rotate(dir); ctx.scale(k, k);
        ctx.drawImage(tinted(pkg.cone, tint), 166 - fw / 2, 5 - fh / 2); ctx.restore();
      }
    }
    function drawMarks() {
      if (pkg.mark == null) return; const [fx, fy, fw, fh] = frames[pkg.mark];
      for (const e of enemies) {
        if (!e.sight || e.dead) continue; const full = Math.max(0.0001, e.sight.n), r = e.hunt && e.hunt.chase || time - e.alertT < 1 ? 1 : Math.min(1, e.aware / full); if (r <= 0) continue;
        const f = frameOf(e), top = f ? e.y - f[5] * (e.sc || 1) : e.y - 110, sc = 0.55, x = e.x - (fw * sc) / 2, y = top - fh * sc + 22, red = r >= 1 && (time - e.alertT < 1 || (e.hunt && e.hunt.chase));
        ctx.save(); ctx.globalAlpha = Math.max(0.5, r) * 0.39; ctx.drawImage(pkg._atlas, fx, fy, fw, fh, x, y, fw * sc, fh * sc);
        ctx.globalAlpha = Math.max(0.5, r); ctx.beginPath(); ctx.rect(x, y + fh * sc * (1 - r), fw * sc, fh * sc * r); ctx.clip();
        ctx.drawImage(tinted(pkg.mark, red ? "255,60,50" : "255,230,0"), x, y, fw * sc, fh * sc); ctx.restore();
      }
    }
    // ---------- the InkDrinker's ink: the game's Projectile, LiquidTrail, LiquidSmallSplat and LiquidBigSplat ----------
    // A blob leaves the hand 0.7 s into the throw at 100 px/s (an impulse of 30 on a body of 0.3), turns to face where it
    // flies, bounces off walls, starts blinking after 2 s and bursts at 5 s. A repel sends it back at 333 px/s; ink sent
    // back hits InkDrinkers. A thin trail of droplets drips behind it, ten times thicker once repelled.
    const INK = pkg.ink; let blobs = [], splats = [], inkDrops = [];
    const TINTS = new Map();
    function tinted(fi, tint) {
      const key = fi + ":" + tint; if (TINTS.has(key)) return TINTS.get(key);
      const [fx, fy, fw, fh] = frames[fi], c = document.createElement("canvas"); c.width = fw; c.height = fh; const x = c.getContext("2d");
      x.drawImage(pkg._atlas, fx, fy, fw, fh, 0, 0, fw, fh); x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${tint})`; x.fillRect(0, 0, fw, fh);
      x.globalCompositeOperation = "destination-in"; x.drawImage(pkg._atlas, fx, fy, fw, fh, 0, 0, fw, fh); TINTS.set(key, c); return c;
    }
    const smallSplat = (x, y, tint) => splats.push({ x, y, t: 0, tint });
    function burst(b) { /* LiquidBigSplat: 40 droplets at twice the size, flung up and falling */
      b.gone = true; if (!INK) return;
      for (let k = 0; k < 40; k++) { const a = -Math.PI / 2 + (R() - 0.5) * (Math.PI * 2 / 3), r = R() * 30, q = R() * TAU;
        inkDrops.push({ x: b.x + Math.cos(q) * r, y: b.y + Math.sin(q) * r, vx: Math.cos(a) * 100, vy: Math.sin(a) * 100, g: 196, s: 2, t: -R() * 0.48, rot: R() * TAU, tint: b.tint }); }
    }
    // What the ink bounces off, as its InkDrinker was set up: solid objects, water, cliffs and fences. It flies over the rest.
    // The edge of the world always sends it back.
    const KIND = { w: "water", c: "cliff", f: "fence", l: "obj", x: "obj" }; /* a painted collision wall is a solid thing too */ /* a Loom wall is a solid thing */
    function inkWall(b, x, y) {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); if (cx < 0 || cy < 0 || cx >= G.cols || cy >= G.rows) return true;
      const off = b.off == null ? "obj,water,cliff,fence" : b.off;
      if (G.kind) { const i = cy * G.cols + cx, k = KIND[G.kind[i]]; if (k && off.includes(k) && !fineOpen(i, x, y, cx, cy)) return true; }
      else if (cellAt(x, y) === 1) return true; /* games made before: everything blocked bounces */
      return off.includes("obj") && solids.some((s) => x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1);
    }
    const blobHit = (b) => { smallSplat(b.x, b.y, b.tint); b.life = 0; }; /* every hit leaves a splat and starts its clock again */
    function inkTurn(e, dt) {
      if (e.dead || state !== "run") return false;
      if (e.throwing) {
        faceTo(e, player.x);
        if (!e.thrown && e.stT >= 0.7) { e.thrown = true; throwInk(e); }
        if (e.stT >= lenOf(anOf(e, "attack"))) { e.throwing = false; e.inkT = e.ink.every; return false; }
        return true;
      }
      e.inkT = (e.inkT == null ? e.ink.every : e.inkT) - dt;
      if (e.inkT > 0 || Math.hypot(player.x - e.x, player.y - e.y) > CELL * 10 || !INK) return false;
      e.throwing = true; e.thrown = false; e.moving = false; faceTo(e, player.x); act(e, "attack"); return true;
    }
    function throwInk(e) {
      const sc = e.sc || 1, mx = e.x + (e.flip ? -1 : 1) * e.ink.mx * sc, my = e.y + e.ink.my * sc;
      let dx = player.x - mx, dy = player.y - 24 - my; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
      blobs.push({ x: mx + dx * 20, y: my + dy * 20, vx: dx * 100, vy: dy * 100, t: 0, life: 0, dur: 5, tint: e.ink.tint.join(","), follow: e.ink.follow, any: e.ink.any, off: e.ink.off, rep: false, emit: 0 });
    }
    function repelInk() {
      const px = player.x, py = player.y - 24, reach = (20 + 130 * Math.min(1, Math.max(0, (player.repT - 0.3) / 0.3))) * REACH; /* the air stream grows from 20 to 150, times the game's reach */
      /* any blot can be sent back again and again; each press of Space pushes a blot once */
      for (const b of blobs) { if (b.gone || b.repN === player.repN) continue; let dx = b.x - px, dy = b.y - py; const d = Math.hypot(dx, dy); if (d > reach) continue;
        dx /= d || 1; dy /= d || 1; b.vx = dx * 333; b.vy = dy * 333; b.rep = true; b.repN = player.repN; blobHit(b); }
    }
    // Returns true when the ink caught the player.
    function inkFly(dt) {
      for (const b of blobs) {
        if (b.gone) continue; b.t += dt; b.life += dt;
        if (b.follow && !b.rep && player) { let dx = player.x - b.x, dy = player.y - 24 - b.y; const d = Math.hypot(dx, dy) || 1; b.vx += (dx / d) * 100 * dt; b.vy += (dy / d) * 100 * dt; }
        const damp = 1 / (1 + 0.1 * dt); b.vx *= damp; b.vy *= damp;
        const nx = b.x + b.vx * dt; if (inkWall(b, nx, b.y)) { b.vx = -b.vx; blobHit(b); } else b.x = nx;
        const ny = b.y + b.vy * dt; if (inkWall(b, b.x, ny)) { b.vy = -b.vy; blobHit(b); } else b.y = ny;
        b.emit += (b.rep ? 16 : 1.6) * dt; const ang = Math.atan2(b.vy, b.vx);
        while (b.emit >= 1) { b.emit--; const q = R() * TAU, r = R() * 15; inkDrops.push({ x: b.x - Math.cos(ang) * 40 + Math.cos(q) * r, y: b.y - Math.sin(ang) * 40 + Math.sin(q) * r, vx: 0, vy: 0, g: 98, s: 1, t: 0, rot: R() * TAU, tint: b.tint }); }
        if (b.life >= b.dur) { burst(b); continue; }
        if (b.rep) {
          for (const e of enemies) if (!e.dead && (e.kind === "ink" || b.any) && Math.abs(b.x - e.x) < 40 && Math.abs(b.y - (e.y - 40)) < 50) {
            b.gone = true; smallSplat(b.x, b.y, b.tint);
            if (e.kind === "ink" && !e.beat) e.hitT = time; /* "got hit" */
            else knockOut(e, b);
            break;
          }
        } else if (player && !attract && Math.abs(b.x - player.x) < 36 && Math.abs(b.y - (player.y - 24)) < 42) { burst(b); caught(T("Splashed by ink! Back to the start.", "¡Te salpicó la tinta! Vuelves al inicio.")); return true; }
      }
      blobs = blobs.filter((b) => !b.gone); return false;
    }
    // Knocked out by ink: its own fall where the game has one; otherwise (a Storyvore, say) it flashes, is splashed and fades away.
    function knockOut(e, b) {
      e.dead = true; e.moving = false; e.throwing = false; e.chasing = false; e.hitT = time;
      if (!act(e, "defeat")) { e.stT = 0; burst({ x: e.x, y: e.y - 40, tint: b.tint }); }
    }
    function inkFx(dt) {
      splats = splats.filter((p) => (p.t += dt) < 0.8);
      inkDrops = inkDrops.filter((p) => { p.t += dt; if (p.t < 0) return true; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; return p.t < 1; });
    }
    function drawInk() {
      if (!INK) return;
      const put = (fi, tint, x, y, rot, s, alpha) => { const [, , fw, fh, ox, oy] = frames[fi]; ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ctx.drawImage(tinted(fi, tint), -ox, -oy); ctx.restore(); };
      for (const p of inkDrops) if (p.t >= 0) put(INK.part[Math.min(4, Math.floor(p.t * 5))], p.tint, p.x, p.y, p.rot, p.s, 1);
      for (const b of blobs) { const a = b.life > 2 ? 0.525 + 0.275 * Math.cos(TAU * (b.life - 2) / ((b.dur - 2) / 3)) : 1;
        put(INK.blob[Math.floor(b.t * 10 * (b.rep ? 2 : 1)) % 6], b.tint, b.x, b.y, Math.atan2(b.vy, b.vx), 1, a); }
      for (const p of splats) put(INK.splat[Math.min(7, Math.floor(p.t * 10))], p.tint, p.x, p.y, 0, 1, 1);
    }
    function won() { hook = null; state = "won"; wonAt = time; keys = {}; if (player) { player.moving = false; pose(player, "idle"); } if (opts.onWin) opts.onWin(); for (let k = 0; k < 60; k++) sparks.push({ x: player.x, y: player.y - 30, vx: (R() - 0.5) * 520, vy: -R() * 520 - 80, life: 1 + R() * 0.8, c: ["#e5d550", "#e76161", "#63c9c9", "#87d979", "#ce8ce8"][k % 5] }); }
    // ---------- drawing ----------
    let view = { z: 1, ox: 0, oy: 0 }, dpr = 1;
    function resize() {
      dpr = attract ? 1 : Math.min(2, global.devicePixelRatio || 1);
      const r = canvas.getBoundingClientRect(), w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const z = Math.min(w / W, h / H); view = { z, ox: (w - W * z) / 2, oy: (h - H * z) / 2 };
    }
    const toWorld = (sx, sy) => [(sx * dpr - view.ox) / view.z, (sy * dpr - view.oy) / view.z];
    function frameOf(s) {
      if (s.acts) {
        const an = anOf(s, s.st) || anims[s.a]; if (!an) return null; const tot = lenOf(an); let u = s.stT;
        if (an.once) { if (u >= tot) return frames[an.f[an.f.length - 1]]; }
        else { if (s.st === "idle") u += s.ph * tot; u %= tot; }
        for (let i = 0; i < an.f.length; i++) { if (u < an.d[i]) return frames[an.f[i]]; u -= an.d[i]; } return frames[an.f[an.f.length - 1]];
      }
      const an = anims[s.moving && s.aw != null ? s.aw : s.a]; if (!an) return null; if (an.f.length === 1) return frames[an.f[0]];
      const tot = an.total || (an.total = an.d.reduce((a, b) => a + b, 0)); let u = ((s.t / (s.moving ? 0.7 : 1) + s.ph * tot) % tot);
      for (let i = 0; i < an.f.length; i++) { if (u < an.d[i]) return frames[an.f[i]]; u -= an.d[i]; } return frames[an.f[0]];
    }
    // where a piece's body really is in its picture (frames have empty space round it): its first and last solid rows, measured once
    function bodyOf(s, f) {
      if (s._body) return s._body; let top = 0, bot = f[3] - 1;
      try { const c = document.createElement("canvas"); c.width = f[2]; c.height = f[3]; const x = c.getContext("2d"); x.drawImage(pkg._atlas, f[0], f[1], f[2], f[3], 0, 0, f[2], f[3]);
        const d = x.getImageData(0, 0, f[2], f[3]).data, solid = (yy) => { for (let xx = 0; xx < f[2]; xx++) if (d[(yy * f[2] + xx) * 4 + 3] > 40) return true; return false; };
        while (top < f[3] - 1 && !solid(top)) top++; while (bot > top && !solid(bot)) bot--; } catch (e) { }
      return (s._body = { top, bot, w: f[2] });
    }
    function drawSprite(s) {
      const f = frameOf(s); if (!f) return; const [fx, fy, fw, fh, ox, oy] = f, sc = s.sc || 1;
      const puff = s === player && s.repT != null && !has(s, "attack") && s.repT >= 0.3 && s.repT < 0.45 ? Math.sin(((s.repT - 0.3) / 0.15) * Math.PI) * 0.08 : 0; /* players with no swing of their own puff as they blow */
      const wob = s.moving && !s.acts, bob = wob ? Math.abs(Math.sin(s.t * 11)) * -5 : 0, sq = wob ? 1 + Math.sin(s.t * 22) * 0.03 : 1; /* pieces with no walk of their own bob along */
      ctx.save(); if (s.hitT && time - s.hitT < 0.3) ctx.globalAlpha = 0.112 + ((time - s.hitT) / 0.3) * 0.888; if (s.dead) { const dl = has(s, "defeat") ? lenOf(anOf(s, "defeat")) : 0; if (s.stT > dl) ctx.globalAlpha = Math.max(0, 1 - (s.stT - dl)); }
      const sub = s.sub || 0; /* swimming: how far into the water (0 on land, 1 swimming) */
      let wl = 0; if (sub > 0) { const bd = bodyOf(s, f), feet = (bd.bot - oy) * sc; wl = s.y + feet + sub * Math.sin(time * 3.4) * 2.2; /* the waterline, at their feet on land */
        ctx.translate(Math.round(s.x), Math.round(wl)); ctx.beginPath(); ctx.rect(-400, -1200, 800, 1200); ctx.clip();
        ctx.translate(0, -feet + sub * (bd.bot - bd.top) * sc * 0.36); ctx.rotate(sub * Math.sin(time * 2.2) * 0.05); } /* about two thirds of them stays above the water */
      else ctx.translate(Math.round(s.x), Math.round(s.y + bob));
      ctx.scale((s.flip ? -sc : sc) * sq * (1 + puff), (sc / sq) * (1 - puff));
      ctx.drawImage(pkg._atlas, fx, fy, fw, fh, -ox, -oy, fw, fh); ctx.restore();
      if (sub > 0) { /* the waterline round them, and a ring spreading out now and then */
        const rx = Math.max(14, (s._body.bot - s._body.top) * sc * 0.38), ph = (time * 0.7) % 1; ctx.save(); ctx.lineWidth = 2;
        ctx.strokeStyle = `rgba(232,248,255,${0.7 * sub})`; ctx.beginPath(); ctx.ellipse(s.x, wl, rx, 5, 0, 0, TAU); ctx.stroke();
        ctx.strokeStyle = `rgba(232,248,255,${0.4 * sub * (1 - ph)})`; ctx.beginPath(); ctx.ellipse(s.x, wl, rx * (1 + ph * 0.9), 5 + ph * 4, 0, 0, TAU); ctx.stroke(); ctx.restore();
      }
    }
    function draw() {
      resize(); const z = view.z;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#161c2e"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      let sx = 0, sy = 0; if (shake > 0) { sx = (R() - 0.5) * 14 * shake * z; sy = (R() - 0.5) * 14 * shake * z; }
      ctx.save(); ctx.translate(view.ox + sx, view.oy + sy); ctx.scale(z, z); ctx.imageSmoothingEnabled = z < 1;
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      if (SC._bg) ctx.drawImage(SC._bg, 0, 0, W, H);
      const vis = S.filter((s) => !s.hidden && !s.gone).sort((a, b) => a.y + (a.z || 0) - (b.y + (b.z || 0)));
      // goals glow softly so players can find them
      if (!attract) for (const g of goals) if (!g.fired) { const p = 0.5 + 0.5 * Math.sin(time * 3); ctx.save(); ctx.globalAlpha = 0.25 + 0.25 * p; ctx.fillStyle = "#e5d550"; ctx.beginPath(); ctx.ellipse(g.x, g.y, 46 + 8 * p, 16 + 3 * p, 0, 0, TAU); ctx.fill(); ctx.restore(); }
      if (!attract) for (const d of doors) if (d.to != null) { const p = 0.5 + 0.5 * Math.sin(time * 3 + 1); ctx.save(); ctx.globalAlpha = 0.22 + 0.22 * p; ctx.fillStyle = "#63c9c9"; ctx.beginPath(); ctx.ellipse(d.x, d.y + 6, 40 + 6 * p, 14 + 2 * p, 0, 0, TAU); ctx.fill(); ctx.restore(); }
      if (!attract && SC.exits) edgeMarks();
      /* the catch zone is shown in the editor only; in play the enemy is just itself */
      for (const it of items) if (!it.hidden) { ctx.save(); ctx.globalAlpha = 0.35 + 0.2 * Math.sin(time * 4 + it.i); ctx.fillStyle = "#fffbd8"; ctx.beginPath(); ctx.ellipse(it.x, it.y, 22, 8, 0, 0, TAU); ctx.fill(); ctx.restore(); }
      for (const p of S) if (p.role === "powerup" && !p.hidden && !p.away) { const q = 0.5 + 0.5 * Math.sin(time * 3 + p.i); ctx.save(); ctx.globalAlpha = 0.3 + 0.3 * q; ctx.fillStyle = "#ffe27a"; ctx.beginPath(); ctx.ellipse(p.x, p.y, 26 + 6 * q, 9 + 2 * q, 0, 0, TAU); ctx.fill(); ctx.restore(); }
      if (!attract) drawSight();
      for (const s of vis) drawSprite(s);
      if (!attract) drawHook();
      if (!attract) drawMarks();
      drawBlow();
      drawInk();
      for (const p of sparks) { ctx.globalAlpha = Math.min(1, p.life * 2); ctx.fillStyle = p.c; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); } ctx.globalAlpha = 1;
      ctx.restore();
      // time of day, lights and weather, over the whole picture
      ctx.save(); ctx.translate(view.ox + sx, view.oy + sy); ctx.beginPath(); ctx.rect(0, 0, W * z, H * z); ctx.clip();
      if (SC.tint && SC.tint.join() !== "255,255,255") { ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = `rgb(${SC.tint.join(",")})`; ctx.fillRect(0, 0, W * z, H * z); }
      ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingEnabled = true;
      for (const L of SC.lights || []) {
        let l = L;
        if (L.on != null) { /* carried by a piece (a Storyvore's flame): goes where it goes, faces where it faces, fades when it's beaten */
          const s = SS[si] && SS[si].cast[L.on]; if (!s || s.away || s.hidden || s.gone) continue;
          const fade = s.dead ? Math.max(0, 1 - s.stT) : 1; if (fade <= 0) continue;
          l = { ...L, x: s.x + (s.flip ? -L.dx : L.dx), y: s.y + L.dy, e: L.e * fade };
        }
        const rgb = l.c.join(",");
        if (l.sw) { /* fireflies: small lights drifting round their spot, each glowing up and fading on its own rhythm */
          const n = Math.max(4, Math.round(l.r / 128 * 7)); ctx.globalAlpha = Math.min(1, l.e * 0.35); const R0 = l.r * z * 0.7; ctx.drawImage(blob(rgb), l.x * z - R0, l.y * z - R0, R0 * 2, R0 * 2);
          for (let k = 0; k < n; k++) {
            const h = (s) => { const v = Math.sin((l.x * 0.017 + l.y * 0.031 + k * 3.7 + s) * 127.1) * 43758.5453; return v - Math.floor(v); }, R = l.r * 0.55;
            const a = h(1) * TAU + time * (0.25 + h(2) * 0.35) * (h(3) > 0.5 ? 1 : -1), d = R * (0.25 + 0.75 * h(4));
            const x = l.x + Math.cos(a) * d + Math.sin(time * (0.8 + h(5)) + k) * 10, y = l.y + Math.sin(a) * d * 0.6 + Math.cos(time * (0.7 + h(6)) + k) * 8;
            const g = Math.max(0, Math.sin(time * (0.9 + h(7) * 1.4) + h(8) * TAU)) ** 1.5, r = 16 * z;
            ctx.globalAlpha = Math.min(1, l.e * 4 * g); ctx.drawImage(blob("255,250,200"), x * z - r * 0.5, y * z - r * 0.5, r, r); ctx.drawImage(blob(rgb), x * z - r, y * z - r, r * 2, r * 2);
          }
          continue;
        }
        /* a flame wobbles at several speeds at once and dips now and then; how much depends on the light (f) */
        const f = l.f == null ? 1 : l.f, p = l.x * 0.013 + l.y * 0.007, n = 0.42 * Math.sin(time * 5.6 + p) + 0.28 * Math.sin(time * 14.5 + p * 2.7) + 0.18 * Math.sin(time * 23 + p * 4.1) + 0.12 * Math.sin(time * 37 + p * 5.3);
        const dip = Math.max(0, Math.sin(time * 10 + p * 3.3) * Math.sin(time * 4.4 + p * 1.9)), fl = 1 + f * (0.2 * n - 0.16 * dip * dip), r = l.r * z * (0.94 + 0.06 * fl);
        const jx = f * 1.6 * Math.sin(time * 7.5 + p * 2.2) * z, jy = f * 1.1 * Math.sin(time * 12 + p * 3.8) * z;
        ctx.globalAlpha = Math.max(0, Math.min(1, l.e * fl)); ctx.drawImage(blob(rgb), l.x * z + jx - r, l.y * z + jy - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      weather(z); ctx.restore();
      if (!attract) { overlay(z, sx, sy); }
      if (tr) drawTrans(z);
    }
    // The repel's air stream: a ring growing from the player, added as light, fading in and out.
    function drawBlow() {
      const t = player && player.repT; if (t == null || t < 0.3 || t > 0.6 || pkg.blow == null) return;
      const k = (t - 0.3) / 0.3, sc = (0.12577 + 0.87423 * k) * REACH, a = t < 0.5 ? 0.456 * (t - 0.3) / 0.2 : 0.456 * (0.6 - t) / 0.1, [fx, fy, fw, fh] = frames[pkg.blow];
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.max(0, a); ctx.translate(player.x, player.y - 24); ctx.scale(sc, sc);
      ctx.drawImage(pkg._atlas, fx, fy, fw, fh, -fw / 2, -fh / 2, fw, fh); ctx.restore();
    }
    // Soft arrows on the edges that lead to another scene, so players know they can walk that way.
    function edgeMarks() {
      const p = 0.5 + 0.5 * Math.sin(time * 3), ex = SC.exits;
      ctx.save(); ctx.fillStyle = "#fffbd8"; ctx.strokeStyle = "rgba(22,28,46,0.55)"; ctx.lineWidth = 2;
      for (const [e, x, y, a] of [["e", W - 22 + 4 * p, H / 2, 0], ["w", 22 - 4 * p, H / 2, Math.PI], ["s", W / 2, H - 20 + 4 * p, Math.PI / 2], ["n", W / 2, 22 - 4 * p, -Math.PI / 2]]) {
        if (ex[e] == null || !SCENES[ex[e]]) continue;
        ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.globalAlpha = 0.55 + 0.35 * p;
        for (const o of [-14, 6]) { ctx.beginPath(); ctx.moveTo(o, -14); ctx.lineTo(o + 14, 0); ctx.lineTo(o, 14); ctx.lineTo(o + 5, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); }
        ctx.restore();
      }
      ctx.restore();
    }
    // The change between scenes, drawn over the finished frame.
    let slideBuf = null;
    function drawTrans(z) {
      const cw = canvas.width, ch = canvas.height, t = tr.t;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (tr.how === "slide") {
        const q = Math.min(1, t / tr.dur), p = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2, d = { e: [-1, 0], w: [1, 0], s: [0, -1], n: [0, 1] }[tr.dir] || [-1, 0];
        if (!slideBuf || slideBuf.width !== cw || slideBuf.height !== ch) { slideBuf = document.createElement("canvas"); slideBuf.width = cw; slideBuf.height = ch; }
        const b = slideBuf.getContext("2d"); b.clearRect(0, 0, cw, ch); b.drawImage(canvas, 0, 0);
        ctx.fillStyle = "#161c2e"; ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(tr.snap, d[0] * p * cw, d[1] * p * ch); ctx.drawImage(slideBuf, -d[0] * (1 - p) * cw, -d[1] * (1 - p) * ch);
      } else {
        const out = !tr.swapped, k = out ? Math.min(1, t / tr.half) : Math.max(0, 1 - (t - tr.half) / tr.half);
        if (tr.how === "circle") {
          const px = (out ? tr.cx : player ? player.x : W / 2) * z + view.ox, py = (out ? tr.cy : player ? player.y - 30 : H / 2) * z + view.oy, rMax = Math.hypot(cw, ch), r = rMax * (1 - k);
          ctx.fillStyle = "#161c2e"; ctx.beginPath(); ctx.rect(0, 0, cw, ch); ctx.arc(px, py, Math.max(0, r), 0, TAU, true); ctx.fill("evenodd");
        } else { ctx.globalAlpha = k; ctx.fillStyle = "#161c2e"; ctx.fillRect(0, 0, cw, ch); }
      }
      ctx.restore();
    }
    // weather: a light version of the editor's, in screen space
    const drops = []; { const r = rnd((SC.seed || pkg.seed || 3) * 7 + 3); for (let i = 0; i < 160; i++) drops.push([r(), r(), r(), r()]); }
    function weather(z) {
      const k = SC.weather, w = W * z, h = H * z; if (!k || k === "clear") return;
      if (k === "rain") { ctx.fillStyle = "rgba(60,80,110,0.16)"; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = "rgba(200,225,255,0.5)"; ctx.lineWidth = Math.max(1, 2 * z); ctx.beginPath(); for (const d of drops) { const y = ((d[1] * h + time * 520 * z) % h), x = ((d[0] * w - y * 0.3) % w + w) % w, l = (14 + d[2] * 12) * z; ctx.moveTo(x, y); ctx.lineTo(x - l * 0.3, y + l); } ctx.stroke(); }
      else if (k === "snow") { ctx.fillStyle = "rgba(225,235,255,0.14)"; ctx.fillRect(0, 0, w, h); ctx.fillStyle = "rgba(255,255,255,0.9)"; for (const d of drops) { const s = Math.max(1.5, (d[3] < 0.2 ? 4 : 2) * z * 1.5), y = (d[1] * h + time * (40 + 60 * d[3]) * z) % h, x = ((d[0] * w + Math.sin(time * 1.3 + d[2] * 6) * 12 * z) % w + w) % w; ctx.fillRect(x, y, s, s); } }
      else if (k === "petals") { const cols = ["#ffb3d1", "#ffd6e7", "#ff8fbf"]; drops.forEach((d, i) => { if (i % 2) return; const s = (d[3] < 0.3 ? 6 : 4) * z * 1.4, y = (d[1] * h + time * 45 * z) % h, x = ((d[0] * w + Math.sin(time + d[2] * 6) * 16 * z) % w + w) % w; ctx.fillStyle = cols[i % 3]; ctx.fillRect(x, y, s, s * 0.6); }); }
      else if (k === "fireflies") { ctx.globalCompositeOperation = "lighter"; drops.forEach((d, i) => { if (i % 3) return; const g = Math.pow(Math.max(0, Math.sin(time * (1 + d[2]) + d[3] * 6)), 1.6); if (g < 0.05) return; const x = d[0] * w + Math.sin(time * 0.7 + i) * 8 * z, y = d[1] * h + Math.cos(time * 0.9 + i) * 6 * z, r = 10 * z * 1.5; ctx.globalAlpha = g; ctx.drawImage(blob("255,245,160"), x - r, y - r, r * 2, r * 2); }); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; }
      else if (k === "fog" || k === "cloudy") {
        // soft banks of fog or cloud shadow drifting slowly left to right: each comes in past the left edge and goes out past the right
        const fog = k === "fog", R = (fog ? 360 : 320) * z, span = w + 2 * R, loop = fog ? 60 : 48; /* a minute or so to cross: slow, like the editor */
        ctx.save(); ctx.fillStyle = fog ? "rgba(235,240,245,0.2)" : "rgba(60,70,90,0.08)"; ctx.fillRect(0, 0, w, h);
        if (!fog) ctx.globalCompositeOperation = "multiply";
        const bl = puff(fog);
        for (let i = 0; i < (fog ? 14 : 7); i++) {
          const d = drops[i], rx = ((fog ? 160 : 180) + d[2] * (fog ? 200 : 140)) * z, y = d[1] * h;
          const x = (((d[0] * span + (time / loop) * span) % span) + span) % span - R;
          ctx.drawImage(bl, x - rx, y - rx * 0.62, rx * 2, rx * 1.24);
        }
        ctx.restore();
      }
    }
    const puffs = {};
    function puff(fog) { /* one soft round blob, drawn once */
      if (puffs[fog]) return puffs[fog];
      const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      if (fog) { g.addColorStop(0, "rgba(245,248,250,0.35)"); g.addColorStop(1, "rgba(245,248,250,0)"); } else { g.addColorStop(0, "rgba(120,130,150,0.35)"); g.addColorStop(1, "rgba(255,255,255,0)"); }
      x.fillStyle = g; x.fillRect(0, 0, 128, 128); return (puffs[fog] = c);
    }
    // ---------- messages and the score ----------
    function panel(x, y, w, h, fill = "#ffffff") { ctx.fillStyle = "rgba(22,28,46,0.18)"; ctx.beginPath(); ctx.roundRect(x + 3 * dpr, y + 5 * dpr, w, h, 14 * dpr); ctx.fill(); ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, 14 * dpr); ctx.fill(); ctx.strokeStyle = fill === "#ffffff" ? "#e6e6e6" : fill; ctx.lineWidth = 2 * dpr; ctx.stroke(); }
    const font = (px, w = 700) => `${w} ${px * dpr}px Fredoka, Nunito, system-ui, sans-serif`;
    function overlay(z, sx, sy) {
      const cw = canvas.width, ch = canvas.height; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      // a friend's words
      if (state === "run" && player && !attract) for (const f of friends) { /* "…" over a friend with something new to say */
        if (f === talking || f.done || f.leaveAt || !wordsOf(f).length) continue; const fr = frameOf(f), top = (f.y - (fr ? fr[5] * (f.sc || 1) : 60)) * z + view.oy + sy, x = f.x * z + view.ox + sx, bob = Math.sin(time * 3 + (f.ph || 0) * 6) * 3 * dpr;
        const w = 34 * dpr, h = 22 * dpr, y = top - h - 8 * dpr + bob; ctx.fillStyle = "rgba(22,28,46,.18)"; ctx.beginPath(); ctx.roundRect(x - w / 2 + 2 * dpr, y + 3 * dpr, w, h, 11 * dpr); ctx.fill();
        ctx.fillStyle = waiting(f) ? "#fff6c2" : "#ffffff"; ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 11 * dpr); ctx.fill(); ctx.beginPath(); ctx.moveTo(x - 5 * dpr, y + h - 1); ctx.lineTo(x + 5 * dpr, y + h - 1); ctx.lineTo(x, y + h + 6 * dpr); ctx.fill();
        ctx.fillStyle = "#485884"; ctx.font = font(16); ctx.fillText(waiting(f) && (f.li || 0) > 0 ? "?" : "…", x, y + h / 2 - 2 * dpr);
      }
      if (talking && state === "run") {
        const words = wordsOf(talking), text = words[Math.min(talking.li || 0, words.length - 1)] || "", more = (talking.li || 0) < words.length - 1 || (!talking.done && !waiting(talking));
        ctx.font = font(17, 600); const lines = wrapText(ctx, text, 260 * dpr), lh = 22 * dpr, hint = more ? ((talking.li || 0) < words.length - 1 ? (TOUCH ? T("Tap ▸", "Toca ▸") : T("Space ▸", "Espacio ▸")) : (TOUCH ? T("Tap ✓", "Toca ✓") : T("Space ✓", "Espacio ✓"))) : "", foot = hint ? 18 * dpr : 0;
        const w = Math.max(hint ? 110 * dpr : 0, ...lines.map((l) => ctx.measureText(l).width)) + 34 * dpr, h = lines.length * lh + 24 * dpr + foot;
        const fr = frameOf(talking), top = (talking.y - (fr ? fr[5] * (talking.sc || 1) : 60)) * z + view.oy + sy;
        let x = talking.x * z + view.ox + sx - w / 2, y = top - h - 16 * dpr; x = Math.max(8 * dpr, Math.min(cw - w - 8 * dpr, x)); y = Math.max(8 * dpr, y);
        panel(x, y, w, h); ctx.fillStyle = "#161c2e"; lines.forEach((l, i) => ctx.fillText(l, x + w / 2, y + 12 * dpr + lh * (i + 0.5)));
        if (hint) { ctx.font = font(12, 700); ctx.fillStyle = "#4697ac"; ctx.textAlign = "right"; ctx.fillText(hint, x + w - 14 * dpr, y + h - 15 * dpr); ctx.textAlign = "center"; if (words.length > 1) { ctx.textAlign = "left"; ctx.fillStyle = "#9aa3bd"; ctx.fillText(`${(talking.li || 0) + 1}/${words.length}`, x + 14 * dpr, y + h - 15 * dpr); ctx.textAlign = "center"; } }
        const tx = Math.max(x + 20 * dpr, Math.min(x + w - 20 * dpr, talking.x * z + view.ox + sx)); ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.moveTo(tx - 9 * dpr, y + h - 2 * dpr); ctx.lineTo(tx + 9 * dpr, y + h - 2 * dpr); ctx.lineTo(tx, y + h + 12 * dpr); ctx.fill();
      }
      // the score
      if (items.length && state !== "intro") { const label = T(`${got} / ${items.length} found`, `${got} / ${items.length} encontrados`); ctx.font = font(18); const w = ctx.measureText(label).width + 36 * dpr; panel(14 * dpr, 14 * dpr, w, 40 * dpr); ctx.fillStyle = "#485884"; ctx.fillText(label, 14 * dpr + w / 2, 34 * dpr); }
      if (msg && time < msgUntil && (state === "run" || state === "caught")) { ctx.font = font(22); const w = Math.min(cw - 40 * dpr, ctx.measureText(msg).width + 50 * dpr); panel((cw - w) / 2, ch - 86 * dpr, w, 56 * dpr, "#161c2e"); ctx.fillStyle = "#fff"; ctx.fillText(msg, cw / 2, ch - 58 * dpr); }
      if (state === "intro") {
        const I = introT || gameIntro(), w = Math.min(cw - 40 * dpr, 560 * dpr); ctx.font = font(17, 600); const lines = I.text ? wrapText(ctx, I.text, w - 60 * dpr) : [];
        const h = (176 + lines.length * 24) * dpr, x = (cw - w) / 2, y = (ch - h) / 2; panel(x, y, w, h);
        ctx.fillStyle = "#485884"; ctx.font = font(30); ctx.fillText(I.title, cw / 2, y + 40 * dpr);
        ctx.fillStyle = "#485884"; ctx.font = font(15, 600); ctx.fillText(I.by, cw / 2, y + 70 * dpr);
        ctx.fillStyle = "#161c2e"; ctx.font = font(17, 600); lines.forEach((l, i) => ctx.fillText(l, cw / 2, y + 100 * dpr + i * 24 * dpr));
        ctx.fillStyle = "#924159"; ctx.font = font(18); ctx.fillText(player ? I.go : T("This game needs a player", "Este juego necesita un jugador"), cw / 2, y + h - 30 * dpr);
        if (player) { ctx.fillStyle = "#485884"; ctx.font = font(14, 600); ctx.fillText([T("Arrows or WASD to move", "Flechas o WASD para moverte"), T("hold Shift to run", "Mayús para correr"), abil.repel ? T("Space to talk or repel", "Espacio para hablar o repeler") : T("Space to talk", "Espacio para hablar"), abil.grapple ? T("X to throw your thread", "X para lanzar tu hilo") : ""].filter(Boolean).join(" · "), cw / 2, y + h - 58 * dpr); }
      }
      if (state === "won") {
        const w = Math.min(cw - 40 * dpr, 560 * dpr); ctx.font = font(18, 600); const lines = wrapText(ctx, pkg.winText || T("You made it!", "¡Lo lograste!"), w - 60 * dpr), h = (160 + lines.length * 26) * dpr, x = (cw - w) / 2, y = (ch - h) / 2;
        panel(x, y, w, h); ctx.fillStyle = "#924159"; ctx.font = font(34); ctx.fillText(T("Story stitched!", "¡Historia cosida!"), cw / 2, y + 44 * dpr);
        ctx.fillStyle = "#161c2e"; ctx.font = font(18, 600); lines.forEach((l, i) => ctx.fillText(l, cw / 2, y + 86 * dpr + i * 26 * dpr));
        ctx.fillStyle = "#485884"; ctx.font = font(15, 600); ctx.fillText((tries ? T(`Caught ${tries} time${tries === 1 ? "" : "s"} along the way. `, `Te atraparon ${tries} ${tries === 1 ? "vez" : "veces"} por el camino. `) : "") + T("Press Space to play again", "Pulsa Espacio para jugar otra vez"), cw / 2, y + h - 30 * dpr);
      }
    }
    restart();
    // ---------- the loop ----------
    const fps = attract ? (opts.fps || 15) : 60;
    let paused = false;
    function tick(ts) {
      if (!alive) return; raf = requestAnimationFrame(tick); if (paused) { last = ts; return; }
      if (attract && ts - last < 1000 / fps) return;
      const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0); last = ts;
      if (shake > 0) shake = Math.max(0, shake - dt);
      update(dt); draw();
    }
    raf = requestAnimationFrame(tick);
    return {
      stop() { alive = false; cancelAnimationFrame(raf); removeEventListener("keydown", kd); removeEventListener("keyup", ku); },
      pause(v) { paused = v; }, restart,
      /* draws one step now, without waiting for the browser to animate (for preview pictures, even in a background tab) */
      frame(dt = 1 / 12) { update(dt); draw(); }, get state() { return state; }, get player() { return player; }, get scene() { return si; }, get cast() { return S; }, get abilities() { return abil; }, get hook() { return hook; }, draw,
    };
  }
  global.TBPlay = { create, load };
})(window);
