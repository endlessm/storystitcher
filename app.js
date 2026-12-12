/* Threadbare StoryStitcher: a workshop fork of Stephen Reid's SceneStitcher. Learners build a world from the game's art,
   give pieces roles (player, friend, enemy, goal, collectible, scenery), play it, and send it to the village. */
"use strict";
const $ = (id) => document.getElementById(id);
const G = window.TBGen, R = window.TBRender, CELL = 64;
const WORLD_W = 24 * CELL, WORLD_H = 14 * CELL; /* one screen of game: 24 by 14 tiles */
const STORE = "tbss_game_v1";
let A = null, P = null, sel = null, tool = "move", paintKind = "dirt", brush = 1, addRole = "player", libPath = [], libQ = "", libTree = null;
let view = { z: 1, ox: 0, oy: 0 }, undoStack = [], redoStack = [], need = true, motionReady = false, routeMode = false, routeKey = "path", game = null, downloads = null;
// English or Spanish (i18n.js): the page translates itself; text drawn on the canvas, and the example game, ask here.
const tr = (s, v) => (window.TBi18n ? window.TBi18n.t(s, v) : s);
const uidOf = () => Math.random().toString(36).slice(2, 10);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function toast(t, ms = 2600) { const e = $("toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), ms); }

// ---------- roles ----------
const ROLE = {
  player: { name: "Player", badge: "YOU", col: "#217d94", ask: "Pick how your player looks", hint: "This is who you move with the arrow keys. There's one player." },
  friend: { name: "Friend", badge: "FRIEND", col: "#63a95a", ask: "Pick how your friend looks", hint: "Friends talk to the player. Once they have, they can move, follow, open the way or finish the scene." },
  enemy: { name: "Enemy", badge: "ENEMY", col: "#e54b4b", ask: "Pick how your enemy looks", hint: "If an enemy touches the player, the player goes back to the start." },
  goal: { name: "Goal", badge: "GOAL", col: "#f7df6a", ask: "Pick a goal to reach", hint: "Reaching a goal can finish the scene, show a message, and make things appear or disappear." },
  door: { name: "Portal", badge: "PORTAL", col: "#35a097", ask: "Pick a portal: a mine entrance, a doorway or anything that leads somewhere", hint: "When the player walks into it, they go to another scene." },
  item: { name: "Collectible", badge: "★", col: "#7c65dd", ask: "Pick something to collect", hint: "The player picks these up. Add as many as you like." },
  powerup: { name: "Power-up", badge: "POWER-UP", col: "#f0a830", ask: "Pick how your power-up looks", hint: "Picking it up gives the player an ability for the rest of the game: Repel, the Grappling Hook or a Longer Thread." },
  scenery: { name: "Scenery", badge: "", col: "#927e6c", ask: "Pick scenery for your world", hint: "Trees, rocks, houses: anything that makes the world." },
};
const ROLE_ORDER = ["player", "friend", "enemy", "goal", "door", "item", "powerup", "scenery"];
const ROLE_FOLDERS = { player: ["Characters", "Creatures", "Generated"], friend: ["Characters", "Creatures", "Generated"], enemy: ["Enemies"], door: ["Structures", "Cliff Details", "Patchwork Shop", "Generated", "Props", "Nature"], goal: ["Structures", "Patchwork Shop", "Generated", "Props", "Nature"], item: ["Props", "Nature", "Creatures"], powerup: ["Props", "Nature", "Creatures", "Generated"], scenery: null };
const HIDE_FOLDERS = ["Logos", "Tiles", "Imported", "Menus and map", "Projectiles"];
const QUICK = {
  player: ["weaver_blue", "weaver_green", "weaver_purple", "weaver_red", "weaver_yellow", "button_girl", "townie_05", "townie_14", "townie_25", "cat"],
  friend: ["townie_44", "townie_13", "elder_pink", "juggler_green", "witch_purple", "musician", "monk", "sheep", "capycorn_yellow", "bunny_pink", "cat"],
  enemy: ["en_Storyvore_Blue_Idle", "en_Storyvore_Lantern_Orange_Idle", "en_InkDrinker_Purple_Idle", "en_InkDrinker_Green_Idle", "en_MemoryMoth_Original_Idle", "en_Storyvore_Red_Idle", "en_Storyvore_Lantern_Green_Idle", "en_InkDrinker_Yellow_Idle"],
  goal: ["house_1", "house_2", "inn", "temple", "tower", "eternal_loom", "ruined_house"],
  door: ["cd_Mine_Entrance_1", "cd_Mine_Entrance_Stairs_1", "cd_Mine_Entrance_2", "house_2", "ruined_house", "inn", "tower", "temple", "sign", "cd_Mine_Hatch_1"],
  item: ["spool", "needle", "books", "potion_1", "potion_2", "crochet_1", "mushroom", "butterfly"],
  powerup: ["v_1829ed1672", "v_d2f421b72e", "v_45bcf8ae2f", "potion_1", "potion_2", "crochet_1", "books"], /* Threadbare's own power-ups first */
  scenery: ["tree_green", "tree_blue", "tree_purple", "tree_yellow", "bush", "rock", "flower", "sign", "barrel", "barley", "carrot", "water_rock", "singing_stone_0", "fabric_rock"],
};
const roleOf = (l) => (l && ROLE[l.role] ? l.role : "scenery");

// ---------- the project ----------
function blankProject() {
  const p = { id: "g_" + Date.now().toString(36), team: "", title: "", intro: "", winText: "", win: "", worldW: WORLD_W, worldH: WORLD_H, pixelScale: 1, outW: WORLD_W, outH: WORLD_H,
    region: "standard", time: "midday", weather: "clear", saturation: 1.15, seed: 1 + Math.floor(Math.random() * 99999), autoDepth: true, layers: [], lights: [], imports: {}, abilities: [] }; /* abilities: none is a given */
  p._T = R.Terrain.empty(G.dims(WORLD_W, WORLD_H), "grass"); return p;
}
function serial(p = P) { if (p === P && P.scenes) flushScene(); const o = {}; for (const k in p) if (k[0] !== "_") o[k] = p[k]; o.terrain = p._T.toJSON(); return o; }

// ---------- scenes ----------
// A game is a list of scenes. P is always the scene being edited, with the game's own settings (team, title, story) on
// it too; P.scenes keeps every scene's saved copy, refreshed from P whenever the game is saved or another scene opens.
const GAME_KEYS = ["id", "team", "title", "intro", "winText", "imports", "scenes", "sceneId", "abilities", "repelReach"];
function sceneData(p = P) { const o = {}; for (const k in p) if (k[0] !== "_" && !GAME_KEYS.includes(k)) o[k] = p[k]; o.terrain = p._T.toJSON(); return JSON.parse(JSON.stringify(o)); }
function ensureScenes() { if (!P.scenes || !P.scenes.length) { P.sceneId = P.sceneId || "s_" + uidOf(); P.scenes = [{ id: P.sceneId }]; } if (!P.sceneName) P.sceneName = "Scene " + (sceneIndex() + 1); }
const sceneIndex = (id = P.sceneId) => (P.scenes ? Math.max(0, P.scenes.findIndex((r) => r.id === id)) : 0);
const sceneList = () => (P.scenes && P.scenes.length ? P.scenes : [{ id: P.sceneId, sceneName: P.sceneName }]);
const sceneName = (r) => (r.id === P.sceneId ? P.sceneName : r.sceneName) || "Scene " + (P.scenes.indexOf(r) + 1);
// No two scenes share a name (portals, edges and endings pick scenes by name). Names match whatever their case or spacing,
// and in either language ("Escena 2" is "Scene 2").
const nameKey = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
function nameTaken(name, id) { const k = nameKey(name); return !!k && sceneList().some((r) => r.id !== id && [sceneName(r), tr(sceneName(r))].some((n) => nameKey(n) === k)); }
function freeName(id, prefer) { /* the first free "Scene n", trying this scene's own number first */
  if (prefer && !nameTaken("Scene " + prefer, id)) return "Scene " + prefer;
  for (let n = 1; ; n++) if (!nameTaken("Scene " + n, id)) return "Scene " + n;
}
function fixSceneNames() { /* games saved before names had to differ */
  if (!P.scenes) return; const seen = new Set();
  P.scenes.forEach((r, i) => { const nm = sceneName(r); let k = nameKey(nm), fixed = nm;
    if (!k || seen.has(k) || seen.has(nameKey(tr(nm)))) { fixed = "Scene " + (i + 1); for (let n = 1; seen.has(nameKey(fixed)) || seen.has(nameKey(tr(fixed))); n++) fixed = "Scene " + n; }
    if (fixed !== nm) { if (r.id === P.sceneId) P.sceneName = fixed; r.sceneName = fixed; }
    seen.add(nameKey(fixed)); seen.add(nameKey(tr(fixed))); });
}
const sceneNameOf = (id) => { const r = P.scenes && P.scenes.find((x) => x.id === id); return r ? sceneName(r) : ""; };
function flushScene() { ensureScenes(); const i = P.scenes.findIndex((r) => r.id === P.sceneId), rec = { id: P.sceneId, ...sceneData() }; if (i < 0) P.scenes.push(rec); else P.scenes[i] = rec; }
function openScene(id) {
  if (!P.scenes || id === P.sceneId) return; flushScene(); const rec = P.scenes.find((r) => r.id === id); if (!rec) return;
  for (const k of Object.keys(P)) if (!GAME_KEYS.includes(k)) delete P[k]; /* the old scene's settings and the drawing caches */
  const q = JSON.parse(JSON.stringify(rec)); delete q.id; P._T = new R.Terrain(q.terrain); delete q.terrain; Object.assign(P, q); P.sceneId = id; P._tc = null;
  sel = null; if (routeMode) setRouteMode(false); syncHeader(); renderScenes(); refresh(); markDirty();
}
// Makes a scene right after this one and gives back its saved copy, without leaving this scene.
function makeScene(kind, tiles) {
  if (game) stopGame(); snap(); ensureScenes(); flushScene();
  const cur = P.scenes[sceneIndex()], id = "s_" + uidOf(), n = P.scenes.length + 1;
  let rec;
  const unique = (base) => { let nm = base; for (let k = 2; nameTaken(nm, id); k++) nm = base.replace(/\)$/, " " + k + ")"); return nm; };
  if (kind === "copy") rec = { ...JSON.parse(JSON.stringify(cur)), id, sceneName: unique((P.sceneName || "Scene") + " (copy)"), story: "", exits: {}, then: "auto" };
  else {
    const b = blankProject(); b.region = P.region; b.time = P.time; b.weather = P.weather; b.saturation = P.saturation;
    if (tiles === "loom") loomRoom(b._T); else if (tiles === "void") voidScene(b._T); else if (tiles && A.regionNames[tiles]) b.region = tiles; /* the tile set picked for it */
    rec = { id, ...sceneData(b), sceneName: freeName(id, n) };
    const pl = P.layers.find((l) => roleOf(l) === "player"); /* the player comes along, at the left */
    if (pl) rec.layers = [{ ...JSON.parse(JSON.stringify(pl)), id: uidOf(), x: 3 * CELL, y: Math.round(WORLD_H / 2 + 30) }];
  }
  P.scenes.splice(sceneIndex() + 1, 0, rec); renderScenes(); return rec;
}
// The Loom as a blank scene: plank floor, with the wall along the back.
function loomRoom(T) { const cw = WORLD_W / CELL, ch = WORLD_H / CELL; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) T.set("wood", x, y, y < 2 ? 2 : 1); }
// The Void as a blank scene: all Void, with a patch of ground where the player arrives so they aren't lost at once.
function voidScene(T) { const cw = WORLD_W / CELL, ch = WORLD_H / CELL; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) T.set("void", x, y, x <= 6 && y >= 5 && y <= 9 ? 0 : 1); }
// A small sample of ground in a tile set, for the picker: meadow, a path, a pond and a cliff.
function sampleGround(T) {
  const cw = WORLD_W / CELL, ch = WORLD_H / CELL;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    if (y === 7 || y === 8) T.set("path", x, y, x < 12 ? 1 : 2);
    else if ((x - 18) ** 2 / 20 + (y - 11.5) ** 2 / 5 < 1) T.set("water", x, y, 1);
    else if (x < 9 && y < 6 && (x - 4) ** 2 + (y - 2.5) ** 2 < 16) T.set("meadow", x, y, 1);
    else if (x >= 16 && y < 4) T.set("cliff", x, y, 1);
  }
}
// "+ New scene", and every other way of making one, asks first: blank (with a choice of tile sets) or a copy of this scene.
let nsDone = null, nsPreviews = null;
const TILE_ORDER = ["standard", "inkwell", "sunspun_pale", "weavewatch_wale", "drowsy_downs"];
function newScenePicker(done) {
  if (game) stopGame(); nsDone = done; $("nsStep1").hidden = false; $("nsStep2").hidden = true; $("nsBack").hidden = true; $("nsTitle").textContent = "New scene";
  const draw = (cv, src) => { cv.width = src.width; cv.height = src.height; cv.getContext("2d").drawImage(src, 0, 0); };
  try { draw($("nsCopyCv"), R.renderProject(P, A, 1, 300)); } catch (e) { }
  if (!nsPreviews) { /* drawn once: the tile sets don't change */
    nsPreviews = [];
    const keys = [...TILE_ORDER, ...Object.keys(A.regionNames).filter((k) => !TILE_ORDER.includes(k))].filter((k) => A.regionNames[k]);
    for (const k of [...keys, "loom", "void"]) {
      const p = blankProject(); p.region = k === "loom" || k === "void" ? "standard" : k; if (k === "loom") loomRoom(p._T); else if (k === "void") voidScene(p._T); else sampleGround(p._T);
      let pic = null; try { pic = R.renderProject(p, A, 1, 260); } catch (e) { }
      nsPreviews.push({ k, name: k === "loom" ? "The Loom" : k === "void" ? "The Void" : A.regionNames[k], pic });
    }
    $("nsBlankCv") && nsPreviews[0].pic && draw($("nsBlankCv"), nsPreviews[0].pic);
  }
  const box = $("nsTiles"); box.innerHTML = "";
  for (const t of nsPreviews) {
    const b = document.createElement("button"); b.className = "nstile" + ((t.k === P.region && !(P._T && (P._T.L.wood.some((v) => v) || P._T.L.void.filter((v) => v).length > P._T.L.void.length / 2))) ? " cur" : ""); const cv = document.createElement("canvas"); if (t.pic) draw(cv, t.pic);
    const nm = document.createElement("b"); nm.textContent = t.name; b.append(cv, nm);
    b.onclick = () => { modal("mScene", false); const f = nsDone; nsDone = null; if (f) f("blank", t.k); };
    box.appendChild(b);
  }
  modal("mScene", true);
}
$("nsBlank").onclick = () => { $("nsStep1").hidden = true; $("nsStep2").hidden = false; $("nsBack").hidden = false; $("nsTitle").textContent = "Pick the tiles for your new scene"; };
$("nsBack").onclick = () => { $("nsStep1").hidden = false; $("nsStep2").hidden = true; $("nsBack").hidden = true; $("nsTitle").textContent = "New scene"; };
$("nsCopy").onclick = () => { modal("mScene", false); const f = nsDone; nsDone = null; if (f) f("copy"); };
$("nsCancel").onclick = () => { modal("mScene", false); nsDone = null; renderInspector(); /* an edge or ending left on "new scene" goes back */ };
function newScene(kind, tiles) {
  const rec = makeScene(kind, tiles); openScene(rec.id);
  toast(`${rec.sceneName} added. Finishing the scene before goes on to it. Join scenes with edges and portals in the scene settings.`, 5200);
}
function moveScene(d) {
  flushScene(); const i = sceneIndex(), j = i + d; if (j < 0 || j >= P.scenes.length) return; snap();
  const [r] = P.scenes.splice(i, 1); P.scenes.splice(j, 0, r); renderScenes(); refresh();
}
// Deletes any scene (the one open, or one picked from the Scenes strip). Edges, endings and portals that led there
// become walls, "let it decide" and "nowhere yet" again. Ctrl+Z brings it all back.
function deleteScene(id = P.sceneId) {
  if (game) stopGame();
  if (!P.scenes || P.scenes.length < 2) { toast("A game needs at least one scene."); return; }
  const rec = P.scenes.find((r) => r.id === id); if (!rec) return; const nm = tr(sceneName(rec));
  confirmDialog(tr("Delete “{name}”?", { name: nm }), "This removes the whole scene: its ground and everything in it. You can undo it straight away with Ctrl+Z.", () => {
    snap(); flushScene();
    if (id === P.sceneId) { const i = sceneIndex(); openScene(P.scenes[i > 0 ? i - 1 : 1].id); }
    P.scenes = P.scenes.filter((r) => r.id !== id);
    for (const s of [P, ...P.scenes]) { /* nothing points at the scene that's gone */
      if (s.exits) for (const e of Object.keys(s.exits)) if (s.exits[e] === id) delete s.exits[e];
      if (s.then === id) s.then = "auto";
      for (const l of s.layers || []) if (l.to === id) delete l.to;
    }
    flushScene(); renderScenes(); refresh(); markDirty(); toast(tr("{name} deleted. Press Ctrl+Z to bring it back.", { name: nm }), 4200);
  });
}
// An edge leads to another scene, and that scene's opposite edge leads back (unless it already goes somewhere).
function setExit(e, to) {
  snap(); flushScene(); const OPP = { n: "s", s: "n", e: "w", w: "e" }; P.exits = { ...(P.exits || {}) };
  const old = P.exits[e]; if (to) P.exits[e] = to; else delete P.exits[e];
  if (old && old !== to) { const r = P.scenes.find((x) => x.id === old); if (r && r.exits && r.exits[OPP[e]] === P.sceneId) delete r.exits[OPP[e]]; }
  if (to) { const r = P.scenes.find((x) => x.id === to); if (r) { r.exits = r.exits || {}; if (!r.exits[OPP[e]]) { r.exits[OPP[e]] = P.sceneId; toast(`${sceneName(r)} now leads back here from its ${({ n: "top", s: "bottom", e: "right", w: "left" })[OPP[e]]} edge.`); } } }
  flushScene(); redraw(); renderInspector(); markDirty();
}
// The scene strip above the world: one tab per scene, and a way to add one.
let playingAt = -1; /* the scene the game is in while Play is on */
function renderScenes() {
  const bar = $("scenebar"); if (!bar || !P) return; bar.innerHTML = "";
  const lab = document.createElement("span"); lab.className = "sl"; lab.textContent = "Scenes"; bar.appendChild(lab);
  sceneList().forEach((r, i) => {
    const b = document.createElement("button"); b.className = "stab" + (game ? (i === playingAt ? " playing" : "") : r.id === P.sceneId || (!P.scenes && i === 0) ? " on" : "");
    { const nm = (r.id === P.sceneId ? P.sceneName : r.sceneName) || "Scene " + (i + 1); b.innerHTML = `<b>${i + 1}</b><span class="${/^Scene \d+$/.test(nm) ? "" : "no-i18n"}">${esc(nm)}</span>`; } /* a name a team chose stays as they wrote it */ b.title = "Open this scene";
    b.onclick = () => { if (game) stopGame(); if (P.scenes) openScene(r.id); else { select(null); } }; bar.appendChild(b);
    if (P.scenes && P.scenes.length > 1 && !game) { const x = document.createElement("span"); x.className = "sx"; x.textContent = "×"; x.title = "Delete this scene"; x.setAttribute("role", "button"); x.setAttribute("aria-label", "Delete this scene");
      x.onclick = (e) => { e.stopPropagation(); deleteScene(r.id); }; b.appendChild(x); }
  });
  const add = document.createElement("button"); add.className = "stab add"; add.textContent = "+ New scene"; add.onclick = (e) => { e.stopPropagation(); newScenePicker((kind, tiles) => newScene(kind, tiles)); };
  bar.appendChild(add);
}
function load(o) { const p = JSON.parse(JSON.stringify(o)); p._T = new R.Terrain(p.terrain); delete p.terrain; if (p.scenes && !p.scenes.some((r) => r.id === p.sceneId)) p.sceneId = p.scenes[0].id; p.layers = (p.layers || []).filter((l) => l.type === "sprite"); p.imports = p.imports || {}; return p; }
let saveT = 0;
function markDirty() { $("saveState").textContent = "Saving…"; clearTimeout(saveT); saveT = setTimeout(saveLocal, 700); }
function saveLocal() { try { localStorage.setItem(STORE, JSON.stringify(serial())); $("saveState").textContent = "Saved on this computer"; } catch (e) { $("saveState").textContent = ""; } }
function snap() { undoStack.push(JSON.stringify(serial())); if (undoStack.length > 80) undoStack.shift(); redoStack = []; markDirty(); syncUndo(); }
function undo() { if (!undoStack.length) return; redoStack.push(JSON.stringify(serial())); restore(undoStack.pop()); }
function redo() { if (!redoStack.length) return; undoStack.push(JSON.stringify(serial())); restore(redoStack.pop()); }
function restore(s) { P = load(JSON.parse(s)); P._tc = null; if (sel && !P.layers.some((l) => l.id === sel)) sel = null; routeMode = false; syncHeader(); renderScenes(); refresh(); markDirty(); }
function syncUndo() { $("bUndo").disabled = !undoStack.length; $("bRedo").disabled = !redoStack.length; }
$("bUndo").onclick = undo; $("bRedo").onclick = redo;

// ---------- drawing the scene ----------
const cv = $("cv"), ctx = cv.getContext("2d"), buf = document.createElement("canvas"), bctx = buf.getContext("2d");
const clock0 = performance.now(), nowT = () => (performance.now() - clock0) / 1000;
function redraw() { need = true; }
function refresh() { need = true; renderInspector(); syncUndo(); }
function fit() {
  const r = $("stage").getBoundingClientRect(), m = 18, w = r.width - m * 2, h = r.height - m * 2 - 26;
  const z = Math.max(0.05, Math.min(w / WORLD_W, h / WORLD_H)); view = { z, ox: m + (w - WORLD_W * z) / 2, oy: m + (h - WORLD_H * z) / 2 }; redraw();
}
const toWorld = (sx, sy) => [(sx - view.ox) / view.z, (sy - view.oy) / view.z];
function draw() {
  need = false; if (!P || !A) return;
  const d = Math.min(2, devicePixelRatio || 1), r = cv.getBoundingClientRect(), W = Math.round(r.width * d), H = Math.round(r.height * d);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } if (buf.width !== W || buf.height !== H) { buf.width = W; buf.height = H; }
  const z = view.z * d, ox = view.ox * d, oy = view.oy * d, c = bctx;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.imageSmoothingEnabled = z < 1;
  c.save(); c.beginPath(); c.rect(ox, oy, P.worldW * z, P.worldH * z); c.clip(); c.save(); c.translate(ox, oy); c.scale(z, z);
  const t = motionReady ? nowT() : null, D = R.drawWorld(c, P, A, t); c.restore();
  c.save(); c.translate(ox, oy); R.effects(c, P, A, P.worldW * z, P.worldH * z, (x, y) => [x * z, y * z], z, t, D); c.restore(); c.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.fillStyle = "rgba(0,0,0,.14)"; ctx.fillRect(ox + 6 * d, oy + 8 * d, P.worldW * z, P.worldH * z);
  const fl = `saturate(${P.saturation || 1}) contrast(1.03)`; if (cv.style.filter !== fl) cv.style.filter = fl;
  ctx.drawImage(buf, 0, 0);
  // what each piece is: routes, ranges, badges, the selection
  ctx.save(); ctx.translate(ox, oy);
  for (const l of P.layers) { /* friends: a patrol, and where they walk after talking (a canary trail ending in a flag) */
    if (roleOf(l) !== "friend") continue;
    if (l.beh === "patrol" && l.path && l.path.length) {
      const pts = [[l.x, l.y], ...l.path]; ctx.strokeStyle = "rgba(67,181,102,.85)"; ctx.lineWidth = 3 * d; ctx.setLineDash([8 * d, 6 * d]); ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * z, y * z) : ctx.moveTo(x * z, y * z))); ctx.stroke(); ctx.setLineDash([]);
      l.path.forEach(([x, y], i) => { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#49815b"; ctx.lineWidth = 2.5 * d; ctx.beginPath(); ctx.arc(x * z, y * z, 11 * d, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#49815b"; ctx.font = `800 ${12 * d}px Nunito`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(i + 1), x * z, y * z + 0.5 * d); });
    }
    if (l.then === "walk" && l.walk && l.walk.length && (showLabels || sel === l.id)) {
      const pts = [[l.x, l.y], ...l.walk], on = sel === l.id; ctx.strokeStyle = on ? "rgba(214,170,40,.95)" : "rgba(214,170,40,.55)"; ctx.lineWidth = 3 * d; ctx.setLineDash([3 * d, 6 * d]); ctx.lineCap = "round"; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * z, y * z) : ctx.moveTo(x * z, y * z))); ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = "butt";
      l.walk.forEach(([x, y], i) => { const last = i === l.walk.length - 1; ctx.fillStyle = last ? "#f7df6a" : "#fffbe0"; ctx.strokeStyle = "#8a7414"; ctx.lineWidth = 2.5 * d; ctx.beginPath(); ctx.arc(x * z, y * z, (last ? 13 : 10) * d, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#5b4c0c"; ctx.font = `800 ${(last ? 13 : 11) * d}px Nunito`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(last ? "⚑" : String(i + 1), x * z, y * z + 0.5 * d); });
    }
    if (l.block && sel === l.id) { ctx.strokeStyle = "rgba(67,181,102,.9)"; ctx.lineWidth = 2 * d; ctx.setLineDash([5 * d, 4 * d]); ctx.strokeRect((l.x - 24) * z, (l.y - 20) * z, 48 * z, 28 * z); ctx.setLineDash([]); }
  }
  for (const l of P.layers) {
    const role = roleOf(l); if (role !== "enemy") continue;
    if (l.beh === "patrol" && l.path && l.path.length) {
      const pts = [[l.x, l.y], ...l.path]; ctx.strokeStyle = "rgba(231,97,97,.85)"; ctx.lineWidth = 3 * d; ctx.setLineDash([8 * d, 6 * d]);
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * z, y * z) : ctx.moveTo(x * z, y * z))); ctx.stroke(); ctx.setLineDash([]);
      l.path.forEach(([x, y], i) => { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#bb455c"; ctx.lineWidth = 2.5 * d; ctx.beginPath(); ctx.arc(x * z, y * z, 11 * d, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = "#bb455c"; ctx.font = `800 ${12 * d}px Nunito`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(i + 1), x * z, y * z + 0.5 * d); });
    }
    { const h = (l.reach || 1) * CELL / 2, on = sel === l.id; ctx.fillStyle = on ? "rgba(231,97,97,.14)" : "rgba(231,97,97,.06)"; ctx.strokeStyle = on ? "rgba(231,97,97,.9)" : "rgba(231,97,97,.4)"; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 4 * d]); ctx.fillRect((l.x - h) * z, (l.y - 16 - h) * z, 2 * h * z, 2 * h * z); ctx.strokeRect((l.x - h) * z, (l.y - 16 - h) * z, 2 * h * z, 2 * h * z); ctx.setLineDash([]); }
    if (l.sight) { /* its cone of sight, the game guard's shape, the way it faces */
      const k = (l.sightRange || 5) * 64.4 / 322, dir = l.flip ? -1 : 1, on = sel === l.id;
      ctx.save(); ctx.translate(l.x * z, (l.y - 19) * z); ctx.scale(dir * k * z, k * z); ctx.beginPath();
      SIGHT_CONE.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
      ctx.fillStyle = on ? "rgba(255,236,140,.30)" : "rgba(255,236,140,.16)"; ctx.fill(); ctx.restore();
      ctx.save(); ctx.translate(l.x * z, (l.y - 19) * z); ctx.beginPath(); SIGHT_CONE.forEach(([x, y], i) => { const px = x * dir * k * z, py = y * k * z; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.closePath();
      ctx.strokeStyle = on ? "rgba(214,170,40,.95)" : "rgba(214,170,40,.5)"; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 4 * d]); ctx.stroke(); ctx.restore();
    }
    if ((l.beh === "chase") && (sel === l.id)) { ctx.strokeStyle = "rgba(231,97,97,.7)"; ctx.fillStyle = "rgba(231,97,97,.08)"; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 5 * d]); ctx.beginPath(); ctx.arc(l.x * z, (l.y - 10) * z, (l.range || 3) * CELL * z, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]); }
  }
  for (const l of P.layers) {
    const role = roleOf(l), q = R.spriteRect(l, A); if (!q) continue;
    if (sel === l.id) { ctx.strokeStyle = "#f7df6a"; ctx.lineWidth = 3 * d; ctx.strokeRect(q.x * z - 2 * d, q.y * z - 2 * d, q.w * z + 4 * d, q.h * z + 4 * d); }
    if (role === "scenery" && showLabels) { const hk = l.hook == null ? window.TBPack.defaultHook(A.get(l.asset)) : +l.hook || 0;
      if (hk) { const t = tr(hk === 2 ? "THREAD" : "GRAPPLE"); ctx.font = `800 ${10 * d}px Nunito`; const tw = ctx.measureText(t).width + 12 * d, bx = l.x * z - tw / 2, by = Math.max(2 * d, q.y * z - 18 * d); ctx.fillStyle = "#f0a830"; ctx.beginPath(); ctx.roundRect(bx, by, tw, 15 * d, 8 * d); ctx.fill(); ctx.fillStyle = "#3a2600"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(t, l.x * z, by + 8 * d); } }
    if (sel === l.id && role === "door") { const [dx, dy] = spawnOf(l), x = (l.x + dx) * z, y = (l.y + dy) * z; /* the OUT marker: where players arrive */
      ctx.strokeStyle = "rgba(99,201,201,.9)"; ctx.lineWidth = 2 * d; ctx.setLineDash([4 * d, 4 * d]); ctx.beginPath(); ctx.moveTo(l.x * z, (l.y - 20) * z); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = "rgba(99,201,201,.25)"; ctx.beginPath(); ctx.ellipse(x, y, 20 * z, 8 * z, 0, 0, 7); ctx.fill();
      ctx.fillStyle = "#2b8f8f"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5 * d; ctx.beginPath(); ctx.arc(x, y - 14 * d, 13 * d, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.font = `800 ${9 * d}px Nunito`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(tr("OUT"), x, y - 14 * d + 0.5 * d); }
    if (sel === l.id && (role === "item" || role === "powerup" || role === "goal")) { const h = l.hit || 1; ctx.strokeStyle = "rgba(240,168,48,.95)"; ctx.fillStyle = "rgba(240,168,48,.12)"; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 4 * d]); ctx.beginPath();
      if (role === "goal") { const a = A.get(l.asset), sc = l.scale || 1, bw = a ? a.w * sc * 0.8 : 60, bh = a ? a.h * sc * 0.6 : 60, hx = (bw / 2 + 20) * h, cy = l.y + (34 - bh - 10) / 2, hy = (bh + 44) / 2 * h; ctx.rect((l.x - hx) * z, (cy - hy) * z, hx * 2 * z, hy * 2 * z); }
      else ctx.arc(l.x * z, (l.y - 10) * z, 42 * h * z, 0, 7);
      ctx.fill(); ctx.stroke(); ctx.setLineDash([]); }
    if (role === "player" && sel === l.id && (abilitiesOf().includes("repel") || P.layers.some((o) => roleOf(o) === "powerup" && o.give === "repel"))) { ctx.strokeStyle = "rgba(70,151,172,.9)"; ctx.fillStyle = "rgba(70,151,172,.08)"; ctx.lineWidth = 2 * d; ctx.setLineDash([3 * d, 5 * d]); ctx.beginPath(); ctx.arc(l.x * z, l.y * z, CELL * 1.6 * repelReachOf() * z, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]); }
    if (role === "player" && sel === l.id && abilitiesOf().includes("grapple")) { const rr = (abilitiesOf().includes("longer") ? 400 : 200) * z; ctx.strokeStyle = "rgba(240,168,48,.85)"; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 5 * d]); ctx.beginPath(); ctx.arc(l.x * z, (l.y - 26) * z, rr, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
    if (role === "scenery" || !showLabels) continue;
    const txt = tr(ROLE[role].badge) + (role === "friend" && l.say ? " …" : "") + (role === "friend" && (l.then || l.show || l.hide || l.fin === true || l.msg != null) ? " ✦" : "") + (role === "door" ? (l.to && sceneNameOf(l.to) ? " → " + sceneNameOf(l.to) : " → ?") : ""), f = `800 ${11 * d}px Nunito`; ctx.font = f;
    const tw = ctx.measureText(txt).width + 14 * d, bx = l.x * z - tw / 2, by = Math.max(2 * d, q.y * z - 20 * d);
    ctx.fillStyle = ROLE[role].col; ctx.beginPath(); ctx.roundRect(bx, by, tw, 17 * d, 9 * d); ctx.fill(); ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.5 * d; ctx.stroke();
    ctx.fillStyle = role === "item" ? "#fff" : "#161c2e"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(txt, l.x * z, by + 9 * d);
  }
  // pieces a goal brings in or takes away: a dashed outline and a tag, and lines from the selected goal to them
  const selG = P.layers.find((g) => g.id === sel && (roleOf(g) === "goal" || roleOf(g) === "friend"));
  for (const l of P.layers) {
    const sh = goalsFor(l, "show").length, hd = goalsFor(l, "hide").length; if (!sh && !hd) continue; const q = R.spriteRect(l, A); if (!q) continue;
    const linked = selG && ((selG.show || []).includes(l.id) || (selG.hide || []).includes(l.id));
    if (selG && linked) { ctx.strokeStyle = "rgba(214,170,40,.9)"; ctx.lineWidth = 2 * d; ctx.setLineDash([5 * d, 5 * d]); ctx.beginPath(); ctx.moveTo(selG.x * z, (selG.y - 20) * z); ctx.lineTo(l.x * z, (l.y - 20) * z); ctx.stroke(); }
    if (!showLabels && !linked) continue;
    ctx.strokeStyle = sh ? "rgba(214,170,40,.95)" : "rgba(146,65,89,.9)"; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 4 * d]); ctx.strokeRect(q.x * z - 4 * d, q.y * z - 4 * d, q.w * z + 8 * d, q.h * z + 8 * d); ctx.setLineDash([]);
    const txt = tr(sh ? "✦ appears" : "✕ disappears"), f = `800 ${10 * d}px Nunito`; ctx.font = f; const tw = ctx.measureText(txt).width + 12 * d, bx = l.x * z - tw / 2, by = (q.y + q.h) * z + 4 * d;
    ctx.fillStyle = sh ? "#fff6c2" : "#f6dbe3"; ctx.beginPath(); ctx.roundRect(bx, by, tw, 15 * d, 8 * d); ctx.fill(); ctx.fillStyle = sh ? "#6b5a10" : "#bb455c"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(txt, l.x * z, by + 8 * d);
  }
  ctx.setLineDash([]);
  // edges that lead to other scenes
  if (P.exits && P.scenes && showLabels) for (const [e, x, y] of [["n", P.worldW / 2, 14], ["e", P.worldW - 14, P.worldH / 2], ["s", P.worldW / 2, P.worldH - 14], ["w", 14, P.worldH / 2]]) {
    const to = P.exits[e] && sceneNameOf(P.exits[e]); if (!to) continue;
    const arrow = { n: "↑ ", e: "", s: "↓ ", w: "← " }[e] + to + (e === "e" ? " →" : ""); ctx.font = `800 ${12 * d}px Nunito`; const tw = ctx.measureText(arrow).width + 18 * d;
    let bx = x * z - tw / 2, by = y * z - 10 * d; if (e === "e") bx = P.worldW * z - tw - 4 * d; if (e === "w") bx = 4 * d;
    ctx.fillStyle = "#35a097"; ctx.beginPath(); ctx.roundRect(bx, by, tw, 20 * d, 10 * d); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * d; ctx.stroke();
    ctx.fillStyle = "#161c2e"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(arrow, bx + tw / 2, by + 10.5 * d);
  }
  // lights: a small sun to grab (only while labels are on, or when it is the one selected), and its reach when selected
  for (const l of P.lights || []) {
    const on = sel === l.id; if (!showLabels && !on) continue; const k = R.LIGHT_KINDS[l.kind] || R.LIGHT_KINDS.lantern, c = (l.colour || k.c).join(","), x = l.x * z, y = l.y * z;
    if (on) { const rr = 128 * (l.size == null ? k.size : l.size) * z; ctx.strokeStyle = `rgba(${c},.9)`; ctx.lineWidth = 2 * d; ctx.setLineDash([6 * d, 5 * d]); ctx.beginPath(); ctx.arc(x, y, rr, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
    ctx.fillStyle = `rgb(${c})`; ctx.strokeStyle = on ? "#f7df6a" : "#fff"; ctx.lineWidth = (on ? 3 : 2) * d; ctx.beginPath(); ctx.arc(x, y, 10 * d, 0, 7); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "rgba(22,28,46,.55)"; ctx.lineWidth = 1.5 * d; for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * 13 * d, y + Math.sin(an) * 13 * d); ctx.lineTo(x + Math.cos(an) * 17 * d, y + Math.sin(an) * 17 * d); ctx.stroke(); }
  }
  // the Collision layer: shown while painting it, or with "Show where you can't walk" ticked
  if (showColl || (tool === "paint" && paintKind.startsWith("c_"))) {
    const T = P._T, cols = Math.ceil(P.worldW / CELL), rows = Math.ceil(P.worldH / CELL), s = CELL * z;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const k = window.TBPack.cellKind(T, x, y), b = T.get("block", x, y), px = x * s, py = y * s;
      if (b === 1) { ctx.fillStyle = "rgba(214,60,80,.42)"; ctx.fillRect(px, py, s, s); ctx.strokeStyle = "rgba(146,30,50,.85)"; ctx.lineWidth = 2 * d; ctx.beginPath(); ctx.moveTo(px + 8 * d, py + 8 * d); ctx.lineTo(px + s - 8 * d, py + s - 8 * d); ctx.moveTo(px + s - 8 * d, py + 8 * d); ctx.lineTo(px + 8 * d, py + s - 8 * d); ctx.stroke(); ctx.strokeRect(px + 1 * d, py + 1 * d, s - 2 * d, s - 2 * d); }
      else if (b === 2) { ctx.fillStyle = "rgba(67,181,102,.32)"; ctx.fillRect(px, py, s, s); ctx.strokeStyle = "rgba(30,120,60,.85)"; ctx.lineWidth = 2 * d; ctx.setLineDash([5 * d, 4 * d]); ctx.strokeRect(px + 2 * d, py + 2 * d, s - 4 * d, s - 4 * d); ctx.setLineDash([]); }
      else if (k !== "." && (k !== "v" || !P.voidUnweave)) { ctx.fillStyle = "rgba(214,60,80,.2)"; ctx.fillRect(px, py, s, s); }
    }
  }
  if (brushAt && tool === "paint") { const n = brush, h = Math.floor((n - 1) / 2); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2 * d; ctx.strokeRect((brushAt[0] - h) * CELL * z, (brushAt[1] - h) * CELL * z, n * CELL * z, n * CELL * z); }
  ctx.restore();
  const counts = {}; for (const l of P.layers) counts[roleOf(l)] = (counts[roleOf(l)] || 0) + 1;
  $("hud").textContent = `${counts.player ? "Player ✓" : "No player yet"} · ${counts.enemy || 0} enem${counts.enemy === 1 ? "y" : "ies"} · ${counts.friend || 0} friend${counts.friend === 1 ? "" : "s"} · ${counts.item || 0} to collect · ${counts.goal ? "Goal ✓" : "No goal yet"}`;
}
let lastFrame = 0;
(function loop(ts) { if (motionReady && !game && ts - lastFrame > 1000 / 20) need = true; if (need && !game) { lastFrame = ts || 0; draw(); } requestAnimationFrame(loop); })(0);
new ResizeObserver(() => fit()).observe($("stage"));

// ---------- picking and moving ----------
function hitLayer(wx, wy) {
  for (const l of R.ordered(P, A).slice().reverse()) {
    const q = R.spriteRect(l, A); if (!q || wx < q.x || wy < q.y || wx > q.x + q.w || wy > q.y + q.h) continue;
    const a = A.get(l.asset), sc = (l.scale || 1) * (a.k || 1), lx = l.flip ? (q.x + q.w - wx) / sc : (wx - q.x) / sc, ly = (wy - q.y) / sc;
    if (A.hit(a, lx, ly)) return l;
  }
  return null;
}
const selected = () => (sel ? P.layers.find((l) => l.id === sel) || null : null);
function select(id) { sel = id; if (routeMode) setRouteMode(false); if (!id) drawer("r", false); refresh(); }
let drag = null, brushAt = null, painted = false;
// A patrol stop under the pointer (the selected enemy's first), within the drawn circle and a little more.
function hitStop(wx, wy) {
  const r = 15 / view.z, en = P.layers.filter((l) => { const ro = roleOf(l); return (ro === "enemy" || ro === "friend") && ((l.beh === "patrol" && l.path && l.path.length) || (ro === "friend" && l.then === "walk" && l.walk && l.walk.length)); }).sort((a, b) => (b.id === sel) - (a.id === sel));
  for (const l of en) for (const k of ["walk", "path"]) { const p = l[k]; if (!p || (k === "path" && l.beh !== "patrol") || (k === "walk" && l.then !== "walk")) continue; for (let i = p.length - 1; i >= 0; i--) if (Math.hypot(p[i][0] - wx, p[i][1] - wy) <= r) return { l, i, k }; }
  return null;
}
cv.addEventListener("pointerdown", (e) => {
  if (!P || game) return; cv.setPointerCapture(e.pointerId);
  const r = cv.getBoundingClientRect(), [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
  const st = tool !== "paint" && hitStop(wx, wy); /* route stops can be picked up and moved */
  if (st) { if (sel !== st.l.id) { sel = st.l.id; if (narrowR()) drawer("r", true); } drag = { mode: "stop", l: st.l, i: st.i, k: st.k, moved: false }; refresh(); return; }
  if (routeMode) { const l = selected(); if (l && wx >= 0 && wy >= 0 && wx <= P.worldW && wy <= P.worldH) { snap(); l[routeKey] = l[routeKey] || []; l[routeKey].push([Math.round(wx), Math.round(wy)]); syncRoute(); refresh(); } return; }
  if (tool === "paint") { snap(); painted = false; drag = { mode: "paint", erase: e.button === 2 }; paintAt(wx, wy, drag.erase); return; }
  const so = hitSpawn(wx, wy);
  if (so) { const [dx, dy] = spawnOf(so); drag = { mode: "spawn", l: so, ox: so.x + dx - wx, oy: so.y + dy - wy, moved: false }; return; }
  const lt = hitLight(wx, wy);
  if (lt) { if (sel !== lt.id && narrowR()) drawer("r", true); sel = lt.id; drag = { mode: "light", wx, wy, l: lt, x: lt.x, y: lt.y, moved: false }; refresh(); return; }
  const hit = hitLayer(wx, wy);
  if (hit) { if (sel !== hit.id && narrowR()) drawer("r", true); sel = hit.id; drag = { mode: "move", wx, wy, l: hit, x: hit.x, y: hit.y, path: hit.path ? hit.path.map((p) => p.slice()) : null, moved: false }; }
  else { sel = null; drag = null; }
  refresh();
});
cv.addEventListener("pointermove", (e) => {
  if (!P || game) return; const r = cv.getBoundingClientRect(), [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
  if (tool === "paint") { const b = [Math.floor(wx / CELL), Math.floor(wy / CELL)]; if (!brushAt || b[0] !== brushAt[0] || b[1] !== brushAt[1]) { brushAt = b; redraw(); } }
  else if (!drag) cv.style.cursor = hitStop(wx, wy) || hitLight(wx, wy) || hitSpawn(wx, wy) ? "grab" : routeMode ? "crosshair" : hitLayer(wx, wy) ? "grab" : "default";
  if (!drag) return;
  if (drag.mode === "paint") paintAt(wx, wy, drag.erase);
  else if (drag.mode === "stop") {
    if (!drag.moved) { drag.moved = true; snap(); } cv.style.cursor = "grabbing";
    drag.l[drag.k][drag.i] = [Math.round(Math.max(0, Math.min(P.worldW, wx))), Math.round(Math.max(0, Math.min(P.worldH, wy)))]; redraw();
  }
  else if (drag.mode === "spawn") {
    if (!drag.moved) { drag.moved = true; snap(); } cv.style.cursor = "grabbing";
    const x = Math.max(0, Math.min(P.worldW, wx + drag.ox)), y = Math.max(0, Math.min(P.worldH, wy + drag.oy)); drag.l.spawn = [Math.round(x - drag.l.x), Math.round(y - drag.l.y)]; redraw();
  }
  else if (drag.mode === "light") {
    const dx = wx - drag.wx, dy = wy - drag.wy; if (!drag.moved && Math.hypot(dx, dy) * view.z < 3) return;
    if (!drag.moved) { drag.moved = true; snap(); } cv.style.cursor = "grabbing";
    drag.l.x = Math.round(Math.max(0, Math.min(P.worldW, drag.x + dx))); drag.l.y = Math.round(Math.max(0, Math.min(P.worldH, drag.y + dy))); redraw();
  }
  else if (drag.mode === "move") {
    const dx = wx - drag.wx, dy = wy - drag.wy; if (!drag.moved && Math.hypot(dx, dy) * view.z < 4) return;
    if (!drag.moved) { drag.moved = true; snap(); } cv.style.cursor = "grabbing";
    const l = drag.l; l.x = Math.round(Math.max(0, Math.min(P.worldW, drag.x + dx))); l.y = Math.round(Math.max(8, Math.min(P.worldH + 20, drag.y + dy)));
    if (drag.path) l.path = drag.path.map(([x, y]) => [x + (l.x - drag.x), y + (l.y - drag.y)]); /* a patrol route travels with its enemy */
    redraw();
  }
});
cv.addEventListener("pointerup", () => { if (drag && drag.mode === "paint" && !painted) undoStack.pop(); if (drag) refresh(); drag = null; });
cv.addEventListener("pointerleave", () => { brushAt = null; redraw(); });
cv.addEventListener("contextmenu", (e) => e.preventDefault());
cv.addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
cv.addEventListener("drop", async (e) => { e.preventDefault();
  if (e.dataTransfer.files && e.dataTransfer.files.length && !e.dataTransfer.getData("text/x-asset")) { /* a picture from the computer: into My Stuff, and placed where it was dropped */
    const r0 = cv.getBoundingClientRect(), [px, py] = toWorld(e.clientX - r0.left, e.clientY - r0.top), files = e.dataTransfer.files, ids = (await uploadArt(files, true)) || [];
    ids.forEach((nid, i) => addAsset(nid, addRole === "player" && i ? "scenery" : addRole, px + i * 48, py)); return; }
  const id = e.dataTransfer.getData("text/x-asset"); if (!id) return; const r = cv.getBoundingClientRect(), [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top);
  const kp = e.dataTransfer.getData("text/x-kit"); if (kp) { try { const p = JSON.parse(kp); addKitPiece(p, wx, wy); return; } catch (err) { } }
  addAsset(id, addRole, wx, wy); });

function setTool(t) { const was = tool; tool = t; $("toolMove").classList.toggle("primary", t === "move"); cv.style.cursor = t === "paint" ? "crosshair" : "default"; if (t === "paint" && routeMode) setRouteMode(false); syncTilePanel(); if (was === "paint" && t !== "paint") renderInspector(); redraw(); }
// While painting tiles, the right panel holds the tile settings (brush size, collision, the Void, the mood), as it holds
// a piece's settings while one is selected; the Tiles tab on the left keeps only the tiles to pick from.
function syncTilePanel() {
  const on = tool === "paint" && !!P; $("tileInsp").hidden = !on; $("insp").hidden = on;
  if (!on) return;
  const b = document.querySelector("#terr button.on, #coll button.on"), sw = b && b.querySelector("i");
  $("tiSw").style.background = sw ? sw.style.background : "#ddd"; $("tiSw").style.backgroundSize = "cover";
  $("tiName").textContent = b ? b.textContent.trim() : tr("Tiles"); $("rTitle").textContent = tr("Tiles"); $("rOpen").textContent = tr("Settings");
}
$("toolFlip").onclick = () => flipSel();
$("toolMove").onclick = () => setTool("move");
// the labels over pieces (YOU, FRIEND, GOAL…) and edges can be hidden while editing; players never see them anyway
let showLabels = true; try { showLabels = localStorage.getItem("tb_labels") !== "0"; } catch (e) { }
function setLabels(on) { showLabels = on; try { localStorage.setItem("tb_labels", on ? "1" : "0"); } catch (e) { } $("toolLabels").classList.toggle("primary", on); $("toolLabels").setAttribute("aria-pressed", on); redraw(); }
$("toolLabels").onclick = () => setLabels(!showLabels); setLabels(showLabels);

// ---------- painting the ground ----------
const TERR = [["meadow", "Light grass", "#9bd36a"], ["land", "Grass", "#7bbf4e"], ["sand", "Sand path", "#e9cf8f"], ["dirt", "Dirt path", "#b98a5a"], ["water", "Water", "#3fb6b0"], ["bridge", "Bridge", "#a2683a"],
  ["cliff", "Raised ground", "#8c8f99"], ["rock", "Cliffs", "#6fa6a8"], ["fence", "Fence", "#d9c2a0"], ["wood", "Loom floor", "url(loom_floor.png) 0 0/66px 22px #8a6656"], ["woodwall", "Loom wall", "url(loom_walls.png) 0 0/44px 22px #c89b6a"], ["void", "The Void", "#161c2e"], ["erase", "Eraser", "#ffffff"]];
for (const [k, n, c] of TERR) { const b = document.createElement("button"); b.innerHTML = `<i style="background:${c};image-rendering:pixelated"></i>${n}`; b.dataset.k = k; if (k === paintKind) b.className = "on"; b.onclick = () => { paintKind = k; for (const x of document.querySelectorAll("#terr button, #coll button")) x.classList.toggle("on", x === b); setTool("paint"); redraw(); }; $("terr").appendChild(b); }
// the Collision layer: walls nobody sees, and tiles anyone can walk on, painted over whatever ground is there
const COLL = [["c_block", "Wall", "repeating-linear-gradient(45deg,#e54b4b 0 4px,#f3c3ca 4px 8px)"], ["c_open", "Walkable", "repeating-linear-gradient(45deg,#63a95a 0 4px,#cdeed6 4px 8px)"], ["c_clear", "No collision", "#ffffff"]];
for (const [k, n, c] of COLL) { const b = document.createElement("button"); b.innerHTML = `<i style="background:${c}"></i>${n}`; b.dataset.k = k; b.id = "coll_" + k; b.onclick = () => { paintKind = k; for (const x of document.querySelectorAll("#terr button, #coll button")) x.classList.toggle("on", x === b); setTool("paint"); redraw(); }; $("coll").appendChild(b); }
let showColl = false; try { showColl = localStorage.getItem("tb_coll") === "1"; } catch (e) { }
$("showColl").checked = showColl; $("showColl").onchange = (e) => { showColl = e.target.checked; try { localStorage.setItem("tb_coll", showColl ? "1" : "0"); } catch (err) { } redraw(); };
function syncVoid() { if (P) [...$("voidMode").children].forEach((x) => x.classList.toggle("on", (x.dataset.v === "1") === !!P.voidUnweave)); }
for (const b of $("voidMode").children) b.onclick = () => { if ((b.dataset.v === "1") === !!P.voidUnweave) return; snap(); if (b.dataset.v === "1") P.voidUnweave = true; else delete P.voidUnweave; syncVoid(); redraw(); };
for (const b of $("brush").children) b.onclick = () => { brush = +b.dataset.v; [...$("brush").children].forEach((x) => x.classList.toggle("on", x === b)); };
function paintAt(wx, wy, erase) {
  const cx = Math.floor(wx / CELL), cy = Math.floor(wy / CELL), n = brush, h = Math.floor((n - 1) / 2), T = P._T;
  const SURFACE = { water: { water: 1 }, land: {}, meadow: { meadow: 1 }, cliff: { cliff: 1 }, rock: { cliff: 2 }, sand: { path: 1 }, dirt: { path: 2 }, void: { void: 1 }, wood: { wood: 1 }, woodwall: { wood: 2 } };
  const ON_TOP = { bridge: { bridge: 1, fence: 0 }, /* a bridge keeps the water or Void under it */ fence: { fence: 1, bridge: 0, void: 0 } };
  /* the Collision layer has brushes of its own and never changes the ground; right-click with one clears collision */
  if (paintKind.startsWith("c_")) {
    const v = erase || paintKind === "c_clear" ? 0 : paintKind === "c_block" ? 1 : 2; let ch = false;
    for (let y = cy - h; y < cy - h + n; y++) for (let x = cx - h; x < cx - h + n; x++) if (T.idx(x, y) >= 0 && T.get("block", x, y) !== v) { T.set("block", x, y, v); ch = true; }
    if (ch) { painted = true; redraw(); } return;
  }
  const kind = erase || paintKind === "erase" ? "land" : paintKind; let ch = false;
  for (let y = cy - h; y < cy - h + n; y++) for (let x = cx - h; x < cx - h + n; x++) {
    if (T.idx(x, y) < 0) continue; const want = SURFACE[kind], top = ON_TOP[kind];
    /* bridges go over water or the Void, and onto the first land tile beside it (up, down, left or right), so they can reach the bank */
    const gap = (gx, gy) => T.idx(gx, gy) >= 0 && (T.get("water", gx, gy) || T.get("void", gx, gy));
    if (kind === "bridge" && !gap(x, y) && (T.get("cliff", x, y) || ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => gap(x + dx, y + dy)))) continue;
    for (const k in T.L) { if (k === "block" && kind !== "land") continue; /* ground paint leaves collision alone; the Eraser clears it */
      const v = top ? (k in top ? top[k] : T.get(k, x, y)) : (want[k] || 0); if (T.get(k, x, y) !== v) { T.set(k, x, y, v); ch = true; } }
  }
  if (ch) { P._tc = null; painted = true; redraw(); }
}

// ---------- adding pieces ----------
// New pieces land somewhere clear near the middle, so they don't pile up on top of each other.
function dropPoint() {
  let best = null, bestD = -1;
  for (let i = 0; i < 60; i++) {
    const x = P.worldW * (0.25 + Math.random() * 0.5), y = P.worldH * (0.3 + Math.random() * 0.45);
    let d = Infinity; for (const l of P.layers) d = Math.min(d, Math.hypot(l.x - x, (l.y - y) * 1.4));
    const score = Math.min(d, 220) - Math.hypot(x - P.worldW / 2, y - P.worldH / 2) * 0.07; if (score > bestD) { bestD = score; best = [x, y]; }
  }
  return best;
}
function addAsset(id, role, x, y) {
  const a = A.get(id); if (!a) return; snap(); role = role || "scenery";
  if (role === "player") { const p = P.layers.find((l) => roleOf(l) === "player"); if (p) { p.asset = id; sel = p.id; if (narrowL()) drawer("l", false); refresh(); toast("Your player has a new look."); return; } }
  if (x == null) [x, y] = dropPoint();
  const l = { id: uidOf(), type: "sprite", asset: id, x: Math.round(x), y: Math.round(y + a.ay * (a.k || 1) * 0.4), flip: false, scale: 1, opacity: 1, role };
  if (role === "enemy") { l.beh = "guard"; l.speed = "normal"; l.range = 3; l.reach = 1; } /* placed standing guard: a route is a choice in the inspector */
  if (role === "friend") { l.say = ""; l.beh = "stand"; }
  if (role === "powerup") l.give = "grapple";
  if (role === "player") l.speed = "normal";
  P.layers.push(l); sel = l.id; if (narrowL()) drawer("l", false); if (narrowR()) drawer("r", true); refresh();
  if (role === "friend") setTimeout(() => { const t = $("iSay"); if (t) t.focus(); }, 60);
  if (role === "enemy") toast("Drag your enemy into place. On the right, choose how it moves: stand guard, wander, patrol a route or chase.", 4200);
}
function setRole(l, role) {
  snap(); if (role === "player") for (const o of P.layers) if (o !== l && roleOf(o) === "player") { o.role = "scenery"; toast("Only one player: the old one is scenery now."); }
  l.role = role; if (role === "enemy" && !l.beh) { l.beh = "guard"; l.speed = "normal"; l.range = 3; } if (role === "friend" && l.say == null) { l.say = ""; l.beh = "stand"; } if (role === "powerup" && !l.give) l.give = "grapple"; refresh();
}
// ---------- lights: campfires, torches, lanterns, candles, magic, moonlight and fireflies ----------
// A scene's lights are P.lights (each scene has its own). They are picked and dragged by the round handle in the middle.
const selLight = () => (sel && P.lights ? P.lights.find((l) => l.id === sel) || null : null);
function addLight(kind) {
  snap(); P.lights = P.lights || []; const [x, y] = dropPoint(); const l = { id: "lt" + uidOf(), kind, x: Math.round(x), y: Math.round(y) };
  P.lights.push(l); sel = l.id; if (narrowL()) drawer("l", false); if (narrowR()) drawer("r", true); refresh();
  const T = G.TIMES[P.time] || {}; if (!(T.lights > 0)) toast("Lights glow brightest at dusk and night. Try Time: Night in the Tiles tab, or the button in the light's settings.", 5200);
}
function hitLight(wx, wy) { const r = 16 / view.z; for (const l of (P.lights || []).slice().reverse()) if (Math.hypot(l.x - wx, l.y - wy) <= r) return l; return null; }
function removeSel() { const lt = selLight(); if (lt) { snap(); P.lights = P.lights.filter((x) => x !== lt); sel = null; refresh(); return; }
  const l = selected(); if (!l) return; snap(); P.layers = P.layers.filter((x) => x !== l); sel = null; setRouteMode(false); refresh(); }
function copySel() { const lt = selLight(); if (lt) { snap(); const c = { ...JSON.parse(JSON.stringify(lt)), id: "lt" + uidOf(), x: lt.x + 40, y: lt.y + 20 }; P.lights.push(c); sel = c.id; refresh(); return; }
  const l = selected(); if (!l) return; if (roleOf(l) === "player") { toast("There's only one player."); return; } snap(); const c = { ...JSON.parse(JSON.stringify(l)), id: uidOf(), x: l.x + 40, y: l.y + 20 }; if (c.path) c.path = c.path.map(([x, y]) => [x + 40, y + 20]); P.layers.push(c); sel = c.id; refresh(); }
function flipSel() { const l = selected(); if (!l) return; snap(); l.flip = !l.flip; refresh(); }

// ---------- patrol routes ----------
function setRouteMode(on, key) { routeMode = on; if (key) routeKey = key; else if (!on) routeKey = "path"; $("routebar").classList.toggle("on", on); if (on) setTool("move"); syncRoute(); redraw(); renderInspector(); }
function syncRoute() { const l = selected(), n = l && l[routeKey] ? l[routeKey].length : 0; $("routebar").classList.toggle("walk", routeKey === "walk");
  $("routeText").textContent = routeKey === "walk" ? (n === 1 ? tr("1 stop: where they end up. Click to add more, then Done.") : n ? tr("{n} stops. The last is where they end up. Click to add more, then Done.", { n }) : tr("Click the map where they should walk to")) : n ? `${n} stop${n === 1 ? "" : "s"}. Click to add more, then Done.` : "Click the map to add stops on the patrol"; }
$("routeDone").onclick = () => setRouteMode(false);
$("routeUndo").onclick = () => { const l = selected(), p = l && l[routeKey]; if (p && p.length) { snap(); p.pop(); syncRoute(); refresh(); } };

// ---------- the library ----------
function thumb(a, size = 64) {
  const c = document.createElement("canvas"); c.width = size; c.height = size; if (!a) return c;
  const x = c.getContext("2d"), s = Math.min(size / a.w, size / a.h, 4); x.imageSmoothingEnabled = s < 1;
  try { x.drawImage(a.img, a.x, a.y, a.w, a.h, (size - a.w * s) / 2, (size - a.h * s) / 2, a.w * s, a.h * s); } catch (e) { } return c;
}
function libraryTree() { if (!libTree) libTree = window.TBLibrary.build(A); return libTree; }
const SMALL = new Set(["and", "or", "of", "the", "a", "an", "in", "on", "with", "for", "to", "by", "at"]);
const titleCase = (s) => String(s).split(" ").map((w, i) => (i && SMALL.has(w.toLowerCase())) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const pretty = (it) => String(it.display || it.name || "").replace(/_/g, " ");
function assetTile(it, role) {
  const d = document.createElement("div"); d.className = "asset"; d.draggable = true; d.title = pretty(it) + " (click to add, or drag onto your world)";
  d.append(thumb(it, 64)); const sp = document.createElement("span"); sp.textContent = pretty(it); d.append(sp);
  d.ondragstart = (e) => { e.dataTransfer.setData("text/x-asset", it.id); e.dataTransfer.effectAllowed = "copy"; };
  d.onclick = () => addAsset(it.id, role); return d;
}
const spread = (items, n) => items.length <= n ? items : Array.from({ length: n }, (_, i) => items[Math.floor((i * items.length) / n)]);
function folderTile(name, items, onclick) {
  const d = document.createElement("div"); d.className = "folder"; d.title = name;
  const pv = document.createElement("div"); pv.className = "fprev"; for (const it of spread(items, 4)) pv.append(thumb(it, 30)); d.append(pv);
  const sp = document.createElement("span"), b = document.createElement("b"); b.textContent = titleCase(name); const s = document.createElement("small"); s.textContent = items.length + (items.length === 1 ? " piece" : " pieces"); sp.append(b, s); d.append(sp); d.onclick = onclick; return d;
}
// ---------- kits: pieces that work together, each going in with its own role and settings ----------
// The Grappling Hook kit: Threadbare's Power-up Thread (gives the hook), a Needle (the thread goes through it) and a Pin
// (the player is pulled to it). It sits at the top of the Assets tab for every role.
const KITS = [{ name: "Repel kit", note: "The Power-up Button gives the player Repel, as in Threadbare: press Space to blow enemies away. How far the repel reaches is set for the whole game, in the Player settings or on the power-up.",
  pieces: [{ k: "v_45bcf8ae2f", role: "powerup", set: { give: "repel" }, label: "Power-up Button", what: "Gives Repel" }] }, { name: "Grappling Hook kit", note: "Everything for the grappling hook. The Power-up Thread gives it to the player, Pins pull the player across water and the Void, and Needles let the thread through so it can turn corners.",
  pieces: [{ k: "v_d2f421b72e", role: "powerup", set: { give: "grapple" }, label: "Power-up Thread", what: "Gives the grappling hook" }, { k: "v_c3388776f8", role: "scenery", set: { hook: 1 }, label: "Pin", what: "Pulls the player to it" }, { k: "needle", role: "scenery", set: { hook: 2 }, label: "Needle", what: "The thread goes through it" }] }].filter((k) => !k.dev || (window.TB_CONFIG && window.TB_CONFIG.dev)); /* a kit marked dev: true is a prototype, shown only in Dev mode */
const kitItems = (kit) => kit.pieces.map((p) => A.get("game:" + p.k)).filter(Boolean);
function addKitPiece(p, x, y) { const id = "game:" + p.k; if (!A.get(id)) return; addAsset(id, p.role, x, y); const l = selected(); if (l && l.asset === id) { Object.assign(l, JSON.parse(JSON.stringify(p.set || {}))); refresh(); } }
function kitTile(p) {
  const it = A.get("game:" + p.k); if (!it) return null; const d = assetTile(it, p.role); d.classList.add("kitpiece");
  d.querySelector("span").innerHTML = `${esc(tr(p.label))}<small style="--c:${ROLE[p.role].col}">${esc(tr(p.what))}</small>`; d.title = tr(p.what) + " " + tr("(click to add, or drag onto your world)");
  d.onclick = () => addKitPiece(p); d.ondragstart = (e) => { e.dataTransfer.setData("text/x-asset", it.id); e.dataTransfer.setData("text/x-kit", JSON.stringify(p)); e.dataTransfer.effectAllowed = "copy"; };
  return d;
}
// Opens a kit in the Assets tab (the player's settings send people here when they tick the grappling hook).
function openKit(name) { if (addRole !== "powerup") { addRole = "powerup"; renderRoles(); } showTab("add"); if (narrowL()) drawer("l", true); libQ = ""; if ($("q")) $("q").value = ""; libPath = ["kit:" + name]; renderLibrary(); const g = $("libgrid"); if (g) { g.classList.remove("flash"); void g.offsetWidth; g.classList.add("flash"); } }
function renderRoles() {
  const box = $("roles"); box.innerHTML = "";
  for (const k of ROLE_ORDER) { const b = document.createElement("button"); b.className = "role" + (k === addRole ? " on" : ""); b.dataset.v = k; b.innerHTML = `<i style="background:${ROLE[k].col};color:${inkOn(ROLE[k].col)}">${k === "item" ? "★" : k === "door" ? "◎" : k === "powerup" ? "✦" : tr(ROLE[k].name)[0]}</i>${ROLE[k].name}`; b.onclick = () => { addRole = k; libPath = []; renderRoles(); renderLibrary(); }; box.appendChild(b); }
  $("pickhead").innerHTML = `${esc(ROLE[addRole].ask)}<small>${esc(ROLE[addRole].hint)}</small>`;
}
function renderLibrary() {
  if (!A) return; const tree = libraryTree(), allowed = ROLE_FOLDERS[addRole], g = $("libgrid"), crumbs = $("cats"); g.innerHTML = ""; crumbs.innerHTML = "";
  const tops = Object.keys(tree).filter((f) => f !== MY && !HIDE_FOLDERS.includes(f) && (!allowed || allowed.includes(f)));
  const q = libQ.trim().toLowerCase();
  const crumb = (label, path) => { const b = document.createElement("button"); b.textContent = titleCase(label); b.className = path.length === libPath.length ? "on" : ""; b.onclick = () => { libPath = path; renderLibrary(); }; crumbs.appendChild(b); };
  if (q) { /* search looks through all the art, whatever role is picked */
    crumb("Search results", libPath);
    const all = Object.entries(tree).filter(([f]) => !HIDE_FOLDERS.includes(f)).flatMap(([, f]) => Object.values(f).flat());
    const hits = all.filter((i) => (pretty(i) + " " + i.folder.join(" ")).toLowerCase().includes(q)).slice(0, 300);
    for (const it of hits) g.appendChild(assetTile(it, addRole));
    if (!hits.length) g.innerHTML = '<div class="libnote">Nothing matches. Try another word.</div>'; return;
  }
  if (libPath[0] === MY) { crumb("All the art", []); const sp = document.createElement("i"); sp.textContent = "›"; crumbs.append(sp); crumb(MY, [MY]); renderMyStuff(g); return; }
  if (addRole === "enemy") { /* enemies go straight to their families: InkDrinkers, MemoryMoths, Storyvores */
    const subs = tree.Enemies || {}, inside = libPath.join("/"), pre = inside ? inside + "/" : "";
    crumb("Enemies", []); for (let i = 0; i < libPath.length; i++) { const sp = document.createElement("i"); sp.textContent = "›"; crumbs.append(sp); crumb(libPath[i], libPath.slice(0, i + 1)); }
    if (subs[inside]) { for (const it of subs[inside]) g.appendChild(assetTile(it, addRole)); return; }
    if (!libPath.length) g.appendChild(myStuffTile());
    const groups = {}; for (const [k, list] of Object.entries(subs)) if (k.startsWith(pre)) { const head = k.slice(pre.length).split("/")[0]; (groups[head] = groups[head] || []).push(...list); }
    for (const name of Object.keys(groups).sort((a, b) => a.localeCompare(b))) { const t = folderTile(name, groups[name], () => { libPath = [...libPath, name]; renderLibrary(); }); if (!libPath.length) t.classList.add("big"); g.appendChild(t); }
    return;
  }
  // The library opens on its folders. Good picks is the first folder: the best pieces for this role, and anything the team made.
  const PICKS = "Good picks", picks = QUICK[addRole].map((k) => A.get("game:" + k)).filter(Boolean);
  const made = addRole === "player" || addRole === "friend" ? [...A.items.values()].filter((i) => i.src === "made" && i.madeKind !== "house") : addRole === "goal" ? [...A.items.values()].filter((i) => i.src === "made" && i.madeKind === "house") : [];
  crumb("All the art", []);
  for (let i = 0; i < libPath.length; i++) { const s = document.createElement("i"); s.textContent = "›"; crumbs.append(s); crumb(String(libPath[i]).replace(/^kit:/, ""), libPath.slice(0, i + 1)); }
  if (libPath[0] === PICKS) { for (const it of [...made, ...picks]) g.appendChild(assetTile(it, addRole)); return; }
  if (String(libPath[0]).startsWith("kit:")) { const kit = KITS.find((k) => "kit:" + k.name === libPath[0]); if (kit) { const n = document.createElement("div"); n.className = "libnote kitnote"; n.textContent = tr(kit.note); g.appendChild(n); for (const p of kit.pieces) { const t = kitTile(p); if (t) g.appendChild(t); } } return; }
  if (!libPath.length && addRole === "powerup") { /* power-ups come in kits, named for what they give: only the kits (and the team's own art) show */
    g.appendChild(myStuffTile());
    for (const kit of KITS) { if (!kit.pieces.some((p) => p.role === "powerup")) continue; const items = kitItems(kit); if (!items.length) continue; const t = folderTile(kit.name, items, () => { libPath = ["kit:" + kit.name]; renderLibrary(); }); t.classList.add("big", "kit"); g.appendChild(t); }
    return;
  }
  if (!libPath.length) {
    g.appendChild(myStuffTile());
    const pk = folderTile(PICKS, [...made, ...picks], () => { libPath = [PICKS]; renderLibrary(); }); pk.classList.add("big", "picks"); g.appendChild(pk);
    for (const f of tops.sort((a, b) => (window.TBLibrary.ORDER.indexOf(a) + 99) % 99 - (window.TBLibrary.ORDER.indexOf(b) + 99) % 99)) { const items = Object.values(tree[f]).flat(); if (items.length) g.appendChild(folderTile(f, items, () => { libPath = [f]; renderLibrary(); })); }
    return;
  }
  const subs = tree[libPath[0]] || {}, inside = libPath.slice(1).join("/"), pre = inside ? inside + "/" : "";
  if (subs[inside]) { for (const it of subs[inside]) g.appendChild(assetTile(it, addRole)); return; }
  const groups = {}; for (const [k, list] of Object.entries(subs)) if (k.startsWith(pre)) { const head = k.slice(pre.length).split("/")[0]; (groups[head] = groups[head] || []).push(...list); }
  const names = Object.keys(groups).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (names.length === 1 && names[0] === "") { for (const it of groups[""]) g.appendChild(assetTile(it, addRole)); return; }
  for (const name of names) g.appendChild(folderTile(name || "Everything", groups[name], () => { libPath = [...libPath, name]; renderLibrary(); }));
}
$("q").oninput = () => { libQ = $("q").value; renderLibrary(); };
$("myFile").onchange = async (e) => { const f = e.target.files; await uploadArt(f); e.target.value = ""; };
// Pictures dropped on the library go into My Stuff.
$("libgrid").addEventListener("dragover", (e) => { if ([...(e.dataTransfer.types || [])].includes("Files")) { e.preventDefault(); $("libgrid").classList.add("dropping"); } });
$("libgrid").addEventListener("dragleave", () => $("libgrid").classList.remove("dropping"));
$("libgrid").addEventListener("drop", (e) => { if (!e.dataTransfer.files || !e.dataTransfer.files.length) return; e.preventDefault(); $("libgrid").classList.remove("dropping"); uploadArt(e.dataTransfer.files); });

// ---------- the panel on the right ----------
function seg(id, options, value, onpick) {
  return `<div class="seg" id="${id}">${options.map(([v, n]) => `<button data-v="${v}" class="${v === value ? "on" : ""}">${esc(n)}</button>`).join("")}</div>`;
}
function bindSeg(id, onpick) { const s = $(id); if (!s) return; for (const b of s.children) b.onclick = () => onpick(b.dataset.v); }
function allLayers() { if (!P.scenes || P.scenes.length < 2) return P.layers; return P.scenes.flatMap((r) => (r.id === P.sceneId ? P.layers : r.layers || [])); }
// The game guard's cone of sight (its DetectionArea polygon), in its own pixels, looking right; 322 px long at range 1.
const SIGHT_CONE = [[302, 48], [279, 52], [101, 114], [79, 124], [71, 131], [71, 138], [78, 145], [95, 154], [275, 226], [292, 231], [316, 230], [330, 222], [341, 214], [347, 205], [351, 185], [351, 100], [347, 82], [338, 67], [325, 55]].map(([x, y]) => [x - 29.333, y - 132]);
function checklist() {
  const L = allLayers(), has = (r) => L.some((l) => roleOf(l) === r), items = L.filter((l) => roleOf(l) === "item").length;
  const rows = [[has("player"), "A player to move"], [has("goal") || items > 0, "A goal or things to collect"], [has("enemy"), "Something in the way (an enemy)"], [L.some((l) => roleOf(l) === "friend" && l.say), "A friend with something to say"], [!!P.title, "A name for your game"]];
  return `<div class="check">${rows.map(([ok, t]) => `<span class="${ok ? "ok" : ""}"><i>${ok ? "✓" : ""}</i>${esc(t)}</span>`).join("")}</div>`;
}
// Text on a coloured button: white on dark colours (the theme blue, red, purple…), ink on light ones (yellow, mint…).
function inkOn(c) { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || "").trim()); if (!m) return "#fff"; const n = parseInt(m[1], 16), ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]; return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.072) ? "#fff" : "#1e2a36"; } /* whichever reads better */
function renderInspector() {
  if (tool === "paint") return syncTilePanel(); /* the tile settings stand in while painting */
  if (P && selLight()) return lightInspector(selLight());
  const box = $("insp"), l = selected(); $("toolFlip").disabled = !l; const themeCol = getComputedStyle(document.documentElement).getPropertyValue("--sw-blue").trim() || "#217d94"; /* the page's main colour (purple in Dev mode) */ box.style.setProperty("--rc", l ? (ROLE[l.role] || ROLE.scenery).col : themeCol); box.style.setProperty("--rct", inkOn(l ? (ROLE[l.role] || ROLE.scenery).col : themeCol)); $("rTitle").textContent = l ? "This piece" : "Your game"; $("rOpen").textContent = l ? "Piece settings" : "Game settings";
  if (!P) { box.innerHTML = ""; return; }
  if (!l) {
    const many = P.scenes && P.scenes.length > 1, others = many ? P.scenes.filter((r) => r.id !== P.sceneId) : [], idx = sceneIndex();
    const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === (cur || "") ? "selected" : ""}>${esc(t)}</option>`;
    const nextName = many && P.scenes[idx + 1] ? sceneName(P.scenes[idx + 1]) : null;
    let scene = `<h3>This scene</h3>
      <div class="q"><label for="sName">Scene name</label><input type="text" id="sName" maxlength="30" value="${esc(tr(P.sceneName || "Scene " + (idx + 1)))}"><span class="hint err" id="sNameErr" hidden>Another scene already has this name.</span></div>
      <div class="q"><label for="sStory">Story when players arrive</label><textarea id="sStory" maxlength="300" placeholder="${idx ? "The path leads into the dark mines…" : "Anything to add when the game starts?"}">${esc(P.story || "")}</textarea><span class="hint">${idx ? "Shows the first time the player arrives here. Leave it empty to skip." : "Shows after your game's story, at the start."}</span></div>
      <div class="ending"><h4>How this scene ends</h4>
      <div class="q"><label>1. Players finish this scene when they…</label>${seg("gWin", [["", "Let it decide"], ["goal", "Reach the goal"], ["collect", "Collect it all"]], P.win || "")}
        ${seg("gWin2", [["both", "Collect, then reach the goal"], ["explore", "Just explore"]], P.win || "")}<span class="hint">“Let it decide” picks from what you've added. “Just explore” has no finish: the player leaves by an edge or a portal.</span></div>`;
    { /* where finishing leads: win, the next scene, a brand-new scene, or any other scene */
      const nextRec = many ? P.scenes[idx + 1] : null, t = P.then || "auto", now = t === "win" || (t === "auto" && !nextRec) ? "win" : t === "auto" || (nextRec && t === nextRec.id) ? "next" : "other";
      const target = now === "next" ? nextRec : now === "other" ? P.scenes.find((r) => r.id === t) : null, rest = others.filter((r) => r !== nextRec);
      const tile = (v, icon, big, small) => `<button data-then="${v}" class="${now === v ? "on" : ""}"><i>${icon}</i><span>${big}<small>${esc(small)}</small></span></button>`;
      scene += `<div class="q"><label>2. Then…</label><div class="thens" id="sThens">${tile("win", "🏁", "Win the game", "Show the message for winning")}${nextRec ? tile("next", "→", "Go on to the next scene", sceneName(nextRec)) : ""}${tile("new", "+", "Go on to a new scene", "Make one and join it to this ending")}</div>
        ${rest.length ? `<label class="other">Or go to <select id="sThenOther" class="sel"><option value="">another scene…</option>${rest.map((r) => opt(r.id, sceneName(r), now === "other" ? t : "")).join("")}</select></label>` : ""}
        ${target ? `<div class="row"><button class="btn small primary" id="sOpenThen">Open ${esc(sceneName(target))} →</button></div>` : ""}</div></div>`;
    }
    scene += `<div class="q"><label>Walk off an edge to go to another scene</label><div class="edges">${[["n", "Top"], ["e", "Right"], ["s", "Bottom"], ["w", "Left"]].map(([e, n]) => `<label>${n}<select data-e="${e}" class="sel">${opt("", "A wall: no way out", (P.exits || {})[e])}${others.map((r) => opt(r.id, sceneName(r), (P.exits || {})[e])).join("")}<option value="__new">+ A new scene</option></select></label>`).join("")}</div><span class="hint">Arrows on the edge show players the way. The other scene gets a way back too.</span></div>`;
    if (many) scene += `<div class="q"><label>How the scene changes</label>${seg("sTrans", [["auto", "Let it decide"], ["fade", "Fade"], ["circle", "Circle"], ["slide", "Slide"]], P.trans || "auto")}<span class="hint">“Let it decide” slides when the player walks off an edge, and fades for portals and finishing.</span></div>
      <div class="row"><button class="btn small" id="sLeft" ${idx ? "" : "disabled"}>← Move earlier</button><button class="btn small" id="sRight" ${idx < P.scenes.length - 1 ? "" : "disabled"}>Move later →</button><button class="btn small" id="sDel" style="color:#bb455c">Delete scene</button></div>`;
    box.innerHTML = scene + `<hr><h3>Your game</h3>
      <div class="q"><label for="gTitle">Game name</label><input type="text" id="gTitle" maxlength="40" value="${esc(P.title)}" placeholder="Name your game"></div>
      <div class="q"><label for="gIntro">The story at the start</label><textarea id="gIntro" maxlength="300" placeholder="What's happening? Who are you? What do you need to do?">${esc(P.intro)}</textarea></div>
      <div class="q"><label for="gWinText">What players see when they win</label><textarea id="gWinText" maxlength="200" placeholder="You made it home!">${esc(P.winText)}</textarea></div>
      <hr><h3>Checklist</h3>${checklist()}
      <p class="hint" style="margin:0">Click anything in your world to change it.</p>`;
    $("gTitle").oninput = (e) => { P.title = e.target.value; syncHeader(); markDirty(); };
    $("gIntro").oninput = (e) => { P.intro = e.target.value; markDirty(); };
    $("gWinText").oninput = (e) => { P.winText = e.target.value; markDirty(); };
    const pickWin = (v) => { snap(); P.win = v; renderInspector(); }; bindSeg("gWin", pickWin); bindSeg("gWin2", pickWin);
    for (const id of ["gTitle", "gIntro", "gWinText", "sName", "sStory"]) $(id).onfocus = () => snap();
    const nameErr = (on) => { $("sName").classList.toggle("bad", on); $("sNameErr").hidden = !on; };
    $("sName").oninput = (e) => { ensureScenes(); const v = e.target.value; if (nameTaken(v, P.sceneId)) { nameErr(true); return; } nameErr(false); P.sceneName = v; renderScenes(); redraw(); markDirty(); };
    $("sName").onchange = (e) => { /* finished typing: a name already used, or none, gives the scene a free "Scene n" */
      const v = e.target.value.trim(), taken = nameTaken(v, P.sceneId); if (v && !taken) return;
      P.sceneName = freeName(P.sceneId, sceneIndex() + 1); e.target.value = tr(P.sceneName); nameErr(false); renderScenes(); redraw(); markDirty();
      if (taken) toast(tr("Another scene is already called “{v}”. Every scene needs its own name, so this one is called {name}.", { v, name: tr(P.sceneName) }), 5200);
    };
    $("sStory").oninput = (e) => { P.story = e.target.value; markDirty(); };
    for (const b of $("sThens").children) b.onclick = () => {
      const v = b.dataset.then;
      if (v === "new") return newScenePicker((kind, tiles) => { const rec = makeScene(kind, tiles); P.then = rec.id; flushScene(); renderInspector(); markDirty(); toast(`${rec.sceneName} made: finishing this scene goes there. Press “Open ${rec.sceneName}” to build it.`, 5200); });
      else { snap(); P.then = v === "win" ? "win" : "auto"; }
      renderInspector(); markDirty();
    };
    if ($("sThenOther")) $("sThenOther").onchange = (e) => { if (!e.target.value) return; snap(); P.then = e.target.value; renderInspector(); markDirty(); };
    if ($("sOpenThen")) $("sOpenThen").onclick = () => { const t = P.then && P.then !== "auto" && P.then !== "win" ? P.then : P.scenes[sceneIndex() + 1].id; openScene(t); };
    bindSeg("sTrans", (v) => { snap(); P.trans = v; renderInspector(); });
    for (const sl of document.querySelectorAll(".edges select")) sl.onchange = () => {
      if (sl.value !== "__new") return setExit(sl.dataset.e, sl.value);
      const e = sl.dataset.e;
      newScenePicker((kind, tiles) => { const rec = makeScene(kind, tiles); setExit(e, rec.id); renderScenes(); renderInspector();
        toast(`${rec.sceneName} made: walk off the ${({ n: "top", e: "right", s: "bottom", w: "left" })[e]} edge to get there. Open it from the Scenes strip to build it.`, 5200); });
    };
    if ($("sLeft")) { $("sLeft").onclick = () => moveScene(-1); $("sRight").onclick = () => moveScene(1); $("sDel").onclick = deleteScene; }
    return;
  }
  const a = A.get(l.asset), role = roleOf(l), R0 = ROLE[role];
  let html = `<div class="ihead"><canvas id="iThumb" width="56" height="56"></canvas><div><b>${esc(pretty(a || {}))}</b><span class="pill" style="background:${R0.col};color:${inkOn(R0.col)}">${esc(R0.name)}</span></div></div>
    ${movesDisplay(a, l, role)}<div class="q"><label>What is it in your game?</label><div class="rolepick" id="iRole">${ROLE_ORDER.map((k) => `<button data-v="${k}" class="${k === role ? "on" : ""}" style="--c:${ROLE[k].col};--ct:${inkOn(ROLE[k].col)}">${ROLE[k].name}</button>`).join("")}</div><span class="hint">${esc(R0.hint)}</span></div>`;
  if (role === "player") html += `<div class="q"><label>How fast?</label>${seg("iSpeed", [["slow", "Slow"], ["normal", "Normal"], ["fast", "Fast"]], l.speed || "normal")}</div>` +
    (window.TB_CONFIG && window.TB_CONFIG.dev ? `<div class="q devq"><label><input type="checkbox" id="iSwim" ${l.swim ? "checked" : ""}> Can swim</label><span class="hint">Swim mechanic (Dev mode). The player can go into water, where they float, bob and move more slowly.</span></div>` : "") + abilitiesHTML();
  if (role === "powerup") html += powerupHTML(l);
  if (role === "friend") html += friendHTML(l);
  if (role === "enemy") {
    const n = l.path ? l.path.length : 0;
    html += `<div class="q"><label>How does it move?</label>${seg("iBeh", [["guard", "Stand guard"], ["wander", "Wander"]], l.beh)}${seg("iBeh2", [["patrol", "Patrol a route"], ["chase", "Chase"]], l.beh)}</div>`;
    if (l.beh === "patrol") html += `<div class="q"><div class="row"><button class="btn ${routeMode ? "" : "primary"}" id="iRoute">${routeMode ? "Drawing… click the map" : n ? "Add more stops" : "Draw a patrol route"}</button>${n ? `<button class="btn" id="iClearRoute">Clear route</button>` : ""}</div><span class="hint">${n ? `${n} stop${n === 1 ? "" : "s"}. It walks there and back again.` : "Click the map to place stops. It walks from where it stands to each stop and back."}</span></div>`;
    if (l.beh === "chase") html += `<div class="q"><label for="iRange">How close before it chases? <span class="hint">${l.range || 3} tiles</span></label><input type="range" id="iRange" min="2" max="7" step="1" value="${l.range || 3}"><span class="hint">The red ring shows how far it can see.</span></div>`;
    html += `<div class="q"><label for="iReach">Catch zone <span class="hint">${l.reach || 1} tile${(l.reach || 1) === 1 ? "" : "s"} wide</span></label><input type="range" id="iReach" min="1" max="5" step="1" value="${l.reach || 1}"><span class="hint">The red box, shown while you build. If the player steps inside it, they go back to the start.</span></div>`;
    if (l.beh !== "guard") html += `<div class="q"><label>How fast?</label>${seg("iSpeed", [["slow", "Slow"], ["normal", "Normal"], ["fast", "Fast"]], l.speed || "normal")}</div>`;
    html += `<div class="q"><label><input type="checkbox" id="iSight" ${l.sight ? "checked" : ""}> It can see the player</label><span class="hint">Like Threadbare's Storyvores: a cone of sight in front of it (the yellow shape). Cliffs, Loom walls, trees and houses block its view; water and fences don't. Players can sneak past behind it.</span></div>`;
    if (l.sight) html += `<div class="q"><label for="iSightR">How far it sees <span class="hint">${l.sightRange || 5} tiles</span></label><input type="range" id="iSightR" min="3" max="8" step="1" value="${l.sightRange || 5}"></div>
      <div class="q"><label>How fast it notices</label>${seg("iNotice", [["0", "Instantly"], ["0.5", "Quickly"], ["1", "Normal"], ["2", "Slowly"]], String(l.notice == null ? 1 : l.notice))}<span class="hint">A “!” fills above it while it watches. Get out of sight before it's full! Right next to it, it notices at once.</span></div>
      <div class="q"><label>When it spots the player</label>${seg("iSeen", [["catch", "Back to the start"], ["chase", "It gives chase"]], l.seen === "chase" ? "chase" : "catch")}<span class="hint">${l.beh === "guard" ? "A guard looks the way it faces: use ⇄ Flip to aim it. " : "It looks where it walks. "}If the player slips away, it goes to look where it last saw them.</span></div>`;
  }
  if (role === "player" || role === "enemy" || role === "friend") html += movesHTML(a, l, role);
  if (role === "door") {
    const others = P.scenes ? P.scenes.filter((r) => r.id !== P.sceneId) : [];
    html += `<div class="q"><label for="iTo">Where does it lead?</label><select id="iTo" class="sel"><option value="">Nowhere yet</option>${others.map((r) => `<option value="${esc(r.id)}" ${l.to === r.id ? "selected" : ""}>${esc(sceneName(r))}</option>`).join("")}</select>
      <span class="hint">When the player walks into it, they go to that scene. If that scene has a portal back here, they come out at its OUT marker.</span><button class="btn small" id="iDoorNew">Make a new scene for it</button></div>`;
  }
  if (role === "door") { const sp = spawnOf(l), on = Object.entries(spawnPresets(l, a)).find(([, v]) => v[0] === sp[0] && v[1] === sp[1]);
    html += `<div class="q"><label>Where does the player come out?</label>${seg("iSpawn", [["below", "Below"], ["above", "Above"], ["left", "Left"], ["right", "Right"]], on ? on[0] : "")}
      <span class="hint">${esc(tr("When players arrive in this scene through this portal, they appear at the OUT marker. Pick a side, or drag the marker anywhere on the world."))}</span></div>`; }
  if (role === "item" || role === "goal" || role === "powerup") { const h = l.hit || 1; /* how close the player must get: the pickup (or goal) zone, drawn on the world while selected */
    html += `<div class="q"><label for="iHit">${esc(tr(role === "goal" ? "Goal zone" : "Pickup zone"))} <span class="hint">${esc(hitWord(h))}</span></label><input type="range" id="iHit" min="0.5" max="3" step="0.25" value="${h}">
      <span class="hint">${esc(tr(role === "goal" ? "How close the player must get to reach it. Make it bigger if it's hard to reach." : "How close the player must get to pick it up. Make it bigger for small pieces."))} ${esc(tr("The dashed outline on the world shows it."))}</span></div>`; }
  if (role === "goal") html += goalHTML(l);
  if (role === "scenery") { const solid = l.solid == null ? window.TBPack.defaultSolid(a) : l.solid; html += `<div class="q"><label><input type="checkbox" id="iSolid" ${solid ? "checked" : ""}> Blocks the way</label><span class="hint">Ticked: the player and enemies walk around it.</span></div>` + hookHTML(l, a); }
  if (a && (!a.act || R.carriesLight(a))) { const g = R.glowOf(l, a); html += `<div class="q"><label><input type="checkbox" id="iGlow" ${g ? "checked" : ""}> Gives off light</label>${g ? glowHTML(l, g) : `<span class="hint">${a.act ? "Its flame lights up the world around it and goes wherever it goes. Best at dusk and night." : "For torches, fires, lamps and anything magic. Torches, campfires and lamps glow by themselves."}</span>`}</div>`; }
  html += `<hr><div class="q"><label for="iSize">Size</label><input type="range" id="iSize" min="0.5" max="2.5" step="0.1" value="${l.scale || 1}"></div>
    <div class="row"><button class="btn" id="iFlip" title="Flip left to right (F)">⇄ Flip</button><button class="btn" id="iCopy">Copy</button></div>
    <div class="row"><button class="btn" id="iDel" style="color:#bb455c">Remove</button><button class="btn" id="iDone">Done</button></div>`;
  box.innerHTML = html;
  const tc = $("iThumb").getContext("2d"); tc.drawImage(thumb(a, 56), 0, 0);
  for (const b of $("iRole").children) b.onclick = () => setRole(l, b.dataset.v);
  bindSeg("iSpeed", (v) => { snap(); l.speed = v; refresh(); });
  if ($("iSwim")) $("iSwim").onchange = (e) => { snap(); if (e.target.checked) l.swim = true; else delete l.swim; refresh(); markDirty(); };
  const beh = (v) => { snap(); l.beh = v; if (v !== "patrol") setRouteMode(false); refresh(); if (v === "patrol" && !(l.path && l.path.length)) setRouteMode(true, "path"); };
  bindSeg("iBeh", beh); bindSeg("iBeh2", beh);
  if ($("iSay")) { $("iSay").onfocus = () => snap(); $("iSay").oninput = (e) => { l.say = e.target.value; redraw(); markDirty(); }; }
  if ($("iWinText")) { $("iWinText").onfocus = () => snap(); $("iWinText").oninput = (e) => { P.winText = e.target.value; markDirty(); }; }
  if (role === "goal") bindGoal(l);
  if (role === "friend") bindFriend(l);
  bindSeg("iSpawn", (v) => { snap(); const p = spawnPresets(l, a)[v]; if (v === "below") delete l.spawn; else l.spawn = p.slice(); refresh(); });
  if ($("iHit")) { const sl = $("iHit"); sl.onpointerdown = () => snap(); sl.oninput = () => { const v = +sl.value; if (v === 1) delete l.hit; else l.hit = v; sl.previousElementSibling.querySelector(".hint").textContent = hitWord(v); redraw(); markDirty(); }; }
  if (role === "player") bindAbilities();
  if (role === "powerup") { bindRepelReach(); bindSeg("iGive", (v) => { snap(); l.give = v; refresh(); }); if ($("iPuMsg")) { $("iPuMsg").onfocus = () => snap(); $("iPuMsg").oninput = (e) => { l.msg = e.target.value; markDirty(); }; } }
  if ($("iHook")) $("iHook").onchange = (e) => { snap(); l.hook = e.target.checked ? (window.TBPack.defaultHook(a) || 1) : 0; refresh(); };
  bindSeg("iHookKind", (v) => { snap(); l.hook = +v; refresh(); });
  if ($("iRoute")) $("iRoute").onclick = () => setRouteMode(!(routeMode && routeKey === "path"), "path");
  if ($("iClearRoute")) $("iClearRoute").onclick = () => { snap(); l.path = []; refresh(); syncRoute(); };
  if ($("iRange")) { $("iRange").onpointerdown = () => snap(); $("iRange").oninput = (e) => { l.range = +e.target.value; e.target.previousElementSibling.querySelector(".hint").textContent = l.range + " tiles"; redraw(); markDirty(); }; }
  if ($("iReach")) { $("iReach").onpointerdown = () => snap(); $("iReach").oninput = (e) => { l.reach = +e.target.value; e.target.previousElementSibling.querySelector(".hint").textContent = l.reach + (l.reach === 1 ? " tile wide" : " tiles wide"); redraw(); markDirty(); }; }
  if ($("iThrows")) $("iThrows").onchange = (e) => { snap(); l.throws = e.target.checked; refresh(); };
  bindSeg("iEvery", (v) => { snap(); l.throwEvery = +v; refresh(); });
  bindSeg("iInkCol", (v) => { snap(); l.inkColour = v; refresh(); });
  for (const c of document.querySelectorAll(".inkoff input")) c.onchange = (e) => { snap(); l.inkOff = { ...(l.inkOff || {}), [c.dataset.k]: e.target.checked }; markDirty(); };
  if ($("iInkAny")) $("iInkAny").onchange = (e) => { snap(); l.inkAny = e.target.checked; markDirty(); };
  if ($("iFollow")) $("iFollow").onchange = (e) => { snap(); l.inkFollow = e.target.checked; markDirty(); };
  if ($("iBeat")) $("iBeat").onchange = (e) => { snap(); l.beat = e.target.checked; markDirty(); };
  startMoves(a, l, role);
  if ($("iTo")) $("iTo").onchange = (e) => { snap(); l.to = e.target.value || null; refresh(); };
  if ($("iDoorNew")) $("iDoorNew").onclick = () => newScenePicker((kind, tiles) => { const from = P.sceneId, door = l.id; newScene(kind, tiles); const id = P.sceneId; const src = P.scenes.find((r) => r.id === from), d = src && (src.layers || []).find((x) => x.id === door); if (d) d.to = id; toast("The portal leads here now. Add a portal back if you like.", 4000); });
  if ($("iSight")) $("iSight").onchange = (e) => { snap(); l.sight = e.target.checked; refresh(); };
  if ($("iSightR")) { $("iSightR").onpointerdown = () => snap(); $("iSightR").oninput = (e) => { l.sightRange = +e.target.value; e.target.previousElementSibling.querySelector(".hint").textContent = l.sightRange + " tiles"; redraw(); markDirty(); }; }
  bindSeg("iNotice", (v) => { snap(); l.notice = +v; refresh(); });
  bindSeg("iSeen", (v) => { snap(); l.seen = v; refresh(); });
  if ($("iGlow")) $("iGlow").onchange = (e) => { snap(); const auto = R.glowOf({ ...l, glow: undefined }, a); if (e.target.checked) { if (auto) delete l.glow; else l.glow = a && a.act ? "torch" : "lantern"; } else { l.glow = false; for (const k of ["glowColour", "glowSize", "glowEnergy", "glowFlicker"]) delete l[k]; } refresh(); markDirty(); };
  bindSeg("iGlowFl", (v) => { snap(); l.glowFlicker = +v; refresh(); markDirty(); });
  if ($("gPick")) bindPicker("gPick", l.glowColour || (R.LIGHT_KINDS[R.glowOf(l, a)] || R.LIGHT_KINDS.lantern).c, () => snap(), (c) => { l.glowColour = c; redraw(); markDirty(); });
  for (const [id, key, fmt] of [["gSize", "glowSize", (v) => v.toFixed(1) + "×"], ["gBright", "glowEnergy", (v) => Math.round(v * 100) + "%"]]) { const sl = $(id); if (!sl) continue;
    sl.onpointerdown = () => snap(); sl.oninput = () => { l[key] = +sl.value; sl.previousElementSibling.querySelector(".hint").textContent = fmt(+sl.value); redraw(); markDirty(); }; }
  if ($("iSolid")) $("iSolid").onchange = (e) => { snap(); l.solid = e.target.checked; markDirty(); };
  $("iSize").onpointerdown = () => snap(); $("iSize").oninput = (e) => { l.scale = +e.target.value; redraw(); markDirty(); };
  $("iFlip").onclick = flipSel; $("iCopy").onclick = copySel; $("iDel").onclick = removeSel; $("iDone").onclick = () => select(null);
}

// ---------- a light's settings ----------
const LIGHT_COLS = [["Warm", [255, 200, 110]], ["Fire", [255, 140, 50]], ["Gold", [255, 222, 120]], ["White", [240, 240, 255]], ["Blue", [120, 200, 255]], ["Green", [150, 255, 140]], ["Pink", [255, 140, 200]], ["Purple", [180, 130, 255]]];
const hexOf = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
// A full colour picker that stays open: a square for how pale or deep, a bar for the hue, and the hex code
const hsvOf = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx]; };
const rgbOf = (h, s, v) => { const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; };
function pickerHTML(id, rgb) {
  return `<div class="cpick" id="${id}"><div class="cp-sv"><i></i></div><input type="range" class="cp-hue" min="0" max="359" step="1" aria-label="${esc(tr("Hue"))}">
    <div class="cp-row"><span class="cp-sw"></span><input type="text" class="cp-hex" maxlength="7" spellcheck="false" aria-label="${esc(tr("Colour code"))}" value="${hexOf(rgb)}"></div></div>`;
}
function bindPicker(id, rgb, onStart, onPick) {
  const box = $(id), sv = box.querySelector(".cp-sv"), knob = sv.firstElementChild, hue = box.querySelector(".cp-hue"), hex = box.querySelector(".cp-hex"), sw = box.querySelector(".cp-sw");
  let [h, s, v] = hsvOf(rgb);
  const show = (from) => { const c = rgbOf(h, s, v), x = hexOf(c); sv.style.background = `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${h},100%,50%))`;
    knob.style.left = s * 100 + "%"; knob.style.top = (1 - v) * 100 + "%"; knob.style.background = x; sw.style.background = x; hue.value = Math.round(h); if (from !== "hex") hex.value = x; return c; };
  show();
  const at = (e) => { const r = sv.getBoundingClientRect(); s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); v = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)); onPick(show()); };
  sv.onpointerdown = (e) => { onStart(); sv.setPointerCapture(e.pointerId); at(e); sv.onpointermove = at; };
  sv.onpointerup = sv.onpointercancel = () => { sv.onpointermove = null; };
  hue.onpointerdown = () => onStart(); hue.oninput = () => { h = +hue.value; if (s < 0.05) s = 0.6; onPick(show()); }; /* a grey picks up the hue it's given */
  hex.onfocus = () => onStart(); hex.oninput = () => { const m = /^#?([0-9a-f]{6})$/i.exec(hex.value.trim()); if (!m) return; const n = parseInt(m[1], 16); [h, s, v] = hsvOf([n >> 16, (n >> 8) & 255, n & 255]); onPick(show("hex")); };
  hex.onblur = () => show();
}
// a piece's own light (Gives off light): still or flickering, its size, brightness and colour; it starts from the kind of light the piece is
function glowHTML(l, g) {
  const k = R.LIGHT_KINDS[g] || R.LIGHT_KINDS.lantern, col = l.glowColour || k.c, size = l.glowSize == null ? k.size : l.glowSize, en = l.glowEnergy == null ? k.e : l.glowEnergy, fl = l.glowFlicker == null ? k.f : l.glowFlicker;
  return seg("iGlowFl", [["0", "Still"], ["0.6", "Flicker"]], fl > 0 ? "0.6" : "0") +
    `<div class="glowset"><label for="gSize">Size <span class="hint">${size.toFixed(1)}×</span></label><input type="range" id="gSize" min="0.3" max="4" step="0.1" value="${size}">
    <label for="gBright">Brightness <span class="hint">${Math.round(en * 100)}%</span></label><input type="range" id="gBright" min="0.2" max="1.6" step="0.05" value="${en}">
    <label>Colour</label>${pickerHTML("gPick", col)}
    <span class="hint">Brightest at dusk and night.</span></div>`;
}
function lightInspector(l) {
  const box = $("insp"), k = R.LIGHT_KINDS[l.kind] || R.LIGHT_KINDS.lantern, col = l.colour || k.c, size = l.size == null ? k.size : l.size, en = l.energy == null ? k.e : l.energy, fl = l.flicker == null ? k.f : l.flicker;
  $("toolFlip").disabled = true; box.style.setProperty("--rc", hexOf(col)); box.style.setProperty("--rct", inkOn(hexOf(col))); $("rTitle").textContent = "This light"; $("rOpen").textContent = "Light settings";
  const T = G.TIMES[P.time] || {}, dark = T.lights > 0;
  box.innerHTML = `<div class="ihead"><span class="lsw big" style="background:${hexOf(col)}"></span><div><b>${esc(tr(k.name))}</b><span class="pill" style="background:#f7df6a">${esc(tr("Light"))}</span></div></div>
    <div class="q"><label>What kind of light?</label><div class="lkinds" id="lKind">${Object.entries(R.LIGHT_KINDS).map(([id, v]) => `<button data-v="${id}" class="${id === (l.kind || "lantern") ? "on" : ""}"><i style="background:${hexOf(v.c)}"></i>${esc(tr(v.name))}</button>`).join("")}</div><span class="hint">Picking a kind sets its colour, size and flicker. Change them below.</span></div>
    <div class="q"><label>Colour</label><div class="lcols" id="lCol">${LIGHT_COLS.map(([n, c]) => `<button data-c="${c.join(",")}" title="${esc(tr(n))}" class="${c.join(",") === col.join(",") ? "on" : ""}" style="background:${hexOf(c)}"></button>`).join("")}<input type="color" id="lColAny" value="${hexOf(col)}" title="${esc(tr("Any colour"))}"></div></div>
    <div class="q"><label for="lSize">Size <span class="hint">${size.toFixed(1)}×</span></label><input type="range" id="lSize" min="0.3" max="4" step="0.1" value="${size}"></div>
    <div class="q"><label for="lBright">Brightness <span class="hint">${Math.round(en * 100)}%</span></label><input type="range" id="lBright" min="0.2" max="1.6" step="0.05" value="${en}"></div>
    ${k.sw ? "" : `<div class="q"><label>Flicker</label>${seg("lFlick", [["0", "Still"], ["0.3", "Gentle"], ["0.75", "Flickery"], ["1", "Dancing"]], String([0, 0.3, 0.75, 1].reduce((b, v) => (Math.abs(v - fl) < Math.abs(b - fl) ? v : b), 0)))}</div>`}
    <div class="q">${dark ? `<span class="hint">Lights glow brightest at dusk and night, so this scene shows them well.</span>` : `<span class="hint">Lights are faint in daylight and glow brightest at dusk and night.</span><div class="row"><button class="btn small" id="lNight">Make this scene night</button><button class="btn small" id="lDusk">Dusk</button></div>`}</div>
    <hr><div class="row"><button class="btn" id="iCopy">Copy</button><button class="btn" id="iDel" style="color:#bb455c">Remove</button><button class="btn" id="iDone">Done</button></div>`;
  const mut = (fn) => { snap(); fn(); lightInspector(l); redraw(); markDirty(); };
  for (const b of $("lKind").children) b.onclick = () => mut(() => { l.kind = b.dataset.v; delete l.colour; delete l.size; delete l.energy; delete l.flicker; });
  for (const b of $("lCol").querySelectorAll("button")) b.onclick = () => mut(() => { l.colour = b.dataset.c.split(",").map(Number); });
  $("lColAny").onchange = (e) => mut(() => { const v = e.target.value; l.colour = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)); });
  const slide = (id, key, fmt) => { const s = $(id); s.onpointerdown = () => snap(); s.oninput = () => { l[key] = +s.value; s.previousElementSibling.querySelector(".hint").textContent = fmt(+s.value); redraw(); markDirty(); }; };
  slide("lSize", "size", (v) => v.toFixed(1) + "×"); slide("lBright", "energy", (v) => Math.round(v * 100) + "%");
  bindSeg("lFlick", (v) => mut(() => { l.flicker = +v; }));
  const setTime = (t) => { snap(); P.time = t; if ($("sTime")) $("sTime").value = t; P._tc = null; lightInspector(l); redraw(); markDirty(); };
  if ($("lNight")) $("lNight").onclick = () => setTime("night"); if ($("lDusk")) $("lDusk").onclick = () => setTime("dusk");
  $("iCopy").onclick = copySel; $("iDel").onclick = removeSel; $("iDone").onclick = () => select(null);
}

// ---------- goals as triggers: what reaching a goal does ----------
// A goal can finish the scene (going where the scene says, or somewhere of its own), show a message, and make pieces
// appear (they wait, out of the game, until then) or disappear (a gate opens, a wall of rocks goes). l.fin false: it
// doesn't finish the scene. l.msg: its message. l.show, l.hide: the ids of the pieces. l.goTo: "", "win" or a scene id.
const pieceName = (o) => { const a = A.get(o.asset), role = roleOf(o), same = P.layers.filter((x) => x.asset === o.asset && roleOf(x) === role); return tr(pretty(a || {})) + (same.length > 1 ? " " + (same.indexOf(o) + 1) : ""); };
function trigPicks(l, k) {
  const others = P.layers.filter((o) => o !== l && roleOf(o) !== "player");
  return !others.length ? `<span class="hint">${esc(tr("Add some pieces to this scene first."))}</span>` :
    `<div class="gpicks">${others.map((o) => { const r = roleOf(o), on = (l[k] || []).includes(o.id), off = (l[k === "show" ? "hide" : "show"] || []).includes(o.id);
      return `<label class="gpick${on ? " on" : ""}${off ? " dim" : ""}"><input type="checkbox" data-k="${k}" data-id="${esc(o.id)}" ${on ? "checked" : ""} ${off ? "disabled" : ""}><span class="dot" style="background:${ROLE[r].col}"></span>${esc(pieceName(o))}<i>${esc(tr(ROLE[r].name))}</i></label>`; }).join("")}</div>`;
}
function goalHTML(l) {
  const fin = l.fin !== false, scenes = P.scenes ? P.scenes.filter((r) => r.id !== P.sceneId) : [], picks = (k) => trigPicks(l, k);
  let h = `<div class="q gtrig"><label>When the player gets here…</label><span class="hint">Tick everything it should do. A goal can do several things at once.</span>
    <label class="gopt"><input type="checkbox" id="gtFin" ${fin ? "checked" : ""}> Finish this scene</label>`;
  if (fin) h += `<div class="gsub"><label for="gtTo">Then</label><select id="gtTo" class="sel"><option value="">${esc(tr("What “How this scene ends” says"))}</option><option value="win" ${l.goTo === "win" ? "selected" : ""}>${esc(tr("Win the game"))}</option>${scenes.map((r) => `<option value="${esc(r.id)}" ${l.goTo === r.id ? "selected" : ""}>${esc(tr("Go to {name}", { name: sceneName(r) }))}</option>`).join("")}</select>
      <label for="iWinText">What players see when they win</label><textarea id="iWinText" maxlength="200" placeholder="You made it home!">${esc(P.winText)}</textarea></div>`;
  else h += `<div class="gsub"><span class="hint">The scene goes on. The goal stops glowing once the player has reached it.</span></div>`;
  h += `<label class="gopt"><input type="checkbox" id="gtMsgOn" ${l.msg != null ? "checked" : ""}> Show a message</label>`;
  if (l.msg != null) h += `<div class="gsub"><textarea id="gtMsg" maxlength="200" placeholder="${esc(tr("The gate creaks open…"))}">${esc(l.msg)}</textarea></div>`;
  h += `<label class="gopt"><input type="checkbox" id="gtShowOn" ${l.show ? "checked" : ""}> Make things appear</label>`;
  if (l.show) h += `<div class="gsub"><span class="hint">Ticked pieces are hidden when the game starts and pop in when the player gets here: more collectibles, enemies, friends, a portal…</span>${picks("show")}</div>`;
  h += `<label class="gopt"><input type="checkbox" id="gtHideOn" ${l.hide ? "checked" : ""}> Make things disappear</label>`;
  if (l.hide) h += `<div class="gsub"><span class="hint">Ticked pieces vanish when the player gets here: open a gate, clear a path, chase the enemies away.</span>${picks("hide")}</div>`;
  return h + `</div>`;
}
// Where the player comes out of a portal: an offset from it (l.spawn), below it unless set. The OUT marker drags.
const spawnOf = (l) => (Array.isArray(l.spawn) ? l.spawn : [0, 56]);
function spawnPresets(l, a) { const sc = l.scale || 1, w = a ? a.w * sc : 64, h = a ? a.h * sc : 64; return { below: [0, 56], above: [0, -Math.round(h) - 10], left: [-Math.round(w / 2) - 40, 0], right: [Math.round(w / 2) + 40, 0] }; }
function hitSpawn(wx, wy) { const l = selected(); if (!l || roleOf(l) !== "door") return null; const [dx, dy] = spawnOf(l); return Math.hypot(l.x + dx - wx, l.y + dy - wy) <= 20 / view.z ? l : null; }
const hitWord = (h) => (h === 1 ? tr("Normal") : (h < 1 ? tr("Smaller") : tr("Bigger")) + " · " + h.toFixed(2).replace(/\.?0+$/, "") + "×");
// ---------- abilities: nothing is a given ----------
// The player's abilities are the game's (P.abilities), ticked in the player's settings; power-ups give more in play.
// Games made before abilities had Repel, so a game with no list at all still has it.
const ABILITIES = [["repel", "Repel", "Space blows enemies away"], ["grapple", "Grappling hook", "X throws a thread: aim with the mouse or the way you walk"], ["longer", "Longer thread", "The grappling hook reaches twice as far"]];
const abilitiesOf = () => (Array.isArray(P.abilities) ? P.abilities : ["repel"]);
// How far a repel reaches, for the whole game (P.repelReach): 1 is Threadbare's own (about 1.6 tiles).
const repelReachOf = () => +P.repelReach || 1;
function repelReachHTML() { const v = repelReachOf();
  return `<div class="q"><label for="iRepelReach">${esc(tr("Repel reach"))} <span class="hint">${esc(hitWord(v))}</span></label><input type="range" id="iRepelReach" min="0.5" max="3" step="0.25" value="${v}"><span class="hint">${esc(tr("How far the repel blows, for the whole game. The dashed blue ring around the player shows it."))}</span></div>`; }
function bindRepelReach() { const sl = $("iRepelReach"); if (!sl) return; sl.onpointerdown = () => snap(); sl.oninput = () => { const v = +sl.value; if (v === 1) delete P.repelReach; else P.repelReach = v; sl.previousElementSibling.querySelector(".hint").textContent = hitWord(v); redraw(); markDirty(); }; }
function abilitiesHTML() {
  const have = abilitiesOf();
  return `<div class="q gtrig"><label>What can the player do?</label>${ABILITIES.map(([k, n, h]) => `<label class="gopt"><input type="checkbox" class="iAbil" data-k="${k}" ${have.includes(k) ? "checked" : ""}> ${esc(tr(n))}</label><span class="hint" style="margin-left:26px">${esc(tr(h))}</span>`).join("")}
    ${have.includes("grapple") ? `<button class="btn small kitgo" id="iOpenKit">${esc(tr("Open the Grappling Hook kit"))}</button><span class="hint">${esc(tr("Pins and Needles for the hook to catch, and a Power-up Thread."))}</span>` : ""}
    <span class="hint">Nothing is a given. Tick abilities here for the whole game, or let players find them as Power-ups.</span></div>` + repelReachHTML();
}
function bindAbilities() {
  for (const c of document.querySelectorAll(".iAbil")) c.onchange = () => { snap(); const had = abilitiesOf().includes("grapple"), set = new Set(abilitiesOf()); if (c.checked) set.add(c.dataset.k); else set.delete(c.dataset.k); if (c.dataset.k === "longer" && c.checked) set.add("grapple"); if (c.dataset.k === "grapple" && !c.checked) set.delete("longer"); P.abilities = ABILITIES.map((x) => x[0]).filter((k) => set.has(k)); renderInspector(); redraw(); markDirty();
    if (!had && set.has("grapple") && !hasHookPoint()) { openKit("Grappling Hook kit"); toast(tr("Your player has the grappling hook! Add Pins and Needles from the Grappling Hook kit so there's something to throw it at."), 5200); } };
  if ($("iOpenKit")) $("iOpenKit").onclick = () => openKit("Grappling Hook kit");
  bindRepelReach();
}
// is there anything in the game for the hook to catch (a pin or needle, in any scene)?
const hasHookPoint = () => allLayers().some((l) => roleOf(l) === "scenery" && (l.hook == null ? window.TBPack.defaultHook(A.get(l.asset)) : +l.hook));
function powerupHTML(l) {
  const give = l.give || "grapple", tip = { grapple: "You got the Grappling Hook!", repel: "You can Repel now!", longer: "Longer Thread!" }[give];
  return `<div class="q"><label>What does it give?</label>${seg("iGive", [["grapple", "Grappling hook"], ["repel", "Repel"], ["longer", "Longer thread"]], give)}<span class="hint">The player keeps it for the rest of the game, even after being caught.</span></div>
    ${give === "repel" ? repelReachHTML() : ""}
    <div class="q"><label for="iPuMsg">What players see when they pick it up</label><textarea id="iPuMsg" maxlength="200" placeholder="${esc(tr(tip))}">${esc(l.msg || "")}</textarea><span class="hint">Leave it empty and they're told what it does and which key to press.</span></div>`;
}
// A grapple point (scenery): Threadbare's pins pull the player to them; its needles let the thread through.
function hookHTML(l, a) {
  const hk = l.hook == null ? window.TBPack.defaultHook(a) : +l.hook || 0;
  return `<div class="q"><label><input type="checkbox" id="iHook" ${hk ? "checked" : ""}> Grapple point</label>${hk ? seg("iHookKind", [["1", "Pull the player here"], ["2", "Thread through it"]], String(hk)) : ""}
    <span class="hint">${hk === 2 ? esc(tr("Like Threadbare's needles: the thread goes through, and the player aims again from here. Great for chains across water or the Void.")) : hk ? esc(tr("Like Threadbare's pins: the player is pulled to it, over water and the Void.")) : esc(tr("Players with the grappling hook can throw their thread at it."))}</span></div>`;
}

// A friend: their words (one speech bubble a line; Space shows the next), how they move (stand, wander, walk a route),
// whether they stand in the way, whether they want everything collected first, and what happens once the player has
// heard them: walk to a new spot (l.walk), follow the player, leave, say something new (l.afterSay), and the goal's
// own triggers (a message, pieces appearing or disappearing, finishing the scene: l.fin true for a friend).
function friendHTML(l) {
  const beh = l.beh === "wander" || l.beh === "patrol" ? l.beh : "stand", n = l.path ? l.path.length : 0, wn = l.walk ? l.walk.length : 0, moves = !!l.then;
  const scenes = P.scenes ? P.scenes.filter((r) => r.id !== P.sceneId) : [], drawing = (k) => routeMode && routeKey === k;
  let h = `<div class="q"><label for="iSay">What do they say?</label><textarea id="iSay" maxlength="1200" rows="4" placeholder="${esc(tr("Hello! Have you seen my lost spools?\nThe Storyvores took them.\nPlease bring them back!"))}">${esc(l.say || "")}</textarea><span class="hint">Each line is a new speech bubble. Players press Space (or tap) to hear the next one.</span></div>
    <div class="q"><label>How do they move?</label>${seg("iBeh", [["stand", "Stand still"], ["wander", "Wander about"], ["patrol", "Walk a route"]], beh)}`;
  if (beh === "patrol") h += `<div class="row" style="margin-top:6px"><button class="btn ${drawing("path") ? "" : "primary"}" id="iRoute">${drawing("path") ? tr("Drawing… click the map") : n ? tr("Add more stops") : tr("Draw their route")}</button>${n ? `<button class="btn" id="iClearRoute">${esc(tr("Clear route"))}</button>` : ""}</div><span class="hint">${n ? esc(tr("They stroll there and back, and stop to chat when the player comes close.")) : esc(tr("Click the map to add stops."))}</span>`;
  h += `</div><div class="q"><label><input type="checkbox" id="iBlock" ${l.block ? "checked" : ""}> Stands in the way</label><span class="hint">Players can't walk through them. With “Walk to a new spot” below, they step aside once you've talked: a gatekeeper.</span></div>
    <div class="q"><label><input type="checkbox" id="iNeed" ${l.need ? "checked" : ""}> Wants everything collected first</label>`;
  if (l.need) h += `<textarea id="iNeedSay" maxlength="300" placeholder="${esc(tr("Bring me all the spools and I'll help you."))}">${esc(l.needSay || "")}</textarea><span class="hint">What they say until the player has found everything in this scene. Then they say their words above.</span>`;
  else h += `<span class="hint">A quest: they only help once the player has found everything to collect in this scene.</span>`;
  h += `</div><div class="q gtrig ftrig"><label>After talking to them…</label><span class="hint">Once the player has heard their last bubble. Tick everything that should happen.</span>
    <label class="gopt"><input type="checkbox" id="ftMove" ${moves ? "checked" : ""}> They move</label>`;
  if (moves) {
    h += `<div class="gsub">${seg("ftThen", [["walk", "Walk to a new spot"], ["follow", "Follow the player"], ["leave", "Leave"]], l.then)}`;
    if (l.then === "walk") h += `<div class="row" style="margin-top:6px"><button class="btn ${drawing("walk") ? "" : "primary"}" id="iWalkRoute">${drawing("walk") ? tr("Drawing… click the map") : wn ? tr("Add more stops") : tr("Show where they go")}</button>${wn ? `<button class="btn" id="iWalkClear">${esc(tr("Clear stops"))}</button>` : ""}</div><span class="hint">${wn ? esc(tr("They walk past each stop and stay at the ⚑. Drag a stop to move it.")) : esc(tr("Click the map where they should walk to. Add stops to walk them round corners."))}</span>`;
    if (l.then === "follow") h += `<span class="hint">They tag along behind the player, even into other scenes. A companion!</span>`;
    if (l.then === "leave") h += `<span class="hint">They wave goodbye and vanish in a puff.</span>`;
    h += `</div>`;
  }
  h += `<label class="gopt"><input type="checkbox" id="ftAfterOn" ${l.afterSay != null ? "checked" : ""}> They say something new</label>`;
  if (l.afterSay != null) h += `<div class="gsub"><textarea id="ftAfter" maxlength="300" placeholder="${esc(tr("Thank you! The bridge is safe now."))}">${esc(l.afterSay)}</textarea><span class="hint">What they say whenever the player comes back.</span></div>`;
  h += `<label class="gopt"><input type="checkbox" id="gtMsgOn" ${l.msg != null ? "checked" : ""}> Show a message</label>`;
  if (l.msg != null) h += `<div class="gsub"><textarea id="gtMsg" maxlength="200" placeholder="${esc(tr("A secret path opens…"))}">${esc(l.msg)}</textarea></div>`;
  h += `<label class="gopt"><input type="checkbox" id="gtShowOn" ${l.show ? "checked" : ""}> Make things appear</label>`;
  if (l.show) h += `<div class="gsub"><span class="hint">Ticked pieces are hidden when the game starts and pop in once the player has talked to them: a reward, a portal, more to collect.</span>${trigPicks(l, "show")}</div>`;
  h += `<label class="gopt"><input type="checkbox" id="gtHideOn" ${l.hide ? "checked" : ""}> Make things disappear</label>`;
  if (l.hide) h += `<div class="gsub"><span class="hint">Ticked pieces vanish once the player has talked to them: a gate opens, the rocks roll away.</span>${trigPicks(l, "hide")}</div>`;
  h += `<label class="gopt"><input type="checkbox" id="gtFin" ${l.fin === true ? "checked" : ""}> Finish this scene</label>`;
  if (l.fin === true) h += `<div class="gsub"><label for="gtTo">Then</label><select id="gtTo" class="sel"><option value="">${esc(tr("What “How this scene ends” says"))}</option><option value="win" ${l.goTo === "win" ? "selected" : ""}>${esc(tr("Win the game"))}</option>${scenes.map((r) => `<option value="${esc(r.id)}" ${l.goTo === r.id ? "selected" : ""}>${esc(tr("Go to {name}", { name: sceneName(r) }))}</option>`).join("")}</select></div>`;
  return h + `</div>`;
}
function bindFriend(l) {
  const on = (id, fn) => { const e = $(id); if (e) e.onchange = (ev) => { snap(); fn(ev.target); renderInspector(); redraw(); markDirty(); }; };
  const text = (id, fn) => { const e = $(id); if (e) { e.onfocus = () => snap(); e.oninput = (ev) => { fn(ev.target.value); redraw(); markDirty(); }; } };
  on("iBlock", (t) => { if (t.checked) l.block = true; else delete l.block; });
  on("iNeed", (t) => { if (t.checked) l.need = true; else { delete l.need; } });
  on("ftMove", (t) => { if (t.checked) { l.then = "walk"; if (!(l.walk && l.walk.length)) { routeMode = true; routeKey = "walk"; $("routebar").classList.add("on"); setTool("move"); syncRoute(); } } else { delete l.then; if (routeKey === "walk") setRouteMode(false); } });
  on("ftAfterOn", (t) => { if (t.checked) l.afterSay = l.afterSay || ""; else delete l.afterSay; });
  text("iNeedSay", (v) => { l.needSay = v; }); text("ftAfter", (v) => { l.afterSay = v; });
  bindSeg("ftThen", (v) => { snap(); l.then = v; if (v !== "walk" && routeKey === "walk") setRouteMode(false); refresh(); if (v === "walk" && !(l.walk && l.walk.length)) setRouteMode(true, "walk"); });
  if ($("iWalkRoute")) $("iWalkRoute").onclick = () => setRouteMode(!(routeMode && routeKey === "walk"), "walk");
  if ($("iWalkClear")) $("iWalkClear").onclick = () => { snap(); l.walk = []; refresh(); syncRoute(); };
  bindGoal(l, true);
}
function bindGoal(l, friend) {
  const on = (id, fn) => { const e = $(id); if (e) e.onchange = (ev) => { snap(); fn(ev.target); renderInspector(); redraw(); markDirty(); }; };
  on("gtFin", (t) => { if (friend) { if (t.checked) l.fin = true; else delete l.fin; } else if (t.checked) delete l.fin; else l.fin = false; });
  on("gtTo", (t) => { if (t.value) l.goTo = t.value; else delete l.goTo; });
  on("gtMsgOn", (t) => { if (t.checked) l.msg = l.msg || ""; else delete l.msg; });
  on("gtShowOn", (t) => { if (t.checked) l.show = l.show || []; else delete l.show; });
  on("gtHideOn", (t) => { if (t.checked) l.hide = l.hide || []; else delete l.hide; });
  if ($("gtMsg")) { $("gtMsg").onfocus = () => snap(); $("gtMsg").oninput = (e) => { l.msg = e.target.value; markDirty(); }; }
  for (const c of document.querySelectorAll(".gpick input")) c.onchange = () => {
    snap(); const k = c.dataset.k, id = c.dataset.id, L = (l[k] = (l[k] || []).filter((x) => x !== id)); if (c.checked) L.push(id); renderInspector(); redraw(); markDirty();
  };
}
// which goals bring a piece in, or take it away
const goalsFor = (o, k) => P.layers.filter((g) => (roleOf(g) === "goal" || roleOf(g) === "friend") && (g[k] || []).includes(o.id));

// ---------- how a character moves: the game's own idle, walk, run, attack and defeat ----------
const MOVE_NAMES = { idle: "Idle", walk: "Walk", run: "Run", attack: "Attack", defeat: "Defeat" };
let movePrev = { st: "idle", t0: 0, raf: 0 };
// The moves this character really makes in this role, as the game plays them.
function movesOf(a, role) {
  const st = A.actsOf(a), kind = A.kindOf(a);
  const keep = role === "friend" ? ["idle", "walk"] : role === "enemy" && kind === "ink" ? ["idle", "walk", "attack", "defeat"] : role === "enemy" && kind === "vore" ? ["idle", "walk", "run", "attack"] : ["idle", "walk", "run", "attack", "defeat"];
  return keep.filter((k) => st.includes(k));
}
// A little window at the top of the Inspector that plays the character's moves one after another. Just to look at.
function movesDisplay(a, l, role) {
  if (!(role === "player" || role === "enemy" || role === "friend") || !a || !a.act) return "";
  if (movesOf(a, role).length < 1) return "";
  return `<canvas id="iMoves" class="moves" width="280" height="130" title="${esc(tr("The moves from the Threadbare game"))}"></canvas>`;
}
function movesHTML(a, l, role) {
  const kind = A.kindOf(a), states = A.actsOf(a); let html = "";
  if (role === "enemy" && kind === "ink" && A.ink) {
    html += `<div class="q"><label><input type="checkbox" id="iThrows" ${l.throws ? "checked" : ""}> Throws ink at the player</label><span class="hint">Like in Threadbare: it stops, winds up and throws a blob of ink. Players press <b>Space</b> to send the ink back, and ink sent back knocks the InkDrinker out.</span></div>`;
    if (l.throws) html += `<div class="q"><label>How often?</label>${seg("iEvery", [["3", "Every 3 s"], ["5", "Every 5 s"], ["8", "Every 8 s"]], String(l.throwEvery || 5))}</div>
      <div class="q"><label>Ink colour</label>${seg("iInkCol", [["own", "Its own"], ["magenta", "Magenta"], ["cyan", "Cyan"], ["gold", "Yellow"]], l.inkColour || "own")}</div>
      <div class="q"><label><input type="checkbox" id="iFollow" ${l.inkFollow ? "checked" : ""}> The ink follows the player</label><span class="hint">It curves after the player, as in the game's ink combat.</span></div>
      <div class="q"><label><input type="checkbox" id="iInkAny" ${l.inkAny ? "checked" : ""}> Ink sent back knocks out any enemy</label><span class="hint">Deflect the ink into a patrolling Storyvore, a MemoryMoth or another InkDrinker to knock it out. Storyvores have no fall in Threadbare, so they're splashed and fade away.</span></div>
      <div class="q"><label>Ink bounces off</label><div class="inkoff">${[["obj", "Objects"], ["water", "Water"], ["cliff", "Cliffs"], ["fence", "Fences"]].map(([k, n]) => `<label><input type="checkbox" data-k="${k}" ${!l.inkOff || l.inkOff[k] !== false ? "checked" : ""}> ${n}</label>`).join("")}</div><span class="hint">Ticked: the ink bounces off it with a splat. Unticked: the ink flies over it. The edge of the world always bounces it back.</span></div>`;
  }
  if (role === "enemy" && states.includes("defeat")) html += `<div class="q"><label><input type="checkbox" id="iBeat" ${l.beat === false ? "" : "checked"}> The player can beat it with Space</label><span class="hint">Like in Threadbare, a repel up close knocks it out of the game.</span></div>`;
  else if (role === "enemy" && kind === "vore") html += `<p class="hint" style="margin:-4px 0 0">Storyvores can't be beaten, just like in Threadbare. Sneak past!</p>`;
  return html;
}
function startMoves(a, l, role) {
  cancelAnimationFrame(movePrev.raf); movePrev.fit = null; const cv = $("iMoves"); if (!cv) return; movePrev.t0 = performance.now();
  const x = cv.getContext("2d"); x.imageSmoothingEnabled = false;
  const seq = movesOf(a, role).map((k) => { const f = A.actFrames(a, k), tot = f ? f.d.reduce((p, q) => p + q, 0) : 1; return { k, f, tot, len: f && f.loop ? Math.max(1.8, tot * 2) : tot + 0.9 }; }).filter((m) => m.f);
  const cycle = seq.reduce((p, m) => p + m.len, 0); if (!cycle) return;
  const throwsInk = role === "enemy" && A.kindOf(a) === "ink" && l.throws && A.ink;
  const fit = seq.reduce((m, s2) => ({ up: Math.max(m.up, s2.f.oy), down: Math.max(m.down, s2.f.h - s2.f.oy) }), { up: 0, down: 0 });
  (function frame(now) {
    if (!cv.isConnected) return; movePrev.raf = requestAnimationFrame(frame);
    let t = ((now - movePrev.t0) / 1000) % cycle, m = seq[0];
    for (const s2 of seq) { if (t < s2.len) { m = s2; break; } t -= s2.len; }
    const f = m.f; let u = t, i = 0;
    if (!f.loop && u >= m.tot) i = f.f.length - 1; else { u = u % m.tot; while (i < f.d.length - 1 && u >= f.d[i]) { u -= f.d[i]; i++; } }
    x.clearRect(0, 0, cv.width, cv.height);
    const sc = Math.min(1.3, (cv.height - 12) / (fit.up + fit.down)), ox = cv.width / 2, oy = 6 + fit.up * sc, flip = !!l.flip;
    x.save(); x.translate(ox, oy); x.scale(flip ? -sc : sc, sc); const [fx, fy] = f.f[i]; x.drawImage(f.img, fx, fy, f.w, f.h, -f.ox, -f.oy, f.w, f.h); x.restore();
    if (throwsInk && m.k === "attack" && t > m.tot * 0.6) previewInk(x, a, l, t - m.tot * 0.6, ox, oy, sc, flip, cv.width);
    const name = tr(MOVE_NAMES[m.k] || m.k); x.font = "800 12px Inter, system-ui, sans-serif"; const w = x.measureText(name).width + 14;
    x.fillStyle = "rgba(22,28,46,.6)"; x.beginPath(); x.roundRect ? x.roundRect(8, 8, w, 20, 10) : x.rect(8, 8, w, 20); x.fill(); x.fillStyle = "#fff"; x.fillText(name, 15, 22);
  })(movePrev.t0);
}

// The ink in the preview: the blob leaves the hand, drips its trail and splats at the edge, as in the game.
const inkTintCache = new Map();
function inkTinted(im, sx, sy, w, h, rgb) {
  const k = [im.src, sx, sy, rgb].join(); if (inkTintCache.has(k)) return inkTintCache.get(k);
  const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
  x.drawImage(im, sx, sy, w, h, 0, 0, w, h); x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = "destination-in"; x.drawImage(im, sx, sy, w, h, 0, 0, w, h); inkTintCache.set(k, c); return c;
}
function previewInk(x, a, l, t, ox, oy, sc, flip, W) {
  const T = window.TBInkTint || {}, own = a.act.set.replace(/^ink_/, ""), tint = (T[l.inkColour && l.inkColour !== "own" ? l.inkColour : own] || [70, 151, 172]).join(",");
  const dir = flip ? -1 : 1, mx = ox + dir * (131 - a.act.ax) * sc, my = oy + (95 - a.act.ay) * sc, v = 100 * sc;
  const edge = dir > 0 ? W - 14 : 14, tEdge = Math.abs(edge - (mx + dir * 20 * sc)) / v, bx = mx + dir * (20 * sc + v * Math.min(t, tEdge));
  x.save(); x.imageSmoothingEnabled = false;
  for (let k = 0; k < Math.floor(Math.min(t, tEdge) * 3); k++) { const age = t - k / 3; if (age > 1) continue; const px = mx + dir * (20 * sc + v * (k / 3)) - dir * 40 * sc; /* trail droplets, falling */
    x.drawImage(inkTinted(A.ink.part, 0, Math.min(4, Math.floor(age * 5)) * 32, 32, 32, tint), px - 16 * sc, my + 49 * age * age * sc - 16 * sc, 32 * sc, 32 * sc); }
  if (t < tEdge) { x.translate(bx, my); x.scale(dir * sc, sc); x.drawImage(inkTinted(A.ink.blob, 0, (Math.floor(t * 10) % 6) * 64, 64, 64, tint), -35, -32); }
  else if (t - tEdge < 0.8) x.drawImage(inkTinted(A.ink.splat, Math.floor((t - tEdge) * 10) * 32, 0, 32, 32, tint), edge - 16 * sc, my - 16 * sc, 32 * sc, 32 * sc);
  x.restore();
}

// ---------- header, names and mood ----------
function syncHeader() { $("teamName").textContent = P.team || "?"; $("gameName").textContent = P.title || tr("Untitled game"); $("sTime").value = P.time; $("sWeather").value = P.weather; if ($("sRegion").options.length) $("sRegion").value = P.region || "standard"; syncVoid(); }
const TIMES = [["dawn", "Dawn"], ["morning", "Morning"], ["midday", "Midday"], ["afternoon", "Afternoon"], ["golden", "Golden hour"], ["dusk", "Dusk"], ["night", "Night"]];
const WEATHER = [["clear", "Clear"], ["cloudy", "Cloudy"], ["fog", "Fog"], ["rain", "Rain"], ["snow", "Snow"], ["fireflies", "Fireflies"], ["petals", "Petals"]];
for (const [k, n] of TIMES) $("sTime").add(new Option(n, k)); for (const [k, n] of WEATHER) $("sWeather").add(new Option(n, k));
$("sTime").onchange = () => { snap(); P.time = $("sTime").value; redraw(); };
$("sWeather").onchange = () => { snap(); P.weather = $("sWeather").value; redraw(); };
$("sRegion").onchange = () => { snap(); P.region = $("sRegion").value; P._tc = null; redraw(); };
function fillRegions() { const s = $("sRegion"); s.innerHTML = ""; const N = A.regionNames, order = ["standard", "inkwell", "sunspun_pale", "weavewatch_wale", "drowsy_downs"]; for (const k of [...order, ...Object.keys(N).filter((k) => !order.includes(k))]) if (N[k]) s.add(new Option(N[k], k)); }
const modal = (id, on) => $(id).classList.toggle("on", on);
$("teamChip").onclick = () => { $("nTeam").value = P.team; $("nTitle").value = P.title; modal("mName", true); setTimeout(() => $("nTeam").focus(), 30); };
$("nCancel").onclick = () => modal("mName", false);
$("nSave").onclick = () => { snap(); P.team = $("nTeam").value.trim(); P.title = $("nTitle").value.trim(); syncHeader(); renderInspector(); modal("mName", false); };
function showTab(t) { for (const [b, p, k] of [["tAdd", "pAdd", "add"], ["tGround", "pGround", "ground"], ["tMake", "pMake", "make"]]) { $(b).classList.toggle("on", t === k); $(p).classList.toggle("on", t === k); } if (t === "make") makersInit(); if (t === "ground") setTool("paint"); else if (tool === "paint") setTool("move"); } /* the Tiles tab is for painting */
$("tAdd").onclick = () => showTab("add"); $("tGround").onclick = () => showTab("ground"); $("tMake").onclick = () => showTab("make");
const menu = $("menu"); $("bMenu").onclick = (e) => { e.stopPropagation(); menu.classList.toggle("on"); }; addEventListener("click", () => menu.classList.remove("on"));
$("mHelp").onclick = () => modal("helpBox", true); $("hClose").onclick = () => modal("helpBox", false);
$("mVillage").onclick = () => { const a = document.createElement("a"); a.href = (window.TBDev && window.TBDev.village) || "village.html"; /* Dev mode has its own Village */ a.target = "_blank"; a.rel = "noopener"; a.click(); };

// ---------- narrow windows: the side panels slide in and out ----------
const narrowR = () => matchMedia("(max-width:1240px)").matches, narrowL = () => matchMedia("(max-width:820px)").matches;
function drawer(side, on) { document.body.classList.toggle(side === "l" ? "lOpen" : "rOpen", on); }
$("lOpen").onclick = () => drawer("l", !document.body.classList.contains("lOpen")); $("lClose").onclick = () => drawer("l", false);
$("rOpen").onclick = () => drawer("r", !document.body.classList.contains("rOpen")); $("rClose").onclick = () => drawer("r", false);
// ---------- tips ----------
const TIPS = ["<b>Tip:</b> press <b>Play</b> often. Try it, change it, try it again.", "<b>Tip:</b> give a friend something to say. It's a great place to tell your story.", "<b>Tip:</b> a friend who “Stands in the way” and then “Walks to a new spot” makes a gatekeeper.", "<b>Tip:</b> a friend can follow the player into the next scene. Try a companion!", "<b>Tip:</b> give the player the grappling hook, then put Pins across a river. Needles let the thread turn corners.", "<b>Tip:</b> hide a Power-up somewhere tricky. Players can't use the grappling hook until they find it!", "<b>Tip:</b> a patrolling enemy walks there and back. Make players time their run.",
  "<b>Tip:</b> paint water or cliffs to make the player go the long way round.", "<b>Tip:</b> the Void blocks the way, or can unweave the player (Tiles tab). Use it carefully!", "<b>Tip:</b> try Dusk or Night in the Tiles tab, with fireflies.", "<b>Tip:</b> click anything in your world to change what it is.",
  "<b>Tip:</b> make your own character in the Tools tab.", "<b>Tip:</b> swap seats with your partner every 10 minutes."];
let tipI = 0; function nextTip() { $("tip").innerHTML = TIPS[tipI++ % TIPS.length]; } nextTip(); setInterval(nextTip, 14000);

// ---------- keyboard ----------
addEventListener("keydown", (e) => {
  const tag = (e.target.tagName || "").toLowerCase(); if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (document.querySelector(".modal.on")) { if (e.key === "Escape") document.querySelectorAll(".modal.on").forEach((m) => { if (m.id !== "mWelcome") m.classList.remove("on"); }); return; }
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (game) { if (k === "escape") stopGame(); return; }
  if (mod && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === "y") { e.preventDefault(); redo(); return; }
  if (k === "p") { startGame(); return; }
  if (k === "delete" || k === "backspace") { e.preventDefault(); removeSel(); return; }
  if (k === "escape") { if (routeMode) setRouteMode(false); else select(null); return; }
  if (k === "f") { flipSel(); return; }
  if (k === "v") setTool("move"); if (k === "b") { setTool("paint"); showTab("ground"); } if (k === "l") setLabels(!showLabels);
  const l = selected(); if (k.startsWith("arrow") && l) { e.preventDefault(); snap(); const s = e.shiftKey ? 32 : 4, d = { arrowleft: [-s, 0], arrowright: [s, 0], arrowup: [0, -s], arrowdown: [0, s] }[k]; l.x += d[0]; l.y += d[1]; if (l.path) l.path = l.path.map(([x, y]) => [x + d[0], y + d[1]]); refresh(); }
});

// ---------- play ----------
async function startGame() {
  if (game) return stopGame(); if (!P || !A) return;
  if (!allLayers().some((l) => roleOf(l) === "player")) { toast("Add a player first: pick Player in the Assets tab."); showTab("add"); addRole = "player"; libPath = []; renderRoles(); renderLibrary(); return; }
  setRouteMode(false);
  const pkg = window.TBPack.build(P, A, { dataURLs: false }); await window.TBPlay.load(pkg);
  $("playwrap").classList.add("on"); $("bPlay").textContent = "■ Stop"; $("bPlay").classList.add("stop");
  game = window.TBPlay.create($("playcv"), pkg, { mode: "play", lang: window.TBi18n && window.TBi18n.lang, start: P.scenes ? sceneIndex() : 0,
    onScene: (i) => { playingAt = i; renderScenes(); const t = $("scenebar").querySelector(".stab.playing"); if (t) t.scrollIntoView({ block: "nearest", inline: "nearest" }); } }); renderScenes(); /* the first scene was entered before the game was ready */ /* plays from the scene being worked on */ $("playcv").focus && $("playcv").focus();
}
function stopGame() { if (!game) return; game.stop(); game = null; playingAt = -1; renderScenes(); $("playwrap").classList.remove("on"); $("bPlay").textContent = "▶ Play"; $("bPlay").classList.remove("stop"); redraw(); }
$("bPlay").onclick = () => (game ? stopGame() : startGame());

// ---------- download and send ----------
const fileBase = () => ((P.team || "team") + "-" + (P.title || "game")).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "threadbare-game";
async function saveFile(name, blob) {
  if (downloads) { try { await downloads.save({ filename: name, data: blob }); return true; } catch (e) { return false; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
}
async function gameHTML() { const pkg = window.TBPack.build(P, A, { dataURLs: true }); return window.TBPack.toHTML(pkg, { project: serial() }); } /* the project goes in too, so the game can be remixed */
// The whole game as a Threadbare StoryQuest folder, to unzip into the Threadbare project and keep building in Godot.
async function godotProject() {
  if (game) stopGame();
  const v = (document.querySelector('script[src*="godot.js"]') || { src: "" }).src.split("v=")[1] || "";
  const out = await window.TBGodot.questZip(P, A, { projectJSON: JSON.stringify(serial()), v });
  return out;
}
$("mGodot").onclick = async () => {
  try { toast("Making your Godot project…", 8000); const out = await godotProject(); await saveFile(out.name + "_threadbare_storyquest.zip", out.blob);
    toast("Saved. Unzip it into the Threadbare project and open it in Godot 4.7. The README inside shows how.", 6000); }
  catch (e) { toast("Couldn't make the Godot project: " + (e.message || e)); }
};
$("mDownload").onclick = async () => { try { toast("Packing your game…"); const html = await gameHTML(); await saveFile(fileBase() + ".html", new Blob([html], { type: "text/html" })); toast("Saved. Open the file in any browser to play."); } catch (e) { toast("Couldn't pack the game: " + (e.message || e)); } };
$("bSend").onclick = () => {
  if (game) stopGame();
  const t = window.TBPack.thumbnail(P, A, 900), sc = $("sendThumb"); sc.width = t.width; sc.height = t.height; sc.getContext("2d").drawImage(t, 0, 0);
  $("sendCheck").innerHTML = checklist().replace('<div class="check">', "").replace(/<\/div>$/, ""); $("sendCheck").className = "check";
  $("sTitle").textContent = `Send “${P.title || "your game"}” to the village`; $("sendMsg").textContent = P.team ? `It goes in as team ${P.team}. You can keep building and send again later.` : "Add a team name first (click the name at the top).";
  $("sGo").disabled = !P.team; $("sGo").textContent = "Send it!"; $("sendClash").hidden = true; modal("mSend", true);
  if (P.team) villageCheck();
};
// ---------- names in the village ----------
// No two games in the village share a name, and no two teams do: the village and its hearts go by them. This computer
// remembers what it has sent, so sending the same game again (or another game by the same team) is never a clash.
const SENT = "tb_sent", villageKey = (team, title) => nameKey(team) + "|" + nameKey(title || "Untitled game");
const sentLog = () => { try { return JSON.parse(localStorage.getItem(SENT) || "{}") || {}; } catch (e) { return {}; } };
function rememberSent(out) {
  const s = sentLog(), r = s[P.id] || (s[P.id] = { ids: [], keys: [], teams: [] });
  if (out && out.id) r.ids.push(String(out.id)); r.keys.push(villageKey(P.team, P.title)); r.teams.push(nameKey(P.team));
  try { localStorage.setItem(SENT, JSON.stringify(s)); } catch (e) { }
}
function freeVillageName(base, taken) { base = base.trim().replace(/\s+\d+$/, "") || base; for (let n = 2; ; n++) if (!taken.has(nameKey(base + " " + n))) return base + " " + n; }
let checking = null;
async function villageCheck() {
  if (checking) return checking;
  return (checking = (async () => {
    let list = null; try { list = await window.TBPack.list(); } catch (e) { return true; } /* no answer: the send itself will say so */
    if (!list) return true;
    const log = sentLog(), mine = log[P.id] || { ids: [], keys: [] }, all = Object.values(log);
    const ours = (m, recs) => recs.some((r) => (r.ids || []).includes(String(m.id)) || (r.keys || []).includes(villageKey(m.team, m.title)));
    const otherGames = list.filter((m) => !ours(m, [mine])), otherTeams = list.filter((m) => !ours(m, all) && !all.some((r) => (r.teams || []).includes(nameKey(m.team))));
    const titles = new Set(otherGames.flatMap((m) => [nameKey(m.title || "Untitled game"), nameKey(tr(m.title || "Untitled game"))])), teams = new Set(otherTeams.map((m) => nameKey(m.team)));
    const msgs = []; let changed = false;
    if (P.team && teams.has(nameKey(P.team))) { const was = P.team; P.team = freeVillageName(was, teams); changed = true;
      msgs.push(tr("Another team in the village is already called “{v}”. Every team needs its own name, so yours is now {name}.", { v: was, name: P.team })); }
    const myTitle = P.title || tr("Untitled game");
    if (titles.has(nameKey(myTitle)) || titles.has(nameKey(P.title || "Untitled game"))) { const was = myTitle; P.title = freeVillageName(was, titles); changed = true;
      msgs.push(tr("Another game in the village is already called “{v}”. Every game needs its own name, so yours is now {name}.", { v: was, name: P.title })); }
    if (changed) { snap(); syncHeader(); renderInspector(); markDirty();
      $("sTitle").textContent = `Send “${P.title || "your game"}” to the village`; $("sendMsg").textContent = `It goes in as team ${P.team}. You can keep building and send again later.`;
      $("sendClash").innerHTML = msgs.map(esc).join("<br>") + "<br><span>" + esc(tr("You can change it by clicking the name at the top.")) + "</span>"; $("sendClash").hidden = false; toast(msgs.join(" "), 6000); }
    return !changed;
  })().finally(() => { checking = null; }));
}
$("sCancel").onclick = () => modal("mSend", false);
$("sGo").onclick = async () => {
  const go = $("sGo"); go.disabled = true; go.textContent = "Sending…"; let html;
  go.textContent = "Checking the village…"; if (!(await villageCheck())) { go.disabled = false; go.textContent = "Send it!"; return; } /* a name was taken: show the new one before sending */
  go.textContent = "Sending…";
  try { html = await gameHTML(); } catch (e) { go.disabled = false; go.textContent = "Send it!"; $("sendMsg").textContent = "Couldn't pack the game: " + (e.message || e); return; }
  try {
    const out = await window.TBPack.send(html, { team: P.team, title: P.title }); rememberSent(out); go.textContent = "Sent!";
    $("sendMsg").innerHTML = out && out.held ? "<b>Your game is sent!</b> A facilitator will take a quick look before it shows in the village. A copy is also saved on this computer." : "<b>Your game is in the village!</b> Everyone can play it on the big screen. A copy is also saved on this computer.";
    saveFile(fileBase() + ".html", new Blob([html], { type: "text/html" }));
    setTimeout(() => { modal("mSend", false); go.disabled = false; go.textContent = "Send it!"; }, 3500);
  } catch (e) {
    go.disabled = false; go.textContent = "Try again";
    const notSet = e.message === "not-set-up", ok = await saveFile(fileBase() + ".html", new Blob([html], { type: "text/html" }));
    $("sendMsg").innerHTML = (notSet ? "Sending isn't switched on in this copy." : "The village didn't answer, so the internet may be down.") + (ok ? " <b>We saved your game on this computer</b>: ask a facilitator to collect it." : " Ask a facilitator for help.");
  }
};

// ---------- new game, welcome and the example ----------
function confirmDialog(title, text, yes) { $("cTitle").textContent = title; $("cText").textContent = text; modal("mConfirm", true); $("cYes").onclick = () => { modal("mConfirm", false); yes(); }; }
$("cNo").onclick = () => modal("mConfirm", false);
$("mNew").onclick = () => confirmDialog("Start a new game?", "This clears the game on this computer so the next team can start fresh. Send or download it first if you want to keep it.", () => { try { localStorage.removeItem(STORE); } catch (e) { } P = blankProject(); undoStack = []; redoStack = []; sel = null; P._tc = null; syncHeader(); renderScenes(); refresh(); welcome(); });
function welcome() { $("wTeam").value = ""; $("wTitle").value = ""; modal("mWelcome", true); setTimeout(() => $("wTeam").focus(), 50); }
function startFrom(example) {
  const team = $("wTeam").value.trim(), title = $("wTitle").value.trim();
  if (!team) { $("wTeam").focus(); $("wTeam").style.borderColor = "#e54b4b"; toast("Make up a team name first."); return; }
  P = example ? exampleProject() : blankProject(); if (!example) { const pl = { id: uidOf(), type: "sprite", asset: firstOf(QUICK.player), x: 260, y: 470, flip: false, scale: 1, opacity: 1, role: "player", speed: "normal" }; if (pl.asset) P.layers.push(pl); }
  P.team = team; P.title = title || (example ? tr("The Lost Spools") : ""); P._tc = null; undoStack = []; redoStack = []; sel = null;
  modal("mWelcome", false); syncHeader(); renderScenes(); refresh(); saveLocal(); toast(example ? "Here's a small game to change. Press Play to try it!" : "Your player is ready. Add more in the Assets tab.", 3400);
}
$("wExample").onclick = () => startFrom(true); $("wBlank").onclick = () => startFrom(false);
$("wTeam").onkeydown = (e) => { if (e.key === "Enter") $("wTitle").focus(); }; $("wTitle").onkeydown = (e) => { if (e.key === "Enter") startFrom(false); };
const firstOf = (keys) => { for (const k of keys) if (A.get("game:" + k)) return "game:" + k; return null; };
function exampleProject() {
  const p = blankProject(), T = p._T, C = CELL; p.abilities = ["repel"]; /* the example's enemies can be blown away */
  p.time = "golden"; p.intro = tr("The Storyvores have scattered the village's spools. Find all three and bring them home to the cottage."); p.winText = tr("Home at last, and the village can start stitching again!"); p.win = "both";
  for (let x = 0; x < 24; x++) for (let y = 6; y <= 7; y++) T.set("path", x, y, 2); /* a dirt road across the middle */
  for (let x = 9; x <= 13; x++) for (let y = 0; y <= 4; y++) T.set("water", x, y, 1); /* a pond at the top */
  for (let x = 14; x <= 17; x++) for (let y = 10; y <= 13; y++) T.set("water", x, y, 1); /* and a stream at the bottom */
  for (let y = 10; y <= 13; y++) T.set("bridge", 15, y, 1);
  for (let x = 2; x <= 6; x++) for (let y = 10; y <= 12; y++) T.set("meadow", x, y, 1);
  const L = (key, x, y, extra = {}) => { const id = "game:" + key; if (!A.get(id)) return; p.layers.push({ id: uidOf(), type: "sprite", asset: id, x, y, flip: false, scale: 1, opacity: 1, role: "scenery", ...extra }); };
  L("weaver_blue", 2 * C, 7 * C + 20, { role: "player", speed: "normal" });
  L("townie_44", 5 * C, 5 * C + 30, { role: "friend", say: tr("Oh, thank goodness! The Storyvores took our spools. One is by the pond, one by the stream, and one past the guard. Watch out!") });
  const vk = A.get("game:en_Storyvore_Blue_Idle") ? "en_Storyvore_Blue_Idle" : "vore_blue";
  L(vk, 11 * C, 6 * C + 40, { role: "enemy", beh: "patrol", speed: "normal", range: 3, path: [[11 * C, 9 * C + 30]] });
  const ik = A.get("game:en_InkDrinker_Purple_Idle") ? "en_InkDrinker_Purple_Idle" : "ink_purple";
  L(ik, 19 * C, 4 * C, { role: "enemy", beh: "chase", speed: "slow", range: 3 });
  L("spool", 8 * C, 3 * C, { role: "item" }); L("spool", 15 * C + 32, 9 * C + 10, { role: "item" }); L("spool", 20 * C, 11 * C, { role: "item" });
  L("house_1", 21 * C + 20, 6 * C + 10, { role: "goal" });
  for (const [k, x, y] of [["tree_green", 1, 2], ["tree_blue", 3, 1], ["tree_purple", 15, 2], ["tree_yellow", 23, 2], ["tree_green", 7, 12], ["tree_blue", 22, 13], ["bush", 6, 3], ["rock", 18, 8], ["flower", 3, 11], ["flower", 5, 12], ["sign", 8, 7]]) L(k, x * C + 32, y * C + 50);
  return p;
}

// ---------- makers: Threadlings and houses ----------
const MK = { t: null, h: null, tOut: null, hOut: null, ready: false };
const TLABEL = { legs: "Legs", body: "Body", head: "Head", hair: "Hair", hat: "Hat", skin: "Skin", hairColour: "Hair colour", cloth: "Clothes" };
const partName = (k) => k.replace(/^townie-\w+?_0*(\d+).*$/, "Style $1");
function field(label, el) { const lb = document.createElement("label"); lb.textContent = label; return [lb, el]; }
function mkSelect(label, options, value, onchange, none) {
  const s = document.createElement("select"); if (none) s.add(new Option(none, ""));
  const groups = new Map();
  for (const [v, n, g] of options) { if (!g) { s.add(new Option(n, v)); continue; } if (!groups.has(g)) { const og = document.createElement("optgroup"); og.label = g; groups.set(g, og); s.appendChild(og); } groups.get(g).appendChild(new Option(n, v)); }
  s.value = value == null ? "" : value; s.onchange = () => onchange(s.value || null); return field(label, s);
}
function mkPreview(box, out, scale) {
  box.innerHTML = ""; if (!out) { box.textContent = "Nothing to show."; return; }
  const c = out.canvas, k = Math.max(1, Math.min(scale, Math.floor(140 / c.height))), v = document.createElement("canvas"); v.width = c.width * k; v.height = c.height * k;
  const x = v.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(c, 0, 0, v.width, v.height); box.appendChild(v);
}
function makersInit() {
  if (MK.ready || !A) return; MK.ready = true; const M = window.TBMakers;
  if (A.townie) { MK.t = M.randomThreadling(A.townie, Date.now() & 0xffffff); renderT(); } else $("tPrev").textContent = "The Threadling parts didn't load.";
  try { MK.h = M.randomHouse(A, (Date.now() >> 3) & 0xffffff, {}); renderH(); } catch (e) { $("hPrev").textContent = "The house parts didn't load."; }
  $("tRoll").onclick = () => { MK.t = M.randomThreadling(A.townie, (Math.random() * 1e9) | 0, { facing: MK.t.facing }); renderT(); };
  $("tFacing").onclick = () => { MK.t.facing = MK.t.facing === "right" ? "left" : "right"; renderT(); };
  $("hRoll").onclick = () => { MK.h = M.randomHouse(A, (Math.random() * 1e9) | 0, { flip: MK.h.flip }); renderH(); };
  /* one button: the piece goes in (a Threadling as a friend, a house as scenery) and is selected, so its role can be changed on the right */
  $("tAdd2").onclick = async () => { const id = await keepMade("threadling"); if (id) addAsset(id, "friend"); };
  for (const [k, v] of Object.entries(R.LIGHT_KINDS)) { const b = document.createElement("button"); b.id = "lightAdd_" + k; b.innerHTML = `<i style="background:${hexOf(v.c)};color:${hexOf(v.c)}"></i>${esc(v.name)}`; b.onclick = () => addLight(k); $("lightAdd").appendChild(b); }
  $("hAdd2").onclick = async () => { const id = await keepMade("house"); if (id) addAsset(id, "scenery"); };
  weaverInit();
}
function renderT() {
  const T = A.townie, o = window.TBMakers.threadlingOptions(T), t = MK.t, f = $("tFields"); f.innerHTML = "";
  const set = (k) => (v) => { t[k] = v; renderT(); };
  for (const k of ["legs", "body", "head", "hair"]) f.append(...mkSelect(TLABEL[k], o[k].map((v) => [v, partName(v)]), t[k], set(k)));
  f.append(...mkSelect("Hat", o.hat.map((v) => [v, partName(v)]), t.hat, set("hat"), "No hat"));
  for (const [k, list] of [["skin", o.skin], ["hairColour", o.hairColour], ["cloth", o.cloth]]) f.append(...mkSelect(TLABEL[k], list.map((v) => [v, v[0].toUpperCase() + v.slice(1)]), t[k], set(k)));
  MK.tOut = window.TBMakers.drawThreadling(T, A.townieSheet, t); mkPreview($("tPrev"), MK.tOut, 4);
}
// ---------- make a StoryWeaver ----------
const WVM = { spec: null, built: null, raf: 0 };
const WLABEL = { colour: "Colour", skin: "Skin", hair: "Hair" };
function weaverInit() {
  const M = window.TBMakers; if (!A.acts || !A.get("game:weaver_blue")) { $("wvPrev").textContent = tr("The StoryWeaver didn't load."); return; }
  WVM.spec = M.randomWeaver(Date.now() & 0xffffff); renderW();
  $("wvRoll").onclick = () => { WVM.spec = M.randomWeaver((Math.random() * 1e9) | 0); renderW(); };
  $("wvUse").onclick = () => { const id = keepWeaver(); if (id) addAsset(id, "player"); };
  $("wvFriend").onclick = () => { const id = keepWeaver(); if (id) addAsset(id, "friend"); };
}
function swatches(label, names, colours, value, onpick) {
  const row = document.createElement("div"); row.className = "swrow"; row.setAttribute("role", "radiogroup"); row.setAttribute("aria-label", tr(label));
  for (const n of names) { const b = document.createElement("button"); b.type = "button"; b.title = tr(n); b.setAttribute("aria-label", tr(n)); b.setAttribute("role", "radio"); b.setAttribute("aria-checked", n === value ? "true" : "false");
    b.style.background = "#" + colours[n]; if (n === value) b.className = "on"; b.onclick = () => onpick(n); row.appendChild(b); }
  const lb = document.createElement("label"); lb.textContent = tr(label) + ": " + tr(value); return [lb, row];
}
function renderW() {
  const M = window.TBMakers, o = M.weaverOptions(), w = WVM.spec, f = $("wvFields"), open = f.closest("details") && f.closest("details").open; f.innerHTML = "";
  const set = (k) => (v) => { w[k] = v; renderW(); };
  f.append(...swatches(WLABEL.colour, o.colour, o._colour, w.colour, set("colour")));
  f.append(...swatches(WLABEL.skin, o.skin, Object.fromEntries(o.skin.map((n) => [n, o._skin[n][0]])), w.skin, set("skin")));
  f.append(...swatches(WLABEL.hair, o.hair, o._hair, w.hair, set("hair")));
  WVM.built = M.buildWeaver(A.acts, A.actPages, w); weaverPreview();
}
// The preview plays the new StoryWeaver's idle, walk and repel in turn, as it will move in the game.
function weaverPreview() {
  const box = $("wvPrev"); let cv = box.querySelector("canvas"); if (!cv) { box.innerHTML = ""; cv = document.createElement("canvas"); cv.width = 220; cv.height = 196; box.appendChild(cv); }
  cancelAnimationFrame(WVM.raf); const W = WVM.built; if (!W) return; const g = cv.getContext("2d"), k = 2, P = [cv.width / 2 - 4, cv.height - 60], t0 = performance.now(), order = ["idle", "walk", "attack"];
  const tick = (now) => {
    WVM.raf = requestAnimationFrame(tick); if (!cv.isConnected || !cv.offsetParent) return;
    const t = Math.max(0, (now - t0) / 1000), stName = order[Math.floor(t / 2.4) % order.length], st = W.states[stName], len = st.d.reduce((a, b) => a + b, 0);
    let u = (t % 2.4) % (len + (st.loop ? 0 : 0.6)), i = 0; while (i < st.d.length - 1 && u >= st.d[i]) { u -= st.d[i]; i++; }
    const [fx, fy] = st.f[i]; g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false;
    g.drawImage(W.page, fx, fy, st.w, st.h, Math.round(P[0] + (st.tx - 96) * k), Math.round(P[1] + (st.ty - 96) * k), st.w * k, st.h * k);
  };
  WVM.raf = requestAnimationFrame(tick);
}
// Keeps the StoryWeaver in the game (only its choices), with a name of its own, and gives back its id.
function keepWeaver() {
  const spec = { ...WVM.spec }, id = wvId(spec);
  if (!A.get(id)) {
    const used = new Set([...A.items.values()].filter((i) => i.src === "made").map((i) => nameKey(i.name))); let n = 1; while (used.has(nameKey(tr("Our StoryWeaver") + " " + n))) n++;
    const name = tr("Our StoryWeaver") + " " + n; if (!registerWeaver(id, name, spec)) { toast(tr("The StoryWeaver didn't load.")); return null; }
    P.imports[id] = { name, kind: "weaver", spec }; libTree = null; renderLibrary(); markDirty();
  }
  return id;
}
function renderH() {
  const M = window.TBMakers, H = M.houseParts(A), h = MK.h, mat = h.material, f = $("hFields"); f.innerHTML = "";
  if (!libTree) libraryTree();
  const opts = (list) => (list || []).map((i) => [i.id, window.TBLibrary.nameOf(i).replace(/_/g, " ")]);
  const set = (k) => (v) => { h[k] = v; renderH(); };
  f.append(...mkSelect("House", opts(H.shells[mat]), h.shell, set("shell")));
  f.append(...mkSelect("Door", opts(H.doors[mat]), h.door, set("door")));
  f.append(...mkSelect("Window", opts(H.windows[mat]), h.window, set("window")));
  f.append(...mkSelect("Window box", opts(H.boxes), h.box, set("box"), "None"));
  f.append(...mkSelect("Ivy", opts(H.ivy), h.ivy, set("ivy"), "None"));
  MK.hOut = M.drawHouse(A, h); mkPreview($("hPrev"), MK.hOut, 2);
}
// ---------- StoryWeavers made in Tools: the game's own StoryWeaver, recoloured, with every one of its actions ----------
// Only the choices are kept in the game (P.imports[id].spec); the pictures are made again from them when it opens.
const wvId = (spec) => { const j = JSON.stringify(spec); let h = 0; for (let i = 0; i < j.length; i++) h = (h * 31 + j.charCodeAt(i)) | 0; return "made:weaver_" + (h >>> 0).toString(36); };
function registerWeaver(id, name, spec) {
  const base = A.get("game:weaver_blue"); if (!A.acts || !A.actPages || !base || !base.act) return null;
  const W = window.TBMakers.buildWeaver(A.acts, A.actPages, spec); if (!W) return null;
  W.page.src = id; /* tells this sheet apart from the others when the game's pictures are packed */
  const p = A.actPages.push(W.page) - 1, setId = id.replace(/^made:/, "made_");
  A.acts.sets[setId] = { name, kind: W.kind, origin: W.origin, states: Object.fromEntries(Object.entries(W.states).map(([k, st]) => [k, { ...st, p }])) };
  const st = A.acts.sets[setId].states.idle, [fx, fy] = st.f[0];
  const it = { id, src: "made", madeKind: "weaver", key: id.slice(5), name, display: name, cat: "StoryWeavers", folder: ["Generated", "StoryWeavers"], structure: false, frames: 1,
    img: W.page, x: fx, y: fy, w: st.w, h: st.h, ax: base.act.ax - st.tx, ay: base.act.ay - st.ty, act: { set: setId, rest: "idle", frame: 0, ax: base.act.ax, ay: base.act.ay }, spec };
  const f = A.actFrames(it, "idle"), d = f.d.slice();
  it.mo = { src: "a", f: f.f, w: f.w, h: f.h, ox: f.ox, oy: f.oy, d, total: d.reduce((x, y) => x + y, 0), ok: true, imgs: f.f.map(() => f.img) };
  A.items.set(id, it); return it;
}
async function registerImport(id, name, url, m = {}) {
  if (m.kind === "weaver") { if (!registerWeaver(id, name, m.spec)) throw new Error("no weaver"); return; }
  const img = new Image(); img.src = url; await img.decode();
  A.items.set(id, { id, src: "made", key: id.slice(id.indexOf(":") + 1), img, x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight, ax: m.ax != null ? m.ax : img.naturalWidth / 2, ay: m.ay != null ? m.ay : img.naturalHeight - 4, frames: 1, name, display: name, cat: m.kind === "upload" ? MY : m.kind === "house" ? "Houses" : "Threadlings", madeKind: m.kind, folder: m.kind === "upload" ? [MY] : ["Generated", m.kind === "house" ? "Houses" : "Threadlings"] });
}
// ---------- My Stuff: the team's own art, uploaded from their computer ----------
// Each picture is trimmed to what's drawn, kept at most 512 px across, and saved inside the game, so it travels with it
// to the Village, the downloaded game and the Godot project.
const MY = "My Stuff", MY_MAX = 512;
const myStuff = () => [...A.items.values()].filter((i) => i.src === "made" && i.madeKind === "upload");
const readURL = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
function prepArt(im) {
  let w = im.naturalWidth || 256, h = im.naturalHeight || 256;
  const c0 = document.createElement("canvas"); c0.width = w; c0.height = h; const g0 = c0.getContext("2d"); g0.drawImage(im, 0, 0, w, h);
  const d = g0.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null; /* nothing drawn */
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, k = Math.min(1, MY_MAX / Math.max(cw, ch)), ow = Math.max(1, Math.round(cw * k)), oh = Math.max(1, Math.round(ch * k));
  const c = document.createElement("canvas"); c.width = ow; c.height = oh; const g = c.getContext("2d");
  g.imageSmoothingEnabled = k < 1; g.imageSmoothingQuality = "high"; g.drawImage(c0, x0, y0, cw, ch, 0, 0, ow, oh);
  let url = c.toDataURL("image/png"); if (url.length > 450000) { const wp = c.toDataURL("image/webp", 0.9); if (wp.startsWith("data:image/webp") && wp.length < url.length) url = wp; }
  return { url, w: ow, h: oh, ax: ow / 2, ay: oh - 2 };
}
async function uploadArt(files, placed) {
  const pics = [...(files || [])].filter((f) => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name));
  if (!pics.length) { toast("Pick a picture: PNG, JPG, GIF, WebP or SVG."); return; }
  let added = 0; const ids = [];
  for (const f of pics.slice(0, 20)) {
    if (f.size > 15e6) { toast(tr("{n} is too big. Pictures can be up to 15 MB.", { n: f.name })); continue; }
    try {
      const src = await readURL(f), im = new Image(); im.src = src; await im.decode();
      const out = prepArt(im); if (!out) { toast(tr("{n} looks empty: there's nothing drawn in it.", { n: f.name })); continue; }
      let hh = 0; for (let i = 0; i < out.url.length; i += 7) hh = (hh * 31 + out.url.charCodeAt(i)) | 0;
      const id = "made:upload_" + (hh >>> 0).toString(36); if (A.get(id)) { added++; ids.push(id); continue; }
      const base = (f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40)) || "My picture";
      const used = new Set([...A.items.values()].filter((i) => i.src === "made").map((i) => nameKey(i.name))); let name = base, n = 2; while (used.has(nameKey(name))) name = base + " " + n++;
      const meta = { name, url: out.url, ax: out.ax, ay: out.ay, kind: "upload" }; await registerImport(id, name, out.url, meta); P.imports[id] = meta; added++; ids.push(id);
    } catch (e) { toast(tr("Couldn't read {n}. Try saving it as a PNG.", { n: f.name })); }
  }
  if (!added) return ids;
  libTree = null; libQ = ""; if ($("q")) $("q").value = ""; libPath = [MY]; showTab("add"); renderLibrary(); markDirty();
  if (placed) toast(added === 1 ? tr("Added to My Stuff and put in your world.") : tr("{n} pictures added to My Stuff and put in your world.", { n: added }), 4200); else
  toast(added === 1 ? tr("Added to My Stuff. Click it to put it in your world.") : tr("{n} pictures added to My Stuff. Click one to put it in your world.", { n: added }), 4200);
  return ids;
}
function removeMyArt(it) {
  if (allLayers().some((l) => l.asset === it.id) || (P.scenes || []).some((r) => (r.layers || []).some((l) => l.asset === it.id))) { toast("It's in your game. Take it out of every scene first, then you can remove it."); return; }
  A.items.delete(it.id); delete P.imports[it.id]; libTree = null; renderLibrary(); markDirty(); toast(tr("{n} removed from My Stuff.", { n: it.name }));
}
function myStuffTile() { const it = myStuff(), t = folderTile(MY, it, () => { libPath = [MY]; libQ = ""; renderLibrary(); }); t.classList.add("big", "mystuff"); if (!it.length) t.querySelector("small").textContent = tr("Add your own art"); return t; }
function renderMyStuff(g) {
  const n = document.createElement("div"); n.className = "libnote"; n.textContent = tr("Your own pictures. Add drawings, photos or pixel art from your computer: they're saved inside your game. Pictures with a see-through background look best."); g.appendChild(n);
  const up = document.createElement("div"); up.className = "asset upload"; up.title = tr("Add pictures from your computer (or drop them here)");
  up.innerHTML = `<div class="plus">+</div><span>${esc(tr("Add your own art"))}</span>`; up.onclick = () => $("myFile").click(); g.appendChild(up);
  for (const it of myStuff()) { const t = assetTile(it, addRole); const x = document.createElement("button"); x.className = "rm"; x.textContent = "×"; x.title = tr("Remove from My Stuff"); x.onclick = (e) => { e.stopPropagation(); removeMyArt(it); }; t.appendChild(x); g.appendChild(t); }
}
async function keepMade(kind) {
  const out = kind === "house" ? MK.hOut : MK.tOut; if (!out) return null;
  const url = out.canvas.toDataURL("image/png"); let h = 0; for (let i = 0; i < url.length; i += 7) h = (h * 31 + url.charCodeAt(i)) | 0;
  const id = "made:" + kind + "_" + (h >>> 0).toString(36);
  if (!A.get(id)) { const base = kind === "house" ? "Our house " : "Our Threadling ", used = new Set([...A.items.values()].filter((i) => i.src === "made").map((i) => nameKey(i.name))); let n = 1; while (used.has(nameKey(base + n))) n++; const name = base + n, /* never two with one name */ meta = { name, url, ax: out.ax, ay: out.ay, kind }; await registerImport(id, name, url, meta); P.imports[id] = meta; libTree = null; renderLibrary(); markDirty(); }
  return id;
}

// ---------- remixing a game from the Village ----------
// The Village leaves the game's project in tb_remix and opens #remix. The remix is a game of its own: a new id, "(remix)"
// in its title and no team yet (the remixing team gives theirs), so it never replaces the original in the Village.
function remixOffer(saved) {
  let r = null; try { r = JSON.parse(localStorage.getItem("tb_remix") || "null"); localStorage.removeItem("tb_remix"); } catch (e) { }
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { }
  if (!r || !r.project || !r.project.terrain) return false;
  const from = r.from || {}, name = from.title || tr("Untitled game");
  $("rxTitle").textContent = tr("Remix “{title}”?", { title: name });
  $("rxWhat").textContent = tr("by {team}", { team: from.team || tr("a team") });
  const ours = saved && saved.team && (saved.layers || []).length;
  $("rxMine").hidden = !ours; if (ours) $("rxMineText").textContent = tr("This replaces the game on this computer, “{title}” by {team}. Download it first if you want to keep it.", { title: saved.title || tr("Untitled game"), team: saved.team });
  $("rxKeep").onclick = () => $("mDownload").onclick();
  $("rxNo").onclick = () => { modal("mRemix", false); if (!saved || !saved.team) welcome(); };
  $("rxGo").onclick = async () => {
    $("rxGo").disabled = true;
    for (const [id, m] of Object.entries(r.project.imports || {})) { try { await registerImport(id, m.name, m.url, m); } catch (e) { } }
    P = load(r.project); fixSceneNames(); P._tc = null;
    P.id = "g_" + Date.now().toString(36); P.remixOf = { title: from.title || "", team: from.team || "", id: from.id || "" };
    P.title = ((from.title || tr("Untitled game")) + " " + tr("(remix)")).slice(0, 40); P.team = "";
    undoStack = []; redoStack = []; sel = null; syncUndo(); libTree = null; renderRoles(); renderLibrary(); syncHeader(); renderScenes(); fit(); refresh(); saveLocal();
    modal("mRemix", false); $("rxGo").disabled = false; toast(tr("Make it your own, then send it to the village as a new game."), 5000);
    $("nTeam").value = ""; $("nTitle").value = P.title; modal("mName", true); setTimeout(() => $("nTeam").focus(), 30); /* the remixing team's name */
  };
  modal("mRemix", true); setTimeout(() => $("rxGo").focus(), 30); return true;
}

// ---------- start ----------
(async function start() {
  try { A = await window.TBAssets.load(""); } catch (e) { $("loading").textContent = "Couldn't load the Threadbare art. Check the internet and reload the page."; console.error(e); return; }
  fillRegions();
  let saved = null; try { saved = JSON.parse(localStorage.getItem(STORE) || "null"); } catch (e) { }
  if (saved && saved.terrain) { for (const [id, m] of Object.entries(saved.imports || {})) { try { await registerImport(id, m.name, m.url, m); } catch (e) { } } /* StoryWeavers made in Tools are made again here */ P = load(saved); fixSceneNames(); }
  else P = blankProject();
  P._tc = null; $("loading").remove(); renderRoles(); renderLibrary(); syncHeader(); renderScenes(); fit(); refresh();
  if (!(location.hash === "#remix" && remixOffer(saved)) && (!saved || !saved.team)) welcome();
  if (window.TBi18n) window.TBi18n.onChange(() => { libTree = null; renderRoles(); renderLibrary(); renderScenes(); refresh(); syncHeader(); }); /* EN ⇄ ES: rebuild the panels, redraw the badges */
  if (A.later) A.later.then(() => { libTree = null; renderLibrary(); redraw(); });
  if (A.ensureMotion && !/[?&]still\b/.test(location.search)) A.ensureMotion().then((ok) => { motionReady = !!ok; redraw(); });
  if (window.claude && window.claude.use) { try { downloads = await window.claude.use("downloads"); } catch (e) { downloads = null; } }
})();
