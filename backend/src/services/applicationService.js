const mongoose = require('mongoose');
const JobApplication = require('../models/JobApplication');
const { APPLICATION_STATUSES } = require('../models/JobApplication');
const User = require('../models/User');
const { createHttpError } = require('../utils/httpError');
const { scoreApplication, comparePriority } = require('./priorityScoring');
const { ACTION_SECTIONS, ACTION_WINDOW_DAYS, actionsForApplication, classifyActions, compareCalendarEvents } = require('./actionRules');
const { referenceDateFor } = require('../utils/timezone');

const FORMULA = 'P = 0.40D + 0.25F + 0.20S + 0.15I';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// The only fields the priority engine reads. Ranking loads just these for every
// application, then loads complete documents for the requested page only.
const SCORING_FIELDS = 'status deadline followUpDate interestLevel';

function paginationFor(total, page, limit) {
  const totalPages = Math.ceil(total / limit);
  return { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 };
}

/** The same JSON shape as the model's toJSON, for documents loaded with .lean(). */
function toClientApplication(doc) {
  const { _id, __v, user, ...rest } = doc;
  return { ...rest, id: _id.toString(), user: user.toString() };
}

/** Scores lean scoring-field documents; each result has `id` and `priority`. */
function scoreAll(docs, referenceDate) {
  return docs.map((doc) => {
    const application = { ...doc, id: doc._id.toString() };
    return { ...application, priority: scoreApplication(application, referenceDate) };
  });
}

/**
 * Loads complete documents (owner-scoped) for `ids` and returns them in the
 * same order, each merged with the `extra` fields computed for it. Documents
 * deleted in the meantime are skipped. `omitNotes` keeps list payloads small;
 * the details view always loads the full record by id.
 */
async function loadInOrder(userId, ids, extraById, { omitNotes = false } = {}) {
  if (!ids.length) return [];
  const query = JobApplication.find({ _id: { $in: ids }, user: userId }).lean();
  if (omitNotes) query.select('-notes');
  const byId = new Map((await query).map((doc) => [doc._id.toString(), toClientApplication(doc)]));
  return ids.filter((id) => byId.has(id)).map((id) => ({ ...byId.get(id), ...extraById.get(id) }));
}

function scoringMeta(referenceDate, timezone, extra = {}) {
  return { formula: FORMULA, referenceDate: referenceDate.toISOString().slice(0, 10), timezone, ...extra };
}

// Every query below includes `user: userId`, so ownership is enforced by the
// database query itself. A missing record and another user's record are
// indistinguishable to the client: both produce this 404.
function notFoundError() {
  return createHttpError(404, 'Application not found.');
}

function ownedBy(userId, applicationId) {
  return { _id: applicationId, user: userId };
}

async function createApplication(userId, data) {
  // A token can outlive its account; don't create records for deleted users.
  if (!(await User.exists({ _id: userId }))) {
    throw createHttpError(401, 'User account no longer exists.');
  }

  // `user` is set last so it can never be overridden by `data`.
  const application = await JobApplication.create({ ...data, user: userId });
  return application.toJSON();
}

async function listApplications(userId, { page, limit }) {
  const filter = { user: userId };

  const [applications, total] = await Promise.all([
    JobApplication.find(filter)
      .sort({ createdAt: -1, _id: -1 }) // _id breaks ties so pages are stable
      .skip((page - 1) * limit)
      .limit(limit),
    JobApplication.countDocuments(filter),
  ]);

  return {
    applications: applications.map((application) => application.toJSON()),
    pagination: paginationFor(total, page, limit),
  };
}

/**
 * GET /api/applications/stats: counts over every one of the user's applications,
 * computed by the database ($group by status), so no records are transferred.
 * Definitions (unchanged from the dashboard):
 *   total       every application
 *   inProgress  Applied + Interviewing (submitted, awaiting an outcome)
 *   interviews  Interviewing
 *   offers      Offer
 */
async function getApplicationStats(userId) {
  const groups = await JobApplication.aggregate([
    // aggregate() does not cast like find(), so the owner id is cast explicitly.
    { $match: { user: new mongoose.Types.ObjectId(userId) } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const byStatus = Object.fromEntries(APPLICATION_STATUSES.map((status) => [status, 0]));
  let total = 0;
  for (const { _id: status, count } of groups) {
    total += count;
    if (Object.hasOwn(byStatus, status)) byStatus[status] = count;
  }
  return {
    total,
    inProgress: byStatus.Applied + byStatus.Interviewing,
    interviews: byStatus.Interviewing,
    offers: byStatus.Offer,
    byStatus,
  };
}

async function getApplication(userId, applicationId) {
  const application = await JobApplication.findOne(ownedBy(userId, applicationId));
  if (!application) throw notFoundError();
  return application.toJSON();
}

async function updateApplication(userId, applicationId, { set, unset }) {
  const update = {};
  if (Object.keys(set).length) update.$set = set;
  if (unset.length) update.$unset = Object.fromEntries(unset.map((field) => [field, 1]));

  const application = await JobApplication.findOneAndUpdate(ownedBy(userId, applicationId), update, {
    returnDocument: 'after',
    runValidators: true,
  });
  if (!application) throw notFoundError();
  return application.toJSON();
}

async function deleteApplication(userId, applicationId) {
  const { deletedCount } = await JobApplication.deleteOne(ownedBy(userId, applicationId));
  if (deletedCount === 0) throw notFoundError();
}

/**
 * Summary figures for the Priorities page, over every non-rejected application
 * (independent of the category/status filters):
 *   actionable          every non-rejected application
 *   highPriority        category High or Critical
 *   overdueFollowUps    follow-up date before today
 *   upcomingDeadlines   Saved, applicable deadline 0–7 calendar days away
 */
function summarizePriorities(ranked) {
  const summary = { actionable: 0, highPriority: 0, overdueFollowUps: 0, upcomingDeadlines: 0 };
  for (const { status, priority } of ranked) {
    if (status === 'Rejected') continue;
    const { deadline, followUp } = priority.factors;
    summary.actionable += 1;
    if (priority.category === 'Critical' || priority.category === 'High') summary.highPriority += 1;
    if (followUp.overdue) summary.overdueFollowUps += 1;
    if (status === 'Saved' && deadline.applies && !deadline.expired && deadline.daysUntil !== null && deadline.daysUntil <= ACTION_WINDOW_DAYS) {
      summary.upcomingDeadlines += 1;
    }
  }
  return summary;
}

/**
 * Ranked applications for GET /api/applications/priorities, as of `now` in
 * `timezone` (an IANA name; "today" is the user's local calendar date).
 *
 * Scores change daily, so they are computed on every request and never stored.
 * Ranking must be global, so every eligible application is scored and sorted
 * BEFORE filtering and paging; only the scoring fields are loaded for that step
 * (no notes, URLs or text), and complete documents are loaded for the requested
 * page only. Each item gets `rank`, its 1-based position in the full ranking.
 *
 * Rejected applications always score 0 and every other application scores at
 * least 8 (stage ≥ 40 × 0.20), so rejected ones always rank last: the ranks of
 * non-rejected applications are the same whether or not rejected are included.
 *
 * Cost: one indexed query returning n small documents, O(n log n) scoring and
 * sorting in memory, one query for the page. See README "Scalability limits".
 */
async function getPrioritizedApplications(userId, { page, limit, includeRejected, category = null, status = null }, { now, timezone }) {
  const referenceDate = referenceDateFor(now, timezone);
  const filter = { user: userId };
  if (!includeRejected) filter.status = { $ne: 'Rejected' };

  const ranked = scoreAll(await JobApplication.find(filter).select(SCORING_FIELDS).lean(), referenceDate).sort(comparePriority);
  ranked.forEach((item, index) => {
    item.rank = index + 1;
  });

  const matching = ranked.filter((item) => (!category || item.priority.category === category) && (!status || item.status === status));
  const pageItems = matching.slice((page - 1) * limit, page * limit);
  const extra = new Map(pageItems.map((item) => [item.id, { priority: item.priority, rank: item.rank }]));
  // Lets the client tell "no applications at all" from "nothing matches": an
  // account with only rejected applications has an empty default ranking.
  const hasApplications = ranked.length > 0 || (!includeRejected && Boolean(await JobApplication.exists({ user: userId, status: 'Rejected' })));

  return {
    applications: await loadInOrder(userId, pageItems.map((item) => item.id), extra),
    pagination: paginationFor(matching.length, page, limit),
    hasApplications,
    summary: summarizePriorities(ranked),
    filters: { category, status, includeRejected },
    scoring: scoringMeta(referenceDate, timezone, { includeRejected }),
  };
}

/** The public shape of one action/event: the application without its notes. */
function toClientAction(action, application, extra = {}) {
  return { key: action.key, type: action.type, date: action.date, ...extra, daysUntil: action.daysUntil, bucket: action.bucket, application };
}

/**
 * GET /api/applications/actions: the Action Center sections (overdue, today,
 * upcoming, expired) with exact summary counts over every application.
 *
 * Only applications that can produce an action are read: non-rejected, with a
 * follow-up on or before the end of the 7-day window, or Saved with a deadline
 * on or before it ("later" items are never loaded). Each section is paged
 * separately: by default page 1 of every section; with `section`, one page of
 * that section only. Summary counts always cover every section in full.
 */
async function getActions(userId, { limit, section = null, page = 1 }, { now, timezone }) {
  const referenceDate = referenceDateFor(now, timezone);
  // Exclusive bound: the start of the 8th day, so a date stored with a time of day still counts.
  const windowEnd = new Date(referenceDate.getTime() + (ACTION_WINDOW_DAYS + 1) * MS_PER_DAY);
  const docs = await JobApplication.find({
    user: userId,
    status: { $ne: 'Rejected' },
    $or: [{ followUpDate: { $lt: windowEnd } }, { status: 'Saved', deadline: { $lt: windowEnd } }],
  })
    .select(SCORING_FIELDS)
    .lean();

  const sections = classifyActions(scoreAll(docs, referenceDate).flatMap(actionsForApplication));
  const summary = Object.fromEntries(ACTION_SECTIONS.map((id) => [id, sections[id].length]));

  const pageNumber = section ? page : 1;
  const pages = (section ? [section] : ACTION_SECTIONS).map((id) => ({
    id,
    actions: sections[id].slice((pageNumber - 1) * limit, pageNumber * limit),
    pagination: paginationFor(sections[id].length, pageNumber, limit),
  }));

  const shown = pages.flatMap((p) => p.actions);
  const ids = [...new Set(shown.map((action) => action.application.id))];
  const extra = new Map(shown.map((action) => [action.application.id, { priority: action.application.priority }]));
  const applications = new Map((await loadInOrder(userId, ids, extra, { omitNotes: true })).map((a) => [a.id, a]));

  return {
    summary,
    sections: Object.fromEntries(
      pages.map(({ id, actions, pagination }) => [
        id,
        {
          actions: actions.filter((a) => applications.has(a.application.id)).map((a) => toClientAction(a, applications.get(a.application.id))),
          pagination,
        },
      ])
    ),
    scoring: scoringMeta(referenceDate, timezone, { windowDays: ACTION_WINDOW_DAYS }),
  };
}

const ymd = (date) => date.toISOString().slice(0, 10);

/**
 * GET /api/applications/calendar?from&to: deadline and follow-up events whose
 * calendar date falls in [from, to] (inclusive, "YYYY-MM-DD"), using the same
 * rules as the Action Center plus "later" events. Only applications with a
 * date in the range are read. `hasEvents` says whether the user has any event
 * at all (for the "nothing yet" hint), checked only when the range is empty.
 */
async function getCalendarEvents(userId, { from, to }, { now, timezone }) {
  const referenceDate = referenceDateFor(now, timezone);
  const inRange = { $gte: from, $lt: new Date(to.getTime() + MS_PER_DAY) };
  const notRejected = { $ne: 'Rejected' };
  const docs = await JobApplication.find({
    user: userId,
    status: notRejected,
    $or: [{ followUpDate: inRange }, { status: 'Saved', deadline: inRange }],
  })
    .select('-notes')
    .lean();

  const [fromDay, toDay] = [ymd(from), ymd(to)];
  const events = docs
    .flatMap((doc) => {
      const application = toClientApplication(doc);
      return actionsForApplication({ ...application, priority: scoreApplication(application, referenceDate) });
    })
    .map((action) => ({ ...action, day: ymd(action.date) }))
    .filter((event) => event.day >= fromDay && event.day <= toDay)
    .sort(compareCalendarEvents);

  const hasEvents =
    events.length > 0 ||
    Boolean(
      await JobApplication.exists({
        user: userId,
        status: notRejected,
        $or: [{ followUpDate: { $ne: null } }, { status: 'Saved', deadline: { $ne: null } }],
      })
    );

  return {
    events: events.map((event) => toClientAction(event, event.application, { day: event.day })),
    range: { from: fromDay, to: toDay },
    hasEvents,
    scoring: scoringMeta(referenceDate, timezone),
  };
}

module.exports = {
  createApplication,
  getApplicationStats,
  getPrioritizedApplications,
  getActions,
  getCalendarEvents,
  listApplications,
  getApplication,
  updateApplication,
  deleteApplication,
};
