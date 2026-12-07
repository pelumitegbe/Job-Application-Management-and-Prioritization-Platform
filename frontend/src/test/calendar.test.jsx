import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { currentPath, jsonResponse, mockFetch, readStoredSession, renderApp, storeSession, testUser } from './helpers';
import {
  daysInMonth,
  filterEvents,
  groupEventsByDay,
  monthGrid,
  shiftMonth,
  weekdayOf,
} from '../utils/calendar';
import { calendarDateInTimeZone } from '../utils/timezone';
import { MIDNIGHT_GRACE_MS } from '../hooks/usePriorityAutoRefresh';
import { notifyApplicationsChanged } from '../services/applicationEvents';
import { visibleRange } from '../hooks/useCalendarEvents';
import { readRoutes } from './fakeReadApi';

const originalTz = process.env.TZ;
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  process.env.TZ = originalTz;
});

const DAY = 24 * 60 * 60 * 1000;
const iso = (ymd) => `${ymd}T00:00:00.000Z`;

// ---------------------------------------------------------------------------
// Fixtures in the backend's shape; daysUntil = stored calendar date minus the
// user's local date (what the real engine computes). Scores are given.
// ---------------------------------------------------------------------------
function scored(app, today) {
  const diff = (value) => (value ? Math.round((Date.parse(value) - Date.parse(iso(today))) / DAY) : null);
  const f = diff(app.followUpDate);
  const d = diff(app.deadline);
  const score = app.score ?? 50;
  const rejected = app.status === 'Rejected';
  const fExplain = f === null ? 'No follow-up date is set.' : f < 0 ? `Follow-up is overdue by ${-f} days.` : f === 0 ? 'Follow-up is due today.' : `Follow-up is due in ${f} days.`;
  const dExplain = d === null ? 'No application deadline is set.' : d < 0 ? `Application deadline has passed (${-d} days ago).` : d === 0 ? 'Application deadline is today.' : `Application deadline is in ${d} days.`;
  return {
    interestLevel: 3,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...app,
    priority: {
      score: rejected ? 0 : score,
      category: rejected ? 'No action' : score >= 75 ? 'Critical' : score >= 50 ? 'High' : score >= 25 ? 'Medium' : 'Low',
      rawScore: score,
      factors: {
        deadline: { score: 0, weight: 0.4, contribution: 0, explanation: dExplain, daysUntil: d, expired: d !== null && d < 0, applies: app.status === 'Saved' },
        followUp: { score: 0, weight: 0.25, contribution: 0, explanation: fExplain, daysUntil: f, overdue: f !== null && f < 0 },
        stage: { score: 60, weight: 0.2, contribution: 12, explanation: 'Stage.' },
        interest: { score: 60, weight: 0.15, contribution: 9, explanation: 'Interest.', level: 3 },
      },
      explanations: ['Stage.'],
      nextActionDate: null,
    },
  };
}

let seq = 0;
function app(fields) {
  seq += 1;
  return { id: fields.id ?? `app${seq}`, company: fields.company ?? `Company ${seq}`, position: fields.position ?? `Role ${seq}`, status: 'Applied', ...fields };
}

function createBackend({ apps = [], timezone = 'America/Chicago', timezoneSource = 'user' } = {}) {
  const state = { apps: apps.map((a) => ({ ...a })), timezone, timezoneSource, calls: [], patches: [] };
  state.routes = {
    'GET /api/auth/me': () => jsonResponse(200, { user: { ...testUser, timezone: state.timezone, timezoneSource: state.timezoneSource } }),
    'PATCH /api/auth/me': ({ body }) => {
      state.timezone = body.timezone;
      state.timezoneSource = 'user';
      return jsonResponse(200, { user: { ...testUser, timezone: state.timezone, timezoneSource: 'user' } });
    },
    'GET /api/applications': () => jsonResponse(200, { applications: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } }),
    ...readRoutes({
      scoredItems: (ref) => state.apps.map((a) => scored(a, ref)),
      reference: () => calendarDateInTimeZone(new Date(), state.timezone),
      timezone: () => state.timezone,
      calls: state.calls,
    }),
    'GET /api/applications/:id': ({ params }) => {
      const found = state.apps.find((a) => a.id === params.id);
      return found ? jsonResponse(200, { application: found }) : jsonResponse(404, { status: 'error', message: 'Application not found.' });
    },
    'PATCH /api/applications/:id': ({ params, body }) => {
      state.patches.push({ id: params.id, body });
      const found = state.apps.find((a) => a.id === params.id);
      if (!found) return jsonResponse(404, { status: 'error', message: 'Application not found.' });
      if (body.followUpDate === null) delete found.followUpDate;
      else if (body.followUpDate) found.followUpDate = iso(body.followUpDate);
      return jsonResponse(200, { application: found });
    },
  };
  return state;
}

/** Pins "now" (only Date is faked, so Testing Library's real timers keep working). */
function pinNow(instant) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(instant) });
}

function setup(backend, path = '/calendar') {
  storeSession();
  mockFetch(backend.routes);
  const user = userEvent.setup();
  const view = renderApp(path);
  return { user, ...view };
}

const NOW = '2026-12-01T18:00:00.000Z'; // Tue Dec 1 2026, 12:00 in Chicago

const day = (ymd) => screen.getByTestId('month-grid').querySelector(`[data-date="${ymd}"]`);
const previews = (ymd) => within(day(ymd)).queryAllByTestId('event-preview');
const monthLabel = () => screen.getByTestId('month-label').textContent;
const agendaCards = () => within(screen.getByTestId('day-agenda')).queryAllByTestId('action-card');

function sample() {
  return [
    app({ id: 'northwind', company: 'Northwind', position: 'Frontend Engineer', status: 'Saved', deadline: iso('2026-12-04'), followUpDate: iso('2026-12-04'), score: 70 }),
    app({ id: 'contoso', company: 'Contoso', position: 'Full-Stack Developer', status: 'Applied', followUpDate: iso('2026-11-30'), score: 46 }),
    app({ id: 'initech', company: 'Initech', position: 'Web Developer', status: 'Saved', deadline: iso('2026-11-29'), score: 14 }),
    app({ id: 'stark', company: 'Stark', position: 'JS Engineer', status: 'Applied', deadline: iso('2026-12-08') }), // not Saved: no deadline event
    app({ id: 'hooli', company: 'Hooli', position: 'Software Engineer', status: 'Rejected', followUpDate: iso('2026-12-08'), deadline: iso('2026-12-09') }),
    app({ id: 'later', company: 'Globex', position: 'UI Engineer', status: 'Saved', deadline: iso('2027-01-20') }), // beyond 7 days
    app({ id: 'leap', company: 'Leap Co', position: 'Engineer', status: 'Interviewing', followUpDate: iso('2028-02-29') }),
  ];
}

// ---------------------------------------------------------------------------
describe('calendar utilities', () => {
  test('December 2026: weeks start on Sunday, outside days are marked, Saturday ends each row', () => {
    const weeks = monthGrid(2026, 12);
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]).toEqual({ date: '2026-11-29', day: 29, inMonth: false });
    expect(weeks[0][2]).toEqual({ date: '2026-12-01', day: 1, inMonth: true }); // Dec 1 2026 is a Tuesday
    expect(weeks.at(-1).at(-1)).toEqual({ date: '2027-01-02', day: 2, inMonth: false });
    for (const week of weeks) week.forEach((cell, i) => expect(weekdayOf(cell.date)).toBe(i));
    expect(weeks.flat().filter((c) => c.inMonth)).toHaveLength(31);
  });

  test('month lengths and leap years', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => daysInMonth(2026, m))).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28); // century, not divisible by 400
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(monthGrid(2028, 2).flat().filter((c) => c.inMonth).at(-1).date).toBe('2028-02-29');
    expect(monthGrid(2026, 2)).toHaveLength(4); // Feb 2026 starts on Sunday: exactly four rows
    expect(monthGrid(2026, 8)).toHaveLength(6); // Aug 2026 starts on Saturday: six rows
  });

  test('month navigation across year boundaries', () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(shiftMonth({ year: 2026, month: 3 }, -15)).toEqual({ year: 2024, month: 12 });
    expect(shiftMonth({ year: 2026, month: 12 }, 25)).toEqual({ year: 2029, month: 1 });
  });

  test('the visible range covers the whole grid, neighbouring months\' days included', () => {
    expect(visibleRange(2026, 12)).toEqual({ from: '2026-11-29', to: '2027-01-02' });
    expect(visibleRange(2026, 2)).toEqual({ from: '2026-02-01', to: '2026-02-28' }); // four exact rows
    expect(visibleRange(2028, 2)).toEqual({ from: '2028-01-30', to: '2028-03-04' }); // leap year
  });

  test('grouping keeps the server order within a day; filters by type', () => {
    // Events are built and sorted by the backend (deadline before follow-up on the same day).
    const events = [
      { key: 'a:deadline', type: 'deadline', day: '2026-12-04' },
      { key: 'a:followUp', type: 'followUp', day: '2026-12-04' },
      { key: 'b:followUp', type: 'followUp', day: '2026-12-05' },
    ];
    expect(groupEventsByDay(events).get('2026-12-04').map((e) => e.key)).toEqual(['a:deadline', 'a:followUp']);
    expect(filterEvents(events, 'deadline').map((e) => e.key)).toEqual(['a:deadline']);
    expect(filterEvents(events, 'followUp').map((e) => e.key)).toEqual(['a:followUp', 'b:followUp']);
    expect(filterEvents(events, 'all')).toBe(events);
  });
});

// ---------------------------------------------------------------------------
describe('Calendar page', () => {
  test('requires authentication', async () => {
    const fetchMock = mockFetch({});
    renderApp('/calendar');
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('opens on the current month in the saved time zone, with weekday columns and today highlighted', async () => {
    pinNow(NOW);
    setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');
    expect(monthLabel()).toBe('December 2026');
    // Full weekday names are real (screen-reader-only) text, so the headers are not empty.
    const headers = within(screen.getByTestId('month-grid')).getAllByRole('columnheader');
    ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].forEach((name, i) => expect(headers[i]).toHaveAccessibleName(name));
    expect(day('2026-12-01')).toHaveAttribute('aria-current', 'date');
    expect(screen.getAllByRole('button', { current: 'date' })).toHaveLength(1);
    expect(day('2026-11-29')).toHaveAttribute('data-in-month', 'false');
    expect(day('2026-11-29')).toHaveClass('text-subtle-foreground');
    expect(day('2026-12-15')).toHaveAttribute('data-in-month', 'true');
    // The first row starts on Sunday Nov 29 (Dec 1 2026 is a Tuesday).
    const firstRow = within(screen.getByTestId('month-grid')).getAllByRole('row')[1];
    expect(within(firstRow).getAllByTestId('calendar-day').map((b) => b.dataset.date)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(screen.getByTestId('calendar-today')).toHaveTextContent('Today is Dec 1, 2026 in America/Chicago');
  });

  test('"today" follows the saved time zone, not the browser', async () => {
    // 2026-12-01T03:00Z: Nov 30 in Chicago (saved), already Dec 1 in Tokyo (the browser here).
    process.env.TZ = 'Asia/Tokyo';
    pinNow('2026-12-01T03:00:00.000Z');
    const { user } = setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');
    expect(monthLabel()).toBe('November 2026');
    expect(day('2026-11-30')).toHaveAttribute('aria-current', 'date');
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(monthLabel()).toBe('November 2026');
    expect(within(screen.getByTestId('day-agenda')).getByRole('heading', { level: 3 })).toHaveTextContent('Monday, November 30, 2026');
  });

  test('previous, next and Today; year boundaries; each month loads its visible range once', async () => {
    pinNow(NOW);
    const backend = createBackend({ apps: sample() });
    const { user } = setup(backend);
    await screen.findByTestId('month-grid');
    expect(backend.calls).toEqual(['calendar 2026-12-01 America/Chicago from=2026-11-29&to=2027-01-02']);

    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(monthLabel()).toBe('January 2027');
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(monthLabel()).toBe('November 2026');
    for (let i = 0; i < 14; i += 1) await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(monthLabel()).toBe('January 2028');
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(monthLabel()).toBe('February 2028');
    expect(day('2028-02-29')).toHaveAttribute('data-in-month', 'true'); // leap day
    await waitFor(() => expect(previews('2028-02-29').map((p) => p.textContent)).toEqual(['Leap Co']));
    expect(day('2028-03-01')).toHaveAttribute('data-in-month', 'false');
    expect(backend.calls.at(-1)).toBe('calendar 2026-12-01 America/Chicago from=2028-01-30&to=2028-03-04');
    // Every request is for one month's grid, and no month was requested twice.
    const ranges = backend.calls.map((c) => c.split(' ')[3]);
    expect(new Set(ranges).size).toBe(ranges.length);
    const requests = backend.calls.length;

    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(monthLabel()).toBe('December 2026');
    expect(day('2026-12-01')).toHaveAttribute('aria-current', 'date');
    expect(within(day('2026-12-04')).getAllByTestId('event-preview')).toHaveLength(2);
    expect(backend.calls.length).toBe(requests); // a month already loaded comes from the cache
  });

  test('events: deadline (orange), follow-up (blue), overdue (red), expired (gray), each with its own icon; exclusions', async () => {
    pinNow(NOW);
    const { user } = setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');

    const dec4 = previews('2026-12-04');
    expect(dec4.map((p) => [p.dataset.kind, p.textContent])).toEqual([
      ['deadline', 'Northwind'],
      ['followUp', 'Northwind'],
    ]);
    expect(dec4[0]).toHaveClass('border-orange-500');
    expect(dec4[1]).toHaveClass('border-blue-600');
    expect(dec4[0]).toHaveAttribute('title', 'Application deadline: Northwind');
    expect(dec4[0].querySelector('svg')).not.toBeNull();
    // The visible company previews are part of the name (WCAG 2.5.3, label in name).
    expect(day('2026-12-04')).toHaveAccessibleName('Friday, December 4, 2026: 1 application deadline, 1 follow-up (Northwind, Northwind)');

    expect(previews('2026-11-30')[0].dataset.kind).toBe('overdueFollowUp');
    expect(previews('2026-11-30')[0]).toHaveClass('border-red-600');
    expect(previews('2026-11-29')[0].dataset.kind).toBe('expiredDeadline');
    expect(previews('2026-11-29')[0]).toHaveClass('line-through');
    expect(day('2026-11-29')).toHaveAccessibleName(/1 expired deadline/);

    // Rejected and non-Saved deadlines never appear.
    expect(previews('2026-12-08')).toEqual([]);
    expect(previews('2026-12-09')).toEqual([]);
    expect(screen.queryByText('Hooli')).not.toBeInTheDocument();
    expect(screen.queryByText('Stark')).not.toBeInTheDocument();

    // Events beyond the Action Center's seven-day window.
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(previews('2027-01-20').map((p) => p.textContent)).toEqual(['Globex']);
    expect(within(screen.getByRole('list', { name: 'Legend' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Application deadline',
      'Follow-up',
      'Overdue follow-up',
      'Expired deadline',
    ]);
  });

  test('overflow: two previews and "+N more"; selecting the day lists every event', async () => {
    pinNow(NOW);
    const busy = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'].map((company, i) =>
      app({ id: `busy${i}`, company, status: i < 2 ? 'Saved' : 'Applied', ...(i < 2 ? { deadline: iso('2026-12-10') } : { followUpDate: iso('2026-12-10') }) })
    );
    const { user } = setup(createBackend({ apps: busy }));
    await screen.findByTestId('month-grid');
    expect(previews('2026-12-10')).toHaveLength(2);
    expect(within(day('2026-12-10')).getByTestId('more-events')).toHaveTextContent('+3 more');
    expect(day('2026-12-10')).toHaveAccessibleName(/2 application deadlines, 3 follow-ups \(.+, .+, \+3 more\)$/);

    await user.click(within(day('2026-12-10')).getByTestId('more-events'));
    expect(agendaCards().map((c) => within(c).getByRole('heading', { level: 4 }).textContent)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']);
    expect(screen.getByTestId('day-agenda')).toHaveTextContent('5 events');
  });

  test('filters apply to every event in the month, previews, counts and agenda', async () => {
    pinNow(NOW);
    const busy = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'].map((company, i) =>
      app({ id: `busy${i}`, company, status: i < 2 ? 'Saved' : 'Applied', ...(i < 2 ? { deadline: iso('2026-12-10') } : { followUpDate: iso('2026-12-10') }) })
    );
    const { user } = setup(createBackend({ apps: [...busy, ...sample()] }));
    await screen.findByTestId('month-grid');
    const group = screen.getByRole('radiogroup', { name: 'Show events' });
    expect(within(group).getByRole('radio', { name: /All events/ })).toHaveAttribute('aria-checked', 'true');
    expect(within(group).getByRole('radio', { name: /All events/ })).toHaveTextContent('(7)');
    expect(within(group).getByRole('radio', { name: /Application deadlines/ })).toHaveTextContent('(3)');
    expect(within(group).getByRole('radio', { name: /Follow-ups/ })).toHaveTextContent('(4)');

    await user.click(within(group).getByRole('radio', { name: /Application deadlines/ }));
    expect(within(group).getByRole('radio', { name: /Application deadlines/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('filter-status')).toHaveTextContent('Showing application deadlines · December 2026');
    // The overflowing day now shows its two deadlines (the hidden ones were follow-ups) and no "+N more".
    expect(previews('2026-12-10').map((p) => p.textContent)).toEqual(['Alpha', 'Bravo']);
    expect(within(day('2026-12-10')).queryByTestId('more-events')).toBeNull();
    expect(previews('2026-12-04').map((p) => p.dataset.kind)).toEqual(['deadline']);
    await user.click(day('2026-12-10'));
    expect(agendaCards()).toHaveLength(2);
    expect(screen.getByTestId('day-agenda')).toHaveTextContent('2 events · Application deadlines');

    await user.click(within(group).getByRole('radio', { name: /Follow-ups/ }));
    expect(previews('2026-12-10').map((p) => p.textContent)).toEqual(['Charlie', 'Delta']);
    expect(within(day('2026-12-10')).getByTestId('more-events')).toHaveTextContent('+1 more');
    expect(agendaCards()).toHaveLength(3);
  });

  test('selecting a date shows full event details and the right actions', async () => {
    pinNow(NOW);
    const { user } = setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');
    await user.click(day('2026-12-04'));
    const [deadline, followUp] = agendaCards();
    expect(deadline).toHaveTextContent('Frontend Engineer');
    expect(deadline).toHaveTextContent('Northwind');
    expect(within(deadline).getByText('Saved')).toBeInTheDocument();
    expect(within(deadline).getByTestId('action-type')).toHaveTextContent('Application deadline');
    expect(within(deadline).getByTestId('action-date')).toHaveTextContent('Dec 4, 2026');
    expect(within(deadline).getByTestId('action-urgency')).toHaveTextContent('In 3 days');
    expect(within(deadline).getByText('Priority score 70 out of 100')).toBeInTheDocument();
    expect(within(deadline).getByTestId('category-badge')).toHaveTextContent('High');
    expect(within(deadline).getByTestId('action-explanation')).toHaveTextContent('Application deadline is in 3 days.');
    expect(within(deadline).queryByRole('button', { name: /Reschedule/ })).toBeNull();
    expect(within(followUp).getByRole('button', { name: /^Reschedule follow-up for/ })).toBeInTheDocument();
    expect(within(followUp).getByRole('button', { name: /^Clear follow-up for/ })).toBeInTheDocument();

    // Expired deadline: View and Edit only, marked as passed.
    await user.click(day('2026-11-29'));
    const [expired] = agendaCards();
    expect(within(expired).getByTestId('action-urgency')).toHaveTextContent('Passed 2 days ago');
    expect(expired).toHaveTextContent('This application deadline has passed.');
    expect(within(expired).getAllByRole('button').map((b) => b.textContent.trim())).toEqual(['View', 'Edit']);

    // A day without events.
    // Selecting a day outside the shown month switches to that month.
    expect(monthLabel()).toBe('November 2026');
    await user.click(day('2026-12-03'));
    expect(monthLabel()).toBe('December 2026');
    expect(screen.getByTestId('agenda-empty')).toHaveTextContent('No deadlines or follow-ups on this date.');
  });

  test('View opens the existing application details sheet', async () => {
    pinNow(NOW);
    const { user } = setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');
    await user.click(day('2026-12-04'));
    await user.click(within(agendaCards()[0]).getByRole('button', { name: 'View Frontend Engineer at Northwind' }));
    const sheet = await screen.findByRole('dialog', { name: 'Frontend Engineer' });
    expect(await within(sheet).findByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  test('reschedule and clear from the agenda update the calendar immediately', async () => {
    pinNow(NOW);
    const backend = createBackend({ apps: sample() });
    const { user } = setup(backend);
    await screen.findByTestId('month-grid');

    await user.click(day('2026-11-30'));
    await user.click(within(agendaCards()[0]).getByRole('button', { name: 'Reschedule follow-up for Full-Stack Developer at Contoso' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reschedule follow-up' });
    await user.click(within(dialog).getByRole('button', { name: 'In 2 weeks' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save follow-up date' }));
    await waitFor(() => expect(backend.patches).toEqual([{ id: 'contoso', body: { followUpDate: '2026-12-15' } }]));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Reschedule follow-up' })).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Next month' })); // selecting Nov 30 had switched to November
    await waitFor(() => expect(previews('2026-12-15').map((p) => p.textContent)).toEqual(['Contoso']));
    expect(previews('2026-11-30')).toEqual([]);
    expect(previews('2026-12-15')[0].dataset.kind).toBe('followUp'); // no longer overdue

    await user.click(day('2026-12-15'));
    await user.click(within(agendaCards()[0]).getByRole('button', { name: /^Clear follow-up for/ }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Clear this follow-up date?' });
    await user.click(within(confirm).getByRole('button', { name: 'Clear follow-up date' }));
    await waitFor(() => expect(backend.patches.at(-1)).toEqual({ id: 'contoso', body: { followUpDate: null } }));
    await waitFor(() => expect(previews('2026-12-15')).toEqual([]));
    expect(screen.getByTestId('agenda-empty')).toBeInTheDocument();
  });

  test('any application change elsewhere refreshes the calendar', async () => {
    pinNow(NOW);
    const backend = createBackend({ apps: sample() });
    setup(backend);
    await screen.findByTestId('month-grid');
    const before = backend.calls.length;
    backend.apps.push(app({ company: 'Newco', status: 'Applied', followUpDate: iso('2026-12-20') }));
    act(() => notifyApplicationsChanged({ type: 'created' }));
    await waitFor(() => expect(previews('2026-12-20').map((p) => p.textContent)).toEqual(['Newco']));
    expect(backend.calls.length).toBe(before + 1);
  });

  test('an application change clears the cache: a month seen before is loaded again', async () => {
    pinNow(NOW);
    const backend = createBackend({ apps: sample() });
    const { user } = setup(backend);
    await screen.findByTestId('month-grid');
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() => expect(backend.calls).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(backend.calls).toHaveLength(2); // December from the cache

    backend.apps.push(app({ company: 'Janco', status: 'Applied', followUpDate: iso('2027-01-15') }));
    act(() => notifyApplicationsChanged({ type: 'created' }));
    await waitFor(() => expect(backend.calls).toHaveLength(3)); // the visible month reloads
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() => expect(previews('2027-01-15').map((p) => p.textContent)).toEqual(['Janco']));
    expect(backend.calls).toHaveLength(4); // January is fetched again, not served stale
  });

  test('mobile: short filter labels with full accessible names; the agenda leaves out the repeated date', async () => {
    pinNow(NOW);
    const { user } = setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');
    const deadlines = screen.getByRole('radio', { name: /^Application deadlines \(\d+\)$/ });
    // Sized by the month column (a container query), which is narrow beside the agenda at lg.
    expect(screen.getByRole('radiogroup', { name: 'Show events' }).closest('section')).toHaveClass('@container');
    expect(within(deadlines).getByText('Deadlines')).toHaveClass('@md:hidden');
    expect(within(deadlines).getByText('Application deadlines')).toHaveClass('hidden', '@md:inline');
    expect(deadlines).toHaveClass('whitespace-nowrap');

    await user.click(day('2026-12-04'));
    const [card] = within(screen.getByTestId('day-agenda')).getAllByTestId('action-card');
    expect(card).toHaveClass('grid-cols-1', 'lg:grid-cols-[2.5rem_minmax(0,1fr)]');
    expect(card.firstElementChild).toHaveClass('hidden', 'lg:flex'); // the date block
  });

  test('changing the time zone reloads and moves "today"', async () => {
    // Nov 30 in Chicago, Dec 1 in Tokyo. The account still uses the UTC default, and the browser suggests Tokyo.
    pinNow('2026-12-01T03:00:00.000Z');
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(() => ({ timeZone: 'Asia/Tokyo', locale: 'en-US' }));
    const backend = createBackend({ apps: sample(), timezone: 'America/Chicago', timezoneSource: 'default' });
    const { user } = setup(backend);
    await screen.findByTestId('month-grid');
    expect(monthLabel()).toBe('November 2026');
    expect(day('2026-11-30')).toHaveAttribute('aria-current', 'date');

    await user.click(within(await screen.findByTestId('timezone-suggestion')).getByRole('button', { name: 'Use Asia/Tokyo' }));
    await waitFor(() => expect(screen.getByTestId('calendar-today')).toHaveTextContent('Today is Dec 1, 2026 in Asia/Tokyo'));
    expect(monthLabel()).toBe('December 2026');
    expect(day('2026-12-01')).toHaveAttribute('aria-current', 'date');
    expect(backend.calls.at(-1)).toMatch(/2026-12-01 Asia\/Tokyo/);
  });

  test('date-only values land on the entered day with the browser west of UTC', async () => {
    process.env.TZ = 'America/Los_Angeles';
    pinNow(NOW);
    setup(createBackend({ apps: [app({ company: 'Fifteen', status: 'Saved', deadline: '2026-12-15T00:00:00.000Z' })], timezone: 'America/Los_Angeles' }));
    await screen.findByTestId('month-grid');
    expect(new Date('2026-12-15T00:00:00.000Z').getDate()).toBe(14); // the trap
    expect(previews('2026-12-15').map((p) => p.textContent)).toEqual(['Fifteen']);
    expect(previews('2026-12-14')).toEqual([]);
  });

  test('keyboard: one tab stop; arrows, Home/End and PageUp/PageDown move the selection', async () => {
    pinNow(NOW);
    const { user } = setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');
    const focusable = within(screen.getByTestId('month-grid')).getAllByTestId('calendar-day').filter((b) => b.tabIndex === 0);
    expect(focusable.map((b) => b.dataset.date)).toEqual(['2026-12-01']);
    day('2026-12-01').focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(day('2026-12-02'));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(day('2026-12-09'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(day('2026-12-12'));
    await user.keyboard('{PageDown}');
    expect(monthLabel()).toBe('January 2027');
    expect(document.activeElement).toBe(day('2027-01-12'));
    await user.keyboard('{Enter}');
    expect(within(screen.getByTestId('day-agenda')).getByRole('heading', { level: 3 })).toHaveTextContent('Tuesday, January 12, 2027');
  });

  test('loading, error with retry, empty data and the 401 path', async () => {
    pinNow(NOW);
    const backend = createBackend({ apps: [] });
    let fail = true;
    let release;
    storeSession();
    mockFetch({
      ...backend.routes,
      'GET /api/applications/calendar': (req) =>
        new Promise((resolve, reject) => {
          release = () => (fail ? reject(new TypeError('Failed to fetch')) : resolve(backend.routes['GET /api/applications/calendar'](req)));
        }),
    });
    const user = userEvent.setup();
    renderApp('/calendar');
    expect(await screen.findByText('Loading calendar…')).toBeInTheDocument();
    release();
    expect(await screen.findByText("Couldn't load your calendar")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    expect(await screen.findByTestId('calendar-empty')).toHaveTextContent('No deadlines or follow-ups yet');
    expect(screen.getByTestId('month-grid')).toBeInTheDocument();
  });

  test('an unauthorized response ends the session', async () => {
    const backend = createBackend();
    storeSession();
    mockFetch({ ...backend.routes, 'GET /api/applications/calendar': () => jsonResponse(401, { status: 'error', message: 'Invalid or expired token.' }) });
    renderApp('/calendar');
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(readStoredSession()).toBeNull();
  });

  test('more than 1,000 applications: every event in the visible range is shown, with no cap notice', async () => {
    pinNow(NOW);
    const many = Array.from({ length: 1200 }, (_, i) => app({ company: `Bulk ${i}`, followUpDate: iso(i % 2 ? '2026-12-10' : '2027-03-10') }));
    const backend = createBackend({ apps: many });
    const { user } = setup(backend);
    await screen.findByTestId('month-grid');
    expect(backend.calls).toHaveLength(1); // one request for the visible grid
    expect(screen.getByRole('radio', { name: /All events/ })).toHaveTextContent('(600)');
    await user.click(day('2026-12-10'));
    expect(within(screen.getByTestId('day-agenda')).getAllByTestId('action-card')).toHaveLength(600);
    expect(screen.queryByText(/top 1,000/)).not.toBeInTheDocument();
  });

  test('responsive layout: 7-column grid without fixed widths, phone markers, sidebar agenda from lg, mobile nav link', async () => {
    pinNow(NOW);
    const { user } = setup(createBackend({ apps: sample() }));
    await screen.findByTestId('month-grid');
    const rows = within(screen.getByTestId('month-grid')).getAllByRole('row');
    rows.forEach((row) => expect(row).toHaveClass('grid', 'grid-cols-7'));
    // grid-cols-1 (minmax(0,1fr)) stops a long company name in the agenda from widening the page on phones.
    expect(screen.getByTestId('day-agenda').parentElement.parentElement).toHaveClass('grid', 'grid-cols-1', 'lg:grid-cols-[minmax(0,1fr)_22rem]');
    expect(screen.getByTestId('day-agenda').parentElement).toHaveClass('min-w-0');
    // Phones: coloured markers (with a count) instead of previews, which are hidden below sm.
    const dec4 = day('2026-12-04');
    expect(dec4.querySelector('.sm\\:hidden .rounded-full')).not.toBeNull();
    expect(within(dec4).getAllByTestId('event-preview')[0].parentElement).toHaveClass('hidden', 'sm:flex');
    expect(previews('2026-12-04')[0].querySelector('.truncate')).not.toBeNull(); // long names truncate
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(within(screen.getByRole('dialog', { name: 'Navigation' })).getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page');
  });
});

// ---------------------------------------------------------------------------
describe('calendar at local midnight', () => {
  async function flush(ms = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    }
  }

  test('today\'s highlight and overdue markers update at midnight; timers and listeners stop on unmount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: Date.parse('2026-11-30T05:59:50.000Z') }); // Nov 29, 23:59:50 Chicago
    const backend = createBackend({ apps: [app({ company: 'DueCo', followUpDate: iso('2026-11-29') }), app({ company: 'DeadCo', status: 'Saved', deadline: iso('2026-11-29') })] });
    storeSession();
    mockFetch(backend.routes);
    const view = renderApp('/calendar');
    await flush();
    expect(day('2026-11-29')).toHaveAttribute('aria-current', 'date');
    expect(previews('2026-11-29').map((p) => p.dataset.kind)).toEqual(['deadline', 'followUp']);

    await flush(10_000 + MIDNIGHT_GRACE_MS);
    expect(backend.calls.map((c) => c.split(' ')[1])).toEqual(['2026-11-29', '2026-11-30']);
    expect(day('2026-11-30')).toHaveAttribute('aria-current', 'date');
    expect(day('2026-11-29')).not.toHaveAttribute('aria-current');
    // Overdue first, then the now-expired deadline.
    expect(previews('2026-11-29').map((p) => p.dataset.kind)).toEqual(['overdueFollowUp', 'expiredDeadline']);

    view.unmount();
    await flush(48 * 60 * 60 * 1000);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await flush();
    expect(backend.calls).toHaveLength(2);
  });
});
