/**
 * Housr Pricing Dashboard API
 *
 * Express app that sits between the dashboard and Google Apps Script.
 * - Login: user ID + password (no second step)
 * - Sessions: signed HttpOnly cookie (no database, works on Vercel serverless)
 * - Deny by default: every /api route needs a session except the small allowlist below
 * - The Apps Script token never leaves the server
 */

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { createAppsScriptClient, READ_RETRIES, REQUEST_TIMEOUT_MS } from './lib/appsScript.js';
import { createReadCache } from './lib/readCache.js';
import { createToken, readToken } from './lib/tokens.js';
import {
  constantTimeCompare,
  normalizeLoginId,
  verifyPassword,
  isValidPasswordHash
} from './lib/password.js';
import {
  validatePricingQuery,
  validateTrendsQuery,
  validateNewProperty,
  validatePropertyUpdate,
  validatePropertyId,
  validateHistoryQuery,
  validateCompPricingQuery,
  validateNewCompetitor,
  validateCompetitorUpdate,
  validateCompId,
  validateCompetitorRemoval,
  validateRateRuleUpdate
} from './lib/validation.js';

export const SESSION_COOKIE = 'housr_session';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'housr-dashboard';

const SESSION_IDLE_SECONDS = 8 * 60 * 60;
const SESSION_ABSOLUTE_SECONDS = 7 * 24 * 60 * 60;
const SESSION_REFRESH_AFTER_SECONDS = 5 * 60;
const MAX_LOGIN_ID_LENGTH = 100;

/**
 * Read and check configuration from environment variables.
 * `problems` lists what is missing or malformed (names only, never values).
 */
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const config = {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    appsScriptUrl: (env.APPS_SCRIPT_URL || '').trim(),
    appsScriptToken: (env.APPS_SCRIPT_TOKEN || '').trim(),
    // AUTH_USER_ID is the sign-in ID (a username, email or phone). AUTH_PHONE is the older name.
    authUserId: normalizeLoginId(env.AUTH_USER_ID || env.AUTH_PHONE || ''),
    authPasswordHash: (env.AUTH_PASSWORD_HASH || '').trim(),
    sessionSecret: (env.AUTH_SESSION_SECRET || '').trim(),
    frontendOrigins: (env.FRONTEND_ORIGINS || (nodeEnv === 'production' ? '' : 'http://localhost:5177'))
      .split(',')
      .map(origin => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    // Vercel's edge sets x-vercel-forwarded-for / x-real-ip itself. Anywhere else those
    // headers come straight from the client and must not be used for rate limiting.
    trustVercelHeaders: env.VERCEL === '1',
    problems: []
  };

  if (!/^https:\/\/script\.google\.com\//.test(config.appsScriptUrl)) config.problems.push('APPS_SCRIPT_URL');
  if (config.appsScriptToken.length < 16) config.problems.push('APPS_SCRIPT_TOKEN');
  if (!config.authUserId || config.authUserId.length > MAX_LOGIN_ID_LENGTH) config.problems.push('AUTH_USER_ID');
  if (!isValidPasswordHash(config.authPasswordHash)) config.problems.push('AUTH_PASSWORD_HASH');
  if (!/^[a-f0-9]{64,}$/i.test(config.sessionSecret)) config.problems.push('AUTH_SESSION_SECRET');

  return config;
}

/**
 * Rate-limit key. Uses req.ip, which honours the app's `trust proxy` setting, so
 * client-supplied X-Forwarded-For entries beyond the trusted hop are ignored.
 * x-vercel-forwarded-for / x-real-ip are only read when running on Vercel.
 */
export function clientIp(req, trustVercelHeaders = false) {
  let raw;
  if (trustVercelHeaders) {
    const forwarded = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'];
    raw = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  }
  return ipKeyGenerator(raw || req.ip || 'unknown');
}

export function createApp(config, {
  fetchImpl = fetch,
  now = () => Date.now(),
  requestLimit = 300,
  authAttemptLimit = 10,
  appsScriptTimeoutMs = REQUEST_TIMEOUT_MS,
  appsScriptReadRetries = READ_RETRIES,
  cacheTtlMs = 60_000,
  cacheStaleMs = 30 * 60_000,
  cacheStaleWaitMs = 2_500
} = {}) {
  const app = express();
  const nowSeconds = () => Math.floor(now() / 1000);
  const configured = config.problems.length === 0;
  const appsScript = createAppsScriptClient({
    url: config.appsScriptUrl,
    token: config.appsScriptToken,
    fetchImpl,
    timeoutMs: appsScriptTimeoutMs,
    readRetries: appsScriptReadRetries
  });
  const readCache = createReadCache({ ttlMs: cacheTtlMs, staleMs: cacheStaleMs, staleWaitMs: cacheStaleWaitMs, now });
  /** Cached Apps Script read. X-Data-Cache tells the browser (and anyone debugging) how it was served. */
  const cachedRead = (action, params = {}, res) => readCache.get(
    action,
    params,
    () => appsScript.read(action, params),
    status => { if (res && !res.headersSent) res.setHeader('X-Data-Cache', status); }
  );
  async function writeAndInvalidate(action, body) {
    try {
      return await appsScript.write(action, body);
    } finally {
      // Also after a failed or timed-out write: it may have been applied upstream.
      readCache.invalidate();
    }
  }
  const keyGenerator = (req) => clientIp(req, config.trustVercelHeaders);

  app.disable('x-powered-by');
  app.set('trust proxy', config.isProduction ? 1 : 'loopback');

  // ---------------------------------------------------------------------------
  // Global middleware
  // ---------------------------------------------------------------------------

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('X-Frame-Options', 'DENY');
    if (config.isProduction) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const started = now();
    res.on('finish', () => {
      if (config.nodeEnv !== 'test') {
        console.log(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${now() - started}ms`);
      }
    });
    next();
  });

  // CORS is only needed when the dashboard calls the API from another origin
  // (for example local development without the Vite proxy). Unknown origins get
  // no CORS headers; the CSRF check below blocks their state-changing requests.
  app.use(cors({
    origin: (origin, callback) => callback(null, Boolean(origin) && config.frontendOrigins.includes(origin)),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD'],
    allowedHeaders: ['Content-Type', 'X-Requested-With'],
    credentials: true,
    maxAge: 3600
  }));

  app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: requestLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator,
    message: { error: 'Too many requests. Please try again later.' }
  }));

  app.use(cookieParser());
  app.use(express.json({ limit: '20kb' }));

  // ---------------------------------------------------------------------------
  // Configuration guard
  // ---------------------------------------------------------------------------

  app.get('/api/health', (req, res) => {
    res.status(configured ? 200 : 503).json({
      ok: configured,
      service: 'housr-pricing-api',
      timestamp: new Date(now()).toISOString()
    });
  });

  app.use('/api', (req, res, next) => {
    if (configured) return next();
    return res.status(503).json({ error: 'Service is not configured yet.' });
  });

  // ---------------------------------------------------------------------------
  // CSRF protection for state-changing requests
  // ---------------------------------------------------------------------------

  app.use('/api', (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();

    if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
      return res.status(403).json({ error: 'Forbidden', message: 'Missing request header.' });
    }

    const origin = req.get('origin');
    const fetchSite = req.get('sec-fetch-site');
    const crossSite = fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none';
    if (origin && crossSite && !config.frontendOrigins.includes(origin)) {
      return res.status(403).json({ error: 'Forbidden', message: 'Origin not allowed.' });
    }
    return next();
  });

  // ---------------------------------------------------------------------------
  // Sessions
  // ---------------------------------------------------------------------------

  // The dashboard is also shown inside the Housr founder dashboard (another site, in an <iframe>, see
  // vercel.json frame-ancestors). A SameSite=Lax cookie is never sent from inside another site's frame, so
  // over https the session cookie is Secure + SameSite=None + Partitioned: the browser keeps a separate copy
  // per embedding site (CHIPS), so the sign-in inside the frame is its own session and no other site can read
  // or reuse it. Cross-site POSTs are still refused by the Origin check above.
  // "Over https" = NODE_ENV production, or the request itself arrived over https (Vercel runs the API over
  // https and sets x-forwarded-proto whatever NODE_ENV says). Plain http (local dev) keeps Lax, since
  // SameSite=None without Secure is dropped by browsers.
  function overHttps(req) {
    if (config.isProduction || req?.secure) return true;
    const proto = (req?.get?.('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
    return proto === 'https';
  }

  function cookieOptions(req, maxAgeSeconds) {
    const https = overHttps(req);
    return {
      httpOnly: true,
      secure: https,
      sameSite: https ? 'none' : 'lax',
      partitioned: https,
      path: '/',
      maxAge: Math.max(0, maxAgeSeconds) * 1000
    };
  }

  function issueSession(res, userId, issuedAt) {
    const seen = nowSeconds();
    const exp = Math.min(issuedAt + SESSION_ABSOLUTE_SECONDS, seen + SESSION_IDLE_SECONDS);
    const token = createToken(config.sessionSecret, 'session', { sub: userId, iat: issuedAt, seen, exp });
    res.cookie(SESSION_COOKIE, token, cookieOptions(res.req, exp - seen));
  }

  function clearSession(res) {
    res.clearCookie(SESSION_COOKIE, { ...cookieOptions(res.req, 0), maxAge: undefined });
  }

  const publicRoutes = new Set([
    'POST /api/auth/login',
    'POST /api/auth/logout'
  ]);

  app.use('/api', (req, res, next) => {
    if (publicRoutes.has(`${req.method} ${req.baseUrl}${req.path}`)) return next();

    const session = readToken(config.sessionSecret, 'session', req.cookies?.[SESSION_COOKIE], nowSeconds());
    if (!session || !constantTimeCompare(session.sub, config.authUserId)) {
      if (req.cookies?.[SESSION_COOKIE]) clearSession(res);
      return res.status(401).json({ error: 'Unauthorized', message: 'Please sign in.' });
    }

    if (nowSeconds() - session.seen > SESSION_REFRESH_AFTER_SECONDS) {
      issueSession(res, session.sub, session.iat);
    }
    req.session = session;
    return next();
  });

  // ---------------------------------------------------------------------------
  // Authentication
  // ---------------------------------------------------------------------------

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: authAttemptLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    keyGenerator,
    message: { error: 'Too many attempts. Please wait 15 minutes and try again.' }
  });

  app.post('/api/auth/login', authLimiter, async (req, res, next) => {
    try {
      const body = req.body ?? {};
      // `phone` is accepted as the older name of the ID field.
      const userId = body.user_id ?? body.phone;
      const { password } = body;
      if (typeof userId !== 'string' || typeof password !== 'string' || !userId.trim() || !password
        || userId.length > MAX_LOGIN_ID_LENGTH || password.length > 256) {
        return res.status(400).json({ error: 'Enter your ID and password.' });
      }

      const normalizedId = normalizeLoginId(userId);
      const passwordValid = await verifyPassword(password, config.authPasswordHash);
      const idValid = constantTimeCompare(normalizedId, config.authUserId);
      if (!passwordValid || !idValid) {
        return res.status(401).json({ error: 'ID or password is incorrect.' });
      }

      issueSession(res, config.authUserId, nowSeconds());
      return res.json({ ok: true, message: 'Signed in' });
    } catch (err) {
      return next(err);
    }
  });

  app.get('/api/auth/me', (req, res) => {
    res.json({ user_id: req.session.sub, created_at: req.session.iat });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSession(res);
    res.json({ ok: true, message: 'Signed out' });
  });

  // ---------------------------------------------------------------------------
  // Data routes (proxy to Google Apps Script)
  // ---------------------------------------------------------------------------

  function withValidation(validate, source) {
    return (req, res, next) => {
      const result = validate(req[source]);
      if (result.error) return res.status(400).json({ error: result.error });
      req.validated = result.value;
      return next();
    };
  }

  const mutationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator,
    message: { error: 'Too many property changes. Please try again later.' }
  });

  app.get('/api/properties', async (req, res, next) => {
    try {
      res.json((await cachedRead('properties', {}, res)) ?? []);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/pricing', withValidation(validatePricingQuery, 'query'), async (req, res, next) => {
    try {
      res.json((await cachedRead('pricing', req.validated, res)) ?? []);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/trends', withValidation(validateTrendsQuery, 'query'), async (req, res, next) => {
    try {
      res.json((await cachedRead('trends', req.validated, res)) ?? {});
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/reviews', async (req, res, next) => {
    try {
      const data = await cachedRead('reviews', {}, res);
      res.json(Array.isArray(data) ? data : []);
    } catch (err) {
      next(err);
    }
  });

  // Review / rating history. Dates compare on the India-time calendar day of the given field.
  const dayOf = (value) => (typeof value === 'string' ? value.slice(0, 10) : '');
  function filterHistory(rows, q, dateField) {
    return (Array.isArray(rows) ? rows : []).filter(r =>
      (!q.property || String(r.property).toLowerCase() === q.property.toLowerCase())
      && (!q.city || String(r.city).toLowerCase() === q.city.toLowerCase())
      && (!q.site || r.site === q.site)
      && (!q.from || dayOf(r[dateField]) >= q.from)
      && (!q.to || dayOf(r[dateField]) <= q.to));
  }

  app.get('/api/reviews/log', withValidation(validateHistoryQuery, 'query'), async (req, res, next) => {
    try {
      res.json(filterHistory(await cachedRead('reviewLog', {}, res), req.validated, 'first_seen'));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/ratings/history', withValidation(validateHistoryQuery, 'query'), async (req, res, next) => {
    try {
      res.json(filterHistory(await cachedRead('ratingHistory', {}, res), req.validated, 'captured_at'));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/properties', mutationLimiter, withValidation(validateNewProperty, 'body'), async (req, res, next) => {
    try {
      const result = await writeAndInvalidate('addProperty', req.validated);
      res.status(201).json({ ok: true, data: result.data });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/properties/:id', mutationLimiter, withValidation(validatePropertyUpdate, 'body'), async (req, res, next) => {
    const id = validatePropertyId(req.params.id);
    if (id.error) return res.status(400).json({ error: id.error });
    try {
      const result = await writeAndInvalidate('updateProperty', { property_id: id.value, updates: req.validated });
      return res.json({ ok: true, data: result.data });
    } catch (err) {
      return next(err);
    }
  });

  app.delete('/api/properties/:id', mutationLimiter, async (req, res, next) => {
    const id = validatePropertyId(req.params.id);
    if (id.error) return res.status(400).json({ error: id.error });
    try {
      const result = await writeAndInvalidate('deleteProperty', { property_id: id.value });
      return res.json({ ok: true, message: result.message, property_id: id.value });
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Comp sets: competitors, rate rules and competitor prices (Comp_Set / Rate_Rules / Comp_Raw)
  // ---------------------------------------------------------------------------

  app.get('/api/comp-sets', async (req, res, next) => {
    try {
      const data = await cachedRead('compSets', {}, res);
      res.json({
        competitors: Array.isArray(data?.competitors) ? data.competitors : [],
        rules: Array.isArray(data?.rules) ? data.rules : []
      });
    } catch (err) {
      next(err);
    }
  });

  // Our rooms per property per night from the bookings sheet: rooms still available, rooms sold
  // (Apps Script drops revenue) and the average price they sold at (Daily ARR). Rows of text
  // cells, as the sheet shows them. Signed-in users only, like every /api route.
  const textRows = (rows) => (Array.isArray(rows) ? rows.filter(Array.isArray).map(r => r.map(c => (c == null ? '' : String(c)))) : []);
  app.get('/api/room-availability', async (req, res, next) => {
    try {
      const data = await cachedRead('roomAvailability', {}, res);
      // Older Apps Script versions sent the availability rows alone.
      res.json(Array.isArray(data)
        ? { available: textRows(data), sold: [], price: [] }
        : { available: textRows(data?.available), sold: textRows(data?.sold), price: textRows(data?.price) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/comp-pricing', withValidation(validateCompPricingQuery, 'query'), async (req, res, next) => {
    try {
      const data = await cachedRead('compPricing', req.validated, res);
      res.json(Array.isArray(data) ? data : []);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/comp-sets/competitors', mutationLimiter, withValidation(validateNewCompetitor, 'body'), async (req, res, next) => {
    try {
      const result = await writeAndInvalidate('addCompetitor', req.validated);
      res.status(201).json({ ok: true, data: result.data });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/comp-sets/competitors/:id', mutationLimiter, withValidation(validateCompetitorUpdate, 'body'), async (req, res, next) => {
    const id = validateCompId(req.params.id);
    if (id.error) return res.status(400).json({ error: id.error });
    try {
      const result = await writeAndInvalidate('updateCompetitor', { comp_id: id.value, updates: req.validated });
      return res.json({ ok: true, data: result.data });
    } catch (err) {
      return next(err);
    }
  });

  // Permanent removal: the body must repeat the competitor's exact name (checked again in Apps Script).
  app.delete('/api/comp-sets/competitors/:id', mutationLimiter, withValidation(validateCompetitorRemoval, 'body'), async (req, res, next) => {
    const id = validateCompId(req.params.id);
    if (id.error) return res.status(400).json({ error: id.error });
    try {
      await writeAndInvalidate('removeCompetitor', { comp_id: id.value, competitor: req.validated.competitor });
      return res.json({ ok: true, comp_id: id.value });
    } catch (err) {
      return next(err);
    }
  });

  app.put('/api/comp-sets/rules', mutationLimiter, withValidation(validateRateRuleUpdate, 'body'), async (req, res, next) => {
    try {
      await writeAndInvalidate('updateRateRule', req.validated);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Errors
  // ---------------------------------------------------------------------------

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Request body is not valid JSON.' });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
    if (err?.name === 'AppsScriptError') {
      console.error(`[apps-script] ${err.message}`);
      return res.status(err.status).json({ error: err.userMessage || 'Could not reach the pricing data source.' });
    }
    const status = err?.status ?? err?.statusCode;
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      // Other client errors: unsupported body charset / encoding (415), aborted request,
      // malformed percent-encoding in a route parameter (400). Generic message only.
      return res.status(status).json({ error: status === 415 ? 'Unsupported request body encoding.' : 'Bad request.' });
    }
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      console.error('[apps-script] request timed out');
      return res.status(504).json({ error: 'The pricing data source took too long to respond.' });
    }
    console.error('[server] unhandled error:', err?.message || err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
