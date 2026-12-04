import { cn } from '@/lib/utils';

/**
 * Page header used by every workspace page: a large title, an optional short
 * description, an optional meta line (e.g. "Today is … in …"), and actions on
 * the right that wrap below on phones.
 */
export default function PageHeader({ id, title, aside, description, meta, actions, className }) {
  return (
    <section aria-labelledby={id} className={cn('grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end', className)}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id={id} className="text-[30px] font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[34px]">
            {title}
          </h2>
          {aside}
        </div>
        {description && <p className="mt-2 max-w-2xl text-[14.5px] leading-relaxed text-ink-muted">{description}</p>}
        {meta && <div className="mt-2 text-[13px] text-ink-muted">{meta}</div>}
      </div>
      {actions && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">{actions}</div>}
    </section>
  );
}
