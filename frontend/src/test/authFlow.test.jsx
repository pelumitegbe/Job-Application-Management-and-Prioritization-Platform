import { afterEach, describe, expect, test, vi } from 'vitest';

afterEach(() => vi.restoreAllMocks());
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { currentPath, inOneHour, jsonResponse, mockFetch, readStoredSession, renderApp, storeSession, testUser } from './helpers';

describe('protected routes', () => {
  test('an unauthenticated visitor to /dashboard is redirected to /login', async () => {
    const fetchMock = mockFetch({});
    renderApp('/dashboard');
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('/ redirects to /login when logged out', async () => {
    mockFetch({});
    renderApp('/');
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });

  test('after logging in from a redirect, the user lands on the page they asked for', async () => {
    mockFetch({
      'POST /api/auth/login': () =>
        jsonResponse(200, { token: 't.t.t', tokenType: 'Bearer', expiresIn: '1h', expiresAt: inOneHour(), user: testUser }),
    });
    const user = userEvent.setup();
    renderApp('/dashboard');
    await user.type(await screen.findByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'SecurePassword123!');
    await user.click(screen.getByRole('button', { name: /log in/i }));
    await waitFor(() => expect(currentPath()).toBe('/dashboard'));
  });

  test('unknown routes show the not-found page', async () => {
    mockFetch({});
    renderApp('/does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});

describe('authentication initialization', () => {
  test('waits for GET /api/auth/me before deciding, then shows the dashboard', async () => {
    let resolveMe;
    const fetchMock = mockFetch({ 'GET /api/auth/me': () => new Promise((resolve) => (resolveMe = resolve)) });
    storeSession({ token: 'stored.jwt.token' });
    renderApp('/dashboard');

    // Still verifying: no redirect yet.
    expect(screen.getByText('Checking your session…')).toBeInTheDocument();
    expect(currentPath()).toBe('/dashboard');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer stored.jwt.token');

    resolveMe(jsonResponse(200, { user: testUser }));
    expect(await screen.findByRole('heading', { name: 'Welcome, Ada' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Your account' })).getByText('ada@example.com')).toBeInTheDocument();
    expect(currentPath()).toBe('/dashboard');
  });

  test('a stored but invalid token (401 from /me) is cleared and the user is sent to login', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(401, { status: 'error', message: 'Invalid or expired token.' }) });
    storeSession({ token: 'revoked.jwt.token' });
    renderApp('/dashboard');

    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(screen.getByRole('alert')).toHaveTextContent('Your session is no longer valid. Please log in again.');
    expect(readStoredSession()).toBeNull();
  });

  test('a token for a deleted account (401 from /me) is cleared', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(401, { status: 'error', message: 'User account no longer exists.' }) });
    storeSession();
    renderApp('/');
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(readStoredSession()).toBeNull();
  });

  test('an expired stored session is discarded without calling the server', async () => {
    const fetchMock = mockFetch({});
    storeSession({ expiresAt: new Date(Date.now() - 60_000).toISOString() });
    renderApp('/dashboard');

    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(screen.getByRole('alert')).toHaveTextContent('Your session has expired. Please log in again.');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(readStoredSession()).toBeNull();
  });

  test('if the server is unreachable, a protected page shows a recovery screen and keeps the session', async () => {
    let down = true;
    mockFetch({
      'GET /api/auth/me': () => {
        if (down) throw new TypeError('Failed to fetch');
        return jsonResponse(200, { user: testUser });
      },
    });
    storeSession({ token: 'stored.jwt.token' });
    const user = userEvent.setup();
    renderApp('/dashboard');

    const recovery = await screen.findByTestId('session-unavailable');
    expect(currentPath()).toBe('/dashboard'); // not sent to login
    expect(within(recovery).getByRole('heading', { name: "Can't reach the server" })).toBeInTheDocument();
    expect(within(recovery).getByRole('alert')).toHaveTextContent("We couldn't reach the server to restore your session.");
    expect(readStoredSession()?.token).toBe('stored.jwt.token');

    // Still down: retrying keeps the recovery screen and the session.
    await user.click(within(recovery).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(within(screen.getByTestId('session-unavailable')).getByRole('button', { name: 'Try again' })).toBeEnabled());
    expect(readStoredSession()?.token).toBe('stored.jwt.token');

    // Back up: retrying restores the session on the page the user asked for.
    down = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Welcome, Ada' })).toBeInTheDocument();
    expect(currentPath()).toBe('/dashboard');
  });

  test.each([
    [503, 'The server is temporarily unavailable'],
    [502, 'The server is temporarily unavailable'],
    [500, 'The server had a problem while checking your session'],
  ])('a %i from /me is a server problem, not a logout: the session is kept', async (status, message) => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(status, { status: 'error', message: 'Internal server error' }) });
    storeSession({ token: 'stored.jwt.token' });
    renderApp('/applications');
    expect(await screen.findByTestId('session-unavailable')).toHaveTextContent(message);
    expect(currentPath()).toBe('/applications');
    expect(readStoredSession()?.token).toBe('stored.jwt.token');
  });

  test('coming back online retries automatically', async () => {
    let down = true;
    mockFetch({
      'GET /api/auth/me': () => {
        if (down) throw new TypeError('Failed to fetch');
        return jsonResponse(200, { user: testUser });
      },
    });
    storeSession();
    renderApp('/');
    await screen.findByTestId('session-unavailable');
    down = false;
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(currentPath()).toBe('/dashboard'));
  });

  test('"Log out" on the recovery screen discards the session and opens the login page', async () => {
    mockFetch({
      'GET /api/auth/me': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    storeSession();
    const user = userEvent.setup();
    renderApp('/login');
    const recovery = await screen.findByTestId('session-unavailable');
    await user.click(within(recovery).getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(readStoredSession()).toBeNull();
  });

  test('a session that expired during the outage is discarded on the next retry', async () => {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    mockFetch({
      'GET /api/auth/me': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    storeSession({ expiresAt });
    const user = userEvent.setup();
    renderApp('/dashboard');
    const recovery = await screen.findByTestId('session-unavailable');
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(expiresAt) + 1000);
    await user.click(within(recovery).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(screen.getByRole('alert')).toHaveTextContent('Your session has expired. Please log in again.');
    expect(readStoredSession()).toBeNull();
  });

  test('an authenticated user visiting /login or /register is redirected to the dashboard', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(200, { user: testUser }) });
    storeSession();
    renderApp('/login');
    await waitFor(() => expect(currentPath()).toBe('/dashboard'));
  });

  test('/ redirects to the dashboard when the stored session is valid', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(200, { user: testUser }) });
    storeSession();
    renderApp('/');
    await waitFor(() => expect(currentPath()).toBe('/dashboard'));
  });
});

describe('logout and expiry', () => {
  test('logging out clears the session and returns to login', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(200, { user: testUser }) });
    storeSession();
    const user = userEvent.setup();
    renderApp('/dashboard');

    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(screen.getByRole('status')).toHaveTextContent('You have been logged out.');
    expect(readStoredSession()).toBeNull();
  });

  test('the dashboard is not reachable after logout', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(200, { user: testUser }) });
    storeSession();
    const user = userEvent.setup();
    renderApp('/dashboard');
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(currentPath()).toBe('/login'));

    // Even if a token were somehow still present, a new app load verifies it again;
    // here storage is empty so /dashboard redirects.
    renderApp('/dashboard');
    await waitFor(() => expect(screen.getAllByTestId('location').at(-1)).toHaveTextContent('/login'));
  });

  test('the session ends automatically at expiresAt from the login response', async () => {
    mockFetch({
      'POST /api/auth/login': () =>
        jsonResponse(200, {
          token: 'short.lived.token',
          tokenType: 'Bearer',
          expiresIn: '1h',
          expiresAt: new Date(Date.now() + 300).toISOString(),
          user: testUser,
        }),
    });
    const user = userEvent.setup();
    renderApp('/login');
    await user.type(await screen.findByLabelText('Email'), 'ada@example.com');
    await user.type(screen.getByLabelText('Password'), 'SecurePassword123!');
    await user.click(screen.getByRole('button', { name: /log in/i }));
    await waitFor(() => expect(currentPath()).toBe('/dashboard'));

    await waitFor(() => expect(currentPath()).toBe('/login'), { timeout: 2000 });
    expect(screen.getByRole('alert')).toHaveTextContent('Your session has expired. Please log in again.');
    expect(readStoredSession()).toBeNull();
  });

  test('the dashboard shows the user; upcoming features stay marked as coming soon', async () => {
    const emptyPage = (limit) => ({ applications: [], pagination: { page: 1, limit, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } });
    mockFetch({
      'GET /api/auth/me': () => jsonResponse(200, { user: testUser }),
      'GET /api/applications': () => jsonResponse(200, emptyPage(100)),
      'GET /api/applications/stats': () => jsonResponse(200, { stats: { total: 0, inProgress: 0, interviews: 0, offers: 0, byStatus: {} } }),
      'GET /api/applications/priorities': () =>
        jsonResponse(200, { ...emptyPage(5), hasApplications: false, summary: { actionable: 0, highPriority: 0, overdueFollowUps: 0, upcomingDeadlines: 0 } }),
      'GET /api/applications/actions': () => {
        const empty = { actions: [], pagination: emptyPage(5).pagination };
        return jsonResponse(200, { summary: { overdue: 0, today: 0, upcoming: 0, expired: 0 }, sections: { overdue: empty, today: empty, upcoming: empty, expired: empty } });
      },
    });
    storeSession();
    renderApp('/dashboard');

    const header = await screen.findByRole('banner');
    expect(within(header).getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    expect(within(header).getByText('Ada Lovelace')).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Log out' })).toBeInTheDocument();

    // Not-yet-built features are still labelled as coming soon.
    // Deadlines and follow-ups are live now (Milestone 6A): the Upcoming actions card replaces the placeholders.
    expect(screen.queryByText('Coming soon')).not.toBeInTheDocument();
    expect(await within(screen.getByRole('region', { name: 'Upcoming actions' })).findByText('No upcoming actions')).toBeInTheDocument();
    // Statistics are real (here: an account with no applications), not placeholders.
    const overview = screen.getByRole('region', { name: 'Overview' });
    await waitFor(() => expect(within(overview).getByTestId('stat-total')).toHaveTextContent('Total applications0'));
    expect(within(overview).queryByText('Coming soon')).not.toBeInTheDocument();
    // Priority ranking is built now: the Top priorities card is live.
    const top = screen.getByRole('region', { name: 'Top priorities' });
    expect(within(top).queryByText('Coming soon')).not.toBeInTheDocument();
    expect(await within(top).findByText(/Nothing to prioritise yet/)).toBeInTheDocument();
  });

  test('pages other than the dashboard are lazy-loaded behind an app-shell fallback', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(200, { user: testUser }) });
    storeSession();
    renderApp('/settings');
    // The first render suspends on the lazy page: the shell (with the page title) shows a loading state.
    const fallback = await screen.findByTestId('route-loading');
    expect(fallback).toHaveTextContent('Opening Settings…');
    expect(within(screen.getByRole('banner')).getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByTestId('route-loading')).not.toBeInTheDocument();
  });

  test('sidebar: every page is a link, in order, and there are no disabled "Soon" items left', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(200, { user: testUser }) });
    storeSession();
    renderApp('/dashboard');

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Dashboard', '/dashboard'],
      ['Applications', '/applications'],
      ['Priorities', '/priorities'],
      ['Action Center', '/actions'],
      ['Calendar', '/calendar'],
      ['Settings', '/settings'],
    ]);
    expect(nav.querySelector('[aria-disabled]')).toBeNull();
    expect(within(nav).queryByText('Coming next')).not.toBeInTheDocument();
  });

  test('mobile navigation opens in a dialog and closes with Escape', async () => {
    mockFetch({ 'GET /api/auth/me': () => jsonResponse(200, { user: testUser }) });
    storeSession();
    const user = userEvent.setup();
    renderApp('/dashboard');

    await user.click(await screen.findByRole('button', { name: 'Open navigation' }));
    const dialog = screen.getByRole('dialog', { name: 'Navigation' });
    expect(within(dialog).getByRole('link', { name: 'Dashboard' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
