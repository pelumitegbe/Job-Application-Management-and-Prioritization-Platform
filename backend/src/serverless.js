// Serverless (Vercel) adapter for the API. Used only by backend/index.js; the
// long-running server (src/server.js: npm start / npm run dev) does not use it.
//
// Lifecycle, per function instance (an instance serves many requests, often
// concurrently, and is reused until the platform recycles it):
//   1. Module load: the environment is validated (same rules as server.js).
//      Invalid configuration -> every request gets a 503; the reason is logged.
//   2. First /api request: connect to MongoDB (pool capped at
//      SERVERLESS_MAX_POOL_SIZE) and make sure the indexes exist. Concurrent
//      requests share the same in-flight promise, so there is one attempt.
//   3. Later requests reuse the connection; nothing is repeated.
//   4. If step 2 fails, the waiting requests get a 503 and the next request
//      tries again.
// No process.exit and no signal handlers: the platform owns the process.

const express = require('express');
const mongoose = require('mongoose');
const { redact } = require('./utils/logSafety');

// Each instance keeps its own pool, and the platform may run several instances.
// Atlas M0 allows a few hundred connections, so keep each pool small.
const SERVERLESS_MAX_POOL_SIZE = 10;

const UNAVAILABLE_MESSAGE = 'The service is temporarily unavailable. Please try again shortly.';

/** Error name + message, plus its cause's, redacted; never the whole object. */
function describe(err) {
  if (!(err instanceof Error)) return `Non-Error value (type: ${err === null ? 'null' : typeof err})`;
  const cause = err.cause instanceof Error ? ` Caused by: ${err.cause.name}: ${err.cause.message}` : '';
  return redact(`${err.name}: ${err.message}${cause}`);
}

function sendUnavailable(res) {
  res.set('Retry-After', '5').status(503).json({ status: 'error', message: UNAVAILABLE_MESSAGE });
}

/**
 * Returns initialize(): runs connect() (skipped if already connected) and then
 * ensureIndexes() once. Callers during an attempt share its promise; after a
 * failure the next call starts a new attempt.
 */
function createInitializer({ connect, isConnected, ensureIndexes }) {
  let ready = null;
  return function initialize() {
    if (!ready) {
      const attempt = (async () => {
        if (!isConnected()) await connect();
        await ensureIndexes();
      })();
      ready = attempt;
      attempt.catch(() => {
        if (ready === attempt) ready = null;
      });
    }
    return ready;
  };
}

/** Middleware: waits for initialize(); answers 503 if it fails. */
function requireInitialized(initialize) {
  return async function waitForDatabase(req, res, next) {
    try {
      await initialize();
    } catch (err) {
      console.error(`[serverless] Initialization failed: ${describe(err)}`);
      return sendUnavailable(res);
    }
    return next();
  };
}

/**
 * Makes sure each model's indexes exist. Model.init() is the build Mongoose
 * starts by itself once connected; it is cached, including a failure, so if it
 * failed, build the indexes again explicitly (createIndexes is idempotent).
 */
function ensureModelIndexes(models) {
  return Promise.all(models.map((model) => model.init().catch(() => model.createIndexes())));
}

/**
 * Builds the request handler exported to Vercel. All parameters are for tests;
 * the defaults are the real configuration, database and models.
 */
function createServerlessHandler({
  loadConfig = () => require('./config/env').loadConfig(),
  connect,
  isConnected = () => mongoose.connection.readyState === mongoose.ConnectionStates.connected,
  ensureIndexes,
  appOptions = {},
} = {}) {
  let config;
  try {
    // Before anything reads the environment (app.js reads CORS and proxy settings).
    config = loadConfig();
  } catch (err) {
    console.error(`[serverless] Invalid configuration: ${describe(err)}`);
    const unavailable = express();
    unavailable.disable('x-powered-by');
    unavailable.use((req, res) => sendUnavailable(res));
    return unavailable;
  }

  const { createApp } = require('./app');
  const initialize = createInitializer({
    connect:
      connect ??
      (() => {
        const { connectDatabase } = require('./config/database');
        return connectDatabase(config.mongodbUri, config.mongodbDbName, { maxPoolSize: SERVERLESS_MAX_POOL_SIZE });
      }),
    isConnected,
    ensureIndexes: ensureIndexes ?? (() => ensureModelIndexes([require('./models/User'), require('./models/JobApplication')])),
  });

  return createApp({ ...appOptions, beforeApiRoutes: requireInitialized(initialize) });
}

module.exports = {
  createServerlessHandler,
  createInitializer,
  ensureModelIndexes,
  SERVERLESS_MAX_POOL_SIZE,
  UNAVAILABLE_MESSAGE,
};
