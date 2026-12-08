// "Automatic collection" section of the popup. Talks to background.js; independent of popup.js.
(function () {
  const el = (id) => document.getElementById(id);
  const REASONS = {
    captcha: "captcha shown", blocked: "blocked / error page", empty_page: "empty page", no_price: "no price found",
    timeout: "page load timeout", save_failed: "save to sheet failed", date_mismatch: "page shows other dates",
    dates_unverified: "dates not in page URL", bad_url: "bad URL in Property_Master", no_window: "no Chrome window open", needs_booking_link: "needs the letsbook.me booking link", window_closed: "retry window closed",
    tab_closed: "tab closed", settings_missing: "URL/token missing", error: "unexpected error"
  };
  const SITE_LABEL = { housr: "Housr", makemytrip: "MMT", goibibo: "Goibibo" };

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
    const enabled = s.enabled !== false;
    el("auto-enabled").checked = enabled;
    el("auto-enabled-label").textContent = enabled ? "On" : "Off";

    const items = s.items || {};
    const c = { saved: 0, failed: 0, retry: 0 };
    for (const v of Object.values(items)) { if (v.status === "ok") c.saved++; else if (v.status === "failed") c.failed++; else if (v.status === "retry") c.retry++; }
    const running = s.running && Date.now() - (s.running.heartbeat || 0) < 3 * 60000;
    const queued = (s.queue || []).length;

    if (!s.lastRunStart) el("auto-last").textContent = running ? "running…" : "never";
    else {
      const parts = [fmtTime(s.lastRunStart), `${c.saved} saved`, `${c.failed} failed`];
      if (c.retry) parts.push(`${c.retry} retry pending`);
      if (running || queued) parts.push(`running, ${queued} left`);
      if (s.runError) parts.push(`⚠️ ${s.runError}`);
      el("auto-last").textContent = parts.join(" · ");
    }

    let next = null;
    try { const a = await chrome.alarms.get("auto-full"); next = a ? a.scheduledTime : null; } catch (e) {}
    el("auto-next").textContent = enabled ? fmtTime(next || s.nextRunAt) : "off";

    const ul = el("auto-failures"); ul.textContent = "";
    const bad = Object.values(items).filter((v) => v.status === "failed" || v.status === "retry").slice(0, 8);
    for (const v of bad) {
      const li = document.createElement("li");
      const when = v.status === "retry" ? ` (retry ${fmtTime(v.retryAt)})` : "";
      li.textContent = `${v.property} · ${SITE_LABEL[v.site] || v.site}: ${REASONS[v.reason] || v.reason}${when}`;
      ul.appendChild(li);
    }
    const lastErr = (s.errors || []).slice(-1)[0];
    const errEl = document.getElementById("auto-error");
    if (errEl) errEl.textContent = lastErr && Date.now() - lastErr.at < 86400000 ? `Last problem ${fmtTime(lastErr.at)}: ${lastErr.message}` : "";
    el("auto-run").disabled = !!running;
  }

  el("auto-enabled").addEventListener("change", async (e) => {
    try { await chrome.runtime.sendMessage({ type: "auto:setEnabled", enabled: e.target.checked }); }
    catch (err) { el("auto-msg").className = "status-error"; el("auto-msg").textContent = "❌ " + err.message; }
    render();
  });

  el("auto-run").addEventListener("click", async () => {
    el("auto-msg").textContent = "⏳ Starting…"; el("auto-msg").className = "";
    try {
      const res = await chrome.runtime.sendMessage({ type: "auto:runNow" });
      el("auto-msg").className = res && res.ok ? "status-info" : "status-error";
      el("auto-msg").textContent = res && res.ok
        ? "▶ Run started. Tabs open in the background one at a time. You can close this popup."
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
