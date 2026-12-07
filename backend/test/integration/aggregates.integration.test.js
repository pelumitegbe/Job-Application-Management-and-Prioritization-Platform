// Integration tests for the Milestone 7A.2 read endpoints against a REAL MongoDB,
// with a dataset larger than the old 1,000-application client cap.
//
// Same safety rules as the other integration files:
//   * Skipped unless TEST_MONGODB_URI is set; never reads MONGODB_URI or .env.
//   * The database name must end in "_test" (default: job_application_platform_test).
//   * Creates throwaway users with "@integration-test.invalid" emails and
//     deletes only those users and the applications they own afterwards.
//
// Expected values are computed independently in this file (brute force over
// the generated data with the scoring engine), not by the code under test.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const crypto = require('node:crypto');
const mongoose = require('mongoose');

const TEST_URI = process.env.TEST_MONGODB_URI;
const TEST_DB_NAME = process.env.TEST_MONGODB_DB_NAME || 'job_application_platform_test';
const EMAIL_DOMAIN = '@integration-test.invalid';
const skip = !TEST_URI && 'TEST_MONGODB_URI is not set';

const COUNT = 1200; // more than the former 10 × 100 client-side cap
const STATUSES = ['Saved', 'Applied', 'Interviewing', 'Offer', 'Rejected'];
const MS_PER_DAY = 86400000;

function todayUtc() {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

describe('aggregate endpoints integration (real MongoDB, > 1,000 applications)', { skip }, () => {
  let User;
  let JobApplication;
  let scoreApplication;
  let comparePriority;
  let server;
  let baseUrl;
  const runId = crypto.randomBytes(4).toString('hex');
  const password = 'IntegrationPassword123!';
  const alice = { email: `agg-a-${runId}${EMAIL_DOMAIN}` };
  const bob = { email: `agg-b-${runId}${EMAIL_DOMAIN}` };
  let docs; // alice's generated applications (plain objects)
  let referenceDate;

  async function api(path, token) {
    const res = await fetch(`${baseUrl}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  async function signUp(user) {
    const post = (path, body) => fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post('/api/auth/register', { name: 'Integration', email: user.email, password })).status, 201);
    const login = await (await post('/api/auth/login', { email: user.email, password })).json();
    Object.assign(user, { id: login.user.id, token: login.token });
  }

  before(async () => {
    if (!TEST_DB_NAME.endsWith('_test')) {
      throw new Error(`Refusing to run: TEST_MONGODB_DB_NAME "${TEST_DB_NAME}" must end in "_test".`);
    }
    process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
    process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');

    await mongoose.connect(TEST_URI, { dbName: TEST_DB_NAME, serverSelectionTimeoutMS: 5000 });
    assert.equal(mongoose.connection.name, TEST_DB_NAME);
    User = require('../../src/models/User');
    JobApplication = require('../../src/models/JobApplication');
    ({ scoreApplication, comparePriority } = require('../../src/services/priorityScoring'));
    await Promise.all([User.init(), JobApplication.init()]);

    server = require('../../src/app').listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    await signUp(alice);
    await signUp(bob);

    // Deterministic varied data around today (the endpoints score "as of now", UTC for new accounts).
    const today = todayUtc();
    referenceDate = new Date(today);
    docs = Array.from({ length: COUNT }, (_, i) => {
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        user: new mongoose.Types.ObjectId(alice.id),
        company: `Company ${i}`,
        position: `Role ${i}`,
        status: STATUSES[i % 5],
        interestLevel: (i % 5) + 1,
        notes: i % 7 === 0 ? 'Integration note' : undefined,
        createdAt: new Date(today - i * 60000),
        updatedAt: new Date(today - i * 60000),
      };
      if (i % 3 === 0) doc.deadline = new Date(today + ((i % 61) - 30) * MS_PER_DAY);
      if (i % 4 === 0) doc.followUpDate = new Date(today + ((i % 41) - 20) * MS_PER_DAY);
      return Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== undefined));
    });
    await JobApplication.collection.insertMany(docs);
    // Bob's applications must never appear in Alice's results.
    await JobApplication.collection.insertMany(
      Array.from({ length: 50 }, (_, i) => ({ user: new mongoose.Types.ObjectId(bob.id), company: 'Bob Co', position: `Bob ${i}`, status: 'Saved', interestLevel: 5, deadline: new Date(today), followUpDate: new Date(today - MS_PER_DAY), createdAt: new Date(), updatedAt: new Date() }))
    );
  });

  after(async () => {
    const ownerIds = [alice.id, bob.id].filter(Boolean);
    if (JobApplication && ownerIds.length) await JobApplication.deleteMany({ user: { $in: ownerIds } });
    if (User) await User.deleteMany({ email: { $in: [alice.email, bob.email] } });
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  });

  /** Independent expectations from the generated data. */
  function expectedRanking() {
    return docs
      .filter((d) => d.status !== 'Rejected')
      .map((d) => {
        const application = { ...d, id: d._id.toString() };
        return { ...application, priority: scoreApplication(application, referenceDate) };
      })
      .sort(comparePriority);
  }

  test('stats count all 1,200 applications by status', async () => {
    const res = await api('/api/applications/stats', alice.token);
    assert.equal(res.status, 200);
    const by = (s) => docs.filter((d) => d.status === s).length;
    assert.deepEqual(res.body.stats, {
      total: COUNT,
      inProgress: by('Applied') + by('Interviewing'),
      interviews: by('Interviewing'),
      offers: by('Offer'),
      byStatus: Object.fromEntries(STATUSES.map((s) => [s, by(s)])),
    });
  });

  test('priorities rank every non-rejected application; the last page holds the last ranks', async () => {
    const expected = expectedRanking();
    const first = await api('/api/applications/priorities?limit=100', alice.token);
    assert.equal(first.body.pagination.total, expected.length);
    assert.ok(expected.length > 900);
    assert.deepEqual(first.body.applications.slice(0, 20).map((a) => a.id), expected.slice(0, 20).map((a) => a.id));

    const lastPage = first.body.pagination.totalPages;
    const last = await api(`/api/applications/priorities?limit=100&page=${lastPage}`, alice.token);
    assert.equal(last.body.applications.at(-1).id, expected.at(-1).id);
    assert.equal(last.body.applications.at(-1).rank, expected.length);
  });

  test('priority filters keep global ranks and the summary covers everything', async () => {
    const expected = expectedRanking().map((a, i) => ({ ...a, rank: i + 1 }));
    const high = expected.filter((a) => a.priority.category === 'High');
    const res = await api('/api/applications/priorities?category=High&limit=100', alice.token);
    assert.equal(res.body.pagination.total, high.length);
    assert.deepEqual(res.body.applications.map((a) => a.rank), high.slice(0, 100).map((a) => a.rank));
    assert.equal(res.body.summary.actionable, expected.length);
    assert.equal(res.body.summary.overdueFollowUps, expected.filter((a) => a.priority.factors.followUp.overdue).length);
  });

  test('action summary counts match a brute-force classification of every application', async () => {
    const counts = { overdue: 0, today: 0, upcoming: 0, expired: 0 };
    for (const a of expectedRanking()) {
      const { followUp, deadline } = a.priority.factors;
      if (a.followUpDate) {
        if (followUp.daysUntil < 0) counts.overdue += 1;
        else if (followUp.daysUntil === 0) counts.today += 1;
        else if (followUp.daysUntil <= 7) counts.upcoming += 1;
      }
      if (a.status === 'Saved' && a.deadline) {
        if (deadline.daysUntil < 0) counts.expired += 1;
        else if (deadline.daysUntil === 0) counts.today += 1;
        else if (deadline.daysUntil <= 7) counts.upcoming += 1;
      }
    }
    const res = await api('/api/applications/actions?limit=5', alice.token);
    assert.deepEqual(res.body.summary, counts);
    for (const section of Object.values(res.body.sections)) {
      assert.ok(section.actions.length <= 5);
      for (const action of section.actions) assert.equal(action.application.user, alice.id);
    }
  });

  test('calendar returns exactly the events inside the requested range', async () => {
    const from = todayUtc() - 10 * MS_PER_DAY;
    const to = todayUtc() + 31 * MS_PER_DAY;
    let expectedCount = 0;
    for (const d of docs) {
      if (d.status === 'Rejected') continue;
      if (d.followUpDate && d.followUpDate >= from && d.followUpDate <= to) expectedCount += 1;
      if (d.status === 'Saved' && d.deadline && d.deadline >= from && d.deadline <= to) expectedCount += 1;
    }
    const res = await api(`/api/applications/calendar?from=${ymd(from)}&to=${ymd(to)}`, alice.token);
    assert.equal(res.status, 200);
    assert.equal(res.body.events.length, expectedCount);
    for (const e of res.body.events) {
      assert.ok(e.day >= ymd(from) && e.day <= ymd(to));
      assert.equal(e.application.user, alice.id);
    }
  });

  test('the date-window queries use the follow-up and deadline indexes', async () => {
    const windowEnd = new Date(todayUtc() + 8 * MS_PER_DAY);
    const explained = await JobApplication.find({
      user: alice.id,
      status: { $ne: 'Rejected' },
      $or: [{ followUpDate: { $lt: windowEnd } }, { status: 'Saved', deadline: { $lt: windowEnd } }],
    }).explain('executionStats');
    const plan = JSON.stringify(explained.queryPlanner.winningPlan);
    assert.match(plan, /user_1_followUpDate_1/);
    assert.match(plan, /user_1_status_1_deadline_1/);
    assert.ok(explained.executionStats.totalDocsExamined < COUNT, 'reads fewer documents than the account holds');
  });
});
