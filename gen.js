/* Threadbare Card Studio - scene engine.
 * Builds a portrait card scene (696 x 1038) from a recipe ("spec") using tiles and
 * sprites exported from the Threadbare Godot project. Deterministic: same spec, same picture.
 */
(function (global) {
  "use strict";
  const CELL = 64;
  const NB = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

  // Characters that may appear on only one card in a collection.
  const UNIQUE = {
    eternal_loom: "The Eternal Loom", juggler: "The juggling Elder", elder_pink: "The pink-robed staff Elder",
    elder_purple: "The purple-robed staff Elder", monk: "Moss MothBane (monk)", musician: "The Musician",
    cat: "The Frays End cat", button_girl: "Bree ButtonBoon", weaver: "The StoryWeaver",
  };
  function uniqueKey(stamp) {
    if (stamp.startsWith("juggler_")) return "juggler";
    if (stamp.startsWith("weaver_")) return "weaver";
    return UNIQUE[stamp] ? stamp : null;
  }

  // ---------- seeded helpers ----------
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    const f = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    f.range = (lo, hi) => lo + f() * (hi - lo);
    f.int = (n) => Math.floor(f() * n);
    f.pick = (arr) => arr[Math.floor(f() * arr.length)];
    return f;
  }
  function hash2(x, y, s) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967295 * 2 - 1;
  }
  function noise(seed, freq) {
    return (x, y) => {
      let v = 0, amp = 1, f = freq, tot = 0;
      for (let o = 0; o < 2; o++) {
        const X = x * f, Y = y * f, x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0;
        const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        const a = hash2(x0, y0, seed + o), b = hash2(x0 + 1, y0, seed + o), c = hash2(x0, y0 + 1, seed + o), d = hash2(x0 + 1, y0 + 1, seed + o);
        v += amp * ((a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy);
        tot += amp; amp *= 0.5; f *= 2;
      }
      return v / tot;
    };
  }
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
  const pt = (v, d) => (Array.isArray(v) && v.length >= 2 ? [num(v[0], d[0]), num(v[1], d[1])] : d);
  const px = (cx, cy) => [cx * CELL + 32, cy * CELL + 32];
  const cellOf = (x, y) => [Math.floor(x / CELL), Math.floor(y / CELL)];

  const TIMES = {
    dawn: { tint: [255, 214, 196], lights: 0.6 }, morning: { tint: [255, 247, 236], lights: 0 },
    midday: { tint: [255, 255, 255], lights: 0 }, afternoon: { tint: [255, 241, 222], lights: 0 },
    golden: { tint: [255, 214, 160], lights: 0.35 }, dusk: { tint: [176, 150, 210], lights: 0.9 },
    night: { tint: [78, 92, 150], lights: 1.0 },
  };
  const ANIMALS = {
    sheep: ["sheep", "sheep_2"], bunny: ["bunny_blue", "bunny_brown", "bunny_green", "bunny_pink", "bunny_yellow"],
    capycorn: ["capycorn_dark_brown", "capycorn_gray", "capycorn_light_brown", "capycorn_purple", "capycorn_yellow"],
    butterfly: ["butterfly", "butterfly_2", "butterfly_3"],
    ink: ["ink_blue", "ink_green", "ink_yellow", "ink_red", "ink_purple"],
    ink_attack: ["ink_attack_blue", "ink_attack_green", "ink_attack_yellow", "ink_attack_red", "ink_attack_purple"],
    vore: ["vore_blue", "vore_green", "vore_orange", "vore_red", "vore_gray", "vore_walk_blue", "vore_walk_green", "vore_walk_orange", "vore_walk_red", "vore_walk_gray"],
    torch: ["torch_blue", "torch_green", "torch_orange", "torch_red", "torch_gray"],
    moth: ["moth", "moth_fly"], witch: ["witch_blue", "witch_brown", "witch_green", "witch_pink", "witch_purple"],
    hushroom: ["hiding_mushroom"],
  };
  const TREE_COLOURS = ["green", "blue", "yellow", "red", "purple"];
  const SCATTER = {
    flower: ["bush", "mushroom"], bush: ["bush"], mushroom: ["mushroom"], crochet: ["bush"], rock: ["rock"], /* LoreQuest art only: the flowers and crochet were learner-made */
    books: ["books"], spool: ["spool"], butterfly: ANIMALS.butterfly, hushroom: ["hiding_mushroom"], potion: ["potion_1", "potion_2"],
    barley: ["barley"], carrot: ["carrot"], tomato: ["tomato"], water_rock: ["water_rock"], fabric_rock: ["fabric_rock"],
    singing_stone: ["singing_stone_0", "singing_stone_1", "singing_stone_2", "singing_stone_3", "singing_stone_4", "singing_stone_5"],
    barrel: ["barrel"], needle: ["needle"], sign: ["sign"],
  };

  // ---------- scene model ----------
  class Scene {
    constructor(spec, assets, D) {
      this.D = D;
      this.spec = spec || {};
      this.A = assets;
      this.seed = num(this.spec.seed, 1) | 0;
      this.grid = {};
      for (const k of ["wet", "voidc", "high", "meadow", "bridge", "fence", "occ", "pathcell"]) this.grid[k] = new Uint8Array(this.D.gw * this.D.gh);
      this.path = new Array(this.D.gw * this.D.gh).fill(null);
      this.stamps = []; this.lights = []; this.townieN = 0; this.warnings = [];
      this.base = ["grass", "sand", "dirt", "lightgrass"].includes(this.spec.ground) ? this.spec.ground : "grass";
      this.ink = !!this.spec.ink;
      this.spots = [];
    }
    idx(x, y) { return (x < this.D.gx0 || x > this.D.gx1 || y < this.D.gy0 || y > this.D.gy1) ? -1 : (y - this.D.gy0) * this.D.gw + (x - this.D.gx0); }
    get(k, x, y) { const i = this.idx(x, y); return i < 0 ? 0 : this.grid[k][i]; }
    set(k, x, y, v = 1) { const i = this.idx(x, y); if (i >= 0) this.grid[k][i] = v; }
    land(x, y) { return this.idx(x, y) >= 0 && !this.get("wet", x, y) && !this.get("voidc", x, y); }
    free(x, y) { return this.land(x, y) && !this.get("occ", x, y); }
    mark(x, y, rx = 0, ry = 0) { for (let dx = -rx; dx <= rx; dx++) for (let dy = -ry; dy <= ry; dy++) this.set("occ", x + dx, y + dy); }
    cells(fn) { const out = []; for (let y = this.D.gy0; y <= this.D.gy1; y++) for (let x = this.D.gx0; x <= this.D.gx1; x++) if (fn(x, y)) out.push([x, y]); return out; }
    blob(cx, cy, r, seed, wobble = 1.0) {
      const n = noise(seed, 0.25);
      return this.cells((x, y) => Math.hypot(x - cx, y - cy) + n(x, y) * wobble * 2 <= r);
    }
    stamp(name, x, y, o = {}) {
      if (!(String(name).includes(":") ? this.A.get(name) : this.A.has(name))) { this.warnings.push("Unknown sprite: " + name); return null; }
      const s = { k: name, x, y, flip: !!o.flip, s: o.scale || 1, a: o.alpha == null ? 1 : o.alpha, grey: !!o.ghost, z: o.z || 0 };
      this.stamps.push(s); return s;
    }
    taken(x, y, d = 44) { for (const [a, b] of this.spots) if (Math.hypot(a - x, b - y) < d) return true; this.spots.push([x, y]); return false; }
    townie(x, y, faceLeft, scale) {
      const r = rng(this.seed * 31 + (++this.townieN) * 977);
      const n = String(r.int(48)).padStart(2, "0");
      this.mark(...cellOf(x, y));
      return this.stamp("townie_" + n, x, y, { flip: !faceLeft, scale });
    }
    light(x, y, colour, size = 1, energy = 1) { this.lights.push({ x, y, c: colour || [255, 200, 110], r: 128 * size, e: energy }); }

    // ---------- operations ----------
    run() {
      const ops = Array.isArray(this.spec.ops) ? this.spec.ops : [];
      // ground-shaping first, then features, then trees, then dressing
      const phase = (o) => ({ lake: 0, river: 0, coast: 0, pond: 0, void: 0, plateau: 1, meadow: 1 })[o.op] ?? ((o.op === "forest" || o.op === "edgeTrees") ? 3 : (o.op === "scatter" ? 4 : 2));
      const sorted = ops.map((o, i) => [o, i]).filter(([o]) => o && typeof o.op === "string").sort((a, b) => phase(a[0]) - phase(b[0]) || a[1] - b[1]);
      for (const [o, i] of sorted) {
        const fn = this["op_" + o.op];
        if (!fn) { this.warnings.push("Unknown op: " + o.op); continue; }
        try { fn.call(this, o, this.seed + i * 101); } catch (e) { this.warnings.push(o.op + ": " + e.message); }
      }
      return this;
    }
    op_lake(o, s) {
      const amt = Math.max(0, Math.min(1, num(o.amount, 0.35))), n = noise(num(o.seed, s), num(o.scale, 0.1));
      const t = (amt * 2 - 1) * 0.55;
      for (const [x, y] of this.cells((x, y) => n(x, y) < t)) this.set("wet", x, y);
    }
    op_pond(o, s) { const [x, y] = pt(o.at, [5, 8]); for (const [a, b] of this.blob(x, y, num(o.size, 2.5), num(o.seed, s), 0.8)) this.set("wet", a, b); }
    op_river(o, s) {
      const w = Math.max(1, Math.round(num(o.width, 2))), amp = num(o.wiggle, 2), off = num(o.offset, 0), ph = num(o.seed, s) % 7;
      const vertical = o.dir !== "horizontal";
      for (let t = -4; t <= (vertical ? this.D.rows : this.D.cols) + 4; t++) {
        const c = Math.round((vertical ? 5 : 8) + off + Math.sin(t * 0.33 + ph) * amp);
        for (let k = 0; k < w; k++) { const a = c - Math.floor(w / 2) + k; vertical ? this.set("wet", a, t) : this.set("wet", t, a); }
      }
    }
    op_coast(o, s) {
      const side = o.side || "bottom", d = Math.max(1, num(o.depth, 5)), n = noise(num(o.seed, s), 0.2);
      for (const [x, y] of this.cells((x, y) => {
        const wob = Math.round(n(side === "bottom" || side === "top" ? x : y, 0) * 3);
        if (side === "bottom") return y >= this.D.rows - d + wob; if (side === "top") return y <= d - 1 + wob;
        if (side === "left") return x <= d - 1 + wob; return x >= this.D.cols - d + wob;
      })) this.set("wet", x, y);
    }
    op_void(o, s) {
      const mode = o.mode || "edge", n = noise(num(o.seed, s), num(o.scale, 0.12));
      let cells = [];
      if (mode === "patches") { const t = 0.6 - Math.max(0, Math.min(1, num(o.amount, 0.3))) * 1.2; cells = this.cells((x, y) => n(x, y) > t); }
      else if (mode === "floating") {
        const isl = Array.isArray(o.islands) && o.islands.length ? o.islands : [[this.D.cols*0.28, this.D.rows*0.18, 2], [this.D.cols*0.72, this.D.rows*0.42, 1.8], [this.D.cols*0.28, this.D.rows*0.66, 2], [this.D.cols*0.72, this.D.rows*0.9, 1.8]];
        const keep = new Set();
        isl.forEach((v, i) => { for (const [a, b] of this.blob(num(v[0], 5), num(v[1], 8), num(v[2], 2), s + i * 7, 0.7)) keep.add(a + "," + b); });
        cells = this.cells((x, y) => !keep.has(x + "," + y));
      } else {
        const side = o.side || "right", d = Math.max(1, num(o.depth, 3));
        cells = this.cells((x, y) => {
          const wob = Math.round(Math.sin((side === "top" || side === "bottom" ? x : y) * 0.8 + s) * 1.2 + n(x, y) * 1.5);
          if (side === "right") return x >= this.D.cols - d + wob; if (side === "left") return x <= d - 1 + wob;
          if (side === "top") return y <= d - 1 + wob; return y >= this.D.rows - d + wob;
        });
      }
      for (const [x, y] of cells) { this.set("voidc", x, y); this.set("occ", x, y); }
    }
    op_meadow(o, s) {
      const n = noise(num(o.seed, s), 0.11), t = 0.6 - Math.max(0, Math.min(1, num(o.amount, 0.45))) * 1.2;
      for (const [x, y] of this.cells((x, y) => n(x, y) > t)) this.set("meadow", x, y);
    }
    op_plateau(o, s) {
      const [x, y] = pt(o.at, [5, 5]);
      const cells = this.blob(x, y, num(o.size, 3), num(o.seed, s), 0.6).filter(([a, b]) => this.land(a, b));
      for (const [a, b] of cells) this.set("high", a, b);
      for (const [a, b] of cells) if (!this.get("high", a, b + 1)) { this.set("occ", a, b); this.set("occ", a, b + 1); }
    }
    op_road(o, s) {
      const [ax, ay] = pt(o.from, [5, -2]).map(Math.round), [bx, by] = pt(o.to, [5, 18]).map(Math.round);
      this.roadCells(ax, ay, bx, by, o.surface === "sand" ? "sand" : "dirt", Math.max(1, Math.round(num(o.width, 1))), num(o.seed, s));
    }
    roadCells(ax, ay, bx, by, surface, width, seed) {
      const r = rng(seed + ax * 31 + by * 17);
      let x = ax, y = ay; const pts = [[x, y]]; let g = 0;
      while ((x !== bx || y !== by) && g++ < 200) {
        const dx = Math.sign(bx - x), dy = Math.sign(by - y);
        if (dx && (!dy || r() < 0.45)) x += dx; else y += dy;
        pts.push([x, y]);
      }
      for (const [px0, py0] of pts) for (let w = 0; w < width; w++) for (const [ex, ey] of [[w, 0], [0, w]]) {
        const cx = px0 + ex, cy = py0 + ey; const i = this.idx(cx, cy); if (i < 0) continue;
        if (this.get("voidc", cx, cy)) continue;
        if (this.get("wet", cx, cy)) this.set("bridge", cx, cy);
        else { this.path[i] = surface; this.set("occ", cx, cy); this.set("pathcell", cx, cy); }
      }
    }
    op_square(o, s) { const [x, y] = pt(o.at, [5, 8]); this.square(x, y, num(o.size, 1.8), num(o.seed, s), o.surface === "dirt" ? "dirt" : "sand"); }
    square(x, y, r, seed, surface) {
      for (const [a, b] of this.blob(x, y, r, seed, 0.5)) if (this.land(a, b)) { this.path[this.idx(a, b)] = surface; this.set("occ", a, b); this.set("pathcell", a, b); }
    }
    building(kind, cx, cy, at) {
      const name = String(kind).includes(":") || ["house_1", "house_2", "ruined_house", "inn", "temple", "tower"].includes(kind) ? kind : "house_1";
      const [x, y] = at || px(cx, cy);
      this.stamp(name, x, y + 20);
      this.mark(cx, cy, 1, 1); this.mark(cx, cy - 2, 1, 0);
      return { name, x, y: y + 20 };
    }
    op_building(o) { const [x, y] = pt(o.at, [5, 6]); this.building(o.kind, Math.round(x), Math.round(y)); }
    op_hamlet(o, s) {
      const [cx, cy] = pt(o.at, [5, 8]).map(Math.round), n = Math.max(1, Math.min(8, num(o.houses, 4)));
      const surface = o.surface === "dirt" ? "dirt" : "sand", kinds = Array.isArray(o.kinds) && o.kinds.length ? o.kinds : ["house_1", "house_2"];
      const r = rng(num(o.seed, s));
      this.square(cx, cy, num(o.green, 1.6), s, surface);
      const a0 = r() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = a0 + i * Math.PI * 2 / n + r.range(-0.3, 0.3), d = r.range(3.2, 4.2);
        const hx = cx + Math.round(Math.cos(a) * d), hy = cy + Math.round(Math.sin(a) * d * 1.1);
        if (!this.land(hx, hy) || this.get("occ", hx, hy)) continue;
        this.building(kinds[i % kinds.length], hx, hy);
        this.roadCells(hx, hy + 1, cx, cy, surface, 1, s + i);
        if (o.gardens !== false && r() < 0.65) {
          const gx = hx + (r() < 0.5 ? 2 : -2);
          for (let k = 0; k < 3; k++) { const gy = hy + k - 1; if (this.free(gx, gy)) { const [qx, qy] = px(gx, gy); this.stamp(["carrot", "tomato", "barley"][k % 3], qx, qy + 16); this.set("occ", gx, gy); } }
        }
      }
    }
    op_field(o, s) {
      const rc = Array.isArray(o.rect) ? o.rect.map((v) => Math.round(num(v, 0))) : [1, 8, 6, 4];
      const [x0, y0, w, h] = rc, crops = Array.isArray(o.crops) && o.crops.length ? o.crops : ["barley"], fenced = o.fenced !== false;
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
        if (!this.land(x, y)) continue; const i = this.idx(x, y);
        this.path[i] = "dirt"; this.set("occ", x, y);
        const edge = x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1;
        if (fenced && edge) { this.set("fence", x, y); continue; }
        const k = ["barley", "carrot", "tomato"].includes(crops[y % crops.length]) ? crops[y % crops.length] : "barley";
        const [qx, qy] = px(x, y); this.stamp(k, qx - 14, qy + 18); this.stamp(k, qx + 14, qy + 18);
      }
    }
    op_pen(o, s) {
      const [x0, y0, w, h] = Array.isArray(o.rect) ? o.rect.map((v) => Math.round(num(v, 0))) : [2, 8, 6, 5];
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
        if (!this.land(x, y)) continue; this.set("occ", x, y);
        if (x === x0 || y === y0 || x === x0 + w - 1 || y === y0 + h - 1) this.set("fence", x, y);
      }
      const r = rng(num(o.seed, s)), list = Array.isArray(o.assets) && o.assets.length ? o.assets : this.variants(o.animal || "sheep", o.variants);
      for (let i = 0; i < num(o.count, 5); i++) {
        const x = r.range(x0 * 64 + 80, (x0 + w) * 64 - 80), y = r.range(y0 * 64 + 80, (y0 + h) * 64 - 60);
        this.stamp(list[i % list.length], x, y, { flip: r() < 0.5 });
      }
    }
    variants(animal, want) {
      const all = ANIMALS[animal] || ANIMALS.sheep;
      if (Array.isArray(want) && want.length) {
        const f = all.filter((n) => want.some((w) => n.endsWith("_" + w) || n === animal + "_" + w));
        if (f.length) return f;
      }
      return all;
    }
    op_camp(o, s) {
      const [cx, cy] = pt(o.at, [5, 8]).map(Math.round), [x, y] = px(cx, cy);
      if (o.fire !== false) {
        for (let i = 0; i < 7; i++) { const a = i * Math.PI * 2 / 7; this.stamp("rock", x + Math.cos(a) * 26, y + Math.sin(a) * 16 + 10, { scale: 0.45 }); }
        this.light(x, y, [255, 150, 60], 1.4, 1.5); this.fires = (this.fires || []).concat([[x, y]]);
      }
      this.mark(cx, cy, 1, 1);
      const n = Math.max(0, Math.min(8, num(o.people, 3)));
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + Math.PI * 0.15 + i * (Math.PI * 2 * 0.85) / Math.max(1, n);
        const qx = x + Math.cos(a) * 110, qy = y + Math.sin(a) * 85 + 10;
        if (o.witches && i === 0) this.stamp(rng(s).pick(ANIMALS.witch), qx, qy, { flip: qx > x }); else this.townie(qx, qy, qx > x);
      }
      this.stamp("spool", x + 80, y + 70); this.stamp("books", x - 90, y + 66);
    }
    op_crowd(o, s) {
      const [cx, cy] = pt(o.at, [5, 8]), [x, y] = px(cx, cy), rad = num(o.radius, 2.5) * 64, n = Math.min(14, num(o.count, 4));
      const r = rng(num(o.seed, s)); let placed = 0, tries = 0;
      while (placed < n && tries++ < 300) {
        const qx = x + r.range(-rad, rad), qy = y + r.range(-rad, rad) * 0.8, [a, b] = cellOf(qx, qy);
        if (this.land(a, b) && !(this.get("high", a, b - 1) && !this.get("high", a, b)) && !this.taken(qx, qy)) {
          this.townie(qx, qy, qx > x, o.small ? 0.8 : 1); placed++;
        }
      }
    }
    op_herd(o, s) {
      const r = rng(num(o.seed, s)), list = Array.isArray(o.assets) && o.assets.length ? o.assets : this.variants(o.animal || "sheep", o.variants);
      const ar = Array.isArray(o.area) ? o.area.map((v) => num(v, 0)) : [0.5, 1, this.D.cols - 1, this.D.rows - 1.5];
      let done = 0, tries = 0; const n = Math.min(20, num(o.count, 5));
      while (done < n && tries++ < n * 60) {
        const x = r.range(ar[0] * 64, (ar[0] + ar[2]) * 64), y = r.range(ar[1] * 64, (ar[1] + ar[3]) * 64), [a, b] = cellOf(x, y);
        const flying = o.animal === "butterfly" || o.animal === "moth";
        if (!flying && (!this.land(a, b) || this.get("occ", a, b))) continue;
        if (this.taken(x, y, 50)) continue;
        this.stamp(list[r.int(list.length)], x, y, { flip: r() < 0.5, ghost: !!o.ghost, alpha: o.ghost ? 0.6 : 1 });
        if (!flying) this.set("occ", a, b);
        if (o.animal === "torch") this.light(x + 26, y - 20, [255, 170, 80], 1.0, 1.2);
        done++;
      }
    }
    op_place(o) {
      const [cx, cy] = pt(o.at, [5, 8]), x = cx * 64 + 32, y = cy * 64 + 32;
      let name = String(o.stamp || "");
      if (name === "townie") { this.townie(x, y, !o.flip, o.scale); return; }
      if (ANIMALS[name]) name = this.variants(name, o.variant ? [o.variant] : null)[0];
      const st = this.stamp(name, x, y, { flip: !!o.flip, scale: num(o.scale, 1), alpha: num(o.alpha, 1), ghost: !!o.ghost });
      if (st) this.mark(Math.floor(cx), Math.floor(cy), name === "eternal_loom" || name === "temple" ? 2 : 0, name === "eternal_loom" ? 2 : 0);
      if (name.startsWith("torch_")) this.light(x + 26, y - 20, [255, 170, 80], 1.0, 1.2);
    }
    op_ring(o, s) {
      const [cx, cy] = pt(o.at, [5, 8]), x = cx * 64 + 32, y = cy * 64 + 32, rad = num(o.radius, 2.4) * 64, n = Math.max(1, Math.min(12, num(o.count, 5)));
      const key = o.of || "witch"; const r = rng(num(o.seed, s));
      const list = ANIMALS[key] || SCATTER[key] || [key];
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + i * Math.PI * 2 / n, qx = x + Math.cos(a) * rad, qy = y + Math.sin(a) * rad * 0.8;
        if (key === "townie") this.townie(qx, qy, qx > x); else this.stamp(list[i % list.length], qx, qy, { flip: qx > x });
        this.mark(...cellOf(qx, qy));
      }
      this.mark(Math.round(cx), Math.round(cy), 1, 1);
    }
    op_light(o) { const [cx, cy] = pt(o.at, [5, 8]); this.light(cx * 64 + 32, cy * 64 + 32, Array.isArray(o.colour) ? o.colour : null, num(o.size, 1), num(o.energy, 1)); }
    op_trees(o, s) {
      const r = rng(s), cols = Array.isArray(o.colours) && o.colours.length ? o.colours : TREE_COLOURS;
      for (const p of (Array.isArray(o.at) ? o.at : [])) { const [cx, cy] = pt(p, [5, 5]); this.tree(cx * 64 + 32, cy * 64 + 32, r.pick(cols)); this.mark(Math.floor(cx), Math.floor(cy)); }
    }
    tree(x, y, colour) {
      if (colour === "void") return this.stamp("tree_void_" + (Math.abs(Math.round(x + y)) % 3), x, y);
      return this.stamp("tree_" + (TREE_COLOURS.includes(colour) ? colour : "green"), x, y);
    }
    op_forest(o, s) {
      const dens = Math.max(0, Math.min(1, num(o.density, 0.5))), t = 0.55 - dens * 1.0;
      const n = noise(num(o.seed, s), num(o.scale, 0.13)), r = rng(num(o.seed, s) + 5);
      const cols = Array.isArray(o.colours) && o.colours.length ? o.colours : TREE_COLOURS, vt = num(o.voidTrees, 0), sp = num(o.spacing, 62);
      const subjects = this.stamps.map((q) => [q.x, q.y]);
      for (let y = this.D.gy0; y <= this.D.gy1; y++) for (let x = this.D.gx0; x <= this.D.gx1; x++) if (this.get("pathcell", x, y)) subjects.push([x * 64 + 32, y * 64 + 12]);
      const area = Array.isArray(o.area) ? o.area.map((v) => num(v, 0)) : null;
      let row = 0;
      for (let y = -40; y < this.D.H + 72; y += sp * 0.8, row++) for (let x = -40 + (row % 2 ? sp / 2 : 0); x < this.D.W + 44; x += sp) {
        const qx = x + r.range(-16, 16), qy = y + r.range(-14, 14), [a, b] = cellOf(qx, qy);
        if (area && (qx < area[0] * 64 || qx > (area[0] + area[2]) * 64 || qy < area[1] * 64 || qy > (area[1] + area[3]) * 64)) continue;
        if (!this.land(a, b) || this.get("occ", a, b) || n(qx / 64, qy / 64) <= t) continue;
        if (subjects.some(([sx, sy]) => Math.abs(qx - sx) < 58 && qy - sy > -30 && qy - sy < 160)) continue;
        if (Array.isArray(o.treeAssets) && o.treeAssets.length && !(vt > 0 && r() < vt)) this.stamp(r.pick(o.treeAssets), qx, qy);
        else if (vt > 0 && r() < vt) this.tree(qx, qy, "void"); else this.tree(qx, qy, r.pick(cols));
        this.set("occ", a, b);
      }
    }
    op_edgeTrees(o, s) {
      const r = rng(s), cols = Array.isArray(o.colours) && o.colours.length ? o.colours : ["green", "blue", "yellow"], d = num(o.depth, 2);
      for (const [x, y] of this.cells((x, y) => x < d - 1 || x > this.D.cols - d || y < d - 1 || y > this.D.rows - d)) {
        if (this.free(x, y) && r() < 0.7) { const tx = x * 64 + 32 + r.range(-14, 14), ty = y * 64 + 32 + r.range(-10, 10); if (Array.isArray(o.treeAssets) && o.treeAssets.length) this.stamp(r.pick(o.treeAssets), tx, ty); else this.tree(tx, ty, r.pick(cols)); this.set("occ", x, y); }
      }
    }
    // Places the given assets (any library ids) on clear land: round a point (at + radius, in cells) or in an area.
    // Each asset is used once unless repeat is set; big things (sizes in cells) keep their cells clear of trees.
    op_dress(o, s) {
      const r = rng(num(o.seed, s)), list = (Array.isArray(o.assets) ? o.assets : []).filter((k) => this.A.get(String(k).includes(":") ? k : "game:" + k));
      if (!list.length) return;
      const n = Math.min(40, num(o.count, list.length)), gap = num(o.spacing, 52), big = !!o.big;
      const [cx, cy] = Array.isArray(o.at) ? pt(o.at, [5, 5]) : [null, null], rad = num(o.radius, 3);
      const ar = Array.isArray(o.area) ? o.area.map((v) => num(v, 0)) : [0.5, 0.8, this.D.cols - 1, this.D.rows - 1.4];
      let done = 0, tries = 0;
      while (done < n && tries++ < n * 80) {
        let x, y;
        if (cx != null) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad; x = (cx + Math.cos(a) * d) * 64 + 32; y = (cy + Math.sin(a) * d * 0.8) * 64 + 32; }
        else { x = r.range(ar[0] * 64, (ar[0] + ar[2]) * 64); y = r.range(ar[1] * 64, (ar[1] + ar[3]) * 64); }
        if (x < 24 || y < 40 || x > this.D.W - 24 || y > this.D.H - 8) continue;
        const [a, b] = cellOf(x, y);
        if (!o.flying && (!this.land(a, b) || this.get("occ", a, b) || this.get("pathcell", a, b) && big)) continue;
        if (this.taken(x, y, gap)) continue;
        const k = o.repeat ? list[r.int(list.length)] : list[done % list.length];
        this.stamp(k, x, y, { flip: o.noFlip ? false : r() < 0.5 });
        if (big) this.mark(a, b, 1, 1); else if (!o.flying) this.set("occ", a, b);
        if (o.light) this.light(x, y - 30, o.light, 0.9, 1.1);
        done++;
      }
    }
    op_scatter(o, s) {
      const kind = SCATTER[o.kind] ? o.kind : "flower", list = SCATTER[kind], r = rng(num(o.seed, s));
      const ar = Array.isArray(o.area) ? o.area.map((v) => num(v, 0)) : [0, 0, this.D.cols, this.D.rows];
      const n = Math.min(60, num(o.count, 10)); let done = 0, tries = 0;
      while (done < n && tries++ < n * 30) {
        const x = r.range(ar[0] * 64 + 6, (ar[0] + ar[2]) * 64 - 6), y = r.range(ar[1] * 64 + 6, (ar[1] + ar[3]) * 64 - 6), [a, b] = cellOf(x, y);
        if (kind === "water_rock") { if (!this.get("wet", a, b) || this.get("bridge", a, b)) continue; }
        else if (kind !== "butterfly" && (!this.land(a, b) || this.get("occ", a, b))) continue;
        this.stamp(list[r.int(list.length)], x, y, { scale: kind === "rock" ? 0.6 : 1, flip: r() < 0.5 });
        done++;
      }
    }
  }


  function dims(W, H) {
    const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
    const D = { W, H, cols, rows, gx0: -3, gy0: -3, gx1: cols + 2, gy1: rows + 2 };
    D.gw = D.gx1 - D.gx0 + 1; D.gh = D.gy1 - D.gy0 + 1; return D;
  }
  // Run a recipe and bake it into editable project layers.
  function generate(spec, W, H, assets) {
    const D = dims(W, H), sc = new Scene(spec, assets, D).run();
    const enc = (arr) => Array.from(arr, (v) => v ? 1 : 0).join("");
    const path = sc.path.map((p) => p === "sand" ? 1 : p === "dirt" ? 2 : 0).join("");
    const terrain = { gx0: D.gx0, gy0: D.gy0, gw: D.gw, gh: D.gh, base: sc.base,
      water: enc(sc.grid.wet), meadow: enc(sc.grid.meadow), cliff: enc(sc.grid.high), path, void: enc(sc.grid.voidc), bridge: enc(sc.grid.bridge), fence: enc(sc.grid.fence) };
    const sprites = sc.stamps.map((s) => ({ asset: String(s.k).includes(":") ? s.k : "game:" + s.k, x: Math.round(s.x), y: Math.round(s.y), flip: s.flip, scale: s.s, opacity: s.a, ghost: s.grey }));
    const lights = sc.lights.map((l) => ({ x: Math.round(l.x), y: Math.round(l.y), colour: l.c, size: +(l.r / 128).toFixed(2), energy: l.e }));
    return { terrain, sprites, lights, ink: sc.ink, warnings: sc.warnings };
  }
  global.TBGen = { generate, dims, rng, hash2, noise, UNIQUE, uniqueKey, ANIMALS, SCATTER, TREE_COLOURS, TIMES, CELL, NB };
})(window);
