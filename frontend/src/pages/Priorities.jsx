import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { RotateCw } from 'lucide-react';
import AppLayout from '../components/layout/AppLayout';
import Alert from '../components/common/Alert';
import Button from '../components/common/Button';
import EmptyState from '../components/common/EmptyState';
import PageHeader from '../components/common/PageHeader';
import Pagination from '../components/applications/Pagination';
import ApplicationDetailsSheet from '../components/applications/ApplicationDetailsSheet';
import ApplicationFormDialog from '../components/applications/ApplicationFormDialog';
import DeleteApplicationDialog from '../components/applications/DeleteApplicationDialog';
import PrioritySummary from '../components/priorities/PrioritySummary';
import PriorityFilters from '../components/priorities/PriorityFilters';
import PriorityList from '../components/priorities/PriorityList';
import PriorityBreakdownSheet from '../components/priorities/PriorityBreakdownSheet';
import { usePriorities } from '../hooks/usePriorities';
import { useToast } from '../context/ToastContext';
import { APPLICATION_STATUSES } from '../constants/applications';
import { ApiError, NetworkError } from '../services/api';
import { PRIORITY_CATEGORIES } from '../utils/priorityInsights';
import { formatDate } from '../utils/formatters';

export const PRIORITY_LIST_PAGE_SIZE = 10;

/** Filters and page live in the URL (?category=&status=&rejected=1&page=), so they survive reloads and Back. */
function readFilters(searchParams) {
  const category = searchParams.get('category');
  const status = searchParams.get('status');
  const rawPage = searchParams.get('page');
  const includeRejected = searchParams.get('rejected') === '1';
  return {
    category: PRIORITY_CATEGORIES.includes(category) ? category : '',
    status: APPLICATION_STATUSES.includes(status) && (status !== 'Rejected' || includeRejected) ? status : '',
    includeRejected,
    page: rawPage && /^[1-9]\d*$/.test(rawPage) ? Number(rawPage) : 1,
  };
}

function errorMessage(error) {
  if (error instanceof NetworkError) return error.message;
  if (error instanceof ApiError && error.status >= 500) return 'The server had a problem loading your priorities. Please try again.';
  return error?.message || 'Something went wrong while loading your priorities.';
}

function LoadingSkeleton() {
  return (
    <div role="status" className="border-t border-ink">
      <span className="sr-only">Loading priorities…</span>
      {[0, 1, 2, 3].map((n) => (
        <div key={n} className="flex items-center gap-4 border-b border-hairline py-5" aria-hidden="true">
          <span className="size-9 animate-pulse rounded-[7px] bg-gray-100" />
          <div className="flex-1 space-y-2">
            <span className="block h-3 w-1/3 animate-pulse rounded bg-gray-100" />
            <span className="block h-3 w-1/4 animate-pulse rounded bg-gray-100" />
          </div>
          <span className="h-6 w-12 animate-pulse rounded bg-gray-100" />
        </div>
      ))}
    </div>
  );
}

export default function Priorities() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readFilters(searchParams);
  // Filtering and paging happen on the server, after every application has been ranked.
  const { data, error, isLoading, reload } = usePriorities({ ...filters, limit: PRIORITY_LIST_PAGE_SIZE });
  const { showToast } = useToast();
  const [breakdown, setBreakdown] = useState({ open: false, item: null });
  const [details, setDetails] = useState({ open: false, id: null });
  const [edit, setEdit] = useState({ open: false, id: null });
  const [removal, setRemoval] = useState({ open: false, application: null });

  const pageItems = data?.applications ?? [];
  const pagination = data?.pagination;
  const scoring = data?.scoring;
  // The last page that exists for these filters (1 when nothing matches).
  const lastPage = Math.max(pagination?.totalPages ?? 1, 1);

  function updateParams({ category = filters.category, status = filters.status, includeRejected = filters.includeRejected, page: nextPage = 1 }) {
    const next = {};
    if (category) next.category = category;
    if (status) next.status = status;
    if (includeRejected) next.rejected = '1';
    if (nextPage > 1) next.page = String(nextPage);
    setSearchParams(next);
  }

  // A ?page= past the end (e.g. after a delete) moves to the last page that exists.
  useEffect(() => {
    if (data && !isLoading && filters.page > lastPage) updateParams({ page: lastPage });
  }, [data, isLoading, filters.page, lastPage]); // eslint-disable-line react-hooks/exhaustive-deps -- updateParams only wraps setSearchParams

  const openBreakdown = (item) => setBreakdown({ open: true, item });
  const openDetails = (item) => {
    setBreakdown((b) => ({ ...b, open: false }));
    setDetails({ open: true, id: item.id });
  };
  const openEdit = (application) => {
    setDetails((d) => ({ ...d, open: false }));
    setEdit({ open: true, id: application.id });
  };
  const openDelete = (application) => {
    setDetails((d) => ({ ...d, open: false }));
    setRemoval({ open: true, application });
  };

  // Edits and deletes notify the priorities data (services/applicationEvents.js), which reloads itself.
  function handleUpdated(application) {
    showToast({ title: 'Changes saved', description: `${application.position} at ${application.company} was updated. Priorities refreshed.` });
  }
  function handleDeleted(application) {
    showToast({ title: 'Application deleted', description: `${application.position} at ${application.company} was deleted.` });
  }
  function handleMissing() {
    showToast({ variant: 'error', title: 'Application not found', description: 'It may have been deleted elsewhere. Priorities have been refreshed.' });
    reload();
  }

  const authError = error instanceof ApiError && error.status === 401; // AuthContext signs out; the route guard redirects

  let content;
  if (isLoading && !data) {
    content = <LoadingSkeleton />;
  } else if (error && !authError) {
    content = (
      <div className="space-y-4">
        <Alert type="error" title="Couldn't load priorities">
          {errorMessage(error)}
        </Alert>
        <Button variant="secondary" onClick={reload}>
          <RotateCw aria-hidden="true" />
          Try again
        </Button>
      </div>
    );
  } else if (data && !data.hasApplications) {
    content = (
      <div className="border-y border-hairline">
        <EmptyState title="No applications to prioritise">
          Add applications from the Applications page. Each one is scored and ranked here automatically.
        </EmptyState>
      </div>
    );
  } else if (data) {
    content = (
      <div className="space-y-4">
        {pageItems.length > 0 ? (
          <PriorityList items={pageItems} onSelect={openBreakdown} busy={isLoading} />
        ) : pagination.total > 0 ? (
          <LoadingSkeleton /> /* a page past the end: moving to the last page */
        ) : (
          <div className="border-y border-hairline px-6 py-10 text-center" data-testid="priorities-filtered-empty">
            <p className="font-semibold text-ink">No applications match these filters</p>
            <p className="mt-1 text-[13.5px] text-ink-muted">Try another category or status, or include rejected applications.</p>
          </div>
        )}
        <Pagination pagination={pagination} onPageChange={(p) => updateParams({ page: p })} disabled={isLoading} />
      </div>
    );
  }

  return (
    <AppLayout title="Priorities">
      <div className="flex flex-col gap-8">
        <PageHeader
          id="priorities-heading"
          title="Priorities"
          description="Your applications ranked by deadline urgency, follow-up urgency, stage and interest. Select one to see how its score is made."
          meta={
            scoring?.referenceDate && (
              <p data-testid="scoring-date">
                Scored for <span className="font-semibold text-ink">{formatDate(scoring.referenceDate)}</span> in{' '}
                <span className="font-semibold text-ink">{(scoring.timezone ?? 'UTC').replaceAll('_', ' ')}</span>. Updates automatically at midnight.{' '}
                <Link to="/settings" className="font-semibold text-primary underline-offset-4 hover:underline">
                  Change time zone
                </Link>
              </p>
            )
          }
        />

        {!(error && !authError) && <PrioritySummary summary={data?.summary ?? null} isLoading={isLoading && !data} />}

        {data && data.hasApplications && (
          <PriorityFilters
            filters={filters}
            disabled={isLoading}
            onChange={(change) => updateParams({ ...filters, ...change, page: 1 })}
          />
        )}

        {content}
      </div>

      <PriorityBreakdownSheet
        item={breakdown.item}
        open={breakdown.open}
        onOpenChange={(open) => setBreakdown((b) => ({ ...b, open }))}
        onOpenDetails={openDetails}
        referenceDate={scoring?.referenceDate}
        timezone={scoring?.timezone}
      />
      <ApplicationDetailsSheet
        open={details.open}
        applicationId={details.id}
        onOpenChange={(open) => setDetails((d) => ({ ...d, open }))}
        onEdit={openEdit}
        onDelete={openDelete}
        onMissing={handleMissing}
      />
      <ApplicationFormDialog
        open={edit.open}
        applicationId={edit.id}
        onOpenChange={(open) => setEdit((e) => ({ ...e, open }))}
        onUpdated={handleUpdated}
        onMissing={handleMissing}
      />
      <DeleteApplicationDialog
        open={removal.open}
        application={removal.application}
        onOpenChange={(open) => setRemoval((r) => ({ ...r, open }))}
        onDeleted={handleDeleted}
        onMissing={handleMissing}
      />
    </AppLayout>
  );
}
