// What a run prints while it works, and the CSV it leaves in output/.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const pad = (n) => String(n).padStart(2, "0");
const ist = (ms) => new Date(ms + 330 * 60000);
const clock = (ms) => { const d = ist(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
const stamp = (ms) => { const d = ist(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}_${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`; };
const rupees = (v) => (v == null || v === "" ? "" : "₹" + Number(v).toLocaleString("en-IN"));
const label = (it) => `${it.site.padEnd(10)} ${it.kind === "comp" ? "[comp] " : ""}${it.property}`;

/** Price/sold-out text of a captured page. */
function describe(result) {
  if (!result.ok) return `${result.reason}${result.evidence ? " (" + result.evidence + ")" : ""}`;
  const p = result.saves && result.saves[0] && result.saves[0].payload;
  if (!p) return result.action;
  if (p.action === "saveReviews") return `${p.rating}★${p.ratings_count != null ? " (" + p.ratings_count + " reviews)" : ""}`;
  if (p.sold_out === "YES") return "sold out";
  return `${rupees(p.after_discount)} + ${rupees(p.taxes)} = ${rupees(p.final)}`;
}

/** What the sheet already holds for the same page tonight (saved earlier, e.g. by the extension). */
function describeSheet(row) {
  if (!row) return "";
  if (row.rating != null && row.rating !== "" && row.final === undefined) return `${row.rating}★`;
  if (String(row.sold_out || "").toUpperCase() === "YES") return "sold out";
  if (row.final == null || row.final === "") return "no price";
  return `${rupees(row.after_discount)} + ${rupees(row.taxes)} = ${rupees(row.final)}`;
}

/** Same reading as the sheet? (price within ₹2, or both sold out) */
function matchesSheet(payload, row) {
  if (!payload || !row) return null;
  if (payload.action === "saveReviews") return Math.abs(Number(payload.rating) - Number(row.rating)) < 0.05;
  const soldA = payload.sold_out === "YES", soldB = String(row.sold_out || "").toUpperCase() === "YES";
  if (soldA || soldB) return soldA === soldB;
  return Math.abs(Number(payload.final) - Number(row.final)) <= 2;
}

/** Console logger + rows for the CSV. `live` (optional) gets every line, page starts included, for bin/live.js. */
function createReporter({ now = Date.now, out = process.stdout, verbose = false, live = null } = {}) {
  const rows = [];
  const write = (s, toConsole = true) => {
    const line = `[${clock(now())}] ${s}\n`;
    if (toConsole) out.write(line);
    if (live) live(line);
  };
  function log(e) {
    switch (e.type) {
      case "page_start":
        write(`${e.retry ? "retry " : `${e.n}/${e.total} `}${label(e.item)} …`, verbose);
        break;
      case "page_done": {
        const r = e.result;
        const p = r.ok && r.saves && r.saves[0] && r.saves[0].payload;
        const status = e.rec.status === "ok" ? (p && p.sold_out === "YES" ? "sold_out" : "ok") : e.rec.status;
        const same = e.sheet ? matchesSheet(p, e.sheet) : null;
        const at = e.sheet && Date.parse(e.sheet.captured_at || e.sheet.updated_at || "");
        const when = Number.isFinite(at) ? ` (read ${clock(at).slice(0, 5)})` : "";
        const vs = e.sheet ? `   | sheet${when}: ${describeSheet(e.sheet)}${same === true ? "  = same" : same === false ? "  ≠ DIFFERENT" : ""}` : "";
        write(`${status === "ok" ? "✔" : status === "sold_out" ? "■" : status === "retry" ? "↻" : "✖"} ${label(e.item)}  ${describe(r)}${status === "retry" ? "  (retry later)" : ""}  ${Math.round(e.ms / 1000)}s${vs}`);
        rows.push({
          read_at: new Date(now()).toISOString(), key: e.item.key, kind: e.item.kind || (e.item.site === "google" ? "google" : "own"),
          site: e.item.site, property: e.item.property, status, reason: r.ok ? (r.action || "") : r.reason,
          listed: p ? p.listed : "", after_discount: p ? p.after_discount : "", taxes: p ? p.taxes : "", final: p ? p.final : "",
          rating: p ? p.rating : "", evidence: r.evidence || "", url: e.item.url,
          sheet_final: e.sheet ? (e.sheet.final ?? "") : "", sheet_sold_out: e.sheet ? (e.sheet.sold_out ?? "") : "",
          sheet_read_at: e.sheet ? (e.sheet.captured_at || e.sheet.updated_at || "") : "",
          same_as_sheet: same == null ? "" : same ? "yes" : "NO"
        });
        break;
      }
      case "waiting": write(`… waiting ${e.minutes} min (site paused after a block, or retries due later)`); break;
      case "saved_row": if (!e.ok) write(`✖ row for ${e.key} was not saved to the sheet`); break;
      case "dry_row": if (verbose) write(`dry-run row: ${JSON.stringify({ ...e.payload, token: "***" })}`); break;
      case "error": write(`! ${e.where}: ${e.message}`); break;
      case "warn": write(`! ${e.message}`); break;
      case "stopping": write("Stopping: the page in flight finishes, captured rows are still saved…"); break;
      case "info": write(e.message); break;
      default: break;
    }
  }
  return { log, rows };
}

const CSV_COLS = ["read_at", "key", "kind", "site", "property", "status", "reason", "listed", "after_discount", "taxes", "final", "rating",
  "sheet_final", "sheet_sold_out", "sheet_read_at", "same_as_sheet", "evidence", "url"];
const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Write output/run_<night>_<time>.csv; returns its path. */
function writeCsv(dir, checkin, startMs, rows) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `run_${checkin}_${stamp(startMs)}.csv`);
  const lines = [CSV_COLS.join(",")].concat(rows.map((r) => CSV_COLS.map((c) => csvCell(r[c])).join(",")));
  fs.writeFileSync(file, "﻿" + lines.join("\r\n") + "\r\n");   // BOM: Excel shows ₹ correctly
  return file;
}

module.exports = { createReporter, writeCsv, describe, describeSheet, matchesSheet, clock };
