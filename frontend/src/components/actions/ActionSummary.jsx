import StatBand from '../common/StatBand';

const CARDS = [
  { key: 'overdue', label: 'Overdue follow-ups', hint: 'Follow-up date before today', tone: 'text-red-700' },
  { key: 'today', label: 'Due today', hint: 'Follow-ups and deadlines today', tone: 'text-amber-800' },
  { key: 'upcoming', label: 'Upcoming this week', hint: 'Follow-ups and deadlines in the next 7 days' },
  { key: 'expired', label: 'Expired deadlines', hint: 'Saved, application deadline passed' },
];

/** Counts of actions in each section (each action once, in one figure). Urgent figures take their semantic colour only when non-zero. */
export default function ActionSummary({ summary, isLoading }) {
  return (
    <section aria-labelledby="action-summary-heading">
      <h3 id="action-summary-heading" className="sr-only">
        Action summary
      </h3>
      <StatBand
        isLoading={isLoading || !summary}
        items={CARDS.map(({ key, label, hint, tone }) => ({
          key,
          label,
          hint,
          value: summary?.[key],
          testId: `action-summary-${key}`,
          valueClassName: tone && summary?.[key] > 0 ? tone : undefined,
        }))}
      />
    </section>
  );
}
