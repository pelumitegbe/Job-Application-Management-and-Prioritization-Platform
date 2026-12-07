// A fake of the backend's aggregated read endpoints for component tests:
//   GET /api/applications/stats
//   GET /api/applications/priorities   (rank, then filter, then page; summary; hasApplications)
//   GET /api/applications/actions      (sections, summary, per-section pages)
//   GET /api/applications/calendar     (events inside ?from..?to)
// It follows the backend contracts (backend/src/services/applicationService.js
// and actionRules.js) so tests exercise the real request/response shapes.
// Fixture items carry their own `priority` (scores are fixture values; the
// frontend never computes them). Ranking order is the fixture order, with
// rejected applications last, like the backend.

import { jsonResponse } from './helpers';

export const FORMULA = 'P = 0.40D + 0.25F + 0.20S + 0.15I';
export const ACTION_WINDOW_DAYS = 7;
const SECTIONS = ['overdue', 'today', 'upcoming', 'expired'];
const BUCKET_ORDER = { overdue: 0, today: 1, upcoming: 2, later: 3, expired: 4 };

export function paginationFor(total, page, limit) {
  const totalPages = Math.ceil(total / limit);
  return { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 };
}

function bucketFor(daysUntil, pastBucket) {
  if (daysUntil < 0) return pastBucket;
  if (daysUntil === 0) return 'today';
  if (daysUntil <= ACTION_WINDOW_DAYS) return 'upcoming';
  return 'later';
}

/** The backend's action rules: follow-ups for non-rejected, deadlines for Saved only. */
export function actionsFor(item) {
  if (item.status === 'Rejected') return [];
  const out = [];
  const { followUp, deadline } = item.priority.factors;
  if (item.followUpDate && followUp.daysUntil !== null && followUp.daysUntil !== undefined) {
    out.push({ key: `${item.id}:followUp`, type: 'followUp', date: item.followUpDate, daysUntil: followUp.daysUntil, bucket: bucketFor(followUp.daysUntil, 'overdue'), item });
  }
  if (item.status === 'Saved' && deadline.applies && item.deadline && deadline.daysUntil !== null && deadline.daysUntil !== undefined) {
    out.push({ key: `${item.id}:deadline`, type: 'deadline', date: item.deadline, daysUntil: deadline.daysUntil, bucket: bucketFor(deadline.daysUntil, 'expired'), item });
  }
  return out;
}

const byRank = (a, b) => a.item.rank - b.item.rank;
const deadlineFirst = (a, b) => (a.type === b.type ? 0 : a.type === 'deadline' ? -1 : 1);

function classify(actions) {
  const pick = (bucket) => actions.filter((a) => a.bucket === bucket);
  return {
    overdue: pick('overdue').sort((a, b) => a.daysUntil - b.daysUntil || byRank(a, b)),
    today: pick('today').sort((a, b) => deadlineFirst(a, b) || byRank(a, b)),
    upcoming: pick('upcoming').sort((a, b) => a.daysUntil - b.daysUntil || deadlineFirst(a, b) || byRank(a, b)),
    expired: pick('expired').sort((a, b) => b.daysUntil - a.daysUntil || byRank(a, b)),
  };
}

// The server sends the application as `application` (without notes), with `priority`.
function toWire({ item, ...action }) {
  const { rank: _rank, notes: _notes, ...application } = item;
  return { ...action, application };
}

/**
 * Routes for the read endpoints. `scoredItems(referenceDate)` returns every
 * application of the signed-in user, scored for that date, in rank order.
 * `reference()` and `timezone()` give the scoring date and zone. Every request
 * is recorded in `calls` as "<endpoint> <referenceDate> <timezone> <query>".
 */
export function readRoutes({ scoredItems, reference, timezone, calls = [] }) {
  const scoring = (extra = {}) => ({ formula: FORMULA, referenceDate: reference(), timezone: timezone(), ...extra });
  const ranked = () => {
    const items = scoredItems(reference());
    return [...items.filter((a) => a.status !== 'Rejected'), ...items.filter((a) => a.status === 'Rejected')].map((a, i) => ({ ...a, rank: i + 1 }));
  };
  const record = (name, url) => calls.push(`${name} ${reference()} ${timezone()} ${new URL(url).searchParams}`.trim());

  return {
    'GET /api/applications/stats': ({ url }) => {
      record('stats', url);
      const items = scoredItems(reference());
      const by = (s) => items.filter((a) => a.status === s).length;
      return jsonResponse(200, {
        stats: {
          total: items.length,
          inProgress: by('Applied') + by('Interviewing'),
          interviews: by('Interviewing'),
          offers: by('Offer'),
          byStatus: Object.fromEntries(['Saved', 'Applied', 'Interviewing', 'Offer', 'Rejected'].map((s) => [s, by(s)])),
        },
      });
    },

    'GET /api/applications/priorities': ({ url }) => {
      record('priorities', url);
      const params = new URL(url).searchParams;
      const page = Number(params.get('page') || 1);
      const limit = Number(params.get('limit') || 20);
      const includeRejected = params.get('includeRejected') === 'true';
      const category = params.get('category');
      const status = params.get('status');
      const all = ranked();
      const eligible = all.filter((a) => includeRejected || a.status !== 'Rejected');
      const matching = eligible.filter((a) => (!category || a.priority.category === category) && (!status || a.status === status));
      const actionable = all.filter((a) => a.status !== 'Rejected');
      return jsonResponse(200, {
        applications: matching.slice((page - 1) * limit, page * limit),
        pagination: paginationFor(matching.length, page, limit),
        hasApplications: all.length > 0,
        summary: {
          actionable: actionable.length,
          highPriority: actionable.filter((a) => a.priority.category === 'High' || a.priority.category === 'Critical').length,
          overdueFollowUps: actionable.filter((a) => a.priority.factors.followUp.overdue).length,
          upcomingDeadlines: actionable.filter((a) => {
            const d = a.priority.factors.deadline;
            return a.status === 'Saved' && d.applies && !d.expired && d.daysUntil !== null && d.daysUntil <= ACTION_WINDOW_DAYS;
          }).length,
        },
        filters: { category, status, includeRejected },
        scoring: scoring({ includeRejected }),
      });
    },

    'GET /api/applications/actions': ({ url }) => {
      record('actions', url);
      const params = new URL(url).searchParams;
      const limit = Number(params.get('limit') || 20);
      const section = params.get('section');
      const page = section ? Number(params.get('page') || 1) : 1;
      const sections = classify(ranked().flatMap(actionsFor));
      const ids = section ? [section] : SECTIONS;
      return jsonResponse(200, {
        summary: Object.fromEntries(SECTIONS.map((id) => [id, sections[id].length])),
        sections: Object.fromEntries(
          ids.map((id) => [id, { actions: sections[id].slice((page - 1) * limit, page * limit).map(toWire), pagination: paginationFor(sections[id].length, page, limit) }])
        ),
        scoring: scoring({ windowDays: ACTION_WINDOW_DAYS }),
      });
    },

    'GET /api/applications/calendar': ({ url }) => {
      record('calendar', url);
      const params = new URL(url).searchParams;
      const from = params.get('from');
      const to = params.get('to');
      const all = ranked().flatMap(actionsFor).map((a) => ({ ...a, day: a.date.slice(0, 10) }));
      const events = all
        .filter((e) => e.day >= from && e.day <= to)
        .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] || deadlineFirst(a, b) || byRank(a, b));
      return jsonResponse(200, { events: events.map(toWire), range: { from, to }, hasEvents: all.length > 0, scoring: scoring() });
    },
  };
}
