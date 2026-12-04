import StatBand from '../common/StatBand';

const CARDS = [
  { key: 'actionable', label: 'Actionable', hint: 'Applications that are not rejected' },
  { key: 'highPriority', label: 'High priority', hint: 'Scored High or Critical' },
  { key: 'overdueFollowUps', label: 'Overdue follow-ups', hint: 'Follow-up date has passed' },
  { key: 'upcomingDeadlines', label: 'Upcoming deadlines', hint: 'Saved, deadline within 7 days' },
];

/** Four counts over the full ranking (never just the visible page), in the shared figures band. */
export default function PrioritySummary({ summary, isLoading }) {
  return (
    <section aria-labelledby="priority-summary-heading">
      <h3 id="priority-summary-heading" className="sr-only">
        Priority summary
      </h3>
      <StatBand
        isLoading={isLoading || !summary}
        items={CARDS.map(({ key, label, hint }) => ({
          key,
          label,
          hint,
          value: summary?.[key],
          testId: `summary-${key}`,
          valueClassName: key === 'overdueFollowUps' && summary?.[key] > 0 ? 'text-red-700' : undefined,
        }))}
      />
    </section>
  );
}
