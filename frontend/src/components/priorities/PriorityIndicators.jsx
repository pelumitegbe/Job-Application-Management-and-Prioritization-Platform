import { AlertTriangle, CalendarClock, CalendarX2, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CATEGORY_STYLES, urgencyIndicators } from '../../utils/priorityInsights';

/** Category as restrained coloured uppercase text (no pill). The name is always written out. */
export function CategoryBadge({ category, className }) {
  const style = CATEGORY_STYLES[category] || CATEGORY_STYLES['No action'];
  return (
    <span className={cn('whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.06em]', style.text, className)} data-testid="category-badge">
      {category}
    </span>
  );
}

/**
 * Score out of 100: the number is the dominant element and a thin bar
 * reinforces it, so the score reads the same without colour.
 * `layout="stack"` (default) puts the bar under the number; "inline" beside it.
 */
export function ScoreMeter({ score, category, className, size = 'md', layout = 'stack' }) {
  const style = CATEGORY_STYLES[category] || CATEGORY_STYLES['No action'];
  const number = (
    <span className="shrink-0 whitespace-nowrap" aria-hidden="true">
      <span className={cn('figure font-semibold text-ink', size === 'lg' ? 'text-[40px] leading-none' : 'text-[22px] leading-none')}>{score}</span>
      <span className="ml-0.5 text-[11.5px] font-medium text-ink-muted">/100</span>
    </span>
  );
  const bar = (
    <span className={cn('relative block overflow-hidden rounded-full bg-hairline', size === 'lg' ? 'h-1' : 'h-[3px]', layout === 'inline' ? 'min-w-12 flex-1' : 'w-full')} aria-hidden="true">
      <span className={cn('absolute inset-y-0 left-0 rounded-full', style.bar)} style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
    </span>
  );
  return (
    <div className={cn('flex min-w-0', layout === 'inline' ? 'items-center gap-3' : 'flex-col gap-1.5', className)} data-testid="score-meter">
      {number}
      <span className="sr-only">Priority score {score} out of 100</span>
      {bar}
    </div>
  );
}

const TONE_TEXT = { danger: 'text-red-700', warning: 'text-amber-800', muted: 'text-ink-muted' };
const ICONS = {
  'follow-up-overdue': AlertTriangle,
  'follow-up-today': Clock,
  'deadline-expired': CalendarX2,
  'deadline-today': CalendarClock,
  'deadline-soon': CalendarClock,
};

/** Urgency notes from the backend's factor details, as small coloured text lines (no pills). */
export function UrgencyBadges({ application, className }) {
  const indicators = urgencyIndicators(application);
  if (!indicators.length) return null;
  return (
    <ul className={cn('flex flex-wrap gap-x-4 gap-y-1', className)} aria-label="Warnings">
      {indicators.map(({ key, label, tone }) => {
        const Icon = ICONS[key];
        return (
          <li key={key} className={cn('inline-flex items-center gap-1.5 text-[12.5px] font-medium', TONE_TEXT[tone])} data-testid={`urgency-${key}`}>
            <Icon className="size-3.5" aria-hidden="true" />
            {label}
          </li>
        );
      })}
    </ul>
  );
}

/** Text colour for a one-line explanation: coloured only when it's urgent. */
export function explanationTone(application) {
  const [first] = urgencyIndicators(application);
  if (!first) return 'text-ink-muted';
  return TONE_TEXT[first.tone] ?? 'text-ink-muted';
}
