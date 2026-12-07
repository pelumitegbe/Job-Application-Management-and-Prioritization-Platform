import { useCallback, useMemo, useState } from 'react';
import { ACTION_SECTIONS, getActions } from '../services/applicationService';
import { scoringOfPage, usePriorityData } from './usePriorities';

export const ACTION_PAGE_SIZE = 20;

/**
 * Action Center data from GET /api/applications/actions: exact summary counts
 * over every application, and the first `limit` actions of each section.
 * "Show more" (`showMore(sectionId)`) adds the next page of one section; the
 * expanded pages are re-read on every refresh, so they stay current after an
 * edit. Refreshes after application changes, time zone changes, at local
 * midnight, and on tab return / reconnect when the date has changed.
 *
 * `classified` = { summary, overdue: [...], today, upcoming, expired, pagination: { id: { total, hasMore } } }
 */
export function useActionCenter({ limit = ACTION_PAGE_SIZE } = {}) {
  const [pages, setPages] = useState({}); // sectionId -> number of pages shown (default 1)

  const load = useCallback(
    async (signal) => {
      const first = await getActions({ limit, signal });
      const sections = { ...first.sections };
      for (const id of ACTION_SECTIONS) {
        const wanted = pages[id] ?? 1;
        for (let page = 2; page <= wanted && sections[id]?.pagination.hasNextPage; page += 1) {
          const next = (await getActions({ limit, section: id, page, signal })).sections[id];
          sections[id] = { actions: [...sections[id].actions, ...next.actions], pagination: next.pagination };
        }
      }
      return { ...first, sections };
    },
    [limit, pages]
  );

  const result = usePriorityData(load, scoringOfPage);
  const { data } = result;

  const classified = useMemo(() => {
    if (!data) return null;
    const out = { summary: data.summary, pagination: {} };
    for (const id of ACTION_SECTIONS) {
      const section = data.sections[id] ?? { actions: [], pagination: { hasNextPage: false } };
      out[id] = section.actions;
      out.pagination[id] = { total: data.summary[id] ?? section.actions.length, hasMore: section.pagination.hasNextPage };
    }
    return out;
  }, [data]);

  const showMore = useCallback((id) => setPages((p) => ({ ...p, [id]: (p[id] ?? 1) + 1 })), []);

  return { ...result, classified, showMore };
}
