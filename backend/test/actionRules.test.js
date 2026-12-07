// Unit tests for the Action Center / calendar classification rules
// (services/actionRules.js). These rules ran in the browser until Milestone
// 7A.2; the cases below are the frontend's former tests, now run against the
// server implementation with real priority scores.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { scoreApplication } = require('../src/services/priorityScoring');
const { actionsForApplication, classifyActions, compareCalendarEvents, bucketFor, ACTION_WINDOW_DAYS } = require('../src/services/actionRules');

const TODAY = new Date('2026-11-23T00:00:00.000Z');
const day = (ymd) => new Date(`${ymd}T00:00:00.000Z`);

let seq = 0;
function scored(fields) {
  seq += 1;
  const application = { id: fields.id ?? `app${String(seq).padStart(3, '0')}`, status: 'Applied', interestLevel: 3, ...fields };
  return { ...application, priority: scoreApplication(application, TODAY) };
}
const actionsOf = (apps) => apps.flatMap(actionsForApplication);

describe('action rules', () => {
  test('buckets: overdue, today, upcoming (1–7 days), expired, later; rejected excluded', () => {
    const actions = actionsOf([
      scored({ id: 'over', followUpDate: day('2026-11-20') }),
      scored({ id: 'fu-today', followUpDate: day('2026-11-23') }),
      scored({ id: 'dl-today', status: 'Saved', deadline: day('2026-11-23') }),
      scored({ id: 'fu-7', followUpDate: day('2026-11-30') }),
      scored({ id: 'fu-8', followUpDate: day('2026-12-01') }),
      scored({ id: 'expired', status: 'Saved', deadline: day('2026-11-21') }),
      scored({ id: 'rejected', status: 'Rejected', followUpDate: day('2026-11-20'), deadline: day('2026-11-24') }),
    ]);
    assert.deepEqual(Object.fromEntries(actions.map((a) => [a.key, a.bucket])), {
      'over:followUp': 'overdue',
      'fu-today:followUp': 'today',
      'dl-today:deadline': 'today',
      'fu-7:followUp': 'upcoming',
      'fu-8:followUp': 'later',
      'expired:deadline': 'expired',
    });
  });

  test('deadlines only apply to Saved applications; follow-ups apply to every non-rejected status', () => {
    const keys = actionsOf(['Saved', 'Applied', 'Interviewing', 'Offer'].map((status) => scored({ id: status, status, deadline: day('2026-11-25'), followUpDate: day('2026-11-25') }))).map((a) => a.key);
    assert.deepEqual(keys.filter((k) => k.endsWith(':deadline')), ['Saved:deadline']);
    assert.deepEqual(keys.filter((k) => k.endsWith(':followUp')), ['Saved:followUp', 'Applied:followUp', 'Interviewing:followUp', 'Offer:followUp']);
  });

  test('an expired deadline is never an upcoming or due-today action, nor an overdue follow-up', () => {
    const sections = classifyActions(actionsOf([scored({ status: 'Saved', deadline: day('2026-11-22') })]));
    assert.deepEqual(Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v.length])), { overdue: 0, today: 0, upcoming: 0, expired: 1 });
  });

  test('a date stored with a time of day is classified by its UTC calendar date', () => {
    const [action] = actionsOf([scored({ followUpDate: new Date('2026-11-30T17:00:00.000Z') })]);
    assert.equal(action.daysUntil, ACTION_WINDOW_DAYS);
    assert.equal(action.bucket, 'upcoming');
  });

  test('sorting: most overdue first; today deadlines first; upcoming chronological; expired most recent first', () => {
    const sections = classifyActions(
      actionsOf([
        scored({ id: 'o1', followUpDate: day('2026-11-22') }),
        scored({ id: 'o5', followUpDate: day('2026-11-18') }),
        scored({ id: 'o3', followUpDate: day('2026-11-20') }),
        scored({ id: 't-fu', followUpDate: day('2026-11-23') }),
        scored({ id: 't-dl', status: 'Saved', deadline: day('2026-11-23') }),
        scored({ id: 'u5', followUpDate: day('2026-11-28') }),
        scored({ id: 'u2-fu', followUpDate: day('2026-11-25') }),
        scored({ id: 'u2-dl', status: 'Saved', deadline: day('2026-11-25') }),
        scored({ id: 'e1', status: 'Saved', deadline: day('2026-11-22') }),
        scored({ id: 'e9', status: 'Saved', deadline: day('2026-11-14') }),
      ])
    );
    const keys = (id) => sections[id].map((a) => a.key);
    assert.deepEqual(keys('overdue'), ['o5:followUp', 'o3:followUp', 'o1:followUp']);
    assert.deepEqual(keys('today'), ['t-dl:deadline', 't-fu:followUp']);
    assert.deepEqual(keys('upcoming'), ['u2-dl:deadline', 'u2-fu:followUp', 'u5:followUp']);
    assert.deepEqual(keys('expired'), ['e1:deadline', 'e9:deadline']);
  });

  test('ties within a section follow the priority ranking (score, then next action date, then id)', () => {
    const high = scored({ id: 'b-high', status: 'Interviewing', interestLevel: 5, followUpDate: day('2026-11-20') });
    const low = scored({ id: 'a-low', status: 'Applied', interestLevel: 1, followUpDate: day('2026-11-20') });
    const sameScoreLaterId = scored({ id: 'c-same', status: 'Applied', interestLevel: 1, followUpDate: day('2026-11-20') });
    const { overdue } = classifyActions(actionsOf([sameScoreLaterId, low, high]));
    assert.deepEqual(overdue.map((a) => a.application.id), ['b-high', 'a-low', 'c-same']);
  });

  test('calendar order: by day, then bucket, deadlines before follow-ups, then priority', () => {
    const events = actionsOf([
      scored({ id: 'fu', status: 'Saved', followUpDate: day('2026-11-23'), deadline: day('2026-11-23') }),
      scored({ id: 'next', followUpDate: day('2026-11-24') }),
    ]).map((a) => ({ ...a, day: a.date.toISOString().slice(0, 10) }));
    assert.deepEqual(events.sort(compareCalendarEvents).map((e) => e.key), ['fu:deadline', 'fu:followUp', 'next:followUp']);
  });

  test('bucketFor covers the window boundaries', () => {
    assert.deepEqual([-1, 0, 1, 7, 8].map((d) => bucketFor(d, 'overdue')), ['overdue', 'today', 'upcoming', 'upcoming', 'later']);
  });
});
