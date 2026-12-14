(function (root) {
  const P = {};
  const CUR = "(?:₹|Rs\\.?|INR)";
  const num = "([\\d,]+(?:\\.\\d+)?)";
  const R = (s) => new RegExp(s, "i");

  // Label patterns per site. MMT is verified against a real review-page screenshot (2 Dec 2026).
  // Goibibo and Housr patterns are GUESSES: the popup lets you correct values before saving.
  const MMT = {
    listed:            [R(`Base Price[\\s\\S]*?${CUR}\\s*${num}`)],
    property_discount: [R(`Discount by Property\\s*-?\\s*${CUR}\\s*${num}`)],
    after_discount:    [R(`Price after Discount\\s*${CUR}\\s*${num}`)],
    taxes:             [R(`Taxes\\s*&\\s*Fees[\\s\\S]*?${CUR}\\s*${num}`)],
    coupon:            [R(`Promotion:\\s*(\\w+)[\\s\\S]*?${CUR}\\s*${num}`)],
    final:             [R(`Total Amount to be paid\\s*${CUR}\\s*${num}`)]
  };
  P.PATTERNS = {
    makemytrip: MMT,
    goibibo: {  // Goibibo specific patterns - tested on real page
      listed:            [R(`Base Price[\\s\\S]*?${CUR}\\s*${num}`), R(`Price[\\s\\S]{0,20}${CUR}\\s*${num}`)],
      property_discount: [R(`Total Discount[\\s\\S]*?-${CUR}\\s*${num}`), R(`Discount[\\s\\S]{0,30}${CUR}\\s*${num}`)],
      after_discount:    [R(`Price after Discount[\\s\\S]*?${CUR}\\s*${num}`), R(`Subtotal[\\s\\S]*?${CUR}\\s*${num}`)],
      taxes:             [R(`Taxes?\\s*&\\s*(?:Service\\s+)?Fees?[\\s\\S]{0,30}${CUR}\\s*${num}`), R(`GST[\\s\\S]{0,20}${CUR}\\s*${num}`)],
      coupon:            [R(`(?:Coupon|Promo)[^\\n]*?(\\w{4,})[\\s\\S]*?-\\s*${CUR}\\s*${num}`)],
      final:             [R(`Total Amount to be\\s*paid[\\s\\S]*?${CUR}\\s*${num}`), R(`Amount Payable[\\s\\S]*?${CUR}\\s*${num}`)]
    },
    housr: {    // Updated for Housr booking engine format - captures first ₹ amount as listed, second as taxes, third as final
      listed:            [R(`Room[^₹]*${CUR}\\s*${num}`), R(`Children[^₹]*${CUR}\\s*${num}`), R(`${CUR}\\s*${num}.*?Room`), R(`(?:Room Charges?|Rate|Base Price|Total Room Charges?)[\\s\\S]*?${CUR}\\s*${num}`)],
      property_discount: [R(`Discount\\s*-?\\s*${CUR}\\s*${num}`), R(`Property Discount\\s*-?\\s*${CUR}\\s*${num}`)],
      after_discount:    [R(`(?:Sub ?Total|Price after Discount|Subtotal)[\\s\\S]*?${CUR}\\s*${num}`)],
      taxes:             [R(`\\+\\s*${CUR}\\s*${num}`), R(`(?:Taxes?(?: & Fees)?|Taxes\\s*&\\s*fees)\\s*:?\\s*${CUR}\\s*${num}`), R(`(?:GST|Service Tax|Taxes and Fees)[\\s\\S]*?${CUR}\\s*${num}`)],
      coupon:            [R(`(?:Promo(?:tion)?|Coupon)[^\\n]*?(\\w{4,})[\\s\\S]*?-\\s*${CUR}\\s*${num}`)],
      final:             [R(`Pay\\s+now\\s*${CUR}\\s*${num}`), R(`(?:Total|Grand Total|Total Amount|Total Payable)\\s*:?\\s*${CUR}\\s*${num}(?!.*Room)`)]
    }
  };

  P.parsePrice = (t) => {
    if (t == null) return null;
    const m = String(t).match(/\d[\d,]*(?:\.\d+)?/);
    return m ? parseFloat(m[0].replace(/,/g, "")) : null;
  };

  const round2 = (v) => Math.round(v * 100) / 100;

  P.detectSite = (host) => {
    if (/makemytrip\.com$/.test(host)) return "makemytrip";
    if (/goibibo\.com$/.test(host)) return "goibibo";
    if (/housrstays\.com$|ipms247\.com$|letsbook\.me$/.test(host)) return "housr";
    return null;
  };

  // Room-offer blocks on hotel pages (verified against real page text, 8 Dec 2026):
  //  Housr booking engine (letsbook.me): "₹1,100.00 Total for 1 Room • 1 Night + ₹55.00 Taxes & fees Total for stay ₹1,155.00"
  //  MakeMyTrip / Goibibo hotel page:   "₹ 12,500  ₹ 11,038  +₹ 2,025 Taxes & Fees Per Night" (struck-out price optional)
  //
  // Verified live on letsbook.me, 10 Dec 2026 (Housr Wakad):
  //  - every rate plan shows "[₹struck] ₹price Total for 1 Night + ₹tax Taxes & fees Total for stay ₹final"
  //    and then EITHER "Select Room" (bookable) OR "Sold Out" (not bookable that night);
  //  - a fully sold-out night still lists every plan WITH prices, each marked "Sold Out", plus
  //    "Rooms available from 13 Dec / Update your check-in to view available rooms".
  //  So a Housr price only counts when its plan is not marked "Sold Out".
  const HOUSR_OFFER = /(?:₹\s*([\d,]+(?:\.\d+)?)(?![\d,.])\s*)?₹\s*([\d,]+(?:\.\d+)?)\s*Total for[\s\S]{0,60}?\+\s*₹\s*([\d,]+(?:\.\d+)?)\s*Taxes[\s\S]{0,60}?Total for stay\s*₹\s*([\d,]+(?:\.\d+)?)([^\n]*(?:\n[^\n]{0,40}){0,2})/gi;
  // Second letsbook layout (live 10 Dec 2026 ~15:00 on Benson, Garrett, Karen, 43 DLF Gachibowli;
  // plans sold with a promo code, e.g. "20% off / Code Housr 20% / Apply code"). The shown amount
  // already INCLUDES taxes and there is no struck price:
  //   "₹4,828.96\nTotal for 1 Night\n₹229.96 Taxes & fees included\nSelect Room"
  //   (the "Best Deal recommended by AI" box repeats a plan as "Total for 1 Room\n•\n1 Night").
  const HOUSR_OFFER_INCL = /₹\s*([\d,]+(?:\.\d+)?)\s*Total for 1 (?:Room|Night)[^₹]{0,30}?₹\s*([\d,]+(?:\.\d+)?)\s*Taxes\s*&\s*fees\s*included([^\n]*(?:\n[^\n]{0,40}){0,2})/gi;
  const HOUSR_SOLD_OUT_MARK = /^\s*(?:incl\.?[^\n]*)?\s*sold\s*out\b/i;
  // A plan is bookable only when its own button is there. A plan with neither "Sold Out" nor a
  // button was read before the page finished (the labels load after the prices): it never counts
  // as a price for tonight. (All 49 plans on the 22 live pages of 10 Dec 2026 end in one of the two.)
  const HOUSR_OPEN_MARK = /^\s*(?:incl\.?[^\n]*)?\s*(?:select\s*room|book\s*now|book\s*this\s*now|add\s*room)\b/i;
  P.HOUSR_NO_ROOMS_RX = /update your check-?in to view available rooms|rooms available from\s+\d{1,2}\s+[a-z]{3}|change your check-?in date to book this room/i;

  /** Every rate plan on a letsbook.me page: {strike, price, taxes, final, soldOut, open}. */
  P.housrOffers = (text) => {
    const out = [];
    for (const m of String(text || "").matchAll(HOUSR_OFFER)) {
      const strike = P.parsePrice(m[1]), price = P.parsePrice(m[2]), taxes = P.parsePrice(m[3]), final = P.parsePrice(m[4]);
      if (price == null || taxes == null || final == null || price < 100 || taxes < 0 || taxes > price) continue;
      // The page's own total must add up (paise rounding allowed); otherwise the match is garbage.
      if (Math.abs(price + taxes - final) > 2) continue;
      out.push({ strike: strike != null && strike > price ? strike : null, price, taxes, final, soldOut: HOUSR_SOLD_OUT_MARK.test(m[5] || ""), open: HOUSR_OPEN_MARK.test(m[5] || "") });
    }
    for (const m of String(text || "").matchAll(HOUSR_OFFER_INCL)) {
      const final = P.parsePrice(m[1]), taxes = P.parsePrice(m[2]);
      if (final == null || taxes == null || taxes < 0 || final - taxes < 100 || taxes > final - taxes) continue;
      out.push({ strike: null, price: round2(final - taxes), taxes, final, soldOut: HOUSR_SOLD_OUT_MARK.test(m[3] || ""), open: HOUSR_OPEN_MARK.test(m[3] || "") });
    }
    return out;
  };

  // ---------------------------------------------------------------------------
  // OTA hotel pages: only trust offers that belong to the hotel's OWN room list,
  // i.e. a price block that is immediately followed by the room's action button.
  // Verified on live pages 8 Dec 2026. Prices in "similar properties", "other dates"
  // suggestions or promo banners are never followed by these buttons, so they are ignored.
  // ---------------------------------------------------------------------------
  const NUM = String.raw`([\d,]+(?:\.\d+)?)`;
  // Apartments/homestays use other words (live 10 Dec 2026, Goibibo BluO: "VIEW 2 PROPERTY OPTIONS",
  // "SELECT APARTMENT"). Hostels sell bed "combos" (live 14 Dec 2026, MakeMyTrip Loop by Zolo:
  // "VIEW THIS COMBO" on the headline, "SELECT COMBO" on each combo). Keep in sync with A.PRICE_READY_RX in auto_core.js (a test checks this).
  const ROOM_BUTTON = String.raw`(?:BOOK THIS NOW|BOOK NOW|SELECT (?:ROOMS?|APARTMENTS?|VILLAS?|HOMES?|HOMESTAYS?|PROPERTY|PROPERTIES|UNITS?|BEDS?|COTTAGES?|STUDIOS?|SUITES?|COMBOS?)|VIEW \d+ (?:ROOMS?|APARTMENTS?|VILLAS?|HOMES?|HOMESTAYS?|PROPERTY|PROPERTIES|UNITS?|BEDS?|COTTAGES?|STUDIOS?|SUITES?) OPTIONS?|VIEW THIS COMBO)`;
  P.ROOM_BUTTON_SRC = ROOM_BUTTON;
  // MMT:  "₹ 3,200Per Night:\n\n₹ 1,588\n+ ₹ 192 taxes & fees\nBOOK THIS NOW"
  //       "₹ 3,200\n\n₹ 1,588\n\n+₹ 192 Taxes & Fees Per Night\n\nBook with ₹0\n\nBOOK NOW"
  const MMT_ROOM_OFFER = new RegExp(String.raw`(?:₹\s*${NUM}(?![\d,.])\s*(?:Per Night:?)?\s*)?₹\s*${NUM}\s*\+\s*₹\s*${NUM}\s*taxes\s*&\s*fees[\s\S]{0,70}?${ROOM_BUTTON}`, "gi");
  // Goibibo: "1,762\n\n+\n\n232 taxes & fees\n\nPer Night\n\nVIEW 6 ROOM OPTIONS"
  //          "₹ 4,762\n1,762\n+ ₹ 232 taxes & fees\n\nPer Night\nSELECT ROOM"
  const GI_ROOM_OFFER = new RegExp(String.raw`(?:₹\s*${NUM}(?![\d,.])\s*)?(?:₹\s*)?(?<![\d,.])${NUM}\s*\+\s*(?:₹\s*)?${NUM}\s*taxes\s*&\s*fees[\s\S]{0,70}?${ROOM_BUTTON}`, "gi");
  // The selected night is not bookable on this site (it then suggests other dates).
  // Goibibo: "This Property is Sold Out on Goibibo from 08 Dec - 09 Dec ... No Rooms Available"
  P.NOT_AVAILABLE_RX = /this property is sold out|(?:^|\n)\s*no rooms available\s*(?:\n|$)|not available for (?:the )?selected dates|you just missed it|sold\s*out for (?:your|selected|these) dates|no rooms? available for (?:your|selected|these) dates|(?:^|\n)\s*sold\s*out\s*(?:\n|$)/i;

  // A hostel combo row puts the price BEFORE the struck price (live 14 Dec 2026, MakeMyTrip Loop by
  // Zolo): "₹ 987\n₹ 2,304\n\n+ ₹ 118 taxes & fees per night\n\nSELECT COMBO". Only for combo rows:
  // elsewhere the first amount is always the struck one.
  const COMBO_END = /COMBOS?$/i;
  const roomOffers = (text, rx) => {
    const offers = [];
    for (const m of String(text || "").matchAll(rx)) {
      let strike = P.parsePrice(m[1]), price = P.parsePrice(m[2]);
      const taxes = P.parsePrice(m[3]);
      if (strike != null && price != null && strike < price && COMBO_END.test(m[0])) [strike, price] = [price, strike];
      if (price == null || taxes == null || price < 100 || taxes < 0 || taxes > price) continue;
      offers.push({ strike: strike != null && strike > price ? strike : null, price, taxes });
    }
    return offers;
  };

  /** Best (cheapest) room offer on a hotel page, or null. */
  P.extractOffer = (text, site) => {
    const t = String(text || "");
    if (site === "housr") {
      // Cheapest plan a guest can actually book tonight; sold-out plans never count.
      const open = P.housrOffers(t).filter((o) => o.open && !o.soldOut);
      if (!open.length) return null;
      const best = open.reduce((a, b) => (b.final < a.final ? b : a));
      const listed = best.strike || best.price;
      return { listed, property_discount: best.strike ? round2(best.strike - best.price) : null, after_discount: best.price, taxes: best.taxes, final: best.final };
    }
    if (site === "makemytrip" || site === "goibibo") {
      const offers = roomOffers(t, site === "makemytrip" ? MMT_ROOM_OFFER : GI_ROOM_OFFER);
      if (!offers.length) return null;
      // The least a guest pays on this page: the cheapest room option, taxes included,
      // as listed on the hotel page (no checkout coupon). Usually the first option.
      // Borrow the struck price from a matching room option if the headline lacks it.
      const best = offers.reduce((a, b) => (b.price + b.taxes < a.price + a.taxes ? b : a));
      const strike = best.strike || (offers.find((o) => o.strike && o.price === best.price && o.taxes === best.taxes) || {}).strike || null;
      const listed = strike || best.price;
      return { listed, property_discount: listed - best.price, after_discount: best.price, taxes: best.taxes, final: best.price + best.taxes };
    }
    return null;
  };

  /** True when the page says the selected night is not bookable (and shows no room of its own). */
  P.isNotAvailable = (text, site) => {
    const t = String(text || "");
    if (site === "housr") {
      // Prices are shown even when every plan is sold out, so decide from the plans themselves.
      const offers = P.housrOffers(t);
      if (offers.length) return offers.every((o) => o.soldOut);
      return P.HOUSR_NO_ROOMS_RX.test(t) || P.NOT_AVAILABLE_RX.test(t);
    }
    if (!P.NOT_AVAILABLE_RX.test(t)) return false;
    return !P.extractOffer(t, site);
  };

  /**
   * Booking REVIEW page ("Price Summary"): the amount the guest actually pays, coupon included.
   * Goibibo, verified live 8 Dec 2026:
   *   Base Price (1 Room x 1 Night) ₹1,725 | Total Discount -₹530 | STEALDEAL applied |
   *   Price after Discount ₹1,195 | Taxes & Service Fees ₹124 | Total Amount to be paid ... ₹1,319
   */
  P.REVIEW_TOTAL_RX = /Total Amount to be\s*paid/i;
  P.extractReview = (text, site) => {
    const t = String(text || "");
    if (!P.REVIEW_TOTAL_RX.test(t)) return null;
    const grab = (rx) => { const m = t.match(rx); return m ? P.parsePrice(m[1]) : null; };
    const out = {
      listed: grab(/Base Price[\s\S]{0,60}?₹\s*([\d,]+(?:\.\d+)?)/i),
      property_discount: grab(/Total Discount[\s\S]{0,30}?-\s*₹\s*([\d,]+(?:\.\d+)?)/i) ?? grab(/Discount by Property\s*-?\s*₹\s*([\d,]+(?:\.\d+)?)/i),
      after_discount: grab(/Price after Discount[\s\S]{0,30}?₹\s*([\d,]+(?:\.\d+)?)/i),
      taxes: grab(/Taxes?\s*&\s*(?:Service\s+)?Fees?[\s\S]{0,40}?₹\s*([\d,]+(?:\.\d+)?)/i),
      final: grab(/Total Amount to be\s*paid[\s\S]{0,60}?₹\s*([\d,]+(?:\.\d+)?)/i)
    };
    const coupon = t.match(/\b([A-Z][A-Z0-9]{3,})\s*\n?\s*applied\b/) || t.match(/Promotion:\s*(\w+)/i);
    if (coupon) out.coupon_name = coupon[1];
    out.from_review = true;
    return out.final != null ? out : null;
  };

  // ---------------------------------------------------------------------------
  // Guest ratings & latest reviews on OTA hotel pages (layouts verified 8 Dec 2026).
  // Reviewer names are shortened to "First L." before anything is stored.
  // ---------------------------------------------------------------------------
  const shortName = (name) => {
    const parts = String(name || "").trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
    if (!parts.length) return "";
    const first = parts[0].replace(/[^\p{L}'-]/gu, "");
    const last = parts.length > 1 ? parts[parts.length - 1].replace(/[^\p{L}]/gu, "").charAt(0) : "";
    return last ? `${first} ${last.toUpperCase()}.` : first;
  };
  const clean = (t, max = 400) => String(t || "").replace(/\s+/g, " ").trim().slice(0, max);
  const TRAVELLER = /^(Solo|Group|Couple|Business|Family|Friends)(?: Traveller)?$/i;

  P.MAX_REVIEWS = 10;

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  /** Site date text -> { date: 'YYYY-MM-DD', precision: 'day'|'month' } (Goibibo "26 Nov, 2026", MMT "Dec 2026"). */
  P.stayDateOf = (when) => {
    const t = String(when || '').trim();
    let m = t.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*,?\s+(\d{4})$/);
    if (m && MONTHS[m[2].toLowerCase()]) return { date: `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`, precision: 'day' };
    m = t.match(/^([A-Za-z]{3})[a-z]*\s+(\d{4})$/);
    if (m && MONTHS[m[1].toLowerCase()]) return { date: `${m[2]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-01`, precision: 'month' };
    return { date: '', precision: '' };
  };

  P.extractReviews = (text, site) => {
    const t = String(text || "");
    if (site === "makemytrip") {
      // "3.5\nVery Good(765 ratings)"  or  "3.5\nVery Good\n\n765 Ratings"
      const head = t.match(/(?:^|\n)\s*([1-5](?:\.\d)?)\s*\n\s*(Excellent|Very Good|Good|Average|Poor|Bad|Terrible)\s*\(?\s*\n?\s*([\d,]+)\s*Ratings?\)?/i);
      const reviews = [];
      // "3.0\n\nAverage Stay\n\nSampath K.\n\n<text>\n\nTravel Month: Dec 2026" (titles always end in "Stay")
      const rx = /(?:^|\n)\s*([1-5]\.\d)\s*\n+\s*([A-Z][^\n]{1,30}?\bstay)\s*\n+((?:(?!\n\s*[1-5]\.\d\s*\n)[\s\S]){1,1200}?)\n+\s*Travel Month:\s*([^\n]+)/gi;
      for (const m of t.matchAll(rx)) {
        const lines = m[3].split("\n").map((x) => x.trim()).filter(Boolean);
        let author = "", traveller = "";
        if (lines.length > 1 && /^[A-Z][\p{L}'-]+(?: [A-Z][\p{L}'.-]*)*\.?$/u.test(lines[0]) && !TRAVELLER.test(lines[0])) author = shortName(lines.shift());
        if (lines.length > 1 && TRAVELLER.test(lines[0])) traveller = lines.shift().replace(/ Traveller$/i, "");
        reviews.push({ rating: parseFloat(m[1]), title: clean(m[2], 60), text: clean(lines.join(" ")), author, traveller, when: clean(m[4].replace(/\(.*\)/, ""), 30) });
        if (reviews.length >= P.MAX_REVIEWS) break;
      }
      if (!head && !reviews.length) return null;
      return {
        rating: head ? parseFloat(head[1]) : null, scale: 5, label: head ? head[2] : "",
        ratings_count: head ? P.parsePrice(head[3]) : null, reviews_count: null, reviews
      };
    }
    if (site === "goibibo") {
      // "goRating\n\n3.8/5\n\n274 Ratings\n\n127 Reviews"
      const head = t.match(/goRating\s*([\d.]+)\s*\/\s*5\s*([\d,]+)\s*Ratings?\s*([\d,]+)\s*Reviews?/i);
      const fallback = !head && t.match(/(?:^|\n)\s*([\d.]+)\s*\/\s*5\s*\n\s*View Reviews/i);
      const reviews = [];
      // "Gaurav Thakur (Stayed 26 Nov, 2026)\n\nCouple Traveller\n\n4/5\nStayed in the hotel..."
      const rx = /(?:^|\n)\s*([^\n(]{2,60}?)\s*\(Stayed ([^)]{3,20})\)\s*\n+\s*([^\n]{0,30}?Traveller)?\s*\n*\s*([1-5])\s*\/\s*5\s*\n+([^\n]{1,1200})/g;
      for (const m of t.matchAll(rx)) {
        const body = /does not contain any comments/i.test(m[5]) ? "" : clean(m[5]);
        reviews.push({ rating: parseInt(m[4], 10), title: "", text: body, author: shortName(m[1]), traveller: clean((m[3] || "").replace(/\s*Traveller$/i, "").replace(/^all$/i, ""), 20), when: clean(m[2], 20) });
        if (reviews.length >= P.MAX_REVIEWS) break;
      }
      if (!head && !fallback && !reviews.length) return null;
      return {
        rating: head ? parseFloat(head[1]) : fallback ? parseFloat(fallback[1]) : null, scale: 5, label: "",
        ratings_count: head ? P.parsePrice(head[2]) : null, reviews_count: head ? P.parsePrice(head[3]) : null, reviews
      };
    }
    return null;
  };

  P.extract = (text, site) => {
    const pats = P.PATTERNS[site] || {};
    const out = {};
    for (const [field, list] of Object.entries(pats)) {
      for (const rx of list) {
        const m = text.match(rx);
        if (!m) continue;
        if (field === "coupon") { out.coupon_name = m[1]; out.coupon_amount = P.parsePrice(m[2]); }
        else out[field] = P.parsePrice(m[1]);
        break;
      }
    }
    // Hotel pages (not the review/checkout page): use the room-offer block instead.
    // Housr's booking page always uses the offer (cheapest room); OTAs only when no review-page total was found.
    // On OTA hotel pages the loose review-page patterns can latch onto unrelated text, so the
    // hotel's own room offer always wins when present.
    const offer = P.extractOffer(text, site);
    if (offer) {
      for (const k of ["listed", "property_discount", "after_discount", "taxes", "final"]) out[k] = offer[k] ?? null;
      out.from_offer = true;
    }
    return out;
  };

  const iso = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const fromEight = (s) => {            // 12022026 (MMDDYYYY) or 20261202 (YYYYMMDD)
    if (!/^\d{8}$/.test(s)) return null;
    if (+s.slice(0, 4) >= 2020 && +s.slice(0, 4) <= 2100) return iso(s.slice(0, 4), s.slice(4, 6), s.slice(6, 8));
    return iso(s.slice(4, 8), s.slice(0, 2), s.slice(2, 4));
  };
  const fromAny = (v) => {
    if (!v) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    return fromEight(v.replace(/\D/g, ""));
  };
  P.parseDates = (url) => {
    let u; try { u = new URL(url); } catch (e) { return {}; }
    const q = u.searchParams;
    const ci = fromAny(q.get("checkin") || q.get("checkIn") || q.get("check_in") || q.get("arrival"));
    const co = fromAny(q.get("checkout") || q.get("checkOut") || q.get("check_out") || q.get("departure"));
    return { checkin: ci, checkout: co };
  };

  P.matchProperty = (haystacks, props) => {
    let best = null, bestLen = 0;
    for (const h of haystacks) {
      const t = (h || "").toLowerCase();
      if (!t) continue;
      for (const p of props) for (const k of p.keywords)
        if (t.includes(k) && k.length > bestLen) { best = p; bestLen = k.length; }
      if (best) return best;           // earlier haystacks (title/url) win over body text
    }
    return null;
  };

  P.audit = (r) => {
    const flags = [];
    if (r.after_discount != null && r.taxes != null) {
      r.computed_total = r.after_discount + r.taxes - (r.coupon_amount || 0);
      if (r.final != null && Math.abs(r.computed_total - r.final) > 1) flags.push("final != after+taxes-coupon");
    }
    if (r.listed != null && r.property_discount != null && r.after_discount != null &&
        Math.abs(r.listed - r.property_discount - r.after_discount) > 1) flags.push("listed-discount != after");
    return flags;
  };

  if (typeof module !== "undefined") module.exports = P; else root.Parse = P;
})(typeof self !== "undefined" ? self : this);
