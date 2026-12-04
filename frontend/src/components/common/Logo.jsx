import { APP_NAME } from '@/config';
import { cn } from '@/lib/utils';

/** Brand mark: three rising "priority" bars with a check, on jade. */
export function BrandMark({ className }) {
  return (
    <span
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-jade-gradient text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_1px_2px_rgb(8_80_63/0.35)]', className)}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none">
        <rect x="4" y="13" width="3.2" height="7" rx="1.2" fill="currentColor" opacity="0.55" />
        <rect x="10.4" y="9" width="3.2" height="11" rx="1.2" fill="currentColor" opacity="0.8" />
        <rect x="16.8" y="5" width="3.2" height="15" rx="1.2" fill="currentColor" />
        <path d="M3.5 7.5l2.2 2.2L10 5.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/**
 * Product lockup: the jade mark beside "Job Application" over a spaced jade
 * "PLATFORM". `showName={false}` keeps the name for screen readers only.
 * (`ink` is accepted for existing call sites; there is one lockup.)
 */
// eslint-disable-next-line no-unused-vars
export default function Logo({ showName = true, ink, className }) {
  const words = APP_NAME.split(' ');
  const lead = words.slice(0, -1).join(' ');
  const last = words.at(-1);
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandMark />
      <span className={cn('flex flex-col leading-none', !showName && 'sr-only')}>
        <span className="whitespace-nowrap text-[14px] font-semibold tracking-[-0.015em] text-ink">{lead}</span>
        <span className="mt-[3px] text-[9.5px] font-bold uppercase tracking-[0.24em] text-primary">
          <span className="sr-only"> </span>
          {last}
        </span>
      </span>
    </span>
  );
}
