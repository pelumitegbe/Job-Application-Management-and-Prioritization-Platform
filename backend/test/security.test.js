// Security controls added in Milestone 7A.2: security headers, the CORS
// allow-list, trusted proxies, request size limits and auth rate limiting.
// Runs without MongoDB (User queries are mocked).

const { test, describe, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');

const User = require('../src/models/User');
const { createApp } = require('../src/app');
const { parseAllowedOrigins, parseTrustProxy } = require('../src/config/security');
const { TOO_MANY } = require('../src/middleware/rateLimiters');

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

async function close(server) {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

async function post(baseUrl, path, body) {
  const res = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

describe('security headers', () => {
  let server;
  let baseUrl;
  before(async () => ({ server, baseUrl } = await listen(createApp())));
  after(() => close(server));

  test('responses carry Helmet headers and no X-Powered-By', async () => {
    for (const path of ['/api/health', '/api/missing']) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', path);
      assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN', path);
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer', path);
      assert.match(res.headers.get('strict-transport-security'), /max-age=\d+/, path);
      assert.match(res.headers.get('content-security-policy'), /object-src 'none'/, path);
      assert.equal(res.headers.get('x-powered-by'), null, path);
    }
  });

  test('JSON bodies over 100 KB are rejected with 413 before reaching a handler', async () => {
    const res = await post(baseUrl, '/api/auth/register', { name: 'x'.repeat(110 * 1024), email: 'a@example.com', password: 'longenough' });
    assert.equal(res.status, 413);
    assert.deepEqual(Object.keys(res.body).sort(), ['message', 'status']);
  });
});

describe('CORS allow-list (FRONTEND_ORIGIN)', () => {
  test('accepts one origin or a comma-separated list of exact origins', () => {
    assert.deepEqual(parseAllowedOrigins({ FRONTEND_ORIGIN: 'https://app.example.com' }), ['https://app.example.com']);
    assert.deepEqual(parseAllowedOrigins({ FRONTEND_ORIGIN: ' https://a.example.com , http://localhost:5173 ' }), ['https://a.example.com', 'http://localhost:5173']);
  });

  test('defaults to the Vite dev server outside production, and is required in production', () => {
    assert.deepEqual(parseAllowedOrigins({}), ['http://localhost:5173']);
    assert.throws(() => parseAllowedOrigins({ NODE_ENV: 'production' }), /FRONTEND_ORIGIN must be set in production/);
    assert.deepEqual(parseAllowedOrigins({ NODE_ENV: 'production', FRONTEND_ORIGIN: 'https://app.example.com' }), ['https://app.example.com']);
  });

  test('rejects wildcards, paths, trailing slashes and non-http schemes', () => {
    for (const value of ['*', 'https://app.example.com/', 'https://app.example.com/path', 'ftp://example.com', 'app.example.com', 'https://a.example.com,*']) {
      assert.throws(() => parseAllowedOrigins({ FRONTEND_ORIGIN: value }), /Invalid FRONTEND_ORIGIN/, value);
    }
  });

  test('every listed origin is allowed and others get no CORS permission', async () => {
    const previous = process.env.FRONTEND_ORIGIN;
    process.env.FRONTEND_ORIGIN = 'https://app.example.com,https://admin.example.com';
    const { server, baseUrl } = await listen(createApp());
    process.env.FRONTEND_ORIGIN = previous;
    try {
      for (const origin of ['https://app.example.com', 'https://admin.example.com']) {
        const res = await fetch(`${baseUrl}/api/health`, { headers: { Origin: origin } });
        assert.equal(res.headers.get('access-control-allow-origin'), origin);
      }
      const other = await fetch(`${baseUrl}/api/health`, { headers: { Origin: 'https://evil.example' } });
      assert.equal(other.headers.get('access-control-allow-origin'), null);
    } finally {
      await close(server);
    }
  });
});

describe('TRUST_PROXY', () => {
  test('is off by default and accepts a hop count', () => {
    assert.equal(parseTrustProxy({}), false);
    assert.equal(parseTrustProxy({ TRUST_PROXY: '0' }), false);
    assert.equal(parseTrustProxy({ TRUST_PROXY: 'false' }), false);
    assert.equal(parseTrustProxy({ TRUST_PROXY: '1' }), 1);
    assert.equal(parseTrustProxy({ TRUST_PROXY: '2' }), 2);
  });

  test('refuses "true" and other values that would let clients pick their own address', () => {
    for (const value of ['true', 'yes', '-1', '1.5', 'loopback', '100']) {
      assert.throws(() => parseTrustProxy({ TRUST_PROXY: value }), /Invalid TRUST_PROXY/, value);
    }
  });

  test('without a trusted proxy, X-Forwarded-For cannot change the rate-limit key', async () => {
    mock.method(User, 'findOne', () => ({ select: async () => null }));
    const limits = { loginPerAccount: { windowMs: 60_000, limit: 2 }, loginPerIp: { windowMs: 60_000, limit: 100 }, register: { windowMs: 60_000, limit: 100 } };
    const { server, baseUrl } = await listen(createApp({ rateLimits: limits }));
    try {
      const statuses = [];
      for (let i = 0; i < 3; i += 1) {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${i}` },
          body: JSON.stringify({ email: 'victim@example.com', password: 'wrong-password' }),
        });
        statuses.push(res.status);
      }
      assert.deepEqual(statuses, [401, 401, 429]);
    } finally {
      mock.restoreAll();
      await close(server);
    }
  });
});

describe('auth rate limiting', () => {
  const PASSWORD = 'Correct-Horse-Battery-1';
  const passwordHash = bcrypt.hashSync(PASSWORD, 4); // low cost: test speed only
  const account = { _id: new mongoose.Types.ObjectId(), name: 'Ada', email: 'ada@example.com', passwordHash, createdAt: new Date() };
  const limits = {
    loginPerAccount: { windowMs: 60_000, limit: 3 },
    loginPerIp: { windowMs: 60_000, limit: 8 },
    register: { windowMs: 60_000, limit: 2 },
  };
  let server;
  let baseUrl;

  before(async () => {
    mock.method(User, 'findOne', (filter) => ({ select: async () => (filter.email === account.email ? account : null) }));
    mock.method(User, 'exists', async () => null);
    mock.method(User, 'create', async (data) => ({ ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date() }));
    ({ server, baseUrl } = await listen(createApp({ rateLimits: limits })));
  });
  after(async () => {
    mock.restoreAll();
    await close(server);
  });

  test('repeated failed logins for one account are blocked with 429, a generic message and Retry-After', async () => {
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await post(baseUrl, '/api/auth/login', { email: 'ada@example.com', password: 'wrong' })).status);
    assert.deepEqual(statuses, [401, 401, 401]);

    const blocked = await post(baseUrl, '/api/auth/login', { email: 'ADA@example.com ', password: PASSWORD });
    assert.equal(blocked.status, 429, 'the same account in a different letter case is the same key, even with the right password');
    assert.deepEqual(blocked.body, { status: 'error', message: TOO_MANY });
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.match(blocked.headers.get('ratelimit-policy'), /q=3/);
  });

  test('another account from the same address is not blocked by that account', async () => {
    const res = await post(baseUrl, '/api/auth/login', { email: 'someone-else@example.com', password: 'wrong' });
    assert.equal(res.status, 401);
  });

  test('all login attempts from one address are capped across accounts (password spraying)', async () => {
    // 5 attempts so far in this suite (including the one blocked per account); the per-address limit is 8.
    const statuses = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await post(baseUrl, '/api/auth/login', { email: `spray-${i}@example.com`, password: 'wrong' })).status);
    assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
  });

  test('registration is limited per address', async () => {
    const attempt = (i) => post(baseUrl, '/api/auth/register', { name: 'New', email: `new-${i}@example.com`, password: 'long-enough-1' });
    assert.deepEqual([(await attempt(1)).status, (await attempt(2)).status, (await attempt(3)).status], [201, 201, 429]);
  });

  test('successful logins do not count toward the per-account limit', async () => {
    const fresh = await listen(createApp({ rateLimits: limits }));
    try {
      const statuses = [];
      for (let i = 0; i < 5; i += 1) statuses.push((await post(fresh.baseUrl, '/api/auth/login', { email: 'ada@example.com', password: PASSWORD })).status);
      assert.deepEqual(statuses, [200, 200, 200, 200, 200]);
    } finally {
      await close(fresh.server);
    }
  });
});
