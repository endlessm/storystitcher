/* SceneStitcher makers: a random Threadling built from the game's own body parts and colours,
   and a random house built from PatchWorkShop parts. Both give back a picture that can be
   dragged onto the scene, kept in the library or downloaded. */
(function (global) {
  "use strict";
  const rnd = (r, list) => list[Math.floor(r() * list.length)];
  const mkRng = (seed) => { let a = seed >>> 0 || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  // ---------- Threadlings ----------
  // Godot's Color.lightened / darkened, as the game's CelShadingRecolor uses them.
  const lighten = (c, a) => c.map((v) => v + (1 - v) * a), darken = (c, a) => c.map((v) => v * (1 - a));
  const v8 = (c) => c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
  const hexRGB = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  function shades(T, medium) { // high, medium, low, line (light line when the low shade is dark)
    const low = darken(medium, 0.2), v = Math.max(...low);
    return [v8(lighten(medium, 0.2)), v8(medium), v8(low), v < 0.3 ? hexRGB(T.lineLight) : hexRGB(T.line)];
  }
  function threadlingOptions(T) {
    const by = (kind) => Object.keys(T.parts).filter((k) => T.parts[k].kind === kind).sort();
    return { legs: by("legs"), body: by("body"), head: by("head"), hair: by("hair"), hat: by("hat"),
      skin: Object.keys(T.skin), hairColour: Object.keys(T.hair), cloth: Object.keys(T.cloth) };
  }
  function randomThreadling(T, seed, keep = {}) {
    const r = mkRng(seed), o = threadlingOptions(T), pick = (k, list) => keep[k] != null ? keep[k] : rnd(r, list);
    return { legs: pick("legs", o.legs), body: pick("body", o.body), head: pick("head", o.head), hair: pick("hair", o.hair),
      hat: keep.hat !== undefined ? keep.hat : null, skin: pick("skin", o.skin), hairColour: pick("hairColour", o.hairColour), cloth: pick("cloth", o.cloth),
      facing: keep.facing || "left" };
  }
  // Returns { canvas, ax, ay } with the anchor at the Threadling's feet.
  function drawThreadling(T, sheet, spec) {
    const map = new Map(), palette = [...shades(T, T.skin[spec.skin]), ...shades(T, T.hair[spec.hairColour]), ...shades(T, T.cloth[spec.cloth])];
    T.keys.forEach((k, i) => map.set(k.join(","), palette[i]));
    const P = T.parts, L = P[spec.legs], B = P[spec.body], H = P[spec.head];
    const legsPos = T.legsPos, bodyPos = [legsPos[0] + L.dx, legsPos[1] + L.dy], headPos = [bodyPos[0] + B.dx, bodyPos[1] + B.dy], topPos = [headPos[0] + H.dx, headPos[1] + H.dy];
    const layers = [[spec.legs, legsPos], [spec.body, bodyPos], [spec.head, headPos], [spec.hair, topPos]];
    if (spec.hat) layers.push([spec.hat, topPos]);
    const S = 200, O = [100, 150], c = document.createElement("canvas"); c.width = S; c.height = S; const x = c.getContext("2d");
    for (const [key, pos] of layers) {
      const p = P[key]; if (!p) continue;
      const t = document.createElement("canvas"); t.width = p.w; t.height = p.h; const tx = t.getContext("2d"); tx.drawImage(sheet, p.x, 0, p.w, p.h, 0, 0, p.w, p.h);
      const d = tx.getImageData(0, 0, p.w, p.h), a = d.data;
      for (let i = 0; i < a.length; i += 4) { if (!a[i + 3]) continue; const n = map.get(a[i] + "," + a[i + 1] + "," + a[i + 2]); if (n) { a[i] = n[0]; a[i + 1] = n[1]; a[i + 2] = n[2]; } }
      tx.putImageData(d, 0, 0); x.drawImage(t, Math.round(O[0] + pos[0] - p.w / 2), Math.round(O[1] + pos[1] - p.h / 2));
    }
    let out = c;
    if (spec.facing === "right") { const f = document.createElement("canvas"); f.width = S; f.height = S; const fx = f.getContext("2d"); fx.translate(S, 0); fx.scale(-1, 1); fx.drawImage(c, 0, 0); out = f; }
    return trim(out, spec.facing === "right" ? S - O[0] : O[0], O[1]);
  }

  // ---------- houses (PatchWorkShop parts) ----------
  // Slots are in the house shell's own pixels (shells are all about 127 x 131).
  const SLOTS = { door: [64, 124], windows: [[30, 118], [98, 118]], boxes: [[30, 124], [98, 124]], chimney: [[30, 40], [97, 40]], ivy: [[14, 112], [114, 112]] };
  // House parts come from the team's original files on Drive (House_Components), named by their true colours.
  // Window boxes and ivy are only in the PatchWorkShop set, so those come from there.
  function houseParts(A) {
    const drive = [...A.items.values()].filter((i) => i.src === "drive"), fam = {};
    for (const it of A.items.values()) if (it.src === "pws") { const f = (it.file || "").replace(/\.png$/, "").replace(/-[a-z]+$/, ""); (fam[f] = fam[f] || []).push(it); }
    const named = (re) => drive.filter((i) => re.test(i.name) && !/_Alt_|_\d+$/.test(i.name));
    const pws = (re) => [...A.items.values()].filter((i) => i.src === "pws" && re.test(i.file || ""));
    return {
      fam,
      shells: { stone: named(/^House_Stone_Patchwork\d_/), wood: named(/^House_Wood_Patchwork\d_/) },
      doors: { stone: named(/^Door_Stone_/), wood: named(/^Door_Wood_/) },
      windows: { stone: named(/^Window_Stone_/), wood: named(/^Window_Wood_/) },
      boxes: pws(/^windowbox/),
      chimneys: { stone: named(/^Chimney_Stone_/), wood: named(/^Chimney_Wood_/) },
      ivy: (fam["ivy-large"] || []).concat(fam["ivy-small"] || []),
      lines: { left: pws(/^clothesline-single-right|^clothesline-single-poles|^clothesline-double/), right: pws(/^clothesline-single-left|^clothesline-single-poles|^clothesline-double/) },
      clothes: pws(/^clothes-/), birds: pws(/^birdhouse/), planters: named(/^Planter_/),
    };
  }
  // Every house is a layout: where the door sits, how many windows fit around it, windows up in the roof, chimneys
  // along the ridge, and the odd washing line, window boxes, birdhouse and planters.
  function randomHouse(A, seed, keep = {}) {
    const r = mkRng(seed), H = houseParts(A), mat = keep.material && keep.material !== "any" ? keep.material : (r() < 0.5 ? "stone" : "wood");
    const shell = keep.shell && H.shells[mat].some((s) => s.id === keep.shell) ? keep.shell : rnd(r, H.shells[mat]).id;
    const pick = (list) => (list && list.length ? rnd(r, list).id : null), chance = (p) => r() < p;
    const roofPool = H.windows.stone.concat(H.windows.wood), big = roofPool.filter((i) => i.h > 30);
    const chimneys = H.chimneys[mat], nCh = [0, 1, 1, 2, 2, 3][Math.floor(r() * 6)];
    const doorPos = rnd(r, ["centre", "centre", "left", "right"]);
    const lineSide = chance(0.4) ? rnd(r, ["left", "right"]) : "none";
    return { v: 2, material: mat, shell, door: pick(H.doors[mat]), doorPos,
      window: pick(H.windows[mat]), wallWins: rnd(r, [1, 2, 2, doorPos === "centre" ? 2 : 1, 0]),
      roofWindow: chance(0.6) ? pick(big) : pick(roofPool), roofWins: rnd(r, [0, 1, 1, 2]),
      box: chance(0.55) ? pick(H.boxes) : null,
      chimneyIds: Array.from({ length: nCh }, () => pick(chimneys)), chimneySet: r(),
      ivy: chance(0.35) ? pick(H.ivy) : null, ivySide: chance(0.5) ? 0 : 1,
      lineSide, line: lineSide === "none" ? null : pick(H.lines[lineSide]), clothes: Array.from({ length: 2 + Math.floor(r() * 3) }, () => pick(H.clothes)),
      bird: chance(0.4) ? pick(H.birds) : null, planters: chance(0.35) ? [pick(H.planters), chance(0.5) ? pick(H.planters) : null].filter(Boolean) : [],
      flip: !!keep.flip };
  }
  // Older saved houses (one centred door, two windows, one chimney) still draw as they did
  function houseLayout(A, spec) {
    const ww = (A.get(spec.window) || { w: 24 }).w, doorPos = spec.doorPos || "centre", dx = { left: 34, centre: 64, right: 94 }[doorPos];
    const L = { door: [dx, 124], wins: [], roof: [], chims: [], ivy: [[14, 112], [114, 112]] };
    const n = spec.v === 2 ? spec.wallWins : 2, half = 20 + 3;
    if (doorPos === "centre") { const xs = [30, 98]; if (n >= 2) L.wins = xs; else if (n === 1) L.wins = [xs[Math.round((spec.chimneySet || 0) * 7) % 2]]; }
    else { const s0 = doorPos === "left" ? dx + half : 14, s1 = doorPos === "left" ? 114 : dx - half, len = s1 - s0, k = Math.max(0, Math.min(n, Math.floor(len / (ww + 4)))); for (let i = 0; i < k; i++) L.wins.push(Math.round(s0 + (i + 0.5) * (len / k))); }
    if (spec.v === 2 && spec.roofWins) { const rw = A.get(spec.roofWindow) || { h: 24 }, base = rw.h > 30 ? 88 : 74;
      const xs = spec.roofWins === 1 ? [64] : [44, 84]; for (const x of xs) L.roof.push([x, doorPos === "centre" && Math.abs(x - 64) < 20 ? Math.min(base, 77) : base]); }
    const ridge = (x) => Math.round(28 + Math.abs(x - 64) * 0.36);
    if (spec.v === 2) { const k = (spec.chimneyIds || []).length, sets = { 1: [[30], [97], [64]], 2: [[30, 97], [40, 88], [26, 52]], 3: [[24, 64, 104], [30, 54, 97]] }, opts = sets[k] || [];
      const xs = opts.length ? opts[Math.floor((spec.chimneySet || 0) * opts.length)] : []; xs.forEach((x, i) => L.chims.push([spec.chimneyIds[i], x, ridge(x)])); }
    else if (spec.chimney) { const x = spec.chimneySide ? 97 : 30; L.chims.push([spec.chimney, x, 40]); }
    return L;
  }
  function drawHouse(A, spec) {
    const S = [330, 270], O = [101, 96], c = document.createElement("canvas"); c.width = S[0]; c.height = S[1]; const x = c.getContext("2d"); x.imageSmoothingEnabled = false;
    const put = (id, cx, by) => { const it = id && A.get(id); if (!it) return; x.drawImage(it.img, it.x, it.y, it.w, it.h, Math.round(O[0] + cx - it.w / 2), Math.round(O[1] + by - it.h), it.w, it.h); };
    const shell = A.get(spec.shell); if (!shell) return null;
    const L = houseLayout(A, spec);
    // the washing line stands beside the house, behind nothing; its clothes hang from the line
    if (spec.line && spec.lineSide && spec.lineSide !== "none") {
      const lx = spec.lineSide === "left" ? -30 : 158; put(spec.line, lx, 128);
      const cl = (spec.clothes || []).filter(Boolean), lineY = 128 - 55 + 11;
      cl.forEach((id, i) => { const it = A.get(id); if (!it) return; put(id, lx - 18 + (i + 0.5) * (40 / cl.length), lineY + it.h); });
    }
    x.drawImage(shell.img, shell.x, shell.y, shell.w, shell.h, O[0], O[1], shell.w, shell.h);
    for (const [id, cx, by] of L.chims) put(id, cx, by);
    for (const [cx, by] of L.roof) put(spec.roofWindow, cx, by);
    for (const cx of L.wins) put(spec.window, cx, 118);
    if (spec.box) for (const cx of L.wins) put(spec.box, cx, 124);
    put(spec.door, ...L.door);
    if (spec.ivy) put(spec.ivy, ...L.ivy[spec.ivySide]);
    if (spec.bird) { /* on the washing line's pole, or on a corner post of the house */
      if (spec.line && spec.lineSide !== "none") put(spec.bird, spec.lineSide === "left" ? -52 : 180, 80);
      else put(spec.bird, (spec.doorPos === "left" || (spec.chimneySet || 0) > 0.5) ? 116 : 12, 106);
    }
    (spec.planters || []).forEach((id, i) => { const px = L.door[0] + (i ? 30 : -30); if (px > 8 && px < 120 && !L.wins.some((w) => Math.abs(w - px) < 22)) put(id, px, 130); });
    let out = c, ax = O[0] + shell.w / 2, ay = O[1] + shell.h - 6;
    if (spec.flip) { const f = document.createElement("canvas"); f.width = S[0]; f.height = S[1]; const fx = f.getContext("2d"); fx.translate(S[0], 0); fx.scale(-1, 1); fx.drawImage(c, 0, 0); out = f; ax = S[0] - ax; }
    return trim(out, ax, ay);
  }

  function trim(c, ax, ay) {
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    const t = document.createElement("canvas"); t.width = x1 - x0 + 1; t.height = y1 - y0 + 1; t.getContext("2d").drawImage(c, -x0, -y0);
    return { canvas: t, ax: ax - x0, ay: ay - y0 };
  }

  // ---------- StoryWeavers ----------
  // A new StoryWeaver is the game's own (the blue one), recoloured frame by frame, so it keeps every action: idle, walk,
  // run, repel and its unravelling. Its pixels come in a few colours only, so each part can be told apart:
  // the thimble helmet and the needle share three greens, the button and the clothes share three blues (only the button
  // has the brightest), the hair is one brown, the skin a light tone and a shade, and the ink outline separates the parts.
  // The thimble and needle, and the button and clothes, are told apart in each frame by the outlines between them.
  const WV = {
    base: "weaver_blue",
    tones: { d4edc2: ["A", 0], "9cbeaa": ["A", 1], "688c8a": ["A", 2], "63c9c9": ["B", 0], "4697ac": ["B", 1], "485884": ["B", 2], "947f70": ["H", 0], efe1ab: ["S", 0], c8a876: ["S", 1], "161c2e": ["L", 0] },
    helmets: ["Dimpled", "Smooth", "Studded", "Ribboned", "Striped"],
    buttons: ["Four holes", "Two holes", "No holes", "Stitched"],
    clothes: ["Plain", "Striped", "Spotted"],
    metal: { /* light, mid, dark */
      Sage: ["d4edc2", "9cbeaa", "688c8a"], Mint: ["c3eca6", "7dbe98", "5b8d8b"], Rose: ["f2b5b5", "cf717d", "92587b"], Copper: ["e9d5a6", "cf9c71", "92776d"],
      Brass: ["f7f7ae", "d7bb7a", "aa8669"], Silver: ["eef1f4", "b9c2cc", "7c8794"], Gold: ["fff2a8", "f0c84a", "b08a2e"], Iron: ["9aa3ad", "5f6873", "3c434d"],
      Porcelain: ["ffffff", "dfe8f0", "a9b9c9"], Lilac: ["e9dcfb", "bfa6ea", "8a71bf"], Bronze: ["e8b98a", "b9834e", "7f5631"], Coral: ["ffd0c2", "f2917a", "b85f4f"], Ink: ["6c7aa0", "3e4a6e", "262f4a"] },
    cloth: { /* light, main, dark */
      Blue: ["63c9c9", "4697ac", "485884"], Green: ["87d979", "43b566", "3f7f73"], Purple: ["ce8ce8", "846ec1", "4f5483"], Red: ["f5b18f", "e76161", "924159"],
      Yellow: ["fffbd8", "e5d550", "a5895d"], Teal: ["7fd6cd", "35a097", "2a6f78"], Orange: ["ffd08a", "f0963a", "a85a2a"], Pink: ["ffc7dd", "e979a8", "a24a7a"],
      Brown: ["d9b08c", "a0714f", "6b4a35"], Grey: ["e4e7ea", "a7aeb6", "6b737d"], Black: ["6a6f7c", "3a3f4b", "262a33"], White: ["ffffff", "e9edf0", "b5bec8"], Navy: ["7f9be0", "3f5aa8", "28376e"] },
    hair: { Brown: "947f70", "Dark brown": "5e4636", Black: "2f2a33", Auburn: "a0522d", Ginger: "d0703a", Blonde: "e3c16f", Platinum: "efe6c8", Grey: "9a9a9a", White: "f2f2f2", Blue: "4a7cc2", Pink: "e58bb4", Green: "5fae6e", Purple: "8e6ac8" },
    skin: { /* light, shade: from very light to very deep */
      Porcelain: ["f6e3d3", "d8b49a"], Ivory: ["efe1ab", "c8a876"], Peach: ["f3cfae", "d6a37f"], Sand: ["e8c095", "c49468"], Honey: ["d9a86f", "b07f4c"],
      Tan: ["c68b59", "9c6439"], Bronze: ["a96c43", "7f4b2c"], Chestnut: ["8a5634", "663b22"], Umber: ["6b4129", "4d2c1b"], Ebony: ["4f2f20", "382015"] }
  };
  const hx = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  function weaverOptions() {
    return { helmet: WV.helmets, helmetCol: Object.keys(WV.metal), needleCol: Object.keys(WV.metal), button: WV.buttons, buttonCol: Object.keys(WV.cloth),
      clothes: WV.clothes, clothCol: Object.keys(WV.cloth), hair: Object.keys(WV.hair), skin: Object.keys(WV.skin), _hair: WV.hair, _skin: WV.skin };
  }
  function randomWeaver(seed, keep = {}) {
    const r = mkRng(seed), o = weaverOptions(), pick = (k) => keep[k] != null ? keep[k] : rnd(r, o[k]);
    const w = { helmet: pick("helmet"), helmetCol: pick("helmetCol"), button: pick("button"), buttonCol: pick("buttonCol"), clothes: pick("clothes"), clothCol: pick("clothCol"), hair: pick("hair"), skin: pick("skin") };
    w.needleCol = keep.needleCol != null ? keep.needleCol : r() < 0.6 ? w.helmetCol : rnd(r, o.needleCol); /* most match their helmet */
    return w;
  }
  // Recolours one frame (RGBA in d, w by h) as the spec says. state: which action the frame belongs to.
  function paintWeaverFrame(d, w, h, spec, state) {
    const unravel = state === "defeat", swing = state === "attack";
    const n = w * h, fam = new Array(n), tone = new Int8Array(n);
    for (let i = 0; i < n; i++) { if (d[i * 4 + 3] < 8) continue; const k = ((d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2]).toString(16).padStart(6, "0"), t = WV.tones[k]; if (t) { fam[i] = t[0]; tone[i] = t[1]; } }
    // The skin's shade colour is also the light in the two locks of hair beside the face: patches of it touching the hair (and not the face) are hair
    { const seen = new Uint8Array(n); for (let i = 0; i < n; i++) { if (fam[i] !== "S" || tone[i] !== 1 || seen[i]) continue; const px = [], st = [i]; let hairN = 0, faceN = 0; seen[i] = 1;
        while (st.length) { const j = st.pop(), x = j % w, y = (j / w) | 0; px.push(j);
          for (const q of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) { if (q < 0) continue; if (fam[q] === "S" && tone[q] === 1) { if (!seen[q]) { seen[q] = 1; st.push(q); } } else if (fam[q] === "H") hairN++; else if (fam[q] === "S") faceN++; } }
        if (hairN > 0 && faceN === 0) for (const j of px) { fam[j] = "H"; tone[j] = 1; } } }
    // parts of a family, joined edge to edge (outlines keep them apart)
    const comps = (F) => { const lab = new Int32Array(n).fill(-1), out = []; for (let i = 0; i < n; i++) { if (fam[i] !== F || lab[i] >= 0) continue; const c = { px: [], x0: w, y0: h, x1: 0, y1: 0, hi: false }, st = [i]; lab[i] = out.length;
        while (st.length) { const j = st.pop(), x = j % w, y = (j / w) | 0; c.px.push(j); if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y; if (tone[j] === 0) c.hi = true;
          for (const q of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) if (q >= 0 && fam[q] === F && lab[q] < 0) { lab[q] = out.length; st.push(q); } }
        out.push(c); } return out; };
    const part = new Array(n); /* helmet, needle, button, clothes */
    let helmetBox = null;
    {
      const A = comps("A"), B = comps("B");
      const main = A.reduce((m, c) => (!m || c.px.length > m.px.length ? c : m), null);
      const skinAt = []; for (let i = 0; i < n; i++) if (fam[i] === "S") skinAt.push(i);
      const nearHand = (c) => c.px.some((j) => { const x = j % w, y = (j / w) | 0; return skinAt.some((k) => Math.abs(k % w - x) <= 3 && Math.abs(((k / w) | 0) - y) <= 3 && (k % w) > (main ? main.x0 + (main.x1 - main.x0) / 2 : 0)); });
      if (main) helmetBox = main;
      for (const c of A) {
        const near = main && c.x1 >= main.x0 - 2 && c.x0 <= main.x1 + 2 && c.y1 >= main.y0 - 2 && c.y0 <= main.y1 + 3;
        const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, thin = c !== main && c.px.length <= Math.max(bw, bh) * 3.2 && Math.max(bw, bh) >= 10 && bh > bw * 1.3;
        let p = c === main || (near && !thin) ? "helmet" : "needle";
        if (swing && c !== main) p = nearHand(c) ? "needle" : "helmet"; /* the repel's swoosh is drawn in the thimble's colours; the needle is the piece in the hand */
        for (const j of c.px) part[j] = p;
      }
      // the button: the parts with its bright rim, and whatever sits inside them (its middle)
      const rims = B.filter((c) => c.hi), bx = rims.length ? { x0: Math.min(...rims.map((c) => c.x0)) - 1, y0: Math.min(...rims.map((c) => c.y0)) - 1, x1: Math.max(...rims.map((c) => c.x1)) + 1, y1: Math.max(...rims.map((c) => c.y1)) + 1 } : null;
      for (const c of B) { const inside = bx && c.x0 >= bx.x0 && c.x1 <= bx.x1 && c.y0 >= bx.y0 && c.y1 <= bx.y1; const p = c.hi || inside ? "button" : "clothes"; for (const j of c.px) part[j] = p; }
      for (let i = 0; i < n; i++) if (!part[i] && fam[i] === "A") part[i] = "helmet";
    }
    // small dots of outline inside a part: the thimble's dimples and the button's holes
    const dots = { helmet: [], button: [] };
    if (!unravel) { const seen = new Uint8Array(n); for (let i = 0; i < n; i++) { if (fam[i] !== "L" || seen[i]) continue; const dot = [], st = [i], around = new Set(); seen[i] = 1; let ok = true;
      while (st.length) { const j = st.pop(), x = j % w, y = (j / w) | 0; dot.push(j); if (dot.length > 6) ok = false;
        for (const q of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) { if (q < 0) { ok = false; continue; } if (fam[q] === "L") { if (!seen[q]) { seen[q] = 1; st.push(q); } } else around.add(part[q] || fam[q] || "none"); } }
      if (ok && around.size === 1) { const p = [...around][0]; if (p === "helmet" || p === "button") dots[p].push(dot); } } }
    const M = WV.metal, C = WV.cloth, ramp = (set, name, fb) => (set[name] || set[fb]).map(hx);
    const hel = ramp(M, spec.helmetCol, "Sage"), ndl = ramp(M, spec.needleCol || spec.helmetCol, "Sage"), btn = ramp(C, spec.buttonCol, "Blue"), clo = ramp(C, spec.clothCol, "Blue");
    const hairMain = hx(WV.hair[spec.hair] || WV.hair.Brown), hair = [hairMain, spec.hair === "Brown" || !WV.hair[spec.hair] ? hx("c8a876") : hairMain.map((v) => Math.round(v + (255 - v) * 0.38))], skin = (WV.skin[spec.skin] || WV.skin.Ivory).map(hx); /* hair: its colour and a lighter one for the locks */
    const out = (i) => { const f = fam[i]; if (!f || f === "L") return null; const t = tone[i];
      if (f === "H") return hair[t]; if (f === "S") return skin[t];
      const p = part[i]; return p === "needle" ? ndl[t] : p === "button" ? btn[t] : p === "clothes" ? clo[t] : hel[t]; };
    const col = new Array(n); for (let i = 0; i < n; i++) col[i] = out(i);
    if (!unravel) {
      // helmet styles
      const hs = spec.helmet;
      if (hs === "Smooth" || hs === "Studded") for (const dot of dots.helmet) for (const j of dot) col[j] = hs === "Smooth" ? hel[1] : hel[0];
      if (helmetBox && (hs === "Ribboned" || hs === "Striped")) { const top = helmetBox.y0, hh = helmetBox.y1 - top + 1, b0 = top + Math.round(hh * 0.62);
        for (const i of helmetBox.px) { const y = (i / w) | 0; /* on the thimble itself, not the swoosh */
          if (hs === "Ribboned" && y >= b0 && y <= b0 + 2) col[i] = btn[y === b0 ? 0 : 1];
          if (hs === "Striped" && (y - top) % 5 === 2 && tone[i] !== 0) col[i] = hel[2]; } }
      // button styles
      const bs = spec.button, holes = dots.button.slice().sort((p, q) => Math.min(...p.map((j) => (j / w) | 0)) - Math.min(...q.map((j) => (j / w) | 0)));
      const fill = bs === "No holes" ? holes : bs === "Two holes" ? holes.slice(2) : [];
      for (const dot of fill) for (const j of dot) col[j] = btn[2];
      if (bs === "Stitched") for (const dot of holes) for (const j of dot) col[j] = ndl[0];
      // clothes patterns, measured from the top of each piece so the pattern moves with them
      if (spec.clothes === "Striped" || spec.clothes === "Spotted") { const B2 = comps("B").filter((c) => c.px.length && part[c.px[0]] === "clothes");
        for (const c of B2) for (const j of c.px) { if (tone[j] !== 1) continue; const x = j % w - c.x0, y = ((j / w) | 0) - c.y0;
          if (spec.clothes === "Striped" && y % 4 === 3) col[j] = clo[2]; if (spec.clothes === "Spotted" && (x * 3 + y * 5) % 11 === 0) col[j] = clo[0]; } }
    }
    for (let i = 0; i < n; i++) { const c = col[i]; if (!c) continue; d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; }
  }
  // Builds a StoryWeaver: { page (all its frames on one sheet), states (as the game's, on that sheet), kind }.
  function buildWeaver(acts, pages, spec) {
    const S = acts && acts.sets[WV.base]; if (!S) return null; const src = pages[S.states.idle.p]; if (!src) return null;
    const uniq = new Map(); for (const st of Object.values(S.states)) for (const [x, y] of st.f) { const k = [x, y, st.w, st.h].join(); if (!uniq.has(k)) uniq.set(k, { x, y, w: st.w, h: st.h }); }
    const MAXW = 1024, list = [...uniq.values()]; let cx = 0, cy = 0, rowH = 0, W = 0;
    for (const f of list) { if (cx + f.w > MAXW) { cx = 0; cy += rowH + 1; rowH = 0; } f.nx = cx; f.ny = cy; cx += f.w + 1; rowH = Math.max(rowH, f.h); W = Math.max(W, cx); }
    const page = document.createElement("canvas"); page.width = W; page.height = cy + rowH; const g = page.getContext("2d");
    const stateOf = new Map(); for (const [k, st] of Object.entries(S.states)) for (const [x, y] of st.f) { const key = [x, y, st.w, st.h].join(); if (!stateOf.has(key)) stateOf.set(key, k); }
    for (const f of list) {
      const t = document.createElement("canvas"); t.width = f.w; t.height = f.h; const tx = t.getContext("2d"); tx.drawImage(src, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
      const im = tx.getImageData(0, 0, f.w, f.h); paintWeaverFrame(im.data, f.w, f.h, spec, stateOf.get([f.x, f.y, f.w, f.h].join())); g.putImageData(im, f.nx, f.ny);
    }
    const states = {}; for (const [k, st] of Object.entries(S.states)) states[k] = { ...st, f: st.f.map(([x, y]) => { const m = uniq.get([x, y, st.w, st.h].join()); return [m.nx, m.ny]; }) };
    return { page, states, kind: S.kind, origin: S.origin };
  }
  global.TBMakers = { threadlingOptions, randomThreadling, drawThreadling, houseParts, randomHouse, drawHouse, weaverOptions, randomWeaver, buildWeaver };
})(window);
