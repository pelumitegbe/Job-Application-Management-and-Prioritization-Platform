import { cn } from '@/lib/utils';
import CompanyMonogram from '../common/CompanyMonogram';
import StatusBadge from '../applications/StatusBadge';
import { InterestLevelIndicator } from '../applications/InterestLevel';
import { CategoryBadge, ScoreMeter, explanationTone } from './PriorityIndicators';
import { mostRelevantExplanation } from '../../utils/priorityInsights';
import { formatDate } from '../../utils/formatters';

/**
 * The full ranking in the backend's order: the dashboard's ranked list, expanded.
 * `rank` is the item's position in the full ranking, so it stays correct when
 * filters or paging hide other items. Each row is a flat line under a hairline;
 * the company name is the row's button (its ::after overlay makes the whole row
 * clickable) and opens the score breakdown.
 */
export default function PriorityList({ items, onSelect, busy }) {
  return (
    <ol className={cn('border-t border-ink', busy && 'opacity-60')} aria-label="Ranked applications" data-testid="priority-list">
      {items.map((item) => {
        const { priority } = item;
        return (
          <li
            key={item.id}
            data-testid="priority-item"
            className={cn(
              'group relative grid grid-cols-[1.75rem_2.25rem_minmax(0,1fr)_auto] items-start gap-x-3 border-b border-hairline py-4 sm:gap-x-4',
              'md:grid-cols-[2rem_2.25rem_minmax(0,1fr)_8.5rem]',
              'has-[button:focus-visible]:rounded-sm has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-primary/80'
            )}
          >
            <span className="absolute inset-y-4 -left-3 w-[2px] rounded-full bg-primary opacity-0 transition-opacity group-hover:opacity-100 group-has-[button:focus-visible]:opacity-100" aria-hidden="true" />
            <span className="pt-2.5 font-mono text-[12px] font-medium text-ink-faint tabular-nums" data-testid="priority-rank">
              <span className="sr-only">Rank </span>
              {item.rank}
            </span>
            <CompanyMonogram name={item.company} className="mt-0.5" />

            <div className="min-w-0">
              <h4 className="min-w-0 text-[15px] font-semibold tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-label={`${item.position} at ${item.company}: view priority breakdown`}
                  className="text-left outline-none transition-colors group-hover:text-primary after:absolute after:inset-0 after:content-['']"
                >
                  {item.company}
                </button>
              </h4>
              <p className="truncate text-[13.5px] text-ink-muted">{item.position}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-ink-muted">
                <StatusBadge status={item.status} className="text-[12.5px]" />
                <InterestLevelIndicator value={item.interestLevel} />
                <span>
                  Next action <span className="font-mono text-ink">{priority.nextActionDate ? formatDate(priority.nextActionDate) : 'None'}</span>
                </span>
              </div>
              <p className={cn('mt-1.5 text-[13px] leading-relaxed', explanationTone(item))} data-testid="priority-explanation">
                {mostRelevantExplanation(item)}
              </p>
            </div>

            <div className="flex flex-col items-end gap-1.5 pt-0.5 text-right">
              <ScoreMeter score={priority.score} category={priority.category} className="w-[4.5rem] md:w-24 [&>span:first-child]:text-right" />
              <CategoryBadge category={priority.category} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
