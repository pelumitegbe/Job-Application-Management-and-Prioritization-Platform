import { cn } from '@/lib/utils';

/**
 * The V3 figures band: large dark numbers, clear labels and short hints, with
 * thin rules above and below and thin vertical separators. No icons, colours or
 * containers. Two columns on phones, `columns` (default 4) from lg.
 * items: [{ key, label, value, hint, testId, valueClassName? }]
 * `valueClassName` is for semantic emphasis only (e.g. red when something is overdue).
 */
export default function StatBand({ items, isLoading = false, className }) {
  return (
    <dl className={cn('grid grid-cols-2 border-y border-hairline lg:grid-cols-4', className)}>
      {items.map(({ key, label, value, hint, testId, valueClassName }, index) => (
        <div
          key={key}
          className={cn(
            'flex flex-col py-6 pr-4',
            index % 2 === 1 && 'border-l border-hairline pl-5',
            index >= 2 && 'border-t border-hairline lg:border-t-0',
            index === 2 && 'lg:border-l lg:pl-6',
            index > 0 && 'lg:pl-6'
          )}
          data-testid={testId}
        >
          <dt className="text-[13px] font-medium text-ink-muted">{label}</dt>
          <dd className="mt-2.5">
            {isLoading || value === undefined || value === null ? (
              <span className="block h-11 w-14 animate-pulse rounded bg-gray-100" aria-hidden="true" />
            ) : (
              <span className={cn('figure block text-[44px] font-semibold leading-none tracking-[-0.04em] text-ink', valueClassName)}>{value}</span>
            )}
            {hint && <span className="mt-3 block max-w-[16rem] text-[12.5px] leading-snug text-ink-muted">{hint}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
