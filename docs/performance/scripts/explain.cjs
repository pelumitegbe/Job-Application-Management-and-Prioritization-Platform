// Prints MongoDB executionStats for the app's query shapes, for one perf user.
// Usage: node explain.cjs <backendRoot> <usersJson> <count> <label>
const path = require('node:path');
const fs = require('node:fs');
const [backendRoot, usersJson, countArg, label] = process.argv.slice(2);
const mongoose = require(path.join(backendRoot, 'node_modules/mongoose'));
const DB = process.env.TEST_MONGODB_DB_NAME || 'job_application_platform_test';
if (!DB.endsWith('_test')) throw new Error('Refusing: database name must end in _test');

const day = (n) => { const t = new Date(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + n)); };

function summarize(stats) {
  const stages = [];
  (function walk(s) { if (!s) return; stages.push(s.stage + (s.indexName ? `(${s.indexName})` : '')); walk(s.inputStage); (s.inputStages || []).forEach(walk); })(stats.executionStages);
  return `returned=${String(stats.nReturned).padStart(5)} keys=${String(stats.totalKeysExamined).padStart(6)} docs=${String(stats.totalDocsExamined).padStart(6)} ms=${String(stats.executionTimeMillis).padStart(4)}  ${stages.join(' < ')}`;
}

(async () => {
  const { users } = JSON.parse(fs.readFileSync(usersJson, 'utf8'));
  const u = users.find((x) => x.count === Number(countArg));
  await mongoose.connect(process.env.TEST_MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 8000 });
  const coll = mongoose.connection.collection('jobapplications');
  const user = new mongoose.Types.ObjectId(u.userId);
  const indexes = (await coll.indexes()).map((i) => i.name).join(', ');
  console.log(`--- ${label} (${u.count} applications) indexes: ${indexes}`);
  const notRejected = { $ne: 'Rejected' };
  const queries = {
    'list page 1 (20)': () => coll.find({ user }).sort({ createdAt: -1, _id: -1 }).limit(20),
    'priorities: all non-rejected': () => coll.find({ user, status: notRejected }, { projection: { status: 1, deadline: 1, followUpDate: 1, interestLevel: 1 } }),
    'actions: due within 7 days or past': () => coll.find({ user, status: notRejected, $or: [{ followUpDate: { $lte: day(7) } }, { status: 'Saved', deadline: { $lte: day(7) } }] }),
    'calendar: 6-week range': () => coll.find({ user, status: notRejected, $or: [{ followUpDate: { $gte: day(-5), $lte: day(36) } }, { status: 'Saved', deadline: { $gte: day(-5), $lte: day(36) } }] }),
  };
  for (const [name, q] of Object.entries(queries)) {
    const ex = await q().explain('executionStats');
    console.log(`${name.padEnd(36)} ${summarize(ex.executionStats)}`);
  }
  const agg = await coll.aggregate([{ $match: { user } }, { $group: { _id: '$status', count: { $sum: 1 } } }]).explain('executionStats');
  const st = agg.stages ? agg.stages[0].$cursor.executionStats : agg.executionStats;
  console.log(`${'stats: $group by status'.padEnd(36)} ${summarize(st)}`);
  await mongoose.disconnect();
})().catch(async (e) => { console.error(e.message); await mongoose.disconnect().catch(() => {}); process.exit(1); });
