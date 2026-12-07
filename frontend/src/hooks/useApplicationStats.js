import { useCallback, useEffect, useRef, useState } from 'react';
import { getApplicationStats, listApplications } from '../services/applicationService';
import { onApplicationsChanged } from '../services/applicationEvents';

/**
 * Dashboard statistics (GET /api/applications/stats, counted by the server over
 * every application) and the most recent applications (one small list page).
 * Reloads after applications are created, edited or deleted; only the newest
 * request may update state, and nothing updates after unmount.
 * Returns { stats, recent, total, isLoading, error, reload }.
 */
export function useApplicationStats({ recentCount = 3 } = {}) {
  const [state, setState] = useState({ result: null, error: null, isLoading: true });
  const controllerRef = useRef(null);
  const requestIdRef = useRef(0);

  const reload = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;
    setState((s) => ({ ...s, isLoading: true, error: null }));
    Promise.all([getApplicationStats({ signal: controller.signal }), listApplications({ page: 1, limit: recentCount, signal: controller.signal })])
      .then(([stats, recent]) => {
        if (requestId === requestIdRef.current) setState({ result: { stats, recent: recent.applications, total: stats.total }, error: null, isLoading: false });
      })
      .catch((error) => {
        if (requestId === requestIdRef.current && !controller.signal.aborted) setState((s) => ({ ...s, error, isLoading: false }));
      });
  }, [recentCount]);

  useEffect(() => {
    reload();
    return () => {
      controllerRef.current?.abort();
      requestIdRef.current += 1;
    };
  }, [reload]);

  useEffect(() => onApplicationsChanged(reload), [reload]);

  return { ...(state.result || { stats: null, recent: [], total: null }), isLoading: state.isLoading, error: state.error, reload };
}
