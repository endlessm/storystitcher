/* SceneStitcher exports: zip writer and the Godot StoryQuest scene package. */
(function (global) {
  "use strict";
  const enc = new TextEncoder();
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u) => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) { // files: [[name, Uint8Array|string]]
    const parts = [], central = []; let off = 0;
    for (let [name, data] of files) {
      if (typeof data === "string") data = enc.encode(data);
      const nb = enc.encode(name), c = crc32(data);
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, c, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(h.buffer), nb, data);
      const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x0800, true); d.setUint32(16, c, true); d.setUint32(20, data.length, true); d.setUint32(24, data.length, true); d.setUint16(28, nb.length, true); d.setUint32(42, off, true);
      central.push(new Uint8Array(d.buffer), nb); off += 30 + nb.length + data.length;
    }
    const size = central.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/zip" });
  }
  const canvasBytes = (cv) => new Promise((res) => cv.toBlob(async (b) => res(new Uint8Array(await b.arrayBuffer())), "image/png"));
  function crop(img, x, y, w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(img, x, y, w, h, 0, 0, w, h); return c; }

  // ---------- Godot ----------
  const P = "res://scenes/game_elements/";
  const SF = P + "characters/components/sprite_frames/";
  function gameNode(k) {
    let m;
    if ((m = k.match(/^tree_void_(\d)$/))) return { scene: P + "props/tree/tree_void_affected.tscn", props: { trunk_variant: +m[1] } };
    if ((m = k.match(/^tree_(\w+)$/))) return { scene: P + "props/tree/tree.tscn", res: { sprite_frames: P + `props/tree/components/tree_spriteframes_${m[1]}.tres` } };
    if (["house_1", "house_2", "ruined_house"].includes(k)) return { scene: P + `props/buildings/house/${k}.tscn` };
    if (["inn", "temple", "tower"].includes(k)) return { scene: P + `props/buildings/${k}/${k}.tscn` };
    if (k === "eternal_loom") return { scene: P + "props/eternal_loom/eternal_loom.tscn" };
    if (k === "cat") return { scene: P + "characters/npcs/cat/cat.tscn" };
    if ((m = k.match(/^townie_(\d+)$/))) return { scene: P + "characters/npcs/townie.tscn", props: { character_seed: 7000 + (+m[1]) * 37 }, townie: true };
    if ((m = k.match(/^witch_(\w+)$/))) return { frames: P + `props/checkpoint/components/knitwitch_frames_${m[1]}.tres`, anim: "idle" };
    if ((m = k.match(/^ink_attack_(\w+)$/))) return { frames: P + `characters/enemies/throwing_enemy/components/ink_drinker_frames_${m[1]}.tres`, anim: "attack", frame: 1 };
    if ((m = k.match(/^ink_(\w+)$/))) return { frames: P + `characters/enemies/throwing_enemy/components/ink_drinker_frames_${m[1]}.tres`, anim: "idle" };
    if ((m = k.match(/^vore_walk_(\w+)$/))) return { frames: P + `characters/enemies/guard/components/storyvore_frames_${m[1]}.tres`, anim: "walk", frame: 1 };
    if ((m = k.match(/^vore_(\w+)$/))) return { frames: P + `characters/enemies/guard/components/storyvore_frames_${m[1]}.tres`, anim: "idle" };
    if ((m = k.match(/^torch_(\w+)$/))) return { frames: P + `characters/enemies/guard/components/storyvoretorch_frames_${m[1]}.tres`, anim: "walk", frame: 1 };
    if (k === "moth" || k === "moth_fly") return { frames: P + "characters/enemies/mothsache/components/mothsache_frames.tres", anim: k === "moth" ? "idle" : "walk", frame: k === "moth" ? 0 : 1 };
    if ((m = k.match(/^weaver_(\w+)$/))) return { frames: SF + `storyweaver_${m[1]}.tres`, anim: "idle" };
    if ((m = k.match(/^bunny_(\w+)$/))) return { frames: SF + `bunny_${m[1]}.tres`, anim: "idle" };
    if ((m = k.match(/^capycorn_(\w+)$/))) return { frames: SF + `capycorn_${m[1]}.tres`, anim: "idle" };
    if (k === "sheep" || k === "sheep_2") return { frames: SF + "sheep.tres", anim: "idle", frame: k === "sheep" ? 0 : 1 };
    if ((m = k.match(/^juggler_(\w+)$/))) return { frames: SF + `elder-03_${m[1]}.tres`, anim: "idle" };
    if (k === "elder_pink") return { frames: SF + "elder.tres", anim: "idle" };
    if (k === "elder_purple") return { frames: SF + "elder2.tres", anim: "idle" };
    if (k === "monk") return { frames: SF + "monk.tres", anim: "idle" };
    if (k === "button_girl") return { frames: SF + "girl_with_button.tres", anim: "idle" };
    if (k === "musician") return { frames: P + "characters/npcs/musician/components/musician.tres", anim: "idle" };
    if ((m = k.match(/^singing_stone_(\d)$/))) return { frames: "res://scenes/quests/lore_quests/quest_001/1_music_puzzle/components/musical_rock_sprite_frames.tres", anim: "default", frame: +m[1] };
    if (["flower", "bush", "books", "spool", "water_rock", "hiding_mushroom"].includes(k) || /^butterfly/.test(k)) return { scene: P + `props/decoration/${k.replace(/_\d$/, "")}/${k.replace(/_\d$/, "")}.tscn` };
    if (k === "rock" || k === "fabric_rock") return { scene: P + `props/decoration/rock/${k}.tscn` };
    if (["barley", "carrot", "tomato"].includes(k)) return { scene: P + `props/decoration/crops/${k}.tscn` };
    if (k === "sign") return { scene: P + "props/sign/sign.tscn" };
    if (k === "needle") return { scene: P + "props/hookable_needle/hookable_needle.tscn" };
    if (k === "barrel") return { scene: P + "props/filling_barrel/filling_barrel.tscn" };
    const TEX = { crochet_1: "crochenthemum/ND_Crochenthemum_01.png", crochet_2: "crochenthemum/ND_Crochenthemum_02.png", mushroom: "mushroom/ND_Mushroom_Blue_01.png", potion_1: "potion/ND_Potion_Blue_01.png", potion_2: "potion/ND_Potion_02.png" };
    if (TEX[k]) return { texture: P + "props/decoration/" + TEX[k], bottom: true };
    return null;
  }
  const TS = { water: "res://tiles/water.tres", foam: "res://tiles/foam_2.tres", floors: "res://tiles/exterior_floors.tres", stone: "res://tiles/elevation_2.tres", void: "res://tiles/void_chromakey.tres", bridge: "res://tiles/bridges.tres", fence: "res://tiles/fence.tres" };
  const tsOfKey = (key) => key === "foam" ? "foam" : key.startsWith("exterior_floors") ? "floors" : key.startsWith("elevation_2") ? "stone" : key.startsWith("void_chromakey") ? "void" : key.startsWith("bridges") ? "bridge" : key.startsWith("fence") ? "fence" : key.startsWith("water") ? "water" : null;
  function cellBytes(cells) { // Godot 4 TileMapLayer tile_map_data
    const b = new DataView(new ArrayBuffer(2 + cells.length * 12)); b.setUint16(0, 0, true);
    cells.forEach(([x, y, s, ax, ay, alt], i) => { const o = 2 + i * 12; b.setInt16(o, x, true); b.setInt16(o + 2, y, true); b.setUint16(o + 4, s, true); b.setUint16(o + 6, ax, true); b.setUint16(o + 8, ay, true); b.setUint16(o + 10, alt, true); });
    const u = new Uint8Array(b.buffer); let s = ""; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s);
  }
  const parseKey = (key) => { if (key === "foam") return [2, 0, 0, 0]; const p = key.split("_").slice(-4).map(Number); return p; };
  const slug = (s) => (s || "scene").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "scene";
  const v2 = (x, y) => `Vector2(${+x.toFixed(2)}, ${+y.toFixed(2)})`;
  const HOURS = { dawn: 6, morning: 9, midday: 12, afternoon: 15, golden: 18, dusk: 19.5, night: 22 };

  const pageCache = {};
  function sheetPage(A, base, i) { if (!pageCache[i]) pageCache[i] = new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = (base || "") + A.sheetPages[i]; }); return pageCache[i]; }
  async function godotZip(project, A, opts = {}) {
    const R = global.TBRender, G = global.TBGen, T = project._T, region = project.region || "standard";
    const SA = !!opts.standalone; // a self-contained Godot project that opens without the Threadbare game
    const name = slug(project.name), base = SA ? name : `scenes/quests/story_quests/${name}/scenestitcher`, resBase = "res://" + base;
    const files = [], ext = [], extIds = new Map(), nodes = [], subs = [];
    // Files that travel in the zip are referenced relative to the scene, so the scene still works wherever the folder lands in the project.
    const extRes = (type, path0) => { const path = path0.startsWith(resBase + "/") ? path0.slice(resBase.length + 1) : path0; const k = type + "|" + path; if (!extIds.has(k)) { const id = "r" + (extIds.size + 1); extIds.set(k, id); ext.push(`[ext_resource type="${type}" path="${path}" id="${id}"]`); } return `ExtResource("${extIds.get(k)}")`; };
    // Tile sets. Game projects use the game's own; region colours and standalone projects carry their own copies.
    const tsPath = { ...TS };
    let gt = null; const gtFile = async (fn) => { const r = await fetch((opts.base || "") + "gt/" + fn); if (!r.ok) throw new Error("Missing tile art " + fn); return fn.endsWith(".txt") ? await r.text() : new Uint8Array(await r.arrayBuffer()); };
    if (SA) { const r = await fetch((opts.base || "") + "gt/gt.json"); gt = await r.json(); }
    const bundled = new Set();
    // Builds one tile set with a region's recoloured art (and, for standalone projects, every texture it needs).
    const makeTS = async (k, p, rg) => {
      const files2 = (rg !== "standard" && A.regions[rg] && A.regions[rg]._files) || {};
      let text = A.tres[p.split("/").pop()]; if (!text) return; let changed = false;
      for (const [orig, file] of Object.entries(files2)) {
        if (!text.includes(orig)) continue; changed = true;
        const fn = rg + "_" + file.split("/").pop().replace(new RegExp("^" + rg + "_"), "");
        if (!bundled.has(fn)) { bundled.add(fn); const png = A.regions[rg][orig]; files.push([`${base}/tiles/${fn}`, await canvasBytes(crop(png, 0, 0, png.naturalWidth, png.naturalHeight))]); }
        text = text.split(`path="${orig}"`).join(`path="${fn}"`);
      }
      if (SA) { // every other texture the tile set needs comes along too
        for (const m of [...text.matchAll(/path="(res:\/\/[^"]+)"/g)]) {
          const orig = m[1], fn = gt[orig]; if (!fn) continue; changed = true;
          if (!bundled.has(fn)) { bundled.add(fn); files.push([`${base}/tiles/${fn}`, await gtFile(fn)]); }
          text = text.split(`path="${orig}"`).join(`path="${fn}"`);
        }
      }
      if (changed) { text = text.replace(/ uid="uid:\/\/[^"]+"/g, ""); const fn = `${rg}_${p.split("/").pop()}`; if (!bundled.has("ts:" + fn)) { bundled.add("ts:" + fn); files.push([`${base}/tiles/${fn}`, text]); } (tsPathR[rg] = tsPathR[rg] || {})[k] = `${resBase}/tiles/${fn}`; if (rg === region) tsPath[k] = `${resBase}/tiles/${fn}`; }
    };
    const tsPathR = {};
    // The tile-set paths for one region (made on first use)
    const doneR = new Set(); const tsFor = async (rg) => { if (rg === region) return tsPath; if (!doneR.has(rg)) { doneR.add(rg); tsPathR[rg] = tsPathR[rg] || {}; if (SA || (rg !== "standard" && A.regions[rg])) for (const [k, p] of Object.entries(TS)) await makeTS(k, p, rg); } return { ...TS, ...tsPathR[rg] }; };
    if (SA || (region !== "standard" && A.regions[region])) for (const [k, p] of Object.entries(TS)) await makeTS(k, p, region);
    // Ink water: the water and its foam come from the InkWell's own tile art, whatever the region.
    const inkTiles = project.ink && region !== "inkwell" && A.regions.inkwell;
    if (inkTiles) { for (const k of ["water", "foam"]) await makeTS(k, TS[k], "inkwell"); for (const k of ["water", "foam"]) if (tsPathR.inkwell && tsPathR.inkwell[k]) tsPath[k] = tsPathR.inkwell[k]; }
    // Terrain to TileMapLayers, in the same order the game draws them.
    const layerCells = {}; let curTS = tsPath, curLayerPrefix = "";
    const add = (layer0, key, x, y) => { const ts = tsOfKey(key); if (!ts) return; const layer = curLayerPrefix + layer0; (layerCells[layer] = layerCells[layer] || { ts, path: curTS[ts], cells: [] }).cells.push([x, y, ...parseKey(key)]); };
    const tbl = (n) => A.tiles.terrains[n], maskAt = (test, x, y) => { let m = 0; G.NB.forEach(([dx, dy], b) => { if (test(x + dx, y + dy)) m |= 1 << b; }); return m; };
    const paint = (layer, terr, test) => { const t = tbl(terr); for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) if (test(x, y)) { const k = t[maskAt(test, x, y)] || t[255]; if (k) add(layer, k, x, y); } };
    const hidden = R.hiddenTerrain(project), any = (x, y) => T.idx(x, y) >= 0;
    if (!hidden.water && T.L.water.some((v) => v)) {
      for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) add("Water", tbl("water")[0], x, y);
      for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) if (!T.get("water", x, y) && G.NB.some(([dx, dy]) => T.get("water", x + dx, y + dy))) add("Foam", "foam", x, y);
    }
    const land = (x, y) => any(x, y) && (hidden.water || !T.get("water", x, y));
    const gname = ["grass", "sand", "dirt", "lightgrass"].includes(T.base) ? T.base : "grass";
    if (!hidden.ground) paint("Ground", gname, land);
    if (!hidden.meadow) paint("LightGrass", "lightgrass", (x, y) => land(x, y) && T.get("meadow", x, y) && !T.get("cliff", x, y) && !T.get("path", x, y));
    if (!hidden.cliff) { paint("Cliffs", "stone", (x, y) => T.get("cliff", x, y) >= 1); paint("CliffTops", gname === "lightgrass" ? "lightgrass" : "grass", (x, y) => T.get("cliff", x, y) === 1); }
    if (!hidden.path) { paint("Sand", "sand", (x, y) => T.get("path", x, y) === 1); paint("Dirt", "dirt", (x, y) => T.get("path", x, y) === 2); }
    if (!hidden.void) paint("Void", "void", (x, y) => T.get("void", x, y) === 1);
    if (!hidden.bridge) paint("Bridges", "bridge", (x, y) => T.get("bridge", x, y) === 1);
    if (!hidden.fence) paint("Fences", "fence", (x, y) => T.get("fence", x, y) === 1);
    // Stacked tile layers: each becomes its own group of TileMapLayers, using its own tile set, drawn above the base ground.
    for (const tl of project.tileLayers || []) {
      if (tl.hidden || !tl._T) continue; const U = tl._T, rg = tl.region || "standard";
      curTS = await tsFor(rg); curLayerPrefix = cls(tl.name || "Tile layer") + "_";
      const paintU = (layer, terr, test) => { const t = tbl(terr); for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) if (test(x, y)) { const k = t[maskAt(test, x, y)] || t[255]; if (k) add(layer, k, x, y); } };
      if (U.L.water.some((v) => v)) {
        for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) if (U.get("water", x, y)) add("Water", tbl("water")[0], x, y);
        for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) if (!U.get("water", x, y) && U.idx(x, y) >= 0 && G.NB.some(([dx, dy]) => U.get("water", x + dx, y + dy))) add("Foam", "foam", x, y);
      }
      paintU("Ground", "grass", (x, y) => U.get("land", x, y) === 1 && !U.get("water", x, y));
      paintU("LightGrass", "lightgrass", (x, y) => !U.get("water", x, y) && U.get("meadow", x, y) && !U.get("cliff", x, y) && !U.get("path", x, y));
      paintU("Cliffs", "stone", (x, y) => U.get("cliff", x, y) >= 1); paintU("CliffTops", "grass", (x, y) => U.get("cliff", x, y) === 1);
      paintU("Sand", "sand", (x, y) => U.get("path", x, y) === 1); paintU("Dirt", "dirt", (x, y) => U.get("path", x, y) === 2);
      paintU("Void", "void", (x, y) => U.get("void", x, y) === 1);
      paintU("Bridges", "bridge", (x, y) => U.get("bridge", x, y) === 1); paintU("Fences", "fence", (x, y) => U.get("fence", x, y) === 1);
    }
    curTS = tsPath; curLayerPrefix = "";
    nodes.push(`[node name="${cls(project.name)}" type="Node2D"]`, "", `[node name="TileMapLayers" type="Node2D" parent="."]`, "");
    for (const [ln, L] of Object.entries(layerCells)) {
      let n = `[node name="${ln}" type="TileMapLayer" parent="TileMapLayers"]\ntile_map_data = PackedByteArray("${cellBytes(L.cells)}")\ntile_set = ${extRes("TileSet", L.path || tsPath[L.ts])}`;
      if (/(^|_)Void$/.test(ln)) {
        let mat = "res://scenes/game_elements/props/void/void_chromakey_material.tres";
        if (SA) {
          if (!bundled.has("void_chromakey.gdshader")) { bundled.add("void_chromakey.gdshader"); files.push([`${base}/tiles/void_chromakey.gdshader`, await gtFile("void_chromakey.gdshader.txt")]);
            files.push([`${base}/tiles/void_chromakey_material.tres`, `[gd_resource type="ShaderMaterial" load_steps=4 format=3]\n\n[ext_resource type="Shader" path="void_chromakey.gdshader" id="1"]\n\n[sub_resource type="FastNoiseLite" id="n1"]\nnoise_type = 0\nfrequency = 0.3\n\n[sub_resource type="NoiseTexture2D" id="n2"]\nnoise = SubResource("n1")\n\n[resource]\nshader = ExtResource("1")\nshader_parameter/noise_texture = SubResource("n2")\nshader_parameter/sparsity = 20.0\nshader_parameter/flicker_rate = 7.0\nshader_parameter/chroma_key = Color(1, 0, 0, 1)\nshader_parameter/background_color = Color(0.086, 0.11, 0.18, 1)\n`]); }
          mat = `${resBase}/tiles/void_chromakey_material.tres`;
        }
        n += `\ntexture_filter = 1\nmaterial = ${extRes("Material", mat)}`;
      }
      if (ln === "Water" && project.ink && !inkTiles && region !== "inkwell") n += `\nmodulate = Color(0.55, 0.45, 0.85, 1)`;
      nodes.push(n, "");
    }
    // Sprites: game pieces as the game's own scenes, everything else as Sprite2D with its PNG in the package.
    nodes.push(`[node name="OnTheGround" type="Node2D" parent="."]\ny_sort_enabled = true`, "");
    const used = {}, nm = (s) => { const b = cls(s); used[b] = (used[b] || 0) + 1; return used[b] > 1 ? b + used[b] : b; };
    const written = new Set(), subIds = new Set();
    // Motion scenes: every piece with an idle loop becomes an AnimatedSprite2D that autoplays, at the same speed and start
    // point as in SceneStitcher, so the loop matches the preview.
    const MOT = project.mode === "motion", MD = MOT ? R.motionLoop(project, A) : 0;
    const motionOf = (a, l) => { if (!MOT || !a.mo || !a.mo.ok) return null; const m = a.mo, k = Math.max(1, Math.round(MD / (m.total / (l.speed || 1)))); return { m, rate: +((k * m.total) / MD).toFixed(4), start: R.frameAt(a, l, 0, MD) }; };
    const order = project.autoDepth === false ? project.layers.filter((l) => l.type === "sprite") : R.ordered({ ...project, layers: project.layers.map((l) => l) }, A);
    for (const l of project.layers.filter((l) => l.type === "sprite" && !order.includes(l))) order.push(l);
    for (const l of order) {
      const a = A.get(l.asset); if (!a) continue;
      const nodeName = nm(l.name || a.name), sc = l.scale || 1, common = [];
      common.push(`position = ${v2(l.x, l.y)}`);
      if (l.opacity != null && l.opacity < 1) common.push(`modulate = Color(1, 1, 1, ${l.opacity})`);
      if (l.hidden) common.push("visible = false");
      const g = !SA && a.src === "game" && !a.ref ? gameNode(a.key) : null, mv = motionOf(a, l);
      const gameLoop = mv && !SA && ((a.ref && a.ref.frames) || (g && (g.frames || g.scene)));
      if (mv && !gameLoop) {
        // baked from SceneStitcher's own frames: a strip PNG and a SpriteFrames with one looping "idle"
        const m = mv.m, file = (a.libName || a.name || a.key || a.id).replace(/[^A-Za-z0-9_\-]+/g, "_") + "_idle.png", sid = "sf_" + file.replace(/\W/g, "_");
        if (!written.has(file)) {
          written.add(file); const c = document.createElement("canvas"); c.width = m.w * m.f.length; c.height = m.h; const x = c.getContext("2d");
          m.f.forEach((f, i) => x.drawImage(m.imgs[i], f[0], f[1], m.w, m.h, i * m.w, 0, m.w, m.h));
          files.push([`${base}/assets/${file}`, await canvasBytes(c)]);
        }
        if (!subIds.has(sid)) {
          subIds.add(sid); const tex = extRes("Texture2D", `${resBase}/assets/${file}`);
          m.f.forEach((_, i) => subs.push(`[sub_resource type="AtlasTexture" id="${sid}_${i}"]\natlas = ${tex}\nregion = Rect2(${i * m.w}, 0, ${m.w}, ${m.h})`, ""));
          subs.push(`[sub_resource type="SpriteFrames" id="${sid}"]\nanimations = [{\n"frames": [${m.f.map((_, i) => `{\n"duration": ${+m.d[i].toFixed(4)},\n"texture": SubResource("${sid}_${i}")\n}`).join(", ")}],\n"loop": true,\n"name": &"idle",\n"speed": 1.0\n}]`, "");
        }
        nodes.push(`[node name="${nodeName}" type="AnimatedSprite2D" parent="OnTheGround"]\n${common.join("\n")}\nsprite_frames = SubResource("${sid}")\nanimation = &"idle"\nautoplay = "idle"\nframe = ${mv.start}\nspeed_scale = ${mv.rate}\noffset = ${v2(m.w / 2 - m.ox, m.h / 2 - m.oy)}` + (l.flip ? "\nflip_h = true" : "") + (sc !== 1 ? `\nscale = ${v2(sc, sc)}` : ""), "");
        continue;
      }
      if (a.ref && !SA) {
        // Every game variant points straight at the game's own files.
        const r = a.ref, off = v2(r.fs[0] / 2 - (r.bb[0] + a.ax), r.fs[1] / 2 - (r.bb[1] + a.ay));
        let n = r.frames ? `[node name="${nodeName}" type="AnimatedSprite2D" parent="OnTheGround"]\n${common.join("\n")}\nsprite_frames = ${extRes("SpriteFrames", r.frames)}\nanimation = &"${r.anim}"\nframe = ${mv ? mv.start : r.frame || 0}\nautoplay = "${r.anim}"\noffset = ${off}` + (mv ? `\nspeed_scale = ${mv.rate}` : "")
          : `[node name="${nodeName}" type="Sprite2D" parent="OnTheGround"]\n${common.join("\n")}\ntexture = ${extRes("Texture2D", r.texture)}\nregion_enabled = true\nregion_rect = Rect2(${r.region.join(", ")})\noffset = ${off}`;
        if (l.flip) n += "\nflip_h = true"; if (sc !== 1) n += `\nscale = ${v2(sc, sc)}`;
        nodes.push(n, "");
      } else if (g && g.scene) {
        let n = `[node name="${nodeName}" parent="OnTheGround" instance=${extRes("PackedScene", g.scene)}]\n` + common.join("\n");
        if (g.townie) n += `\ncharacter_seed = ${g.props.character_seed}\nlook_at_side = ${l.flip ? 1 : -1}` + (sc !== 1 ? `\nscale = ${v2(sc, sc)}` : "");
        else if (l.flip || sc !== 1 || /^tree/.test(a.key)) n += `\nscale = ${v2(l.flip ? -sc : sc, sc)}`; // trees: fix the size the game would otherwise randomise
        for (const [p, v] of Object.entries(g.props || {})) if (!g.townie) n += `\n${p} = ${v}`;
        for (const [p, v] of Object.entries(g.res || {})) n += `\n${p} = ${extRes("SpriteFrames", v)}`;
        nodes.push(n, "");
      } else if (g && g.frames) {
        nodes.push(`[node name="${nodeName}" type="AnimatedSprite2D" parent="OnTheGround"]\n${common.join("\n")}\nsprite_frames = ${extRes("SpriteFrames", g.frames)}\nanimation = &"${g.anim}"\nframe = ${mv ? mv.start : g.frame || 0}\nautoplay = "${g.anim}"` + (mv ? `\nspeed_scale = ${mv.rate}` : "") + (l.flip ? "\nflip_h = true" : "") + (sc !== 1 ? `\nscale = ${v2(sc, sc)}` : ""), "");
      } else if (g && g.texture) {
        nodes.push(`[node name="${nodeName}" type="Sprite2D" parent="OnTheGround"]\n${common.join("\n")}\ntexture = ${extRes("Texture2D", g.texture)}\noffset = ${v2(0, -a.h / 2)}` + (l.flip ? "\nflip_h = true" : "") + (sc !== 1 ? `\nscale = ${v2(sc, sc)}` : ""), "");
      } else {
        // Brand Guidelines and PatchWorkShop art travels with the package.
        const lan = l.anim || a.defAnim;
        const file = (a.src === "drive" ? a.name : a.libName ? a.name + (lan && lan !== a.defAnim ? "_" + lan : "") : a.src + "_" + (a.key || a.id) + (lan ? "_" + lan : "")).replace(/[^A-Za-z0-9_\-]+/g, "_") + ".png";
        if (!written.has(file)) {
          written.add(file);
          let bytes = null;
          const sh = a.sheet && (lan && a.anims && a.anims[lan] ? { ...a.sheet, ...a.anims[lan] } : a.sheet);
          if (sh && sh.at) { try { const pg = await sheetPage(A, opts.base, sh.at[0]); bytes = await canvasBytes(crop(pg, sh.at[1], sh.at[2], sh.at[3], sh.at[4])); } catch (e) { bytes = null; } }
          if (!bytes) bytes = await canvasBytes(crop(a.img, a.x, a.y, a.w, a.h));
          files.push([`${base}/assets/${file}`, bytes]);
        }
        let n = `[node name="${nodeName}" type="Sprite2D" parent="OnTheGround"]\n${common.join("\n")}\ntexture = ${extRes("Texture2D", `${resBase}/assets/${file}`)}`;
        const sh2 = a.sheet && (lan && a.anims && a.anims[lan] ? { ...a.sheet, ...a.anims[lan] } : a.sheet);
        if (sh2) { const f = Math.min(sh2.frames - 1, l.anim && l.anim !== a.defAnim ? (l.frame || 0) : (l.frame || a.defFrame || 0)), c = sh2.cols || 1; n += `\nregion_enabled = true\nregion_rect = Rect2(${(f % c) * sh2.fw}, ${Math.floor(f / c) * sh2.fh}, ${sh2.fw}, ${sh2.fh})`; }
        else n += `\noffset = ${v2(a.w / 2 - a.ax, a.h / 2 - a.ay)}`;
        if (l.flip) n += "\nflip_h = true"; if (sc !== 1) n += `\nscale = ${v2(sc, sc)}`;
        nodes.push(n, "");
      }
    }
    // Lights and time of day.
    const lights = project.layers.filter((l) => l.type === "light");
    if (lights.length) {
      nodes.push(`[node name="Lights" type="Node2D" parent="."]`, "");
      lights.forEach((l, i) => nodes.push(`[node name="Light${i + 1}" type="PointLight2D" parent="Lights" groups=["night-lights"]]\nposition = ${v2(l.x, l.y)}\ncolor = Color(${(l.colour || [255, 200, 110]).map((c) => +(c / 255).toFixed(3)).join(", ")}, 1)\nenergy = ${l.energy == null ? 1 : l.energy}\ntexture = ${SA ? 'SubResource("lighttex")' : extRes("Texture2D", "res://scenes/game_elements/components/light_texture_256x256.tres")}\ntexture_scale = ${l.size || 1}`, ""));
    }
    if (lights.length && SA) subs.push(`[sub_resource type="Gradient" id="lightgrad"]\ncolors = PackedColorArray(1, 1, 1, 1, 1, 1, 1, 0)`, "", `[sub_resource type="GradientTexture2D" id="lighttex"]\ngradient = SubResource("lightgrad")\nwidth = 256\nheight = 256\nfill = 1\nfill_from = Vector2(0.5, 0.5)\nfill_to = Vector2(1, 0.5)`, "");
    if (SA) { const t = ((G.TIMES || {})[project.time] || {}).tint; if (t && project.time !== "midday") nodes.push(`[node name="TimeOfDay" type="CanvasModulate" parent="."]\ncolor = Color(${t.map((c) => +(c / 255).toFixed(3)).join(", ")}, 1)`, ""); }
    else if (project.time && project.time !== "midday") nodes.push(`[node name="TimeAndWeather" parent="." instance=${extRes("PackedScene", "res://scenes/game_elements/fx/time_and_weather/time_and_weather.tscn")}]\nuse_system_time = false\nstart_time = ${HOURS[project.time] || 12}\ntime_scale = 1.0`, "");
    const tscn = `[gd_scene format=3]\n\n${ext.join("\n")}\n\n${subs.length ? subs.join("\n") + "\n" : ""}${nodes.join("\n")}`;
    if (SA) files.push(["project.godot", `; SceneStitcher standalone project\nconfig_version=5\n\n[application]\n\nconfig/name="${(project.name || "SceneStitcher scene").replace(/"/g, "'")}"\nrun/main_scene="res://${base}/${name}.tscn"\nconfig/features=PackedStringArray("4.3")\n\n[display]\n\nwindow/size/viewport_width=${project.worldW}\nwindow/size/viewport_height=${project.worldH}\nwindow/stretch/mode="canvas_items"\n\n[rendering]\n\ntextures/canvas_textures/default_texture_filter=0\n`]);
    files.unshift([`${base}/${name}.tscn`, tscn]);
    const preview = R.renderProject(project, A, 1, 1600);
    files.push([`${base}/preview.png`, await canvasBytes(preview)]);
    files.push([`${base}/scenestitcher_project.json`, JSON.stringify(opts.projectJSON || {}, null, 1)]);
    files.push(["README_SceneStitcher.md", SA ? readmeSA(project, name, base) : readme(project, name, base, written.size, Object.keys(layerCells).length, region)]);
    return zip(files);
  }
  const cls = (s) => (s || "Scene").replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").map((w) => w[0].toUpperCase() + w.slice(1)).join("") || "Scene";
  function readmeSA(p, name, base) {
    return `# ${p.name || "SceneStitcher scene"}

Made with the *Threadbare* SceneStitcher. This is a complete Godot project: it opens on its own, without the *Threadbare* game.

## How to open it
1. Unzip this file into a new, empty folder.
2. In Godot 4.3 or newer, choose **Import**, pick the \`project.godot\` file in that folder, then **Import & Edit**.
3. Wait for Godot to finish importing (the progress bar at the top), then open \`${base}/${name}.tscn\`. Press **F5** to play it.

## What's inside
- \`${base}/${name}.tscn\`: the scene. \`TileMapLayers\` holds the ground as real, paintable tile layers; \`OnTheGround\` holds every piece of art as its own Sprite2D, sorted by depth.
- \`${base}/tiles/\`: the game's tile sets and their art, so you can keep painting ground.
- \`${base}/assets/\`: the art for every piece in the scene.

Game characters and props come in as pictures here, not as the game's own scenes with their behaviour. To get the game's own scenes, export **Godot scene for the *Threadbare* game** instead and unzip it into a copy of the *Threadbare* project.
`;
  }
  function readme(p, name, base, nAssets, nLayers, region) {
    return `# ${p.name || "SceneStitcher scene"}

Made with the *Threadbare* SceneStitcher. Canvas: ${p.presetName || ""} (${p.worldW} x ${p.worldH} px, ${Math.ceil(p.worldW / 64)} x ${Math.ceil(p.worldH / 64)} tiles).

## How to use it
1. Unzip this file into the root of your *Threadbare* project (the folder with \`project.godot\`), so everything lands in \`${base}/\`. If your computer unzips it into a folder of its own, that still works: drag the whole \`scenestitcher\` folder anywhere inside the project, keeping its \`assets\` and \`tiles\` folders beside the scene.\n   Let Godot finish importing (the progress bar at the top) before you open the scene. Art from the game itself is used straight from the project, so keep your copy of the game up to date (pull the latest \`main\`).
2. Open \`${base}/${name}.tscn\` in Godot 4.7.
3. Copy the \`TileMapLayers\` and \`OnTheGround\` nodes into your StoryQuest scene, or instance this scene inside it. Add your player, spawn points and gameplay nodes as usual.

## What's inside
- \`${name}.tscn\`: ${nLayers} TileMapLayers using the game's TileSets${region !== "standard" ? ` (copied with the ${region} recolours, in \`tiles/\`)` : ""}, plus every placed piece under a y-sorted \`OnTheGround\` node. Game pieces are instances of the game's own scenes and sprite frames.
- \`assets/\`: ${nAssets} PNG(s) for Brand Guidelines and PatchWorkShop art that isn't in the game yet, used by Sprite2D nodes.
- \`preview.png\`: how the scene looked in SceneStitcher.
- \`scenestitcher_project.json\`: the SceneStitcher project, to reopen it later.

Lighting, weather and colour lift in SceneStitcher are a preview only; in Godot the scene uses the game's own TimeAndWeather node where a time of day was set.
`;
  }
  global.TBExport = { zip, godotZip, canvasBytes, slug, gameNode };
})(window);
