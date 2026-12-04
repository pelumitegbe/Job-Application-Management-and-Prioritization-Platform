import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Buttons (Milestone 7A.1 design system):
//   default  jade, the one primary action on a screen (white text 5.3:1)
//   outline  white with a hairline border, for secondary actions
//   secondary/ghost  quiet neutral actions; destructive  red; link  jade text
const PRIMARY =
  'bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(8_80_63/0.35),0_0_0_1px_rgb(8_80_63/0.6)] hover:bg-primary-hover active:translate-y-px';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-[13.5px] font-semibold',
    'transition-[color,background-color,border-color,box-shadow,transform] duration-150',
    'outline-none focus-visible:ring-3 focus-visible:ring-ring/35',
    'disabled:pointer-events-none disabled:opacity-55',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        default: PRIMARY,
        outline: 'border border-hairline-strong bg-card text-ink hover:border-ink-faint hover:bg-black/[0.02]',
        secondary: 'bg-black/[0.045] text-ink hover:bg-black/[0.075]',
        ghost: 'font-medium text-ink-muted hover:bg-black/[0.045] hover:text-ink',
        destructive: 'bg-destructive text-white shadow-[0_1px_2px_rgb(153_27_27/0.3)] hover:bg-red-700',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
        // Kept as aliases so existing call sites read clearly.
        brand: PRIMARY,
        ink: 'bg-ink text-white hover:bg-black active:translate-y-px',
      },
      size: {
        default: 'h-10 px-4',
        sm: 'h-8 rounded-md px-3 text-[13px]',
        lg: 'h-11 px-5 text-[14.5px]',
        icon: 'size-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

export function Button({ className, variant, size, type = 'button', ...props }) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
