import { useCallback, useRef } from 'react';
import { getCalendarEvents } from '../services/applicationService';
import { useAuth } from './useAuth';
import { scoringOfPage, usePriorityData } from './usePriorities';
import { monthGrid } from '../utils/calendar';

/** First and last date shown in a month's grid, including the neighbouring months' days. */
export function visibleRange(year, month) {
  const weeks = monthGrid(year, month);
  return { from: weeks[0][0].date, to: weeks.at(-1).at(-1).date };
}

/**
 * Calendar events for the visible month grid only (GET /api/applications/calendar).
 * Loaded ranges are cached per time zone, so going back to a month already seen
 * is instant. The cache is cleared on every refresh: after application changes,
 * at local midnight, on tab return / reconnect when the date has changed, and
 * on manual retry. A time zone change misses the cache (it is part of the key).
 */
export function useCalendarEvents({ year, month }) {
  const { user } = useAuth();
  const zone = user?.timezone ?? '';
  const cache = useRef(new Map());
  const { from, to } = visibleRange(year, month);

  const load = useCallback(
    async (signal) => {
      const key = `${zone}|${from}|${to}`;
      if (cache.current.has(key)) return cache.current.get(key);
      const data = await getCalendarEvents({ from, to, signal });
      cache.current.set(key, data);
      return data;
    },
    [zone, from, to]
  );
  const clearCache = useCallback(() => cache.current.clear(), []);

  const result = usePriorityData(load, scoringOfPage, { onRefresh: clearCache });
  // Until the requested range has arrived, the previous month's events are not shown as this month's.
  const current = result.data && result.data.range.from === from && result.data.range.to === to;
  return { ...result, events: current ? result.data.events : null, isCurrent: Boolean(current) };
}
