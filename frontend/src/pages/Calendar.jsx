import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, Info, RotateCw } from 'lucide-react';
import AppLayout from '../components/layout/AppLayout';
import PageHeader from '../components/common/PageHeader';
import Alert from '../components/common/Alert';
import Button from '../components/common/Button';
import { Button as UiButton } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import MonthGrid from '../components/calendar/MonthGrid';
import DayAgenda from '../components/calendar/DayAgenda';
import { EVENT_KINDS } from '../components/calendar/eventStyles';
import ApplicationDetailsSheet from '../components/applications/ApplicationDetailsSheet';
import ApplicationFormDialog from '../components/applications/ApplicationFormDialog';
import DeleteApplicationDialog from '../components/applications/DeleteApplicationDialog';
import RescheduleFollowUpDialog from '../components/actions/RescheduleFollowUpDialog';
import ClearFollowUpDialog from '../components/actions/ClearFollowUpDialog';
import { useCalendarEvents } from '../hooks/useCalendarEvents';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../context/ToastContext';
import { ApiError, NetworkError } from '../services/api';
import { EVENT_FILTERS, eventsInMonth, filterEvents, formatMonthYear, groupEventsByDay, parseYmd, shiftMonth, toYmd } from '../utils/calendar';
import { calendarDateInTimeZone } from '../utils/timezone';
import { formatDate } from '../utils/formatters';

function errorMessage(error) {
  if (error instanceof NetworkError) return error.message;
  if (error instanceof ApiError && error.status >= 500) return 'The server had a problem loading your calendar. Please try again.';
  return error?.message || 'Something went wrong while loading your calendar.';
}

/**
 * Monthly calendar of application deadlines (Saved applications) and
 * follow-ups (all non-rejected applications). Only the visible grid (the month
 * plus its neighbouring days) is loaded; months already seen are cached until
 * the next refresh. "Today" is the user's saved time zone's date.
 */
export default function Calendar() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [view, setView] = useState(() => {
    const { year, month } = parseYmd(calendarDateInTimeZone(new Date(), user?.timezone ?? 'UTC'));
    return { year, month };
  });
  const { data, events, error, isLoading, reload } = useCalendarEvents(view);
  const scoring = data?.scoring;
  // Today: the backend's reference date for the saved time zone (it moves at local midnight).
  const today = scoring?.referenceDate ?? calendarDateInTimeZone(new Date(), user?.timezone ?? 'UTC');
  const [selected, setSelected] = useState(today);
  const [filter, setFilter] = useState('all');
  const [initialisedFor, setInitialisedFor] = useState(null);

  // Open on the current month in the saved time zone once the data says what today is
  // (and again if the time zone changes); the user's own navigation is kept otherwise.
  // Adjusted during render (not in an effect) so the new "today" and its month appear together.
  const zone = scoring?.timezone;
  if (scoring?.referenceDate && initialisedFor !== zone) {
    const { year, month } = parseYmd(scoring.referenceDate);
    if (year !== view.year || month !== view.month) setView({ year, month });
    setSelected(scoring.referenceDate);
    setInitialisedFor(zone);
  }

  const [details, setDetails] = useState({ open: false, id: null });
  const [edit, setEdit] = useState({ open: false, id: null });
  const [removal, setRemoval] = useState({ open: false, application: null });
  const [reschedule, setReschedule] = useState({ open: false, application: null });
  const [clearing, setClearing] = useState({ open: false, application: null });

  const filtered = useMemo(() => (events ? filterEvents(events, filter) : []), [events, filter]);
  const eventsByDay = useMemo(() => groupEventsByDay(filtered), [filtered]);
  const monthEvents = useMemo(() => (events ? eventsInMonth(events, view.year, view.month) : []), [events, view]);
  const rangeLoading = !events && !error; // another month's range is on its way
  const counts = {
    all: monthEvents.length,
    deadline: monthEvents.filter((e) => e.type === 'deadline').length,
    followUp: monthEvents.filter((e) => e.type === 'followUp').length,
  };

  function goToMonth(next, selectDate) {
    setView(next);
    setSelected(selectDate ?? toYmd(next.year, next.month, 1));
  }
  function selectDate(date) {
    const { year, month } = parseYmd(date);
    if (year !== view.year || month !== view.month) setView({ year, month });
    setSelected(date);
  }
  function goToToday() {
    const { year, month } = parseYmd(today);
    goToMonth({ year, month }, today);
  }

  const handlers = {
    onView: (item) => setDetails({ open: true, id: item.id }),
    onEdit: (item) => setEdit({ open: true, id: item.id }),
    onReschedule: (item) => setReschedule({ open: true, application: item }),
    onClear: (item) => setClearing({ open: true, application: item }),
  };
  function handleMissing() {
    showToast({ variant: 'error', title: 'Application not found', description: 'It may have been deleted elsewhere. The calendar has been refreshed.' });
    reload();
  }

  const authError = error instanceof ApiError && error.status === 401;
  const monthLabel = formatMonthYear(view.year, view.month);
  const filterLabel = filter === 'all' ? '' : EVENT_FILTERS.find((f) => f.value === filter).label;

  let body;
  if (isLoading && !data) {
    body = (
      <div role="status" className="h-[32rem] animate-pulse border-t border-ink bg-black/[0.02]">
        <span className="sr-only">Loading calendar…</span>
      </div>
    );
  } else if (error && !authError) {
    body = (
      <div className="space-y-4">
        <Alert type="error" title="Couldn't load your calendar">
          {errorMessage(error)}
        </Alert>
        <Button variant="secondary" onClick={reload}>
          <RotateCw aria-hidden="true" />
          Try again
        </Button>
      </div>
    );
  } else if (data) {
    body = (
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="month-label" className="@container min-w-0">
          {/* Toolbar: the month as a heading, quiet navigation on the right */}
          <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
            <h3 id="month-label" className="min-w-0 text-[22px] font-semibold tracking-[-0.025em] text-ink" aria-live="polite" data-testid="month-label">
              {monthLabel}
            </h3>
            <div className="flex items-center gap-1">
              <UiButton variant="ghost" size="icon" className="size-9" onClick={() => goToMonth(shiftMonth(view, -1))} aria-label="Previous month">
                <ChevronLeft aria-hidden="true" />
              </UiButton>
              <UiButton variant="outline" size="sm" className="h-8" onClick={goToToday}>
                Today
              </UiButton>
              <UiButton variant="ghost" size="icon" className="size-9" onClick={() => goToMonth(shiftMonth(view, 1))} aria-label="Next month">
                <ChevronRight aria-hidden="true" />
              </UiButton>
            </div>
          </div>

          {/* Filters (apply to every event of the month, previews and agenda alike) */}
          {/* Sized by the month column, not the window (it is narrow beside the agenda at lg): short
              labels keep the tabs on one row; the accessible name is always the full label. */}
          <div className="flex flex-col gap-1 border-t border-ink @xl:flex-row @xl:items-center @xl:justify-between">
            <div role="radiogroup" aria-label="Show events" className="-mb-px flex flex-wrap gap-x-4 @md:gap-x-5">
              {EVENT_FILTERS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={filter === option.value}
                  aria-label={`${option.label} (${rangeLoading ? 'loading' : counts[option.value]})`}
                  onClick={() => setFilter(option.value)}
                  className={cn(
                    'whitespace-nowrap border-b-2 py-2.5 text-[13px] font-semibold outline-none transition-colors focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/80',
                    filter === option.value ? 'border-primary text-ink' : 'border-transparent text-ink-muted hover:text-ink'
                  )}
                >
                  <span className="@md:hidden">{option.shortLabel}</span>
                  <span className="hidden @md:inline">{option.label}</span>{' '}
                  <span className="font-mono text-[12px] font-medium tabular-nums text-ink-muted">({rangeLoading ? '–' : counts[option.value]})</span>
                </button>
              ))}
            </div>
            <p className="pb-2 text-[12.5px] text-ink-muted @xl:pb-0" data-testid="filter-status">
              Showing {filterLabel ? filterLabel.toLowerCase() : 'all events'} · {formatMonthYear(view.year, view.month)}
            </p>
          </div>

          {!data.hasEvents && (
            <p className="flex items-start gap-2 border-t border-hairline py-3 text-[13px] text-ink-muted" data-testid="calendar-empty">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              No deadlines or follow-ups yet. Add them to your applications and they&apos;ll appear here.
            </p>
          )}

          <div className={cn('border-t border-hairline transition-opacity', rangeLoading && 'opacity-60')} aria-busy={rangeLoading || undefined}>
            {rangeLoading && (
              <span className="sr-only" role="status">
                Loading {monthLabel}…
              </span>
            )}
            <MonthGrid year={view.year} month={view.month} today={today} selected={selected} eventsByDay={eventsByDay} onSelect={selectDate} labelledBy="month-label" />
          </div>

          {/* Legend: colour plus icon and words */}
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 py-3 text-[12px] text-ink-muted" aria-label="Legend">
            {Object.entries(EVENT_KINDS).map(([key, kind]) => {
              const Icon = kind.icon;
              return (
                <li key={key} className="flex items-center gap-1.5">
                  <Icon className={cn('size-3.5', kind.icon_)} aria-hidden="true" />
                  {kind.label}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="min-w-0 lg:sticky lg:top-24 lg:pt-[3.25rem]">
          <DayAgenda date={selected} today={today} events={eventsByDay.get(selected) ?? []} filterLabel={filterLabel} handlers={handlers} />
        </div>
      </div>
    );
  }

  return (
    <AppLayout title="Calendar">
      <div className="flex flex-col gap-8">
        <PageHeader
          id="calendar-heading"
          title="Calendar"
          description="Application deadlines and follow-ups by date. Select a day to see and manage its events."
          meta={
            scoring?.referenceDate && (
              <p data-testid="calendar-today">
                Today is <span className="font-semibold text-ink">{formatDate(scoring.referenceDate)}</span> in{' '}
                <span className="font-semibold text-ink">{(scoring.timezone ?? 'UTC').replaceAll('_', ' ')}</span>.{' '}
                <Link to="/settings" className="font-semibold text-primary underline-offset-4 hover:underline">
                  Change time zone
                </Link>
              </p>
            )
          }
        />

        {body}
      </div>

      <RescheduleFollowUpDialog
        application={reschedule.application}
        today={scoring?.referenceDate}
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
