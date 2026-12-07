// Month-grid helpers for the calendar. Everything works on calendar dates
// ("YYYY-MM-DD") using UTC arithmetic, which has no daylight saving, so a
// date never shifts and every grid day is exactly one calendar day. Which day
// is "today" comes from the backend's reference date for the user's saved time
// zone (or the same rule in utils/timezone.js before data has loaded).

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

export const EVENT_FILTERS = [
  { value: 'all', label: 'All events', shortLabel: 'All' },
  { value: 'deadline', label: 'Application deadlines', shortLabel: 'Deadlines' },
  { value: 'followUp', label: 'Follow-ups', shortLabel: 'Follow-ups' },
];

export function filterEvents(events, filter) {
  return filter === 'all' ? events : events.filter((event) => event.type === filter);
}

/**
 * Map of "YYYY-MM-DD" -> events, keeping the server's order (by day; within a
 * day overdue and today first, deadlines before follow-ups, then priority).
 */
export function groupEventsByDay(events) {
  const byDay = new Map();
  for (const event of events) {
    if (!byDay.has(event.day)) byDay.set(event.day, []);
    byDay.get(event.day).push(event);
  }
  return byDay;
}

/** Events in one month, for the per-filter counts. */
export function eventsInMonth(events, year, month) {
  const prefix = `${monthKey(year, month)}-`;
  return events.filter((event) => event.day.startsWith(prefix));
}
