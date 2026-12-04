import { useMemo } from 'react';
import { usePriorities } from './usePriorities';
import { classifyActions } from '../utils/actions';

/**
 * Action Center data: the full backend ranking (same bounded, sequential,
 * refresh-aware loader as the Priorities page), grouped into actions.
 * Refreshes after application changes, time zone changes, at local midnight,
 * and on tab return / reconnect when the date has changed.
 */
export function useActionCenter() {
  const priorities = usePriorities();
  const items = priorities.data?.items;
  const classified = useMemo(() => (items ? classifyActions(items) : null), [items]);
  return { ...priorities, classified };
}
