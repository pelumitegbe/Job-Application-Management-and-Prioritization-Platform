import { cn } from '@/lib/utils';

// Text input: 40px tall, hairline-to-input border, jade focus ring.
// The resting border (--input) is 3.1:1 against white for WCAG 1.4.11.
export function Input({ className, type = 'text', ...props }) {
  return (
    <input
      type={type}
      className={cn(
        'flex h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-[14px] text-foreground',
        'placeholder:text-subtle-foreground',
        'transition-[border-color,box-shadow,background-color] duration-150 outline-none',
        'hover:border-ink-muted',
        'focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/15',
        'aria-invalid:border-destructive aria-invalid:focus-visible:ring-red-500/15',
        'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70',
        className
      )}
      {...props}
    />
  );
}
