import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as authService from '../services/authService';
import { ApiError, NetworkError, setUnauthorizedHandler } from '../services/api';
import { clearSession, loadSession, saveSession } from '../services/tokenStorage';

export const AuthContext = createContext(null);

export const AUTH_STATUS = {
  INITIALIZING: 'initializing',
  AUTHENTICATED: 'authenticated',
  UNAUTHENTICATED: 'unauthenticated',
  // A stored session exists but couldn't be verified because the server was
  // unreachable or failing. The token is kept; the user can retry or log out.
  UNAVAILABLE: 'unavailable',
};

/**
 * Why a stored session couldn't be verified (GET /api/auth/me):
 *   network      no response at all (backend down, offline, CORS, timeout)
 *   unavailable  502 / 503 / 504: a proxy or the server is temporarily unavailable
 *   server       any other unexpected response (500, malformed body, ...)
 * Only a 401 means the credentials themselves are invalid or expired.
 */
export const RESTORE_ERRORS = {
  network: "We couldn't reach the server to restore your session. Check your connection or make sure the backend is running.",
  unavailable: 'The server is temporarily unavailable, so your session could not be checked.',
  server: 'The server had a problem while checking your session.',
};

export function restoreErrorKind(error) {
  if (error instanceof NetworkError) return 'network';
  if (error instanceof ApiError && [502, 503, 504].includes(error.status)) return 'unavailable';
  return 'server';
}

export const SESSION_MESSAGES = {
  expired: 'Your session has expired. Please log in again.',
  invalid: 'Your session is no longer valid. Please log in again.',
  loggedOut: 'You have been logged out.',
};

// setTimeout's maximum delay (~24.8 days); longer delays would fire immediately.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * Holds the authenticated user and session state.
 *
 * The user is only treated as authenticated after the server has confirmed
 * the token: via the login response, or via GET /api/auth/me when the app
 * loads with a stored token. The JWT is never decoded or trusted on its own.
 */
export function AuthProvider({ children }) {
  const [status, setStatus] = useState(AUTH_STATUS.INITIALIZING);
  const [user, setUser] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  // A message for the login page, e.g. after expiry: { type: 'info' | 'error', text }.
  const [notice, setNotice] = useState(null);
  // While UNAVAILABLE: { kind, message } and whether a retry is running.
  const [restoreError, setRestoreError] = useState(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const verifyRef = useRef(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const endSession = useCallback((reason) => {
    verifyRef.current?.abort();
    clearSession();
    setUser(null);
    setExpiresAt(null);
    setRestoreError(null);
    setIsRetrying(false);
    setStatus(AUTH_STATUS.UNAUTHENTICATED);
    if (reason) {
      setNotice({ type: reason === 'loggedOut' ? 'info' : 'error', text: SESSION_MESSAGES[reason] });
    }
  }, []);

  /**
   * Verifies the stored session with GET /api/auth/me.
   *   no stored session           -> UNAUTHENTICATED (nothing to restore)
   *   stored session past expiry  -> session cleared, "expired" notice
   *   200                         -> AUTHENTICATED
   *   401                         -> session cleared, "invalid" notice
   *   no response / 5xx / garbage -> UNAVAILABLE, token kept for a retry
   */
  const verifySession = useCallback(() => {
    const session = loadSession();
    if (!session) {
      setRestoreError(null);
      setStatus(AUTH_STATUS.UNAUTHENTICATED);
      return;
    }
    if (session.expired) {
      endSession('expired');
      return;
    }

    verifyRef.current?.abort();
    const controller = new AbortController();
    verifyRef.current = controller;
    authService
      .getCurrentUser({ signal: controller.signal })
      .then((currentUser) => {
        if (controller.signal.aborted) return;
        setUser(currentUser);
        setExpiresAt(session.expiresAt);
        setRestoreError(null);
        setStatus(AUTH_STATUS.AUTHENTICATED);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          endSession('invalid');
          return;
        }
        const kind = restoreErrorKind(err);
        setRestoreError({ kind, message: RESTORE_ERRORS[kind] });
        setStatus(AUTH_STATUS.UNAVAILABLE);
      })
      .finally(() => {
        if (verifyRef.current === controller) setIsRetrying(false);
      });
  }, [endSession]);

  // Restore and verify a stored session when the app loads.
  useEffect(() => {
    verifySession();
    return () => verifyRef.current?.abort();
  }, [verifySession]);

  const retrySession = useCallback(() => {
    if (statusRef.current !== AUTH_STATUS.UNAVAILABLE) return;
    setIsRetrying(true);
    verifySession();
  }, [verifySession]);

  // While the server is unreachable, try again automatically when the browser
  // reports that it is back online or the tab becomes visible again. No polling.
  useEffect(() => {
    if (status !== AUTH_STATUS.UNAVAILABLE) return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible') retrySession();
    };
    window.addEventListener('online', retrySession);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', retrySession);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [status, retrySession]);

  // Any authenticated request that gets 401 ends the session.
  useEffect(
    () =>
      setUnauthorizedHandler(() => {
        if (statusRef.current === AUTH_STATUS.AUTHENTICATED) endSession('invalid');
      }),
    [endSession]
  );

  // Log out automatically when the token expires (from the login response's expiresAt).
  useEffect(() => {
    if (status !== AUTH_STATUS.AUTHENTICATED || !expiresAt) return undefined;
    const delay = Date.parse(expiresAt) - Date.now();
    if (delay <= 0) {
      endSession('expired');
      return undefined;
    }
    const timer = setTimeout(() => endSession('expired'), Math.min(delay, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [status, expiresAt, endSession]);

  const login = useCallback(async (credentials) => {
    const result = await authService.login(credentials);
    verifyRef.current?.abort(); // a pending session check must not override the new login
    saveSession({ token: result.token, expiresAt: result.expiresAt });
    setUser(result.user);
    setExpiresAt(result.expiresAt);
    setNotice(null);
    setRestoreError(null);
    setStatus(AUTH_STATUS.AUTHENTICATED);
    return result.user;
  }, []);

  const logout = useCallback(() => endSession('loggedOut'), [endSession]);

  // Saves the time zone preference; views that depend on it (priorities) react to user.timezone.
  const updateTimeZone = useCallback(async (timezone) => {
    const updated = await authService.updateTimeZone(timezone);
    setUser(updated);
    return updated;
  }, []);
  const clearNotice = useCallback(() => setNotice(null), []);

  const value = useMemo(
    () => ({
      user,
      status,
      isAuthenticated: status === AUTH_STATUS.AUTHENTICATED,
      isInitializing: status === AUTH_STATUS.INITIALIZING,
      isUnavailable: status === AUTH_STATUS.UNAVAILABLE,
      restoreError,
      isRetrying,
      retrySession,
      expiresAt,
      notice,
      login,
      logout,
      clearNotice,
      updateTimeZone,
    }),
    [user, status, restoreError, isRetrying, retrySession, expiresAt, notice, login, logout, clearNotice, updateTimeZone]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
