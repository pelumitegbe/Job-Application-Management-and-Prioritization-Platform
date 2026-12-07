import { RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import Button from '../common/Button';
import SectionHeader from '../common/SectionHeader';
import { relativeLabel } from '../../utils/actions';
import { parseYmd } from '../../utils/calendar';
import { formatDate } from '../../utils/formatters';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Marker on the timeline and the colour of the "when" text.
const KIND = {
  overdue: { dot: 'bg-red-600', text: 'text-red-700' },
  today: { dot: 'bg-amber-500', text: 'text-amber-800' },
  followUp: { dot: 'bg-blue-600', text: 'text-ink-muted' },
  deadline: { dot: 'bg-orange-500', text: 'text-ink-muted' },
};
const kindOf = (action) => (action.bucket === 'overdue' ? 'overdue' : action.bucket === 'today' ? 'today' : action.type);

/** Actions grouped by calendar date, keeping their order (overdue, today, upcoming). */
function groupByDay(actions) {
  const groups = [];
  for (const action of actions) {
    const day = action.date.slice(0, 10);
    const last = groups.at(-1);
    if (last && last.day === day) last.actions.push(action);
    else groups.push({ day, actions: [action] });
  }
  return groups;
}

function DateBlock({ day, bucket }) {
  const { month, day: dayOfMonth } = parseYmd(day);
  const tone = bucket === 'overdue' ? 'text-red-700' : bucket === 'today' ? 'text-amber-800' : 'text-ink';
  return (
    <div className={cn('flex flex-col items-start pt-2.5 leading-none', tone)} aria-hidden="true">
      <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em]">{bucket === 'today' ? 'Today' : MONTHS[month - 1]}</span>
      <span className="figure mt-1 text-[22px] font-semibold">{String(dayOfMonth).padStart(2, '0')}</span>
    </div>
  );
}

/**
 * Up to five overdue, due-today or upcoming actions as a dated timeline: a date
 * column, a thin rail with one marker per action (colour = urgency or type), and
 * thin rules between days. Selecting an entry opens its details.
 */
export default function UpcomingActions({ actions, error, isLoading, onRetry, onSelect }) {
  const groups = actions ? groupByDay(actions) : [];
  return (
    <section aria-labelledby="upcoming-actions-heading" className="min-w-0">
      <SectionHeader id="upcoming-actions-heading" title="Upcoming actions" link={{ to: '/actions', label: 'View Action Center' }} />
      {isLoading ? (
        <div role="status" className="flex flex-col gap-3 py-2">
          <span className="sr-only">Loading upcoming actions…</span>
          {[0, 1, 2].map((n) => (
            <span key={n} className="block h-10 animate-pulse rounded bg-gray-100" aria-hidden="true" />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-3 py-3" role="alert">
          <p className="text-[14px] text-ink">
            <span className="font-semibold text-red-700">Couldn&apos;t load actions.</span> {error.message || 'Something went wrong. Please try again.'}
          </p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            <RotateCw aria-hidden="true" />
            Try again
          </Button>
        </div>
      ) : !actions?.length ? (
        <p className="py-6 text-[14px] text-ink-muted">
          <span className="font-semibold text-ink">No upcoming actions</span>. Nothing is overdue or due in the next 7 days.
        </p>
      ) : (
        <ol data-testid="upcoming-actions">
          {groups.map((group) => (
            <li key={group.day} className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-3 border-b border-hairline py-2 last:border-b-0">
              <DateBlock day={group.day} bucket={group.actions[0].bucket} />
              <ul className="relative flex flex-col border-l border-hairline-strong pl-2">
                {group.actions.map((action) => {
                  const kind = KIND[kindOf(action)];
                  return (
                    <li
                      key={action.key}
                      className={cn(
                        'group relative min-w-0 rounded-sm px-3 py-2',
                        'has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-brand/80'
                      )}
                      data-testid="upcoming-action"
                    >
                      <span className={cn('absolute -left-[13px] top-[13px] size-[9px] rounded-full ring-[3px] ring-canvas', kind.dot)} aria-hidden="true" />
                      <p className="truncate text-[14px] text-ink">
                        <span className="sr-only">{formatDate(action.date)}: </span>
                        <button
                          type="button"
                          onClick={() => onSelect?.(action.item)}
                          aria-label={`${action.item.company}, ${action.item.position}: view details`}
                          className="font-semibold outline-none transition-colors group-hover:text-brand after:absolute after:inset-0 after:content-['']"
                        >
                          {action.item.company}
                        </button>
                        <span className="text-ink-muted"> · {action.item.position}</span>
                      </p>
                      <p className="mt-0.5 text-[13px] text-ink-muted">
                        <span data-testid="action-type">{action.type === 'deadline' ? 'Application deadline' : 'Follow-up'}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="sr-only">, </span>
                        <span className={cn('font-medium', kind.text)} data-testid="action-urgency">
                          {relativeLabel(action)}
                        </span>
                      </p>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
