// Job application API calls. Response shapes follow the backend contract:
//   GET  /api/applications?page&limit -> 200 { applications: [...], pagination: { page, limit, total, totalPages, hasNextPage, hasPrevPage } }
//   POST /api/applications            -> 201 { application }
// Both require the Bearer token, which apiRequest adds automatically.

import { ApiError, apiRequest } from './api';
import { notifyApplicationsChanged } from './applicationEvents';

function unexpectedResponse() {
  return new ApiError(200, 'The server returned an unexpected response.');
}

function isValidPagination(p) {
  return (
    p &&
    ['page', 'limit', 'total', 'totalPages'].every((key) => Number.isInteger(p[key])) &&
    typeof p.hasNextPage === 'boolean' &&
    typeof p.hasPrevPage === 'boolean'
  );
}

export async function listApplications({ page = 1, limit, signal } = {}) {
  const params = new URLSearchParams({ page: String(page) });
  if (limit) params.set('limit', String(limit));

  const data = await apiRequest(`/api/applications?${params}`, { signal });
  if (!data || !Array.isArray(data.applications) || !isValidPagination(data.pagination)) {
    throw unexpectedResponse();
  }
  return { applications: data.applications, pagination: data.pagination };
}

/** `data` must already use the backend's field names; empty optional fields should be omitted. */
export async function createApplication(data) {
  const application = requireApplication(await apiRequest('/api/applications', { method: 'POST', body: data }));
  notifyApplicationsChanged({ type: 'created', id: application.id });
  return application;
}

//   GET    /api/applications/:id -> 200 { application }   (404 if missing or owned by someone else)
//   PATCH  /api/applications/:id -> 200 { application }   (partial update; null/"" clears optional fields)
//   DELETE /api/applications/:id -> 204 (no body)

function requireApplication(result) {
  if (!result || typeof result.application !== 'object' || result.application === null) throw unexpectedResponse();
  return result.application;
}

export async function getApplication(id, { signal } = {}) {
  return requireApplication(await apiRequest(`/api/applications/${encodeURIComponent(id)}`, { signal }));
}

/** `changes` contains only the fields to update; optional fields set to null are cleared. */
export async function updateApplication(id, changes) {
  const application = requireApplication(await apiRequest(`/api/applications/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes }));
  notifyApplicationsChanged({ type: 'updated', id });
  return application;
}

export async function deleteApplication(id) {
  await apiRequest(`/api/applications/${encodeURIComponent(id)}`, { method: 'DELETE' });
  notifyApplicationsChanged({ type: 'deleted', id });
}

// ---------------------------------------------------------------------------
// Aggregated read endpoints. The backend computes counts, rankings and action
// classifications over the user's complete dataset, so the browser never
// downloads every application to derive them.
// ---------------------------------------------------------------------------

const isCount = (n) => Number.isInteger(n) && n >= 0;

//   GET /api/applications/stats -> 200 { stats: { total, inProgress, interviews, offers, byStatus } }
export async function getApplicationStats({ signal } = {}) {
  const data = await apiRequest('/api/applications/stats', { signal });
  const stats = data?.stats;
  if (!stats || !['total', 'inProgress', 'interviews', 'offers'].every((key) => isCount(stats[key]))) throw unexpectedResponse();
  return stats;
}

//   GET /api/applications/priorities?page&limit&includeRejected&category&status
//     -> 200 { applications: [{ ...application, priority, rank }], pagination, hasApplications, summary, filters, scoring }
// Ranking happens on the server over every application; filters and pages are
// applied afterwards, so `rank` is always the global position.
function isValidPriorityPage(data) {
  return (
    data &&
    Array.isArray(data.applications) &&
    isValidPagination(data.pagination) &&
    data.summary &&
    data.applications.every((a) => a && a.priority && Number.isInteger(a.priority.score) && typeof a.priority.category === 'string')
  );
}

export async function getPriorities({ page = 1, limit, includeRejected = false, category, status, signal } = {}) {
  const params = new URLSearchParams({ page: String(page) });
  if (limit) params.set('limit', String(limit));
  if (includeRejected) params.set('includeRejected', 'true');
  if (category) params.set('category', category);
  if (status) params.set('status', status);
  const data = await apiRequest(`/api/applications/priorities?${params}`, { signal });
  if (!isValidPriorityPage(data)) throw unexpectedResponse();
  return data;
}

// The server sends each action's application as `application`; components use `item`.
const toAction = ({ application, ...action }) => ({ ...action, item: application });
const isValidAction = (a) => a && typeof a.key === 'string' && typeof a.type === 'string' && typeof a.bucket === 'string' && a.application?.priority;

export const ACTION_SECTIONS = ['overdue', 'today', 'upcoming', 'expired'];

//   GET /api/applications/actions?limit[&section&page]
//     -> 200 { summary: { overdue, today, upcoming, expired }, sections: { id: { actions, pagination } }, scoring }
// Without `section`: page 1 of every section. With it: one page of that section.
export async function getActions({ limit, section, page, signal } = {}) {
  const params = new URLSearchParams();
  if (limit) params.set('limit', String(limit));
  if (section) params.set('section', section);
  if (section && page) params.set('page', String(page));
  const query = params.toString();
  const data = await apiRequest(`/api/applications/actions${query ? `?${query}` : ''}`, { signal });
  const sections = data?.sections;
  if (!data?.summary || !sections || !Object.values(sections).every((s) => Array.isArray(s?.actions) && s.actions.every(isValidAction) && isValidPagination(s.pagination))) {
    throw unexpectedResponse();
  }
  return {
    ...data,
    sections: Object.fromEntries(Object.entries(sections).map(([id, s]) => [id, { ...s, actions: s.actions.map(toAction) }])),
  };
}

//   GET /api/applications/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD   (inclusive, at most 92 days)
//     -> 200 { events: [{ key, type, date, day, daysUntil, bucket, application }], range, hasEvents, scoring }
export async function getCalendarEvents({ from, to, signal }) {
  const params = new URLSearchParams({ from, to });
  const data = await apiRequest(`/api/applications/calendar?${params}`, { signal });
  if (!data || !Array.isArray(data.events) || !data.events.every((e) => isValidAction(e) && typeof e.day === 'string') || !data.range) {
    throw unexpectedResponse();
  }
  return { ...data, events: data.events.map(toAction) };
}
