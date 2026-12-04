import { useState } from 'react';
import { Link } from 'react-router';
import { Info, RotateCw } from 'lucide-react';
import AppLayout from '../components/layout/AppLayout';
import Alert from '../components/common/Alert';
import Button from '../components/common/Button';
import EmptyState from '../components/common/EmptyState';
import PageHeader from '../components/common/PageHeader';
import ApplicationDetailsSheet from '../components/applications/ApplicationDetailsSheet';
import ApplicationFormDialog from '../components/applications/ApplicationFormDialog';
import DeleteApplicationDialog from '../components/applications/DeleteApplicationDialog';
import ActionSummary from '../components/actions/ActionSummary';
import ActionSection from '../components/actions/ActionSection';
import RescheduleFollowUpDialog from '../components/actions/RescheduleFollowUpDialog';
import ClearFollowUpDialog from '../components/actions/ClearFollowUpDialog';
import { useActionCenter } from '../hooks/useActionCenter';
import { useToast } from '../context/ToastContext';
import { PRIORITIES_MAX_PAGES, PRIORITIES_PAGE_SIZE } from '../services/applicationService';
import { ApiError, NetworkError } from '../services/api';
import { ACTION_WINDOW_DAYS } from '../utils/actions';
import { formatDate } from '../utils/formatters';

function errorMessage(error) {
  if (error instanceof NetworkError) return error.message;
  if (error instanceof ApiError && error.status >= 500) return 'The server had a problem loading your actions. Please try again.';
  return error?.message || 'Something went wrong while loading your actions.';
}

function LoadingSkeleton() {
  return (
    <div role="status" className="border-t border-ink">
      <span className="sr-only">Loading actions…</span>
      {[0, 1, 2].map((n) => (
        <div key={n} className="flex gap-4 border-b border-hairline py-5" aria-hidden="true">
          <span className="h-9 w-8 animate-pulse rounded bg-gray-100" />
          <span className="h-3 flex-1 animate-pulse rounded bg-gray-100" />
        </div>
      ))}
    </div>
  );
}

const SECTIONS = [
  {
    id: 'overdue',
    title: 'Overdue follow-ups',
    description: 'Follow-ups whose date has passed, most overdue first.',
    emptyText: 'No overdue follow-ups. Nice work.',
  },
  {
    id: 'today',
    title: 'Due today',
    description: 'Follow-ups and application deadlines due today.',
    emptyText: 'Nothing is due today.',
  },
  {
    id: 'upcoming',
    title: 'Upcoming actions',
    description: `Follow-ups and application deadlines in the next ${ACTION_WINDOW_DAYS} days, soonest first.`,
    emptyText: `No follow-ups or deadlines in the next ${ACTION_WINDOW_DAYS} days.`,
  },
  {
    id: 'expired',
    title: 'Expired deadlines',
    description: 'Saved applications whose application deadline has passed. These deadlines were missed; they are not active actions.',
    emptyText: 'No expired application deadlines.',
  },
];

/**
 * Action Center: overdue follow-ups, things due today, the coming week, and
 * missed application deadlines, all classified from the backend's priority
 * data for "today" in the user's saved time zone.
 */
export default function ActionCenter() {
  const { data, classified, error, isLoading, reload } = useActionCenter();
  const { showToast } = useToast();
  const [details, setDetails] = useState({ open: false, id: null });
  const [edit, setEdit] = useState({ open: false, id: null });
  const [removal, setRemoval] = useState({ open: false, application: null });
  const [reschedule, setReschedule] = useState({ open: false, application: null });
  const [clearing, setClearing] = useState({ open: false, application: null });

  // Saving through these dialogs announces the change; the action data reloads itself.
  const handlers = {
    onView: (item) => setDetails({ open: true, id: item.id }),
    onEdit: (item) => setEdit({ open: true, id: item.id }),
    onReschedule: (item) => setReschedule({ open: true, application: item }),
    onClear: (item) => setClearing({ open: true, application: item }),
  };
  const openEditFromDetails = (application) => {
    setDetails((d) => ({ ...d, open: false }));
    setEdit({ open: true, id: application.id });
  };
  const openDeleteFromDetails = (application) => {
    setDetails((d) => ({ ...d, open: false }));
    setRemoval({ open: true, application });
  };
  function handleMissing() {
    showToast({ variant: 'error', title: 'Application not found', description: 'It may have been deleted elsewhere. Actions have been refreshed.' });
    reload();
  }

  const authError = error instanceof ApiError && error.status === 401; // AuthContext signs out; the route guard redirects
  const hasActions = classified && Object.values(classified.summary).some((n) => n > 0);

  let content;
  if (isLoading && !data) {
    content = <LoadingSkeleton />;
  } else if (error && !authError) {
    content = (
      <div className="space-y-4">
        <Alert type="error" title="Couldn't load your actions">
          {errorMessage(error)}
        </Alert>
        <Button variant="secondary" onClick={reload}>
          <RotateCw aria-hidden="true" />
          Try again
        </Button>
      </div>
    );
  } else if (classified && !hasActions) {
    content = (
      <div className="border-y border-hairline pb-8">
        <EmptyState title="No actions right now" className="pb-4">
          Nothing is overdue, due this week or expired. Add follow-up dates or deadlines to your applications to see them here.
        </EmptyState>
        <div className="flex justify-center">
          <Link to="/applications" className="text-[13.5px] font-semibold text-primary underline-offset-4 hover:underline">
            Go to applications
          </Link>
        </div>
      </div>
    );
  } else if (classified) {
    content = (
      <div className="flex flex-col gap-10">
        {SECTIONS.map((section) => (
          <ActionSection key={section.id} {...section} actions={classified[section.id]} handlers={handlers} />
        ))}
      </div>
    );
  }

  return (
    <AppLayout title="Action Center">
      <div className="flex flex-col gap-8">
        <PageHeader
          id="actions-heading"
          title="Action Center"
          description="Follow-ups and application deadlines that need attention, from overdue to the week ahead."
          meta={
            data?.referenceDate && (
              <p data-testid="actions-date">
                Today is <span className="font-semibold text-ink">{formatDate(data.referenceDate)}</span> in{' '}
                <span className="font-semibold text-ink">{(data.timezone ?? 'UTC').replaceAll('_', ' ')}</span>. Updates automatically at midnight.{' '}
                <Link to="/settings" className="font-semibold text-primary underline-offset-4 hover:underline">
                  Change time zone
                </Link>
              </p>
            )
          }
        />

        {!(error && !authError) && <ActionSummary summary={classified?.summary} isLoading={isLoading && !data} />}

        {data && !data.complete && (
          <p className="flex items-start gap-2 text-[13px] text-muted-foreground" data-testid="actions-incomplete">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Actions cover your top {(PRIORITIES_MAX_PAGES * PRIORITIES_PAGE_SIZE).toLocaleString()} ranked applications out of{' '}
            {data.total.toLocaleString()}. Lower-ranked applications aren&apos;t included.
          </p>
        )}

        {content}
      </div>

      <RescheduleFollowUpDialog
        application={reschedule.application}
        today={data?.referenceDate}
        open={reschedule.open}
        onOpenChange={(open) => setReschedule((r) => ({ ...r, open }))}
        onSaved={(application, date) =>
          showToast({ title: 'Follow-up rescheduled', description: `${application.position} at ${application.company}: follow up on ${formatDate(date)}.` })
        }
        onMissing={handleMissing}
      />
      <ClearFollowUpDialog
        application={clearing.application}
        open={clearing.open}
        onOpenChange={(open) => setClearing((c) => ({ ...c, open }))}
        onCleared={(application) => showToast({ title: 'Follow-up cleared', description: `${application.position} at ${application.company} has no follow-up date now.` })}
        onMissing={handleMissing}
      />
      <ApplicationDetailsSheet
        open={details.open}
        applicationId={details.id}
        onOpenChange={(open) => setDetails((d) => ({ ...d, open }))}
        onEdit={openEditFromDetails}
        onDelete={openDeleteFromDetails}
        onMissing={handleMissing}
      />
      <ApplicationFormDialog
        open={edit.open}
        applicationId={edit.id}
        onOpenChange={(open) => setEdit((e) => ({ ...e, open }))}
        onUpdated={(application) => showToast({ title: 'Changes saved', description: `${application.position} at ${application.company} was updated.` })}
        onMissing={handleMissing}
      />
      <DeleteApplicationDialog
        open={removal.open}
        application={removal.application}
        onOpenChange={(open) => setRemoval((r) => ({ ...r, open }))}
        onDeleted={(application) => showToast({ title: 'Application deleted', description: `${application.position} at ${application.company} was deleted.` })}
        onMissing={handleMissing}
      />
    </AppLayout>
  );
}
