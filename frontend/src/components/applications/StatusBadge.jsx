import { STATUS_STYLES } from '@/constants/applications';
import { cn } from '@/lib/utils';

/** Application status as a coloured dot plus the word (no pill). The word carries the meaning. */
export default function StatusBadge({ status, className }) {
  const style = STATUS_STYLES[status] || STATUS_STYLES.Saved;
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-ink', className)}>
      <span className={cn('size-1.5 shrink-0 rounded-full', style.dot)} aria-hidden="true" />
      {status}
    </span>
  );
}
