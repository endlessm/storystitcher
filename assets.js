/* SceneStitcher asset registry: game sprites, Brand Guidelines art, PatchWorkShop pieces, tiles and regional palettes. */
(function (global) {
  "use strict";
  // Every file is fetched once; asking again returns the same request, so files can be started early and awaited later.
  const I = {}, J = {};
  const img = (src) => I[src] || (I[src] = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't load " + src)); i.src = src; }));
  const json = (src) => J[src] || (J[src] = fetch(src).then((r) => { if (!r.ok) throw new Error(src); return r.json(); }));
  // Pages that hold almost nothing shown in the library load after SceneStitcher opens rather than holding it up.
  // Until then their pictures are simply blank; the app redraws once they arrive (A.later).
  const LATER = /^(variants_[123]\.png|sketches\/)/;
  let later = [];
  const lazy = (src) => { const i = new Image(); later.push(new Promise((res) => { i.onload = i.onerror = res; })); i.src = src; return i; };
  const page = (base, p) => (LATER.test(p) ? Promise.resolve(lazy(base + p)) : img(base + p));

  const PRETTY = {
    house_1: "Cottage", house_2: "Yarn-roof cottage", ruined_house: "Ruined cottage", inn: "Inn (InkKeep)", temple: "Temple", tower: "Tower",
    eternal_loom: "The Eternal Loom", monk: "Moss MothBane", musician: "The Musician", cat: "The Frays End cat", button_girl: "Bree ButtonBoon",
    elder_pink: "Elder (pink robe)", elder_purple: "Elder (purple robe)", sheep: "BobbleBleat", sheep_2: "BobbleBleat (grazing)", moth: "MemoryMoth", moth_fly: "MemoryMoth (flying)",
    flower: "Flowers", bush: "Bush", mushroom: "Mushroom", rock: "Rock", fabric_rock: "Fabric rock", water_rock: "Water rock", hiding_mushroom: "Hushroom",
    books: "Books", spool: "Spool", barrel: "Ink barrel", needle: "Needle", sign: "Signpost", barley: "Barley", carrot: "Carrots", tomato: "Tomatoes",
    crochet_1: "Crochenthemum", crochet_2: "Crochenthemum (2)", potion_1: "Ink bottle (blue)", potion_2: "Ink bottle", butterfly: "WonderWing", butterfly_2: "WonderWing (2)", butterfly_3: "WonderWing (3)",
  };
  const cap = (s) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  function gameInfo(k) {
    let m;
    if ((m = k.match(/^tree_(\w+)$/))) return m[1].startsWith("void") ? ["Trees", "Void-touched tree " + (+m[1].slice(5) + 1)] : ["Trees", cap(m[1]) + " tree"];
    if (["house_1", "house_2", "ruined_house", "inn", "temple", "tower", "eternal_loom"].includes(k)) return ["Buildings", PRETTY[k]];
    if ((m = k.match(/^townie_(\d+)$/))) return ["Threadlings", "Threadling " + (+m[1] + 1)];
    if ((m = k.match(/^weaver_(\w+)$/))) return ["Characters", "StoryWeaver (" + m[1] + ")"];
    if ((m = k.match(/^juggler_(\w+)$/))) return ["Characters", "Juggling Elder (" + m[1] + ")"];
    if ((m = k.match(/^witch_(\w+)$/))) return ["Characters", "KnitWitch (" + m[1] + ")"];
    if (["elder_pink", "elder_purple", "monk", "musician", "cat", "button_girl"].includes(k)) return ["Characters", PRETTY[k]];
    if ((m = k.match(/^bunny_(\w+)$/))) return ["Creatures", "SpindleHop (" + m[1] + ")"];
    if ((m = k.match(/^capycorn_(\w+)$/))) return ["Creatures", "CapyCorn (" + m[1].replace("_", " ") + ")"];
    if (/^sheep|^butterfly|hiding_mushroom/.test(k)) return ["Creatures", PRETTY[k]];
    if ((m = k.match(/^ink_attack_(\w+)$/))) return ["Enemies", "InkDrinker attacking (" + m[1] + ")"];
    if ((m = k.match(/^ink_(\w+)$/))) return ["Enemies", "InkDrinker (" + m[1] + ")"];
    if ((m = k.match(/^vore_walk_(\w+)$/))) return ["Enemies", "Storyvore walking (" + m[1] + ")"];
    if ((m = k.match(/^vore_(\w+)$/))) return ["Enemies", "Storyvore (" + m[1] + ")"];
    if ((m = k.match(/^torch_(\w+)$/))) return ["Enemies", "Storyvore with lantern (" + m[1] + ")"];
    if (/^moth/.test(k)) return ["Enemies", PRETTY[k]];
    if (["barley", "carrot", "tomato"].includes(k)) return ["Crops", PRETTY[k]];
    if ((m = k.match(/^singing_stone_(\d)$/))) return ["Props", "Singing stone " + (+m[1] + 1)];
    return ["Props", PRETTY[k] || cap(k)];
  }
  const WINDOWS = { house_1: [0, -55, [255, 210, 90], 110], house_2: [0, -55, [255, 210, 90], 110], inn: [0, -60, [255, 200, 100], 150], eternal_loom: [0, 20, [190, 240, 255], 220] };

  async function load(base = "") {
    const A = { items: new Map(), tex: {}, regions: { standard: {} }, regionNames: { standard: "Frays End" }, cats: {} };
    // start every file now, in parallel; the steps below then pick them up in order
    for (const f of ["variants.json", "drive.json", "brand.json", "enemies.json", "extras.json", "cliffdetails.json", "townie_parts.json", "motion.json", "dedupe.json", "acts.json"]) json(base + f).catch(() => null);
    json(base + "variants.json").then((v) => v.pages.forEach((p) => { if (!LATER.test(p)) img(base + p).catch(() => null); })).catch(() => null);
    json(base + "drive.json").then((v) => v.pages.forEach((p) => img(base + p).catch(() => null))).catch(() => null);
    json(base + "brand.json").then((v) => v.pages.forEach((p) => img(base + p).catch(() => null))).catch(() => null);
    json(base + "enemies.json").then((v) => img(base + v.page).catch(() => null)).catch(() => null);
    json(base + "extras.json").then((v) => img(base + v.page).catch(() => null)).catch(() => null);
    img(base + "townie_parts.png").catch(() => null);
    json(base + "acts.json").then((v) => v.pages.forEach((p) => img(base + p).catch(() => null))).catch(() => null);
    const [tiles, stamps, pws] = await Promise.all([json(base + "tiles.json"), json(base + "stamps.json"), json(base + "pws.json")]);
    A.tiles = tiles;
    const texFiles = { "res://assets/first_party/tiles/Bridge_All.png": "tex_Bridge_All.png", "res://assets/first_party/tiles/Cliff_Tiles.png": "tex_Cliff_Tiles.png",
      "res://assets/first_party/tiles/Dirt_Tiles.png": "tex_Dirt_Tiles.png", "res://assets/first_party/tiles/Grass_And_Sand_Tiles.png": "tex_Grass_And_Sand_Tiles.png",
      "res://assets/first_party/tiles/Grass_Tiles_Light.png": "tex_Grass_Tiles_Light.png", "res://assets/first_party/tiles/Void_Tiles_Chromakey.png": "tex_Void_Tiles_Chromakey.png",
      "res://assets/first_party/tiles/fence.png": "tex_fence.png", "res://assets/third_party/tiny-swords/Terrain/Water/Water.png": "tex_Water.png" };
    const pages = [base + "stamps.png", ...pws.pages.map((p) => base + p), base + "tex_foam.png", ...Object.values(texFiles).map((f) => base + f)];
    const imgs = await Promise.all(pages.map(img));
    const stampImg = imgs[0], pwsImgs = imgs.slice(1, 1 + pws.pages.length); A.foamImg = imgs[1 + pws.pages.length];
    Object.keys(texFiles).forEach((k, i) => { A.tex[k] = imgs[2 + pws.pages.length + i]; });
    A.texFor = (path, region) => (region && A.regions[region] && A.regions[region][path]) || A.tex[path];
    for (const [k, m] of Object.entries(stamps)) {
      const [cat, name] = gameInfo(k), u = global.TBGen.uniqueKey(k);
      A.items.set("game:" + k, { id: "game:" + k, src: "game", key: k, img: stampImg, x: m.x, y: m.y, w: m.w, h: m.h, ax: m.ax, ay: m.ay, frames: 1, name, cat, unique: u,
        structure: ["house_1", "house_2", "ruined_house", "inn", "temple", "tower"].includes(k), window: WINDOWS[k] });
    }
    for (const [id, m] of Object.entries(pws.items)) {
      const file = m.file || "", part = /^(door|window|chimney|windowbox|ivy)/.test(file);
      A.items.set(id, { id, src: "pws", key: id.slice(4), img: pwsImgs[m.page], x: m.x, y: m.y, w: m.w, h: m.h, ax: m.ax, ay: m.ay, frames: 1, name: m.name, cat: m.cat,
        structure: /structures/i.test(m.cat), part, file, ow: m.ow, oh: m.oh, ox: m.ox, oy: m.oy });
    }
    // Every colour and state of the game's own art, read from its SpriteFrames and textures.
    try {
      const v = await json(base + "variants.json"), vImgs = await Promise.all(v.pages.map((p) => page(base, p)));
      const have = new Set();
      for (const k of Object.keys(stamps)) { const g = global.TBExport && global.TBExport.gameNode(k); if (!g) continue; if (g.frames) have.add(g.frames); for (const r of Object.values(g.res || {})) have.add(r); }
      for (const [k, m] of Object.entries(v.items)) {
        if (m.ref.frames && have.has(m.ref.frames)) continue;
        A.items.set("game:" + k, { id: "game:" + k, src: "game", key: k, img: vImgs[m.page], x: m.x, y: m.y, w: m.w, h: m.h, ax: m.ax, ay: m.ay, frames: 1, name: m.name, cat: m.cat, ref: m.ref,
          structure: m.cat === "Houses" || m.cat === "Buildings" });
      }
    } catch (e) { }
    // The team's original pixel art from Google Drive (Threadbare Pixel Art), with its own names and folders.
    try {
      const dv = await json(base + "drive.json"), dImgs = await Promise.all(dv.pages.map((p) => img(base + p)));
      for (const [k, m] of Object.entries(dv.items))
        A.items.set("drive:" + k, { id: "drive:" + k, src: "drive", key: k, img: dImgs[m.page], x: m.x, y: m.y, w: m.w, h: m.h, ax: m.ax, ay: m.ay, frames: 1, name: m.name, cat: m.folder[1], driveFolder: m.folder, file: m.file,
          structure: m.folder[0] === "Structures" });
    } catch (e) { }
    // Brand Guidelines art.
    try {
      const brand = await json(base + "brand.json");
      const bImgs = await Promise.all(brand.pages.map((p) => img(base + p)));
      for (const [id, m] of Object.entries(brand.items)) {
        if (m.kind === "tileset") continue;
        A.items.set(id, { id, src: "brand", key: id.slice(6), img: bImgs[m.page], x: m.x, y: m.y, w: m.fw, h: m.fh, ax: m.ax, ay: m.ay, k: m.scale || 1, frames: 1, name: m.name, cat: m.cat,
          unique: m.unique || null, colourway: m.colourway, anims: m.anims, sheet: { at: m.at, fw: m.sheetFW, fh: m.sheetFH, frames: m.frames || 1, cols: m.cols || 1 } });
        A.sheetPages = brand.sheetPages || [];
      }
      for (const [rk, r] of Object.entries(brand.regions || {})) {
        A.regionNames[rk] = r.name; A.regions[rk] = {};
        await Promise.all(Object.entries(r.textures).map(async ([orig, file]) => { try { A.regions[rk][orig] = await img(base + file); } catch (e) { } }));
        A.regions[rk]._files = r.textures;
        if (r.waterAnim) (A.waterAnimSpecs = A.waterAnimSpecs || {})[rk] = r.waterAnim; /* for Motion's Animated water */
        if (r.plainWater) { /* the water is just its base colour: the commonest colour of its first water tile */
          const wi = A.regions[rk]["res://assets/third_party/tiny-swords/Terrain/Water/Water.png"];
          if (wi) { const c = document.createElement("canvas"); c.width = wi.naturalWidth; c.height = wi.naturalHeight; const x = c.getContext("2d"); x.drawImage(wi, 0, 0);
            const d = x.getImageData(0, 0, c.width, c.height).data, n = {}; let best = null;
            for (let i = 0; i < d.length; i += 4) { const k = d[i] + "," + d[i + 1] + "," + d[i + 2]; n[k] = (n[k] || 0) + 1; if (!best || n[k] > n[best]) best = k; }
            A.regions[rk]._waterBase = `rgb(${best})`; }
        }
      }
      A.brandLoaded = true;
    } catch (e) { A.brandLoaded = false; }
    // Enemies, every colour in every animation state (from the game's own SpriteFrames, the brand sheets,
    // and recolours of the matching state where a colour was never drawn in that pose).
    try {
      const en = await json(base + "enemies.json"), eImg = await img(base + en.page);
      for (const [n, m] of Object.entries(en.items)) {
        const it = { id: (m.src === "game" ? "game:en_" : "brand:en_") + n, src: m.src === "game" ? "game" : "brand", key: "en_" + n, img: eImg, x: m.x, y: m.y, w: m.w, h: m.h, ax: m.ax, ay: m.ay, k: 1, frames: 1,
          name: n, cat: m.folder[1], libFolder: m.folder, libName: n, noDedupe: true, derived: m.src === "derived" };
        if (m.src === "game") it.ref = m.ref;
        if (m.src === "brand") { const b = A.items.get(m.brand); if (b) { it.sheet = b.sheet; it.anims = b.anims; it.defAnim = m.anim; it.defFrame = m.frame || 0; } }
        A.items.set(it.id, it);
      }
      // the older one-picture-per-colour enemies stay usable in saved scenes, but the library shows the full set instead
      for (const it of A.items.values()) {
        if (it.libFolder) continue;
        if (it.src === "game" && /^(ink_|ink_attack_|vore_|vore_walk_|torch_|moth$|moth_fly$)/.test(it.key || "")) it.libraryHidden = true;
        if (it.src === "brand" && /^(inkdrinker_|storyvore_|memorymoth_)/.test(it.key || "")) it.libraryHidden = true;
        if (it.src === "drive" && /^(InkDrinker|Storyvore)_(Blue|Green|Grey|Purple|Red|Yellow)_/.test(it.name || "")) it.libraryHidden = true;
        if (it.src === "drive" && it.name === "InkDrinker_Ink") it.libraryHidden = true; // a "Missing" placeholder on Drive, not art
      }
    } catch (e) { }
    // Extra colourways made from the game's own palettes (e.g. Bree ButtonBoon in the StoryWeaver colours).
    try {
      const ex = await json(base + "extras.json"), xImg = await img(base + ex.page);
      for (const [n, m] of Object.entries(ex.items))
        A.items.set("brand:x_" + n, { id: "brand:x_" + n, src: "brand", key: "x_" + n, img: xImg, x: m.x, y: m.y, w: m.w, h: m.h, ax: m.ax, ay: m.ay, k: 1, frames: 1,
          name: n, cat: m.folder[1], libFolder: m.folder, libName: n, noDedupe: true, derived: true });
    } catch (e) { }
    // Cliff details from the game's mines (Cliff_Mines_Tiles): doorways, stairs, shafts and hatches, one cliff tile each.
    try {
      const cd = await json(base + "cliffdetails.json"), cImg = await img(base + cd.page);
      for (const [n, m] of Object.entries(cd.items))
        A.items.set("game:cd_" + n, { id: "game:cd_" + n, src: "game", key: "cd_" + n, img: cImg, x: m.x, y: m.y, w: m.w, h: m.h, ax: m.ax, ay: m.ay, k: 1, frames: 1,
          name: n, cat: m.folder[1], libFolder: m.folder, libName: n, noDedupe: true, ref: m.ref, cell: true });
    } catch (e) { }
    // Threadling body parts and the game's colour palettes, for the Threadling maker.
    try { A.townie = await json(base + "townie_parts.json"); A.townieSheet = await img(base + "townie_parts.png"); } catch (e) { A.townie = null; }
    // Game TileSets, used when a Godot export swaps in a recoloured tile set.
    A.tres = {};
    await Promise.all(["exterior_floors", "elevation_2", "water", "foam_2", "bridges", "fence", "void_chromakey"].map(async (n) => {
      try { const r = await fetch(base + "tres/" + n + ".tres.txt"); if (r.ok) A.tres[n + ".tres"] = await r.text(); } catch (e) { }
    }));
    if (!A.tiles.tiles.foam) A.tiles.tiles.foam = { w: 128, h: 128, ox: 0, oy: 0 };
    // Idle animations for Motion mode (pictures load the first time Motion is switched on).
    try {
      const mo = await json(base + "motion.json");
      for (const [id, m] of Object.entries(mo.items)) {
        const it = A.items.get(id); if (!it) continue;
        it.mo = { src: m.s, p: m.p, pp: m.pp, f: m.f, w: m.w, h: m.h, ox: m.ox, oy: m.oy, d: m.d, total: m.d.reduce((x, y) => x + y, 0), ok: false };
      }
      let ready = null;
      A.ensureMotion = () => ready || (ready = (async () => {
        const g = await Promise.all(mo.gpages.map((p) => img(base + p)));
        const need = new Set(); for (const it of A.items.values()) if (it.mo && it.mo.src === "b") need.add(it.mo.p);
        const b = {}; await Promise.all([...need].map(async (i) => { try { b[i] = await img(base + A.sheetPages[i]); } catch (e) { } }));
        try { A.foamSheet = await img(base + "gt/Foam.png"); } catch (e) { }
        for (const it of A.items.values()) {
          const m = it.mo; if (!m || m.src === "a") continue;
          m.imgs = m.f.map((_, i) => (m.src === "g" ? g[m.pp ? m.pp[i] : m.p] : b[m.p]));
          m.ok = m.imgs.every(Boolean);
        }
        return true;
      })());
    } catch (e) { A.ensureMotion = async () => false; }
    // The frames of one action for a library piece, anchored where that piece's own picture is anchored.
    A.actFrames = (it, st) => {
      const S = it && it.act && A.acts && A.acts.sets[it.act.set], s = S && S.states[st]; if (!s) return null;
      return { img: A.actPages[s.p], f: s.f, w: s.w, h: s.h, ox: it.act.ax - s.tx, oy: it.act.ay - s.ty, d: s.d, loop: s.loop, hold: s.hold };
    };
    A.actsOf = (it) => { const S = it && it.act && A.acts && A.acts.sets[it.act.set]; return S ? Object.keys(S.states) : []; };
    A.kindOf = (it) => { const S = it && it.act && A.acts && A.acts.sets[it.act.set]; return S ? S.kind : null; };
    // Every action of the game's players and enemies: idle, walk, run, attack and defeat, cut from the Brand Guidelines
    // sheets with the timings of the game's own AnimationPlayers. Each library picture knows which frame it is, so the
    // piece starts moving from exactly where it stands.
    try {
      const ac = await json(base + "acts.json"); A.acts = ac; A.actPages = await Promise.all(ac.pages.map((p) => img(base + p)));
      for (const [id, [sid, st, fi, ax, ay]] of Object.entries(ac.items)) {
        const it = A.items.get(id); if (!it || !ac.sets[sid]) continue;
        it.act = { set: sid, rest: st, frame: fi, ax, ay };
        const f = A.actFrames(it, st); if (!f) continue;
        const d = f.d.slice(); if (!f.loop) d[d.length - 1] += 1; /* a fall or a throw rests on its last frame, then starts again */
        it.mo = { src: "a", f: f.f, w: f.w, h: f.h, ox: f.ox, oy: f.oy, d, total: d.reduce((x, y) => x + y, 0), ok: true, imgs: f.f.map(() => f.img) };
      }
    } catch (e) { A.acts = null; }
    // The InkDrinker's ink, from the game: the blob it throws (6 frames), the small splat where it lands (8) and the droplets
    // of its trail and its burst (5). All white, tinted when drawn, as the game tints them.
    try { const [blob, splat, part] = await Promise.all(["ink_blob.png", "ink_splat.png", "ink_particle.png"].map((f) => img(base + f))); A.ink = { blob, splat, part }; } catch (e) { A.ink = null; }
    // The repel's air stream (the game's PlayerRepel blow), for every player, whatever they look like.
    try { A.blow = await img(base + "repel_blow.png"); } catch (e) { A.blow = null; }
    // The game guard's cone of sight and its "!", for enemies that can see.
    try { const [cone, mark] = await Promise.all([img(base + "sight_cone.png"), img(base + "sight_mark.png")]); A.sight = { cone, mark }; } catch (e) { A.sight = null; }
    // The Eternal Loom's wooden floor and walls, to paint with.
    try { const [floor, walls] = await Promise.all([img(base + "loom_floor.png"), img(base + "loom_walls.png")]); A.loom = { floor, walls }; } catch (e) { A.loom = null; }
    try { A.dedupe = await json(base + "dedupe.json"); } catch (e) { A.dedupe = null; }
    A.later = Promise.all(later);
    // Animated water (a Motion option): each ground's own water animation, fetched the first time it is wanted
    A.waterAnims = {};
    A.ensureWaterAnim = (region) => (A.waterAnims[region] = A.waterAnims[region] || json(base + "brand.json").then((br) => {
      const spec = (A.waterAnimSpecs && A.waterAnimSpecs[region]) || br.waterAnimStandard; /* Frays End, and any ground without its own */
      return img(base + spec.sheet).then((im) => ({ ...spec, img: im }));
    }).catch(() => null));
    { const fire = A.items.get("game:v_376420eb87"); if (fire) fire.window = [0, -38, [255, 160, 70], 150]; } /* Stella's stealth fire glows at dusk and night */
    A.get = (id) => A.items.get(id);
    A.has = (k) => A.items.has("game:" + k);
    A.alpha = {};
    A.hit = (it, px, py) => { // pixel-accurate hit test inside an item frame
      if (!it.img.naturalWidth) return true; /* still loading: treat the whole frame as solid */
      const key = it.img.src; let d = A.alpha[key];
      if (!d) { const c = document.createElement("canvas"); c.width = it.img.naturalWidth; c.height = it.img.naturalHeight; const x = c.getContext("2d"); x.drawImage(it.img, 0, 0); d = A.alpha[key] = { w: c.width, data: x.getImageData(0, 0, c.width, c.height).data }; }
      const X = Math.floor(px), Y = Math.floor(py); if (X < 0 || Y < 0 || X >= it.w || Y >= it.h) return false;
      return d.data[((it.y + Y) * d.w + it.x + X) * 4 + 3] > 20;
    };
    // Anything marked lab: true is a prototype: it only shows in the StoryStitcher Lab (lab/), never for learners
    if (!(global.TB_CONFIG && global.TB_CONFIG.lab)) for (const [k, a] of A.items) if (a.lab) A.items.delete(k);
    return A;
  }
  global.TBAssets = { load };
})(window);
