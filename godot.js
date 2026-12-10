/* StoryStitcher to Godot: the whole game as a Threadbare StoryQuest folder, ready to drop into the Threadbare project,
   open in Godot, keep editing and publish. Each scene becomes a real Threadbare scene: the ground as the game's own
   TileMapLayers and TileSets, and every piece as the game's own nodes (Player, Talker, Guard, InkDrinker, Mothsache,
   CollectibleItem, Teleporter, SpawnPoint, Powerup, hookable pins and needles), with a few small scripts for the
   StoryStitcher rules Threadbare has no node for (pickups to collect, friends who walk off, goals that bring pieces in). */
(function (global) {
  "use strict";
  const CELL = 64;
  const TB = "res://scenes/game_elements/";
  const SFD = TB + "characters/components/sprite_frames/";
  const TS = { water: "res://tiles/water.tres", foam: "res://tiles/foam_2.tres", floors: "res://tiles/exterior_floors.tres", stone: "res://tiles/elevation_2.tres", void: "res://tiles/void_chromakey.tres", bridge: "res://tiles/bridges.tres", fence: "res://tiles/fence.tres" };
  const SCRIPTS = ["storystitcher_scene.gd", "storystitcher_pickup.gd", "storystitcher_trigger.gd", "storystitcher_friend.gd"];
  const ABILITY = { repel: 1, grapple: 16, longer: 32 };
  const WIN = { explore: 0, goal: 1, collect: 2, both: 3 };
  const ITEMS = ["memory", "imagination", "spirit"];
  // Where a piece's picture sits in each Threadbare scene (its AnimatedSprite2D's position): generated sprite frames are
  // offset against it so the feet land on the node's origin, as they do in StoryStitcher.
  const SPRITE_AT = { player: [0, -17], guard: [0, -16], ink: [0, -30], npc: [0, -30] };

  const v2 = (x, y) => `Vector2(${+(+x).toFixed(2)}, ${+(+y).toFixed(2)})`;
  const col = (c, a = 1) => `Color(${c.map((v) => +(v / 255).toFixed(3)).join(", ")}, ${a})`;
  const q = (s) => '"' + String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n") + '"';
  const slug = (s, d = "story") => (String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32)) || d;
  const pascal = (s, d = "Piece") => (String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("")).replace(/^(\d)/, "N$1").slice(0, 40) || d;
  const parseKey = (key) => (key === "foam" ? [2, 0, 0, 0] : key.split("_").slice(-4).map(Number));
  const tsOfKey = (key) => key === "foam" ? "foam" : key.startsWith("exterior_floors") ? "floors" : key.startsWith("elevation_2") ? "stone" : key.startsWith("void_chromakey") ? "void" : key.startsWith("bridges") ? "bridge" : key.startsWith("fence") ? "fence" : key.startsWith("water") ? "water" : null;
  function cellBytes(cells) { // Godot 4 TileMapLayer tile_map_data: format 0, then 12 bytes a cell
    const b = new DataView(new ArrayBuffer(2 + cells.length * 12)); b.setUint16(0, 0, true);
    cells.forEach(([x, y, s, ax, ay, alt], i) => { const o = 2 + i * 12; b.setInt16(o, x, true); b.setInt16(o + 2, y, true); b.setUint16(o + 4, s, true); b.setUint16(o + 6, ax, true); b.setUint16(o + 8, ay, true); b.setUint16(o + 10, alt, true); });
    const u = new Uint8Array(b.buffer); let s = ""; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s);
  }
  // Dialogue Manager text: one line a balloon. Colons, brackets and braces are escaped so words are never read as code.
  function dlgText(s) {
    let t = String(s || "").replace(/\s+/g, " ").trim().replace(/\\/g, "/").replace(/:/g, "\\:").replace(/\[/g, "\\[").replace(/\]/g, "\\]").replace(/[{}]/g, (c) => (c === "{" ? "(" : ")"));
    t = t.replace(/^[~#%=\-]+\s*/, "");
    if (/^(if|elif|else|while|match|when|do|set|import|using)\b/.test(t)) t = t[0].toUpperCase() + t.slice(1);
    return t;
  }
  const speaker = (s) => String(s || "").replace(/[:\[\]{}#~]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  function dialogue(cues) { // cues: [[name, [[speaker, text], ...]]]
    let out = "# SPDX-FileCopyrightText: The Threadbare Authors\n# SPDX-License-Identifier: MPL-2.0\n";
    for (const [cue, lines] of cues) {
      const ok = lines.map(([who, text]) => [speaker(who), dlgText(text)]).filter(([, t]) => t);
      if (!ok.length) continue;
      out += `~ ${cue}\n` + ok.map(([w, t]) => (w ? `${w}: ${t}` : t)).join("\n") + "\n=> END\n\n";
    }
    return out.trim() + "\n";
  }
  const paragraphs = (s) => String(s || "").split(/\n\s*\n|\n/).map((t) => t.trim()).filter(Boolean);
  const canvasBytes = (cv) => new Promise((res, rej) => cv.toBlob(async (b) => (b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error("png"))), "image/png"));
  function crop(img, x, y, w, h) { const c = document.createElement("canvas"); c.width = Math.max(1, w); c.height = Math.max(1, h); const g = c.getContext("2d"); g.imageSmoothingEnabled = false; g.drawImage(img, x, y, w, h, 0, 0, w, h); return c; }

  // ---------- the quest ----------
  async function questZip(P0, A, opts = {}) {
    const R = global.TBRender, G = global.TBGen, PK = global.TBPack, X = global.TBExport;
    const list = PK.scenesOf(P0), ids = list.map((s, i) => s.sceneId || (P0.scenes && P0.scenes[i] && P0.scenes[i].id) || "s" + i);
    const ix = (id) => { const i = ids.indexOf(id); return i < 0 ? null : i; };
    const quest = opts.slug || slug(P0.title, "storystitcher_quest"), dir = `scenes/quests/story_quests/${quest}`, res = "res://" + dir;
    const shared = `${dir}/storystitcher`, sharedRes = `${res}/storystitcher`;
    const files = [], written = new Set(), notes = new Set();
    const put = (path, data) => { if (!written.has(path)) { written.add(path); files.push([path, data]); } };
    // scene folders, as Threadbare names them: 0_<quest>_<scene>/<quest>_<scene>.tscn
    const sceneSlugs = [], seenS = new Set();
    list.forEach((s, i) => { let b = slug(s.sceneName || "scene_" + (i + 1), "scene_" + (i + 1)); while (seenS.has(b)) b += "_" + (i + 1); seenS.add(b); sceneSlugs.push(b); });
    const scenePath = (i) => `${res}/${i}_${sceneSlugs[i]}/${quest}_${sceneSlugs[i]}.tscn`;
    const compDir = (i) => `${dir}/${i}_${sceneSlugs[i]}/${quest}_${sceneSlugs[i]}_components`;
    const base = opts.base || "", lang = (global.TBi18n && global.TBi18n.lang) === "es" ? "es" : "en";
    // the StoryStitcher scripts that travel with the quest
    // The game files this export may point at, as they are in Threadbare today (renamed files followed). A piece whose
    // file isn't there travels as a picture of its own instead, so the quest always opens.
    let man = { have: [], renames: {} }; try { const r = await fetch(base + "gd/tb_paths.json" + (opts.v ? "?v=" + opts.v : "")); if (r.ok) man = await r.json(); } catch (e) { }
    const haveSet = new Set(man.have || []), tb = (p) => (!p ? null : !haveSet.size || haveSet.has(p) ? p : man.renames && man.renames[p] ? man.renames[p] : null);
    for (const f of SCRIPTS) { const r = await fetch(base + "gd/" + f + (opts.v ? "?v=" + opts.v : "")); if (!r.ok) throw new Error("Couldn't read " + f); put(`${shared}/${f}`, await r.text()); }

    // ---------- tile sets (recoloured lands carry their own copies) ----------
    const tsCache = {};
    async function tileSets(rg, ink) {
      const key = rg + (ink ? "+ink" : ""); if (tsCache[key]) return tsCache[key];
      const out = { ...TS };
      const copy = async (k, rgn) => {
        const files2 = (rgn !== "standard" && A.regions[rgn] && A.regions[rgn]._files) || {}; if (!Object.keys(files2).length) return;
        const name = TS[k].split("/").pop(); let text = A.tres && A.tres[name]; if (!text) { notes.add(`The ${A.regionNames[rgn] || rgn} colours couldn't be copied, so those tiles use Frays End's colours.`); return; }
        let changed = false;
        for (const [orig, file] of Object.entries(files2)) {
          if (!text.includes(`path="${orig}"`)) continue; changed = true;
          const fn = `${shared}/tiles/${rgn}_${orig.split("/").pop()}`;
          if (!written.has(fn)) { const im = A.regions[rgn][orig]; if (im) put(fn, await canvasBytes(crop(im, 0, 0, im.naturalWidth, im.naturalHeight))); }
          text = text.split(`path="${orig}"`).join(`path="res://${fn}"`);
        }
        if (!changed) return;
        text = text.replace(/ uid="uid:\/\/[^"]+"/g, "");
        const p = `${shared}/tiles/${rgn}_${name}`; put(p, text); out[k] = "res://" + p;
      };
      if (rg !== "standard" && A.regions[rg]) for (const k of Object.keys(TS)) await copy(k, rg);
      if (ink && rg !== "inkwell" && A.regions.inkwell) { const keep = { ...out }; for (const k of ["water", "foam"]) { out[k] = TS[k]; await copy(k, "inkwell"); } for (const k of Object.keys(keep)) if (k !== "water" && k !== "foam") out[k] = keep[k]; }
      return (tsCache[key] = out);
    }
    let loomTS = null;
    async function loomTileSet() {
      if (loomTS) return loomTS; if (!A.loom) return null;
      put(`${shared}/tiles/loom_floor.png`, await canvasBytes(crop(A.loom.floor, 0, 0, 192, 64)));
      put(`${shared}/tiles/loom_walls.png`, await canvasBytes(crop(A.loom.walls, 0, 0, 128, 64)));
      const sq = "PackedVector2Array(-32, -32, 32, -32, 32, 32, -32, 32)";
      put(`${shared}/tiles/loom.tres`, `[gd_resource type="TileSet" format=3]\n\n[ext_resource type="Texture2D" path="${sharedRes}/tiles/loom_floor.png" id="1_floor"]\n[ext_resource type="Texture2D" path="${sharedRes}/tiles/loom_walls.png" id="2_walls"]\n\n` +
        `[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_floor"]\ntexture = ExtResource("1_floor")\ntexture_region_size = Vector2i(64, 64)\n` + [0, 1, 2].map((x) => `${x}:0/next_alternative_id = 2\n${x}:0/0 = 0\n${x}:0/1 = 1\n${x}:0/1/modulate = Color(0.808, 0.808, 0.808, 1)`).join("\n") + "\n\n" +
        `[sub_resource type="TileSetAtlasSource" id="TileSetAtlasSource_walls"]\ntexture = ExtResource("2_walls")\ntexture_region_size = Vector2i(64, 64)\n` + [0, 1].map((x) => `${x}:0/0 = 0\n${x}:0/0/physics_layer_0/polygon_0/points = ${sq}\n${x}:0/0/occlusion_layer_0/polygon_0/polygon = ${sq}`).join("\n") + "\n\n" +
        `[resource]\ntile_size = Vector2i(64, 64)\nocclusion_layer_0/light_mask = 1\nphysics_layer_0/collision_layer = 24\nphysics_layer_0/collision_mask = 0\nsources/0 = SubResource("TileSetAtlasSource_floor")\nsources/1 = SubResource("TileSetAtlasSource_walls")\n`);
      return (loomTS = `${sharedRes}/tiles/loom.tres`);
    }

    // ---------- pictures ----------
    const fileName = (s) => String(s || "art").replace(/[^A-Za-z0-9_\-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "art";
    const artFiles = new Map();
    // One piece's still picture as a PNG in the quest (used where the game has no file of its own for it).
    async function stillPNG(a, l) {
      const lan = (l && l.anim) || a.defAnim, key = a.id + "|" + (lan || "");
      if (artFiles.has(key)) return artFiles.get(key);
      let name = fileName(a.libName ? a.name + (lan && lan !== a.defAnim ? "_" + lan : "") : a.name || a.key || a.id), path = `${shared}/art/${name}.png`, n = 2;
      while (written.has(path)) path = `${shared}/art/${name}_${n++}.png`;
      let bytes = null; const sh = a.sheet && (lan && a.anims && a.anims[lan] ? { ...a.sheet, ...a.anims[lan] } : a.sheet);
      let rect = null;
      if (sh && sh.at && A.sheetPages) {
        try { const pg = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = base + A.sheetPages[sh.at[0]]; }); bytes = await canvasBytes(crop(pg, sh.at[1], sh.at[2], sh.at[3], sh.at[4]));
          const f = Math.min(sh.frames - 1, l && l.anim && l.anim !== a.defAnim ? (l.frame || 0) : ((l && l.frame) || a.defFrame || 0)), c = sh.cols || 1; rect = [(f % c) * sh.fw, Math.floor(f / c) * sh.fh, sh.fw, sh.fh]; } catch (e) { bytes = null; }
      }
      if (!bytes) { bytes = await canvasBytes(crop(a.img, a.x, a.y, a.w, a.h)); rect = null; }
      put(path, bytes); const out = { path: "res://" + path, rect }; artFiles.set(key, out); return out;
    }
    // Sprite frames for a character, made from StoryStitcher's own frames, with the animations a Threadbare node expects.
    const framesMade = new Map();
    function sourceStates(a) {
      const st = {};
      if (a.act && A.actFrames) for (const s of A.actsOf(a)) { const f = A.actFrames(a, s); if (f && f.img) st[s] = f; }
      if (!st.idle) st.idle = { img: a.img, f: [[a.x, a.y]], w: a.w, h: a.h, ox: a.ax, oy: a.ay, d: [1], loop: true };
      return st;
    }
    async function genFrames(a, set) {
      const key = a.id + "|" + set; if (framesMade.has(key)) return framesMade.get(key);
      const st = sourceStates(a), pick = (...n) => { for (const k of n) if (st[k]) return st[k]; return st.idle; };
      const split = (f, half) => { if (!f || f.f.length < 2) return f; const m = Math.ceil(f.f.length / 2); return { ...f, f: half ? f.f.slice(m) : f.f.slice(0, m), d: half ? f.d.slice(m) : f.d.slice(0, m) }; };
      const one = (f) => ({ ...f, f: f.f.slice(0, 1), d: [f.d[0] || 0.2] });
      const want = set === "player" ? [["idle", pick("idle"), 1], ["walk", pick("walk"), 1], ["run", st.run, 1], ["attack_01", split(pick("attack"), 0), 0], ["attack_02", split(pick("attack"), 1), 0], ["defeated", pick("defeat"), 0]]
        : set === "guard" ? [["idle", pick("idle"), 1], ["walk", pick("walk"), 1], ["alerted", pick("attack"), 1]]
        : set === "ink" ? [["idle", pick("idle"), 1], ["walk", pick("walk"), 1], ["attack anticipation", one(pick("attack")), 0], ["attack", pick("attack"), 0], ["defeated", pick("defeat"), 0]]
        : [["idle", pick("idle"), 1], ["walk", st.walk, 1]];
      const anims = want.filter(([, f]) => f && f.f && f.f.length);
      let left = 0, right = 0, top = 0, bottom = 0;
      for (const [, f] of anims) { left = Math.max(left, f.ox); right = Math.max(right, f.w - f.ox); top = Math.max(top, f.oy); bottom = Math.max(bottom, f.h - f.oy); }
      const W = Math.ceil(left + right), H = Math.ceil(top + bottom), per = Math.max(1, Math.floor(4000 / W));
      let rows = 0; const place = [];
      for (const [, f] of anims) { const r = []; f.f.forEach((_, i) => r.push([(i % per) * W, (rows + Math.floor(i / per)) * H])); place.push(r); rows += Math.ceil(f.f.length / per); }
      const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.min(per, Math.max(...anims.map(([, f]) => f.f.length))) * W); cv.height = Math.max(1, rows * H);
      const g = cv.getContext("2d"); g.imageSmoothingEnabled = false;
      anims.forEach(([, f], k) => f.f.forEach(([sx, sy], i) => { const [cx, cy] = place[k][i]; try { g.drawImage(f.img, sx, sy, f.w, f.h, Math.round(cx + left - f.ox), Math.round(cy + top - f.oy), f.w, f.h); } catch (e) { } }));
      let name = fileName((a.act ? a.act.set : a.name || a.key || a.id) + "_" + set), p = `${shared}/frames/${name}`, n = 2; while (written.has(p + ".png")) p = `${shared}/frames/${name}_${n++}`;
      put(p + ".png", await canvasBytes(cv));
      let subs = "", k = 0; const animText = [];
      anims.forEach(([nm, f, loop], ai) => {
        const ids = f.f.map((_, i) => { const id = `AtlasTexture_${++k}`; const [cx, cy] = place[ai][i]; subs += `[sub_resource type="AtlasTexture" id="${id}"]\natlas = ExtResource("1_sheet")\nregion = Rect2(${cx}, ${cy}, ${W}, ${H})\n\n`; return id; });
        animText.push(`{\n"frames": [${ids.map((id, i) => `{\n"duration": ${+(f.d[i] || f.d[0] || 0.1).toFixed(4)},\n"texture": SubResource("${id}")\n}`).join(", ")}],\n"loop": ${loop && f.loop !== false ? "true" : "false"},\n"name": &"${nm}",\n"speed": 1.0\n}`);
      });
      put(p + ".tres", `[gd_resource type="SpriteFrames" format=3]\n\n[ext_resource type="Texture2D" path="res://${p}.png" id="1_sheet"]\n\n${subs}[resource]\nanimations = [${animText.join(", ")}]\n`);
      const out = { path: `res://${p}.tres`, W, H, left, top, anims: anims.map(([n]) => n) }; framesMade.set(key, out); return out;
    }
    const offsetFor = (fr, set) => { const at = SPRITE_AT[set] || [0, 0]; return [fr.W / 2 - fr.left - at[0], fr.H / 2 - fr.top - at[1]]; };
    // Threadbare's own sprite frames for a character, when the game has that colour.
    function nativeFrames(a) { const n = nativeFrames0(a), p = n && tb(n.path); return p ? { ...n, path: p } : null; }
    function nativeFrames0(a) {
      const set = a.act && a.act.set; let m;
      if (set) {
        if ((m = set.match(/^weaver_(blue|green|purple|red|yellow)$/))) return { kind: "weaver", path: SFD + `storyweaver_${m[1]}.tres` };
        if ((m = set.match(/^vore_(blue|green|orange|red|grey|gray)$/))) return { kind: "vore", path: TB + `characters/enemies/guard/components/storyvore_frames_${m[1].replace("grey", "gray")}.tres` };
        if ((m = set.match(/^lantern_(blue|green|orange|red|grey|gray)$/))) return { kind: "vore", path: TB + `characters/enemies/guard/components/storyvoretorch_frames_${m[1].replace("grey", "gray")}.tres` };
        if ((m = set.match(/^ink_(blue|green|purple|red|yellow)$/))) return { kind: "ink", path: TB + `characters/enemies/throwing_enemy/components/ink_drinker_frames_${m[1]}.tres` };
        if (set === "moth_original") return { kind: "moth", path: TB + "characters/enemies/mothsache/components/mothsache_frames.tres" };
        return null;
      }
      if (a.src === "game" && a.key && !a.ref) {
        const g = X && X.gameNode(a.key); if (g && g.frames) return { kind: /storyvore|guard/.test(g.frames) ? "vore" : /ink_drinker/.test(g.frames) ? "ink" : /storyweaver/.test(g.frames) ? "weaver" : /mothsache/.test(g.frames) ? "moth" : "npc", path: g.frames, anim: g.anim };
      }
      if (a.ref && a.ref.frames) return { kind: /storyvore/.test(a.ref.frames) ? "vore" : /ink_drinker/.test(a.ref.frames) ? "ink" : /storyweaver/.test(a.ref.frames) ? "weaver" : /mothsache/.test(a.ref.frames) ? "moth" : "npc", path: a.ref.frames, anim: a.ref.anim };
      return null;
    }
    const kindOf = (a) => (a.act && A.kindOf ? A.kindOf(a) : null) || (nativeFrames(a) || {}).kind || null;

    // ---------- one scene ----------
    const doorsOf = list.map((s) => s.layers.filter((l) => l.type === "sprite" && !l.hidden && l.role === "door" && A.get(l.asset)));
    const exitsOf = list.map((s, si) => { const ex = {}; for (const e of ["n", "e", "s", "w"]) { const t = s.exits && s.exits[e] ? ix(s.exits[e]) : null; if (t != null && t !== si) ex[e] = t; } return ex; });
    const OPP = { n: "s", s: "n", e: "w", w: "e" }, EDGE = { n: "North", s: "South", e: "East", w: "West" };
    const abil = Array.isArray(P0.abilities) ? P0.abilities : ["repel"];
    const startBits = abil.reduce((b, k) => b | (ABILITY[k] || 0), 0);
    let questFrames = null, firstPlayer = null, threads = 0;
    for (const s of list) { const l = s.layers.find((x) => x.type === "sprite" && !x.hidden && x.role === "player" && A.get(x.asset)); if (l) { firstPlayer = { a: A.get(l.asset), l }; break; } }
    const sceneFiles = [];
    for (let si = 0; si < list.length; si++) {
      const S = list[si], T = S._T, W = S.worldW, H = S.worldH, sp = sceneSlugs[si], comp = compDir(si), compRes = "res://" + comp;
      const ext = [], extIds = new Map(), subs = [], nodes = [];
      let nExt = 0, nSub = 0;
      const extRes = (type, path) => { const k = type + "|" + path; if (!extIds.has(k)) { const id = `${++nExt}_${type.toLowerCase().replace(/[^a-z]/g, "").slice(0, 6)}`; extIds.set(k, id); ext.push(`[ext_resource type="${type}" path="${path}" id="${id}"]`); } return `ExtResource("${extIds.get(k)}")`; };
      const sub = (type, body) => { const id = `${type}_${++nSub}`; subs.push(`[sub_resource type="${type}" id="${id}"]\n${body}`.trim()); return `SubResource("${id}")`; };
      const names = new Map();
      const uniq = (parent, n) => { const k = parent + "/" + n; const c = names.get(k) || 0; names.set(k, c + 1); return c ? n + (c + 1) : n; };
      const node = (name, type, parent, props = [], extra = "") => { const head = parent == null ? `[node name="${name}" type="${type}"]` : type ? `[node name="${name}" type="${type}" parent="${parent}"${extra}]` : `[node name="${name}" parent="${parent}"${extra}]`; nodes.push([head, ...props.filter(Boolean)].join("\n")); };
      const inst = (name, parent, scene, props = [], extra = "") => node(name, null, parent, props, `${extra} instance=${extRes("PackedScene", scene)}`);
      const pathOf = (parent, name) => (parent === "." ? name : parent + "/" + name);
      const rootName = pascal(`${quest} ${sp}`, "Scene");
      node(rootName, "Node2D", null);
      const rules = { win: 0, goal: null, startHidden: [], unweave: null, bridges: null };
      node("StoryStitcher", "Node", ".", [`script = ${extRes("Script", `${sharedRes}/storystitcher_scene.gd`)}`]); /* props filled in at the end */
      const rulesAt = nodes.length - 1;

      // ----- the ground -----
      const tsets = await tileSets(S.region || "standard", !!S.ink);
      const layers = new Map(); // name -> { path, cells, walk: [] }
      const addTile = (prefix, tsMap, layer0, key, x, y, walk, alt) => {
        const ts = tsOfKey(key); if (!ts) return; const name = prefix + layer0;
        if (!layers.has(name)) layers.set(name, { path: tsMap[ts], cells: [], free: [], z: layer0 === "Water" ? -1 : 0, kind: layer0 });
        const k = parseKey(key); if (alt != null) k[3] = alt;
        (walk ? layers.get(name).free : layers.get(name).cells).push([x, y, ...k]);
      };
      const tbl = (n) => A.tiles.terrains[n];
      const maskAt = (test, x, y) => { let m = 0; G.NB.forEach(([dx, dy], b) => { if (test(x + dx, y + dy)) m |= 1 << b; }); return m; };
      const groundOf = (U, prefix, tsMap, overlay) => {
        const blk = (x, y) => (U.L.block ? U.get("block", x, y) : 0), hid = overlay ? {} : R.hiddenTerrain(S), all = (x, y) => U.idx(x, y) >= 0;
        const paint = (layer, terr, test, free) => { const t = tbl(terr); if (!t) return; for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) if (test(x, y)) { const k = t[maskAt(test, x, y)] || t[255]; if (k) addTile(prefix, tsMap, layer, k, x, y, free ? free(x, y) : blk(x, y) === 2); } };
        if (!hid.water && U.L.water.some((v) => v) || (!overlay && !hid.water)) {
          const wk = tbl("water")[0];
          for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) {
            if (overlay ? !U.get("water", x, y) : !all(x, y)) continue;
            const under = U.get("bridge", x, y) || blk(x, y) === 2 || (!overlay && !U.get("water", x, y)); /* land and bridges: water without its collision (the game's alternative 1) */
            addTile(prefix, tsMap, "Water", wk, x, y, false, under ? 1 : 0);
          }
          for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) {
            if (U.get("water", x, y) || !all(x, y)) continue;
            if (G.NB.some(([dx, dy]) => U.get("water", x + dx, y + dy) && !U.get("bridge", x + dx, y + dy))) addTile(prefix, tsMap, "Foam", "foam", x, y, true);
          }
        }
        const land = overlay ? (x, y) => U.get("land", x, y) === 1 && !U.get("water", x, y) : (x, y) => all(x, y) && (hid.water || !U.get("water", x, y));
        const gname = ["grass", "sand", "dirt", "lightgrass"].includes(U.base) ? U.base : "grass";
        if (!hid.ground) paint("Ground", overlay ? "grass" : gname, land);
        if (!hid.meadow) paint("LightGrass", "lightgrass", (x, y) => (overlay ? !U.get("water", x, y) : land(x, y)) && U.get("meadow", x, y) && !U.get("cliff", x, y) && !U.get("path", x, y));
        if (!hid.cliff) { paint("Cliffs", "stone", (x, y) => U.get("cliff", x, y) >= 1); paint("Grass_Level1", gname === "lightgrass" ? "lightgrass" : "grass", (x, y) => U.get("cliff", x, y) === 1); }
        if (!hid.path) { paint("Sand", "sand", (x, y) => U.get("path", x, y) === 1); paint("Dirt", "dirt", (x, y) => U.get("path", x, y) === 2); }
        return { blk, hid };
      };
      const g0 = groundOf(T, "", tsets, false);
      // The Loom's floor and walls
      if (!g0.hid.wood && T.L.wood && T.L.wood.some((v) => v)) {
        const lts = await loomTileSet();
        if (lts) for (let y = T.gy0; y < T.gy0 + T.gh; y++) for (let x = T.gx0; x < T.gx0 + T.gw; x++) {
          const w = T.get("wood", x, y); if (!w) continue; const h = (G.hash2(x, y, 31) + 1) / 2;
          const L = (n) => { if (!layers.has(n)) layers.set(n, { path: lts, cells: [], free: [], z: 0, kind: n }); return layers.get(n); };
          L("LoomFloor").cells.push([x, y, 0, Math.min(2, Math.floor(h * 3)), 0, (((x + y) % 2) + 2) % 2 ? 1 : 0]);
          if (w === 2) (g0.blk(x, y) === 2 ? L("LoomWalls").free : L("LoomWalls").cells).push([x, y, 1, G.hash2(x, y, 57) > 0.4 ? 1 : 0, 0, 0]);
        }
      }
      // the Void, bridges and fences, then each stacked tile layer
      const bridged = (U, x, y) => !!U.get("bridge", x, y);
      const voidPaint = (U, prefix, tsMap, overlay) => {
        const t = tbl("void"), test = (x, y) => U.get("void", x, y) === 1; if (!t) return;
        for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) if (test(x, y)) { const k = t[maskAt(test, x, y)] || t[255]; if (k) addTile(prefix, tsMap, "Void", k, x, y, bridged(U, x, y) || (U.L.block && U.get("block", x, y) === 2)); }
      };
      const topPaint = (U, prefix, tsMap) => {
        for (const [layer, terr, kk] of [["Bridges", "bridge", "bridge"], ["Fences", "fence", "fence"]]) {
          const t = tbl(terr), test = (x, y) => U.get(kk, x, y) === 1; if (!t) continue;
          for (let y = U.gy0; y < U.gy0 + U.gh; y++) for (let x = U.gx0; x < U.gx0 + U.gw; x++) if (test(x, y)) { const k = t[maskAt(test, x, y)] || t[255]; if (k) addTile(prefix, tsMap, layer, k, x, y, U.L.block && U.get("block", x, y) === 2); }
        }
      };
      if (!g0.hid.void) voidPaint(T, "", tsets, false);
      if (!g0.hid.bridge || !g0.hid.fence) topPaint(T, "", tsets);
      for (const tl of S.tileLayers || []) {
        if (tl.hidden || !tl._T) continue;
        const ts2 = await tileSets(tl.region || "standard", false), pre = pascal(tl.name || "Tile layer", "TileLayer") + "_";
        groundOf(tl._T, pre, ts2, true); voidPaint(tl._T, pre, ts2, true); topPaint(tl._T, pre, ts2);
      }
      node("TileMapLayers", "Node2D", ".", ["metadata/_edit_lock_ = true"]);
      for (const [name, L] of layers) {
        const props = [L.z ? `z_index = ${L.z}` : "", L.cells.length ? `tile_map_data = PackedByteArray("${cellBytes(L.cells)}")` : "", `tile_set = ${extRes("TileSet", L.path)}`];
        if (L.kind === "Void") props.push("texture_filter = 1", `material = ${extRes("Material", TB + "props/void/void_chromakey_material.tres")}`);
        if (L.kind === "Water" && S.ink && !(A.regions.inkwell && (S.region || "standard") !== "inkwell") && (S.region || "standard") !== "inkwell") props.push("modulate = Color(0.55, 0.45, 0.85, 1)");
        if (L.kind === "Void" && S.voidUnweave && !name.includes("_")) { props.push("collision_enabled = false"); rules.unweave = "TileMapLayers/" + name; }
        if (L.kind === "Bridges" && !name.includes("_")) rules.bridges = "TileMapLayers/" + name;
        if (L.cells.length) node(name, "TileMapLayer", "TileMapLayers", props);
        if (L.free.length) node(name + "_Walkable", "TileMapLayer", "TileMapLayers", [L.z ? `z_index = ${L.z}` : "", `tile_map_data = PackedByteArray("${cellBytes(L.free)}")`, `tile_set = ${extRes("TileSet", L.path)}`, "collision_enabled = false",
          ...(L.kind === "Void" ? ["texture_filter = 1", `material = ${extRes("Material", TB + "props/void/void_chromakey_material.tres")}`] : [])]);
      }
      // walls painted on the Collision layer, in runs along each row
      const walls = [];
      for (let y = T.gy0; y < T.gy0 + T.gh; y++) { let run = null; for (let x = T.gx0; x <= T.gx0 + T.gw; x++) { const on = x < T.gx0 + T.gw && T.L.block && T.get("block", x, y) === 1; if (on && !run) run = [x, y, 1]; else if (on) run[2]++; else if (run) { walls.push(run); run = null; } } }
      if (walls.length) {
        node("PaintedWalls", "StaticBody2D", "TileMapLayers", ["collision_layer = 24", "collision_mask = 0"]);
        walls.forEach(([x, y, n], i) => node(`Wall${i + 1}`, "CollisionShape2D", "TileMapLayers/PaintedWalls", [`position = ${v2((x + n / 2) * CELL, (y + 0.5) * CELL)}`, `shape = ${sub("RectangleShape2D", `size = ${v2(n * CELL, CELL)}`)}`]));
      }
      // the edges of the world (walking off an edge with an exit goes to the next scene)
      node("WorldEdges", "StaticBody2D", "TileMapLayers", ["collision_layer = 16", "collision_mask = 0"]);
      [["North", W / 2, -32, W + 256, 64], ["South", W / 2, H + 32, W + 256, 64], ["West", -32, H / 2, 64, H + 256], ["East", W + 32, H / 2, 64, H + 256]].forEach(([n, x, y, w, h]) =>
        node(n, "CollisionShape2D", "TileMapLayers/WorldEdges", [`position = ${v2(x, y)}`, `shape = ${sub("RectangleShape2D", `size = ${v2(w, h)}`)}`]));

      // ----- the pieces -----
      node("OnTheGround", "Node2D", ".", ["y_sort_enabled = true"]);
      const OG = "OnTheGround";
      const L = S.layers.filter((l) => l.type === "sprite" && !l.hidden && A.get(l.asset));
      const playerL = L.find((l) => l.role === "player");
      const pathById = new Map(); /* StoryStitcher piece id -> node path in the scene (for show and hide) */
      const enemies = [], ends = L.some((l) => (l.role === "goal" && l.fin !== false) || (l.role === "friend" && l.fin === true)), anyItems = L.some((l) => l.role === "item");
      rules.win = S.win ? (WIN[S.win] != null ? WIN[S.win] : 0) : ends ? (anyItems ? 3 : 1) : anyItems && !L.some((l) => l.role === "friend" && l.need) ? 2 : 0;
      const away = new Set(); for (const l of L) if ((l.role === "goal" || l.role === "friend") && l.show) for (const id of l.show) if (!playerL || id !== playerL.id) away.add(id);
      const lineOf = (l, a) => (l.name && l.name.trim()) || a.name || "Friend";
      const common = (l, local) => [local ? "" : `position = ${v2(Math.round(l.x), Math.round(l.y))}`];
      const scaleOf = (l, a) => (l.scale || 1) * (a.k || 1);
      // a piece's picture: the game's own file where it has one, otherwise a PNG made for the quest
      async function artNode(name, parent, l, a, local) {
        const sc = scaleOf(l, a), flip = l.flip ? "flip_h = true" : "", scl = sc !== 1 ? `scale = ${v2(sc, sc)}` : "", op = l.opacity != null && l.opacity < 1 ? `modulate = Color(1, 1, 1, ${l.opacity})` : "";
        let g = a.src === "game" && !a.ref && !a.act && X ? X.gameNode(a.key) : null;
        if (g && ![g.scene, g.frames, g.texture, ...Object.values(g.res || {})].filter(Boolean).every(tb)) g = null;
        if (g) g = { ...g, scene: tb(g.scene), frames: tb(g.frames), texture: tb(g.texture), res: Object.fromEntries(Object.entries(g.res || {}).map(([k, v]) => [k, tb(v)])) };
        if (a.ref && tb(a.ref.frames || a.ref.texture)) {
          const r = { ...a.ref, frames: tb(a.ref.frames), texture: tb(a.ref.texture) }, off = v2(r.fs[0] / 2 - (r.bb[0] + a.ax), r.fs[1] / 2 - (r.bb[1] + a.ay));
          if (r.frames) node(name, "AnimatedSprite2D", parent, [...common(l, local), op, `sprite_frames = ${extRes("SpriteFrames", r.frames)}`, `animation = &"${r.anim}"`, `autoplay = "${r.anim}"`, `frame = ${r.frame || 0}`, `offset = ${off}`, flip, scl]);
          else node(name, "Sprite2D", parent, [...common(l, local), op, `texture = ${extRes("Texture2D", r.texture)}`, "region_enabled = true", `region_rect = Rect2(${r.region.join(", ")})`, `offset = ${off}`, flip, scl]);
          return "sprite";
        }
        if (g && g.scene && !local) {
          const props = [...common(l, local), op];
          if (g.townie) props.push(`character_seed = ${g.props.character_seed}`, `look_at_side = ${l.flip ? -1 : 1}`, scl);
          else { if (l.flip || sc !== 1 || /^tree/.test(a.key)) props.push(`scale = ${v2(l.flip ? -sc : sc, sc)}`); for (const [p, v] of Object.entries(g.props || {})) props.push(`${p} = ${v}`); }
          for (const [p, v] of Object.entries(g.res || {})) props.push(`${p} = ${extRes("SpriteFrames", v)}`);
          inst(name, parent, g.scene, props); return "scene";
        }
        if (g && g.frames) { node(name, "AnimatedSprite2D", parent, [...common(l, local), op, `sprite_frames = ${extRes("SpriteFrames", g.frames)}`, `animation = &"${g.anim}"`, `autoplay = "${g.anim}"`, `frame = ${g.frame || 0}`, `offset = ${v2(0, -30)}`, flip, scl]); return "sprite"; }
        if (g && g.texture) { node(name, "Sprite2D", parent, [...common(l, local), op, `texture = ${extRes("Texture2D", g.texture)}`, `offset = ${v2(a.w / 2 - a.ax, a.h / 2 - a.ay)}`, flip, scl]); return "sprite"; }
        if (a.act) { const fr = await genFrames(a, "npc"), off = offsetFor(fr, null); node(name, "AnimatedSprite2D", parent, [...common(l, local), op, `sprite_frames = ${extRes("SpriteFrames", fr.path)}`, 'animation = &"idle"', 'autoplay = "idle"', `offset = ${v2(off[0], off[1])}`, flip, scl]); return "sprite"; }
        const png = await stillPNG(a, l);
        const props = [...common(l, local), op, `texture = ${extRes("Texture2D", png.path)}`];
        if (png.rect) props.push("region_enabled = true", `region_rect = Rect2(${png.rect.join(", ")})`, `offset = ${v2(png.rect[2] / 2 - a.ax, png.rect[3] / 2 - a.ay)}`);
        else props.push(`offset = ${v2(a.w / 2 - a.ax, a.h / 2 - a.ay)}`);
        node(name, "Sprite2D", parent, [...props, flip, scl]); return "sprite";
      }
      const pathPoints = (pts) => sub("Curve2D", `_data = {\n"points": PackedVector2Array(${pts.map((p) => `0, 0, 0, 0, ${Math.round(p[0])}, ${Math.round(p[1])}`).join(", ")})\n}\npoint_count = ${pts.length}`);
      const dlgFile = (name, cues) => { const p = `${comp}/${name}.dialogue`; put(p, dialogue(cues)); return extRes("Resource", "res://" + p); };

      // the player
      let pl = playerL, pa = pl ? A.get(pl.asset) : null;
      if (!pa && firstPlayer) { pa = firstPlayer.a; pl = { x: W / 2, y: H / 2, flip: false, scale: firstPlayer.l.scale }; }
      const pProps = [`position = ${v2(Math.round(pl ? pl.x : W / 2), Math.round(pl ? pl.y : H / 2))}`];
      let pFramesPath = null;
      if (pa) {
        const nf = nativeFrames(pa);
        if (nf && nf.kind === "weaver") pFramesPath = nf.path;
        else { const fr = await genFrames(pa, "player"); pFramesPath = fr.path; pa._off = offsetFor(fr, "player"); notes.add("A player who isn't a StoryWeaver got sprite frames made from their StoryStitcher picture. Threadbare expects set frame counts for the player, so Godot may show a warning on them."); }
        pProps.push(`sprite_frames = ${extRes("SpriteFrames", pFramesPath)}`);
        if (!questFrames) questFrames = pFramesPath;
      }
      if (P0.team) pProps.push(`player_name = ${q(P0.team.slice(0, 30))}`);
      inst("Player", OG, TB + "characters/player/player.tscn", pProps);
      if (pa && pa._off) node("PlayerSprite", null, `${OG}/Player`, [`offset = ${v2(pa._off[0], pa._off[1])}`], ' index="0"');
      node("Camera2D", "Camera2D", `${OG}/Player`, ["process_mode = 3", "limit_left = 0", "limit_top = 0", `limit_right = ${W}`, `limit_bottom = ${H}`, "position_smoothing_enabled = true", "editor_draw_limits = true"]);
      if (playerL) pathById.set(playerL.id, `${OG}/Player`);

      // spawn points: where players come out of each portal back to the scene they came from, and on each edge with an exit
      const spawns = new Map(); /* from scene index -> node path */
      const doorsHere = doorsOf[si];
      const anySpawn = doorsHere.some((d) => d.to && ix(d.to) != null && ix(d.to) !== si) || Object.keys(exitsOf[si]).length || list.some((_, j) => Object.values(exitsOf[j]).includes(si));
      if (anySpawn) node("SpawnPoints", "Node2D", ".");
      for (const d of doorsHere) {
        const t = d.to ? ix(d.to) : null; if (t == null || t === si || spawns.has("door" + t)) continue;
        const spn = Array.isArray(d.spawn) ? d.spawn : [0, 56], n = uniq("SpawnPoints", "From" + pascal(sceneSlugs[t]));
        inst(n, "SpawnPoints", TB + "props/spawn_point/spawn_point.tscn", [`position = ${v2(Math.round(d.x + spn[0]), Math.round(d.y + spn[1]))}`]);
        spawns.set("door" + t, "SpawnPoints/" + n);
      }
      for (let j = 0; j < list.length; j++) for (const [e, t] of Object.entries(exitsOf[j])) {
        if (t !== si) continue; const side = OPP[e]; if (spawns.has("edge" + side)) continue;
        const pos = { n: [W / 2, 48], s: [W / 2, H - 32], w: [40, H / 2], e: [W - 40, H / 2] }[side], n = `Enter${EDGE[side]}`;
        inst(n, "SpawnPoints", TB + "props/spawn_point/spawn_point.tscn", [`position = ${v2(pos[0], pos[1])}`]);
        spawns.set("edge" + side, "SpawnPoints/" + n);
      }
      sceneFiles[si] = { spawns };

      const targetProps = (t) => (t === -1 ? ["target = 1"] : [`next_scene = ${q(scenePath(t))}`]);
      const goalLines = (l) => [l.msg ? ["", l.msg] : null].filter(Boolean);
      let goalNode = null, nItem = 0;
      for (const l of L) {
        if (l === playerL) continue;
        const a = A.get(l.asset), role = l.role || "scenery", base0 = pascal(l.name || a.name || role, pascal(role));
        if (role === "player") { /* a second player plays as scenery */ }
        if (role === "item") {
          const n = uniq(OG, base0 || "Pickup" + (++nItem)), hit = Math.max(0.5, Math.min(3, +l.hit || 1));
          node(n, "Area2D", OG, [`position = ${v2(Math.round(l.x), Math.round(l.y))}`, `script = ${extRes("Script", `${sharedRes}/storystitcher_pickup.gd`)}`]);
          await artNode("Picture", `${OG}/${n}`, l, a, true);
          node("CollisionShape2D", "CollisionShape2D", `${OG}/${n}`, [`position = ${v2(0, -10)}`, `shape = ${sub("CircleShape2D", `radius = ${Math.round(42 * hit)}`)}`]);
          pathById.set(l.id, `${OG}/${n}`); continue;
        }
        if (role === "enemy") {
          const n = uniq(OG, base0 || "Enemy"), kind = kindOf(a), nf = nativeFrames(a);
          const speed = { slow: 60, normal: 100, fast: 160 }[l.speed || "normal"] || 100;
          if (kind === "moth") {
            inst(n, OG, TB + "characters/enemies/mothsache/Mothsache.tscn", [`position = ${v2(Math.round(l.x), Math.round(l.y))}`]);
            if (a.act && a.act.set !== "moth_original") notes.add("MemoryMoths in other colours play as Threadbare's own Mothsache, in its own colours.");
          } else if (kind === "ink") {
            let fp = nf && nf.kind === "ink" ? nf.path : null, off = null;
            if (!fp) { const fr = await genFrames(a, "ink"); fp = fr.path; off = offsetFor(fr, "ink"); }
            inst(n, OG, TB + "characters/enemies/throwing_enemy/throwing_enemy.tscn", [`position = ${v2(Math.round(l.x), Math.round(l.y))}`, `sprite_frames = ${extRes("SpriteFrames", fp)}`, `autostart = ${l.throws ? "true" : "false"}`, `throwing_period = ${+(l.throwEvery || 5)}`, l.inkFollow ? "projectile_follows_player = true" : ""]);
            if (off) node("AnimatedSprite2D", null, `${OG}/${n}`, [`offset = ${v2(off[0], off[1])}`], ' index="0"');
          } else {
            let fp = nf && nf.kind === "vore" ? nf.path : null, off = null;
            if (!fp) { const fr = await genFrames(a, "guard"); fp = fr.path; off = offsetFor(fr, "guard"); }
            const props = [`position = ${v2(Math.round(l.x), Math.round(l.y))}`, `sprite_frames = ${extRes("SpriteFrames", fp)}`, `move_speed = ${speed}`];
            const sightR = l.sight ? (l.sightRange || 5) : 0;
            props.push(`detection_area_scale = ${sightR ? +Math.max(0.3, Math.min(3, sightR / 5)).toFixed(2) : 0.5}`);
            if (l.sight && l.notice != null) props.push(`time_to_detect_player = ${+Math.max(0.1, +l.notice).toFixed(2)}`);
            if (!l.sight) props.push("player_instantly_detected_on_sight = true");
            let extra = "";
            if (l.beh === "patrol" && l.path && l.path.length) { props.push(`patrol_path = NodePath("../${n}Route")`); extra = ' node_paths=PackedStringArray("patrol_path")'; }
            inst(n, OG, TB + "characters/enemies/guard/guard.tscn", props, extra);
            if (off) node("AnimatedSprite2D", null, `${OG}/${n}`, [`offset = ${v2(off[0], off[1])}`], ' index="0"');
            if (extra) node(`${n}Route`, "Path2D", OG, [`curve = ${pathPoints([[l.x, l.y], ...l.path])}`]);
            enemies.push(n);
          }
          pathById.set(l.id, `${OG}/${n}`); continue;
        }
        if (role === "friend") {
          const n = uniq(OG, base0 || "Friend"), nf = nativeFrames(a);
          let fp = nf ? nf.path : null, anim = nf && nf.anim && nf.anim !== "idle" ? nf.anim : null, off = null;
          if (!fp) { const fr = await genFrames(a, "npc"); fp = fr.path; off = offsetFor(fr, "npc"); }
          const who = lineOf(l, a), lines = String(l.say || "").split(/\n+/).map((t) => t.trim()).filter(Boolean).slice(0, 12);
          const cues = [["start", (lines.length ? lines : ["…"]).map((t) => [who, t]).concat(l.msg ? [["", l.msg]] : [])]];
          if (l.need && l.needSay) cues.push(["need", [[who, l.needSay]]]); else if (l.need) cues.push(["need", [[who, lang === "es" ? "Primero encuentra todo lo que hay por aquí." : "Find everything around here first."]]]);
          if (l.afterSay) cues.push(["after", [[who, l.afterSay]]]);
          inst(n, OG, TB + "characters/npcs/talker/talker.tscn", [`position = ${v2(Math.round(l.x), Math.round(l.y))}`, `npc_name = ${q(speaker(who))}`, `look_at_side = ${l.flip ? -1 : 1}`, `sprite_frames = ${extRes("SpriteFrames", fp)}`, `dialogue = ${dlgFile(slug(n, "friend"), cues)}`]);
          if (off || anim) node("AnimatedSprite2D", null, `${OG}/${n}`, [off ? `offset = ${v2(off[0], off[1])}` : "", anim ? `animation = &"${anim}"` : "", anim ? `autoplay = "${anim}"` : ""], ' index="0"');
          const fprops = [`script = ${extRes("Script", `${sharedRes}/storystitcher_friend.gd`)}`], np = [];
          if (l.need) fprops.push("need_items = true");
          if (l.beh === "wander") fprops.push("wander = true");
          if (l.beh === "patrol" && l.path && l.path.length) { node(`${n}Route`, "Path2D", OG, [`curve = ${pathPoints([[l.x, l.y], ...l.path])}`]); fprops.push(`patrol_path = NodePath("../../${n}Route")`); np.push("patrol_path"); }
          if (l.then === "walk" && l.walk && l.walk.length) { node(`${n}Walk`, "Path2D", OG, [`curve = ${pathPoints([[l.x, l.y], ...l.walk])}`]); fprops.push("then = 1", `walk_path = NodePath("../../${n}Walk")`); np.push("walk_path"); }
          else if (l.then === "follow") { fprops.push("then = 2"); notes.add("Friends who follow the player do so within their own scene in Godot; they don't come along through doors."); }
          else if (l.then === "leave") fprops.push("then = 3");
          const fin = l.fin === true ? (l.goTo === "win" ? -1 : l.goTo ? ix(l.goTo) : null) : undefined;
          const later = { n, show: l.show || [], hide: l.hide || [], fprops, np, fin: l.fin === true ? (fin == null ? (si + 1 < list.length ? si + 1 : -1) : fin) : null };
          (sceneFiles[si].friends = sceneFiles[si].friends || []).push(later);
          pathById.set(l.id, `${OG}/${n}`); continue;
        }
        if (role === "powerup") {
          const n = uniq(OG, base0 || "Powerup"), give = ["repel", "grapple", "longer"].includes(l.give) ? l.give : "grapple";
          const props = [`position = ${v2(Math.round(l.x), Math.round(l.y))}`, `ability = ${ABILITY[give]}`, `sprite_frames = ${extRes("SpriteFrames", TB + `props/powerup/components/powerup_${give === "repel" ? "button" : "thread"}.tres`)}`];
          if (l.msg) props.push(`dialogue = ${dlgFile(slug(n, "powerup"), [["start", [["", l.msg]]]])}`);
          inst(n, OG, TB + "props/powerup/powerup.tscn", props);
          if (!/^(v_d2f421b72e|v_45bcf8ae2f)$/.test(String(a.key || a.id).replace(/^\w+:/, ""))) notes.add("Power-ups use Threadbare's own power-up pictures (the thread or the button).");
          pathById.set(l.id, `${OG}/${n}`); continue;
        }
        if (role === "door") {
          const n = uniq(OG, base0 || "Portal"); await artNode(n, OG, l, a, false);
          const t = l.to ? ix(l.to) : null, sc = scaleOf(l, a), bw = Math.round(a.w * sc * 0.8), bh = Math.round(a.h * sc * 0.6);
          if (t != null && t !== si) {
            const tn = uniq(OG, n + "Teleporter"), back = `door${si}`;
            const props = [`position = ${v2(Math.round(l.x), Math.round(l.y))}`, `next_scene = ${q(scenePath(t))}`];
            const sp2 = (doorsOf[t] || []).some((d) => d.to && ix(d.to) === si) ? `SpawnPoints/From${pascal(sceneSlugs[si])}` : "";
            if (sp2) props.push(`spawn_point_path = NodePath(${q(sp2)})`);
            inst(tn, OG, TB + "props/teleporter/teleporter.tscn", props);
            node("CollisionShape2D", "CollisionShape2D", `${OG}/${tn}`, [`position = ${v2(0, Math.round(-bh / 2 + 12))}`, `shape = ${sub("RectangleShape2D", `size = ${v2(bw + 20, bh + 24)}`)}`]);
          }
          pathById.set(l.id, `${OG}/${n}`); continue;
        }
        if (role === "goal") {
          const n = uniq(OG, base0 || "Goal"); await artNode(n, OG, l, a, false); pathById.set(l.id, `${OG}/${n}`);
          const fin = l.fin !== false, hit = Math.max(0.5, Math.min(3, +l.hit || 1)), sc = scaleOf(l, a), bw = Math.round(a.w * sc * 0.8), bh = Math.round(a.h * sc * 0.6);
          if ((l.show && l.show.length) || (l.hide && l.hide.length) || (!fin && l.msg)) {
            const tn = uniq(OG, n + "Trigger");
            (sceneFiles[si].triggers = sceneFiles[si].triggers || []).push({ n: tn, show: l.show || [], hide: l.hide || [], msg: !fin ? l.msg : "" });
            node(tn, "Area2D", OG, [`position = ${v2(Math.round(l.x), Math.round(l.y))}`, "__TRIGGER_" + tn]);
            node("CollisionShape2D", "CollisionShape2D", `${OG}/${tn}`, [`position = ${v2(0, Math.round((34 - bh - 10) / 2))}`, `shape = ${sub("RectangleShape2D", `size = ${v2(Math.round((bw + 40) * hit), Math.round((bh + 44) * hit))}`)}`]);
          }
          if (fin && !goalNode) {
            const t = l.goTo === "win" ? -1 : l.goTo ? ix(l.goTo) : null, to = t != null && t !== si ? t : S.then === "win" ? -1 : S.then && S.then !== "auto" && ix(S.then) != null ? ix(S.then) : si + 1 < list.length ? si + 1 : -1;
            goalNode = { n: uniq(OG, "Thread"), x: l.x, y: l.y + 24, to, lines: goalLines(l) };
          }
          continue;
        }
        // scenery: grapple points, then everything else
        const hk = l.hook == null ? PK.defaultHook(a) : +l.hook || 0;
        if (hk) { const n = uniq(OG, base0 || (hk === 1 ? "Pin" : "Needle")); inst(n, OG, TB + `props/hookable_${hk === 1 ? "pin" : "needle"}/hookable_${hk === 1 ? "pin" : "needle"}.tscn`, [`position = ${v2(Math.round(l.x), Math.round(l.y))}`]); pathById.set(l.id, `${OG}/${n}`); continue; }
        const n = uniq(OG, base0 || "Scenery"), kind = await artNode(n, OG, l, a, false);
        const solid = l.solid == null ? PK.defaultSolid(a) : !!l.solid, sc = scaleOf(l, a);
        if (solid && kind === "sprite") {
          const fw = Math.max(24, a.w * sc * 0.62), fh = Math.min(64, Math.max(18, a.h * sc * 0.18));
          node("Solid", "StaticBody2D", `${OG}/${n}`, ["collision_layer = 24", "collision_mask = 0"]);
          node("CollisionShape2D", "CollisionShape2D", `${OG}/${n}/Solid`, [`position = ${v2(0, -fh / 2 / sc)}`, `shape = ${sub("RectangleShape2D", `size = ${v2(fw / sc, fh / sc)}`)}`]);
        }
        pathById.set(l.id, `${OG}/${n}`);
      }
      // The thread that finishes the scene: at the goal, or (for collecting) appearing where the last piece is found.
      const lastScene = si === list.length - 1;
      const nextOf = () => { const t = S.then === "win" ? -1 : S.then && S.then !== "auto" && ix(S.then) != null ? ix(S.then) : si + 1 < list.length ? si + 1 : -1; return t; };
      if (!goalNode && rules.win === 2) { const it = L.filter((l) => l.role === "item").slice(-1)[0]; goalNode = { n: uniq(OG, "Thread"), x: it.x, y: it.y, to: nextOf(), lines: [] }; }
      if (goalNode) {
        const to = goalNode.to, lines = goalNode.lines.slice();
        if (to === -1 && P0.winText) lines.push(["", P0.winText]);
        const props = [`position = ${v2(Math.round(goalNode.x), Math.round(goalNode.y))}`, `item = ${extRes("Resource", `res://scenes/globals/game_state/inventory/${ITEMS[threads % 3]}.tres`)}`, ...targetProps(to)];
        if (rules.win === 2 || rules.win === 3) props.push("revealed = false");
        if (lines.length) props.push(`collected_dialogue = ${dlgFile(slug(goalNode.n, "thread") + "_collected", [["start", lines]])}`);
        inst(goalNode.n, OG, TB + "props/collectible_item/collectible_item.tscn", props);
        rules.goal = `${OG}/${goalNode.n}`; threads++;
      }
      // edges with an exit
      const ex = exitsOf[si];
      if (Object.keys(ex).length) {
        node("Exits", "Node2D", ".");
        for (const [e, t] of Object.entries(ex)) {
          const n = `${EDGE[e]}Edge`;
          const rect = { n: [W / 2, 12, W, 24], s: [W / 2, H - 12, W, 24], w: [12, H / 2, 24, H], e: [W - 12, H / 2, 24, H] }[e];
          inst(n, "Exits", TB + "props/teleporter/teleporter.tscn", [`position = ${v2(rect[0], rect[1])}`, `next_scene = ${q(scenePath(t))}`, `spawn_point_path = NodePath(${q(`SpawnPoints/Enter${EDGE[OPP[e]]}`)})`]);
          node("CollisionShape2D", "CollisionShape2D", `Exits/${n}`, [`shape = ${sub("RectangleShape2D", `size = ${v2(rect[2], rect[3])}`)}`]);
        }
      }
      // friends and triggers point at pieces by path, now that every piece has one
      const paths = (idsList) => idsList.map((id) => pathById.get(id)).filter((p) => p && p !== `${OG}/Player`);
      const nodeArray = (from, ps) => `[${ps.map((p) => `NodePath(${q(from + p)})`).join(", ")}]`;
      for (const f of sceneFiles[si].friends || []) {
        const props = f.fprops.slice(), np = f.np.slice(), sh = paths(f.show), hd = paths(f.hide);
        if (sh.length) { props.push(`show_pieces = ${nodeArray("../../../", sh)}`); np.push("show_pieces"); }
        if (hd.length) { props.push(`hide_pieces = ${nodeArray("../../../", hd)}`); np.push("hide_pieces"); }
        if (f.fin != null) { props.push(`finish = NodePath("FinishLink")`); np.push("finish"); }
        node("StoryStitcherFriend", "Node", `${OG}/${f.n}`, props, np.length ? ` node_paths=PackedStringArray(${np.map(q).join(", ")})` : "");
        if (f.fin != null) node("FinishLink", "Node2D", `${OG}/${f.n}/StoryStitcherFriend`, [`script = ${extRes("Script", "res://scenes/globals/scene_switcher/scene_link.gd")}`, ...targetProps(f.fin)]);
      }
      for (const t of sceneFiles[si].triggers || []) {
        const props = [`script = ${extRes("Script", `${sharedRes}/storystitcher_trigger.gd`)}`], np = [], sh = paths(t.show), hd = paths(t.hide);
        if (t.msg) props.push(`dialogue = ${dlgFile(slug(t.n, "trigger"), [["start", [["", t.msg]]]])}`);
        if (sh.length) { props.push(`show_pieces = ${nodeArray("../../", sh)}`); np.push("show_pieces"); }
        if (hd.length) { props.push(`hide_pieces = ${nodeArray("../../", hd)}`); np.push("hide_pieces"); }
        const k = nodes.findIndex((s) => s.includes("__TRIGGER_" + t.n));
        if (k >= 0) { let s = nodes[k].replace("\n__TRIGGER_" + t.n, "\n" + props.join("\n")); if (np.length) s = s.replace(/^(\[node [^\]]*)\]/, `$1 node_paths=PackedStringArray(${np.map(q).join(", ")})]`); nodes[k] = s; }
      }
      for (const id of away) { const p = pathById.get(id); if (p) rules.startHidden.push(p); }
      if (goalNode && rules.startHidden.includes(rules.goal)) rules.startHidden = rules.startHidden.filter((p) => p !== rules.goal);

      // lights, time of day and weather
      const tint = ((G.TIMES[S.time] || G.TIMES.midday).tint || [255, 255, 255]);
      if (tint.some((c) => c !== 255)) node("TimeOfDay", "CanvasModulate", ".", [`color = ${col(tint)}`]);
      const lights = R.lightsOf(S, A);
      if (lights.length) {
        node("Lights", "Node2D", ".");
        lights.forEach((li, k) => node(`Light${k + 1}`, "PointLight2D", "Lights", [`position = ${v2(Math.round(li.x), Math.round(li.y))}`, `color = ${col(li.c)}`, `energy = ${+(Math.min(1.6, li.e) * ((G.TIMES[S.time] || {}).lights > 0 ? 0.6 : 0.35)).toFixed(2)}`, `texture = ${extRes("Texture2D", TB + "components/light_texture_256x256.tres")}`, `texture_scale = ${+(li.r / 128).toFixed(2)}`]));
      }
      if (S.weather === "rain" || S.weather === "fog") inst(S.weather === "rain" ? "Rain" : "Fog", ".", TB + `fx/${S.weather}/${S.weather}.tscn`);
      else if (S.weather && !["clear", "cloudy"].includes(S.weather)) notes.add(`Threadbare has no ${S.weather} effect yet, so scenes with it play clear.`);
      if (S.weather === "cloudy") inst("CloudsShadow", ".", TB + "fx/clouds_shadow/clouds_shadow.tscn");
      if (enemies.length) node("StealthGameLogic", "Node", ".", [`script = ${extRes("Script", "res://scenes/game_logic/stealth_game_logic.gd")}`]);
      // the story told when the scene starts
      const story = si === 0 ? [...paragraphs(P0.intro), ...paragraphs(S.story)] : paragraphs(S.story);
      if (story.length) node("Cinematic", "Node2D", ".", [`script = ${extRes("Script", "res://scenes/ui_elements/cinematic/cinematic.gd")}`, `dialogue = ${dlgFile(`${quest}_${sp}_story`, [["start", story.map((t) => ["", t])]])}`]);
      node("BackgroundMusic", "Node", ".", [`script = ${extRes("Script", "res://scenes/game_elements/props/background_music/components/background_music.gd")}`, `stream = ${extRes("AudioStream", enemies.length ? "res://assets/first_party/music/Threadbare Loop_Main_Bridge_01.ogg" : "res://assets/first_party/music/Threadbare_Bed.ogg")}`]);

      // the scene's rules
      const rp = [`script = ${extRes("Script", `${sharedRes}/storystitcher_scene.gd`)}`, `win_mode = ${rules.win}`], np = [];
      if (rules.goal) { rp.push(`goal = NodePath(${q("../" + rules.goal)})`); np.push("goal"); }
      if (si === 0) rp.push("set_starting_abilities = true", `starting_abilities = ${startBits}`);
      if (rules.startHidden.length) { rp.push(`start_hidden = ${nodeArray("../", rules.startHidden)}`); np.push("start_hidden"); }
      if (rules.unweave) { rp.push(`unweaving_void = NodePath(${q("../" + rules.unweave)})`); np.push("unweaving_void"); if (rules.bridges) { rp.push(`bridges = NodePath(${q("../" + rules.bridges)})`); np.push("bridges"); } }
      nodes[rulesAt] = `[node name="StoryStitcher" type="Node" parent="."${np.length ? ` node_paths=PackedStringArray(${np.map(q).join(", ")})` : ""}]\n` + rp.join("\n");

      const tscn = `[gd_scene format=3]\n\n${ext.join("\n")}\n\n${subs.length ? subs.join("\n\n") + "\n\n" : ""}${nodes.join("\n\n")}\n`;
      put(`${dir}/${si}_${sp}/${quest}_${sp}.tscn`, tscn);
    }

    // ---------- the quest ----------
    const desc = String(P0.intro || "").replace(/\s+/g, " ").trim() || (lang === "es" ? "Una historia hecha con StoryStitcher." : "A story made with StoryStitcher.");
    const qext = [`[ext_resource type="Script" path="res://scenes/menus/storybook/components/story_quest.gd" id="1_quest"]`];
    if (questFrames) qext.push(`[ext_resource type="SpriteFrames" path="${questFrames}" id="2_frames"]`);
    put(`${dir}/quest.tres`, `[gd_resource type="Resource" script_class="StoryQuest" format=3]\n\n${qext.join("\n")}\n\n[resource]\nscript = ExtResource("1_quest")\nlanguage = ${q(lang)}\ntitle = ${q(P0.title || "My StoryStitcher quest")}\ndescription = ${q(desc.slice(0, 600))}\nauthors = Array[String]([${q(P0.team || "")}])\nfirst_scene = ${q(scenePath(0))}\nthreads_to_collect = ${Math.min(6, threads)}\n` + (questFrames ? `sprite_frames = ExtResource("2_frames")\nanimation_name = &"idle"\n` : "") + `metadata/_custom_type_script = "res://scenes/menus/storybook/components/story_quest.gd"\n`);
    // how it looked, the StoryStitcher game itself (to open again later), and how to use all this
    try { const th = PK.thumbnail(P0, A, 960); put(`${shared}/preview.png`, await canvasBytes(th)); } catch (e) { }
    if (opts.projectJSON) put(`${shared}/storystitcher_game.json`, typeof opts.projectJSON === "string" ? opts.projectJSON : JSON.stringify(opts.projectJSON));
    put(`${dir}/README.md`, readme(P0, quest, dir, list, sceneSlugs, [...notes]));
    return { blob: X.zip(files), name: quest, files: files.map((f) => f[0]), notes: [...notes] };
  }

  function readme(P0, quest, dir, list, sceneSlugs, notes) {
    const es = (global.TBi18n && global.TBi18n.lang) === "es";
    const scenes = list.map((s, i) => `- \`${i}_${sceneSlugs[i]}/${quest}_${sceneSlugs[i]}.tscn\`: ${s.sceneName || "Scene " + (i + 1)}`).join("\n");
    const en = `# ${P0.title || "Our StoryStitcher quest"}

${P0.team ? `By ${P0.team}. ` : ""}Made with Threadbare StoryStitcher, saved as a Threadbare StoryQuest for Godot 4.7.

## 1. Get Threadbare

You need your own copy of the Threadbare project to put this quest into.

1. Make a fork of https://github.com/endlessm/threadbare on GitHub, then clone your fork. Threadbare keeps its art in Git LFS, so install Git LFS first (https://git-lfs.com) or the pictures won't come through.
2. Install Godot 4.7 (https://godotengine.org/download). Threadbare uses the GL Compatibility renderer, which runs on almost any computer.

## 2. Put the quest in

Unzip this file into the Threadbare folder (the one with \`project.godot\` in it), so that this README ends up at \`${dir}/README.md\`.
If your computer unzipped it somewhere else, move the whole \`${quest}\` folder into \`scenes/quests/story_quests/\`.

## 3. Open it in Godot

1. Open Godot, choose **Import**, pick Threadbare's \`project.godot\`, and open it. The first import takes a few minutes.
2. In the FileSystem panel go to \`${dir}/\` and double-click a scene to open it.
3. Press **F6** (Run Current Scene) to play the scene you have open, or **F5** to play the whole game: your quest is in the Storybook, with every other StoryQuest.

## 4. Keep editing

Each scene is laid out the way every Threadbare scene is:

- **TileMapLayers**: the ground, as the game's own tile layers (Water, Foam, Ground, Cliffs, Paths, Void, Bridges, Fences). Select one and paint with the TileMap panel at the bottom. Layers ending in \`_Walkable\` are tiles you can walk over (paths through water, bridges over the Void). **PaintedWalls** are walls painted on StoryStitcher's Collision layer.
- **OnTheGround**: everything that stands on the ground, sorted by depth: the **Player** (with its Camera2D), friends (Threadbare **Talker**s, with their words in a \`.dialogue\` file in the scene's components folder), enemies (**Guard**s with their **Route**, InkDrinkers, Mothsache), the **Thread** (a CollectibleItem that finishes the scene), portals (a picture plus a **Teleporter**), power-ups, pins and needles, and the scenery.
- **SpawnPoints** and **Exits**: where players arrive, and the edges that lead to the next scene.
- **StoryStitcher**: the scene's rules from StoryStitcher (what finishes it, what there is to collect, the player's starting abilities, pieces that wait to appear, whether the Void unweaves). Select it to change them in the Inspector.
- **Cinematic**: the story shown when the scene starts. **BackgroundMusic**, **TimeOfDay** and **Lights** set the mood.

The scripts in \`storystitcher/\` are small and commented. Use them, change them, or replace them with your own.
\`storystitcher/preview.png\` shows how the game looked in StoryStitcher, and \`storystitcher/storystitcher_game.json\` is the StoryStitcher game itself.

## Scenes

${scenes}

## 5. Publish it

Threadbare StoryQuests are added to the game with a pull request:

1. Play the whole quest from the Storybook (F5) and fix anything that feels off. Every change has to be tested by a person.
2. In \`quest.tres\`, check the title, description and authors. Set **Status** to Complete when it's ready.
3. Commit your quest folder on a new branch of your fork, push it, and open a pull request to endlessm/threadbare.
4. Write the pull request description yourselves, in your own words. Threadbare asks that pull request descriptions and comments are written by people, and that any use of AI is disclosed: say that the quest was started in StoryStitcher, and say if you used AI for any of it. See https://github.com/endlessm/threadbare/wiki/Licensing#ai
5. Everything you add is shared under Threadbare's licences (art CC BY-SA 4.0, code MPL 2.0), so only use art you made or are allowed to share.
${notes.length ? `\n## Good to know\n\n${notes.map((n) => "- " + n).join("\n")}\n` : ""}`;
    if (!es) return en;
    return `# ${P0.title || "Nuestra misión de StoryStitcher"}

${P0.team ? `De ${P0.team}. ` : ""}Hecha con Threadbare StoryStitcher y guardada como una StoryQuest de Threadbare para Godot 4.7.

1. Haz un fork de https://github.com/endlessm/threadbare y clónalo (instala antes Git LFS, https://git-lfs.com, para que lleguen los dibujos). Instala Godot 4.7.
2. Descomprime este archivo en la carpeta de Threadbare (la que tiene \`project.godot\`), para que este LÉEME quede en \`${dir}/README.md\`.
3. Abre el proyecto en Godot, ve a \`${dir}/\` y abre una escena. **F6** juega la escena abierta; **F5** juega todo el juego, con tu misión en el Libro de cuentos.
4. Cada escena tiene **TileMapLayers** (el suelo, para pintar), **OnTheGround** (jugador, amigos, enemigos, el hilo que termina la escena, portales y decorado), **SpawnPoints**, **Exits**, y el nodo **StoryStitcher** con las reglas de la escena.
5. Para publicarla: juega toda la misión, revisa \`quest.tres\`, súbela a una rama de tu fork y abre un pull request a endlessm/threadbare. Escribid vosotros la descripción, y decid que la misión empezó en StoryStitcher y si usasteis IA (https://github.com/endlessm/threadbare/wiki/Licensing#ai).

## Escenas

${scenes}
${notes.length ? `\n## Conviene saber\n\n${notes.map((n) => "- " + n).join("\n")}\n` : ""}
---

${en}`;
  }

  global.TBGodot = { questZip, dialogue, dlgText, slug };
})(window);
