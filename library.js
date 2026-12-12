/* SceneStitcher asset library: sorts every asset into folders and sub-folders, with tidy names. */
(function (global) {
  "use strict";
  const ORDER = ["Characters", "Creatures", "Enemies", "Projectiles", "Patchwork Shop", "Structures", "House parts", "Nature", "Farm and village", "Props", "Cliff Details", "Tiles", "Logos", "LoreQuests", "StoryQuests", "Eternal Loom puzzle", "Menus and map", "Generated", "Imported"];
  const cap = (s) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
  const COLOURS = "blue|green|yellow|orange|red|pink|purple|white|grey|gray|brown|black|rainbow|plain|dark|light|pale";

  // Tidy a raw name: drop file-ish words, keep canon spellings.
  function tidy(it) {
    let n = it.name;
    n = n.replace(/\bSprite\b/g, "").replace(/^ND /, "").replace(/^Lcjt /, "").replace(/\bgray\b/gi, "grey").replace(/\s{2,}/g, " ").trim();
    n = n.replace(/^Butterfly Flower Loop 1 (\w+)$/, "WonderWing on a flower ($1)");
    n = n.replace(/^Bush (\w+) (Large|Small)$/, (m, c, s) => `Bush, ${c.toLowerCase()}, ${s.toLowerCase()}`);
    n = n.replace(/^Fray Idle (\w+)$/, "Fray ($1)");
    n = n.replace(/^Tower Patchwork Ruined(\d)$/, "Tower, ruined $1");
    n = n.replace(/^House (Wool|Patch) (\w+) Stage (\d)$/, (m, r, c, s) => `${r === "Wool" ? "Wool" : "Patchwork"} roof house, ${c.toLowerCase()}, ${["whole", "worn", "ruined"][+s - 1] || "stage " + s}`);
    n = n.replace(/^Eternal Loom (\w+)$/, "The Eternal Loom ($1)");
    n = n.replace(/^Rock (Greyscale )?(Idle|Struck)$/, (m, g, s) => `Rock${g ? ", grey" : ""}${s === "Struck" ? ", struck" : ""}`);
    n = n.replace(/^Water Rock (\d+)$/, "Water rock $1").replace(/^Water Rock Fabric$/, "Water rock, fabric");
    n = n.replace(/^ThreadSpool(\d)$/, "Thread spool $1").replace(/^Mushroom (Idle|Hiding)$/, (m, s) => `Hushroom${s === "Hiding" ? ", hiding" : ""}`);
    n = n.replace(/\((Original)\)$/, "").replace(/\s+\(\)$/, "").trim();
    n = n.replace(/^Cat$/, "The Frays End cat").replace(/^SpindleHop\b/, "SpindleHops").replace(/^WonderWing\b(?! on)/, "WonderWings").replace(/^BobbleBleat\b/, "BobbleBleats");
    n = n.replace(/ 0(\d)\b/g, " $1");
    n = n.replace(/^Elder 3 Black Alt$/, "Juggling Elder (Black alt)").replace(/\(Black \(alt\)\)/, "(Black alt)");
    if (it.src === "brand" && /^Elder$/.test(n)) n = "Elder (pink robe)"; if (it.src === "brand" && /^Elder 2$/.test(n)) n = "Elder (purple robe)";
    n = n.replace(/^KnitWitch \(original\) \((\w+)\)$/, "KnitWitch, original ($1)").replace(/^KnitWitch \(without the knitting\)/, "KnitWitch without knitting");
    n = n.replace(/^Storyvore - Lantern/, "Storyvore with lantern");
    n = n.replace(/^Core Thread spool \((\w+) \((\w+)\)\)$/, "Core Thread spool, $1");
    n = n.replace(/^Potion Blue 1$/, "Potion, blue").replace(/^Mushroom Blue 1$/, "Mushroom, blue").replace(/^Starfish Projectile$/, "Starfish");
    n = n.replace(/^(Blue \(primary\)|Green|Purple|Red|Yellow) (.+)$/, (m, c, t) => it.src === "brand" && it.cat === "Logos" ? `${t[0].toUpperCase() + t.slice(1)} (${c.replace(" (primary)", ", primary")})` : m);
    // capitalise colour words in brackets so game and brand names sort together
    n = n.replace(/\(([^)]+)\)/g, (m, inner) => "(" + inner.replace(/\b([a-z])/g, (x) => x.toUpperCase()) + ")");
    return n.trim();
  }

  // One naming pattern everywhere: Thing_Style_Colour_State, so colour sets sort together.
  const UCOL = new Set(["Blue", "Green", "Yellow", "Orange", "Red", "Pink", "Purple", "White", "Grey", "Brown", "Black", "Rainbow", "Plain", "Gold", "Teal", "Coral", "Lavender", "Moss", "Ocean", "Pastel", "Autumn", "Golden", "Amber"]);
  const UMODS = new Set(["Pale", "Dark", "Light", "Alt", "Primary"]);
  const USTATES = new Set(["Closed", "Open", "Lit", "Unlit", "On", "Off", "Base", "Nobase", "NoBase", "Idle", "Walking", "Walk", "Run", "Attacking", "Attack", "Bite", "Dead", "Move", "Flying", "Grazing", "Hiding", "Struck", "Appear",
    "Whole", "Worn", "Ruined", "Ruin", "Rubble", "Large", "Small", "Short", "Tall", "Long", "Full", "Half", "Threaded", "Unthreaded", "Stage1", "Stage2", "Stage3"]);
  function underscore(n) {
    const toks = n.replace(/[(),·]/g, " ").split(/[\s_\-]+/).filter(Boolean).map((t) => /^[a-z]/.test(t) ? t[0].toUpperCase() + t.slice(1) : t)
      .map((t) => t === "Gray" ? "Grey" : t === "Nobase" ? "NoBase" : t === "On" ? "Lit" : t === "Off" ? "Unlit" : t);
    const base = [], col = [], state = [];
    toks.forEach((t, i) => {
      if (UCOL.has(t)) col.push(t);
      else if (UMODS.has(t) && (UCOL.has(toks[i + 1]) || UCOL.has(toks[i - 1]))) col.push(t);
      else if (USTATES.has(t) || /^\d+$/.test(t)) state.push(t);
      else base.push(t);
    });
    // colour first, its shade after: Brown_Dark, Blue_Pale
    col.sort((a, b) => (UMODS.has(a) ? 1 : 0) - (UMODS.has(b) ? 1 : 0));
    if (base[0] === "The" && base[1] === "Eternal") base.shift();
    return [...base, ...col, ...state].join("_");
  }
  function pwsName(it) { // PatchWorkShop app names are unreliable; the file name says what each part is
    let f = (it.file || "").replace(/\.png$/, "").replace(/^windowbox/, "window-box");
    f = f.replace(/-on(-|$)/, "-lit$1").replace(/-off(-|$)/, "-unlit$1").replace(/^house-stone-pw3/, "house-stone-patchwork3").replace(/^house-wood-pw3/, "house-wood-patchwork3").replace(/^patchwork-hut/, "house-patchwork-hut");
    return underscore(f.replace(/-/g, " "));
  }

  // Folder and sub-folder for an asset.
  function place(it) {
    const f = place0(it);
    // Farm and village was split up: crops are props; birdhouses, crates and boxes, and washing lines are PatchWorkShop sets
    if (f && f[0] === "Nature" && (f[1] === "Crochenthemums" || f[1] === "Flowers")) return ["Made by learners", ""];
    if (f && f[0] === "Made by learners") return ["Made by learners", ""];
    if (f && f[1] === "Void-touched trees" && it.src === "game" && /^tree_void_\d$/.test(it.key || "")) it.libName = "Void_Touched_Tree_Green_" + it.key.slice(10); /* named with its colour, like the new colourways */
    if (f && f[1] === "Gates and doors" && it.src === "game" && /^Door (Closed|Opened|Horizontal Open)$/.test(it.name)) it.libName = it.name.replace(/ /g, "_") + "_Blue"; /* the game's door heads its set of house colours */
    if (f && f[1] === "Hushrooms" && it.src === "game") it.libName = "Hushroom"; // the original red one heads its colour set // one flat set, no subfolders
    if (f && f[0] === "Characters" && f[1] === "KnitWitches") return ["Characters", /without/i.test((it.name || "") + " " + (it.key || "")) ? "KnitWitches/Without Knitting" : "KnitWitches/With Knitting"];
    if (f && f[0] === "Menus and map") return /endless/i.test(it.name) ? ["Logos", "Endless Access"] : ["Props", "Books"]; // Menus and Map split up
    if (f && f[0] === "Structures" && f[1] === "Gates and doors") return ["Props", "Gates and doors"];
    // Patchwork Shop: the patchwork houses and every patchwork part, together in one folder
    if (f && f[0] === "Structures" && f[1] === "Patchwork houses") return ["Patchwork Shop", "Patchwork Houses"];
    if (f && f[0] === "House parts") return ["Patchwork Shop", "House parts/" + f[1]];
    if (f && f[0] === "Farm and village") return f[1] === "Crops" ? ["Props", "Crops"] : ["Patchwork Shop", f[1]];
    return f;
  }
  function place0(it) {
    const n = (it.name + " " + (it.key || "")).toLowerCase(), c = it.cat || "";
    if (it.src === "import") return ["Imported", "Your art"];
    if (it.src === "made" && it.madeKind === "upload") return ["My Stuff"];
    if (it.src === "made") return ["Generated", it.madeKind === "house" ? "Houses" : it.madeKind === "weaver" ? "StoryWeavers" : "Threadlings"];
    // "Group/Sub" names nest a folder inside a folder, e.g. Enemies > Storyvores > Storyvores with Lantern
    if (it.ref && it.ref.quest === "The Musician's Quest" && /^bonfire sign/i.test(it.name)) return ["Props", "Signs"];
    // torches, lamps, lit windows and fires from the quests, gathered as light sources
    if (it.ref && it.ref.quest && /antorcha|lampara|vitral|stealth fire/i.test(it.name)) return ["Props", "Lighting"];
    if (it.libFolder) { const SUB = { "Storyvores": "Storyvores/Storyvores", "Storyvores with lanterns": "Storyvores/Storyvores with Lantern" }; return it.libFolder[0] === "Enemies" && SUB[it.libFolder[1]] ? ["Enemies", SUB[it.libFolder[1]]] : it.libFolder; }
    // Projectiles live together, away from the enemies that throw them.
    if (/projectile|^ink_collision$|^inkdrinker_ink$/i.test(it.name || "")) {
      it.name = it.name.replace(/ sprite$/i, "").replace(/projectile(\d)/i, "Projectile $1");
      if (/starfish/i.test(it.name)) { it.name = "Starfish Projectile"; it.libName = "Starfish_Projectile"; return ["StoryQuests", "Projectiles"]; }
      if (it.ref && it.ref.quest) { if (/^projectile/i.test(it.name)) it.name = it.ref.quest.split(":")[0] + " Projectile"; return ["StoryQuests", "Projectiles"]; }
      return ["Projectiles", "InkDrinker ink"];
    }
    if (it.src === "drive") return it.driveFolder;
    if (it.ref && it.ref.area && it.ref.area !== "Core") return /Quests$/.test(it.ref.area) ? [it.ref.area, it.ref.quest || "Other"] : [it.ref.area, it.ref.area === "Eternal Loom puzzle" ? "Puzzle Parts" : "All art"];
    if (it.src === "brand" && c === "Logos") {
      if (/animated/.test(n)) return ["Logos", "Animated logo"];
      if (/full logo/.test(n)) return ["Logos", "Full logo"];
      if (/beside text/.test(n)) return ["Logos", "Logo beside text"];
      if (/with tb/.test(n)) return ["Logos", "Spool with TB"];
      return ["Logos", "Spool and needle"];
    }
    if (/eternal loom tiles/.test(n)) return ["Tiles", "The Eternal Loom tiles"];
    // characters
    if (/threadling|townie/.test(n)) return ["Characters", "Threadlings"];
    if (/juggl|elder/.test(n)) return ["Characters", "Elders"];
    if (/knitwitch|witch_/.test(n)) return ["Characters", "KnitWitches"];
    if (/storyweaver|weaver_/.test(n)) return ["Characters", "The StoryWeaver"];
    if (/moss mothbane|monk/.test(n)) return ["Characters", "Moss MothBane"];
    if (/musician/.test(n)) return ["Characters", "The Musician"];
    if (/bree|button_girl/.test(n)) return ["Characters", "Bree ButtonBoon"];
    if (/\bcat\b|frays end cat/.test(n)) return ["Creatures", "The Frays End cat"];
    if (/^fray /.test(n)) return ["Characters", "Threadlings"];
    // creatures and enemies
    if (/bobblebleat|sheep/.test(n)) return ["Creatures", "BobbleBleats"];
    if (/capycorn/.test(n)) return ["Creatures", "CapyCorns"];
    if (/spindlehop|bunny/.test(n)) return ["Creatures", "SpindleHops"];
    if (/wonderwing|butterfly/.test(n)) return ["Creatures", "WonderWings"];
    if (/hushroom|hiding_mushroom|mushroom (idle|hiding)/.test(n)) return ["Creatures", "Hushrooms"];
    if (/starfish/.test(n)) return ["Props", "Other"];
    if (/inkdrinker|ink_/.test(n) && !/bottle|barrel/.test(n)) return ["Enemies", "InkDrinkers"];
    if (/memorymoth|moth/.test(n)) return ["Enemies", "MemoryMoths"];
    if (/lantern|torch_/.test(n)) return ["Enemies", "Storyvores with lanterns"];
    if (/storyvore|vore_/.test(n)) return ["Enemies", "Storyvores"];
    // structures
    if (/eternal loom|eternal_loom/.test(n)) return ["Structures", "The Eternal Loom"];
    if (it.src === "pws" && /structures/i.test(c)) return ["Structures", "Patchwork houses"];
    if (/inn\b|inkkeep/.test(n)) return ["Structures", "Inns"];
    if (/temple/.test(n)) return ["Structures", "Temples"];
    if (/tower/.test(n)) return ["Structures", "Towers"];
    if (/house|cottage/.test(n) && it.src === "game") return ["Structures", "Houses"];
    if (it.src === "game" && /^door/.test(n)) return ["Structures", "Gates and doors"];
    // house parts (PatchWorkShop)
    if (it.src === "pws") {
      if (/chimney/.test(n)) return ["House parts", "Chimneys"];
      if (/door/.test(n)) return ["House parts", "Doors"];
      if (/window box|windowbox|flowers box|grass box|empty \w+ box/.test(n)) return ["House parts", "Window boxes"];
      if (/window/.test(n)) return ["House parts", "Windows"];
      if (/ivy/.test(n)) return ["House parts", "Ivy"];
      if (/birdhouse/.test(n)) return ["Farm and village", "Birdhouses"];
      if (/crate|box/.test(n)) return ["Farm and village", "Crates and boxes"];
      if (/cloak|cloth|sock|shirt|skirt|pole|clothesline/.test(n)) return ["Farm and village", "Washing lines"];
      return ["Farm and village", "Other"];
    }
    // nature
    if (/void-touched|tree_void/.test(n)) return ["Nature", "Void-touched trees"];
    if (/\btree\b|tree_/.test(n)) return ["Nature", "Trees"];
    if (/bush/.test(n)) return ["Nature", "Bushes"];
    if (/crochenthemum|crochet/.test(n)) return ["Nature", "Crochenthemums"];
    if (/flower/.test(n)) return ["Nature", "Flowers"];
    if (/mushroom/.test(n)) return ["Nature", "Mushrooms"];
    if (/singing/.test(n)) return ["Nature", "Singing stones"];
    if (/water rock|water_rock/.test(n)) return ["Nature", "Water rocks"];
    if (/rock/.test(n)) return ["Nature", "Rocks"];
    if (c === "Crops" || /barley|carrot|tomato|radish/.test(n)) return ["Farm and village", "Crops"];
    if (c === "Trees") return ["Nature", "Trees"];
    // props
    if (/book/.test(n)) return ["Props", "Books"];
    if (/core thread/.test(n)) return ["Props", "Core Threads and collectibles"];
    if (/spool|needle|pin\b/.test(n)) return ["Props", "Spools and needles"];
    if (/potion|ink bottle|ink barrel|barrel/.test(n)) return ["Props", "Potions, ink and barrels"];
    if (/sign/.test(n)) return ["Props", "Signs"];
    if (/button|lever|powerup|ball/.test(n)) return ["Props", "Buttons, levers and puzzles"];
    if (c === "Collectibles" || /imagination|memory|spirit|health/.test(n)) return ["Props", "Core Threads and collectibles"];
    return ["Props", "Other"];
  }

  // Hide pieces that aren't standalone art.
  const hidden = (it) => (it.src === "drive" && /knitwitch/i.test(it.name) && /appear/i.test(it.name)) || (it.folder && it.folder[0] === "Logos" && it.folder[1] === "Animated logo") || (it.folder && it.folder[0] === "Tiles") || (/capycorn/i.test(it.name) && /light brown|brown[ _]light/i.test(it.name)) || (it.src === "drive" && /^Temple_/.test(it.name)) || /fannypack/i.test(it.name) || (it.src === "game" && /^threadbare[ _]logo[ _]animation$/i.test(it.name)) || (it.folder && it.folder[1] === "Hushrooms" && /hiding/i.test(it.name)) || (it.folder && it.folder[0] === "Structures" && it.folder[1] === "The Eternal Loom" && it.src === "game") || (it.src === "game" && it.ref && /eternal.?loom/i.test(it.name) && /blue|green|purple|red|yellow/i.test(it.name)) || (it.ref && it.ref.area === "LoreQuests" && it.ref.quest === "The Void" && /^void$/i.test(it.name)) || (it.src === "drive" && it.name === "House_Patch_Blue_Alt_Stage2") || (it.ref && it.ref.quest === "The Musician's Quest" && /^musician$/i.test(it.name)) || /^townie (body|hair|hat|head|legs)/i.test(it.name) || /^tail sprite$/i.test(it.name) || /ball shading/i.test(it.name) || (it.src === "drive" && it.name === "Tree_Wool_Green_1") || (it.src === "game" && it.key === "tree_void_0");

  const displayOf = (it) => it.libName ? it.libName : it.src === "drive" ? it.name : it.src === "pws" ? pwsName(it) : (it.src === "import" || it.src === "made") ? it.name : underscore(tidy(it));
  // Enemies come as one picture for each move of each colour (InkDrinker_Blue_Idle, _Walk, _Attack…). The library shows
  // only the Idle one for each colour; the other moves are picked in the Inspector (poses).
  const POSE_RE = /_(Idle|Walk|Flying|Attack_Anticipation|Attack|Defeated)$/, POSE_ORDER = ["Idle", "Walk", "Flying", "Attack_Anticipation", "Attack", "Defeated"];
  let poseIndex = null, poseItems = null;
  const poseOf = (it) => { if (!it || !it.act || !it.name) return null; const m = String(it.name).match(POSE_RE); return m ? { base: it.name.slice(0, -m[0].length), pose: m[1] } : null; };
  function indexPoses(A) {
    if (poseIndex && poseItems === A.items) return; poseIndex = new Map(); poseItems = A.items;
    for (const it of A.items.values()) { const p = poseOf(it); if (!p) continue; const k = (it.src === "brand" ? "b:" : "g:") + p.base; if (!poseIndex.has(k)) poseIndex.set(k, {}); poseIndex.get(k)[p.pose] = it; }
  }
  // Every move of this picture's character, in order: [{ pose, it }]. One entry (or none) when it has no other moves.
  function poses(A, it) {
    const p = poseOf(it); if (!p) return []; indexPoses(A); const g = poseIndex.get((it.src === "brand" ? "b:" : "g:") + p.base) || {};
    return POSE_ORDER.filter((k) => g[k]).map((k) => ({ pose: k, it: g[k] }));
  }
  const poseHidden = (A, it) => { const p = poseOf(it); if (!p || p.pose === "Idle") return false; const f = it.folder || []; if (f[0] !== "Enemies") return false; return poses(A, it).some((x) => x.pose === "Idle"); };
  function build(A) {
    const tree = {}; poseIndex = null;
    for (const it of A.items.values()) {
      it.folder = place(it);
      if (hidden(it) || it.libraryHidden || poseHidden(A, it)) { it.hiddenInLibrary = true; continue; } /* generated Threadlings and houses show under Generated */
      it.display = displayOf(it);
      const [f, s] = it.folder; ((tree[f] = tree[f] || {})[s] = tree[f][s] || []).push(it);
    }
    // drop exact duplicates of the same picture (game scene art wins, then game files, then brand copies)
    const rank = (it) => it.src === "game" ? (it.ref ? 2 : 0) : it.src === "drive" ? 1 : it.src === "brand" ? 3 : 4;
    const skipDedupe = (f) => f === "Generated" || f === "Imported";
    // a small fingerprint of the visible picture: trimmed size plus an 8 x 8 colour grid
    const sig = (it) => {
      const c = document.createElement("canvas"); c.width = it.w; c.height = it.h; const x = c.getContext("2d"); x.drawImage(it.img, it.x, it.y, it.w, it.h, 0, 0, it.w, it.h);
      const d = x.getImageData(0, 0, it.w, it.h).data; let x0 = it.w, y0 = it.h, x1 = -1, y1 = -1;
      for (let y = 0; y < it.h; y++) for (let xx = 0; xx < it.w; xx++) if (d[(y * it.w + xx) * 4 + 3] > 40) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) return null; const w = x1 - x0 + 1, h = y1 - y0 + 1, g = new Float32Array(8 * 8 * 4), n = new Float32Array(64);
      for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) { const i = (y * it.w + xx) * 4, a = d[i + 3] > 40 ? 1 : 0, cell = Math.min(7, ((y - y0) * 8 / h) | 0) * 8 + Math.min(7, ((xx - x0) * 8 / w) | 0); n[cell]++; if (a) { g[cell * 4] += d[i]; g[cell * 4 + 1] += d[i + 1]; g[cell * 4 + 2] += d[i + 2]; g[cell * 4 + 3] += 255; } }
      for (let k = 0; k < 64; k++) for (let j = 0; j < 4; j++) g[k * 4 + j] /= Math.max(1, n[k]);
      let hash = 2166136261; // exact pixels too, for original art files that must only match themselves
      for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) { const i = (y * it.w + xx) * 4; const v = d[i + 3] > 40 ? (d[i] << 16 | d[i + 1] << 8 | d[i + 2]) : -1; hash = Math.imul(hash ^ v, 16777619); }
      return { w, h, g, hash };
    };
    const same = (p, q) => { if (!p || !q || Math.abs(p.w - q.w) > 3 || Math.abs(p.h - q.h) > 3) return false; for (let k = 0; k < p.g.length; k++) if (Math.abs(p.g[k] - q.g[k]) > 12) return false; return true; };
    // Finding duplicates means reading every picture's pixels, which is slow (a couple of seconds). The answer only changes
    // when the art does, so it is worked out once ahead of time (dedupe.json) and replayed; if the art has changed since,
    // it is worked out live instead.
    const groups = [];
    for (const [fname, f] of Object.entries(tree)) for (const k of Object.keys(f)) if (!(fname === "Logos" || skipDedupe(fname) || f[k].length > 200)) groups.push([f, k]);
    let key = 2166136261; for (const [f, k] of groups) for (const it of f[k]) for (const ch of it.id) key = Math.imul(key ^ ch.charCodeAt(0), 16777619);
    key = (key >>> 0).toString(36);
    const pre = A.dedupe && A.dedupe.key === key ? new Map(A.dedupe.pairs) : null, pairs = [];
    for (const [f, k] of groups) {
      const kept = [];
      for (const it of f[k].slice().sort((a, b) => rank(a) - rank(b))) {
        if (it.noDedupe) continue; // a full set made on purpose: every state stays
        let twin;
        if (pre) { const t = pre.get(it.id); twin = t ? { it: A.items.get(t) } : null; if (!twin) continue; }
        else {
          // Original art files (Drive, PatchWorkShop) only match an identical picture; renders from the game match loosely.
          const orig = (x) => x.src === "drive" || x.src === "pws";
          const s = sig(it); twin = kept.find((o) => (rank(o.it) > 0 || rank(it) > 0) && (orig(o.it) && orig(it) ? o.s && s && o.s.hash === s.hash : same(o.s, s)));
          if (!twin) { kept.push({ it, s }); continue; }
        }
        pairs.push([it.id, twin.it.id]);
        it.hiddenInLibrary = true;
        // keep the game's animated version, but give it the brand colour name where there is one
        if (it.src === "brand" && it.colourway && !/original/i.test(it.colourway)) { twin.it.name = it.name; twin.it.colourway = it.colourway; }
        if (it.src === "drive" && twin.it.src !== "drive" && (!twin.it.driveName || !/Alt/.test(it.name))) twin.it.driveName = it.name;
        if (twin.it.src === "drive" && it.src === "game") twin.it.gameTwin = it.id;
        if (twin.it.src === "drive" && it.src !== "drive") it.driveName = twin.it.name; // a hidden copy answers to the Drive original's name too
      }
      f[k] = f[k].filter((it) => !it.hiddenInLibrary);
    }
    A.dedupeLive = pre ? null : { key, pairs };
    for (const f of Object.values(tree)) for (const list of Object.values(f)) for (const it of list) { it.display = it.libName || it.driveName || displayOf(it); const p = poseOf(it); if (p && p.pose === "Idle" && it.folder[0] === "Enemies" && poses(A, it).length > 1) it.display = p.base; }
    // number repeated names inside a folder so every tile reads differently
    const coll = (a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
    for (const f of Object.values(tree)) for (const list of Object.values(f)) {
      // a few sets keep their neutral colours at the end of the list, after the bright ones
      const LAST = { CapyCorn_Grey: 1, CapyCorn_White: 2, Hushroom_Grey: 1, Hushroom_White: 2, Hushroom: 3 }, last = (it) => LAST[it.display] || 0; /* the original Hushroom closes its set */
      list.sort((a, b) => last(a) - last(b) || coll(a.display, b.display) || coll(a.src, b.src));
      const count = {}; for (const it of list) count[it.display] = (count[it.display] || 0) + 1;
      const seen = {}; for (const it of list) if (count[it.display] > 1) { seen[it.display] = (seen[it.display] || 0) + 1; it.display = `${it.display}_${seen[it.display]}`; }
    }
    return tree;
  }
  // The colour named in an asset's name (Blue, Green, Brown_Dark...), for grouping colour sets together.
  const colourOf = (name) => { const t = String(name).split("_"); const i = t.findIndex((x) => UCOL.has(x)); return i < 0 ? "" : t[i] + (UMODS.has(t[i + 1]) ? " " + t[i + 1].toLowerCase() : ""); };
  global.TBLibrary = { build, poses, ORDER, nameOf: (it) => it.driveName || displayOf(it), colourOf };
})(window);
