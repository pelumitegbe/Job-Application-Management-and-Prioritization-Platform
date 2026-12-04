import { cn } from '@/lib/utils';
import ActionCard from './ActionCard';

// Each section's identity comes from its heading, not a background:
// overdue in red, today in amber, upcoming in ink, expired muted.
const TITLE_TONE = { overdue: 'text-red-700', today: 'text-amber-800', upcoming: 'text-ink', expired: 'text-ink-muted' };

/** A titled agenda of actions under a thin ink rule, or a quiet empty line. */
export default function ActionSection({ id, title, description, actions, emptyText, handlers }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="min-w-0" data-testid={`section-${id}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-ink pb-2.5">
        <h3 id={`${id}-heading`} className={cn('text-[17px] font-semibold tracking-[-0.02em]', TITLE_TONE[id])}>
          {title} <span className="ml-1 font-mono text-[13px] font-medium text-ink-muted tabular-nums">{actions.length}</span>
        </h3>
        <p className="text-[13px] text-ink-muted">{description}</p>
      </div>
      {actions.length ? (
        <ul aria-label={title}>
          {actions.map((action) => (
            <ActionCard key={action.key} action={action} {...handlers} />
          ))}
        </ul>
      ) : (
        <p className="py-5 text-[13.5px] text-ink-muted" data-testid={`empty-${id}`}>
          {emptyText}
        </p>
      )}
    </section>
  );
}
