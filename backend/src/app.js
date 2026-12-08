const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const healthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const applicationRoutes = require('./routes/applicationRoutes');
const { createRequestLogger } = require('./middleware/requestLogger');
const { createAuthRateLimiters } = require('./middleware/rateLimiters');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const { parseAllowedOrigins, parseTrustProxy, JSON_BODY_LIMIT, RATE_LIMITS } = require('./config/security');

/**
 * Builds the Express application.
 * Options (mainly for tests):
 *   httpLogging    - true/false to force request logging on or off
 *                    (default: HTTP_LOGGING / environment, see requestLogger.js)
 *   httpLogStream  - where request log lines are written (default: stdout)
 *   rateLimits     - limits for the auth rate limiters (default: config/security.js)
 *   beforeApiRoutes - optional middleware run for every /api request after
 *                    CORS and body parsing, before rate limiting and the route
 *                    handlers. The serverless entry point uses it to hold
 *                    requests until the database is ready (src/serverless.js).
 * Security settings (FRONTEND_ORIGIN, TRUST_PROXY) are read from the environment.
 */
function createApp({ httpLogging, httpLogStream, rateLimits = RATE_LIMITS, beforeApiRoutes } = {}) {
  const app = express();

  // Client IP resolution for rate limiting: only the configured number of proxy hops is trusted.
  app.set('trust proxy', parseTrustProxy());

  // First, so every request is logged exactly once, including CORS
  // preflights, 404s and errors.
  const requestLogger = createRequestLogger({
    ...(httpLogging === undefined ? {} : { enabled: httpLogging }),
    stream: httpLogStream,
  });
  if (requestLogger) app.use(requestLogger);

  // Security headers (nosniff, frame-ancestors 'none', no referrer, HSTS, ...)
  // and no X-Powered-By. The API only serves JSON, so the strict defaults fit.
  app.use(helmet());

  // Only the configured frontend origin(s) may read responses. Tokens travel in
  // the Authorization header, never in cookies, so credentials mode is off.
  app.use(
    cors({
      origin: parseAllowedOrigins(),
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    })
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  if (beforeApiRoutes) app.use('/api', beforeApiRoutes);

  // Brute-force protection on the unauthenticated auth endpoints.
  const limiters = createAuthRateLimiters(rateLimits);
  app.use('/api/auth/login', limiters.loginPerIp, limiters.loginPerAccount);
  app.use('/api/auth/register', limiters.register);

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/applications', applicationRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

// The default application used by server.js and the existing tests.
const app = createApp();

module.exports = app;
module.exports.createApp = createApp;
