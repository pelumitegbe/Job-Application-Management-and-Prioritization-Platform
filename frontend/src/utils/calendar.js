// Month-grid helpers for the calendar. Everything works on calendar dates
// ("YYYY-MM-DD") using UTC arithmetic, which has no daylight saving, so a
// date never shifts and every grid day is exactly one calendar day. Which day
// is "today" comes from the backend's reference date for the user's saved time
// zone (or the same rule in utils/timezone.js before data has loaded).

import { buildActions } from './actions';

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n) => String(n).padStart(2, '0');

/** "2026-12-15" -> { year: 2026, month: 12, day: 15 } */
export function parseYmd(ymd) {
  const [year, month, day] = ymd.split('-').map(Number);
  return { year, month, day };
}

export function toYmd(year, month, day) {
  // Date.UTC normalises overflow (month 13 -> January of the next year, day 0 -> last day of the previous month).
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

export const monthKey = (year, month) => `${year}-${pad(month)}`;

/** Days in a month, including February 29 in leap years. */
export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Moves { year, month } by `delta` months across year boundaries. */
export function shiftMonth({ year, month }, delta) {
  const zeroBased = year * 12 + (month - 1) + delta;
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 };
}

/** Weekday of a date, 0 = Sunday. */
export function weekdayOf(ymd) {
  const { year, month, day } = parseYmd(ymd);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * The weeks shown for a month (Sunday first): every day of the month plus the
 * leading and trailing days that complete the first and last weeks. 4–6 rows.
 * Each day: { date: "YYYY-MM-DD", day, inMonth }.
 */
export function monthGrid(year, month) {
  const first = toYmd(year, month, 1);
  const lead = weekdayOf(first);
  const total = daysInMonth(year, month);
  const cells = Math.ceil((lead + total) / 7) * 7;
  const weeks = [];
  for (let i = 0; i < cells; i += 1) {
    const date = toYmd(year, month, 1 - lead + i);
    const { month: m, day } = parseYmd(date);
    if (i % 7 === 0) weeks.push([]);
    weeks[weeks.length - 1].push({ date, day, inMonth: m === month });
  }
  return weeks;
}

export function formatMonthYear(year, month) {
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function formatLongDate(ymd) {
  const { year, month, day } = parseYmd(ymd);
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * Calendar events from the backend ranking, reusing the Action Center rules
 * (buildActions): follow-ups for every non-rejected application, deadlines
 * for Saved applications only, any distance in the future or past. Each event
 * keeps the backend's day count and bucket; `date` is the stored calendar date.
 */
export function buildCalendarEvents(items) {
  return buildActions(items).map((action) => ({ ...action, day: action.date.slice(0, 10) }));
}

export const EVENT_FILTERS = [
  { value: 'all', label: 'All events' },
  { value: 'deadline', label: 'Application deadlines' },
  { value: 'followUp', label: 'Follow-ups' },
];

export function filterEvents(events, filter) {
  return filter === 'all' ? events : events.filter((event) => event.type === filter);
}

// Within a day: overdue and today first, deadlines before follow-ups, then priority rank.
const BUCKET_ORDER = { overdue: 0, today: 1, upcoming: 2, later: 3, expired: 4 };
function compareEvents(a, b) {
  return (
    BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] ||
    (a.type === b.type ? 0 : a.type === 'deadline' ? -1 : 1) ||
    (a.item.rank ?? 0) - (b.item.rank ?? 0)
  );
}

/** Map of "YYYY-MM-DD" -> sorted events. */
export function groupEventsByDay(events) {
  const byDay = new Map();
  for (const event of events) {
    if (!byDay.has(event.day)) byDay.set(event.day, []);
    byDay.get(event.day).push(event);
  }
  for (const list of byDay.values()) list.sort(compareEvents);
  return byDay;
}

/** Events in one month, for the per-filter counts. */
export function eventsInMonth(events, year, month) {
  const prefix = `${monthKey(year, month)}-`;
  return events.filter((event) => event.day.startsWith(prefix));
}
