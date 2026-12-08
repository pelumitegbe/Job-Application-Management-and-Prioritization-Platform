import { cn } from '@/lib/utils';

/**
 * Quiet empty state: a short title and one sentence of guidance, set on the
 * canvas between thin rules.
 */
export default function EmptyState({ title, children, className, icon: Icon }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      {Icon && <Icon className="mb-3 size-5 text-ink-faint" strokeWidth={1.75} aria-hidden="true" />}
      <p className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</p>
      {children && <p className="mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-ink-muted">{children}</p>}
    </div>
  );
}
