// "Price collection" section of the popup: Run now / Stop run and the last run's status.
// Runs start only from here (no schedule). Talks to background.js; independent of popup.js.
(function () {
  const el = (id) => document.getElementById(id);
  const REASONS = {
    wrong_place: "Google showed a different place: nothing saved",
    place_not_found: "Google Maps did not open one place",
    no_rating: "no Google stars on the place",
    captcha: "captcha shown", blocked: "blocked / error page", empty_page: "empty page", no_price: "no price found",
    timeout: "page load timeout", save_failed: "save to sheet failed", date_mismatch: "page shows other dates",
    dates_unverified: "dates not in page URL", bad_url: "bad URL in Property_Master", no_window: "no Chrome window open", needs_booking_link: "needs the letsbook.me booking link", window_closed: "run window (4 h after Run now) closed",
    tab_closed: "tab closed", settings_missing: "URL/token missing", error: "unexpected error",
    wrong_page: "site showed a different page (search/home) instead of the hotel",
    wrong_hotel: "link opens a different hotel: fix the competitor link",
    listing_unavailable: "listing not found on the site (removed or dead link)",
    soft_block: "site served empty pages (it is limiting us): paused",
    site_blocked: "MakeMyTrip/Goibibo blocked us 3 times: skipped for this run",
    goibibo_estimated: "Goibibo blocked: not read this run; the dashboard shows a range from MakeMyTrip"
  };
  // "captcha (window closed)" -> "captcha shown (window closed)"
  const reasonLabel = (r) => { const m = /^(.*?)( \(window closed\))?$/.exec(String(r || "")); return (REASONS[m[1]] || m[1]) + (m[2] || ""); };
  const SITE_LABEL = { housr: "Housr", makemytrip: "MMT", goibibo: "Goibibo", google: "Google stars" };

  const fmtTime = (ms) => {
    if (!ms) return "-";
    const d = new Date(ms);
    const opts = { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false };
    const sameDay = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) === d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
    return sameDay ? d.toLocaleTimeString("en-IN", opts) : d.toLocaleString("en-IN", { ...opts, day: "numeric", month: "short" });
  };

  async function render() {
    try { await renderUnsafe(); }
    catch (e) { try { el("auto-last").textContent = "⚠️ Could not show status: " + e.message; } catch (e2) {} }
  }

  async function renderUnsafe() {
    const s = (await chrome.storage.local.get("auto")).auto || {};

    const items = s.items || {};
    const c = { saved: 0, failed: 0, retry: 0, comp: 0 };
    for (const v of Object.values(items)) { if (v.status === "ok") { c.saved++; if (v.kind === "comp") c.comp++; } else if (v.status === "failed") c.failed++; else if (v.status === "retry") c.retry++; }
    const running = s.running && Date.now() - (s.running.heartbeat || 0) < 3 * 60000;
    const queued = (s.queue || []).length;
    const now = Date.now();
    const w = s.runWindow;
    const windowOpen = !!(w && now >= w.startMs && now < w.endMs);

    const RUN_LABEL = { own: "Our prices", comps: "Competitors", all: "Everything", google: "Google stars" };
    // Rest status: the next run is fast only 3 h after the last MakeMyTrip/Goibibo page.
    let lastOta = s.lastOtaPageAt || 0;
    for (const v of Object.values(items)) if ((v.site === "makemytrip" || v.site === "goibibo") && v.at && v.at > lastOta) lastOta = v.at;
    const restedAt = lastOta ? lastOta + 3 * 3600000 : 0;
    const restEl = el("auto-rest");
    if (running || queued) {
      restEl.textContent = s.runMode === "fast" ? "⚡ This run uses the normal pace (sites were rested)." : "🐢 This run uses the slower safe pace.";
      restEl.style.color = "#555";
    } else if (restedAt && now < restedAt) {
      restEl.textContent = `🐢 Ran less than 3 h ago: a run now uses the slower safe pace. Normal pace again after ${fmtTime(restedAt)}.`;
      restEl.style.color = "#b45309";
    } else {
      restEl.textContent = "⚡ Sites rested: the next run uses the normal pace (~1 h 20 min for everything).";
      restEl.style.color = "#0b7f7a";
    }
    if (!s.lastRunStart) el("auto-last").textContent = running ? "running…" : "never";
    else {
      const parts = [`${fmtTime(s.lastRunStart)} (${RUN_LABEL[s.runScope] || "Everything"})`, `${c.saved} saved` + (c.comp ? ` (${c.comp} competitor)` : ""), `${c.failed} failed`];
      if (c.retry) parts.push(`${c.retry} retry pending` + (windowOpen ? ` (until ${fmtTime(w.endMs)})` : ""));
      const sk = s.skippedSaved || { comp: s.compSkipped || 0 };
      const skipN = (sk.own || 0) + (sk.comp || 0) + (sk.google || 0);
      if (skipN) parts.push(`${skipN} skipped (already saved today)`);
      if (sk.goibiboWeekly) parts.push(`${sk.goibiboWeekly} of our Goibibo pages left for their weekly day`);
      const unsent = (s.outbox || []).filter((e) => !e.bestEffort).length;
      if (unsent) parts.push(`${unsent} waiting to save`);
      if (running || queued) parts.push(`running, ${queued} left`);
      if (s.runError) parts.push(`⚠️ ${s.runError}`);
      el("auto-last").textContent = parts.join(" · ");
    }

    const ul = el("auto-failures"); ul.textContent = "";
    const bad = Object.values(items).filter((v) => v.status === "failed" || v.status === "retry").slice(0, 8);
    for (const v of bad) {
      const li = document.createElement("li");
      const when = v.status === "retry" ? ` (retry ${fmtTime(v.retryAt)})` : "";
      li.textContent = `${v.kind === "comp" ? "Competitor " : ""}${v.property} · ${SITE_LABEL[v.site] || v.site}: ${reasonLabel(v.reason)}${when}`;
      ul.appendChild(li);
    }
    const lastErr = (s.errors || []).slice(-1)[0];
    const errEl = document.getElementById("auto-error");
    if (errEl) errEl.textContent = lastErr && Date.now() - lastErr.at < 86400000 ? `Last problem ${fmtTime(lastErr.at)}: ${lastErr.message}` : "";
    for (const id of RUN_BUTTONS) el(id).disabled = !!running;
    // Stop is only useful while the run still has pages to load or retries to make.
    el("auto-stop").disabled = !(running || queued || (c.retry && windowOpen));
  }

  el("auto-stop").addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "auto:stop" });
      el("auto-msg").className = res && res.ok ? "status-info" : "status-error";
      el("auto-msg").textContent = res && res.ok
        ? "■ Run stopped. The page being loaded now finishes; nothing else is loaded or retried."
        : `❌ ${(res && res.error) || "Could not stop"}`;
    } catch (err) {
      el("auto-msg").className = "status-error";
      el("auto-msg").textContent = "❌ " + err.message;
    }
    render();
  });

  const RUN_BUTTONS = ["auto-run-own", "auto-run-comps", "auto-run", "auto-run-google"];
  for (const id of RUN_BUTTONS) el(id).addEventListener("click", async (ev) => {
    const scope = ev.currentTarget.dataset.scope || "all";
    el("auto-msg").textContent = "⏳ Starting…"; el("auto-msg").className = "";
    try {
      const res = await chrome.runtime.sendMessage({ type: "auto:runNow", scope });
      el("auto-msg").className = res && res.ok ? "status-info" : "status-error";
      el("auto-msg").textContent = res && res.ok
        ? "▶ Run started. Tabs open in the background one at a time. You can close this popup; keep Chrome open until the run finishes."
        : `❌ ${(res && res.error) || "Could not start"}`;
    } catch (err) {
      el("auto-msg").className = "status-error";
      el("auto-msg").textContent = "❌ " + err.message;
    }
    render();
  });

  chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes.auto) render(); });
  render();
})();
