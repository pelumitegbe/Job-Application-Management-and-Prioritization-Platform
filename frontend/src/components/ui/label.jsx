import { cn } from '@/lib/utils';

export function Label({ className, ...props }) {
  return <label className={cn('text-[13px] font-semibold leading-none text-ink', className)} {...props} />;
}
