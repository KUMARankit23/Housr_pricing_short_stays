"""
Our own booking pages (letsbook.me, the eZee booking engine behind housrstays.com "Book Now"),
read with Scrapling (github.com/D4Vinci/Scrapling, 0.5.x) and saved to the same Google Sheet
as the Chrome extension.

What it does, per active property in Property_Master that has a letsbook.me link:
  1. opens the booking page for one night (1 adult) in one Scrapling browser session,
     4-6 s between pages;
  2. reads the visible text with the SAME rules as the extension (extension/parse.js):
     a rate plan counts only if price + taxes = total, and only if it is not "Sold Out";
  3. saves the reading exactly like the extension does (site "housr", Raw + Summary), so the
     dashboard shows it and the extension skips that page for the night.

Scope and limits (on purpose):
  - Only letsbook.me pages of our own properties. MakeMyTrip and Goibibo stay with the extension.
  - If letsbook.me blocks or challenges the browser, the run stops. No retries, proxies,
    or challenge solving.
  - Secrets come from the environment (APPS_SCRIPT_URL, APPS_SCRIPT_TOKEN) or an .env file.
    They are never printed.
"""
from __future__ import annotations

import csv
import json
import os
import random
import re
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
ALLOWED_HOST = "letsbook.me"
SITE = "housr"
GAP_S = (4.0, 6.0)          # pause between two booking pages
READY_WAIT_S = 25           # max wait for the rate plans to appear
LABEL_SETTLE_MS = 1500      # "Select Room" / "Sold Out" labels load after the prices

# ---------------------------------------------------------------------------------------------
# Page rules: a line-for-line port of extension/parse.js (housrOffers, extractOffer,
# isNotAvailable). tests/test_housr_booking.py checks both give the same answer on real pages.
# ---------------------------------------------------------------------------------------------
_NUM = r"([\d,]+(?:\.\d+)?)"
HOUSR_OFFER = re.compile(
    r"(?:₹\s*" + _NUM + r"(?![\d,.])\s*)?₹\s*" + _NUM + r"\s*Total for[\s\S]{0,60}?\+\s*₹\s*" + _NUM
    + r"\s*Taxes[\s\S]{0,60}?Total for stay\s*₹\s*" + _NUM + r"([^\n]*(?:\n[^\n]{0,40}){0,2})", re.I)
HOUSR_OFFER_INCL = re.compile(
    r"₹\s*" + _NUM + r"\s*Total for 1 (?:Room|Night)[^₹]{0,30}?₹\s*" + _NUM
    + r"\s*Taxes\s*&\s*fees\s*included([^\n]*(?:\n[^\n]{0,40}){0,2})", re.I)
SOLD_OUT_MARK = re.compile(r"\s*(?:incl\.?[^\n]*)?\s*sold\s*out\b", re.I)
OPEN_MARK = re.compile(r"\s*(?:incl\.?[^\n]*)?\s*(?:select\s*room|book\s*now|book\s*this\s*now|add\s*room)\b", re.I)
NO_ROOMS = re.compile(r"update your check-?in to view available rooms|rooms available from\s+\d{1,2}\s+[a-z]{3}"
                      r"|change your check-?in date to book this room", re.I)
NOT_AVAILABLE = re.compile(r"this property is sold out|(?:^|\n)\s*no rooms available\s*(?:\n|$)|not available for "
                           r"(?:the )?selected dates|you just missed it|sold\s*out for (?:your|selected|these) dates|"
                           r"no rooms? available for (?:your|selected|these) dates|(?:^|\n)\s*sold\s*out\s*(?:\n|$)", re.I)
READY = re.compile(r"total for stay|taxes\s*&\s*fees\s*included|update your check-?in|rooms available from", re.I)
BLOCKED = re.compile(r"request blocked|access denied|verify you are human|are you a robot|captcha", re.I)


def parse_price(s):
    if s is None:
        return None
    m = re.search(r"\d[\d,]*(?:\.\d+)?", str(s))
    return float(m.group(0).replace(",", "")) if m else None


def _r2(v: float) -> float:
    return round(v * 100) / 100


def housr_offers(text: str) -> list[dict]:
    """Every rate plan on a letsbook.me page: strike, price, taxes, final, sold_out, open."""
    out = []
    for m in HOUSR_OFFER.finditer(text or ""):
        strike, price, taxes, final = (parse_price(m.group(i)) for i in (1, 2, 3, 4))
        if price is None or taxes is None or final is None or price < 100 or taxes < 0 or taxes > price:
            continue
        if abs(price + taxes - final) > 2:  # the page's own total must add up
            continue
        tail = m.group(5) or ""
        out.append({"strike": strike if strike is not None and strike > price else None, "price": price,
                    "taxes": taxes, "final": final, "sold_out": bool(SOLD_OUT_MARK.match(tail)),
                    "open": bool(OPEN_MARK.match(tail))})
    for m in HOUSR_OFFER_INCL.finditer(text or ""):
        final, taxes = parse_price(m.group(1)), parse_price(m.group(2))
        if final is None or taxes is None or taxes < 0 or final - taxes < 100 or taxes > final - taxes:
            continue
        tail = m.group(3) or ""
        out.append({"strike": None, "price": _r2(final - taxes), "taxes": taxes, "final": final,
                    "sold_out": bool(SOLD_OUT_MARK.match(tail)), "open": bool(OPEN_MARK.match(tail))})
    return out


def extract_offer(text: str):
    """Cheapest plan a guest can book tonight, or None (parse.js extractOffer, site housr)."""
    bookable = [o for o in housr_offers(text) if o["open"] and not o["sold_out"]]
    if not bookable:
        return None
    best = bookable[0]
    for o in bookable[1:]:
        if o["final"] < best["final"]:
            best = o
    return {"listed": best["strike"] or best["price"],
            "property_discount": _r2(best["strike"] - best["price"]) if best["strike"] else None,
            "after_discount": best["price"], "taxes": best["taxes"], "final": best["final"]}


def is_not_available(text: str) -> bool:
    """Every plan sold out, or the page says no rooms tonight (parse.js isNotAvailable, housr)."""
    offers = housr_offers(text)
    if offers:
        return all(o["sold_out"] for o in offers)
    return bool(NO_ROOMS.search(text or "") or NOT_AVAILABLE.search(text or ""))


def classify(text: str) -> dict:
    """status 'price' | 'sold_out' | 'no_price' (no_price = retry later, never saved)."""
    if is_not_available(text):
        return {"status": "sold_out"}
    offer = extract_offer(text)
    return {"status": "price", **offer} if offer else {"status": "no_price"}


# ---------------------------------------------------------------------------------------------
# Sheet payload: same fields as the extension's A.buildCapture for site "housr".
# ---------------------------------------------------------------------------------------------

def build_payload(token: str, prop: dict, checkin: str, checkout: str, reading: dict, capture_id: str) -> dict:
    sold = reading["status"] == "sold_out"
    r = {"site": SITE, "property": prop["property"], "checkin": checkin, "checkout": checkout, "plan": "",
         "coupon_name": "", "listed": None if sold else reading.get("listed"),
         "property_discount": None if sold else reading.get("property_discount"),
         "after_discount": None if sold else reading.get("after_discount"),
         "taxes": None if sold else reading.get("taxes"), "coupon_amount": None,
         "final": None if sold else reading.get("final"), "sold_out": "YES" if sold else "NO"}
    # Parse.audit
    flags, computed = [], None
    if r["after_discount"] is not None and r["taxes"] is not None:
        computed = r["after_discount"] + r["taxes"] - (r["coupon_amount"] or 0)
        if r["final"] is not None and abs(computed - r["final"]) > 1:
            flags.append("final != after+taxes-coupon")
    if (r["listed"] is not None and r["property_discount"] is not None and r["after_discount"] is not None
            and abs(r["listed"] - r["property_discount"] - r["after_discount"]) > 1):
        flags.append("listed-discount != after")
    return {"token": token, **r, "city": prop.get("city", ""), "computed_total": computed,
            "mismatch": "YES" if flags and r["sold_out"] == "NO" else ("" if computed is None else "NO"),
            "logged_in": "yes/unknown", "capture_id": capture_id}


# ---------------------------------------------------------------------------------------------
# Sheet access (the Apps Script web app the extension and backend use)
# ---------------------------------------------------------------------------------------------

def load_env(env_file: str | None = None) -> dict:
    env = {k: os.environ[k] for k in ("APPS_SCRIPT_URL", "APPS_SCRIPT_TOKEN") if os.environ.get(k)}
    if env_file and os.path.exists(env_file) and len(env) < 2:
        with open(env_file, encoding="utf-8") as f:
            for line in f:
                if "=" in line and not line.lstrip().startswith("#"):
                    k, v = line.split("=", 1)
                    env.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    missing = [k for k in ("APPS_SCRIPT_URL", "APPS_SCRIPT_TOKEN") if not env.get(k)]
    if missing:
        raise SystemExit(f"Missing {', '.join(missing)}: set them in the environment or pass --env-file.")
    return env


class Sheet:
    def __init__(self, env: dict):
        self.url, self.token = env["APPS_SCRIPT_URL"].strip(), env["APPS_SCRIPT_TOKEN"].strip()

    def _get(self, action: str, **params):
        q = {"action": action, "token": self.token, **{k: v for k, v in params.items() if v}}
        sep = "&" if "?" in self.url else "?"
        with urllib.request.urlopen(self.url + sep + urllib.parse.urlencode(q), timeout=60) as r:
            out = json.loads(r.read().decode("utf-8"))
        if isinstance(out, list):
            return out
        if not out.get("ok"):
            raise RuntimeError(f"sheet {action}: {out.get('error', 'bad response')}")
        return out.get("data", out.get("properties", []))

    def properties(self) -> list[dict]:
        out = []
        for p in self._get("properties"):
            active = str(p.get("is_active", True)).upper() not in ("FALSE", "NO", "0")
            link = (p.get("housr_url") or "").strip()
            if active and urllib.parse.urlparse(link).hostname == ALLOWED_HOST:
                out.append({"property": p.get("property_name", ""), "city": p.get("city", ""), "url": link})
        return sorted(out, key=lambda p: (p["city"], p["property"]))

    def saved_for_night(self, checkin: str) -> dict:
        """Latest saved Housr-site reading per property for this night."""
        last = {}
        for r in self._get("pricing", from_date=checkin, to_date=checkin, site=SITE, limit="2000"):
            if r.get("site") != SITE or str(r.get("checkin", ""))[:10] != checkin:
                continue
            k = r.get("property", "")
            if k not in last or str(r.get("captured_at", "")) > str(last[k].get("captured_at", "")):
                last[k] = r
        return last

    def save(self, payload: dict) -> str:
        req = urllib.request.Request(self.url, data=json.dumps(payload).encode("utf-8"),
                                     headers={"Content-Type": "application/json"}, method="POST")
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    out = json.loads(r.read().decode("utf-8"))
                if not out.get("ok"):
                    raise RuntimeError(out.get("error", "save failed"))
                return out.get("action", "saved")
            except (OSError, json.JSONDecodeError):
                if attempt == 2:
                    raise
                time.sleep(3 * (attempt + 1))
        return "saved"


# ---------------------------------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------------------------------

def dated_url(link: str, checkin: str, checkout: str) -> str:
    u = urllib.parse.urlparse(link)
    if u.scheme != "https" or u.hostname != ALLOWED_HOST:
        raise ValueError("Only https://letsbook.me booking pages of our own properties are allowed.")
    q = urllib.parse.urlencode({"checkin": checkin, "checkout": checkout, "adults": "1", "children": "0"})
    return urllib.parse.urlunparse(u._replace(query=q))


@dataclass
class RunResult:
    checkin: str
    checkout: str
    rows: list = field(default_factory=list)
    stopped: str | None = None
    seconds: float = 0.0
    csv: str = ""


def run(checkin: str, sheet: Sheet, *, save: bool = True, only_missing: bool = False, limit: int | None = None,
        out_dir: str = "output", log=print) -> RunResult:
    from scrapling.fetchers import StealthySession  # heavy import only when a run starts

    checkout = (date.fromisoformat(checkin) + timedelta(days=1)).isoformat()
    props = sheet.properties()
    saved = sheet.saved_for_night(checkin)
    if only_missing:
        props = [p for p in props if p["property"] not in saved]
    if limit:
        props = props[:limit]
    run_id = "scrapling-" + datetime.now(IST).strftime("%Y%m%d%H%M%S")
    res = RunResult(checkin, checkout)
    t_run = time.perf_counter()
    log(f"{len(props)} booking pages for the night of {checkin} (run {run_id}, save={'yes' if save else 'no'})")

    holder: dict = {}

    def read_page(page):
        end = time.time() + READY_WAIT_S
        while time.time() < end:
            txt = page.inner_text("body")
            if READY.search(txt) or BLOCKED.search(txt):
                page.wait_for_timeout(LABEL_SETTLE_MS)
                break
            page.wait_for_timeout(700)
        holder["text"], holder["url"] = page.inner_text("body"), page.url

    with StealthySession(headless=True, timeout=45000) as session:
        for i, p in enumerate(props):
            base = {**p, "checkin": checkin, "checkout": checkout}
            if res.stopped:
                res.rows.append({**base, "status": "not_read", "note": "run stopped: " + res.stopped})
                continue
            if i:
                time.sleep(random.uniform(*GAP_S))
            page_url = dated_url(p["url"], checkin, checkout)
            holder.clear()
            t0 = time.perf_counter()
            try:
                resp = session.fetch(page_url, page_action=read_page, network_idle=False)
                http = resp.status
            except Exception as e:  # noqa: BLE001 - reported per row
                res.rows.append({**base, "status": "error", "page_url": page_url, "note": f"{type(e).__name__}: {e}"[:200]})
                log(f"  {p['property']}: error {type(e).__name__}")
                continue
            text = holder.get("text", "")
            row = {**base, "page_url": page_url, "http": http, "seconds": round(time.perf_counter() - t0, 1),
                   "read_at": datetime.now(IST).strftime("%Y-%m-%d %H:%M:%S")}
            if http in (403, 429) or BLOCKED.search(text):
                res.stopped = f"letsbook.me blocked the page (HTTP {http})"
                res.rows.append({**row, "status": "blocked", "note": res.stopped})
                log(f"  {p['property']}: BLOCKED, stopping")
                continue
            if checkin not in holder.get("url", ""):
                res.rows.append({**row, "status": "no_price", "note": "page dropped our dates"})
                continue
            reading = classify(text)
            row.update(reading)
            ext = saved.get(p["property"])
            if ext:
                row.update(prev_final=ext.get("final"), prev_sold_out=ext.get("sold_out"),
                           prev_read_at=str(ext.get("captured_at", "")))
            if save and reading["status"] in ("price", "sold_out"):
                payload = build_payload(sheet.token, p, checkin, checkout, reading, f"{run_id}|{p['property']}|housr|{checkin}")
                try:
                    row["saved"] = sheet.save(payload)
                except Exception as e:  # noqa: BLE001
                    row["saved"] = "save_failed"
                    row["note"] = f"save failed: {e}"[:200]
            res.rows.append(row)
            shown = f"₹{row['final']:,.2f} incl. ₹{row['taxes']:,.2f} taxes" if row["status"] == "price" else row["status"]
            log(f"  {p['property']}: {shown} · read {row['read_at'][11:]} · {row.get('saved', 'not saved')}")

    res.seconds = round(time.perf_counter() - t_run, 1)
    os.makedirs(out_dir, exist_ok=True)
    res.csv = os.path.join(out_dir, f"booking_{checkin}_{run_id[-6:]}.csv")
    fields = ["property", "city", "checkin", "checkout", "read_at", "status", "listed", "property_discount",
              "after_discount", "taxes", "final", "saved", "prev_final", "prev_sold_out", "prev_read_at", "http",
              "seconds", "page_url", "note"]
    with open(res.csv, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(res.rows)
    return res
