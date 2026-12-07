const {
  validateCreateApplication,
  validateUpdateApplication,
  validateObjectId,
  validatePagination,
  validatePriorityQuery,
  validateActionsQuery,
  validateCalendarQuery,
  validateNoQuery,
} = require('../validators/applicationValidators');
const applicationService = require('../services/applicationService');
const authService = require('../services/authService');
const { createHttpError, createValidationError } = require('../utils/httpError');

// All handlers run after the `authenticate` middleware, so req.auth.userId is
// the verified owner. The owner is never read from the body, query or params.

function validated(result) {
  if (result.errors.length) throw createValidationError(result);
  return result.value;
}

/** Scoring context: "now" in the signed-in user's own time zone (UTC by default). */
async function scoringContext(userId) {
  const timezone = await authService.getUserTimeZone(userId);
  if (!timezone) throw createHttpError(401, 'User account no longer exists.');
  return { now: new Date(), timezone };
}

async function create(req, res) {
  const data = validated(validateCreateApplication(req.body));
  const application = await applicationService.createApplication(req.auth.userId, data);
  res.status(201).json({ application });
}

async function list(req, res) {
  const pagination = validated(validatePagination(req.query));
  const result = await applicationService.listApplications(req.auth.userId, pagination);
  res.status(200).json(result);
}

// Dashboard statistics, counted by the database over every application.
async function stats(req, res) {
  validated(validateNoQuery(req.query));
  const result = await applicationService.getApplicationStats(req.auth.userId);
  res.status(200).json({ stats: result });
}

// Ranked by priority score, recalculated as of "now" on every request.
async function priorities(req, res) {
  const query = validated(validatePriorityQuery(req.query));
  const result = await applicationService.getPrioritizedApplications(req.auth.userId, query, await scoringContext(req.auth.userId));
  res.status(200).json(result);
}

// Action Center sections and summary counts.
async function actions(req, res) {
  const query = validated(validateActionsQuery(req.query));
  const result = await applicationService.getActions(req.auth.userId, query, await scoringContext(req.auth.userId));
  res.status(200).json(result);
}

// Calendar events for one visible date range.
async function calendar(req, res) {
  const range = validated(validateCalendarQuery(req.query));
  const result = await applicationService.getCalendarEvents(req.auth.userId, range, await scoringContext(req.auth.userId));
  res.status(200).json(result);
}

async function getOne(req, res) {
  const id = validated(validateObjectId(req.params.id));
  const application = await applicationService.getApplication(req.auth.userId, id);
  res.status(200).json({ application });
}

async function update(req, res) {
  const id = validated(validateObjectId(req.params.id));
  const changes = validated(validateUpdateApplication(req.body));
  const application = await applicationService.updateApplication(req.auth.userId, id, changes);
  res.status(200).json({ application });
}

async function remove(req, res) {
  const id = validated(validateObjectId(req.params.id));
  await applicationService.deleteApplication(req.auth.userId, id);
  res.status(204).end();
}

module.exports = { create, list, stats, priorities, actions, calendar, getOne, update, remove };
