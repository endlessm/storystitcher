/* SceneStitcher renderer: draws a project (terrain layers, sprite layers, lights, time and weather). */
(function (global) {
  "use strict";
  const G = global.TBGen, CELL = 64, NB = G.NB;
  const TIMES = G.TIMES;
  const TERRAIN_LAYERS = [
    { key: "water", name: "Water" }, { key: "ground", name: "Ground" }, { key: "meadow", name: "Light grass" },
    { key: "cliff", name: "Cliffs" }, { key: "path", name: "Paths" }, { key: "void", name: "The Void" },
    { key: "bridge", name: "Bridges" }, { key: "fence", name: "Fences" }, { key: "wood", name: "The Loom's floor and walls" },
  ];

  function decode(s, n) { const a = new Uint8Array(n); if (typeof s === "string") for (let i = 0; i < n && i < s.length; i++) a[i] = s.charCodeAt(i) - 48; return a; }
  function encode(a) { let s = ""; for (let i = 0; i < a.length; i++) s += String.fromCharCode(48 + a[i]); return s; }

  // A live, editable terrain grid built from the project's stored strings.
  class Terrain {
    constructor(t) {
      this.gx0 = t.gx0; this.gy0 = t.gy0; this.gw = t.gw; this.gh = t.gh; this.base = t.base || "grass";
      const n = this.gw * this.gh; this.L = {};
      for (const k of ["water", "meadow", "cliff", "path", "void", "bridge", "fence", "land", "wood", "block"]) this.L[k] = decode(t[k], n); /* wood: 1 the Loom's plank floor, 2 a Loom wall; block: the Collision layer, 1 a wall, 2 walkable, never drawn in the game */
    }
    static empty(D, base = "grass") { return new Terrain({ gx0: D.gx0, gy0: D.gy0, gw: D.gw, gh: D.gh, base }); }
    idx(x, y) { return (x < this.gx0 || y < this.gy0 || x >= this.gx0 + this.gw || y >= this.gy0 + this.gh) ? -1 : (y - this.gy0) * this.gw + (x - this.gx0); }
    get(k, x, y) { const i = this.idx(x, y); return i < 0 ? 0 : this.L[k][i]; }
    set(k, x, y, v) { const i = this.idx(x, y); if (i >= 0) this.L[k][i] = v; }
    toJSON() { const o = { gx0: this.gx0, gy0: this.gy0, gw: this.gw, gh: this.gh, base: this.base }; for (const k in this.L) o[k] = encode(this.L[k]); return o; }
    land(x, y) { return this.idx(x, y) >= 0 && !this.get("water", x, y); }
  }

  function maskAt(test, x, y) { let m = 0; for (let b = 0; b < 8; b++) if (test(x + NB[b][0], y + NB[b][1])) m |= 1 << b; return m; }

  // ---------- terrain ----------
  const FOAM = "res://assets/third_party/tiny-swords/Terrain/Water/Foam/Foam.png";
  function drawTile(ctx, A, key, x, y, region) {
    const t = A.tiles.tiles[key]; if (!t) return;
    const rf = key === "foam" && region && A.regions[region] && A.regions[region][FOAM]; // recoloured foam sheet: frame 0 sits at (32,32)
    const img = key === "foam" ? (rf || A.foamImg) : A.texFor(t.tex, region);
    if (!img) return;
    const cx = x * CELL + 32, cy = y * CELL + 32;
    const sx = key === "foam" ? (rf ? 32 : 0) : t.rx, sy = key === "foam" ? (rf ? 32 : 0) : t.ry;
    ctx.drawImage(img, sx, sy, t.w, t.h, Math.round(cx - t.w / 2 - t.ox), Math.round(cy - t.h / 2 - t.oy), t.w, t.h);
  }
  function eachTile(T, name, test, A, fn) {
    const table = A.tiles.terrains[name]; if (!table) return;
    for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) {
      if (!test(x, y)) continue; const key = table[maskAt(test, x, y)] || table[255]; if (key) fn(key, x, y);
    }
  }
  function drawTerrain(ctx, T, name, test, A, region) { eachTile(T, name, test, A, (k, x, y) => drawTile(ctx, A, k, x, y, region)); }
  const groundName = (b) => (["grass", "sand", "dirt", "lightgrass"].includes(b) ? b : "grass");

  // Returns a canvas covering the whole working grid; world origin sits at (-gx0*64, -gy0*64).
  // The base ground plus every stacked tile layer (each with its own tile set), bottom to top.
  // part: undefined for everything; "water" for just the base water (Motion mode draws the foam live on top); "above" for the rest.
  function terrainCanvas(project, A, hidden = {}, part) {
    const T = project._T, cv = document.createElement("canvas"); cv.width = T.gw * CELL; cv.height = T.gh * CELL;
    const c = cv.getContext("2d"); c.imageSmoothingEnabled = false;
    c.drawImage(layerCanvas(T, project.region || "standard", A, hidden, false, project.ink, part), 0, 0);
    if (part !== "water") for (const tl of project.tileLayers || []) if (!tl.hidden && tl._T) c.drawImage(layerCanvas(tl._T, tl.region || "standard", A, {}, true, false), (tl._T.gx0 - T.gx0) * CELL, (tl._T.gy0 - T.gy0) * CELL);
    return cv;
  }
  // One tile layer. An overlay layer is see-through except where something is painted on it.
  function layerCanvas(T, region, A, hidden, overlay, ink, part) {
    const cv = document.createElement("canvas"); cv.width = T.gw * CELL; cv.height = T.gh * CELL;
    const c = cv.getContext("2d"); c.imageSmoothingEnabled = false; c.translate(-T.gx0 * CELL, -T.gy0 * CELL);
    const all = (x, y) => T.idx(x, y) >= 0;
    const project = { ink: !overlay && ink };
    // ink water uses the InkWell's own water and foam tiles, whatever the region
    const wr = project.ink && A.regions && A.regions.inkwell ? "inkwell" : region, inkTiles = wr === "inkwell" && region !== "inkwell";
    if (!hidden.water && part !== "above") {
      const wk = A.tiles.terrains.water[0];
      if (!overlay) { c.fillStyle = project.ink ? "#2b2550" : "#3fb6b0"; c.fillRect(T.gx0 * CELL, T.gy0 * CELL, T.gw * CELL, T.gh * CELL); }
      const flat = A.regions[wr] && A.regions[wr]._waterBase; /* these tile sets' water is a plain colour */
      if (flat) c.fillStyle = flat;
      for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) if (!overlay || T.get("water", x, y)) { if (flat) c.fillRect(x * CELL, y * CELL, CELL, CELL); else drawTile(c, A, wk, x, y, wr); }
      if (!overlay && project.ink && wr !== "inkwell") { c.save(); c.globalCompositeOperation = "multiply"; c.fillStyle = "rgb(110,85,180)"; c.fillRect(T.gx0 * CELL, T.gy0 * CELL, T.gw * CELL, T.gh * CELL); c.restore(); }
      if (part !== "water") for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) {
        if (T.get("water", x, y)) continue;
        if (NB.some(([dx, dy]) => T.get("water", x + dx, y + dy) && !T.get("bridge", x + dx, y + dy))) drawTile(c, A, "foam", x, y, wr);
      }
    }
    if (part === "water") return cv;
    const land = overlay ? (x, y) => T.get("land", x, y) === 1 && !T.get("water", x, y) : (x, y) => all(x, y) && (hidden.water || !T.get("water", x, y));
    if (!hidden.ground) drawTerrain(c, T, groundName(T.base), land, A, region);
    if (!hidden.meadow) drawTerrain(c, T, "lightgrass", (x, y) => (overlay ? !T.get("water", x, y) : land(x, y)) && T.get("meadow", x, y) && !T.get("cliff", x, y) && !T.get("path", x, y), A, region);
    if (!hidden.cliff) {
      /* 1 is raised ground (grass on top); 2 is a bare cliff, built only from the full cliff tiles, tops and sides */
      drawTerrain(c, T, "stone", (x, y) => T.get("cliff", x, y) >= 1, A, region);
      drawTerrain(c, T, T.base === "lightgrass" ? "lightgrass" : "grass", (x, y) => T.get("cliff", x, y) === 1, A, region);
    }
    if (!hidden.path) {
      drawTerrain(c, T, "sand", (x, y) => T.get("path", x, y) === 1, A, region);
      drawTerrain(c, T, "dirt", (x, y) => T.get("path", x, y) === 2, A, region);
    }
    if (!hidden.wood && T.L.wood && T.L.wood.some((v) => v) && A.loom) {
      /* The Eternal Loom's wooden floor: three plank tiles, every other tile a little darker (the Loom's tiled_shader),
         and its wooden walls standing on it. */
      for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) {
        const w = T.get("wood", x, y); if (!w) continue; const h = (G.hash2(x, y, 31) + 1) / 2;
        c.drawImage(A.loom.floor, Math.min(2, Math.floor(h * 3)) * 64, 0, 64, 64, x * CELL, y * CELL, CELL, CELL);
        if ((((x + y) % 2) + 2) % 2) { c.save(); c.globalCompositeOperation = "multiply"; c.fillStyle = "rgb(206,206,206)"; c.fillRect(x * CELL, y * CELL, CELL, CELL); c.restore(); }
        if (w === 2) c.drawImage(A.loom.walls, (G.hash2(x, y, 57) > 0.4 ? 1 : 0) * 64, 0, 64, 64, x * CELL, y * CELL, CELL, CELL);
      }
    }
    if (!hidden.void && T.L.void.some((v) => v)) {
      const vc = document.createElement("canvas"); vc.width = cv.width; vc.height = cv.height;
      const v = vc.getContext("2d"); v.imageSmoothingEnabled = false; v.translate(-T.gx0 * CELL, -T.gy0 * CELL);
      drawTerrain(v, T, "void", (x, y) => T.get("void", x, y) === 1, A, region);
      const id = v.getImageData(0, 0, vc.width, vc.height), d = id.data, W = vc.width;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 250 && d[i + 1] < 6 && d[i + 2] < 6 && d[i + 3] > 250) {
          const p = i / 4, X = p % W, Y = (p / W) | 0, h = (G.hash2(X >> 1, Y >> 1, 77) + 1) / 2;
          const star = h > 0.993 ? 200 + 55 * ((h - 0.993) / 0.007) : 0;
          d[i] = star || 22; d[i + 1] = star || 28; d[i + 2] = star ? Math.min(255, star + 20) : 46;
        }
      }
      v.putImageData(id, 0, 0); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(vc, 0, 0); c.translate(-T.gx0 * CELL, -T.gy0 * CELL);
    }
    if (!hidden.bridge) drawTerrain(c, T, "bridge", (x, y) => T.get("bridge", x, y) === 1, A, region);
    if (!hidden.fence) drawTerrain(c, T, "fence", (x, y) => T.get("fence", x, y) === 1, A, region);
    return cv;
  }

  // ---------- sprites ----------
  // Draw order. Auto depth sorts by feet position; house parts (doors, windows, chimneys, window boxes, ivy, from any art
  // set) sit on the structure they overlap, just in front of it, wherever on the house they are placed. The game does the
  // same (TBPack gives each part a depth offset from attachedParts), so a house built in the editor plays as it looks.
  const PART = /(^|[\s_\-/])(door|doors|window|windows|windowbox|chimney|chimneys|ivy|planter|planters|shutter|shutters)([\s_\-.]|$)/i;
  const isPart = (a) => !!a && !a.structure && !a.act && (a.part || (a.driveFolder && a.driveFolder[0] === "House parts") || PART.test([a.file, a.name, a.key].filter(Boolean).join(" ")));
  function attachedParts(project, A) {
    const L = project.layers.filter((l) => l.type === "sprite" && !l.hidden), out = new Map();
    const structs = L.filter((l) => { const a = A.get(l.asset); return a && a.structure; });
    if (!structs.length) return out;
    for (const l of L) {
      const a = A.get(l.asset); if (!isPart(a)) continue; const lsc = l.scale || 1, cy = l.y - a.ay * lsc + (a.h * lsc) / 2; /* the middle of the part */
      let best = null;
      for (const s of structs) {
        const b = A.get(s.asset), sc = s.scale || 1, x0 = s.x - b.ax * sc, y0 = s.y - b.ay * sc;
        if (l.x >= x0 && l.x <= x0 + b.w * sc && cy >= y0 - 8 && cy <= y0 + b.h * sc + 8) { if (!best || s.y > best.y) best = s; }
      }
      if (best) out.set(l, best);
    }
    return out;
  }
  function ordered(project, A) {
    const L = project.layers.filter((l) => (l.type === "sprite") && !l.hidden);
    if (project.autoDepth === false) return L;
    const on = attachedParts(project, A), key = new Map();
    L.forEach((l, i) => {
      const s = on.get(l); let k = l.y;
      if (s) k = Math.max(l.y, s.y + 0.01 + (project.layers.indexOf(l) * 1e-6)); /* a part low on the wall is in front anyway */
      key.set(l, k + i * 1e-7 + (l.z || 0));
    });
    return L.slice().sort((a, b) => key.get(a) - key.get(b));
  }
  // ---------- motion ----------
  // Every scene that moves plays on one loop: long enough for its slowest idle (at most 4 s). Each idle is nudged to repeat
  // a whole number of times inside it, so a GIF or video of one loop has no jump at the seam.
  const hash01 = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
  const FOAM_LOOP = 0.8; /* the game's foam: 8 frames at 10 a second */
  // Water that moves in Motion: InkWell and DrowsyDowns play their tile set's own water animation (from the Brand
  // Guidelines), a 768-pixel block of water tiled across the scene. The number is one pass of it, in seconds.
  const WATER_PASS = (wa) => wa.n * wa.frame; /* one pass of a water animation, in seconds */
  // Animated water (ticked in Motion): the ground's own water animation, a 768-pixel block tiled across the scene
  function liveWater(c, T, wa, t, D) {
    const x0 = T.gx0 * CELL, y0 = T.gy0 * CELL, w = T.gw * CELL, h = T.gh * CELL;
    const k = Math.max(1, Math.round(D / WATER_PASS(wa))), f = Math.floor((((t / D) * k) % 1) * wa.n) % wa.n, sx = (f % wa.cols) * wa.fw, sy = Math.floor(f / wa.cols) * wa.fh;
    c.save(); c.beginPath(); c.rect(x0, y0, w, h); c.clip();
    for (let by = Math.floor(y0 / wa.fh) * wa.fh; by < y0 + h; by += wa.fh) for (let bx = Math.floor(x0 / wa.fw) * wa.fw; bx < x0 + w; bx += wa.fw) c.drawImage(wa.img, sx, sy, wa.fw, wa.fh, bx, by, wa.fw, wa.fh);
    c.restore();
  }
  const waterAnimOf = (project, A) => (project.waterAnim && A.waterAnimReady && A.waterAnimReady[project.region || "standard"]) || null;
  const WATER = "res://assets/third_party/tiny-swords/Terrain/Water/Water.png";
  const hasWater = (T) => { const w = T.L.water; for (let i = 0; i < w.length; i++) if (w[i]) return true; return false; };
  function motionLoop(project, A) {
    let D = FOAM_LOOP;
    for (const l of project.layers) if (l.type === "sprite" && !l.hidden) { const a = A.get(l.asset); if (a && a.mo) D = Math.max(D, a.mo.total / (l.speed || 1)); }
    D = Math.min(4, Math.round(D * 20) / 20);
    D = Math.max(D, WEATHER_LOOP[project.weather] || 0); /* slow clouds, fog and petals need a longer loop */
    if (project.flicker !== false && (project.layers.some((l) => l.type === "light" && !l.hidden) || (project.lights || []).length)) D = Math.max(D, 4); /* candlelight needs time to wander, or it looks like a pulse */
    const wa = waterAnimOf(project, A); if (wa && project._T && hasWater(project._T)) D = Math.max(D, WATER_PASS(wa));
    return D;
  }
  const phaseOf = (l) => (l.phase == null ? hash01(l.id) : l.phase);
  function frameAt(a, l, t, D) {
    const m = a.mo, nat = m.total / (l.speed || 1), k = Math.max(1, Math.round(D / nat));
    let u = (((t * k) / D + phaseOf(l)) % 1 + 1) % 1 * m.total;
    for (let i = 0; i < m.d.length; i++) { if (u < m.d[i]) return i; u -= m.d[i]; }
    return m.d.length - 1;
  }
  function foamCells(T) {
    const out = [];
    for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) {
      if (T.get("water", x, y)) continue;
      if (NB.some(([dx, dy]) => T.get("water", x + dx, y + dy) && !T.get("bridge", x + dx, y + dy))) out.push([x, y, Math.floor(hash01(x + "," + y) * 8)]);
    }
    return out;
  }
  // The terrain and every sprite, in world units. t is the time in seconds (null for a still picture). Returns the loop length.
  function drawWorld(c, project, A, t) {
    const T = project._T, hidden = hiddenTerrain(project);
    if (!project._tc) project._tc = terrainCanvas(project, A, hidden);
    const tc = project._tc, ox = T.gx0 * CELL, oy = T.gy0 * CELL, moving = t != null && A.foamSheet; /* the water stays still; the foam ripples */
    const D = t == null ? 0 : motionLoop(project, A);
    if (!moving || hidden.water) c.drawImage(tc, ox, oy);
    else {
      if (!tc._w) { tc._w = terrainCanvas(project, A, hidden, "water"); tc._a = terrainCanvas(project, A, hidden, "above"); tc._foam = foamCells(T); }
      const wa = waterAnimOf(project, A); if (wa) liveWater(c, T, wa, t, D); else c.drawImage(tc._w, ox, oy);
      const sheet = (A.regions[project.region] && A.regions[project.region][FOAM]) || A.foamSheet, k = Math.max(1, Math.round(D / FOAM_LOOP)), u = (t * k / D) * 8;
      for (const [x, y, h] of tc._foam) { const f = (Math.floor(u) + h) % 8; c.drawImage(sheet, 32 + 192 * f, 32, 128, 128, x * CELL + 32 - 64, y * CELL + 32 - 64, 128, 128); }
      c.drawImage(tc._a, ox, oy);
    }
    for (const l of ordered(project, A)) drawSprite(c, l, A, t, D);
    return D;
  }
  function drawSprite(ctx, l, A, t, D) {
    const a = A.get(l.asset); if (!a) return;
    if (t != null && a.mo && a.mo.ok) {
      const i = frameAt(a, l, t, D || a.mo.total), fr = a.mo.f[i], m = a.mo, sc = (l.scale || 1) * (a.k || 1);
      ctx.save(); ctx.globalAlpha = l.opacity == null ? 1 : l.opacity; ctx.translate(Math.round(l.x), Math.round(l.y)); ctx.scale(l.flip ? -sc : sc, sc);
      if (l.ghost) ctx.filter = "grayscale(0.7) brightness(1.15)";
      ctx.drawImage(m.imgs[i], fr[0], fr[1], m.w, m.h, -m.ox, -m.oy, m.w, m.h);
      ctx.restore(); return;
    }
    const f = a.frames > 1 ? Math.min(a.frames - 1, Math.max(0, l.frame || 0)) : 0;
    const sc = (l.scale || 1) * (a.k || 1);
    ctx.save(); ctx.globalAlpha = l.opacity == null ? 1 : l.opacity; ctx.translate(Math.round(l.x), Math.round(l.y)); ctx.scale(l.flip ? -sc : sc, sc);
    if (l.ghost) ctx.filter = "grayscale(0.7) brightness(1.15)";
    ctx.drawImage(a.img, a.x + f * a.w, a.y, a.w, a.h, -a.ax, -a.ay, a.w, a.h);
    ctx.restore();
  }
  function spriteRect(l, A) {
    const a = A.get(l.asset); if (!a) return null; const sc = (l.scale || 1) * (a.k || 1);
    const x0 = l.flip ? l.x - (a.w - a.ax) * sc : l.x - a.ax * sc;
    return { x: x0, y: l.y - a.ay * sc, w: a.w * sc, h: a.h * sc };
  }

  // ---------- light, time and weather ----------
  // Lights, as in the Threadbare Engine and SceneStitcher: soft glows added over the scene, strongest at dusk and night,
  // each with a kind that sets its colour, size, brightness and how it flickers. Fireflies are a small drifting swarm.
  // A scene's own lights are project.lights; torches, campfires and lamps placed as pieces glow by themselves too.
  const LIGHT_KINDS = {
    campfire: { name: "Campfire", c: [255, 140, 50], size: 1.7, e: 1.3, f: 1 },
    torch: { name: "Torch", c: [255, 176, 84], size: 1.15, e: 1.1, f: 0.75 },
    lantern: { name: "Lantern", c: [255, 212, 128], size: 1.05, e: 1, f: 0.3 },
    candle: { name: "Candle", c: [255, 196, 120], size: 0.6, e: 0.9, f: 0.6 },
    magic: { name: "Magic", c: [120, 200, 255], size: 1.3, e: 1.1, f: 0 },
    moon: { name: "Moonlight", c: [176, 196, 255], size: 3, e: 0.75, f: 0 },
    fireflies: { name: "Fireflies", c: [214, 255, 120], size: 1.5, e: 1, f: 0, sw: 1 },
  };
  const GLOWS = /antorcha|lampara|lámpara|vitral|stealth fire|campfire|bonfire(?! sign)|\btorch|lantern|candle|brazier|\blamp\b/i;
  // what a piece glows as: l.glow false never, a kind name always, or by itself when it looks like a light (scenery only)
  // Storyvores carrying a light: their flame can light the scene around them, and the light goes where they go
  const carriesLight = (a) => !!a && !!a.act && /storyvore|torch_/i.test((a.name || "") + " " + (a.key || "")) && /lantern|torch/i.test((a.name || "") + " " + (a.key || ""));
  function glowOf(l, a) {
    if (!a || l.glow === false) return null; if (typeof l.glow === "string" && LIGHT_KINDS[l.glow] && (!a.act || carriesLight(a))) return l.glow; if (a.act) return null;
    if (l.glow != null || (l.role && l.role !== "scenery") || a.window) return null; /* pieces with their own lit window already glow at night */ const n = (a.name || "") + " " + (a.key || "");
    if (!GLOWS.test(n)) return null; return /fire|bonfire|brazier/i.test(n) ? "campfire" : /antorcha|torch/i.test(n) ? "torch" : /candle/i.test(n) ? "candle" : "lantern";
  }
  // where a carrier's flame is, from its feet at size 1 facing right: found once from its picture (the bright warm pixels)
  const lamps = new Map();
  function lampOf(a, A) {
    if (lamps.has(a.id)) return lamps.get(a.id); const k = a.k || 1, guess = { dx: 0, dy: -a.ay * 0.6 / k };
    try {
      const S = 320, c = document.createElement("canvas"); c.width = c.height = S; const x = c.getContext("2d");
      drawSprite(x, { type: "sprite", asset: a.id, x: S / 2, y: S * 0.7, scale: 1 }, A, 0, 0);
      const d = x.getImageData(0, 0, S, S).data; let sx = 0, sy = 0, n = 0, any = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 200) { any++; if (d[i] > 220 && d[i + 1] > 160 && d[i + 2] < 150) { n++; sx += (i / 4) % S; sy += Math.floor(i / 4 / S); } } }
      if (!any) return guess; /* picture not loaded yet: ask again next time */
      const p = n > 8 ? { dx: (sx / n - S / 2) / k, dy: (sy / n - S * 0.7) / k } : guess; lamps.set(a.id, p); return p;
    } catch (e) { return guess; }
  }
  function lightOf(l, kind) { const k = LIGHT_KINDS[kind] || LIGHT_KINDS.lantern; return { c: l.colour || k.c, r: 128 * (l.size == null ? k.size : l.size), e: l.energy == null ? k.e : l.energy, f: l.flicker == null ? k.f : l.flicker, sw: k.sw ? 1 : 0 }; }
  function lightsOf(project, A) {
    const T = TIMES[project.time] || TIMES.midday, out = [];
    for (const l of project.layers) if (l.type === "light" && !l.hidden) out.push({ x: l.x, y: l.y, c: l.colour || [255, 200, 110], r: 128 * (l.size || 1), e: l.energy == null ? 1 : l.energy, f: 1 });
    for (const l of project.lights || []) if (!l.hidden) out.push({ x: l.x, y: l.y, ...lightOf(l, l.kind) });
    for (const l of project.layers) {
      if (l.type !== "sprite" || l.hidden) continue; const a = A.get(l.asset), g = glowOf(l, a); if (!g) continue;
      const sc = (l.scale || 1) * (a.k || 1);
      const own = { colour: l.glowColour, size: l.glowSize, energy: l.glowEnergy, flicker: l.glowFlicker }; /* this piece's own settings for its light */
      if (a.act) { const p = lampOf(a, A), dx = p.dx * sc, dy = p.dy * sc; out.push({ x: l.x + (l.flip ? -dx : dx), y: l.y + dy, ...lightOf(own, g), of: l.id, dx, dy }); continue; } /* follows its carrier in the game */
      const dy = Math.round(a.h * sc * 0.35 - a.ay * sc); out.push({ x: l.x, y: l.y + dy, ...lightOf(own, g), of: l.id, dx: 0, dy }); /* goes with its piece in the game too (a friend walking off, a goal appearing) */
    }
    if (T.lights > 0) for (const l of project.layers) {
      if (l.type !== "sprite" || l.hidden) continue; const a = A.get(l.asset); if (!a || !a.window) continue;
      out.push({ x: l.x + a.window[0] * (l.flip ? -1 : 1), y: l.y + a.window[1], c: a.window[2] || [255, 210, 90], r: a.window[3] || 110, e: 0.9 * T.lights, f: 0.3 });
    }
    return out;
  }
  // Applies tint, lights and weather to ctx, where toScreen maps world to canvas and z is world-to-canvas scale.
  // Soft round glows drawn once and reused, instead of building a new gradient for every light, cloud and firefly on
  // every frame (much cheaper in Motion). stops: [[offset, "r,g,b", alpha], ...]
  const BLOBS = {};
  function blob(stops) {
    const key = JSON.stringify(stops); if (BLOBS[key]) return BLOBS[key];
    const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, rgb, a] of stops) g.addColorStop(o, `rgba(${rgb},${a})`);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128); return (BLOBS[key] = c);
  }
  function drawBlob(c, b, x, y, r, alpha) { if (alpha <= 0.003 || r <= 0) return; c.globalAlpha = Math.min(1, alpha); c.drawImage(b, x - r, y - r, r * 2, r * 2); }
  // Fireflies: a few small lights drifting round a spot, each glowing up and fading on its own rhythm, over a faint haze.
  function fireflyAt(l, k, time) { /* world position and glow (0 to 1) of firefly k at a time in seconds */
    const h = (s) => hash01(l.x * 0.017 + l.y * 0.031 + k * 3.7 + s), R = l.r * 0.55;
    const a = h(1) * 6.283 + time * (0.25 + h(2) * 0.35) * (h(3) > 0.5 ? 1 : -1), d = R * (0.25 + 0.75 * h(4));
    const x = l.x + Math.cos(a) * d + Math.sin(time * (0.8 + h(5)) + k) * 10, y = l.y + Math.sin(a) * d * 0.6 + Math.cos(time * (0.7 + h(6)) + k) * 8;
    return [x, y, Math.max(0, Math.sin(time * (0.9 + h(7) * 1.4) + h(8) * 6.283)) ** 1.5];
  }
  function swarm(ctx, l, toScreen, z, t, D, dim) {
    const rgb = l.c.join(","), n = Math.max(4, Math.round(l.r / 128 * 7)), e = Math.min(1.6, l.e);
    const [cx, cy] = toScreen(l.x, l.y); drawBlob(ctx, blob([[0, rgb, 0.5], [1, rgb, 0]]), cx, cy, l.r * z * 0.7, e * dim * 0.35);
    for (let k = 0; k < n; k++) {
      const time = t == null ? 1.3 + k * 0.9 : (t / (D || 6)) * 6.283 * 2, [x, y, g] = fireflyAt(l, k, time), [sx, sy] = toScreen(x, y), gg = t == null ? 0.55 + 0.45 * hash01(k + l.x) : g;
      drawBlob(ctx, blob([[0, "255,255,230", 1], [0.25, rgb, 0.9], [1, rgb, 0]]), sx, sy, 16 * z, e * gg);
    }
  }
  function effects(ctx, project, A, W, H, toScreen, z, t, D) {
    const T = TIMES[project.time] || TIMES.midday, moving = t != null && D > 0;
    ctx.save(); ctx.globalCompositeOperation = "multiply"; ctx.fillStyle = `rgb(${T.tint.join(",")})`; ctx.fillRect(0, 0, W, H); ctx.restore();
    ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingEnabled = true;
    lightsOf(project, A).forEach((l, i) => {
      const f = l.f == null ? 1 : l.f, rgb = l.c.join(","), dim = T.lights > 0 ? 0.55 : 0.25;
      if (l.sw) { swarm(ctx, l, toScreen, z, moving ? t : null, D, dim); return; }
      // In Motion, lights flicker like candlelight: several wobbles at different speeds (each a whole number of times
      // a loop, so GIFs and videos meet up), every light on its own timing, with a slight sway of the flame. How much
      // depends on the light: a campfire dances, a lantern barely moves, magic and moonlight stay still.
      let fl = 1, jx = 0, jy = 0;
      if (moving && project.flicker !== false && f > 0) {
        const ph = hash01(i * 7.31 + l.x * 0.013 + l.y * 0.007) * 6.283, TAU = 2 * Math.PI, w = (hz, k) => Math.sin(TAU * Math.max(1, Math.round(hz * D)) * t / D + ph * k);
        const n = 0.42 * w(0.9, 1) + 0.28 * w(2.3, 2.7) + 0.18 * w(3.7, 4.1) + 0.12 * w(5.9, 5.3); /* -1 to 1, mostly gentle */
        const gutter = Math.max(0, w(1.6, 3.3) * w(0.7, 1.9)); /* now and then the flame dips */
        fl = 1 + f * (0.2 * n - 0.16 * gutter * gutter);
        jx = f * 1.6 * w(1.2, 2.2); jy = f * 1.1 * w(1.9, 3.8); /* the flame sways a little */
      }
      const [sx0, sy0] = toScreen(l.x, l.y), sx = sx0 + jx * z, sy = sy0 + jy * z, r = l.r * z * (moving ? 0.94 + 0.06 * fl : 1), e = Math.min(1.6, l.e) * dim * fl;
      drawBlob(ctx, blob([[0, rgb, 1], [0.45, rgb, 0.45], [1, rgb, 0]]), sx, sy, r, e);
    });
    ctx.restore();
    const kind = project.weather, u = moving ? t / D : null;
    if (moving && (kind === "fog" || kind === "cloudy" || kind === "fireflies") && W * H > 400000) {
      // soft weather is drawn at half size and scaled up: it looks the same and costs a quarter as much each frame
      const w2 = Math.ceil(W / 2), h2 = Math.ceil(H / 2), lc = (effects._layer = effects._layer || document.createElement("canvas"));
      if (lc.width !== w2 || lc.height !== h2) { lc.width = w2; lc.height = h2; }
      const lx = lc.getContext("2d"); lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, w2, h2);
      weather(lx, kind, w2, h2, project.seed || 1, z / 2, (x, y) => toScreen(x, y).map((v) => v / 2), u, D);
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.globalCompositeOperation = kind === "cloudy" ? "multiply" : kind === "fireflies" ? "lighter" : "source-over"; ctx.drawImage(lc, 0, 0, W, H); ctx.restore();
    } else weather(ctx, kind, W, H, project.seed || 1, z, toScreen, u, D);
  }
  // u (0 to 1) is how far through the loop, or null for a still picture. Everything that moves repeats a whole number of
  // times per loop, so the last frame meets the first. Slow weather sets a longer loop (see WEATHER_LOOP).
  function weather(c, kind, W, H, seed, z, toScreen, u, D) {
    const r = G.rng(seed * 7 + 3), area = (W * H) / (696 * 1038 * z * z);
    const n = (k) => Math.round(k * Math.max(0.3, area)), TAU = 2 * Math.PI, moving = u != null;
    const turns = (perSecond) => Math.max(1, Math.round(perSecond * D)); /* whole cycles per loop */
    const wrap = (v, m) => ((v % m) + m) % m;
    if (kind === "cloudy" || kind === "fog") {
      // soft shapes drifting left to right only: in from the left edge, out past the right, then round again
      const fog = kind === "fog", R = (fog ? 360 : 320) * z, span = W + 2 * R, laps = moving ? turns(1 / WEATHER_LOOP[kind]) : 0;
      c.save(); c.imageSmoothingEnabled = true;
      if (fog) { c.fillStyle = "rgba(235,240,245,0.22)"; c.fillRect(0, 0, W, H); } else c.globalCompositeOperation = "multiply";
      const bl = fog ? blob([[0, "245,248,250", 0.35], [1, "245,248,250", 0]]) : blob([[0, "120,130,150", 0.35], [1, "255,255,255", 0]]);
      for (let i = 0; i < n(fog ? 14 : 7); i++) {
        const x0 = r() * span, y = r() * H, rx = r.range(fog ? 160 : 180, fog ? 360 : 320) * z;
        const x = wrap(x0 + (moving ? laps * u * span : 0), span) - R;
        drawBlob(c, bl, x, y, rx, 1);
      }
      c.restore();
    } else if (kind === "rain") {
      // each drop falls along its own streak's slant, so the movement matches the angle of the rain
      const SLANT = 0.3, down = moving ? turns(0.85) * u * H : 0;
      c.save(); c.fillStyle = "rgba(60,80,110,0.18)"; c.fillRect(0, 0, W, H); c.strokeStyle = "rgba(200,225,255,0.45)"; c.lineWidth = Math.max(1, 2 * z);
      c.beginPath(); /* every drop in one path, stroked once */
      for (let i = 0; i < n(234); i++) { const x0 = r() * W, y = wrap(r() * H + down, H), x = wrap(x0 - SLANT * y, W), l = r.range(14, 26) * z; c.moveTo(x, y); c.lineTo(x - l * SLANT, y + l); }
      c.stroke();
      c.restore();
    } else if (kind === "snow") {
      // bigger flakes fall faster than small ones, and every flake drifts side to side on its own rhythm
      const L = WEATHER_LOOP.snow;
      c.save(); c.fillStyle = "rgba(225,235,255,0.16)"; c.fillRect(0, 0, W, H); c.fillStyle = "rgba(255,255,255,0.9)";
      for (let i = 0; i < n(320); i++) {
        const ph = r(), x0 = r() * W, y0 = r() * H, big = r() < 0.2, s = Math.max(1, (big ? 4 : 2) * z);
        const fall = moving ? turns((big ? 2 : 1) / L) * u * H : 0, k = moving ? Math.max(1, Math.round(D / r.range(4, 8))) : 0;
        const x = wrap(x0 + (moving ? Math.sin(TAU * (k * u + ph)) * (big ? 10 : 14) * z : 0), W), y = wrap(y0 + fall, H);
        c.fillRect(Math.round(x), Math.round(y), s, s);
      }
      c.restore();
    } else if (kind === "petals") {
      // a slow fall with a gentle side to side drift
      const down = moving ? turns(1 / WEATHER_LOOP.petals) * u * H : 0;
      c.save(); const cols = ["#ffb3d1", "#ffd6e7", "#ff8fbf"];
      for (let i = 0; i < n(90); i++) {
        const col = r.pick(cols), ph = r(), k = moving ? Math.max(1, Math.round(D / r.range(4, 7))) : 0, big = r() < 0.3;
        const x = wrap(r() * W + (moving ? Math.sin(TAU * (k * u + ph)) * 16 * z : 0), W), y = wrap(r() * H + down, H), s = Math.max(1, (big ? 6 : 4) * z);
        c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), s, s * 0.6);
      }
      c.restore();
    } else if (kind === "fireflies") {
      // small lights in loose clusters, each glowing up and fading out on its own rhythm
      c.save(); c.globalCompositeOperation = "lighter"; c.imageSmoothingEnabled = true;
      const fb = blob([[0, "255,248,170", 0.95], [0.35, "240,240,120", 0.45], [1, "220,230,90", 0]]);
      for (let k = 0; k < n(6); k++) {
        const cx = r() * W, cy = r() * H, spread = r.range(30, 70) * z, count = Math.round(r.range(5, 9));
        for (let i = 0; i < count; i++) {
          const a = r() * TAU, d = Math.sqrt(r()) * spread, ph = r(), blinks = moving ? Math.max(1, Math.round(D / r.range(2.2, 4))) : 0, wph = r(), wk = moving ? Math.max(1, Math.round(D / r.range(3, 6))) : 0;
          const glow = moving ? Math.pow(Math.max(0, Math.sin(TAU * (blinks * u + ph))), 1.6) : Math.pow(r(), 1.2); /* a softer, longer glow */
          if (glow < 0.03) continue;
          const x = cx + Math.cos(a) * d + (moving ? Math.sin(TAU * (wk * u + wph)) * 6 * z : 0), y = cy + Math.sin(a) * d + (moving ? Math.cos(TAU * (wk * u + wph * 1.7)) * 4 * z : 0);
          drawBlob(c, fb, x, y, 8 * z, glow);
        }
      }
      c.restore();
    }
  }
  // How long one pass of the slow weather takes, in seconds. A Motion scene's loop is at least this long.
  const WEATHER_LOOP = { cloudy: 48, fog: 60, petals: 25, snow: 16, fireflies: 6 };

  // Full-size render for export and thumbnails. outScale multiplies the project's pixel scale.
  function renderProject(project, A, outScale = 1, maxSide = 0, t = null) {
    const s = (project.pixelScale || 1) * outScale, W = project.worldW, H = project.worldH;
    let k = s; if (maxSide) k = Math.min(s, maxSide / Math.max(W, H));
    const out = document.createElement("canvas"); out.width = Math.round(W * k); out.height = Math.round(H * k);
    const c = out.getContext("2d"); c.imageSmoothingEnabled = false;
    c.save(); c.scale(k, k); const D = drawWorld(c, project, A, t);
    c.restore();
    effects(c, project, A, out.width, out.height, (x, y) => [x * k, y * k], k, t, D);
    const sat = project.saturation == null ? 1.2 : project.saturation; let res = out;
    if (sat !== 1) { const t = document.createElement("canvas"); t.width = out.width; t.height = out.height; const tx = t.getContext("2d"); tx.filter = `saturate(${sat}) contrast(1.03)`; tx.drawImage(out, 0, 0); res = t; }
    if (global.TBBoard) global.TBBoard.drawSpeeches(res.getContext("2d"), project, k); /* comic speech scrolls sit on top, untinted */
    return res;
  }
  function hiddenTerrain(project) { const h = {}; for (const l of project.layers) if (l.type === "terrain" && l.hidden) h[l.key] = true; return h; }

  global.TBRender = { LIGHT_KINDS, glowOf, carriesLight, drawTerrain, attachedParts, drawWorld, motionLoop, frameAt, phaseOf, hash01, Terrain, TERRAIN_LAYERS, terrainCanvas, ordered, drawSprite, spriteRect, effects, renderProject, hiddenTerrain, lightsOf, decode, encode };
})(window);
