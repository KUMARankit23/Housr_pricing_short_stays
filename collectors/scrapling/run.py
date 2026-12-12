"""
Read our letsbook.me booking pages with Scrapling and save them to the sheet.

  python run.py                       # tonight (IST), all active properties, saved to the sheet
  python run.py --checkin 2026-12-20  # another night (today up to 180 days ahead)
  python run.py --dry-run             # read and print only, nothing saved
  python run.py --only-missing        # skip properties already saved for that night

Secrets: APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN from the environment, or --env-file (default:
../../backend/.env). They are never printed.
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import date, datetime, timedelta

import housr_booking as hb

HERE = os.path.dirname(os.path.abspath(__file__))


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):  # the Windows console cannot print ₹ otherwise
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--checkin", help="night to read, YYYY-MM-DD (default: today in IST)")
    ap.add_argument("--dry-run", action="store_true", help="read only, save nothing")
    ap.add_argument("--only-missing", action="store_true", help="skip properties already saved for that night")
    ap.add_argument("--limit", type=int, help="read only the first N properties (testing)")
    ap.add_argument("--env-file", default=os.path.join(HERE, "..", "..", "backend", ".env"))
    a = ap.parse_args(argv)

    today = datetime.now(hb.IST).date()
    checkin = a.checkin or today.isoformat()
    try:
        d = date.fromisoformat(checkin)
    except ValueError:
        ap.error("--checkin must be YYYY-MM-DD")
    if not (today <= d <= today + timedelta(days=180)):
        ap.error("--checkin must be from today up to 180 days ahead")

    sheet = hb.Sheet(hb.load_env(a.env_file))
    res = hb.run(checkin, sheet, save=not a.dry_run, only_missing=a.only_missing, limit=a.limit,
                 out_dir=os.path.join(HERE, "output"))
    n = {s: sum(1 for r in res.rows if r["status"] == s) for s in ("price", "sold_out")}
    failed = len(res.rows) - n["price"] - n["sold_out"]
    print(f"Done in {res.seconds} s: {n['price']} bookable, {n['sold_out']} sold out, {failed} not read. CSV: {res.csv}")
    if res.stopped:
        print("Stopped early:", res.stopped)
    return 1 if res.stopped or failed else 0


if __name__ == "__main__":
    sys.exit(main())
