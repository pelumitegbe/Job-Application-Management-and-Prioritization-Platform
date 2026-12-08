// The presentation dataset (scripts/presentation/dataset.js) and the safety
// checks of scripts/seedPresentationDemo.js. No network, no database.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildPresentationDataset, naturalKey, nextMonthDay } = require('../scripts/presentation/dataset');
const { parseArgs, parseApiUrl } = require('../scripts/seedPresentationDemo');
const { scoreApplication } = require('../src/services/priorityScoring');
const { validateCreateApplication } = require('../src/validators/applicationValidators');
const { actionsForApplication, classifyActions } = require('../src/services/actionRules');

function scored(today) {
  const reference = new Date(`${today}T00:00:00.000Z`);
  return buildPresentationDataset(today).map(({ key, body }, i) => {
    const { value, errors } = validateCreateApplication(body);
    assert.deepEqual(errors, [], `${key} must pass the API validator`);
    const application = { id: String(i).padStart(24, '0'), ...value };
    return { key, body, application: { ...application, priority: scoreApplication(application, reference) } };
  });
}

function countBy(items, fn) {
  const counts = {};
  for (const item of items) counts[fn(item)] = (counts[fn(item)] || 0) + 1;
  return counts;
}

// Every day of 2027 plus the leap day and month ends of 2028.
const DAYS = [];
for (let t = Date.UTC(2027, 0, 1); t <= Date.UTC(2027, 11, 31); t += 86400000) DAYS.push(new Date(t).toISOString().slice(0, 10));
DAYS.push('2028-01-31', '2028-02-29', '2028-12-31');

describe('presentation dataset', () => {
  test('30 rows with the required status mix, interest 1–5 and unique company + position', () => {
    const rows = buildPresentationDataset('2026-12-08');
    assert.equal(rows.length, 30);
    assert.deepEqual(countBy(rows, (r) => r.body.status), { Saved: 10, Applied: 8, Interviewing: 6, Offer: 2, Rejected: 4 });
    assert.deepEqual([...new Set(rows.map((r) => r.body.interestLevel))].sort(), [1, 2, 3, 4, 5]);
    assert.equal(new Set(rows.map((r) => naturalKey(r.body))).size, 30);
  });

  test('on every day of a year: same categories, all scenarios present, events this and next month', () => {
    for (const today of DAYS) {
      const rows = scored(today);
      const apps = rows.map((r) => r.application);
      assert.deepEqual(countBy(apps, (a) => a.priority.category), { Critical: 2, High: 7, Medium: 12, Low: 5, 'No action': 4 }, today);

      const sections = classifyActions(apps.flatMap(actionsForApplication));
      const followUps = (bucket) => sections[bucket].filter((a) => a.type === 'followUp').length;
      assert.ok(followUps('overdue') >= 3 && followUps('today') >= 3 && followUps('upcoming') >= 3, today);
      assert.ok(sections.upcoming.some((a) => a.type === 'deadline') && sections.today.some((a) => a.type === 'deadline'), today);
      assert.ok(sections.expired.length >= 2, today);
      assert.ok(apps.some((a) => a.status === 'Saved' && !a.deadline), today);

      const events = apps.flatMap(actionsForApplication).map((a) => a.date.toISOString().slice(0, 10));
      const perDay = countBy(events, (d) => d);
      assert.ok(Object.values(perDay).some((n) => n >= 2), `${today}: a day with several events`);
      assert.ok(events.some((d) => d.slice(0, 7) === today.slice(0, 7)), `${today}: events this month`);
      assert.ok(events.some((d) => d.slice(0, 7) === nextMonthDay(today, 1).slice(0, 7)), `${today}: events next month`);

      // The two most urgent applications lead the ranking.
      const top = [...apps].sort((a, b) => b.priority.score - a.priority.score).slice(0, 2).map((a) => a.company);
      assert.deepEqual(top, ['Stripe', 'Google'], today);
    }
  });

  test('nextMonthDay clamps to the length of the following month', () => {
    assert.equal(nextMonthDay('2026-12-08', 10), '2027-01-10');
    assert.equal(nextMonthDay('2027-01-31', 30), '2027-02-28');
    assert.equal(nextMonthDay('2027-12-31', 15), '2028-01-15');
  });
});

describe('seed script safety checks', () => {
  test('credentials are never accepted as arguments', () => {
    assert.throws(() => parseArgs(['--password', 'x']), /never passed on the command line/);
    assert.throws(() => parseArgs(['--token', 'x']), /never passed on the command line/);
  });

  test('API URLs: local http allowed, remote must be https origins', () => {
    assert.deepEqual(parseApiUrl('http://localhost:5001/api/'), { origin: 'http://localhost:5001', host: 'localhost:5001', isLocal: true });
    assert.equal(parseApiUrl('http://127.0.0.1:5002').isLocal, true);
    assert.equal(parseApiUrl('https://api.example.com').isLocal, false);
    assert.throws(() => parseApiUrl('http://api.example.com'), /must use https/);
    assert.throws(() => parseApiUrl('https://user:pw@api.example.com'), /credentials/);
    assert.throws(() => parseApiUrl('https://api.example.com/other'), /API origin/);
  });
});
