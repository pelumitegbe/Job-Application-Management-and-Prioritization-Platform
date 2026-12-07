import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { EVENT_KINDS, eventKind } from './eventStyles';
import { WEEKDAYS, formatLongDate, monthGrid, parseYmd, shiftMonth, toYmd, weekdayOf, daysInMonth } from '../../utils/calendar';

export const MAX_PREVIEWS = 2;

function dayLabel(date, events, isToday) {
  const counts = {};
  for (const event of events) {
    const label = EVENT_KINDS[eventKind(event)].label.toLowerCase();
    counts[label] = (counts[label] ?? 0) + 1;
  }
  const summary = Object.entries(counts).map(([label, n]) => `${n} ${label}${n === 1 ? '' : 's'}`);
  // The companies previewed in the cell (and "+N more") are part of the name, so
  // the visible text is also what speech-input users can say (WCAG 2.5.3).
  const hidden = events.length - MAX_PREVIEWS;
  const shown = events.slice(0, MAX_PREVIEWS).map((event) => event.item.company);
  const names = shown.length ? ` (${shown.join(', ')}${hidden > 0 ? `, +${hidden} more` : ''})` : '';
  return `${formatLongDate(date)}${isToday ? ', today' : ''}${summary.length ? `: ${summary.join(', ')}${names}` : ', no events'}`;
}

/** Moves a date by keyboard: arrows (day/week), Home/End (week start/end), PageUp/PageDown (month). */
function nextDateForKey(key, date) {
  const { year, month, day } = parseYmd(date);
  switch (key) {
    case 'ArrowLeft':
      return toYmd(year, month, day - 1);
    case 'ArrowRight':
      return toYmd(year, month, day + 1);
    case 'ArrowUp':
      return toYmd(year, month, day - 7);
    case 'ArrowDown':
      return toYmd(year, month, day + 7);
    case 'Home':
      return toYmd(year, month, day - weekdayOf(date));
    case 'End':
      return toYmd(year, month, day + 6 - weekdayOf(date));
    case 'PageUp':
    case 'PageDown': {
      const target = shiftMonth({ year, month }, key === 'PageUp' ? -1 : 1);
      return toYmd(target.year, target.month, Math.min(day, daysInMonth(target.year, target.month)));
    }
    default:
      return null;
  }
}

/**
 * A month as a 7-column grid (Sunday first). Each day is a button: selecting
 * it shows that day's events in the agenda. Up to MAX_PREVIEWS events are
 * previewed in a cell (from sm up); the rest are counted as "+N more" and are
 * all listed when the day is selected. On phones, cells show coloured markers
 * and a count instead. Roving tab index: one Tab stop, arrow keys move.
 */
export default function MonthGrid({ year, month, today, selected, eventsByDay, onSelect, labelledBy }) {
  const weeks = monthGrid(year, month);
  const gridRef = useRef(null);
  // Date to focus once it has become the selection (set by keyboard navigation).
  const focusTarget = useRef(null);

  useEffect(() => {
    if (!focusTarget.current || focusTarget.current !== selected) return;
    focusTarget.current = null;
    gridRef.current?.querySelector(`[data-date="${selected}"]`)?.focus();
  });

  function handleKeyDown(event) {
    const next = nextDateForKey(event.key, selected);
    if (!next) return;
    event.preventDefault();
    focusTarget.current = next;
    onSelect(next);
  }

  // The selected day is the tab stop when it's visible; otherwise the 1st of the month.
  const inView = weeks.some((week) => week.some((cell) => cell.date === selected));
  const tabStop = inView ? selected : toYmd(year, month, 1);

  return (
    <div ref={gridRef} role="grid" aria-labelledby={labelledBy} onKeyDown={handleKeyDown} className="w-full" data-testid="month-grid">
      <div role="row" className="grid grid-cols-7 border-b border-hairline">
        {WEEKDAYS.map((name) => (
          <div key={name} role="columnheader" className="py-2.5 pl-1.5 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted sm:pl-2">
            <span className="sr-only">{name}</span>
            <span className="sm:hidden" aria-hidden="true">
              {name[0]}
            </span>
            <span className="hidden sm:inline" aria-hidden="true">
              {name.slice(0, 3)}
            </span>
          </div>
        ))}
      </div>
      {weeks.map((week) => (
        <div role="row" key={week[0].date} className="grid grid-cols-7">
          {week.map((cell) => {
            const events = eventsByDay.get(cell.date) ?? [];
            const isToday = cell.date === today;
            const isSelected = cell.date === selected;
            const hidden = Math.max(0, events.length - MAX_PREVIEWS);
            return (
              <div role="gridcell" key={cell.date} aria-selected={isSelected} className="min-w-0 border-b border-r border-hairline [&:nth-child(7n)]:border-r-0">
                <button
                  type="button"
                  data-date={cell.date}
                  tabIndex={cell.date === tabStop ? 0 : -1}
                  aria-label={dayLabel(cell.date, events, isToday)}
                  aria-current={isToday ? 'date' : undefined}
                  onClick={() => onSelect(cell.date)}
                  className={cn(
                    'flex h-full min-h-14 w-full flex-col items-stretch gap-1 p-1 text-left outline-none transition-colors sm:min-h-[6.75rem] sm:p-1.5',
                    'hover:bg-black/[0.02] focus-visible:relative focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/80',
                    !cell.inMonth && 'bg-black/[0.015] text-subtle-foreground',
                    isSelected && 'bg-primary-soft/35 shadow-[inset_0_0_0_2px_var(--primary)] hover:bg-primary-soft/45'
                  )}
                  data-testid="calendar-day"
                  data-in-month={cell.inMonth}
                >
                  <span
                    className={cn(
                      'flex size-6 items-center justify-center self-center rounded-full text-[12.5px] font-semibold tabular-nums sm:self-start',
                      cell.inMonth ? 'text-ink' : 'font-medium text-ink-faint',
                      isToday && 'bg-ink text-white'
                    )}
                    aria-hidden="true"
                  >
                    {cell.day}
                  </span>

                  {/* Phones: markers and a count; the agenda below lists the details. */}
                  {events.length > 0 && (
                    <span className="flex items-center justify-center gap-0.5 sm:hidden" aria-hidden="true">
                      {events.slice(0, 3).map((event) => (
                        <span key={event.key} className={cn('size-1.5 rounded-full', EVENT_KINDS[eventKind(event)].dot)} />
                      ))}
                      {events.length > 3 && <span className="text-[10px] font-semibold leading-none text-muted-foreground">+{events.length - 3}</span>}
                    </span>
                  )}

                  {/* sm and up: previews plus "+N more". */}
                  <span className="hidden min-w-0 flex-col gap-1 sm:flex" aria-hidden="true">
                    {events.slice(0, MAX_PREVIEWS).map((event) => {
                      const kind = EVENT_KINDS[eventKind(event)];
                      const Icon = kind.icon;
                      return (
                        <span
                          key={event.key}
                          title={`${kind.label}: ${event.item.company}`}
                          className={cn('flex min-w-0 items-center gap-1 border-l-2 py-px pl-1.5 text-[11.5px] font-medium', kind.chip)}
                          data-testid="event-preview"
                          data-kind={eventKind(event)}
                        >
                          <Icon className={cn('size-3 shrink-0', kind.icon_)} />
                          <span className="min-w-0 truncate">{event.item.company}</span>
                        </span>
                      );
                    })}
                    {hidden > 0 && (
                      <span className="pl-2 text-[11.5px] font-semibold text-primary" data-testid="more-events">
                        +{hidden} more
                      </span>
                    )}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
