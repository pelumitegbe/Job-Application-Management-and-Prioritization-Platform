import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Small text badge, used sparingly (counts, "Today", "Soon"); statuses and
// categories use dots or coloured text instead of badges.
const badgeVariants = cva('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap', {
  variants: {
    variant: {
      default: 'bg-primary-soft text-primary-soft-foreground',
      outline: 'border border-hairline-strong bg-card text-ink-muted',
      muted: 'bg-black/[0.05] text-ink-muted',
      // "Coming soon" marker: amber, so unavailable features read the same everywhere.
      soon: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Badge({ className, variant, ...props }) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
