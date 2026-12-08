// Serverless (Vercel) entry point: configuration validation, one-time database
// initialization per instance, concurrency, retry after failure, safe 503s, and
// that the existing security controls still apply. Runs without MongoDB: the
// connection and index steps are replaced by counters.

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');

process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');

const { createServerlessHandler, createInitializer, ensureModelIndexes, SERVERLESS_MAX_POOL_SIZE, UNAVAILABLE_MESSAGE } = require('../src/serverless');
const { connectDatabase } = require('../src/config/database');

const ORIGIN = 'http://localhost:5173';
const SECRET_URI = 'mongodb+srv://prod-user:SuperSecretPassw0rd@cluster.example.net/db';
const validConfig = () => ({ port: 5001, mongodbUri: SECRET_URI, mongodbDbName: 'job_application_platform_prod' });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A fake database: counts calls; each step can be made to fail or to wait. */
function fakeDatabase() {
  const db = { connects: 0, indexBuilds: 0, connected: false, connectImpl: null, indexImpl: null };
  db.connect = async () => {
    db.connects += 1;
    if (db.connectImpl) await db.connectImpl();
    db.connected = true;
  };
  db.isConnected = () => db.connected;
  db.ensureIndexes = async () => {
    db.indexBuilds += 1;
    if (db.indexImpl) await db.indexImpl();
  };
  return db;
}

const servers = [];
async function serve(handler) {
  const server = handler.listen(0, '127.0.0.1');
  await once(server, 'listening');
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

async function get(baseUrl, urlPath, headers = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, { headers });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: text ? JSON.parse(text) : null };
}

/** Captures console.error output while fn runs. */
async function captureErrors(fn) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.join(' '));
  try {
    await fn();
  } finally {
    console.error = original;
  }
  return lines.join('\n');
}

const handlerWith = (db, overrides = {}) =>
  createServerlessHandler({
    loadConfig: validConfig,
    connect: db.connect,
    isConnected: db.isConnected,
    ensureIndexes: db.ensureIndexes,
    appOptions: { httpLogging: false },
    ...overrides,
  });

describe('serverless initialization', () => {
  test('the first API request connects and builds indexes, then is handled', async () => {
    const db = fakeDatabase();
    const baseUrl = await serve(handlerWith(db));
    assert.equal(db.connects, 0, 'nothing happens before the first request');

    const res = await get(baseUrl, '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(db.connects, 1);
    assert.equal(db.indexBuilds, 1);
  });

  test('later requests reuse the connection; indexes are not rebuilt', async () => {
    const db = fakeDatabase();
    const baseUrl = await serve(handlerWith(db));
    for (let i = 0; i < 5; i += 1) assert.equal((await get(baseUrl, '/api/health')).status, 200);
    assert.equal(db.connects, 1);
    assert.equal(db.indexBuilds, 1);
  });

  test('concurrent cold-start requests share one connection attempt', async () => {
    const db = fakeDatabase();
    const gate = deferred();
    db.connectImpl = () => gate.promise;
    const baseUrl = await serve(handlerWith(db));

    const pending = Array.from({ length: 8 }, () => get(baseUrl, '/api/health'));
    // Let every request reach the initialization step while it is still pending.
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(db.connects, 1);
    gate.resolve();

    const results = await Promise.all(pending);
    assert.deepEqual(results.map((r) => r.status), Array(8).fill(200));
    assert.equal(db.connects, 1);
    assert.equal(db.indexBuilds, 1);
  });

  test('a failed connection returns a safe 503, and the next request retries', async () => {
    const db = fakeDatabase();
    db.connectImpl = async () => {
      throw new Error('Failed to connect to MongoDB.', { cause: new Error(`querySrv ENOTFOUND for ${SECRET_URI}`) });
    };
    const baseUrl = await serve(handlerWith(db));

    let res;
    const logged = await captureErrors(async () => {
      res = await get(baseUrl, '/api/applications', { Origin: ORIGIN });
    });
    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { status: 'error', message: UNAVAILABLE_MESSAGE });
    assert.equal(res.headers.get('retry-after'), '5');
    assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN, 'the browser can read the 503');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', 'Helmet still applies');
    assert.doesNotMatch(res.text, /mongo|ENOTFOUND|SuperSecret|cluster/i, 'no internal details in the response');
    assert.match(logged, /Initialization failed: Error: Failed to connect to MongoDB\./);
    assert.match(logged, /ENOTFOUND/, 'the cause is logged');
    assert.doesNotMatch(logged, /SuperSecretPassw0rd|prod-user/, 'credentials are redacted from the log');

    db.connectImpl = null; // the database is reachable again
    const retry = await get(baseUrl, '/api/health');
    assert.equal(retry.status, 200);
    assert.equal(db.connects, 2);
    assert.equal(db.indexBuilds, 1);
  });

  test('concurrent requests during a failed attempt all get 503 from that one attempt', async () => {
    const db = fakeDatabase();
    const gate = deferred();
    db.connectImpl = () => gate.promise;
    const baseUrl = await serve(handlerWith(db));

    await captureErrors(async () => {
      const pending = Array.from({ length: 5 }, () => get(baseUrl, '/api/health'));
      await new Promise((resolve) => setTimeout(resolve, 100));
      gate.reject(new Error('timed out'));
      const results = await Promise.all(pending);
      assert.deepEqual(results.map((r) => r.status), Array(5).fill(503));
    });
    assert.equal(db.connects, 1);
  });

  test('if only the index step failed, the retry builds indexes without reconnecting', async () => {
    const db = fakeDatabase();
    db.indexImpl = async () => {
      throw new Error('index build interrupted');
    };
    const baseUrl = await serve(handlerWith(db));

    await captureErrors(async () => assert.equal((await get(baseUrl, '/api/health')).status, 503));
    db.indexImpl = null;
    assert.equal((await get(baseUrl, '/api/health')).status, 200);
    assert.equal(db.connects, 1, 'the open connection is reused');
    assert.equal(db.indexBuilds, 2);
  });

  test('CORS preflights and non-API paths do not wait for the database', async () => {
    const db = fakeDatabase();
    db.connectImpl = () => new Promise(() => {}); // never connects
    const baseUrl = await serve(handlerWith(db));

    const preflight = await fetch(`${baseUrl}/api/applications`, {
      method: 'OPTIONS',
      headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,authorization' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);

    assert.equal((await get(baseUrl, '/not-an-api-path')).status, 404);
    assert.equal(db.connects, 0);
  });

  test('CORS still rejects origins that are not configured', async () => {
    const db = fakeDatabase();
    const baseUrl = await serve(handlerWith(db));
    const res = await get(baseUrl, '/api/health', { Origin: 'https://attacker.example' });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  });
});

describe('serverless configuration validation', () => {
  test('invalid configuration: every request gets a safe 503 and the database is never contacted', async () => {
    const db = fakeDatabase();
    let handler;
    const logged = await captureErrors(() => {
      handler = handlerWith(db, {
        loadConfig: () => {
          throw new Error(`MONGODB_URI is invalid: ${SECRET_URI}`);
        },
      });
    });
    const baseUrl = await serve(handler);

    for (const urlPath of ['/api/health', '/api/auth/login', '/anything']) {
      const res = await get(baseUrl, urlPath);
      assert.equal(res.status, 503, urlPath);
      assert.deepEqual(res.body, { status: 'error', message: UNAVAILABLE_MESSAGE });
      assert.equal(res.headers.get('x-powered-by'), null);
    }
    assert.equal(db.connects, 0);
    assert.match(logged, /Invalid configuration: Error: MONGODB_URI is invalid/);
    assert.doesNotMatch(logged, /SuperSecretPassw0rd/, 'credentials are redacted from the log');
  });

  test('uses the real validation rules: a too-short JWT_SECRET is rejected', async () => {
    const saved = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'too-short';
    let handler;
    try {
      const logged = await captureErrors(() => {
        handler = createServerlessHandler({ connect: async () => assert.fail('must not connect'), appOptions: { httpLogging: false } });
      });
      assert.match(logged, /Invalid configuration: .*JWT_SECRET/);
    } finally {
      process.env.JWT_SECRET = saved;
    }
    const baseUrl = await serve(handler);
    assert.equal((await get(baseUrl, '/api/health')).status, 503);
  });

  test('uses the real validation rules: production without FRONTEND_ORIGIN is rejected', async () => {
    const saved = { NODE_ENV: process.env.NODE_ENV, FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN };
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_ORIGIN = '';
    try {
      const logged = await captureErrors(() => {
        createServerlessHandler({ connect: async () => assert.fail('must not connect'), appOptions: { httpLogging: false } });
      });
      assert.match(logged, /Invalid configuration: .*FRONTEND_ORIGIN must be set in production/);
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});

describe('authentication and authorization through the serverless handler', () => {
  const tamper = (token) => `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`;

  test('protected endpoints still require a valid token', async () => {
    const db = fakeDatabase();
    const baseUrl = await serve(handlerWith(db));
    const jwt = require('jsonwebtoken');
    const valid = jwt.sign({ sub: new mongoose.Types.ObjectId().toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const expired = jwt.sign({ sub: new mongoose.Types.ObjectId().toString(), exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET);
    const wrongKey = jwt.sign({ sub: new mongoose.Types.ObjectId().toString() }, crypto.randomBytes(48).toString('hex'));

    for (const urlPath of ['/api/auth/me', '/api/applications', '/api/applications/stats', '/api/applications/priorities', '/api/applications/actions', '/api/applications/calendar?start=2026-11-29&end=2027-01-09', `/api/applications/${new mongoose.Types.ObjectId()}`]) {
      for (const authorization of [undefined, 'Bearer not-a-token', `Bearer ${expired}`, `Bearer ${wrongKey}`, `Bearer ${tamper(valid)}`]) {
        const res = await get(baseUrl, urlPath, authorization ? { Authorization: authorization } : {});
        assert.equal(res.status, 401, `${urlPath} with ${authorization ?? 'no token'}`);
      }
    }
  });

  test('login input validation and body limits still apply', async () => {
    const db = fakeDatabase();
    const baseUrl = await serve(handlerWith(db));
    const post = (body) => fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    assert.equal((await post(JSON.stringify({ email: { $gt: '' }, password: 'x' }))).status, 400, 'operator injection rejected');
    assert.equal((await post(JSON.stringify({ email: 'a@b.test', password: 'x'.repeat(200 * 1024) }))).status, 413, 'body limit');
  });
});

describe('serverless helpers', () => {
  test('createInitializer shares one attempt and resets only after a failure', async () => {
    let calls = 0;
    let fail = true;
    const initialize = createInitializer({
      connect: async () => {
        calls += 1;
        if (fail) throw new Error('down');
      },
      isConnected: () => false,
      ensureIndexes: async () => {},
    });
    const first = initialize();
    assert.equal(initialize(), first, 'same promise while in flight');
    await assert.rejects(first, /down/);
    fail = false;
    await initialize();
    await initialize();
    assert.equal(calls, 2);
  });

  test('ensureModelIndexes waits for Model.init() and rebuilds indexes only if that failed', async () => {
    const model = (initFails) => {
      const m = { createIndexesCalls: 0 };
      m.init = () => (initFails ? Promise.reject(new Error('interrupted')) : Promise.resolve());
      m.createIndexes = async () => {
        m.createIndexesCalls += 1;
      };
      return m;
    };
    const ok = model(false);
    const failed = model(true);
    await ensureModelIndexes([ok, failed]);
    assert.equal(ok.createIndexesCalls, 0);
    assert.equal(failed.createIndexesCalls, 1);
  });

  test('connectDatabase caps the pool only when asked (serverless: 10, server: driver default)', async (t) => {
    assert.equal(SERVERLESS_MAX_POOL_SIZE, 10);
    const calls = [];
    t.mock.method(mongoose, 'connect', async (uri, options) => {
      calls.push(options);
    });
    const silence = t.mock.method(console, 'log', () => {});
    await connectDatabase('mongodb://127.0.0.1:1/x', 'db_test', { maxPoolSize: SERVERLESS_MAX_POOL_SIZE });
    await connectDatabase('mongodb://127.0.0.1:1/x', 'db_test');
    silence.mock.restore();
    assert.equal(calls[0].maxPoolSize, 10);
    assert.equal('maxPoolSize' in calls[1], false);
  });

  test('backend/index.js is the module Vercel detects and exports the serverless handler', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    // Same pattern as Vercel's Express detector (@vercel/express).
    assert.match(source, /(?:from|require|import)\s*(?:\(\s*)?["']express["']\s*(?:\))?/);
    assert.match(source, /createServerlessHandler\(\)/);
    assert.doesNotMatch(source, /process\.exit|process\.on\(|\.listen\(/);
    // No root-level file that Vercel would pick before index.js.
    for (const earlier of ['app.js', 'app.cjs', 'app.mjs', 'app.ts', 'app.cts', 'app.mts']) {
      assert.equal(fs.existsSync(path.join(__dirname, '..', earlier)), false, earlier);
    }
  });

  test('src/serverless.js installs no process lifecycle handlers', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'serverless.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(source, /process\.exit|process\.on\(|\.listen\(/);
  });
});
