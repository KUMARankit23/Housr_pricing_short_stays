# Comp sets (competitive sets)

Housr's price and rating compared with chosen competitors in the same micro-market, on the same
stay night and the same OTA (MakeMyTrip with MakeMyTrip, Goibibo with Goibibo).

## How it works

| Part | What it does |
|---|---|
| Google Sheet | Three new tabs, created automatically: **Comp_Set** (one row per competitor), **Rate_Rules** (one row per Housr property: its comp set, floor, ceiling, target index), **Comp_Raw** (every competitor capture, append-only). Competitor data never goes into Raw, Summary, Reviews or Property_Master. |
| Chrome extension | In every run, each Housr property's pages are followed straight away by its competitors' pages, so competitor prices are read within minutes of Housr's. From each competitor page it saves the cheapest room price (list, discount, taxes, final), sold out, and the rating and number of ratings/reviews. A comp set shared by two Housr properties is read once per run. If the comp sets cannot be loaded, Housr prices are still collected. |
| Dashboard | **Comp Sets** page: an overview card per Housr property, a detail view (competitor table, price and index trends, sold-out share, rating comparison, suggested action) and **Manage comp sets** (links, roles, on/off, rate rules). |

## Calculations (plain code, no AI)

- **Prices compared:** *Final incl. tax*, what the guest pays. The competitor table also shows each price
  *before tax* (after visible discounts, before taxes). There is no switch.
- **Floor, ceiling and the suggested price are before tax**, because that is how the tracker's rate rules are
  set and how the price is entered on the OTA. The before-floor / above-ceiling checks use Housr's before-tax price.
- With a property open, the filters (Analysis / Manage comp sets, stay night, OTA, city) sit just above the
  *Housr and its competitors* table.
- **Index** = Housr price ÷ median of competitors with a price. 1.00 = the market median.
- **Rank** = Housr's position among Housr + competitors with a price (1 = cheapest).
- Sold-out competitors are left out of median, rank, min and max, and counted separately.
- **Suggested action** follows the tracker's Rate Rules, in this order: below floor → escalate; above
  ceiling → needs approval; 2+ competitors sold out → raise 10%; index below target − 0.10 → raise 5%;
  index above target + 0.10 → cut 5% *only if rooms are not selling* (pickup is not visible to the
  dashboard); otherwise hold. Steps are capped by the max change per slot and kept between floor and ceiling.
- **Ratings:** each competitor's live rating comes from the same page as its price. Until the first
  capture, the rating from the tracker workbook is shown and marked "tracker".

## Setting it up

1. **Apps Script:** paste the updated `apps_script/Code.gs` into the Apps Script editor and deploy a
   new version of the existing web app (Deploy → Manage deployments → Edit → New version), so the URL
   stays the same.
2. **Import the tracker** (once). Convert the workbook to JSON with the fields of the Comp_Set and
   Rate_Rules tabs, then from `backend/`:

   ```
   node scripts/import-compsets.mjs <file.json> --dry-run
   node scripts/import-compsets.mjs <file.json>
   ```

   Re-running is safe: rows are matched by `comp_id` / `housr_property`; links added since are kept.
3. **Add OTA links.** The tracker lists competitors by name only. In **Comp Sets → Manage comp sets →
   Edit**, use **Find** to open a search, open the hotel on MakeMyTrip / Goibibo, and paste its hotel
   page link. Only `https://…makemytrip.com` and `https://…goibibo.com` links are accepted. Competitors
   without a link are shown as "No link" and are not collected.
4. **Reload the extension** (chrome://extensions → reload) so it picks up the new code. The next run
   (press **Run now**) collects competitors too.

## Run time

Each competitor page adds about 30–60 seconds. With all 66 competitors on both OTAs a run gets
roughly 2 hours longer, and more page visits raise the chance of "verify you are human" checks. The
extension never tries to get past those checks: the page is marked failed and retried later. If runs
get too long, switch off lower-value competitors (Watch / Ceiling marker) or keep one OTA link per
competitor.

## Housr properties in the tracker but not in Property Management

`Housr 46 M2K Corp` and `Housr Homes South City 1` have rate rules but are not in Property Management,
so Housr's own price is not collected for them. Add them (with their links) in Property Management to
compare them too.
