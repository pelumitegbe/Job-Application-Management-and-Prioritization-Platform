import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useReturnFocus } from '@/lib/useReturnFocus';

// shadcn/ui-style modal dialog on Radix Dialog: focus trap, Escape to close,
// scroll lock, aria-modal semantics and focus returned to the trigger.

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent(props) {
  // Rendered only while open (Portal), so the inner component mounts with the dialog.
  return (
    <DialogPrimitive.Portal>
      <DialogContentInner {...props} />
    </DialogPrimitive.Portal>
  );
}

function DialogContentInner({ className, children, closeLabel = 'Close', onCloseAutoFocus, ...props }) {
  const handleCloseAutoFocus = useReturnFocus(onCloseAutoFocus);
  return (
    <>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-gray-950/30 data-[state=open]:animate-in" />
      <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
        <DialogPrimitive.Content
          onCloseAutoFocus={handleCloseAutoFocus}
          className={cn(
            'pointer-events-auto relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-hairline bg-card shadow-[0_24px_48px_-12px_rgb(16_24_40/0.25)] outline-none',
            'sm:max-h-[88vh] sm:max-w-2xl sm:rounded-xl',
            'data-[state=open]:animate-in',
            className
          )}
          {...props}
        >
          {children}
          <DialogPrimitive.Close
            className="absolute right-3.5 top-3.5 inline-flex size-9 items-center justify-center rounded-md text-ink-muted outline-none transition-colors hover:bg-black/[0.05] hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/35"
            aria-label={closeLabel}
          >
            <X className="size-4" aria-hidden="true" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </div>
    </>
  );
}

export function DialogHeader({ className, ...props }) {
  return <div className={cn('border-b border-hairline px-6 pb-4 pr-16 pt-5', className)} {...props} />;
}

export function DialogTitle({ className, ...props }) {
  return <DialogPrimitive.Title className={cn('text-[18px] font-semibold tracking-[-0.02em] text-ink', className)} {...props} />;
}

export function DialogDescription({ className, ...props }) {
  return <DialogPrimitive.Description className={cn('mt-1 text-[13.5px] text-ink-muted', className)} {...props} />;
}

export function DialogBody({ className, ...props }) {
  return <div className={cn('flex-1 overflow-y-auto px-6 py-5', className)} {...props} />;
}

export function DialogFooter({ className, ...props }) {
  return <div className={cn('flex flex-col-reverse gap-2 border-t border-hairline bg-card px-6 py-3.5 sm:flex-row sm:justify-end', className)} {...props} />;
}
