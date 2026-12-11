/**
 * Housr Price Recorder - Apps Script Backend (Phase 2a Implementation)
 * 
 * Features:
 * - doPost: Chrome extension price captures (PRESERVED EXACTLY)
 * - doGet: Enhanced with read endpoints (action=properties|pricing|trends)
 * - Property_Master: Auto-created sheet with 13 properties
 * - validateToken: Security helper
 * 
 * Security: TOKEN stored in PropertiesService.getScriptProperties()
 * No credentials exposed to React frontend
 */

// ============================================================================
// CONFIGURATION
// ============================================================================

const SITES = [["housr", "Housr"], ["makemytrip", "MMT"], ["goibibo", "Goibibo"]];
const RAW_HEAD = ["captured_at", "checkin", "checkout", "property", "city", "site", "plan", "listed", 
  "property_discount", "after_discount", "coupon_name", "coupon_amount", "taxes", "final", 
  "computed_total", "mismatch", "sold_out", "logged_in"];

const PROPERTY_MASTER_HEAD = ["property_id", "property_name", "city", "is_active", "housr_url", 
  "makemytrip_url", "goibibo_url", "housr_property_id", "makemytrip_id", "goibibo_id", 
  "created_at", "updated_at", "notes"];

// 13 Initial properties (from extension/properties.js - CORRECTED)
const INITIAL_PROPERTIES = [
  { name: "Housr Q City", city: "Hyderabad" },
  { name: "Housr Wakad", city: "Pune" },
  { name: "HSR-1", city: "Bangalore" },
  { name: "Housr 78 Madhapur", city: "Hyderabad" },
  { name: "Housr 38 Kondapur", city: "Hyderabad" },
  { name: "Vizag", city: "Vizag" },
  { name: "Housr Coliving South City-I", city: "Gurugram" },
  { name: "Housr 38 Medanta", city: "Gurugram" },
  { name: "Housr Sector 42", city: "Gurugram" },
  { name: "Housr Phase 1", city: "Gurugram" },
  { name: "Housr 49 Spaze IT", city: "Gurugram" },
  { name: "Housr 50 Sia Life", city: "Hyderabad" },
  { name: "Housr 36 Coliving", city: "Bangalore" }
];

// ============================================================================
// SECURITY & HELPERS
// ============================================================================

/**
 * Validate TOKEN from request
 * @param {string} token - Token from request
 * @returns {boolean} - True if token matches stored TOKEN
 */
function validateToken(token) {
  if (!token) return false;
  const stored = PropertiesService.getScriptProperties().getProperty("TOKEN");
  if (!stored) {
    Logger.log("ERROR: TOKEN not configured in Apps Script Properties");
    return false;
  }
  return token === stored;
}

/**
 * Send JSON response
 * @param {object} obj - Object to serialize
 * @returns {TextOutput} - JSON response
 */
function sendJson(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Send error response
 * @param {string} message - Error message
 * @param {number} code - HTTP-like status code
 * @returns {TextOutput} - JSON error response
 */
function sendError(message, code) {
  return sendJson({ ok: false, error: message, code: code || 400 });
}

/**
 * Generate UUID-like ID
 * @returns {string} - Pseudo-UUID
 */
function generateId() {
  return Utilities.getUuid();
}

/**
 * Get current timestamp in ISO format
 * @returns {string} - ISO timestamp
 */
function getCurrentTimestamp() {
  return new Date().toISOString();
}

// ============================================================================
// SHEET MANAGEMENT
// ============================================================================

/**
 * Ensure Property_Master sheet exists and is populated
 * @param {Spreadsheet} ss - SpreadsheetApp.getActive()
 * @returns {Sheet} - Property_Master sheet
 */
function ensurePropertyMaster(ss) {
  let sh = ss.getSheetByName("Property_Master");
  
  if (!sh) {
    // Create sheet
    sh = ss.insertSheet("Property_Master");
    
    // Add headers
    sh.appendRow(PROPERTY_MASTER_HEAD);
    sh.getRange(1, 1, 1, PROPERTY_MASTER_HEAD.length).setFontWeight("bold");
    sh.setFrozenRows(1);
    
    // Add initial properties
    INITIAL_PROPERTIES.forEach(prop => {
      const row = [
        generateId(),                    // property_id
        prop.name,                       // property_name
        prop.city,                       // city
        true,                           // is_active
        "",                             // housr_url
        "",                             // makemytrip_url
        "",                             // goibibo_url
        "",                             // housr_property_id
        "",                             // makemytrip_id
        "",                             // goibibo_id
        getCurrentTimestamp(),          // created_at
        getCurrentTimestamp(),          // updated_at
        ""                              // notes
      ];
      sh.appendRow(row);
    });
    
    Logger.log("Property_Master sheet created with " + INITIAL_PROPERTIES.length + " properties");
  }
  
  return sh;
}

/**
 * Ensure property exists in Property_Master
 * If not found, add it
 * @param {Spreadsheet} ss - SpreadsheetApp.getActive()
 * @param {string} propertyName - Property name
 * @param {string} city - City name
 * @returns {boolean} - True if added, false if already existed
 */
function ensurePropertyInMaster(ss, propertyName, city) {
  const sh = ensurePropertyMaster(ss);
  const data = sh.getDataRange().getDisplayValues();
  
  // Skip header row
  for (let i = 1; i < data.length; i++) {
    if (data[i][1] === propertyName) {
      // Already exists
      return false;
    }
  }
  
  // Add new property
  const row = [
    generateId(),                    // property_id
    propertyName,                    // property_name
    city,                            // city
    true,                           // is_active
    "",                             // housr_url
    "",                             // makemytrip_url
    "",                             // goibibo_url
    "",                             // housr_property_id
    "",                             // makemytrip_id
    "",                             // goibibo_id
    getCurrentTimestamp(),          // created_at
    getCurrentTimestamp(),          // updated_at
    ""                              // notes
  ];
  sh.appendRow(row);
  Logger.log("Added property to Master: " + propertyName);
  return true;
}

// ============================================================================
// MAIN ENDPOINTS: doGet & doPost
// ============================================================================

/**
 * Handle GET requests with routing
 * Supported actions:
 * - properties: Get all properties from Property_Master
 * - pricing: Get pricing records from Raw sheet (with filters)
 * - trends: Get pricing trends (aggregated by date)
 * - (empty): Health check
 * 
 * @param {Object} e - Request object
 * @returns {TextOutput} - JSON response
 */
function doGet(e) {
  try {
    // Health check if no action specified
    if (!e.parameter.action) {
      return sendJson({ ok: true, test: true });
    }
    
    // Validate token for all actions
    const token = e.parameter.token;
    if (!validateToken(token)) {
      return sendError("Invalid or missing token", 401);
    }
    
    const action = e.parameter.action;
    const ss = SpreadsheetApp.getActive();
    
    switch(action) {
      case "properties":
        return sendJson(getProperties(ss));
      
      case "pricing":
        return sendJson(getPricingRecords(ss, e.parameter));
      
      case "trends":
        return sendJson(getPricingTrends(ss, e.parameter));
      
      case "reviews":
        return sendJson({ ok: true, data: getReviews(ss) });
      
      case "reviewLog":
        return sendJson({ ok: true, data: readSheetObjects(ss, "Review_Log", REVIEW_LOG_HEAD) });
      
      case "ratingHistory":
        return sendJson({ ok: true, data: readSheetObjects(ss, "Rating_History", RATING_HISTORY_HEAD) });

      case "compSets":
        return sendJson(getCompSets(ss));

      case "compPricing":
        return sendJson(getCompPricing(ss, e.parameter));

      case "roomAvailability":
        return sendJson(getRoomAvailability());

      default:
        return sendError("Unknown action: " + action, 400);
    }
  } catch (err) {
    Logger.log("doGet error: " + err);
    return sendError(err.toString(), 500);
  }
}

/**
 * Handle POST/PUT/DELETE requests for property management
 * Actions (via POST with action parameter):
 * - addProperty: Create new property
 * - updateProperty: Update property metadata
 * - deleteProperty: Delete (soft delete) property
 * 
 * @param {Object} e - Request object
 * @returns {TextOutput} - JSON response
 */
/**
 * Spreadsheet formula-injection guard: any text that starts with = + - @ (or tab/CR) is
 * prefixed with an apostrophe so Google Sheets stores it as plain text and never runs it.
 * Review texts come from the public, so this applies to everything we write.
 */
function safeText(v) {
  if (typeof v !== "string") return v;
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}
function sanitizeInput(v) {
  if (typeof v === "string") return safeText(v);
  if (Array.isArray(v)) return v.map(sanitizeInput);
  if (v && typeof v === "object") {
    const out = {};
    Object.keys(v).forEach(function (k) { if (k !== "__proto__" && k !== "constructor" && k !== "prototype") out[k] = sanitizeInput(v[k]); });
    return out;
  }
  return v;
}

function doPost(e) {
  try {
    const rawData = e.postData.contents;
    const d = sanitizeInput(JSON.parse(rawData));
    
    // Validate token
    const tokenFromSheet = PropertiesService.getScriptProperties().getProperty("TOKEN");
    if (!tokenFromSheet) return sendJson({ ok: false, error: "TOKEN not set" });
    if (d.token !== tokenFromSheet) return sendJson({ ok: false, error: "bad token" });
    
    // Check for property management actions
    const action = d.action;
    
    if (action === "addProperty") {
      // Create new property
      if (!d.property_name || !d.city) {
        return sendJson({ ok: false, error: "property_name and city required for addProperty" });
      }
      return sendJson(addProperty(d.property_name, d.city));
    }
    
    if (action === "updateProperty") {
      // Update property
      if (!d.property_id) {
        return sendJson({ ok: false, error: "property_id required for updateProperty" });
      }
      return sendJson(updateProperty(d.property_id, d.updates || {}));
    }
    
    if (action === "deleteProperty") {
      // Delete (soft delete) property
      if (!d.property_id) {
        return sendJson({ ok: false, error: "property_id required for deleteProperty" });
      }
      return sendJson(deleteProperty(d.property_id));
    }
    
    if (action === "saveReviews") {
      if (!d.property || !d.site) return sendJson({ ok: false, error: "property and site required for saveReviews" });
      return sendJson(saveReviews(SpreadsheetApp.getActive(), d));
    }
    
    // Competitive sets (never written to Raw / Summary / Property_Master)
    if (action === "saveCompPrice") return sendJson(saveCompPrice(SpreadsheetApp.getActive(), d));
    if (action === "addCompetitor") return sendJson(addCompetitor(SpreadsheetApp.getActive(), d));
    if (action === "updateCompetitor") {
      if (!d.comp_id) return sendJson({ ok: false, error: "comp_id required for updateCompetitor" });
      return sendJson(updateCompetitor(SpreadsheetApp.getActive(), d.comp_id, d.updates || {}));
    }
    if (action === "removeCompetitor") {
      if (!d.comp_id || !d.competitor) return sendJson({ ok: false, error: "comp_id and competitor required for removeCompetitor" });
      return sendJson(removeCompetitor(SpreadsheetApp.getActive(), d.comp_id, d.competitor));
    }
    if (action === "updateRateRule") {
      if (!d.housr_property) return sendJson({ ok: false, error: "housr_property required for updateRateRule" });
      return sendJson(updateRateRule(SpreadsheetApp.getActive(), d.housr_property, d.updates || {}));
    }
    if (action === "importCompSets") return sendJson(importCompSets(SpreadsheetApp.getActive(), d));

    if (action === "removeProperty") {
      // Permanent delete: removes the Property_Master row. Requires id AND exact name as a safety check.
      if (!d.property_id || !d.property_name) {
        return sendJson({ ok: false, error: "property_id and property_name required for removeProperty" });
      }
      return sendJson(removeProperty(d.property_id, d.property_name));
    }
    
    // Fall back to original Chrome extension handling
    if (!d.property || !d.checkin || !d.site) return sendJson({ ok: false, error: "missing fields" });
    
    const ss = SpreadsheetApp.getActive();

    // Same capture sent again because the reply to the first save was lost: keep one row.
    if (captureSeen_(d.capture_id)) return sendJson({ ok: true, action: "duplicate" });

    // PRESERVE: Existing Raw + Summary logic
    appendRaw(ss, d);
    const captureAction = upsertSummary(ss, d);
    markCaptureSeen_(d.capture_id);

    // NEW: Ensure property exists in Property_Master
    ensurePropertyInMaster(ss, d.property, d.city);

    return sendJson({ ok: true, action: captureAction });
  } catch (err) { 
    return sendJson({ ok: false, error: err.toString() });
  }
}

// ============================================================================
// READ ENDPOINTS: Implementation
// ============================================================================

/**
 * Get all properties from Property_Master
 * Returns: Array of property objects with all metadata
 * 
 * @param {Spreadsheet} ss - SpreadsheetApp.getActive()
 * @returns {Object} - { ok: true, data: [...] }
 */
function getProperties(ss) {
  const sh = ensurePropertyMaster(ss);
  const data = sh.getDataRange().getDisplayValues();
  const properties = [];
  
  // Skip header row (row 0)
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    properties.push({
      property_id: row[0],
      property_name: row[1],
      city: row[2],
      is_active: row[3] === true || row[3] === "true" || row[3] === "TRUE",
      housr_url: row[4] || "",
      makemytrip_url: row[5] || "",
      goibibo_url: row[6] || "",
      housr_property_id: row[7] || "",
      makemytrip_id: row[8] || "",
      goibibo_id: row[9] || "",
      created_at: row[10],
      updated_at: row[11],
      notes: row[12] || ""
    });
  }
  
  return {
    ok: true,
    data: properties,
    total: properties.length
  };
}

/**
 * Get pricing records from Raw sheet with optional filters
 * Query params:
 * - property: Filter by property name (optional)
 * - city: Filter by city (optional)
 * - site: Filter by OTA (housr|makemytrip|goibibo, optional)
 * - from_date: Filter from date (YYYY-MM-DD, optional)
 * - to_date: Filter to date (YYYY-MM-DD, optional)
 * - limit: Max records (optional, default 1000)
 * 
 * @param {Spreadsheet} ss - SpreadsheetApp.getActive()
 * @param {Object} params - Query parameters
 * @returns {Object} - { ok: true, data: [...], total: N }
 */
const PRICING_COLUMNS = 18;       // Raw sheet columns returned (captured_at … logged_in)
const PRICING_READ_CHUNK = 2000;  // rows read per sheet call, newest first
const PRICING_MAX_LIMIT = 10000;  // most rows one request may return

function getPricingRecords(ss, params) {
  const sh = ss.getSheetByName("Raw");
  if (!sh) {
    return { ok: true, data: [], total: 0 };
  }

  const lastRow = sh.getLastRow();
  if (lastRow <= 1) {
    return { ok: true, data: [], total: 0 };
  }
  const width = Math.min(PRICING_COLUMNS, Math.max(1, sh.getLastColumn()));
  
  // Parse filters
  const filters = {
    property: params.property || null,
    city: params.city || null,
    site: params.site || null,
    fromDate: params.from_date || null,
    toDate: params.to_date || null,
    limit: Math.min(Math.max(parseInt(params.limit) || 1000, 1), PRICING_MAX_LIMIT)
  };

  const records = [];

  // Newest rows first so the limit always keeps the most recent records. The sheet is read
  // from the bottom in chunks and reading stops once the limit is reached, so a request never
  // reads the whole (ever-growing) sheet and its time stays bounded.
  const rows = [];
  let matched = 0;
  for (let end = lastRow; end >= 2 && matched < filters.limit; end -= PRICING_READ_CHUNK) {
    const start = Math.max(2, end - PRICING_READ_CHUNK + 1);
    const chunk = sh.getRange(start, 1, end - start + 1, width).getDisplayValues();
    for (let i = chunk.length - 1; i >= 0; i--) {
      rows.push(chunk[i]);
      if (pricingRowMatches(chunk[i], filters)) matched++;
    }
  }
  for (let i = 0; i < rows.length && records.length < filters.limit; i++) {
    const row = rows[i];
    while (row.length < PRICING_COLUMNS) row.push("");
    if (!pricingRowMatches(row, filters)) continue;

    // Parse numeric fields (handle empty/blank)
    const parsePrice = (val) => {
      const num = parseFloat(val);
      return isNaN(num) ? null : num;
    };
    
    records.push({
      captured_at: row[0],
      checkin: row[1],
      checkout: row[2],
      property: row[3],
      city: row[4],
      site: row[5],
      plan: row[6],
      listed: parsePrice(row[7]),
      property_discount: parsePrice(row[8]),
      after_discount: parsePrice(row[9]),
      coupon_name: row[10],
      coupon_amount: parsePrice(row[11]),
      taxes: parsePrice(row[12]),
      final: parsePrice(row[13]),
      computed_total: parsePrice(row[14]),
      mismatch: row[15],
      sold_out: row[16],
      logged_in: row[17]
    });
  }
  
  records.reverse();   // back to oldest -> newest
  
  return {
    ok: true,
    data: records,
    total: records.length,
    filters: filters
  };
}

/** True when a Raw row (display values) passes the pricing filters. */
function pricingRowMatches(row, filters) {
  if (filters.property && row[3] !== filters.property) return false;
  if (filters.city && row[4] !== filters.city) return false;
  if (filters.site && row[5] !== filters.site) return false;
  if (filters.fromDate && row[1] < filters.fromDate) return false;
  if (filters.toDate && row[1] > filters.toDate) return false;
  return true;
}

/**
 * Get pricing trends - aggregate prices by date
 * Query params:
 * - property: Property name (required)
 * - site: OTA (housr|makemytrip|goibibo, required)
 * - days: Number of days to aggregate (optional, default 30)
 * 
 * Returns: Trend data grouped by checkin date
 * 
 * @param {Spreadsheet} ss - SpreadsheetApp.getActive()
 * @param {Object} params - Query parameters
 * @returns {Object} - { ok: true, data: { property, site, trend: [...] } }
 */
function getPricingTrends(ss, params) {
  const property = params.property;
  const site = params.site;
  const days = parseInt(params.days) || 30;
  
  if (!property || !site) {
    return { ok: false, error: "property and site are required" };
  }
  
  // Fetch all pricing records for this property + site
  const records = getPricingRecords(ss, { property: property, site: site, limit: 10000 }).data;
  
  if (records.length === 0) {
    return {
      ok: true,
      data: {
        property: property,
        site: site,
        trend: []
      }
    };
  }
  
  // Group by checkin date
  const trendMap = {};
  
  records.forEach(record => {
    const date = record.checkin;
    if (!trendMap[date]) {
      trendMap[date] = {
        date: date,
        prices: [],
        soldOut: 0,
        total: 0
      };
    }
    
    trendMap[date].total++;
    
    if (record.sold_out === "YES") {
      trendMap[date].soldOut++;
    } else if (record.final !== null && record.final !== "") {
      trendMap[date].prices.push(record.final);
    }
  });
  
  // Calculate statistics
  const trend = Object.keys(trendMap)
    .sort()
    .map(date => {
      const data = trendMap[date];
      const prices = data.prices;
      
      let avg = null, min = null, max = null;
      if (prices.length > 0) {
        avg = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
        min = Math.min(...prices);
        max = Math.max(...prices);
      }
      
      return {
        date: date,
        avg_price: avg,
        min_price: min,
        max_price: max,
        available_count: prices.length,
        sold_out_count: data.soldOut,
        total_captures: data.total
      };
    });
  
  return {
    ok: true,
    data: {
      property: property,
      site: site,
      trend: trend
    }
  };
}

// ============================================================================
// PHASE 2C: DATA QUALITY & NORMALIZATION
// ============================================================================

/**
 * Normalize sold_out status format in Raw sheet
 * Changes: "yes/unknown", "yes/unknkown" (typo) → "UNKNOWN"
 * Purpose: Standardize format from "YES"/"NO"/"yes/unknown"/"yes/unknkown" → "YES"/"NO"/"UNKNOWN"
 * 
 * @returns {Object} - { ok: true, normalized: N, message: "..." }
 */
function normalizeStatusFormat() {
  try {
    const ss = SpreadsheetApp.getActive();
    const sh = ss.getSheetByName("Raw");
    
    if (!sh) {
      return { ok: false, error: "Raw sheet not found" };
    }
    
    const data = sh.getDataRange().getDisplayValues();
    const soldOutColIndex = 16; // Column 17 (0-indexed as 16) is sold_out
    const loggedInColIndex = 17; // Column 18 (0-indexed as 17) is logged_in
    let normalizedSoldOut = 0;
    let normalizedLoggedIn = 0;
    
    // Skip header row (row 0)
    for (let i = 1; i < data.length; i++) {
      // Check sold_out column (column 16)
      const soldOutValue = data[i][soldOutColIndex];
      if (soldOutValue && (soldOutValue.toLowerCase() === "yes/unknown" || 
                          soldOutValue.toLowerCase() === "yes/unknkown")) {
        sh.getRange(i + 1, soldOutColIndex + 1).setValue("UNKNOWN");
        normalizedSoldOut++;
      }
      
      // Check logged_in column (column 17) - also has this format
      const loggedInValue = data[i][loggedInColIndex];
      if (loggedInValue && (loggedInValue.toLowerCase() === "yes/unknown" || 
                           loggedInValue.toLowerCase() === "yes/unknkown")) {
        sh.getRange(i + 1, loggedInColIndex + 1).setValue("UNKNOWN");
        normalizedLoggedIn++;
      }
    }
    
    return {
      ok: true,
      normalized: normalizedSoldOut + normalizedLoggedIn,
      normalized_sold_out: normalizedSoldOut,
      normalized_logged_in: normalizedLoggedIn,
      message: `Normalized ${normalizedSoldOut + normalizedLoggedIn} records: "yes/unknown"/"yes/unknkown" → "UNKNOWN"`
    };
  } catch (err) {
    return { ok: false, error: err.toString() };
  }
}

/**
 * Run data normalization as a maintenance task
 * Called manually or as part of Phase 2C setup
 * 
 * @returns {Object} - Normalization results
 */
function runDataNormalization() {
  Logger.log("Starting Phase 2C data normalization...");
  
  const results = {
    timestamp: new Date().toISOString(),
    tasks: []
  };
  
  // Task 1: Normalize status format
  const statusNormalization = normalizeStatusFormat();
  results.tasks.push({
    task: "Normalize status format",
    result: statusNormalization
  });
  
  Logger.log("Data normalization complete: " + JSON.stringify(results));
  return results;
}

// ============================================================================
// PHASE 2C: PROPERTY MANAGEMENT (Create/Update/Delete)
// ============================================================================

/**
 * Add a new property to Property_Master
 * Called via backend POST /api/properties
 * 
 * @param {string} propertyName - Property name
 * @param {string} city - City name
 * @returns {Object} - { ok: true, data: { property_id, ... } }
 */
function addProperty(propertyName, city) {
  try {
    // Validate inputs
    if (!propertyName || !city) {
      return { ok: false, error: "propertyName and city are required" };
    }
    
    const ss = SpreadsheetApp.getActive();
    const sh = ensurePropertyMaster(ss);
    const data = sh.getDataRange().getDisplayValues();
    
    // Check for duplicate
    for (let i = 1; i < data.length; i++) {
      if (data[i][1] === propertyName) {
        return { ok: false, error: "Property already exists: " + propertyName };
      }
    }
    
    // Create new property
    const propertyId = generateId();
    const now = getCurrentTimestamp();
    const row = [
      propertyId,
      propertyName,
      city,
      true,  // is_active
      "",    // housr_url
      "",    // makemytrip_url
      "",    // goibibo_url
      "",    // housr_property_id
      "",    // makemytrip_id
      "",    // goibibo_id
      now,   // created_at
      now,   // updated_at
      ""     // notes
    ];
    
    sh.appendRow(row);
    Logger.log("Property added: " + propertyName + " (ID: " + propertyId + ")");
    
    return {
      ok: true,
      data: {
        property_id: propertyId,
        property_name: propertyName,
        city: city,
        is_active: true,
        created_at: now
      }
    };
  } catch (err) {
    return { ok: false, error: err.toString() };
  }
}

/**
 * Update property metadata (URLs, status, notes)
 * Called via backend PUT /api/properties/:id
 * 
 * @param {string} propertyId - Property ID
 * @param {Object} updates - { housr_url, makemytrip_url, goibibo_url, is_active, notes }
 * @returns {Object} - { ok: true, data: { ... } }
 */
function updateProperty(propertyId, updates) {
  try {
    if (!propertyId || !updates) {
      return { ok: false, error: "propertyId and updates are required" };
    }
    
    const ss = SpreadsheetApp.getActive();
    const sh = ensurePropertyMaster(ss);
    const data = sh.getDataRange().getDisplayValues();
    
    // Find property row
    let rowIndex = -1;
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === propertyId) {
        rowIndex = i;
        break;
      }
    }
    
    if (rowIndex < 0) {
      return { ok: false, error: "Property not found: " + propertyId };
    }
    
    // Update fields
    const sheetRow = rowIndex + 1;
    
    if (updates.housr_url !== undefined) sh.getRange(sheetRow, 5).setValue(updates.housr_url);
    if (updates.makemytrip_url !== undefined) sh.getRange(sheetRow, 6).setValue(updates.makemytrip_url);
    if (updates.goibibo_url !== undefined) sh.getRange(sheetRow, 7).setValue(updates.goibibo_url);
    if (updates.is_active !== undefined) sh.getRange(sheetRow, 4).setValue(updates.is_active);
    if (updates.notes !== undefined) sh.getRange(sheetRow, 13).setValue(updates.notes);
    
    // Always update updated_at timestamp
    sh.getRange(sheetRow, 12).setValue(getCurrentTimestamp());
    
    Logger.log("Property updated: " + propertyId);
    
    return {
      ok: true,
      data: {
        property_id: propertyId,
        message: "Property updated successfully"
      }
    };
  } catch (err) {
    return { ok: false, error: err.toString() };
  }
}

/**
 * Delete a property (soft delete - mark inactive)
 * Preserves historical pricing data
 * Called via backend DELETE /api/properties/:id
 * 
 * @param {string} propertyId - Property ID
 * @returns {Object} - { ok: true, message: "..." }
 */
function deleteProperty(propertyId) {
  try {
    if (!propertyId) {
      return { ok: false, error: "propertyId is required" };
    }
    
    const ss = SpreadsheetApp.getActive();
    const sh = ensurePropertyMaster(ss);
    const data = sh.getDataRange().getDisplayValues();
    
    // Find property row
    let rowIndex = -1;
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === propertyId) {
        rowIndex = i;
        break;
      }
    }
    
    if (rowIndex < 0) {
      return { ok: false, error: "Property not found: " + propertyId };
    }
    
    // Soft delete: mark is_active as false
    const sheetRow = rowIndex + 1;
    sh.getRange(sheetRow, 4).setValue(false);
    sh.getRange(sheetRow, 12).setValue(getCurrentTimestamp());
    
    Logger.log("Property marked inactive (soft delete): " + propertyId);
    
    return {
      ok: true,
      message: "Property marked inactive (soft delete)",
      property_id: propertyId
    };
  } catch (err) {
    return { ok: false, error: err.toString() };
  }
}

/**
 * Permanently remove a property row from Property_Master.
 * Pricing history in the Raw sheet is NOT touched.
 * Safety: the row must match BOTH the id and the exact property name.
 *
 * @param {string} propertyId - Property ID
 * @param {string} propertyName - Exact property name (must match the row)
 * @returns {Object} - { ok: true, message: "..." }
 */
function removeProperty(propertyId, propertyName) {
  try {
    const ss = SpreadsheetApp.getActive();
    const sh = ensurePropertyMaster(ss);
    const data = sh.getDataRange().getDisplayValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === propertyId) {
        if (data[i][1] !== propertyName) {
          return { ok: false, error: "Name does not match property id; nothing removed" };
        }
        sh.deleteRow(i + 1);
        Logger.log("Property removed permanently: " + propertyId + " (" + propertyName + ")");
        return { ok: true, message: "Property removed", property_id: propertyId };
      }
    }
    return { ok: false, error: "Property not found: " + propertyId };
  } catch (err) {
    return { ok: false, error: err.toString() };
  }
}

// ============================================================================
// GUEST REVIEWS (MakeMyTrip / Goibibo) - latest snapshot per property + site
// ============================================================================

const REVIEWS_HEAD = ["property", "city", "site", "rating", "scale", "label", "ratings_count", "reviews_count", "reviews_json", "updated_at"];

function ensureReviewsSheet(ss) {
  let sh = ss.getSheetByName("Reviews");
  if (!sh) {
    sh = ss.insertSheet("Reviews");
    sh.appendRow(REVIEWS_HEAD);
    sh.getRange(1, 1, 1, REVIEWS_HEAD.length).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Insert or replace the snapshot for (property, site). */
function saveReviews(ss, d) {
  try {
    const sh = ensureReviewsSheet(ss);
    let reviewsJson = String(d.reviews_json || "[]");
    if (reviewsJson.length > 40000) reviewsJson = "[]";   // stay well under the cell limit
    const row = [
      String(d.property), String(d.city || ""), String(d.site),
      d.rating === null || d.rating === undefined ? "" : Number(d.rating),
      Number(d.scale || 5), String(d.label || ""),
      d.ratings_count === null || d.ratings_count === undefined ? "" : Number(d.ratings_count),
      d.reviews_count === null || d.reviews_count === undefined ? "" : Number(d.reviews_count),
      reviewsJson, getCurrentTimestamp()
    ];
    const data = sh.getDataRange().getValues();
    let action = "added";
    let found = false;
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === row[0] && data[i][2] === row[2]) {
        sh.getRange(i + 1, 1, 1, row.length).setValues([row]);
        action = "updated";
        found = true;
        break;
      }
    }
    if (!found) sh.appendRow(row);
    appendRatingHistory(ss, d);
    const logged = upsertReviewLog(ss, d, reviewsJson);
    return { ok: true, action: action, new_reviews: logged.added, seen_again: logged.updated };
  } catch (err) {
    return { ok: false, error: err.toString() };
  }
}

// One row per property + site + collection run: the rating time series.
const RATING_HISTORY_HEAD = ["captured_at", "property", "city", "site", "rating", "scale", "label", "ratings_count", "reviews_count"];
// One row per unique review (id = fingerprint from the extension), first/last time we saw it.
const REVIEW_LOG_HEAD = ["review_id", "property", "city", "site", "rating", "title", "text", "author", "traveller", "stay_label", "stay_date", "stay_precision", "first_seen", "last_seen"];

function ensureSheet(ss, name, head) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(head);
    sh.getRange(1, 1, 1, head.length).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}

function appendRatingHistory(ss, d) {
  const sh = ensureSheet(ss, "Rating_History", RATING_HISTORY_HEAD);
  const num = (v) => (v === null || v === undefined || v === "" ? "" : Number(v));
  sh.appendRow([getCurrentTimestamp(), String(d.property), String(d.city || ""), String(d.site), num(d.rating), Number(d.scale || 5), String(d.label || ""), num(d.ratings_count), num(d.reviews_count)]);
}

function upsertReviewLog(ss, d, reviewsJson) {
  let reviews = [];
  try { reviews = sanitizeInput(JSON.parse(reviewsJson || "[]")); } catch (e) { reviews = []; }
  if (!Array.isArray(reviews) || !reviews.length) return { added: 0, updated: 0 };
  const sh = ensureSheet(ss, "Review_Log", REVIEW_LOG_HEAD);
  const now = getCurrentTimestamp();
  const last = sh.getLastRow();
  const ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  const index = {};
  ids.forEach(function (id, i) { index[id] = i + 2; });
  const rows = [];
  let updated = 0;
  reviews.forEach(function (r) {
    if (!r || !r.id) return;
    if (index[r.id] === -1) return;   // already added in this batch
    if (index[r.id] > 0) {
      sh.getRange(index[r.id], 14).setValue(now);   // last_seen
      updated++;
      return;
    }
    index[r.id] = -1;   // guard against duplicates inside the same batch
    rows.push([String(r.id), String(d.property), String(d.city || ""), String(d.site), Number(r.rating) || "", String(r.title || ""), String(r.text || "").slice(0, 2000), String(r.author || ""), String(r.traveller || ""), String(r.when || ""), String(r.stay_date || ""), String(r.stay_precision || ""), now, now]);
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, REVIEW_LOG_HEAD.length).setValues(rows);
  return { added: rows.length, updated: updated };
}

function readSheetObjects(ss, name, head) {
  const sh = ss.getSheetByName(name);
  if (!sh) return [];
  const data = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < data.length; i++) {
    if (!data[i][0]) continue;
    const o = {};
    head.forEach(function (h, j) {
      const v = data[i][j];
      o[h] = v instanceof Date ? v.toISOString() : v;
    });
    out.push(o);
  }
  return out;
}

function getReviews(ss) {
  const sh = ss.getSheetByName("Reviews");
  if (!sh) return [];
  const data = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    if (!r[0]) continue;
    let reviews = [];
    try { reviews = JSON.parse(r[8] || "[]"); } catch (e) { reviews = []; }
    out.push({
      property: r[0], city: r[1], site: r[2],
      rating: r[3] === "" ? null : Number(r[3]), scale: Number(r[4] || 5), label: r[5],
      ratings_count: r[6] === "" ? null : Number(r[6]), reviews_count: r[7] === "" ? null : Number(r[7]),
      reviews: reviews, updated_at: r[9] instanceof Date ? r[9].toISOString() : String(r[9] || "")
    });
  }
  return out;
}

// ============================================================================
// COMPETITIVE SETS (comp sets)
//   Comp_Set   : one row per competitor (which comp set it belongs to, OTA links, role)
//   Rate_Rules : one row per Housr property (its comp set, floor, ceiling, target index)
//   Comp_Raw   : one row per competitor price capture (append-only), written by the extension
// Competitor captures never touch Raw / Summary / Property_Master.
// ============================================================================

const COMP_SET_HEAD = ["comp_id", "comp_set_id", "competitor", "city", "locality", "product", "role",
  "baseline_rating", "baseline_reviews", "price_vs_housr", "why", "makemytrip_url", "goibibo_url",
  "reference_url", "is_active", "notes", "created_at", "updated_at"];
const RATE_RULES_HEAD = ["comp_set_id", "housr_property", "room_type", "ytd_arr", "current_bar", "floor",
  "ceiling", "target_index", "max_change_slot", "max_change_day", "notes", "updated_at"];
const COMP_RAW_HEAD = ["captured_at", "run_id", "checkin", "checkout", "comp_id", "comp_set_id", "competitor",
  "city", "site", "listed", "property_discount", "after_discount", "coupon_name", "coupon_amount", "taxes",
  "final", "sold_out", "rating", "scale", "ratings_count", "reviews_count", "logged_in"];
const COMP_ROLES = ["Core", "Direct product", "Demand leader", "Watch", "Ceiling marker"];
const COMP_EDITABLE = ["competitor", "city", "locality", "product", "role", "makemytrip_url", "goibibo_url",
  "reference_url", "is_active", "notes"];
const RULE_EDITABLE = ["room_type", "current_bar", "floor", "ceiling", "target_index", "max_change_slot", "max_change_day", "notes"];
const COMP_ID_RX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const COMP_SET_ID_RX = /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/;

function compBool_(v) {
  if (v === true || v === false) return v;
  return /^(true|yes|1)$/i.test(String(v).trim());
}
function compNum_(v) {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return isFinite(n) ? n : "";
}
function compStr_(v, max) { return String(v === null || v === undefined ? "" : v).trim().slice(0, max || 500); }

/** Only real MakeMyTrip / Goibibo hotel pages (https) are accepted as tracking links. */
function compOtaUrl_(v, site) {
  const s = compStr_(v, 1000);
  if (!s) return "";
  const m = /^https:\/\/([^\/?#]+)/i.exec(s);
  if (!m) throw new Error(site + " link must start with https://");
  const host = m[1].toLowerCase();
  const ok = site === "makemytrip" ? /(^|\.)makemytrip\.com$/.test(host) : /(^|\.)goibibo\.com$/.test(host);
  if (!ok) throw new Error(site + " link must be a " + (site === "makemytrip" ? "makemytrip.com" : "goibibo.com") + " page");
  return s;
}
function compAnyUrl_(v) {
  const s = compStr_(v, 1000);
  if (s && !/^https?:\/\//i.test(s)) throw new Error("reference link must start with http(s)://");
  return s;
}

function compRowToObject_(head, row) {
  const o = {};
  head.forEach(function (h, j) {
    const v = row[j];
    o[h] = v instanceof Date ? v.toISOString() : (v === undefined ? "" : v);
  });
  return o;
}

function getCompSets(ss) {
  const competitors = readSheetObjects(ss, "Comp_Set", COMP_SET_HEAD).map(function (c) {
    c.is_active = compBool_(c.is_active);
    c.baseline_rating = c.baseline_rating === "" ? null : Number(c.baseline_rating);
    c.baseline_reviews = c.baseline_reviews === "" ? null : Number(c.baseline_reviews);
    return c;
  });
  const rules = readSheetObjects(ss, "Rate_Rules", RATE_RULES_HEAD).map(function (r) {
    ["ytd_arr", "current_bar", "floor", "ceiling", "target_index", "max_change_slot", "max_change_day"].forEach(function (k) {
      r[k] = r[k] === "" || r[k] === null ? null : Number(r[k]);
    });
    return r;
  });
  return { ok: true, data: { competitors: competitors, rules: rules } };
}

/** Clean one competitor record (from the dashboard or the import). Throws on bad input. */
function compClean_(d, partial) {
  const out = {};
  if (!partial || d.competitor !== undefined) {
    out.competitor = compStr_(d.competitor, 150);
    if (!out.competitor) throw new Error("competitor name is required");
  }
  if (!partial || d.comp_set_id !== undefined) {
    out.comp_set_id = compStr_(d.comp_set_id, 20).toUpperCase();
    if (!COMP_SET_ID_RX.test(out.comp_set_id)) throw new Error("comp_set_id must look like GGN-5");
  }
  ["city", "locality", "product"].forEach(function (k) { if (!partial || d[k] !== undefined) out[k] = compStr_(d[k], 100); });
  if (!partial || d.role !== undefined) {
    out.role = compStr_(d.role, 30) || "Core";
    if (COMP_ROLES.indexOf(out.role) < 0) throw new Error("role must be one of: " + COMP_ROLES.join(", "));
  }
  if (!partial || d.makemytrip_url !== undefined) out.makemytrip_url = compOtaUrl_(d.makemytrip_url, "makemytrip");
  if (!partial || d.goibibo_url !== undefined) out.goibibo_url = compOtaUrl_(d.goibibo_url, "goibibo");
  if (!partial || d.reference_url !== undefined) out.reference_url = compAnyUrl_(d.reference_url);
  if (!partial || d.is_active !== undefined) out.is_active = d.is_active === undefined ? true : compBool_(d.is_active);
  if (!partial || d.notes !== undefined) out.notes = compStr_(d.notes, 1000);
  if (!partial) {
    out.baseline_rating = compNum_(d.baseline_rating);
    out.baseline_reviews = compNum_(d.baseline_reviews);
    out.price_vs_housr = compStr_(d.price_vs_housr, 60);
    out.why = compStr_(d.why, 500);
  }
  return sanitizeInput(out);
}

function compSlug_(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

function addCompetitor(ss, d) {
  try {
    const c = compClean_(d, false);
    const sh = ensureSheet(ss, "Comp_Set", COMP_SET_HEAD);
    const data = sh.getDataRange().getValues();
    const id = compStr_(d.comp_id, 100) || (c.comp_set_id + "-" + compSlug_(c.competitor));
    if (!COMP_ID_RX.test(id)) throw new Error("invalid comp_id");
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === id) throw new Error("this competitor is already in comp set " + c.comp_set_id);
    }
    const now = getCurrentTimestamp();
    c.comp_id = id; c.created_at = now; c.updated_at = now;
    sh.appendRow(COMP_SET_HEAD.map(function (h) { return c[h] === undefined ? "" : c[h]; }));
    return { ok: true, data: c };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function updateCompetitor(ss, compId, updates) {
  try {
    const u = {};
    Object.keys(updates || {}).forEach(function (k) {
      if (COMP_EDITABLE.indexOf(k) < 0) throw new Error("field cannot be changed: " + k);
      u[k] = updates[k];
    });
    if (!Object.keys(u).length) throw new Error("nothing to update");
    const c = compClean_(u, true);
    const sh = ss.getSheetByName("Comp_Set");
    if (!sh) throw new Error("competitor not found");
    const data = sh.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) !== String(compId)) continue;
      c.updated_at = getCurrentTimestamp();
      Object.keys(c).forEach(function (k) {
        const col = COMP_SET_HEAD.indexOf(k);
        if (col >= 0) sh.getRange(i + 1, col + 1).setValue(c[k]);
      });
      return { ok: true, data: compRowToObject_(COMP_SET_HEAD, sh.getRange(i + 1, 1, 1, COMP_SET_HEAD.length).getValues()[0]) };
    }
    throw new Error("competitor not found");
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

/** Permanent delete. Needs the id AND the exact name, so a wrong id cannot remove another row. Price history stays. */
function removeCompetitor(ss, compId, name) {
  const sh = ss.getSheetByName("Comp_Set");
  if (!sh) return { ok: false, error: "competitor not found" };
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(compId)) {
      if (String(data[i][2]) !== String(name)) return { ok: false, error: "name does not match" };
      sh.deleteRow(i + 1);
      return { ok: true, comp_id: compId };
    }
  }
  return { ok: false, error: "competitor not found" };
}

function updateRateRule(ss, housrProperty, updates) {
  try {
    const sh = ss.getSheetByName("Rate_Rules");
    if (!sh) throw new Error("rate rule not found");
    const data = sh.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][1]) !== String(housrProperty)) continue;
      Object.keys(updates || {}).forEach(function (k) {
        if (RULE_EDITABLE.indexOf(k) < 0) throw new Error("field cannot be changed: " + k);
        const v = k === "room_type" || k === "notes" ? safeText(compStr_(updates[k], k === "notes" ? 1000 : 60)) : compNum_(updates[k]);
        sh.getRange(i + 1, RATE_RULES_HEAD.indexOf(k) + 1).setValue(v);
      });
      sh.getRange(i + 1, RATE_RULES_HEAD.indexOf("updated_at") + 1).setValue(getCurrentTimestamp());
      return { ok: true };
    }
    throw new Error("rate rule not found");
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

/**
 * Bulk import (one-off, from the tracker workbook). Upserts competitors by comp_id and rules by
 * housr_property. Existing OTA links and on/off switches are kept unless the import supplies them.
 */
function importCompSets(ss, d) {
  const comps = Array.isArray(d.competitors) ? d.competitors : [];
  const rules = Array.isArray(d.rules) ? d.rules : [];
  if (comps.length > 500 || rules.length > 200) return { ok: false, error: "too many rows" };
  const errors = [];
  let added = 0, updated = 0, rulesSaved = 0;
  const sh = ensureSheet(ss, "Comp_Set", COMP_SET_HEAD);
  const now = getCurrentTimestamp();
  comps.forEach(function (raw, n) {
    try {
      const c = compClean_(raw, false);
      const id = compStr_(raw.comp_id, 100) || (c.comp_set_id + "-" + compSlug_(c.competitor));
      if (!COMP_ID_RX.test(id)) throw new Error("invalid comp_id");
      const data = sh.getDataRange().getValues();
      let row = -1;
      for (let i = 1; i < data.length; i++) if (String(data[i][0]) === id) { row = i; break; }
      if (row < 0) {
        c.comp_id = id; c.created_at = now; c.updated_at = now;
        sh.appendRow(COMP_SET_HEAD.map(function (h) { return c[h] === undefined ? "" : c[h]; }));
        added++;
      } else {
        const old = compRowToObject_(COMP_SET_HEAD, data[row]);
        ["makemytrip_url", "goibibo_url", "reference_url", "notes"].forEach(function (k) { if (!c[k]) c[k] = old[k]; });
        if (raw.is_active === undefined) c.is_active = compBool_(old.is_active);
        c.comp_id = id; c.created_at = old.created_at || now; c.updated_at = now;
        sh.getRange(row + 1, 1, 1, COMP_SET_HEAD.length).setValues([COMP_SET_HEAD.map(function (h) { return c[h] === undefined ? "" : c[h]; })]);
        updated++;
      }
    } catch (err) {
      errors.push("competitor " + (n + 1) + ": " + String(err.message || err));
    }
  });
  const rsh = ensureSheet(ss, "Rate_Rules", RATE_RULES_HEAD);
  rules.forEach(function (raw, n) {
    try {
      const prop = compStr_(raw.housr_property, 150);
      const set = compStr_(raw.comp_set_id, 20).toUpperCase();
      if (!prop) throw new Error("housr_property is required");
      if (!COMP_SET_ID_RX.test(set)) throw new Error("comp_set_id must look like GGN-5");
      const row = sanitizeInput([set, prop, compStr_(raw.room_type, 60), compNum_(raw.ytd_arr), compNum_(raw.current_bar),
        compNum_(raw.floor), compNum_(raw.ceiling), compNum_(raw.target_index), compNum_(raw.max_change_slot),
        compNum_(raw.max_change_day), compStr_(raw.notes, 1000), now]);
      const data = rsh.getDataRange().getValues();
      let at = -1;
      for (let i = 1; i < data.length; i++) if (String(data[i][1]) === prop) { at = i; break; }
      if (at < 0) rsh.appendRow(row); else rsh.getRange(at + 1, 1, 1, row.length).setValues([row]);
      rulesSaved++;
    } catch (err) {
      errors.push("rule " + (n + 1) + ": " + String(err.message || err));
    }
  });
  return { ok: errors.length === 0, added: added, updated: updated, rules: rulesSaved, errors: errors.slice(0, 20) };
}

/** One competitor price capture from the extension (append-only). */
function saveCompPrice(ss, d) {
  if (!d.comp_id || !d.checkin || !d.site) return { ok: false, error: "comp_id, checkin and site required" };
  if (d.site !== "makemytrip" && d.site !== "goibibo") return { ok: false, error: "site must be makemytrip or goibibo" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.checkin))) return { ok: false, error: "checkin must be YYYY-MM-DD" };
  if (captureSeen_(d.capture_id)) return { ok: true, action: "duplicate" };
  const sh = ensureSheet(ss, "Comp_Raw", COMP_RAW_HEAD);
  const now = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
  const s = function (v, max) { return compStr_(v, max || 150); };
  sh.appendRow([now, s(d.run_id, 40), s(d.checkin, 10), s(d.checkout, 10), s(d.comp_id, 100), s(d.comp_set_id, 20),
    s(d.competitor), s(d.city, 100), d.site, compNum_(d.listed), compNum_(d.property_discount), compNum_(d.after_discount),
    s(d.coupon_name, 60), compNum_(d.coupon_amount), compNum_(d.taxes), compNum_(d.final),
    d.sold_out === "YES" ? "YES" : "NO", compNum_(d.rating), compNum_(d.scale), compNum_(d.ratings_count),
    compNum_(d.reviews_count), s(d.logged_in, 20)]);
  markCaptureSeen_(d.capture_id);
  return { ok: true, action: d.sold_out === "YES" ? "sold_out" : "saved" };
}

/**
 * Duplicate-save guard. The extension tags every save with capture_id = run|item|night.
 * If a save reached the sheet but the reply was lost, the extension retries it; the retry
 * is answered "duplicate" instead of writing a second row. Remembered for 6 hours (the
 * script cache maximum), which covers every retry of a run. No capture_id: always saved.
 */
function captureKey_(id) {
  const s = String(id == null ? "" : id).trim();
  return s ? "cap:" + s.slice(0, 200) : "";
}
function captureSeen_(id) {
  const key = captureKey_(id);
  if (!key || typeof CacheService === "undefined") return false;
  try { return CacheService.getScriptCache().get(key) === "1"; } catch (e) { return false; }
}
function markCaptureSeen_(id) {
  const key = captureKey_(id);
  if (!key || typeof CacheService === "undefined") return;
  try { CacheService.getScriptCache().put(key, "1", 21600); } catch (e) { /* a cache failure must never lose a save */ }
}

/**
 * Our rooms per property per night from the short-stay bookings sheet (a separate, private
 * spreadsheet whose id lives in the script property SS_BOOKINGS_SHEET_ID, never in code):
 *   available: the "Daily Availability SS Rooms" tab as shown (rooms still empty per night)
 *   sold:      the "Daily Booked" tab reduced to property, city and the Nights (rooms sold)
 *              column of each date. Revenue columns are dropped here, so they never leave Google.
 *   price:     the "Daily ARR" tab (average price per sold room per night), property rows only.
 * City summary rows (an average price where the city should be) are dropped from both.
 */
const ROOM_AVAILABILITY_TAB = "Daily Availability SS Rooms";
const ROOM_AVAILABILITY_GID = 624527905;
const ROOMS_SOLD_TAB = "Daily Booked";
const ROOMS_SOLD_GID = 0;
const ROOMS_PRICE_TAB = "Daily ARR";
const ROOMS_PRICE_GID = 1923776390;
function roomTab_(book, name, gid) {
  return book.getSheetByName(name) || book.getSheets().filter(function (s) { return s.getSheetId() === gid; })[0] || null;
}
/**
 * A per-date tab → [["Property","City", date, …], [name, city, value, …]] for property rows only.
 * Each date heads its own column (in Daily Booked the Nights column; Revenue, the column after
 * it, is never taken). The "Nights / Revenue" labels under the dates are not trusted: on
 * 11 Dec 2026 a stray extra "Nights" label shifted every label after 19 Dec by one column.
 */
function roomDateRows_(values, isDate) {
  let h = -1;
  for (let r = 0; r < Math.min(values.length, 6) && h < 0; r++) if (values[r].some(isDate)) h = r;
  if (h < 0) return [];
  const cols = [];
  values[h].forEach(function (cell, i) { if (isDate(String(cell).trim())) cols.push({ label: String(cell).trim(), col: i }); });
  const out = [["Property", "City"].concat(cols.map(function (c) { return c.label; }))];
  values.slice(h + 1).forEach(function (row) {
    const name = String(row[0] || "").trim(), city = String(row[1] || "").trim();
    if (!name || !city || /^[\d.,\s₹-]+$/.test(city)) return;   // blank, or a city summary row (ARR in the city cell)
    out.push([name, city].concat(cols.map(function (c) { return String(row[c.col] == null ? "" : row[c.col]); })));
  });
  return out;
}
const SOLD_DATE_RX = /^\d{1,2}\.\s*[A-Za-z]{3}/;      // "11.Dec"
const PRICE_DATE_RX = /^\d{1,2}\/\d{1,2}\/\d{4}$/;   // "11/12/2026" (day/month/year)
function getRoomAvailability() {
  const id = PropertiesService.getScriptProperties().getProperty("SS_BOOKINGS_SHEET_ID");
  if (!id) return { ok: false, error: "Room availability is not set up (SS_BOOKINGS_SHEET_ID)" };
  const book = SpreadsheetApp.openById(id);
  const avail = roomTab_(book, ROOM_AVAILABILITY_TAB, ROOM_AVAILABILITY_GID);
  if (!avail) return { ok: false, error: "Room availability tab not found" };
  const booked = roomTab_(book, ROOMS_SOLD_TAB, ROOMS_SOLD_GID);
  const price = roomTab_(book, ROOMS_PRICE_TAB, ROOMS_PRICE_GID);
  const test = function (rx) { return function (h) { return rx.test(String(h).trim()); }; };
  return { ok: true, data: {
    available: avail.getDataRange().getDisplayValues(),
    sold: booked ? roomDateRows_(booked.getDataRange().getDisplayValues(), test(SOLD_DATE_RX)) : [],
    price: price ? roomDateRows_(price.getDataRange().getDisplayValues(), test(PRICE_DATE_RX)) : []
  } };
}

/** Competitor captures, newest kept when the limit is hit, returned oldest first (like getPricingRecords). */
function getCompPricing(ss, params) {
  const sh = ss.getSheetByName("Comp_Raw");
  if (!sh || sh.getLastRow() <= 1) return { ok: true, data: [], total: 0 };
  const lastRow = sh.getLastRow();
  const width = COMP_RAW_HEAD.length;
  const f = {
    set: params.comp_set_id || null,
    site: params.site || null,
    from: params.from_date || null,
    to: params.to_date || null,
    limit: Math.min(Math.max(parseInt(params.limit) || 2000, 1), PRICING_MAX_LIMIT)
  };
  const matches = function (r) {
    if (f.set && r[5] !== f.set) return false;
    if (f.site && r[8] !== f.site) return false;
    if (f.from && r[2] < f.from) return false;
    if (f.to && r[2] > f.to) return false;
    return true;
  };
  const num = function (v) { const n = parseFloat(v); return isNaN(n) ? null : n; };
  const out = [];
  for (let end = lastRow; end >= 2 && out.length < f.limit; end -= PRICING_READ_CHUNK) {
    const start = Math.max(2, end - PRICING_READ_CHUNK + 1);
    const chunk = sh.getRange(start, 1, end - start + 1, width).getDisplayValues();
    for (let i = chunk.length - 1; i >= 0 && out.length < f.limit; i--) {
      const r = chunk[i];
      while (r.length < width) r.push("");
      if (!matches(r)) continue;
      out.push({
        captured_at: r[0], run_id: r[1], checkin: r[2], checkout: r[3], comp_id: r[4], comp_set_id: r[5],
        competitor: r[6], city: r[7], site: r[8], listed: num(r[9]), property_discount: num(r[10]),
        after_discount: num(r[11]), coupon_name: r[12], coupon_amount: num(r[13]), taxes: num(r[14]),
        final: num(r[15]), sold_out: r[16], rating: num(r[17]), scale: num(r[18]), ratings_count: num(r[19]),
        reviews_count: num(r[20]), logged_in: r[21]
      });
    }
  }
  out.reverse();
  return { ok: true, data: out, total: out.length };
}

// ============================================================================
// EXISTING FUNCTIONS: PRESERVED EXACTLY (From original Code.gs)
// ============================================================================

/**
 * Append pricing record to Raw sheet
 * PRESERVED from original implementation
 * 
 * @param {Spreadsheet} ss - SpreadsheetApp.getActive()
 * @param {Object} d - Data object from extension
 */
function appendRaw(ss, d) {
  let sh = ss.getSheetByName("Raw");
  if (!sh) { 
    sh = ss.insertSheet("Raw"); 
    sh.appendRow(RAW_HEAD); 
    sh.setFrozenRows(1); 
  }
  const now = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm:ss");
  const v = (x) => (x === null || x === undefined ? "" : x);
  sh.appendRow([now, d.checkin, d.checkout, d.property, d.city, d.site, d.plan, v(d.listed), 
    v(d.property_discount), v(d.after_discount), d.coupon_name, v(d.coupon_amount), v(d.taxes), 
    v(d.final), v(d.computed_total), d.mismatch, d.sold_out || "NO", d.logged_in]);
}

/**
 * Update or insert row in Summary sheet
 * PRESERVED from original implementation
 * 
 * @param {Spreadsheet} ss - SpreadsheetApp.getActive()
 * @param {Object} d - Data object from extension
 * @returns {string} - "added" or "updated"
 */
function upsertSummary(ss, d) {
  const SITES = [["housr", "Housr"], ["makemytrip", "MMT"], ["goibibo", "Goibibo"]];
  let sh = ss.getSheetByName("Summary");
  
  if (!sh) {
    sh = ss.insertSheet("Summary");
    
    // Build headers properly
    let headers = ["Date", "Property", "City"];
    let subHeaders = ["", "", ""];
    
    // Add columns for each site
    SITES.forEach(([k, label]) => {
      headers.push(label, "", "", "", "", "");
      subHeaders.push("Listed", "After disc", "Coupon", "Tax", "Final", "Status");
    });
    
    headers.push("Updated");
    subHeaders.push("");
    
    // Write headers in row 1 and 2
    sh.appendRow(headers);
    sh.appendRow(subHeaders);
    sh.getRange(1, 1, 2, headers.length).setFontWeight("bold");
    sh.setFrozenRows(2);
    sh.setFrozenColumns(3);
  }
  
  const last = Math.max(sh.getLastRow(), 2);
  let row = -1;
  
  // Find existing row
  if (last > 2) {
    const keys = sh.getRange(3, 1, last - 2, 2).getDisplayValues();
    for (let i = 0; i < keys.length; i++) {
      if (keys[i][0] === d.checkin && keys[i][1] === d.property) {
        row = i + 3;
        break;
      }
    }
  }
  
  const action = row < 0 ? "added" : "updated";
  if (row < 0) row = last + 1;
  
  // Write date, property, city in first 3 columns
  sh.getRange(row, 1).setValue(d.checkin);
  sh.getRange(row, 2).setValue(d.property);
  sh.getRange(row, 3).setValue(d.city);
  
  // Find which site this is
  const si = SITES.findIndex((s) => s[0] === d.site);
  if (si < 0) throw new Error("unknown site");
  
  // Calculate column position for this site (each site gets 6 columns)
  const startCol = 4 + si * 6;
  
  const v = (x) => (x === null || x === undefined ? "" : x);
  const status = d.sold_out === "YES" ? "🔴 SOLD OUT" : "✅ Available";
  
  // Write: Listed, After disc, Coupon, Tax, Final, Status
  sh.getRange(row, startCol).setValue(v(d.listed));
  sh.getRange(row, startCol + 1).setValue(v(d.after_discount));
  sh.getRange(row, startCol + 2).setValue(v(d.coupon_amount));
  sh.getRange(row, startCol + 3).setValue(v(d.taxes));
  sh.getRange(row, startCol + 4).setValue(v(d.final));
  sh.getRange(row, startCol + 5).setValue(status);
  
  // Write updated time in last column
  const updatedCol = 4 + SITES.length * 6;
  sh.getRange(row, updatedCol).setValue(Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm"));
  
  return action;
}

// ============================================================================
// END OF PHASE 2C IMPLEMENTATION
// ============================================================================
