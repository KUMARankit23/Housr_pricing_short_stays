# Scrapling collector: our booking pages with taxes

Reads each active Housr property's **letsbook.me booking page** (the eZee booking engine behind
housrstays.com "Book Now") for one night and saves **room price, taxes, total with taxes, or sold
out** to the same Google Sheet as the Chrome extension, stamped with the date and time it was read.
The dashboard shows it like any other "our site" reading, and the extension then skips that page
for the night.

Built on [Scrapling](https://github.com/D4Vinci/Scrapling) 0.5.3 (`StealthySession`, one browser
for the whole run).

## What it reads

- Every property that is **active** in Property_Master and has a `letsbook.me` link in `housr_url`.
  To add or remove a property, change the sheet; no code change.
- One night (1 adult), 4–6 s between pages, about 9 s per property including the pause.
- **Only letsbook.me.** MakeMyTrip and Goibibo stay with the Chrome extension.
- If letsbook.me blocks or challenges the browser, the run **stops**. No retries, proxies or
  challenge solving.

## Same rules as the extension

`housr_booking.py` is a line-for-line port of the extension's `parse.js` rules for letsbook.me:
a rate plan counts only if price + taxes = total, and only if its own button says it is bookable
(not "Sold Out"). The cheapest bookable plan is the price; every plan sold out means the night is
sold out; a half-loaded page is never saved. `tests/test_housr_booking.py` runs the extension's
JavaScript and this Python on the same real page samples (22 live pages of 10 Dec 2026 and more)
and requires the same answer.

## Setup (once)

```powershell
cd collectors\scrapling
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\scrapling install
```

Secrets: `APPS_SCRIPT_URL` and `APPS_SCRIPT_TOKEN` from the environment, or `--env-file` pointing at
the backend `.env` (default `../../backend/.env`). They are never printed.

## Run

```powershell
.venv\Scripts\python run.py                         # tonight (IST), saved to the sheet
.venv\Scripts\python run.py --checkin 2026-12-20    # another night (up to 180 days ahead)
.venv\Scripts\python run.py --dry-run               # read and print only
.venv\Scripts\python run.py --only-missing          # skip properties already saved for the night
```

Each run also writes `output/booking_<night>_<time>.csv` (git-ignored) with the read time, status,
room price, taxes, total, the previous saved reading and the page link.

## Tests

```powershell
.venv\Scripts\python -m unittest discover -s tests -v
```
