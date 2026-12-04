import { useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { XCircle } from 'lucide-react';
import Alert from '../common/Alert';
import Button from '../common/Button';
import { updateApplication } from '../../services/applicationService';
import { ApiError } from '../../services/api';
import { useFormSubmission } from '../../hooks/useFormSubmission';
import { useReturnFocus } from '@/lib/useReturnFocus';
import { formatDate } from '../../utils/formatters';

/**
 * Confirmation before removing a follow-up date
 * (PATCH /api/applications/:id { followUpDate: null }, which unsets the field).
 * Focus starts on Cancel; nothing changes unless the user confirms.
 */
export default function ClearFollowUpDialog({ application, open, onOpenChange, onCleared, onMissing }) {
  const { submitting, run } = useFormSubmission();
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) setError('');
  }, [open]);

  function handleClear() {
    run(async () => {
      setError('');
      try {
        const updated = await updateApplication(application.id, { followUpDate: null });
        onCleared?.(updated);
        onOpenChange(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return;
        if (err instanceof ApiError && err.status === 404) {
          onMissing?.(application);
          onOpenChange(false);
          return;
        }
        setError(err.message || 'Something went wrong. Please try again.');
      }
    });
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogPrimitive.Portal>
        <ConfirmContent application={application} submitting={submitting} error={error} onCancel={() => onOpenChange(false)} onConfirm={handleClear} />
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function ConfirmContent({ application, submitting, error, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  const handleCloseAutoFocus = useReturnFocus();
  return (
    <>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-gray-950/30 data-[state=open]:animate-in" />
      <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
        <DialogPrimitive.Content
          role="alertdialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
          onCloseAutoFocus={handleCloseAutoFocus}
          onInteractOutside={(event) => submitting && event.preventDefault()}
          className="pointer-events-auto w-full max-w-md rounded-xl border border-hairline bg-card p-6 shadow-[0_24px_48px_-12px_rgb(16_24_40/0.25)] outline-none data-[state=open]:animate-in"
        >
          <div>
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-[18px] font-semibold tracking-[-0.02em] text-ink">Clear this follow-up date?</DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-2 text-[14px] leading-relaxed text-ink-muted">
                The follow-up{application?.followUpDate ? ` on ${formatDate(application.followUpDate)}` : ''} for{' '}
                <span className="font-semibold text-ink">{application?.position}</span> at{' '}
                <span className="font-semibold text-ink">{application?.company}</span> will be removed. The application itself is kept, and you can set a new date later.
              </DialogPrimitive.Description>
            </div>
          </div>
          {error && (
            <Alert type="error" className="mt-5">
              {error}
            </Alert>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={onConfirm} loading={submitting} loadingText="Clearing…">
              <XCircle aria-hidden="true" />
              Clear follow-up date
            </Button>
          </div>
        </DialogPrimitive.Content>
      </div>
    </>
  );
}
