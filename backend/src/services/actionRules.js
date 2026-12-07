// Action classification for the Action Center, the dashboard and the calendar
// (pure functions: no database, no Express, no clock). Moved from the frontend
// in Milestone 7A.2 so summary counts and pagination cover every application.
//
// Every day count comes from the priority engine (priorityScoring.js), which is
// computed for "today" in the user's own time zone, so these rules never decide
// what "today" is themselves.
//
// One action per (application, type):
//   follow-up  any non-rejected application with a follow-up date;
//   deadline   a Saved application with a deadline (deadlines stop mattering
//              once the application has been submitted).
// Each action gets one bucket:
//   overdue   follow-up before today
//   today     follow-up or deadline today
//   upcoming  follow-up or deadline in 1–7 calendar days
//   expired   deadline before today (missed, not an active deadline)
//   later     more than 7 days away (calendar only; not an Action Center section)

const { comparePriority } = require('./priorityScoring');

const ACTION_WINDOW_DAYS = 7;
const ACTION_SECTIONS = Object.freeze(['overdue', 'today', 'upcoming', 'expired']);

function bucketFor(daysUntil, pastBucket) {
  if (daysUntil < 0) return pastBucket;
  if (daysUntil === 0) return 'today';
  if (daysUntil <= ACTION_WINDOW_DAYS) return 'upcoming';
  return 'later';
}

const isSet = (value) => value !== null && value !== undefined && value !== '';

/**
 * The actions of one scored application: `application` must carry `id`,
 * `status`, the date fields and `priority` (from scoreApplication).
 * Returns [{ key, type, date, daysUntil, bucket, application }].
 */
function actionsForApplication(application) {
  if (application.status === 'Rejected') return [];
  const { followUp, deadline } = application.priority.factors;
  const actions = [];
  if (isSet(followUp.daysUntil) && isSet(application.followUpDate)) {
    actions.push({ type: 'followUp', date: application.followUpDate, daysUntil: followUp.daysUntil, bucket: bucketFor(followUp.daysUntil, 'overdue') });
  }
  if (application.status === 'Saved' && deadline.applies && isSet(deadline.daysUntil) && isSet(application.deadline)) {
    actions.push({ type: 'deadline', date: application.deadline, daysUntil: deadline.daysUntil, bucket: bucketFor(deadline.daysUntil, 'expired') });
  }
  return actions.map((action) => ({ key: `${application.id}:${action.type}`, ...action, application }));
}

// Ties are broken by the priority ranking (score, next action date, id), which is
// exactly the order of the global ranking, so no global rank number is needed.
const byPriority = (a, b) => comparePriority(a.application, b.application);
const deadlineFirst = (a, b) => (a.type === b.type ? 0 : a.type === 'deadline' ? -1 : 1);

const SECTION_ORDER = {
  // Most overdue first; ties by priority.
  overdue: (a, b) => a.daysUntil - b.daysUntil || byPriority(a, b),
  // Deadlines first (they can't slip), then by priority.
  today: (a, b) => deadlineFirst(a, b) || byPriority(a, b),
  // Chronological; same day: deadline first, then priority.
  upcoming: (a, b) => a.daysUntil - b.daysUntil || deadlineFirst(a, b) || byPriority(a, b),
  // Most recently missed first.
  expired: (a, b) => b.daysUntil - a.daysUntil || byPriority(a, b),
};

/** Groups actions into the four Action Center sections, each sorted. `later` actions are dropped. */
function classifyActions(actions) {
  const sections = Object.fromEntries(ACTION_SECTIONS.map((id) => [id, []]));
  for (const action of actions) {
    if (sections[action.bucket]) sections[action.bucket].push(action);
  }
  for (const id of ACTION_SECTIONS) sections[id].sort(SECTION_ORDER[id]);
  return sections;
}

// Calendar order within a day: overdue and today first, deadlines before follow-ups, then priority.
const BUCKET_ORDER = { overdue: 0, today: 1, upcoming: 2, later: 3, expired: 4 };

/** Calendar order: by date, then bucket, deadlines first, then priority. */
function compareCalendarEvents(a, b) {
  return (
    (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) ||
    BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] ||
    deadlineFirst(a, b) ||
    byPriority(a, b)
  );
}

module.exports = {
  ACTION_WINDOW_DAYS,
  ACTION_SECTIONS,
  actionsForApplication,
  classifyActions,
  compareCalendarEvents,
  bucketFor,
};
