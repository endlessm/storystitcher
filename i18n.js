/* StoryStitcher in English and Spanish.
   The page is written in English; in Spanish, every piece of text is swapped for its translation as it appears, so
   panels, messages and the library change language without being rebuilt. A sentence with words in bold is translated
   whole. Text that teams write themselves (names, stories, what friends say) is never touched.
   The Spanish follows Threadbare's own translation (locale/es.po): tú, and the game's names kept as they are. */
(function (global) {
  "use strict";
  const KEY = "tb_lang";
  let lang = "en"; let esLoaded = false;
  try { const s = localStorage.getItem(KEY); if (s === "es" || s === "en") lang = s; } catch (e) { }
  const qs = /[?&]lang=(es|en)\b/.exec(global.location ? location.search : ""); if (qs) lang = qs[1];

  const ES = Object.create(null), ESL = Object.create(null), PAT = [];
  const fem = (x) => x.split(" ").map((w) => (/o$/.test(w) ? w.replace(/o$/, "a") : w)).join(" "); /* "rojo" → "roja", for a casa or a torre */
  const norm = (s) => String(s).replace(/\s+/g, " ").trim();
  // add({english: spanish}); a key with {name} placeholders becomes a pattern
  function add(dict) { esLoaded = true;
    for (const [en, es] of Object.entries(dict)) {
      if (/\{\w+\}/.test(en)) {
        const names = []; const src = norm(en).replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, (m, k) => { names.push(k); return "(.+?)"; });
        PAT.push([new RegExp("^" + src + "$"), names, es, norm(en).replace(/\{\w+\}/g, "").length]);
      } else { ES[norm(en)] = es; ESL[norm(en).toLowerCase()] = es; }
    }
    PAT.sort((a, b) => b[3] - a[3]); /* the most specific pattern wins: "Tree Wool {c}" before "Tree {n}" */
  }
  const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m)) : s);
  function lookup(en, exact) {
    const k = norm(en); if (k in ES) return ES[k]; if (k.toLowerCase() in ESL) return ESL[k.toLowerCase()]; /* "Spools and Needles", title-cased by the library */
    if (exact) return null; /* a sentence with markup in it is translated whole or not at all */
    for (const [re, names, es] of PAT) { const m = re.exec(k); if (m) { const v = {}; names.forEach((n, i) => { let x = lookup(m[i + 1]) || m[i + 1]; if (n === "c" || n === "cf") x = x.toLowerCase(); /* a colour inside a name */ if (n === "cf") x = fem(x); v[n] = x; }); return fill(es, v); } }
    return null;
  }
  // t("Found {n} of {m}", {n, m}): the text in the chosen language
  const t = (en, vars) => fill(lang === "es" ? (lookup(en) ?? en) : en, vars);

  // ---------- the page ----------
  const RICH = new Set(["B", "EM", "I", "STRONG"]), ATTRS = ["placeholder", "title", "aria-label"];
  const skip = (el) => el.closest && el.closest("script,style,[data-no-i18n],.no-i18n");
  const harvest = /[?&]harvest\b/.test(global.location ? location.search : "") ? new Set() : null;
  const miss = (s) => { if (harvest && /[A-Za-z]{2}/.test(s)) harvest.add(norm(s)); };
  function doText(node) {
    const raw = node.__en != null ? node.__en : node.nodeValue; const k = norm(raw); if (!k || !/[A-Za-z]/.test(k)) return;
    const es = lookup(k); if (es == null) { miss(k); return; }
    if (node.__en == null) node.__en = raw;
    const lead = raw.match(/^\s*/)[0], tail = raw.match(/\s*$/)[0], v = lead + es + tail; if (node.nodeValue !== v) node.nodeValue = v;
  }
  function doAttrs(el) {
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue; el.__enA = el.__enA || {};
      const raw = el.__enA[a] != null ? el.__enA[a] : el.getAttribute(a), es = lookup(raw);
      if (es == null) { miss(raw); continue; } el.__enA[a] = raw; if (el.getAttribute(a) !== es) el.setAttribute(a, es);
    }
  }
  function isRich(el) { let txt = false, tag = false; for (const n of el.childNodes) { if (n.nodeType === 3) { if (n.nodeValue.trim()) txt = true; } else if (n.nodeType === 1 && RICH.has(n.tagName)) tag = true; else if (n.nodeType !== 8) return false; } return txt && tag; }
  function walk(root) {
    if (lang !== "es" || !root) return;
    if (root.nodeType === 3) { const p = root.parentElement || document.body; if (!skip(p) && p.tagName !== "TEXTAREA") doText(root); return; }
    if (root.nodeType !== 1 || skip(root)) return;
    const els = [root, ...root.querySelectorAll("*")];
    for (const el of els) {
      if (!el.isConnected || skip(el)) continue; doAttrs(el); /* (a sentence translated whole has replaced its old parts) */
      if (isRich(el)) {
        const raw = el.__enH != null ? el.__enH : el.innerHTML, es = lookup(raw, true);
        if (es != null) { el.__enH = raw; if (el.innerHTML !== es) { busy = true; el.innerHTML = es; busy = false; } continue; }
        if (harvest) harvest.add("HTML:" + norm(raw));
      }
      if (el.tagName !== "TEXTAREA") for (const n of el.childNodes) if (n.nodeType === 3) doText(n); /* what's typed in a box is the team's; its hint is ours */
    }
  }
  function unwalk(root) {
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (el.__enH != null) { el.innerHTML = el.__enH; el.__enH = null; }
      if (el.__enA) { for (const [a, v] of Object.entries(el.__enA)) el.setAttribute(a, v); el.__enA = null; }
      for (const n of el.childNodes) if (n.nodeType === 3 && n.__en != null) { n.nodeValue = n.__en; n.__en = null; }
    }
  }
  let busy = false, obs = null;
  function watch() {
    if (obs || !global.MutationObserver) return;
    obs = new MutationObserver((list) => {
      if (busy || lang !== "es") return; busy = true;
      try {
        for (const m of list) {
          if (m.type === "characterData") { const n = m.target; if (n.__en != null && norm(n.nodeValue) !== norm(lookup(n.__en) || "")) n.__en = null; doText(n); }
          else if (m.type === "attributes") { const el = m.target; if (el.__enA && el.__enA[m.attributeName] != null && el.getAttribute(m.attributeName) !== lookup(el.__enA[m.attributeName])) el.__enA[m.attributeName] = null; doAttrs(el); }
          else { for (const n of m.addedNodes) walk(n); if (m.target.nodeType === 1 && isRich(m.target)) walk(m.target); }
        }
      } finally { busy = false; }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  const listeners = [];
  let esReq = null;
  function loadES() { if (esLoaded) return Promise.resolve(); if (esReq) return esReq;
    esReq = new Promise((res) => { try { const s = document.createElement("script"); s.src = "i18n_es.js"; s.onload = () => res(); s.onerror = () => res(); (document.head || document.documentElement).appendChild(s); } catch (e) { res(); } });
    return esReq; }
  function setLang(l) { if (l !== "es" && l !== "en") return; if (l === "es" && !esLoaded) { loadES().then(() => applyLang(l)); return; } applyLang(l); }
  function applyLang(l) {
    lang = l; try { localStorage.setItem(KEY, l); } catch (e) { }
    document.documentElement.lang = l === "es" ? "es" : "en-GB";
    busy = true; try { if (l === "es") walk(document.body); else unwalk(document.body); } finally { busy = false; }
    syncToggles(); for (const f of listeners) try { f(l); } catch (e) { }
  }
  // the EN | ES switch: any element with data-lang-toggle becomes one
  function syncToggles() { for (const b of document.querySelectorAll("[data-lang-toggle] button")) { const on = b.dataset.l === lang; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); } }
  function makeToggles() {
    for (const box of document.querySelectorAll("[data-lang-toggle]")) {
      if (box.children.length) continue; box.setAttribute("role", "group"); box.setAttribute("aria-label", "Language / Idioma"); box.classList.add("no-i18n");
      for (const [l, n, full] of [["en", "EN", "English"], ["es", "ES", "Español"]]) { const b = document.createElement("button"); b.type = "button"; b.dataset.l = l; b.textContent = n; b.title = full; b.onclick = () => setLang(l); box.appendChild(b); }
    }
    syncToggles();
  }
  function start() { document.documentElement.lang = lang === "es" ? "es" : "en-GB"; makeToggles(); if (lang === "es") { if (esLoaded) { busy = true; try { walk(document.body); } finally { busy = false; } } else { loadES().then(() => { busy = true; try { walk(document.body); } finally { busy = false; } }); } } watch(); }
  if (global.document) { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start(); }
  global.TBi18n = { t, add, setLang, get lang() { return lang; }, onChange: (f) => listeners.push(f), lookup, harvest, refresh: () => { if (lang === "es") { busy = true; try { walk(document.body); } finally { busy = false; } } } };
})(window);
