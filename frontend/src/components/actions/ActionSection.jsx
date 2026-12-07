import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import ActionCard from './ActionCard';

// Each section's identity comes from its heading, not a background:
// overdue in red, today in amber, upcoming in ink, expired muted.
const TITLE_TONE = { overdue: 'text-red-700', today: 'text-amber-800', upcoming: 'text-ink', expired: 'text-ink-muted' };

/**
 * A titled agenda of actions under a thin ink rule, or a quiet empty line.
 * `total` is the section's full count from the server; when more actions exist
 * than are shown, "Show more" loads the next page.
 */
export default function ActionSection({ id, title, description, actions, total = actions.length, hasMore = false, onShowMore, busy = false, emptyText, handlers }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="min-w-0" data-testid={`section-${id}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-ink pb-2.5">
        <h3 id={`${id}-heading`} className={cn('text-[17px] font-semibold tracking-[-0.02em]', TITLE_TONE[id])}>
          {title} <span className="ml-1 font-mono text-[13px] font-medium text-ink-muted tabular-nums">{total}</span>
        </h3>
        <p className="text-[13px] text-ink-muted">{description}</p>
      </div>
      {actions.length ? (
        <ul aria-label={title}>
          {actions.map((action) => (
            <ActionCard key={action.key} action={action} {...handlers} />
          ))}
        </ul>
      ) : null}
      {actions.length > 0 && hasMore && (
        <div className="border-t border-hairline pt-3">
          <button
            type="button"
            onClick={onShowMore}
            disabled={busy}
            className="-ml-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-primary outline-none transition-colors hover:bg-primary-soft/60 focus-visible:ring-3 focus-visible:ring-ring/80 disabled:opacity-60"
            data-testid={`show-more-${id}`}
          >
            <ChevronDown className="size-4" aria-hidden="true" />
            Show more <span className="sr-only">{title.toLowerCase()}</span>{' '}
            <span className="font-mono text-[12px] font-medium text-ink-muted tabular-nums">
              ({actions.length} of {total})
            </span>
          </button>
        </div>
      )}
      {actions.length === 0 && (
        <p className="py-5 text-[13.5px] text-ink-muted" data-testid={`empty-${id}`}>
          {emptyText}
        </p>
      )}
    </section>
  );
}
