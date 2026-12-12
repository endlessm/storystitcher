/* StoryStitcher's Admin button: facilitator settings behind the admin PIN (the same PIN as the Village's).
   Learners see only the button; everything else needs the PIN. Settings so far:
   - Dev mode: the copy of StoryStitcher for trying out new mechanics, tile sets and kits before learners see them
     (dev/, see dev/README.md). Admin view stays on when you switch, so there's no second PIN. */
(function () {
  const $ = (id) => document.getElementById(id), tr = (s) => (window.TBi18n ? window.TBi18n.t(s) : s);
  const PIN_HASH = "c49eb6bbc8b52fd28e99d42a7f29a3bd0c0f6bdf707fce1d10c6ccacc2e281d6";
  const pinOk = async (p) => { try { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(p).trim())); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") === PIN_HASH; } catch (e) { return false; } };
  if (!$("bAdmin")) return;
  let pin = "", admin = false;
  try { pin = sessionStorage.getItem("tb_pin") || ""; admin = sessionStorage.getItem("tb_admin") === "1" && !!pin; } catch (e) { }

  function setAdmin(on) {
    admin = !!on; $("bAdmin").classList.toggle("on", admin);
    try { if (admin) { sessionStorage.setItem("tb_admin", "1"); sessionStorage.setItem("tb_pin", pin); } else { sessionStorage.removeItem("tb_admin"); sessionStorage.removeItem("tb_pin"); } } catch (e) { }
    $("admLock").hidden = admin; $("admTools").hidden = !admin;
  }
  const open = () => { $("admPin").value = ""; $("admErr").textContent = ""; setAdmin(admin); $("mAdmin").classList.add("on"); setTimeout(() => (admin ? $("admClose") : $("admPin")).focus(), 30); };
  const close = () => { $("mAdmin").classList.remove("on"); $("bAdmin").focus(); };
  async function unlock() {
    const p = $("admPin").value.trim(); if (!p) { $("admErr").textContent = tr("Type the admin PIN."); $("admPin").focus(); return; }
    if (!(await pinOk(p))) { $("admErr").textContent = tr("That PIN isn't right."); $("admPin").select(); return; }
    pin = p; $("admErr").textContent = ""; setAdmin(true); const first = $("admTools").querySelector(".tool:not([hidden])"); (first || $("admClose")).focus();
  }
  $("bAdmin").onclick = open; $("admGo").onclick = unlock; $("admClose").onclick = close; $("admCancel").onclick = close;
  $("admPin").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); unlock(); } };
  $("admOff").onclick = () => { pin = ""; setAdmin(false); close(); };
  $("mAdmin").onclick = (e) => { if (e.target === $("mAdmin")) close(); };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && $("mAdmin").classList.contains("on")) close(); });

  // ----- Dev mode: in and out -----
  const D = window.TBDev, inDev = !!(D && D.on), b = $("admDev");
  const showDev = () => {
    b.hidden = false; b.classList.toggle("in", inDev);
    b.querySelector("b").textContent = tr(inDev ? "Leave Dev mode" : "Open Dev mode");
    b.querySelector("small").textContent = tr(inDev ? "Back to the real StoryStitcher, the one learners use." : "A copy of StoryStitcher for trying out new mechanics, tile sets and kits. Its games go to its own Village.");
  };
  if (inDev) { if (document.querySelector("base")) showDev(); } /* a Dev copy with no real StoryStitcher beside it (the Dev artifact) has nowhere to go back to */
  else fetch("dev/dev.js", { method: "HEAD", cache: "no-store" }).then((r) => { if (r.ok) showDev(); }).catch(() => { });
  b.onclick = () => {
    try { if (inDev) { D.real.set(sessionStorage, "tb_pin", pin); D.real.set(sessionStorage, "tb_admin", "1"); } else { sessionStorage.setItem("dev:tb_pin", pin); sessionStorage.setItem("dev:tb_admin", "1"); } } catch (e) { }
    location.href = inDev ? "index.html" : "dev/"; /* in Dev mode the pages load from the main folder */
  };

  setAdmin(admin);
})();
