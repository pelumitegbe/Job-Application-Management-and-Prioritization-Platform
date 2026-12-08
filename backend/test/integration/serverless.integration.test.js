// The serverless (Vercel) handler against a REAL MongoDB database: the real
// connection code (pool capped at 10), the real index build, and the existing
// authentication and per-user authorization through the handler.
//
// Skipped unless TEST_MONGODB_URI is set. Never reads MONGODB_URI or
// backend/.env. The database name must end in "_test". Only users with emails
// ending in "@integration-test.invalid" from this run are created and deleted.
//
// Run with:  TEST_MONGODB_URI="<connection string>" npm run test:integration

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const crypto = require('node:crypto');
const mongoose = require('mongoose');

const TEST_URI = process.env.TEST_MONGODB_URI;
const TEST_DB_NAME = process.env.TEST_MONGODB_DB_NAME || 'job_application_platform_test';
const EMAIL_DOMAIN = '@integration-test.invalid';

const skip = !TEST_URI && 'TEST_MONGODB_URI is not set';

describe('serverless handler integration (real MongoDB)', { skip }, () => {
  let server;
  let baseUrl;
  const runId = crypto.randomBytes(4).toString('hex');
  const password = 'IntegrationPassword123!';
  const emailA = `sls-a-${runId}${EMAIL_DOMAIN}`;
  const emailB = `sls-b-${runId}${EMAIL_DOMAIN}`;

  async function request(method, path, { body, token } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    assert.ok(!/passwordHash|\$2[aby]\$/.test(text), 'response must not contain a password hash');
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  before(async () => {
    if (!TEST_DB_NAME.endsWith('_test')) {
      throw new Error(`Refusing to run: TEST_MONGODB_DB_NAME "${TEST_DB_NAME}" must end in "_test".`);
    }
    process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
    process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
    assert.equal(mongoose.connection.readyState, mongoose.ConnectionStates.disconnected, 'starts with no connection');

    const { createServerlessHandler } = require('../../src/serverless');
    // Only the configuration source is replaced (no .env); connection and index
    // code are the real ones.
    const handler = createServerlessHandler({
      loadConfig: () => ({ port: 0, mongodbUri: TEST_URI, mongodbDbName: TEST_DB_NAME }),
      appOptions: { httpLogging: false },
    });
    server = handler.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (mongoose.connection.readyState === mongoose.ConnectionStates.connected && mongoose.connection.name === TEST_DB_NAME) {
      const User = require('../../src/models/User');
      const JobApplication = require('../../src/models/JobApplication');
      const users = await User.find({ email: { $in: [emailA, emailB] } }, { _id: 1 }).lean();
      await JobApplication.deleteMany({ user: { $in: users.map((u) => u._id) } });
      await User.deleteMany({ _id: { $in: users.map((u) => u._id) } });
    }
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.disconnect();
  });

  test('concurrent first requests open one connection with a pool of 10, on the test database', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => request('GET', '/api/health')));
    assert.deepEqual(results.map((r) => r.status), Array(6).fill(200));
    assert.equal(mongoose.connection.readyState, mongoose.ConnectionStates.connected);
    assert.equal(mongoose.connection.name, TEST_DB_NAME);
    assert.equal(mongoose.connection.getClient().options.maxPoolSize, 10);
  });

  test('indexes exist after initialization', async () => {
    const User = require('../../src/models/User');
    const JobApplication = require('../../src/models/JobApplication');
    const userIndexes = await User.collection.indexes();
    assert.ok(userIndexes.some((i) => i.key.email === 1 && i.unique === true), 'unique email index');
    const appIndexes = (await JobApplication.collection.indexes()).map((i) => JSON.stringify(i.key));
    for (const key of [{ user: 1, createdAt: -1, _id: -1 }, { user: 1, followUpDate: 1 }, { user: 1, status: 1, deadline: 1 }]) {
      assert.ok(appIndexes.includes(JSON.stringify(key)), `index ${JSON.stringify(key)}`);
    }
  });

  test('register, login and per-user authorization work through the handler', async () => {
    const regA = await request('POST', '/api/auth/register', { body: { name: 'Serverless A', email: emailA, password } });
    assert.equal(regA.status, 201);
    const regB = await request('POST', '/api/auth/register', { body: { name: 'Serverless B', email: emailB, password } });
    assert.equal(regB.status, 201);

    const bad = await request('POST', '/api/auth/login', { body: { email: emailA, password: 'Wrong-password-1' } });
    assert.equal(bad.status, 401);
    const login = await request('POST', '/api/auth/login', { body: { email: emailA, password } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const tokenA = login.body.token;
    const loginB = await request('POST', '/api/auth/login', { body: { email: emailB, password } });
    assert.equal(loginB.status, 200);
    const tokenB = loginB.body.token;

    const me = await request('GET', '/api/auth/me', { token: tokenA });
    assert.equal(me.status, 200, JSON.stringify(me.body));
    assert.equal(me.body.user.email, emailA);

    const created = await request('POST', '/api/applications', {
      token: tokenA,
      body: { company: 'Serverless Co', position: 'Engineer', status: 'Applied', interestLevel: 4 },
    });
    assert.equal(created.status, 201);
    const { id } = created.body.application;

    const ownRead = await request('GET', `/api/applications/${id}`, { token: tokenA });
    assert.equal(ownRead.status, 200, JSON.stringify(ownRead.body));
    assert.equal((await request('GET', `/api/applications/${id}`, { token: tokenB })).status, 404, "B cannot read A's application");
    assert.equal((await request('DELETE', `/api/applications/${id}`, { token: tokenB })).status, 404, "B cannot delete A's application");
    const listB = await request('GET', '/api/applications', { token: tokenB });
    assert.equal(listB.status, 200, JSON.stringify(listB.body));
    assert.equal(listB.body.applications.length, 0);
    assert.equal((await request('GET', '/api/applications', {})).status, 401);
  });
});
