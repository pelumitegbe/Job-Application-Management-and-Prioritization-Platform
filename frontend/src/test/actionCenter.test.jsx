import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { currentPath, jsonResponse, mockFetch, readStoredSession, renderApp, storeSession, testUser } from './helpers';
import { addDays, buildActions, classifyActions, dashboardActions, relativeLabel } from '../utils/actions';
import { calendarDateInTimeZone } from '../utils/timezone';
import { MIDNIGHT_GRACE_MS } from '../hooks/usePriorityAutoRefresh';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

const DAY = 24 * 60 * 60 * 1000;
const iso = (ymd) => `${ymd}T00:00:00.000Z`; // how the backend stores a date-only value

// ---------------------------------------------------------------------------
// Fixtures: applications plus the backend's priority data. daysUntil is
// computed like the real engine: stored calendar date minus the user's local
// calendar date. The score is a fixed fixture value (the frontend never computes it).
// ---------------------------------------------------------------------------
function scored(app, today) {
  const diff = (value) => (value ? Math.round((Date.parse(value) - Date.parse(iso(today))) / DAY) : null);
  const f = diff(app.followUpDate);
  const d = diff(app.deadline);
  const score = app.score ?? 50;
  return {
    interestLevel: 3,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...app,
    priority: {
      score: app.status === 'Rejected' ? 0 : score,
      category: app.status === 'Rejected' ? 'No action' : score >= 75 ? 'Critical' : score >= 50 ? 'High' : score >= 25 ? 'Medium' : 'Low',
      rawScore: score,
      factors: {
        deadline: { score: 0, weight: 0.4, contribution: 0, explanation: '', daysUntil: d, expired: d !== null && d < 0, applies: app.status === 'Saved' },
        followUp: { score: 0, weight: 0.25, contribution: 0, explanation: '', daysUntil: f, overdue: f !== null && f < 0 },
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

const ranked = (apps, today) => apps.map((a, i) => ({ ...scored(a, today), rank: i + 1 }));

// ---------------------------------------------------------------------------
describe('action classification (utils/actions.js)', () => {
  const today = '2026-11-23';

  test('buckets: overdue, today, upcoming (1–7 days), expired, later; rejected excluded', () => {
    const items = ranked(
      [
        app({ id: 'over', followUpDate: iso('2026-11-20') }),
        app({ id: 'fu-today', followUpDate: iso('2026-11-23') }),
        app({ id: 'dl-today', status: 'Saved', deadline: iso('2026-11-23') }),
        app({ id: 'fu-7', followUpDate: iso('2026-11-30') }),
        app({ id: 'fu-8', followUpDate: iso('2026-12-01') }),
        app({ id: 'expired', status: 'Saved', deadline: iso('2026-11-21') }),
        app({ id: 'rejected', status: 'Rejected', followUpDate: iso('2026-11-20'), deadline: iso('2026-11-24') }),
      ],
      today
    );
    const byKey = Object.fromEntries(buildActions(items).map((a) => [a.key, a.bucket]));
    expect(byKey).toEqual({
      'over:followUp': 'overdue',
      'fu-today:followUp': 'today',
      'dl-today:deadline': 'today',
      'fu-7:followUp': 'upcoming',
      'fu-8:followUp': 'later',
      'expired:deadline': 'expired',
    });
  });

  test('deadlines only apply to Saved applications; follow-ups apply to every non-rejected status', () => {
    const items = ranked(
      ['Saved', 'Applied', 'Interviewing', 'Offer'].map((status) => app({ id: status, status, deadline: iso('2026-11-25'), followUpDate: iso('2026-11-25') })),
      today
    );
    const keys = buildActions(items).map((a) => a.key);
    expect(keys.filter((k) => k.endsWith(':deadline'))).toEqual(['Saved:deadline']);
    expect(keys.filter((k) => k.endsWith(':followUp'))).toEqual(['Saved:followUp', 'Applied:followUp', 'Interviewing:followUp', 'Offer:followUp']);
  });

  test('an expired deadline is never an upcoming or due-today action, nor an overdue follow-up', () => {
    const c = classifyActions(ranked([app({ status: 'Saved', deadline: iso('2026-11-22') })], today));
    expect(c.summary).toEqual({ overdue: 0, today: 0, upcoming: 0, expired: 1 });
  });

  test('sorting: most overdue first; today deadlines first; upcoming chronological; expired most recent first', () => {
    const items = ranked(
      [
        app({ id: 'o1', followUpDate: iso('2026-11-22') }),
        app({ id: 'o5', followUpDate: iso('2026-11-18') }),
        app({ id: 'o3', followUpDate: iso('2026-11-20') }),
        app({ id: 't-fu', followUpDate: iso('2026-11-23') }),
        app({ id: 't-dl', status: 'Saved', deadline: iso('2026-11-23') }),
        app({ id: 'u5', followUpDate: iso('2026-11-28') }),
        app({ id: 'u2-fu', followUpDate: iso('2026-11-25') }),
        app({ id: 'u2-dl', status: 'Saved', deadline: iso('2026-11-25') }),
        app({ id: 'u1', followUpDate: iso('2026-11-24') }),
        app({ id: 'e10', status: 'Saved', deadline: iso('2026-11-13') }),
        app({ id: 'e1', status: 'Saved', deadline: iso('2026-11-22') }),
      ],
      today
    );
    const c = classifyActions(items);
    const ids = (list) => list.map((a) => a.item.id);
    expect(ids(c.overdue)).toEqual(['o5', 'o3', 'o1']);
    expect(c.today.map((a) => a.type)).toEqual(['deadline', 'followUp']);
    expect(ids(c.upcoming)).toEqual(['u1', 'u2-dl', 'u2-fu', 'u5']);
    expect(ids(c.expired)).toEqual(['e1', 'e10']);
  });

  test('summary counts each action once; one application can have a follow-up and a deadline action', () => {
    const c = classifyActions(ranked([app({ id: 'both', status: 'Saved', followUpDate: iso(today), deadline: iso(today) }), app({ followUpDate: iso('2026-11-10') })], today));
    expect(c.summary).toEqual({ overdue: 1, today: 2, upcoming: 0, expired: 0 });
    const all = [...c.overdue, ...c.today, ...c.upcoming, ...c.expired].map((a) => a.key);
    expect(new Set(all).size).toBe(all.length);
  });

  test('dashboard list: overdue, then today, then upcoming, at most five, never expired', () => {
    const items = ranked(
      [
        app({ id: 'up', followUpDate: iso('2026-11-26') }),
        app({ id: 'exp', status: 'Saved', deadline: iso('2026-11-01') }),
        app({ id: 'today', followUpDate: iso('2026-11-23') }),
        app({ id: 'over', followUpDate: iso('2026-11-21') }),
        ...[1, 2, 3].map((n) => app({ id: `more${n}`, followUpDate: iso(`2026-11-2${6 + n}`) })),
      ],
      today
    );
    expect(dashboardActions(classifyActions(items), 5).map((a) => a.item.id)).toEqual(['over', 'today', 'up', 'more1', 'more2']);
  });

  test('labels and calendar arithmetic', () => {
    expect(relativeLabel({ daysUntil: -3, type: 'followUp', bucket: 'overdue' })).toBe('Overdue by 3 days');
    expect(relativeLabel({ daysUntil: -1, type: 'followUp', bucket: 'overdue' })).toBe('Overdue by 1 day');
    expect(relativeLabel({ daysUntil: 0, type: 'followUp', bucket: 'today' })).toBe('Due today');
    expect(relativeLabel({ daysUntil: 0, type: 'deadline', bucket: 'today' })).toBe('Deadline today');
    expect(relativeLabel({ daysUntil: 1, type: 'deadline', bucket: 'upcoming' })).toBe('Tomorrow');
    expect(relativeLabel({ daysUntil: 5, type: 'followUp', bucket: 'upcoming' })).toBe('In 5 days');
    expect(relativeLabel({ daysUntil: -4, type: 'deadline', bucket: 'expired' })).toBe('Passed 4 days ago');
    expect(addDays('2026-11-28', 3)).toBe('2026-12-01');
    expect(addDays('2026-12-30', 7)).toBe('2027-01-06');
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08'); // a DST weekend changes nothing for calendar dates
  });
});

// ---------------------------------------------------------------------------
// Fake API
// ---------------------------------------------------------------------------
function createBackend({ apps = [], timezone = 'America/Chicago', today } = {}) {
  const state = { apps: apps.map((a) => ({ ...a })), timezone, calls: [], patches: [], patchFailure: null };
  const todayNow = () => today ?? calendarDateInTimeZone(new Date(), state.timezone);
  state.routes = {
    'GET /api/auth/me': () => jsonResponse(200, { user: { ...testUser, timezone: state.timezone, timezoneSource: 'user' } }),
    'GET /api/applications': () => jsonResponse(200, { applications: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } }),
    'GET /api/applications/priorities': ({ url }) => {
      const params = new URL(url).searchParams;
      const limit = Number(params.get('limit') || 20);
      const includeRejected = params.get('includeRejected') === 'true';
      const ref = todayNow();
      state.calls.push(`priorities ${ref} limit=${limit}`);
      const eligible = state.apps.filter((a) => includeRejected || a.status !== 'Rejected').map((a) => scored(a, ref));
      return jsonResponse(200, {
        applications: eligible.slice(0, limit),
        pagination: { page: 1, limit, total: eligible.length, totalPages: 1, hasNextPage: false, hasPrevPage: false },
        scoring: { formula: 'P = 0.40D + 0.25F + 0.20S + 0.15I', referenceDate: ref, timezone: state.timezone, includeRejected },
      });
    },
    'GET /api/applications/:id': ({ params }) => {
      const found = state.apps.find((a) => a.id === params.id);
      return found ? jsonResponse(200, { application: found }) : jsonResponse(404, { status: 'error', message: 'Application not found.' });
    },
    'PATCH /api/applications/:id': ({ params, body }) => {
      state.patches.push({ id: params.id, body });
      if (state.patchFailure) return state.patchFailure();
      const found = state.apps.find((a) => a.id === params.id);
      if (!found) return jsonResponse(404, { status: 'error', message: 'Application not found.' });
      if (body.followUpDate === null) delete found.followUpDate;
      else if (body.followUpDate) found.followUpDate = iso(body.followUpDate);
      return jsonResponse(200, { application: found });
    },
  };
  return state;
}

function setup(backend, path = '/actions', overrides = {}) {
  storeSession();
  mockFetch({ ...backend.routes, ...overrides });
  const user = userEvent.setup();
  const view = renderApp(path);
  return { user, ...view };
}

const section = (id) => screen.getByTestId(`section-${id}`);
const cardsIn = (id) => within(section(id)).queryAllByTestId('action-card');
const summary = (key) => within(screen.getByTestId(`action-summary-${key}`)).getByRole('definition').textContent.match(/^\d+/)[0];

/** Today in Chicago when the real clock is used (tests that don't fake time). */
const chicagoToday = () => calendarDateInTimeZone(new Date(), 'America/Chicago');

function sampleApps(today) {
  return [
    app({ id: 'contoso', company: 'Contoso', position: 'Full-Stack Developer', status: 'Applied', followUpDate: iso(addDays(today, -3)), score: 46 }),
    app({ id: 'fabrikam', company: 'Fabrikam', position: 'React Developer', status: 'Interviewing', followUpDate: iso(today), score: 55 }),
    app({ id: 'northwind', company: 'Northwind', position: 'Frontend Engineer', status: 'Saved', deadline: iso(today), score: 63 }),
    app({ id: 'globex', company: 'Globex', position: 'UI Engineer', status: 'Saved', deadline: iso(addDays(today, 5)), score: 48 }),
    app({ id: 'umbrella', company: 'Umbrella', position: 'Platform Engineer', status: 'Offer', followUpDate: iso(addDays(today, 2)), score: 56 }),
    app({ id: 'initech', company: 'Initech', position: 'Web Developer', status: 'Saved', deadline: iso(addDays(today, -2)), score: 14 }),
    app({ id: 'hooli', company: 'Hooli', position: 'Software Engineer', status: 'Rejected', followUpDate: iso(addDays(today, -1)) }),
    app({ id: 'stark', company: 'Stark', position: 'JS Engineer', status: 'Applied', deadline: iso(addDays(today, 1)) }), // not Saved: deadline ignored
  ];
}

// ---------------------------------------------------------------------------
describe('Action Center page', () => {
  test('summary cards and the four sections, from real data; rejected excluded', async () => {
    const today = chicagoToday();
    setup(createBackend({ apps: sampleApps(today) }));
    await screen.findByTestId('section-overdue');

    expect(summary('overdue')).toBe('1');
    expect(summary('today')).toBe('2');
    expect(summary('upcoming')).toBe('2');
    expect(summary('expired')).toBe('1');
    expect(screen.queryByText('Hooli')).not.toBeInTheDocument();
    expect(screen.queryByText('Stark')).not.toBeInTheDocument();

    const [overdue] = cardsIn('overdue');
    expect(overdue).toHaveTextContent('Contoso');
    expect(overdue).toHaveTextContent('Full-Stack Developer');
    expect(within(overdue).getByText('Applied')).toBeInTheDocument();
    expect(within(overdue).getByTestId('action-urgency')).toHaveTextContent('Overdue by 3 days');
    expect(within(overdue).getByText(/Follow-up was due/)).toBeInTheDocument();
    expect(within(overdue).getByText('Priority score 46 out of 100')).toBeInTheDocument();
    expect(within(overdue).getByTestId('category-badge')).toHaveTextContent('Medium');
    for (const name of ['View', 'Edit', 'Reschedule follow-up for', 'Clear follow-up for']) {
      expect(within(overdue).getByRole('button', { name: new RegExp(`^${name}`) })).toBeInTheDocument();
    }

    // Due today distinguishes deadline from follow-up (deadline first).
    expect(cardsIn('today').map((c) => within(c).getByTestId('action-type').textContent)).toEqual(['Application deadline', 'Follow-up']);
    expect(within(cardsIn('today')[0]).getByTestId('action-urgency')).toHaveTextContent('Deadline today');
    expect(within(cardsIn('today')[1]).getByTestId('action-urgency')).toHaveTextContent('Due today');

    // Upcoming: chronological, types distinguished.
    expect(cardsIn('upcoming').map((c) => [within(c).getByTestId('action-type').textContent, within(c).getByTestId('action-urgency').textContent])).toEqual([
      ['Follow-up', 'In 2 days'],
      ['Application deadline', 'In 5 days'],
    ]);
    // Deadline cards don't offer follow-up actions.
    expect(within(cardsIn('upcoming')[1]).queryByRole('button', { name: /Reschedule/ })).not.toBeInTheDocument();

    // Expired: a missed deadline, not presented as actionable.
    const [expired] = cardsIn('expired');
    expect(expired).toHaveTextContent('Initech');
    expect(within(expired).getByTestId('action-urgency')).toHaveTextContent('Passed 2 days ago');
    expect(expired).toHaveTextContent('This application deadline has passed.');
    expect(within(expired).getByRole('button', { name: /^View/ })).toBeInTheDocument();
    expect(within(expired).getByRole('button', { name: /^Edit/ })).toBeInTheDocument();
    expect(within(expired).queryByRole('button', { name: /Reschedule|Clear/ })).not.toBeInTheDocument();

    // Today's date in the saved time zone is shown.
    expect(screen.getByTestId('actions-date')).toHaveTextContent('in America/Chicago');
  });

  test('section empty states', async () => {
    const today = chicagoToday();
    setup(createBackend({ apps: [app({ followUpDate: iso(addDays(today, 3)) })] }));
    await screen.findByTestId('section-upcoming');
    expect(screen.getByTestId('empty-overdue')).toHaveTextContent('No overdue follow-ups');
    expect(screen.getByTestId('empty-today')).toHaveTextContent('Nothing is due today');
    expect(screen.getByTestId('empty-expired')).toHaveTextContent('No expired application deadlines');
    expect(cardsIn('upcoming')).toHaveLength(1);
  });

  test('no actions at all: one friendly empty state', async () => {
    setup(createBackend({ apps: [app({}), app({ status: 'Rejected', followUpDate: iso('2026-11-01') })] }));
    expect(await screen.findByText('No actions right now')).toBeInTheDocument();
    expect(summary('overdue')).toBe('0');
  });

  test('loading, then a network error with retry', async () => {
    const backend = createBackend({ apps: sampleApps(chicagoToday()) });
    let fail = true;
    let release;
    setup(backend, '/actions', {
      'GET /api/applications/priorities': (req) =>
        new Promise((resolve, reject) => {
          release = () => (fail ? reject(new TypeError('Failed to fetch')) : resolve(backend.routes['GET /api/applications/priorities'](req)));
        }),
    });
    expect(await screen.findByText('Loading actions…')).toBeInTheDocument();
    release();
    expect(await screen.findByText("Couldn't load your actions")).toBeInTheDocument();
    fail = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    expect(await screen.findByTestId('section-overdue')).toBeInTheDocument();
  });

  test('an unauthorized response ends the session; the route requires login', async () => {
    setup(createBackend(), '/actions', { 'GET /api/applications/priorities': () => jsonResponse(401, { status: 'error', message: 'Invalid or expired token.' }) });
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(readStoredSession()).toBeNull();
  });

  test('responsive layout: summary 2-up then 4-up, agenda rows, mobile navigation link', async () => {
    const today = chicagoToday();
    const { user } = setup(createBackend({ apps: sampleApps(today) }));
    await screen.findByTestId('section-overdue');
    expect(screen.getByTestId('action-summary-overdue').parentElement).toHaveClass('grid-cols-2', 'lg:grid-cols-4');
    // Actions are full-width agenda rows: a date column beside the content, which wraps on phones.
    expect(cardsIn('today')[0]).toHaveClass('grid', 'grid-cols-[2.5rem_minmax(0,1fr)]');
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(within(screen.getByRole('dialog', { name: 'Navigation' })).getByRole('link', { name: 'Action Center' })).toHaveAttribute('aria-current', 'page');
  });
});

// ---------------------------------------------------------------------------
describe('follow-up management', () => {
  test('reschedule: quick pick from today in the saved time zone, PATCH a date-only value, the page updates', async () => {
    const today = chicagoToday();
    const backend = createBackend({ apps: sampleApps(today) });
    const { user } = setup(backend);
    await screen.findByTestId('section-overdue');

    await user.click(within(cardsIn('overdue')[0]).getByRole('button', { name: 'Reschedule follow-up for Full-Stack Developer at Contoso' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reschedule follow-up' });
    const input = within(dialog).getByLabelText('New follow-up date');
    expect(input).toHaveValue(addDays(today, 3)); // default suggestion
    await user.click(within(dialog).getByRole('button', { name: 'In 1 week' }));
    expect(input).toHaveValue(addDays(today, 7));
    await user.click(within(dialog).getByRole('button', { name: 'Save follow-up date' }));

    await waitFor(() => expect(backend.patches).toEqual([{ id: 'contoso', body: { followUpDate: addDays(today, 7) } }]));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Reschedule follow-up' })).not.toBeInTheDocument());
    // The Action Center refreshes: Contoso moves from overdue to upcoming.
    await waitFor(() => expect(screen.getByTestId('empty-overdue')).toBeInTheDocument());
    const moved = cardsIn('upcoming').find((c) => c.textContent.includes('Contoso'));
    expect(within(moved).getByTestId('action-urgency')).toHaveTextContent('In 7 days');
    expect(within(screen.getByRole('region', { name: 'Notifications' })).getByText('Follow-up rescheduled')).toBeInTheDocument();
  });

  test('reschedule to a typed date', async () => {
    const today = chicagoToday();
    const backend = createBackend({ apps: sampleApps(today) });
    const { user } = setup(backend);
    await screen.findByTestId('section-overdue');
    await user.click(within(cardsIn('today')[1]).getByRole('button', { name: /^Reschedule follow-up/ }));
    const input = within(await screen.findByRole('dialog', { name: 'Reschedule follow-up' })).getByLabelText('New follow-up date');
    await user.clear(input);
    await user.type(input, '2027-01-15');
    await user.click(screen.getByRole('button', { name: 'Save follow-up date' }));
    await waitFor(() => expect(backend.patches.at(-1)).toEqual({ id: 'fabrikam', body: { followUpDate: '2027-01-15' } }));
  });

  test('clear: requires confirmation (Cancel focused), sends null, and the action disappears', async () => {
    const today = chicagoToday();
    const backend = createBackend({ apps: sampleApps(today) });
    const { user } = setup(backend);
    await screen.findByTestId('section-overdue');

    await user.click(within(cardsIn('overdue')[0]).getByRole('button', { name: 'Clear follow-up for Full-Stack Developer at Contoso' }));
    let dialog = await screen.findByRole('alertdialog', { name: 'Clear this follow-up date?' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(backend.patches).toEqual([]);

    await user.click(within(cardsIn('overdue')[0]).getByRole('button', { name: /^Clear follow-up/ }));
    dialog = await screen.findByRole('alertdialog', { name: 'Clear this follow-up date?' });
    await user.click(within(dialog).getByRole('button', { name: 'Clear follow-up date' }));
    await waitFor(() => expect(backend.patches).toEqual([{ id: 'contoso', body: { followUpDate: null } }]));
    await waitFor(() => expect(screen.getByTestId('empty-overdue')).toBeInTheDocument());
    expect(screen.queryByText('Contoso')).not.toBeInTheDocument();
    expect(summary('overdue')).toBe('0');
  });

  test('failed updates keep the dialog open with the error and change nothing', async () => {
    const today = chicagoToday();
    const backend = createBackend({ apps: sampleApps(today) });
    backend.patchFailure = () => jsonResponse(500, { status: 'error', message: 'Internal server error.' });
    const { user } = setup(backend);
    await screen.findByTestId('section-overdue');
    const before = backend.calls.length;

    await user.click(within(cardsIn('overdue')[0]).getByRole('button', { name: /^Reschedule follow-up/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Reschedule follow-up' });
    await user.click(within(dialog).getByRole('button', { name: 'Save follow-up date' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/server|wrong/i);
    expect(screen.getByRole('dialog', { name: 'Reschedule follow-up' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    backend.patchFailure = () => jsonResponse(400, { status: 'error', message: 'Validation failed.', errors: { followUpDate: 'followUpDate must be a valid date in YYYY-MM-DD or ISO 8601 format.' } });
    await user.click(within(cardsIn('overdue')[0]).getByRole('button', { name: /^Reschedule follow-up/ }));
    const again = await screen.findByRole('dialog', { name: 'Reschedule follow-up' });
    await user.click(within(again).getByRole('button', { name: 'Save follow-up date' }));
    expect(await within(again).findByRole('alert')).toHaveTextContent('followUpDate must be a valid date');
    await user.click(within(again).getByRole('button', { name: 'Cancel' }));

    backend.patchFailure = () => Promise.reject(new TypeError('Failed to fetch'));
    await user.click(within(cardsIn('overdue')[0]).getByRole('button', { name: /^Clear follow-up/ }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Clear follow-up date' }));
    expect(await within(confirm).findByRole('alert')).toBeInTheDocument();

    expect(backend.calls.length).toBe(before); // nothing changed, so nothing reloaded
    expect(cardsIn('overdue')).toHaveLength(1);
  });

  test('editing from a card opens the existing edit form, and saving refreshes the actions', async () => {
    const today = chicagoToday();
    const backend = createBackend({ apps: sampleApps(today) });
    const { user } = setup(backend);
    await screen.findByTestId('section-overdue');
    const before = backend.calls.length;
    await user.click(within(cardsIn('expired')[0]).getByRole('button', { name: 'Edit Web Developer at Initech' }));
    const dialog = await screen.findByRole('dialog', { name: /edit application/i });
    const deadline = await within(dialog).findByLabelText(/deadline/i);
    expect(deadline).toHaveValue(addDays(today, -2)); // date-only value, unchanged
    await user.clear(deadline);
    await user.type(deadline, addDays(today, 10));
    await user.click(within(dialog).getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(backend.patches.at(-1).id).toBe('initech'));
    await waitFor(() => expect(backend.calls.length).toBe(before + 1));
  });
});

// ---------------------------------------------------------------------------
describe('time zone correctness', () => {
  function useFakeClock(isoInstant) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: Date.parse(isoInstant) });
  }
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

  test('the same instant is "tomorrow" in Chicago and "today" in Tokyo (saved preference, not the browser)', async () => {
    // 2026-11-30T03:00Z: Nov 29 in Chicago, Nov 30 in Tokyo. The browser zone is irrelevant.
    useFakeClock('2026-11-30T03:00:00.000Z');
    const apps = [app({ id: 'a', company: 'Acme', followUpDate: iso('2026-11-30') })];
    let backend = createBackend({ apps, timezone: 'America/Chicago' });
    storeSession();
    mockFetch(backend.routes);
    const first = renderApp('/actions');
    await flush();
    expect(within(cardsIn('upcoming')[0]).getByTestId('action-urgency')).toHaveTextContent('Tomorrow');
    expect(within(cardsIn('upcoming')[0]).getByTestId('action-date')).toHaveTextContent('Nov 30, 2026');
    first.unmount();

    backend = createBackend({ apps, timezone: 'Asia/Tokyo' });
    mockFetch(backend.routes);
    renderApp('/actions');
    await flush();
    expect(within(cardsIn('today')[0]).getByTestId('action-urgency')).toHaveTextContent('Due today');
    expect(within(cardsIn('today')[0]).getByTestId('action-date')).toHaveTextContent('Nov 30, 2026');
  });

  test('local midnight moves actions between sections without a reload', async () => {
    useFakeClock('2026-11-30T05:59:50.000Z'); // Nov 29, 23:59:50 in Chicago
    const backend = createBackend({
      apps: [app({ id: 'f', company: 'FollowCo', followUpDate: iso('2026-11-29') }), app({ id: 'd', company: 'DeadlineCo', status: 'Saved', deadline: iso('2026-11-29') })],
    });
    storeSession();
    mockFetch(backend.routes);
    renderApp('/actions');
    await flush();
    expect(summary('today')).toBe('2');

    await flush(10_000 + MIDNIGHT_GRACE_MS);
    expect(backend.calls).toEqual(['priorities 2026-11-29 limit=100', 'priorities 2026-11-30 limit=100']);
    expect(within(cardsIn('overdue')[0]).getByTestId('action-urgency')).toHaveTextContent('Overdue by 1 day');
    expect(within(cardsIn('expired')[0]).getByTestId('action-urgency')).toHaveTextContent('Passed 1 day ago');
    expect(summary('today')).toBe('0');
  });

  test('date-only values show the entered date with the browser west of UTC', async () => {
    const original = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      useFakeClock('2026-11-25T18:00:00.000Z');
      const backend = createBackend({ apps: [app({ followUpDate: iso('2026-11-30') }), app({ status: 'Saved', deadline: iso('2026-11-27') })], timezone: 'America/Los_Angeles' });
      storeSession();
      mockFetch(backend.routes);
      renderApp('/actions');
      await flush();
      expect(cardsIn('upcoming').map((c) => within(c).getByTestId('action-date').textContent)).toEqual(['Nov 27, 2026', 'Nov 30, 2026']);
    } finally {
      process.env.TZ = original;
    }
  });
});

// ---------------------------------------------------------------------------
describe('dashboard Upcoming actions', () => {
  test('shows up to five overdue/today/upcoming actions with type, date and urgency; Top priorities and statistics stay', async () => {
    const today = chicagoToday();
    const apps = [
      ...sampleApps(today),
      app({ id: 'extra1', company: 'Extra One', followUpDate: iso(addDays(today, 6)) }),
      app({ id: 'extra2', company: 'Extra Two', followUpDate: iso(addDays(today, 7)) }),
    ];
    const { user } = setup(createBackend({ apps }), '/dashboard');
    const card = await screen.findByRole('region', { name: 'Upcoming actions' });
    const list = await within(card).findByTestId('upcoming-actions');
    // A dated agenda: entries are grouped by day; there are five entries in all.
    const rows = within(list).getAllByTestId('upcoming-action');
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent('Contoso');
    expect(within(rows[0]).getByTestId('action-urgency')).toHaveTextContent('Overdue by 3 days');
    expect(within(rows[1]).getByTestId('action-type')).toHaveTextContent('Application deadline');
    expect(within(rows[2]).getByTestId('action-type')).toHaveTextContent('Follow-up');
    expect(card).not.toHaveTextContent('Initech'); // expired deadlines are not upcoming actions
    expect(screen.getByRole('region', { name: 'Top priorities' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Overview' })).toBeInTheDocument();

    await user.click(within(card).getByRole('link', { name: 'View Action Center' }));
    await waitFor(() => expect(currentPath()).toBe('/actions'));
  });

  test('empty and error states with retry', async () => {
    const backend = createBackend({ apps: [] });
    let fail = true;
    const { user } = setup(backend, '/dashboard', {
      'GET /api/applications/priorities': (req) =>
        fail && new URL(req.url).searchParams.get('includeRejected') === 'true' ? jsonResponse(503, { status: 'error', message: 'Service unavailable.' }) : backend.routes['GET /api/applications/priorities'](req),
    });
    const card = await screen.findByRole('region', { name: 'Upcoming actions' });
    expect(await within(card).findByText(/Couldn't load actions/)).toBeInTheDocument();
    fail = false;
    await user.click(within(card).getByRole('button', { name: 'Try again' }));
    expect(await within(card).findByText('No upcoming actions')).toBeInTheDocument();
  });
});
