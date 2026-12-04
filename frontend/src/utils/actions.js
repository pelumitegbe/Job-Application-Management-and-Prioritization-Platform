// Action Center classification. Every number used here comes from the backend's
// priority data, which is computed for "today" in the user's saved time zone:
//   priority.factors.followUp.daysUntil / overdue
//   priority.factors.deadline.daysUntil / applies / expired
// So nothing is recalculated in the browser, and the browser's own time zone
// never decides what "today" is.

export const ACTION_WINDOW_DAYS = 7;

export const ACTION_LABELS = {
  followUp: 'Follow-up',
  deadline: 'Application deadline',
};

/**
 * One action per (application, type):
 *   follow-up  any non-rejected application with a follow-up date;
 *   deadline   a Saved application with a deadline (deadlines stop mattering
 *              once the application has been submitted).
 * Each action gets one bucket:
 *   overdue   follow-up before today
 *   today     follow-up or deadline today
 *   upcoming  follow-up or deadline in 1–7 calendar days
 *   expired   deadline before today (missed, not an active deadline)
 *   later     more than 7 days away (not shown)
 */
export function buildActions(items) {
  const actions = [];
  for (const item of items) {
    if (item.status === 'Rejected') continue;
    const { followUp, deadline } = item.priority.factors;
    if (followUp.daysUntil !== null && followUp.daysUntil !== undefined && item.followUpDate) {
      actions.push({ key: `${item.id}:followUp`, type: 'followUp', item, date: item.followUpDate, daysUntil: followUp.daysUntil, bucket: bucketFor(followUp.daysUntil, 'overdue') });
    }
    if (item.status === 'Saved' && deadline.applies && deadline.daysUntil !== null && deadline.daysUntil !== undefined && item.deadline) {
      actions.push({ key: `${item.id}:deadline`, type: 'deadline', item, date: item.deadline, daysUntil: deadline.daysUntil, bucket: bucketFor(deadline.daysUntil, 'expired') });
    }
  }
  return actions;
}

function bucketFor(daysUntil, pastBucket) {
  if (daysUntil < 0) return pastBucket;
  if (daysUntil === 0) return 'today';
  if (daysUntil <= ACTION_WINDOW_DAYS) return 'upcoming';
  return 'later';
}

const byRank = (a, b) => (a.item.rank ?? 0) - (b.item.rank ?? 0);
const deadlineFirst = (a, b) => (a.type === b.type ? 0 : a.type === 'deadline' ? -1 : 1);

/** Groups and sorts actions for the Action Center, with the summary counts. */
export function classifyActions(items) {
  const actions = buildActions(items);
  const pick = (bucket) => actions.filter((a) => a.bucket === bucket);

  // Most overdue first; ties by priority rank.
  const overdue = pick('overdue').sort((a, b) => a.daysUntil - b.daysUntil || byRank(a, b));
  // Deadlines first (they can't slip), then by priority rank.
  const today = pick('today').sort((a, b) => deadlineFirst(a, b) || byRank(a, b));
  // Chronological; same day: deadline first, then rank.
  const upcoming = pick('upcoming').sort((a, b) => a.daysUntil - b.daysUntil || deadlineFirst(a, b) || byRank(a, b));
  // Most recently missed first.
  const expired = pick('expired').sort((a, b) => b.daysUntil - a.daysUntil || byRank(a, b));

  return {
    overdue,
    today,
    upcoming,
    expired,
    summary: { overdue: overdue.length, today: today.length, upcoming: upcoming.length, expired: expired.length },
  };
}

/** The dashboard list: overdue, then today, then upcoming (never expired deadlines). */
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
