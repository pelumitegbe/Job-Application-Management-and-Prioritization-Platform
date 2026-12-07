// Seeds throwaway users with large synthetic datasets in the *_test* database.
// Usage: node seedLarge.cjs <backendRoot> <apiBase> <outJson> <count>[,<count>...]
// Needs TEST_MONGODB_URI (never printed). Refuses any database not ending in "_test".
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');

const [backendRoot, apiBase, outJson, countsArg] = process.argv.slice(2);
const mongoose = require(path.join(backendRoot, 'node_modules/mongoose'));
const DB = process.env.TEST_MONGODB_DB_NAME || 'job_application_platform_test';
if (!DB.endsWith('_test')) throw new Error('Refusing: database name must end in _test');
if (!process.env.TEST_MONGODB_URI) throw new Error('TEST_MONGODB_URI not set');

const STATUSES = ['Saved', 'Saved', 'Applied', 'Applied', 'Applied', 'Interviewing', 'Offer', 'Rejected', 'Rejected'];
const today = new Date();
const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
const dayOffset = (n) => new Date(todayUtc + n * 86400000);
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

async function api(method, p, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${apiBase}${p}`, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

(async () => {
  await mongoose.connect(process.env.TEST_MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 8000 });
  if (mongoose.connection.name !== DB) throw new Error('wrong db');
  const users = [];
  for (const count of countsArg.split(',').map(Number)) {
    const email = `perf-${count}-${Date.now()}@example.test`;
    const password = `Perf!${crypto.randomBytes(9).toString('base64url')}`;
    const reg = await api('POST', '/api/auth/register', { body: { name: `Perf ${count}`, email, password } });
    if (reg.status !== 201) throw new Error(`register failed ${reg.status}`);
    const userId = new mongoose.Types.ObjectId(reg.body.user.id);
    const docs = [];
    for (let i = 0; i < count; i += 1) {
      const status = pick(STATUSES);
      const created = new Date(todayUtc - between(0, 365) * 86400000 - i * 1000);
      const doc = {
        user: userId,
        company: `Company ${i % 400} ${pick(['Labs', 'Systems', 'Group', 'Partners', 'Health'])}`,
        position: pick(['Frontend Engineer', 'Backend Engineer', 'Data Analyst', 'Product Designer', 'QA Engineer', 'Platform Engineer']),
        status,
        location: pick(['Remote', 'St. Louis, MO', 'Chicago, IL', 'New York, NY']),
        jobUrl: `https://jobs.example.com/${i}`,
        interestLevel: between(1, 5),
        notes: 'Synthetic performance-test note. '.repeat(between(0, 6)),
        applicationDate: status === 'Saved' ? undefined : dayOffset(-between(1, 120)),
        createdAt: created,
        updatedAt: created,
        __v: 0,
      };
      if (rand() < 0.6) doc.deadline = dayOffset(between(-45, 90));
      if (rand() < 0.5) doc.followUpDate = dayOffset(between(-30, 60));
      for (const k of Object.keys(doc)) if (doc[k] === undefined) delete doc[k];
      docs.push(doc);
    }
    await mongoose.connection.collection('jobapplications').insertMany(docs, { ordered: false });
    users.push({ email, password, userId: String(userId), count });
    console.log(`seeded user with ${count} applications`);
  }
  fs.writeFileSync(outJson, JSON.stringify({ users }, null, 2), { mode: 0o600 });
  await mongoose.disconnect();
})().catch(async (e) => {
  console.error(e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
