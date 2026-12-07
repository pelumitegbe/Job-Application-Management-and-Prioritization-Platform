// Deletes the throwaway users listed in a credentials JSON (and their applications)
// from the *_test* database only. Usage: node cleanup.cjs <backendRoot> <json>
// JSON shape: { users: [{ email }] } or { email }.
const path = require('node:path');
const fs = require('node:fs');
const [backendRoot, jsonPath] = process.argv.slice(2);
const mongoose = require(path.join(backendRoot, 'node_modules/mongoose'));
const DB = process.env.TEST_MONGODB_DB_NAME || 'job_application_platform_test';
if (!DB.endsWith('_test')) throw new Error('Refusing: database name must end in _test');

(async () => {
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const emails = (data.users ?? [data]).map((u) => u.email).filter((e) => /@example\.test$/.test(e));
  await mongoose.connect(process.env.TEST_MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 8000 });
  if (mongoose.connection.name !== DB) throw new Error('wrong db');
  const users = await mongoose.connection.collection('users').find({ email: { $in: emails } }, { projection: { _id: 1 } }).toArray();
  const ids = users.map((u) => u._id);
  const apps = await mongoose.connection.collection('jobapplications').deleteMany({ user: { $in: ids } });
  const del = await mongoose.connection.collection('users').deleteMany({ _id: { $in: ids } });
  console.log(`db=${DB} removed applications=${apps.deletedCount} users=${del.deletedCount}`);
  await mongoose.disconnect();
})().catch(async (e) => {
  console.error(e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
