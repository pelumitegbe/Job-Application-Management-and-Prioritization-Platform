import { cn } from '@/lib/utils';

export function Textarea({ className, ...props }) {
  return (
    <textarea
      className={cn(
        'flex min-h-24 w-full min-w-0 resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-[14px] text-foreground',
        'placeholder:text-subtle-foreground transition-[border-color,box-shadow] duration-150 outline-none hover:border-ink-muted',
        'focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/15',
        'aria-invalid:border-destructive aria-invalid:focus-visible:ring-red-500/15',
        'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70',
        className
      )}
      {...props}
    />
  );
}
