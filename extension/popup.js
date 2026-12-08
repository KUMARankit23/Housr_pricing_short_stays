const $ = (id) => document.getElementById(id);
const NUM = ["listed", "property_discount", "after_discount", "taxes", "coupon_amount", "final"];
const TXT = ["checkin", "checkout", "plan", "coupon_name"];

function read() {
  const r = { site: $("site").value, property: $("property").value };
  TXT.forEach((k) => (r[k] = $(k).value.trim()));
  NUM.forEach((k) => (r[k] = $(k).value === "" ? null : Number($(k).value)));
  r.sold_out = $("sold_out").checked ? "YES" : "NO";
  return r;
}

function refreshFlags() {
  const r = read(); const flags = Parse.audit(r); const el = $("flags");
  if (r.sold_out === "YES") {
    el.className = "ok";
    el.textContent = "✅ SOLD OUT recorded - no price required";
    return;
  }
  if (r.final == null) { el.className = "warn"; el.textContent = "⚠️ No final price yet. Open the price breakup / payment summary page."; return; }
  if (r.computed_total == null) { el.className = "warn"; el.textContent = "⚠️ Cannot audit (after-discount or taxes missing)."; return; }
  el.className = flags.length ? "bad" : "ok";
  el.textContent = flags.length ? "⚠️ Check: " + flags.join("; ") + ` (computed ${r.computed_total})` : `✅ Reconciles: ${r.computed_total} = final`;
}

function updateFetchStatus(message, type = "info") {
  const el = $("fetch-status");
  el.textContent = message;
  el.className = "auto-fetch-status status-" + type;
  if (type === "info") el.className = "auto-fetch-status";
}

async function init() {
  PROPERTIES.forEach((p) => $("property").add(new Option(`${p.name} (${p.city})`, p.name)));
  const saved = await chrome.storage.local.get(["url", "token"]);
  $("url").value = saved.url || ""; $("token").value = saved.token || "";

  updateFetchStatus("🔄 Auto-fetching data from page...", "info");

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = ""; try { host = new URL(tab.url).hostname; } catch (e) {}
  const site = Parse.detectSite(host);
  
  if (!site) { 
    $("msg").style.display = "block"; 
    $("msg").textContent = "⚠️ Open a Housr, MakeMyTrip or Goibibo page first.";
    updateFetchStatus("❌ Not on a supported website", "error");
    return; 
  }
  
  $("site").value = site;
  updateFetchStatus("✅ Detected site: " + site.toUpperCase(), "success");

  try {
    // Enhanced extraction using text patterns (more reliable than DOM selectors)
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: false },
      func: () => {
        return { 
          title: document.title, 
          h1: (document.querySelector("h1") || {}).innerText || "",
          text: document.body ? document.body.innerText : ""
        };
      }
    });
    
    const frames = results.map((x) => x.result).filter(Boolean);
    const frame = frames[0] || {};
    const text = frame.text || "";
    
    // Use regex-based extraction (more reliable for Goibibo)
    const d = Parse.extract(text, site);
    
    const dates = Parse.parseDates(tab.url);
    const prop = Parse.matchProperty(
      [frame.title + " " + frame.h1, decodeURIComponent(tab.url), text.slice(0, 2000)], PROPERTIES);

    if (prop) {
      $("property").value = prop.name;
      updateFetchStatus("✅ Property detected: " + prop.name, "success");
    }
    
    $("checkin").value = dates.checkin || ""; 
    $("checkout").value = dates.checkout || "";
    
    ["listed", "property_discount", "after_discount", "taxes", "coupon_amount", "final"].forEach((k) => { 
      if (d[k] != null) {
        $(k).value = d[k];
      }
    });
    
    if (d.coupon_name) $("coupon_name").value = d.coupon_name;
    
    // Auto-detect sold out status
    const isSoldOut = /sold\s*out|not\s*available|no\s*rooms|unavailable|out of stock/i.test(text.toLowerCase());
    if (isSoldOut) {
      $("sold_out").checked = true;
      updateFetchStatus("🔴 SOLD OUT detected automatically", "warn");
    } else {
      updateFetchStatus("✅ Ready to save", "success");
    }
    
    window._loggedIn = /login or create account/i.test(text) ? "no" : "yes/unknown";

    const missing = [];
    if (!prop) missing.push("property");
    if (!dates.checkin) missing.push("dates");
    if (d.final == null && !isSoldOut) missing.push("final price");
    
    if (missing.length) { 
      $("msg").style.display = "block"; 
      $("msg").textContent = "⚠️ Could not auto-read: " + missing.join(", ") + ". Please fill in manually."; 
    }
  } catch (err) {
    updateFetchStatus("⚠️ Auto-fetch partial (may need manual entry)", "warn");
    console.error("Auto-fetch error:", err);
  }
  
  refreshFlags();
}

document.addEventListener("input", refreshFlags);
$("url").addEventListener("change", () => chrome.storage.local.set({ url: $("url").value.trim() }));
$("token").addEventListener("change", () => chrome.storage.local.set({ token: $("token").value.trim() }));
$("sold_out").addEventListener("change", refreshFlags);

$("save").addEventListener("click", async () => {
  const r = read(); const st = $("status");
  const url = $("url").value.trim(), token = $("token").value.trim();
  
  if (!r.checkin || !r.property || (r.final == null && r.sold_out === "NO")) { 
    st.className = "status-error";
    st.textContent = "❌ Required: Property, check-in date, and final price (or mark sold out)";
    return; 
  }
  
  const p = PROPERTIES.find((x) => x.name === r.property);
  const flags = Parse.audit(r);
  const payload = { 
    token, 
    ...r, 
    city: p ? p.city : "", 
    computed_total: r.computed_total ?? null,
    mismatch: flags.length && r.sold_out === "NO" ? "YES" : (r.computed_total == null ? "" : "NO"),
    logged_in: window._loggedIn || "" 
  };
  
  if (!url || !token) {
    st.className = "status-error";
    st.textContent = "⚠️ Settings incomplete. Configure URL & token in Settings."; 
    return;
  }
  
  st.textContent = "⏳ Saving...";
  st.className = "";
  
  try {
    let res = await fetch(url, { 
      method: "POST", 
      headers: { "Content-Type": "application/json" }, 
      body: JSON.stringify(payload),
      redirect: "follow"
    });
    
    if (!res.ok) {
      st.className = "status-error";
      st.textContent = `❌ HTTP ${res.status}: Check Google Sheet URL & TOKEN config.`;
      return;
    }
    
    const text = await res.text();
    let out;
    try {
      out = JSON.parse(text);
      if (out.ok) {
        st.className = "status-success";
        const action = r.sold_out === "YES" ? "marked SOLD OUT" : out.action || "saved";
        st.textContent = `✅ Saved to Google Sheet (${action})`;
      } else {
        st.className = "status-error";
        st.textContent = `❌ Sheet error: ${out.error || "Unknown"}`;
      }
    } catch (e) {
      st.className = "status-error";
      st.textContent = "❌ Invalid Google Sheet response - check URL & TOKEN.";
    }
  } catch (e) { 
    st.className = "status-error";
    st.textContent = `❌ Network error: ${e.message}`;
  }
});

function saveLocally(data) {
  chrome.storage.local.get(["saved_prices"], (result) => {
    const saved = result.saved_prices || [];
    saved.push({ ...data, saved_at: new Date().toISOString() });
    chrome.storage.local.set({ saved_prices: saved });
  });
}

$("export").addEventListener("click", () => {
  chrome.storage.local.get(["saved_prices"], (result) => {
    const saved = result.saved_prices || [];
    if (!saved.length) { $("export-status").textContent = "No saved data yet."; return; }
    
    const grouped = {};
    saved.forEach(row => {
      const key = `${row.checkin}|${row.property}`;
      if (!grouped[key]) {
        grouped[key] = { checkin: row.checkin, property: row.property, city: row.city, housr: {}, makemytrip: {}, goibibo: {} };
      }
      const siteData = {
        listed: row.listed,
        after_discount: row.after_discount,
        taxes: row.taxes,
        final: row.final,
        coupon_amount: row.coupon_amount,
        status: row.sold_out === "YES" ? "🔴 SOLD OUT" : "✅ Available"
      };
      grouped[key][row.site] = siteData;
    });
    
    const headers = [
      "Date", "Property", "City",
      "Housr Listed", "Housr After discount", "Housr Taxes", "Housr Final", "Housr Coupon", "Housr Status",
      "MakeMyTrip Listed", "MakeMyTrip After discount", "MakeMyTrip Taxes", "MakeMyTrip Final", "MakeMyTrip Coupon", "MakeMyTrip Status",
      "Goibibo Listed", "Goibibo After discount", "Goibibo Taxes", "Goibibo Final", "Goibibo Coupon", "Goibibo Status"
    ];
    
    let csv = headers.map(h => `"${h}"`).join(",") + "\n";
    
    Object.values(grouped).forEach(row => {
      const vals = [
        row.checkin, row.property, row.city,
        row.housr.listed || "", row.housr.after_discount || "", row.housr.taxes || "", row.housr.final || "", row.housr.coupon_amount || "", row.housr.status || "",
        row.makemytrip.listed || "", row.makemytrip.after_discount || "", row.makemytrip.taxes || "", row.makemytrip.final || "", row.makemytrip.coupon_amount || "", row.makemytrip.status || "",
        row.goibibo.listed || "", row.goibibo.after_discount || "", row.goibibo.taxes || "", row.goibibo.final || "", row.goibibo.coupon_amount || "", row.goibibo.status || ""
      ];
      csv += vals.map(v => v === "" ? "" : `"${v}"`).join(",") + "\n";
    });
    
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `housr-prices-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    $("export-status").textContent = `✅ Exported ${Object.keys(grouped).length} entries as CSV`;
  });
});

init();
