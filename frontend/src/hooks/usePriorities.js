import { useCallback, useEffect, useRef, useState } from 'react';
import { getPriorities } from '../services/applicationService';
import { onApplicationsChanged } from '../services/applicationEvents';
import { useAuth } from './useAuth';
import { usePriorityAutoRefresh } from './usePriorityAutoRefresh';

/**
 * Loads backend-ranked priority data and keeps it fresh.
 * - One request at a time: a new load aborts the previous one, and only the
 *   newest request may update state, so a slow old response can't overwrite
 *   newer data. Nothing updates after unmount.
 * - Several refresh triggers in the same moment (e.g. an edit plus a manual
 *   reload) are merged into one request.
 * - Reloads when applications change, when the user's time zone changes, at
 *   local midnight, and on tab return / reconnect if the date has changed.
 * - A new `load` function (e.g. other filters or another page) loads at once;
 *   the previous data stays visible meanwhile, with isLoading set.
 * `load(signal)` resolves to data; `scoringOf(data)` returns its { timezone, referenceDate }.
 * `onRefresh()`, if given, runs before every refresh (not before a plain `load`
 * change); the calendar uses it to drop its cache of loaded ranges.
 */
export function usePriorityData(load, scoringOf, { onRefresh } = {}) {
  const { user } = useAuth();
  const userTimeZone = user?.timezone;
  const [state, setState] = useState({ data: null, error: null, isLoading: true, loadedAt: 0 });
  const controllerRef = useRef(null);
  const requestIdRef = useRef(0);
  const pendingRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const run = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;
    setState((s) => ({ ...s, isLoading: true, error: null }));
    load(controller.signal)
      .then((data) => {
        if (requestId === requestIdRef.current) setState({ data, error: null, isLoading: false, loadedAt: Date.now() });
      })
      .catch((error) => {
        if (requestId === requestIdRef.current && !controller.signal.aborted) setState((s) => ({ ...s, error, isLoading: false }));
      });
  }, [load]);

  // Merge refresh requests made in the same tick into a single load.
  const reload = useCallback(() => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    queueMicrotask(() => {
      pendingRef.current = false;
      onRefreshRef.current?.();
      run();
    });
  }, [run]);

  // Initial load, and again whenever the saved time zone changes (scores depend on it).
  useEffect(() => {
    run();
    return () => {
      controllerRef.current?.abort();
      requestIdRef.current += 1; // ignore anything still in flight
    };
  }, [run, userTimeZone]);

  // D: creating, editing or deleting an application changes the ranking.
  useEffect(() => onApplicationsChanged(reload), [reload]);

  const scoring = state.data ? scoringOf(state.data) : {};
  usePriorityAutoRefresh({
    timezone: scoring.timezone ?? userTimeZone,
    referenceDate: scoring.referenceDate,
    loadedAt: state.loadedAt,
    isLoading: state.isLoading,
    hasError: Boolean(state.error),
    refresh: reload,
  });

  return { data: state.data, error: state.error, isLoading: state.isLoading, reload };
}

const scoringOfPage = (data) => ({ timezone: data.scoring?.timezone, referenceDate: data.scoring?.referenceDate });

/**
 * One page of the server-side ranking for the Priorities page. Filtering and
 * paging happen on the server after global ranking, so ranks and the summary
 * always describe every application.
 */
export function usePriorities({ page = 1, limit, category = '', status = '', includeRejected = false } = {}) {
  const load = useCallback(
    (signal) => getPriorities({ page, limit, category: category || undefined, status: status || undefined, includeRejected, signal }),
    [page, limit, category, status, includeRejected]
  );
  return usePriorityData(load, scoringOfPage);
}

/** The top N actionable applications (one request: ?limit=N), for the dashboard. */
export function useTopPriorities(count = 3) {
  const load = useCallback((signal) => getPriorities({ page: 1, limit: count, signal }), [count]);
  return usePriorityData(load, scoringOfPage);
}

export { scoringOfPage };
