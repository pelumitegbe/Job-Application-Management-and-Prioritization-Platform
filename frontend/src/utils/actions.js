// Action Center presentation helpers. Actions are built and classified by the
// backend (GET /api/applications/actions and /calendar; see
// backend/src/services/actionRules.js) for "today" in the user's saved time
// zone, so nothing is recalculated in the browser. Each action:
//   { key, type: 'followUp' | 'deadline', date, daysUntil,
//     bucket: 'overdue' | 'today' | 'upcoming' | 'later' | 'expired', item }

export const ACTION_WINDOW_DAYS = 7; // matches the backend (scoring.windowDays)

export const ACTION_LABELS = {
  followUp: 'Follow-up',
  deadline: 'Application deadline',
};

/** The dashboard list: overdue, then today, then upcoming (never expired deadlines). Sections arrive sorted. */
export function dashboardActions(classified, limit = 5) {
  return [...classified.overdue, ...classified.today, ...classified.upcoming].slice(0, limit);
}

const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** "Overdue by 3 days", "Due today", "In 2 days", "Deadline passed 4 days ago". */
export function relativeLabel(action) {
  const { daysUntil, type, bucket } = action;
  if (bucket === 'expired') return `Passed ${days(-daysUntil)} ago`;
  if (daysUntil < 0) return `Overdue by ${days(-daysUntil)}`;
  if (daysUntil === 0) return type === 'deadline' ? 'Deadline today' : 'Due today';
  return daysUntil === 1 ? 'Tomorrow' : `In ${days(daysUntil)}`;
}

/** "YYYY-MM-DD" plus n calendar days (pure date arithmetic in UTC, so no time zone can shift it). */
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
