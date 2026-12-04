import { useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Alert from '../common/Alert';
import Button from '../common/Button';
import { updateApplication } from '../../services/applicationService';
import { ApiError } from '../../services/api';
import { useFormSubmission } from '../../hooks/useFormSubmission';
import { addDays } from '../../utils/actions';
import { formatDate } from '../../utils/formatters';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const QUICK_PICKS = [
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In 1 week', days: 7 },
  { label: 'In 2 weeks', days: 14 },
];

/**
 * Sets a new follow-up date with PATCH /api/applications/:id { followUpDate: "YYYY-MM-DD" }.
 * `today` is the user's local date from the backend (their saved time zone), so
 * quick picks never depend on the browser's time zone.
 */
export default function RescheduleFollowUpDialog({ application, today, open, onOpenChange, onSaved, onMissing }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const { submitting, run } = useFormSubmission();

  useEffect(() => {
    if (!open || !application) return;
    setValue(today ? addDays(today, 3) : '');
    setError('');
  }, [open, application, today]);

  function handleSubmit(event) {
    event.preventDefault();
    if (!DATE_PATTERN.test(value)) {
      setError('Choose a valid date.');
      return;
    }
    run(async () => {
      setError('');
      try {
        const updated = await updateApplication(application.id, { followUpDate: value });
        onSaved?.(updated, value);
        onOpenChange(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return; // session ended; the route guard redirects
        if (err instanceof ApiError && err.status === 404) {
          onMissing?.(application);
          onOpenChange(false);
          return;
        }
        setError(err.fieldErrors?.followUpDate || err.message || 'Something went wrong. Please try again.');
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>Reschedule follow-up</DialogTitle>
            <DialogDescription>
              {application ? (
                <>
                  <span className="font-semibold text-foreground">{application.position}</span> at{' '}
                  <span className="font-semibold text-foreground">{application.company}</span>
                  {application.followUpDate ? `. Currently ${formatDate(application.followUpDate)}.` : '.'}
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reschedule-date">New follow-up date</Label>
              <Input
                id="reschedule-date"
                type="date"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setError('');
                }}
                disabled={submitting}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'reschedule-error' : undefined}
              />
            </div>
            {today && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick picks">
                {QUICK_PICKS.map(({ label, days }) => (
                  <Button key={days} variant="secondary" size="sm" className="h-8" disabled={submitting} onClick={() => setValue(addDays(today, days))}>
                    {label}
                  </Button>
                ))}
              </div>
            )}
            {error && (
              <Alert type="error" id="reschedule-error">
                {error}
              </Alert>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} loadingText="Saving…">
              <CalendarClock aria-hidden="true" />
              Save follow-up date
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
