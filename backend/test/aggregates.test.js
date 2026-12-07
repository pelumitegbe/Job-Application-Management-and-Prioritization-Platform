// HTTP tests for the Milestone 7A.2 read endpoints, without MongoDB:
//   GET /api/applications/stats
//   GET /api/applications/priorities  (server-side filters, summary, global rank)
//   GET /api/applications/actions
//   GET /api/applications/calendar
// Queries go to the in-memory store in test/support/memoryApplications.js, which
// throws on any query that is not scoped to a user. The clock is pinned.

const { test, describe, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const crypto = require('node:crypto');
const mongoose = require('mongoose');

process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');

const JobApplication = require('../src/models/JobApplication');
const User = require('../src/models/User');
const { signAccessToken } = require('../src/services/tokenService');
const { installMemoryApplications } = require('./support/memoryApplications');
const app = require('../src/app');

const NOW = new Date('2026-11-23T15:30:00.000Z'); // Monday Nov 23 in UTC
const day = (n) => new Date(Date.UTC(2026, 10, 23 + n));

const store = [];
const queries = [];
const timezones = new Map(); // userId -> stored time zone (undefined = none chosen)
let server;
let baseUrl;
let alice;
let bob;

let createdAt = Date.parse('2026-01-01T00:00:00Z');
function add(owner, fields) {
  const doc = new JobApplication({ user: owner.id, company: 'Co', position: 'Role', ...fields });
  createdAt += 60_000;
  doc.createdAt = new Date(createdAt);
  doc.updatedAt = doc.createdAt;
  store.push(doc);
  return doc;
}

async function get(path, token) {
  const res = await fetch(`${baseUrl}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  installMemoryApplications({ JobApplication, mock, store, queries });
  mock.method(User, 'findById', async (id) => (timezones.has(String(id)) ? { _id: id, timezone: timezones.get(String(id)) } : null));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  store.length = 0;
  queries.length = 0;
  timezones.clear();
  const makeUser = () => {
    const id = new mongoose.Types.ObjectId().toString();
    timezones.set(id, undefined);
    return { id, token: signAccessToken(id) };
  };
  alice = makeUser();
  bob = makeUser();
});

after(async () => {
  mock.restoreAll();
  mock.timers.reset();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const ENDPOINTS = ['/stats', '/priorities', '/actions', '/calendar?from=2026-11-01&to=2026-12-12'];

describe('shared rules for the read endpoints', () => {
  test('every endpoint requires a valid JWT and runs no query without one', async () => {
    for (const path of ENDPOINTS) {
      assert.equal((await get(`/api/applications${path}`)).status, 401, path);
      assert.equal((await get(`/api/applications${path}`, 'not.a.jwt')).status, 401, path);
    }
    assert.equal(queries.length, 0);
  });

  test('static paths are routes, not application ids', async () => {
    for (const path of ENDPOINTS) assert.equal((await get(`/api/applications${path}`, alice.token)).status, 200, path);
  });

  test('every database query is scoped to the signed-in user (user isolation)', async () => {
    add(alice, { status: 'Saved', deadline: day(1), followUpDate: day(-2) });
    add(bob, { status: 'Interviewing', followUpDate: day(0), interestLevel: 5 });
    for (const path of ENDPOINTS) await get(`/api/applications${path}`, alice.token);
    assert.ok(queries.length > 0);
    for (const filter of queries) assert.equal(String(filter.user), alice.id);
  });

  test('a user query parameter cannot choose the owner', async () => {
    for (const path of ['/stats', '/priorities', '/actions']) {
      const res = await get(`/api/applications${path}?user=${bob.id}`, alice.token);
      assert.equal(res.status, 400, path);
      assert.deepEqual(res.body.errors, { user: 'Unknown query parameter: user.' });
    }
  });

  test('a token for a deleted account gets 401 from the scored endpoints', async () => {
    timezones.delete(alice.id);
    for (const path of ['/priorities', '/actions', '/calendar?from=2026-11-01&to=2026-11-30']) {
      assert.equal((await get(`/api/applications${path}`, alice.token)).status, 401, path);
    }
  });
});

describe('GET /api/applications/stats', () => {
  test('counts every application by status with the dashboard definitions', async () => {
    const statuses = { Saved: 3, Applied: 4, Interviewing: 2, Offer: 1, Rejected: 5 };
    for (const [status, n] of Object.entries(statuses)) for (let i = 0; i < n; i += 1) add(alice, { status });
    add(bob, { status: 'Offer' });

    const res = await get('/api/applications/stats', alice.token);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, {
      stats: { total: 15, inProgress: 6, interviews: 2, offers: 1, byStatus: statuses },
    });
  });

  test('returns zeros for a new account', async () => {
    const res = await get('/api/applications/stats', alice.token);
    assert.deepEqual(res.body.stats, { total: 0, inProgress: 0, interviews: 0, offers: 0, byStatus: { Saved: 0, Applied: 0, Interviewing: 0, Offer: 0, Rejected: 0 } });
  });

  test('has no 1,000-application cap', async () => {
    for (let i = 0; i < 1250; i += 1) add(alice, { status: i % 5 === 0 ? 'Interviewing' : 'Applied' });
    const { body } = await get('/api/applications/stats', alice.token);
    assert.equal(body.stats.total, 1250);
    assert.equal(body.stats.interviews, 250);
    assert.equal(body.stats.inProgress, 1250);
  });

  test('accepts no query parameters', async () => {
    const res = await get('/api/applications/stats?page=2', alice.token);
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.errors, { page: 'Unknown query parameter: page.' });
  });
});

describe('GET /api/applications/priorities: filters, summary and global rank', () => {
  function seedRanking() {
    // Scores: Critical 88, High 58, Medium 41, Low 11, plus a rejected one.
    add(alice, { position: 'Low', status: 'Saved', interestLevel: 1 });
    add(alice, { position: 'Critical', status: 'Saved', deadline: day(0), followUpDate: day(-1), interestLevel: 5 });
    add(alice, { position: 'Medium', status: 'Applied', interestLevel: 5, followUpDate: day(5) });
    add(alice, { position: 'High', status: 'Interviewing', interestLevel: 5, followUpDate: day(0) });
    add(alice, { position: 'Rejected', status: 'Rejected', interestLevel: 5, followUpDate: day(-3) });
  }

  test('every item carries its 1-based rank in the full ranking', async () => {
    seedRanking();
    const res = await get('/api/applications/priorities?includeRejected=true', alice.token);
    assert.deepEqual(res.body.applications.map((a) => [a.position, a.rank, a.priority.category]), [
      ['Critical', 1, 'Critical'],
      ['High', 2, 'High'],
      ['Medium', 3, 'Medium'],
      ['Low', 4, 'Low'],
      ['Rejected', 5, 'No action'],
    ]);
  });

  test('category and status filters apply after global ranking: ranks are unchanged', async () => {
    seedRanking();
    const byCategory = await get('/api/applications/priorities?category=Medium', alice.token);
    assert.deepEqual(byCategory.body.applications.map((a) => [a.position, a.rank]), [['Medium', 3]]);
    assert.equal(byCategory.body.pagination.total, 1);
    assert.deepEqual(byCategory.body.filters, { category: 'Medium', status: null, includeRejected: false });

    const byStatus = await get('/api/applications/priorities?status=Saved', alice.token);
    assert.deepEqual(byStatus.body.applications.map((a) => [a.position, a.rank]), [['Critical', 1], ['Low', 4]]);

    const both = await get(`/api/applications/priorities?category=${encodeURIComponent('No action')}&status=Rejected&includeRejected=true`, alice.token);
    assert.deepEqual(both.body.applications.map((a) => [a.position, a.rank]), [['Rejected', 5]]);
  });

  test('summary counts cover every non-rejected application, regardless of filters and page', async () => {
    seedRanking();
    add(alice, { position: 'Deadline in 7 days', status: 'Saved', deadline: day(7), interestLevel: 1 });
    add(alice, { position: 'Deadline in 8 days', status: 'Saved', deadline: day(8), interestLevel: 1 });
    const res = await get('/api/applications/priorities?category=Low&limit=1&page=2', alice.token);
    assert.deepEqual(res.body.summary, { actionable: 6, highPriority: 2, overdueFollowUps: 1, upcomingDeadlines: 2 });
  });

  test('pagination metadata describes the filtered list', async () => {
    for (let i = 0; i < 25; i += 1) add(alice, { status: 'Applied', interestLevel: 1 });
    add(alice, { status: 'Interviewing', interestLevel: 5 });
    const res = await get('/api/applications/priorities?status=Applied&page=3&limit=10', alice.token);
    assert.deepEqual(res.body.pagination, { page: 3, limit: 10, total: 25, totalPages: 3, hasNextPage: false, hasPrevPage: true });
    assert.equal(res.body.applications.length, 5);
    assert.deepEqual(res.body.applications.map((a) => a.rank), [22, 23, 24, 25, 26]);
  });

  test('ranks more than 1,000 applications, all of them', async () => {
    for (let i = 0; i < 1100; i += 1) add(alice, { status: 'Applied', interestLevel: 1 });
    const top = add(alice, { position: 'Top', status: 'Saved', deadline: day(0), interestLevel: 5 });
    const last = await get('/api/applications/priorities?page=12&limit=100', alice.token);
    assert.equal(last.body.pagination.total, 1101);
    assert.equal(last.body.applications.length, 1);
    assert.equal(last.body.applications[0].rank, 1101);
    const first = await get('/api/applications/priorities?limit=1', alice.token);
    assert.equal(first.body.applications[0].id, top._id.toString());
  });

  test('hasApplications tells an empty account from one whose ranking is empty or filtered out', async () => {
    assert.equal((await get('/api/applications/priorities', alice.token)).body.hasApplications, false);
    add(alice, { status: 'Rejected' });
    add(bob, { status: 'Applied' });
    const onlyRejected = await get('/api/applications/priorities', alice.token);
    assert.equal(onlyRejected.body.pagination.total, 0);
    assert.equal(onlyRejected.body.hasApplications, true);
    assert.equal((await get('/api/applications/priorities?category=Critical&includeRejected=true', alice.token)).body.hasApplications, true);
  });

  test('loads only scoring fields for the ranking, and complete documents for the page only', async () => {
    seedRanking();
    await get('/api/applications/priorities?limit=2', alice.token);
    assert.equal(queries.length, 2);
    assert.deepEqual(queries[0], { user: alice.id, status: { $ne: 'Rejected' } });
    assert.equal(queries[1]._id.$in.length, 2);
  });

  test('validates the new parameters', async () => {
    const cases = [
      ['?category=Urgent', { category: 'category must be one of: Critical, High, Medium, Low, No action.' }],
      ['?status=Pending', { status: 'status must be one of: Saved, Applied, Interviewing, Offer, Rejected.' }],
      ['?status=Rejected', { status: 'status=Rejected requires includeRejected=true.' }],
      ['?category=High&category=Low', { category: 'category must be one of: Critical, High, Medium, Low, No action.' }],
      ['?page=100001', { page: 'page must be at most 100000.' }],
    ];
    for (const [query, errors] of cases) {
      const res = await get(`/api/applications/priorities${query}`, alice.token);
      assert.equal(res.status, 400, query);
      assert.deepEqual(res.body.errors, errors, query);
    }
  });
});

describe('GET /api/applications/actions', () => {
  test('returns the four sections with exact summary counts', async () => {
    add(alice, { position: 'Overdue', status: 'Applied', followUpDate: day(-2) });
    add(alice, { position: 'Today deadline', status: 'Saved', deadline: day(0) });
    add(alice, { position: 'Upcoming', status: 'Interviewing', followUpDate: day(7) });
    add(alice, { position: 'Later', status: 'Applied', followUpDate: day(8) });
    add(alice, { position: 'Expired', status: 'Saved', deadline: day(-1) });
    add(alice, { position: 'Submitted deadline', status: 'Applied', deadline: day(1) });
    add(alice, { position: 'Rejected', status: 'Rejected', followUpDate: day(-1) });

    const res = await get('/api/applications/actions', alice.token);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.summary, { overdue: 1, today: 1, upcoming: 1, expired: 1 });
    assert.deepEqual(
      Object.fromEntries(Object.entries(res.body.sections).map(([id, s]) => [id, s.actions.map((a) => `${a.application.position}:${a.type}:${a.daysUntil}`)])),
      { overdue: ['Overdue:followUp:-2'], today: ['Today deadline:deadline:0'], upcoming: ['Upcoming:followUp:7'], expired: ['Expired:deadline:-1'] }
    );
    assert.deepEqual(res.body.scoring, { formula: 'P = 0.40D + 0.25F + 0.20S + 0.15I', referenceDate: '2026-11-23', timezone: 'UTC', windowDays: 7 });
  });

  test('each action carries the application (without notes) and its priority', async () => {
    add(alice, { company: 'Acme', position: 'Dev', status: 'Applied', followUpDate: day(-1), notes: 'Private notes', jobUrl: 'https://jobs.example.com/1' });
    const [action] = (await get('/api/applications/actions', alice.token)).body.sections.overdue.actions;
    assert.equal(action.key, `${action.application.id}:followUp`);
    assert.equal(action.date, day(-1).toISOString());
    assert.equal(action.bucket, 'overdue');
    assert.equal(action.application.company, 'Acme');
    assert.equal(action.application.jobUrl, 'https://jobs.example.com/1');
    assert.equal(action.application.notes, undefined);
    assert.equal(action.application._id, undefined);
    assert.equal(action.application.priority.factors.followUp.explanation, 'Follow-up is overdue by 1 day.');
  });

  test('reads only applications that can produce an action in the window', async () => {
    await get('/api/applications/actions', alice.token);
    const [filter] = queries;
    assert.deepEqual(filter.status, { $ne: 'Rejected' });
    assert.deepEqual(filter.$or, [{ followUpDate: { $lt: day(8) } }, { status: 'Saved', deadline: { $lt: day(8) } }]);
  });

  test('sections are paged separately; summary counts always cover everything', async () => {
    for (let i = 0; i < 30; i += 1) add(alice, { status: 'Applied', followUpDate: day(-1 - (i % 5)) });
    add(alice, { status: 'Saved', deadline: day(0) });

    const firstPages = await get('/api/applications/actions?limit=5', alice.token);
    assert.deepEqual(firstPages.body.summary, { overdue: 30, today: 1, upcoming: 0, expired: 0 });
    assert.equal(firstPages.body.sections.overdue.actions.length, 5);
    assert.deepEqual(firstPages.body.sections.overdue.pagination, { page: 1, limit: 5, total: 30, totalPages: 6, hasNextPage: true, hasPrevPage: false });

    const more = await get('/api/applications/actions?section=overdue&page=6&limit=5', alice.token);
    assert.deepEqual(Object.keys(more.body.sections), ['overdue']);
    assert.equal(more.body.sections.overdue.actions.length, 5);
    assert.equal(more.body.summary.overdue, 30);

    // All six pages together are the complete, ordered section without repeats.
    const keys = [];
    for (let page = 1; page <= 6; page += 1) {
      keys.push(...(await get(`/api/applications/actions?section=overdue&page=${page}&limit=5`, alice.token)).body.sections.overdue.actions.map((a) => a.key));
    }
    assert.equal(new Set(keys).size, 30);
  });

  test("uses the user's time zone for today", async () => {
    // 03:00 UTC on Nov 24 is still Nov 23 in Chicago.
    mock.timers.setTime(Date.parse('2026-11-24T03:00:00.000Z'));
    try {
      timezones.set(alice.id, 'America/Chicago');
      add(alice, { status: 'Applied', followUpDate: day(0) });
      // A token signed at the new "now" (the one from beforeEach expired an hour after NOW).
      const res = await get('/api/applications/actions', signAccessToken(alice.id));
      assert.equal(res.body.scoring.referenceDate, '2026-11-23');
      assert.deepEqual(res.body.summary, { overdue: 0, today: 1, upcoming: 0, expired: 0 });
    } finally {
      mock.timers.setTime(NOW.getTime());
    }
  });

  test('validates its parameters', async () => {
    const cases = [
      ['?section=later', { section: 'section must be one of: overdue, today, upcoming, expired.' }],
      ['?page=2', { page: 'page can only be used together with section.' }],
      ['?limit=500', { limit: 'limit must be at most 100.' }],
      ['?bucket=overdue', { bucket: 'Unknown query parameter: bucket.' }],
    ];
    for (const [query, errors] of cases) {
      const res = await get(`/api/applications/actions${query}`, alice.token);
      assert.equal(res.status, 400, query);
      assert.deepEqual(res.body.errors, errors, query);
    }
  });
});

describe('GET /api/applications/calendar', () => {
  test('returns only events inside the range, in calendar order, with their buckets', async () => {
    add(alice, { position: 'Before', status: 'Applied', followUpDate: day(-30) });
    add(alice, { position: 'In range', status: 'Saved', deadline: day(2), followUpDate: day(2), interestLevel: 5 });
    add(alice, { position: 'Far future', status: 'Applied', followUpDate: day(19) });
    add(alice, { position: 'After', status: 'Applied', followUpDate: day(60) });
    add(alice, { position: 'Rejected', status: 'Rejected', followUpDate: day(1) });
    add(alice, { position: 'Deadline not Saved', status: 'Interviewing', deadline: day(3) });

    const res = await get('/api/applications/calendar?from=2026-11-01&to=2026-12-12', alice.token);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.range, { from: '2026-11-01', to: '2026-12-12' });
    assert.equal(res.body.hasEvents, true);
    assert.deepEqual(
      res.body.events.map((e) => `${e.day} ${e.application.position} ${e.type} ${e.bucket}`),
      ['2026-11-25 In range deadline upcoming', '2026-11-25 In range followUp upcoming', '2026-12-12 Far future followUp later']
    );
  });

  test('reads only applications with a date in the range (inclusive end day)', async () => {
    await get('/api/applications/calendar?from=2026-11-29&to=2026-12-05', alice.token);
    const inRange = { $gte: new Date('2026-11-29T00:00:00.000Z'), $lt: new Date('2026-12-06T00:00:00.000Z') };
    assert.deepEqual(queries[0].$or, [{ followUpDate: inRange }, { status: 'Saved', deadline: inRange }]);
  });

  test('a date stored with a time of day appears on its UTC calendar date', async () => {
    add(alice, { status: 'Applied', followUpDate: new Date('2026-12-05T22:00:00.000Z') });
    const res = await get('/api/applications/calendar?from=2026-11-29&to=2026-12-05', alice.token);
    assert.deepEqual(res.body.events.map((e) => e.day), ['2026-12-05']);
  });

  test('hasEvents tells an empty range apart from an account with no dated events', async () => {
    const empty = await get('/api/applications/calendar?from=2026-11-01&to=2026-11-30', alice.token);
    assert.deepEqual([empty.body.events, empty.body.hasEvents], [[], false]);
    add(alice, { status: 'Applied', followUpDate: day(90) });
    const elsewhere = await get('/api/applications/calendar?from=2026-11-01&to=2026-11-30', alice.token);
    assert.deepEqual([elsewhere.body.events, elsewhere.body.hasEvents], [[], true]);
  });

  test('validates the range', async () => {
    const cases = [
      ['', { from: 'from is required (YYYY-MM-DD).', to: 'to is required (YYYY-MM-DD).' }],
      ['?from=2026-11-01', { to: 'to is required (YYYY-MM-DD).' }],
      ['?from=2026-02-30&to=2026-03-10', { from: 'from must be a valid date in YYYY-MM-DD format.' }],
      ['?from=2026-11-01T00:00:00Z&to=2026-11-30', { from: 'from must be a valid date in YYYY-MM-DD format.' }],
      ['?from=2026-12-01&to=2026-11-01', { to: 'to must be on or after from.' }],
      ['?from=2026-01-01&to=2026-12-31', { to: 'The range must be at most 92 days.' }],
      ['?from=2026-11-01&to=2026-11-30&status=Saved', { status: 'Unknown query parameter: status.' }],
    ];
    for (const [query, errors] of cases) {
      const res = await get(`/api/applications/calendar${query}`, alice.token);
      assert.equal(res.status, 400, query);
      assert.deepEqual(res.body.errors, errors, query);
    }
    assert.equal((await get('/api/applications/calendar?from=2026-11-01&to=2026-11-01', alice.token)).status, 200);
  });
});
