import { CalendarDays } from 'lucide-react';
import ActionCard from '../actions/ActionCard';
import { formatLongDate } from '../../utils/calendar';

/**
 * Every event on the selected date (never truncated), as Action Center cards
 * with the backend's urgency explanation and the usual contextual actions.
 */
export default function DayAgenda({ date, events, filterLabel, handlers, today }) {
  return (
    <section aria-labelledby="agenda-heading" aria-live="polite" className="flex flex-col" data-testid="day-agenda">
      <div className="border-b border-ink pb-2.5">
        <h3 id="agenda-heading" className="text-[17px] font-semibold tracking-[-0.02em] text-ink">
          {formatLongDate(date)}
          {date === today && <span className="ml-2 align-middle text-[11px] font-semibold uppercase tracking-[0.08em] text-primary">Today</span>}
        </h3>
        <p className="mt-0.5 text-[13px] text-ink-muted">
          {events.length === 0 ? 'No events' : `${events.length} ${events.length === 1 ? 'event' : 'events'}`}
          {filterLabel ? ` · ${filterLabel}` : ''}
        </p>
      </div>
      {events.length ? (
        <ul aria-label={`Events on ${formatLongDate(date)}`}>
          {events.map((event) => (
            <ActionCard key={event.key} action={event} showExplanation dateOnWideScreens {...handlers} />
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 py-5 text-[13.5px] text-ink-muted" data-testid="agenda-empty">
          <CalendarDays className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
          No deadlines or follow-ups on this date.
        </p>
      )}
    </section>
  );
}
