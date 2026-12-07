import { cn } from '@/lib/utils';
import StatusBadge from '../applications/StatusBadge';
import { CategoryBadge, ScoreMeter } from '../priorities/PriorityIndicators';
import { ActionTypeBadge, UrgencyLabel } from './ActionIndicators';
import { parseYmd } from '../../utils/calendar';
import { formatDate } from '../../utils/formatters';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATE_TONE = { overdue: 'text-red-700', today: 'text-amber-800', upcoming: 'text-ink', later: 'text-ink', expired: 'text-ink-faint' };

function DateBlock({ date, bucket, className }) {
  const { month, day } = parseYmd(date.slice(0, 10));
  return (
    <div className={cn('flex flex-col items-start pt-1 leading-none', DATE_TONE[bucket], className)} aria-hidden="true">
      <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em]">{MONTHS[month - 1]}</span>
      <span className={cn('figure mt-1 text-[22px] font-semibold', bucket === 'expired' && 'line-through decoration-1')}>{String(day).padStart(2, '0')}</span>
    </div>
  );
}

const textAction = 'inline-flex h-8 items-center rounded-md px-2 text-[13px] font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/80';

/**
 * One action as an agenda row (Action Center sections and the calendar's day list):
 * a date block, the company and position, the type, urgency and status on one
 * line, the backend's score and category on the right, and text actions below.
 * Follow-ups can be rescheduled or cleared; deadlines offer View and Edit. An
 * expired deadline says it has passed and offers nothing that implies it can still be met.
 * `dateOnWideScreens`: in the calendar's day agenda the heading already names the
 * date, so the date block is left out on small screens (where it only repeats it).
 */
export default function ActionCard({ action, onView, onEdit, onReschedule, onClear, showExplanation = false, dateOnWideScreens = false }) {
  const { item, type, bucket, date } = action;
  const name = `${item.position} at ${item.company}`;
  const isFollowUp = type === 'followUp';
  const dateLabel = isFollowUp ? (bucket === 'overdue' ? 'Follow-up was due' : 'Follow-up date') : bucket === 'expired' ? 'Deadline was' : 'Deadline';

  return (
    <li
      className={cn(
        'group grid gap-x-3 border-b border-hairline py-4 last:border-b-0 sm:gap-x-4',
        dateOnWideScreens ? 'grid-cols-1 lg:grid-cols-[2.5rem_minmax(0,1fr)]' : 'grid-cols-[2.5rem_minmax(0,1fr)]'
      )}
      data-testid="action-card"
    >
      <DateBlock date={date} bucket={bucket} className={dateOnWideScreens ? 'hidden lg:flex' : undefined} />
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h4 className="break-words text-[15px] font-semibold leading-snug tracking-[-0.015em] text-ink">{item.company}</h4>
            <p className="break-words text-[13.5px] text-ink-muted">{item.position}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1 text-right">
            <ScoreMeter score={item.priority.score} category={item.priority.category} className="w-14 [&>span:first-child]:text-right [&>span:first-child>span:first-child]:text-[18px]" />
            <CategoryBadge category={item.priority.category} />
          </div>
        </div>

        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <ActionTypeBadge type={type} />
          <UrgencyLabel action={action} />
          <StatusBadge status={item.status} className="text-[12.5px] text-ink-muted" />
          <span className="sr-only">
            {dateLabel}: <span data-testid="action-date">{formatDate(date)}</span>
          </span>
        </p>

        {showExplanation && item.priority.factors[type]?.explanation && (
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted" data-testid="action-explanation">
            {item.priority.factors[type].explanation}
          </p>
        )}

        {bucket === 'expired' && (
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-muted">
            This application deadline has passed. Update the status or deadline if the posting is still open.
          </p>
        )}

        <div className="-ml-2 mt-2 flex flex-wrap gap-x-0.5">
          <button type="button" className={cn(textAction, 'text-ink hover:bg-black/[0.045]')} onClick={() => onView(item)} aria-label={`View ${name}`}>
            View
          </button>
          <button type="button" className={cn(textAction, 'text-ink hover:bg-black/[0.045]')} onClick={() => onEdit(item)} aria-label={`Edit ${name}`}>
            Edit
          </button>
          {isFollowUp && (
            <>
              <button type="button" className={cn(textAction, 'text-primary hover:bg-primary-soft/60')} onClick={() => onReschedule(item)} aria-label={`Reschedule follow-up for ${name}`}>
                Reschedule
              </button>
              <button type="button" className={cn(textAction, 'text-red-700 hover:bg-red-50')} onClick={() => onClear(item)} aria-label={`Clear follow-up for ${name}`}>
                Clear
              </button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
