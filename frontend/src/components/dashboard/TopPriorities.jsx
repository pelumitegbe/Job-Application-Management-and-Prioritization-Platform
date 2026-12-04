import { RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import Button from '../common/Button';
import CompanyMonogram from '../common/CompanyMonogram';
import SectionHeader from '../common/SectionHeader';
import { CATEGORY_STYLES, mostRelevantExplanation } from '../../utils/priorityInsights';
import { CategoryBadge, explanationTone } from '../priorities/PriorityIndicators';

function Row({ item, rank, onSelect }) {
  const { priority } = item;
  const style = CATEGORY_STYLES[priority.category] || CATEGORY_STYLES['No action'];
  return (
    <li
      className={cn(
        'group relative grid grid-cols-[1.25rem_2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3.5 sm:gap-x-4',
        'border-b border-hairline last:border-b-0',
        'has-[button:focus-visible]:rounded-sm has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-brand/40'
      )}
      data-testid="top-priority"
    >
      {/* Hover/focus marker just outside the row, so rows stay aligned with the rule above */}
      <span className="absolute inset-y-3.5 -left-3 w-[2px] rounded-full bg-brand opacity-0 transition-opacity group-hover:opacity-100 group-has-[button:focus-visible]:opacity-100" aria-hidden="true" />
      <span className="self-start pt-3 font-mono text-[11.5px] font-medium text-ink-faint" aria-hidden="true">
        {rank}
      </span>
      <CompanyMonogram name={item.company} />
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold tracking-[-0.015em] text-ink">
          <span className="sr-only">Rank {rank}: </span>
          <button
            type="button"
            onClick={() => onSelect?.(item)}
            aria-label={`${item.company}, ${item.position}: view details`}
            className="text-left outline-none transition-colors group-hover:text-brand after:absolute after:inset-0 after:content-['']"
          >
            {item.company}
          </button>
        </p>
        <p className="truncate text-[13.5px] text-ink-muted">{item.position}</p>
        <p className={cn('mt-1 text-[13px] leading-snug', explanationTone(item))} data-testid="top-priority-explanation">
          {mostRelevantExplanation(item)}
        </p>
      </div>
      <div className="flex w-[4.25rem] flex-col items-stretch gap-1.5 self-start pt-1 text-right">
        <span className="figure block text-[23px] font-semibold leading-none text-ink" aria-hidden="true">
          {priority.score}
        </span>
        <span className="sr-only">Priority score {priority.score} out of 100</span>
        <span className="block h-[3px] w-full overflow-hidden rounded-full bg-hairline" aria-hidden="true">
          <span className={cn('block h-full rounded-full', style.bar)} style={{ width: `${priority.score}%` }} />
        </span>
<CategoryBadge category={priority.category} />
      </div>
    </li>
  );
}

/** The highest-ranked actionable applications (GET /priorities?limit=5) as a flat ranked list. */
export default function TopPriorities({ data, error, isLoading, onRetry, onSelect }) {
  const items = data?.applications ?? [];
  return (
    <section aria-labelledby="top-priorities-heading" className="min-w-0" aria-busy={isLoading || undefined}>
      <SectionHeader id="top-priorities-heading" title="Top priorities" note="Ranked by deadline, follow-up, stage and interest" link={{ to: '/priorities', label: 'View all priorities' }} />
      <div>
        {isLoading ? (
          <div role="status">
            <span className="sr-only">Loading top priorities…</span>
            {[0, 1, 2].map((n) => (
              <div key={n} className="flex items-center gap-4 border-b border-hairline py-4 last:border-b-0" aria-hidden="true">
                <span className="size-9 animate-pulse rounded-[7px] bg-gray-100" />
                <span className="h-3 flex-1 animate-pulse rounded bg-gray-100" />
                <span className="h-5 w-10 animate-pulse rounded bg-gray-100" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-3 py-5" role="alert">
            <p className="text-[14px] text-ink">
              <span className="font-semibold text-red-700">Couldn&apos;t load priorities.</span> {error.message || 'Something went wrong. Please try again.'}
            </p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              <RotateCw aria-hidden="true" />
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="py-6 text-[14px] text-ink-muted">
            <span className="font-semibold text-ink">Nothing to prioritise yet.</span> Add applications with deadlines or follow-up dates and they&apos;ll be ranked here.
          </p>
        ) : (
          <ol data-testid="top-priorities">
            {items.map((item, index) => (
              <Row key={item.id} item={item} rank={index + 1} onSelect={onSelect} />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
