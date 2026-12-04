import { cn } from '@/lib/utils';
import { ACTION_LABELS, relativeLabel } from '../../utils/actions';

// Event-type colours, shared with the calendar and dashboard: deadline orange, follow-up blue.
const TYPE_DOT = { deadline: 'bg-orange-500', followUp: 'bg-blue-600' };

/** Follow-up vs application deadline: the words carry the meaning; a small dot repeats the type colour. */
export function ActionTypeBadge({ type, className }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium text-ink-muted', className)} data-testid="action-type">
      <span className={cn('size-1.5 rounded-full', TYPE_DOT[type])} aria-hidden="true" />
      {ACTION_LABELS[type]}
    </span>
  );
}

const URGENCY_TEXT = {
  overdue: 'text-red-700',
  today: 'text-amber-800',
  upcoming: 'text-ink',
  expired: 'text-ink-muted',
  later: 'text-ink-muted',
};

/** "Overdue by 3 days" / "Due today" / "In 2 days" / "Passed 4 days ago", coloured only when urgent. */
export function UrgencyLabel({ action, className }) {
  return (
    <span className={cn('whitespace-nowrap text-[12.5px] font-semibold', URGENCY_TEXT[action.bucket], className)} data-testid="action-urgency">
      {relativeLabel(action)}
    </span>
  );
}
