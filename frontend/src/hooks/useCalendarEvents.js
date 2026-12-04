import { useMemo } from 'react';
import { usePriorities } from './usePriorities';
import { buildCalendarEvents } from '../utils/calendar';

/**
 * Calendar data: the full backend ranking (the same bounded, sequential,
 * refresh-aware loader as the Priorities page and Action Center) turned into
 * deadline and follow-up events. Loaded once; changing month doesn't refetch.
 * Reloads after application changes, time zone changes, at local midnight,
 * and on tab return / reconnect when the date has changed.
 */
export function useCalendarEvents() {
  const priorities = usePriorities();
  const items = priorities.data?.items;
  const events = useMemo(() => (items ? buildCalendarEvents(items) : null), [items]);
  return { ...priorities, events };
}
