import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Plus } from 'lucide-react';
import AppLayout from '../components/layout/AppLayout';
import ApplicationFormDialog from '../components/applications/ApplicationFormDialog';
import ApplicationDetailsSheet from '../components/applications/ApplicationDetailsSheet';
import DeleteApplicationDialog from '../components/applications/DeleteApplicationDialog';
import { Button } from '@/components/ui/button';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';
import { useApplicationStats } from '../hooks/useApplicationStats';
import StatsOverview from '../components/dashboard/StatsOverview';
import RecentApplications from '../components/dashboard/RecentApplications';
import TopPriorities from '../components/dashboard/TopPriorities';
import { useTopPriorities } from '../hooks/usePriorities';
import { useActionCenter } from '../hooks/useActionCenter';
import UpcomingActions from '../components/dashboard/UpcomingActions';
import { dashboardActions } from '../utils/actions';
import { formatLongDate } from '../utils/calendar';
import { calendarDateInTimeZone } from '../utils/timezone';

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/** One sentence about today, built only from the Action Center counts. */
function TodaySummary({ summary, isLoading, error }) {
  if (isLoading) return <span className="text-ink-muted">Checking today&apos;s follow-ups and deadlines…</span>;
  if (error || !summary) return <span className="text-ink-muted">Your applications, priorities and upcoming actions at a glance.</span>;
  const parts = [];
  if (summary.overdue) parts.push(<span key="o" className="font-semibold text-red-700">{summary.overdue} overdue {summary.overdue === 1 ? 'follow-up' : 'follow-ups'}</span>);
  if (summary.today) parts.push(<span key="t" className="font-semibold text-amber-800">{summary.today} due today</span>);
  if (summary.upcoming) parts.push(<span key="u" className="font-semibold text-ink">{summary.upcoming} more this week</span>);
  if (!parts.length) return <span className="text-ink-muted">Nothing is overdue or due this week.</span>;
  return (
    <span className="text-ink-muted">
      You have{' '}
      {parts.map((part, i) => (
        <Fragment key={part.key}>
          {i > 0 && (i === parts.length - 1 ? ' and ' : ', ')}
          {part}
        </Fragment>
      ))}
      .
    </span>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const stats = useApplicationStats();
  const top = useTopPriorities(5);
  const actions = useActionCenter();
  const upcoming = actions.classified ? dashboardActions(actions.classified, 5) : [];
  const firstName = user?.name?.split(/\s+/)[0] || 'there';
  // Rows in the lists open the existing details sheet; Edit and Delete reuse the existing dialogs.
  const [details, setDetails] = useState({ open: false, id: null });
  const [edit, setEdit] = useState({ open: false, id: null });
  const [removal, setRemoval] = useState({ open: false, application: null });
  const openDetails = (application) => setDetails({ open: true, id: application.id });
  function handleChanged(verb) {
    return (application) => {
      showToast({ title: `Application ${verb}`, description: `${application.position} at ${application.company} was ${verb}.` });
      stats.reload(); // priorities and actions refresh themselves on application changes
    };
  }
  function handleMissing() {
    showToast({ variant: 'error', title: 'Application not found', description: 'It may have been deleted elsewhere. The dashboard has been refreshed.' });
    stats.reload();
  }

  function handleCreated(application) {
    showToast({
      title: 'Application added',
      description: `${application.position} at ${application.company} was saved.`,
      action: { label: 'View applications', to: '/applications' },
    });
    stats.reload(); // statistics include the new application
    // Top priorities refresh themselves on application changes (services/applicationEvents.js).
  }

  const today = top.data?.scoring?.referenceDate ?? actions.data?.referenceDate ?? calendarDateInTimeZone(new Date(), user?.timezone ?? 'UTC');
  const zone = (top.data?.scoring?.timezone ?? actions.data?.timezone ?? user?.timezone ?? 'UTC').replaceAll('_', ' ');

  return (
    <AppLayout title="Dashboard" canvas="plain">
      <div className="flex flex-col gap-10 lg:gap-12">
        {/* Typographic header: date, greeting, one sentence about today, actions */}
        <section aria-labelledby="welcome-heading" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="min-w-0">
            <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-ink-muted" data-testid="dashboard-date">
              {formatLongDate(today)} <span aria-hidden="true">·</span> {zone}
            </p>
            <h2 id="welcome-heading" className="mt-3 text-[34px] font-semibold leading-[1.05] tracking-[-0.035em] text-ink sm:text-[42px]">
              Welcome, {firstName}
            </h2>
            <p className="mt-3 max-w-xl text-[15.5px] leading-relaxed" data-testid="today-summary">
              <TodaySummary summary={actions.classified?.summary} isLoading={actions.isLoading && !actions.data} error={actions.error} />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button variant="brand" onClick={() => setFormOpen(true)} className="h-10 rounded-lg px-4 text-[13.5px]">
              <Plus aria-hidden="true" />
              Add application
            </Button>
            <Link
              to="/applications"
              className="group inline-flex h-10 items-center gap-1.5 rounded text-[13.5px] font-semibold text-ink outline-none underline-offset-4 hover:text-brand hover:underline focus-visible:ring-2 focus-visible:ring-brand/40"
            >
              View applications
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Real statistics from the user's applications */}
        <StatsOverview stats={stats.stats} complete={stats.complete} isLoading={stats.isLoading} error={stats.error} onRetry={stats.reload} />

        {/* Asymmetric middle: the ranked ledger (wider) beside the dated agenda */}
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-x-14">
          <TopPriorities data={top.data} error={top.error} isLoading={top.isLoading} onRetry={top.reload} onSelect={openDetails} />
          <UpcomingActions actions={upcoming} error={actions.error} isLoading={actions.isLoading && !actions.data} onRetry={actions.reload} onSelect={openDetails} />
        </div>

        <RecentApplications recent={stats.recent} total={stats.total} isLoading={stats.isLoading} error={stats.error} onAdd={() => setFormOpen(true)} onSelect={openDetails} />

        {/* Account: a quiet footer line, not a card */}
        <section aria-labelledby="account-heading" className="border-t border-hairline pt-5">
          <h3 id="account-heading" className="sr-only">
            Your account
          </h3>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-[12.5px]">
            <div className="flex min-w-0 gap-2">
              <dt className="text-ink-muted">Signed in as</dt>
              <dd className="truncate font-medium text-ink">{user?.name}</dd>
            </div>
            <div className="flex min-w-0 gap-2">
              <dt className="text-ink-muted">Email</dt>
              <dd className="break-all font-medium text-ink">{user?.email}</dd>
            </div>
            <div className="flex min-w-0 gap-2">
              <dt className="text-ink-muted">Member since</dt>
              <dd className="font-medium text-ink">{formatDate(user?.createdAt)}</dd>
            </div>
          </dl>
        </section>
      </div>

      <ApplicationFormDialog open={formOpen} onOpenChange={setFormOpen} onCreated={handleCreated} />
      <ApplicationDetailsSheet
        open={details.open}
        applicationId={details.id}
        onOpenChange={(open) => setDetails((d) => ({ ...d, open }))}
        onEdit={(application) => {
          setDetails((d) => ({ ...d, open: false }));
          setEdit({ open: true, id: application.id });
        }}
        onDelete={(application) => {
          setDetails((d) => ({ ...d, open: false }));
          setRemoval({ open: true, application });
        }}
        onMissing={handleMissing}
      />
      <ApplicationFormDialog
        open={edit.open}
        applicationId={edit.id}
        onOpenChange={(open) => setEdit((e) => ({ ...e, open }))}
        onUpdated={handleChanged('updated')}
        onMissing={handleMissing}
      />
      <DeleteApplicationDialog
        open={removal.open}
        application={removal.application}
        onOpenChange={(open) => setRemoval((r) => ({ ...r, open }))}
        onDeleted={handleChanged('deleted')}
        onMissing={handleMissing}
      />
    </AppLayout>
  );
}
