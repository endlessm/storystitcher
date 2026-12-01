/* SceneStitcher Motion exports: animated GIF, video and sprite sheet, rendered one loop at a time. */
(function (global) {
  "use strict";
  const R = () => global.TBRender;

  // ---------- frames ----------
  // One seamless loop, rendered frame by frame. Long loops (slow clouds, fog, petals) are streamed, so only one frame is
  // held in memory at a time.
  function plan(project, A, fps) { const D = R().motionLoop(project, A), n = Math.max(2, Math.round(D * fps)); return { D, n, delay: D / n }; }
  async function frames(project, A, { fps = 12, maxSide = 0, scale = 1, onProgress } = {}) {
    const { D, n, delay } = plan(project, A, fps), out = [];
    for (let i = 0; i < n; i++) {
      out.push(R().renderProject(project, A, maxSide ? crisp(project, maxSide) : scale, 0, (i * D) / n));
      if (onProgress) onProgress(i + 1, n);
      if (i % 3 === 2) await new Promise((r) => setTimeout(r, 0));
    }
    return { frames: out, D, n, delay };
  }
  // Pixel art only stays crisp at a whole-number scale: every frame is drawn at 1x, 2x, 3x... the art's own size (never
  // shrunk, which smears it), the biggest that fits maxSide, up to the canvas's print scale.
  function crisp(project, maxSide, upTo) {
    const big = Math.max(project.worldW, project.worldH), ps = project.pixelScale || 1;
    const k = upTo || Math.max(1, Math.min(Math.max(1, Math.round(ps)), Math.floor((maxSide || big * ps) / big)));
    return k / ps; /* renderProject's outScale */
  }
  const frameAt = (project, A, i, pl, maxSide, k) => R().renderProject(project, A, crisp(project, maxSide, k), 0, (i * pl.D) / pl.n);

  // ---------- GIF ----------
  // Median cut over a 15-bit colour histogram gives one 256-colour palette for the whole loop, so colours never flicker.
  function palette(frames) {
    const hist = new Uint32Array(32768);
    for (const f of frames) {
      const d = f.getContext("2d").getImageData(0, 0, f.width, f.height).data, step = d.length > 8e6 ? 8 : 4;
      for (let i = 0; i < d.length; i += step) hist[((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)]++;
    }
    const cols = []; for (let c = 0; c < 32768; c++) if (hist[c]) cols.push(c);
    let boxes = [cols];
    const ch = (c, k) => (k === 0 ? c >> 10 : k === 1 ? (c >> 5) & 31 : c & 31);
    while (boxes.length < 256) {
      let bi = -1, best = -1, bk = 0;
      boxes.forEach((b, i) => {
        if (b.length < 2) return;
        for (let k = 0; k < 3; k++) { let lo = 31, hi = 0; for (const c of b) { const v = ch(c, k); if (v < lo) lo = v; if (v > hi) hi = v; } const score = (hi - lo) * Math.sqrt(b.reduce((s, c) => s + hist[c], 0)); if (score > best) { best = score; bi = i; bk = k; } }
      });
      if (bi < 0 || best <= 0) break;
      const b = boxes[bi].sort((x, y) => ch(x, bk) - ch(y, bk)); let total = 0; for (const c of b) total += hist[c];
      let acc = 0, cut = 1; for (let i = 0; i < b.length - 1; i++) { acc += hist[b[i]]; if (acc >= total / 2) { cut = i + 1; break; } }
      boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
    }
    const pal = [], lut = new Uint8Array(32768);
    boxes.forEach((b, i) => {
      let r = 0, g = 0, bl = 0, w = 0; for (const c of b) { const h = hist[c]; r += ch(c, 0) * h; g += ch(c, 1) * h; bl += ch(c, 2) * h; w += h; }
      pal.push([Math.round((r / w) * 8.225), Math.round((g / w) * 8.225), Math.round((bl / w) * 8.225)]);
      for (const c of b) lut[c] = i;
    });
    // colours the sample missed map to their nearest palette entry
    const near = (c) => { let bi = 0, bd = 1e9; const r = ch(c, 0) * 8.225, g = ch(c, 1) * 8.225, b = ch(c, 2) * 8.225; pal.forEach((p, i) => { const d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; };
    const seen = new Uint8Array(32768); for (const c of cols) seen[c] = 1;
    while (pal.length < 256) pal.push([0, 0, 0]);
    return { pal, index: (c) => (seen[c] ? lut[c] : (seen[c] = 1, lut[c] = near(c))) };
  }
  function lzw(indices, out) {
    const MIN = 8, CLEAR = 256, EOI = 257; out.push(MIN);
    let buf = [], cur = 0, bits = 0;
    const emit = (code, size) => { cur |= code << bits; bits += size; while (bits >= 8) { buf.push(cur & 255); cur >>= 8; bits -= 8; if (buf.length === 255) { out.push(255, ...buf); buf = []; } } };
    let dict = new Map(), next = EOI + 1, size = MIN + 1;
    emit(CLEAR, size);
    let w = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i], key = w * 256 + k, hit = dict.get(key);
      if (hit !== undefined) { w = hit; continue; }
      emit(w, size);
      if (next < 4096) { dict.set(key, next++); if (next > 1 << size && size < 12) size++; }
      else { emit(CLEAR, size); dict = new Map(); next = EOI + 1; size = MIN + 1; }
      w = k;
    }
    emit(w, size); emit(EOI, size);
    if (bits > 0) buf.push(cur & 255);
    if (buf.length) out.push(buf.length, ...buf);
    out.push(0);
  }
  async function gif(project, A, { fps, maxSide, scale: k, onProgress }) {
    const pl = plan(project, A, fps), sample = [];
    for (let j = 0; j < Math.min(pl.n, 10); j++) sample.push(frameAt(project, A, Math.floor((j * pl.n) / Math.min(pl.n, 10)), pl, maxSide, k));
    const W = sample[0].width, H = sample[0].height, P = palette(sample), parts = [];
    const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, W & 255, W >> 8, H & 255, H >> 8, 0xf7, 0, 0];
    for (const c of P.pal) head.push(c[0], c[1], c[2]);
    head.push(0x21, 0xff, 11, ...[..."NETSCAPE2.0"].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0); // loop forever
    parts.push(new Uint8Array(head));
    // GIF delays are in hundredths; spread the rounding so a loop keeps its exact length
    let acc = 0;
    for (let f = 0; f < pl.n; f++) {
      const want = Math.round((acc + pl.delay) * 100) - Math.round(acc * 100); acc += pl.delay;
      const fr = frameAt(project, A, f, pl, maxSide, k), d = fr.getContext("2d").getImageData(0, 0, W, H).data, idx = new Uint8Array(W * H);
      for (let i = 0, p = 0; i < d.length; i += 4, p++) idx[p] = P.index(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      const out = [0x21, 0xf9, 4, 0, want & 255, want >> 8, 0, 0, 0x2c, 0, 0, 0, 0, W & 255, W >> 8, H & 255, H >> 8, 0];
      lzw(idx, out); parts.push(new Uint8Array(out));
      if (onProgress) onProgress(f + 1, pl.n);
      await new Promise((r) => setTimeout(r, 0));
    }
    parts.push(new Uint8Array([0x3b]));
    return { blob: new Blob(parts, { type: "image/gif" }), w: W, h: H, ...pl };
  }

  // ---------- video ----------
  // Plays the rendered loop into a MediaRecorder: MP4 where the browser can make it, otherwise WebM.
  function videoType() {
    const MR = global.MediaRecorder; if (!MR) return null;
    for (const t of ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]) if (MR.isTypeSupported(t)) return t;
    return null;
  }
  // Frames are rendered as they play; the frame rate is chosen so rendering keeps up, or the video would run slow.
  async function video(project, A, { maxSide, minSeconds = 6, onProgress }) {
    const type = videoType(); if (!type) throw new Error("This browser can't record video. Try the GIF instead.");
    let t0 = performance.now(); const probe = plan(project, A, 24); for (let i = 0; i < 3; i++) frameAt(project, A, i, probe, maxSide);
    const ms = (performance.now() - t0) / 3, fps = Math.max(12, Math.min(24, Math.floor(800 / Math.max(1, ms)))); /* never below 12, or the water animations would skip frames */
    const pl = plan(project, A, fps), loops = pl.D >= minSeconds ? 1 : Math.max(3, Math.ceil(minSeconds / pl.D));
    const first = frameAt(project, A, 0, pl, maxSide), W = first.width & ~1, H = first.height & ~1, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(first, 0, 0);
    const stream = c.captureStream(0), track = stream.getVideoTracks()[0], rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.min(16e6, W * H * 6) }), chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise((r) => (rec.onstop = r));
    // short loops are rendered once and replayed; long ones are rendered on the fly
    const cache = pl.n * loops > pl.n && pl.n <= 120 ? [] : null;
    rec.start(); const total = pl.n * loops; t0 = performance.now();
    for (let k = 0; k < total; k++) {
      const i = k % pl.n; let fr = cache && cache[i];
      if (!fr) { fr = k === 0 ? first : frameAt(project, A, i, pl, maxSide); if (cache) cache[i] = fr; }
      x.drawImage(fr, 0, 0); if (track.requestFrame) track.requestFrame();
      if (onProgress) onProgress(k + 1, total);
      const wait = t0 + (k + 1) * pl.delay * 1000 - performance.now(); await new Promise((r) => setTimeout(r, Math.max(0, wait)));
    }
    rec.stop(); await done;
    return { blob: new Blob(chunks, { type: type.split(";")[0] }), ext: type.includes("mp4") ? "mp4" : "webm", seconds: pl.D * loops, fps, D: pl.D };
  }

  // ---------- sprite sheet ----------
  function sheet(frameList) {
    const n = frameList.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), W = frameList[0].width, H = frameList[0].height;
    const c = document.createElement("canvas"); c.width = W * cols; c.height = H * rows; const x = c.getContext("2d"); x.imageSmoothingEnabled = false;
    frameList.forEach((f, i) => x.drawImage(f, (i % cols) * W, Math.floor(i / cols) * H));
    return { canvas: c, cols, rows, W, H };
  }

  global.TBMotion = { frames, plan, gif, video, videoType, sheet };
})(window);
