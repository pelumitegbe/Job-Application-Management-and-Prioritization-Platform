import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Styled native <select>: fully keyboard/screen-reader accessible and mobile-friendly. */
export function NativeSelect({ className, children, ...props }) {
  return (
    <div className="relative">
      <select
        className={cn(
          'flex h-10 w-full min-w-0 appearance-none rounded-lg border border-input bg-card pl-3 pr-10 text-[14px] text-foreground',
          'transition-[border-color,box-shadow] duration-150 outline-none hover:border-ink-muted',
          'focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/15',
          'aria-invalid:border-destructive aria-invalid:focus-visible:ring-red-500/15',
          'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70',
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle-foreground" aria-hidden="true" />
    </div>
  );
}
